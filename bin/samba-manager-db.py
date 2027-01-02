#!/usr/bin/env python3
import os, sys, json, base64, shutil, tarfile, tempfile, subprocess, datetime, re, pwd, grp, ipaddress, stat, time, threading, queue
from pathlib import Path
import pymysql

APP_DIR = "/opt/samba-manager"
VERSION_FILE = f"{APP_DIR}/VERSION"
GITHUB_RAW_VERSION_URL = "https://raw.githubusercontent.com/danrn26/IsrBox/main/VERSION"
RESERVED_SAMBA_GROUPS = {"global", "homes", "public", "commun", "printers", "print$", "ipc$"}
_SCHEMA_READY = False

def get_local_version():
    try:
        if os.path.isfile(VERSION_FILE):
            return open(VERSION_FILE, encoding="utf-8").read().strip() or "3.0.0"
    except Exception:
        pass
    return "3.0.0"

def parse_ver_tuple(v):
    nums = re.findall(r"\d+", str(v or "0"))
    return tuple(int(x) for x in nums) if nums else (0,)

def find_git_repo(conn):
    st = get_settings(conn)
    cands = []
    if st.get("git_repo_dir"):
        cands.append(st["git_repo_dir"].strip())
    cands.extend(["/opt/samba-manager", "/root/samba-manager", "/home/dan/samba-manager", "/opt/samba-manager/repo"])
    for p in cands:
        if p and os.path.isdir(os.path.join(p, ".git")):
            return p
    return ""

def _get_pro_mod():
    bdir = os.path.dirname(os.path.abspath(__file__))
    if bdir not in sys.path:
        sys.path.insert(0, bdir)
    import pro_manager as pm
    return pm


def api_check_update(conn):
    cur_v = get_local_version()
    repo = find_git_repo(conn)
    rem_v = ""
    err = ""
    if repo:
        f_res = run(["git", "-c", "safe.directory=*", "-C", repo, "fetch", "origin", "main", "--quiet"])
        if f_res.returncode == 0:
            s_res = run(["git", "-c", "safe.directory=*", "-C", repo, "show", "origin/main:VERSION"])
            if s_res.returncode == 0:
                rem_v = s_res.stdout.strip()
        else:
            err = (f_res.stderr or f_res.stdout or "git fetch error").strip()
    if not rem_v:
        try:
            import urllib.request
            with urllib.request.urlopen(GITHUB_RAW_VERSION_URL, timeout=6) as resp:
                rem_v = resp.read().decode("utf-8").strip()
                err = ""
        except Exception as e:
            if not err:
                err = str(e)
    core_upd = bool(rem_v and parse_ver_tuple(rem_v) > parse_ver_tuple(cur_v))

    pro_info = {
        "pro_licensed": False,
        "installed": False,
        "current_version": "",
        "remote_version": "",
        "update_available": False,
        "notes": "",
        "error": "",
    }
    try:
        pm = _get_pro_mod()
        pro_info = pm.check_pro_update(conn=conn)
    except Exception as e:
        pro_info["error"] = str(e)

    pro_upd = bool(pro_info.get("pro_licensed") and pro_info.get("update_available"))
    return {
        "current_version": cur_v,
        "remote_version": rem_v,
        "core_update_available": core_upd,
        "update_available": bool(core_upd or pro_upd),
        "repo_dir": repo,
        "error": err if not rem_v else "",
        "pro_licensed": bool(pro_info.get("pro_licensed")),
        "pro_installed": bool(pro_info.get("installed")),
        "pro_current_version": str(pro_info.get("current_version") or ""),
        "pro_remote_version": str(pro_info.get("remote_version") or ""),
        "pro_update_available": pro_upd,
        "pro_notes": str(pro_info.get("notes") or ""),
        "pro_error": str(pro_info.get("error") or ""),
    }


def api_do_update(conn, include_pro: bool = True, force_core: bool = False):
    chk = api_check_update(conn)
    core_needed = bool(force_core or chk.get("core_update_available") or not chk.get("pro_update_available"))
    pro_needed = bool(include_pro and chk.get("pro_licensed") and (chk.get("pro_update_available") or not chk.get("pro_installed")))

    core_updated = False
    new_v = get_local_version()

    if core_needed:
        repo = find_git_repo(conn)
        if not repo:
            # Auto-bootstrap local Git mirror so 1-click updates always succeed even on installs without .git
            repo = "/root/samba-manager"
            if os.path.exists(repo) and not os.path.isdir(os.path.join(repo, ".git")):
                shutil.rmtree(repo, ignore_errors=True)
            c_res = run(["git", "clone", "--depth", "1", "https://github.com/danrn26/IsrBox.git", repo])
            if c_res.returncode != 0:
                raise RuntimeError(f"Impossible d'initialiser le dépôt Git ({repo}) : {(c_res.stderr or c_res.stdout).strip()}")

        # Preserve mariadb.cnf and configured DEFAULT_UI_LANG before syncing with origin/main
        saved_cfg = None
        if os.path.isfile(CFG_FILE):
            with open(CFG_FILE, "rb") as f:
                saved_cfg = f.read()
        saved_lang = None
        idx_php = os.path.join(APP_DIR, "web", "index.php")
        if os.path.isfile(idx_php):
            try:
                m_lang = re.search(r"const DEFAULT_UI_LANG\s*=\s*'([^']+)'", open(idx_php, encoding="utf-8", errors="ignore").read())
                if m_lang:
                    saved_lang = m_lang.group(1)
            except Exception:
                pass

        f_res = run(["git", "-c", "safe.directory=*", "-C", repo, "fetch", "origin", "main"])
        if f_res.returncode != 0:
            raise RuntimeError(f"Erreur git fetch : {(f_res.stderr or f_res.stdout).strip()}")
        r_res = run(["git", "-c", "safe.directory=*", "-C", repo, "reset", "--hard", "origin/main"])
        if r_res.returncode != 0:
            raise RuntimeError(f"Erreur git reset : {(r_res.stderr or r_res.stdout).strip()}")

        same_dir = os.path.realpath(repo) == os.path.realpath(APP_DIR)
        if not same_dir:
            src_ver = os.path.join(repo, "VERSION")
            if os.path.isfile(src_ver):
                shutil.copy2(src_ver, VERSION_FILE)
            src_bin = os.path.join(repo, "bin")
            if os.path.isdir(src_bin):
                for fn in os.listdir(src_bin):
                    s = os.path.join(src_bin, fn)
                    if os.path.isfile(s):
                        shutil.copy2(s, os.path.join(BIN_DIR, fn))
            src_web = os.path.join(repo, "web")
            if os.path.isdir(src_web):
                shutil.copytree(src_web, f"{APP_DIR}/web", dirs_exist_ok=True)
                old_np = os.path.join(APP_DIR, "web", "notepad-pro.js")
                if not os.path.exists(os.path.join(src_web, "notepad-pro.js")) and os.path.exists(old_np):
                    try:
                        os.unlink(old_np)
                    except OSError:
                        pass
            src_clients = os.path.join(repo, "clients")
            if os.path.isdir(src_clients):
                shutil.copytree(src_clients, f"{APP_DIR}/clients", dirs_exist_ok=True)
                run(["chmod", "-R", "u=rwX,go=rX", f"{APP_DIR}/clients"])

        if saved_cfg is not None:
            os.makedirs(os.path.dirname(CFG_FILE), exist_ok=True)
            fd = os.open(CFG_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "wb") as f:
                f.write(saved_cfg)
            try:
                os.chown(CFG_FILE, 0, 0)
                os.chmod(CFG_FILE, 0o600)
            except OSError:
                pass

        if saved_lang in ("fr", "en", "es") and os.path.isfile(idx_php):
            try:
                txt = open(idx_php, encoding="utf-8").read()
                new_txt = re.sub(r"const DEFAULT_UI_LANG\s*=\s*'[^']*';", f"const DEFAULT_UI_LANG = '{saved_lang}';", txt, count=1)
                if new_txt != txt:
                    with open(idx_php, "w", encoding="utf-8") as f:
                        f.write(new_txt)
            except Exception:
                pass

        run(["chown", "-R", "www-data:www-data", f"{APP_DIR}/web"])
        if os.path.isdir(UPLOAD_TMP_DIR):
            run(["chown", "root:www-data", UPLOAD_TMP_DIR])
            os.chmod(UPLOAD_TMP_DIR, 0o770)
        for pyf in (
            "samba-manager-db.py", "samba-manager-socketd.py", "firefox_manager.py",
            "pdf_manager.py", "security_manager.py", "mail_helper.py", "epub_helper.py",
            "webdav_manager.py", "webdav_server.py", "office_manager.py", "office_wopi_server.py",
            "quickconnect_manager.py", "archive_manager.py", "photos_manager.py", "network_manager.py",
            "app_store_manager.py", "ai_manager.py", "contacts_manager.py", "calendar_manager.py",
            "mail_cache.py", "perf_manager.py", "backup_manager.py", "chat_manager.py", "notes_manager.py", "pro_manager.py",
        ):
            fp = os.path.join(BIN_DIR, pyf)
            if os.path.isfile(fp):
                os.chmod(fp, 0o750)
        for shf in ("smb-dfree.sh", "samba-manager", "publish-release.sh", "firefox_portal.py"):
            fp = os.path.join(BIN_DIR, shf)
            if os.path.isfile(fp):
                os.chmod(fp, 0o755)
        for svc in ("isrbox-webdav.service", "isrbox-wopi.service"):
            try:
                if run(["systemctl", "is-active", svc]).stdout.strip() == "active":
                    run(["systemctl", "restart", svc])
            except Exception:
                pass

        new_v = get_local_version()
        core_updated = True
        log_audit(conn, "UPDATE", f"v{new_v}", f"Updated from {repo}")

    pro_updated = False
    pro_version = chk.get("pro_current_version") or ""
    pro_error = ""
    if pro_needed:
        try:
            pm = _get_pro_mod()
            pres = pm.update_pro_online(conn=conn)
            pro_updated = True
            pro_version = str(pres.get("pro_version") or pro_version)
            log_audit(conn, "PRO_UPDATE_ONLINE", f"v{pro_version}", "Unified 1-click Pro update")
        except Exception as e:
            pro_error = str(e)
            if not core_updated:
                raise RuntimeError(f"Échec mise à jour Pack Pro : {pro_error}")

    try:
        _get_pro_mod().apply_pro_autoupdate_timer()
    except Exception:
        pass

    if core_updated:
        subprocess.Popen(
            ["/bin/bash", "-c", "sleep 1.5 && systemctl restart samba-manager-api.service"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True
        )
    return {
        "new_version": new_v,
        "core_updated": core_updated,
        "pro_updated": pro_updated,
        "pro_version": pro_version,
        "pro_error": pro_error,
    }


def run_cron_auto_update(conn, manual: bool = False) -> dict:
    """Automatic background updater for IsrBox Pro (updates Pro pack and optionally IsrBox Core)."""
    pm = _get_pro_mod()
    cfg = pm.read_update_config()
    lic = pm.verify_license_key(pm.read_stored_license())
    if not lic.get("valid"):
        pm.apply_pro_autoupdate_timer()
        return pm.write_autoupdate_status({
            "status": "skipped",
            "pro_updated": False,
            "core_updated": False,
            "message": "Aucune licence Pro active.",
            "error": "",
        })
    if not manual and not cfg.get("auto_update"):
        pm.apply_pro_autoupdate_timer()
        return pm.write_autoupdate_status({
            "status": "disabled",
            "pro_updated": False,
            "core_updated": False,
            "message": "Mises à jour automatiques désactivées.",
            "error": "",
        })

    pro_updated = False
    pro_ver = ""
    core_updated = False
    core_ver = get_local_version()
    errs = []

    # 1. Check & apply Pro pack update
    try:
        pchk = pm.check_pro_update(conn=conn)
        pro_ver = str(pchk.get("current_version") or "")
        if pchk.get("error"):
            errs.append(f"Pro check: {pchk['error']}")
        elif pchk.get("update_available"):
            pres = pm.update_pro_online(conn=conn)
            pro_updated = True
            pro_ver = str(pres.get("pro_version") or pchk.get("remote_version") or pro_ver)
            log_audit(conn, "PRO_AUTO_UPDATE", f"v{pro_ver}", "Automatic Pro pack update")
    except Exception as e:
        errs.append(f"Pro update: {e}")

    # 2. Optionally check & apply IsrBox Core update
    if cfg.get("auto_update_core", True):
        try:
            cchk = api_check_update(conn)
            if cchk.get("core_update_available"):
                cres = api_do_update(conn, include_pro=False, force_core=True)
                core_updated = bool(cres.get("core_updated"))
                core_ver = str(cres.get("new_version") or core_ver)
                log_audit(conn, "CORE_AUTO_UPDATE", f"v{core_ver}", "Automatic IsrBox Core update")
        except Exception as e:
            errs.append(f"Core update: {e}")

    parts = []
    if core_updated:
        parts.append(f"IsrBox v{core_ver}")
    if pro_updated:
        parts.append(f"Pack Pro v{pro_ver}")
    if parts:
        msg = "Mis à jour : " + " + ".join(parts)
        status = "updated"
    elif errs:
        msg = "Erreur lors de la vérification"
        status = "error"
    else:
        msg = f"Déjà à jour (Core v{core_ver}" + (f" · Pro v{pro_ver})" if pro_ver else ")")
        status = "up_to_date"

    res = pm.write_autoupdate_status({
        "status": status,
        "pro_updated": pro_updated,
        "pro_version": pro_ver,
        "core_updated": core_updated,
        "core_version": core_ver,
        "message": msg,
        "error": " | ".join(errs),
    })
    res["ok"] = True
    return res
BIN_DIR = f"{APP_DIR}/bin"
CFG_FILE = f"{APP_DIR}/config/mariadb.cnf"
UPLOAD_TMP_DIR = f"{APP_DIR}/tmp"

DEFAULT_DATA_DIR = "/data"
DEFAULT_BACKUP_DIR = "/mnt/backup-data"
DEFAULT_ADMIN_USER = "dan"
DEFAULT_UI_LANG = "fr"
DEFAULT_WG_PORT = "51820"
DEFAULT_WG_SUBNET = "10.66.66"
def detect_server_ip():
    import subprocess
    try:
        res = subprocess.run(["ip", "route", "get", "1.1.1.1"], capture_output=True, text=True, check=False)
        if res.returncode == 0:
            parts = res.stdout.split()
            if "src" in parts:
                idx = parts.index("src")
                if idx + 1 < len(parts):
                    ip = parts[idx + 1].strip()
                    if ip:
                        return ip.split(":", 1)[0]
    except Exception:
        pass
    try:
        res_h = subprocess.run(["hostname", "-I"], capture_output=True, text=True, check=False)
        if res_h.returncode == 0:
            for tok in res_h.stdout.split():
                if ":" not in tok and not tok.startswith("127.") and not tok.startswith("10.66.66."):
                    return tok.strip()
    except Exception:
        pass
    return "127.0.0.1"


DEFAULT_WG_ENDPOINT = detect_server_ip()
GROUP_PREFIX = "smbgrp_"
WG_DIR = "/etc/wireguard"
WG_CONF = f"{WG_DIR}/wg0.conf"
WG_PRIV_FILE = f"{WG_DIR}/server.key"
WG_PUB_FILE = f"{WG_DIR}/server.pub"

_DB_CONF_LOCK = threading.Lock()
_DB_CONF_CACHE = None
_DB_CONF_MTIME = 0.0

def load_db_conf():
    global _DB_CONF_CACHE, _DB_CONF_MTIME
    try:
        mt = os.path.getmtime(CFG_FILE)
    except OSError:
        mt = 0.0
    with _DB_CONF_LOCK:
        if _DB_CONF_CACHE is not None and mt == _DB_CONF_MTIME and mt > 0.0:
            return dict(_DB_CONF_CACHE)
    cfg = {}
    with open(CFG_FILE) as f:
        for line in f:
            if "=" in line and not line.strip().startswith("#"):
                k, v = line.strip().split("=", 1)
                cfg[k.strip()] = v.strip()
    with _DB_CONF_LOCK:
        _DB_CONF_CACHE = dict(cfg)
        _DB_CONF_MTIME = mt
    return cfg


def _open_fresh_db():
    c = load_db_conf()
    return pymysql.connect(
        host=c.get("DB_HOST", "127.0.0.1"),
        port=int(c.get("DB_PORT", 3306)),
        user=c["DB_USER"],
        password=c["DB_PASS"],
        database=c["DB_NAME"],
        charset="utf8mb4",
        cursorclass=pymysql.cursors.DictCursor,
        autocommit=True,
        connect_timeout=5,
        read_timeout=60,
        write_timeout=60,
    )


class DBConnectionPool:
    """Thread-safe LifoQueue MariaDB connection pool for persistent socketd workers."""

    def __init__(self, max_size=24, max_idle_age=600.0):
        self.max_size = max(2, int(max_size))
        self.max_idle_age = float(max_idle_age)
        self._pool = queue.LifoQueue(maxsize=self.max_size)
        self._lock = threading.Lock()
        self._in_use = 0
        self._created = 0
        self._reused = 0
        self._closed_stale = 0

    def acquire(self):
        now = time.monotonic()
        while True:
            try:
                conn, returned_at = self._pool.get_nowait()
            except queue.Empty:
                break
            if (now - returned_at) > self.max_idle_age:
                try:
                    conn.close()
                except Exception:
                    pass
                with self._lock:
                    self._closed_stale += 1
                continue
            try:
                conn.ping(reconnect=True)
                conn.autocommit(True)
                with self._lock:
                    self._reused += 1
                    self._in_use += 1
                return conn
            except Exception:
                try:
                    conn.close()
                except Exception:
                    pass
                with self._lock:
                    self._closed_stale += 1

        conn = _open_fresh_db()
        with self._lock:
            self._created += 1
            self._in_use += 1
        return conn

    def release(self, conn, broken=False):
        with self._lock:
            self._in_use = max(0, self._in_use - 1)
        if conn is None:
            return
        if broken or not getattr(conn, "open", False):
            try:
                conn.close()
            except Exception:
                pass
            return
        try:
            conn.autocommit(True)
            self._pool.put_nowait((conn, time.monotonic()))
        except Exception:
            try:
                conn.close()
            except Exception:
                pass

    def close_all(self):
        while True:
            try:
                conn, _ = self._pool.get_nowait()
            except queue.Empty:
                break
            try:
                conn.close()
            except Exception:
                pass

    def stats(self):
        with self._lock:
            total = self._created + self._reused
            reuse_pct = round((self._reused / float(total)) * 100.0, 1) if total > 0 else 0.0
            return {
                "enabled": True,
                "max_size": self.max_size,
                "idle": self._pool.qsize(),
                "in_use": self._in_use,
                "created": self._created,
                "reused": self._reused,
                "reuse_rate_pct": reuse_pct,
                "closed_stale": self._closed_stale,
            }


_DB_POOL = None


def enable_db_pool(max_size=24):
    global _DB_POOL
    if _DB_POOL is None:
        _DB_POOL = DBConnectionPool(max_size=max_size)
    return _DB_POOL


def close_db_pool():
    global _DB_POOL
    if _DB_POOL is not None:
        _DB_POOL.close_all()
        _DB_POOL = None


def get_db_pool_stats():
    if _DB_POOL is None:
        return {"enabled": False, "max_size": 0, "idle": 0, "in_use": 0, "created": 0, "reused": 0, "reuse_rate_pct": 0.0, "closed_stale": 0}
    return _DB_POOL.stats()


def get_db():
    return _open_fresh_db()

_VALID_USERNAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}\Z")

def _validate_username(raw):
    u = str(raw or "").strip()
    if not _VALID_USERNAME_RE.match(u) or u in (".", ".."):
        raise RuntimeError("Invalid username.")
    return u

def run(cmd, input_text=None, env=None, timeout=120):
    return subprocess.run(cmd, input=input_text, env=env, capture_output=True, text=True, timeout=timeout)

_SETTINGS_CACHE_LOCK = threading.Lock()
_SETTINGS_CACHE = None
_SETTINGS_CACHE_TS = 0.0
_SETTINGS_CACHE_TTL = 5.0

def invalidate_settings_cache():
    global _SETTINGS_CACHE, _SETTINGS_CACHE_TS
    with _SETTINGS_CACHE_LOCK:
        _SETTINGS_CACHE = None
        _SETTINGS_CACHE_TS = 0.0

def get_settings(conn):
    global _SETTINGS_CACHE, _SETTINGS_CACHE_TS
    now = time.monotonic()
    with _SETTINGS_CACHE_LOCK:
        if _SETTINGS_CACHE is not None and (now - _SETTINGS_CACHE_TS) < _SETTINGS_CACHE_TTL:
            return dict(_SETTINGS_CACHE)
    with conn.cursor() as cur:
        cur.execute("SELECT k, v FROM settings")
        data = {r["k"]: r["v"] for r in cur.fetchall()}
    with _SETTINGS_CACHE_LOCK:
        _SETTINGS_CACHE = dict(data)
        _SETTINGS_CACHE_TS = now
    return data

def get_data_dir(conn):
    st = get_settings(conn)
    ddir = st.get("data_dir", DEFAULT_DATA_DIR).strip().rstrip("/")
    return ddir if ddir and ddir != "/" else DEFAULT_DATA_DIR

def get_backup_dir(conn):
    st = get_settings(conn)
    bdir = st.get("backup_dir", DEFAULT_BACKUP_DIR).strip().rstrip("/")
    return bdir if bdir and bdir != "/" else DEFAULT_BACKUP_DIR

def get_admin_users(conn):
    st = get_settings(conn)
    raw = st.get("admin_users", DEFAULT_ADMIN_USER)
    admins = [x.strip() for x in raw.split(",") if x.strip()]
    return admins if admins else [DEFAULT_ADMIN_USER]

def get_mount_pt(path=None):
    p = path or DEFAULT_DATA_DIR
    if not os.path.exists(p):
        p = os.path.dirname(p) or "/"
    out = run(["df", "-P", p]).stdout.splitlines()
    return out[-1].split()[-1] if len(out) >= 2 else "/"

def format_backup_display_name(raw_name):
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})", raw_name)
    if m:
        yyyy, mm, dd, hh, mi = m.groups()
        return f"backup_{dd}-{mm}-{yyyy}_{hh}-{mi}"
    m2 = re.search(r"(\d{2}-\d{2}-\d{4}_\d{2}-\d{2})", raw_name)
    if m2:
        return f"backup_{m2.group(1)}"
    return re.sub(r"\.tar\.gz$", "", raw_name)

def log_audit(conn, action, target, details=""):
    with conn.cursor() as cur:
        cur.execute("INSERT INTO audit_logs (action, target, details) VALUES (%s, %s, %s)", (action, target, details))
        cur.execute("DELETE FROM audit_logs WHERE id NOT IN (SELECT id FROM (SELECT id FROM audit_logs ORDER BY id DESC LIMIT 100) t)")

# ==================== WIREGUARD ENGINE ====================

def get_network_stats(conn=None):
    ifaces = []
    try:
        with open("/proc/net/dev", encoding="utf-8") as f:
            for line in f.readlines()[2:]:
                if ":" not in line:
                    continue
                name, rest = line.split(":", 1)
                name = name.strip()
                vals = rest.split()
                if name != "lo" and len(vals) >= 9:
                    ifaces.append({
                        "iface": name,
                        "rx_bytes": int(vals[0]),
                        "tx_bytes": int(vals[8]),
                    })
    except Exception:
        pass

    by_pub = {}
    by_ip = {}
    own_conn = False
    try:
        db = conn if conn is not None else get_db()
        own_conn = conn is None
        with db.cursor() as cur:
            cur.execute("SELECT username, public_key, ip_address FROM wg_peers")
            for row in cur.fetchall():
                u = row.get("username") or ""
                pk = (row.get("public_key") or "").strip()
                ip = (row.get("ip_address") or "").strip()
                if pk:
                    by_pub[pk] = u
                if ip:
                    by_ip[ip] = u
    except Exception:
        pass
    finally:
        if own_conn:
            try:
                db.close()
            except Exception:
                pass

    peers = []
    wg_res = run(["wg", "show", "wg0", "dump"])
    if wg_res.returncode == 0 and wg_res.stdout.strip():
        lines = wg_res.stdout.strip().splitlines()[1:]
        for line in lines:
            cols = line.split("\t")
            if len(cols) >= 7:
                pub_key = cols[0].strip()
                allowed_ips = cols[3].strip()
                first_ip = allowed_ips.split(",")[0].split("/")[0].strip()
                username = by_pub.get(pub_key) or by_ip.get(first_ip) or ""
                peers.append({
                    "username": username,
                    "public_key": pub_key,
                    "allowed_ips": allowed_ips,
                    "endpoint": cols[2],
                    "latest_handshake": int(cols[4]) if cols[4].isdigit() else 0,
                    "rx_bytes": int(cols[5]) if cols[5].isdigit() else 0,
                    "tx_bytes": int(cols[6]) if cols[6].isdigit() else 0,
                })
    return {"interfaces": ifaces, "peers": peers}

def ensure_wg_server_keys():
    os.makedirs(WG_DIR, exist_ok=True)
    os.chmod(WG_DIR, 0o700)
    if not os.path.isfile(WG_PRIV_FILE) or not os.path.isfile(WG_PUB_FILE):
        priv = run(["wg", "genkey"]).stdout.strip()
        if not priv:
            return "", ""
        pub = run(["wg", "pubkey"], input_text=priv + "\n").stdout.strip()
        with open(WG_PRIV_FILE, "w") as f:
            f.write(priv + "\n")
        os.chmod(WG_PRIV_FILE, 0o600)
        with open(WG_PUB_FILE, "w") as f:
            f.write(pub + "\n")
        os.chmod(WG_PUB_FILE, 0o644)
        return priv, pub
    with open(WG_PRIV_FILE) as f:
        priv = f.read().strip()
    with open(WG_PUB_FILE) as f:
        pub = f.read().strip()
    return priv, pub

def get_default_egress_iface():
    out = run(["ip", "route", "show", "default"]).stdout.splitlines()
    for line in out:
        parts = line.split()
        if "dev" in parts:
            idx = parts.index("dev")
            if idx + 1 < len(parts):
                return parts[idx + 1]
    return "eth0"

def allocate_wg_ip(conn, subnet):
    with conn.cursor() as cur:
        cur.execute("SELECT ip_address FROM wg_peers")
        used = {r["ip_address"] for r in cur.fetchall()}
    for host in range(2, 255):
        cand = f"{subnet}.{host}"
        if cand not in used:
            return cand
    raise RuntimeError("No free WireGuard IP addresses left in subnet.")

def ensure_wg_peer(conn, username):
    st = get_settings(conn)
    subnet = st.get("wg_subnet", DEFAULT_WG_SUBNET)
    with conn.cursor() as cur:
        cur.execute("SELECT username FROM wg_peers WHERE username=%s", (username,))
        if cur.fetchone():
            return False
        priv = run(["wg", "genkey"]).stdout.strip()
        if not priv:
            return False
        pub = run(["wg", "pubkey"], input_text=priv + "\n").stdout.strip()
        psk = run(["wg", "genpsk"]).stdout.strip()
        ip_addr = allocate_wg_ip(conn, subnet)
        cur.execute("""
            INSERT INTO wg_peers (username, private_key, public_key, preshared_key, ip_address, enabled)
            VALUES (%s, %s, %s, %s, %s, 1)
        """, (username, priv, pub, psk, ip_addr))
        return True

def sync_wg_config(conn):
    priv, _ = ensure_wg_server_keys()
    if not priv:
        return
    st = get_settings(conn)
    port = st.get("wg_port", DEFAULT_WG_PORT)
    subnet = st.get("wg_subnet", DEFAULT_WG_SUBNET)
    iface = get_default_egress_iface()

    with conn.cursor() as cur:
        cur.execute("SELECT username, public_key, preshared_key, ip_address, enabled FROM wg_peers ORDER BY INET_ATON(ip_address)")
        peers = cur.fetchall()

    lines = [
        "[Interface]",
        f"Address = {subnet}.1/24",
        f"ListenPort = {port}",
        f"PrivateKey = {priv}",
        f"PostUp = iptables -t nat -A POSTROUTING -s {subnet}.0/24 -o {iface} -j MASQUERADE; iptables -A FORWARD -o wg0 -j ACCEPT",
        f"PostDown = iptables -t nat -D POSTROUTING -s {subnet}.0/24 -o {iface} -j MASQUERADE; iptables -D FORWARD -o wg0 -j ACCEPT",
        ""
    ]
    for p in peers:
        if not p["enabled"]:
            continue
        lines.extend([
            f"# User: {p['username']}",
            "[Peer]",
            f"PublicKey = {p['public_key']}",
            f"PresharedKey = {p['preshared_key']}",
            f"AllowedIPs = {p['ip_address']}/32",
            ""
        ])

    wg_fd = os.open(WG_CONF, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(wg_fd, "w") as f:
        f.write("\n".join(lines))
    os.chmod(WG_CONF, 0o600)

    is_active = run(["systemctl", "is-active", "wg-quick@wg0"]).stdout.strip() == "active"
    if is_active:
        stripped = run(["wg-quick", "strip", WG_CONF])
        if stripped.returncode == 0 and stripped.stdout.strip():
            with tempfile.NamedTemporaryFile("w", delete=False) as tf:
                tf.write(stripped.stdout)
                tf_path = tf.name
            try:
                res = run(["wg", "syncconf", "wg0", tf_path])
                if res.returncode != 0:
                    run(["systemctl", "restart", "wg-quick@wg0"])
            finally:
                if os.path.exists(tf_path):
                    os.unlink(tf_path)
        else:
            run(["systemctl", "restart", "wg-quick@wg0"])
    else:
        run(["systemctl", "enable", "--now", "wg-quick@wg0"])
    sync_wg_internet_firewall(conn)

def sync_wg_internet_firewall(conn):
    egress = get_default_egress_iface()
    ifaces_to_clean = list(dict.fromkeys([egress, "eth0"]))
    with conn.cursor() as cur:
        cur.execute("SELECT ip_address, enabled, internet_access FROM wg_peers")
        peers = cur.fetchall()
    while run(["iptables", "-D", "FORWARD", "-i", "wg0", "-j", "ACCEPT"]).returncode == 0:
        pass
    for out_if in ifaces_to_clean:
        for cmd in (
            ["iptables", "-D", "FORWARD", "-i", "wg0", "-o", out_if, "-j", "ACCEPT"],
            ["iptables", "-D", "FORWARD", "-i", out_if, "-o", "wg0", "-m", "state", "--state", "RELATED,ESTABLISHED", "-j", "ACCEPT"],
            ["iptables", "-D", "FORWARD", "-i", "wg0", "-o", out_if, "-j", "DROP"],
        ):
            while run(cmd).returncode == 0:
                pass
        for p in peers:
            ip = p["ip_address"]
            for spec in (
                ["-s", f"{ip}/32", "-i", "wg0", "-o", out_if, "-j", "ACCEPT"],
                ["-d", f"{ip}/32", "-i", out_if, "-o", "wg0", "-m", "state", "--state", "RELATED,ESTABLISHED", "-j", "ACCEPT"],
            ):
                while run(["iptables", "-D", "FORWARD"] + spec).returncode == 0:
                    pass
    run(["iptables", "-I", "FORWARD", "1", "-i", "wg0", "-o", egress, "-j", "DROP"])
    for p in peers:
        if bool(p.get("enabled")) and bool(p.get("internet_access")):
            ip = p["ip_address"]
            run(["iptables", "-I", "FORWARD", "1", "-s", f"{ip}/32", "-i", "wg0", "-o", egress, "-j", "ACCEPT"])
            run(["iptables", "-I", "FORWARD", "1", "-d", f"{ip}/32", "-i", egress, "-o", "wg0", "-m", "state", "--state", "RELATED,ESTABLISHED", "-j", "ACCEPT"])

def get_wg_live_stats():
    stats = {}
    res = run(["wg", "show", "wg0", "dump"])
    if res.returncode != 0:
        return stats
    lines = res.stdout.splitlines()
    for line in lines[1:]:
        parts = line.split("\t")
        if len(parts) >= 8:
            pub = parts[0]
            endpoint = parts[2] if parts[2] != "(none)" else ""
            hs = int(parts[4]) if parts[4].isdigit() else 0
            rx = int(parts[5]) if parts[5].isdigit() else 0
            tx = int(parts[6]) if parts[6].isdigit() else 0
            stats[pub] = {"endpoint": endpoint, "handshake": hs, "rx": rx, "tx": tx}
    return stats

def api_wg_user_config(conn, username):
    u = re.sub(r"[^a-zA-Z0-9._-]", "", username or "")
    if not u:
        raise RuntimeError("Invalid username.")
    with conn.cursor() as cur:
        cur.execute("SELECT username FROM smb_users WHERE username=%s", (u,))
        if not cur.fetchone():
            raise RuntimeError("Unknown Samba user.")
    if ensure_wg_peer(conn, u):
        sync_wg_config(conn)
    _, srv_pub = ensure_wg_server_keys()
    st = get_settings(conn)
    endpoint = st.get("wg_endpoint", DEFAULT_WG_ENDPOINT).strip()
    port = st.get("wg_port", DEFAULT_WG_PORT).strip()
    subnet = st.get("wg_subnet", DEFAULT_WG_SUBNET).strip()
    dns = st.get("wg_dns", "1.1.1.1").strip()

    with conn.cursor() as cur:
        cur.execute("SELECT * FROM wg_peers WHERE username=%s", (u,))
        peer = cur.fetchone()
    if not peer:
        raise RuntimeError("WireGuard peer not initialized (is wireguard-tools installed?).")

    internet_enabled = bool(peer.get("internet_access"))
    global_allowed = st.get("wg_allowed_ips", f"{subnet}.0/24").strip()
    if internet_enabled:
        allowed_ips = "0.0.0.0/0"
    else:
        allowed_ips = f"{subnet}.0/24" if global_allowed == "0.0.0.0/0" else (global_allowed or f"{subnet}.0/24")

    dns_line = f"DNS = {dns}\n" if dns and "0.0.0.0/0" in allowed_ips else ""
    conf_text = (
        f"[Interface]\n"
        f"PrivateKey = {peer['private_key']}\n"
        f"Address = {peer['ip_address']}/24\n"
        f"{dns_line}"
        f"\n"
        f"[Peer]\n"
        f"PublicKey = {srv_pub}\n"
        f"PresharedKey = {peer['preshared_key']}\n"
        f"Endpoint = {endpoint if str(endpoint).endswith(f':{port}') else f'{endpoint}:{port}'}\n"
        f"AllowedIPs = {allowed_ips}\n"
        f"PersistentKeepalive = 25\n"
    )

    qr_svg = ""
    qr_res = run(["qrencode", "-t", "SVG", "-m", "2", "--inline"], input_text=conf_text)
    if qr_res.returncode == 0:
        qr_svg = qr_res.stdout

    return {
        "username": u,
        "enabled": bool(peer["enabled"]),
        "ip": peer["ip_address"],
        "server_ip": f"{subnet}.1",
        "endpoint": endpoint,
        "port": port,
        "allowed_ips": allowed_ips,
        "config_text": conf_text,
        "qr_svg": qr_svg
    }

def ensure_schema(conn, force=False):
    global _SCHEMA_READY
    if _SCHEMA_READY and not force:
        return
    with conn.cursor() as cur:
        cur.execute("""
            CREATE TABLE IF NOT EXISTS smb_users (
                username VARCHAR(64) PRIMARY KEY,
                linux_uid INT NULL,
                quota_gb INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS smb_groups (
                group_name VARCHAR(64) PRIMARY KEY,
                linux_gid INT NULL,
                quota_gb INT NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS smb_group_members (
                group_name VARCHAR(64) NOT NULL,
                username VARCHAR(64) NOT NULL,
                PRIMARY KEY (group_name, username)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS settings (
                k VARCHAR(64) PRIMARY KEY,
                v TEXT NOT NULL
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS backups (
                id INT AUTO_INCREMENT PRIMARY KEY,
                stamp VARCHAR(32) UNIQUE NOT NULL,
                name VARCHAR(128) NOT NULL,
                backup_type ENUM('auto','manual') NOT NULL DEFAULT 'manual',
                payload_json LONGTEXT NOT NULL,
                archive_blob LONGBLOB NOT NULL,
                conf_bytes INT NOT NULL DEFAULT 0,
                snap_base VARCHAR(255) NOT NULL DEFAULT '',
                snap_dir VARCHAR(128) NOT NULL DEFAULT '',
                data_size VARCHAR(32) NOT NULL DEFAULT '0',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        """)
        cur.execute("SHOW COLUMNS FROM backups LIKE 'snap_base'")
        if not cur.fetchone():
            cur.execute("ALTER TABLE backups ADD COLUMN snap_base VARCHAR(255) NOT NULL DEFAULT '' AFTER conf_bytes")
        for col_name, col_ddl in (
            ("note", "VARCHAR(255) NOT NULL DEFAULT ''"),
            ("locked", "TINYINT(1) NOT NULL DEFAULT 0"),
            ("duration_sec", "FLOAT NOT NULL DEFAULT 0"),
            ("sha256", "VARCHAR(64) NOT NULL DEFAULT ''"),
            ("last_verified_at", "DATETIME NULL DEFAULT NULL"),
            ("last_verify_ok", "TINYINT(1) NULL DEFAULT NULL"),
        ):
            cur.execute("SHOW COLUMNS FROM backups LIKE %s", (col_name,))
            if not cur.fetchone():
                cur.execute(f"ALTER TABLE backups ADD COLUMN {col_name} {col_ddl}")

        cur.execute("""
            CREATE TABLE IF NOT EXISTS audit_logs (
                id INT AUTO_INCREMENT PRIMARY KEY,
                action VARCHAR(64) NOT NULL,
                target VARCHAR(128) NOT NULL,
                details TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS wg_peers (
                username VARCHAR(64) PRIMARY KEY,
                private_key VARCHAR(128) NOT NULL,
                public_key VARCHAR(128) NOT NULL,
                preshared_key VARCHAR(128) NOT NULL,
                ip_address VARCHAR(32) UNIQUE NOT NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 1,
                internet_access TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        """)
        cur.execute("SHOW COLUMNS FROM wg_peers LIKE 'internet_access'")
        if not cur.fetchone():
            cur.execute("ALTER TABLE wg_peers ADD COLUMN internet_access TINYINT(1) NOT NULL DEFAULT 0 AFTER enabled")
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_accounts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                label VARCHAR(120) NOT NULL,
                email_address VARCHAR(255) NOT NULL,
                imap_host VARCHAR(255) NOT NULL,
                imap_port INT NOT NULL DEFAULT 993,
                imap_security VARCHAR(16) NOT NULL DEFAULT 'ssl',
                smtp_host VARCHAR(255) NOT NULL,
                smtp_port INT NOT NULL DEFAULT 465,
                smtp_security VARCHAR(16) NOT NULL DEFAULT 'ssl',
                login_user VARCHAR(255) NOT NULL,
                password_enc TEXT NOT NULL,
                signature TEXT,
                allow_self_signed TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_mail_user (username)
            ) ENGINE=InnoDB
        """)
        for col, ddl in (
            ("display_name", "ALTER TABLE mail_accounts ADD COLUMN display_name VARCHAR(120) NOT NULL DEFAULT '' AFTER label"),
            ("aliases", "ALTER TABLE mail_accounts ADD COLUMN aliases TEXT AFTER email_address"),
            ("color", "ALTER TABLE mail_accounts ADD COLUMN color VARCHAR(16) NOT NULL DEFAULT '#38bdf8' AFTER label"),
            ("signature_html", "ALTER TABLE mail_accounts ADD COLUMN signature_html MEDIUMTEXT AFTER signature"),
            ("alias_signatures", "ALTER TABLE mail_accounts ADD COLUMN alias_signatures TEXT AFTER signature_html"),
            ("cache_enabled", "ALTER TABLE mail_accounts ADD COLUMN cache_enabled TINYINT(1) NOT NULL DEFAULT 1 AFTER allow_self_signed"),
            ("sync_days", "ALTER TABLE mail_accounts ADD COLUMN sync_days INT NOT NULL DEFAULT 90 AFTER cache_enabled"),
            ("sync_interval_min", "ALTER TABLE mail_accounts ADD COLUMN sync_interval_min INT NOT NULL DEFAULT 5 AFTER sync_days"),
            ("cache_att_max_mb", "ALTER TABLE mail_accounts ADD COLUMN cache_att_max_mb INT NOT NULL DEFAULT 10 AFTER sync_interval_min"),
            ("last_sync_at", "ALTER TABLE mail_accounts ADD COLUMN last_sync_at DATETIME NULL AFTER cache_att_max_mb"),
            ("last_sync_status", "ALTER TABLE mail_accounts ADD COLUMN last_sync_status VARCHAR(24) NOT NULL DEFAULT 'idle' AFTER last_sync_at"),
            ("last_sync_error", "ALTER TABLE mail_accounts ADD COLUMN last_sync_error TEXT AFTER last_sync_status"),
            ("quota_json", "ALTER TABLE mail_accounts ADD COLUMN quota_json TEXT AFTER last_sync_error"),
            ("delimiter", "ALTER TABLE mail_accounts ADD COLUMN delimiter VARCHAR(8) NOT NULL DEFAULT '/' AFTER quota_json"),
        ):
            cur.execute(f"SHOW COLUMNS FROM mail_accounts LIKE '{col}'")
            if not cur.fetchone():
                cur.execute(ddl)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_templates (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                name VARCHAR(120) NOT NULL,
                subject VARCHAR(255) NOT NULL DEFAULT '',
                body_html MEDIUMTEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_mt_user (username)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_tags (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                name VARCHAR(64) NOT NULL,
                color VARCHAR(16) NOT NULL DEFAULT '#38bdf8',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uniq_mtag_user_name (username, name),
                INDEX idx_mtag_user (username)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_msg_tags (
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                folder VARCHAR(255) NOT NULL,
                uid VARCHAR(64) NOT NULL,
                tag_id INT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (username, account_id, folder(120), uid, tag_id),
                INDEX idx_mmt_tag (username, tag_id)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_rules (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL DEFAULT 0,
                name VARCHAR(120) NOT NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 1,
                priority INT NOT NULL DEFAULT 10,
                match_field VARCHAR(32) NOT NULL DEFAULT 'from',
                match_op VARCHAR(32) NOT NULL DEFAULT 'contains',
                match_value VARCHAR(255) NOT NULL DEFAULT '',
                action_type VARCHAR(32) NOT NULL DEFAULT 'move',
                action_value VARCHAR(255) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_mr_user (username, enabled, priority)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_scheduled (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                send_at DATETIME NOT NULL,
                payload_json MEDIUMTEXT NOT NULL,
                attachments_json TEXT,
                status VARCHAR(16) NOT NULL DEFAULT 'pending',
                last_error TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                sent_at DATETIME NULL,
                INDEX idx_ms_due (status, send_at),
                INDEX idx_ms_user (username, status)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_snoozes (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                folder VARCHAR(255) NOT NULL,
                uid VARCHAR(64) NOT NULL,
                subject VARCHAR(255) NOT NULL DEFAULT '',
                sender VARCHAR(255) NOT NULL DEFAULT '',
                remind_at DATETIME NOT NULL,
                status VARCHAR(16) NOT NULL DEFAULT 'pending',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_msn_due (status, remind_at),
                INDEX idx_msn_user (username, status)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_contacts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                uid VARCHAR(128) NOT NULL DEFAULT '',
                name VARCHAR(120) NOT NULL,
                first_name VARCHAR(80) NOT NULL DEFAULT '',
                last_name VARCHAR(80) NOT NULL DEFAULT '',
                nickname VARCHAR(80) NOT NULL DEFAULT '',
                job_title VARCHAR(120) NOT NULL DEFAULT '',
                email VARCHAR(255) NOT NULL DEFAULT '',
                emails_json TEXT,
                phone VARCHAR(64) NOT NULL DEFAULT '',
                phones_json TEXT,
                company VARCHAR(120) NOT NULL DEFAULT '',
                category VARCHAR(255) NOT NULL DEFAULT '',
                birthday VARCHAR(16) NOT NULL DEFAULT '',
                address_street VARCHAR(200) NOT NULL DEFAULT '',
                address_zip VARCHAR(32) NOT NULL DEFAULT '',
                address_city VARCHAR(100) NOT NULL DEFAULT '',
                address_country VARCHAR(100) NOT NULL DEFAULT '',
                website VARCHAR(255) NOT NULL DEFAULT '',
                socials_json TEXT,
                photo_data MEDIUMTEXT,
                avatar_color VARCHAR(16) NOT NULL DEFAULT '#38bdf8',
                favorite TINYINT(1) NOT NULL DEFAULT 0,
                is_shared TINYINT(1) NOT NULL DEFAULT 0,
                carddav_account_id INT NOT NULL DEFAULT 0,
                carddav_href VARCHAR(512) NOT NULL DEFAULT '',
                carddav_etag VARCHAR(128) NOT NULL DEFAULT '',
                notes TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_mc_user (username),
                INDEX idx_mc_uid (username, uid),
                INDEX idx_mc_shared (is_shared)
            ) ENGINE=InnoDB
        """)
        for col, ddl in (
            ("uid", "ALTER TABLE mail_contacts ADD COLUMN uid VARCHAR(128) NOT NULL DEFAULT '' AFTER username"),
            ("first_name", "ALTER TABLE mail_contacts ADD COLUMN first_name VARCHAR(80) NOT NULL DEFAULT '' AFTER name"),
            ("last_name", "ALTER TABLE mail_contacts ADD COLUMN last_name VARCHAR(80) NOT NULL DEFAULT '' AFTER first_name"),
            ("nickname", "ALTER TABLE mail_contacts ADD COLUMN nickname VARCHAR(80) NOT NULL DEFAULT '' AFTER last_name"),
            ("job_title", "ALTER TABLE mail_contacts ADD COLUMN job_title VARCHAR(120) NOT NULL DEFAULT '' AFTER nickname"),
            ("emails_json", "ALTER TABLE mail_contacts ADD COLUMN emails_json TEXT AFTER email"),
            ("phone", "ALTER TABLE mail_contacts ADD COLUMN phone VARCHAR(64) NOT NULL DEFAULT '' AFTER email"),
            ("phones_json", "ALTER TABLE mail_contacts ADD COLUMN phones_json TEXT AFTER phone"),
            ("company", "ALTER TABLE mail_contacts ADD COLUMN company VARCHAR(120) NOT NULL DEFAULT '' AFTER phone"),
            ("category", "ALTER TABLE mail_contacts ADD COLUMN category VARCHAR(255) NOT NULL DEFAULT '' AFTER company"),
            ("birthday", "ALTER TABLE mail_contacts ADD COLUMN birthday VARCHAR(16) NOT NULL DEFAULT '' AFTER category"),
            ("address_street", "ALTER TABLE mail_contacts ADD COLUMN address_street VARCHAR(200) NOT NULL DEFAULT '' AFTER birthday"),
            ("address_zip", "ALTER TABLE mail_contacts ADD COLUMN address_zip VARCHAR(32) NOT NULL DEFAULT '' AFTER address_street"),
            ("address_city", "ALTER TABLE mail_contacts ADD COLUMN address_city VARCHAR(100) NOT NULL DEFAULT '' AFTER address_zip"),
            ("address_country", "ALTER TABLE mail_contacts ADD COLUMN address_country VARCHAR(100) NOT NULL DEFAULT '' AFTER address_city"),
            ("website", "ALTER TABLE mail_contacts ADD COLUMN website VARCHAR(255) NOT NULL DEFAULT '' AFTER address_country"),
            ("socials_json", "ALTER TABLE mail_contacts ADD COLUMN socials_json TEXT AFTER website"),
            ("photo_data", "ALTER TABLE mail_contacts ADD COLUMN photo_data MEDIUMTEXT AFTER socials_json"),
            ("avatar_color", "ALTER TABLE mail_contacts ADD COLUMN avatar_color VARCHAR(16) NOT NULL DEFAULT '#38bdf8' AFTER photo_data"),
            ("favorite", "ALTER TABLE mail_contacts ADD COLUMN favorite TINYINT(1) NOT NULL DEFAULT 0 AFTER avatar_color"),
            ("is_shared", "ALTER TABLE mail_contacts ADD COLUMN is_shared TINYINT(1) NOT NULL DEFAULT 0 AFTER favorite"),
            ("carddav_account_id", "ALTER TABLE mail_contacts ADD COLUMN carddav_account_id INT NOT NULL DEFAULT 0 AFTER is_shared"),
            ("carddav_href", "ALTER TABLE mail_contacts ADD COLUMN carddav_href VARCHAR(512) NOT NULL DEFAULT '' AFTER carddav_account_id"),
            ("carddav_etag", "ALTER TABLE mail_contacts ADD COLUMN carddav_etag VARCHAR(128) NOT NULL DEFAULT '' AFTER carddav_href"),
            ("updated_at", "ALTER TABLE mail_contacts ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"),
        ):
            cur.execute(f"SHOW COLUMNS FROM mail_contacts LIKE '{col}'")
            if not cur.fetchone():
                cur.execute(ddl)
        # Allow phone-only & multi-source contacts by dropping legacy UNIQUE(username, email) if present
        cur.execute("SHOW INDEX FROM mail_contacts WHERE Key_name = 'uniq_user_email'")
        if cur.fetchone():
            cur.execute("ALTER TABLE mail_contacts DROP INDEX uniq_user_email")
        try:
            cur.execute("ALTER TABLE mail_contacts MODIFY COLUMN category VARCHAR(255) NOT NULL DEFAULT ''")
            cur.execute("ALTER TABLE mail_contacts MODIFY COLUMN notes TEXT")
            cur.execute("ALTER TABLE mail_contacts MODIFY COLUMN email VARCHAR(255) NOT NULL DEFAULT ''")
        except Exception:
            pass
        cur.execute("UPDATE mail_contacts SET uid = CONCAT('isrbox-', id, '@local') WHERE uid = ''")
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_carddav_accounts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                label VARCHAR(120) NOT NULL,
                color VARCHAR(16) NOT NULL DEFAULT '#38bdf8',
                server_url VARCHAR(512) NOT NULL,
                addressbook_url VARCHAR(512) NOT NULL DEFAULT '',
                login_user VARCHAR(255) NOT NULL DEFAULT '',
                password_enc TEXT NOT NULL,
                sync_mode VARCHAR(16) NOT NULL DEFAULT 'both',
                allow_self_signed TINYINT(1) NOT NULL DEFAULT 0,
                last_sync_at DATETIME NULL,
                last_status VARCHAR(32) NOT NULL DEFAULT '',
                last_error TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_cdav_user (username)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_events (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                uid VARCHAR(128) NOT NULL DEFAULT '',
                title VARCHAR(200) NOT NULL,
                start_dt VARCHAR(32) NOT NULL,
                end_dt VARCHAR(32) NOT NULL,
                all_day TINYINT(1) NOT NULL DEFAULT 0,
                location VARCHAR(255) NOT NULL DEFAULT '',
                category VARCHAR(32) NOT NULL DEFAULT 'blue',
                rrule VARCHAR(255) NOT NULL DEFAULT '',
                reminder_min INT NOT NULL DEFAULT 0,
                meeting_url VARCHAR(512) NOT NULL DEFAULT '',
                attendees_json TEXT,
                status VARCHAR(24) NOT NULL DEFAULT 'confirmed',
                busy VARCHAR(16) NOT NULL DEFAULT 'busy',
                is_shared TINYINT(1) NOT NULL DEFAULT 0,
                caldav_account_id INT NOT NULL DEFAULT 0,
                caldav_href VARCHAR(512) NOT NULL DEFAULT '',
                caldav_etag VARCHAR(128) NOT NULL DEFAULT '',
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_me_user_start (username, start_dt),
                INDEX idx_me_uid (username, uid),
                INDEX idx_me_shared (is_shared)
            ) ENGINE=InnoDB
        """)
        for col, ddl in (
            ("uid", "ALTER TABLE mail_events ADD COLUMN uid VARCHAR(128) NOT NULL DEFAULT '' AFTER username"),
            ("rrule", "ALTER TABLE mail_events ADD COLUMN rrule VARCHAR(255) NOT NULL DEFAULT '' AFTER category"),
            ("reminder_min", "ALTER TABLE mail_events ADD COLUMN reminder_min INT NOT NULL DEFAULT 0 AFTER rrule"),
            ("meeting_url", "ALTER TABLE mail_events ADD COLUMN meeting_url VARCHAR(512) NOT NULL DEFAULT '' AFTER reminder_min"),
            ("attendees_json", "ALTER TABLE mail_events ADD COLUMN attendees_json TEXT AFTER meeting_url"),
            ("status", "ALTER TABLE mail_events ADD COLUMN status VARCHAR(24) NOT NULL DEFAULT 'confirmed' AFTER attendees_json"),
            ("busy", "ALTER TABLE mail_events ADD COLUMN busy VARCHAR(16) NOT NULL DEFAULT 'busy' AFTER status"),
            ("is_shared", "ALTER TABLE mail_events ADD COLUMN is_shared TINYINT(1) NOT NULL DEFAULT 0 AFTER busy"),
            ("caldav_account_id", "ALTER TABLE mail_events ADD COLUMN caldav_account_id INT NOT NULL DEFAULT 0 AFTER is_shared"),
            ("caldav_href", "ALTER TABLE mail_events ADD COLUMN caldav_href VARCHAR(512) NOT NULL DEFAULT '' AFTER caldav_account_id"),
            ("caldav_etag", "ALTER TABLE mail_events ADD COLUMN caldav_etag VARCHAR(128) NOT NULL DEFAULT '' AFTER caldav_href"),
            ("updated_at", "ALTER TABLE mail_events ADD COLUMN updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP"),
        ):
            cur.execute(f"SHOW COLUMNS FROM mail_events LIKE '{col}'")
            if not cur.fetchone():
                cur.execute(ddl)
        cur.execute("UPDATE mail_events SET uid = CONCAT('isrbox-ev-', id, '@local') WHERE uid = ''")
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_tasks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                title VARCHAR(220) NOT NULL,
                due_date VARCHAR(16) NOT NULL DEFAULT '',
                priority VARCHAR(16) NOT NULL DEFAULT 'normal',
                category VARCHAR(32) NOT NULL DEFAULT 'blue',
                completed TINYINT(1) NOT NULL DEFAULT 0,
                notes TEXT,
                is_shared TINYINT(1) NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_mt_user (username, completed, due_date)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_caldav_accounts (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                label VARCHAR(120) NOT NULL,
                color VARCHAR(16) NOT NULL DEFAULT '#38bdf8',
                kind VARCHAR(16) NOT NULL DEFAULT 'caldav',
                server_url VARCHAR(512) NOT NULL,
                calendar_url VARCHAR(512) NOT NULL DEFAULT '',
                login_user VARCHAR(255) NOT NULL DEFAULT '',
                password_enc TEXT NOT NULL,
                sync_mode VARCHAR(16) NOT NULL DEFAULT 'both',
                allow_self_signed TINYINT(1) NOT NULL DEFAULT 0,
                last_sync_at DATETIME NULL,
                last_status VARCHAR(32) NOT NULL DEFAULT '',
                last_error TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_caldav_user (username)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_cache_folders (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                folder VARCHAR(255) NOT NULL,
                display_name VARCHAR(255) NOT NULL DEFAULT '',
                role VARCHAR(24) NOT NULL DEFAULT 'custom',
                flags_str VARCHAR(255) NOT NULL DEFAULT '',
                uidvalidity BIGINT NOT NULL DEFAULT 0,
                uidnext BIGINT NOT NULL DEFAULT 0,
                total_count INT NOT NULL DEFAULT 0,
                unseen_count INT NOT NULL DEFAULT 0,
                last_sync_at DATETIME NULL,
                UNIQUE KEY uniq_mcf (username, account_id, folder(180)),
                INDEX idx_mcf_acc (username, account_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_cache_messages (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                folder VARCHAR(255) NOT NULL,
                uid BIGINT NOT NULL,
                uidvalidity BIGINT NOT NULL DEFAULT 0,
                subject VARCHAR(500) NOT NULL DEFAULT '',
                sender VARCHAR(500) NOT NULL DEFAULT '',
                to_addr VARCHAR(500) NOT NULL DEFAULT '',
                cc_addr TEXT,
                reply_to VARCHAR(500) NOT NULL DEFAULT '',
                message_id VARCHAR(255) NOT NULL DEFAULT '',
                in_reply_to VARCHAR(255) NOT NULL DEFAULT '',
                references_hdr TEXT,
                thread_key VARCHAR(255) NOT NULL DEFAULT '',
                date_iso VARCHAR(40) NOT NULL DEFAULT '',
                date_ts DATETIME NULL,
                size_bytes INT NOT NULL DEFAULT 0,
                seen TINYINT(1) NOT NULL DEFAULT 0,
                starred TINYINT(1) NOT NULL DEFAULT 0,
                answered TINYINT(1) NOT NULL DEFAULT 0,
                has_attachments TINYINT(1) NOT NULL DEFAULT 0,
                body_fetched TINYINT(1) NOT NULL DEFAULT 0,
                body_html MEDIUMTEXT,
                body_text MEDIUMTEXT,
                attachments_json MEDIUMTEXT,
                ics_json MEDIUMTEXT,
                auth_security_json TEXT,
                unsubscribe_json TEXT,
                synced_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                UNIQUE KEY uniq_mcm (username, account_id, folder(150), uid),
                INDEX idx_mcm_list (username, account_id, folder(150), date_ts, uid),
                INDEX idx_mcm_date (username, date_ts),
                INDEX idx_mcm_seen (username, account_id, folder(150), seen),
                FULLTEXT KEY ft_mcm_search (subject, sender, to_addr, body_text)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_cache_attachments (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                folder VARCHAR(255) NOT NULL,
                uid BIGINT NOT NULL,
                part_id INT NOT NULL,
                filename VARCHAR(255) NOT NULL DEFAULT '',
                content_type VARCHAR(128) NOT NULL DEFAULT 'application/octet-stream',
                size_bytes INT NOT NULL DEFAULT 0,
                storage_path VARCHAR(512) NOT NULL,
                sha256 VARCHAR(64) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uniq_mca (username, account_id, folder(150), uid, part_id),
                INDEX idx_mca_acc (username, account_id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS mail_offline_queue (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                account_id INT NOT NULL,
                action_type VARCHAR(32) NOT NULL,
                folder VARCHAR(255) NOT NULL DEFAULT '',
                uids_csv TEXT,
                target_folder VARCHAR(255) NOT NULL DEFAULT '',
                payload_json MEDIUMTEXT,
                attachments_json TEXT,
                status VARCHAR(16) NOT NULL DEFAULT 'pending',
                retries INT NOT NULL DEFAULT 0,
                last_error TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                processed_at DATETIME NULL,
                INDEX idx_moq_status (status, created_at),
                INDEX idx_moq_user (username, status)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_2fa (
                username VARCHAR(64) PRIMARY KEY,
                secret VARCHAR(128) NOT NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 0,
                recovery_hashes TEXT,
                last_step BIGINT NOT NULL DEFAULT 0,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS webdav_app_passwords (
                id INT AUTO_INCREMENT PRIMARY KEY,
                username VARCHAR(64) NOT NULL,
                label VARCHAR(80) NOT NULL,
                token_hash VARCHAR(255) NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                last_used_at TIMESTAMP NULL DEFAULT NULL,
                INDEX idx_wdap_user (username)
            ) ENGINE=InnoDB
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS user_preferences (
                username VARCHAR(64) PRIMARY KEY,
                prefs_json MEDIUMTEXT NOT NULL,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        defaults = {
            "retention_count": "10",
            "sched_days": "*",
            "sched_time": "02:30",
            "data_dir": DEFAULT_DATA_DIR,
            "backup_dir": DEFAULT_BACKUP_DIR,
            "admin_users": DEFAULT_ADMIN_USER,
            "default_lang": DEFAULT_UI_LANG,
            "wg_endpoint": DEFAULT_WG_ENDPOINT,
            "wg_port": DEFAULT_WG_PORT,
            "wg_subnet": DEFAULT_WG_SUBNET,
            "wg_allowed_ips": f"{DEFAULT_WG_SUBNET}.0/24",
            "wg_dns": "1.1.1.1"
        }
        for k, v in defaults.items():
            cur.execute("INSERT IGNORE INTO settings (k, v) VALUES (%s, %s)", (k, v))
    _SCHEMA_READY = True

def init_db(conn):
    ensure_schema(conn, force=True)
    ensure_wg_server_keys()
    sync_system_to_db(conn)
    sync_wg_config(conn)

def cleanup_stale_tmp_files(max_age_sec=86400):
    now = datetime.datetime.now().timestamp()
    for base in (UPLOAD_TMP_DIR, "/tmp/samba-manager-uploads"):
        if not os.path.isdir(base):
            continue
        try:
            for name in os.listdir(base):
                if not name.startswith(("dl_", "up_", "cb_", "imp_", "bkp_", "mail_")):
                    continue
                fp = os.path.join(base, name)
                try:
                    if now - os.path.getmtime(fp) > max_age_sec:
                        if os.path.isdir(fp) and not os.path.islink(fp):
                            shutil.rmtree(fp, ignore_errors=True)
                        else:
                            os.unlink(fp)
                except OSError:
                    pass
        except OSError:
            pass

def sync_system_to_db(conn):
    data_dir = get_data_dir(conn)
    mp = get_mount_pt(data_dir)
    run(["quotaon", "-ug", mp])
    u_used = {}
    u_quotas = {}
    for line in run(["repquota", "-u", "-O", "csv", mp]).stdout.splitlines()[1:]:
        p = [x.strip('"') for x in line.split(",")]
        if len(p) >= 6 and p[0]:
            used_kb, hard_kb = int(p[3]), int(p[5])
            u_used[p[0]] = {"used_kb": used_kb, "hard_kb": hard_kb}
            u_quotas[p[0]] = int(round(hard_kb / 1048576))
    g_used = {}
    g_quotas = {}
    for line in run(["repquota", "-g", "-O", "csv", mp]).stdout.splitlines()[1:]:
        p = [x.strip('"') for x in line.split(",")]
        if len(p) >= 6 and p[0]:
            used_kb, hard_kb = int(p[3]), int(p[5])
            g_used[p[0]] = {"used_kb": used_kb, "hard_kb": hard_kb}
            g_quotas[p[0]] = int(round(hard_kb / 1048576))

    wg_changed = False
    with conn.cursor() as cur:
        sys_users = set()
        for line in run(["pdbedit", "-L"]).stdout.splitlines():
            if ":" in line:
                u = line.split(":")[0]
                sys_users.add(u)
                try:
                    uid = pwd.getpwnam(u).pw_uid
                except KeyError:
                    uid = None
                q_gb = u_quotas.get(u, 0)
                cur.execute("""
                    INSERT INTO smb_users (username, linux_uid, quota_gb) VALUES (%s, %s, %s)
                    ON DUPLICATE KEY UPDATE linux_uid=VALUES(linux_uid), quota_gb=VALUES(quota_gb)
                """, (u, uid, q_gb))
                if ensure_wg_peer(conn, u):
                    wg_changed = True
        if sys_users:
            cur.execute("DELETE FROM smb_users WHERE username NOT IN %s", (tuple(sys_users),))
            cur.execute("DELETE FROM wg_peers WHERE username NOT IN %s", (tuple(sys_users),))
            if cur.rowcount > 0:
                wg_changed = True
        else:
            cur.execute("DELETE FROM smb_users")
            cur.execute("DELETE FROM wg_peers")

        sys_groups = set()
        cur.execute("DELETE FROM smb_group_members")
        with open("/etc/group") as fg:
            for line in fg:
                if line.startswith(GROUP_PREFIX):
                    parts = line.strip().split(":")
                    sys_g = parts[0]
                    short_g = sys_g[len(GROUP_PREFIX):]
                    sys_groups.add(short_g)
                    gid = int(parts[2])
                    q_gb = g_quotas.get(sys_g, 0)
                    cur.execute("""
                        INSERT INTO smb_groups (group_name, linux_gid, quota_gb) VALUES (%s, %s, %s)
                        ON DUPLICATE KEY UPDATE linux_gid=VALUES(linux_gid), quota_gb=VALUES(quota_gb)
                    """, (short_g, gid, q_gb))
                    for m in [x for x in parts[3].split(",") if x]:
                        cur.execute("INSERT IGNORE INTO smb_group_members (group_name, username) VALUES (%s, %s)", (short_g, m))
        if sys_groups:
            cur.execute("DELETE FROM smb_groups WHERE group_name NOT IN %s", (tuple(sys_groups),))
        else:
            cur.execute("DELETE FROM smb_groups")

    if wg_changed:
        sync_wg_config(conn)
    return u_used, g_used

def ensure_quotas_on_mount(mp):
    try:
        with open("/etc/fstab") as f:
            lines = f.readlines()
        changed = False
        new_lines = []
        for line in lines:
            stripped = line.strip()
            if stripped and not stripped.startswith("#"):
                parts = stripped.split()
                if len(parts) >= 4 and parts[1] == mp:
                    opts = parts[3].split(",")
                    if "usrquota" not in opts:
                        opts.append("usrquota")
                        changed = True
                    if "grpquota" not in opts:
                        opts.append("grpquota")
                        changed = True
                    if changed:
                        parts[3] = ",".join(opts)
                        line = "\t".join(parts) + "\n"
            new_lines.append(line)
        if changed:
            shutil.copy2("/etc/fstab", f"/etc/fstab.bak.{datetime.datetime.now().strftime('%F_%H%M%S')}")
            with open("/etc/fstab", "w") as f:
                f.writelines(new_lines)
            run(["systemctl", "daemon-reload"])
            run(["mount", "-o", "remount", mp])
    except Exception:
        pass
    run(["quotacheck", "-cugm", mp])
    run(["quotaon", "-ug", mp])

def set_user_quota(username, quota_gb, data_dir=None):
    mp = get_mount_pt(data_dir)
    run(["quotaon", "-ug", mp])
    if quota_gb <= 0:
        run(["setquota", "-u", username, "0", "0", "0", "0", mp])
    else:
        hard_kb = quota_gb * 1024 * 1024
        soft_kb = int(hard_kb * 95 / 100)
        run(["setquota", "-u", username, str(soft_kb), str(hard_kb), "0", "0", mp])

def set_group_quota(group_name, quota_gb, data_dir=None):
    mp = get_mount_pt(data_dir)
    sys_g = GROUP_PREFIX + group_name
    run(["quotaon", "-ug", mp])
    if quota_gb <= 0:
        run(["setquota", "-g", sys_g, "0", "0", "0", "0", mp])
    else:
        hard_kb = quota_gb * 1024 * 1024
        soft_kb = int(hard_kb * 95 / 100)
        run(["setquota", "-g", sys_g, str(soft_kb), str(hard_kb), "0", "0", mp])

def apply_systemd_timers(conn):
    st = get_settings(conn)
    s_days = st.get("sched_days", "*")
    s_time = st.get("sched_time", "02:30")
    if not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", s_time):
        s_time = "02:30"
    cal = f"*-*-* {s_time}:00" if s_days in ("*", "") else f"{s_days} *-*-* {s_time}:00"

    with open("/etc/systemd/system/samba-auto-backup.service", "w") as f:
        f.write(f"[Unit]\nDescription=Scheduled Samba & Data backup\n[Service]\nType=oneshot\nExecStart={BIN_DIR}/samba-manager --cron-backup\n")
    with open("/etc/systemd/system/samba-auto-backup.timer", "w") as f:
        f.write(f"[Unit]\nDescription=Timer scheduled Samba backup\n[Timer]\nOnCalendar={cal}\nPersistent=true\n[Install]\nWantedBy=timers.target\n")

    run(["systemctl", "disable", "--now", "samba-conf-backup.timer", "samba-data-backup.timer"])
    run(["systemctl", "daemon-reload"])
    run(["systemctl", "enable", "--now", "samba-auto-backup.timer"])
    run(["systemctl", "restart", "samba-auto-backup.timer"])
    try:
        _get_pro_mod().apply_pro_autoupdate_timer()
    except Exception:
        pass

def refresh_latest_symlink(backup_dir):
    if not os.path.isdir(backup_dir):
        return
    snaps = sorted(
        [os.path.join(backup_dir, d) for d in os.listdir(backup_dir)
         if os.path.isdir(os.path.join(backup_dir, d)) and re.match(r"^(auto-|manual-)20\d{2}-", d)],
        key=os.path.getmtime, reverse=True
    )
    latest = os.path.join(backup_dir, "latest")
    if snaps:
        if os.path.lexists(latest):
            os.unlink(latest)
        os.symlink(snaps[0], latest)
    elif os.path.lexists(latest):
        os.unlink(latest)

def purge_planned_backups(conn):
    st = get_settings(conn)
    keep_count = max(1, int(st.get("retention_count", 10)))
    cur_bdir = get_backup_dir(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, snap_base, snap_dir FROM backups "
            "WHERE backup_type='auto' AND COALESCE(locked, 0)=0 "
            "ORDER BY id DESC LIMIT 18446744073709551615 OFFSET %s",
            (keep_count,),
        )
        for row in cur.fetchall():
            base = row["snap_base"] or cur_bdir
            if row["snap_dir"]:
                p = os.path.join(base, row["snap_dir"])
                if os.path.isdir(p):
                    shutil.rmtree(p, ignore_errors=True)
            cur.execute("DELETE FROM backups WHERE id=%s", (row["id"],))
    refresh_latest_symlink(cur_bdir)
    try:
        _get_backup_mod().invalidate_dedup_cache()
    except Exception:
        pass

def _get_backup_mod():
    bdir = os.path.dirname(os.path.abspath(__file__))
    if bdir not in sys.path:
        sys.path.insert(0, bdir)
    import backup_manager as bm
    return bm


_BACKUP_JOB_LOCK = threading.Lock()
_BACKUP_JOB_ACTIVE = False


def run_full_backup(conn, mode="manual", note="", progress_cb=None):
    t_start = time.monotonic()
    bm = _get_backup_mod()
    clean_note = str(note or "").strip()[:240]

    def _prog(step_num, total_steps, pct, label):
        if progress_cb:
            try:
                progress_cb(step_num, total_steps, pct, label)
            except Exception:
                pass

    _prog(1, 5, 10, "Contrôle espace disque & synchronisation Samba…")
    sync_system_to_db(conn)
    data_dir = get_data_dir(conn)
    bdir = get_backup_dir(conn)
    os.makedirs(bdir, exist_ok=True)

    sp_chk = bm.check_backup_disk_space(bdir, min_free_mb=512)
    if not sp_chk.get("ok"):
        raise RuntimeError(sp_chk.get("error") or "Espace disque de sauvegarde insuffisant.")

    now = datetime.datetime.now()
    stamp = now.strftime("%Y-%m-%d_%H%M%S")
    arc_name = f"backup_{now.strftime('%d-%m-%Y_%H-%M')}"
    snap_name = f"{mode}-{stamp}"
    snap_dest = os.path.join(bdir, snap_name)
    snap_in_prog = os.path.join(bdir, f".in-progress-{stamp}")
    latest = os.path.join(bdir, "latest")

    tmp = tempfile.mkdtemp()
    try:
        os.makedirs(f"{tmp}/etc_samba", exist_ok=True)
        os.makedirs(f"{tmp}/accounts", exist_ok=True)
        shutil.copy2("/etc/samba/smb.conf", f"{tmp}/etc_samba/smb.conf")

        smb_txt_path = f"{tmp}/accounts/smbpasswd.bak"
        tdb_path = f"{tmp}/accounts/passdb.tdb.bak"
        run(["pdbedit", "-e", f"smbpasswd:{smb_txt_path}"])
        run(["pdbedit", "-e", f"tdbsam:{tdb_path}"])

        smbpasswd_txt = ""
        if os.path.exists(smb_txt_path):
            with open(smb_txt_path, "r", encoding="utf-8", errors="ignore") as fs_txt:
                smbpasswd_txt = fs_txt.read()

        tdb_b64 = ""
        if os.path.exists(tdb_path):
            with open(tdb_path, "rb") as ft:
                tdb_b64 = base64.b64encode(ft.read()).decode("ascii")

        with conn.cursor() as cur:
            cur.execute("SELECT username, linux_uid, quota_gb FROM smb_users")
            users = cur.fetchall()
            cur.execute("SELECT group_name, linux_gid, quota_gb FROM smb_groups")
            groups = cur.fetchall()
            cur.execute("SELECT group_name, username FROM smb_group_members")
            members = cur.fetchall()

        with open("/etc/samba/smb.conf") as fs:
            smb_conf_txt = fs.read()

        group_sections = {}
        cur_sec, buf = None, []
        for line in smb_conf_txt.splitlines(keepends=True):
            m_sec = re.match(r"^\[([^\]]+)\]", line.strip())
            if m_sec:
                if cur_sec:
                    group_sections[cur_sec] = "".join(buf)
                cur_sec = m_sec.group(1)
                buf = [line]
            elif cur_sec:
                buf.append(line)
        if cur_sec:
            group_sections[cur_sec] = "".join(buf)

        payload = {
            "data_dir": data_dir,
            "users": users,
            "groups": groups,
            "members": members,
            "smbpasswd_txt": smbpasswd_txt,
            "passdb_tdb_b64": tdb_b64,
            "smb_conf": smb_conf_txt,
            "group_sections": group_sections
        }
        with open(f"{tmp}/accounts/metadata.json", "w", encoding="utf-8") as fj:
            json.dump(payload, fj, indent=2)

        _prog(2, 5, 32, "Copie incrémentale des fichiers (rsync --link-dest)…")
        cmd = [
            "rsync", "-a", "--chown=root:root", "--delete",
            "--exclude=aquota.user", "--exclude=aquota.group",
            "--exclude=lost+found", "--exclude=.isrbox-system",
            "--exclude=*.tmp", "--exclude=*.part", "--exclude=.isrbox_thumbs",
        ]
        if os.path.islink(latest) and os.path.isdir(latest):
            cmd.append(f"--link-dest={latest}")
        cmd.extend([f"{data_dir}/", f"{snap_in_prog}/"])

        os.makedirs(snap_in_prog, exist_ok=True)
        res = run(cmd, timeout=900)
        if res.returncode != 0:
            shutil.rmtree(snap_in_prog, ignore_errors=True)
            raise RuntimeError(f"rsync error: {res.stderr}")

        os.rename(snap_in_prog, snap_dest)
        if os.path.lexists(latest):
            os.unlink(latest)
        os.symlink(snap_dest, latest)

        blob, manifest = bm.build_complete_backup_artifacts(
            tmp, snap_dest, arc_name, load_db_conf(), conn=conn, app_dir=APP_DIR, progress_cb=_prog
        )
        payload["backup_v2"] = manifest

        du_out = run(["du", "-sh", snap_dest]).stdout.split()
        data_sz = du_out[0] if du_out else "0"
        conf_sz = int(manifest.get("bundle_size_bytes") or len(blob))
        sha_hex = str(manifest.get("sha256") or "")[:64]

        # Optional off-site sync (rule 3-2-1) if configured & enabled for auto-run
        offsite_note = ""
        try:
            os_cfg = bm.get_offsite_config(APP_DIR)
            if os_cfg.get("enabled") and os_cfg.get("auto_after_backup"):
                _prog(5, 5, 92, "Synchronisation hors-site (SSH/rsync)…")
                os_res = bm.run_offsite_sync(bdir, app_dir=APP_DIR)
                offsite_note = " Offsite=OK" if os_res.get("ok") else f" Offsite=ERR"
        except Exception:
            pass

        dur_sec = round(max(0.1, time.monotonic() - t_start), 1)
        _prog(5, 5, 98, "Enregistrement en base & rotation…")

        with conn.cursor() as cur:
            cur.execute("""
                INSERT INTO backups (stamp, name, backup_type, payload_json, archive_blob, conf_bytes, snap_base, snap_dir, data_size, note, locked, duration_sec, sha256)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 0, %s, %s)
            """, (stamp, arc_name, mode, json.dumps(payload), blob, conf_sz, bdir, snap_name, data_sz, clean_note, dur_sec, sha_hex))

        if mode == "auto":
            purge_planned_backups(conn)
        comps = ",".join(manifest.get("components", []))
        log_audit(conn, "BACKUP", arc_name, f"Mode={mode}, Data={data_sz}, Dur={dur_sec}s, Components={comps}{offsite_note}")
        return {"name": arc_name, "data_size": data_sz, "duration_sec": dur_sec, "sha256": sha_hex}
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        cleanup_stale_tmp_files()


def start_backup_async(note=""):
    """Launch run_full_backup() in a background thread with live progress reporting."""
    global _BACKUP_JOB_ACTIVE
    bm = _get_backup_mod()
    clean_note = str(note or "").strip()[:240]
    with _BACKUP_JOB_LOCK:
        if _BACKUP_JOB_ACTIVE:
            return {"ok": True, "already_running": True, "job": bm.read_job_progress(APP_DIR)}
        _BACKUP_JOB_ACTIVE = True
        started_ts = time.time()
        init_job = {
            "running": True,
            "step_num": 1,
            "total_steps": 5,
            "pct": 5,
            "label": "Initialisation de la sauvegarde…",
            "note": clean_note,
            "started_at": started_ts,
            "updated_at": started_ts,
            "finished_at": None,
            "duration_sec": 0.0,
            "ok": None,
            "error": "",
            "backup_name": "",
        }
        bm.write_job_progress(init_job, APP_DIR)

    def _worker():
        global _BACKUP_JOB_ACTIVE
        c = None
        try:
            c = get_db()
            def _cb(step_num, total_steps, pct, label):
                now_t = time.time()
                bm.write_job_progress({
                    "running": True,
                    "step_num": step_num,
                    "total_steps": total_steps,
                    "pct": pct,
                    "label": label,
                    "note": clean_note,
                    "started_at": started_ts,
                    "updated_at": now_t,
                    "finished_at": None,
                    "duration_sec": round(now_t - started_ts, 1),
                    "ok": None,
                    "error": "",
                    "backup_name": "",
                }, APP_DIR)
            res = run_full_backup(c, mode="manual", note=clean_note, progress_cb=_cb)
            fin = time.time()
            bm.write_job_progress({
                "running": False,
                "step_num": 5,
                "total_steps": 5,
                "pct": 100,
                "label": f"Sauvegarde terminée ({res.get('data_size', '')} en {res.get('duration_sec', 0)} s)",
                "note": clean_note,
                "started_at": started_ts,
                "updated_at": fin,
                "finished_at": fin,
                "duration_sec": res.get("duration_sec", round(fin - started_ts, 1)),
                "ok": True,
                "error": "",
                "backup_name": res.get("name", ""),
            }, APP_DIR)
        except Exception as e:
            fin = time.time()
            bm.write_job_progress({
                "running": False,
                "step_num": 0,
                "total_steps": 5,
                "pct": 0,
                "label": "Erreur lors de la sauvegarde",
                "note": clean_note,
                "started_at": started_ts,
                "updated_at": fin,
                "finished_at": fin,
                "duration_sec": round(fin - started_ts, 1),
                "ok": False,
                "error": str(e),
                "backup_name": "",
            }, APP_DIR)
        finally:
            if c is not None:
                try:
                    c.close()
                except Exception:
                    pass
            with _BACKUP_JOB_LOCK:
                _BACKUP_JOB_ACTIVE = False

    threading.Thread(target=_worker, daemon=True).start()
    return {"ok": True, "already_running": False, "job": bm.read_job_progress(APP_DIR)}

def restore_single_samba_account(tmp_dir, username, smb_lines):
    existing = [l.split(":")[0] for l in run(["pdbedit", "-L"]).stdout.splitlines() if ":" in l]
    if username not in existing:
        run(["smbpasswd", "-a", "-n", username])
    matching = [l for l in smb_lines if l.strip() and l.split(":")[0] == username]
    if matching:
        smb_txt_path = f"{tmp_dir}/smbpasswd_{username}.bak"
        with open(smb_txt_path, "w", encoding="utf-8") as fs_out:
            fs_out.write(matching[0] + "\n")
        run(["pdbedit", "-i", f"smbpasswd:{smb_txt_path}"])
    run(["smbpasswd", "-e", username])

def restore_backup(conn, backup_id, scope="all", target=""):
    data_dir = get_data_dir(conn)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM backups WHERE id=%s", (backup_id,))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Backup not found in MariaDB.")

    disp_name = format_backup_display_name(row["name"])
    payload = json.loads(row["payload_json"])
    snap_base = row["snap_base"] or get_backup_dir(conn)
    snap_path = os.path.join(snap_base, row["snap_dir"]) if row["snap_dir"] else ""
    smb_lines = payload.get("smbpasswd_txt", "").splitlines()
    old_data_dir = payload.get("data_dir", "/data").rstrip("/")
    bm = _get_backup_mod()

    tmp = tempfile.mkdtemp()
    if scope == "db_only":
        try:
            sql_gz = bm.locate_sql_dump(snap_path, row.get("archive_blob"), tmp)
            if not sql_gz:
                raise RuntimeError("Cette sauvegarde ne contient pas de dump MariaDB (sauvegarde v1 antérieure à v0.48).")
            r_db = bm.restore_mariadb_from_gz(load_db_conf(), sql_gz, tmp_dir=tmp, app_dir=APP_DIR)
            if not r_db.get("ok"):
                raise RuntimeError(f"Erreur restauration MariaDB : {r_db.get('error', 'unknown')}")
            invalidate_settings_cache()
            try:
                conn.ping(reconnect=True)
                log_audit(conn, "RESTORE_DB", disp_name, "Full MariaDB apps/settings restore")
            except Exception:
                pass
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        return

    if scope == "sys_only":
        try:
            r_sys = bm.restore_system_configs_from_backup(snap_path, row.get("archive_blob"), tmp, app_dir=APP_DIR)
            if not r_sys.get("ok"):
                raise RuntimeError(f"Erreur restauration système : {r_sys.get('error', 'unknown')}")
            invalidate_settings_cache()
            log_audit(conn, "RESTORE_SYS", disp_name, "System configs restored: " + ",".join(r_sys.get("restored", [])))
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        return

    try:
        run(["systemctl", "stop", "smbd", "nmbd"])
        run(["groupadd", "-f", "smbusers"])
        os.makedirs(f"{data_dir}/global", exist_ok=True)
        os.makedirs(f"{data_dir}/users", exist_ok=True)
        os.makedirs(f"{data_dir}/groups", exist_ok=True)

        if scope == "user":
            u_info = next((u for u in payload.get("users", []) if u["username"] == target), None)
            if not u_info:
                raise RuntimeError(f"User '{target}' not present in this backup.")

            if run(["id", target]).returncode != 0:
                uid = u_info.get("linux_uid")
                if uid and run(["useradd", "-M", "-u", str(uid), "-s", "/usr/sbin/nologin", target]).returncode != 0:
                    run(["useradd", "-M", "-s", "/usr/sbin/nologin", target])
            run(["usermod", "-aG", "smbusers", target])

            for m in payload.get("members", []):
                if m["username"] == target:
                    sys_g = GROUP_PREFIX + m["group_name"]
                    if run(["getent", "group", sys_g]).returncode == 0:
                        run(["usermod", "-aG", sys_g, target])

            restore_single_samba_account(tmp, target, smb_lines)
            set_user_quota(target, int(u_info.get("quota_gb", 0)), data_dir)

            u_dir = f"{data_dir}/users/{target}"
            os.makedirs(u_dir, exist_ok=True)
            src_u_dir = f"{snap_path}/users/{target}"
            if snap_path and os.path.isdir(src_u_dir):
                run(["rsync", "-a", "--delete", f"{src_u_dir}/", f"{u_dir}/"])
            run(["chown", "-R", f"{target}:{target}", u_dir])
            os.chmod(u_dir, 0o700)

            # Also restore user's cached mail attachments if present in snapshot
            src_mail_dir = f"{snap_path}/.isrbox_mail_cache/{target}"
            if snap_path and os.path.isdir(src_mail_dir):
                dst_mail_dir = f"{data_dir}/.isrbox_mail_cache/{target}"
                os.makedirs(dst_mail_dir, exist_ok=True)
                run(["rsync", "-a", "--delete", f"{src_mail_dir}/", f"{dst_mail_dir}/"])
                run(["chown", "-R", f"{target}:{target}", dst_mail_dir])
                os.chmod(dst_mail_dir, 0o700)

            log_audit(conn, "RESTORE_USER", target, f"Restored from {disp_name}")

        elif scope in ("public", "commun"):
            g_dir = f"{data_dir}/global"
            os.makedirs(g_dir, exist_ok=True)
            src_g_dir = f"{snap_path}/global"
            if snap_path and os.path.isdir(src_g_dir):
                run(["rsync", "-a", "--delete", f"{src_g_dir}/", f"{g_dir}/"])
            run(["chown", "-R", "root:smbusers", g_dir])
            run(["chmod", "2775", g_dir])
            log_audit(conn, "RESTORE_PUBLIC", f"Public ({data_dir}/global)", f"Restored from {disp_name}")

        elif scope == "group":
            g_info = next((g for g in payload.get("groups", []) if g["group_name"] == target), None)
            if not g_info:
                raise RuntimeError(f"Group '{target}' not present in this backup.")

            sys_g = GROUP_PREFIX + target
            if run(["getent", "group", sys_g]).returncode != 0:
                gid = g_info.get("linux_gid")
                if gid and run(["groupadd", "-g", str(gid), sys_g]).returncode != 0:
                    run(["groupadd", sys_g])

            for m in payload.get("members", []):
                if m["group_name"] == target and run(["id", m["username"]]).returncode == 0:
                    run(["usermod", "-aG", sys_g, m["username"]])

            set_group_quota(target, int(g_info.get("quota_gb", 0)), data_dir)

            with open("/etc/samba/smb.conf") as fs:
                cur_conf = fs.read()
            if f"[{target}]" not in cur_conf:
                sec_txt = payload.get("group_sections", {}).get(target)
                if not sec_txt:
                    sec_txt = f"\n[{target}]\n   comment = Group Share {target}\n   path = {data_dir}/groups/{target}\n   browseable = yes\n   read only = no\n   valid users = +{sys_g}\n   force group = {sys_g}\n   create mask = 0660\n   directory mask = 2770\n   dfree command = {BIN_DIR}/smb-dfree.sh\n   dfree cache time = 30\n"
                else:
                    sec_txt = sec_txt.replace(f"path = {old_data_dir}/", f"path = {data_dir}/")
                with open("/etc/samba/smb.conf", "a") as fs:
                    fs.write("\n" + sec_txt.replace("valid users = @smbgrp_", "valid users = +smbgrp_"))

            g_dir = f"{data_dir}/groups/{target}"
            os.makedirs(g_dir, exist_ok=True)
            src_g_dir = f"{snap_path}/groups/{target}"
            if snap_path and os.path.isdir(src_g_dir):
                run(["rsync", "-a", "--delete", f"{src_g_dir}/", f"{g_dir}/"])
            run(["chown", "-R", f"root:{sys_g}", g_dir])
            run(["chmod", "-R", "2770", g_dir])
            log_audit(conn, "RESTORE_GROUP", target, f"Restored from {disp_name}")

        else:
            for g in payload.get("groups", []):
                gname = g["group_name"]
                sys_g = GROUP_PREFIX + gname
                if run(["getent", "group", sys_g]).returncode != 0:
                    gid = g.get("linux_gid")
                    if gid and run(["groupadd", "-g", str(gid), sys_g]).returncode != 0:
                        run(["groupadd", sys_g])
                gdir = f"{data_dir}/groups/{gname}"
                os.makedirs(gdir, exist_ok=True)
                set_group_quota(gname, int(g.get("quota_gb", 0)), data_dir)

            for u in payload.get("users", []):
                uname = u["username"]
                if run(["id", uname]).returncode != 0:
                    uid = u.get("linux_uid")
                    if uid and run(["useradd", "-M", "-u", str(uid), "-s", "/usr/sbin/nologin", uname]).returncode != 0:
                        run(["useradd", "-M", "-s", "/usr/sbin/nologin", uname])
                run(["usermod", "-aG", "smbusers", uname])
                udir = f"{data_dir}/users/{uname}"
                os.makedirs(udir, exist_ok=True)
                restore_single_samba_account(tmp, uname, smb_lines)
                set_user_quota(uname, int(u.get("quota_gb", 0)), data_dir)

            for m in payload.get("members", []):
                sys_g = GROUP_PREFIX + m["group_name"]
                if run(["id", m["username"]]).returncode == 0 and run(["getent", "group", sys_g]).returncode == 0:
                    run(["usermod", "-aG", sys_g, m["username"]])

            if payload.get("smb_conf"):
                shutil.copy2("/etc/samba/smb.conf", f"/etc/samba/smb.conf.pre-restore.{datetime.datetime.now().strftime('%F_%H%M%S')}")
                fixed_conf = (
                    payload["smb_conf"]
                    .replace("valid users = @smbgrp_", "valid users = +smbgrp_")
                    .replace("/usr/local/bin/smb-dfree.sh", f"{BIN_DIR}/smb-dfree.sh")
                    .replace("[Commun]", "[Public]")
                    .replace(f"path = {old_data_dir}/", f"path = {data_dir}/")
                )
                with open("/etc/samba/smb.conf", "w") as fs:
                    fs.write(fixed_conf)

            if snap_path and os.path.isdir(snap_path):
                run([
                    "rsync", "-a", "--delete",
                    "--exclude=aquota.user", "--exclude=aquota.group",
                    "--exclude=lost+found", "--exclude=.isrbox-system",
                    f"{snap_path}/", f"{data_dir}/"
                ], timeout=600)

            run(["chown", "root:smbusers", f"{data_dir}/global"])
            run(["chmod", "2775", f"{data_dir}/global"])
            for u in os.listdir(f"{data_dir}/users"):
                p = f"{data_dir}/users/{u}"
                if os.path.isdir(p) and run(["id", u]).returncode == 0:
                    run(["chown", "-R", f"{u}:{u}", p])
                    os.chmod(p, 0o700)
            mail_cache_root = os.path.join(data_dir, ".isrbox_mail_cache")
            if os.path.isdir(mail_cache_root):
                for u in os.listdir(mail_cache_root):
                    mp = os.path.join(mail_cache_root, u)
                    if os.path.isdir(mp) and run(["id", u]).returncode == 0:
                        run(["chown", "-R", f"{u}:{u}", mp])
                        os.chmod(mp, 0o700)
            for g in os.listdir(f"{data_dir}/groups"):
                p = f"{data_dir}/groups/{g}"
                sys_g = GROUP_PREFIX + g
                if os.path.isdir(p) and run(["getent", "group", sys_g]).returncode == 0:
                    run(["chown", "-R", f"root:{sys_g}", p])
                    run(["chmod", "-R", "2770", p])

            restored_extras = []
            # Restore MariaDB database (Mail, Contacts, Calendar, Prefs, 2FA, App Store, AI, Settings) if present
            sql_gz = bm.locate_sql_dump(snap_path, row.get("archive_blob"), tmp)
            if sql_gz:
                r_db = bm.restore_mariadb_from_gz(load_db_conf(), sql_gz, tmp_dir=tmp, app_dir=APP_DIR)
                if r_db.get("ok"):
                    restored_extras.append("MariaDB")
                    invalidate_settings_cache()
                    try:
                        conn.ping(reconnect=True)
                    except Exception:
                        pass

            # Restore System/Network/SSL/Module configs when scope == 'all_with_sys'
            if scope == "all_with_sys":
                r_sys = bm.restore_system_configs_from_backup(snap_path, row.get("archive_blob"), tmp, app_dir=APP_DIR)
                if r_sys.get("ok") and r_sys.get("restored"):
                    restored_extras.extend(r_sys["restored"])

            extra_txt = (" + " + " + ".join(restored_extras)) if restored_extras else ""
            log_audit(conn, "RESTORE_ALL", disp_name, f"Full restore (Accounts + Groups + {data_dir}{extra_txt})")
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
        run(["systemctl", "start", "smbd", "nmbd"])
        run(["systemctl", "restart", "wsdd-server", "avahi-daemon"])
    invalidate_settings_cache()
    sync_system_to_db(conn)

def auth_samba_user(conn, username, password):
    u = re.sub(r"[^a-zA-Z0-9._-]", "", username or "")
    if not u or not password:
        return {"ok": False, "error": "Empty username or password."}
    with conn.cursor() as cur:
        cur.execute("SELECT username FROM smb_users WHERE username=%s", (u,))
        if not cur.fetchone():
            return {"ok": False, "error": "Unknown Samba account."}
    env = os.environ.copy()
    env["PASSWD"] = password
    res = subprocess.run(
        ["smbclient", "//127.0.0.1/Public", "-U", u, "-c", "exit"],
        env=env, capture_output=True, text=True, timeout=10
    )
    if res.returncode != 0:
        return {"ok": False, "error": "Invalid Samba password."}
    admins = get_admin_users(conn)
    return {"ok": True, "user": u, "is_admin": u in admins}

def api_user_change_own_password(conn, username, old_pass, new_pass):
    u = re.sub(r"[^a-zA-Z0-9._-]", "", username or "")
    if not u or not old_pass or not new_pass:
        raise RuntimeError("All password fields are required.")
    if len(new_pass) < 4:
        raise RuntimeError("New password must be at least 4 characters.")
    chk = auth_samba_user(conn, u, old_pass)
    if not chk.get("ok"):
        raise RuntimeError("Current password is incorrect.")
    res = run(["smbpasswd", "-s", u], input_text=f"{new_pass}\n{new_pass}\n")
    if res.returncode != 0:
        raise RuntimeError(f"smbpasswd error: {res.stderr or res.stdout}")
    log_audit(conn, "USER_PASSWD", u, "Password changed by user")

DEFAULT_HOME_FOLDERS = ("Documents", "Pictures", "Musique", "Videos")

def ensure_user_home_folders(u_dir, uid, gid):
    os.makedirs(u_dir, exist_ok=True)
    os.chown(u_dir, uid, gid)
    os.chmod(u_dir, 0o700)
    for sub in DEFAULT_HOME_FOLDERS:
        sub_dir = os.path.join(u_dir, sub)
        if not os.path.exists(sub_dir):
            try:
                os.makedirs(sub_dir, exist_ok=True)
                os.chown(sub_dir, uid, gid)
                os.chmod(sub_dir, 0o700)
            except OSError:
                pass

def get_user_allowed_roots(conn, username):
    data_dir = get_data_dir(conn)
    u = re.sub(r"[^a-zA-Z0-9._-]", "", username)
    with conn.cursor() as cur:
        cur.execute("SELECT username FROM smb_users WHERE username=%s", (u,))
        if not cur.fetchone():
            raise RuntimeError("Unauthorized user.")
        cur.execute("SELECT group_name FROM smb_group_members WHERE username=%s ORDER BY group_name", (u,))
        grps = [r["group_name"] for r in cur.fetchall()]

    u_dir = f"{data_dir}/users/{u}"
    pw = pwd.getpwnam(u)
    ensure_user_home_folders(u_dir, pw.pw_uid, pw.pw_gid)

    roots = {
        "home": {"key": "home", "label": f"Home ({u})", "base": u_dir, "group": None},
        "public": {"key": "public", "label": "Public", "base": f"{data_dir}/global", "group": "smbusers"}
    }
    for g in grps:
        g_dir = f"{data_dir}/groups/{g}"
        if os.path.isdir(g_dir):
            roots[f"group:{g}"] = {
                "key": f"group:{g}",
                "label": f"Group: {g}",
                "base": g_dir,
                "group": f"{GROUP_PREFIX}{g}"
            }
    return roots

def normalize_share_key(share_key):
    return "public" if share_key == "commun" else share_key

def resolve_safe_path(conn, username, share_key, rel_path):
    share_key = normalize_share_key(share_key)
    roots = get_user_allowed_roots(conn, username)
    if share_key not in roots:
        raise RuntimeError("Access denied to this share.")
    info = roots[share_key]
    base_real = os.path.realpath(info["base"])
    clean_rel = (rel_path or "").strip().lstrip("/")
    if ".." in clean_rel.split("/"):
        raise RuntimeError("Invalid relative path.")
    target_path = os.path.realpath(os.path.join(base_real, clean_rel))
    if target_path != base_real and not target_path.startswith(base_real + os.sep):
        raise RuntimeError("Path traversal blocked.")
    return info, base_real, target_path

def run_as_user_task(username, group_name, action_fn):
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

    r_fd, w_fd = os.pipe()
    pid = os.fork()
    if pid == 0:
        os.close(r_fd)
        try:
            os.setgroups(supp_groups)
            os.setgid(gid)
            os.setuid(uid)
            os.umask(0o007 if group_name else 0o077)
            action_fn()
            os.write(w_fd, b"OK")
        except Exception as e:
            os.write(w_fd, f"ERR:{e}".encode("utf-8", errors="replace"))
        finally:
            os.close(w_fd)
            os._exit(0)
    else:
        os.close(w_fd)
        out = b""
        while True:
            chunk = os.read(r_fd, 4096)
            if not chunk:
                break
            out += chunk
        os.close(r_fd)
        os.waitpid(pid, 0)
        msg = out.decode("utf-8", errors="replace")
        if msg != "OK":
            raise RuntimeError(msg.replace("ERR:", "", 1) or "Disk write error (quota exceeded?)")

def sanitize_segment(name):
    return re.sub(r'[<>:"/\\|?*\x00-\x1f]', "_", (name or "").strip()).strip(".")

def get_owner_name(uid):
    try:
        return pwd.getpwuid(uid).pw_name
    except KeyError:
        return str(uid)

_QUOTA_SNAP_CACHE = {"ts": 0.0, "mp": "", "u": {}, "g": {}}

def _get_cached_quotas(mp, ttl=15.0):
    now = time.monotonic()
    if _QUOTA_SNAP_CACHE["mp"] == mp and (now - _QUOTA_SNAP_CACHE["ts"]) < ttl:
        return _QUOTA_SNAP_CACHE["u"], _QUOTA_SNAP_CACHE["g"]
    u_map = {}
    try:
        for line in run(["repquota", "-u", "-O", "csv", mp], timeout=15).stdout.splitlines()[1:]:
            p = [x.strip('"') for x in line.split(",")]
            if len(p) >= 6 and p[0]:
                u_map[p[0]] = {"used_kb": int(p[3]), "soft_kb": int(p[4]), "hard_kb": int(p[5])}
    except Exception:
        pass
    g_map = {}
    try:
        for line in run(["repquota", "-g", "-O", "csv", mp], timeout=15).stdout.splitlines()[1:]:
            p = [x.strip('"') for x in line.split(",")]
            if len(p) >= 6 and p[0]:
                g_map[p[0]] = {"used_kb": int(p[3]), "hard_kb": int(p[5])}
    except Exception:
        pass
    _QUOTA_SNAP_CACHE.update({"ts": now, "mp": mp, "u": u_map, "g": g_map})
    return u_map, g_map

def api_files_list(conn, username, share_key, rel_path):
    data_dir = get_data_dir(conn)
    share_key = normalize_share_key(share_key)
    roots = get_user_allowed_roots(conn, username)
    if share_key not in roots:
        share_key = "home"
    info = roots[share_key]
    base_real = os.path.realpath(info["base"])
    clean_rel = (rel_path or "").strip().strip("/").replace("\\", "/")
    if clean_rel and (".." in clean_rel.split("/") or "\x00" in clean_rel):
        raise RuntimeError("Invalid relative path.")
    target_path = os.path.realpath(os.path.join(base_real, clean_rel)) if clean_rel else base_real
    if target_path != base_real and not target_path.startswith(base_real + os.sep):
        raise RuntimeError("Path traversal blocked.")
    if not os.path.isdir(target_path):
        target_path = base_real
    norm_rel = "" if target_path == base_real else os.path.relpath(target_path, base_real).replace(os.sep, "/")

    uid_cache = {}
    entries = []
    try:
        with os.scandir(target_path) as it:
            for de in it:
                name = de.name
                if name in ("aquota.user", "aquota.group", "lost+found"):
                    continue
                try:
                    st = de.stat(follow_symlinks=True)
                    is_dir = stat.S_ISDIR(st.st_mode)
                    owner = uid_cache.get(st.st_uid)
                    if owner is None:
                        owner = get_owner_name(st.st_uid)
                        uid_cache[st.st_uid] = owner
                    ext = "" if is_dir else (os.path.splitext(name)[1].lstrip(".").upper() or "FILE")
                    entries.append({
                        "name": name,
                        "owner": owner,
                        "is_dir": is_dir,
                        "ext": ext,
                        "size": 0 if is_dir else st.st_size,
                        "mtime": datetime.datetime.fromtimestamp(st.st_mtime).strftime("%d/%m/%Y %H:%M"),
                        "mtime_ts": int(st.st_mtime),
                        "rel": f"{norm_rel}/{name}".lstrip("/")
                    })
                except OSError:
                    continue
    except OSError:
        pass
    entries.sort(key=lambda e: (not e["is_dir"], e["name"].lower()))

    mp = get_mount_pt(data_dir)
    u_map, g_quotas_map = _get_cached_quotas(mp)
    u_quota = u_map.get(username, {"used_kb": 0, "soft_kb": 0, "hard_kb": 0})

    group_quotas = []
    for k, r_info in roots.items():
        if k.startswith("group:"):
            g_short = k.split(":", 1)[1]
            gq = g_quotas_map.get(r_info["group"], {"used_kb": 0, "hard_kb": 0})
            group_quotas.append({
                "group": g_short,
                "label": r_info["label"],
                "used_kb": gq["used_kb"],
                "hard_kb": gq["hard_kb"]
            })

    d_tot, d_used, d_free = shutil.disk_usage(data_dir) if os.path.exists(data_dir) else (0, 0, 0)

    return {
        "user": username,
        "data_dir": data_dir,
        "shares": [{"key": k, "label": v["label"]} for k, v in roots.items()],
        "current_share": share_key,
        "current_label": info["label"],
        "rel_path": norm_rel,
        "entries": entries,
        "user_quota": u_quota,
        "group_quotas": group_quotas,
        "server_disk": {
            "path": data_dir,
            "total_gb": round(d_tot / (1024**3), 1),
            "used_gb": round(d_used / (1024**3), 1),
            "free_gb": round(d_free / (1024**3), 1)
        }
    }

def api_files_mkdir(conn, username, share_key, rel_path, folder_name):
    clean_name = sanitize_segment(folder_name)
    if not clean_name:
        raise RuntimeError("Invalid folder name.")
    info, _, parent_dir = resolve_safe_path(conn, username, share_key, rel_path)
    new_dir = os.path.join(parent_dir, clean_name)
    if os.path.exists(new_dir):
        raise RuntimeError("An item with this name already exists.")
    def _do():
        os.makedirs(new_dir, exist_ok=False)
        if info["group"]:
            os.chmod(new_dir, 0o2775 if info["group"] == "smbusers" else 0o2770)
        else:
            os.chmod(new_dir, 0o700)
    run_as_user_task(username, info["group"], _do)
    log_audit(conn, "WEB_MKDIR", f"{info['label']}/{clean_name}", f"By {username}")

def api_files_rename(conn, username, share_key, item_rel_path, new_name):
    clean_new = sanitize_segment(new_name)
    if not clean_new:
        raise RuntimeError("Invalid new name.")
    if not (item_rel_path or "").strip().strip("/"):
        raise RuntimeError("Cannot rename share root.")
    info, base_real, old_path = resolve_safe_path(conn, username, share_key, item_rel_path)
    if old_path == base_real or not os.path.exists(old_path):
        raise RuntimeError("Item not found.")
    new_path = os.path.join(os.path.dirname(old_path), clean_new)
    if new_path == old_path:
        return
    if os.path.exists(new_path):
        raise RuntimeError("An item with this name already exists.")
    def _do():
        os.rename(old_path, new_path)
    run_as_user_task(username, info["group"], _do)
    log_audit(conn, "WEB_RENAME", f"{item_rel_path} -> {clean_new}", f"By {username}")

def api_files_paste(conn, username, mode, src_share, src_rel, dst_share, dst_rel):
    if mode not in ("copy", "cut"):
        raise RuntimeError("Invalid clipboard mode.")
    if not (src_rel or "").strip().strip("/"):
        raise RuntimeError("Cannot copy or cut share root.")
    src_info, src_base, src_path = resolve_safe_path(conn, username, src_share, src_rel)
    dst_info, _, dst_dir = resolve_safe_path(conn, username, dst_share, dst_rel)

    if src_path == src_base or not os.path.exists(src_path):
        raise RuntimeError("Source item not found.")
    if not os.path.isdir(dst_dir):
        raise RuntimeError("Destination folder not found.")
    if os.path.isdir(src_path) and (dst_dir == src_path or dst_dir.startswith(src_path + os.sep)):
        raise RuntimeError("Cannot move or paste a folder into itself.")

    base_name = os.path.basename(src_path)
    dest_path = os.path.join(dst_dir, base_name)

    if os.path.exists(dest_path):
        if mode == "cut" and dest_path == src_path:
            return
        stem, ext = os.path.splitext(base_name) if os.path.isfile(src_path) else (base_name, "")
        idx = 1
        while True:
            suffix = " - Copy" if idx == 1 else f" - Copy ({idx})"
            candidate = os.path.join(dst_dir, f"{stem}{suffix}{ext}")
            if not os.path.exists(candidate):
                dest_path = candidate
                break
            idx += 1

    dir_mode = 0o2775 if dst_info["group"] == "smbusers" else (0o2770 if dst_info["group"] else 0o700)
    file_mode = 0o664 if dst_info["group"] == "smbusers" else (0o660 if dst_info["group"] else 0o600)

    def _fix_perms_recursive(root_p):
        if os.path.islink(root_p):
            return
        if os.path.isdir(root_p):
            os.chmod(root_p, dir_mode)
            for r, dirs, files in os.walk(root_p):
                for d in dirs:
                    p_d = os.path.join(r, d)
                    if not os.path.islink(p_d):
                        os.chmod(p_d, dir_mode)
                for f in files:
                    p_f = os.path.join(r, f)
                    if not os.path.islink(p_f):
                        os.chmod(p_f, file_mode)
        else:
            os.chmod(root_p, file_mode)

    def _safe_ignore_symlinks(cur_dir, names):
        ignored = []
        for nm in names:
            p = os.path.join(cur_dir, nm)
            if os.path.islink(p):
                real_t = os.path.realpath(p)
                if real_t != src_base and not real_t.startswith(src_base + os.sep):
                    ignored.append(nm)
        return ignored

    if os.path.islink(src_path):
        real_s = os.path.realpath(src_path)
        if real_s != src_base and not real_s.startswith(src_base + os.sep):
            raise RuntimeError("Symlink target outside share is blocked.")

    def _do_copy():
        if os.path.isdir(src_path):
            shutil.copytree(src_path, dest_path, symlinks=True, ignore=_safe_ignore_symlinks)
        else:
            shutil.copy2(src_path, dest_path, follow_symlinks=False)
        _fix_perms_recursive(dest_path)

    if src_info["group"] != dst_info["group"] and (src_info["group"] is None or dst_info["group"] is None):
        def _chk_src_readable():
            if os.path.isdir(src_path):
                os.listdir(src_path)
            else:
                with open(src_path, "rb"):
                    pass
        run_as_user_task(username, src_info["group"], _chk_src_readable)
        with tempfile.TemporaryDirectory(prefix="cb_") as bridge_root:
            os.chmod(bridge_root, 0o711)
            bridge = os.path.join(bridge_root, "item")
            if os.path.isdir(src_path):
                shutil.copytree(src_path, bridge, symlinks=True, ignore=_safe_ignore_symlinks)
            else:
                shutil.copy2(src_path, bridge, follow_symlinks=False)
            pw = pwd.getpwnam(username)
            if not os.path.islink(bridge):
                os.chown(bridge, pw.pw_uid, pw.pw_gid)
            for r, dirs, files in os.walk(bridge):
                for x in dirs + files:
                    p_x = os.path.join(r, x)
                    if not os.path.islink(p_x):
                        os.chown(p_x, pw.pw_uid, pw.pw_gid)

            def _do_from_bridge():
                if os.path.isdir(bridge):
                    shutil.copytree(bridge, dest_path, symlinks=True)
                else:
                    shutil.copy2(bridge, dest_path, follow_symlinks=False)
                _fix_perms_recursive(dest_path)

            run_as_user_task(username, dst_info["group"], _do_from_bridge)
    else:
        run_as_user_task(username, dst_info["group"], _do_copy)

    if mode == "cut":
        def _do_del_src():
            if os.path.isdir(src_path):
                shutil.rmtree(src_path)
            else:
                os.unlink(src_path)
        run_as_user_task(username, src_info["group"], _do_del_src)

    log_audit(conn, f"WEB_{mode.upper()}", f"{base_name} -> {dst_info['label']}/{dst_rel}", f"By {username}")

def _assert_staged_temp_path(path):
    if not path:
        raise RuntimeError("Invalid temporary path.")
    real_p = os.path.realpath(path)
    allowed_bases = [os.path.realpath(UPLOAD_TMP_DIR), os.path.realpath("/tmp/samba-manager-uploads")]
    if not any(real_p.startswith(b + os.sep) for b in allowed_bases):
        raise RuntimeError("Invalid staged temporary file path.")
    return real_p

def _assert_user_can_read(username, group_name, target_path):
    def _chk():
        with open(target_path, "rb"):
            pass
    run_as_user_task(username, group_name, _chk)

def _open_nofollow_write(path, mode=0o600):
    if os.path.islink(path):
        raise RuntimeError("Refusing to write through a symbolic link.")
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(path, flags, mode)
    return os.fdopen(fd, "wb")

def _ensure_upload_tmp_dir():
    os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
    try:
        os.chown(UPLOAD_TMP_DIR, 0, grp.getgrnam("www-data").gr_gid)
    except Exception:
        pass
    os.chmod(UPLOAD_TMP_DIR, 0o770)

def api_files_upload(conn, username, share_key, rel_path, orig_rel_path, tmp_staged_path):
    safe_staged = _assert_staged_temp_path(tmp_staged_path)
    try:
        raw_rel = (orig_rel_path or "").replace("\\", "/").strip("/")
        parts = [sanitize_segment(p) for p in raw_rel.split("/") if p and p not in (".", "..")]
        if not parts:
            raise RuntimeError("Invalid file name.")
        safe_name = parts[-1]
        sub_dirs = parts[:-1]

        info, base_real, base_dest_dir = resolve_safe_path(conn, username, share_key, rel_path)
        final_dir = os.path.join(base_dest_dir, *sub_dirs) if sub_dirs else base_dest_dir
        dest_file = os.path.join(final_dir, safe_name)
        real_dest_parent = os.path.realpath(final_dir)
        if real_dest_parent != base_real and not real_dest_parent.startswith(base_real + os.sep):
            raise RuntimeError("Path traversal blocked.")
        if os.path.islink(dest_file):
            raise RuntimeError("Refusing to overwrite symbolic link.")
        real_dest = os.path.realpath(dest_file)
        if real_dest != base_real and not real_dest.startswith(base_real + os.sep):
            raise RuntimeError("Path traversal blocked.")

        if not os.path.isfile(safe_staged):
            raise RuntimeError(f"Temp file not found: {safe_staged}")

        # Open staged file as root before dropping privileges so 0770 UPLOAD_TMP_DIR never blocks traversal
        with open(safe_staged, "rb") as fsrc:
            def _do():
                if sub_dirs:
                    cur_d = base_dest_dir
                    for sd in sub_dirs:
                        cur_d = os.path.join(cur_d, sd)
                        if os.path.islink(cur_d):
                            raise RuntimeError("Refusing to traverse symbolic link directory.")
                        if not os.path.exists(cur_d):
                            os.makedirs(cur_d, exist_ok=True)
                            if info["group"]:
                                os.chmod(cur_d, 0o2775 if info["group"] == "smbusers" else 0o2770)
                            else:
                                os.chmod(cur_d, 0o700)
                fmode = (0o664 if info["group"] == "smbusers" else 0o660) if info["group"] else 0o600
                with _open_nofollow_write(dest_file, fmode) as fdst:
                    shutil.copyfileobj(fsrc, fdst, length=1024 * 1024)
                os.chmod(dest_file, fmode)

            run_as_user_task(username, info["group"], _do)
        log_audit(conn, "WEB_UPLOAD", f"{info['label']}/{'/'.join(parts)}", f"By {username}")
    finally:
        if safe_staged and os.path.exists(safe_staged):
            os.unlink(safe_staged)

def api_files_delete(conn, username, share_key, item_rel_path):
    if not (item_rel_path or "").strip().strip("/"):
        raise RuntimeError("Cannot delete share root.")
    info, base_real, target_path = resolve_safe_path(conn, username, share_key, item_rel_path)
    if target_path == base_real or not os.path.exists(target_path):
        raise RuntimeError("File or folder not found.")

    def _do():
        if os.path.isdir(target_path):
            shutil.rmtree(target_path)
        else:
            os.unlink(target_path)

    run_as_user_task(username, info["group"], _do)
    log_audit(conn, "WEB_DELETE", f"{info['label']}/{item_rel_path}", f"By {username}")

def api_files_resolve_download(conn, username, share_key, item_rel_path):
    info, base_real, target_path = resolve_safe_path(conn, username, share_key, item_rel_path)
    if target_path == base_real or not os.path.isfile(target_path):
        raise RuntimeError("File not found.")
    _assert_user_can_read(username, info["group"], target_path)
    _ensure_upload_tmp_dir()
    staged_dl = os.path.join(UPLOAD_TMP_DIR, "dl_" + os.urandom(12).hex())
    shutil.copy2(target_path, staged_dl)
    os.chown(staged_dl, pwd.getpwnam("www-data").pw_uid, grp.getgrnam("www-data").gr_gid)
    os.chmod(staged_dl, 0o640)
    return {"path": staged_dl, "name": os.path.basename(target_path), "size": os.path.getsize(staged_dl)}

def api_files_read(conn, username, share_key, item_rel_path):
    share_key = normalize_share_key(share_key)
    info, base_real, target_path = resolve_safe_path(conn, username, share_key, item_rel_path)
    if target_path == base_real or not os.path.isfile(target_path):
        raise RuntimeError("File not found.")
    _assert_user_can_read(username, info["group"], target_path)
    size = os.path.getsize(target_path)
    if size > 5 * 1024 * 1024:
        raise RuntimeError("File too large for Notepad (max 5 MB).")
    with open(target_path, "rb") as f:
        raw = f.read()
    try:
        content = raw.decode("utf-8")
    except UnicodeDecodeError:
        content = raw.decode("latin-1", errors="replace")
    norm_rel = os.path.relpath(target_path, base_real).replace(os.sep, "/")
    return {
        "share": share_key,
        "share_label": info["label"],
        "rel": norm_rel,
        "name": os.path.basename(target_path),
        "size": size,
        "content": content
    }

def api_epub_read(conn, username, share_key, rel_path):
    from epub_helper import read_epub_file
    share_key = normalize_share_key(share_key)
    info, base_real, target_path = resolve_safe_path(conn, username, share_key, rel_path)
    if target_path == base_real or not os.path.isfile(target_path):
        raise RuntimeError("EPUB file not found.")
    _assert_user_can_read(username, info["group"], target_path)
    return read_epub_file(target_path, base_real)

def _write_staged_file_as_user(username, info, base_real, src_tmp_file, target_path):
    if os.path.islink(target_path):
        raise RuntimeError("Refusing to overwrite symbolic link.")
    real_t = os.path.realpath(target_path)
    if real_t != base_real and not real_t.startswith(base_real + os.sep):
        raise RuntimeError("Path traversal blocked.")
    rel_parent = os.path.relpath(os.path.dirname(target_path), base_real)
    sub_dirs = [] if rel_parent in (".", "") else rel_parent.split(os.sep)

    with open(src_tmp_file, "rb") as fsrc:
        def _do():
            if sub_dirs:
                cur_d = base_real
                for sd in sub_dirs:
                    cur_d = os.path.join(cur_d, sd)
                    if os.path.islink(cur_d):
                        raise RuntimeError("Refusing to traverse symbolic link directory.")
                    if not os.path.exists(cur_d):
                        os.makedirs(cur_d, exist_ok=True)
                        if info["group"]:
                            os.chmod(cur_d, 0o2775 if info["group"] == "smbusers" else 0o2770)
                        else:
                            os.chmod(cur_d, 0o700)
            fmode = (0o664 if info["group"] == "smbusers" else 0o660) if info["group"] else 0o600
            with _open_nofollow_write(target_path, fmode) as fdst:
                shutil.copyfileobj(fsrc, fdst, length=1024 * 1024)
            os.chmod(target_path, fmode)

        run_as_user_task(username, info["group"], _do)

def api_epub_convert(conn, username, share_key, rel_dir, base_name, out_fmt, payload_json):
    from epub_helper import convert_epub_format
    share_key = normalize_share_key(share_key)
    info, base_real, target_dir = resolve_safe_path(conn, username, share_key, rel_dir or "")
    if not os.path.isdir(target_dir):
        target_dir = os.path.dirname(target_dir)
    with tempfile.TemporaryDirectory(prefix="epub_out_") as tmpd:
        os.chmod(tmpd, 0o711)
        res = convert_epub_format(username, tmpd, base_name, out_fmt, payload_json, tmpd)
        tmp_out = os.path.join(tmpd, res["name"])
        stem, ext = os.path.splitext(res["name"])
        out_name = res["name"]
        out_path = os.path.join(target_dir, out_name)
        idx = 1
        while os.path.exists(out_path):
            out_name = f"{stem} ({idx}){ext}"
            out_path = os.path.join(target_dir, out_name)
            idx += 1
        _write_staged_file_as_user(username, info, base_real, tmp_out, out_path)
    norm_rel = os.path.relpath(out_path, base_real).replace(os.sep, "/")
    final_res = {"ok": True, "rel": norm_rel, "name": out_name, "format": res["format"]}
    log_audit(conn, "EPUB_CONVERT", f"{info['label']}/{norm_rel}", f"By {username} -> {out_fmt}")
    return final_res

def api_epub_import(conn, username, staged_path, orig_filename):
    from epub_helper import import_file_as_epub
    safe_staged = _assert_staged_temp_path(staged_path)
    res = import_file_as_epub(safe_staged, orig_filename)
    log_audit(conn, "EPUB_IMPORT", orig_filename, f"By {username}")
    return res

def api_epub_save(conn, username, share_key, rel_path, payload_json):
    from epub_helper import save_epub_file
    share_key = normalize_share_key(share_key)
    rel_clean = (rel_path or "").strip().lstrip("/")
    if not rel_clean.lower().endswith(".epub"):
        rel_clean += ".epub"
    info, base_real, target_path = resolve_safe_path(conn, username, share_key, rel_clean)
    if target_path == base_real:
        raise RuntimeError("Invalid EPUB file path.")
    with tempfile.TemporaryDirectory(prefix="epub_save_") as tmpd:
        os.chmod(tmpd, 0o711)
        tmp_epub = os.path.join(tmpd, os.path.basename(target_path))
        save_epub_file(username, tmp_epub, tmpd, payload_json)
        _write_staged_file_as_user(username, info, base_real, tmp_epub, target_path)
    norm_rel = os.path.relpath(target_path, base_real).replace(os.sep, "/")
    res = {"ok": True, "rel": norm_rel, "name": os.path.basename(target_path)}
    log_audit(conn, "EPUB_SAVE", f"{info['label']}/{norm_rel}", f"By {username}")
    return res

def api_files_write(conn, username, share_key, item_rel_path, content_b64):
    share_key = normalize_share_key(share_key)
    raw_rel = (item_rel_path or "").replace("\\", "/").strip("/")
    parts = [sanitize_segment(p) for p in raw_rel.split("/") if p and p not in (".", "..")]
    if not parts:
        raise RuntimeError("Invalid file path.")
    safe_name = parts[-1]
    sub_dirs = parts[:-1]
    parent_rel = "/".join(sub_dirs)
    info, base_real, _ = resolve_safe_path(conn, username, share_key, "")
    final_dir = os.path.realpath(os.path.join(base_real, parent_rel)) if parent_rel else base_real
    if final_dir != base_real and not final_dir.startswith(base_real + os.sep):
        raise RuntimeError("Path traversal blocked.")
    dest_file = os.path.join(final_dir, safe_name)
    if os.path.islink(dest_file):
        raise RuntimeError("Refusing to overwrite symbolic link.")
    real_dest = os.path.realpath(dest_file)
    if real_dest != base_real and not real_dest.startswith(base_real + os.sep):
        raise RuntimeError("Path traversal blocked.")
    data = base64.b64decode(content_b64.encode("ascii")) if content_b64 else b""
    if len(data) > 5 * 1024 * 1024:
        raise RuntimeError("File too large for text editor (max 5 MB).")

    def _do():
        if sub_dirs:
            cur_d = base_real
            for sd in sub_dirs:
                cur_d = os.path.join(cur_d, sd)
                if os.path.islink(cur_d):
                    raise RuntimeError("Refusing to traverse symbolic link directory.")
                if not os.path.exists(cur_d):
                    os.makedirs(cur_d, exist_ok=True)
                    if info["group"]:
                        os.chmod(cur_d, 0o2775 if info["group"] == "smbusers" else 0o2770)
                    else:
                        os.chmod(cur_d, 0o700)
        fmode = (0o664 if info["group"] == "smbusers" else 0o660) if info["group"] else 0o600
        with _open_nofollow_write(dest_file, fmode) as fdst:
            fdst.write(data)
        os.chmod(dest_file, fmode)

    run_as_user_task(username, info["group"], _do)
    norm_rel = "/".join(parts)
    log_audit(conn, "WEB_EDIT", f"{info['label']}/{norm_rel}", f"By {username} ({len(data)} B)")
    return {"share": share_key, "share_label": info["label"], "rel": norm_rel, "name": safe_name, "size": len(data)}

def is_forbidden_system_dir(path):
    norm = os.path.normpath((path or "").strip()).rstrip("/") or "/"
    if not norm.startswith("/") or norm == "/":
        return True
    forbidden_roots = (
        "/etc", "/usr", "/var", "/bin", "/sbin", "/lib", "/lib64",
        "/root", "/boot", "/dev", "/proc", "/sys", "/run", "/opt/samba-manager"
    )
    return any(norm == root or norm.startswith(root + "/") for root in forbidden_roots)

def get_available_mounts():
    mounts = []
    seen = set()
    res = run(["df", "-PB1", "-x", "tmpfs", "-x", "devtmpfs", "-x", "squashfs", "-x", "overlay", "-x", "efivarfs"])
    for line in res.stdout.splitlines()[1:]:
        p = line.split()
        if len(p) >= 6:
            dev, tot, used, free, pct, mp = p[0], int(p[1]), int(p[2]), int(p[3]), p[4], " ".join(p[5:])
            if mp in seen or mp.startswith(("/boot", "/snap", "/sys", "/proc", "/run")):
                continue
            seen.add(mp)
            mounts.append({
                "device": dev,
                "mount": mp,
                "total_gb": round(tot / (1024**3), 1),
                "used_gb": round(used / (1024**3), 1),
                "free_gb": round(free / (1024**3), 1),
                "used_pct": int(pct.rstrip("%")) if pct.rstrip("%").isdigit() else 0
            })
    return mounts

def api_set_data_dir(conn, new_raw_dir, move_flag):
    new_dir = os.path.normpath((new_raw_dir or "").strip()).rstrip("/")
    if is_forbidden_system_dir(new_dir):
        raise RuntimeError("Invalid path. Choose a dedicated folder (e.g., /data or /mnt/storage/data).")
    old_dir = get_data_dir(conn)
    bdir = get_backup_dir(conn)
    if os.path.realpath(new_dir) == os.path.realpath(bdir):
        raise RuntimeError("Data directory cannot be identical to Backup directory.")

    os.makedirs(new_dir, exist_ok=True)
    old_real = os.path.realpath(old_dir) if os.path.exists(old_dir) else old_dir
    new_real = os.path.realpath(new_dir)
    if move_flag and old_dir != new_dir and (new_real == old_real or new_real.startswith(old_real + os.sep)):
        raise RuntimeError("Cannot move data directory into itself.")

    run(["systemctl", "stop", "smbd", "nmbd"])
    try:
        os.makedirs(f"{new_dir}/global", exist_ok=True)
        os.makedirs(f"{new_dir}/users", exist_ok=True)
        os.makedirs(f"{new_dir}/groups", exist_ok=True)
        os.chmod(new_dir, 0o755)
        os.chmod(f"{new_dir}/users", 0o755)
        os.chmod(f"{new_dir}/groups", 0o755)

        moved_msg = f"Data path changed to {new_dir}"
        if move_flag and old_dir != new_dir and os.path.isdir(old_dir):
            res = run([
                "rsync", "-aHAX",
                "--exclude=aquota.user", "--exclude=aquota.group", "--exclude=lost+found",
                f"{old_dir}/", f"{new_dir}/"
            ])
            if res.returncode != 0:
                raise RuntimeError(f"Data move error (rsync): {res.stderr or res.stdout}")
            for sub in ("global", "users", "groups"):
                old_sub = os.path.join(old_dir, sub)
                if os.path.isdir(old_sub):
                    shutil.rmtree(old_sub, ignore_errors=True)
            moved_msg = f"Moved data from {old_dir} to {new_dir}"

        run(["chown", "root:smbusers", f"{new_dir}/global"])
        run(["chmod", "2775", f"{new_dir}/global"])

        if os.path.isfile("/etc/samba/smb.conf") and old_dir != new_dir:
            shutil.copy2("/etc/samba/smb.conf", f"/etc/samba/smb.conf.pre-datamove.{datetime.datetime.now().strftime('%F_%H%M%S')}")
            with open("/etc/samba/smb.conf") as fs:
                conf_txt = fs.read()
            conf_txt = conf_txt.replace(f"path = {old_dir}/", f"path = {new_dir}/")
            with open("/etc/samba/smb.conf", "w") as fs:
                fs.write(conf_txt)

        with conn.cursor() as cur:
            cur.execute("REPLACE INTO settings (k, v) VALUES ('data_dir', %s)", (new_dir,))

        new_mp = get_mount_pt(new_dir)
        ensure_quotas_on_mount(new_mp)
        with conn.cursor() as cur:
            cur.execute("SELECT username, quota_gb FROM smb_users")
            for u in cur.fetchall():
                if u["quota_gb"] > 0:
                    set_user_quota(u["username"], u["quota_gb"], new_dir)
            cur.execute("SELECT group_name, quota_gb FROM smb_groups")
            for g in cur.fetchall():
                if g["quota_gb"] > 0:
                    set_group_quota(g["group_name"], g["quota_gb"], new_dir)

        log_audit(conn, "DATA_DIR", new_dir, moved_msg)
    finally:
        run(["systemctl", "start", "smbd", "nmbd"])

import subprocess as _sp

def _fw_detect_web_port():
    try:
        p = Path("/etc/apache2/sites-available/samba-manager.conf")
        if p.is_file():
            m = re.search(r"<VirtualHost\s+\*:(\d+)>", p.read_text(encoding="utf-8", errors="ignore"))
            if m:
                port = int(m.group(1))
                if 1 <= port <= 65535:
                    return port
    except Exception:
        pass
    return 8443


def _fw_detect_ssh_port():
    try:
        for cfg in [Path("/etc/ssh/sshd_config"), *sorted(Path("/etc/ssh/sshd_config.d").glob("*.conf") if Path("/etc/ssh/sshd_config.d").is_dir() else [])]:
            if cfg.is_file():
                for line in cfg.read_text(encoding="utf-8", errors="ignore").splitlines():
                    m = re.match(r"^\s*Port\s+(\d+)\b", line)
                    if m:
                        port = int(m.group(1))
                        if 1 <= port <= 65535:
                            return port
    except Exception:
        pass
    return 22


def _fw_detect_wg_port(conn=None):
    if conn is not None:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT listen_port FROM wg_settings LIMIT 1")
                row = cur.fetchone()
                if row and row.get("listen_port"):
                    return int(row["listen_port"])
        except Exception:
            pass
    try:
        cfg = Path("/etc/wireguard/wg0.conf")
        if cfg.is_file():
            m = re.search(r"^\s*ListenPort\s*=\s*(\d+)", cfg.read_text(encoding="utf-8", errors="ignore"), re.MULTILINE)
            if m:
                return int(m.group(1))
    except Exception:
        pass
    return 51820


def _fw_get_network_cards():
    cards = []
    default_routes = {}
    try:
        r_rt = run(["ip", "-4", "route", "show", "default"])
        if r_rt.returncode == 0:
            for line in (r_rt.stdout or "").splitlines():
                m_dev = re.search(r"\bdev\s+([^\s]+)", line)
                m_via = re.search(r"\bvia\s+([^\s]+)", line)
                if m_dev:
                    default_routes[m_dev.group(1)] = m_via.group(1) if m_via else "direct"
    except Exception:
        pass

    ip_map = {}
    try:
        r_addr = run(["ip", "-j", "addr", "show"])
        if r_addr.returncode == 0 and r_addr.stdout.strip():
            data = json.loads(r_addr.stdout)
            for item in data:
                ifname = item.get("ifname", "")
                if not ifname:
                    continue
                v4, v6 = [], []
                for ai in item.get("addr_info", []):
                    fam = ai.get("family")
                    loc = ai.get("local", "")
                    pfx = ai.get("prefixlen", "")
                    if loc:
                        s = f"{loc}/{pfx}" if pfx != "" else loc
                        if fam == "inet":
                            v4.append(s)
                        elif fam == "inet6":
                            v6.append(s)
                ip_map[ifname] = {
                    "state": (item.get("operstate") or "UNKNOWN").upper(),
                    "mac": item.get("address") or "",
                    "mtu": int(item.get("mtu") or 0),
                    "ipv4": v4,
                    "ipv6": v6,
                    "flags": item.get("flags") or [],
                    "link_type": item.get("link_type") or "",
                }
    except Exception:
        pass

    if not ip_map:
        try:
            r_ip = run(["ip", "-o", "addr", "show"])
            for line in (r_ip.stdout or "").splitlines():
                parts = line.split()
                if len(parts) >= 4:
                    ifname = parts[1].rstrip(":")
                    entry = ip_map.setdefault(ifname, {"state": "UNKNOWN", "mac": "", "mtu": 0, "ipv4": [], "ipv6": [], "flags": [], "link_type": ""})
                    if parts[2] == "inet":
                        entry["ipv4"].append(parts[3])
                    elif parts[2] == "inet6":
                        entry["ipv6"].append(parts[3])
        except Exception:
            pass

    sys_net = Path("/sys/class/net")
    all_names = sorted(set(ip_map.keys()) | (set(os.listdir(sys_net)) if sys_net.is_dir() else set()))

    def _read_sys(path, default=""):
        try:
            return Path(path).read_text(encoding="utf-8", errors="ignore").strip()
        except Exception:
            return default

    for name in all_names:
        if not name:
            continue
        info = ip_map.get(name, {"state": "UNKNOWN", "mac": "", "mtu": 0, "ipv4": [], "ipv6": [], "flags": [], "link_type": ""})
        ndir = sys_net / name
        state = info["state"]
        if state == "UNKNOWN" and ndir.is_dir():
            st_raw = _read_sys(ndir / "operstate", "unknown").upper()
            if st_raw:
                state = st_raw
        if name == "lo" and "UP" in info.get("flags", []):
            state = "UP"
        mac = info["mac"] or _read_sys(ndir / "address", "")
        mtu = info["mtu"]
        if not mtu:
            try:
                mtu = int(_read_sys(ndir / "mtu", "0") or 0)
            except ValueError:
                mtu = 0
        speed_mbps = 0
        try:
            sp = int(_read_sys(ndir / "speed", "-1") or -1)
            if sp > 0:
                speed_mbps = sp
        except ValueError:
            pass
        rx_bytes = int(_read_sys(ndir / "statistics/rx_bytes", "0") or 0) if ndir.is_dir() else 0
        tx_bytes = int(_read_sys(ndir / "statistics/tx_bytes", "0") or 0) if ndir.is_dir() else 0
        rx_pkts = int(_read_sys(ndir / "statistics/rx_packets", "0") or 0) if ndir.is_dir() else 0
        tx_pkts = int(_read_sys(ndir / "statistics/tx_packets", "0") or 0) if ndir.is_dir() else 0

        if name == "lo":
            kind = "loopback"
        elif name.startswith("wg"):
            kind = "vpn"
        elif (ndir / "wireless").is_dir() or name.startswith(("wl", "wlan")):
            kind = "wifi"
        elif (ndir / "bridge").is_dir() or name.startswith(("br", "docker", "virbr", "vmbr")):
            kind = "bridge"
        elif name.startswith(("tun", "tap", "veth")):
            kind = "virtual"
        else:
            kind = "ethernet"

        driver = ""
        try:
            drv_link = ndir / "device/driver"
            if drv_link.exists():
                driver = os.path.basename(os.path.realpath(drv_link))
        except Exception:
            pass

        cards.append({
            "name": name,
            "kind": kind,
            "state": state,
            "mac": mac if mac != "00:00:00:00:00:00" else "",
            "mtu": mtu,
            "speed_mbps": speed_mbps,
            "driver": driver,
            "ipv4": info["ipv4"],
            "ipv6": info["ipv6"][:2],
            "is_default": name in default_routes,
            "gateway": default_routes.get(name, ""),
            "rx_bytes": rx_bytes,
            "tx_bytes": tx_bytes,
            "rx_packets": rx_pkts,
            "tx_packets": tx_pkts,
        })

    # Order: default route first, then physical/ethernet/wifi, then VPN, bridges, loopback last
    order_rank = {"ethernet": 1, "wifi": 2, "vpn": 3, "bridge": 4, "virtual": 5, "loopback": 6}
    cards.sort(key=lambda c: (0 if c["is_default"] else 1, order_rank.get(c["kind"], 9), c["name"]))
    return cards


def _fw_detect_interfaces():
    found = set()
    try:
        for n in os.listdir("/sys/class/net"):
            if n and n != "lo":
                found.add(n.strip())
    except Exception:
        pass
    try:
        r_ip = run(["ip", "-o", "link", "show"])
        if r_ip.returncode == 0 and r_ip.stdout:
            for line in r_ip.stdout.splitlines():
                m = re.match(r"^\d+:\s+([^:@\s]+)", line.strip())
                if m and m.group(1) != "lo":
                    found.add(m.group(1).strip())
    except Exception:
        pass
    try:
        r_wg = run(["wg", "show", "interfaces"])
        if r_wg.returncode == 0 and r_wg.stdout:
            for n in r_wg.stdout.split():
                if n.strip():
                    found.add(n.strip())
    except Exception:
        pass
    try:
        wg_dir = Path("/etc/wireguard")
        if wg_dir.is_dir():
            for cfg in wg_dir.glob("*.conf"):
                found.add(cfg.stem.strip())
    except Exception:
        pass
    try:
        for cfg_path in [Path("/etc/network/interfaces"), *Path("/etc/netplan").glob("*.yaml")]:
            if cfg_path.is_file():
                txt = cfg_path.read_text(encoding="utf-8", errors="ignore")
                for m in re.finditer(r"\b((?:eth|enp|ens|eno|wg|tun|tap|br|vmbr|bond|vlan)[a-zA-Z0-9_.-]*)\b", txt):
                    found.add(m.group(1).strip())
    except Exception:
        pass
    try:
        r_save = run(["iptables-save"])
        if r_save.returncode == 0 and r_save.stdout:
            for m in re.finditer(r"(?:-i|--in-interface|-o|--out-interface)\s+([^\s]+)", r_save.stdout):
                val = m.group(1).strip()
                if val and val != "+" and val != "lo":
                    found.add(val)
    except Exception:
        pass
    return sorted(x for x in found if x and x != "lo")


def _fw_parse_chain(chain_name):
    res = _sp.run(["iptables", "-L", chain_name, "-v", "-n", "--line-numbers"], capture_output=True, text=True, check=False)
    pol = "ACCEPT"
    pol_pkts = "0"
    pol_bytes = "0"
    rules = []
    for line in (res.stdout or "").splitlines():
        m_ch = re.match(r"^Chain\s+\S+\s+\(policy\s+(\S+)\s+(\S+)\s+packets,\s+(\S+)\s+bytes\)", line)
        if m_ch:
            pol = m_ch.group(1)
            pol_pkts = m_ch.group(2)
            pol_bytes = m_ch.group(3)
        elif line.startswith(f"Chain {chain_name} (policy "):
            pol = line.split("policy ", 1)[1].split(")", 1)[0].split()[0].strip()
        elif line and line[0].isdigit():
            parts = line.split(None, 9)
            if len(parts) >= 10:
                extra = parts[9]
                m_cmt = re.search(r"/\*\s*(.*?)\s*\*/", extra)
                comment = m_cmt.group(1).strip() if m_cmt else ""
                m_port = re.search(r"dpts?:(\d+(?::\d+)?)|dports\s+([0-9,:]+)", extra)
                port_s = (m_port.group(1) or m_port.group(2)) if m_port else ""
                in_if = parts[6]
                out_if = parts[7]
                rules.append({
                    "num": parts[0],
                    "pkts": parts[1],
                    "bytes": parts[2],
                    "target": parts[3],
                    "prot": parts[4],
                    "iface": out_if if chain_name == "OUTPUT" else in_if,
                    "in_iface": in_if,
                    "out_iface": out_if,
                    "src": parts[8],
                    "dst": extra.split()[0] if extra.split() else "0.0.0.0/0",
                    "port": port_s,
                    "comment": comment,
                    "extra": " ".join(extra.split()[1:]) if len(extra.split()) > 1 else "",
                    "raw": line,
                })
            elif len(parts) >= 5:
                rules.append({
                    "num": parts[0],
                    "pkts": "0",
                    "bytes": "0",
                    "target": parts[1],
                    "prot": parts[2],
                    "iface": "*",
                    "in_iface": "*",
                    "out_iface": "*",
                    "src": parts[4],
                    "dst": "0.0.0.0/0",
                    "port": "",
                    "comment": "",
                    "extra": "",
                    "raw": line,
                })
    return {"policy": pol, "pkts": pol_pkts, "bytes": pol_bytes, "rules": rules}


def _fw_list_rules(conn=None):
    chains = {
        "INPUT": _fw_parse_chain("INPUT"),
        "OUTPUT": _fw_parse_chain("OUTPUT"),
        "FORWARD": _fw_parse_chain("FORWARD"),
    }
    inp = chains["INPUT"]
    web_port = _fw_detect_web_port()
    ssh_port = _fw_detect_ssh_port()
    wg_port = _fw_detect_wg_port(conn)
    raw_dump = ""
    try:
        r_sv = run(["iptables-save"])
        if r_sv.returncode == 0:
            raw_dump = r_sv.stdout or ""
    except Exception:
        pass
    return {
        "policy": inp["policy"],
        "rules": inp["rules"],
        "chains": chains,
        "interfaces": _fw_detect_interfaces(),
        "network_cards": _fw_get_network_cards(),
        "detected_ports": {
            "web": web_port,
            "ssh": ssh_port,
            "wg": wg_port,
            "smb": [445, 139],
        },
        "iptables_save": raw_dump,
    }


def _fw_save():
    Path("/etc/iptables").mkdir(parents=True, exist_ok=True)
    saved = run(["iptables-save"])
    if saved.returncode == 0 and saved.stdout.strip():
        tmp_path = Path("/etc/iptables/rules.v4.tmp")
        tmp_path.write_text(saved.stdout, encoding="utf-8")
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, Path("/etc/iptables/rules.v4"))


def _validate_fw_chain(chain):
    c = (chain or "INPUT").strip().upper()
    if c not in ("INPUT", "OUTPUT", "FORWARD"):
        raise ValueError("Invalid firewall chain (expected INPUT, OUTPUT, or FORWARD).")
    return c


def _validate_fw_action(action):
    a = (action or "ACCEPT").strip().upper()
    if a not in ("ACCEPT", "DROP", "REJECT"):
        raise ValueError("Invalid firewall action (expected ACCEPT, DROP, or REJECT).")
    return a


def _validate_fw_comment(comment):
    c = re.sub(r"[^a-zA-Z0-9 _.:/()+-]", "", (comment or "").strip())
    return c[:64]


def _validate_fw_rule_params(proto, port, src_ip, iface="", action="ACCEPT", chain="INPUT", dst_ip="", comment=""):
    ch = _validate_fw_chain(chain)
    act = _validate_fw_action(action)
    p = (proto or "tcp").strip().lower()
    if p not in ("tcp", "udp", "tcp+udp", "icmp", "all"):
        raise ValueError("Invalid firewall protocol (expected tcp, udp, tcp+udp, icmp, or all).")
    port_s = (port or "").strip()
    if port_s == "":
        if p in ("tcp", "udp", "tcp+udp"):
            raise ValueError("Port is required for tcp/udp rules.")
    else:
        if p in ("all", "icmp"):
            raise ValueError("Port cannot be set when protocol is 'all' or 'icmp'.")
        m = re.match(r"^(\d{1,5})(?::(\d{1,5}))?$", port_s)
        if not m:
            raise ValueError("Invalid port or port range.")
        p1 = int(m.group(1))
        if not (1 <= p1 <= 65535):
            raise ValueError("Port out of range (1-65535).")
        if m.group(2) is not None:
            p2 = int(m.group(2))
            if not (1 <= p2 <= 65535) or p2 < p1:
                raise ValueError("Invalid port range.")
            port_s = f"{p1}:{p2}"
        else:
            port_s = str(p1)

    def _norm_ip(raw, label):
        s = (raw or "").strip()
        if s in ("", "any", "0.0.0.0/0"):
            return ""
        try:
            net = ipaddress.IPv4Network(s, strict=False)
            return str(net) if "/" in s else str(net.network_address)
        except ValueError:
            raise ValueError(f"Invalid IPv4/CIDR {label} address.")

    src_s = _norm_ip(src_ip, "source")
    dst_s = _norm_ip(dst_ip, "destination")
    if_s = (iface or "").strip()
    if if_s in ("", "*"):
        if_s = ""
    elif not re.match(r"^[a-zA-Z0-9_.-]{1,32}$", if_s):
        raise ValueError("Invalid network interface name.")
    cmt = _validate_fw_comment(comment)
    return p, port_s, src_s, if_s, act, ch, dst_s, cmt


def _build_fw_rule_spec(proto, port, src_ip, iface, action="ACCEPT", chain="INPUT", dst_ip="", comment=""):
    spec = ["-p", proto]
    if port and proto in ("tcp", "udp"):
        spec += ["--dport", port]
    if iface:
        spec += ["-o" if chain == "OUTPUT" else "-i", iface]
    if src_ip:
        spec += ["-s", src_ip]
    if dst_ip:
        spec += ["-d", dst_ip]
    if comment:
        spec += ["-m", "comment", "--comment", comment]
    spec += ["-j", action]
    return spec


def _fw_is_protected_rule(chain, raw_line):
    if chain != "INPUT":
        return False
    ssh_p = _fw_detect_ssh_port()
    web_p = _fw_detect_web_port()
    for p in {22, ssh_p, web_p}:
        if re.search(rf"\bdpt:{p}\b", raw_line) or re.search(rf"\bdports\s+[^\s]*\b{p}\b", raw_line):
            return True
    return False


def _fw_ensure_rule(chain, spec):
    chk = run(["iptables", "-C", chain] + spec)
    if chk.returncode != 0:
        r = run(["iptables", "-A", chain] + spec)
        if r.returncode != 0:
            raise RuntimeError((r.stderr or r.stdout or "iptables error").strip())


def _fw_apply_defaults(conn, profile="standard", wan_iface="", lan_iface=""):
    prof = (profile or "standard").strip().lower()
    if prof not in ("standard", "strict", "open", "gateway"):
        raise ValueError("Invalid firewall default profile (expected standard, strict, gateway, or open).")

    web_port = _fw_detect_web_port()
    ssh_port = _fw_detect_ssh_port()
    wg_port = _fw_detect_wg_port(conn)

    # Switch INPUT policy to ACCEPT first so flushing never disconnects active admin session
    run(["iptables", "-P", "INPUT", "ACCEPT"])
    run(["iptables", "-P", "OUTPUT", "ACCEPT"])
    run(["iptables", "-F", "INPUT"])

    # Always clear previous IsrBox Gateway NAT/FORWARD rules before applying the target profile
    try:
        _get_network_mod().remove_gateway_nat_rules()
    except Exception:
        pass

    if prof == "open":
        run(["iptables", "-P", "FORWARD", "ACCEPT"])
        _fw_save()
        log_audit(conn, "FW_DEFAULTS", "open", "Firewall disabled (LAN mode: INPUT/FORWARD ACCEPT)")
        return {"profile": "open", "web_port": web_port, "ssh_port": ssh_port, "wg_port": wg_port}

    # Core stateful & loopback rules (required for Firefox/noVNC, MariaDB, Mail, apt, updates)
    _fw_ensure_rule("INPUT", ["-i", "lo", "-m", "comment", "--comment", "IsrBox Loopback", "-j", "ACCEPT"])
    _fw_ensure_rule("INPUT", ["-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED", "-m", "comment", "--comment", "Established connections", "-j", "ACCEPT"])

    # In Gateway mode, trust the dedicated LAN interface (SMB, DHCP, DNS, Web, mDNS)
    if prof == "gateway" and lan_iface:
        _fw_ensure_rule("INPUT", ["-i", lan_iface, "-m", "comment", "--comment", "IsrBox Gateway LAN", "-j", "ACCEPT"])

    # Essential management & Web UI ports (never lock out!)
    _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", str(ssh_port), "-m", "comment", "--comment", "SSH Admin", "-j", "ACCEPT"])
    if ssh_port != 22:
        _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "22", "-m", "comment", "--comment", "SSH Fallback", "-j", "ACCEPT"])
    _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", str(web_port), "-m", "comment", "--comment", "IsrBox Web HTTPS", "-j", "ACCEPT"])

    # WireGuard VPN endpoint + tunnel interface + QuickConnect tunnel
    _fw_ensure_rule("INPUT", ["-p", "udp", "--dport", str(wg_port), "-m", "comment", "--comment", "WireGuard VPN", "-j", "ACCEPT"])
    _fw_ensure_rule("INPUT", ["-i", "wg0", "-m", "comment", "--comment", "WireGuard Tunnel", "-j", "ACCEPT"])
    _fw_ensure_rule("INPUT", ["-i", "wg-qc", "-m", "comment", "--comment", "IsrBox QuickConnect Tunnel", "-j", "ACCEPT"])
    try:
        qc_hub = _get_qc_mod().get_hub_status()
        if qc_hub.get("enabled"):
            _fw_ensure_rule("INPUT", ["-p", "udp", "--dport", str(int(qc_hub.get("wg_port") or 51821)), "-m", "comment", "--comment", "IsrBox QuickConnect Hub", "-j", "ACCEPT"])
            _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", str(int(qc_hub.get("https_port") or 443)), "-m", "comment", "--comment", "IsrBox QuickConnect HTTPS", "-j", "ACCEPT"])
    except Exception:
        pass

    # Samba SMB shares (in strict/gateway mode, NEVER exposed on public WAN!)
    if prof == "gateway":
        if not lan_iface:
            for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"):
                _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "445", "-s", cidr, "-m", "comment", "--comment", "Samba SMB LAN", "-j", "ACCEPT"])
                _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "139", "-s", cidr, "-m", "comment", "--comment", "Samba NetBIOS LAN", "-j", "ACCEPT"])
        if wan_iface and lan_iface and wan_iface != lan_iface:
            _get_network_mod().apply_gateway_nat(wan_iface, lan_iface, enable=True)
    elif prof == "strict":
        for cidr in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"):
            _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "445", "-s", cidr, "-m", "comment", "--comment", "Samba SMB LAN", "-j", "ACCEPT"])
            _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "139", "-s", cidr, "-m", "comment", "--comment", "Samba NetBIOS LAN", "-j", "ACCEPT"])
    else:
        _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "445", "-m", "comment", "--comment", "Samba SMB", "-j", "ACCEPT"])
        _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "139", "-m", "comment", "--comment", "Samba NetBIOS", "-j", "ACCEPT"])
        _fw_ensure_rule("INPUT", ["-p", "udp", "--dport", "137:138", "-m", "comment", "--comment", "Samba Discovery", "-j", "ACCEPT"])

    # ICMP Ping
    _fw_ensure_rule("INPUT", ["-p", "icmp", "--icmp-type", "echo-request", "-m", "comment", "--comment", "ICMP Ping", "-j", "ACCEPT"])

    # Now safely lock default INPUT policy to DROP
    r_pol = run(["iptables", "-P", "INPUT", "DROP"])
    if r_pol.returncode != 0:
        raise RuntimeError((r_pol.stderr or r_pol.stdout or "iptables policy error").strip())

    try:
        sync_wg_internet_firewall(conn)
    except Exception:
        pass

    _fw_save()
    log_audit(conn, "FW_DEFAULTS", prof, f"Applied IsrBox {prof} firewall defaults (Web:{web_port}, SSH:{ssh_port}, WG:{wg_port}, WAN:{wan_iface or '-'}, LAN:{lan_iface or '-'})")
    return {"profile": prof, "web_port": web_port, "ssh_port": ssh_port, "wg_port": wg_port}


def _fw_set_policy(conn, chain, policy):
    ch = _validate_fw_chain(chain)
    pol = (policy or "ACCEPT").strip().upper()
    if pol not in ("ACCEPT", "DROP"):
        raise ValueError("Invalid chain policy (expected ACCEPT or DROP).")
    if ch == "INPUT" and pol == "DROP":
        # Anti-lockout safety: guarantee loopback, established, SSH & Web UI before DROP
        web_port = _fw_detect_web_port()
        ssh_port = _fw_detect_ssh_port()
        _fw_ensure_rule("INPUT", ["-i", "lo", "-m", "comment", "--comment", "IsrBox Loopback", "-j", "ACCEPT"])
        _fw_ensure_rule("INPUT", ["-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED", "-m", "comment", "--comment", "Established connections", "-j", "ACCEPT"])
        _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", str(ssh_port), "-m", "comment", "--comment", "SSH Admin", "-j", "ACCEPT"])
        _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", str(web_port), "-m", "comment", "--comment", "IsrBox Web HTTPS", "-j", "ACCEPT"])
    r = run(["iptables", "-P", ch, pol])
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "iptables policy error").strip())
    _fw_save()
    log_audit(conn, "FW_POLICY", ch, f"Policy set to {pol}")


def _fw_move_rule(chain, rule_num, direction):
    ch = _validate_fw_chain(chain)
    idx = int(rule_num)
    if idx < 1:
        raise ValueError("Invalid rule number.")
    target_idx = idx - 1 if direction == "up" else idx + 1
    r_s = run(["iptables", "-S", ch])
    if r_s.returncode != 0:
        raise RuntimeError((r_s.stderr or r_s.stdout or "iptables error").strip())
    rule_lines = [ln for ln in (r_s.stdout or "").splitlines() if ln.startswith(f"-A {ch} ")]
    if idx > len(rule_lines) or target_idx < 1 or target_idx > len(rule_lines):
        return
    import shlex
    raw_spec = shlex.split(rule_lines[idx - 1])[2:]
    r_del = run(["iptables", "-D", ch, str(idx)])
    if r_del.returncode != 0:
        raise RuntimeError((r_del.stderr or r_del.stdout or "iptables delete error").strip())
    r_ins = run(["iptables", "-I", ch, str(target_idx)] + raw_spec)
    if r_ins.returncode != 0:
        # Roll back to original slot on error
        run(["iptables", "-I", ch, str(idx)] + raw_spec)
        raise RuntimeError((r_ins.stderr or r_ins.stdout or "iptables insert error").strip())
    _fw_save()


def _read_cpu_temp_c():
    cands = []
    try:
        for p in sorted(Path("/sys/class/thermal").glob("thermal_zone*/temp")):
            cands.append(p)
    except Exception:
        pass
    try:
        for p in sorted(Path("/sys/class/hwmon").glob("hwmon*/temp*_input")):
            cands.append(p)
    except Exception:
        pass
    for p in cands:
        try:
            raw = float(p.read_text(encoding="utf-8").strip())
            val = raw / 1000.0 if raw > 200 else raw
            if 1.0 <= val <= 125.0:
                return round(val, 1)
        except Exception:
            continue
    return None


def _collect_services_detail():
    specs = [
        ("smbd", "Samba (SMB)", "core", "📁"),
        ("nmbd", "Samba NetBIOS", "core", "📡"),
        ("apache2", "Apache HTTPS / WebDAV", "core", "🌐"),
        ("mariadb", "MariaDB (Database)", "core", "🗄️"),
        ("samba-manager-api.service", "IsrBox API", "core", "⚙️"),
        ("ssh", "SSH Server", "network", "🔑"),
        ("fail2ban", "Fail2ban", "network", "🛡️"),
        ("wg-quick@wg0", "WireGuard VPN", "network", "🔒"),
        ("wg-quick@wg-qc", "QuickConnect Tunnel", "network", "⚡"),
        ("wsdd-server", "Windows Discovery (WSDD)", "network", "🪟"),
        ("avahi-daemon", "mDNS Discovery (Avahi)", "network", "🍏"),
        ("dnsmasq", "DHCP & Local DNS (dnsmasq)", "network", "🧭"),
        ("coolwsd", "Collabora Office", "apps", "📊"),
        ("isrbox-wopi", "IsrBox WOPI", "apps", "📝"),
        ("samba-auto-backup.timer", "Auto Backup (Timer)", "apps", "💾"),
        ("isrbox-mail-queue.timer", "Mail & DAV Sync (Timer)", "apps", "📧"),
    ]
    units = [s[0] for s in specs]
    info_map = {}
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        res = run(["systemctl", "show", "--property=Id,LoadState,ActiveState,SubState", *units])
        if res.returncode == 0 and res.stdout:
            blocks = [b.strip() for b in res.stdout.strip().split("\n\n") if b.strip()]
            for idx, blk in enumerate(blocks):
                kv = {}
                for line in blk.splitlines():
                    if "=" in line:
                        k, v = line.split("=", 1)
                        kv[k.strip()] = v.strip()
                if idx < len(units):
                    info_map[units[idx]] = kv

    out = []
    for unit, label, grp_name, ico in specs:
        kv = info_map.get(unit, {})
        load_st = kv.get("LoadState", "unknown")
        act_st = kv.get("ActiveState", "unknown")
        sub_st = kv.get("SubState", "")
        if act_st == "active":
            led = "ok"
        elif load_st == "loaded" and act_st in ("inactive", "failed"):
            led = "err"
        else:
            led = "warn"
        out.append({
            "unit": unit,
            "label": label,
            "group": grp_name,
            "icon": ico,
            "load_state": load_st,
            "active_state": act_st,
            "sub_state": sub_st,
            "led": led,
        })
    return out


def get_system_monitoring(conn=None):
    import time
    def read_cpu():
        with open("/proc/stat") as f:
            vals = [int(x) for x in f.readline().split()[1:8]]
        idle = vals[3] + vals[4]
        return idle, sum(vals)

    cpu_pct = 0.0
    try:
        i1, t1 = read_cpu()
        time.sleep(0.15)
        i2, t2 = read_cpu()
        dt = t2 - t1
        cpu_pct = round((1.0 - (i2 - i1) / dt) * 100.0, 1) if dt > 0 else 0.0
    except Exception:
        pass

    cores = os.cpu_count() or 1
    l1 = 0.0
    try:
        l1, l5, l15 = os.getloadavg()
        load_str = f"{l1:.2f} / {l5:.2f} / {l15:.2f}"
    except Exception:
        load_str = "0.00 / 0.00 / 0.00"
    load_pct = min(100.0, round((l1 / max(1, cores)) * 100.0, 1))

    mem = {}
    try:
        with open("/proc/meminfo") as f:
            for line in f:
                k, v = line.split(":", 1)
                mem[k.strip()] = int(v.strip().split()[0])
    except Exception:
        pass
    mem_tot = mem.get("MemTotal", 0)
    mem_avail = mem.get("MemAvailable", mem.get("MemFree", 0))
    mem_used = max(0, mem_tot - mem_avail)
    mem_pct = round((mem_used / mem_tot) * 100, 1) if mem_tot > 0 else 0.0

    swap_tot = mem.get("SwapTotal", 0)
    swap_free = mem.get("SwapFree", 0)
    swap_used = max(0, swap_tot - swap_free)
    swap_pct = round((swap_used / swap_tot) * 100, 1) if swap_tot > 0 else 0.0

    data_path = "/"
    try:
        if conn is not None:
            st = get_settings(conn)
            cand = st.get("data_dir") or ""
            if cand and os.path.exists(cand):
                data_path = cand
    except Exception:
        pass
    disk_used_gb = disk_total_gb = disk_pct = 0.0
    disk_mount = "/"
    try:
        du = shutil.disk_usage(data_path)
        disk_total_gb = round(du.total / (1024 ** 3), 1)
        disk_used_gb = round(du.used / (1024 ** 3), 1)
        disk_pct = round((du.used / du.total) * 100.0, 1) if du.total > 0 else 0.0
        disk_mount = get_mount_pt(data_path) if "get_mount_pt" in globals() else data_path
    except Exception:
        pass

    root_used_gb = root_total_gb = root_pct = 0.0
    try:
        ru = shutil.disk_usage("/")
        root_total_gb = round(ru.total / (1024 ** 3), 1)
        root_used_gb = round(ru.used / (1024 ** 3), 1)
        root_pct = round((ru.used / ru.total) * 100.0, 1) if ru.total > 0 else 0.0
    except Exception:
        pass

    cpu_temp_c = _read_cpu_temp_c()

    proc_count = 0
    try:
        proc_count = sum(1 for name in os.listdir("/proc") if name.isdigit())
    except Exception:
        pass

    uptime_str = "—"
    try:
        with open("/proc/uptime") as f:
            secs = int(float(f.read().split()[0]))
        d, rem = divmod(secs, 86400)
        h, rem = divmod(rem, 3600)
        m, _ = divmod(rem, 60)
        uptime_str = f"{d}j {h}h {m}m" if d > 0 else f"{h}h {m}m"
    except Exception:
        pass

    sessions = []
    res_b = run(["smbstatus", "-b"])
    if res_b.returncode == 0:
        in_table = False
        for line in res_b.stdout.splitlines():
            s = line.strip()
            if s.startswith("---"):
                in_table = True
                continue
            if not in_table or not s:
                continue
            parts = s.split()
            if len(parts) >= 5 and parts[0].isdigit():
                sessions.append({
                    "pid": parts[0],
                    "user": parts[1],
                    "group": parts[2],
                    "machine": parts[3],
                    "protocol": parts[4]
                })

    shares = []
    res_s = run(["smbstatus", "-S"])
    if res_s.returncode == 0:
        in_table = False
        for line in res_s.stdout.splitlines():
            s = line.strip()
            if s.startswith("---"):
                in_table = True
                continue
            if not in_table or not s:
                continue
            parts = s.split()
            if len(parts) >= 4 and parts[1].isdigit():
                shares.append({
                    "service": parts[0],
                    "pid": parts[1],
                    "machine": parts[2],
                    "connected": " ".join(parts[3:8])
                })

    return {
        "cpu_pct": cpu_pct,
        "cores": cores,
        "load": load_str,
        "load1": round(l1, 2),
        "load_pct": load_pct,
        "cpu_temp_c": cpu_temp_c,
        "proc_count": proc_count,
        "ram_used_gb": round(mem_used / 1048576, 2),
        "ram_total_gb": round(mem_tot / 1048576, 2),
        "ram_pct": mem_pct,
        "swap_used_gb": round(swap_used / 1048576, 2),
        "swap_total_gb": round(swap_tot / 1048576, 2),
        "swap_pct": swap_pct,
        "disk_used_gb": disk_used_gb,
        "disk_total_gb": disk_total_gb,
        "disk_pct": disk_pct,
        "disk_mount": disk_mount,
        "root_disk_used_gb": root_used_gb,
        "root_disk_total_gb": root_total_gb,
        "root_disk_pct": root_pct,
        "services_detail": _collect_services_detail(),
        "network": get_network_stats(conn=conn),
        "perf": _collect_perf_monitoring(conn=conn),
        "uptime": uptime_str,
        "sessions": sessions,
        "shares": shares
    }


def _get_perf_mod():
    bdir = os.path.dirname(os.path.abspath(__file__))
    if bdir not in sys.path:
        sys.path.insert(0, bdir)
    import perf_manager as pm
    return pm


def _collect_perf_monitoring(conn=None):
    try:
        pm = _get_perf_mod()
        return {
            "server": pm.get_server_perf_status(conn=conn, use_cache=True),
            "db_pool": get_db_pool_stats(),
        }
    except Exception:
        return {"server": {}, "db_pool": get_db_pool_stats()}

def api_monitoring(conn):
    with conn.cursor() as cur:
        cur.execute("SELECT action, target, details, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS dt FROM audit_logs ORDER BY id DESC LIMIT 20")
        db_logs = cur.fetchall()
    return {
        "monitoring": get_system_monitoring(conn=conn),
        "logs": db_logs
    }

def api_backup_resolve_download(conn, backup_id, enc_password=""):
    with conn.cursor() as cur:
        cur.execute("SELECT name, archive_blob, conf_bytes, snap_base, snap_dir FROM backups WHERE id=%s", (int(backup_id),))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Archive not found.")
    base = os.path.basename(row["name"] or "backup")
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})", base)
    if m:
        fname = f"backup_{m.group(3)}-{m.group(2)}-{m.group(1)}_{m.group(4)}-{m.group(5)}.tar.gz"
    else:
        fname = re.sub(r"\.tar\.gz$", "", base) + ".tar.gz"
    _ensure_upload_tmp_dir()
    staged = os.path.join(UPLOAD_TMP_DIR, "bkp_" + os.urandom(12).hex() + ".tar.gz")

    bm = _get_backup_mod()
    snap_base = row.get("snap_base") or get_backup_dir(conn)
    snap_dir = row.get("snap_dir") or ""
    disk_bundle = os.path.join(snap_base, snap_dir, bm.SYS_SUBDIR, bm.BUNDLE_TAR_NAME) if snap_dir else ""
    if disk_bundle and os.path.isfile(disk_bundle):
        shutil.copy2(disk_bundle, staged)
    elif row.get("archive_blob"):
        blob = row["archive_blob"]
        if isinstance(blob, str):
            blob = blob.encode("latin-1")
        with open(staged, "wb") as f:
            f.write(blob)
    else:
        raise RuntimeError("Archive not found.")

    if enc_password:
        enc_staged = staged + ".enc"
        try:
            bm.encrypt_file_aes256(staged, enc_staged, enc_password)
        finally:
            try:
                os.unlink(staged)
            except OSError:
                pass
        staged = enc_staged
        fname = fname + ".enc"

    os.chown(staged, pwd.getpwnam("www-data").pw_uid, grp.getgrnam("www-data").gr_gid)
    os.chmod(staged, 0o640)
    return {"path": staged, "name": fname, "size": os.path.getsize(staged), "encrypted": bool(enc_password)}

def _sync_firefox_limits_from_db(conn, fm):
    if not os.path.isfile(fm.LIMITS_FILE):
        try:
            st = get_settings(conn)
            raw = st.get("firefox_limits", "")
            if raw:
                fm.save_firefox_limits(json.loads(raw))
        except Exception:
            pass

def _get_firefox_admin_overview(conn, user_names=None):
    try:
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import firefox_manager as fm
        _sync_firefox_limits_from_db(conn, fm)
        if user_names is None:
            with conn.cursor() as cur:
                cur.execute("SELECT username FROM smb_users ORDER BY username")
                user_names = [r["username"] for r in cur.fetchall()]
        return fm.firefox_admin_overview(user_names)
    except Exception as e:
        return {"ok": False, "error": str(e), "active_sessions": [], "users": [], "limits": {}}

def _get_sec_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import security_manager as sm
    return sm

def _load_security_settings(conn):
    sm = _get_sec_mod()
    st = get_settings(conn)
    raw = st.get("security_settings", "")
    if raw:
        try:
            return sm.sanitize_security_settings(json.loads(raw))
        except Exception:
            pass
    return sm.read_web_policy()

def _get_user_2fa_row(conn, username):
    with conn.cursor() as cur:
        cur.execute("SELECT username, secret, enabled, recovery_hashes, last_step FROM user_2fa WHERE username=%s", (username,))
        return cur.fetchone()

def _get_security_admin_overview(conn, user_names=None):
    try:
        sm = _get_sec_mod()
        cfg = _load_security_settings(conn)
        if not os.path.isfile(sm.WEB_POLICY_FILE):
            sm.write_web_policy(cfg)
        if user_names is None:
            with conn.cursor() as cur:
                cur.execute("SELECT username FROM smb_users ORDER BY username")
                user_names = [r["username"] for r in cur.fetchall()]
        tfa_map = {}
        with conn.cursor() as cur:
            cur.execute("SELECT username, enabled, recovery_hashes FROM user_2fa")
            for row in cur.fetchall():
                try:
                    rc_list = json.loads(row.get("recovery_hashes") or "[]")
                except Exception:
                    rc_list = []
                tfa_map[row["username"]] = {
                    "enabled": bool(row.get("enabled")),
                    "recovery_remaining": len(rc_list),
                }
        users_2fa = [
            {
                "username": u,
                "enabled": tfa_map.get(u, {}).get("enabled", False),
                "recovery_remaining": tfa_map.get(u, {}).get("recovery_remaining", 0),
            }
            for u in sorted(set(user_names))
        ]
        return {
            "ok": True,
            "settings": cfg,
            "tls": sm.get_tls_certificate_info(),
            "fail2ban": sm.get_fail2ban_status(),
            "recent_failures": sm.tail_auth_failures(20),
            "users_2fa": users_2fa,
        }
    except Exception as e:
        return {"ok": False, "error": str(e), "settings": {}, "tls": {}, "fail2ban": {}, "recent_failures": [], "users_2fa": []}

def api_status(conn):
    u_used, g_used = sync_system_to_db(conn)
    st = get_settings(conn)
    data_dir = get_data_dir(conn)
    bdir = get_backup_dir(conn)
    os.makedirs(bdir, exist_ok=True)
    mp = get_mount_pt(data_dir)
    total, used, free = shutil.disk_usage(data_dir) if os.path.exists(data_dir) else (0, 0, 0)
    b_total, b_used, b_free = shutil.disk_usage(bdir) if os.path.exists(bdir) else (0, 0, 0)

    with conn.cursor() as cur:
        cur.execute("SELECT username, quota_gb FROM smb_users ORDER BY username")
        db_users = cur.fetchall()
        cur.execute("SELECT group_name, quota_gb FROM smb_groups ORDER BY group_name")
        db_groups = cur.fetchall()
        cur.execute("SELECT group_name, username FROM smb_group_members")
        db_members = cur.fetchall()
        cur.execute(
            "SELECT id, name, backup_type, conf_bytes, snap_base, snap_dir, data_size, payload_json, "
            "note, locked, duration_sec, sha256, DATE_FORMAT(last_verified_at, '%Y-%m-%d %H:%i') AS verified_at, "
            "last_verify_ok, UNIX_TIMESTAMP(created_at) AS created_ts "
            "FROM backups ORDER BY id DESC"
        )
        db_backups = cur.fetchall()
        cur.execute("SELECT action, target, details, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i') AS dt FROM audit_logs ORDER BY id DESC LIMIT 20")
        db_logs = cur.fetchall()
        cur.execute("SELECT username, public_key, ip_address, enabled, internet_access FROM wg_peers ORDER BY username")
        db_wg_peers = cur.fetchall()

    mail_usage = {}
    try:
        script_dir = os.path.dirname(os.path.abspath(__file__))
        if script_dir not in sys.path:
            sys.path.insert(0, script_dir)
        import mail_cache as mc
        mail_usage = mc.get_mail_usage_by_user(conn, data_dir)
    except Exception:
        mail_usage = {}

    users = []
    for u in db_users:
        uname = u["username"]
        grps = [m["group_name"] for m in db_members if m["username"] == uname]
        q = u_used.get(uname, {"used_kb": 0, "hard_kb": u["quota_gb"] * 1048576})
        mu = mail_usage.get(uname, {})
        linux_bytes = int(q["used_kb"] or 0) * 1024
        att_on_dd = int(mu.get("att_on_data_dir_bytes") or 0)
        att_leg = int(mu.get("att_legacy_bytes") or 0)
        mail_db_b = int(mu.get("mail_db_bytes") or 0)
        files_b = max(0, linux_bytes - att_on_dd)
        mail_att_b = att_on_dd + att_leg
        mail_b = mail_db_b + mail_att_b
        total_used_kb = (files_b + mail_b) // 1024
        users.append({
            "name": uname,
            "groups": grps,
            "used_kb": total_used_kb,
            "files_kb": files_b // 1024,
            "mail_kb": mail_b // 1024,
            "mail_db_kb": mail_db_b // 1024,
            "mail_att_kb": mail_att_b // 1024,
            "hard_kb": q["hard_kb"],
        })

    groups = []
    for g in db_groups:
        gname = g["group_name"]
        mems = [m["username"] for m in db_members if m["group_name"] == gname]
        q = g_used.get(GROUP_PREFIX + gname, {"used_kb": 0, "hard_kb": g["quota_gb"] * 1048576})
        groups.append({"name": gname, "members": mems, "used_kb": q["used_kb"], "hard_kb": q["hard_kb"]})

    bm = _get_backup_mod()
    snap_paths_for_dedup = []
    backups = []
    for b in db_backups:
        pl = json.loads(b["payload_json"])
        v2 = pl.get("backup_v2") if isinstance(pl.get("backup_v2"), dict) else {}
        s_base = b["snap_base"] or bdir
        s_dir = b.get("snap_dir") or ""
        if s_dir:
            snap_paths_for_dedup.append(os.path.join(s_base, s_dir))
        backups.append({
            "id": b["id"],
            "name": format_backup_display_name(b["name"]),
            "is_auto": b["backup_type"] == "auto",
            "conf_kb": round(b["conf_bytes"] / 1024, 1),
            "data_size": b["data_size"],
            "snap_base": s_base,
            "saved_users": [x["username"] for x in pl.get("users", [])],
            "saved_groups": [x["group_name"] for x in pl.get("groups", [])],
            "is_v2": bool(v2.get("version", 0) >= 2),
            "has_db": bool(v2.get("has_db")),
            "db_size_kb": round(int(v2.get("db_size_bytes", 0)) / 1024, 1),
            "db_tables": int(v2.get("db_tables", 0)),
            "has_sys": bool(v2.get("has_system_config")),
            "components": list(v2.get("components", [])),
            "note": str(b.get("note") or ""),
            "locked": bool(b.get("locked")),
            "duration_sec": round(float(b.get("duration_sec") or 0), 1),
            "sha256": str(b.get("sha256") or v2.get("sha256") or ""),
            "verified_at": str(b.get("verified_at") or ""),
            "verify_ok": None if b.get("last_verify_ok") is None else bool(b.get("last_verify_ok")),
            "created_ts": int(b.get("created_ts") or 0),
        })

    try:
        backup_meta = {
            "dedup": bm.compute_dedup_stats(bdir, snap_paths_for_dedup),
            "offsite": bm.get_offsite_config(APP_DIR),
            "job": bm.read_job_progress(APP_DIR),
        }
    except Exception:
        backup_meta = {"dedup": {}, "offsite": {}, "job": {"running": False}}

    live_wg = get_wg_live_stats()
    _, srv_pub = ensure_wg_server_keys()
    wg_peers = []
    for wp in db_wg_peers:
        linfo = live_wg.get(wp["public_key"], {"endpoint": "", "handshake": 0, "rx": 0, "tx": 0})
        wg_peers.append({
            "username": wp["username"],
            "ip": wp["ip_address"],
            "enabled": bool(wp["enabled"]),
            "internet_access": bool(wp.get("internet_access", 0)),
            "endpoint": linfo["endpoint"],
            "handshake": linfo["handshake"],
            "rx": linfo["rx"],
            "tx": linfo["tx"]
        })

    used_pct = min(100, round((used / total) * 100)) if total > 0 else 0
    b_used_pct = min(100, round((b_used / b_total) * 100)) if b_total > 0 else 0
    wg_subnet = st.get("wg_subnet", DEFAULT_WG_SUBNET)
    bdir_mp = get_mount_pt(bdir)
    svc_states = [
        s.strip() == "active"
        for s in run(["systemctl", "is-active", "smbd", "wsdd-server", "avahi-daemon", "wg-quick@wg0"]).stdout.splitlines()
    ]
    while len(svc_states) < 4:
        svc_states.append(False)
    smbd_active, wsdd_active, avahi_active, wg_active = svc_states[:4]

    return {
        "version": get_local_version(),
        "hostname": run(["hostname"]).stdout.strip(),
        "ip": (run(["hostname", "-I"]).stdout.split() or [""])[0],
        "default_lang": st.get("default_lang", DEFAULT_UI_LANG),
        "admin_users": get_admin_users(conn),
        "services": {
            "smbd": smbd_active,
            "wsdd": wsdd_active,
            "avahi": avahi_active,
            "wg": wg_active
        },
        "disk": {
            "path": data_dir,
            "mount": mp,
            "total_gb": round(total / (1024**3), 1),
            "used_gb": round(used / (1024**3), 1),
            "free_gb": round(free / (1024**3), 1),
            "used_pct": used_pct
        },
        "backup_disk": {
            "path": bdir,
            "mount": bdir_mp,
            "total_gb": round(b_total / (1024**3), 1),
            "used_gb": round(b_used / (1024**3), 1),
            "free_gb": round(b_free / (1024**3), 1),
            "used_pct": b_used_pct
        },
        "backup_meta": backup_meta,
        "mounts": get_available_mounts(),
        "retention": {"count": int(st.get("retention_count", 10))},
        "schedule": {"days": st.get("sched_days", "*"), "time": st.get("sched_time", "02:30")},
        "wireguard": {
            "active": wg_active,
            "server_pub": srv_pub,
            "server_ip": f"{wg_subnet}.1",
            "subnet": wg_subnet,
            "endpoint": st.get("wg_endpoint", DEFAULT_WG_ENDPOINT),
            "port": st.get("wg_port", DEFAULT_WG_PORT),
            "allowed_ips": st.get("wg_allowed_ips", f"{wg_subnet}.0/24"),
            "dns": st.get("wg_dns", "1.1.1.1"),
            "peers": wg_peers
        },
        "users": users,
        "groups": groups,
        "backups": backups,
        "logs": db_logs,
        "monitoring": get_system_monitoring(conn=conn),
        "firewall": _fw_list_rules(conn),
        "firefox": (ff_ov := _get_firefox_admin_overview(conn, [u["name"] for u in users])),
        "security": (sec_ov := _get_security_admin_overview(conn, [u["name"] for u in users])),
        "webdav": _get_webdav_admin_overview(conn),
        "office": (off_ov := _get_office_admin_overview()),
        "ai": (ai_ov := _get_ai_admin_overview(conn)),
        "network": _get_network_mode_info(conn, st, sec_ov),
        "optional_modules": (opt_mods := _get_optional_modules_status(ff_ov, off_ov, ai_ov)),
        "app_store": _get_store_admin_overview(conn, opt_mods),
        "quickconnect": _get_qc_admin_overview(),
        "chat": _get_chat_admin_overview(conn),
        "user_limit": _get_user_limit_info(conn, len(users)),
    }


def _get_user_limit_info(conn, current_users=None):
    try:
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import pro_manager as pm
        return pm.get_user_limit_info(conn=conn, current_users=current_users)
    except Exception:
        cnt = int(current_users or 0)
        return {
            "edition": "free",
            "plan": "free",
            "plan_label": "IsrBox Free",
            "license_valid": False,
            "max_users": 10,
            "user_count": cnt,
            "remaining": max(0, 10 - cnt),
            "at_limit": cnt >= 10,
            "exceeded": cnt > 10,
            "upgrade_url": "https://isrgo.com/#pricing",
        }

def _get_chat_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import chat_manager as chm
    return chm

def _get_chat_admin_overview(conn):
    try:
        return _get_chat_mod().get_admin_overview(conn)
    except Exception:
        return {"ok": False, "config": {}, "peers": [], "stats": {"rooms": 0, "messages": 0, "outbox_pending": 0, "outbox_failed": 0}}

def _get_ai_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import ai_manager as aim
    return aim

def _get_ai_admin_overview(conn):
    try:
        return _get_ai_mod().get_ai_admin_status(conn)
    except Exception:
        return {"installed": False, "service_active": False, "reachable": False, "ready": False, "models": [], "catalog": [], "config": {}, "hardware": {}, "pull": {"running": False}}

def _get_store_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import app_store_manager as asm
    return asm

def _get_store_admin_overview(conn, opt_mods=None):
    try:
        return _get_store_mod().get_admin_store_overview(conn, opt_mods)
    except Exception:
        return {"apps": [], "enabled_count": 0, "restricted_count": 0, "total_count": 0}

def _get_webdav_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import webdav_manager as wm
    return wm

def _get_office_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import office_manager as om
    return om

def _get_qc_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import quickconnect_manager as qm
    return qm

def _get_qc_admin_overview():
    try:
        return _get_qc_mod().get_quickconnect_overview()
    except Exception:
        return {"hub": {"enabled": False, "active": False, "clients": []}, "client": {"enabled": False, "online": False}}

def _get_office_admin_overview():
    try:
        return _get_office_mod().get_office_status()
    except Exception:
        return {"installed": False, "enabled": False, "read_only": False, "ready": False}

def _get_network_mod():
    if BIN_DIR not in sys.path:
        sys.path.insert(0, BIN_DIR)
    import network_manager as nm
    return nm


def _load_network_config(conn, st=None, sec_ov=None):
    st = st if isinstance(st, dict) else get_settings(conn)
    nm = _get_network_mod()
    raw = {}
    if st.get("network_config"):
        try:
            raw = json.loads(st["network_config"])
        except Exception:
            raw = {}
    if not raw.get("mode"):
        saved_mode = str(st.get("network_mode") or "").strip().lower()
        if saved_mode in ("lan", "internet", "gateway"):
            raw["mode"] = saved_mode
        else:
            web_port = _fw_detect_web_port()
            tls_le = bool(((sec_ov or {}).get("tls") or {}).get("is_letsencrypt"))
            raw["mode"] = "internet" if (web_port == 443 or tls_le) else "lan"
    if not raw.get("domain"):
        pub_dom = str(st.get("public_domain") or "").strip()
        if not pub_dom:
            tls_sn = str(((sec_ov or {}).get("tls") or {}).get("server_name") or "").strip()
            if "." in tls_sn:
                pub_dom = tls_sn
        raw["domain"] = pub_dom
    if not raw.get("domain_type"):
        dom = str(raw.get("domain") or "").lower()
        if dom.endswith((".local", ".lan", ".home.arpa", ".internal")) or raw.get("mode") == "lan":
            raw["domain_type"] = "local"
        else:
            raw["domain_type"] = "internet"
    return nm.sanitize_network_config(raw)


def _get_network_mode_info(conn, st=None, sec_ov=None):
    st = st if isinstance(st, dict) else get_settings(conn)
    sm = _get_sec_mod()
    nm = _get_network_mod()
    web_port = _fw_detect_web_port()
    cfg = _load_network_config(conn, st, sec_ov)
    nics_info = nm.list_network_interfaces()
    if not cfg["wan_iface"] and nics_info.get("default_wan"):
        cfg["wan_iface"] = nics_info["default_wan"]
    if not cfg["lan_iface"]:
        for nic in nics_info.get("interfaces") or []:
            if nic["name"] != cfg["wan_iface"]:
                cfg["lan_iface"] = nic["name"]
                if not cfg["lan_cidr"] and nic.get("cidr"):
                    cfg["lan_cidr"] = nic["cidr"]
                break
    return {
        **cfg,
        "web_port": web_port,
        "lan_ip": sm.detect_lan_ipv4(),
        "public_domain": cfg["domain"],
        "wg_endpoint": st.get("wg_endpoint", DEFAULT_WG_ENDPOINT),
        "interfaces": nics_info.get("interfaces") or [],
        "default_wan": nics_info.get("default_wan") or "",
        "dnsmasq": nm.get_dnsmasq_status(),
        "local_ca": nm.get_local_ca_info(),
    }

def _get_optional_modules_status(ff_ov=None, off_ov=None, ai_ov=None):
    ff_installed = bool((ff_ov or {}).get("installed"))
    calibre_bin = shutil.which("ebook-convert") or ""
    off = off_ov if isinstance(off_ov, dict) else _get_office_admin_overview()
    ai_st = ai_ov if isinstance(ai_ov, dict) else {}
    ai_installed = bool(ai_st.get("installed")) or bool(shutil.which("ollama") or os.path.isfile("/usr/local/bin/ollama"))
    return {
        "firefox": {
            "installed": ff_installed,
            "enabled": bool(((ff_ov or {}).get("limits") or {}).get("enabled", True)),
        },
        "calibre": {
            "installed": bool(calibre_bin),
            "bin": calibre_bin,
        },
        "office": {
            "installed": bool(off.get("installed")),
            "enabled": bool(off.get("enabled")),
            "ready": bool(off.get("ready")),
        },
        "ai": {
            "installed": ai_installed,
            "enabled": bool((ai_st.get("config") or {}).get("enabled", False)),
            "ready": bool(ai_st.get("ready", False)),
        },
    }

def _sync_clock_if_needed():
    """Ensure system clock is synchronized so apt-get update never fails with 'InRelease is not valid yet'."""
    try:
        if shutil.which("timedatectl"):
            run(["timedatectl", "set-ntp", "true"])
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            run(["systemctl", "restart", "systemd-timesyncd"])
    except Exception:
        pass
    env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
    r_upd = subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
    if r_upd.returncode != 0 and "not valid yet" in ((r_upd.stderr or "") + (r_upd.stdout or "")).lower():
        try:
            hdr = subprocess.run(["curl", "-fsI", "--max-time", "10", "https://security.ubuntu.com"], capture_output=True, text=True, timeout=15)
            m = re.search(r"^Date:\s*(.+)$", hdr.stdout or "", re.I | re.M)
            if m:
                subprocess.run(["date", "-s", m.group(1).strip()], capture_output=True, text=True, timeout=10)
                r_upd = subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
        except Exception:
            pass
    return r_upd

def _install_optional_module(conn, module_name):
    mod = (module_name or "").strip().lower()
    if mod == "firefox":
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import firefox_manager as fm
        _sync_clock_if_needed()
        res = fm.firefox_install()
        log_audit(conn, "MODULE_INSTALL", "firefox", "Installed Firefox + TigerVNC/noVNC")
        return {"ok": True, "module": "firefox", "installed": True, "detail": res}
    elif mod == "calibre":
        r_upd = _sync_clock_if_needed()
        if r_upd.returncode != 0:
            raise RuntimeError(f"apt-get update failed: {(r_upd.stderr or r_upd.stdout)[-400:]}")
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        r_ins = subprocess.run(["apt-get", "install", "-y", "-qq", "calibre"], env=env, capture_output=True, text=True, timeout=600)
        if r_ins.returncode != 0:
            raise RuntimeError(f"Calibre installation failed: {(r_ins.stderr or r_ins.stdout)[-400:]}")
        ec = shutil.which("ebook-convert") or ""
        if not ec:
            raise RuntimeError("Calibre package finished but ebook-convert binary was not found.")
        log_audit(conn, "MODULE_INSTALL", "calibre", f"Installed Calibre ({ec})")
        return {"ok": True, "module": "calibre", "installed": True, "bin": ec}
    elif mod == "office":
        _sync_clock_if_needed()
        om = _get_office_mod()
        st = om.install_collabora_code()
        log_audit(conn, "MODULE_INSTALL", "office", "Installed & enabled Collabora Online (CODE)")
        return {"ok": True, "module": "office", "installed": bool(st.get("installed")), **st}
    elif mod == "ai":
        aim = _get_ai_mod()
        st = aim.install_ollama(conn, auto_pull_recommended=True)
        try:
            _get_store_mod().update_single_app_policy(conn, "ai", {"enabled": True})
        except Exception:
            pass
        log_audit(conn, "MODULE_INSTALL", "ai", "Installed & enabled Local AI (Ollama)")
        return {"ok": True, "module": "ai", "installed": bool(st.get("installed")), **st}
    raise ValueError(f"Unknown optional module: {module_name}")

def _apply_network_payload(conn, raw_payload):
    sm = _get_sec_mod()
    nm = _get_network_mod()
    prev_cfg = _load_network_config(conn)
    merged = dict(prev_cfg)
    if isinstance(raw_payload, dict):
        merged.update({k: v for k, v in raw_payload.items() if v is not None})
    cfg = nm.sanitize_network_config(merged)
    mode = cfg["mode"]

    cur_port = _fw_detect_web_port()
    port_raw = str((raw_payload or {}).get("web_port", "")).strip() if isinstance(raw_payload, dict) else ""
    if port_raw.isdigit():
        new_port = int(port_raw)
    else:
        new_port = 8088 if mode == "lan" else 443
    if new_port < 1 or new_port > 65535:
        raise ValueError("Invalid HTTPS port (1-65535).")

    dom = cfg["domain"]
    dom_type = cfg["domain_type"]
    req2fa = raw_payload.get("require_2fa_admins") if isinstance(raw_payload, dict) and "require_2fa_admins" in raw_payload else None
    want_local_ca = bool(raw_payload.get("issue_local_ca")) if isinstance(raw_payload, dict) else False

    # 1. Gateway static LAN interface configuration (when in gateway mode and LAN CIDR specified)
    lan_ip_from_cidr = ""
    if mode == "gateway":
        if not cfg["wan_iface"] or not cfg["lan_iface"] or cfg["wan_iface"] == cfg["lan_iface"]:
            nics = nm.list_network_interfaces()
            if not cfg["wan_iface"] and nics.get("default_wan"):
                cfg["wan_iface"] = nics["default_wan"]
            if not cfg["lan_iface"]:
                for nic in nics.get("interfaces") or []:
                    if nic["name"] != cfg["wan_iface"]:
                        cfg["lan_iface"] = nic["name"]
                        break
        if cfg["lan_iface"] and cfg["lan_cidr"]:
            nm.configure_lan_interface(cfg["lan_iface"], cfg["lan_cidr"])
            lan_ip_from_cidr = cfg["lan_cidr"].split("/")[0]
    else:
        # Disable DHCP when leaving Gateway mode (keep local DNS only if explicitly enabled)
        cfg["dhcp_enabled"] = False
        if not bool((raw_payload or {}).get("dns_enabled")):
            cfg["dns_enabled"] = False

    # 2. Enable WebDAV HTTPS in Internet & Gateway modes
    if mode in ("internet", "gateway"):
        try:
            wm = _get_webdav_mod()
            wm.apply_webdav_settings(enabled=True, read_only=False)
        except Exception:
            pass

    # 3. Update Apache port & optional ServerName (without reloading yet)
    ap_res = sm.update_apache_web_port(new_port, server_name=(dom or None))
    port_changed = bool(ap_res.get("port_changed"))

    # 4. Update Security policy (Fail2ban enabled on Internet/Gateway; optional 2FA)
    cur_cfg = _load_security_settings(conn)
    if mode in ("internet", "gateway"):
        cur_cfg["fail2ban_enabled"] = True
    if req2fa is not None:
        cur_cfg["require_2fa_admins"] = bool(req2fa)
    if dom and dom_type == "internet":
        cur_cfg["le_domain"] = dom
    clean_sec = sm.write_web_policy(cur_cfg)

    with conn.cursor() as cur:
        cur.execute("REPLACE INTO settings (k, v) VALUES ('security_settings', %s)", (json.dumps(clean_sec, ensure_ascii=False),))
        cur.execute("REPLACE INTO settings (k, v) VALUES ('network_mode', %s)", (mode,))
        cur.execute("REPLACE INTO settings (k, v) VALUES ('network_config', %s)", (json.dumps(cfg, ensure_ascii=False),))
        cur.execute("REPLACE INTO settings (k, v) VALUES ('public_domain', %s)", (dom,))
    sm.apply_apache_hardening(enable_hsts=bool(clean_sec.get("hsts_enabled")), reload_now=False)
    try:
        sm.configure_fail2ban(clean_sec)
    except Exception:
        pass

    # 5. Apply Firewall profile matching the 3 modes:
    #    - lan: NO firewall (open / ACCEPT all)
    #    - internet: strict firewall (INPUT DROP, SMB blocked on WAN)
    #    - gateway: strict WAN firewall + trusted LAN + NAT MASQUERADE
    if mode == "gateway":
        _fw_apply_defaults(conn, "gateway", wan_iface=cfg["wan_iface"], lan_iface=cfg["lan_iface"])
        tls_info = sm.get_tls_certificate_info()
        if tls_info.get("is_letsencrypt"):
            _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "80", "-m", "comment", "--comment", "Let's Encrypt ACME", "-j", "ACCEPT"])
            _fw_save()
    elif mode == "internet":
        _fw_apply_defaults(conn, "strict")
        tls_info = sm.get_tls_certificate_info()
        if tls_info.get("is_letsencrypt"):
            _fw_ensure_rule("INPUT", ["-p", "tcp", "--dport", "80", "-m", "comment", "--comment", "Let's Encrypt ACME", "-j", "ACCEPT"])
            _fw_save()
    else:
        _fw_apply_defaults(conn, "open")

    # 6. Configure DHCP + Local/Split DNS via dnsmasq
    lan_ip = lan_ip_from_cidr or sm.detect_lan_ipv4()
    dnsmasq_res = nm.configure_dnsmasq(cfg, lan_ip_fallback=lan_ip)

    # 7. Apply local domain Avahi / /etc/hosts mapping
    if dom:
        nm.apply_local_domain_avahi(dom, lan_ip=lan_ip)

    # 8. Optional Local Root CA server certificate signing
    ca_res = None
    if want_local_ca:
        extra_ips = [ip for ip in (lan_ip_from_cidr, lan_ip) if ip]
        ca_res = nm.issue_local_ca_server_cert(domain=dom, extra_ips=extra_ips)

    # 9. Sync UFW if active
    try:
        if shutil.which("ufw"):
            r_ufw = subprocess.run(["ufw", "status"], capture_output=True, text=True, timeout=10)
            if "Status: active" in (r_ufw.stdout or ""):
                subprocess.run(["ufw", "allow", f"{new_port}/tcp"], capture_output=True, timeout=10)
    except Exception:
        pass

    # 10. Update WireGuard endpoint host
    if mode in ("internet", "gateway"):
        wg_host = (dom if dom_type == "internet" and dom else "") or sm.detect_public_ipv4() or lan_ip
    else:
        wg_host = dom or lan_ip
    with conn.cursor() as cur:
        cur.execute("REPLACE INTO settings (k, v) VALUES ('wg_endpoint', %s)", (wg_host,))
    conn.commit()

    # 11. Schedule clean Apache reload/restart after JSON response completes
    sm.schedule_apache_reload(force_restart=(port_changed or bool(ca_res)))

    log_audit(conn, "NETWORK_MODE", mode.upper(), f"Mode={mode.upper()} port={cur_port}->{new_port} dom={dom or '-'} ({dom_type}) wan={cfg['wan_iface'] or '-'} lan={cfg['lan_iface'] or '-'} dhcp={cfg['dhcp_enabled']}")
    return {
        "ok": True,
        "mode": mode,
        "old_port": cur_port,
        "new_port": new_port,
        "port_changed": port_changed,
        "domain": dom,
        "domain_type": dom_type,
        "lan_ip": lan_ip,
        "wg_endpoint": wg_host,
        "dnsmasq": dnsmasq_res,
        "local_ca": ca_res,
    }


def _switch_network_mode(conn, target_mode, web_port_raw="", public_domain="", require_2fa_admins=None):
    payload = {
        "mode": (target_mode or "lan").strip().lower(),
        "web_port": web_port_raw,
        "domain": public_domain,
    }
    if require_2fa_admins is not None:
        payload["require_2fa_admins"] = bool(require_2fa_admins)
    return _apply_network_payload(conn, payload)

def _hash_webdav_app_password(raw_pw):
    import hashlib
    salt = os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", raw_pw.encode("utf-8"), salt, 120000, dklen=32)
    return f"pbkdf2${salt.hex()}${dk.hex()}"

def _generate_webdav_app_password():
    import secrets
    alphabet = "abcdefghjkmnpqrstuvwxyz23456789"
    parts = ["".join(secrets.choice(alphabet) for _ in range(5)) for _ in range(4)]
    return "-".join(parts)

def _get_webdav_admin_overview(conn):
    try:
        wm = _get_webdav_mod()
        st = wm.get_webdav_status()
    except Exception:
        st = {"enabled": False, "read_only": False, "active": False, "proxy_configured": False, "port": 8089, "url_path": "/webdav/"}
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT COUNT(*) AS c FROM webdav_app_passwords")
            row = cur.fetchone()
            st["app_passwords_total"] = int((row or {}).get("c", 0))
    except Exception:
        st["app_passwords_total"] = 0
    return st

def dispatch_command(argv, conn):
    cmd = argv[1] if len(argv) > 1 else ""

    if cmd == "--api-fw-add":
        proto_raw = argv[2] if len(argv) > 2 else "tcp"
        port_raw = argv[3] if len(argv) > 3 else ""
        src_raw = argv[4] if len(argv) > 4 else ""
        iface_raw = argv[5] if len(argv) > 5 else ""
        action_raw = argv[6] if len(argv) > 6 else "ACCEPT"
        chain_raw = argv[7] if len(argv) > 7 else "INPUT"
        dst_raw = argv[8] if len(argv) > 8 else ""
        comment_raw = argv[9] if len(argv) > 9 else ""
        proto, port, src_ip, iface, action, chain, dst_ip, comment = _validate_fw_rule_params(
            proto_raw, port_raw, src_raw, iface_raw, action_raw, chain_raw, dst_raw, comment_raw
        )
        protos = ["tcp", "udp"] if proto == "tcp+udp" else [proto]
        cur_count = len(_fw_parse_chain(chain).get("rules", []))
        for p_one in protos:
            spec = _build_fw_rule_spec(p_one, port, src_ip, iface, action, chain, dst_ip, comment)
            if action in ("DROP", "REJECT") and chain == "INPUT" and cur_count >= 2:
                ins_pos = str(min(3, cur_count + 1))
                cmd_fw = ["iptables", "-I", chain, ins_pos] + spec
            else:
                cmd_fw = ["iptables", "-A", chain] + spec
            r = run(cmd_fw)
            if r.returncode != 0:
                raise RuntimeError((r.stderr or r.stdout or "iptables error").strip())
            cur_count += 1
        _fw_save()
        log_audit(conn, "FW_ADD", f"{chain}:{action}", f"{proto} {port or '*'} if={iface or '*'} src={src_ip or '*'} {comment}".strip())
        return "OK"

    if cmd == "--api-fw-edit":
        fw_num = argv[2] if len(argv) > 2 else ""
        proto_raw = argv[3] if len(argv) > 3 else "tcp"
        port_raw = argv[4] if len(argv) > 4 else ""
        src_raw = argv[5] if len(argv) > 5 else ""
        iface_raw = argv[6] if len(argv) > 6 else ""
        action_raw = argv[7] if len(argv) > 7 else "ACCEPT"
        chain_raw = argv[8] if len(argv) > 8 else "INPUT"
        dst_raw = argv[9] if len(argv) > 9 else ""
        comment_raw = argv[10] if len(argv) > 10 else ""
        if not fw_num.isdigit() or int(fw_num) < 1:
            raise RuntimeError("Invalid rule number for fw-edit")
        proto, port, src_ip, iface, action, chain, dst_ip, comment = _validate_fw_rule_params(
            proto_raw, port_raw, src_raw, iface_raw, action_raw, chain_raw, dst_raw, comment_raw
        )
        if proto == "tcp+udp":
            proto = "tcp"
        rules_now = _fw_parse_chain(chain).get("rules", [])
        line_txt = next((x["raw"] for x in rules_now if x["num"] == fw_num), "")
        if not line_txt:
            raise RuntimeError("Firewall rule not found")
        if _fw_is_protected_rule(chain, line_txt):
            raise RuntimeError("Refusing to edit protected SSH or IsrBox Web UI rule")
        cmd_fw = ["iptables", "-R", chain, fw_num] + _build_fw_rule_spec(proto, port, src_ip, iface, action, chain, dst_ip, comment)
        r_rep = run(cmd_fw)
        if r_rep.returncode != 0:
            raise RuntimeError((r_rep.stderr or r_rep.stdout or "iptables error").strip())
        _fw_save()
        log_audit(conn, "FW_EDIT", f"{chain}#{fw_num}", f"{action} {proto} {port or '*'}")
        return "OK"

    if cmd == "--api-fw-del":
        fw_rule_num = argv[2] if len(argv) > 2 else ""
        chain_raw = argv[3] if len(argv) > 3 else "INPUT"
        chain = _validate_fw_chain(chain_raw)
        if not fw_rule_num.isdigit() or int(fw_rule_num) < 1:
            raise RuntimeError("Invalid rule number")
        chain_data = _fw_parse_chain(chain)
        line_txt = next((x["raw"] for x in chain_data["rules"] if x["num"] == fw_rule_num), "")
        if not line_txt:
            raise RuntimeError("Firewall rule not found")
        if chain == "INPUT" and chain_data.get("policy") == "DROP" and _fw_is_protected_rule(chain, line_txt):
            raise RuntimeError("Refusing to delete protected SSH or IsrBox Web UI rule while INPUT policy is DROP")
        r = run(["iptables", "-D", chain, fw_rule_num])
        if r.returncode != 0:
            raise RuntimeError((r.stderr or r.stdout or "iptables error").strip())
        _fw_save()
        log_audit(conn, "FW_DEL", f"{chain}#{fw_rule_num}", "Rule deleted")
        return "OK"

    if cmd == "--api-fw-policy":
        chain = argv[2] if len(argv) > 2 else "INPUT"
        policy = argv[3] if len(argv) > 3 else "ACCEPT"
        _fw_set_policy(conn, chain, policy)
        return "OK"

    if cmd == "--api-fw-move":
        chain = argv[2] if len(argv) > 2 else "INPUT"
        rule_num = argv[3] if len(argv) > 3 else ""
        direction = (argv[4] if len(argv) > 4 else "up").strip().lower()
        if not rule_num.isdigit() or direction not in ("up", "down"):
            raise RuntimeError("Invalid move parameters")
        _fw_move_rule(chain, rule_num, direction)
        return "OK"

    if cmd == "--api-fw-defaults":
        profile = argv[2] if len(argv) > 2 else "standard"
        res_def = _fw_apply_defaults(conn, profile)
        return json.dumps(res_def)

    if cmd == "--api-fw-zero":
        chain_raw = argv[2] if len(argv) > 2 else ""
        if chain_raw:
            ch = _validate_fw_chain(chain_raw)
            r = run(["iptables", "-Z", ch])
        else:
            r = run(["iptables", "-Z"])
        if r.returncode != 0:
            raise RuntimeError((r.stderr or r.stdout or "iptables error").strip())
        return "OK"

    ensure_schema(conn)
    if cmd == "--init-db":
        init_db(conn)
        return "OK"
    elif cmd == "--apply-timers":
        apply_systemd_timers(conn)
        return "OK"
    elif cmd == "--cron-backup":
        run_full_backup(conn, "auto")
        return "OK"
    elif cmd == "--cron-auto-update":
        return json.dumps(run_cron_auto_update(conn, manual=False))
    elif cmd == "--cron-ai-tasks":
        aim = _get_ai_mod()
        st_ai = aim.get_ai_admin_status(conn)
        if not st_ai.get("config", {}).get("enabled") or not st_ai.get("reachable"):
            return "SKIP_AI_DISABLED"
        tasks = aim.list_admin_tasks(conn)
        due = [t for t in tasks if aim.is_task_due(t)]
        if not due:
            return "NO_DUE_TASKS"
        snap = api_status(conn)
        def _save_cb(owner, rel_path, md_txt):
            b64 = base64.b64encode(md_txt.encode("utf-8")).decode("ascii")
            res = api_files_write(conn, owner, "home", rel_path, b64)
            return f"home/{res.get('rel') or rel_path}"
        ran = 0
        for t in due:
            try:
                aim.execute_admin_task(conn, t["id"], snap, save_file_cb=_save_cb, force=False)
                ran += 1
            except Exception as e:
                log_audit(conn, "AI_TASK_ERR", t.get("name", t["id"]), str(e)[:200])
        return f"OK ({ran} task(s))"
    elif cmd == "--api-auth":
        res = auth_samba_user(conn, argv[2], argv[3])
        if res.get("ok"):
            u_ok = res["user"]
            is_adm = bool(res.get("is_admin"))
            sec_cfg = _load_security_settings(conn)
            row_2fa = _get_user_2fa_row(conn, u_ok)
            has_2fa = bool(row_2fa and row_2fa.get("enabled"))
            res["requires_2fa"] = has_2fa
            must_setup = (bool(sec_cfg.get("require_2fa_all")) or (is_adm and bool(sec_cfg.get("require_2fa_admins")))) and not has_2fa
            res["force_2fa_setup"] = must_setup
        return json.dumps(res)
    elif cmd.startswith("--api-sec-"):
        sm = _get_sec_mod()
        if cmd == "--api-sec-log-fail":
            ip_s = argv[2] if len(argv) > 2 else "0.0.0.0"
            u_s = argv[3] if len(argv) > 3 else ""
            rsn = argv[4] if len(argv) > 4 else "invalid_credentials"
            return json.dumps(sm.log_auth_failure(ip_s, u_s, rsn))
        elif cmd == "--api-sec-2fa-status":
            u = argv[2]
            is_adm = (argv[3] == "1") if len(argv) > 3 else False
            sec_cfg = _load_security_settings(conn)
            row = _get_user_2fa_row(conn, u)
            en = bool(row and row.get("enabled"))
            try:
                rc_rem = len(json.loads((row or {}).get("recovery_hashes") or "[]")) if en else 0
            except Exception:
                rc_rem = 0
            req = bool(sec_cfg.get("require_2fa_all")) or (is_adm and bool(sec_cfg.get("require_2fa_admins")))
            return json.dumps({"ok": True, "enabled": en, "recovery_remaining": rc_rem, "required": req})
        elif cmd == "--api-sec-2fa-begin":
            u = argv[2]
            existing = _get_user_2fa_row(conn, u)
            if existing and existing.get("enabled"):
                return json.dumps({"ok": False, "error": "2FA is already enabled. Disable it first using your authenticator code."})
            secret = sm.totp_generate_secret()
            uri = sm.totp_provisioning_uri(u, secret, issuer="IsrBox")
            qr_svg = sm.generate_qr_svg(uri)
            with conn.cursor() as cur:
                cur.execute(
                    "REPLACE INTO user_2fa (username, secret, enabled, recovery_hashes, last_step) VALUES (%s, %s, 0, '[]', 0)",
                    (u, secret)
                )
            return json.dumps({"ok": True, "secret": secret, "uri": uri, "qr_svg": qr_svg})
        elif cmd == "--api-sec-2fa-confirm":
            u, code = argv[2], argv[3]
            row = _get_user_2fa_row(conn, u)
            if not row or not row.get("secret"):
                return json.dumps({"ok": False, "error": "No pending 2FA setup found. Start setup again."})
            ok, step = sm.totp_verify(row["secret"], code, last_step=0)
            if not ok:
                return json.dumps({"ok": False, "error": "Invalid 6-digit authenticator code."})
            plain_codes, hashes = sm.generate_recovery_codes(8)
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE user_2fa SET enabled=1, recovery_hashes=%s, last_step=%s WHERE username=%s",
                    (json.dumps(hashes), step, u)
                )
            log_audit(conn, "2FA_ENABLED", u, "TOTP 2FA enabled")
            try:
                _get_webdav_mod().touch_auth_epoch()
            except Exception:
                pass
            return json.dumps({"ok": True, "enabled": True, "recovery_codes": plain_codes})
        elif cmd == "--api-sec-2fa-verify":
            u, code = argv[2], argv[3]
            row = _get_user_2fa_row(conn, u)
            if not row or not row.get("enabled"):
                return json.dumps({"ok": True, "used_recovery": False})
            ok, step = sm.totp_verify(row["secret"], code, last_step=row.get("last_step", 0))
            if ok:
                with conn.cursor() as cur:
                    cur.execute("UPDATE user_2fa SET last_step=%s WHERE username=%s AND last_step < %s", (step, u, step))
                    if cur.rowcount != 1:
                        return json.dumps({"ok": False, "error": "2FA code already used. Wait for the next code."})
                return json.dumps({"ok": True, "used_recovery": False})
            try:
                hashes = json.loads(row.get("recovery_hashes") or "[]")
            except Exception:
                hashes = []
            matched, remaining = sm.verify_and_consume_recovery_code(code, hashes)
            if matched:
                with conn.cursor() as cur:
                    cur.execute("UPDATE user_2fa SET recovery_hashes=%s WHERE username=%s", (json.dumps(remaining), u))
                log_audit(conn, "2FA_RECOVERY_USED", u, f"Recovery code used ({len(remaining)} left)")
                return json.dumps({"ok": True, "used_recovery": True, "recovery_remaining": len(remaining)})
            return json.dumps({"ok": False, "error": "Invalid 2FA code or recovery code."})
        elif cmd == "--api-sec-2fa-disable":
            u, code = argv[2], argv[3]
            sec_cfg = _load_security_settings(conn)
            is_adm_u = u in get_admin_users(conn)
            if bool(sec_cfg.get("require_2fa_all")) or (is_adm_u and bool(sec_cfg.get("require_2fa_admins"))):
                return json.dumps({"ok": False, "error": "2FA is required by server security policy and cannot be disabled."})
            row = _get_user_2fa_row(conn, u)
            if not row or not row.get("enabled"):
                return json.dumps({"ok": True, "enabled": False})
            ok, _ = sm.totp_verify(row["secret"], code, last_step=row.get("last_step", 0))
            if not ok:
                try:
                    hashes = json.loads(row.get("recovery_hashes") or "[]")
                except Exception:
                    hashes = []
                ok, _ = sm.verify_and_consume_recovery_code(code, hashes)
            if not ok:
                return json.dumps({"ok": False, "error": "Invalid 2FA code. Cannot disable 2FA."})
            with conn.cursor() as cur:
                cur.execute("DELETE FROM user_2fa WHERE username=%s", (u,))
            log_audit(conn, "2FA_DISABLED", u, "TOTP 2FA disabled by user")
            return json.dumps({"ok": True, "enabled": False})
        elif cmd == "--api-sec-2fa-regen-codes":
            u, code = argv[2], argv[3]
            row = _get_user_2fa_row(conn, u)
            if not row or not row.get("enabled"):
                return json.dumps({"ok": False, "error": "2FA is not enabled."})
            ok, step = sm.totp_verify(row["secret"], code, last_step=row.get("last_step", 0))
            if not ok:
                return json.dumps({"ok": False, "error": "Invalid 6-digit authenticator code."})
            plain_codes, hashes = sm.generate_recovery_codes(8)
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE user_2fa SET recovery_hashes=%s, last_step=%s WHERE username=%s",
                    (json.dumps(hashes), step, u)
                )
            log_audit(conn, "2FA_REGEN_CODES", u, "Regenerated 8 recovery codes")
            return json.dumps({"ok": True, "recovery_codes": plain_codes})
        elif cmd == "--api-sec-2fa-admin-reset":
            u = argv[2]
            with conn.cursor() as cur:
                cur.execute("DELETE FROM user_2fa WHERE username=%s", (u,))
            log_audit(conn, "2FA_ADMIN_RESET", u, "2FA reset by administrator")
            return json.dumps({"ok": True, "username": u})
        elif cmd == "--api-sec-admin-status":
            return json.dumps(_get_security_admin_overview(conn))
        elif cmd == "--api-sec-set-settings":
            incoming = json.loads(argv[2]) if len(argv) > 2 else {}
            cur_cfg = _load_security_settings(conn)
            merged = dict(cur_cfg)
            merged.update(incoming)
            clean = sm.write_web_policy(merged)
            with conn.cursor() as cur:
                cur.execute(
                    "REPLACE INTO settings (k, v) VALUES ('security_settings', %s)",
                    (json.dumps(clean, ensure_ascii=False),)
                )
            sm.apply_apache_hardening(enable_hsts=bool(clean.get("hsts_enabled")))
            sm.configure_fail2ban(clean)
            log_audit(
                conn, "SECURITY_SETTINGS", "system",
                f"2fa_adm={clean['require_2fa_admins']} 2fa_all={clean['require_2fa_all']} idle={clean['session_idle_timeout_min']}m hsts={clean['hsts_enabled']} f2b={clean['fail2ban_enabled']}"
            )
            return json.dumps({"ok": True, "settings": clean})
        elif cmd == "--api-sec-apply-hardening":
            hsts = (argv[2] == "1") if len(argv) > 2 else False
            cur_cfg = _load_security_settings(conn)
            cur_cfg["hsts_enabled"] = hsts
            clean = sm.write_web_policy(cur_cfg)
            with conn.cursor() as cur:
                cur.execute(
                    "REPLACE INTO settings (k, v) VALUES ('security_settings', %s)",
                    (json.dumps(clean, ensure_ascii=False),)
                )
            res = sm.apply_apache_hardening(enable_hsts=hsts)
            log_audit(conn, "APACHE_HARDEN", "system", f"Applied TLS 1.2+/headers hardening (HSTS={hsts})")
            return json.dumps({"ok": True, **res})
        elif cmd == "--api-sec-letsencrypt":
            dom, em = argv[2], argv[3]
            mode = argv[4] if len(argv) > 4 else "standalone"
            res = sm.issue_letsencrypt_cert(dom, em, mode=mode)
            cur_cfg = _load_security_settings(conn)
            cur_cfg["le_domain"] = dom
            cur_cfg["le_email"] = em
            clean = sm.write_web_policy(cur_cfg)
            with conn.cursor() as cur:
                cur.execute(
                    "REPLACE INTO settings (k, v) VALUES ('security_settings', %s)",
                    (json.dumps(clean, ensure_ascii=False),)
                )
            log_audit(conn, "LETSENCRYPT_CERT", dom, f"Issued Let's Encrypt certificate ({mode})")
            return json.dumps(res)
        elif cmd == "--api-sec-f2b-unban":
            res = sm.unban_fail2ban_ip(argv[2], argv[3])
            log_audit(conn, "FAIL2BAN_UNBAN", argv[3], f"Unbanned from {argv[2]}")
            return json.dumps(res)
        elif cmd == "--api-sec-switch-mode":
            mode = argv[2] if len(argv) > 2 else "lan"
            port_s = argv[3] if len(argv) > 3 else ""
            dom_s = argv[4] if len(argv) > 4 else ""
            req2fa_raw = argv[5] if len(argv) > 5 else ""
            req2fa = None if req2fa_raw == "" else (req2fa_raw in ("1", "true", "yes"))
            res = _switch_network_mode(conn, mode, port_s, dom_s, req2fa)
            return json.dumps(res)
        elif cmd == "--api-sec-set-mode-meta":
            mode = (argv[2] if len(argv) > 2 else "lan").strip().lower()
            dom_s = (argv[3] if len(argv) > 3 else "").strip().lower()
            dom_type = (argv[4] if len(argv) > 4 else ("local" if mode == "lan" else "internet")).strip().lower()
            if mode not in ("lan", "internet", "gateway"):
                mode = "lan"
            if dom_type not in ("local", "internet"):
                dom_type = "local" if mode == "lan" else "internet"
            nm = _get_network_mod()
            cfg = _load_network_config(conn)
            cfg["mode"] = mode
            cfg["domain_type"] = dom_type
            if dom_s:
                cfg["domain"] = dom_s
            cfg = nm.sanitize_network_config(cfg)
            with conn.cursor() as cur:
                cur.execute("REPLACE INTO settings (k, v) VALUES ('network_mode', %s)", (mode,))
                cur.execute("REPLACE INTO settings (k, v) VALUES ('network_config', %s)", (json.dumps(cfg, ensure_ascii=False),))
                if dom_s:
                    cur.execute("REPLACE INTO settings (k, v) VALUES ('public_domain', %s)", (dom_s,))
            conn.commit()
            return json.dumps({"ok": True, "mode": mode, "public_domain": dom_s, "domain_type": dom_type})
        raise RuntimeError(f"Unknown security command: {cmd}")
    elif cmd.startswith("--api-net-"):
        nm = _get_network_mod()
        sm = _get_sec_mod()
        if cmd == "--api-net-apply":
            raw = json.loads(argv[2]) if len(argv) > 2 else {}
            res = _apply_network_payload(conn, raw)
            return json.dumps(res)
        elif cmd == "--api-net-dns-check":
            dom = argv[2] if len(argv) > 2 else ""
            res = nm.check_domain_dns(dom, public_ip=sm.detect_public_ipv4(), lan_ip=sm.detect_lan_ipv4())
            return json.dumps(res)
        elif cmd == "--api-net-local-ca-issue":
            cfg = _load_network_config(conn)
            dom = (argv[2] if len(argv) > 2 and argv[2].strip() else cfg.get("domain") or "").strip()
            lan_ip = (cfg.get("lan_cidr") or "").split("/")[0] or sm.detect_lan_ipv4()
            res = nm.issue_local_ca_server_cert(domain=dom, extra_ips=[lan_ip] if lan_ip else [])
            if dom:
                nm.apply_local_domain_avahi(dom, lan_ip=lan_ip)
            sm.schedule_apache_reload(force_restart=True)
            log_audit(conn, "LOCAL_CA_CERT", dom or "local", f"Signed Apache HTTPS cert with IsrBox Local Root CA ({res.get('cn')})")
            return json.dumps({"ok": True, **res, "local_ca": nm.get_local_ca_info()})
        elif cmd == "--api-net-local-ca-pem":
            return nm.read_local_ca_pem()
        raise RuntimeError(f"Unknown network command: {cmd}")
    elif cmd == "--api-module-install":
        mod_name = argv[2] if len(argv) > 2 else ""
        res = _install_optional_module(conn, mod_name)
        return json.dumps(res)
    elif cmd.startswith("--api-store-"):
        asm = _get_store_mod()
        if cmd == "--api-store-user-get":
            u = argv[2] if len(argv) > 2 else ""
            is_adm_u = u in get_admin_users(conn)
            return json.dumps({"ok": True, **asm.get_user_store_state(conn, u, is_admin=is_adm_u)})
        elif cmd == "--api-store-user-toggle":
            u = argv[2] if len(argv) > 2 else ""
            app_id = argv[3] if len(argv) > 3 else ""
            pin_flag = str(argv[4] if len(argv) > 4 else "1").strip().lower() in ("1", "true", "yes", "on")
            is_adm_u = u in get_admin_users(conn)
            st_u = asm.toggle_user_app_pin(conn, u, app_id, pin_flag, is_admin=is_adm_u)
            return json.dumps({"ok": True, **st_u})
        elif cmd == "--api-store-admin-get":
            return json.dumps({"ok": True, **asm.get_admin_store_overview(conn)})
        elif cmd == "--api-store-admin-save":
            app_id = argv[2] if len(argv) > 2 else ""
            patch = json.loads(argv[3]) if len(argv) > 3 else {}
            asm.update_single_app_policy(conn, app_id, patch)
            log_audit(conn, "STORE_APP_UPDATE", app_id, json.dumps({
                "enabled": patch.get("enabled"),
                "default_pinned": patch.get("default_pinned"),
                "access_mode": patch.get("access_mode"),
            }))
            return json.dumps({"ok": True, **asm.get_admin_store_overview(conn)})
        elif cmd == "--api-store-admin-bulk":
            preset = argv[2] if len(argv) > 2 else ""
            asm.apply_bulk_preset(conn, preset)
            log_audit(conn, "STORE_BULK", preset, f"Applied App Store preset '{preset}'")
            return json.dumps({"ok": True, **asm.get_admin_store_overview(conn)})
        raise RuntimeError(f"Unknown store command: {cmd}")
    elif cmd.startswith("--api-ai-"):
        aim = _get_ai_mod()
        asm = _get_store_mod()
        if cmd == "--api-ai-status":
            u = argv[2] if len(argv) > 2 else ""
            is_adm_u = u in get_admin_users(conn)
            u_store = asm.get_user_store_state(conn, u, is_admin=is_adm_u)
            allowed = "ai" in set(u_store.get("allowed_ids") or [])
            st_ai = aim.get_ai_admin_status(conn)
            convs = aim.list_conversations(conn, u) if (allowed and u) else []
            return json.dumps({
                "ok": True,
                "allowed": allowed,
                "installed": st_ai["installed"],
                "reachable": st_ai["reachable"],
                "ready": bool(allowed and st_ai["ready"]),
                "enabled": bool(st_ai["config"].get("enabled")),
                "active_model": st_ai["active_model"],
                "models": [m["name"] for m in st_ai["models"]],
                "hardware": st_ai["hardware"],
                "pull": st_ai["pull"],
                "conversations": convs,
            })
        elif cmd == "--api-ai-conv-get":
            u = argv[2] if len(argv) > 2 else ""
            cid = argv[3] if len(argv) > 3 else ""
            c = aim.get_conversation(conn, u, cid)
            if not c:
                raise RuntimeError("Conversation not found.")
            return json.dumps({"ok": True, "conversation": c})
        elif cmd == "--api-ai-conv-del":
            u = argv[2] if len(argv) > 2 else ""
            cid = argv[3] if len(argv) > 3 else ""
            aim.delete_conversation(conn, u, cid)
            return json.dumps({"ok": True, "conversations": aim.list_conversations(conn, u)})
        elif cmd == "--api-ai-prepare-chat":
            u = argv[2] if len(argv) > 2 else ""
            payload = json.loads(argv[3]) if len(argv) > 3 else {}
            is_adm_u = u in get_admin_users(conn)
            u_store = asm.get_user_store_state(conn, u, is_admin=is_adm_u)
            if "ai" not in set(u_store.get("allowed_ids") or []):
                raise RuntimeError("IsrBox AI is not enabled or authorized for your account.")
            st_ai = aim.get_ai_admin_status(conn)
            cfg = st_ai["config"]
            if not cfg.get("enabled"):
                raise RuntimeError("IsrBox AI is currently disabled by the administrator.")
            if not st_ai["reachable"]:
                raise RuntimeError("Local AI engine (Ollama) is not running. Start it in Administration → Local AI.")
            model_names = [m["name"] for m in st_ai["models"]]
            if not model_names:
                raise RuntimeError("No AI model installed yet. Download a model in Administration → Local AI.")
            req_model = str(payload.get("model") or "").strip()
            model = req_model if (req_model and req_model in model_names) else (st_ai["active_model"] or model_names[0])

            attached_text = ""
            attached_name = ""
            att_share = str(payload.get("share") or "").strip()
            att_rel = str(payload.get("rel") or "").strip()
            if att_share and att_rel:
                sh_key = normalize_share_key(att_share)
                info, base_real, target_path = resolve_safe_path(conn, u, sh_key, att_rel)
                if target_path == base_real or not os.path.isfile(target_path):
                    raise RuntimeError("Attached file not found.")
                _assert_user_can_read(u, info["group"], target_path)
                ext_res = aim.extract_text_from_file(target_path, max_chars=int(cfg.get("context_chars", 12000)))
                attached_text = ext_res["text"]
                attached_name = os.path.basename(target_path)

            conv_id = str(payload.get("conv_id") or "").strip()
            history = []
            if conv_id:
                conv = aim.get_conversation(conn, u, conv_id)
                if conv and isinstance(conv.get("messages"), list):
                    # Keep last 12 messages as context to stay fast on CPU
                    for m_it in conv["messages"][-12:]:
                        if m_it.get("role") in ("user", "assistant") and m_it.get("content"):
                            history.append({"role": m_it["role"], "content": str(m_it["content"])[:4000]})

            threads = int(cfg.get("cpu_threads") or 0) or int(st_ai["hardware"].get("recommended_threads") or 2)
            return json.dumps({
                "ok": True,
                "endpoint": st_ai["endpoint"],
                "model": model,
                "conv_id": conv_id,
                "system_prompt": cfg.get("system_prompt") or aim.DEFAULT_SYSTEM_PROMPT,
                "options": {
                    "num_thread": threads,
                    "num_predict": int(cfg.get("max_tokens") or 1024),
                    "temperature": float(cfg.get("temperature") or 0.4),
                },
                "history": history,
                "attached_text": attached_text,
                "attached_name": attached_name,
            })
        elif cmd == "--api-ai-save-turn":
            u = argv[2] if len(argv) > 2 else ""
            payload = json.loads(argv[3]) if len(argv) > 3 else {}
            res = aim.save_conversation_turn(
                conn,
                u,
                payload.get("conv_id", ""),
                payload.get("model", ""),
                payload.get("user_text", ""),
                payload.get("assistant_text", ""),
                payload.get("attachment_label", ""),
            )
            return json.dumps({"ok": True, "conversation": res, "conversations": aim.list_conversations(conn, u)})
        elif cmd == "--api-ai-admin-status":
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-admin-install":
            st_ai = aim.install_ollama(conn, auto_pull_recommended=True)
            try:
                asm.update_single_app_policy(conn, "ai", {"enabled": True})
            except Exception:
                pass
            log_audit(conn, "AI_INSTALL", "ollama", f"Installed local Ollama ({st_ai.get('active_model') or st_ai['hardware'].get('recommended_model')})")
            return json.dumps({"ok": True, **st_ai})
        elif cmd == "--api-ai-admin-start":
            aim.start_ollama_service()
            log_audit(conn, "AI_START", "ollama", "Started local Ollama service")
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-admin-stop":
            aim.stop_ollama_service()
            log_audit(conn, "AI_STOP", "ollama", "Stopped local Ollama service")
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-admin-save":
            patch = json.loads(argv[2]) if len(argv) > 2 else {}
            cfg = aim.save_ai_config(conn, patch)
            if "enabled" in patch:
                try:
                    asm.update_single_app_policy(conn, "ai", {"enabled": bool(cfg["enabled"])})
                except Exception:
                    pass
            log_audit(conn, "AI_CONFIG", cfg.get("mode", "local"), f"enabled={cfg.get('enabled')} model={cfg.get('default_model')}")
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-admin-pull":
            m_name = argv[2] if len(argv) > 2 else ""
            pst = aim.start_pull_model(conn, m_name)
            log_audit(conn, "AI_MODEL_PULL", m_name, "Started Ollama model download")
            return json.dumps({"ok": True, "pull": pst})
        elif cmd == "--api-ai-admin-pull-status":
            return json.dumps({"ok": True, "pull": aim.get_pull_state(), **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-admin-delete-model":
            m_name = argv[2] if len(argv) > 2 else ""
            aim.delete_model(conn, m_name)
            log_audit(conn, "AI_MODEL_DEL", m_name, "Deleted Ollama model")
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-task-save":
            owner = argv[2] if len(argv) > 2 else ""
            payload = json.loads(argv[3]) if len(argv) > 3 else {}
            aim.ensure_ai_tasks_timer(BIN_DIR)
            saved = aim.save_admin_task(conn, payload, default_owner=owner)
            log_audit(conn, "AI_TASK_SAVE", saved["name"], f"type={saved['task_type']} sched={saved['schedule_kind']}@{saved['schedule_time']}")
            return json.dumps({"ok": True, "task": saved, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-task-toggle":
            tid = argv[2] if len(argv) > 2 else ""
            en = str(argv[3] if len(argv) > 3 else "1").strip().lower() in ("1", "true", "yes", "on")
            t_upd = aim.toggle_admin_task(conn, tid, en)
            log_audit(conn, "AI_TASK_TOGGLE", tid, f"enabled={en}")
            return json.dumps({"ok": True, "task": t_upd, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-task-del":
            tid = argv[2] if len(argv) > 2 else ""
            aim.delete_admin_task(conn, tid)
            log_audit(conn, "AI_TASK_DEL", tid, "Deleted admin AI task")
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-task-run":
            tid = argv[2] if len(argv) > 2 else ""
            t_obj = aim.get_admin_task(conn, tid)
            if not t_obj:
                raise RuntimeError("Admin AI task not found.")
            st_now = aim.get_ai_admin_status(conn)
            if not st_now.get("reachable"):
                raise RuntimeError("Local AI engine (Ollama) is not running.")
            if not st_now.get("models"):
                raise RuntimeError("No AI model installed yet.")
            # Mark running immediately and execute in background thread so HTTP returns right away
            with conn.cursor() as cur:
                cur.execute("UPDATE ai_admin_tasks SET last_status='running', last_run_at=NOW() WHERE id=%s", (tid,))
            conn.commit()
            def _bg_worker(task_id):
                bg_conn = None
                try:
                    bg_conn = get_db()
                    snap = api_status(bg_conn)
                    def _save_cb(owner, rel_path, md_txt):
                        b64 = base64.b64encode(md_txt.encode("utf-8")).decode("ascii")
                        res_w = api_files_write(bg_conn, owner, "home", rel_path, b64)
                        return f"home/{res_w.get('rel') or rel_path}"
                    aim.execute_admin_task(bg_conn, task_id, snap, save_file_cb=_save_cb, force=True)
                    log_audit(bg_conn, "AI_TASK_RUN", task_id, "Manual admin AI task completed")
                except Exception as exc:
                    try:
                        if bg_conn:
                            err_txt = str(exc)[:400]
                            with bg_conn.cursor() as c2:
                                c2.execute("UPDATE ai_admin_tasks SET last_status='error' WHERE id=%s", (task_id,))
                                c2.execute(
                                    "INSERT INTO ai_admin_runs (id, task_id, task_name, task_type, status, model, summary, report_md, saved_path, duration_s, error_msg) "
                                    "VALUES (%s, %s, %s, %s, 'error', '', %s, %s, '', 0, %s)",
                                    (
                                        "airun_" + os.urandom(6).hex(),
                                        task_id,
                                        str(t_obj.get("name") or task_id),
                                        str(t_obj.get("task_type") or "server_briefing"),
                                        err_txt[:240],
                                        f"⚠️ Erreur lors de l'exécution de la tâche : `{err_txt}`",
                                        err_txt,
                                    ),
                                )
                            bg_conn.commit()
                            log_audit(bg_conn, "AI_TASK_ERR", task_id, err_txt[:200])
                    except Exception:
                        pass
                finally:
                    if bg_conn:
                        try:
                            bg_conn.close()
                        except Exception:
                            pass
            threading.Thread(target=_bg_worker, args=(tid,), daemon=True).start()
            return json.dumps({"ok": True, "started": True, **aim.get_ai_admin_status(conn)})
        elif cmd == "--api-ai-run-get":
            rid = argv[2] if len(argv) > 2 else ""
            run_obj = aim.get_admin_run(conn, rid)
            if not run_obj:
                raise RuntimeError("AI report not found.")
            return json.dumps({"ok": True, "run": run_obj})
        elif cmd == "--api-ai-run-del":
            rid = argv[2] if len(argv) > 2 else ""
            aim.delete_admin_run(conn, rid)
            return json.dumps({"ok": True, **aim.get_ai_admin_status(conn)})
        raise RuntimeError(f"Unknown AI command: {cmd}")
    elif cmd.startswith("--api-qc-"):
        qm = _get_qc_mod()
        if cmd == "--api-qc-status":
            return json.dumps({"ok": True, **qm.get_quickconnect_overview()})
        elif cmd == "--api-qc-hub-setup":
            bdom = argv[2] if len(argv) > 2 else ""
            hhost = argv[3] if len(argv) > 3 else ""
            hport = int(argv[4]) if len(argv) > 4 and str(argv[4]).isdigit() else 443
            wport = int(argv[5]) if len(argv) > 5 and str(argv[5]).isdigit() else 51821
            rl = int(argv[6]) if len(argv) > 6 and str(argv[6]).isdigit() else 0
            res = qm.hub_setup(bdom, hhost, hport, wport, rl)
            log_audit(conn, "QC_HUB_SETUP", f"*.{bdom}", f"host={hhost} https={hport} wg={wport} cap={rl}Mbps")
            return json.dumps({"ok": True, "hub": res})
        elif cmd == "--api-qc-hub-add":
            slug = argv[2] if len(argv) > 2 else ""
            lport = int(argv[3]) if len(argv) > 3 and str(argv[3]).isdigit() else 8088
            note = argv[4] if len(argv) > 4 else ""
            res = qm.hub_add_client(slug, lport, note)
            log_audit(conn, "QC_BOX_ADD", slug, f"fqdn={res['client']['fqdn']} ip={res['client']['tunnel_ip']}")
            return json.dumps(res)
        elif cmd == "--api-qc-hub-toggle":
            slug = argv[2] if len(argv) > 2 else ""
            en = (argv[3] != "0") if len(argv) > 3 else True
            res = qm.hub_toggle_client(slug, enable=en)
            log_audit(conn, "QC_BOX_TOGGLE", slug, f"enabled={en}")
            return json.dumps({"ok": True, "hub": res})
        elif cmd == "--api-qc-hub-del":
            slug = argv[2] if len(argv) > 2 else ""
            res = qm.hub_delete_client(slug)
            log_audit(conn, "QC_BOX_DEL", slug, "Removed QuickConnect box")
            return json.dumps({"ok": True, "hub": res})
        elif cmd == "--api-qc-hub-ssl":
            slug = argv[2] if len(argv) > 2 else ""
            em = argv[3] if len(argv) > 3 else ""
            res = qm.hub_issue_client_ssl(slug, em)
            log_audit(conn, "QC_BOX_SSL", slug, f"Issued Let's Encrypt cert ({em})")
            return json.dumps({"ok": True, "hub": res})
        elif cmd == "--api-qc-client-activate":
            code = argv[2] if len(argv) > 2 else ""
            res = qm.client_activate(code)
            # Trust proxy headers from the private 10.77.0.1 QuickConnect Hub so Fail2ban/rate-limit sees real client IPs
            try:
                sm = _get_sec_mod()
                cur_sec = _load_security_settings(conn)
                if not cur_sec.get("trust_proxy_headers"):
                    cur_sec["trust_proxy_headers"] = True
                    clean = sm.write_web_policy(cur_sec)
                    with conn.cursor() as cur:
                        cur.execute("REPLACE INTO settings (k, v) VALUES ('security_settings', %s)", (json.dumps(clean, ensure_ascii=False),))
                    conn.commit()
            except Exception:
                pass
            log_audit(conn, "QC_CLIENT_ON", res.get("fqdn") or "quickconnect", f"hub={res.get('hub_host')} ip={res.get('tunnel_ip')}")
            return json.dumps({"ok": True, "client": res})
        elif cmd == "--api-qc-client-deactivate":
            res = qm.client_deactivate()
            log_audit(conn, "QC_CLIENT_OFF", "quickconnect", "Disconnected QuickConnect tunnel")
            return json.dumps({"ok": True, "client": res})
        raise RuntimeError(f"Unknown quickconnect command: {cmd}")
    elif cmd.startswith("--api-webdav-"):
        wm = _get_webdav_mod()
        if cmd == "--api-webdav-status":
            u = argv[2] if len(argv) > 2 else ""
            st = wm.get_webdav_status()
            row_2fa = _get_user_2fa_row(conn, u) if u else None
            st["user_has_2fa"] = bool(row_2fa and row_2fa.get("enabled"))
            if u:
                with conn.cursor() as cur:
                    cur.execute(
                        "SELECT id, label, DATE_FORMAT(created_at, '%%Y-%%m-%%d %%H:%%i') AS created_at, "
                        "DATE_FORMAT(last_used_at, '%%Y-%%m-%%d %%H:%%i') AS last_used_at "
                        "FROM webdav_app_passwords WHERE username=%s ORDER BY id DESC",
                        (u,),
                    )
                    st["app_passwords"] = cur.fetchall()
            else:
                st["app_passwords"] = []
            return json.dumps({"ok": True, **st})
        elif cmd == "--api-webdav-set":
            en = (argv[2] == "1") if len(argv) > 2 else False
            ro = (argv[3] == "1") if len(argv) > 3 else False
            st = wm.apply_webdav_settings(enabled=en, read_only=ro)
            log_audit(conn, "WEBDAV_CONFIG", "system", f"enabled={en} read_only={ro}")
            return json.dumps({"ok": True, **st})
        elif cmd == "--api-webdav-app-pass-create":
            u = argv[2]
            lbl = re.sub(r"[\r\n\x00]", "", (argv[3] if len(argv) > 3 else "")).strip()[:80] or "WebDAV Device"
            with conn.cursor() as cur:
                cur.execute("SELECT COUNT(*) AS c FROM webdav_app_passwords WHERE username=%s", (u,))
                if int((cur.fetchone() or {}).get("c", 0)) >= 20:
                    return json.dumps({"ok": False, "error": "Maximum 20 App Passwords per user reached."})
                plain = _generate_webdav_app_password()
                thash = _hash_webdav_app_password(plain)
                cur.execute(
                    "INSERT INTO webdav_app_passwords (username, label, token_hash) VALUES (%s, %s, %s)",
                    (u, lbl, thash),
                )
                new_id = cur.lastrowid
            log_audit(conn, "WEBDAV_APPPASS_ADD", u, f"Created App Password '{lbl}'")
            return json.dumps({"ok": True, "id": new_id, "label": lbl, "password": plain})
        elif cmd == "--api-webdav-app-pass-revoke":
            u = argv[2]
            pid = int(argv[3])
            with conn.cursor() as cur:
                cur.execute("DELETE FROM webdav_app_passwords WHERE id=%s AND username=%s", (pid, u))
            wm.touch_auth_epoch()
            log_audit(conn, "WEBDAV_APPPASS_DEL", u, f"Revoked App Password #{pid}")
            return json.dumps({"ok": True})
        elif cmd == "--api-webdav-diag":
            return json.dumps({"ok": True, "diag": wm.diagnose_webdav()})
        raise RuntimeError(f"Unknown WebDAV command: {cmd}")
    elif cmd.startswith("--api-office-"):
        om = _get_office_mod()
        if cmd == "--api-office-status":
            return json.dumps({"ok": True, **om.get_office_status()})
        elif cmd == "--api-office-install":
            st = om.install_collabora_code()
            log_audit(conn, "OFFICE_INSTALL", "system", "Installed & enabled Collabora Online (CODE)")
            return json.dumps({"ok": True, **st})
        elif cmd == "--api-office-set":
            en = (argv[2] == "1") if len(argv) > 2 else False
            ro = (argv[3] == "1") if len(argv) > 3 else False
            mb = int(argv[4]) if len(argv) > 4 and str(argv[4]).isdigit() else None
            st = om.apply_office_settings(enabled=en, read_only=ro, max_file_mb=mb)
            log_audit(conn, "OFFICE_CONFIG", "system", f"enabled={en} read_only={ro} max_mb={st.get('max_file_mb')}")
            return json.dumps({"ok": True, **st})
        elif cmd == "--api-office-diag":
            return json.dumps({"ok": True, "diag": om.diagnose_office()})
        elif cmd == "--api-office-open":
            u = argv[2]
            share_key = argv[3]
            rel_path = argv[4]
            lang = argv[5] if len(argv) > 5 else "fr"
            st = om.get_office_status()
            if not st.get("enabled") or not st.get("installed"):
                return json.dumps({"ok": False, "error": "Collabora Office is not enabled or installed. Enable it in Admin -> Office."})
            if not st.get("coolwsd_active") or not st.get("wopi_active"):
                return json.dumps({"ok": False, "error": "Collabora Office service is not running. Check Admin -> Office -> Diagnose."})
            info, base_real, full_path = resolve_safe_path(conn, u, share_key, rel_path)
            raw_target = os.path.normpath(os.path.join(base_real, (rel_path or "").strip().lstrip("/")))
            if os.path.islink(raw_target) or os.path.islink(full_path) or not os.path.isfile(full_path):
                return json.dumps({"ok": False, "error": "File not found."})
            norm_rel = "" if full_path == base_real else os.path.relpath(full_path, base_real).replace(os.sep, "/")
            def _chk_read():
                with open(full_path, "rb"):
                    pass
            run_as_user_task(u, info.get("group"), _chk_read)
            fsize = os.path.getsize(full_path)
            max_b = int(st.get("max_file_mb", 100)) * 1024 * 1024
            if fsize > max_b:
                return json.dumps({"ok": False, "error": f"File exceeds maximum Office size ({st.get('max_file_mb', 100)} MB)."})
            fname = os.path.basename(full_path)
            ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
            if ext not in om.SUPPORTED_OFFICE_EXTS:
                return json.dumps({"ok": False, "error": f"Unsupported Office file format: .{ext}"})
            cool_path = om.get_cool_action_path(ext)
            if not cool_path:
                return json.dumps({"ok": False, "error": "Collabora Online discovery failed (coolwsd still starting? Try again in 5s)."})
            can_write = not bool(st.get("read_only"))
            fid, tok, ttl_ms = om.issue_wopi_token(u, info["key"], norm_rel, can_write=can_write)
            return json.dumps({
                "ok": True,
                "cool_path": cool_path,
                "wopi_src": f"http://127.0.0.1:{om.WOPI_PORT}/wopi/files/{fid}",
                "access_token": tok,
                "access_token_ttl": ttl_ms,
                "filename": fname,
                "ext": ext,
                "share": info["key"],
                "rel": norm_rel,
                "lang": lang,
                "read_only": not can_write,
            })
        elif cmd == "--api-office-create":
            u = argv[2]
            share_key = argv[3]
            parent_rel = argv[4]
            doc_type = (argv[5] if len(argv) > 5 else "docx").strip().lower().lstrip(".")
            raw_name = (argv[6] if len(argv) > 6 else "").strip()
            if doc_type not in ("docx", "xlsx", "pptx"):
                raise RuntimeError("Unsupported Office template type.")
            clean_base = re.sub(r"[/\\\x00:\*\?\"<>\|]+", "_", raw_name).strip(". ")
            if not clean_base:
                defaults = {"docx": "Document", "xlsx": "Tableur", "pptx": "Presentation"}
                clean_base = f"{defaults[doc_type]}_{datetime.datetime.now().strftime('%Y%m%d_%H%M%S')}"
            if not clean_base.lower().endswith("." + doc_type):
                clean_base = f"{clean_base}.{doc_type}"
            info, base_real, parent_dir = resolve_safe_path(conn, u, share_key, parent_rel)
            if not os.path.isdir(parent_dir):
                raise RuntimeError("Target folder does not exist.")
            norm_parent = "" if parent_dir == base_real else os.path.relpath(parent_dir, base_real).replace(os.sep, "/")
            target_path = os.path.join(parent_dir, clean_base)
            if os.path.exists(target_path):
                stem = clean_base[: -(len(doc_type) + 1)]
                clean_base = f"{stem}_{datetime.datetime.now().strftime('%H%M%S')}.{doc_type}"
                target_path = os.path.join(parent_dir, clean_base)
            raw_bytes = om.create_blank_office_bytes(doc_type)
            fmode = (0o664 if info.get("group") == "smbusers" else 0o660) if info.get("group") else 0o600
            def _write_new():
                flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0)
                fd = os.open(target_path, flags, fmode)
                with os.fdopen(fd, "wb") as fp:
                    fp.write(raw_bytes)
                os.chmod(target_path, fmode)
            run_as_user_task(u, info.get("group"), _write_new)
            new_rel = f"{norm_parent}/{clean_base}".lstrip("/")
            log_audit(conn, "OFFICE_CREATE", f"{info['key']}/{new_rel}", f"Created by {u}")
            return json.dumps({"ok": True, "share": info["key"], "rel": new_rel, "name": clean_base})
        raise RuntimeError(f"Unknown Office command: {cmd}")
    elif cmd == "--api-user-passwd":
        api_user_change_own_password(conn, argv[2], argv[3], argv[4])
        try:
            _get_webdav_mod().touch_auth_epoch()
        except Exception:
            pass
        return "OK"
    elif cmd == "--api-files-list":
        return json.dumps(api_files_list(conn, argv[2], argv[3], argv[4]))
    elif cmd == "--api-files-mkdir":
        api_files_mkdir(conn, argv[2], argv[3], argv[4], argv[5])
        return "OK"
    elif cmd == "--api-files-rename":
        api_files_rename(conn, argv[2], argv[3], argv[4], argv[5])
        return "OK"
    elif cmd == "--api-files-paste":
        api_files_paste(conn, argv[2], argv[3], argv[4], argv[5], argv[6], argv[7])
        return "OK"
    elif cmd == "--api-files-upload":
        api_files_upload(conn, argv[2], argv[3], argv[4], argv[5], argv[6])
        return "OK"
    elif cmd == "--api-files-delete":
        api_files_delete(conn, argv[2], argv[3], argv[4])
        return "OK"
    elif cmd == "--api-files-download":
        return json.dumps(api_files_resolve_download(conn, argv[2], argv[3], argv[4]))
    elif cmd == "--api-files-read":
        return json.dumps(api_files_read(conn, argv[2], argv[3], argv[4]))
    elif cmd == "--api-files-write":
        return json.dumps(api_files_write(conn, argv[2], argv[3], argv[4], argv[5]))
    elif cmd == "--api-epub-read":
        return json.dumps(api_epub_read(conn, argv[2], argv[3], argv[4]))
    elif cmd == "--api-epub-save":
        return json.dumps(api_epub_save(conn, argv[2], argv[3], argv[4], argv[5]))
    elif cmd == "--api-epub-convert":
        return json.dumps(api_epub_convert(conn, argv[2], argv[3], argv[4], argv[5], argv[6], argv[7]))
    elif cmd == "--api-epub-import":
        return json.dumps(api_epub_import(conn, argv[2], argv[3], argv[4]))
    elif cmd.startswith("--api-mail-") or cmd == "--run-mail-queue":
        script_dir = os.path.dirname(os.path.abspath(__file__))
        if script_dir not in sys.path:
            sys.path.insert(0, script_dir)
        import mail_helper as mh

        def _resolve_share_att(c, u, sh_k, sh_rel):
            info, base_real, target_p = resolve_safe_path(c, u, sh_k, sh_rel)
            if target_p == base_real or not os.path.isfile(target_p):
                raise RuntimeError(f"Share attachment not found: {sh_rel}")
            _assert_user_can_read(u, info["group"], target_p)
            return target_p, os.path.basename(target_p)

        if cmd == "--run-mail-queue":
            return json.dumps(mh.mail_process_queue(conn, username=None, resolve_share_file_fn=_resolve_share_att))
        elif cmd == "--api-mail-accounts":
            return json.dumps(mh.mail_list_accounts(conn, argv[2]))
        elif cmd == "--api-mail-account-save":
            return json.dumps(mh.mail_save_account(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-account-del":
            return json.dumps(mh.mail_delete_account(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-test":
            return json.dumps(mh.mail_test_connection(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-autoconfig":
            return json.dumps(mh.mail_autoconfig(argv[2]))
        elif cmd == "--api-mail-folders":
            return json.dumps(mh.mail_list_folders(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-folder-create":
            return json.dumps(mh.mail_create_folder(
                conn, argv[2], argv[3], argv[4],
                parent_folder=argv[5] if len(argv) > 5 else "",
            ))
        elif cmd == "--api-mail-folder-rename":
            return json.dumps(mh.mail_rename_folder(conn, argv[2], argv[3], argv[4], argv[5]))
        elif cmd == "--api-mail-folder-delete":
            return json.dumps(mh.mail_delete_folder(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-mail-folder-action":
            return json.dumps(mh.mail_folder_action(conn, argv[2], argv[3], argv[4], argv[5]))
        elif cmd == "--api-mail-messages":
            return json.dumps(mh.mail_list_messages(
                conn, argv[2], argv[3], argv[4],
                page=argv[5] if len(argv) > 5 else 1,
                limit=argv[6] if len(argv) > 6 else 30,
                query=argv[7] if len(argv) > 7 else "",
                filter_mode=argv[8] if len(argv) > 8 else "all",
                adv_json=argv[9] if len(argv) > 9 else "",
            ))
        elif cmd == "--api-mail-unified":
            return json.dumps(mh.mail_list_unified(
                conn, argv[2],
                page=argv[3] if len(argv) > 3 else 1,
                limit=argv[4] if len(argv) > 4 else 30,
                query=argv[5] if len(argv) > 5 else "",
                filter_mode=argv[6] if len(argv) > 6 else "all",
                adv_json=argv[7] if len(argv) > 7 else "",
            ))
        elif cmd == "--api-mail-unread-summary":
            return json.dumps(mh.mail_unread_summary(
                conn, argv[2],
                include_recent=(len(argv) > 3 and str(argv[3]) == "1"),
                resolve_share_file_fn=_resolve_share_att,
            ))
        elif cmd == "--api-mail-read":
            return json.dumps(mh.mail_read_message(conn, argv[2], argv[3], argv[4], argv[5]))
        elif cmd == "--api-mail-raw":
            return json.dumps(mh.mail_get_raw_eml(conn, argv[2], argv[3], argv[4], argv[5]))
        elif cmd == "--api-mail-eml-download":
            return json.dumps(mh.mail_stage_eml_download(conn, argv[2], argv[3], argv[4], argv[5]))
        elif cmd == "--api-mail-action":
            return json.dumps(mh.mail_message_action(
                conn, argv[2], argv[3], argv[4], argv[5], argv[6],
                argv[7] if len(argv) > 7 else ""
            ))
        elif cmd == "--api-mail-att-download":
            return json.dumps(mh.mail_stage_attachment_download(conn, argv[2], argv[3], argv[4], argv[5], argv[6]))
        elif cmd == "--api-mail-att-save":
            return json.dumps(mh.mail_save_attachment_to_share(
                conn, argv[2], argv[3], argv[4], argv[5], argv[6], argv[7], argv[8],
                resolve_safe_path, _write_staged_file_as_user
            ))
        elif cmd == "--api-mail-export-pdf":
            return json.dumps(mh.mail_export_pdf_to_share(
                conn, argv[2], argv[3], argv[4], argv[5], argv[6], argv[7],
                resolve_safe_path, _write_staged_file_as_user
            ))
        elif cmd == "--api-mail-unsubscribe-mailto":
            return json.dumps(mh.mail_unsubscribe_mailto(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-mail-templates":
            return json.dumps(mh.mail_list_templates(conn, argv[2]))
        elif cmd == "--api-mail-template-save":
            return json.dumps(mh.mail_save_template(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-template-del":
            return json.dumps(mh.mail_delete_template(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-tags":
            return json.dumps(mh.mail_list_tags(conn, argv[2]))
        elif cmd == "--api-mail-tag-save":
            return json.dumps(mh.mail_save_tag(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-tag-del":
            return json.dumps(mh.mail_delete_tag(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-msg-tag":
            return json.dumps(mh.mail_toggle_msg_tag(
                conn, argv[2], argv[3], argv[4], argv[5], argv[6],
                argv[7] if len(argv) > 7 else "toggle",
            ))
        elif cmd == "--api-mail-rules":
            return json.dumps(mh.mail_list_rules(conn, argv[2]))
        elif cmd == "--api-mail-rule-save":
            return json.dumps(mh.mail_save_rule(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-rule-del":
            return json.dumps(mh.mail_delete_rule(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-rules-apply":
            return json.dumps(mh.mail_apply_rules(
                conn, argv[2], argv[3], argv[4] if len(argv) > 4 else "INBOX"
            ))
        elif cmd == "--api-mail-scheduled":
            return json.dumps(mh.mail_list_scheduled(conn, argv[2]))
        elif cmd == "--api-mail-schedule-save":
            return json.dumps(mh.mail_schedule_send(conn, argv[2], argv[3], argv[4], argv[5], argv[6]))
        elif cmd == "--api-mail-schedule-cancel":
            return json.dumps(mh.mail_cancel_scheduled(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-snoozes":
            return json.dumps(mh.mail_snooze_list(conn, argv[2]))
        elif cmd == "--api-mail-snooze-save":
            return json.dumps(mh.mail_snooze_save(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-snooze-dismiss":
            return json.dumps(mh.mail_snooze_dismiss(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-contacts":
            import contacts_manager as cm
            return json.dumps(cm.contacts_list(conn, argv[2]))
        elif cmd == "--api-mail-contact-save":
            import contacts_manager as cm
            return json.dumps(cm.contact_save(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-contact-del":
            return json.dumps(mh.mail_delete_contact(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-contacts-bulk":
            import contacts_manager as cm
            return json.dumps(cm.contacts_bulk_action(conn, argv[2], argv[3], argv[4], argv[5] if len(argv) > 5 else ""))
        elif cmd == "--api-mail-contacts-dups":
            import contacts_manager as cm
            return json.dumps(cm.contacts_find_duplicates(conn, argv[2]))
        elif cmd == "--api-mail-contacts-merge":
            import contacts_manager as cm
            return json.dumps(cm.contacts_merge(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-contacts-sync-bdays":
            import contacts_manager as cm
            return json.dumps(cm.contacts_sync_birthdays(conn, argv[2]))
        elif cmd == "--api-mail-contacts-discover":
            import contacts_manager as cm
            return json.dumps(cm.contacts_discover_from_mail(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-contacts-import-csv":
            import contacts_manager as cm
            return json.dumps(cm.contacts_import_csv(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-carddav-list":
            import contacts_manager as cm
            return json.dumps(cm.carddav_list_accounts(conn, argv[2]))
        elif cmd == "--api-mail-carddav-save":
            import contacts_manager as cm
            return json.dumps(cm.carddav_save_account(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-carddav-del":
            import contacts_manager as cm
            return json.dumps(cm.carddav_delete_account(conn, argv[2], argv[3], delete_contacts=(len(argv) > 4 and str(argv[4]) == "1")))
        elif cmd == "--api-mail-carddav-test":
            import contacts_manager as cm
            return json.dumps(cm.carddav_test_connection(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-carddav-sync":
            import contacts_manager as cm
            return json.dumps(cm.carddav_sync_account(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-carddav-srv-list":
            import contacts_manager as cm
            return json.dumps(cm.carddav_server_list(conn, argv[2]))
        elif cmd == "--api-mail-carddav-srv-put":
            import contacts_manager as cm
            return json.dumps(cm.carddav_server_put(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-mail-carddav-srv-del":
            import contacts_manager as cm
            return json.dumps(cm.carddav_server_delete(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-contact-qr":
            import contacts_manager as cm
            return json.dumps(cm.contact_qr_svg(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-events":
            import calendar_manager as calm
            return json.dumps(calm.events_list(
                conn, argv[2],
                argv[3] if len(argv) > 3 else "",
                argv[4] if len(argv) > 4 else "",
            ))
        elif cmd == "--api-mail-event-save":
            import calendar_manager as calm
            return json.dumps(calm.event_save(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-event-move":
            import calendar_manager as calm
            return json.dumps(calm.event_move(conn, argv[2], argv[3], argv[4], argv[5] if len(argv) > 5 else ""))
        elif cmd == "--api-mail-event-del":
            import calendar_manager as calm
            return json.dumps(calm.event_delete(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-event-invite":
            import calendar_manager as calm
            return json.dumps(calm.event_send_invite(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-mail-calendar-reminders":
            import calendar_manager as calm
            return json.dumps(calm.calendar_reminders_due(conn, argv[2]))
        elif cmd == "--api-mail-tasks":
            import calendar_manager as calm
            return json.dumps(calm.tasks_list(conn, argv[2]))
        elif cmd == "--api-mail-task-save":
            import calendar_manager as calm
            return json.dumps(calm.task_save(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-task-toggle":
            import calendar_manager as calm
            return json.dumps(calm.task_toggle(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-task-del":
            import calendar_manager as calm
            return json.dumps(calm.task_delete(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-caldav-list":
            import calendar_manager as calm
            return json.dumps(calm.caldav_list_accounts(conn, argv[2]))
        elif cmd == "--api-mail-caldav-save":
            import calendar_manager as calm
            return json.dumps(calm.caldav_save_account(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-caldav-del":
            import calendar_manager as calm
            return json.dumps(calm.caldav_delete_account(conn, argv[2], argv[3], delete_events=(len(argv) > 4 and str(argv[4]) == "1")))
        elif cmd == "--api-mail-caldav-test":
            import calendar_manager as calm
            return json.dumps(calm.caldav_test_connection(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-caldav-sync":
            import calendar_manager as calm
            return json.dumps(calm.caldav_sync_account(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-caldav-srv-list":
            import calendar_manager as calm
            return json.dumps(calm.caldav_server_list(conn, argv[2]))
        elif cmd == "--api-mail-caldav-srv-put":
            import calendar_manager as calm
            return json.dumps(calm.caldav_server_put(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-mail-caldav-srv-del":
            import calendar_manager as calm
            return json.dumps(calm.caldav_server_delete(conn, argv[2], argv[3]))
        elif cmd in ("--api-mail-send", "--api-mail-draft"):
            return json.dumps(mh.mail_send_or_draft(
                conn, argv[2], argv[3], argv[4], argv[5],
                is_draft=(cmd == "--api-mail-draft"),
                resolve_share_file_fn=_resolve_share_att
            ))
        elif cmd == "--api-mail-cache-status":
            return json.dumps(mh.mail_cache_status(conn, argv[2]))
        elif cmd == "--api-mail-cache-config":
            return json.dumps(mh.mail_cache_config(conn, argv[2], argv[3]))
        elif cmd == "--api-mail-cache-sync":
            return json.dumps(mh.mail_cache_sync(
                conn, argv[2],
                account_id=argv[3] if len(argv) > 3 else 0,
                full=(len(argv) > 4 and str(argv[4]) == "1"),
                resolve_share_file_fn=_resolve_share_att,
            ))
        elif cmd == "--api-mail-cache-purge":
            return json.dumps(mh.mail_cache_purge(
                conn, argv[2],
                account_id=argv[3] if len(argv) > 3 else 0,
            ))
        elif cmd == "--api-mail-offline-queue-op":
            return json.dumps(mh.mail_offline_queue_op(
                conn, argv[2], argv[3], argv[4],
                resolve_share_file_fn=_resolve_share_att,
            ))
        raise RuntimeError(f"Unknown mail command: {cmd}")
    elif cmd.startswith("--api-chat-"):
        chm = _get_chat_mod()
        if cmd == "--api-chat-directory":
            return json.dumps(chm.get_directory(conn, argv[2]))
        elif cmd == "--api-chat-rooms":
            return json.dumps(chm.list_rooms(conn, argv[2]))
        elif cmd == "--api-chat-unread":
            return json.dumps(chm.get_unread_summary(conn, argv[2]))
        elif cmd == "--api-chat-create-dm":
            return json.dumps(chm.create_dm_room(conn, argv[2], argv[3], int(argv[4]) if len(argv) > 4 else 0))
        elif cmd == "--api-chat-create-group":
            d_g = json.loads(argv[3] if len(argv) > 3 else "{}")
            return json.dumps(chm.create_group_room(
                conn, argv[2],
                name=d_g.get("name", ""),
                member_addrs=d_g.get("members", []),
                description=d_g.get("description", ""),
                samba_group=d_g.get("samba_group", ""),
            ))
        elif cmd == "--api-chat-messages":
            return json.dumps(chm.fetch_messages(
                conn, argv[2], argv[3],
                after_id=argv[4] if len(argv) > 4 else 0,
                limit=argv[5] if len(argv) > 5 else 80,
                query=argv[6] if len(argv) > 6 else "",
            ))
        elif cmd == "--api-chat-send":
            u = argv[2]
            d_s = json.loads(argv[3] if len(argv) > 3 else "{}")
            st_p = str(d_s.get("staged_path") or "")
            att_n = str(d_s.get("att_name") or "")
            att_m = str(d_s.get("att_mime") or "")
            if st_p:
                base_tmp = os.path.realpath(UPLOAD_TMP_DIR)
                real_st = os.path.realpath(st_p)
                if not real_st.startswith(base_tmp + os.sep) or not os.path.isfile(real_st):
                    raise RuntimeError("Invalid staged upload.")
                st_p = real_st
            elif d_s.get("share_key") and d_s.get("share_rel"):
                info, base_real, target_p = resolve_safe_path(conn, u, str(d_s["share_key"]), str(d_s["share_rel"]))
                if target_p == base_real or not os.path.isfile(target_p):
                    raise RuntimeError("Fichier partagé introuvable.")
                _assert_user_can_read(u, info["group"], target_p)
                st_p = target_p
                att_n = os.path.basename(target_p)
            return json.dumps(chm.send_message(
                conn, u, d_s.get("room_id", 0), d_s.get("body", ""),
                reply_to_id=d_s.get("reply_to_id", 0),
                staged_att_path=st_p, att_orig_name=att_n, att_mime=att_m,
            ))
        elif cmd == "--api-chat-att-download":
            return json.dumps(chm.stage_chat_attachment_download(conn, argv[2], argv[3]))
        elif cmd == "--api-chat-react":
            return json.dumps(chm.toggle_reaction(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-chat-del-msg":
            return json.dumps(chm.delete_message(conn, argv[2], argv[3]))
        elif cmd == "--api-chat-mute":
            return json.dumps(chm.toggle_room_mute(conn, argv[2], argv[3], str(argv[4]) == "1"))
        elif cmd == "--api-chat-leave":
            return json.dumps(chm.leave_or_delete_room(conn, argv[2], argv[3]))
        elif cmd == "--api-chat-fed-inbound":
            return json.dumps(chm.handle_inbound_federation(conn, argv[2], argv[3], argv[4], argv[5]))
        elif cmd == "--api-chat-admin-save":
            cfg = chm.save_server_config(conn, argv[2])
            log_audit(conn, "CHAT_CONFIG", cfg.get("display_name", ""), f"fed={cfg.get('federation_enabled')} url={cfg.get('public_url')}")
            return json.dumps({"ok": True, "config": cfg})
        elif cmd == "--api-chat-admin-pair-gen":
            res = chm.create_pairing_code(conn, argv[2] if len(argv) > 2 else "admin")
            log_audit(conn, "CHAT_PAIR_GEN", argv[2] if len(argv) > 2 else "admin", "Generated 30-min pairing code")
            return json.dumps(res)
        elif cmd == "--api-chat-admin-pair-accept":
            ov_url = argv[3] if len(argv) > 3 else ""
            res = chm.accept_pairing_code_outbound(conn, argv[2], override_url=ov_url)
            log_audit(conn, "CHAT_PAIR_ACCEPT", res.get("peer_name", ""), res.get("peer_url", ""))
            return json.dumps(res)
        elif cmd == "--api-chat-admin-peer-ping":
            return json.dumps(chm.ping_and_sync_peer(conn, argv[2]))
        elif cmd == "--api-chat-admin-peer-toggle":
            en = str(argv[3]) == "1"
            chm.toggle_peer(conn, argv[2], en)
            log_audit(conn, "CHAT_PEER_TOGGLE", f"id={argv[2]}", f"enabled={en}")
            return "OK"
        elif cmd == "--api-chat-admin-peer-del":
            chm.delete_peer(conn, argv[2])
            log_audit(conn, "CHAT_PEER_DEL", f"id={argv[2]}", "Removed federated peer")
            return "OK"
        elif cmd == "--api-chat-admin-flush":
            return json.dumps(chm.flush_federation_outbox(conn, limit=50))
        elif cmd == "--api-chat-nat-pull":
            force_all = len(argv) > 2 and str(argv[2]) == "1"
            return json.dumps(chm.pull_from_peers(conn, force_all=force_all, limit=30))
        raise RuntimeError(f"Unknown chat command: {cmd}")
    elif cmd.startswith("--api-notes-"):
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import notes_manager as nm
        if cmd == "--api-notes-workspace":
            return json.dumps(nm.list_workspace(conn, argv[2]))
        elif cmd == "--api-notes-stickies":
            return json.dumps(nm.list_sticky_notes(conn, argv[2]))
        elif cmd == "--api-notes-nb-save":
            return json.dumps(nm.save_notebook(conn, argv[2], argv[3]))
        elif cmd == "--api-notes-nb-del":
            return json.dumps(nm.delete_notebook(conn, argv[2], argv[3]))
        elif cmd == "--api-notes-save":
            return json.dumps(nm.save_note(conn, argv[2], argv[3]))
        elif cmd == "--api-notes-check-toggle":
            return json.dumps(nm.toggle_checklist_item(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-notes-sticky-pos":
            return json.dumps(nm.update_sticky_pos(conn, argv[2], argv[3], argv[4], argv[5], argv[6], argv[7]))
        elif cmd == "--api-notes-action":
            return json.dumps(nm.note_action(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-notes-share":
            return json.dumps(nm.set_note_shares(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-notes-att-add":
            return json.dumps(nm.attach_file(conn, argv[2], argv[3], argv[4], argv[5], argv[6] if len(argv) > 6 else ""))
        elif cmd == "--api-notes-att-del":
            return json.dumps(nm.remove_attachment(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-notes-att-download":
            return json.dumps(nm.stage_attachment_download(conn, argv[2], argv[3], argv[4]))
        elif cmd == "--api-notes-reminders":
            return json.dumps(nm.get_due_reminders(conn, argv[2]))
        elif cmd == "--api-notes-export-md":
            u_n = argv[2]
            nid = argv[3]
            share_k = argv[4] if len(argv) > 4 and argv[4] else "home"
            rel_dir = argv[5] if len(argv) > 5 else "Notes"
            exp = nm.get_note_markdown_export(conn, u_n, nid)
            info, _base, target_dir = resolve_safe_path(conn, u_n, share_k, rel_dir)
            if not info.get("writable"):
                raise RuntimeError("Accès en écriture refusé sur ce partage.")
            target_file = os.path.join(target_dir, exp["filename"])
            grp_n = info.get("group")

            def _do_export():
                os.makedirs(target_dir, exist_ok=True)
                with open(target_file, "w", encoding="utf-8") as fh:
                    fh.write(exp["content"])

            run_as_user_task(u_n, grp_n, _do_export)
            rel_saved = ((rel_dir.strip("/") + "/") if rel_dir.strip("/") else "") + exp["filename"]
            return json.dumps({"ok": True, "share": share_k, "rel_path": rel_saved, "filename": exp["filename"]})
        raise RuntimeError(f"Unknown notes command: {cmd}")
    elif cmd.startswith("--api-pro-"):
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import pro_manager as pm
        if cmd == "--api-pro-status":
            return json.dumps(pm.get_pro_status(conn=conn))
        elif cmd == "--api-pro-license-save":
            res = pm.save_license_key(argv[2], conn=conn)
            lic = res.get("license") or {}
            log_audit(conn, "PRO_LICENSE_SAVE", lic.get("customer", ""), f"plan={lic.get('plan', '')} exp={lic.get('expires_at', 'perpetual')}")
            return json.dumps(res)
        elif cmd == "--api-pro-license-clear":
            res = pm.clear_license_key(conn=conn)
            log_audit(conn, "PRO_LICENSE_CLEAR", "admin", "Cleared Pro license key")
            return json.dumps(res)
        elif cmd == "--api-pro-pack-install":
            res = pm.install_pro_pack(argv[2], conn=conn)
            log_audit(conn, "PRO_PACK_INSTALL", f"v{res.get('pro_version', '')}", f"modules={len(res.get('modules') or [])}")
            return json.dumps(res)
        elif cmd == "--api-pro-pack-remove":
            res = pm.uninstall_pro_pack(conn=conn)
            log_audit(conn, "PRO_PACK_REMOVE", "admin", "Uninstalled Pro pack")
            return json.dumps(res)
        elif cmd == "--api-pro-update-cfg":
            res = pm.save_update_config(argv[2])
            log_audit(conn, "PRO_UPDATE_CFG", "admin", res["config"].get("update_url", ""))
            return json.dumps(res)
        elif cmd == "--api-pro-update-online":
            res = pm.update_pro_online(conn=conn)
            log_audit(conn, "PRO_UPDATE_ONLINE", f"v{res.get('pro_version', '')}", "Online Pro update")
            return json.dumps(res)
        elif cmd == "--api-pro-check-update":
            return json.dumps(pm.check_pro_update(conn=conn))
        elif cmd == "--api-pro-autoupdate-run":
            return json.dumps(run_cron_auto_update(conn, manual=True))
        elif cmd == "--api-pro-exec":
            subcmd = argv[2] if len(argv) > 2 else ""
            out = pm.exec_pro_handler(conn, subcmd, argv[3:])
            return out if isinstance(out, str) else json.dumps(out)
        raise RuntimeError(f"Unknown pro command: {cmd}")
    elif cmd.startswith("--api-firefox-"):
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import firefox_manager as fm
        _sync_firefox_limits_from_db(conn, fm)

        def _persist_ff_limits(cfg_dict):
            res = fm.save_firefox_limits(cfg_dict)
            with conn.cursor() as cur:
                cur.execute(
                    "REPLACE INTO settings (k, v) VALUES ('firefox_limits', %s)",
                    (json.dumps(res["limits"], ensure_ascii=False),)
                )
            return res

        if cmd == "--api-firefox-status":
            return json.dumps(fm.firefox_status(argv[2]))
        elif cmd == "--api-firefox-diagnose":
            return json.dumps(fm.firefox_diagnose(argv[2]))
        elif cmd == "--api-firefox-allowed":
            return json.dumps({"ok": True, "allowed": fm.is_user_allowed(argv[2])})
        elif cmd == "--api-firefox-start":
            u = argv[2]
            w = int(argv[3]) if len(argv) > 3 else 1280
            h = int(argv[4]) if len(argv) > 4 else 800
            lang = argv[5] if len(argv) > 5 else "en"
            return json.dumps(fm.firefox_start(u, width=w, height=h, lang=lang, data_dir=get_data_dir(conn)))
        elif cmd == "--api-firefox-stop":
            return json.dumps(fm.firefox_stop(argv[2]))
        elif cmd == "--api-firefox-heartbeat":
            active_flag = (argv[3] != "0") if len(argv) > 3 else True
            return json.dumps(fm.firefox_heartbeat(argv[2], active=active_flag))
        elif cmd == "--api-firefox-resize":
            return json.dumps(fm.firefox_resize(argv[2], int(argv[3]), int(argv[4])))
        elif cmd == "--api-firefox-install":
            res = fm.firefox_install()
            log_audit(conn, "FIREFOX_INSTALL", "system", "Installed native Firefox + noVNC stack")
            return json.dumps(res)
        elif cmd == "--api-firefox-admin-status":
            return json.dumps(_get_firefox_admin_overview(conn))
        elif cmd == "--api-firefox-set-limits":
            incoming = json.loads(argv[2]) if len(argv) > 2 else {}
            cur_cfg = fm.get_firefox_limits()
            # Preserve per-user lists unless explicitly supplied
            if "disabled_users" not in incoming:
                incoming["disabled_users"] = cur_cfg.get("disabled_users", [])
            if "user_daily_quotas" not in incoming:
                incoming["user_daily_quotas"] = cur_cfg.get("user_daily_quotas", {})
            res = _persist_ff_limits(incoming)
            lim = res["limits"]
            log_audit(
                conn, "FIREFOX_LIMITS", "system",
                f"enabled={lim['enabled']} max={lim['max_concurrent']} ram={lim['max_ram_mb']}MB cpu={lim['max_cpu_pct']}% idle={lim['idle_timeout_min']}m sess={lim['max_session_min']}m daily={lim['daily_quota_min']}m filter={lim['filter_mode']}"
            )
            return json.dumps(res)
        elif cmd == "--api-firefox-toggle-user":
            u = argv[2]
            allow = (argv[3] == "1") if len(argv) > 3 else True
            cur_cfg = fm.get_firefox_limits()
            dis = list(cur_cfg.get("disabled_users") or [])
            if allow:
                dis = [x for x in dis if x != u]
            elif u not in dis:
                dis.append(u)
            cur_cfg["disabled_users"] = dis
            res = _persist_ff_limits(cur_cfg)
            log_audit(conn, "FIREFOX_ACCESS", u, "Allowed" if allow else "Blocked")
            return json.dumps(res)
        elif cmd == "--api-firefox-user-quota":
            u = argv[2]
            raw_q = argv[3].strip() if len(argv) > 3 else ""
            cur_cfg = fm.get_firefox_limits()
            uq = dict(cur_cfg.get("user_daily_quotas") or {})
            if raw_q == "":
                uq.pop(u, None)
            else:
                uq[u] = max(0, min(1440, int(raw_q)))
            cur_cfg["user_daily_quotas"] = uq
            res = _persist_ff_limits(cur_cfg)
            log_audit(conn, "FIREFOX_QUOTA", u, f"Daily quota: {raw_q or 'default'} min")
            return json.dumps(res)
        elif cmd == "--api-firefox-kill":
            u = argv[2]
            res = fm.firefox_kill(u, reason="admin_killed")
            log_audit(conn, "FIREFOX_KILL", u, "Session terminated by administrator")
            return json.dumps(res)
        elif cmd == "--api-firefox-kill-all":
            res = fm.firefox_kill_all(reason="admin_killed")
            log_audit(conn, "FIREFOX_KILL_ALL", "system", f"Terminated {res['count']} active session(s)")
            return json.dumps(res)
        elif cmd == "--api-firefox-reset-usage":
            u = argv[2]
            res = fm.firefox_reset_usage(u)
            log_audit(conn, "FIREFOX_RESET_USAGE", u, "Daily usage counter reset to 0")
            return json.dumps(res)
        raise RuntimeError(f"Unknown firefox command: {cmd}")
    elif cmd.startswith("--api-pdf-"):
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import pdf_manager as pm

        def _safe_temp_pdf_path(username, token, prefix="pdf_work_"):
            u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", username)
            if not re.match(rf"^{re.escape(prefix)}{re.escape(u_clean)}_[a-f0-9]{{16}}\.(pdf|json)$", token or ""):
                raise RuntimeError("Invalid temporary file token.")
            base_real = os.path.realpath(UPLOAD_TMP_DIR)
            full = os.path.realpath(os.path.join(base_real, token))
            if not full.startswith(base_real + os.sep) or not os.path.isfile(full):
                raise RuntimeError("Temporary PDF file not found.")
            return full

        def _resolve_pdf_source(username, share_key, rel_path):
            if share_key == "__temp__":
                return _safe_temp_pdf_path(username, rel_path, prefix="pdf_work_")
            info, _, target_p = resolve_safe_path(conn, username, share_key, rel_path)
            if not os.path.isfile(target_p):
                raise RuntimeError(f"File not found: {rel_path}")
            _assert_user_can_read(username, info["group"], target_p)
            return target_p

        def _commit_pdf_to_share(username, share_key, rel_path, src_tmp_path):
            if share_key == "__temp__":
                os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
                u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", username)
                tok = f"pdf_out_{u_clean}_{os.urandom(8).hex()}.pdf"
                dst_p = os.path.join(UPLOAD_TMP_DIR, tok)
                shutil.copyfile(src_tmp_path, dst_p)
                try:
                    os.chown(dst_p, 0, grp.getgrnam("www-data").gr_gid)
                    os.chmod(dst_p, 0o640)
                except Exception:
                    os.chmod(dst_p, 0o644)
                return tok

            clean_rel = (rel_path or "").strip().lstrip("/")
            if not clean_rel:
                raise RuntimeError("Destination filename is required.")
            info, _, target_p = resolve_safe_path(conn, username, share_key, clean_rel)
            parent_dir = os.path.dirname(target_p)
            src_fd = os.open(src_tmp_path, os.O_RDONLY)
            try:
                def _do_write():
                    if parent_dir and not os.path.isdir(parent_dir):
                        os.makedirs(parent_dir, exist_ok=True)
                    tmp_dst = os.path.join(parent_dir, f".isrpdf_tmp_{os.getpid()}_{os.urandom(4).hex()}")
                    try:
                        os.lseek(src_fd, 0, os.SEEK_SET)
                        with open(tmp_dst, "wb") as out_f:
                            while True:
                                chunk = os.read(src_fd, 65536)
                                if not chunk:
                                    break
                                out_f.write(chunk)
                        os.replace(tmp_dst, target_p)
                    except Exception:
                        try:
                            if os.path.exists(tmp_dst):
                                os.unlink(tmp_dst)
                        except OSError:
                            pass
                        raise
                run_as_user_task(username, info["group"], _do_write)
            finally:
                os.close(src_fd)
            return clean_rel

        if cmd == "--api-pdf-status":
            return json.dumps(pm.pdf_check_stack())
        elif cmd == "--api-pdf-install":
            res = pm.pdf_install()
            log_audit(conn, "PDF_INSTALL", "system", "Installed PyMuPDF + Pillow + Ghostscript PDF stack")
            return json.dumps(res)
        elif cmd == "--api-pdf-info":
            u, sh, rel = argv[2], argv[3], argv[4]
            pw = argv[5] if len(argv) > 5 else ""
            src_p = _resolve_pdf_source(u, sh, rel)
            return json.dumps(pm.pdf_info(src_p, password=pw))
        elif cmd == "--api-pdf-render":
            u, sh, rel = argv[2], argv[3], argv[4]
            pg_idx = int(argv[5])
            dpi = int(argv[6]) if len(argv) > 6 else 150
            pw = argv[7] if len(argv) > 7 else ""
            extra_rot = int(argv[8]) if len(argv) > 8 else 0
            src_p = _resolve_pdf_source(u, sh, rel)
            return json.dumps(pm.pdf_render_page(src_p, pg_idx, dpi=dpi, password=pw, extra_rot=extra_rot))
        elif cmd == "--api-pdf-text":
            u, sh, rel = argv[2], argv[3], argv[4]
            pg_raw = argv[5] if len(argv) > 5 else ""
            pw = argv[6] if len(argv) > 6 else ""
            pg_idx = int(pg_raw) if pg_raw not in ("", "all", "-1") else None
            src_p = _resolve_pdf_source(u, sh, rel)
            return json.dumps(pm.pdf_extract_text(src_p, page_idx=pg_idx, password=pw))
        elif cmd == "--api-pdf-search":
            u, sh, rel = argv[2], argv[3], argv[4]
            query = argv[5] if len(argv) > 5 else ""
            pw = argv[6] if len(argv) > 6 else ""
            src_p = _resolve_pdf_source(u, sh, rel)
            return json.dumps(pm.pdf_search_text(src_p, query, password=pw))
        elif cmd == "--api-pdf-save":
            u, src_sh, src_rel, dst_sh, dst_rel, ops_tok = argv[2], argv[3], argv[4], argv[5], argv[6], argv[7]
            pw = argv[8] if len(argv) > 8 else ""
            ops_p = _safe_temp_pdf_path(u, ops_tok, prefix="pdf_ops_")
            try:
                with open(ops_p, "r", encoding="utf-8") as f:
                    ops = json.load(f)
            finally:
                try:
                    os.unlink(ops_p)
                except OSError:
                    pass
            src_p = _resolve_pdf_source(u, src_sh, src_rel) if (src_sh and src_rel) else ""
            saved_ref = {"ref": ""}
            def _commit(tmp_out):
                saved_ref["ref"] = _commit_pdf_to_share(u, dst_sh, dst_rel, tmp_out)
            res = pm.pdf_save_edited(src_p, ops, _commit, password=pw)
            if dst_sh == "__temp__":
                res["download_token"] = saved_ref["ref"]
            else:
                res["saved_share"] = dst_sh
                res["saved_rel"] = saved_ref["ref"]
            return json.dumps(res)
        elif cmd == "--api-pdf-create":
            u, dst_sh, dst_rel = argv[2], argv[3], argv[4]
            sz_name = argv[5] if len(argv) > 5 else "A4"
            orient = argv[6] if len(argv) > 6 else "portrait"
            pages = int(argv[7]) if len(argv) > 7 else 1
            saved_ref = {"ref": ""}
            def _commit(tmp_out):
                saved_ref["ref"] = _commit_pdf_to_share(u, dst_sh, dst_rel, tmp_out)
            res = pm.pdf_create_blank(size=sz_name, orientation=orient, pages=pages, commit_fn=_commit)
            res["saved_share"] = dst_sh
            res["saved_rel"] = saved_ref["ref"]
            return json.dumps(res)
        elif cmd == "--api-pdf-merge":
            u, srcs_json, dst_sh, dst_rel = argv[2], argv[3], argv[4], argv[5]
            items = json.loads(srcs_json)
            src_paths = [_resolve_pdf_source(u, it["share"], it["rel"]) for it in items]
            saved_ref = {"ref": ""}
            def _commit(tmp_out):
                saved_ref["ref"] = _commit_pdf_to_share(u, dst_sh, dst_rel, tmp_out)
            res = pm.pdf_merge(src_paths, _commit)
            res["saved_share"] = dst_sh
            res["saved_rel"] = saved_ref["ref"]
            return json.dumps(res)
        elif cmd == "--api-pdf-split":
            u, src_sh, src_rel, dst_sh, dst_dir, base_name, ranges_str = argv[2], argv[3], argv[4], argv[5], argv[6], argv[7], argv[8]
            pw = argv[9] if len(argv) > 9 else ""
            src_p = _resolve_pdf_source(u, src_sh, src_rel)
            clean_dir = (dst_dir or "").strip().strip("/")
            def _commit_item(tmp_out, fname):
                rel_out = f"{clean_dir}/{fname}" if clean_dir else fname
                _commit_pdf_to_share(u, dst_sh, rel_out, tmp_out)
            res = pm.pdf_split(src_p, ranges_str, base_name, _commit_item, password=pw)
            res["dst_share"] = dst_sh
            res["dst_dir"] = clean_dir
            return json.dumps(res)
        elif cmd == "--api-pdf-images-to-pdf":
            u, srcs_json, dst_sh, dst_rel = argv[2], argv[3], argv[4], argv[5]
            page_mode = argv[6] if len(argv) > 6 else "fit"
            items = json.loads(srcs_json)
            img_paths = [_resolve_pdf_source(u, it["share"], it["rel"]) for it in items]
            saved_ref = {"ref": ""}
            def _commit(tmp_out):
                saved_ref["ref"] = _commit_pdf_to_share(u, dst_sh, dst_rel, tmp_out)
            res = pm.pdf_images_to_pdf(img_paths, _commit, page_mode=page_mode)
            res["saved_share"] = dst_sh
            res["saved_rel"] = saved_ref["ref"]
            return json.dumps(res)
        elif cmd == "--api-pdf-to-images":
            u, src_sh, src_rel, dst_sh, dst_dir, base_name, fmt, dpi, pages_spec = (
                argv[2], argv[3], argv[4], argv[5], argv[6], argv[7], argv[8], int(argv[9]), argv[10]
            )
            pw = argv[11] if len(argv) > 11 else ""
            src_p = _resolve_pdf_source(u, src_sh, src_rel)
            clean_dir = (dst_dir or "").strip().strip("/")
            def _commit_item(tmp_out, fname):
                rel_out = f"{clean_dir}/{fname}" if clean_dir else fname
                _commit_pdf_to_share(u, dst_sh, rel_out, tmp_out)
            res = pm.pdf_to_images(src_p, base_name, _commit_item, fmt=fmt, dpi=dpi, pages_spec=pages_spec, password=pw)
            res["dst_share"] = dst_sh
            res["dst_dir"] = clean_dir
            return json.dumps(res)
        elif cmd == "--api-pdf-compress":
            u, src_sh, src_rel, dst_sh, dst_rel, preset = argv[2], argv[3], argv[4], argv[5], argv[6], argv[7]
            pw = argv[8] if len(argv) > 8 else ""
            src_p = _resolve_pdf_source(u, src_sh, src_rel)
            saved_ref = {"ref": ""}
            def _commit(tmp_out):
                saved_ref["ref"] = _commit_pdf_to_share(u, dst_sh, dst_rel, tmp_out)
            res = pm.pdf_compress_file(src_p, preset, _commit, password=pw)
            res["saved_share"] = dst_sh
            res["saved_rel"] = saved_ref["ref"]
            return json.dumps(res)
        raise RuntimeError(f"Unknown pdf command: {cmd}")
    elif cmd.startswith("--api-archive-"):
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import archive_manager as am

        def _safe_temp_arc_path(username, token, prefix="arc_work_"):
            u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", username)
            if not re.match(rf"^{re.escape(prefix)}{re.escape(u_clean)}_[a-f0-9]{{16}}(?:\.[a-z0-9]{{1,8}}){{1,2}}$", token or ""):
                raise RuntimeError("Invalid temporary archive token.")
            base_real = os.path.realpath(UPLOAD_TMP_DIR)
            full = os.path.realpath(os.path.join(base_real, token))
            if not full.startswith(base_real + os.sep) or not os.path.isfile(full):
                raise RuntimeError("Temporary archive file not found.")
            return full

        def _resolve_arc_file(username, share_key, rel_path):
            if share_key == "__temp__":
                return _safe_temp_arc_path(username, rel_path, prefix="arc_work_")
            info, _, target_p = resolve_safe_path(conn, username, share_key, rel_path)
            if not os.path.isfile(target_p):
                raise RuntimeError(f"Archive not found: {rel_path}")
            _assert_user_can_read(username, info["group"], target_p)
            return target_p

        def _resolve_arc_item(username, share_key, rel_path):
            if share_key == "__temp__":
                return _safe_temp_arc_path(username, rel_path, prefix="arc_work_")
            info, _, target_p = resolve_safe_path(conn, username, share_key, rel_path)
            if not os.path.exists(target_p):
                raise RuntimeError(f"Item not found: {rel_path}")
            _assert_user_can_read(username, info["group"], target_p)
            return target_p

        def _commit_arc_to_share(username, share_key, rel_path, src_tmp_path, ext_hint="zip"):
            if share_key == "__temp__":
                os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
                u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", username)
                safe_ext = re.sub(r"[^a-z0-9.]", "", (ext_hint or "zip").lower()).lstrip(".") or "zip"
                tok = f"arc_out_{u_clean}_{os.urandom(8).hex()}.{safe_ext}"
                dst_p = os.path.join(UPLOAD_TMP_DIR, tok)
                shutil.copyfile(src_tmp_path, dst_p)
                try:
                    os.chown(dst_p, 0, grp.getgrnam("www-data").gr_gid)
                    os.chmod(dst_p, 0o640)
                except Exception:
                    os.chmod(dst_p, 0o644)
                return tok

            clean_rel = (rel_path or "").strip().lstrip("/")
            if not clean_rel:
                raise RuntimeError("Destination filename is required.")
            info, _, target_p = resolve_safe_path(conn, username, share_key, clean_rel)
            parent_dir = os.path.dirname(target_p)
            src_fd = os.open(src_tmp_path, os.O_RDONLY)
            try:
                def _do_write():
                    if parent_dir and not os.path.isdir(parent_dir):
                        os.makedirs(parent_dir, exist_ok=True)
                    tmp_dst = os.path.join(parent_dir, f".israrc_tmp_{os.getpid()}_{os.urandom(4).hex()}")
                    try:
                        os.lseek(src_fd, 0, os.SEEK_SET)
                        with open(tmp_dst, "wb") as out_f:
                            while True:
                                chunk = os.read(src_fd, 65536)
                                if not chunk:
                                    break
                                out_f.write(chunk)
                        os.replace(tmp_dst, target_p)
                    except Exception:
                        try:
                            if os.path.exists(tmp_dst):
                                os.unlink(tmp_dst)
                        except OSError:
                            pass
                        raise
                run_as_user_task(username, info["group"], _do_write)
            finally:
                os.close(src_fd)
            return clean_rel

        if cmd == "--api-archive-status":
            return json.dumps(am.archive_status())

        elif cmd == "--api-archive-install":
            res = am.archive_install_tools()
            log_audit(conn, "ARCHIVE_INSTALL", "system", "Installed p7zip-full + zip + unzip + zstd codecs")
            return json.dumps(res)

        elif cmd == "--api-archive-list":
            u, sh, rel = argv[2], argv[3], argv[4]
            pw = argv[5] if len(argv) > 5 else ""
            hint = argv[6] if len(argv) > 6 and argv[6] else None
            src_p = _resolve_arc_file(u, sh, rel)
            return json.dumps(am.archive_list(src_p, password=pw, filename_hint=hint))

        elif cmd == "--api-archive-preview":
            u, sh, rel, entry_p = argv[2], argv[3], argv[4], argv[5]
            pw = argv[6] if len(argv) > 6 else ""
            hint = argv[7] if len(argv) > 7 and argv[7] else None
            src_p = _resolve_arc_file(u, sh, rel)
            return json.dumps(am.archive_preview_entry(src_p, entry_p, password=pw, filename_hint=hint))

        elif cmd == "--api-archive-extract-one":
            u, sh, rel, entry_p = argv[2], argv[3], argv[4], argv[5]
            pw = argv[6] if len(argv) > 6 else ""
            hint = argv[7] if len(argv) > 7 and argv[7] else None
            src_p = _resolve_arc_file(u, sh, rel)
            os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
            u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", u)
            tok = f"arc_one_{u_clean}_{os.urandom(8).hex()}.bin"
            dst_tmp = os.path.join(UPLOAD_TMP_DIR, tok)
            try:
                fname = am.archive_extract_single_to_file(src_p, entry_p, dst_tmp, password=pw, filename_hint=hint)
                try:
                    os.chown(dst_tmp, 0, grp.getgrnam("www-data").gr_gid)
                    os.chmod(dst_tmp, 0o640)
                except Exception:
                    os.chmod(dst_tmp, 0o644)
                return json.dumps({"ok": True, "token": tok, "name": fname})
            except Exception:
                try:
                    if os.path.exists(dst_tmp):
                        os.unlink(dst_tmp)
                except OSError:
                    pass
                raise

        elif cmd == "--api-archive-extract":
            u, payload_tok = argv[2], argv[3]
            payload_p = _safe_temp_arc_path(u, payload_tok, prefix="arc_req_")
            try:
                with open(payload_p, "r", encoding="utf-8") as pf:
                    req = json.load(pf)
            finally:
                try:
                    os.unlink(payload_p)
                except OSError:
                    pass

            src_sh = str(req.get("src_share") or "")
            src_rel = str(req.get("src_rel") or "")
            dst_sh = str(req.get("dst_share") or "home")
            dst_rel = str(req.get("dst_dir") or "").strip().strip("/")
            create_sub = bool(req.get("create_subfolder", True))
            overwrite = str(req.get("overwrite") or "overwrite")
            flatten = bool(req.get("flatten", False))
            pw = str(req.get("password") or "")
            hint = str(req.get("filename_hint") or "") or None
            selected = req.get("selected") or None

            src_p = _resolve_arc_file(u, src_sh, src_rel)
            arc_name = hint or os.path.basename(src_p)
            sub_name = re.sub(r"\.(tar\.(gz|bz2|xz|zst)|tgz|tbz2|txz|tzst|zip|7z|rar|tar|gz|bz2|xz|zst)$", "", arc_name, flags=re.I)
            sub_name = re.sub(r"[^a-zA-Z0-9._ -]", "_", sub_name).strip(" .") or "extracted"
            final_rel_dir = f"{dst_rel}/{sub_name}" if (create_sub and dst_rel) else (sub_name if create_sub else dst_rel)

            dst_info, _, dst_abs = resolve_safe_path(conn, u, dst_sh, final_rel_dir)

            # Prepare user-accessible staging if source came from __temp__ + result IPC file
            pw_u = pwd.getpwnam(u)
            ipc_dir = tempfile.mkdtemp(prefix="isr_arc_ipc_")
            os.chown(ipc_dir, pw_u.pw_uid, pw_u.pw_gid)
            os.chmod(ipc_dir, 0o700)
            res_json_p = os.path.join(ipc_dir, "result.json")
            effective_src = src_p
            try:
                if src_sh == "__temp__":
                    effective_src = os.path.join(ipc_dir, os.path.basename(src_p))
                    shutil.copyfile(src_p, effective_src)
                    os.chown(effective_src, pw_u.pw_uid, pw_u.pw_gid)
                    os.chmod(effective_src, 0o600)

                def _do_extract():
                    r = am.archive_extract(
                        effective_src, dst_abs, selected_paths=selected,
                        password=pw, overwrite_policy=overwrite, flatten=flatten, filename_hint=hint
                    )
                    with open(res_json_p, "w", encoding="utf-8") as rf:
                        json.dump(r, rf)

                run_as_user_task(u, dst_info["group"], _do_extract)
                with open(res_json_p, "r", encoding="utf-8") as rf:
                    res = json.load(rf)
                res["dst_share"] = dst_sh
                res["dst_dir"] = final_rel_dir
                return json.dumps(res)
            finally:
                shutil.rmtree(ipc_dir, ignore_errors=True)

        elif cmd == "--api-archive-create":
            u, payload_tok = argv[2], argv[3]
            payload_p = _safe_temp_arc_path(u, payload_tok, prefix="arc_req_")
            try:
                with open(payload_p, "r", encoding="utf-8") as pf:
                    req = json.load(pf)
            finally:
                try:
                    os.unlink(payload_p)
                except OSError:
                    pass

            items_req = req.get("items") or []
            if not isinstance(items_req, list) or not items_req:
                raise RuntimeError("Select at least one file or folder to compress.")
            fmt = str(req.get("format") or "zip").lower().strip().lstrip(".")
            level = str(req.get("level") or "normal").lower()
            pw = str(req.get("password") or "")
            excludes = req.get("exclude_patterns") or []
            dst_sh = str(req.get("dst_share") or "home")
            dst_rel = str(req.get("dst_rel") or "").strip().lstrip("/")

            resolved_items = []
            for it in items_req:
                ish = str(it.get("share") or "home")
                irel = str(it.get("rel") or "")
                abs_p = _resolve_arc_item(u, ish, irel)
                raw_root = str(it.get("name") or "").strip() or os.path.basename(abs_p.rstrip(os.sep))
                arc_root = am._sanitize_arc_path(raw_root) or os.path.basename(abs_p.rstrip(os.sep))
                resolved_items.append({"abs_path": abs_p, "arc_root": arc_root})

            tmp_dir = tempfile.mkdtemp(prefix="isr_arc_mk_")
            try:
                tmp_out = os.path.join(tmp_dir, f"archive.{fmt}")
                res = am.archive_create(
                    resolved_items, tmp_out, fmt=fmt, level=level,
                    password=pw, exclude_patterns=excludes
                )
                saved_ref = _commit_arc_to_share(u, dst_sh, dst_rel, tmp_out, ext_hint=fmt)
                res["saved_share"] = dst_sh
                res["saved_rel"] = saved_ref
                return json.dumps(res)
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        elif cmd == "--api-archive-add":
            u, payload_tok = argv[2], argv[3]
            payload_p = _safe_temp_arc_path(u, payload_tok, prefix="arc_req_")
            try:
                with open(payload_p, "r", encoding="utf-8") as pf:
                    req = json.load(pf)
            finally:
                try:
                    os.unlink(payload_p)
                except OSError:
                    pass

            sh = str(req.get("share") or "")
            rel = str(req.get("rel") or "")
            subdir = str(req.get("subdir") or "")
            pw = str(req.get("password") or "")
            hint = str(req.get("filename_hint") or "") or None
            items_req = req.get("items") or []
            src_p = _resolve_arc_file(u, sh, rel)
            resolved_items = []
            for it in items_req:
                ish = str(it.get("share") or "home")
                irel = str(it.get("rel") or "")
                abs_p = _resolve_arc_item(u, ish, irel)
                raw_root = str(it.get("name") or "").strip() or os.path.basename(abs_p.rstrip(os.sep))
                arc_root = am._sanitize_arc_path(raw_root) or os.path.basename(abs_p.rstrip(os.sep))
                resolved_items.append({"abs_path": abs_p, "arc_root": arc_root})

            tmp_dir = tempfile.mkdtemp(prefix="isr_arc_add_")
            try:
                fmt = am.detect_format(src_p, filename_hint=hint)
                tmp_out = os.path.join(tmp_dir, f"updated.{fmt}")
                res = am.archive_add_items(src_p, tmp_out, resolved_items, subdir=subdir, password=pw, filename_hint=hint)
                if sh == "__temp__":
                    shutil.copyfile(tmp_out, src_p)
                    res["saved_rel"] = rel
                else:
                    res["saved_rel"] = _commit_arc_to_share(u, sh, rel, tmp_out, ext_hint=fmt)
                res["saved_share"] = sh
                return json.dumps(res)
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        elif cmd == "--api-archive-delete":
            u, payload_tok = argv[2], argv[3]
            payload_p = _safe_temp_arc_path(u, payload_tok, prefix="arc_req_")
            try:
                with open(payload_p, "r", encoding="utf-8") as pf:
                    req = json.load(pf)
            finally:
                try:
                    os.unlink(payload_p)
                except OSError:
                    pass

            sh = str(req.get("share") or "")
            rel = str(req.get("rel") or "")
            paths = req.get("paths") or []
            pw = str(req.get("password") or "")
            hint = str(req.get("filename_hint") or "") or None
            src_p = _resolve_arc_file(u, sh, rel)

            tmp_dir = tempfile.mkdtemp(prefix="isr_arc_del_")
            try:
                fmt = am.detect_format(src_p, filename_hint=hint)
                tmp_out = os.path.join(tmp_dir, f"pruned.{fmt}")
                res = am.archive_delete_entries(src_p, tmp_out, paths, password=pw, filename_hint=hint)
                if sh == "__temp__":
                    shutil.copyfile(tmp_out, src_p)
                    res["saved_rel"] = rel
                else:
                    res["saved_rel"] = _commit_arc_to_share(u, sh, rel, tmp_out, ext_hint=fmt)
                res["saved_share"] = sh
                return json.dumps(res)
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        elif cmd == "--api-archive-test":
            u, sh, rel = argv[2], argv[3], argv[4]
            pw = argv[5] if len(argv) > 5 else ""
            hint = argv[6] if len(argv) > 6 and argv[6] else None
            src_p = _resolve_arc_file(u, sh, rel)
            return json.dumps(am.archive_test(src_p, password=pw, filename_hint=hint))

        elif cmd == "--api-archive-convert":
            u, payload_tok = argv[2], argv[3]
            payload_p = _safe_temp_arc_path(u, payload_tok, prefix="arc_req_")
            try:
                with open(payload_p, "r", encoding="utf-8") as pf:
                    req = json.load(pf)
            finally:
                try:
                    os.unlink(payload_p)
                except OSError:
                    pass

            src_sh = str(req.get("src_share") or "")
            src_rel = str(req.get("src_rel") or "")
            dst_sh = str(req.get("dst_share") or "home")
            dst_rel = str(req.get("dst_rel") or "").strip().lstrip("/")
            target_fmt = str(req.get("format") or "zip").lower().strip().lstrip(".")
            level = str(req.get("level") or "normal").lower()
            src_pw = str(req.get("src_password") or "")
            dst_pw = str(req.get("dst_password") or "")
            hint = str(req.get("filename_hint") or "") or None
            src_p = _resolve_arc_file(u, src_sh, src_rel)

            tmp_dir = tempfile.mkdtemp(prefix="isr_arc_cvt_")
            try:
                tmp_out = os.path.join(tmp_dir, f"converted.{target_fmt}")
                res = am.archive_convert(
                    src_p, tmp_out, target_fmt=target_fmt, level=level,
                    src_password=src_pw, dst_password=dst_pw, filename_hint=hint
                )
                saved_ref = _commit_arc_to_share(u, dst_sh, dst_rel, tmp_out, ext_hint=target_fmt)
                res["saved_share"] = dst_sh
                res["saved_rel"] = saved_ref
                return json.dumps(res)
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        raise RuntimeError(f"Unknown archive command: {cmd}")
    elif cmd.startswith("--api-photos-"):
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import photos_manager as phm

        def _safe_photos_payload(username, token):
            u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", username)
            if not re.match(rf"^ph_req_{re.escape(u_clean)}_[a-f0-9]{{16}}\.json$", token or ""):
                raise RuntimeError("Invalid photos payload token.")
            base_real = os.path.realpath(UPLOAD_TMP_DIR)
            full = os.path.realpath(os.path.join(base_real, token))
            if not full.startswith(base_real + os.sep) or not os.path.isfile(full):
                raise RuntimeError("Photos payload not found.")
            try:
                with open(full, "r", encoding="utf-8") as f:
                    return json.load(f)
            finally:
                try:
                    os.unlink(full)
                except OSError:
                    pass

        if cmd == "--api-photos-scan":
            u = argv[2]
            sh_filter = argv[3] if len(argv) > 3 else ""
            roots = get_user_allowed_roots(conn, u)
            return json.dumps(phm.photos_scan(u, roots, share_filter=sh_filter))

        elif cmd == "--api-photos-thumb":
            u, sh, rel = argv[2], argv[3], argv[4]
            dim = int(argv[5]) if len(argv) > 5 and str(argv[5]).isdigit() else 420
            info, _, target_p = resolve_safe_path(conn, u, sh, rel)
            if not os.path.isfile(target_p):
                raise RuntimeError("Photo not found.")
            _assert_user_can_read(u, info["group"], target_p)
            return json.dumps(phm.photos_get_or_create_thumb(u, target_p, max_dim=dim))

        elif cmd == "--api-photos-meta":
            u, op, tok = argv[2], argv[3], argv[4]
            payload = _safe_photos_payload(u, tok)
            return json.dumps(phm.photos_library_action(u, op, payload))

        elif cmd == "--api-photos-rotate":
            u, sh, rel = argv[2], argv[3], argv[4]
            deg = int(argv[5]) if len(argv) > 5 else 90
            info, _, target_p = resolve_safe_path(conn, u, sh, rel)
            if not os.path.isfile(target_p):
                raise RuntimeError("Photo not found.")
            _assert_user_can_read(u, info["group"], target_p)
            tmp_dir = tempfile.mkdtemp(prefix="isr_ph_rot_")
            try:
                tmp_out = os.path.join(tmp_dir, os.path.basename(target_p))
                res = phm.photos_rotate_file(target_p, tmp_out, degrees=deg)
                src_fd = os.open(tmp_out, os.O_RDONLY)
                parent_dir = os.path.dirname(target_p)
                try:
                    def _do_write():
                        tmp_dst = os.path.join(parent_dir, f".isrph_tmp_{os.getpid()}_{os.urandom(4).hex()}")
                        try:
                            os.lseek(src_fd, 0, os.SEEK_SET)
                            with open(tmp_dst, "wb") as out_f:
                                while True:
                                    ch = os.read(src_fd, 65536)
                                    if not ch:
                                        break
                                    out_f.write(ch)
                            os.replace(tmp_dst, target_p)
                        except Exception:
                            try:
                                if os.path.exists(tmp_dst):
                                    os.unlink(tmp_dst)
                            except OSError:
                                pass
                            raise
                    run_as_user_task(u, info["group"], _do_write)
                finally:
                    os.close(src_fd)
                return json.dumps(res)
            finally:
                shutil.rmtree(tmp_dir, ignore_errors=True)

        elif cmd == "--api-photos-rename":
            u, sh, rel, new_name = argv[2], argv[3], argv[4], argv[5]
            clean_name = re.sub(r"[/\\\x00]", "", (new_name or "").strip())
            if not clean_name or clean_name in (".", ".."):
                raise RuntimeError("Invalid filename.")
            info, base_real, src_p = resolve_safe_path(conn, u, sh, rel)
            if not os.path.isfile(src_p):
                raise RuntimeError("Photo not found.")
            parent_rel = os.path.dirname(rel.strip("/"))
            dst_rel = f"{parent_rel}/{clean_name}" if parent_rel else clean_name
            _, _, dst_p = resolve_safe_path(conn, u, sh, dst_rel)
            if os.path.exists(dst_p):
                raise RuntimeError("A file with that name already exists.")
            def _do_ren():
                os.rename(src_p, dst_p)
            run_as_user_task(u, info["group"], _do_ren)
            phm.photos_remap_ids(u, {f"{sh}::{rel.strip('/')}": f"{sh}::{dst_rel}"})
            return json.dumps({"ok": True, "new_rel": dst_rel, "new_name": clean_name})

        elif cmd == "--api-photos-move":
            u, tok = argv[2], argv[3]
            payload = _safe_photos_payload(u, tok)
            items = payload.get("items") or []
            dst_sh = normalize_share_key(str(payload.get("dst_share") or "home"))
            dst_dir = str(payload.get("dst_dir") or "").strip().strip("/")
            if not items:
                raise RuntimeError("No photos selected.")
            dst_info, _, dst_dir_abs = resolve_safe_path(conn, u, dst_sh, dst_dir)
            moved = 0
            remap = {}
            for it in items:
                src_sh = normalize_share_key(str(it.get("share") or ""))
                src_rel = str(it.get("rel") or "").strip().lstrip("/")
                src_info, _, src_p = resolve_safe_path(conn, u, src_sh, src_rel)
                if not os.path.isfile(src_p):
                    continue
                _assert_user_can_read(u, src_info["group"], src_p)
                fname = os.path.basename(src_p)
                cand_rel = f"{dst_dir}/{fname}" if dst_dir else fname
                if src_sh == dst_sh and src_rel == cand_rel:
                    continue
                _, _, cand_abs = resolve_safe_path(conn, u, dst_sh, cand_rel)
                if os.path.exists(cand_abs):
                    stem, ext = os.path.splitext(fname)
                    for i in range(1, 500):
                        alt_name = f"{stem}_{i}{ext}"
                        cand_rel = f"{dst_dir}/{alt_name}" if dst_dir else alt_name
                        _, _, cand_abs = resolve_safe_path(conn, u, dst_sh, cand_rel)
                        if not os.path.exists(cand_abs):
                            break
                src_fd = os.open(src_p, os.O_RDONLY)
                try:
                    def _do_copy():
                        os.makedirs(dst_dir_abs, exist_ok=True)
                        tmp_dst = os.path.join(dst_dir_abs, f".isrph_mv_{os.getpid()}_{os.urandom(4).hex()}")
                        try:
                            os.lseek(src_fd, 0, os.SEEK_SET)
                            with open(tmp_dst, "wb") as out_f:
                                while True:
                                    ch = os.read(src_fd, 65536)
                                    if not ch:
                                        break
                                    out_f.write(ch)
                            os.replace(tmp_dst, cand_abs)
                        except Exception:
                            if os.path.exists(tmp_dst):
                                try:
                                    os.unlink(tmp_dst)
                                except OSError:
                                    pass
                            raise
                    run_as_user_task(u, dst_info["group"], _do_copy)
                finally:
                    os.close(src_fd)
                def _do_rm_src():
                    if os.path.exists(src_p):
                        os.unlink(src_p)
                run_as_user_task(u, src_info["group"], _do_rm_src)
                remap[f"{src_sh}::{src_rel}"] = f"{dst_sh}::{cand_rel}"
                moved += 1
            if remap:
                phm.photos_remap_ids(u, remap)
            return json.dumps({"ok": True, "moved": moved})

        elif cmd == "--api-photos-delete":
            u, tok = argv[2], argv[3]
            payload = _safe_photos_payload(u, tok)
            items = payload.get("items") or []
            deleted = 0
            removed_ids = []
            for it in items:
                sh = normalize_share_key(str(it.get("share") or ""))
                rel = str(it.get("rel") or "").strip().lstrip("/")
                info, _, src_p = resolve_safe_path(conn, u, sh, rel)
                if not os.path.isfile(src_p):
                    continue
                def _do_del():
                    if os.path.exists(src_p):
                        os.unlink(src_p)
                run_as_user_task(u, info["group"], _do_del)
                removed_ids.append(f"{sh}::{rel}")
                deleted += 1
            if removed_ids:
                phm.photos_prune_ids(u, removed_ids)
            return json.dumps({"ok": True, "deleted": deleted})

        elif cmd == "--api-photos-duplicates":
            u = argv[2]
            sh_filter = argv[3] if len(argv) > 3 else ""
            roots = get_user_allowed_roots(conn, u)
            return json.dumps(phm.photos_find_duplicates(roots, share_filter=sh_filter))

        elif cmd == "--api-photos-organize":
            u, tok = argv[2], argv[3]
            payload = _safe_photos_payload(u, tok)
            sh = normalize_share_key(str(payload.get("share") or "home"))
            src_dir = str(payload.get("dir") or "").strip().strip("/")
            recursive = bool(payload.get("recursive", False))
            pattern = str(payload.get("pattern") or "YYYY/YYYY-MM")
            dry_run = bool(payload.get("dry_run", True))
            info, base_real, _ = resolve_safe_path(conn, u, sh, src_dir)
            plan = phm.photos_plan_organize_by_date(base_real, src_dir_rel=src_dir, recursive=recursive, pattern=pattern)
            if dry_run:
                return json.dumps({"ok": True, "dry_run": True, "count": len(plan), "sample": plan[:12]})
            moved = 0
            remap = {}
            for step in plan:
                _, _, s_abs = resolve_safe_path(conn, u, sh, step["src_rel"])
                d_rel = step["dst_rel"]
                _, _, d_abs = resolve_safe_path(conn, u, sh, d_rel)
                if not os.path.isfile(s_abs):
                    continue
                if os.path.exists(d_abs):
                    stem, ext = os.path.splitext(os.path.basename(d_rel))
                    tdir = step["target_dir"]
                    for i in range(1, 500):
                        d_rel = f"{tdir}/{stem}_{i}{ext}"
                        _, _, d_abs = resolve_safe_path(conn, u, sh, d_rel)
                        if not os.path.exists(d_abs):
                            break
                def _do_mv():
                    os.makedirs(os.path.dirname(d_abs), exist_ok=True)
                    os.rename(s_abs, d_abs)
                run_as_user_task(u, info["group"], _do_mv)
                remap[f"{sh}::{step['src_rel']}"] = f"{sh}::{d_rel}"
                moved += 1
            if remap:
                phm.photos_remap_ids(u, remap)
            return json.dumps({"ok": True, "dry_run": False, "moved": moved})

        elif cmd == "--api-photos-upload":
            u, sh, dst_dir, staged_tok, orig_name = argv[2], argv[3], argv[4], argv[5], argv[6]
            u_clean = re.sub(r"[^a-zA-Z0-9._-]", "_", u)
            if not re.match(rf"^ph_up_{re.escape(u_clean)}_[a-f0-9]{{16}}\.[a-z0-9]{{1,8}}$", staged_tok or ""):
                raise RuntimeError("Invalid staged upload token.")
            base_tmp = os.path.realpath(UPLOAD_TMP_DIR)
            staged_p = os.path.realpath(os.path.join(base_tmp, staged_tok))
            if not staged_p.startswith(base_tmp + os.sep) or not os.path.isfile(staged_p):
                raise RuntimeError("Staged upload missing.")
            clean_name = re.sub(r"[/\\\x00]", "", os.path.basename(orig_name or "photo.jpg")).strip() or "photo.jpg"
            clean_dir = (dst_dir or "").strip().strip("/")
            dst_rel = f"{clean_dir}/{clean_name}" if clean_dir else clean_name
            info, _, dst_abs = resolve_safe_path(conn, u, sh, dst_rel)
            if os.path.exists(dst_abs):
                stem, ext = os.path.splitext(clean_name)
                for i in range(1, 500):
                    alt = f"{stem}_{i}{ext}"
                    dst_rel = f"{clean_dir}/{alt}" if clean_dir else alt
                    _, _, dst_abs = resolve_safe_path(conn, u, sh, dst_rel)
                    if not os.path.exists(dst_abs):
                        break
            src_fd = os.open(staged_p, os.O_RDONLY)
            try:
                def _do_up():
                    os.makedirs(os.path.dirname(dst_abs), exist_ok=True)
                    tmp_dst = os.path.join(os.path.dirname(dst_abs), f".isrph_up_{os.getpid()}_{os.urandom(4).hex()}")
                    try:
                        os.lseek(src_fd, 0, os.SEEK_SET)
                        with open(tmp_dst, "wb") as out_f:
                            while True:
                                ch = os.read(src_fd, 65536)
                                if not ch:
                                    break
                                out_f.write(ch)
                        os.replace(tmp_dst, dst_abs)
                    except Exception:
                        if os.path.exists(tmp_dst):
                            try:
                                os.unlink(tmp_dst)
                            except OSError:
                                pass
                        raise
                run_as_user_task(u, info["group"], _do_up)
            finally:
                os.close(src_fd)
                try:
                    os.unlink(staged_p)
                except OSError:
                    pass
            return json.dumps({"ok": True, "share": normalize_share_key(sh), "rel": dst_rel})

        elif cmd == "--api-photos-geocode":
            lat = argv[2]
            lon = argv[3]
            lang = argv[4] if len(argv) > 4 else "fr"
            return json.dumps(phm.photos_reverse_geocode(lat, lon, lang=lang))

        raise RuntimeError(f"Unknown photos command: {cmd}")
    elif cmd == "--api-wg-user-config":
        return json.dumps(api_wg_user_config(conn, argv[2]))
    elif cmd == "--api-wg-regen":
        u = re.sub(r"[^a-zA-Z0-9._-]", "", argv[2])
        with conn.cursor() as cur:
            cur.execute("DELETE FROM wg_peers WHERE username=%s", (u,))
        ensure_wg_peer(conn, u)
        sync_wg_config(conn)
        log_audit(conn, "WG_REGEN", u, "WireGuard keys regenerated")
        return "OK"
    elif cmd == "--api-wg-toggle":
        u = re.sub(r"[^a-zA-Z0-9._-]", "", argv[2])
        en = 1 if argv[3] == "1" else 0
        with conn.cursor() as cur:
            cur.execute("UPDATE wg_peers SET enabled=%s WHERE username=%s", (en, u))
        sync_wg_config(conn)
        log_audit(conn, "WG_TOGGLE", u, f"Enabled={bool(en)}")
        return "OK"
    elif cmd == "--api-wg-internet":
        u = re.sub(r"[^a-zA-Z0-9._-]", "", argv[2] if len(argv) > 2 else "")
        inet = 1 if (len(argv) > 3 and str(argv[3]).strip() in ("1", "true", "True", "yes", "on")) else 0
        with conn.cursor() as cur:
            cur.execute("UPDATE wg_peers SET internet_access=%s WHERE username=%s", (inet, u))
        sync_wg_internet_firewall(conn)
        log_audit(conn, "WG_INTERNET", u, f"Internet={bool(inet)}")
        return "OK"
    elif cmd == "--api-wg-settings":
        raw_ep = argv[2].strip()
        host_part = raw_ep.split(":", 1)[0] if re.match(r"^[^:]+:\d{1,5}$", raw_ep) else raw_ep
        ep = re.sub(r"[^a-zA-Z0-9._-]", "", host_part)
        port = str(int(argv[3])) if argv[3].isdigit() and 1 <= int(argv[3]) <= 65535 else DEFAULT_WG_PORT
        allowed = re.sub(r"[^0-9a-fA-F:.,/ ]", "", argv[4].strip()) or f"{DEFAULT_WG_SUBNET}.0/24"
        dns = re.sub(r"[^0-9., ]", "", argv[5].strip()) if len(argv) > 5 else "1.1.1.1"
        if not ep:
            raise RuntimeError("Endpoint cannot be empty.")
        with conn.cursor() as cur:
            cur.execute("""
                REPLACE INTO settings (k, v) VALUES
                ('wg_endpoint', %s), ('wg_port', %s), ('wg_allowed_ips', %s), ('wg_dns', %s)
            """, (ep, port, allowed, dns))
        sync_wg_config(conn)
        log_audit(conn, "WG_CONFIG", f"{ep}:{port}", f"AllowedIPs={allowed}")
        return "OK"
    elif cmd == "--api-check-update":
        return json.dumps(api_check_update(conn))
    elif cmd == "--api-do-update":
        return json.dumps(api_do_update(conn))
    elif cmd == "--api-monitoring":
        return json.dumps(api_monitoring(conn))
    elif cmd == "--api-backup-download":
        enc_pw = argv[3] if len(argv) > 3 else ""
        return json.dumps(api_backup_resolve_download(conn, int(argv[2]), enc_password=enc_pw))
    elif cmd == "--api-status":
        return json.dumps(api_status(conn))
    elif cmd == "--api-add-user":
        data_dir = get_data_dir(conn)
        u = _validate_username(argv[2])
        p = argv[3]
        q = int(argv[4]) if len(argv) > 4 and argv[4].isdigit() else 0
        if not u or not p:
            raise RuntimeError("Missing parameters")
        if BIN_DIR not in sys.path:
            sys.path.insert(0, BIN_DIR)
        import pro_manager as pm
        pm.check_can_add_user(conn, u)
        if run(["id", "--", u]).returncode != 0:
            run(["useradd", "-M", "-s", "/usr/sbin/nologin", "--", u])
        run(["usermod", "-aG", "smbusers", "--", u])
        udir = f"{data_dir}/users/{u}"
        pw = pwd.getpwnam(u)
        ensure_user_home_folders(udir, pw.pw_uid, pw.pw_gid)
        run(["chown", "-R", f"{u}:{u}", udir])
        os.chmod(udir, 0o700)
        run(["smbpasswd", "-s", "-a", u], input_text=f"{p}\n{p}\n")
        run(["smbpasswd", "-e", u])
        set_user_quota(u, q, data_dir)
        run(["systemctl", "restart", "smbd", "nmbd"])
        sync_system_to_db(conn)
        log_audit(conn, "ADD_USER", u, f"Quota={q} GB + WireGuard peer")
        return "OK"
    elif cmd == "--api-passwd":
        u = _validate_username(argv[2])
        p = argv[3]
        run(["smbpasswd", "-s", u], input_text=f"{p}\n{p}\n")
        try:
            _get_webdav_mod().touch_auth_epoch()
        except Exception:
            pass
        log_audit(conn, "PASSWD", u, "Password updated by admin")
        return "OK"
    elif cmd == "--api-user-quota":
        data_dir = get_data_dir(conn)
        u = _validate_username(argv[2])
        q = int(argv[3]) if argv[3].isdigit() else 0
        set_user_quota(u, q, data_dir)
        sync_system_to_db(conn)
        try:
            script_dir = os.path.dirname(os.path.abspath(__file__))
            if script_dir not in sys.path:
                sys.path.insert(0, script_dir)
            import mail_cache as mc
            mc.enforce_user_mail_quota(conn, u)
        except Exception:
            pass
        log_audit(conn, "QUOTA_USER", u, f"Quota={q} GB (Files + Mail)")
        return "OK"
    elif cmd == "--api-del-user":
        data_dir = get_data_dir(conn)
        u = _validate_username(argv[2])
        del_d = argv[3] == "1"
        run(["smbpasswd", "-x", u])
        run(["gpasswd", "-d", u, "smbusers"])
        try:
            with open("/etc/group") as fg:
                for line in fg:
                    if line.startswith(GROUP_PREFIX):
                        parts = line.strip().split(":")
                        if len(parts) >= 4 and u in parts[3].split(","):
                            run(["gpasswd", "-d", u, parts[0]])
        except OSError:
            pass
        set_user_quota(u, 0, data_dir)
        if del_d:
            users_root = os.path.realpath(f"{data_dir}/users")
            u_dir = os.path.realpath(os.path.join(users_root, u))
            if u_dir.startswith(users_root + os.sep) and os.path.isdir(u_dir):
                shutil.rmtree(u_dir, ignore_errors=True)
        try:
            script_dir = os.path.dirname(os.path.abspath(__file__))
            if script_dir not in sys.path:
                sys.path.insert(0, script_dir)
            import mail_cache as mc
            mc.purge_account_cache(conn, u, 0)
            with conn.cursor() as cur:
                cur.execute("SELECT attachments_json FROM mail_offline_queue WHERE username=%s", (u,))
                for qr in cur.fetchall():
                    mc._unlink_queue_files(qr.get("attachments_json"))
                cur.execute("DELETE FROM mail_offline_queue WHERE username=%s", (u,))
        except Exception:
            pass
        try:
            with conn.cursor() as cur:
                cur.execute("DELETE FROM webdav_app_passwords WHERE username=%s", (u,))
                cur.execute("DELETE FROM user_2fa WHERE username=%s", (u,))
                cur.execute("DELETE FROM user_preferences WHERE username=%s", (u,))
            conn.commit()
        except Exception:
            pass
        try:
            _get_webdav_mod().touch_auth_epoch()
        except Exception:
            pass
        run(["systemctl", "restart", "smbd", "nmbd"])
        sync_system_to_db(conn)
        log_audit(conn, "DEL_USER", u, f"Delete folder={del_d}")
        return "OK"
    elif cmd == "--api-user-prefs-get":
        u = _validate_username(argv[2])
        with conn.cursor() as cur:
            cur.execute("SELECT prefs_json FROM user_preferences WHERE username=%s LIMIT 1", (u,))
            row = cur.fetchone()
        if row and row.get("prefs_json"):
            try:
                parsed = json.loads(row["prefs_json"])
                if isinstance(parsed, dict):
                    return json.dumps(parsed, ensure_ascii=False)
            except Exception:
                pass
        return "{}"
    elif cmd == "--api-user-prefs-set":
        u = _validate_username(argv[2])
        raw = argv[3] if len(argv) > 3 else "{}"
        if len(raw) > 32768:
            raise RuntimeError("Preferences payload too large.")
        parsed = json.loads(raw)
        if not isinstance(parsed, dict):
            raise RuntimeError("Invalid preferences JSON.")
        clean_json = json.dumps(parsed, ensure_ascii=False)
        with conn.cursor() as cur:
            cur.execute(
                "INSERT INTO user_preferences (username, prefs_json) VALUES (%s, %s) "
                "ON DUPLICATE KEY UPDATE prefs_json=VALUES(prefs_json)",
                (u, clean_json),
            )
        conn.commit()
        return clean_json
    elif cmd == "--api-add-group":
        data_dir = get_data_dir(conn)
        g = re.sub(r"[^a-zA-Z0-9_-]", "", argv[2])
        q = int(argv[3]) if len(argv) > 3 and argv[3].isdigit() else 0
        if not g or g.lower() in RESERVED_SAMBA_GROUPS:
            raise RuntimeError("Invalid or reserved group name")
        sys_g = GROUP_PREFIX + g
        gdir = f"{data_dir}/groups/{g}"
        run(["groupadd", "-f", sys_g])
        os.makedirs(gdir, exist_ok=True)
        run(["chown", "-R", f"root:{sys_g}", gdir])
        run(["chmod", "-R", "2770", gdir])
        with open("/etc/samba/smb.conf") as fs:
            conf_txt = fs.read()
        if not re.search(rf"^\s*\[{re.escape(g)}\]\s*$", conf_txt, re.M):
            shutil.copy2("/etc/samba/smb.conf", f"/etc/samba/smb.conf.bak.{datetime.datetime.now().strftime('%F_%H%M%S')}")
            with open("/etc/samba/smb.conf", "a") as fs:
                fs.write(f"\n[{g}]\n   comment = Group Share {g}\n   path = {gdir}\n   browseable = yes\n   read only = no\n   valid users = +{sys_g}\n   force group = {sys_g}\n   create mask = 0660\n   directory mask = 2770\n   dfree command = {BIN_DIR}/smb-dfree.sh\n   dfree cache time = 30\n")
        set_group_quota(g, q, data_dir)
        run(["systemctl", "restart", "smbd", "nmbd"])
        sync_system_to_db(conn)
        log_audit(conn, "ADD_GROUP", g, f"Quota={q} GB")
        return "OK"
    elif cmd == "--api-group-member":
        mode = argv[2]
        g = re.sub(r"[^a-zA-Z0-9_-]", "", argv[3])
        u = re.sub(r"[^a-zA-Z0-9._-]", "", argv[4])
        sys_g = GROUP_PREFIX + g
        if mode == "add":
            run(["usermod", "-aG", sys_g, u])
        else:
            run(["gpasswd", "-d", u, sys_g])
        run(["systemctl", "restart", "smbd", "nmbd"])
        sync_system_to_db(conn)
        log_audit(conn, "GROUP_MEMBER", g, f"{mode} {u}")
        return "OK"
    elif cmd == "--api-group-quota":
        data_dir = get_data_dir(conn)
        g = re.sub(r"[^a-zA-Z0-9_-]", "", argv[2])
        q = int(argv[3]) if argv[3].isdigit() else 0
        set_group_quota(g, q, data_dir)
        sync_system_to_db(conn)
        log_audit(conn, "QUOTA_GROUP", g, f"Quota={q} GB")
        return "OK"
    elif cmd == "--api-del-group":
        data_dir = get_data_dir(conn)
        g = re.sub(r"[^a-zA-Z0-9_-]", "", argv[2])
        if not g or g.lower() in RESERVED_SAMBA_GROUPS:
            raise RuntimeError("Invalid or reserved group name")
        del_d = argv[3] == "1"
        sys_g = GROUP_PREFIX + g
        set_group_quota(g, 0, data_dir)
        shutil.copy2("/etc/samba/smb.conf", f"/etc/samba/smb.conf.bak.{datetime.datetime.now().strftime('%F_%H%M%S')}")
        out_lines, skip = [], False
        with open("/etc/samba/smb.conf") as fs:
            for line in fs:
                stripped = line.strip()
                if stripped == f"[{g}]":
                    skip = True
                    continue
                if stripped.startswith("["):
                    skip = False
                if not skip:
                    out_lines.append(line)
        with open("/etc/samba/smb.conf", "w") as fs:
            fs.writelines(out_lines)
        run(["groupdel", sys_g])
        if del_d and os.path.isdir(f"{data_dir}/groups/{g}"):
            shutil.rmtree(f"{data_dir}/groups/{g}", ignore_errors=True)
        run(["systemctl", "restart", "smbd", "nmbd"])
        sync_system_to_db(conn)
        log_audit(conn, "DEL_GROUP", g, f"Delete folder={del_d}")
        return "OK"
    elif cmd == "--api-backup-manual":
        note_s = argv[2] if len(argv) > 2 else ""
        run_full_backup(conn, "manual", note=note_s)
        return "OK"
    elif cmd == "--api-backup-start":
        note_s = argv[2] if len(argv) > 2 else ""
        return json.dumps(start_backup_async(note=note_s))
    elif cmd == "--api-backup-progress":
        bm = _get_backup_mod()
        return json.dumps({"ok": True, "job": bm.read_job_progress(APP_DIR)})
    elif cmd == "--api-backup-verify":
        bid = int(argv[2])
        with conn.cursor() as cur:
            cur.execute("SELECT name, snap_base, snap_dir, archive_blob, sha256 FROM backups WHERE id=%s", (bid,))
            row = cur.fetchone()
        if not row:
            raise RuntimeError("Sauvegarde introuvable.")
        bm = _get_backup_mod()
        s_base = row.get("snap_base") or get_backup_dir(conn)
        s_path = os.path.join(s_base, row["snap_dir"]) if row.get("snap_dir") else ""
        res = bm.verify_backup_integrity(s_path, row.get("archive_blob"), expected_sha256=row.get("sha256") or "")
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE backups SET last_verified_at=NOW(), last_verify_ok=%s WHERE id=%s",
                (1 if res["ok"] else 0, bid),
            )
        log_audit(conn, "BACKUP_VERIFY", format_backup_display_name(row["name"]), f"OK={res['ok']} members={res['members_count']}")
        return json.dumps(res)
    elif cmd == "--api-backup-lock":
        bid = int(argv[2])
        lock_val = 1 if str(argv[3] if len(argv) > 3 else "1").strip() in ("1", "true", "yes", "on") else 0
        with conn.cursor() as cur:
            cur.execute("UPDATE backups SET locked=%s WHERE id=%s", (lock_val, bid))
        log_audit(conn, "BACKUP_LOCK", f"id={bid}", f"locked={lock_val}")
        return "OK"
    elif cmd == "--api-backup-note":
        bid = int(argv[2])
        note_s = str(argv[3] if len(argv) > 3 else "").strip()[:240]
        with conn.cursor() as cur:
            cur.execute("UPDATE backups SET note=%s WHERE id=%s", (note_s, bid))
        log_audit(conn, "BACKUP_NOTE", f"id={bid}", note_s or "(cleared)")
        return "OK"
    elif cmd == "--api-backup-import":
        staged_p = str(argv[2] if len(argv) > 2 else "")
        mode = str(argv[3] if len(argv) > 3 else "inspect").strip()
        enc_pw = str(argv[4] if len(argv) > 4 else "")
        base_tmp = os.path.realpath(UPLOAD_TMP_DIR)
        real_p = os.path.realpath(staged_p)
        if not real_p.startswith(base_tmp + os.sep) or not os.path.isfile(real_p):
            raise RuntimeError("Fichier d'archive importé introuvable.")
        bm = _get_backup_mod()
        res = bm.import_backup_bundle(real_p, mode, load_db_conf(), app_dir=APP_DIR, password=enc_pw)
        if mode != "inspect":
            invalidate_settings_cache()
            try:
                conn.ping(reconnect=True)
                log_audit(conn, "BACKUP_IMPORT", mode, "Restored: " + ",".join(res.get("restored", [])))
            except Exception:
                pass
        return json.dumps(res)
    elif cmd == "--api-backup-offsite-get":
        bm = _get_backup_mod()
        return json.dumps({"ok": True, "offsite": bm.get_offsite_config(APP_DIR)})
    elif cmd == "--api-backup-offsite-set":
        bm = _get_backup_mod()
        patch = json.loads(argv[2]) if len(argv) > 2 else {}
        saved = bm.save_offsite_config(patch, APP_DIR)
        log_audit(conn, "BACKUP_OFFSITE", saved.get("host", ""), f"enabled={saved.get('enabled')} mode={saved.get('sync_mode')}")
        return json.dumps({"ok": True, "offsite": saved})
    elif cmd == "--api-backup-offsite-test":
        bm = _get_backup_mod()
        return json.dumps(bm.test_offsite_connection(APP_DIR))
    elif cmd == "--api-backup-offsite-run":
        bm = _get_backup_mod()
        res = bm.run_offsite_sync(get_backup_dir(conn), APP_DIR)
        log_audit(conn, "BACKUP_OFFSITE_SYNC", "manual", res.get("detail", ""))
        return json.dumps(res)
    elif cmd == "--api-restore":
        bid = int(argv[2])
        choice = argv[3] if len(argv) > 3 else "all"
        if choice.startswith("user:"):
            restore_backup(conn, bid, scope="user", target=choice.split(":", 1)[1])
        elif choice in ("public", "commun"):
            restore_backup(conn, bid, scope="public", target="Public")
        elif choice.startswith("group:"):
            restore_backup(conn, bid, scope="group", target=choice.split(":", 1)[1])
        elif choice in ("all_with_sys", "db_only", "sys_only"):
            restore_backup(conn, bid, scope=choice, target="")
        else:
            restore_backup(conn, bid, scope="all", target="")
        return "OK"
    elif cmd == "--api-del-backup":
        bid = int(argv[2])
        cur_bdir = get_backup_dir(conn)
        with conn.cursor() as cur:
            cur.execute("SELECT name, snap_base, snap_dir, locked FROM backups WHERE id=%s", (bid,))
            row = cur.fetchone()
            if row:
                if row.get("locked"):
                    raise RuntimeError("Cette sauvegarde est verrouillée (📌). Déverrouillez-la avant de la supprimer.")
                base = row["snap_base"] or cur_bdir
                if row["snap_dir"]:
                    p = os.path.join(base, row["snap_dir"])
                    if os.path.isdir(p):
                        shutil.rmtree(p, ignore_errors=True)
                cur.execute("DELETE FROM backups WHERE id=%s", (bid,))
                log_audit(conn, "DEL_BACKUP", format_backup_display_name(row["name"]), "Backup deleted")
        refresh_latest_symlink(cur_bdir)
        try:
            _get_backup_mod().invalidate_dedup_cache()
        except Exception:
            pass
        return "OK"
    elif cmd == "--api-set-retention":
        cnt = max(1, int(argv[2]))
        with conn.cursor() as cur:
            cur.execute("REPLACE INTO settings (k, v) VALUES ('retention_count', %s)", (str(cnt),))
        purge_planned_backups(conn)
        log_audit(conn, "RETENTION", f"{cnt} max scheduled backups", "Retention applied")
        return "OK"
    elif cmd == "--api-set-schedule":
        s_days = re.sub(r"[^a-zA-Z,*]", "", argv[2]) or "*"
        s_time = argv[3].strip()
        if not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", s_time):
            raise RuntimeError("Invalid time format (HH:MM expected).")
        with conn.cursor() as cur:
            cur.execute("REPLACE INTO settings (k, v) VALUES ('sched_days', %s), ('sched_time', %s)", (s_days, s_time))
        apply_systemd_timers(conn)
        log_audit(conn, "SCHEDULE", f"{s_days} at {s_time}", "Backup schedule saved")
        return "OK"
    elif cmd == "--api-set-data-dir":
        move_flag = len(argv) > 3 and argv[3] == "1"
        api_set_data_dir(conn, argv[2], move_flag)
        return "OK"
    elif cmd == "--api-set-backup-dir":
        raw_dir = os.path.normpath(argv[2].strip()).rstrip("/")
        move_flag = len(argv) > 3 and argv[3] == "1"
        data_dir = get_data_dir(conn)
        if is_forbidden_system_dir(raw_dir) or raw_dir == data_dir or raw_dir.startswith(data_dir + "/"):
            raise RuntimeError("Invalid path. Choose a dedicated folder (e.g., /mnt/backup-data).")
        old_dir = get_backup_dir(conn)
        os.makedirs(raw_dir, exist_ok=True)
        os.chmod(raw_dir, 0o755)
        moved_msg = "Backup path updated"
        if move_flag and old_dir != raw_dir and os.path.isdir(old_dir):
            old_real = os.path.realpath(old_dir)
            new_real = os.path.realpath(raw_dir)
            if new_real == old_real or new_real.startswith(old_real + os.sep):
                raise RuntimeError("Cannot move backup directory into itself.")
            snaps_to_move = [
                d for d in os.listdir(old_dir)
                if os.path.isdir(os.path.join(old_dir, d)) and re.match(r"^(auto-|manual-)20\d{2}-", d)
            ]
            if snaps_to_move:
                res = run(["rsync", "-aH", "--include=auto-20*/***", "--include=manual-20*/***", "--exclude=*", f"{old_dir}/", f"{raw_dir}/"])
                if res.returncode != 0:
                    raise RuntimeError(f"Move error (rsync): {res.stderr or res.stdout}")
                for d in snaps_to_move:
                    shutil.rmtree(os.path.join(old_dir, d), ignore_errors=True)
                old_latest = os.path.join(old_dir, "latest")
                if os.path.lexists(old_latest):
                    os.unlink(old_latest)
                with conn.cursor() as cur:
                    cur.execute("UPDATE backups SET snap_base=%s WHERE snap_base=%s OR snap_base=''", (raw_dir, old_dir))
                moved_msg = f"Moved {len(snaps_to_move)} backup(s) from {old_dir} to {raw_dir}"
            else:
                moved_msg = f"Path changed from {old_dir} to {raw_dir} (no snapshots to move)"
        with conn.cursor() as cur:
            cur.execute("REPLACE INTO settings (k, v) VALUES ('backup_dir', %s)", (raw_dir,))
        refresh_latest_symlink(raw_dir)
        log_audit(conn, "BACKUP_DIR", raw_dir, moved_msg)
        return "OK"
    elif cmd == "--api-set-admins":
        raw_admins = [re.sub(r"[^a-zA-Z0-9._-]", "", x.strip()) for x in argv[2].split(",") if x.strip()]
        raw_admins = [x for x in raw_admins if x]
        if not raw_admins:
            raise RuntimeError("At least one administrator is required.")
        val = ",".join(dict.fromkeys(raw_admins))
        with conn.cursor() as cur:
            cur.execute("REPLACE INTO settings (k, v) VALUES ('admin_users', %s)", (val,))
        invalidate_settings_cache()
        log_audit(conn, "ADMIN_USERS", val, "Web admins updated")
        return "OK"
    elif cmd == "--api-perf-status":
        pm = _get_perf_mod()
        return json.dumps(pm.get_server_perf_status(conn=conn, use_cache=False))
    elif cmd == "--api-perf-apply":
        pm = _get_perf_mod()
        res = pm.apply_server_tuning(conn=conn)
        if _DB_POOL is not None:
            _DB_POOL.close_all()
        invalidate_settings_cache()
        try:
            conn.ping(reconnect=True)
            summary = f"MariaDB={res['mariadb']['ok']} PHP={res['php_opcache']['ok']} Apache={res['apache']['ok']}"
            log_audit(conn, "PERF_TUNE", "server", summary)
        except Exception:
            pass
        return json.dumps(res)
    else:
        raise RuntimeError("Unknown command")

def execute_api(args, shared_conn=None):
    own_conn = shared_conn is None
    used_pool = own_conn and (_DB_POOL is not None)
    conn = shared_conn if shared_conn is not None else (_DB_POOL.acquire() if used_pool else get_db())
    broken_conn = False
    cmd_name = str(args[0]) if args else ""
    try:
        argv = ["samba-manager-db.py"] + [str(a) for a in args]
        out = dispatch_command(argv, conn)
        if cmd_name == "--api-perf-apply":
            broken_conn = True
        return 0, str(out if out is not None else "")
    except SystemExit as se:
        if isinstance(se.code, int):
            return se.code, ""
        return 1, str(se.code or "Error")
    except Exception as e:
        if isinstance(e, (pymysql.err.OperationalError, pymysql.err.InterfaceError)):
            broken_conn = True
        return 1, str(e)
    finally:
        if own_conn:
            if used_pool and _DB_POOL is not None:
                _DB_POOL.release(conn, broken=broken_conn)
            else:
                try:
                    conn.close()
                except Exception:
                    pass

def main(custom_argv=None, shared_conn=None):
    if custom_argv is not None:
        args = [str(a) for a in custom_argv]
    elif len(sys.argv) > 1 and sys.argv[1] == "--stdin-json":
        args = json.loads(sys.stdin.read())
    else:
        args = sys.argv[1:]
    rc, out = execute_api(args, shared_conn=shared_conn)
    if rc == 0:
        if out:
            print(out)
    else:
        if out:
            print(out, file=sys.stderr)
        sys.exit(rc)

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(str(e), file=sys.stderr)
        sys.exit(1)
