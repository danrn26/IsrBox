import os, re, ssl, json, hmac, hashlib, base64, socket, shutil, imaplib, smtplib, subprocess, mimetypes, pwd, grp, html
from datetime import datetime, timezone
from urllib.parse import urlparse, parse_qs, unquote
from email import policy
from email.parser import BytesParser
from email.header import decode_header, make_header
from email.message import EmailMessage
from email.utils import parsedate_to_datetime, formatdate, make_msgid

APP_DIR = "/opt/samba-manager"
MAIL_KEY_FILE = f"{APP_DIR}/config/mail.key"
UPLOAD_TMP_DIR = f"{APP_DIR}/tmp"
MAIL_QUEUE_DIR = f"{APP_DIR}/data/mail_queue"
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
            "SELECT id, label, color, display_name, email_address, aliases, imap_host, imap_port, imap_security, "
            "smtp_host, smtp_port, smtp_security, login_user, signature, signature_html, alias_signatures, allow_self_signed, "
            "cache_enabled, sync_days, sync_interval_min, cache_att_max_mb, last_sync_at, last_sync_status, last_sync_error "
            "FROM mail_accounts WHERE username=%s ORDER BY id ASC",
            (username,),
        )
        rows = cur.fetchall()
    for r in rows:
        if hasattr(r.get("last_sync_at"), "strftime"):
            r["last_sync_at"] = r["last_sync_at"].strftime("%Y-%m-%d %H:%M:%S")
    return {"accounts": rows}


def _sanitize_hex_color(val, default="#38bdf8"):
    s = str(val or "").strip()
    return s if re.match(r"^#[0-9a-fA-F]{6}$", s) else default


def mail_save_account(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    acc_id = d.get("id")
    email_addr = str(d.get("email_address") or "").strip()
    if not email_addr or "@" not in email_addr or len(email_addr) > 250:
        raise RuntimeError("Invalid email address.")
    label = str(d.get("label") or email_addr).strip()[:120]
    color = _sanitize_hex_color(d.get("color"), "#38bdf8")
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
    signature_html = str(d.get("signature_html") or "")[:200000]
    alias_sigs_raw = d.get("alias_signatures")
    if isinstance(alias_sigs_raw, dict):
        alias_signatures = json.dumps(alias_sigs_raw, ensure_ascii=False)[:60000]
    else:
        alias_signatures = str(alias_sigs_raw or "")[:60000]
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
                "UPDATE mail_accounts SET label=%s, color=%s, display_name=%s, email_address=%s, aliases=%s, "
                "imap_host=%s, imap_port=%s, imap_security=%s, smtp_host=%s, smtp_port=%s, "
                "smtp_security=%s, login_user=%s, password_enc=%s, signature=%s, signature_html=%s, "
                "alias_signatures=%s, allow_self_signed=%s "
                "WHERE id=%s AND username=%s",
                (label, color, display_name, email_addr, aliases, imap_host, imap_port, imap_sec, smtp_host,
                 smtp_port, smtp_sec, login_user, enc_pass, signature, signature_html, alias_signatures,
                 allow_ss, int(acc_id), username),
            )
        new_id = int(acc_id)
    else:
        if not raw_pass:
            raise RuntimeError("Password is required for a new mail account.")
        enc_pass = encrypt_secret(raw_pass)
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO mail_accounts (username, label, color, display_name, email_address, aliases, "
                "imap_host, imap_port, imap_security, smtp_host, smtp_port, smtp_security, "
                "login_user, password_enc, signature, signature_html, alias_signatures, allow_self_signed) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (username, label, color, display_name, email_addr, aliases, imap_host, imap_port, imap_sec,
                 smtp_host, smtp_port, smtp_sec, login_user, enc_pass, signature, signature_html,
                 alias_signatures, allow_ss),
            )
            new_id = cur.lastrowid
        try:
            ensure_mail_queue_timer()
        except Exception:
            pass
    return {"id": new_id}


def mail_delete_account(conn, username, account_id):
    acc_id = int(account_id)
    try:
        import mail_cache as mc
        mc.purge_account_cache(conn, username, acc_id)
        with conn.cursor() as cur:
            cur.execute("SELECT attachments_json FROM mail_offline_queue WHERE username=%s AND account_id=%s", (username, acc_id))
            for r in cur.fetchall():
                mc._unlink_queue_files(r.get("attachments_json"))
            cur.execute("DELETE FROM mail_offline_queue WHERE username=%s AND account_id=%s", (username, acc_id))
    except Exception:
        pass
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_accounts WHERE id=%s AND username=%s", (acc_id, username))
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


def _get_imap_quota(M):
    try:
        typ, data = M.getquotaroot("INBOX")
        if typ == "OK" and data:
            joined = " ".join(
                (x.decode("utf-8", errors="replace") if isinstance(x, bytes) else str(x))
                for part in data
                for x in (part if isinstance(part, (list, tuple)) else [part])
                if x
            )
            m = re.search(r"STORAGE\s+(\d+)\s+(\d+)", joined, re.I)
            if m:
                used_kb = int(m.group(1))
                limit_kb = int(m.group(2))
                pct = round((used_kb / limit_kb) * 100, 1) if limit_kb > 0 else 0.0
                return {"used_kb": used_kb, "limit_kb": limit_kb, "pct": min(100.0, pct)}
    except Exception:
        pass
    return None


def _get_imap_delimiter(M):
    try:
        typ, data = M.list("", "")
        if typ == "OK" and data:
            for item in data:
                line = item.decode("utf-8", errors="replace") if isinstance(item, bytes) else str(item)
                m = re.match(r'^\([^)]*\)\s+"([^"]+)"', line)
                if m:
                    return m.group(1)
    except Exception:
        pass
    return "/"


def mail_list_folders(conn, username, account_id, force_sync=False):
    import mail_cache as mc
    acc = _get_account_row(conn, username, account_id, with_password=True)
    if acc.get("cache_enabled"):
        if not force_sync:
            cached = mc.get_cached_folders(conn, username, acc)
            if cached:
                return cached
        # First time or explicit sync: try quick sync then return cached folders
        sync_res = mc.sync_account(conn, username, acc["id"], full=False, quick=True)
        acc = _get_account_row(conn, username, account_id, with_password=False)
        cached = mc.get_cached_folders(conn, username, acc)
        if cached:
            if not sync_res.get("ok") and sync_res.get("offline"):
                cached["offline"] = True
            return cached
        if not sync_res.get("ok"):
            raise RuntimeError(sync_res.get("error") or "Cannot fetch folders.")
    M = _connect_imap(acc)
    try:
        return {
            "folders": _list_folders_on_conn(M),
            "quota": _get_imap_quota(M),
            "local_quota": mc.get_user_unified_quota(conn, username),
            "delimiter": _get_imap_delimiter(M),
            "cached": False,
        }
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_create_folder(conn, username, account_id, folder_name, parent_folder=""):
    clean = re.sub(r"[\r\n\x00]", "", str(folder_name or "")).strip()
    if not clean or len(clean) > 120:
        raise RuntimeError("Invalid folder name.")
    parent_clean = re.sub(r"[\r\n\x00]", "", str(parent_folder or "")).strip()
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        delim = _get_imap_delimiter(M)
        if parent_clean:
            full_name = f"{parent_clean}{delim}{_encode_imap_utf7(clean)}"
        else:
            full_name = _encode_imap_utf7(clean)
        typ, data = M.create(_quote_imap_box(full_name))
        if typ != "OK":
            raise RuntimeError(f"Cannot create folder: {data}")
        try:
            M.subscribe(_quote_imap_box(full_name))
        except Exception:
            pass
        folders = _list_folders_on_conn(M)
        if acc.get("cache_enabled"):
            try:
                with conn.cursor() as cur:
                    for f in folders:
                        cur.execute(
                            """INSERT INTO mail_cache_folders (username, account_id, folder, display_name, role, unseen_count)
                               VALUES (%s,%s,%s,%s,%s,%s)
                               ON DUPLICATE KEY UPDATE display_name=VALUES(display_name), role=VALUES(role)""",
                            (username, int(acc["id"]), f["name"], f["display"], f["role"], int(f.get("unseen") or 0)),
                        )
            except Exception:
                pass
        return {"ok": True, "folders": folders, "quota": _get_imap_quota(M)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_rename_folder(conn, username, account_id, old_folder, new_folder):
    old_clean = re.sub(r"[\r\n\x00]", "", str(old_folder or "")).strip()
    new_clean = re.sub(r"[\r\n\x00]", "", str(new_folder or "")).strip()
    if not old_clean or not new_clean or len(new_clean) > 120:
        raise RuntimeError("Invalid folder name.")
    if old_clean.lower() == "inbox":
        raise RuntimeError("Cannot rename INBOX.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        enc_new = _encode_imap_utf7(new_clean)
        typ, data = M.rename(_quote_imap_box(old_clean), _quote_imap_box(enc_new))
        if typ != "OK":
            raise RuntimeError(f"Cannot rename folder: {data}")
        try:
            M.unsubscribe(_quote_imap_box(old_clean))
            M.subscribe(_quote_imap_box(enc_new))
        except Exception:
            pass
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_msg_tags SET folder=%s WHERE username=%s AND account_id=%s AND folder=%s",
                (enc_new, username, int(account_id), old_clean),
            )
            cur.execute(
                "UPDATE mail_snoozes SET folder=%s WHERE username=%s AND account_id=%s AND folder=%s",
                (enc_new, username, int(account_id), old_clean),
            )
            if acc.get("cache_enabled"):
                cur.execute(
                    "UPDATE mail_cache_folders SET folder=%s, display_name=%s WHERE username=%s AND account_id=%s AND folder=%s",
                    (enc_new, new_clean, username, int(account_id), old_clean),
                )
                cur.execute(
                    "UPDATE mail_cache_messages SET folder=%s WHERE username=%s AND account_id=%s AND folder=%s",
                    (enc_new, username, int(account_id), old_clean),
                )
                cur.execute(
                    "UPDATE mail_cache_attachments SET folder=%s WHERE username=%s AND account_id=%s AND folder=%s",
                    (enc_new, username, int(account_id), old_clean),
                )
        return {"ok": True, "folders": _list_folders_on_conn(M), "quota": _get_imap_quota(M)}
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_delete_folder(conn, username, account_id, folder):
    import mail_cache as mc
    clean = re.sub(r"[\r\n\x00]", "", str(folder or "")).strip()
    if not clean or clean.lower() == "inbox":
        raise RuntimeError("Cannot delete INBOX.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    M = _connect_imap(acc)
    try:
        try:
            M.unsubscribe(_quote_imap_box(clean))
        except Exception:
            pass
        typ, data = M.delete(_quote_imap_box(clean))
        if typ != "OK":
            raise RuntimeError(f"Cannot delete folder: {data}")
        if acc.get("cache_enabled"):
            try:
                mc._delete_cached_folder_messages(conn, username, int(account_id), clean)
            except Exception:
                pass
        with conn.cursor() as cur:
            cur.execute(
                "DELETE FROM mail_msg_tags WHERE username=%s AND account_id=%s AND folder=%s",
                (username, int(account_id), clean),
            )
            if acc.get("cache_enabled"):
                cur.execute(
                    "DELETE FROM mail_cache_folders WHERE username=%s AND account_id=%s AND folder=%s",
                    (username, int(account_id), clean),
                )
        return {"ok": True, "folders": _list_folders_on_conn(M), "quota": _get_imap_quota(M)}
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


_IMAP_MONTHS = ("", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _iso_to_imap_date(iso_str):
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", str(iso_str or "").strip())
    if not m:
        return ""
    yr, mo, dy = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if not (1 <= mo <= 12 and 1 <= dy <= 31):
        return ""
    return f"{dy:02d}-{_IMAP_MONTHS[mo]}-{yr}"


def _normalize_thread_key(subject, msg_id="", in_reply_to="", references=""):
    refs = re.findall(r"<[^>]+>", str(references or ""))
    if refs:
        return refs[0].lower()
    irt = re.findall(r"<[^>]+>", str(in_reply_to or ""))
    if irt:
        return irt[0].lower()
    norm_subj = re.sub(r"^(?:\s*(?:re|fwd|fw|tr|aw|sv|r)\s*:\s*)+", "", str(subject or "").strip(), flags=re.I).strip().lower()
    if norm_subj and norm_subj != "(sans objet)":
        return "subj:" + norm_subj[:140]
    mid = re.findall(r"<[^>]+>", str(msg_id or ""))
    return mid[0].lower() if mid else ("subj:" + norm_subj[:140])


def _load_msg_meta_maps(conn, username, account_ids=None):
    tags_map = {}
    snooze_map = {}
    with conn.cursor() as cur:
        if account_ids:
            placeholders = ",".join(["%s"] * len(account_ids))
            cur.execute(
                f"SELECT mt.account_id, mt.folder, mt.uid, t.id AS tag_id, t.name, t.color "
                f"FROM mail_msg_tags mt JOIN mail_tags t ON t.id = mt.tag_id "
                f"WHERE mt.username=%s AND mt.account_id IN ({placeholders})",
                [username] + [int(x) for x in account_ids],
            )
        else:
            cur.execute(
                "SELECT mt.account_id, mt.folder, mt.uid, t.id AS tag_id, t.name, t.color "
                "FROM mail_msg_tags mt JOIN mail_tags t ON t.id = mt.tag_id WHERE mt.username=%s",
                (username,),
            )
        for r in cur.fetchall():
            k = (int(r["account_id"]), str(r["folder"]), str(r["uid"]))
            tags_map.setdefault(k, []).append({"id": int(r["tag_id"]), "name": r["name"], "color": r["color"]})

        cur.execute(
            "SELECT id, account_id, folder, uid, remind_at, status FROM mail_snoozes "
            "WHERE username=%s AND status IN ('pending','due')",
            (username,),
        )
        for r in cur.fetchall():
            k = (int(r["account_id"]), str(r["folder"]), str(r["uid"]))
            ra = r["remind_at"]
            snooze_map[k] = {
                "id": int(r["id"]),
                "remind_at": ra.strftime("%Y-%m-%d %H:%M") if hasattr(ra, "strftime") else str(ra)[:16],
                "status": r["status"],
            }
    return tags_map, snooze_map


def _build_imap_search_criteria(query="", filter_mode="all", adv=None):
    adv = adv or {}
    criteria = []
    if filter_mode == "unread":
        criteria.append("UNSEEN")
    elif filter_mode == "starred":
        criteria.append("FLAGGED")
    elif filter_mode == "attachments" or adv.get("has_att"):
        criteria.append('HEADER Content-Type "multipart/mixed"')

    def _clean_term(v):
        return re.sub(r'[\\"\r\n\x00]', "", str(v or "").strip())[:120]

    q_from = _clean_term(adv.get("from"))
    q_to = _clean_term(adv.get("to"))
    q_subj = _clean_term(adv.get("subject"))
    q_since = _iso_to_imap_date(adv.get("since"))
    q_before = _iso_to_imap_date(adv.get("before"))

    if q_from:
        criteria.append(f'FROM "{q_from}"')
    if q_to:
        criteria.append(f'TO "{q_to}"')
    if q_subj:
        criteria.append(f'SUBJECT "{q_subj}"')
    if q_since:
        criteria.append(f"SINCE {q_since}")
    if q_before:
        criteria.append(f"BEFORE {q_before}")

    safe_q = _clean_term(query)
    if safe_q:
        try:
            safe_q.encode("ascii")
            criteria.append(f'OR OR SUBJECT "{safe_q}" FROM "{safe_q}" TEXT "{safe_q}"')
        except UnicodeEncodeError:
            criteria.append(f'TEXT "{safe_q}"')
    if not criteria:
        criteria = ["ALL"]
    return " ".join(criteria)


def _fetch_headers_for_uids(M, slice_uids, acc, folder_name, tags_map, snooze_map):
    messages = []
    if not slice_uids:
        return messages
    uid_seq = ",".join(u.decode("ascii") if isinstance(u, bytes) else str(u) for u in slice_uids)
    ftyp, fdata = M.uid(
        "FETCH",
        uid_seq,
        "(UID FLAGS RFC822.SIZE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM TO DATE CONTENT-TYPE X-PRIORITY IMPORTANCE MESSAGE-ID IN-REPLY-TO REFERENCES)])",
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
            fl_low = (m_fl.group(1) if m_fl else "").lower()

            msg = BytesParser(policy=policy.default).parsebytes(raw_hdrs)
            ctype = str(msg.get("Content-Type") or "").lower()
            xprio = str(msg.get("X-Priority") or "").strip()
            imp = str(msg.get("Importance") or "").strip().lower()
            high_prio = xprio.startswith(("1", "2")) or imp == "high"
            subj = _decode_mime_header(msg.get("Subject")) or "(Sans objet)"
            mid = str(msg.get("Message-ID") or "").strip()
            irt = str(msg.get("In-Reply-To") or "").strip()
            refs = str(msg.get("References") or "").strip()
            key = (int(acc["id"]), str(folder_name), uid_str)
            messages.append({
                "uid": uid_str,
                "account_id": int(acc["id"]),
                "account_label": acc.get("label") or acc.get("email_address") or "",
                "account_color": acc.get("color") or "#38bdf8",
                "folder": folder_name,
                "subject": subj,
                "from": _decode_mime_header(msg.get("From")),
                "to": _decode_mime_header(msg.get("To")),
                "date": _parse_date_iso(msg.get("Date")),
                "size": size_b,
                "seen": "\\seen" in fl_low,
                "starred": "\\flagged" in fl_low,
                "answered": "\\answered" in fl_low,
                "high_priority": high_prio,
                "has_attachments": "multipart/mixed" in ctype or "multipart/related" in ctype,
                "message_id": mid,
                "in_reply_to": irt,
                "thread_key": _normalize_thread_key(subj, mid, irt, refs),
                "tags": tags_map.get(key, []),
                "snooze": snooze_map.get(key),
            })
        order_map = {
            (u.decode("ascii") if isinstance(u, bytes) else str(u)): idx
            for idx, u in enumerate(slice_uids)
        }
        messages.sort(key=lambda m: order_map.get(m["uid"], 999999))
    return messages


def mail_list_messages(conn, username, account_id, folder="INBOX", page=1, limit=30, query="", filter_mode="all", adv_json=""):
    import mail_cache as mc
    acc = _get_account_row(conn, username, account_id, with_password=True)
    page = max(1, int(page or 1))
    limit = max(5, min(80, int(limit or 30)))
    folder = str(folder or "INBOX")
    query = str(query or "").strip()
    filter_mode = str(filter_mode or "all").lower()
    try:
        adv = json.loads(adv_json) if adv_json else {}
        if not isinstance(adv, dict):
            adv = {}
    except Exception:
        adv = {}

    tag_filter_id = int(adv.get("tag_id") or 0) if str(adv.get("tag_id") or "").isdigit() else 0
    all_folders = bool(adv.get("all_folders"))

    if acc.get("cache_enabled"):
        # Check if this folder (or account) has ever been synced; if not, do a fast initial sync
        with conn.cursor() as cur:
            if all_folders or tag_filter_id > 0:
                cur.execute(
                    "SELECT COUNT(*) AS c FROM mail_cache_folders WHERE username=%s AND account_id=%s AND last_sync_at IS NOT NULL",
                    (username, int(acc["id"])),
                )
            else:
                cur.execute(
                    "SELECT COUNT(*) AS c FROM mail_cache_folders WHERE username=%s AND account_id=%s AND folder=%s AND last_sync_at IS NOT NULL",
                    (username, int(acc["id"]), folder),
                )
            synced_c = int((cur.fetchone() or {}).get("c") or 0)
        if synced_c == 0:
            mc.sync_account(conn, username, acc["id"], full=False, quick=True, target_folder="" if (all_folders or tag_filter_id > 0) else folder)
            acc = _get_account_row(conn, username, account_id, with_password=False)
        return mc.query_cached_messages(
            conn, username, [acc], folder=folder, page=page, limit=limit,
            query=query, filter_mode=filter_mode, adv=adv, unified=False,
        )

    tags_map, snooze_map = _load_msg_meta_maps(conn, username, [acc["id"]])

    M = _connect_imap(acc)
    try:
        search_str = _build_imap_search_criteria(query, filter_mode, adv)

        # Tag-filtered view (can span folders cleanly)
        if tag_filter_id > 0:
            with conn.cursor() as cur:
                cur.execute(
                    "SELECT folder, uid FROM mail_msg_tags WHERE username=%s AND account_id=%s AND tag_id=%s ORDER BY created_at DESC LIMIT 200",
                    (username, int(acc["id"]), tag_filter_id),
                )
                tagged_rows = cur.fetchall()
            by_folder = {}
            for r in tagged_rows:
                by_folder.setdefault(r["folder"], []).append(str(r["uid"]))
            all_msgs = []
            for f_name, f_uids in by_folder.items():
                try:
                    typ, _ = M.select(_quote_imap_box(f_name), readonly=True)
                    if typ != "OK":
                        continue
                    all_msgs.extend(_fetch_headers_for_uids(M, f_uids[:80], acc, f_name, tags_map, snooze_map))
                except Exception:
                    continue
            all_msgs.sort(key=lambda x: x.get("date") or "", reverse=True)
            total = len(all_msgs)
            start = (page - 1) * limit
            return {"folder": folder, "page": page, "limit": limit, "total": total, "messages": all_msgs[start:start + limit]}

        # Multi-folder search
        if all_folders:
            folders = _list_folders_on_conn(M)
            all_msgs = []
            for f in folders[:15]:
                if f["role"] in ("trash", "junk") and not query:
                    continue
                try:
                    typ, _ = M.select(_quote_imap_box(f["name"]), readonly=True)
                    if typ != "OK":
                        continue
                    styp, sdata = M.uid("SEARCH", None, search_str)
                    uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
                    if not uids:
                        continue
                    uids.reverse()
                    all_msgs.extend(_fetch_headers_for_uids(M, uids[:25], acc, f["name"], tags_map, snooze_map))
                except Exception:
                    continue
            all_msgs.sort(key=lambda x: x.get("date") or "", reverse=True)
            total = len(all_msgs)
            start = (page - 1) * limit
            return {"folder": "__ALL__", "page": page, "limit": limit, "total": total, "messages": all_msgs[start:start + limit]}

        # Single folder search/list
        typ, _ = M.select(_quote_imap_box(folder), readonly=True)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")

        try:
            styp, sdata = M.uid("SEARCH", None, search_str)
        except Exception:
            styp, sdata = M.uid("SEARCH", None, "ALL")

        uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
        uids.reverse()  # newest first
        total = len(uids)
        start = (page - 1) * limit
        slice_uids = uids[start:start + limit]
        messages = _fetch_headers_for_uids(M, slice_uids, acc, folder, tags_map, snooze_map)

        return {
            "folder": folder,
            "page": page,
            "limit": limit,
            "total": total,
            "messages": messages,
            "cached": False,
        }
    finally:
        try:
            M.logout()
        except Exception:
            pass


def mail_list_unified(conn, username, page=1, limit=30, query="", filter_mode="all", adv_json=""):
    import mail_cache as mc
    page = max(1, int(page or 1))
    limit = max(5, min(80, int(limit or 30)))
    try:
        adv = json.loads(adv_json) if adv_json else {}
        if not isinstance(adv, dict):
            adv = {}
    except Exception:
        adv = {}
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_accounts WHERE username=%s ORDER BY id ASC", (username,))
        accs = cur.fetchall()
    if not accs:
        return {"folder": "INBOX", "page": page, "limit": limit, "total": 0, "messages": [], "errors": []}

    # Fast path: if all accounts have cache_enabled, ensure unsynced ones do a quick sync then serve directly from MariaDB
    cached_accs = [a for a in accs if a.get("cache_enabled")]
    live_accs = [a for a in accs if not a.get("cache_enabled")]

    if cached_accs and not live_accs:
        for a in cached_accs:
            if not a.get("last_sync_at"):
                mc.sync_account(conn, username, a["id"], full=False, quick=True, target_folder="INBOX")
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM mail_accounts WHERE username=%s ORDER BY id ASC", (username,))
            accs = cur.fetchall()
        return mc.query_cached_messages(
            conn, username, accs, folder="INBOX", page=page, limit=limit,
            query=query, filter_mode=filter_mode, adv=adv, unified=True,
        )

    tags_map, snooze_map = _load_msg_meta_maps(conn, username, [a["id"] for a in accs])
    search_str = _build_imap_search_criteria(query, filter_mode, adv)
    per_acc_cap = max(25, limit)
    merged = []
    errors = []
    if cached_accs:
        for a in cached_accs:
            if not a.get("last_sync_at"):
                mc.sync_account(conn, username, a["id"], full=False, quick=True, target_folder="INBOX")
        c_res = mc.query_cached_messages(
            conn, username, cached_accs, folder="INBOX", page=1, limit=80,
            query=query, filter_mode=filter_mode, adv=adv, unified=True,
        )
        merged.extend(c_res.get("messages") or [])
    for acc in live_accs:
        M = None
        try:
            acc["password"] = decrypt_secret(acc["password_enc"])
            M = _connect_imap(acc)
            typ, _ = M.select(_quote_imap_box("INBOX"), readonly=True)
            if typ != "OK":
                continue
            try:
                styp, sdata = M.uid("SEARCH", None, search_str)
            except Exception:
                styp, sdata = M.uid("SEARCH", None, "ALL")
            uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
            uids.reverse()
            slice_uids = uids[:per_acc_cap]
            merged.extend(_fetch_headers_for_uids(M, slice_uids, acc, "INBOX", tags_map, snooze_map))
        except Exception as e:
            errors.append({"account_id": int(acc["id"]), "label": acc.get("label") or acc.get("email_address"), "error": _format_safe_mail_error(e)})
        finally:
            if M:
                try:
                    M.logout()
                except Exception:
                    pass
    merged.sort(key=lambda m: m.get("date") or "", reverse=True)
    total = len(merged)
    start = (page - 1) * limit
    return {
        "folder": "INBOX",
        "unified": True,
        "page": page,
        "limit": limit,
        "total": total,
        "messages": merged[start:start + limit],
        "errors": errors,
    }


def _extract_email_domain(addr):
    m = re.search(r"[\w.+-]+@([\w.-]+\.[a-zA-Z]{2,})", str(addr or ""))
    return m.group(1).lower() if m else ""


def _analyze_mail_security(msg, body_html=""):
    auth_hdr = " ".join(str(x) for x in (msg.get_all("Authentication-Results") or []))
    spf_hdr = " ".join(str(x) for x in (msg.get_all("Received-SPF") or []))
    has_dkim_sig = bool(msg.get("DKIM-Signature"))
    auth_low = auth_hdr.lower()

    def _pick(proto):
        m = re.search(rf"\b{proto}\s*=\s*(pass|fail|softfail|neutral|none|temperror|permerror)", auth_low)
        return m.group(1) if m else ""

    spf = _pick("spf")
    if not spf and spf_hdr:
        m = re.match(r"^\s*(pass|fail|softfail|neutral|none)", spf_hdr.lower())
        if m:
            spf = m.group(1)
    dkim = _pick("dkim") or ("present" if has_dkim_sig else "")
    dmarc = _pick("dmarc")

    warnings = []
    if spf in ("fail", "softfail"):
        warnings.append(f"SPF {spf}")
    if dkim == "fail":
        warnings.append("DKIM fail")
    if dmarc == "fail":
        warnings.append("DMARC fail")

    from_hdr = _decode_mime_header(msg.get("From"))
    ret_path = _decode_mime_header(msg.get("Return-Path"))
    reply_to = _decode_mime_header(msg.get("Reply-To"))
    from_dom = _extract_email_domain(from_hdr)
    reply_dom = _extract_email_domain(reply_to)
    if from_dom and reply_dom and from_dom != reply_dom and not reply_dom.endswith("." + from_dom):
        warnings.append(f"Reply-To différent ({reply_dom} ≠ {from_dom})")

    # Detect display-name spoofing (an email address inside From display name that doesn't match actual address)
    m_spoof = re.search(r"([\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}).*<([\w.+-]+@[\w.-]+\.[a-zA-Z]{2,})>", from_hdr)
    if m_spoof and m_spoof.group(1).lower() != m_spoof.group(2).lower():
        warnings.append("Usurpation potentielle du nom d'expéditeur")

    # Detect deceptive links where visible text is a URL pointing to another domain
    if body_html:
        for href, text in re.findall(r'<a[^>]+href=["\'](https?://[^"\']+)["\'][^>]*>(.*?)</a>', body_html, flags=re.I | re.S)[:40]:
            clean_txt = re.sub(r"<[^>]+>", "", text).strip()
            if re.match(r"^https?://", clean_txt, re.I):
                try:
                    h_dom = (urlparse(href).hostname or "").lower()
                    t_dom = (urlparse(clean_txt).hostname or "").lower()
                    if h_dom and t_dom and h_dom != t_dom and not h_dom.endswith("." + t_dom):
                        warnings.append(f"Lien trompeur détecté ({t_dom} → {h_dom})")
                        break
                except Exception:
                    pass

    if dmarc == "fail" or spf == "fail" or dkim == "fail" or any("Usurpation" in w or "trompeur" in w for w in warnings):
        level = "danger"
    elif warnings:
        level = "warn"
    elif spf == "pass" and (dkim == "pass" or dmarc == "pass"):
        level = "ok"
    elif spf == "pass" or dkim == "pass" or dmarc == "pass":
        level = "ok"
    else:
        level = "unknown"

    return {
        "level": level,
        "spf": spf or "n/a",
        "dkim": dkim or "n/a",
        "dmarc": dmarc or "n/a",
        "return_path": ret_path,
        "warnings": warnings,
    }


def _parse_list_unsubscribe(msg):
    raw = str(msg.get("List-Unsubscribe") or "").strip()
    if not raw:
        return None
    urls = re.findall(r"<(https?://[^>]+)>", raw, flags=re.I)
    mailtos = re.findall(r"<(mailto:[^>]+)>", raw, flags=re.I)
    if not urls and not mailtos:
        return None
    return {
        "http_url": urls[0] if urls else "",
        "mailto": mailtos[0] if mailtos else "",
        "one_click": bool(msg.get("List-Unsubscribe-Post")),
    }


def _extract_message_parts(msg):
    html_parts = []
    text_parts = []
    attachments = []
    ics_texts = []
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

            if (ctype in ("text/calendar", "application/ics") or (fname and fname.lower().endswith(".ics"))) and len(payload) <= 131072:
                charset = part.get_content_charset() or "utf-8"
                ics_texts.append(payload.decode(charset, errors="replace"))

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
        elif ctype in ("text/calendar", "application/ics"):
            ics_texts.append(decoded)
        else:
            text_parts.append(decoded)

    body_html = "\n".join(html_parts)
    for cid, data_uri in cid_map.items():
        body_html = re.sub(r"cid:" + re.escape(cid), data_uri, body_html, flags=re.I)

    return body_html, "\n".join(text_parts), attachments, ics_texts


def mail_read_message(conn, username, account_id, folder, uid):
    import mail_cache as mc
    if not re.match(r"^\d+$", str(uid or "")):
        raise RuntimeError("Invalid message UID.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    partial_row = None
    if acc.get("cache_enabled"):
        cached = mc.get_cached_message(conn, username, acc, folder, uid)
        if cached and not cached.get("_partial"):
            return cached
        if cached and cached.get("_partial"):
            partial_row = cached.get("row")

    try:
        M = _connect_imap(acc)
    except Exception as e:
        if partial_row and mc.is_connectivity_error(e):
            return {
                "uid": str(uid),
                "account_id": int(acc["id"]),
                "account_label": acc.get("label") or acc.get("email_address") or "",
                "account_color": acc.get("color") or "#38bdf8",
                "folder": folder,
                "subject": partial_row.get("subject") or "(Sans objet)",
                "from": partial_row.get("sender") or "",
                "to": partial_row.get("to_addr") or "",
                "cc": partial_row.get("cc_addr") or "",
                "reply_to": partial_row.get("reply_to") or "",
                "message_id": partial_row.get("message_id") or "",
                "in_reply_to": partial_row.get("in_reply_to") or "",
                "references": partial_row.get("references_hdr") or "",
                "date": partial_row.get("date_iso") or "",
                "starred": bool(partial_row.get("starred")),
                "seen": bool(partial_row.get("seen")),
                "body_html": "",
                "body_text": "[Mode hors-ligne : le corps complet de cet email n'a pas encore été téléchargé dans le cache local. Il sera disponible dès le retour d'Internet.]",
                "attachments": [],
                "ics_texts": [],
                "auth_security": {},
                "unsubscribe": {},
                "tags": [],
                "snooze": None,
                "cached": True,
                "offline": True,
            }
        raise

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
        fl_str = m_fl.group(1) if m_fl else ""
        fl_low = fl_str.lower()

        # Mark as Seen
        try:
            M.uid("STORE", str(uid), "+FLAGS.SILENT", "(\\Seen)")
        except Exception:
            pass

        if acc.get("cache_enabled"):
            uv = mc._get_uidvalidity_from_imap(M)
            parsed = mc.cache_upsert_full_message(conn, username, acc, folder, uid, raw_bytes, fl_str, uidvalidity=uv, mark_seen=True)
            mc._refresh_folder_counts_from_cache(conn, username, acc["id"], folder)
            tags_map, snooze_map = _load_msg_meta_maps(conn, username, [acc["id"]])
            key = (int(acc["id"]), str(folder), str(uid))
            parsed["tags"] = tags_map.get(key, [])
            parsed["snooze"] = snooze_map.get(key)
            return parsed

        msg = BytesParser(policy=policy.default).parsebytes(raw_bytes)
        body_html, body_text, attachments, ics_texts = _extract_message_parts(msg)
        tags_map, snooze_map = _load_msg_meta_maps(conn, username, [acc["id"]])
        key = (int(acc["id"]), str(folder), str(uid))

        return {
            "uid": str(uid),
            "account_id": int(acc["id"]),
            "account_label": acc.get("label") or acc.get("email_address") or "",
            "account_color": acc.get("color") or "#38bdf8",
            "folder": folder,
            "subject": _decode_mime_header(msg.get("Subject")) or "(Sans objet)",
            "from": _decode_mime_header(msg.get("From")),
            "to": _decode_mime_header(msg.get("To")),
            "cc": _decode_mime_header(msg.get("Cc")),
            "reply_to": _decode_mime_header(msg.get("Reply-To")),
            "message_id": str(msg.get("Message-ID") or "").strip(),
            "in_reply_to": str(msg.get("In-Reply-To") or "").strip(),
            "references": str(msg.get("References") or "").strip(),
            "date": _parse_date_iso(msg.get("Date")),
            "starred": "\\flagged" in fl_low,
            "seen": True,
            "body_html": body_html,
            "body_text": body_text,
            "attachments": attachments,
            "ics_texts": ics_texts,
            "auth_security": _analyze_mail_security(msg, body_html),
            "unsubscribe": _parse_list_unsubscribe(msg),
            "tags": tags_map.get(key, []),
            "snooze": snooze_map.get(key),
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


def mail_message_action(conn, username, account_id, folder, uids_csv, op, target_folder="", _from_queue=False):
    import mail_cache as mc
    uids = [u.strip() for u in str(uids_csv or "").split(",") if re.match(r"^\d+$", u.strip())]
    if not uids:
        raise RuntimeError("No valid message UIDs selected.")
    uid_seq = ",".join(uids)
    op = str(op or "").strip().lower()
    if op not in ("mark_read", "mark_unread", "star", "unstar", "move", "delete"):
        raise RuntimeError(f"Unsupported mail action: {op}")
    if op == "move" and not target_folder:
        raise RuntimeError("Target folder is required.")

    acc = _get_account_row(conn, username, account_id, with_password=True)
    if acc.get("cache_enabled") and not _from_queue:
        try:
            mc.apply_local_message_action(conn, username, acc["id"], folder, uids, op, target_folder)
        except Exception:
            pass

    M = None
    try:
        M = _connect_imap(acc)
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
        return {"ok": True, "count": len(uids)}
    except Exception as e:
        if acc.get("cache_enabled") and not _from_queue and mc.is_connectivity_error(e):
            qid = mc.enqueue_offline_action(conn, username, acc["id"], op, folder, uid_seq, target_folder)
            with conn.cursor() as cur:
                cur.execute("UPDATE mail_accounts SET last_sync_status='offline', last_sync_error=%s WHERE id=%s", (_format_safe_mail_error(e)[:500], int(acc["id"])))
            return {"ok": True, "count": len(uids), "queued_offline": True, "queue_id": qid}
        raise
    finally:
        if M:
            try:
                M.logout()
            except Exception:
                pass


def _fetch_attachment_bytes(conn, username, account_id, folder, uid, part_id):
    import mail_cache as mc
    if not re.match(r"^\d+$", str(uid or "")) or not re.match(r"^\d+$", str(part_id or "")):
        raise RuntimeError("Invalid attachment reference.")
    target_idx = int(part_id)
    acc = _get_account_row(conn, username, account_id, with_password=True)
    if acc.get("cache_enabled"):
        hit = mc.get_cached_attachment_bytes(conn, username, acc["id"], folder, uid, target_idx)
        if hit is not None:
            return hit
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
                if acc.get("cache_enabled") and 0 < len(payload) <= max(int(acc.get("cache_att_max_mb") or 10), 25) * 1024 * 1024:
                    try:
                        mc.store_cached_attachment_bytes(conn, username, acc["id"], folder, uid, part_idx, fname, ctype, payload)
                    except Exception:
                        pass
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


def mail_send_or_draft(conn, username, account_id, payload_json, staged_files_json, is_draft=False, resolve_share_file_fn=None, _from_queue=False):
    import mail_cache as mc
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
    if d.get("read_receipt"):
        msg["Disposition-Notification-To"] = send_from_email

    plain_body = body_text or _strip_html(body_html)
    msg.set_content(plain_body or "")
    if body_html:
        msg.add_alternative(f"<!DOCTYPE html><html><body style='font-family:Segoe UI,Arial,sans-serif'>{body_html}</body></html>", subtype="html")

    MAX_TOTAL_ATTACH_BYTES = 25 * 1024 * 1024
    total_attach_bytes = 0
    tmp_base_real = os.path.realpath(UPLOAD_TMP_DIR)
    queue_base_real = os.path.realpath(MAIL_QUEUE_DIR)

    # Attach uploaded PC files (strictly bounded to UPLOAD_TMP_DIR or MAIL_QUEUE_DIR)
    for st in (staged_list or [])[:20]:
        sp = st.get("path") or ""
        fn = os.path.basename(st.get("name") or "file.bin")
        if not sp:
            continue
        real_sp = os.path.realpath(sp)
        allowed_dir = real_sp.startswith(tmp_base_real + os.sep) or real_sp.startswith(queue_base_real + os.sep)
        if not allowed_dir or not os.path.isfile(real_sp):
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

    replace_draft_uid = str(d.get("replace_draft_uid") or "").strip()
    replace_draft_folder = str(d.get("replace_draft_folder") or "").strip()

    raw_msg = msg.as_bytes()
    if is_draft:
        new_draft_uid = ""
        M = None
        try:
            M = _connect_imap(acc)
            drafts_box = replace_draft_folder or _find_folder_by_role(M, "drafts") or "Drafts"
            atyp, adata = M.append(_quote_imap_box(drafts_box), "(\\Draft \\Seen)", None, raw_msg)
            # Parse APPENDUID if server supports UIDPLUS
            if atyp == "OK" and adata:
                joined = " ".join(x.decode("utf-8", errors="replace") if isinstance(x, bytes) else str(x) for x in adata if x)
                m_au = re.search(r"APPENDUID\s+\d+\s+(\d+)", joined, re.I)
                if m_au:
                    new_draft_uid = m_au.group(1)
            # Remove old draft if replacing
            if re.match(r"^\d+$", replace_draft_uid):
                try:
                    styp, _ = M.select(_quote_imap_box(drafts_box), readonly=False)
                    if styp == "OK":
                        M.uid("STORE", replace_draft_uid, "+FLAGS.SILENT", "(\\Deleted)")
                        M.expunge()
                        if not new_draft_uid:
                            s2, sd2 = M.uid("SEARCH", None, "ALL")
                            if s2 == "OK" and sd2 and sd2[0]:
                                uids = sd2[0].split()
                                if uids:
                                    new_draft_uid = uids[-1].decode("ascii")
                except Exception:
                    pass
            elif not new_draft_uid:
                try:
                    styp, _ = M.select(_quote_imap_box(drafts_box), readonly=True)
                    if styp == "OK":
                        s2, sd2 = M.uid("SEARCH", None, "ALL")
                        if s2 == "OK" and sd2 and sd2[0]:
                            uids = sd2[0].split()
                            if uids:
                                new_draft_uid = uids[-1].decode("ascii")
                except Exception:
                    pass
        except Exception as e:
            if acc.get("cache_enabled") and not _from_queue and mc.is_connectivity_error(e):
                persisted = mc.persist_staged_files_for_queue(staged_list)
                qid = mc.enqueue_offline_action(
                    conn, username, acc["id"], "draft", replace_draft_folder or "Drafts", "", "",
                    payload_json=payload_json or "{}", attachments_json=json.dumps(persisted),
                )
                return {"ok": True, "draft": True, "queued_offline": True, "queue_id": qid}
            raise
        finally:
            if M:
                try:
                    M.logout()
                except Exception:
                    pass
        return {"ok": True, "draft": True, "draft_uid": new_draft_uid, "draft_folder": drafts_box}

    # Build recipient list including BCC without leaking BCC header
    rcpts = []
    for field in (to_addr, cc_addr, bcc_addr):
        for piece in re.split(r"[,;]", field):
            m_addr = re.search(r"[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}", piece)
            if m_addr:
                rcpts.append(m_addr.group(0))
    if not rcpts:
        raise RuntimeError("No valid recipient email address found.")

    S = None
    try:
        S = _connect_smtp(acc)
        S.sendmail(acc["email_address"], rcpts, raw_msg)
    except Exception as e:
        if acc.get("cache_enabled") and not _from_queue and mc.is_connectivity_error(e):
            persisted = mc.persist_staged_files_for_queue(staged_list)
            qid = mc.enqueue_offline_action(
                conn, username, acc["id"], "send", "", "", "",
                payload_json=payload_json or "{}", attachments_json=json.dumps(persisted),
            )
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE mail_accounts SET last_sync_status='offline', last_sync_error=%s WHERE id=%s",
                    (_format_safe_mail_error(e)[:500], int(acc["id"])),
                )
            try:
                ensure_mail_queue_timer()
            except Exception:
                pass
            return {"ok": True, "sent": False, "queued_offline": True, "queue_id": qid, "recipients": len(rcpts)}
        raise
    finally:
        if S:
            try:
                S.quit()
            except Exception:
                pass

    # Best-effort copy to IMAP Sent folder & delete superseded draft
    try:
        M = _connect_imap(acc)
        try:
            sent_box = _find_folder_by_role(M, "sent")
            if sent_box:
                M.append(_quote_imap_box(sent_box), "(\\Seen)", None, raw_msg)
            if re.match(r"^\d+$", replace_draft_uid):
                dbox = replace_draft_folder or _find_folder_by_role(M, "drafts") or "Drafts"
                if M.select(_quote_imap_box(dbox), readonly=False)[0] == "OK":
                    M.uid("STORE", replace_draft_uid, "+FLAGS.SILENT", "(\\Deleted)")
                    M.expunge()
                if acc.get("cache_enabled"):
                    mc.apply_local_message_action(conn, username, acc["id"], dbox, [replace_draft_uid], "delete")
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


def mail_folder_action(conn, username, account_id, folder, op, _from_queue=False):
    import mail_cache as mc
    op = str(op or "").strip().lower()
    if op not in ("mark_all_read", "empty_folder"):
        raise RuntimeError(f"Unsupported folder action: {op}")
    if op == "empty_folder" and _detect_folder_role(folder, "") not in ("trash", "junk"):
        raise RuntimeError("Empty folder is only allowed for Trash or Spam/Junk folders.")
    acc = _get_account_row(conn, username, account_id, with_password=True)
    if acc.get("cache_enabled") and not _from_queue:
        try:
            mc.apply_local_folder_action(conn, username, acc["id"], folder, op)
        except Exception:
            pass
    M = None
    try:
        M = _connect_imap(acc)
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
            styp, sdata = M.uid("SEARCH", None, "ALL")
            uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
            if uids:
                M.uid("STORE", b",".join(uids).decode("ascii"), "+FLAGS.SILENT", "(\\Deleted)")
                M.expunge()
            return {"ok": True, "count": len(uids)}
    except Exception as e:
        if acc.get("cache_enabled") and not _from_queue and mc.is_connectivity_error(e):
            qid = mc.enqueue_offline_action(conn, username, acc["id"], op, folder)
            return {"ok": True, "count": 0, "queued_offline": True, "queue_id": qid}
        raise
    finally:
        if M:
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


# ==================== TEMPLATES ====================

def mail_list_templates(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, name, subject, body_html, updated_at FROM mail_templates WHERE username=%s ORDER BY name ASC",
            (username,),
        )
        rows = cur.fetchall()
    for r in rows:
        if hasattr(r.get("updated_at"), "strftime"):
            r["updated_at"] = r["updated_at"].strftime("%Y-%m-%d %H:%M")
    return {"templates": rows}


def mail_save_template(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    tid = d.get("id")
    name = str(d.get("name") or "").strip()[:120]
    if not name:
        raise RuntimeError("Template name is required.")
    subj = str(d.get("subject") or "").strip()[:255]
    body_html = str(d.get("body_html") or "")[:300000]
    with conn.cursor() as cur:
        if tid:
            cur.execute(
                "UPDATE mail_templates SET name=%s, subject=%s, body_html=%s WHERE id=%s AND username=%s",
                (name, subj, body_html, int(tid), username),
            )
            new_id = int(tid)
        else:
            cur.execute(
                "INSERT INTO mail_templates (username, name, subject, body_html) VALUES (%s,%s,%s,%s)",
                (username, name, subj, body_html),
            )
            new_id = cur.lastrowid
    return {"id": new_id}


def mail_delete_template(conn, username, template_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_templates WHERE id=%s AND username=%s", (int(template_id), username))
    return {"ok": True}


# ==================== TAGS / LABELS ====================

def mail_list_tags(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT t.id, t.name, t.color, COUNT(m.uid) AS msg_count "
            "FROM mail_tags t LEFT JOIN mail_msg_tags m ON m.tag_id = t.id AND m.username = t.username "
            "WHERE t.username=%s GROUP BY t.id ORDER BY t.name ASC",
            (username,),
        )
        rows = cur.fetchall()
    return {"tags": rows}


def mail_save_tag(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    tid = d.get("id")
    name = str(d.get("name") or "").strip()[:64]
    if not name:
        raise RuntimeError("Tag name is required.")
    color = _sanitize_hex_color(d.get("color"), "#38bdf8")
    with conn.cursor() as cur:
        if tid:
            cur.execute(
                "UPDATE mail_tags SET name=%s, color=%s WHERE id=%s AND username=%s",
                (name, color, int(tid), username),
            )
            new_id = int(tid)
        else:
            cur.execute(
                "INSERT INTO mail_tags (username, name, color) VALUES (%s,%s,%s) "
                "ON DUPLICATE KEY UPDATE color=VALUES(color)",
                (username, name, color),
            )
            new_id = cur.lastrowid
            if not new_id:
                cur.execute("SELECT id FROM mail_tags WHERE username=%s AND name=%s", (username, name))
                row = cur.fetchone()
                new_id = int(row["id"]) if row else 0
    return {"id": new_id}


def mail_delete_tag(conn, username, tag_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_msg_tags WHERE username=%s AND tag_id=%s", (username, int(tag_id)))
        cur.execute("DELETE FROM mail_tags WHERE id=%s AND username=%s", (int(tag_id), username))
    return {"ok": True}


def mail_toggle_msg_tag(conn, username, account_id, folder, uid, tag_id, mode="toggle"):
    acc_id = int(account_id)
    tid = int(tag_id)
    uid_s = re.sub(r"[^0-9]", "", str(uid or ""))
    if not uid_s or acc_id <= 0 or tid <= 0:
        raise RuntimeError("Invalid tag toggle parameters.")
    with conn.cursor() as cur:
        cur.execute("SELECT id, name, color FROM mail_tags WHERE id=%s AND username=%s", (tid, username))
        tag_row = cur.fetchone()
        if not tag_row:
            raise RuntimeError("Tag not found.")
        cur.execute(
            "SELECT 1 FROM mail_msg_tags WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s AND tag_id=%s",
            (username, acc_id, str(folder), uid_s, tid),
        )
        exists = cur.fetchone() is not None
        if mode == "add" or (mode == "toggle" and not exists):
            cur.execute(
                "INSERT IGNORE INTO mail_msg_tags (username, account_id, folder, uid, tag_id) VALUES (%s,%s,%s,%s,%s)",
                (username, acc_id, str(folder), uid_s, tid),
            )
            attached = True
        elif mode == "remove" or (mode == "toggle" and exists):
            cur.execute(
                "DELETE FROM mail_msg_tags WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s AND tag_id=%s",
                (username, acc_id, str(folder), uid_s, tid),
            )
            attached = False
        else:
            attached = exists
        cur.execute(
            "SELECT t.id, t.name, t.color FROM mail_msg_tags mt JOIN mail_tags t ON t.id=mt.tag_id "
            "WHERE mt.username=%s AND mt.account_id=%s AND mt.folder=%s AND mt.uid=%s ORDER BY t.name ASC",
            (username, acc_id, str(folder), uid_s),
        )
        tags = cur.fetchall()
    return {"ok": True, "attached": attached, "tags": tags}


# ==================== AUTO-FILTER RULES ====================

def mail_list_rules(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, account_id, name, enabled, priority, match_field, match_op, match_value, action_type, action_value "
            "FROM mail_rules WHERE username=%s ORDER BY priority ASC, id ASC",
            (username,),
        )
        rows = cur.fetchall()
    return {"rules": rows}


def mail_save_rule(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    rid = d.get("id")
    name = str(d.get("name") or "").strip()[:120]
    if not name:
        raise RuntimeError("Rule name is required.")
    account_id = int(d.get("account_id") or 0)
    enabled = 1 if d.get("enabled", True) else 0
    priority = max(1, min(999, int(d.get("priority") or 10)))
    match_field = str(d.get("match_field") or "from").strip().lower()
    if match_field not in ("from", "to", "subject", "any"):
        match_field = "from"
    match_op = str(d.get("match_op") or "contains").strip().lower()
    if match_op not in ("contains", "equals", "starts_with", "ends_with"):
        match_op = "contains"
    match_value = str(d.get("match_value") or "").strip()[:255]
    if not match_value:
        raise RuntimeError("Match value is required.")
    action_type = str(d.get("action_type") or "move").strip().lower()
    if action_type not in ("move", "tag", "star", "mark_read", "delete", "spam"):
        action_type = "move"
    action_value = str(d.get("action_value") or "").strip()[:255]
    with conn.cursor() as cur:
        if rid:
            cur.execute(
                "UPDATE mail_rules SET account_id=%s, name=%s, enabled=%s, priority=%s, match_field=%s, "
                "match_op=%s, match_value=%s, action_type=%s, action_value=%s WHERE id=%s AND username=%s",
                (account_id, name, enabled, priority, match_field, match_op, match_value, action_type, action_value, int(rid), username),
            )
            new_id = int(rid)
        else:
            cur.execute(
                "INSERT INTO mail_rules (username, account_id, name, enabled, priority, match_field, match_op, match_value, action_type, action_value) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (username, account_id, name, enabled, priority, match_field, match_op, match_value, action_type, action_value),
            )
            new_id = cur.lastrowid
    return {"id": new_id}


def mail_delete_rule(conn, username, rule_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_rules WHERE id=%s AND username=%s", (int(rule_id), username))
    return {"ok": True}


def _rule_matches(rule, msg_dict):
    field = rule["match_field"]
    op = rule["match_op"]
    needle = str(rule["match_value"] or "").strip().lower()
    if not needle:
        return False
    if field == "any":
        hay = f"{msg_dict.get('from','')} {msg_dict.get('to','')} {msg_dict.get('subject','')}".lower()
    else:
        hay = str(msg_dict.get(field) or "").lower()
    if op == "equals":
        return hay.strip() == needle
    if op == "starts_with":
        return hay.strip().startswith(needle)
    if op == "ends_with":
        return hay.strip().endswith(needle)
    return needle in hay


def mail_apply_rules(conn, username, account_id, folder="INBOX"):
    acc = _get_account_row(conn, username, account_id, with_password=True)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM mail_rules WHERE username=%s AND enabled=1 AND (account_id=0 OR account_id=%s) "
            "ORDER BY priority ASC, id ASC",
            (username, int(acc["id"])),
        )
        rules = cur.fetchall()
    if not rules:
        return {"ok": True, "matched": 0, "actions": 0}

    M = _connect_imap(acc)
    matched = 0
    actions = 0
    try:
        typ, _ = M.select(_quote_imap_box(folder), readonly=False)
        if typ != "OK":
            raise RuntimeError(f"Cannot open folder: {folder}")
        styp, sdata = M.uid("SEARCH", None, "ALL")
        uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
        uids.reverse()
        slice_uids = uids[:60]
        if not slice_uids:
            return {"ok": True, "matched": 0, "actions": 0}
        msgs = _fetch_headers_for_uids(M, slice_uids, acc, folder, {}, {})
        trash_box = _find_folder_by_role(M, "trash")
        junk_box = _find_folder_by_role(M, "junk")
        need_expunge = False
        for m in msgs:
            uid_s = m["uid"]
            moved_or_deleted = False
            for r in rules:
                if moved_or_deleted:
                    break
                if not _rule_matches(r, m):
                    continue
                matched += 1
                atype = r["action_type"]
                aval = str(r["action_value"] or "").strip()
                if atype == "mark_read":
                    M.uid("STORE", uid_s, "+FLAGS.SILENT", "(\\Seen)")
                    actions += 1
                elif atype == "star":
                    M.uid("STORE", uid_s, "+FLAGS.SILENT", "(\\Flagged)")
                    actions += 1
                elif atype == "tag" and aval.isdigit():
                    with conn.cursor() as cur:
                        cur.execute(
                            "INSERT IGNORE INTO mail_msg_tags (username, account_id, folder, uid, tag_id) VALUES (%s,%s,%s,%s,%s)",
                            (username, int(acc["id"]), folder, uid_s, int(aval)),
                        )
                    actions += 1
                elif atype == "move" and aval and aval != folder:
                    ctyp, _ = M.uid("COPY", uid_s, _quote_imap_box(aval))
                    if ctyp == "OK":
                        M.uid("STORE", uid_s, "+FLAGS.SILENT", "(\\Deleted)")
                        need_expunge = True
                        moved_or_deleted = True
                        actions += 1
                elif atype == "spam" and junk_box and junk_box != folder:
                    ctyp, _ = M.uid("COPY", uid_s, _quote_imap_box(junk_box))
                    if ctyp == "OK":
                        M.uid("STORE", uid_s, "+FLAGS.SILENT", "(\\Deleted)")
                        need_expunge = True
                        moved_or_deleted = True
                        actions += 1
                elif atype == "delete":
                    if trash_box and trash_box != folder:
                        M.uid("COPY", uid_s, _quote_imap_box(trash_box))
                    M.uid("STORE", uid_s, "+FLAGS.SILENT", "(\\Deleted)")
                    need_expunge = True
                    moved_or_deleted = True
                    actions += 1
        if need_expunge:
            M.expunge()
        return {"ok": True, "matched": matched, "actions": actions}
    finally:
        try:
            M.logout()
        except Exception:
            pass


# ==================== SCHEDULED SENDS & SNOOZES ====================

def _parse_local_dt(dt_str):
    s = str(dt_str or "").strip().replace("T", " ")
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            return datetime.strptime(s[:19], fmt)
        except ValueError:
            continue
    raise RuntimeError("Invalid date/time format (expected YYYY-MM-DD HH:MM).")


def mail_schedule_send(conn, username, account_id, send_at_str, payload_json, staged_files_json):
    _get_account_row(conn, username, account_id, with_password=False)
    send_dt = _parse_local_dt(send_at_str)
    d = json.loads(payload_json or "{}")
    if not str(d.get("to") or "").strip():
        raise RuntimeError("Recipient (To) is required.")
    staged_list = json.loads(staged_files_json or "[]")
    os.makedirs(MAIL_QUEUE_DIR, mode=0o700, exist_ok=True)
    tmp_base_real = os.path.realpath(UPLOAD_TMP_DIR)
    persisted_atts = []
    for st in (staged_list or [])[:20]:
        sp = st.get("path") or ""
        fn = os.path.basename(st.get("name") or "file.bin")
        if not sp:
            continue
        real_sp = os.path.realpath(sp)
        if not real_sp.startswith(tmp_base_real + os.sep) or not os.path.isfile(real_sp):
            continue
        qpath = os.path.join(MAIL_QUEUE_DIR, "q_" + os.urandom(12).hex())
        shutil.copy2(real_sp, qpath)
        os.chmod(qpath, 0o600)
        persisted_atts.append({"path": qpath, "name": fn})
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO mail_scheduled (username, account_id, send_at, payload_json, attachments_json, status) "
            "VALUES (%s,%s,%s,%s,%s,'pending')",
            (username, int(account_id), send_dt.strftime("%Y-%m-%d %H:%M:%S"), payload_json, json.dumps(persisted_atts)),
        )
        sid = cur.lastrowid
    ensure_mail_queue_timer()
    return {"ok": True, "id": sid, "send_at": send_dt.strftime("%Y-%m-%d %H:%M")}


def mail_list_scheduled(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, account_id, send_at, payload_json, status, last_error, created_at, sent_at "
            "FROM mail_scheduled WHERE username=%s ORDER BY send_at ASC LIMIT 100",
            (username,),
        )
        rows = cur.fetchall()
    out = []
    for r in rows:
        try:
            pl = json.loads(r.get("payload_json") or "{}")
        except Exception:
            pl = {}
        out.append({
            "id": int(r["id"]),
            "account_id": int(r["account_id"]),
            "send_at": r["send_at"].strftime("%Y-%m-%d %H:%M") if hasattr(r["send_at"], "strftime") else str(r["send_at"])[:16],
            "to": pl.get("to") or "",
            "subject": pl.get("subject") or "(Sans objet)",
            "status": r["status"],
            "last_error": r.get("last_error") or "",
        })
    return {"scheduled": out}


def mail_cancel_scheduled(conn, username, sched_id):
    with conn.cursor() as cur:
        cur.execute("SELECT attachments_json FROM mail_scheduled WHERE id=%s AND username=%s", (int(sched_id), username))
        row = cur.fetchone()
        if row and row.get("attachments_json"):
            try:
                for att in json.loads(row["attachments_json"]):
                    p = att.get("path") or ""
                    if p and os.path.realpath(p).startswith(os.path.realpath(MAIL_QUEUE_DIR) + os.sep) and os.path.isfile(p):
                        os.unlink(p)
            except Exception:
                pass
        cur.execute("DELETE FROM mail_scheduled WHERE id=%s AND username=%s", (int(sched_id), username))
    return {"ok": True}


def mail_snooze_save(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    acc_id = int(d.get("account_id") or 0)
    folder = str(d.get("folder") or "INBOX").strip()[:255]
    uid_s = re.sub(r"[^0-9]", "", str(d.get("uid") or ""))
    if acc_id <= 0 or not uid_s:
        raise RuntimeError("Invalid snooze target.")
    remind_dt = _parse_local_dt(d.get("remind_at"))
    subject = str(d.get("subject") or "(Sans objet)").strip()[:255]
    sender = str(d.get("sender") or "").strip()[:255]
    with conn.cursor() as cur:
        cur.execute(
            "DELETE FROM mail_snoozes WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s",
            (username, acc_id, folder, uid_s),
        )
        cur.execute(
            "INSERT INTO mail_snoozes (username, account_id, folder, uid, subject, sender, remind_at, status) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,'pending')",
            (username, acc_id, folder, uid_s, subject, sender, remind_dt.strftime("%Y-%m-%d %H:%M:%S")),
        )
        sid = cur.lastrowid
    ensure_mail_queue_timer()
    return {"ok": True, "id": sid, "remind_at": remind_dt.strftime("%Y-%m-%d %H:%M")}


def mail_snooze_list(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, account_id, folder, uid, subject, sender, remind_at, status "
            "FROM mail_snoozes WHERE username=%s AND status IN ('pending','due') ORDER BY remind_at ASC LIMIT 100",
            (username,),
        )
        rows = cur.fetchall()
    for r in rows:
        if hasattr(r.get("remind_at"), "strftime"):
            r["remind_at"] = r["remind_at"].strftime("%Y-%m-%d %H:%M")
    return {"snoozes": rows}


def mail_snooze_dismiss(conn, username, snooze_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_snoozes WHERE id=%s AND username=%s", (int(snooze_id), username))
    return {"ok": True}


def mail_process_queue(conn, username=None, resolve_share_file_fn=None):
    import mail_cache as mc
    sent_count = 0
    err_count = 0
    snooze_due = 0
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    with conn.cursor() as cur:
        if username:
            cur.execute(
                "SELECT * FROM mail_scheduled WHERE username=%s AND status='pending' AND send_at <= %s ORDER BY send_at ASC LIMIT 20",
                (username, now_str),
            )
        else:
            cur.execute(
                "SELECT * FROM mail_scheduled WHERE status='pending' AND send_at <= %s ORDER BY send_at ASC LIMIT 30",
                (now_str,),
            )
        due_sends = cur.fetchall()

    for row in due_sends:
        sid = int(row["id"])
        u = row["username"]
        acc_id = int(row["account_id"])
        try:
            mail_send_or_draft(
                conn, u, acc_id, row["payload_json"], row.get("attachments_json") or "[]",
                is_draft=False, resolve_share_file_fn=resolve_share_file_fn, _from_queue=True,
            )
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE mail_scheduled SET status='sent', sent_at=NOW(), last_error='' WHERE id=%s",
                    (sid,),
                )
            sent_count += 1
        except Exception as e:
            err_count += 1
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE mail_scheduled SET status='error', last_error=%s WHERE id=%s",
                    (_format_safe_mail_error(e)[:500], sid),
                )
        finally:
            if row.get("attachments_json"):
                try:
                    for att in json.loads(row["attachments_json"]):
                        p = att.get("path") or ""
                        if p and os.path.realpath(p).startswith(os.path.realpath(MAIL_QUEUE_DIR) + os.sep) and os.path.isfile(p):
                            os.unlink(p)
                except Exception:
                    pass

    # Process due snoozes -> mark status='due' and best-effort mark IMAP unread + flagged so it pops back up
    with conn.cursor() as cur:
        if username:
            cur.execute(
                "SELECT * FROM mail_snoozes WHERE username=%s AND status='pending' AND remind_at <= %s LIMIT 30",
                (username, now_str),
            )
        else:
            cur.execute(
                "SELECT * FROM mail_snoozes WHERE status='pending' AND remind_at <= %s LIMIT 50",
                (now_str,),
            )
        due_sn = cur.fetchall()

    for sn in due_sn:
        snooze_due += 1
        try:
            mail_message_action(conn, sn["username"], sn["account_id"], sn["folder"], sn["uid"], "mark_unread")
            mail_message_action(conn, sn["username"], sn["account_id"], sn["folder"], sn["uid"], "star")
        except Exception:
            pass
        with conn.cursor() as cur:
            cur.execute("UPDATE mail_snoozes SET status='due' WHERE id=%s", (int(sn["id"]),))

    # Replay pending offline queue items (offline sends, drafts, flag/move/delete actions)
    off_res = {"processed": 0, "failed": 0}
    try:
        off_res = mc.flush_offline_queue(conn, username=username, resolve_share_file_fn=resolve_share_file_fn)
    except Exception:
        pass

    # Background incremental IMAP + CardDAV/CalDAV sync for due accounts when called from systemd timer
    sync_res = {"accounts_synced": 0, "accounts_errors": 0}
    dav_res = {"carddav_synced": 0, "carddav_errors": 0, "caldav_synced": 0, "caldav_errors": 0}
    if username is None:
        try:
            sync_res = mc.sync_due_accounts(conn, resolve_share_file_fn=resolve_share_file_fn)
        except Exception:
            pass
        try:
            dav_res = mc.sync_due_dav_accounts(conn, interval_min=15)
        except Exception:
            pass
        try:
            import chat_manager as chm
            chm.flush_federation_outbox(conn, limit=30)
        except Exception:
            pass

    return {
        "ok": True,
        "sent": sent_count,
        "errors": err_count,
        "snoozes_due": snooze_due,
        "offline_processed": off_res.get("processed", 0),
        "offline_failed": off_res.get("failed", 0),
        "accounts_synced": sync_res.get("accounts_synced", 0),
        "accounts_errors": sync_res.get("accounts_errors", 0),
        "carddav_synced": dav_res.get("carddav_synced", 0),
        "caldav_synced": dav_res.get("caldav_synced", 0),
    }


def ensure_mail_queue_timer():
    """Best-effort setup & self-healing of systemd timer running mail & DAV background sync every minute."""
    svc_file = "/etc/systemd/system/isrbox-mail-queue.service"
    tmr_file = "/etc/systemd/system/isrbox-mail-queue.timer"
    if not os.path.isdir("/run/systemd/system") or os.geteuid() != 0:
        return
    try:
        need_reload = False
        if not os.path.isfile(svc_file):
            with open(svc_file, "w", encoding="utf-8") as f:
                f.write(
                    "[Unit]\nDescription=IsrBox Mail/DAV Cache Sync, Offline Queue & Scheduled Send\nAfter=network-online.target mariadb.service\n\n"
                    "[Service]\nType=oneshot\nExecStart=/usr/bin/python3 /opt/samba-manager/bin/samba-manager-db.py --run-mail-queue\n"
                )
            need_reload = True
        if not os.path.isfile(tmr_file):
            with open(tmr_file, "w", encoding="utf-8") as f:
                f.write(
                    "[Unit]\nDescription=Run IsrBox Mail/DAV Queue & Cache Sync every minute\n\n"
                    "[Timer]\nOnBootSec=1min\nOnUnitActiveSec=1min\nUnit=isrbox-mail-queue.service\n\n"
                    "[Install]\nWantedBy=timers.target\n"
                )
            need_reload = True
        if need_reload:
            subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=10)
        chk = subprocess.run(["systemctl", "is-active", "--quiet", "isrbox-mail-queue.timer"], capture_output=True, timeout=10)
        if need_reload or chk.returncode != 0:
            subprocess.run(["systemctl", "enable", "--now", "isrbox-mail-queue.timer"], capture_output=True, timeout=15)
    except Exception:
        pass


# ==================== LOCAL CACHE & OFFLINE QUEUE WRAPPERS ====================

def mail_cache_status(conn, username):
    import mail_cache as mc
    return mc.get_cache_status(conn, username)


def mail_cache_config(conn, username, payload_json):
    import mail_cache as mc
    return mc.save_cache_config(conn, username, payload_json)


def mail_cache_sync(conn, username, account_id=0, full=False, resolve_share_file_fn=None):
    import mail_cache as mc
    acc_id = int(account_id or 0)
    full_b = str(full).lower() in ("1", "true", "yes")
    if acc_id > 0:
        res = mc.sync_account(conn, username, acc_id, full=full_b, quick=False, resolve_share_file_fn=resolve_share_file_fn)
        return {"ok": bool(res.get("ok")), "results": [res], "offline": bool(res.get("offline")), "error": res.get("error") or ""}
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM mail_accounts WHERE username=%s ORDER BY id ASC", (username,))
        acc_ids = [int(r["id"]) for r in cur.fetchall()]
    results = []
    any_ok = False
    any_off = False
    for aid in acc_ids:
        r = mc.sync_account(conn, username, aid, full=full_b, quick=False, resolve_share_file_fn=resolve_share_file_fn)
        results.append(r)
        if r.get("ok"):
            any_ok = True
        if r.get("offline"):
            any_off = True
    return {"ok": (any_ok or not acc_ids), "results": results, "offline": any_off}


def mail_cache_purge(conn, username, account_id=0):
    import mail_cache as mc
    return mc.purge_account_cache(conn, username, int(account_id or 0))


def mail_offline_queue_op(conn, username, queue_id, op, resolve_share_file_fn=None):
    import mail_cache as mc
    return mc.offline_queue_manage(conn, username, queue_id, op, resolve_share_file_fn=resolve_share_file_fn)


# ==================== UNREAD SUMMARY & AI DIGEST SOURCE ====================

def mail_unread_summary(conn, username, include_recent=False, resolve_share_file_fn=None):
    import mail_cache as mc
    try:
        mail_process_queue(conn, username=username, resolve_share_file_fn=resolve_share_file_fn)
    except Exception:
        pass
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_accounts WHERE username=%s ORDER BY id ASC", (username,))
        accs = cur.fetchall()
        cur.execute(
            "SELECT id, account_id, folder, uid, subject, sender, remind_at FROM mail_snoozes "
            "WHERE username=%s AND status='due' ORDER BY remind_at ASC LIMIT 20",
            (username,),
        )
        due_snoozes = cur.fetchall()
    for sn in due_snoozes:
        if hasattr(sn.get("remind_at"), "strftime"):
            sn["remind_at"] = sn["remind_at"].strftime("%Y-%m-%d %H:%M")

    total_unseen = 0
    per_account = []
    recent_unread = []
    offline_accounts = 0
    for acc in accs:
        if acc.get("last_sync_status") == "offline":
            offline_accounts += 1
        # Fast path: read directly from local MariaDB cache if enabled & synced
        if acc.get("cache_enabled") and acc.get("last_sync_at"):
            try:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT unseen_count FROM mail_cache_folders WHERE username=%s AND account_id=%s AND (role='inbox' OR LOWER(folder)='inbox') LIMIT 1",
                        (username, int(acc["id"])),
                    )
                    frow = cur.fetchone()
                    unseen = int(frow["unseen_count"]) if frow else 0
                total_unseen += unseen
                per_account.append({"id": int(acc["id"]), "label": acc.get("label") or acc.get("email_address"), "unseen": unseen, "offline": (acc.get("last_sync_status") == "offline")})
                if include_recent and unseen > 0:
                    c_res = mc.query_cached_messages(conn, username, [acc], folder="INBOX", page=1, limit=10, filter_mode="unread")
                    recent_unread.extend(c_res.get("messages") or [])
                continue
            except Exception:
                pass
        M = None
        try:
            acc["password"] = decrypt_secret(acc["password_enc"])
            M = _connect_imap(acc)
            styp, sdata = M.status(_quote_imap_box("INBOX"), "(UNSEEN)")
            unseen = 0
            if styp == "OK" and sdata and sdata[0]:
                sline = sdata[0].decode("utf-8", errors="replace")
                m = re.search(r"UNSEEN\s+(\d+)", sline, re.I)
                if m:
                    unseen = int(m.group(1))
            total_unseen += unseen
            per_account.append({"id": int(acc["id"]), "label": acc.get("label") or acc.get("email_address"), "unseen": unseen})
            if include_recent and unseen > 0:
                if M.select(_quote_imap_box("INBOX"), readonly=True)[0] == "OK":
                    utyp, udata = M.uid("SEARCH", None, "UNSEEN")
                    uids = udata[0].split() if (utyp == "OK" and udata and udata[0]) else []
                    uids.reverse()
                    for m_row in _fetch_headers_for_uids(M, uids[:10], acc, "INBOX", {}, {}):
                        recent_unread.append(m_row)
        except Exception:
            continue
        finally:
            if M:
                try:
                    M.logout()
                except Exception:
                    pass
    recent_unread.sort(key=lambda x: x.get("date") or "", reverse=True)
    return {
        "has_accounts": len(accs) > 0,
        "total_unseen": total_unseen,
        "per_account": per_account,
        "due_snoozes": due_snoozes,
        "recent_unread": recent_unread[:15],
        "offline_accounts": offline_accounts,
        "pending_queue": mc.get_pending_queue_count(conn, username),
    }


# ==================== ONE-CLICK MAILTO UNSUBSCRIBE ====================

def mail_unsubscribe_mailto(conn, username, account_id, mailto_uri):
    uri = str(mailto_uri or "").strip()
    if not uri.lower().startswith("mailto:"):
        raise RuntimeError("Invalid mailto URI.")
    parsed = urlparse(uri)
    target = unquote(parsed.path or "").strip()
    if not re.match(r"^[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}$", target):
        raise RuntimeError("Invalid unsubscribe email address.")
    qs = parse_qs(parsed.query)
    subj = (qs.get("subject") or ["Unsubscribe"])[0][:150]
    body = (qs.get("body") or ["Unsubscribe"])[0][:500]
    acc = _get_account_row(conn, username, account_id, with_password=True)
    msg = EmailMessage()
    msg["From"] = acc["email_address"]
    msg["To"] = target
    msg["Subject"] = subj
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain=acc["email_address"].split("@")[-1])
    msg.set_content(body)
    S = _connect_smtp(acc)
    try:
        S.sendmail(acc["email_address"], [target], msg.as_bytes())
    finally:
        try:
            S.quit()
        except Exception:
            pass
    return {"ok": True, "sent_to": target}


# ==================== ARCHIVE EMAIL TO PDF ====================

def _pdf_escape(s):
    # Encode into WinAnsi (cp1252) safely for Helvetica standard Type1 font
    b = str(s or "").encode("cp1252", errors="replace").decode("latin-1")
    return b.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _build_simple_pdf(title, meta_lines, body_text):
    import textwrap
    page_w, page_h = 595, 842
    margin_x = 48
    max_chars = 84
    lines = []
    # Title block
    for tl in textwrap.wrap(str(title or "(Sans objet)"), width=56) or ["(Sans objet)"]:
        lines.append(("H", tl))
    lines.append(("SEP", ""))
    for ml in meta_lines:
        for wl in textwrap.wrap(str(ml), width=max_chars) or [""]:
            lines.append(("M", wl))
    lines.append(("SEP", ""))
    raw_body = html.unescape(str(body_text or "")).replace("\r\n", "\n").replace("\r", "\n")
    for para in raw_body.split("\n"):
        if not para.strip():
            lines.append(("B", ""))
        else:
            for wl in textwrap.wrap(para, width=max_chars, replace_whitespace=False):
                lines.append(("B", wl))

    # Paginate
    pages = []
    cur_page = []
    y = page_h - 54
    for kind, txt in lines:
        step = 18 if kind == "H" else (10 if kind == "SEP" else 13.5)
        if y - step < 52:
            pages.append(cur_page)
            cur_page = []
            y = page_h - 54
        cur_page.append((kind, y, txt))
        y -= step
    if cur_page or not pages:
        pages.append(cur_page)

    # Assemble PDF objects
    objs = []
    objs.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    # Placeholder for Pages object (index 1 -> id 2)
    objs.append(b"")
    # Font objects: 3 = Helvetica, 4 = Helvetica-Bold
    objs.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>\nendobj\n")
    objs.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>\nendobj\n")

    page_ids = []
    total_pages = len(pages)
    for idx, p_lines in enumerate(pages, start=1):
        cmds = []
        for kind, py, txt in p_lines:
            if kind == "SEP":
                cmds.append(f"0.82 0.84 0.88 RG 0.6 w {margin_x} {py:.1f} m {page_w - margin_x} {py:.1f} l S")
            elif kind == "H":
                cmds.append(f"BT /F2 14 Tf 0.08 0.09 0.12 rg {margin_x} {py:.1f} Td ({_pdf_escape(txt)}) Tj ET")
            elif kind == "M":
                cmds.append(f"BT /F1 9.5 Tf 0.30 0.33 0.38 rg {margin_x} {py:.1f} Td ({_pdf_escape(txt)}) Tj ET")
            else:
                if txt:
                    cmds.append(f"BT /F1 10 Tf 0.10 0.10 0.12 rg {margin_x} {py:.1f} Td ({_pdf_escape(txt)}) Tj ET")
        footer = f"IsrBox Mail Archive — Page {idx}/{total_pages}"
        cmds.append(f"BT /F1 8 Tf 0.45 0.47 0.52 rg {margin_x} 26 Td ({_pdf_escape(footer)}) Tj ET")
        stream_bytes = ("\n".join(cmds) + "\n").encode("latin-1", errors="replace")
        content_id = len(objs) + 1
        objs.append(f"{content_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("ascii") + stream_bytes + b"endstream\nendobj\n")
        page_id = len(objs) + 1
        page_ids.append(page_id)
        objs.append(
            f"{page_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {page_w} {page_h}] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {content_id} 0 R >>\nendobj\n".encode("ascii")
        )

    kids_str = " ".join(f"{pid} 0 R" for pid in page_ids)
    objs[1] = f"2 0 obj\n<< /Type /Pages /Kids [{kids_str}] /Count {len(page_ids)} >>\nendobj\n".encode("ascii")

    out = bytearray(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii"))
    return bytes(out)


def mail_export_pdf_to_share(conn, username, account_id, folder, uid, share_key, rel_dir, resolve_safe_path_fn, write_as_user_fn):
    import tempfile
    m = mail_read_message(conn, username, account_id, folder, uid)
    subj = m.get("subject") or f"email_{uid}"
    meta_lines = [
        f"De : {m.get('from', '')}",
        f"A : {m.get('to', '')}",
    ]
    if m.get("cc"):
        meta_lines.append(f"Cc : {m.get('cc')}")
    meta_lines.append(f"Date : {m.get('date', '')}")
    if m.get("attachments"):
        att_names = ", ".join(a.get("filename", "") for a in m["attachments"])
        meta_lines.append(f"Pieces jointes : {att_names}")

    body_txt = m.get("body_text") or _strip_html(m.get("body_html") or "")
    pdf_bytes = _build_simple_pdf(subj, meta_lines, body_txt)

    clean_stem = re.sub(r'[<>:"/\\|?*\x00-\x1f]+', "_", subj).strip(" .")[:75] or f"email_{uid}"
    fname = clean_stem + ".pdf"
    info, base_real, target_dir = resolve_safe_path_fn(conn, username, share_key, rel_dir or "")
    if not os.path.isdir(target_dir):
        target_dir = os.path.dirname(target_dir)
    cand = fname
    dest = os.path.join(target_dir, cand)
    n = 1
    while os.path.exists(dest):
        cand = f"{clean_stem} ({n}).pdf"
        dest = os.path.join(target_dir, cand)
        n += 1
    with tempfile.NamedTemporaryFile(prefix="mail_pdf_", suffix=".pdf", delete=False) as tf:
        tf.write(pdf_bytes)
        tmp_p = tf.name
    try:
        write_as_user_fn(username, info, base_real, tmp_p, dest)
    finally:
        if os.path.exists(tmp_p):
            os.unlink(tmp_p)
    norm_rel = os.path.relpath(dest, base_real).replace(os.sep, "/")
    return {"ok": True, "rel": norm_rel, "name": cand, "share": share_key}


