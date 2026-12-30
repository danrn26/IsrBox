import os, re, ssl, json, hmac, hashlib, base64, socket, shutil, imaplib, smtplib, subprocess, mimetypes, pwd, grp
from email import policy
from email.parser import BytesParser
from email.header import decode_header, make_header
from email.message import EmailMessage
from email.utils import parsedate_to_datetime, formatdate, make_msgid

APP_DIR = "/opt/samba-manager"
MAIL_KEY_FILE = f"{APP_DIR}/config/mail.key"
UPLOAD_TMP_DIR = f"{APP_DIR}/tmp"
MAIL_TIMEOUT = 15


def _ensure_mail_key():
    key_path = MAIL_KEY_FILE
    os.makedirs(os.path.dirname(key_path), exist_ok=True)
    if not os.path.isfile(key_path):
        raw_key = base64.urlsafe_b64encode(os.urandom(32)).decode("ascii")
        fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        try:
            os.write(fd, (raw_key + "\n").encode("ascii"))
        finally:
            os.close(fd)
        try:
            os.chown(key_path, 0, 0)
            os.chmod(key_path, 0o600)
        except OSError:
            pass
    with open(key_path, "rb") as f:
        return key_path, f.read().strip()


def encrypt_secret(plaintext):
    if not plaintext:
        return ""
    key_path, key_bytes = _ensure_mail_key()
    data = plaintext.encode("utf-8")
    openssl_bin = shutil.which("openssl")
    if openssl_bin:
        proc = subprocess.run(
            [openssl_bin, "enc", "-aes-256-cbc", "-pbkdf2", "-iter", "100000", "-salt", "-pass", f"file:{key_path}"],
            input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10
        )
        if proc.returncode == 0 and proc.stdout:
            ct = proc.stdout
            mac = hmac.new(key_bytes, b"v1:" + ct, hashlib.sha256).hexdigest()
            return "v1:" + mac + ":" + base64.b64encode(ct).decode("ascii")
    # Pure-Python fallback (PBKDF2 keystream + HMAC-SHA256)
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", key_bytes, salt, 100000, dklen=max(32, len(data)))
    stream = bytearray()
    blk = 0
    while len(stream) < len(data):
        stream.extend(hashlib.sha256(dk + salt + blk.to_bytes(4, "big")).digest())
        blk += 1
    ct = bytes(a ^ b for a, b in zip(data, stream[:len(data)]))
    blob = salt + ct
    mac = hmac.new(key_bytes, b"v2:" + blob, hashlib.sha256).hexdigest()
    return "v2:" + mac + ":" + base64.b64encode(blob).decode("ascii")


def decrypt_secret(token):
    if not token:
        return ""
    key_path, key_bytes = _ensure_mail_key()
    parts = str(token).split(":", 2)
    if len(parts) != 3:
        raise RuntimeError("Corrupted mail credential.")
    ver, mac_hex, b64 = parts
    raw = base64.b64decode(b64)
    expected = hmac.new(key_bytes, f"{ver}:".encode("ascii") + raw, hashlib.sha256).hexdigest()
    if not hmac.compare_digest(mac_hex, expected):
        raise RuntimeError("Mail credential integrity check failed.")
    if ver == "v1":
        openssl_bin = shutil.which("openssl")
        if not openssl_bin:
            raise RuntimeError("OpenSSL required to decrypt mail credentials.")
        proc = subprocess.run(
            [openssl_bin, "enc", "-d", "-aes-256-cbc", "-pbkdf2", "-iter", "100000", "-pass", f"file:{key_path}"],
            input=raw, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10
        )
        if proc.returncode != 0:
            raise RuntimeError("Failed to decrypt mail credential.")
        return proc.stdout.decode("utf-8")
    elif ver == "v2":
        salt, ct = raw[:16], raw[16:]
        dk = hashlib.pbkdf2_hmac("sha256", key_bytes, salt, 100000, dklen=max(32, len(ct)))
        stream = bytearray()
        blk = 0
        while len(stream) < len(ct):
            stream.extend(hashlib.sha256(dk + salt + blk.to_bytes(4, "big")).digest())
            blk += 1
        return bytes(a ^ b for a, b in zip(ct, stream[:len(ct)])).decode("utf-8")
    raise RuntimeError("Unsupported mail credential format.")


def _unwrap_ip(ip_obj):
    mapped = getattr(ip_obj, "ipv4_mapped", None)
    return mapped if mapped is not None else ip_obj


def _is_blocked_mail_ip(ip_obj):
    ip = _unwrap_ip(ip_obj)
    return (
        ip.is_loopback
        or ip.is_link_local
        or ip.is_unspecified
        or ip.is_multicast
        or ip.is_reserved
    )


def _validate_host(host, resolve=True):
    import ipaddress
    h = str(host or "").strip()
    if not h or len(h) > 253 or not re.match(r"^[a-zA-Z0-9._:\[\]-]+$", h):
        raise RuntimeError("Invalid mail server hostname.")
    h_unb = h[1:-1] if (h.startswith("[") and h.endswith("]")) else h
    h_low = h_unb.lower().rstrip(".")
    if (
        h_low in ("localhost", "localhost.localdomain", "metadata.google.internal", "metadata")
        or h_low.endswith(".localhost")
        or h_low.startswith("169.254.")
    ):
        raise RuntimeError("Blocked mail server host.")
    try:
        ip = ipaddress.ip_address(h_unb)
        if _is_blocked_mail_ip(ip):
            raise RuntimeError("Blocked mail server host.")
        return h_unb
    except ValueError:
        pass
    if resolve:
        try:
            infos = socket.getaddrinfo(h_unb, None, type=socket.SOCK_STREAM)
        except socket.gaierror:
            infos = []
        for info in infos:
            try:
                ip = ipaddress.ip_address(info[4][0])
            except ValueError:
                continue
            if _is_blocked_mail_ip(ip):
                raise RuntimeError("Blocked mail server host.")
    return h_unb


def _validate_port(port, default_port):
    try:
        p = int(port or default_port)
    except Exception:
        raise RuntimeError("Invalid mail server port.")
    if p < 1 or p > 65535:
        raise RuntimeError("Port out of range (1-65535).")
    return p


def _validate_sec(sec, default_sec="ssl"):
    s = str(sec or default_sec).strip().lower()
    if s not in ("ssl", "starttls", "none"):
        return default_sec
    return s


def _make_ssl_ctx(allow_self_signed=False):
    ctx = ssl.create_default_context()
    if allow_self_signed:
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _decode_imap_utf7(s):
    """Decode IMAP modified UTF-7 mailbox names (RFC 3501)."""
    if not s or "&" not in s:
        return s
    res = []
    i = 0
    n = len(s)
    while i < n:
        if s[i] == "&":
            end = s.find("-", i + 1)
            if end == -1:
                res.append(s[i:])
                break
            if end == i + 1:
                res.append("&")
            else:
                b64 = s[i + 1:end].replace(",", "/")
                pad = (-len(b64)) % 4
                try:
                    raw = base64.b64decode(b64 + ("=" * pad))
                    res.append(raw.decode("utf-16-be", errors="replace"))
                except Exception:
                    res.append(s[i:end + 1])
            i = end + 1
        else:
            res.append(s[i])
            i += 1
    return "".join(res)


def _encode_imap_utf7(s):
    """Encode Unicode folder name to IMAP modified UTF-7."""
    out = []
    buf = []

    def flush_buf():
        if not buf:
            return
        raw = "".join(buf).encode("utf-16-be")
        b64 = base64.b64encode(raw).decode("ascii").rstrip("=").replace("/", ",")
        out.append("&" + b64 + "-")
        buf.clear()

    for ch in s:
        code = ord(ch)
        if 0x20 <= code <= 0x7E:
            flush_buf()
            out.append("&-" if ch == "&" else ch)
        else:
            buf.append(ch)
    flush_buf()
    return "".join(out)


def _quote_imap_box(name):
    s = str(name or "INBOX")
    if any(ch in s for ch in ("\r", "\n", "\x00")):
        raise RuntimeError("Invalid mailbox name.")
    escaped = s.replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _decode_mime_header(val):
    if not val:
        return ""
    try:
        return str(make_header(decode_header(str(val)))).strip()
    except Exception:
        return str(val).strip()


def _detect_folder_role(raw_name, flags_str):
    fl = (flags_str or "").lower()
    nl = _decode_imap_utf7(raw_name or "").lower()
    if nl == "inbox":
        return "inbox"
    if "\\sent" in fl or any(k in nl for k in ("sent", "envoy")):
        return "sent"
    if "\\drafts" in fl or any(k in nl for k in ("draft", "brouillon")):
        return "drafts"
    if "\\trash" in fl or any(k in nl for k in ("trash", "corbeille", "deleted", "bin")):
        return "trash"
    if "\\junk" in fl or any(k in nl for k in ("junk", "spam", "indésirable", "indesirable")):
        return "junk"
    if "\\archive" in fl or "archive" in nl:
        return "archive"
    return "custom"


def _get_account_row(conn, username, account_id, with_password=True):
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_accounts WHERE id=%s AND username=%s", (int(account_id), username))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Mail account not found.")
    if with_password:
        row["password"] = decrypt_secret(row.get("password_enc") or "")
    return row


def _connect_imap(acc):
    host = _validate_host(acc["imap_host"])
    port = _validate_port(acc["imap_port"], 993)
    sec = _validate_sec(acc["imap_security"], "ssl")
    ctx = _make_ssl_ctx(bool(acc.get("allow_self_signed")))
    if sec == "ssl":
        M = imaplib.IMAP4_SSL(host, port, ssl_context=ctx, timeout=MAIL_TIMEOUT)
    else:
        M = imaplib.IMAP4(host, port, timeout=MAIL_TIMEOUT)
        if sec == "starttls":
            M.starttls(ssl_context=ctx)
    M.login(acc["login_user"], acc["password"])
    return M


def _connect_smtp(acc):
    host = _validate_host(acc["smtp_host"])
    port = _validate_port(acc["smtp_port"], 465)
    sec = _validate_sec(acc["smtp_security"], "ssl")
    ctx = _make_ssl_ctx(bool(acc.get("allow_self_signed")))
    if sec == "ssl":
        S = smtplib.SMTP_SSL(host, port, context=ctx, timeout=MAIL_TIMEOUT)
    else:
        S = smtplib.SMTP(host, port, timeout=MAIL_TIMEOUT)
        S.ehlo()
        if sec == "starttls":
            S.starttls(context=ctx)
            S.ehlo()
    S.login(acc["login_user"], acc["password"])
    return S


def _normalize_aliases(raw_aliases):
    out = []
    seen = set()
    for part in re.split(r"[,;\r\n]+", str(raw_aliases or "")):
        em = part.strip().lower()
        if em and re.match(r"^[^@\s]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$", em) and em not in seen:
            seen.add(em)
            out.append(em)
    return ", ".join(out[:20])


def _connection_params_changed(existing, imap_host, imap_port, imap_sec, smtp_host, smtp_port, smtp_sec, login_user):
    return (
        str(existing.get("imap_host") or "").strip().lower() != str(imap_host).strip().lower()
        or int(existing.get("imap_port") or 993) != int(imap_port)
        or str(existing.get("imap_security") or "ssl").strip().lower() != str(imap_sec).strip().lower()
        or str(existing.get("smtp_host") or "").strip().lower() != str(smtp_host).strip().lower()
        or int(existing.get("smtp_port") or 465) != int(smtp_port)
        or str(existing.get("smtp_security") or "ssl").strip().lower() != str(smtp_sec).strip().lower()
        or str(existing.get("login_user") or "").strip() != str(login_user).strip()
    )


def _format_safe_mail_error(exc):
    if isinstance(exc, ssl.SSLError):
        return "TLS/SSL certificate or handshake error"
    if isinstance(exc, (socket.timeout, TimeoutError)):
        return "Connection timed out"
    if isinstance(exc, (socket.gaierror, OSError)):
        return "Unable to connect to server"
    if isinstance(exc, smtplib.SMTPAuthenticationError):
        return "Authentication failed"
    if isinstance(exc, imaplib.IMAP4.error):
        msg = str(exc).lower()
        if any(k in msg for k in ("auth", "login", "credential", "password", "invalid")):
            return "Authentication failed"
        return "IMAP server rejected the request"
    if isinstance(exc, RuntimeError) and "Blocked" in str(exc):
        return str(exc)
    return "Connection or authentication failed"


def mail_list_accounts(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, label, display_name, email_address, aliases, imap_host, imap_port, imap_security, "
            "smtp_host, smtp_port, smtp_security, login_user, signature, allow_self_signed "
            "FROM mail_accounts WHERE username=%s ORDER BY id ASC",
            (username,),
        )
        rows = cur.fetchall()
    return {"accounts": rows}


def mail_save_account(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    acc_id = d.get("id")
    email_addr = str(d.get("email_address") or "").strip()
    if not email_addr or "@" not in email_addr or len(email_addr) > 250:
        raise RuntimeError("Invalid email address.")
    label = str(d.get("label") or email_addr).strip()[:120]
    display_name = str(d.get("display_name") or "").strip()[:120]
    aliases = _normalize_aliases(d.get("aliases") or "")
    imap_host = _validate_host(d.get("imap_host"))
    imap_port = _validate_port(d.get("imap_port"), 993)
    imap_sec = _validate_sec(d.get("imap_security"), "ssl")
    smtp_host = _validate_host(d.get("smtp_host"))
    smtp_port = _validate_port(d.get("smtp_port"), 465)
    smtp_sec = _validate_sec(d.get("smtp_security"), "ssl")
    login_user = str(d.get("login_user") or email_addr).strip()[:255]
    raw_pass = str(d.get("password") or "")
    signature = str(d.get("signature") or "")[:4000]
    allow_ss = 1 if d.get("allow_self_signed") else 0

    if acc_id:
        existing = _get_account_row(conn, username, acc_id, with_password=False)
        if not raw_pass and _connection_params_changed(
            existing, imap_host, imap_port, imap_sec, smtp_host, smtp_port, smtp_sec, login_user
        ):
            raise RuntimeError("Password must be re-entered when changing server host, port, security, or login.")
        enc_pass = encrypt_secret(raw_pass) if raw_pass else existing["password_enc"]
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_accounts SET label=%s, display_name=%s, email_address=%s, aliases=%s, "
                "imap_host=%s, imap_port=%s, imap_security=%s, smtp_host=%s, smtp_port=%s, "
                "smtp_security=%s, login_user=%s, password_enc=%s, signature=%s, allow_self_signed=%s "
                "WHERE id=%s AND username=%s",
                (label, display_name, email_addr, aliases, imap_host, imap_port, imap_sec, smtp_host,
                 smtp_port, smtp_sec, login_user, enc_pass, signature, allow_ss, int(acc_id), username),
            )
        new_id = int(acc_id)
    else:
        if not raw_pass:
            raise RuntimeError("Password is required for a new mail account.")
        enc_pass = encrypt_secret(raw_pass)
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO mail_accounts (username, label, display_name, email_address, aliases, "
                "imap_host, imap_port, imap_security, smtp_host, smtp_port, smtp_security, "
                "login_user, password_enc, signature, allow_self_signed) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (username, label, display_name, email_addr, aliases, imap_host, imap_port, imap_sec,
                 smtp_host, smtp_port, smtp_sec, login_user, enc_pass, signature, allow_ss),
            )
            new_id = cur.lastrowid
    return {"id": new_id}


def mail_delete_account(conn, username, account_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_accounts WHERE id=%s AND username=%s", (int(account_id), username))
    return {"ok": True}


def mail_test_connection(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    imap_host = _validate_host(d.get("imap_host"))
    imap_port = _validate_port(d.get("imap_port"), 993)
    imap_sec = _validate_sec(d.get("imap_security"), "ssl")
    smtp_host = _validate_host(d.get("smtp_host"))
    smtp_port = _validate_port(d.get("smtp_port"), 465)
    smtp_sec = _validate_sec(d.get("smtp_security"), "ssl")
    login_user = str(d.get("login_user") or d.get("email_address") or "").strip()

    pw = str(d.get("password") or "")
    if not pw and d.get("id"):
        existing = _get_account_row(conn, username, d["id"], with_password=True)
        if _connection_params_changed(
            existing, imap_host, imap_port, imap_sec, smtp_host, smtp_port, smtp_sec, login_user
        ):
            raise RuntimeError("Password must be re-entered when changing server host, port, security, or login.")
        pw = existing["password"]
    if not pw:
        raise RuntimeError("Password is required to test connection.")
    acc = {
        "imap_host": imap_host,
        "imap_port": imap_port,
        "imap_security": imap_sec,
        "smtp_host": smtp_host,
        "smtp_port": smtp_port,
        "smtp_security": smtp_sec,
        "login_user": login_user,
        "password": pw,
        "allow_self_signed": bool(d.get("allow_self_signed")),
    }
    imap_ok, smtp_ok = False, False
    imap_err, smtp_err = "", ""
    try:
        M = _connect_imap(acc)
        M.logout()
        imap_ok = True
    except Exception as e:
        imap_err = _format_safe_mail_error(e)
    try:
        S = _connect_smtp(acc)
        S.quit()
        smtp_ok = True
    except Exception as e:
        smtp_err = _format_safe_mail_error(e)
    if not imap_ok or not smtp_ok:
        parts = []
        if not imap_ok:
            parts.append(f"IMAP: {imap_err}")
        if not smtp_ok:
            parts.append(f"SMTP: {smtp_err}")
        raise RuntimeError(" | ".join(parts))
    return {"imap": True, "smtp": True}


def _parse_list_line(raw_line):
    line = raw_line.decode("utf-8", errors="replace") if isinstance(raw_line, bytes) else str(raw_line)
    m = re.match(r'^\(([^)]*)\)\s+(?:"([^"]*)"|NIL)\s+(.+)$', line.strip())
    if not m:
        return None
    flags, delim, name_part = m.group(1), m.group(2) or "/", m.group(3).strip()
    if name_part.startswith('"') and name_part.endswith('"'):
        name = name_part[1:-1].replace('\\"', '"').replace("\\\\", "\\")
    else:
        name = name_part
    return flags, delim, name


def _list_folders_on_conn(M):
    typ, data = M.list()
    if typ != "OK" or not data:
        return [{"name": "INBOX", "display": "INBOX", "role": "inbox", "unseen": 0, "total": 0}]
    folders = []
    seen_names = set()
    for entry in data:
        if isinstance(entry, tuple):
            entry = entry[0]
        parsed = _parse_list_line(entry)
        if not parsed:
            continue
        flags, _, raw_name = parsed
        if "\\noselect" in flags.lower() or raw_name in seen_names:
            continue
        seen_names.add(raw_name)
        role = _detect_folder_role(raw_name, flags)
        unseen, total = 0, 0
        try:
            st_typ, st_data = M.status(_quote_imap_box(raw_name), "(MESSAGES UNSEEN)")
            if st_typ == "OK" and st_data and st_data[0]:
                s_txt = st_data[0].decode("utf-8", errors="replace")
                m_u = re.search(r"UNSEEN\s+(\d+)", s_txt, re.I)
                m_t = re.search(r"MESSAGES\s+(\d+)", s_txt, re.I)
                if m_u:
                    unseen = int(m_u.group(1))
                if m_t:
                    total = int(m_t.group(1))
        except Exception:
            pass
        folders.append({
            "name": raw_name,
            "display": _decode_imap_utf7(raw_name),
            "role": role,
            "unseen": unseen,
            "total": total,
        })
    role_order = {"inbox": 0, "drafts": 1, "sent": 2, "archive": 3, "junk": 4, "trash": 5, "custom": 6}
    folders.sort(key=lambda f: (role_order.get(f["role"], 6), f["display"].lower()))
    return folders


def mail_list_folders(conn, username, account_id):
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        return {"folders": _list_folders_on_conn(M)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_create_folder(conn, username, account_id, folder_name):
    clean = re.sub(r"[\r\n\x00]", "", str(folder_name or "")).strip()
    if not clean or len(clean) > 120:
        raise RuntimeError("Invalid folder name.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        enc_name = _encode_imap_utf7(clean)
        typ, data = M.create(_quote_imap_box(enc_name))
        if typ != "OK":
            raise RuntimeError(f"Cannot create folder: {data}")
        try:
            M.subscribe(_quote_imap_box(enc_name))
        except Exception:
            pass
        return {"ok": True, "folders": _list_folders_on_conn(M)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def _parse_date_iso(date_hdr):
    if not date_hdr:
        return ""
    try:
        dt = parsedate_to_datetime(date_hdr)
        return dt.strftime("%Y-%m-%d %H:%M")
    except Exception:
        return str(date_hdr)[:24]


def mail_list_messages(conn, username, account_id, folder="INBOX", page=1, limit=30, query="", filter_mode="all"):
    acc = _get_account_row(conn, username, account_id, with_password=True)
    page = max(1, int(page or 1))
    limit = max(5, min(80, int(limit or 30)))
    folder = str(folder or "INBOX")
    query = str(query or "").strip()
    filter_mode = str(filter_mode or "all").lower()

    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=True)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")

        criteria = []
        if filter_mode == "unread":
            criteria.append("UNSEEN")
        elif filter_mode == "starred":
            criteria.append("FLAGGED")
        elif filter_mode == "attachments":
            criteria.append('HEADER Content-Type "multipart/mixed"')
        if query:
            safe_q = query.replace("\\", "").replace('"', "").replace("\r", "").replace("\n", "").replace("\x00", "")[:120]
            try:
                safe_q.encode("ascii")
                criteria.append(f'OR OR SUBJECT "{safe_q}" FROM "{safe_q}" TEXT "{safe_q}"')
            except UnicodeEncodeError:
                criteria.append(f'TEXT "{safe_q}"')
        if not criteria:
            criteria = ["ALL"]

        search_str = " ".join(criteria)
        try:
            styp, sdata = M.uid("SEARCH", None, search_str)
        except Exception:
            styp, sdata = M.uid("SEARCH", None, "ALL")

        uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
        uids.reverse()  # newest first
        total = len(uids)
        start = (page - 1) * limit
        slice_uids = uids[start:start + limit]

        messages = []
        if slice_uids:
            uid_seq = b",".join(slice_uids).decode("ascii")
            ftyp, fdata = M.uid(
                "FETCH",
                uid_seq,
                "(UID FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM TO DATE CONTENT-TYPE X-PRIORITY IMPORTANCE)])",
            )
            if ftyp == "OK" and fdata:
                for item in fdata:
                    if not isinstance(item, tuple) or len(item) < 2:
                        continue
                    meta_line = item[0].decode("utf-8", errors="replace")
                    raw_hdrs = item[1]
                    m_uid = re.search(r"UID\s+(\d+)", meta_line, re.I)
                    if not m_uid:
                        continue
                    uid_str = m_uid.group(1)
                    m_sz = re.search(r"RFC822\.SIZE\s+(\d+)", meta_line, re.I)
                    size_b = int(m_sz.group(1)) if m_sz else 0
                    m_fl = re.search(r"FLAGS\s+\(([^)]*)\)", meta_line, re.I)
                    fl_txt = m_fl.group(1) if m_fl else ""
                    fl_low = fl_txt.lower()

                    msg = BytesParser(policy=policy.default).parsebytes(raw_hdrs)
                    ctype = str(msg.get("Content-Type") or "").lower()
                    xprio = str(msg.get("X-Priority") or "").strip()
                    imp = str(msg.get("Importance") or "").strip().lower()
                    high_prio = xprio.startswith(("1", "2")) or imp == "high"
                    messages.append({
                        "uid": uid_str,
                        "subject": _decode_mime_header(msg.get("Subject")) or "(Sans objet)",
                        "from": _decode_mime_header(msg.get("From")),
                        "to": _decode_mime_header(msg.get("To")),
                        "date": _parse_date_iso(msg.get("Date")),
                        "size": size_b,
                        "seen": "\\seen" in fl_low,
                        "starred": "\\flagged" in fl_low,
                        "answered": "\\answered" in fl_low,
                        "high_priority": high_prio,
                        "has_attachments": "multipart/mixed" in ctype or "multipart/related" in ctype,
                    })
                # Keep newest-first order matching slice_uids
                order_map = {u.decode("ascii"): idx for idx, u in enumerate(slice_uids)}
                messages.sort(key=lambda m: order_map.get(m["uid"], 999999))

        return {
            "folder": folder,
            "page": page,
            "limit": limit,
            "total": total,
            "messages": messages,
        }
    finally:
        try:
            M.logout()
        except Exception:
            pass


def _extract_message_parts(msg):
    html_parts = []
    text_parts = []
    attachments = []
    cid_map = {}

    if msg.is_multipart():
        part_idx = 0
        for part in msg.walk():
            if part.is_multipart():
                continue
            part_idx += 1
            ctype = (part.get_content_type() or "application/octet-stream").lower()
            disp = (part.get_content_disposition() or "").lower()
            fname = _decode_mime_header(part.get_filename())
            cid = str(part.get("Content-ID") or "").strip().strip("<>")
            try:
                payload = part.get_payload(decode=True) or b""
            except Exception:
                payload = b""

            if cid and ctype.startswith("image/") and len(payload) <= 6 * 1024 * 1024:
                cid_map[cid] = f"data:{ctype};base64," + base64.b64encode(payload).decode("ascii")

            if disp == "attachment" or (fname and ctype not in ("text/plain", "text/html")):
                attachments.append({
                    "part_id": str(part_idx),
                    "filename": fname or f"attachment_{part_idx}",
                    "content_type": ctype,
                    "size": len(payload),
                    "inline": disp == "inline",
                })
            elif ctype == "text/html":
                charset = part.get_content_charset() or "utf-8"
                html_parts.append(payload.decode(charset, errors="replace"))
            elif ctype == "text/plain":
                charset = part.get_content_charset() or "utf-8"
                text_parts.append(payload.decode(charset, errors="replace"))
    else:
        ctype = (msg.get_content_type() or "text/plain").lower()
        charset = msg.get_content_charset() or "utf-8"
        payload = msg.get_payload(decode=True) or b""
        decoded = payload.decode(charset, errors="replace")
        if ctype == "text/html":
            html_parts.append(decoded)
        else:
            text_parts.append(decoded)

    body_html = "\n".join(html_parts)
    for cid, data_uri in cid_map.items():
        body_html = re.sub(r"cid:" + re.escape(cid), data_uri, body_html, flags=re.I)

    return body_html, "\n".join(text_parts), attachments


def mail_read_message(conn, username, account_id, folder, uid):
    if not re.match(r"^\d+$", str(uid or "")):
        raise RuntimeError("Invalid message UID.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=False)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")
        ftyp, fdata = M.uid("FETCH", str(uid), "(FLAGS RFC822)")
        if ftyp != "OK" or not fdata or not isinstance(fdata[0], tuple):
            raise RuntimeError("Message not found.")
        meta_line = fdata[0][0].decode("utf-8", errors="replace")
        raw_bytes = fdata[0][1]
        m_fl = re.search(r"FLAGS\s+\(([^)]*)\)", meta_line, re.I)
        fl_low = (m_fl.group(1) if m_fl else "").lower()

        # Mark as Seen
        try:
            M.uid("STORE", str(uid), "+FLAGS.SILENT", "(\\Seen)")
        except Exception:
            pass

        msg = BytesParser(policy=policy.default).parsebytes(raw_bytes)
        body_html, body_text, attachments = _extract_message_parts(msg)

        return {
            "uid": str(uid),
            "folder": folder,
            "subject": _decode_mime_header(msg.get("Subject")) or "(Sans objet)",
            "from": _decode_mime_header(msg.get("From")),
            "to": _decode_mime_header(msg.get("To")),
            "cc": _decode_mime_header(msg.get("Cc")),
            "reply_to": _decode_mime_header(msg.get("Reply-To")),
            "message_id": str(msg.get("Message-ID") or "").strip(),
            "date": _parse_date_iso(msg.get("Date")),
            "starred": "\\flagged" in fl_low,
            "seen": True,
            "body_html": body_html,
            "body_text": body_text,
            "attachments": attachments,
        }
    finally:
        try:
            M.logout()
        except Exception:
            pass


def _find_folder_by_role(M, role_name):
    for f in _list_folders_on_conn(M):
        if f["role"] == role_name:
            return f["name"]
    return ""


def mail_message_action(conn, username, account_id, folder, uids_csv, op, target_folder=""):
    uids = [u.strip() for u in str(uids_csv or "").split(",") if re.match(r"^\d+$", u.strip())]
    if not uids:
        raise RuntimeError("No valid message UIDs selected.")
    uid_seq = ",".join(uids)
    op = str(op or "").strip().lower()
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=False)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")

        if op == "mark_read":
            M.uid("STORE", uid_seq, "+FLAGS.SILENT", "(\\Seen)")
        elif op == "mark_unread":
            M.uid("STORE", uid_seq, "-FLAGS.SILENT", "(\\Seen)")
        elif op == "star":
            M.uid("STORE", uid_seq, "+FLAGS.SILENT", "(\\Flagged)")
        elif op == "unstar":
            M.uid("STORE", uid_seq, "-FLAGS.SILENT", "(\\Flagged)")
        elif op == "move":
            if not target_folder:
                raise RuntimeError("Target folder is required.")
            ctyp, _ = M.uid("COPY", uid_seq, _quote_imap_box(target_folder))
            if ctyp != "OK":
                raise RuntimeError(f"Failed to move message(s) to {target_folder}.")
            M.uid("STORE", uid_seq, "+FLAGS.SILENT", "(\\Deleted)")
            M.expunge()
        elif op == "delete":
            trash_box = _find_folder_by_role(M, "trash")
            if trash_box and trash_box != folder:
                ctyp, _ = M.uid("COPY", uid_seq, _quote_imap_box(trash_box))
                if ctyp == "OK":
                    M.uid("STORE", uid_seq, "+FLAGS.SILENT", "(\\Deleted)")
                    M.expunge()
                else:
                    M.uid("STORE", uid_seq, "+FLAGS.SILENT", "(\\Deleted)")
                    M.expunge()
            else:
                M.uid("STORE", uid_seq, "+FLAGS.SILENT", "(\\Deleted)")
                M.expunge()
        else:
            raise RuntimeError(f"Unsupported mail action: {op}")
        return {"ok": True, "count": len(uids)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def _fetch_attachment_bytes(conn, username, account_id, folder, uid, part_id):
    if not re.match(r"^\d+$", str(uid or "")) or not re.match(r"^\d+$", str(part_id or "")):
        raise RuntimeError("Invalid attachment reference.")
    target_idx = int(part_id)
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=True)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")
        ftyp, fdata = M.uid("FETCH", str(uid), "(RFC822)")
        if ftyp != "OK" or not fdata or not isinstance(fdata[0], tuple):
            raise RuntimeError("Message not found.")
        msg = BytesParser(policy=policy.default).parsebytes(fdata[0][1])
        part_idx = 0
        for part in msg.walk():
            if part.is_multipart():
                continue
            part_idx += 1
            if part_idx == target_idx:
                fname = _decode_mime_header(part.get_filename()) or f"attachment_{part_idx}"
                fname = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", os.path.basename(fname)).strip(".") or f"attachment_{part_idx}"
                ctype = (part.get_content_type() or "application/octet-stream").lower()
                payload = part.get_payload(decode=True) or b""
                return fname, ctype, payload
        raise RuntimeError("Attachment not found.")
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_stage_attachment_download(conn, username, account_id, folder, uid, part_id):
    fname, ctype, payload = _fetch_attachment_bytes(conn, username, account_id, folder, uid, part_id)
    os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
    staged = os.path.join(UPLOAD_TMP_DIR, "mail_" + os.urandom(12).hex())
    with open(staged, "wb") as f:
        f.write(payload)
    try:
        os.chown(staged, pwd.getpwnam("www-data").pw_uid, grp.getgrnam("www-data").gr_gid)
        os.chmod(staged, 0o640)
    except Exception:
        pass
    return {"path": staged, "name": fname, "content_type": ctype, "size": len(payload)}


def mail_save_attachment_to_share(conn, username, account_id, folder, uid, part_id, share_key, rel_dir, resolve_safe_path_fn, write_as_user_fn):
    import tempfile
    fname, _, payload = _fetch_attachment_bytes(conn, username, account_id, folder, uid, part_id)
    info, base_real, target_dir = resolve_safe_path_fn(conn, username, share_key, rel_dir or "")
    if not os.path.isdir(target_dir):
        target_dir = os.path.dirname(target_dir)
    stem, ext = os.path.splitext(fname)
    cand = fname
    dest = os.path.join(target_dir, cand)
    n = 1
    while os.path.exists(dest):
        cand = f"{stem} ({n}){ext}"
        dest = os.path.join(target_dir, cand)
        n += 1
    with tempfile.NamedTemporaryFile(prefix="mail_sv_", delete=False) as tf:
        tf.write(payload)
        tmp_p = tf.name
    try:
        write_as_user_fn(username, info, base_real, tmp_p, dest)
    finally:
        if os.path.exists(tmp_p):
            os.unlink(tmp_p)
    norm_rel = os.path.relpath(dest, base_real).replace(os.sep, "/")
    return {"ok": True, "rel": norm_rel, "name": cand, "share": share_key}


def _strip_html(h):
    s = re.sub(r"<br\s*/?>", "\n", str(h or ""), flags=re.I)
    s = re.sub(r"</p>", "\n\n", s, flags=re.I)
    s = re.sub(r"<[^>]+>", "", s)
    return s.strip()


def mail_send_or_draft(conn, username, account_id, payload_json, staged_files_json, is_draft=False, resolve_share_file_fn=None):
    d = json.loads(payload_json or "{}")
    staged_list = json.loads(staged_files_json or "[]")
    acc = _get_account_row(conn, username, account_id, with_password=True)

    to_addr = str(d.get("to") or "").strip()
    cc_addr = str(d.get("cc") or "").strip()
    bcc_addr = str(d.get("bcc") or "").strip()
    subject = str(d.get("subject") or "").strip()
    body_html = str(d.get("body_html") or "")
    body_text = str(d.get("body_text") or "")
    in_reply_to = str(d.get("in_reply_to") or "").strip()

    if not is_draft and not to_addr:
        raise RuntimeError("Recipient (To) is required.")

    msg = EmailMessage()
    allowed_from = {acc["email_address"].strip().lower()}
    for al in re.split(r"[,;\r\n]+", str(acc.get("aliases") or "")):
        al_c = al.strip().lower()
        if al_c and "@" in al_c:
            allowed_from.add(al_c)
    req_from = str(d.get("from_email") or "").strip().lower()
    send_from_email = req_from if req_from in allowed_from else acc["email_address"]
    sender_lbl = str(d.get("from_name") or acc.get("display_name") or acc.get("label") or "").strip()
    if sender_lbl and sender_lbl.lower() != send_from_email.lower():
        msg["From"] = f'"{sender_lbl.replace(chr(34), "")}" <{send_from_email}>'
    else:
        msg["From"] = send_from_email
    if send_from_email.lower() != acc["email_address"].strip().lower():
        msg["Reply-To"] = send_from_email
    if to_addr:
        msg["To"] = to_addr
    if cc_addr:
        msg["Cc"] = cc_addr
    msg["Subject"] = subject or "(Sans objet)"
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=acc["email_address"].split("@")[-1])
    if in_reply_to:
        msg["In-Reply-To"] = in_reply_to
        msg["References"] = in_reply_to
    prio = str(d.get("priority") or "normal").strip().lower()
    if prio == "high":
        msg["X-Priority"] = "1 (Highest)"
        msg["Importance"] = "High"
    elif prio == "low":
        msg["X-Priority"] = "5 (Lowest)"
        msg["Importance"] = "Low"

    plain_body = body_text or _strip_html(body_html)
    msg.set_content(plain_body or "")
    if body_html:
        msg.add_alternative(f"<!DOCTYPE html><html><body style='font-family:Segoe UI,Arial,sans-serif'>{body_html}</body></html>", subtype="html")

    MAX_TOTAL_ATTACH_BYTES = 25 * 1024 * 1024
    total_attach_bytes = 0
    tmp_base_real = os.path.realpath(UPLOAD_TMP_DIR)

    # Attach uploaded PC files (strictly bounded to UPLOAD_TMP_DIR)
    for st in (staged_list or [])[:20]:
        sp = st.get("path") or ""
        fn = os.path.basename(st.get("name") or "file.bin")
        if not sp:
            continue
        real_sp = os.path.realpath(sp)
        if not real_sp.startswith(tmp_base_real + os.sep) or not os.path.isfile(real_sp):
            raise RuntimeError("Invalid staged attachment path.")
        fsize = os.path.getsize(real_sp)
        total_attach_bytes += fsize
        if total_attach_bytes > MAX_TOTAL_ATTACH_BYTES:
            raise RuntimeError("Total attachments exceed 25 MB limit.")
        ctype, _ = mimetypes.guess_type(fn)
        maintype, subtype = (ctype or "application/octet-stream").split("/", 1)
        with open(real_sp, "rb") as af:
            msg.add_attachment(af.read(), maintype=maintype, subtype=subtype, filename=fn)

    # Attach IsrBox Samba share files (checked for user read permission)
    share_atts = d.get("share_attachments") or []
    if len(share_atts) > 20:
        raise RuntimeError("Too many share attachments (max 20).")
    for sh_att in share_atts:
        if not resolve_share_file_fn:
            continue
        sh_key = str(sh_att.get("share") or "home")
        sh_rel = str(sh_att.get("rel") or "")
        if not sh_rel:
            continue
        real_f, fname = resolve_share_file_fn(conn, username, sh_key, sh_rel)
        fsize = os.path.getsize(real_f)
        total_attach_bytes += fsize
        if total_attach_bytes > MAX_TOTAL_ATTACH_BYTES:
            raise RuntimeError("Total attachments exceed 25 MB limit.")
        ctype, _ = mimetypes.guess_type(fname)
        maintype, subtype = (ctype or "application/octet-stream").split("/", 1)
        with open(real_f, "rb") as af:
            msg.add_attachment(af.read(), maintype=maintype, subtype=subtype, filename=fname)

    raw_msg = msg.as_bytes()
    if is_draft:
        M = _connect_imap(acc)
        try:
            drafts_box = _find_folder_by_role(M, "drafts") or "Drafts"
            M.append(_quote_imap_box(drafts_box), "(\\Draft \\Seen)", None, raw_msg)
        finally:
            try:
                M.logout()
            except Exception:
                pass
        return {"ok": True, "draft": True}

    # Build recipient list including BCC without leaking BCC header
    rcpts = []
    for field in (to_addr, cc_addr, bcc_addr):
        for piece in re.split(r"[,;]", field):
            m_addr = re.search(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", piece)
            if m_addr:
                rcpts.append(m_addr.group(0))
    if not rcpts:
        raise RuntimeError("No valid recipient email address found.")

    S = _connect_smtp(acc)
    try:
        S.sendmail(acc["email_address"], rcpts, raw_msg)
    finally:
        try:
            S.quit()
        except Exception:
            pass

    # Best-effort copy to IMAP Sent folder
    try:
        M = _connect_imap(acc)
        try:
            sent_box = _find_folder_by_role(M, "sent")
            if sent_box:
                M.append(_quote_imap_box(sent_box), "(\\Seen)", None, raw_msg)
        finally:
            M.logout()
    except Exception:
        pass

    return {"ok": True, "sent": True, "recipients": len(rcpts)}


def _is_public_autoconfig_host(host):
    """Block private/loopback/link-local/unspecified/IPv4-mapped targets when fetching external config-v1.1.xml URLs."""
    import ipaddress
    h = str(host or "").strip().lower().rstrip(".")
    if not h or h in ("localhost", "localhost.localdomain", "metadata.google.internal", "metadata") or h.endswith((".local", ".localhost")):
        return False
    try:
        infos = socket.getaddrinfo(h, None, type=socket.SOCK_STREAM)
    except Exception:
        return False
    if not infos:
        return False
    for info in infos:
        ip_str = info[4][0]
        try:
            ip = _unwrap_ip(ipaddress.ip_address(ip_str))
            if (
                ip.is_private
                or ip.is_loopback
                or ip.is_link_local
                or ip.is_unspecified
                or ip.is_multicast
                or ip.is_reserved
            ):
                return False
        except ValueError:
            return False
    return True


def _map_autoconfig_sec(socket_type):
    st = str(socket_type or "").strip().upper()
    if st in ("SSL", "TLS", "SSL/TLS"):
        return "ssl"
    if st == "STARTTLS":
        return "starttls"
    return "none"


def _expand_autoconfig_user(tpl, email_addr):
    local_part, _, domain = email_addr.partition("@")
    val = str(tpl or "").strip()
    if not val:
        return email_addr
    return (
        val.replace("%EMAILADDRESS%", email_addr)
           .replace("%EMAILLOCALPART%", local_part)
           .replace("%EMAILDOMAIN%", domain)
    )


def parse_autoconfig_xml(xml_bytes, email_addr):
    import xml.etree.ElementTree as ET
    txt_chk = xml_bytes.replace(b"\x00", b"").lower() if isinstance(xml_bytes, bytes) else str(xml_bytes).lower().encode("utf-8")
    if b"<!entity" in txt_chk or b"<!doctype" in txt_chk:
        raise RuntimeError("XML entity/DOCTYPE declarations are forbidden.")
    root = ET.fromstring(xml_bytes)
    provider = root.find(".//emailProvider")
    if provider is None:
        return None

    display_name = ""
    for tag in ("displayShortName", "displayName"):
        el = provider.find(tag)
        if el is not None and (el.text or "").strip():
            display_name = el.text.strip()
            break

    sec_rank = {"ssl": 0, "starttls": 1, "none": 2}

    def pick_server(tag_name, want_type):
        cands = []
        for srv in provider.findall(tag_name):
            if (srv.attrib.get("type") or "").strip().lower() != want_type:
                continue
            host_el = srv.find("hostname")
            port_el = srv.find("port")
            sock_el = srv.find("socketType")
            user_el = srv.find("username")
            host = (host_el.text or "").strip() if host_el is not None else ""
            if not host:
                continue
            try:
                port = int((port_el.text or "0").strip()) if port_el is not None else 0
            except ValueError:
                port = 0
            sec = _map_autoconfig_sec(sock_el.text if sock_el is not None else "")
            user = _expand_autoconfig_user(user_el.text if user_el is not None else "", email_addr)
            cands.append((sec_rank.get(sec, 3), {"host": host, "port": port, "security": sec, "username": user}))
        if not cands:
            return None
        cands.sort(key=lambda x: x[0])
        return cands[0][1]

    imap_srv = pick_server("incomingServer", "imap")
    smtp_srv = pick_server("outgoingServer", "smtp")
    if not imap_srv and not smtp_srv:
        return None

    return {
        "provider_name": display_name,
        "imap_host": imap_srv["host"] if imap_srv else "",
        "imap_port": (imap_srv["port"] or (993 if (imap_srv["security"] == "ssl") else 143)) if imap_srv else 993,
        "imap_security": imap_srv["security"] if imap_srv else "ssl",
        "smtp_host": smtp_srv["host"] if smtp_srv else "",
        "smtp_port": (smtp_srv["port"] or (465 if (smtp_srv["security"] == "ssl") else 587)) if smtp_srv else 465,
        "smtp_security": smtp_srv["security"] if smtp_srv else "ssl",
        "login_user": (imap_srv["username"] if imap_srv else (smtp_srv["username"] if smtp_srv else email_addr)) or email_addr,
    }


def _build_safe_autoconfig_opener():
    import urllib.request, urllib.parse, urllib.error

    class _SafeRedirectHandler(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, req, fp, code, msg, headers, newurl):
            parsed = urllib.parse.urlparse(newurl)
            if parsed.scheme not in ("http", "https"):
                raise urllib.error.URLError("Blocked redirect scheme.")
            if parsed.port not in (None, 80, 443):
                raise urllib.error.URLError("Blocked redirect port.")
            if not _is_public_autoconfig_host(parsed.hostname):
                raise urllib.error.URLError("Blocked non-public redirect target.")
            return super().redirect_request(req, fp, code, msg, headers, newurl)

    return urllib.request.build_opener(_SafeRedirectHandler())


def mail_autoconfig(email_addr):
    import urllib.request, urllib.parse
    email_clean = str(email_addr or "").strip()
    if not re.match(r"^[^@\s]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$", email_clean):
        raise RuntimeError("Enter a valid email address first (e.g. user@domain.com).")
    _, _, domain = email_clean.partition("@")
    domain = domain.lower().strip(".")
    q_email = urllib.parse.quote(email_clean, safe="")

    candidates = [
        (f"autoconfig.{domain}", f"https://autoconfig.{domain}/mail/config-v1.1.xml?emailaddress={q_email}"),
        (domain, f"https://{domain}/.well-known/autoconfig/mail/config-v1.1.xml?emailaddress={q_email}"),
        (f"autoconfig.{domain}", f"http://autoconfig.{domain}/mail/config-v1.1.xml?emailaddress={q_email}"),
        ("autoconfig.thunderbird.net", f"https://autoconfig.thunderbird.net/v1.1/{urllib.parse.quote(domain, safe='')}"),
    ]

    opener = _build_safe_autoconfig_opener()
    tried = []
    for host, url in candidates:
        tried.append(url)
        if not _is_public_autoconfig_host(host):
            continue
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "IsrBox-IsrMail/1.0"})
            with opener.open(req, timeout=5) as resp:
                if getattr(resp, "status", 200) >= 400:
                    continue
                raw = resp.read(256 * 1024)
            parsed = parse_autoconfig_xml(raw, email_clean)
            if parsed:
                parsed["source_url"] = url
                return {"found": True, "profile": parsed}
        except Exception:
            continue

    return {"found": False, "tried": tried}


def mail_folder_action(conn, username, account_id, folder, op):
    op = str(op or "").strip().lower()
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=False)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")
        if op == "mark_all_read":
            styp, sdata = M.uid("SEARCH", None, "UNSEEN")
            uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
            if uids:
                M.uid("STORE", b",".join(uids).decode("ascii"), "+FLAGS.SILENT", "(\\Seen)")
            return {"ok": True, "count": len(uids)}
        elif op == "empty_folder":
            role = _detect_folder_role(folder, "")
            if role not in ("trash", "junk"):
                raise RuntimeError("Empty folder is only allowed for Trash or Spam/Junk folders.")
            styp, sdata = M.uid("SEARCH", None, "ALL")
            uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
            if uids:
                M.uid("STORE", b",".join(uids).decode("ascii"), "+FLAGS.SILENT", "(\\Deleted)")
                M.expunge()
            return {"ok": True, "count": len(uids)}
        raise RuntimeError(f"Unsupported folder action: {op}")
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_get_raw_eml(conn, username, account_id, folder, uid):
    if not re.match(r"^\d+$", str(uid or "")):
        raise RuntimeError("Invalid message UID.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=True)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")
        ftyp, fdata = M.uid("FETCH", str(uid), "(RFC822)")
        if ftyp != "OK" or not fdata or not isinstance(fdata[0], tuple):
            raise RuntimeError("Message not found.")
        raw = fdata[0][1]
        preview = raw[:120000].decode("utf-8", errors="replace")
        return {"raw": preview, "truncated": len(raw) > 120000, "size": len(raw)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_stage_eml_download(conn, username, account_id, folder, uid):
    if not re.match(r"^\d+$", str(uid or "")):
        raise RuntimeError("Invalid message UID.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=True)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")
        ftyp, fdata = M.uid("FETCH", str(uid), "(RFC822)")
        if ftyp != "OK" or not fdata or not isinstance(fdata[0], tuple):
            raise RuntimeError("Message not found.")
        raw = fdata[0][1]
        msg = BytesParser(policy=policy.default).parsebytes(raw)
        subj = _decode_mime_header(msg.get("Subject")) or f"message_{uid}"
        clean_subj = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", subj).strip(" .")[:80] or f"message_{uid}"
        os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
        staged = os.path.join(UPLOAD_TMP_DIR, "mail_" + os.urandom(12).hex() + ".eml")
        with open(staged, "wb") as f:
            f.write(raw)
        try:
            os.chown(staged, pwd.getpwnam("www-data").pw_uid, grp.getgrnam("www-data").gr_gid)
            os.chmod(staged, 0o640)
        except Exception:
            pass
        return {"path": staged, "name": clean_subj + ".eml", "content_type": "message/rfc822", "size": len(raw)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_list_contacts(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, name, email, phone, company, category, birthday, notes "
            "FROM mail_contacts WHERE username=%s ORDER BY name ASC, email ASC",
            (username,),
        )
        rows = cur.fetchall()
    return {"contacts": rows}


def mail_save_contact(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    cid = d.get("id")
    email_addr = str(d.get("email") or "").strip().lower()
    if not email_addr or "@" not in email_addr or len(email_addr) > 250:
        raise RuntimeError("Invalid contact email address.")
    name = str(d.get("name") or email_addr.split("@")[0]).strip()[:120]
    phone = str(d.get("phone") or "").strip()[:64]
    company = str(d.get("company") or "").strip()[:120]
    category = str(d.get("category") or "").strip()[:64]
    birthday = str(d.get("birthday") or "").strip()[:16]
    notes = str(d.get("notes") or "").strip()[:500]
    with conn.cursor() as cur:
        if cid:
            cur.execute(
                "UPDATE mail_contacts SET name=%s, email=%s, phone=%s, company=%s, category=%s, birthday=%s, notes=%s "
                "WHERE id=%s AND username=%s",
                (name, email_addr, phone, company, category, birthday, notes, int(cid), username),
            )
            new_id = int(cid)
        else:
            cur.execute(
                "INSERT INTO mail_contacts (username, name, email, phone, company, category, birthday, notes) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s) "
                "ON DUPLICATE KEY UPDATE name=VALUES(name), phone=VALUES(phone), company=VALUES(company), "
                "category=VALUES(category), birthday=VALUES(birthday), notes=VALUES(notes)",
                (username, name, email_addr, phone, company, category, birthday, notes),
            )
            new_id = cur.lastrowid
    return {"id": new_id}


def mail_delete_contact(conn, username, contact_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_contacts WHERE id=%s AND username=%s", (int(contact_id), username))
    return {"ok": True}


def mail_list_events(conn, username, start_from="", end_to=""):
    with conn.cursor() as cur:
        if start_from and end_to:
            cur.execute(
                "SELECT id, title, start_dt, end_dt, all_day, location, category, description "
                "FROM mail_events WHERE username=%s AND end_dt >= %s AND start_dt <= %s ORDER BY start_dt ASC",
                (username, str(start_from)[:32], str(end_to)[:32]),
            )
        else:
            cur.execute(
                "SELECT id, title, start_dt, end_dt, all_day, location, category, description "
                "FROM mail_events WHERE username=%s ORDER BY start_dt ASC LIMIT 500",
                (username,),
            )
        rows = cur.fetchall()
    return {"events": rows}


def mail_save_event(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    eid = d.get("id")
    title = str(d.get("title") or "").strip()[:200]
    if not title:
        raise RuntimeError("Event title is required.")
    start_dt = str(d.get("start_dt") or "").strip()[:32]
    end_dt = str(d.get("end_dt") or start_dt).strip()[:32]
    if not start_dt:
        raise RuntimeError("Start date/time is required.")
    all_day = 1 if d.get("all_day") else 0
    location = str(d.get("location") or "").strip()[:255]
    cat = str(d.get("category") or "blue").strip().lower()
    if cat not in ("blue", "green", "amber", "red", "purple"):
        cat = "blue"
    desc = str(d.get("description") or "").strip()[:4000]
    with conn.cursor() as cur:
        if eid:
            cur.execute(
                "UPDATE mail_events SET title=%s, start_dt=%s, end_dt=%s, all_day=%s, location=%s, category=%s, description=%s "
                "WHERE id=%s AND username=%s",
                (title, start_dt, end_dt, all_day, location, cat, desc, int(eid), username),
            )
            new_id = int(eid)
        else:
            cur.execute(
                "INSERT INTO mail_events (username, title, start_dt, end_dt, all_day, location, category, description) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
                (username, title, start_dt, end_dt, all_day, location, cat, desc),
            )
            new_id = cur.lastrowid
    return {"id": new_id}


def mail_delete_event(conn, username, event_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_events WHERE id=%s AND username=%s", (int(event_id), username))
    return {"ok": True}

