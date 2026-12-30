#!/usr/bin/env python3
"""
IsrBox Native WebDAV Server (RFC 4918 Class 1 & 2).

Runs on 127.0.0.1:8089 behind Apache HTTPS (/webdav/) and reuses IsrBox's
exact Samba users, App Passwords (for 2FA-enabled accounts), share layout
(Home, Public, Groups/<group>), Linux UID/GID permissions, and disk quotas.
"""
import os
import re
import sys
import pwd
import grp
import time
import hmac
import uuid
import errno
import shutil
import base64
import signal
import hashlib
import mimetypes
import threading
import urllib.parse
import importlib.util
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from xml.etree import ElementTree as ET

BIN_DIR = os.path.dirname(os.path.abspath(__file__))
if BIN_DIR not in sys.path:
    sys.path.insert(0, BIN_DIR)

WEBDAV_PREFIX = "/webdav"
WEBDAV_HOST = "127.0.0.1"
WEBDAV_PORT = 8089
CHUNK_SIZE = 256 * 1024  # 256 KB streaming chunks
AUTH_CACHE_TTL = 60.0    # 60s short-lived auth cache (HMAC-keyed, zero plaintext stored)
LOCK_TTL_DEFAULT = 1800  # 30 min WebDAV Class 2 lock TTL
RATE_LIMIT_WINDOW = 900  # 15 min
RATE_LIMIT_MAX = 8

_EPHEMERAL_KEY = os.urandom(32)
_AUTH_CACHE_LOCK = threading.Lock()
_AUTH_CACHE = {}  # token_hmac -> (expires_at, username)

_RL_LOCK = threading.Lock()
_RL_FAILS = {}  # ip -> [timestamps]

_LOCKS_MUTEX = threading.Lock()
_LOCKS = {}  # token -> {"path": str, "owner": str, "user": str, "depth": str, "expires": float}

_MOD_LOCK = threading.Lock()
_DB_MOD = None
_SEC_MOD = None
_WD_MGR = None


def _get_db_mod():
    global _DB_MOD
    if _DB_MOD is None:
        with _MOD_LOCK:
            if _DB_MOD is None:
                script = os.path.join(BIN_DIR, "samba-manager-db.py")
                spec = importlib.util.spec_from_file_location("samba_manager_db_wd", script)
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                _DB_MOD = mod
    return _DB_MOD


def _get_sec_mod():
    global _SEC_MOD
    if _SEC_MOD is None:
        with _MOD_LOCK:
            if _SEC_MOD is None:
                try:
                    import security_manager as sm
                    _SEC_MOD = sm
                except Exception:
                    _SEC_MOD = False
    return _SEC_MOD if _SEC_MOD is not False else None


def _get_wd_mgr():
    global _WD_MGR
    if _WD_MGR is None:
        with _MOD_LOCK:
            if _WD_MGR is None:
                import webdav_manager as wm
                _WD_MGR = wm
    return _WD_MGR


def _xml_escape(s):
    return (
        str(s or "")
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace('"', "&quot;")
    )


def _rfc1123(ts):
    return formatdate(ts, usegmt=True)


def _iso8601(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ts))


def _etag_from_stat(st):
    return f'"{st.st_ino:x}-{st.st_size:x}-{int(st.st_mtime):x}"'


def _encode_href(path_str, is_dir=False):
    clean = "/" + path_str.strip("/")
    if not clean.startswith(WEBDAV_PREFIX):
        clean = WEBDAV_PREFIX + ("" if clean == "/" else clean)
    encoded = urllib.parse.quote(clean, safe="/")
    if is_dir and not encoded.endswith("/"):
        encoded += "/"
    return encoded


def _normalize_dav_subpath(raw_path):
    """Strip /webdav prefix, decode percent-encoding, and reject path traversal."""
    parsed = urllib.parse.urlsplit(raw_path or "/")
    decoded = urllib.parse.unquote(parsed.path or "/")
    decoded = re.sub(r"/{2,}", "/", decoded)
    if decoded in (WEBDAV_PREFIX, WEBDAV_PREFIX + "/", WEBDAV_PREFIX + WEBDAV_PREFIX, WEBDAV_PREFIX + WEBDAV_PREFIX + "/"):
        sub = ""
    elif decoded.startswith(WEBDAV_PREFIX + "/"):
        sub = decoded[len(WEBDAV_PREFIX) + 1:]
    else:
        sub = decoded.lstrip("/")
    sub = sub.replace("\\", "/")
    parts = [p for p in sub.split("/") if p]
    for p in parts:
        if p in (".", "..") or "\x00" in p:
            raise PermissionError("Invalid path segment.")
    return parts


def _rate_limit_check(ip):
    now = time.time()
    with _RL_LOCK:
        arr = [ts for ts in _RL_FAILS.get(ip, []) if (now - ts) < RATE_LIMIT_WINDOW]
        _RL_FAILS[ip] = arr
        return len(arr) >= RATE_LIMIT_MAX


def _rate_limit_record_fail(ip, username, reason):
    now = time.time()
    with _RL_LOCK:
        arr = [ts for ts in _RL_FAILS.get(ip, []) if (now - ts) < RATE_LIMIT_WINDOW]
        arr.append(now)
        _RL_FAILS[ip] = arr
    sm = _get_sec_mod()
    if sm:
        try:
            sm.log_auth_failure(ip, username or "", reason)
        except Exception:
            pass


def _rate_limit_clear(ip):
    with _RL_LOCK:
        _RL_FAILS.pop(ip, None)


def _auth_cache_key(username, password):
    return hmac.new(_EPHEMERAL_KEY, f"{username}\x00{password}".encode("utf-8"), hashlib.sha256).hexdigest()


def _prune_locks():
    now = time.time()
    with _LOCKS_MUTEX:
        expired = [tok for tok, info in _LOCKS.items() if info["expires"] < now]
        for tok in expired:
            _LOCKS.pop(tok, None)


def _verify_app_password_hash(raw_pw, stored_hash):
    """Verify PBKDF2-HMAC-SHA256 hash stored as 'pbkdf2$salt_hex$dk_hex'."""
    try:
        scheme, salt_hex, dk_hex = str(stored_hash or "").split("$", 2)
        if scheme != "pbkdf2":
            return False
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(dk_hex)
        dk = hashlib.pbkdf2_hmac("sha256", raw_pw.encode("utf-8"), salt, 120000, dklen=len(expected))
        return hmac.compare_digest(dk, expected)
    except Exception:
        return False


class DefaultIsrBoxBackend:
    """Production backend backed by MariaDB + Samba + Linux UID/GID privilege drop."""

    def is_read_only(self):
        return bool(_get_wd_mgr().load_config().get("read_only", False))

    def authenticate(self, username, password):
        u = re.sub(r"[^a-zA-Z0-9._-]", "", username or "")
        if not u or not password:
            return False, "invalid_credentials"

        ckey = _auth_cache_key(u, password)
        now = time.time()
        epoch_mtime = 0.0
        try:
            epoch_mtime = os.path.getmtime("/var/lib/isrbox-webdav/auth_epoch")
        except OSError:
            pass
        with _AUTH_CACHE_LOCK:
            cached = _AUTH_CACHE.get(ckey)
            if cached and cached[0] > now and cached[1] == u and cached[2] >= epoch_mtime:
                return True, ""

        db = _get_db_mod()
        conn = db.get_db()
        try:
            db.ensure_schema(conn)
            with conn.cursor() as cur:
                cur.execute("SELECT username FROM smb_users WHERE username=%s", (u,))
                if not cur.fetchone():
                    return False, "unknown_user"

                # 1. Check revocable WebDAV App Passwords first (works even when 2FA is active)
                cur.execute(
                    "SELECT id, token_hash FROM webdav_app_passwords WHERE username=%s",
                    (u,),
                )
                for row in cur.fetchall():
                    if _verify_app_password_hash(password, row.get("token_hash", "")):
                        cur.execute("UPDATE webdav_app_passwords SET last_used_at=NOW() WHERE id=%s", (row["id"],))
                        with _AUTH_CACHE_LOCK:
                            _AUTH_CACHE[ckey] = (now + AUTH_CACHE_TTL, u, now)
                        return True, ""

                # 2. If user has 2FA enabled, block plain Samba password on WebDAV (require App Password)
                cur.execute("SELECT enabled FROM user_2fa WHERE username=%s", (u,))
                tfa = cur.fetchone()
                if tfa and tfa.get("enabled"):
                    return False, "2fa_app_password_required"

            # 3. Verify standard Samba password
            res = db.auth_samba_user(conn, u, password)
            if res.get("ok"):
                with _AUTH_CACHE_LOCK:
                    _AUTH_CACHE[ckey] = (now + AUTH_CACHE_TTL, u, now)
                return True, ""
            return False, "invalid_password"
        finally:
            conn.close()

    def get_user_roots(self, username):
        db = _get_db_mod()
        conn = db.get_db()
        try:
            db.ensure_schema(conn)
            return db.get_user_allowed_roots(conn, username)
        finally:
            conn.close()

    def get_user_quota(self, username):
        """Return (used_bytes, available_bytes) or (None, None)."""
        try:
            db = _get_db_mod()
            conn = db.get_db()
            try:
                data_dir = db.get_data_dir(conn)
                used_kb, hard_kb = 0, 0
                mp = db.get_mount_pt(data_dir)
                rq = db.run(["repquota", "-u", "-O", "csv", mp])
                for line in (rq.stdout or "").splitlines()[1:]:
                    p = [x.strip('"') for x in line.split(",")]
                    if len(p) >= 6 and p[0] == username:
                        used_kb = int(p[3])
                        hard_kb = int(p[5])
                        break
                if hard_kb <= 0:
                    with conn.cursor() as cur:
                        cur.execute("SELECT quota_gb FROM smb_users WHERE username=%s", (username,))
                        row = cur.fetchone()
                        if row and int(row.get("quota_gb") or 0) > 0:
                            hard_kb = int(row["quota_gb"]) * 1024 * 1024
                used_b = used_kb * 1024
                hard_b = hard_kb * 1024
                if hard_b > 0:
                    return used_b, max(0, hard_b - used_b)
                st = os.statvfs(data_dir)
                return used_b, st.f_bavail * st.f_frsize
            finally:
                conn.close()
        except Exception:
            return None, None

    def run_as_user(self, username, group_name, fn):
        db = _get_db_mod()
        db.run_as_user_task(username, group_name, fn)

    def stream_write_as_user(self, username, group_name, target_path, chunk_iter):
        """
        Stream request body over os.pipe() directly into a forked child running
        under the Samba user's real UID/GID so ownership, permissions, and Linux
        disk quotas are enforced natively without staging temp copies.
        """
        pw = pwd.getpwnam(username)
        uid = pw.pw_uid
        gid = grp.getgrnam(group_name).gr_gid if group_name else pw.pw_gid
        try:
            supp_groups = list(os.getgrouplist(username, pw.pw_gid))
        except Exception:
            supp_groups = [g.gr_gid for g in grp.getgrall() if username in g.gr_mem]
        if pw.pw_gid not in supp_groups:
            supp_groups.append(pw.pw_gid)
        if gid not in supp_groups:
            supp_groups.append(gid)
        fmode = (0o664 if group_name == "smbusers" else 0o660) if group_name else 0o600

        data_r, data_w = os.pipe()
        err_r, err_w = os.pipe()
        pid = os.fork()
        if pid == 0:
            os.close(data_w)
            os.close(err_r)
            try:
                os.setgroups(supp_groups)
                os.setgid(gid)
                os.setuid(uid)
                os.umask(0o007 if group_name else 0o077)
                if os.path.islink(target_path):
                    raise PermissionError("Refusing to write through a symbolic link.")
                flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
                fd = os.open(target_path, flags, fmode)
                try:
                    while True:
                        blk = os.read(data_r, CHUNK_SIZE)
                        if not blk:
                            break
                        view = memoryview(blk)
                        written = 0
                        while written < len(view):
                            n = os.write(fd, view[written:])
                            if n <= 0:
                                raise OSError(errno.EIO, "Short write")
                            written += n
                finally:
                    os.close(fd)
                os.chmod(target_path, fmode)
                os.write(err_w, b"OK")
            except OSError as e:
                code = "QUOTA" if e.errno in (errno.EDQUOT, errno.ENOSPC) else "ERR"
                os.write(err_w, f"{code}:{e}".encode("utf-8", errors="replace"))
            except Exception as e:
                os.write(err_w, f"ERR:{e}".encode("utf-8", errors="replace"))
            finally:
                try:
                    os.close(data_r)
                except OSError:
                    pass
                try:
                    os.close(err_w)
                except OSError:
                    pass
                os._exit(0)
        else:
            os.close(data_r)
            os.close(err_w)
            write_broken = False
            out = b""
            try:
                try:
                    for chunk in chunk_iter:
                        if not chunk:
                            continue
                        view = memoryview(chunk)
                        sent = 0
                        while sent < len(view):
                            try:
                                n = os.write(data_w, view[sent:])
                                if n <= 0:
                                    write_broken = True
                                    break
                                sent += n
                            except BrokenPipeError:
                                write_broken = True
                                break
                        if write_broken:
                            break
                finally:
                    try:
                        os.close(data_w)
                    except OSError:
                        pass
                while True:
                    blk = os.read(err_r, 4096)
                    if not blk:
                        break
                    out += blk
            finally:
                try:
                    os.close(err_r)
                except OSError:
                    pass
                try:
                    os.waitpid(pid, 0)
                except ChildProcessError:
                    pass
            msg = out.decode("utf-8", errors="replace")
            if msg == "OK":
                return
            if msg.startswith("QUOTA:"):
                raise OSError(errno.EDQUOT, msg[6:])
            raise RuntimeError(msg.replace("ERR:", "", 1) or "Write failed")

    def open_read_check(self, username, group_name, target_path):
        def _chk():
            with open(target_path, "rb"):
                pass
        self.run_as_user(username, group_name, _chk)


class WebDAVHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "IsrBox-WebDAV/1.0"

    def log_message(self, fmt, *args):
        # Keep systemd journal quiet for normal requests; errors go to stderr
        pass

    timeout = 45

    def _client_ip(self):
        remote = self.client_address[0] if self.client_address else "0.0.0.0"
        if remote in ("127.0.0.1", "::1"):
            xff = self.headers.get("X-Forwarded-For", "")
            if xff:
                parts = [p.strip() for p in xff.split(",") if p.strip()]
                # Prefer X-Real-IP / first non-tunnel hop when proxied through QuickConnect Hub (10.77.0.1)
                for p in reversed(parts):
                    if p != "10.77.0.1" and p not in ("127.0.0.1", "::1"):
                        return p
                xreal = (self.headers.get("X-Real-IP") or "").strip()
                if xreal and xreal != "10.77.0.1":
                    return xreal
                if parts:
                    return parts[-1]
        return remote

    def _send_empty(self, status, extra_headers=None, close_conn=False):
        if close_conn:
            self.close_connection = True
        self.send_response(status)
        self.send_header("Content-Length", "0")
        self.send_header("Cache-Control", "no-store, private")
        if close_conn:
            self.send_header("Connection", "close")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()

    def _send_xml(self, status, xml_str, extra_headers=None):
        body = xml_str.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/xml; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store, private")
        for k, v in (extra_headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _send_auth_required(self):
        # Drain small request body (e.g. unauthenticated PROPFIND XML) and close connection
        # so Apache mod_proxy never reuses a desynced socket (prevents 502 / Windows 0x80070043).
        try:
            self._drain_small_body()
        except Exception:
            pass
        self._send_empty(
            401,
            {
                "WWW-Authenticate": 'Basic realm="IsrBox WebDAV"',
                "DAV": "1, 2",
                "MS-Author-Via": "DAV",
            },
            close_conn=True,
        )

    def _authenticate(self):
        ip = self._client_ip()
        if _rate_limit_check(ip):
            self._send_empty(429, {"Retry-After": "900"}, close_conn=True)
            return None

        auth = self.headers.get("Authorization", "")
        if not auth.startswith("Basic "):
            self._send_auth_required()
            return None
        try:
            raw = base64.b64decode(auth[6:].strip()).decode("utf-8", errors="replace")
            if ":" not in raw:
                self._send_auth_required()
                return None
            username, password = raw.split(":", 1)
        except Exception:
            self._send_auth_required()
            return None

        clean_u = re.sub(r"[^a-zA-Z0-9._-]", "", username).strip(".-")
        if not clean_u or ".." in clean_u:
            _rate_limit_record_fail(ip, "invalid", "webdav_invalid_user")
            time.sleep(0.35)
            self._send_auth_required()
            return None

        ok, reason = self.server.backend.authenticate(clean_u, password)
        if not ok:
            _rate_limit_record_fail(ip, clean_u, f"webdav_{reason or 'invalid'}")
            time.sleep(0.35)
            self._send_auth_required()
            return None

        return clean_u

    def _resolve_dav_target(self, username, parts):
        """
        Map virtual WebDAV path parts -> descriptor dict:
          kind: 'vroot' | 'vgroups' | 'fs'
          share_key, group, base_real, fs_path, dav_parts
        """
        roots = self.server.backend.get_user_roots(username)
        if not parts:
            return {"kind": "vroot", "roots": roots, "dav_parts": []}

        top = parts[0]
        top_low = top.lower()
        if top_low == "home":
            info = roots["home"]
            sub_parts = parts[1:]
            return self._resolve_fs_under_root(info, sub_parts, ["Home"] + sub_parts)
        if top_low == "public":
            info = roots["public"]
            sub_parts = parts[1:]
            return self._resolve_fs_under_root(info, sub_parts, ["Public"] + sub_parts)
        if top_low == "groups":
            group_roots = {k.split(":", 1)[1]: v for k, v in roots.items() if k.startswith("group:")}
            if len(parts) == 1:
                return {"kind": "vgroups", "group_roots": group_roots, "dav_parts": ["Groups"]}
            gname = parts[1]
            info = group_roots.get(gname)
            if not info:
                return None
            sub_parts = parts[2:]
            return self._resolve_fs_under_root(info, sub_parts, ["Groups", gname] + sub_parts)
        return None

    def _resolve_fs_under_root(self, info, sub_parts, dav_parts):
        base_real = os.path.realpath(info["base"])
        rel = os.path.join(*sub_parts) if sub_parts else ""
        joined = os.path.join(base_real, rel) if rel else base_real
        # Reject symlink escape both on parent and on target
        parent_real = os.path.realpath(os.path.dirname(joined)) if rel else base_real
        if parent_real != base_real and not parent_real.startswith(base_real + os.sep):
            raise PermissionError("Path traversal blocked.")
        if os.path.islink(joined):
            real_t = os.path.realpath(joined)
            if real_t != base_real and not real_t.startswith(base_real + os.sep):
                raise PermissionError("Symlink target outside share.")
        real_joined = os.path.realpath(joined)
        if real_joined != base_real and not real_joined.startswith(base_real + os.sep):
            raise PermissionError("Path traversal blocked.")
        return {
            "kind": "fs",
            "share_key": info["key"],
            "group": info["group"],
            "base_real": base_real,
            "fs_path": joined,
            "is_share_root": (not sub_parts),
            "dav_parts": dav_parts,
        }

    def _iter_request_body(self):
        te = (self.headers.get("Transfer-Encoding") or "").lower()
        if "chunked" in te:
            while True:
                line = self.rfile.readline(65536)
                if not line:
                    break
                size_str = line.split(b";", 1)[0].strip()
                if not size_str:
                    continue
                sz = int(size_str, 16)
                if sz == 0:
                    # Consume trailing CRLF/trailers
                    while True:
                        trl = self.rfile.readline(65536)
                        if not trl or trl in (b"\r\n", b"\n"):
                            break
                    break
                rem = sz
                while rem > 0:
                    blk = self.rfile.read(min(rem, CHUNK_SIZE))
                    if not blk:
                        raise IOError("Unexpected EOF in chunked body")
                    rem -= len(blk)
                    yield blk
                self.rfile.readline(65536)  # trailing CRLF after chunk
        else:
            clen = int(self.headers.get("Content-Length") or "0")
            rem = max(0, clen)
            while rem > 0:
                blk = self.rfile.read(min(rem, CHUNK_SIZE))
                if not blk:
                    break
                rem -= len(blk)
                yield blk

    def _drain_small_body(self):
        te = (self.headers.get("Transfer-Encoding") or "").lower()
        if "chunked" in te:
            buf = bytearray()
            for blk in self._iter_request_body():
                if len(buf) < 1024 * 1024:
                    buf.extend(blk[: (1024 * 1024) - len(buf)])
                else:
                    self.close_connection = True
                    break
            return bytes(buf)
        clen = int(self.headers.get("Content-Length") or "0")
        if 0 < clen <= 1024 * 1024:
            return self.rfile.read(clen)
        if clen > 1024 * 1024:
            self.close_connection = True
        return b""

    def _prop_response_xml(self, href, displayname, is_dir, size=0, mtime=None, etag="", ctype="", quota=None):
        now = time.time()
        mt = mtime if mtime is not None else now
        res_type = "<D:collection/>" if is_dir else ""
        extra = ""
        if not is_dir:
            ct = ctype or mimetypes.guess_type(displayname)[0] or "application/octet-stream"
            extra += f"<D:getcontentlength>{int(size)}</D:getcontentlength>"
            extra += f"<D:getcontenttype>{_xml_escape(ct)}</D:getcontenttype>"
        if etag:
            extra += f"<D:getetag>{_xml_escape(etag)}</D:getetag>"
        if quota and quota[0] is not None and quota[1] is not None:
            extra += f"<D:quota-used-bytes>{int(quota[0])}</D:quota-used-bytes>"
            extra += f"<D:quota-available-bytes>{int(quota[1])}</D:quota-available-bytes>"
        return (
            "<D:response>"
            f"<D:href>{_xml_escape(href)}</D:href>"
            "<D:propstat><D:prop>"
            f"<D:displayname>{_xml_escape(displayname)}</D:displayname>"
            f"<D:resourcetype>{res_type}</D:resourcetype>"
            f"<D:getlastmodified>{_rfc1123(mt)}</D:getlastmodified>"
            f"<D:creationdate>{_iso8601(mt)}</D:creationdate>"
            "<D:supportedlock>"
            "<D:lockentry><D:lockscope><D:exclusive/></D:lockscope><D:locktype><D:write/></D:locktype></D:lockentry>"
            "</D:supportedlock>"
            f"{extra}"
            "</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat>"
            "</D:response>"
        )

    # ==================== HTTP / WEBDAV METHODS ====================

    def do_OPTIONS(self):
        # Allow pre-auth or authenticated OPTIONS for Windows/macOS discovery
        methods = "OPTIONS, GET, HEAD, PUT, DELETE, MKCOL, PROPFIND, PROPPATCH, COPY, MOVE, LOCK, UNLOCK"
        self._send_empty(200, {
            "DAV": "1, 2",
            "MS-Author-Via": "DAV",
            "Allow": methods,
            "Public": methods,
        })

    def do_PROPFIND(self):
        user = self._authenticate()
        if not user:
            return
        self._drain_small_body()
        try:
            parts = _normalize_dav_subpath(self.path)
            target = self._resolve_dav_target(user, parts)
        except PermissionError:
            self._send_empty(403)
            return
        if target is None:
            self._send_empty(404)
            return

        raw_depth = (self.headers.get("Depth") or "1").strip().lower()
        depth = 0 if raw_depth == "0" else 1  # Clamp 'infinity' to 1 for safety

        responses = []
        if target["kind"] == "vroot":
            quota = self.server.backend.get_user_quota(user)
            responses.append(self._prop_response_xml(_encode_href("", True), "IsrBox", True, quota=quota))
            if depth >= 1:
                roots = target["roots"]
                for name, key in (("Home", "home"), ("Public", "public")):
                    if key in roots and os.path.isdir(roots[key]["base"]):
                        st = os.stat(roots[key]["base"])
                        q_arg = quota if key == "home" else None
                        responses.append(self._prop_response_xml(
                            _encode_href(name, True), name, True, mtime=st.st_mtime, etag=_etag_from_stat(st), quota=q_arg
                        ))
                if any(k.startswith("group:") for k in roots):
                    responses.append(self._prop_response_xml(_encode_href("Groups", True), "Groups", True))
        elif target["kind"] == "vgroups":
            responses.append(self._prop_response_xml(_encode_href("Groups", True), "Groups", True))
            if depth >= 1:
                for gname, info in sorted(target["group_roots"].items()):
                    if os.path.isdir(info["base"]):
                        st = os.stat(info["base"])
                        responses.append(self._prop_response_xml(
                            _encode_href(f"Groups/{gname}", True), gname, True, mtime=st.st_mtime, etag=_etag_from_stat(st)
                        ))
        else:
            p = target["fs_path"]
            if not os.path.exists(p):
                self._send_empty(404)
                return
            st = os.stat(p)
            is_dir = os.path.isdir(p)
            dav_rel = "/".join(target["dav_parts"])
            dname = target["dav_parts"][-1] if target["dav_parts"] else "IsrBox"
            q_arg = self.server.backend.get_user_quota(user) if target["share_key"] == "home" and target["is_share_root"] else None
            responses.append(self._prop_response_xml(
                _encode_href(dav_rel, is_dir), dname, is_dir,
                size=(0 if is_dir else st.st_size), mtime=st.st_mtime, etag=_etag_from_stat(st), quota=q_arg
            ))
            if is_dir and depth >= 1:
                try:
                    entries = sorted(os.scandir(p), key=lambda e: (not e.is_dir(), e.name.lower()))
                except PermissionError:
                    self._send_empty(403)
                    return
                base_real = target["base_real"]
                for ent in entries:
                    if ent.is_symlink():
                        rt = os.path.realpath(ent.path)
                        if rt != base_real and not rt.startswith(base_real + os.sep):
                            continue
                    try:
                        est = ent.stat()
                    except OSError:
                        continue
                    c_dir = ent.is_dir()
                    c_href = _encode_href(f"{dav_rel}/{ent.name}", c_dir)
                    responses.append(self._prop_response_xml(
                        c_href, ent.name, c_dir,
                        size=(0 if c_dir else est.st_size), mtime=est.st_mtime, etag=_etag_from_stat(est)
                    ))

        xml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<D:multistatus xmlns:D="DAV:">'
            + "".join(responses)
            + "</D:multistatus>"
        )
        self._send_xml(207, xml)

    def do_PROPPATCH(self):
        user = self._authenticate()
        if not user:
            return
        self._drain_small_body()
        try:
            parts = _normalize_dav_subpath(self.path)
            target = self._resolve_dav_target(user, parts)
        except PermissionError:
            self._send_empty(403)
            return
        if target is None or (target["kind"] == "fs" and not os.path.exists(target["fs_path"])):
            self._send_empty(404)
            return
        is_dir = target["kind"] != "fs" or os.path.isdir(target["fs_path"])
        href = _encode_href("/".join(target["dav_parts"]), is_dir)
        xml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<D:multistatus xmlns:D="DAV:"><D:response>'
            f'<D:href>{_xml_escape(href)}</D:href>'
            '<D:propstat><D:prop/><D:status>HTTP/1.1 200 OK</D:status></D:propstat>'
            '</D:response></D:multistatus>'
        )
        self._send_xml(207, xml)

    def _handle_get_head(self, send_body):
        user = self._authenticate()
        if not user:
            return
        try:
            parts = _normalize_dav_subpath(self.path)
            target = self._resolve_dav_target(user, parts)
        except PermissionError:
            self._send_empty(403)
            return
        if target is None:
            self._send_empty(404)
            return
        if target["kind"] != "fs" or os.path.isdir(target["fs_path"]):
            # Friendly HTML directory listing if opened in a web browser
            if not send_body:
                self._send_empty(200, {"Content-Type": "text/html; charset=utf-8"})
                return
            html = (
                "<!DOCTYPE html><html><head><meta charset='utf-8'><title>IsrBox WebDAV</title></head>"
                "<body style='font-family:sans-serif;padding:24px'><h2>📁 IsrBox WebDAV</h2>"
                "<p>Connect this URL using a WebDAV client (Windows Explorer, macOS Finder, Linux Files, Android/iOS).</p>"
                "</body></html>"
            ).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(html)))
            self.end_headers()
            self.wfile.write(html)
            return

        p = target["fs_path"]
        if not os.path.isfile(p):
            self._send_empty(404)
            return
        try:
            self.server.backend.open_read_check(user, target["group"], p)
        except Exception:
            self._send_empty(403)
            return

        st = os.stat(p)
        fsize = st.st_size
        ctype = mimetypes.guess_type(p)[0] or "application/octet-stream"
        etag = _etag_from_stat(st)

        start, end = 0, fsize - 1
        status = 200
        rng = self.headers.get("Range", "")
        if rng.startswith("bytes=") and fsize > 0:
            m = re.match(r"^bytes=(\d*)-(\d*)$", rng.strip())
            if m:
                s_str, e_str = m.group(1), m.group(2)
                if s_str and e_str:
                    start, end = int(s_str), min(int(e_str), fsize - 1)
                elif s_str:
                    start, end = int(s_str), fsize - 1
                elif e_str:
                    suf = int(e_str)
                    start, end = max(0, fsize - suf), fsize - 1
                if start > end or start >= fsize:
                    self._send_empty(416, {"Content-Range": f"bytes */{fsize}"})
                    return
                status = 206

        length = (end - start + 1) if fsize > 0 else 0
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Last-Modified", _rfc1123(st.st_mtime))
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "no-store, private")
        if status == 206:
            self.send_header("Content-Range", f"bytes {start}-{end}/{fsize}")
        self.end_headers()

        if send_body and length > 0:
            flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
            fd = os.open(p, flags)
            with os.fdopen(fd, "rb") as fp:
                if start:
                    fp.seek(start)
                rem = length
                while rem > 0:
                    blk = fp.read(min(rem, CHUNK_SIZE))
                    if not blk:
                        break
                    self.wfile.write(blk)
                    rem -= len(blk)

    def do_GET(self):
        self._handle_get_head(True)

    def do_HEAD(self):
        self._handle_get_head(False)

    def do_PUT(self):
        user = self._authenticate()
        if not user:
            return
        if self.server.backend.is_read_only():
            self._send_empty(403)
            return
        try:
            parts = _normalize_dav_subpath(self.path)
            target = self._resolve_dav_target(user, parts)
        except PermissionError:
            self._send_empty(403)
            return
        if target is None or target["kind"] != "fs" or target["is_share_root"]:
            self._send_empty(403)
            return
        p = target["fs_path"]
        parent = os.path.dirname(p)
        if not os.path.isdir(parent):
            self._send_empty(409)
            return
        if os.path.isdir(p):
            self._send_empty(405)
            return
        existed = os.path.exists(p)
        try:
            self.server.backend.stream_write_as_user(user, target["group"], p, self._iter_request_body())
        except OSError as e:
            if e.errno in (errno.EDQUOT, errno.ENOSPC):
                self._send_empty(507)
            else:
                self._send_empty(403)
            return
        except PermissionError:
            self._send_empty(403)
            return
        except Exception:
            self._send_empty(500)
            return

        etag = ""
        try:
            etag = _etag_from_stat(os.stat(p))
        except OSError:
            pass
        self._send_empty(204 if existed else 201, {"ETag": etag} if etag else None)

    def do_MKCOL(self):
        user = self._authenticate()
        if not user:
            return
        if self.server.backend.is_read_only():
            self._send_empty(403)
            return
        clen = int(self.headers.get("Content-Length") or "0")
        if clen > 0:
            self._send_empty(415)
            return
        try:
            parts = _normalize_dav_subpath(self.path)
            target = self._resolve_dav_target(user, parts)
        except PermissionError:
            self._send_empty(403)
            return
        if target is None or target["kind"] != "fs" or target["is_share_root"]:
            self._send_empty(403)
            return
        p = target["fs_path"]
        if os.path.exists(p):
            self._send_empty(405)
            return
        if not os.path.isdir(os.path.dirname(p)):
            self._send_empty(409)
            return
        dmode = (0o2775 if target["group"] == "smbusers" else 0o2770) if target["group"] else 0o700

        def _do():
            os.mkdir(p, dmode)
            os.chmod(p, dmode)

        try:
            self.server.backend.run_as_user(user, target["group"], _do)
        except Exception as e:
            if "Disk quota" in str(e) or "No space" in str(e):
                self._send_empty(507)
            else:
                self._send_empty(403)
            return
        self._send_empty(201)

    def do_DELETE(self):
        user = self._authenticate()
        if not user:
            return
        if self.server.backend.is_read_only():
            self._send_empty(403)
            return
        try:
            parts = _normalize_dav_subpath(self.path)
            target = self._resolve_dav_target(user, parts)
        except PermissionError:
            self._send_empty(403)
            return
        if target is None:
            self._send_empty(404)
            return
        if target["kind"] != "fs" or target["is_share_root"]:
            self._send_empty(403)
            return
        p = target["fs_path"]
        if not os.path.exists(p) and not os.path.islink(p):
            self._send_empty(404)
            return

        def _do():
            if os.path.isdir(p) and not os.path.islink(p):
                shutil.rmtree(p)
            else:
                os.unlink(p)

        try:
            self.server.backend.run_as_user(user, target["group"], _do)
        except Exception:
            self._send_empty(403)
            return
        self._send_empty(204)

    def _handle_copy_move(self, is_move):
        user = self._authenticate()
        if not user:
            return
        if self.server.backend.is_read_only():
            self._send_empty(403)
            return
        dest_hdr = self.headers.get("Destination", "").strip()
        if not dest_hdr:
            self._send_empty(400)
            return
        overwrite = (self.headers.get("Overwrite") or "T").strip().upper() != "F"

        try:
            src_parts = _normalize_dav_subpath(self.path)
            dst_parts = _normalize_dav_subpath(dest_hdr)
            src = self._resolve_dav_target(user, src_parts)
            dst = self._resolve_dav_target(user, dst_parts)
        except PermissionError:
            self._send_empty(403)
            return
        if src is None or src["kind"] != "fs" or src["is_share_root"]:
            self._send_empty(403 if src else 404)
            return
        if dst is None or dst["kind"] != "fs" or dst["is_share_root"]:
            self._send_empty(403)
            return
        sp = src["fs_path"]
        dp = dst["fs_path"]
        if not os.path.exists(sp):
            self._send_empty(404)
            return
        if os.path.realpath(sp) == os.path.realpath(dp):
            self._send_empty(403)
            return
        if os.path.isdir(sp) and os.path.realpath(dp).startswith(os.path.realpath(sp) + os.sep):
            self._send_empty(403)
            return
        if not os.path.isdir(os.path.dirname(dp)):
            self._send_empty(409)
            return
        existed = os.path.exists(dp)
        if existed and not overwrite:
            self._send_empty(412)
            return

        dir_mode = (0o2775 if dst["group"] == "smbusers" else 0o2770) if dst["group"] else 0o700
        file_mode = (0o664 if dst["group"] == "smbusers" else 0o660) if dst["group"] else 0o600
        src_base = src["base_real"]

        def _safe_ignore(cur_dir, names):
            out = []
            for nm in names:
                full = os.path.join(cur_dir, nm)
                if os.path.islink(full):
                    rt = os.path.realpath(full)
                    if rt != src_base and not rt.startswith(src_base + os.sep):
                        out.append(nm)
            return out

        def _fix_perms(root_p):
            if os.path.islink(root_p):
                return
            if os.path.isdir(root_p):
                os.chmod(root_p, dir_mode)
                for r, dirs, files in os.walk(root_p):
                    for d in dirs:
                        pd = os.path.join(r, d)
                        if not os.path.islink(pd):
                            os.chmod(pd, dir_mode)
                    for f in files:
                        pf = os.path.join(r, f)
                        if not os.path.islink(pf):
                            os.chmod(pf, file_mode)
            else:
                os.chmod(root_p, file_mode)

        try:
            # Fast atomic rename when moving within the exact same share/group
            if is_move and src["share_key"] == dst["share_key"]:
                def _do_rename():
                    if os.path.exists(dp):
                        if os.path.isdir(dp) and not os.path.islink(dp):
                            shutil.rmtree(dp)
                        else:
                            os.unlink(dp)
                    os.rename(sp, dp)
                self.server.backend.run_as_user(user, dst["group"], _do_rename)
            else:
                # Copy as user (or across shares via readable check)
                def _do_copy():
                    if os.path.exists(dp):
                        if os.path.isdir(dp) and not os.path.islink(dp):
                            shutil.rmtree(dp)
                        else:
                            os.unlink(dp)
                    if os.path.isdir(sp):
                        shutil.copytree(sp, dp, symlinks=True, ignore=_safe_ignore)
                    else:
                        shutil.copy2(sp, dp, follow_symlinks=False)
                    _fix_perms(dp)
                self.server.backend.run_as_user(user, dst["group"], _do_copy)
                if is_move:
                    def _do_rm():
                        if os.path.isdir(sp) and not os.path.islink(sp):
                            shutil.rmtree(sp)
                        else:
                            os.unlink(sp)
                    self.server.backend.run_as_user(user, src["group"], _do_rm)
        except Exception as e:
            if "Disk quota" in str(e) or "No space" in str(e):
                self._send_empty(507)
            else:
                self._send_empty(403)
            return

        self._send_empty(204 if existed else 201)

    def do_COPY(self):
        self._handle_copy_move(False)

    def do_MOVE(self):
        self._handle_copy_move(True)

    def do_LOCK(self):
        user = self._authenticate()
        if not user:
            return
        if self.server.backend.is_read_only():
            self._send_empty(403)
            return
        _prune_locks()
        body = self._drain_small_body()
        if_hdr = self.headers.get("If", "")
        token = None
        m_tok = re.search(r"(?:urn:uuid|opaquelocktoken):[a-f0-9-]+", if_hdr, re.I)
        if m_tok:
            cand = "urn:uuid:" + m_tok.group(0).rsplit(":", 1)[1]
            with _LOCKS_MUTEX:
                if cand in _LOCKS and _LOCKS[cand]["user"] == user:
                    _LOCKS[cand]["expires"] = time.time() + LOCK_TTL_DEFAULT
                    token = cand
        if not token:
            token = f"urn:uuid:{uuid.uuid4()}"
            owner = user
            if body:
                bchk = body.replace(b"\x00", b"").lower()
                if b"<!entity" not in bchk and b"<!doctype" not in bchk:
                    try:
                        root = ET.fromstring(body)
                        for el in root.iter():
                            if el.tag.endswith("owner") and el.text and el.text.strip():
                                owner = el.text.strip()[:128]
                                break
                    except Exception:
                        pass
            with _LOCKS_MUTEX:
                if len(_LOCKS) >= 1024:
                    oldest = sorted(_LOCKS.items(), key=lambda kv: kv[1].get("expires", 0))[:256]
                    for k, _ in oldest:
                        _LOCKS.pop(k, None)
                _LOCKS[token] = {
                    "path": self.path,
                    "owner": owner,
                    "user": user,
                    "depth": (self.headers.get("Depth") or "0").strip(),
                    "expires": time.time() + LOCK_TTL_DEFAULT,
                }
        info = _LOCKS.get(token, {"owner": user, "depth": "0"})
        xml = (
            '<?xml version="1.0" encoding="utf-8"?>'
            '<D:prop xmlns:D="DAV:"><D:lockdiscovery><D:activelock>'
            '<D:locktype><D:write/></D:locktype>'
            '<D:lockscope><D:exclusive/></D:lockscope>'
            f'<D:depth>{_xml_escape(info["depth"])}</D:depth>'
            f'<D:owner>{_xml_escape(info["owner"])}</D:owner>'
            f'<D:timeout>Second-{LOCK_TTL_DEFAULT}</D:timeout>'
            f'<D:locktoken><D:href>{_xml_escape(token)}</D:href></D:locktoken>'
            '</D:activelock></D:lockdiscovery></D:prop>'
        )
        self._send_xml(200, xml, {"Lock-Token": f"<{token}>"})

    def do_UNLOCK(self):
        user = self._authenticate()
        if not user:
            return
        tok_hdr = (self.headers.get("Lock-Token") or "").strip().strip("<>")
        with _LOCKS_MUTEX:
            info = _LOCKS.get(tok_hdr)
            if info and info["user"] == user:
                _LOCKS.pop(tok_hdr, None)
        self._send_empty(204)


class ThreadedWebDAVServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, backend=None):
        self.backend = backend or DefaultIsrBoxBackend()
        super().__init__(server_address, WebDAVHandler)


def main():
    srv = ThreadedWebDAVServer((WEBDAV_HOST, WEBDAV_PORT))

    def _stop(signum, frame):
        threading.Thread(target=srv.shutdown, daemon=True).start()

    signal.signal(signal.SIGTERM, _stop)
    signal.signal(signal.SIGINT, _stop)

    try:
        srv.serve_forever()
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
