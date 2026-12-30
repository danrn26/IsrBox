#!/usr/bin/env python3
"""
IsrBox Native WOPI Server (127.0.0.1:8090) for Collabora Online (CODE).

Exposes standard WOPI endpoints strictly on localhost (127.0.0.1:8090):
  - GET  /wopi/health
  - GET  /wopi/files/<file_id>?access_token=...          (CheckFileInfo)
  - GET  /wopi/files/<file_id>/contents?access_token=... (GetFile)
  - POST /wopi/files/<file_id>/contents?access_token=... (PutFile)

Enforces HMAC-signed per-file/per-user tokens, Samba share isolation,
real Linux UID/GID privilege drop on reads & atomic writes, and Linux quotas.
"""
import os
import pwd
import grp
import sys
import json
import time
import errno
import signal
import struct
import threading
import urllib.parse
import importlib.util
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BIN_DIR = os.path.dirname(os.path.abspath(__file__))
if BIN_DIR not in sys.path:
    sys.path.insert(0, BIN_DIR)

import office_manager as om

WOPI_HOST = "127.0.0.1"
WOPI_PORT = om.WOPI_PORT
CHUNK_SIZE = 256 * 1024

_MOD_LOCK = threading.Lock()
_DB_MOD = None


def _get_db_mod():
    global _DB_MOD
    if _DB_MOD is None:
        with _MOD_LOCK:
            if _DB_MOD is None:
                script = os.path.join(BIN_DIR, "samba-manager-db.py")
                spec = importlib.util.spec_from_file_location("samba_manager_db_wopi", script)
                mod = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(mod)
                _DB_MOD = mod
    return _DB_MOD


def _iso8601_utc(ts):
    return time.strftime("%Y-%m-%dT%H:%M:%S.0000000Z", time.gmtime(ts))


class DefaultWopiBackend:
    """Production WOPI backend backed by IsrBox Samba shares & Linux UID/GID privilege drop."""

    def get_config(self):
        return om.load_config()

    def verify_token(self, token, file_id):
        return om.verify_wopi_token(token, expected_file_id=file_id)

    def resolve_file(self, username, share_key, rel_path):
        db = _get_db_mod()
        conn = db.get_db()
        try:
            db.ensure_schema(conn)
            info, base_real, full_path = db.resolve_safe_path(conn, username, share_key, rel_path)
            raw_target = os.path.normpath(os.path.join(base_real, (rel_path or "").strip().lstrip("/")))
            if os.path.islink(raw_target) or os.path.islink(full_path):
                raise PermissionError("Refusing symlink.")
            norm_rel = "" if full_path == base_real else os.path.relpath(full_path, base_real).replace(os.sep, "/")
            return info, full_path, norm_rel
        finally:
            conn.close()

    def check_read_access(self, username, group_name, full_path):
        db = _get_db_mod()
        def _chk():
            if os.path.islink(full_path):
                raise PermissionError("Refusing symlink.")
            with open(full_path, "rb"):
                pass
        db.run_as_user_task(username, group_name, _chk)

    def atomic_write_as_user(self, username, group_name, target_path, chunk_iter):
        """Stream WOPI PutFile body over os.pipe() into UID/GID-dropped child and atomically replace."""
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

        def _read_exact(fd, n):
            buf = bytearray()
            while len(buf) < n:
                blk = os.read(fd, n - len(buf))
                if not blk:
                    return None
                buf.extend(blk)
            return bytes(buf)

        def _write_all(fd, data):
            view = memoryview(data)
            sent = 0
            while sent < len(view):
                n = os.write(fd, view[sent:])
                if n <= 0:
                    raise BrokenPipeError("Short pipe write")
                sent += n

        data_r, data_w = os.pipe()
        err_r, err_w = os.pipe()
        pid = os.fork()
        if pid == 0:
            os.close(data_w)
            os.close(err_r)
            tmp_path = None
            try:
                os.setgroups(supp_groups)
                os.setgid(gid)
                os.setuid(uid)
                os.umask(0o007 if group_name else 0o077)
                if os.path.islink(target_path):
                    raise PermissionError("Refusing to write through a symlink.")
                parent = os.path.dirname(target_path)
                base = os.path.basename(target_path)
                tmp_path = os.path.join(parent, f".isrbox_wopi_{os.getpid()}_{base}")
                flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
                fd = os.open(tmp_path, flags, fmode)
                clean_eof = False
                try:
                    while True:
                        hdr = _read_exact(data_r, 4)
                        if hdr is None:
                            break
                        (clen,) = struct.unpack("!I", hdr)
                        if clen == 0:
                            clean_eof = True
                            break
                        rem = clen
                        while rem > 0:
                            blk = os.read(data_r, min(rem, CHUNK_SIZE))
                            if not blk:
                                raise IOError("Aborted WOPI stream")
                            rem -= len(blk)
                            view = memoryview(blk)
                            written = 0
                            while written < len(view):
                                n = os.write(fd, view[written:])
                                if n <= 0:
                                    raise OSError(errno.EIO, "Short write")
                                written += n
                finally:
                    os.close(fd)
                if not clean_eof:
                    raise IOError("Aborted WOPI upload before EOF")
                os.chmod(tmp_path, fmode)
                os.replace(tmp_path, target_path)
                tmp_path = None
                os.write(err_w, b"OK")
            except OSError as e:
                code = "QUOTA" if e.errno in (errno.EDQUOT, errno.ENOSPC) else "ERR"
                os.write(err_w, f"{code}:{e}".encode("utf-8", errors="replace"))
            except Exception as e:
                os.write(err_w, f"ERR:{e}".encode("utf-8", errors="replace"))
            finally:
                if tmp_path and os.path.exists(tmp_path):
                    try:
                        os.unlink(tmp_path)
                    except OSError:
                        pass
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
            broken = False
            parent_exc = None
            try:
                for chunk in chunk_iter:
                    if not chunk:
                        continue
                    try:
                        _write_all(data_w, struct.pack("!I", len(chunk)))
                        _write_all(data_w, chunk)
                    except BrokenPipeError:
                        broken = True
                        break
                if not broken:
                    try:
                        _write_all(data_w, struct.pack("!I", 0))
                    except BrokenPipeError:
                        broken = True
            except Exception as e:
                parent_exc = e
            finally:
                try:
                    os.close(data_w)
                except OSError:
                    pass
            out = b""
            while True:
                blk = os.read(err_r, 4096)
                if not blk:
                    break
                out += blk
            os.close(err_r)
            os.waitpid(pid, 0)
            if parent_exc is not None:
                raise parent_exc
            msg = out.decode("utf-8", errors="replace")
            if msg == "OK":
                return
            if msg.startswith("QUOTA:"):
                raise OSError(errno.EDQUOT, msg[6:])
            raise RuntimeError(msg.replace("ERR:", "", 1) or "Write failed")


class WopiHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "IsrBox-WOPI/1.0"
    timeout = 60

    def log_message(self, fmt, *args):
        pass

    def _send_json(self, status, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(body)

    def _send_empty(self, status):
        self.send_response(status)
        self.send_header("Content-Length", "0")
        if self.close_connection:
            self.send_header("Connection", "close")
        self.end_headers()

    def _parse_wopi_request(self):
        parsed = urllib.parse.urlsplit(self.path or "/")
        path = parsed.path or "/"
        qs = urllib.parse.parse_qs(parsed.query or "")
        token = (qs.get("access_token") or [""])[0]
        if not token:
            auth = self.headers.get("Authorization", "")
            if auth.lower().startswith("bearer "):
                token = auth[7:].strip()

        parts = [p for p in path.split("/") if p]
        if len(parts) == 2 and parts[0] == "wopi" and parts[1] == "health":
            return "health", None, None
        if len(parts) == 3 and parts[0] == "wopi" and parts[1] == "files":
            return "info", parts[2], token
        if len(parts) == 4 and parts[0] == "wopi" and parts[1] == "files" and parts[3] == "contents":
            return "contents", parts[2], token
        return "unknown", None, token

    def _auth_and_resolve(self, file_id, token):
        payload = self.server.backend.verify_token(token, file_id)
        if not payload:
            self._send_json(401, {"error": "Invalid or expired WOPI access_token"})
            return None
        try:
            share_key, rel_path = om.decode_wopi_file_id(file_id)
            info, full_path, norm_rel = self.server.backend.resolve_file(payload["u"], share_key, rel_path)
        except Exception as e:
            self._send_json(403, {"error": str(e)})
            return None
        if not os.path.isfile(full_path) or os.path.islink(full_path):
            self._send_json(404, {"error": "File not found"})
            return None
        return payload, info, full_path, norm_rel

    def do_GET(self):
        kind, file_id, token = self._parse_wopi_request()
        if kind == "health":
            self._send_json(200, {"ok": True, "service": "isrbox-wopi"})
            return
        if kind not in ("info", "contents"):
            self._send_empty(404)
            return

        resolved = self._auth_and_resolve(file_id, token)
        if not resolved:
            return
        payload, info, full_path, _norm_rel = resolved
        username = payload["u"]
        friendly = payload.get("n") or username

        try:
            self.server.backend.check_read_access(username, info.get("group"), full_path)
        except Exception:
            self._send_json(403, {"error": "Permission denied"})
            return

        st = os.stat(full_path)
        cfg = self.server.backend.get_config()
        can_write = bool(payload.get("w")) and not bool(cfg.get("read_only"))

        if kind == "info":
            version = f"{st.st_ino:x}-{st.st_size:x}-{int(st.st_mtime_ns):x}"
            self._send_json(200, {
                "BaseFileName": os.path.basename(full_path),
                "OwnerId": username,
                "Size": int(st.st_size),
                "UserId": username,
                "UserFriendlyName": friendly,
                "Version": version,
                "LastModifiedTime": _iso8601_utc(st.st_mtime),
                "UserCanWrite": can_write,
                "UserCanNotWriteRelative": True,
                "SupportsUpdate": True,
                "SupportsLocks": False,
                "EnableOwnerTermination": False,
                "DisablePrint": False,
                "DisableExport": False,
                "HideSaveOption": not can_write,
            })
            return

        # kind == "contents" (GetFile)
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        try:
            fd = os.open(full_path, flags)
        except OSError:
            self._send_empty(403)
            return
        try:
            fsize = os.fstat(fd).st_size
            self.send_response(200)
            self.send_header("Content-Type", "application/octet-stream")
            self.send_header("Content-Length", str(fsize))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            with os.fdopen(fd, "rb") as fp:
                fd = -1
                while True:
                    blk = fp.read(CHUNK_SIZE)
                    if not blk:
                        break
                    self.wfile.write(blk)
        finally:
            if fd >= 0:
                try:
                    os.close(fd)
                except OSError:
                    pass

    def _iter_post_body(self, max_bytes):
        te = (self.headers.get("Transfer-Encoding") or "").lower()
        total = 0
        if "chunked" in te:
            while True:
                line = self.rfile.readline(65536)
                if not line:
                    break
                sz_str = line.split(b";", 1)[0].strip()
                if not sz_str:
                    continue
                sz = int(sz_str, 16)
                if sz == 0:
                    while True:
                        trl = self.rfile.readline(65536)
                        if not trl or trl in (b"\r\n", b"\n"):
                            break
                    break
                rem = sz
                while rem > 0:
                    blk = self.rfile.read(min(rem, CHUNK_SIZE))
                    if not blk:
                        raise IOError("Unexpected EOF in chunked PutFile body")
                    total += len(blk)
                    if total > max_bytes:
                        raise OverflowError("File exceeds maximum allowed Office size")
                    rem -= len(blk)
                    yield blk
                self.rfile.readline(65536)
        else:
            clen = int(self.headers.get("Content-Length") or "0")
            if clen > max_bytes:
                raise OverflowError("File exceeds maximum allowed Office size")
            rem = max(0, clen)
            while rem > 0:
                blk = self.rfile.read(min(rem, CHUNK_SIZE))
                if not blk:
                    break
                total += len(blk)
                rem -= len(blk)
                yield blk

    def do_POST(self):
        kind, file_id, token = self._parse_wopi_request()
        if kind != "contents":
            self.close_connection = True
            self._send_empty(404)
            return

        resolved = self._auth_and_resolve(file_id, token)
        if not resolved:
            self.close_connection = True
            return
        payload, info, full_path, _norm_rel = resolved
        cfg = self.server.backend.get_config()
        if not payload.get("w") or cfg.get("read_only"):
            self.close_connection = True
            self._send_json(403, {"error": "Read-only mode"})
            return

        max_bytes = int(cfg.get("max_file_mb", 100)) * 1024 * 1024
        te = (self.headers.get("Transfer-Encoding") or "").lower()
        if "chunked" not in te:
            try:
                clen = int(self.headers.get("Content-Length") or "0")
            except ValueError:
                self.close_connection = True
                self._send_json(400, {"error": "Invalid Content-Length"})
                return
            if clen > max_bytes:
                self.close_connection = True
                self._send_json(413, {"error": "File exceeds maximum allowed Office size"})
                return

        try:
            self.server.backend.atomic_write_as_user(
                payload["u"],
                info.get("group"),
                full_path,
                self._iter_post_body(max_bytes),
            )
            st = os.stat(full_path)
            self._send_json(200, {"LastModifiedTime": _iso8601_utc(st.st_mtime)})
        except OverflowError as e:
            self.close_connection = True
            self._send_json(413, {"error": str(e)})
        except OSError as e:
            self.close_connection = True
            if e.errno in (errno.EDQUOT, errno.ENOSPC):
                self._send_json(507, {"error": "Disk quota exceeded"})
            else:
                self._send_json(500, {"error": str(e)})
        except Exception as e:
            self.close_connection = True
            self._send_json(500, {"error": str(e)})


class ThreadedWopiServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, server_address, backend=None):
        self.backend = backend or DefaultWopiBackend()
        super().__init__(server_address, WopiHandler)


def main():
    srv = ThreadedWopiServer((WOPI_HOST, WOPI_PORT))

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
