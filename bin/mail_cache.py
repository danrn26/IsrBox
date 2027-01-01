"""Local MariaDB Mail Cache, Incremental IMAP Sync, Auto Attachment Cache & Offline Queue."""

import os
import re
import pwd
import json
import time
import fcntl
import errno
import shutil
import socket
import hashlib
import imaplib
import smtplib
import subprocess
from datetime import datetime, timedelta, timezone
from email import policy
from email.parser import BytesParser
from contextlib import contextmanager

APP_DIR = "/opt/samba-manager"
MAIL_CACHE_DIR = f"{APP_DIR}/data/mail_cache"
MAIL_CACHE_SUBDIR_NAME = ".isrbox_mail_cache"
MAIL_QUEUE_DIR = f"{APP_DIR}/data/mail_queue"
UPLOAD_TMP_DIR = f"{APP_DIR}/tmp"

IMAP_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def _mh():
    import mail_helper as mh
    return mh


def _safe_user_seg(username):
    clean = re.sub(r"[^a-zA-Z0-9._-]", "_", str(username or "user")).strip(".") or "user"
    return clean[:64]


def _get_data_dir(conn):
    """Read IsrBox Samba data_dir from MariaDB settings (default /data)."""
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT v FROM settings WHERE k='data_dir' LIMIT 1")
            row = cur.fetchone()
            if row and row.get("v"):
                return str(row["v"]).strip()
    except Exception:
        pass
    return "/data"


def get_cache_root(conn=None):
    """Return active attachment cache root: <data_dir>/.isrbox_mail_cache when data_dir exists (so Linux UID quota counts attachments), else fallback MAIL_CACHE_DIR."""
    if conn is not None:
        dd = _get_data_dir(conn)
        if dd and os.path.isdir(dd):
            return os.path.join(dd, MAIL_CACHE_SUBDIR_NAME)
    return MAIL_CACHE_DIR


def _allowed_cache_roots(conn=None):
    roots = [MAIL_CACHE_DIR]
    if conn is not None:
        r = get_cache_root(conn)
        if r not in roots:
            roots.insert(0, r)
    return roots


def _folder_hash(folder):
    return hashlib.sha1(str(folder or "INBOX").encode("utf-8", errors="replace")).hexdigest()[:16]


def _parse_iso_to_mysql_dt(date_iso):
    s = str(date_iso or "").strip()
    if not s:
        return None
    try:
        dt = datetime.fromisoformat(s.replace("Z", "+00:00"))
        if dt.tzinfo is not None:
            dt = dt.astimezone(timezone.utc).replace(tzinfo=None)
        return dt.strftime("%Y-%m-%d %H:%M:%S")
    except Exception:
        return None


def _fmt_dt(val):
    if not val:
        return ""
    if hasattr(val, "strftime"):
        return val.strftime("%Y-%m-%d %H:%M:%S")
    return str(val)


def is_connectivity_error(exc):
    """Return True if an exception looks like a network/offline/timeout issue (not bad credentials or validation)."""
    if isinstance(exc, (socket.timeout, TimeoutError, socket.gaierror, ConnectionError, OSError)):
        return True
    if isinstance(exc, (imaplib.IMAP4.abort, smtplib.SMTPServerDisconnected, smtplib.SMTPConnectError)):
        return True
    low = str(exc or "").lower()
    auth_markers = (
        "authentication", "invalid credentials", "login failed", "application-specific password",
        "bad credentials", "535", "534", "recipient", "no valid recipient", "invalid email",
        "blocked", "not permitted", "invalid host",
    )
    if any(k in low for k in auth_markers):
        return False
    net_markers = (
        "timed out", "timeout", "temporary failure in name resolution", "name or service not known",
        "network is unreachable", "no route to host", "connection refused", "connection reset",
        "broken pipe", "eof occurred", "nodename nor servname", "cannot connect", "unreachable",
        "dns", "socket error", "failed to resolve",
    )
    return any(k in low for k in net_markers)


@contextmanager
def _account_sync_lock(account_id):
    os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
    lock_path = os.path.join(UPLOAD_TMP_DIR, f"mail_sync_{int(account_id)}.lock")
    fd = os.open(lock_path, os.O_CREAT | os.O_RDWR, 0o600)
    locked = False
    try:
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            locked = True
        except OSError as e:
            if e.errno in (errno.EACCES, errno.EAGAIN):
                yield False
                return
            raise
        yield True
    finally:
        if locked:
            try:
                fcntl.flock(fd, fcntl.LOCK_UN)
            except Exception:
                pass
        try:
            os.close(fd)
        except Exception:
            pass


def _is_path_in_dir(path, base_dir):
    if not path:
        return False
    try:
        real_base = os.path.realpath(base_dir)
        real_p = os.path.realpath(path)
        return real_p.startswith(real_base + os.sep)
    except Exception:
        return False


def _is_allowed_cache_path(path, conn=None):
    return any(_is_path_in_dir(path, r) for r in _allowed_cache_roots(conn))


def _unlink_cache_files(paths, conn=None):
    for p in paths or []:
        if p and _is_allowed_cache_path(p, conn) and os.path.isfile(p):
            try:
                os.unlink(p)
            except OSError:
                pass


def _unlink_queue_files(attachments_json):
    if not attachments_json:
        return
    try:
        for att in json.loads(attachments_json):
            p = att.get("path") or ""
            if p and _is_path_in_dir(p, MAIL_QUEUE_DIR) and os.path.isfile(p):
                try:
                    os.unlink(p)
                except OSError:
                    pass
    except Exception:
        pass


def _chown_for_user_quota(path, username):
    """Best-effort chown to Linux user UID (gid=0) so Linux usrquota accounts for cached attachments."""
    if os.geteuid() != 0:
        return
    try:
        pw = pwd.getpwnam(username)
        os.chown(path, pw.pw_uid, 0)
    except Exception:
        pass


def _get_linux_quota_used_bytes(username, data_dir):
    """Query Linux filesystem quota usage (bytes) for username on data_dir's mount point."""
    try:
        res = subprocess.run(
            ["quota", "-u", "-w", "-p", str(username)],
            capture_output=True, text=True, timeout=5,
        )
        lines = [ln.strip() for ln in (res.stdout or "").splitlines() if ln.strip()]
        if len(lines) >= 3:
            # Parse lines starting from row 3 (filesystem blocks soft hard ...)
            # Match mount point if multiple filesystems exist, else take first data row
            target_dev = None
            try:
                if data_dir and os.path.exists(data_dir):
                    target_dev = os.stat(data_dir).st_dev
            except OSError:
                target_dev = None
            fallback_kb = 0
            for ln in lines[2:]:
                parts = ln.split()
                if len(parts) < 4:
                    continue
                fs_tok = parts[0]
                blocks_tok = parts[1].rstrip("*")
                if not blocks_tok.isdigit():
                    continue
                kb = int(blocks_tok)
                if fallback_kb == 0:
                    fallback_kb = kb
                if target_dev is not None and fs_tok.startswith("/"):
                    try:
                        # Check mount point via df or direct match
                        df_r = subprocess.run(["df", "--output=source", data_dir], capture_output=True, text=True, timeout=3)
                        src_lines = [x.strip() for x in (df_r.stdout or "").splitlines() if x.strip()]
                        if len(src_lines) >= 2 and src_lines[-1] == fs_tok:
                            return kb * 1024
                    except Exception:
                        pass
            return fallback_kb * 1024
    except Exception:
        pass
    return 0


def get_mail_usage_by_user(conn, data_dir=None):
    """Return dict {username: {mail_db_bytes, att_on_data_dir_bytes, att_legacy_bytes, mail_att_bytes, mail_bytes}}."""
    dd = data_dir or _get_data_dir(conn)
    dd_cache_prefix = os.path.realpath(os.path.join(dd, MAIL_CACHE_SUBDIR_NAME)) + os.sep if dd else ""
    usage = {}
    with conn.cursor() as cur:
        cur.execute(
            """SELECT username,
                      COALESCE(SUM(LENGTH(COALESCE(body_html,'')) + LENGTH(COALESCE(body_text,'')) + 512), 0) AS db_bytes
               FROM mail_cache_messages GROUP BY username"""
        )
        for r in cur.fetchall():
            u = r["username"]
            usage[u] = {
                "mail_db_bytes": int(r.get("db_bytes") or 0),
                "att_on_data_dir_bytes": 0,
                "att_legacy_bytes": 0,
                "mail_att_bytes": 0,
                "mail_bytes": int(r.get("db_bytes") or 0),
            }
        cur.execute("SELECT username, storage_path, size_bytes FROM mail_cache_attachments")
        for r in cur.fetchall():
            u = r["username"]
            sz = int(r.get("size_bytes") or 0)
            sp = str(r.get("storage_path") or "")
            ent = usage.setdefault(u, {
                "mail_db_bytes": 0, "att_on_data_dir_bytes": 0, "att_legacy_bytes": 0,
                "mail_att_bytes": 0, "mail_bytes": 0,
            })
            if dd_cache_prefix and sp.startswith(dd_cache_prefix):
                ent["att_on_data_dir_bytes"] += sz
            else:
                ent["att_legacy_bytes"] += sz
            ent["mail_att_bytes"] += sz
            ent["mail_bytes"] = ent["mail_db_bytes"] + ent["mail_att_bytes"]
    return usage


def get_user_unified_quota(conn, username, linux_used_bytes=None):
    """Compute unified Samba Files + Mail Cache (MariaDB + attachments) usage against smb_users.quota_gb."""
    dd = _get_data_dir(conn)
    dd_cache_prefix = os.path.realpath(os.path.join(dd, MAIL_CACHE_SUBDIR_NAME)) + os.sep if dd else ""

    quota_gb = 0
    mail_db_bytes = 0
    att_on_data_dir_bytes = 0
    att_legacy_bytes = 0

    with conn.cursor() as cur:
        cur.execute("SELECT quota_gb FROM smb_users WHERE username=%s LIMIT 1", (username,))
        urow = cur.fetchone()
        if urow and urow.get("quota_gb"):
            quota_gb = max(0, int(urow["quota_gb"]))

        cur.execute(
            """SELECT COALESCE(SUM(LENGTH(COALESCE(body_html,'')) + LENGTH(COALESCE(body_text,'')) + 512), 0) AS db_bytes
               FROM mail_cache_messages WHERE username=%s""",
            (username,),
        )
        mrow = cur.fetchone()
        mail_db_bytes = int((mrow or {}).get("db_bytes") or 0)

        cur.execute(
            "SELECT storage_path, size_bytes FROM mail_cache_attachments WHERE username=%s",
            (username,),
        )
        for r in cur.fetchall():
            sz = int(r.get("size_bytes") or 0)
            sp = str(r.get("storage_path") or "")
            if dd_cache_prefix and sp.startswith(dd_cache_prefix):
                att_on_data_dir_bytes += sz
            else:
                att_legacy_bytes += sz

    if linux_used_bytes is None:
        linux_used_bytes = _get_linux_quota_used_bytes(username, dd)
    linux_used_bytes = max(0, int(linux_used_bytes or 0))

    # Avoid double-counting: attachments stored under <data_dir>/.isrbox_mail_cache/<user>
    # are owned by <user>, so Linux usrquota already counts them inside linux_used_bytes.
    files_bytes = max(0, linux_used_bytes - att_on_data_dir_bytes)
    mail_att_bytes = att_on_data_dir_bytes + att_legacy_bytes
    mail_bytes = mail_db_bytes + mail_att_bytes
    total_used_bytes = files_bytes + mail_bytes
    quota_bytes = quota_gb * 1024 * 1024 * 1024
    free_bytes = max(0, quota_bytes - total_used_bytes) if quota_bytes > 0 else 0
    pct = round(min(100.0, (total_used_bytes / quota_bytes) * 100.0), 1) if quota_bytes > 0 else 0.0

    return {
        "quota_gb": quota_gb,
        "quota_bytes": quota_bytes,
        "files_bytes": files_bytes,
        "mail_db_bytes": mail_db_bytes,
        "mail_att_bytes": mail_att_bytes,
        "mail_bytes": mail_bytes,
        "total_used_bytes": total_used_bytes,
        "free_bytes": free_bytes,
        "pct": pct,
        "over_quota": bool(quota_bytes > 0 and total_used_bytes >= quota_bytes),
        "files_full": bool(quota_bytes > 0 and files_bytes >= quota_bytes),
    }


def enforce_user_mail_quota(conn, username, needed_bytes=0, linux_used_bytes=None):
    """Ensure user's unified (Samba files + Mail cache) stays within smb_users.quota_gb.
    Auto-evicts oldest cached attachments first, then oldest cached email bodies (never touches Samba files or IMAP)."""
    q = get_user_unified_quota(conn, username, linux_used_bytes=linux_used_bytes)
    if q["quota_bytes"] <= 0:
        return {"allowed": True, "evicted_attachments": 0, "evicted_bodies": 0, "freed_bytes": 0, "quota": q}

    needed_bytes = max(0, int(needed_bytes or 0))
    projected = q["total_used_bytes"] + needed_bytes
    if projected <= q["quota_bytes"]:
        return {"allowed": True, "evicted_attachments": 0, "evicted_bodies": 0, "freed_bytes": 0, "quota": q}

    # Add small headroom (min 2% of quota or 50 MB) so eviction doesn't thrash on every message
    headroom = min(50 * 1024 * 1024, int(q["quota_bytes"] * 0.02))
    target_free = (projected - q["quota_bytes"]) + headroom
    freed = 0
    ev_att = 0
    ev_bod = 0

    # Phase 1: Evict oldest cached attachments from disk
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, storage_path, size_bytes FROM mail_cache_attachments WHERE username=%s ORDER BY created_at ASC, id ASC LIMIT 500",
            (username,),
        )
        att_rows = cur.fetchall()
    del_att_ids = []
    del_paths = []
    for r in att_rows:
        if freed >= target_free:
            break
        del_att_ids.append(int(r["id"]))
        if r.get("storage_path"):
            del_paths.append(r["storage_path"])
        freed += int(r.get("size_bytes") or 0)
        ev_att += 1
    if del_att_ids:
        with conn.cursor() as cur:
            for i in range(0, len(del_att_ids), 200):
                chunk = del_att_ids[i:i + 200]
                ph = ",".join(["%s"] * len(chunk))
                cur.execute(f"DELETE FROM mail_cache_attachments WHERE username=%s AND id IN ({ph})", [username] + chunk)
        _unlink_cache_files(del_paths, conn)

    # Phase 2: If still over quota, evict oldest cached email bodies (keeping headers intact!)
    if freed < target_free:
        with conn.cursor() as cur:
            cur.execute(
                """SELECT id, (LENGTH(COALESCE(body_html,'')) + LENGTH(COALESCE(body_text,''))) AS bsz
                   FROM mail_cache_messages
                   WHERE username=%s AND body_fetched=1
                   ORDER BY date_ts ASC, id ASC LIMIT 500""",
                (username,),
            )
            bod_rows = cur.fetchall()
        ev_msg_ids = []
        for r in bod_rows:
            if freed >= target_free:
                break
            ev_msg_ids.append(int(r["id"]))
            freed += int(r.get("bsz") or 0)
            ev_bod += 1
        if ev_msg_ids:
            with conn.cursor() as cur:
                for i in range(0, len(ev_msg_ids), 200):
                    chunk = ev_msg_ids[i:i + 200]
                    ph = ",".join(["%s"] * len(chunk))
                    cur.execute(
                        f"UPDATE mail_cache_messages SET body_fetched=0, body_html='', body_text='' WHERE username=%s AND id IN ({ph})",
                        [username] + chunk,
                    )

    # Recompute unified quota (adjust simulated linux_used_bytes if passed in tests)
    adj_linux = max(0, linux_used_bytes - freed) if linux_used_bytes is not None else None
    q_after = get_user_unified_quota(conn, username, linux_used_bytes=adj_linux)
    allowed = (q_after["total_used_bytes"] + needed_bytes) <= q_after["quota_bytes"]
    return {
        "allowed": allowed,
        "evicted_attachments": ev_att,
        "evicted_bodies": ev_bod,
        "freed_bytes": freed,
        "quota": q_after,
    }


def store_cached_attachment_bytes(conn, username, account_id, folder, uid, part_id, fname, ctype, payload):
    """Save attachment bytes on disk under <data_dir>/.isrbox_mail_cache/<user>/ (UID-owned for Linux quota) and record in mail_cache_attachments."""
    if not payload:
        return ""
    # Enforce user's unified Samba + Mail quota before writing
    enf = enforce_user_mail_quota(conn, username, needed_bytes=len(payload))
    if not enf.get("allowed"):
        return ""

    uid_int = int(uid)
    part_int = int(part_id)
    acc_id = int(account_id)
    fhash = _folder_hash(folder)
    root_dir = get_cache_root(conn)
    os.makedirs(root_dir, mode=0o700, exist_ok=True)
    try:
        os.chmod(root_dir, 0o700)
    except OSError:
        pass
    user_dir = os.path.join(root_dir, _safe_user_seg(username))
    acc_dir = os.path.join(user_dir, str(acc_id))
    target_dir = os.path.join(acc_dir, fhash)
    os.makedirs(target_dir, mode=0o700, exist_ok=True)
    for d_path in (user_dir, acc_dir, target_dir):
        _chown_for_user_quota(d_path, username)

    target_path = os.path.join(target_dir, f"{uid_int}_{part_int}.bin")
    tmp_path = target_path + f".tmp.{os.getpid()}"
    try:
        with open(tmp_path, "wb") as f:
            f.write(payload)
        try:
            os.chmod(tmp_path, 0o600)
        except OSError:
            pass
        _chown_for_user_quota(tmp_path, username)
        os.replace(tmp_path, target_path)
    except OSError as e:
        if os.path.exists(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
        if e.errno in (errno.EDQUOT, errno.ENOSPC):
            return ""
        raise

    sha = hashlib.sha256(payload).hexdigest()
    safe_name = str(fname or f"attachment_{part_int}")[:255]
    safe_ctype = str(ctype or "application/octet-stream")[:128]
    with conn.cursor() as cur:
        cur.execute(
            """INSERT INTO mail_cache_attachments
               (username, account_id, folder, uid, part_id, filename, content_type, size_bytes, storage_path, sha256)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)
               ON DUPLICATE KEY UPDATE
                 filename=VALUES(filename), content_type=VALUES(content_type),
                 size_bytes=VALUES(size_bytes), storage_path=VALUES(storage_path), sha256=VALUES(sha256)""",
            (username, acc_id, str(folder), uid_int, part_int, safe_name, safe_ctype, len(payload), target_path, sha),
        )
    return target_path


def get_cached_attachment_bytes(conn, username, account_id, folder, uid, part_id):
    """Return (filename, content_type, bytes) if attachment is cached on disk, else None."""
    with conn.cursor() as cur:
        cur.execute(
            """SELECT filename, content_type, storage_path
               FROM mail_cache_attachments
               WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s AND part_id=%s LIMIT 1""",
            (username, int(account_id), str(folder), int(uid), int(part_id)),
        )
        row = cur.fetchone()
    if not row:
        return None
    sp = row.get("storage_path") or ""
    if not _is_allowed_cache_path(sp, conn) or not os.path.isfile(sp):
        return None
    try:
        with open(sp, "rb") as f:
            data = f.read()
        return row.get("filename") or f"attachment_{part_id}", row.get("content_type") or "application/octet-stream", data
    except OSError:
        return None


def _auto_cache_attachments_from_msg(conn, username, account_id, folder, uid, msg, max_mb):
    """Walk MIME parts and automatically store attachments <= max_mb MB into MAIL_CACHE_DIR."""
    cached_part_ids = set()
    max_bytes = int(max_mb or 0) * 1024 * 1024
    if max_bytes <= 0 or not msg.is_multipart():
        return cached_part_ids
    mh = _mh()
    part_idx = 0
    for part in msg.walk():
        if part.is_multipart():
            continue
        part_idx += 1
        ctype = (part.get_content_type() or "application/octet-stream").lower()
        disp = (part.get_content_disposition() or "").lower()
        fname = mh._decode_mime_header(part.get_filename())
        if not (disp == "attachment" or (fname and ctype not in ("text/plain", "text/html"))):
            continue
        try:
            payload = part.get_payload(decode=True) or b""
        except Exception:
            payload = b""
        if 0 < len(payload) <= max_bytes:
            clean_name = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", os.path.basename(fname or f"attachment_{part_idx}")).strip(".") or f"attachment_{part_idx}"
            try:
                saved_p = store_cached_attachment_bytes(conn, username, account_id, folder, uid, part_idx, clean_name, ctype, payload)
                if saved_p:
                    cached_part_ids.add(str(part_idx))
            except Exception:
                pass
    return cached_part_ids


def cache_upsert_full_message(conn, username, acc, folder, uid, raw_bytes, flags_str, uidvalidity=0, mark_seen=False):
    """Parse RFC822 bytes, store full message + auto-cached attachments in MariaDB/disk, return parsed dict."""
    mh = _mh()
    uid_int = int(uid)
    acc_id = int(acc["id"])
    fl_low = str(flags_str or "").lower()
    seen = True if mark_seen else ("\\seen" in fl_low)
    starred = "\\flagged" in fl_low
    answered = "\\answered" in fl_low

    msg = BytesParser(policy=policy.default).parsebytes(raw_bytes)
    body_html, body_text, attachments, ics_texts = mh._extract_message_parts(msg)
    auth_sec = mh._analyze_mail_security(msg, body_html)
    unsub = mh._parse_list_unsubscribe(msg)

    max_mb = int(acc.get("cache_att_max_mb") if acc.get("cache_att_max_mb") is not None else 10)
    cached_ids = _auto_cache_attachments_from_msg(conn, username, acc_id, folder, uid_int, msg, max_mb)
    for a in attachments:
        a["cached"] = str(a.get("part_id")) in cached_ids

    subj = mh._decode_mime_header(msg.get("Subject")) or "(Sans objet)"
    sender = mh._decode_mime_header(msg.get("From"))
    to_addr = mh._decode_mime_header(msg.get("To"))
    cc_addr = mh._decode_mime_header(msg.get("Cc"))
    reply_to = mh._decode_mime_header(msg.get("Reply-To"))
    mid = str(msg.get("Message-ID") or "").strip()[:255]
    irt = str(msg.get("In-Reply-To") or "").strip()[:255]
    refs = str(msg.get("References") or "").strip()
    date_iso = mh._parse_date_iso(msg.get("Date"))
    date_ts = _parse_iso_to_mysql_dt(date_iso)
    tkey = mh._normalize_thread_key(subj, mid, irt, refs)[:255]
    has_att = 1 if attachments else 0

    with conn.cursor() as cur:
        cur.execute(
            """INSERT INTO mail_cache_messages
               (username, account_id, folder, uid, uidvalidity, subject, sender, to_addr, cc_addr, reply_to,
                message_id, in_reply_to, references_hdr, thread_key, date_iso, date_ts, size_bytes,
                seen, starred, answered, has_attachments, body_fetched, body_html, body_text,
                attachments_json, ics_json, auth_security_json, unsubscribe_json)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,1,%s,%s,%s,%s,%s,%s)
               ON DUPLICATE KEY UPDATE
                 uidvalidity=IF(VALUES(uidvalidity)>0, VALUES(uidvalidity), uidvalidity),
                 subject=VALUES(subject), sender=VALUES(sender), to_addr=VALUES(to_addr),
                 cc_addr=VALUES(cc_addr), reply_to=VALUES(reply_to),
                 message_id=VALUES(message_id), in_reply_to=VALUES(in_reply_to),
                 references_hdr=VALUES(references_hdr), thread_key=VALUES(thread_key),
                 date_iso=VALUES(date_iso), date_ts=VALUES(date_ts), size_bytes=VALUES(size_bytes),
                 seen=VALUES(seen), starred=VALUES(starred), answered=VALUES(answered),
                 has_attachments=VALUES(has_attachments), body_fetched=1,
                 body_html=VALUES(body_html), body_text=VALUES(body_text),
                 attachments_json=VALUES(attachments_json), ics_json=VALUES(ics_json),
                 auth_security_json=VALUES(auth_security_json), unsubscribe_json=VALUES(unsubscribe_json)""",
            (
                username, acc_id, str(folder), uid_int, int(uidvalidity or 0),
                subj[:500], sender[:500], to_addr[:500], cc_addr, reply_to[:500],
                mid, irt, refs, tkey, date_iso[:40], date_ts, len(raw_bytes),
                1 if seen else 0, 1 if starred else 0, 1 if answered else 0, has_att,
                body_html, body_text,
                json.dumps(attachments, ensure_ascii=False),
                json.dumps(ics_texts, ensure_ascii=False),
                json.dumps(auth_sec, ensure_ascii=False),
                json.dumps(unsub, ensure_ascii=False),
            ),
        )

    return {
        "uid": str(uid_int),
        "account_id": acc_id,
        "account_label": acc.get("label") or acc.get("email_address") or "",
        "account_color": acc.get("color") or "#38bdf8",
        "folder": str(folder),
        "subject": subj,
        "from": sender,
        "to": to_addr,
        "cc": cc_addr,
        "reply_to": reply_to,
        "message_id": mid,
        "in_reply_to": irt,
        "references": refs,
        "date": date_iso,
        "starred": starred,
        "seen": seen,
        "body_html": body_html,
        "body_text": body_text,
        "attachments": attachments,
        "ics_texts": ics_texts,
        "auth_security": auth_sec,
        "unsubscribe": unsub,
        "cached": True,
    }


def _cache_upsert_headers(conn, username, acc, folder, header_msgs, uidvalidity=0):
    if not header_msgs:
        return
    acc_id = int(acc["id"])
    with conn.cursor() as cur:
        for m in header_msgs:
            uid_int = int(m["uid"])
            date_iso = str(m.get("date") or "")[:40]
            date_ts = _parse_iso_to_mysql_dt(date_iso)
            cur.execute(
                """INSERT INTO mail_cache_messages
                   (username, account_id, folder, uid, uidvalidity, subject, sender, to_addr,
                    message_id, in_reply_to, thread_key, date_iso, date_ts, size_bytes,
                    seen, starred, answered, has_attachments, body_fetched)
                   VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,0)
                   ON DUPLICATE KEY UPDATE
                     seen=VALUES(seen), starred=VALUES(starred), answered=VALUES(answered),
                     size_bytes=IF(VALUES(size_bytes)>0, VALUES(size_bytes), size_bytes)""",
                (
                    username, acc_id, str(folder), uid_int, int(uidvalidity or 0),
                    str(m.get("subject") or "(Sans objet)")[:500],
                    str(m.get("from") or "")[:500],
                    str(m.get("to") or "")[:500],
                    str(m.get("message_id") or "")[:255],
                    str(m.get("in_reply_to") or "")[:255],
                    str(m.get("thread_key") or "")[:255],
                    date_iso, date_ts, int(m.get("size") or 0),
                    1 if m.get("seen") else 0,
                    1 if m.get("starred") else 0,
                    1 if m.get("answered") else 0,
                    1 if m.get("has_attachments") else 0,
                ),
            )


def _refresh_folder_counts_from_cache(conn, username, account_id, folder):
    with conn.cursor() as cur:
        cur.execute(
            """SELECT COUNT(*) AS total_c, SUM(CASE WHEN seen=0 THEN 1 ELSE 0 END) AS unseen_c
               FROM mail_cache_messages
               WHERE username=%s AND account_id=%s AND folder=%s""",
            (username, int(account_id), str(folder)),
        )
        r = cur.fetchone() or {}
        tot = int(r.get("total_c") or 0)
        uns = int(r.get("unseen_c") or 0)
        cur.execute(
            """UPDATE mail_cache_folders SET total_count=%s, unseen_count=%s
               WHERE username=%s AND account_id=%s AND folder=%s""",
            (tot, uns, username, int(account_id), str(folder)),
        )


def _delete_cached_folder_messages(conn, username, account_id, folder, uids=None):
    """Remove cached messages (all in folder or specific UIDs) and delete their cached disk attachments."""
    acc_id = int(account_id)
    paths = []
    with conn.cursor() as cur:
        if uids is None:
            cur.execute(
                "SELECT storage_path FROM mail_cache_attachments WHERE username=%s AND account_id=%s AND folder=%s",
                (username, acc_id, str(folder)),
            )
            paths = [r["storage_path"] for r in cur.fetchall() if r.get("storage_path")]
            cur.execute(
                "DELETE FROM mail_cache_attachments WHERE username=%s AND account_id=%s AND folder=%s",
                (username, acc_id, str(folder)),
            )
            cur.execute(
                "DELETE FROM mail_cache_messages WHERE username=%s AND account_id=%s AND folder=%s",
                (username, acc_id, str(folder)),
            )
        else:
            clean_uids = [int(u) for u in uids if str(u).isdigit()]
            if not clean_uids:
                return
            for i in range(0, len(clean_uids), 200):
                chunk = clean_uids[i:i + 200]
                ph = ",".join(["%s"] * len(chunk))
                cur.execute(
                    f"SELECT storage_path FROM mail_cache_attachments WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                    [username, acc_id, str(folder)] + chunk,
                )
                paths.extend(r["storage_path"] for r in cur.fetchall() if r.get("storage_path"))
                cur.execute(
                    f"DELETE FROM mail_cache_attachments WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                    [username, acc_id, str(folder)] + chunk,
                )
                cur.execute(
                    f"DELETE FROM mail_cache_messages WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                    [username, acc_id, str(folder)] + chunk,
                )
    _unlink_cache_files(paths, conn)


def _get_uidvalidity_from_imap(M):
    try:
        typ, data = M.response("UIDVALIDITY")
        if data and data[0]:
            s = data[0].decode("ascii", errors="ignore") if isinstance(data[0], bytes) else str(data[0])
            m = re.search(r"(\d+)", s)
            if m:
                return int(m.group(1))
    except Exception:
        pass
    return 0


def _sync_single_folder_on_conn(conn, M, username, acc, folder_info, full=False, max_headers=150, max_bodies=25):
    mh = _mh()
    acc_id = int(acc["id"])
    fname = folder_info["name"]
    role = folder_info.get("role") or "custom"
    sync_days = int(acc.get("sync_days") if acc.get("sync_days") is not None else 90)

    typ, _ = M.select(mh._quote_imap_box(fname), readonly=True)
    if typ != "OK":
        return {"folder": fname, "new": 0, "bodies": 0, "deleted": 0}

    uidvalidity = _get_uidvalidity_from_imap(M)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT uidvalidity FROM mail_cache_folders WHERE username=%s AND account_id=%s AND folder=%s LIMIT 1",
            (username, acc_id, fname),
        )
        frow = cur.fetchone()
    old_uv = int(frow["uidvalidity"]) if frow and frow.get("uidvalidity") else 0

    if full or (uidvalidity > 0 and old_uv > 0 and uidvalidity != old_uv):
        _delete_cached_folder_messages(conn, username, acc_id, fname)

    # Build search window
    if sync_days > 0:
        since_dt = datetime.now() - timedelta(days=sync_days)
        imap_since = f"{since_dt.day:02d}-{IMAP_MONTHS[since_dt.month - 1]}-{since_dt.year}"
        search_crit = f"SINCE {imap_since}"
    else:
        search_crit = "ALL"

    try:
        styp, sdata = M.uid("SEARCH", None, search_crit)
    except Exception:
        styp, sdata = M.uid("SEARCH", None, "ALL")

    server_uids = []
    if styp == "OK" and sdata and sdata[0]:
        for tok in sdata[0].split():
            ts = tok.decode("ascii", errors="ignore") if isinstance(tok, bytes) else str(tok)
            if ts.isdigit():
                server_uids.append(int(ts))

    # Cap junk/trash slightly so spam folders never overwhelm local DB
    if role in ("trash", "junk") and len(server_uids) > 60:
        server_uids = server_uids[-60:]

    server_uid_set = set(server_uids)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT uid, body_fetched, seen, starred, answered FROM mail_cache_messages WHERE username=%s AND account_id=%s AND folder=%s",
            (username, acc_id, fname),
        )
        cached_rows = cur.fetchall()

    cached_map = {int(r["uid"]): r for r in cached_rows}
    cached_uid_set = set(cached_map.keys())

    # 1. Remove messages deleted on IMAP server
    removed_uids = sorted(cached_uid_set - server_uid_set)
    if removed_uids:
        _delete_cached_folder_messages(conn, username, acc_id, fname, removed_uids)

    # 2. Discover new UIDs (newest first)
    new_uids = sorted(server_uid_set - cached_uid_set, reverse=True)
    fetched_new = 0
    fetched_bodies = 0

    if new_uids:
        batch_headers = new_uids[:max_headers]
        # Fetch headers in chunks of 50
        for i in range(0, len(batch_headers), 50):
            chunk = [str(u) for u in batch_headers[i:i + 50]]
            hdr_msgs = mh._fetch_headers_for_uids(M, chunk, acc, fname, {}, {})
            _cache_upsert_headers(conn, username, acc, fname, hdr_msgs, uidvalidity=uidvalidity)
            fetched_new += len(hdr_msgs)

    # 3. Reconcile IMAP flags on up to 150 most recent existing UIDs in one single roundtrip
    existing_recent = sorted(server_uid_set & cached_uid_set, reverse=True)[:150]
    if existing_recent:
        seq = ",".join(str(u) for u in existing_recent)
        try:
            ftyp, fdata = M.uid("FETCH", seq, "(UID FLAGS)")
            if ftyp == "OK" and fdata:
                updates = []
                for item in fdata:
                    line = item[0] if isinstance(item, tuple) else item
                    if not line:
                        continue
                    sline = line.decode("utf-8", errors="replace") if isinstance(line, bytes) else str(line)
                    mu = re.search(r"UID\s+(\d+)", sline, re.I)
                    if not mu:
                        continue
                    u_int = int(mu.group(1))
                    mf = re.search(r"FLAGS\s+\(([^)]*)\)", sline, re.I)
                    fl_low = (mf.group(1) if mf else "").lower()
                    n_seen = 1 if "\\seen" in fl_low else 0
                    n_star = 1 if "\\flagged" in fl_low else 0
                    n_ans = 1 if "\\answered" in fl_low else 0
                    old = cached_map.get(u_int)
                    if old and (int(old["seen"]) != n_seen or int(old["starred"]) != n_star or int(old["answered"]) != n_ans):
                        updates.append((n_seen, n_star, n_ans, username, acc_id, fname, u_int))
                if updates:
                    with conn.cursor() as cur:
                        cur.executemany(
                            "UPDATE mail_cache_messages SET seen=%s, starred=%s, answered=%s WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s",
                            updates,
                        )
        except Exception:
            pass

    # 4. Backfill full bodies + auto-cache attachments for newest messages missing body_fetched=1
    if max_bodies > 0:
        q_chk = enforce_user_mail_quota(conn, username)
        if q_chk.get("allowed"):
            with conn.cursor() as cur:
                cur.execute(
                    """SELECT uid FROM mail_cache_messages
                       WHERE username=%s AND account_id=%s AND folder=%s AND body_fetched=0
                       ORDER BY date_ts DESC, uid DESC LIMIT %s""",
                    (username, acc_id, fname, int(max_bodies)),
                )
                missing_body_uids = [int(r["uid"]) for r in cur.fetchall()]
            for u_int in missing_body_uids:
                try:
                    ftyp, fdata = M.uid("FETCH", str(u_int), "(FLAGS BODY.PEEK[])")
                    if ftyp != "OK" or not fdata or not isinstance(fdata[0], tuple):
                        continue
                    meta_line = fdata[0][0].decode("utf-8", errors="replace")
                    raw_bytes = fdata[0][1]
                    m_fl = re.search(r"FLAGS\s+\(([^)]*)\)", meta_line, re.I)
                    fl_str = m_fl.group(1) if m_fl else ""
                    cache_upsert_full_message(conn, username, acc, fname, u_int, raw_bytes, fl_str, uidvalidity=uidvalidity, mark_seen=False)
                    fetched_bodies += 1
                    if fetched_bodies % 5 == 0:
                        if not enforce_user_mail_quota(conn, username).get("allowed"):
                            break
                except Exception:
                    continue

    # Update folder metadata & counts
    with conn.cursor() as cur:
        cur.execute(
            """SELECT COUNT(*) AS total_c, SUM(CASE WHEN seen=0 THEN 1 ELSE 0 END) AS unseen_c
               FROM mail_cache_messages
               WHERE username=%s AND account_id=%s AND folder=%s""",
            (username, acc_id, fname),
        )
        cnt = cur.fetchone() or {}
        tot = int(cnt.get("total_c") or 0)
        uns = int(cnt.get("unseen_c") or 0)
        cur.execute(
            """UPDATE mail_cache_folders
               SET uidvalidity=%s, total_count=%s, unseen_count=%s, last_sync_at=NOW()
               WHERE username=%s AND account_id=%s AND folder=%s""",
            (uidvalidity, tot, uns, username, acc_id, fname),
        )

    return {"folder": fname, "new": fetched_new, "bodies": fetched_bodies, "deleted": len(removed_uids)}


def sync_account(conn, username, account_id, full=False, quick=False, target_folder="", resolve_share_file_fn=None):
    """Synchronize one mail account's folders, headers, full bodies & attachments into MariaDB/disk."""
    mh = _mh()
    acc = mh._get_account_row(conn, username, account_id, with_password=True)
    acc_id = int(acc["id"])

    with _account_sync_lock(acc_id) as acquired:
        if not acquired:
            return {"ok": True, "skipped": True, "reason": "sync_in_progress", "account_id": acc_id}

        # Flush offline queue for this account first
        q_res = {"processed": 0, "failed": 0}
        try:
            q_res = flush_offline_queue(conn, username=username, account_id=acc_id, resolve_share_file_fn=resolve_share_file_fn)
        except Exception:
            pass

        with conn.cursor() as cur:
            cur.execute("UPDATE mail_accounts SET last_sync_status='syncing' WHERE id=%s", (acc_id,))

        M = None
        try:
            M = mh._connect_imap(acc)
            folders = mh._list_folders_on_conn(M)
            quota = mh._get_imap_quota(M)
            delim = mh._get_imap_delimiter(M)

            # Upsert folder list
            live_names = set()
            with conn.cursor() as cur:
                for f in folders:
                    live_names.add(f["name"])
                    cur.execute(
                        """INSERT INTO mail_cache_folders (username, account_id, folder, display_name, role, flags_str, unseen_count)
                           VALUES (%s,%s,%s,%s,%s,%s,%s)
                           ON DUPLICATE KEY UPDATE
                             display_name=VALUES(display_name), role=VALUES(role), flags_str=VALUES(flags_str)""",
                        (username, acc_id, f["name"], f["display"], f["role"], "", int(f.get("unseen") or 0)),
                    )
                cur.execute("SELECT folder FROM mail_cache_folders WHERE username=%s AND account_id=%s", (username, acc_id))
                old_folders = [r["folder"] for r in cur.fetchall()]
                for old_f in old_folders:
                    if old_f not in live_names:
                        _delete_cached_folder_messages(conn, username, acc_id, old_f)
                        cur.execute(
                            "DELETE FROM mail_cache_folders WHERE username=%s AND account_id=%s AND folder=%s",
                            (username, acc_id, old_f),
                        )

            # Select which folders to sync this pass
            role_prio = {"inbox": 0, "sent": 1, "drafts": 2, "archive": 3, "custom": 4, "trash": 5, "junk": 6}
            ordered = sorted(folders, key=lambda x: (role_prio.get(x["role"], 4), x["display"].lower()))

            if quick and target_folder:
                selected = [f for f in ordered if f["name"] == target_folder]
                if not selected:
                    selected = ordered[:1]
                max_hdr = 100
                max_bod = 18
            elif quick:
                selected = [f for f in ordered if f["role"] in ("inbox", "sent", "drafts")][:3]
                max_hdr = 80
                max_bod = 15
            else:
                selected = ordered[:20]
                max_hdr = 200 if full else 120
                max_bod = 35 if full else 25

            total_new = 0
            total_bodies = 0
            total_deleted = 0
            remaining_body_budget = 60 if not quick else 20

            for f in selected:
                b_budget = min(max_bod, remaining_body_budget)
                if f["role"] in ("trash", "junk") and target_folder != f["name"]:
                    b_budget = min(b_budget, 5)
                res = _sync_single_folder_on_conn(
                    conn, M, username, acc, f, full=full, max_headers=max_hdr, max_bodies=b_budget,
                )
                total_new += res["new"]
                total_bodies += res["bodies"]
                total_deleted += res["deleted"]
                remaining_body_budget = max(0, remaining_body_budget - res["bodies"])

            # Final unified Samba + Mail quota enforcement pass (auto-evicts oldest cache if over user quota)
            q_enf = enforce_user_mail_quota(conn, username)
            sync_err_note = ""
            if not q_enf.get("allowed"):
                sync_err_note = "Quota disque utilisateur atteint — mise en cache des nouveaux corps/pièces jointes en pause."

            with conn.cursor() as cur:
                cur.execute(
                    """UPDATE mail_accounts
                       SET last_sync_at=NOW(), last_sync_status='ok', last_sync_error=%s,
                           quota_json=%s, delimiter=%s
                       WHERE id=%s""",
                    (sync_err_note, json.dumps(quota) if quota else "", delim[:8], acc_id),
                )

            return {
                "ok": True,
                "account_id": acc_id,
                "folders_synced": len(selected),
                "new_messages": total_new,
                "bodies_cached": total_bodies,
                "deleted_messages": total_deleted,
                "queue_flushed": q_res.get("processed", 0),
                "evicted_attachments": q_enf.get("evicted_attachments", 0),
                "evicted_bodies": q_enf.get("evicted_bodies", 0),
                "local_quota": q_enf.get("quota"),
                "offline": False,
            }
        except Exception as e:
            offline = is_connectivity_error(e)
            status = "offline" if offline else "error"
            err_msg = mh._format_safe_mail_error(e)[:500]
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE mail_accounts SET last_sync_status=%s, last_sync_error=%s WHERE id=%s",
                    (status, err_msg, acc_id),
                )
            return {
                "ok": False,
                "account_id": acc_id,
                "offline": offline,
                "error": err_msg,
                "queue_flushed": q_res.get("processed", 0),
            }
        finally:
            if M:
                try:
                    M.logout()
                except Exception:
                    pass


def get_pending_queue_count(conn, username, account_id=None):
    with conn.cursor() as cur:
        if account_id:
            cur.execute(
                "SELECT COUNT(*) AS c FROM mail_offline_queue WHERE username=%s AND account_id=%s AND status IN ('pending','error')",
                (username, int(account_id)),
            )
        else:
            cur.execute(
                "SELECT COUNT(*) AS c FROM mail_offline_queue WHERE username=%s AND status IN ('pending','error')",
                (username,),
            )
        r = cur.fetchone()
    return int(r["c"]) if r else 0


def get_cached_folders(conn, username, acc):
    acc_id = int(acc["id"])
    with conn.cursor() as cur:
        cur.execute(
            """SELECT folder, display_name, role, unseen_count, total_count, last_sync_at
               FROM mail_cache_folders
               WHERE username=%s AND account_id=%s""",
            (username, acc_id),
        )
        rows = cur.fetchall()
    if not rows:
        return None
    role_order = {"inbox": 0, "sent": 1, "drafts": 2, "archive": 3, "junk": 4, "trash": 5, "custom": 6}
    folders = []
    for r in rows:
        folders.append({
            "name": r["folder"],
            "display": r["display_name"] or r["folder"],
            "role": r["role"] or "custom",
            "unseen": int(r.get("unseen_count") or 0),
            "total": int(r.get("total_count") or 0),
        })
    folders.sort(key=lambda x: (role_order.get(x["role"], 6), x["display"].lower()))
    quota = None
    if acc.get("quota_json"):
        try:
            quota = json.loads(acc["quota_json"])
        except Exception:
            quota = None
    return {
        "folders": folders,
        "quota": quota,
        "local_quota": get_user_unified_quota(conn, username),
        "delimiter": acc.get("delimiter") or "/",
        "cached": True,
        "offline": (acc.get("last_sync_status") == "offline"),
        "last_sync_at": _fmt_dt(acc.get("last_sync_at")),
        "last_sync_status": acc.get("last_sync_status") or "idle",
        "pending_queue": get_pending_queue_count(conn, username, acc_id),
    }


def _build_cached_sql_where(username, acc_ids, folder, query, filter_mode, adv, unified=False):
    clauses = ["username=%s"]
    params = [username]

    if acc_ids:
        ph = ",".join(["%s"] * len(acc_ids))
        clauses.append(f"account_id IN ({ph})")
        params.extend([int(x) for x in acc_ids])

    if unified:
        clauses.append("LOWER(folder)='inbox'")
    elif folder and folder != "__ALL__":
        clauses.append("folder=%s")
        params.append(str(folder))

    fm = str(filter_mode or "all").lower()
    if fm == "unread":
        clauses.append("seen=0")
    elif fm == "starred":
        clauses.append("starred=1")
    elif fm == "attachments":
        clauses.append("has_attachments=1")

    if isinstance(adv, dict):
        if adv.get("from"):
            clauses.append("sender LIKE %s")
            params.append(f"%{str(adv['from']).strip()}%")
        if adv.get("to"):
            clauses.append("(to_addr LIKE %s OR cc_addr LIKE %s)")
            v = f"%{str(adv['to']).strip()}%"
            params.extend([v, v])
        if adv.get("subject"):
            clauses.append("subject LIKE %s")
            params.append(f"%{str(adv['subject']).strip()}%")
        if adv.get("since"):
            clauses.append("date_ts >= %s")
            params.append(str(adv["since"]).strip() + " 00:00:00")
        if adv.get("before"):
            clauses.append("date_ts <= %s")
            params.append(str(adv["before"]).strip() + " 23:59:59")
        if adv.get("has_attachments"):
            clauses.append("has_attachments=1")

    q = str(query or "").strip()
    if q:
        tokens = [t for t in re.split(r"\s+", q) if t][:6]
        for tok in tokens:
            like = f"%{tok}%"
            clauses.append("(subject LIKE %s OR sender LIKE %s OR to_addr LIKE %s OR body_text LIKE %s OR attachments_json LIKE %s)")
            params.extend([like, like, like, like, like])

    return " AND ".join(clauses), params


def _row_to_list_msg(r, acc_map, tags_map, snooze_map):
    acc_id = int(r["account_id"])
    acc = acc_map.get(acc_id, {})
    uid_str = str(r["uid"])
    fname = r["folder"]
    key = (acc_id, str(fname), uid_str)
    return {
        "uid": uid_str,
        "account_id": acc_id,
        "account_label": acc.get("label") or acc.get("email_address") or "",
        "account_color": acc.get("color") or "#38bdf8",
        "folder": fname,
        "subject": r.get("subject") or "(Sans objet)",
        "from": r.get("sender") or "",
        "to": r.get("to_addr") or "",
        "date": r.get("date_iso") or "",
        "size": int(r.get("size_bytes") or 0),
        "seen": bool(r.get("seen")),
        "starred": bool(r.get("starred")),
        "answered": bool(r.get("answered")),
        "high_priority": False,
        "has_attachments": bool(r.get("has_attachments")),
        "body_cached": bool(r.get("body_fetched")),
        "message_id": r.get("message_id") or "",
        "in_reply_to": r.get("in_reply_to") or "",
        "thread_key": r.get("thread_key") or "",
        "tags": tags_map.get(key, []),
        "snooze": snooze_map.get(key),
    }


def query_cached_messages(conn, username, accs, folder="INBOX", page=1, limit=30, query="", filter_mode="all", adv=None, unified=False):
    mh = _mh()
    adv = adv if isinstance(adv, dict) else {}
    page = max(1, int(page or 1))
    limit = max(5, min(80, int(limit or 30)))
    acc_map = {int(a["id"]): a for a in accs}
    acc_ids = list(acc_map.keys())
    tags_map, snooze_map = mh._load_msg_meta_maps(conn, username, acc_ids)

    tag_filter_id = int(adv.get("tag_id") or 0) if str(adv.get("tag_id") or "").isdigit() else 0
    all_folders = bool(adv.get("all_folders"))
    target_folder = "__ALL__" if (all_folders or tag_filter_id > 0) else folder

    where_sql, params = _build_cached_sql_where(
        username, acc_ids, target_folder, query, filter_mode, adv, unified=unified,
    )

    extra_join = ""
    if tag_filter_id > 0:
        extra_join = " INNER JOIN mail_msg_tags mt ON mt.username=m.username AND mt.account_id=m.account_id AND mt.folder=m.folder AND mt.uid=CAST(m.uid AS CHAR) AND mt.tag_id=%s"
        where_sql = re.sub(r"\b(username|account_id|folder|seen|starred|has_attachments|sender|to_addr|cc_addr|subject|date_ts|body_text|attachments_json)\b", r"m.\1", where_sql)
        query_params = [tag_filter_id] + params
        from_clause = f"mail_cache_messages m{extra_join}"
        order_clause = "ORDER BY m.date_ts DESC, m.uid DESC"
        select_cols = "m.account_id, m.folder, m.uid, m.subject, m.sender, m.to_addr, m.date_iso, m.size_bytes, m.seen, m.starred, m.answered, m.has_attachments, m.body_fetched, m.message_id, m.in_reply_to, m.thread_key"
    else:
        query_params = params
        from_clause = "mail_cache_messages"
        order_clause = "ORDER BY date_ts DESC, uid DESC"
        select_cols = "account_id, folder, uid, subject, sender, to_addr, date_iso, size_bytes, seen, starred, answered, has_attachments, body_fetched, message_id, in_reply_to, thread_key"

    with conn.cursor() as cur:
        cur.execute(f"SELECT COUNT(*) AS c FROM {from_clause} WHERE {where_sql}", query_params)
        total = int((cur.fetchone() or {}).get("c") or 0)
        offset = (page - 1) * limit
        cur.execute(
            f"SELECT {select_cols} FROM {from_clause} WHERE {where_sql} {order_clause} LIMIT %s OFFSET %s",
            query_params + [limit, offset],
        )
        rows = cur.fetchall()

    messages = [_row_to_list_msg(r, acc_map, tags_map, snooze_map) for r in rows]
    any_offline = any((a.get("last_sync_status") == "offline") for a in accs)
    last_sync = max((_fmt_dt(a.get("last_sync_at")) for a in accs), default="")
    pending_q = get_pending_queue_count(conn, username, acc_ids[0] if len(acc_ids) == 1 else None)

    return {
        "folder": "__ALL__" if all_folders else ("INBOX" if unified else folder),
        "unified": bool(unified),
        "page": page,
        "limit": limit,
        "total": total,
        "messages": messages,
        "cached": True,
        "offline": any_offline,
        "last_sync_at": last_sync,
        "pending_queue": pending_q,
        "errors": [],
    }


def get_cached_message(conn, username, acc, folder, uid):
    mh = _mh()
    acc_id = int(acc["id"])
    uid_int = int(uid)
    with conn.cursor() as cur:
        cur.execute(
            """SELECT * FROM mail_cache_messages
               WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s LIMIT 1""",
            (username, acc_id, str(folder), uid_int),
        )
        row = cur.fetchone()
        if not row:
            return None
        cur.execute(
            "SELECT part_id, storage_path FROM mail_cache_attachments WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s",
            (username, acc_id, str(folder), uid_int),
        )
        att_rows = cur.fetchall()

    cached_parts = {
        str(ar["part_id"])
        for ar in att_rows
        if ar.get("storage_path") and _is_allowed_cache_path(ar["storage_path"], conn) and os.path.isfile(ar["storage_path"])
    }

    if not row.get("body_fetched"):
        return {"_partial": True, "row": row}

    try:
        attachments = json.loads(row.get("attachments_json") or "[]")
    except Exception:
        attachments = []
    for a in attachments:
        a["cached"] = str(a.get("part_id")) in cached_parts

    try:
        ics_texts = json.loads(row.get("ics_json") or "[]")
    except Exception:
        ics_texts = []
    try:
        auth_sec = json.loads(row.get("auth_security_json") or "{}")
    except Exception:
        auth_sec = {}
    try:
        unsub = json.loads(row.get("unsubscribe_json") or "{}")
    except Exception:
        unsub = {}

    tags_map, snooze_map = mh._load_msg_meta_maps(conn, username, [acc_id])
    key = (acc_id, str(folder), str(uid_int))

    was_unseen = not bool(row.get("seen"))
    if was_unseen:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_cache_messages SET seen=1 WHERE username=%s AND account_id=%s AND folder=%s AND uid=%s",
                (username, acc_id, str(folder), uid_int),
            )
        _refresh_folder_counts_from_cache(conn, username, acc_id, folder)
        # Enqueue mark_read cleanly (deduplicated) so opening cached mail is 0ms latency!
        enqueue_offline_action(conn, username, acc_id, "mark_read", folder, str(uid_int))

    return {
        "uid": str(uid_int),
        "account_id": acc_id,
        "account_label": acc.get("label") or acc.get("email_address") or "",
        "account_color": acc.get("color") or "#38bdf8",
        "folder": str(folder),
        "subject": row.get("subject") or "(Sans objet)",
        "from": row.get("sender") or "",
        "to": row.get("to_addr") or "",
        "cc": row.get("cc_addr") or "",
        "reply_to": row.get("reply_to") or "",
        "message_id": row.get("message_id") or "",
        "in_reply_to": row.get("in_reply_to") or "",
        "references": row.get("references_hdr") or "",
        "date": row.get("date_iso") or "",
        "starred": bool(row.get("starred")),
        "seen": True,
        "body_html": row.get("body_html") or "",
        "body_text": row.get("body_text") or "",
        "attachments": attachments,
        "ics_texts": ics_texts,
        "auth_security": auth_sec,
        "unsubscribe": unsub,
        "tags": tags_map.get(key, []),
        "snooze": snooze_map.get(key),
        "cached": True,
        "offline": (acc.get("last_sync_status") == "offline"),
    }


def apply_local_message_action(conn, username, account_id, folder, uids, op, target_folder=""):
    """Optimistically update MariaDB cache immediately for message actions."""
    acc_id = int(account_id)
    clean_uids = [int(u) for u in uids if str(u).isdigit()]
    if not clean_uids:
        return
    ph = ",".join(["%s"] * len(clean_uids))
    with conn.cursor() as cur:
        if op == "mark_read":
            cur.execute(
                f"UPDATE mail_cache_messages SET seen=1 WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                [username, acc_id, str(folder)] + clean_uids,
            )
        elif op == "mark_unread":
            cur.execute(
                f"UPDATE mail_cache_messages SET seen=0 WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                [username, acc_id, str(folder)] + clean_uids,
            )
        elif op == "star":
            cur.execute(
                f"UPDATE mail_cache_messages SET starred=1 WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                [username, acc_id, str(folder)] + clean_uids,
            )
        elif op == "unstar":
            cur.execute(
                f"UPDATE mail_cache_messages SET starred=0 WHERE username=%s AND account_id=%s AND folder=%s AND uid IN ({ph})",
                [username, acc_id, str(folder)] + clean_uids,
            )
        elif op in ("move", "delete"):
            _delete_cached_folder_messages(conn, username, acc_id, folder, clean_uids)
    _refresh_folder_counts_from_cache(conn, username, acc_id, folder)
    if target_folder:
        _refresh_folder_counts_from_cache(conn, username, acc_id, target_folder)


def apply_local_folder_action(conn, username, account_id, folder, op):
    acc_id = int(account_id)
    with conn.cursor() as cur:
        if op == "mark_all_read":
            cur.execute(
                "UPDATE mail_cache_messages SET seen=1 WHERE username=%s AND account_id=%s AND folder=%s",
                (username, acc_id, str(folder)),
            )
        elif op == "empty_folder":
            _delete_cached_folder_messages(conn, username, acc_id, folder)
    _refresh_folder_counts_from_cache(conn, username, acc_id, folder)


def enqueue_offline_action(conn, username, account_id, action_type, folder="", uids_csv="", target_folder="", payload_json="", attachments_json=""):
    """Insert an offline operation into mail_offline_queue (deduplicating identical pending flag actions)."""
    acc_id = int(account_id)
    with conn.cursor() as cur:
        if action_type in ("mark_read", "mark_unread", "star", "unstar") and uids_csv:
            cur.execute(
                """SELECT id FROM mail_offline_queue
                   WHERE username=%s AND account_id=%s AND action_type=%s AND folder=%s AND uids_csv=%s AND status='pending' LIMIT 1""",
                (username, acc_id, action_type, str(folder), str(uids_csv)),
            )
            row = cur.fetchone()
            if row:
                return int(row["id"])
        cur.execute(
            """INSERT INTO mail_offline_queue
               (username, account_id, action_type, folder, uids_csv, target_folder, payload_json, attachments_json, status)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,'pending')""",
            (username, acc_id, action_type, str(folder), str(uids_csv), str(target_folder), payload_json or "", attachments_json or ""),
        )
        return int(cur.lastrowid)


def persist_staged_files_for_queue(staged_list):
    """Copy uploaded temp files into MAIL_QUEUE_DIR so they survive until offline send succeeds."""
    os.makedirs(MAIL_QUEUE_DIR, mode=0o700, exist_ok=True)
    tmp_base = os.path.realpath(UPLOAD_TMP_DIR)
    queue_base = os.path.realpath(MAIL_QUEUE_DIR)
    persisted = []
    for st in (staged_list or [])[:20]:
        sp = st.get("path") or ""
        fn = os.path.basename(st.get("name") or "file.bin")
        if not sp or not os.path.isfile(sp):
            continue
        real_sp = os.path.realpath(sp)
        if real_sp.startswith(queue_base + os.sep):
            persisted.append({"path": real_sp, "name": fn})
            continue
        if not real_sp.startswith(tmp_base + os.sep):
            continue
        dst = os.path.join(MAIL_QUEUE_DIR, "off_" + os.urandom(10).hex())
        shutil.copy2(real_sp, dst)
        try:
            os.chmod(dst, 0o600)
        except OSError:
            pass
        persisted.append({"path": dst, "name": fn})
    return persisted


def flush_offline_queue(conn, username=None, account_id=None, resolve_share_file_fn=None):
    """Replay pending items from mail_offline_queue to IMAP/SMTP."""
    mh = _mh()
    processed = 0
    failed = 0
    clauses = ["status='pending'"]
    params = []
    if username:
        clauses.append("username=%s")
        params.append(username)
    if account_id:
        clauses.append("account_id=%s")
        params.append(int(account_id))
    where_sql = " AND ".join(clauses)

    with conn.cursor() as cur:
        cur.execute(f"SELECT * FROM mail_offline_queue WHERE {where_sql} ORDER BY id ASC LIMIT 40", params)
        items = cur.fetchall()

    for row in items:
        qid = int(row["id"])
        u = row["username"]
        acc_id = int(row["account_id"])
        act = row["action_type"]
        folder = row.get("folder") or "INBOX"
        uids_csv = row.get("uids_csv") or ""
        target = row.get("target_folder") or ""
        retries = int(row.get("retries") or 0)
        try:
            if act in ("mark_read", "mark_unread", "star", "unstar", "move", "delete"):
                mh.mail_message_action(conn, u, acc_id, folder, uids_csv, act, target, _from_queue=True)
            elif act in ("mark_all_read", "empty_folder"):
                mh.mail_folder_action(conn, u, acc_id, folder, act, _from_queue=True)
            elif act == "send":
                mh.mail_send_or_draft(
                    conn, u, acc_id, row.get("payload_json") or "{}",
                    row.get("attachments_json") or "[]", is_draft=False,
                    resolve_share_file_fn=resolve_share_file_fn, _from_queue=True,
                )
            elif act == "draft":
                mh.mail_send_or_draft(
                    conn, u, acc_id, row.get("payload_json") or "{}",
                    row.get("attachments_json") or "[]", is_draft=True,
                    resolve_share_file_fn=resolve_share_file_fn, _from_queue=True,
                )
            with conn.cursor() as cur:
                cur.execute("DELETE FROM mail_offline_queue WHERE id=%s", (qid,))
            _unlink_queue_files(row.get("attachments_json"))
            processed += 1
        except Exception as e:
            failed += 1
            err_msg = mh._format_safe_mail_error(e)[:500]
            new_retries = retries + 1
            # Keep pending on connectivity error up to 20 retries, mark error on permanent failure or too many retries
            next_status = "pending" if (is_connectivity_error(e) and new_retries < 20) else "error"
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE mail_offline_queue SET status=%s, retries=%s, last_error=%s WHERE id=%s",
                    (next_status, new_retries, err_msg, qid),
                )
    return {"processed": processed, "failed": failed}


def _open_isolated_db():
    """Open a dedicated MariaDB connection for a background sync worker thread."""
    import pymysql
    cfg_path = "/opt/samba-manager/config/mariadb.cnf"
    cfg = {}
    with open(cfg_path, "r", encoding="utf-8") as f:
        for line in f:
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.strip().split("=", 1)
                cfg[k.strip()] = v.strip()
    return pymysql.connect(
        host=cfg.get("DB_HOST", "127.0.0.1"),
        port=int(cfg.get("DB_PORT", 3306)),
        user=cfg["DB_USER"],
        password=cfg["DB_PASS"],
        database=cfg["DB_NAME"],
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=True,
        connect_timeout=5,
        read_timeout=60,
        write_timeout=60,
    )


def sync_due_accounts(conn, username=None, resolve_share_file_fn=None, max_workers=4):
    """Run incremental IMAP sync on all accounts whose sync interval has elapsed (parallel for multi-user)."""
    from concurrent.futures import ThreadPoolExecutor, as_completed

    synced = 0
    errors = 0
    with conn.cursor() as cur:
        if username:
            cur.execute(
                """SELECT id, username FROM mail_accounts
                   WHERE username=%s AND cache_enabled=1 AND sync_interval_min > 0
                     AND (last_sync_at IS NULL OR TIMESTAMPDIFF(MINUTE, last_sync_at, NOW()) >= sync_interval_min)
                   ORDER BY last_sync_at ASC LIMIT 15""",
                (username,),
            )
        else:
            cur.execute(
                """SELECT id, username FROM mail_accounts
                   WHERE cache_enabled=1 AND sync_interval_min > 0
                     AND (last_sync_at IS NULL OR TIMESTAMPDIFF(MINUTE, last_sync_at, NOW()) >= sync_interval_min)
                   ORDER BY last_sync_at ASC LIMIT 40"""
            )
        due = cur.fetchall()

    if not due:
        return {"accounts_synced": 0, "accounts_errors": 0}

    if len(due) == 1 or max_workers <= 1:
        for row in due:
            res = sync_account(conn, row["username"], int(row["id"]), full=False, quick=False, resolve_share_file_fn=resolve_share_file_fn)
            if res.get("ok"):
                synced += 1
            else:
                errors += 1
        return {"accounts_synced": synced, "accounts_errors": errors}

    def _sync_one(row):
        w_conn = None
        try:
            w_conn = _open_isolated_db()
            return sync_account(w_conn, row["username"], int(row["id"]), full=False, quick=False, resolve_share_file_fn=resolve_share_file_fn)
        except Exception as e:
            return {"ok": False, "error": str(e)}
        finally:
            if w_conn is not None:
                try:
                    w_conn.close()
                except Exception:
                    pass

    workers = min(int(max_workers), len(due))
    with ThreadPoolExecutor(max_workers=workers) as ex:
        futs = [ex.submit(_sync_one, row) for row in due]
        for fut in as_completed(futs):
            try:
                res = fut.result()
                if res and res.get("ok"):
                    synced += 1
                else:
                    errors += 1
            except Exception:
                errors += 1

    return {"accounts_synced": synced, "accounts_errors": errors}


def sync_due_dav_accounts(conn, interval_min=15):
    """Run background CardDAV & CalDAV/ICS sync for accounts not synced within `interval_min` minutes."""
    card_ok, card_err = 0, 0
    cal_ok, cal_err = 0, 0
    iv = max(5, int(interval_min or 15))

    # 1) External CardDAV addressbooks
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, username FROM mail_carddav_accounts "
                "WHERE last_sync_at IS NULL OR TIMESTAMPDIFF(MINUTE, last_sync_at, NOW()) >= %s "
                "ORDER BY last_sync_at ASC LIMIT 10",
                (iv,),
            )
            card_due = cur.fetchall()
        if card_due:
            import contacts_manager as cm
            for row in card_due:
                try:
                    cm.carddav_sync_account(conn, row["username"], int(row["id"]))
                    card_ok += 1
                except Exception:
                    card_err += 1
    except Exception:
        pass

    # 2) External CalDAV / ICS calendars
    try:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT id, username FROM mail_caldav_accounts "
                "WHERE last_sync_at IS NULL OR TIMESTAMPDIFF(MINUTE, last_sync_at, NOW()) >= %s "
                "ORDER BY last_sync_at ASC LIMIT 10",
                (iv,),
            )
            cal_due = cur.fetchall()
        if cal_due:
            import calendar_manager as calm
            for row in cal_due:
                try:
                    calm.caldav_sync_account(conn, row["username"], int(row["id"]))
                    cal_ok += 1
                except Exception:
                    cal_err += 1
    except Exception:
        pass

    return {
        "carddav_synced": card_ok,
        "carddav_errors": card_err,
        "caldav_synced": cal_ok,
        "caldav_errors": cal_err,
    }


def purge_account_cache(conn, username, account_id=0):
    """Delete cached folders, messages, and disk attachments for one account (or all accounts for user)."""
    acc_id = int(account_id or 0)
    with conn.cursor() as cur:
        if acc_id > 0:
            cur.execute("SELECT storage_path FROM mail_cache_attachments WHERE username=%s AND account_id=%s", (username, acc_id))
            paths = [r["storage_path"] for r in cur.fetchall() if r.get("storage_path")]
            cur.execute("DELETE FROM mail_cache_attachments WHERE username=%s AND account_id=%s", (username, acc_id))
            cur.execute("DELETE FROM mail_cache_messages WHERE username=%s AND account_id=%s", (username, acc_id))
            cur.execute("DELETE FROM mail_cache_folders WHERE username=%s AND account_id=%s", (username, acc_id))
            cur.execute(
                "UPDATE mail_accounts SET last_sync_at=NULL, last_sync_status='idle', last_sync_error='' WHERE username=%s AND id=%s",
                (username, acc_id),
            )
            sub_segs = (_safe_user_seg(username), str(acc_id))
        else:
            cur.execute("SELECT storage_path FROM mail_cache_attachments WHERE username=%s", (username,))
            paths = [r["storage_path"] for r in cur.fetchall() if r.get("storage_path")]
            cur.execute("DELETE FROM mail_cache_attachments WHERE username=%s", (username,))
            cur.execute("DELETE FROM mail_cache_messages WHERE username=%s", (username,))
            cur.execute("DELETE FROM mail_cache_folders WHERE username=%s", (username,))
            cur.execute(
                "UPDATE mail_accounts SET last_sync_at=NULL, last_sync_status='idle', last_sync_error='' WHERE username=%s",
                (username,),
            )
            sub_segs = (_safe_user_seg(username),)

    _unlink_cache_files(paths, conn)
    for root in _allowed_cache_roots(conn):
        acc_dir = os.path.join(root, *sub_segs)
        if _is_path_in_dir(acc_dir, root) and os.path.isdir(acc_dir):
            try:
                shutil.rmtree(acc_dir, ignore_errors=True)
            except Exception:
                pass
    return {"ok": True, "purged_files": len(paths)}


def get_cache_status(conn, username):
    """Return full local DB cache statistics, unified Samba+Mail quota, per-account config, and offline queue items."""
    with conn.cursor() as cur:
        cur.execute(
            """SELECT id, label, email_address, color, cache_enabled, sync_days, sync_interval_min,
                      cache_att_max_mb, last_sync_at, last_sync_status, last_sync_error
               FROM mail_accounts WHERE username=%s ORDER BY id ASC""",
            (username,),
        )
        accs = cur.fetchall()

        cur.execute(
            """SELECT account_id,
                      COUNT(*) AS msg_count,
                      SUM(CASE WHEN body_fetched=1 THEN 1 ELSE 0 END) AS body_count,
                      COALESCE(SUM(LENGTH(COALESCE(body_html,'')) + LENGTH(COALESCE(body_text,'')) + 512), 0) AS db_bytes
               FROM mail_cache_messages WHERE username=%s GROUP BY account_id""",
            (username,),
        )
        msg_stats = {int(r["account_id"]): r for r in cur.fetchall()}

        cur.execute(
            """SELECT account_id, COUNT(*) AS folder_count
               FROM mail_cache_folders WHERE username=%s GROUP BY account_id""",
            (username,),
        )
        fld_stats = {int(r["account_id"]): int(r["folder_count"]) for r in cur.fetchall()}

        cur.execute(
            """SELECT account_id, COUNT(*) AS att_count, COALESCE(SUM(size_bytes), 0) AS att_bytes
               FROM mail_cache_attachments WHERE username=%s GROUP BY account_id""",
            (username,),
        )
        att_stats = {int(r["account_id"]): r for r in cur.fetchall()}

        cur.execute(
            """SELECT id, account_id, action_type, folder, uids_csv, target_folder, payload_json,
                      status, retries, last_error, created_at
               FROM mail_offline_queue WHERE username=%s ORDER BY id DESC LIMIT 50""",
            (username,),
        )
        q_rows = cur.fetchall()

    accounts_out = []
    totals = {"folders": 0, "messages": 0, "bodies": 0, "db_bytes": 0, "attachments": 0, "att_bytes": 0}
    for a in accs:
        aid = int(a["id"])
        ms = msg_stats.get(aid, {})
        as_ = att_stats.get(aid, {})
        fc = fld_stats.get(aid, 0)
        mc = int(ms.get("msg_count") or 0)
        bc = int(ms.get("body_count") or 0)
        dbb = int(ms.get("db_bytes") or 0)
        ac = int(as_.get("att_count") or 0)
        ab = int(as_.get("att_bytes") or 0)
        totals["folders"] += fc
        totals["messages"] += mc
        totals["bodies"] += bc
        totals["db_bytes"] += dbb
        totals["attachments"] += ac
        totals["att_bytes"] += ab
        accounts_out.append({
            "id": aid,
            "label": a.get("label") or a.get("email_address") or "",
            "email_address": a.get("email_address") or "",
            "color": a.get("color") or "#38bdf8",
            "cache_enabled": bool(a.get("cache_enabled")),
            "sync_days": int(a.get("sync_days") if a.get("sync_days") is not None else 90),
            "sync_interval_min": int(a.get("sync_interval_min") if a.get("sync_interval_min") is not None else 5),
            "cache_att_max_mb": int(a.get("cache_att_max_mb") if a.get("cache_att_max_mb") is not None else 10),
            "last_sync_at": _fmt_dt(a.get("last_sync_at")),
            "last_sync_status": a.get("last_sync_status") or "idle",
            "last_sync_error": a.get("last_sync_error") or "",
            "folders": fc,
            "messages": mc,
            "bodies": bc,
            "db_bytes": dbb,
            "attachments": ac,
            "att_bytes": ab,
        })

    queue_out = []
    for qr in q_rows:
        summary = ""
        if qr["action_type"] in ("send", "draft") and qr.get("payload_json"):
            try:
                pj = json.loads(qr["payload_json"])
                summary = f"{pj.get('to') or ''} — {pj.get('subject') or '(Sans objet)'}"
            except Exception:
                summary = qr["action_type"]
        else:
            summary = f"{qr['action_type']} ({qr.get('folder') or ''})"
        queue_out.append({
            "id": int(qr["id"]),
            "account_id": int(qr["account_id"]),
            "action_type": qr["action_type"],
            "folder": qr.get("folder") or "",
            "summary": summary[:160],
            "status": qr.get("status") or "pending",
            "retries": int(qr.get("retries") or 0),
            "last_error": qr.get("last_error") or "",
            "created_at": _fmt_dt(qr.get("created_at")),
        })

    return {
        "accounts": accounts_out,
        "totals": totals,
        "local_quota": get_user_unified_quota(conn, username),
        "queue": queue_out,
        "pending_queue": sum(1 for q in queue_out if q["status"] in ("pending", "error")),
    }


def save_cache_config(conn, username, payload_json):
    """Save local DB cache settings for one account (account_id > 0) or all accounts (account_id == 0)."""
    d = json.loads(payload_json or "{}")
    acc_id = int(d.get("account_id") or 0)
    cache_enabled = 1 if d.get("cache_enabled", True) else 0
    sync_days = int(d.get("sync_days") if d.get("sync_days") is not None else 90)
    if sync_days not in (0, 7, 30, 90, 180, 365):
        sync_days = max(0, min(3650, sync_days))
    sync_interval_min = int(d.get("sync_interval_min") if d.get("sync_interval_min") is not None else 5)
    if sync_interval_min not in (0, 1, 2, 5, 10, 15, 30, 60):
        sync_interval_min = max(0, min(1440, sync_interval_min))
    cache_att_max_mb = int(d.get("cache_att_max_mb") if d.get("cache_att_max_mb") is not None else 10)
    cache_att_max_mb = max(0, min(50, cache_att_max_mb))

    with conn.cursor() as cur:
        if acc_id > 0:
            cur.execute(
                """UPDATE mail_accounts
                   SET cache_enabled=%s, sync_days=%s, sync_interval_min=%s, cache_att_max_mb=%s
                   WHERE username=%s AND id=%s""",
                (cache_enabled, sync_days, sync_interval_min, cache_att_max_mb, username, acc_id),
            )
        else:
            cur.execute(
                """UPDATE mail_accounts
                   SET cache_enabled=%s, sync_days=%s, sync_interval_min=%s, cache_att_max_mb=%s
                   WHERE username=%s""",
                (cache_enabled, sync_days, sync_interval_min, cache_att_max_mb, username),
            )
    try:
        _mh().ensure_mail_queue_timer()
    except Exception:
        pass
    return get_cache_status(conn, username)


def offline_queue_manage(conn, username, queue_id, op, resolve_share_file_fn=None):
    qid = int(queue_id or 0)
    op = str(op or "").strip().lower()
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_offline_queue WHERE id=%s AND username=%s LIMIT 1", (qid, username))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Queue item not found.")
    if op == "delete":
        with conn.cursor() as cur:
            cur.execute("DELETE FROM mail_offline_queue WHERE id=%s AND username=%s", (qid, username))
        _unlink_queue_files(row.get("attachments_json"))
        return {"ok": True, "deleted": qid}
    if op == "retry":
        with conn.cursor() as cur:
            cur.execute("UPDATE mail_offline_queue SET status='pending', retries=0, last_error='' WHERE id=%s AND username=%s", (qid, username))
        res = flush_offline_queue(conn, username=username, account_id=int(row["account_id"]), resolve_share_file_fn=resolve_share_file_fn)
        return {"ok": True, **res}
    raise RuntimeError(f"Unsupported queue op: {op}")
