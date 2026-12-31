#!/usr/bin/env python3
"""
IsrBox On-Demand Native Firefox Manager (Xvfb + Openbox + x11vnc + noVNC/websockify).
Enforces strictly ONE Firefox session per user, isolated Linux credentials/profile,
direct Downloads into the user's Samba home share, and zero RAM usage when closed.
"""
import os
import re
import pwd
import grp
import time
import json
import errno
import signal
import shutil
import socket
import secrets
import datetime
import resource
import threading
import subprocess

RUN_DIR = "/run/samba-manager-firefox"
TOKENS_FILE = os.path.join(RUN_DIR, "tokens.cfg")
WEBSOCKIFY_PID_FILE = os.path.join(RUN_DIR, "websockify.pid")
PROFILE_BASE_DIR = "/var/lib/isrbox-firefox"
LIMITS_FILE = os.path.join(PROFILE_BASE_DIR, "limits.json")
NO_DL_DIR = os.path.join(PROFILE_BASE_DIR, ".no-downloads")
POLICIES_PATH = "/etc/firefox/policies/policies.json"
APACHE_SITE_CONF = "/etc/apache2/sites-available/samba-manager.conf"
NOVNC_WEB_DIR = "/usr/share/novnc"
WEBSOCKIFY_PORT = 6080
DISPLAY_MIN = 20
DISPLAY_MAX = 99

_LOCK = threading.Lock()
_SAFE_USER_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}\Z")
_DOMAIN_RE = re.compile(r"^[a-zA-Z0-9.-]{1,253}\Z")
_LAST_STOP_REASONS = {}
_WATCHDOG_STARTED = False


def _safe_write_owned(path, data, uid, gid, mode=0o600):
    """Write a file safely without following symlinks and set ownership/mode via FD."""
    if os.path.islink(path):
        os.unlink(path)
    flags = os.O_WRONLY | os.O_CREAT | os.O_TRUNC | getattr(os, "O_NOFOLLOW", 0)
    fd = os.open(path, flags, mode)
    try:
        raw = data if isinstance(data, (bytes, bytearray)) else str(data).encode("utf-8")
        os.fchown(fd, uid, gid)
        os.fchmod(fd, mode)
        view = memoryview(raw)
        sent = 0
        while sent < len(view):
            n = os.write(fd, view[sent:])
            if n <= 0:
                raise OSError("Short write")
            sent += n
    finally:
        os.close(fd)

DEFAULT_LIMITS = {
    "enabled": True,
    "max_concurrent": 5,
    "max_ram_mb": 1536,
    "max_cpu_pct": 100,
    "max_tasks": 1024,
    "max_content_procs": 4,
    "idle_timeout_min": 20,
    "max_session_min": 120,
    "daily_quota_min": 0,
    "filter_mode": "off",
    "blocked_domains": [],
    "allowed_domains": [],
    "disable_addons": False,
    "disable_private": False,
    "disable_downloads": False,
    "disable_about_config": False,
    "disabled_users": [],
    "user_daily_quotas": {},
}


def _clean_domains(raw_list):
    if isinstance(raw_list, str):
        items = re.split(r"[\s,;]+", raw_list)
    elif isinstance(raw_list, list):
        items = raw_list
    else:
        items = []
    out = []
    seen = set()
    for item in items:
        d = str(item or "").strip().lower()
        d = re.sub(r"^https?://", "", d)
        d = d.split("/", 1)[0].split(":", 1)[0].lstrip("*.")
        if d and "." in d and _DOMAIN_RE.match(d) and d not in seen:
            seen.add(d)
            out.append(d)
    return out[:200]


def sanitize_limits(raw):
    src = raw if isinstance(raw, dict) else {}
    cfg = dict(DEFAULT_LIMITS)

    def _b(k):
        v = src.get(k, cfg[k])
        if isinstance(v, bool):
            return v
        return str(v).strip().lower() in ("1", "true", "yes", "on")

    def _i(k, lo, hi):
        try:
            v = int(src.get(k, cfg[k]))
        except (ValueError, TypeError):
            v = int(cfg[k])
        return max(lo, min(hi, v))

    cfg["enabled"] = _b("enabled")
    cfg["max_concurrent"] = _i("max_concurrent", 0, 50)
    cfg["max_ram_mb"] = _i("max_ram_mb", 0, 32768)
    if 0 < cfg["max_ram_mb"] < 384:
        cfg["max_ram_mb"] = 384
    cfg["max_cpu_pct"] = _i("max_cpu_pct", 0, 1600)
    if 0 < cfg["max_cpu_pct"] < 25:
        cfg["max_cpu_pct"] = 25
    cfg["max_tasks"] = _i("max_tasks", 0, 8192)
    # Modern Firefox needs ~300-500 pthreads across parent + content/sandbox processes;
    # auto-upgrade legacy values (< 512, e.g. old 256 default) to 1024 to prevent EAGAIN tab crashes.
    if 0 < cfg["max_tasks"] < 512:
        cfg["max_tasks"] = 1024
    cfg["max_content_procs"] = _i("max_content_procs", 1, 8)
    cfg["idle_timeout_min"] = _i("idle_timeout_min", 0, 1440)
    cfg["max_session_min"] = _i("max_session_min", 0, 1440)
    cfg["daily_quota_min"] = _i("daily_quota_min", 0, 1440)

    fm = str(src.get("filter_mode", cfg["filter_mode"]) or "off").strip().lower()
    cfg["filter_mode"] = fm if fm in ("off", "blacklist", "whitelist") else "off"
    cfg["blocked_domains"] = _clean_domains(src.get("blocked_domains", []))
    cfg["allowed_domains"] = _clean_domains(src.get("allowed_domains", []))

    cfg["disable_addons"] = _b("disable_addons")
    cfg["disable_private"] = _b("disable_private")
    cfg["disable_downloads"] = _b("disable_downloads")
    cfg["disable_about_config"] = _b("disable_about_config")

    raw_dis = src.get("disabled_users", [])
    if isinstance(raw_dis, str):
        raw_dis = [x.strip() for x in raw_dis.split(",") if x.strip()]
    dis_clean = []
    for u in (raw_dis if isinstance(raw_dis, list) else []):
        us = str(u or "").strip()
        if _SAFE_USER_RE.match(us) and us not in dis_clean:
            dis_clean.append(us)
    cfg["disabled_users"] = dis_clean

    raw_uq = src.get("user_daily_quotas", {})
    uq_clean = {}
    if isinstance(raw_uq, dict):
        for k, v in raw_uq.items():
            ks = str(k or "").strip()
            if not _SAFE_USER_RE.match(ks):
                continue
            if v is None or str(v).strip() == "":
                continue
            try:
                mins = int(v)
                if 0 <= mins <= 1440:
                    uq_clean[ks] = mins
            except (ValueError, TypeError):
                pass
    cfg["user_daily_quotas"] = uq_clean
    return cfg


def get_firefox_limits():
    try:
        if os.path.isfile(LIMITS_FILE):
            with open(LIMITS_FILE, "r", encoding="utf-8") as f:
                return sanitize_limits(json.load(f))
    except Exception:
        pass
    return dict(DEFAULT_LIMITS)


def _domain_to_patterns(domains):
    pats = []
    for d in domains:
        pats.append(f"*://{d}/*")
        pats.append(f"*://*.{d}/*")
    return pats


def apply_firefox_policies(limits=None):
    """Write official Mozilla Enterprise policies.json (root-owned, unbypassable by users)."""
    cfg = sanitize_limits(limits if limits is not None else get_firefox_limits())
    pol = {}

    if cfg["filter_mode"] == "blacklist" and cfg["blocked_domains"]:
        pol["WebsiteFilter"] = {
            "Block": _domain_to_patterns(cfg["blocked_domains"]),
        }
    elif cfg["filter_mode"] == "whitelist" and cfg["allowed_domains"]:
        pol["WebsiteFilter"] = {
            "Block": ["<all_urls>"],
            "Exceptions": _domain_to_patterns(cfg["allowed_domains"]),
        }

    if cfg["disable_addons"]:
        pol["BlockAboutAddons"] = True
        pol["InstallAddonsPermission"] = {"Default": False}

    if cfg["disable_private"]:
        pol["DisablePrivateBrowsing"] = True

    if cfg["disable_about_config"]:
        pol["BlockAboutConfig"] = True
        pol["DisableDeveloperTools"] = True

    if cfg["disable_downloads"]:
        try:
            os.makedirs(NO_DL_DIR, mode=0o555, exist_ok=True)
            os.chmod(NO_DL_DIR, 0o555)
        except OSError:
            pass
        pol["BlockAboutDownloads"] = True
        pol["PromptForDownload"] = False
        pol["DownloadDirectory"] = NO_DL_DIR
        pol["Preferences"] = {
            "browser.download.folderList": {"Value": 2, "Status": "locked"},
            "browser.download.dir": {"Value": NO_DL_DIR, "Status": "locked"},
            "browser.download.useDownloadDir": {"Value": True, "Status": "locked"},
        }

    payload = json.dumps({"policies": pol}, indent=2, ensure_ascii=False) + "\n"
    written = []
    for target in (POLICIES_PATH, "/usr/lib/firefox/distribution/policies.json"):
        parent = os.path.dirname(target)
        if target != POLICIES_PATH and not os.path.isdir("/usr/lib/firefox"):
            continue
        try:
            os.makedirs(parent, mode=0o755, exist_ok=True)
            tmp_p = target + ".tmp"
            with open(tmp_p, "w", encoding="utf-8") as f:
                f.write(payload)
            os.chmod(tmp_p, 0o644)
            os.replace(tmp_p, target)
            written.append(target)
        except OSError:
            pass
    return {"written": written, "policies": pol}


def save_firefox_limits(raw_cfg):
    cfg = sanitize_limits(raw_cfg)
    os.makedirs(PROFILE_BASE_DIR, mode=0o755, exist_ok=True)
    tmp_p = LIMITS_FILE + ".tmp"
    with open(tmp_p, "w", encoding="utf-8") as f:
        json.dump(cfg, f, indent=2, ensure_ascii=False)
    os.chmod(tmp_p, 0o600)
    os.replace(tmp_p, LIMITS_FILE)
    pol_res = apply_firefox_policies(cfg)
    # Immediately enforce disable on currently running sessions
    with _LOCK:
        for u, sess in list(_list_all_sessions().items()):
            if not _is_session_alive(sess):
                continue
            if (not cfg["enabled"]) or (u in cfg["disabled_users"]):
                _LAST_STOP_REASONS[u] = {"reason": "admin_disabled", "at": int(time.time())}
                _cleanup_user_session_unlocked(u)
    return {"ok": True, "limits": cfg, "policies_written": pol_res["written"]}


def _today_str():
    return datetime.date.today().isoformat()


def _usage_file_for_date(day_str=None):
    return os.path.join(PROFILE_BASE_DIR, f"usage_{day_str or _today_str()}.json")


def _load_usage_today():
    fp = _usage_file_for_date()
    try:
        if os.path.isfile(fp):
            with open(fp, "r", encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                return {str(k): max(0, int(v)) for k, v in d.items()}
    except Exception:
        pass
    return {}


def _save_usage_today(data):
    try:
        os.makedirs(PROFILE_BASE_DIR, mode=0o755, exist_ok=True)
        fp = _usage_file_for_date()
        tmp_p = fp + ".tmp"
        with open(tmp_p, "w", encoding="utf-8") as f:
            json.dump(data, f)
        os.chmod(tmp_p, 0o600)
        os.replace(tmp_p, fp)
        # Prune usage files older than 14 days
        cutoff = (datetime.date.today() - datetime.timedelta(days=14)).isoformat()
        for fn in os.listdir(PROFILE_BASE_DIR):
            if fn.startswith("usage_") and fn.endswith(".json"):
                dpart = fn[6:-5]
                if len(dpart) == 10 and dpart < cutoff:
                    try:
                        os.unlink(os.path.join(PROFILE_BASE_DIR, fn))
                    except OSError:
                        pass
    except Exception:
        pass


def _account_session_usage_unlocked(username, sess, now=None):
    if not sess:
        return 0
    ts = int(now if now is not None else time.time())
    last_acc = int(sess.get("last_accounted_at") or sess.get("started_at") or ts)
    delta = max(0, min(3600, ts - last_acc))
    usage = _load_usage_today()
    if delta > 0:
        usage[username] = int(usage.get(username, 0)) + delta
        _save_usage_today(usage)
        sess["last_accounted_at"] = ts
        _write_session(username, sess)
    return int(usage.get(username, 0))


def get_effective_daily_quota_min(limits, username):
    uq = limits.get("user_daily_quotas") or {}
    if username in uq:
        return int(uq[username])
    return int(limits.get("daily_quota_min") or 0)


def is_user_allowed(username, limits=None):
    u = _validate_user(username)
    cfg = limits if limits is not None else get_firefox_limits()
    if not cfg.get("enabled", True):
        return False
    if u in (cfg.get("disabled_users") or []):
        return False
    return True


def _compute_session_remaining_sec(limits, username, sess, used_today_sec, now=None):
    ts = int(now if now is not None else time.time())
    rems = []
    max_sess_m = int(limits.get("max_session_min") or 0)
    if max_sess_m > 0 and sess:
        elapsed = max(0, ts - int(sess.get("started_at") or ts))
        rems.append(max(0, max_sess_m * 60 - elapsed))
    daily_m = get_effective_daily_quota_min(limits, username)
    if daily_m > 0:
        rems.append(max(0, daily_m * 60 - int(used_today_sec)))
    if not rems:
        return None
    return min(rems)


def _read_session_resource_usage(username, sess):
    """Returns (ram_mb, proc_count) for a user's Firefox session."""
    ram_bytes = 0
    procs = 0
    unit = (sess or {}).get("cgroup_unit") or ""
    if unit:
        for cg_path in (
            f"/sys/fs/cgroup/isrbox-firefox.slice/{unit}/memory.current",
            f"/sys/fs/cgroup/system.slice/{unit}/memory.current",
        ):
            if os.path.isfile(cg_path):
                try:
                    ram_bytes = int(open(cg_path, "r", encoding="utf-8").read().strip())
                except Exception:
                    pass
                procs_p = os.path.join(os.path.dirname(cg_path), "cgroup.procs")
                if os.path.isfile(procs_p):
                    try:
                        procs = len([ln for ln in open(procs_p, "r", encoding="utf-8").read().splitlines() if ln.strip()])
                    except Exception:
                        pass
                if ram_bytes > 0:
                    return round(ram_bytes / (1024 * 1024), 1), max(1, procs)
    # Fallback: scan /proc for processes owned by this user matching firefox/Xvfb/openbox/x11vnc
    try:
        uid = pwd.getpwnam(username).pw_uid
        rss_kb = 0
        for entry in os.listdir("/proc"):
            if not entry.isdigit():
                continue
            st_p = f"/proc/{entry}/status"
            try:
                with open(st_p, "r", encoding="utf-8", errors="ignore") as f:
                    txt = f.read()
                m_uid = re.search(r"^Uid:\s+(\d+)", txt, re.M)
                if not m_uid or int(m_uid.group(1)) != uid:
                    continue
                m_name = re.search(r"^Name:\s+(\S+)", txt, re.M)
                pname = (m_name.group(1) if m_name else "").lower()
                if not any(k in pname for k in ("firefox", "web content", "isolated web", "rdd", "utility", "socket process", "xvfb", "xtigervnc", "openbox", "x11vnc", "gecko")):
                    continue
                procs += 1
                m_rss = re.search(r"^VmRSS:\s+(\d+)", txt, re.M)
                if m_rss:
                    rss_kb += int(m_rss.group(1))
            except OSError:
                continue
        return round(rss_kb / 1024.0, 1), procs
    except Exception:
        return 0.0, 0

OPENBOX_RC_XML = """<?xml version="1.0" encoding="UTF-8"?>
<openbox_config xmlns="http://openbox.org/3.4/rc">
  <desktops>
    <number>1</number>
    <firstdesk>1</firstdesk>
    <popupTime>0</popupTime>
  </desktops>
  <applications>
    <application type="normal">
      <decor>no</decor>
      <maximized>yes</maximized>
      <position force="yes"><x>0</x><y>0</y></position>
    </application>
  </applications>
</openbox_config>
"""

APACHE_PROXY_MARKER_V3 = "# IsrBox Firefox noVNC Proxy v3"
APACHE_PROXY_END_MARKER = "# End IsrBox Firefox noVNC Proxy"
APACHE_PROXY_BLOCK = f"""    {APACHE_PROXY_MARKER_V3}
    ProxyTimeout 3600
    ProxyPass /firefox-vnc/websockify ws://127.0.0.1:{WEBSOCKIFY_PORT}/websockify
    ProxyPassReverse /firefox-vnc/websockify ws://127.0.0.1:{WEBSOCKIFY_PORT}/websockify
    ProxyPass /firefox-vnc/ http://127.0.0.1:{WEBSOCKIFY_PORT}/
    ProxyPassReverse /firefox-vnc/ http://127.0.0.1:{WEBSOCKIFY_PORT}/
    {APACHE_PROXY_END_MARKER}
"""
APACHE_PROXY_BLOCK_LEGACY = f"""    {APACHE_PROXY_MARKER_V3}
    ProxyTimeout 3600
    RewriteEngine On
    RewriteCond %{{HTTP:Upgrade}} =websocket [NC]
    RewriteRule ^/firefox-vnc/(.*)$ ws://127.0.0.1:{WEBSOCKIFY_PORT}/$1 [P,L]
    ProxyPass /firefox-vnc/ http://127.0.0.1:{WEBSOCKIFY_PORT}/
    ProxyPassReverse /firefox-vnc/ http://127.0.0.1:{WEBSOCKIFY_PORT}/
    {APACHE_PROXY_END_MARKER}
"""


def _validate_user(username):
    u = str(username or "").strip()
    if not _SAFE_USER_RE.match(u):
        raise RuntimeError("Invalid username.")
    return u


def _ensure_run_dir():
    os.makedirs(RUN_DIR, mode=0o750, exist_ok=True)
    if not os.path.exists(TOKENS_FILE):
        with open(TOKENS_FILE, "w", encoding="utf-8") as f:
            f.write("")
        os.chmod(TOKENS_FILE, 0o600)


def _session_file(username):
    return os.path.join(RUN_DIR, f"session_{username}.json")


def _passwd_file(username):
    return os.path.join(PROFILE_BASE_DIR, username, "vnc.passwd")


def _tail_file(path, max_chars=300):
    try:
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8", errors="ignore") as f:
                data = f.read().strip()
            if data:
                return data[-max_chars:]
    except Exception:
        pass
    return ""


def _ensure_x11_unix_dir():
    try:
        os.makedirs("/tmp/.X11-unix", exist_ok=True)
        os.chmod("/tmp/.X11-unix", 0o1777)
    except OSError:
        pass


def _is_pid_alive(pid):
    try:
        p = int(pid)
        if p <= 1:
            return False
        os.kill(p, 0)
        # Ensure it's not a zombie
        stat_p = f"/proc/{p}/stat"
        if os.path.isfile(stat_p):
            with open(stat_p, "r", encoding="utf-8", errors="ignore") as f:
                data = f.read()
            rp = data.rfind(")")
            if rp > 0 and data[rp + 2:rp + 3] == "Z":
                return False
        return True
    except (ValueError, TypeError, ProcessLookupError):
        return False
    except PermissionError:
        return True


def _kill_pid(pid, wait_sec=0.8):
    try:
        p = int(pid)
        if p <= 1:
            return
        try:
            pgid = os.getpgid(p)
        except OSError:
            pgid = None
        if pgid and pgid == p and pgid != os.getpgid(0):
            os.killpg(pgid, signal.SIGTERM)
        else:
            os.kill(p, signal.SIGTERM)
    except Exception:
        return
    deadline = time.time() + wait_sec
    while time.time() < deadline:
        if not _is_pid_alive(p):
            return
        time.sleep(0.08)
    try:
        try:
            pgid = os.getpgid(p)
        except OSError:
            pgid = None
        if pgid and pgid == p and pgid != os.getpgid(0):
            os.killpg(pgid, signal.SIGKILL)
        else:
            os.kill(p, signal.SIGKILL)
    except Exception:
        pass


def _is_port_open(port, host="127.0.0.1"):
    try:
        with socket.create_connection((host, int(port)), timeout=0.4):
            return True
    except OSError:
        return False


def _find_firefox_binary():
    for candidate in ("/usr/bin/firefox", "/usr/bin/firefox-esr", "/usr/local/bin/firefox"):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            # Detect Ubuntu Snap wrapper script which breaks with custom HOME / non-login users
            try:
                with open(candidate, "rb") as f:
                    head = f.read(512)
                if b"snap" in head and head.startswith(b"#!"):
                    continue
            except Exception:
                pass
            return candidate
    for name in ("firefox", "firefox-esr"):
        found = shutil.which(name)
        if found:
            return found
    return None


def _find_websockify_cmd():
    if shutil.which("websockify"):
        return ["websockify"]
    try:
        r = subprocess.run(["python3", "-c", "import websockify"], capture_output=True, timeout=4)
        if r.returncode == 0:
            return ["python3", "-m", "websockify"]
    except Exception:
        pass
    return None


def _replace_apache_proxy_block(txt, block):
    # Remove any existing versioned delimited block (v2, v3, etc.)
    cleaned = re.sub(
        r"\n?[ \t]*# IsrBox Firefox noVNC Proxy v\d+.*?# End IsrBox Firefox noVNC Proxy[ \t]*\n?",
        "\n",
        txt,
        flags=re.DOTALL,
    )
    # Remove any legacy v1 block (v0.14.0 / v0.14.1)
    cleaned = re.sub(
        r"\n?[ \t]*# IsrBox Firefox noVNC Proxy[ \t]*\n"
        r"(?:[ \t]*(?:ProxyPreserveHost|ProxyTimeout|ProxyPass|ProxyPassReverse|RewriteEngine|RewriteCond|RewriteRule)[^\n]*\n)*",
        "\n",
        cleaned,
    )
    if "</VirtualHost>" not in cleaned:
        return None
    # Patch every <VirtualHost> block serving IsrBox (/web or SSLEngine on)
    def _inject_vhost(m):
        vh = m.group(0)
        if ("/web" in vh) or ("SSLEngine" in vh) or (cleaned.count("</VirtualHost>") == 1):
            end_i = vh.rfind("</VirtualHost>")
            return vh[:end_i].rstrip("\n") + "\n" + block + vh[end_i:]
        return vh
    patched = re.sub(r"<VirtualHost\b.*?</VirtualHost>", _inject_vhost, cleaned, flags=re.DOTALL)
    if APACHE_PROXY_END_MARKER not in patched:
        idx = cleaned.rfind("</VirtualHost>")
        return cleaned[:idx].rstrip("\n") + "\n" + block + cleaned[idx:]
    return patched


def _apache_site_conf_paths():
    paths = []
    seen = set()
    def _add(p):
        if os.path.isfile(p):
            rp = os.path.realpath(p)
            if rp not in seen:
                seen.add(rp)
                paths.append(rp)
    _add(APACHE_SITE_CONF)
    _add("/etc/apache2/sites-available/samba-manager-le-ssl.conf")
    en_dir = "/etc/apache2/sites-enabled"
    if os.path.isdir(en_dir):
        try:
            for fn in sorted(os.listdir(en_dir)):
                if not fn.endswith(".conf"):
                    continue
                fp = os.path.join(en_dir, fn)
                if not os.path.isfile(fp):
                    continue
                try:
                    txt = open(fp, "r", encoding="utf-8", errors="ignore").read()
                except OSError:
                    continue
                if "samba-manager" in fn or "/opt/samba-manager/web" in txt:
                    _add(fp)
        except OSError:
            pass
    return paths


def check_apache_proxy_configured():
    paths = _apache_site_conf_paths()
    if not paths:
        return False
    try:
        for p in paths:
            with open(p, "r", encoding="utf-8", errors="ignore") as f:
                txt = f.read()
            if APACHE_PROXY_MARKER_V3 not in txt or "ws://127.0.0.1:" not in txt or "nocanon" in txt:
                return False
        if shutil.which("apache2ctl"):
            r_mod = subprocess.run(["apache2ctl", "-M"], capture_output=True, text=True, timeout=8)
            if r_mod.returncode == 0 and "proxy_wstunnel_module" not in (r_mod.stdout + r_mod.stderr):
                return False
        return True
    except Exception:
        return False


def ensure_apache_proxy():
    paths = _apache_site_conf_paths()
    if not paths:
        return False
    backups = {}
    try:
        subprocess.run(
            ["a2enmod", "proxy", "proxy_http", "proxy_wstunnel", "rewrite"],
            capture_output=True,
            timeout=20,
        )
        for p in paths:
            with open(p, "r", encoding="utf-8") as f:
                backups[p] = f.read()

        if not check_apache_proxy_configured():
            for p, orig_txt in backups.items():
                new_txt = _replace_apache_proxy_block(orig_txt, APACHE_PROXY_BLOCK)
                if new_txt is None:
                    continue
                with open(p, "w", encoding="utf-8") as f:
                    f.write(new_txt)
            chk = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
            if chk.returncode != 0:
                for p, orig_txt in backups.items():
                    legacy_txt = _replace_apache_proxy_block(orig_txt, APACHE_PROXY_BLOCK_LEGACY)
                    if legacy_txt is not None:
                        with open(p, "w", encoding="utf-8") as f:
                            f.write(legacy_txt)
                chk2 = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
                if chk2.returncode != 0:
                    for p, orig_txt in backups.items():
                        with open(p, "w", encoding="utf-8") as f:
                            f.write(orig_txt)
                    raise RuntimeError(f"Apache configtest failed: {chk2.stderr or chk2.stdout}")
        else:
            chk = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
            if chk.returncode != 0:
                raise RuntimeError(f"Apache configtest failed: {chk.stderr or chk.stdout}")

        subprocess.run(["systemctl", "reload", "apache2"], capture_output=True, timeout=20)
        if shutil.which("apache2ctl"):
            r_m = subprocess.run(["apache2ctl", "-M"], capture_output=True, text=True, timeout=8)
            if r_m.returncode == 0 and "proxy_wstunnel_module" not in (r_m.stdout + r_m.stderr):
                subprocess.run(["apache2ctl", "graceful"], capture_output=True, timeout=15)
        return True
    except Exception as e:
        if backups:
            try:
                chk_cur = subprocess.run(["apache2ctl", "configtest"], capture_output=True, timeout=10)
                if chk_cur.returncode != 0:
                    for p, orig_txt in backups.items():
                        with open(p, "w", encoding="utf-8") as f:
                            f.write(orig_txt)
            except Exception:
                pass
        raise RuntimeError(f"Failed to configure Apache WebSocket proxy: {e}")


def _find_tigervnc_bin():
    return shutil.which("Xtigervnc") or ""


def _find_tigervnc_passwd_bin():
    return shutil.which("tigervncpasswd") or shutil.which("vncpasswd") or ""


def _write_vnc_passwd(pw_file, vnc_pass, uid, gid, use_tigervnc):
    if use_tigervnc:
        pw_bin = _find_tigervnc_passwd_bin()
        if not pw_bin:
            raise RuntimeError("tigervncpasswd is not installed.")
        r = subprocess.run(
            [pw_bin, "-f"],
            input=(vnc_pass + "\n").encode("utf-8"),
            capture_output=True,
            timeout=5,
        )
        if r.returncode != 0 or len(r.stdout) < 8:
            raise RuntimeError(f"tigervncpasswd failed: {(r.stderr or b'').decode('utf-8', errors='replace')[:200]}")
        _safe_write_owned(pw_file, r.stdout, uid, gid, 0o600)
    else:
        _safe_write_owned(pw_file, vnc_pass + "\n", uid, gid, 0o600)


def ensure_tigervnc_installed():
    """Best-effort auto-install of tigervnc-standalone-server (~2.8 MB) for native dynamic noVNC resize."""
    if _find_tigervnc_bin() and _find_tigervnc_passwd_bin():
        return True
    if not _find_firefox_binary() or not shutil.which("apt-get"):
        return False
    try:
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, timeout=120)
        r = subprocess.run(
            ["apt-get", "install", "-y", "-qq", "tigervnc-standalone-server"],
            env=env,
            capture_output=True,
            timeout=240,
        )
        return r.returncode == 0 and bool(_find_tigervnc_bin())
    except Exception:
        return False


def check_stack_installed():
    missing = []
    ff_bin = _find_firefox_binary()
    has_tiger = bool(_find_tigervnc_bin() and _find_tigervnc_passwd_bin())
    if not ff_bin:
        missing.append("firefox (native .deb)")
    if not has_tiger:
        if not shutil.which("Xvfb"):
            missing.append("xvfb")
        if not shutil.which("x11vnc"):
            missing.append("x11vnc")
    if not shutil.which("openbox"):
        missing.append("openbox")
    if not _find_websockify_cmd():
        missing.append("python3-websockify")
    if not os.path.isfile(os.path.join(NOVNC_WEB_DIR, "vnc.html")):
        missing.append("novnc")
    proxy_ok = check_apache_proxy_configured()
    return {
        "installed": len(missing) == 0,
        "missing": missing,
        "firefox_bin": ff_bin or "",
        "apache_proxy_ok": proxy_ok,
        "dynamic_resize": has_tiger,
    }


def _read_session(username):
    p = _session_file(username)
    if not os.path.isfile(p):
        return None
    try:
        with open(p, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def _write_session(username, sess):
    _ensure_run_dir()
    p = _session_file(username)
    tmp = p + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(sess, f)
    os.chmod(tmp, 0o600)
    os.replace(tmp, p)


def _is_session_alive(sess):
    if not sess:
        return False
    return (
        _is_pid_alive(sess.get("xvfb_pid"))
        and _is_pid_alive(sess.get("vnc_pid"))
        and _is_pid_alive(sess.get("firefox_pid"))
    )


def _list_all_sessions():
    _ensure_run_dir()
    out = {}
    for fn in os.listdir(RUN_DIR):
        if fn.startswith("session_") and fn.endswith(".json"):
            u = fn[len("session_"):-len(".json")]
            s = _read_session(u)
            if s:
                out[u] = s
    return out


def _sync_tokens_file():
    _ensure_run_dir()
    lines = []
    for u, s in _list_all_sessions().items():
        if _is_session_alive(s) and s.get("token") and s.get("vnc_port"):
            lines.append(f"{s['token']}: 127.0.0.1:{int(s['vnc_port'])}\n")
    tmp = TOKENS_FILE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        f.writelines(lines)
    os.chmod(tmp, 0o600)
    os.replace(tmp, TOKENS_FILE)


def _pid_matches_websockify_tokens(pid):
    try:
        with open(f"/proc/{int(pid)}/cmdline", "rb") as f:
            raw = f.read().decode("utf-8", errors="ignore")
        return ("websockify" in raw) and ("TokenFile" in raw) and (TOKENS_FILE in raw)
    except Exception:
        return False


def _ensure_websockify_running():
    _ensure_run_dir()
    if os.path.isfile(WEBSOCKIFY_PID_FILE):
        try:
            with open(WEBSOCKIFY_PID_FILE, "r", encoding="utf-8") as f:
                old_pid = int(f.read().strip())
            if _is_pid_alive(old_pid) and _is_port_open(WEBSOCKIFY_PORT):
                if _pid_matches_websockify_tokens(old_pid):
                    return old_pid
                _kill_pid(old_pid, wait_sec=1.5)
        except Exception:
            pass
    if _is_port_open(WEBSOCKIFY_PORT):
        # Check if a stale unmanaged websockify holds port 6080
        if shutil.which("pkill"):
            try:
                subprocess.run(["pkill", "-TERM", "-f", f"127.0.0.1:{WEBSOCKIFY_PORT}"], capture_output=True, timeout=3)
                time.sleep(0.4)
            except Exception:
                pass
        if _is_port_open(WEBSOCKIFY_PORT):
            return 0
    cmd_base = _find_websockify_cmd()
    if not cmd_base:
        raise RuntimeError("websockify is not installed.")
    cmd = cmd_base + [
        "--web", NOVNC_WEB_DIR,
        "--heartbeat", "30",
        "--token-plugin", "TokenFile",
        "--token-source", TOKENS_FILE,
        f"127.0.0.1:{WEBSOCKIFY_PORT}",
    ]
    ws_log_path = os.path.join(RUN_DIR, "websockify.log")
    log_f = open(ws_log_path, "ab")
    proc = subprocess.Popen(
        cmd,
        stdin=subprocess.DEVNULL,
        stdout=log_f,
        stderr=log_f,
        start_new_session=True,
    )
    log_f.close()
    with open(WEBSOCKIFY_PID_FILE, "w", encoding="utf-8") as f:
        f.write(str(proc.pid))
    os.chmod(WEBSOCKIFY_PID_FILE, 0o600)
    deadline = time.time() + 4.0
    while time.time() < deadline:
        if _is_port_open(WEBSOCKIFY_PORT):
            return proc.pid
        if proc.poll() is not None:
            detail = _tail_file(ws_log_path)
            raise RuntimeError(f"websockify exited unexpectedly. {detail}".strip())
        time.sleep(0.1)
    detail = _tail_file(ws_log_path)
    raise RuntimeError(f"websockify failed to bind on 127.0.0.1:6080. {detail}".strip())


def _cleanup_user_session_unlocked(username):
    sess = _read_session(username)
    if sess:
        try:
            _account_session_usage_unlocked(username, sess)
        except Exception:
            pass
        # Give Firefox up to 3s to shut down cleanly while Xvfb is still alive
        _kill_pid(sess.get("firefox_pid"), wait_sec=3.0)
        cg_unit = sess.get("cgroup_unit")
        if cg_unit and shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            try:
                subprocess.run(["systemctl", "stop", cg_unit], capture_output=True, timeout=5)
            except Exception:
                pass
        seen_pids = set()
        for key in ("portal_pid", "dbus_pid", "wm_pid", "vnc_pid", "xvfb_pid"):
            p = sess.get(key)
            if p and p not in seen_pids:
                seen_pids.add(p)
                _kill_pid(p, wait_sec=1.0)
        dbus_sock = os.path.join(PROFILE_BASE_DIR, username, "dbus.sock")
        try:
            if os.path.lexists(dbus_sock):
                os.unlink(dbus_sock)
        except OSError:
            pass
        prof_dir = os.path.join(PROFILE_BASE_DIR, username, "profile")
        if shutil.which("pkill"):
            try:
                subprocess.run(["pkill", "-TERM", "-u", username, "-f", prof_dir], capture_output=True, timeout=3)
            except Exception:
                pass
        disp = sess.get("display")
        if disp is not None:
            for stale in (f"/tmp/.X{disp}-lock", f"/tmp/.X11-unix/X{disp}"):
                try:
                    if os.path.exists(stale):
                        os.unlink(stale)
                except OSError:
                    pass
    for fp in (_session_file(username), _passwd_file(username)):
        try:
            if os.path.exists(fp):
                os.unlink(fp)
        except OSError:
            pass
    _sync_tokens_file()


def _allocate_display_unlocked():
    used = set()
    for s in _list_all_sessions().values():
        if _is_session_alive(s) and s.get("display") is not None:
            used.add(int(s["display"]))
    for d in range(DISPLAY_MIN, DISPLAY_MAX + 1):
        if d in used:
            continue
        if os.path.exists(f"/tmp/.X{d}-lock") or os.path.exists(f"/tmp/.X11-unix/X{d}"):
            continue
        if _is_port_open(5900 + d):
            continue
        return d
    raise RuntimeError("No free X11 display available for Firefox.")


def _prepare_user_env(username, lang, data_dir):
    pw = pwd.getpwnam(username)
    uid, gid = pw.pw_uid, pw.pw_gid
    try:
        smb_gid = grp.getgrnam("smbusers").gr_gid
    except KeyError:
        smb_gid = gid

    user_root = os.path.join(PROFILE_BASE_DIR, username)
    prof_dir = os.path.join(user_root, "profile")
    cfg_root = os.path.join(user_root, ".config")
    cfg_dir = os.path.join(cfg_root, "openbox")
    gtk3_dir = os.path.join(cfg_root, "gtk-3.0")
    cache_dir = os.path.join(user_root, ".cache")
    user_home = os.path.join(data_dir, "users", username)
    downloads_dir = os.path.join(user_home, "Downloads")

    os.makedirs(PROFILE_BASE_DIR, mode=0o755, exist_ok=True)
    for d in (user_root, prof_dir, cfg_root, cfg_dir, gtk3_dir, cache_dir):
        os.makedirs(d, exist_ok=True)
        os.chown(d, uid, smb_gid)
        os.chmod(d, 0o700)

    # Clear stale Firefox profile locks & crash counter so Safe Mode dialog never blocks startup
    for stale_lock in ("lock", ".parentlock", "parent.lock"):
        lp = os.path.join(prof_dir, stale_lock)
        try:
            if os.path.lexists(lp):
                os.unlink(lp)
        except OSError:
            pass
    prefs_js_path = os.path.join(prof_dir, "prefs.js")
    if os.path.isfile(prefs_js_path) and not os.path.islink(prefs_js_path):
        try:
            with open(prefs_js_path, "r", encoding="utf-8", errors="ignore") as f:
                lines = f.readlines()
            filtered = [ln for ln in lines if "toolkit.startup.recent_crashes" not in ln]
            if len(filtered) != len(lines):
                _safe_write_owned(prefs_js_path, "".join(filtered), uid, smb_gid, 0o600)
        except OSError:
            pass

    for target_d in (user_home, downloads_dir):
        if not os.path.islink(target_d):
            os.makedirs(target_d, exist_ok=True)
            try:
                if not os.path.islink(target_d):
                    os.chown(target_d, uid, smb_gid)
                    os.chmod(target_d, 0o770)
            except OSError:
                pass

    # Link <user_root>/Downloads -> /data/users/<username>/Downloads so policies.json "${home}/Downloads"
    # always lands directly in the user's Samba Downloads folder without polluting Home with .mozilla
    dl_link = os.path.join(user_root, "Downloads")
    try:
        if os.path.islink(dl_link):
            if os.readlink(dl_link) != downloads_dir:
                os.unlink(dl_link)
                os.symlink(downloads_dir, dl_link)
        elif not os.path.exists(dl_link):
            os.symlink(downloads_dir, dl_link)
    except OSError:
        pass

    # XDG & GTK3 fallback configuration (used only if jailed portal cannot start)
    # Pointing XDG_*_DIR to "$HOME" hides Desktop/Documents/etc. in GTK3 PlacesSidebar
    from urllib.parse import quote as _url_quote
    _safe_write_owned(
        os.path.join(cfg_root, "user-dirs.dirs"),
        'XDG_DESKTOP_DIR="$HOME"\n'
        f'XDG_DOWNLOAD_DIR="{downloads_dir}"\n'
        'XDG_DOCUMENTS_DIR="$HOME"\n'
        'XDG_PICTURES_DIR="$HOME"\n'
        'XDG_MUSIC_DIR="$HOME"\n'
        'XDG_VIDEOS_DIR="$HOME"\n'
        'XDG_TEMPLATES_DIR="$HOME"\n'
        'XDG_PUBLICSHARE_DIR="$HOME"\n',
        uid, smb_gid, 0o600,
    )
    _safe_write_owned(
        os.path.join(gtk3_dir, "settings.ini"),
        "[Settings]\ngtk-recent-files-enabled=0\ngtk-recent-files-max-age=0\n",
        uid, smb_gid, 0o600,
    )
    _safe_write_owned(
        os.path.join(gtk3_dir, "bookmarks"),
        f"file://{_url_quote(user_home, safe='/')} Home\n",
        uid, smb_gid, 0o600,
    )
    _safe_write_owned(
        os.path.join(gtk3_dir, "gtk.css"),
        "placessidebar row.sidebar-other-locations,\n"
        "placessidebar row.sidebar-new-bookmark-row,\n"
        "placessidebar row.sidebar-row:has(image[icon-name=\"drive-harddisk-symbolic\"]),\n"
        "placessidebar row.sidebar-row:has(image[icon-name=\"computer-symbolic\"]),\n"
        "placessidebar row.sidebar-row:has(image[icon-name=\"user-desktop-symbolic\"]),\n"
        "placessidebar row.sidebar-row:has(image[icon-name=\"list-add-symbolic\"]) {\n"
        "  min-height: 0; padding: 0; margin: 0; opacity: 0; font-size: 0;\n"
        "}\n",
        uid, smb_gid, 0o600,
    )

    rc_path = os.path.join(cfg_dir, "rc.xml")
    _safe_write_owned(rc_path, OPENBOX_RC_XML, uid, smb_gid, 0o600)

    accept_lang = {
        "fr": "fr-FR, fr, en-US, en",
        "es": "es-ES, es, en-US, en",
    }.get(str(lang or "en").lower(), "en-US, en")

    limits = get_firefox_limits()
    dl_target = NO_DL_DIR if limits.get("disable_downloads") else downloads_dir
    if limits.get("disable_downloads"):
        try:
            os.makedirs(NO_DL_DIR, mode=0o555, exist_ok=True)
            os.chmod(NO_DL_DIR, 0o555)
        except OSError:
            pass
    max_ipc = max(1, min(8, int(limits.get("max_content_procs") or 4)))

    user_js_path = os.path.join(prof_dir, "user.js")
    dl_escaped = json.dumps(dl_target)
    home_escaped = json.dumps(user_home)
    user_js = f"""// Managed by IsrBox Firefox Manager
user_pref("browser.download.folderList", 2);
user_pref("browser.download.dir", {dl_escaped});
user_pref("browser.download.lastDir", {dl_escaped});
user_pref("browser.download.useDownloadDir", true);
user_pref("browser.download.always_ask_before_handling_new_types", false);
user_pref("browser.open.lastDir", {home_escaped});
user_pref("browser.upload.lastDir", {home_escaped});
user_pref("widget.use-xdg-desktop-portal.file-picker", 0);
user_pref("widget.use-xdg-desktop-portal.mime-handler", 0);
user_pref("widget.use-xdg-desktop-portal.settings", 0);
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.tabs.warnOnClose", false);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("datareporting.policy.firstRunURL", "");
user_pref("datareporting.healthreport.uploadEnabled", false);
user_pref("toolkit.telemetry.enabled", false);
user_pref("toolkit.crashreporter.enabled", false);
user_pref("toolkit.startup.max_resumed_crashes", -1);
user_pref("toolkit.startup.recent_crashes", 0);
user_pref("browser.sessionstore.resume_from_crash", false);
user_pref("browser.sessionstore.max_resumed_crashes", 0);
user_pref("browser.startup.couldRestoreSession.count", 0);
user_pref("intl.accept_languages", {json.dumps(accept_lang)});
user_pref("dom.ipc.processCount", {max_ipc});
user_pref("browser.aboutwelcome.enabled", false);
user_pref("trailhead.firstrun.didSeeAboutWelcome", true);
user_pref("browser.tabs.inTitlebar", 0);
"""
    _safe_write_owned(user_js_path, user_js, uid, smb_gid, 0o600)

    return {
        "uid": uid,
        "gid": gid,
        "smb_gid": smb_gid,
        "user_root": user_root,
        "user_home": user_home,
        "prof_dir": prof_dir,
        "rc_path": rc_path,
        "cache_dir": cache_dir,
        "downloads_dir": downloads_dir,
    }


def _drop_privs_fn(uid, gid, extra_groups=None):
    def _preexec():
        if extra_groups:
            os.setgroups(extra_groups)
        else:
            os.setgroups([gid])
        os.setgid(gid)
        os.setuid(uid)
        os.setsid()
    return _preexec


def _build_novnc_url(token, vnc_password, resize_mode="scale"):
    from urllib.parse import quote
    ws_path = quote(f"firefox-vnc/websockify?token={token}", safe="")
    pw = quote(vnc_password, safe="")
    rmode = "remote" if resize_mode == "remote" else "scale"
    # Pass VNC password via URL hash fragment so it is never sent to Apache access logs
    return f"/firefox-vnc/vnc.html?autoconnect=1&resize={rmode}&reconnect=1&reconnect_delay=2000&show_dot=true&path={ws_path}#password={pw}"


def _build_user_limits_meta(limits, username, sess=None, used_today_sec=None):
    if used_today_sec is None:
        usage = _load_usage_today()
        used_today_sec = int(usage.get(username, 0))
    daily_m = get_effective_daily_quota_min(limits, username)
    rem_sec = _compute_session_remaining_sec(limits, username, sess, used_today_sec) if sess else (
        max(0, daily_m * 60 - used_today_sec) if daily_m > 0 else None
    )
    return {
        "allowed": is_user_allowed(username, limits),
        "max_ram_mb": int(limits.get("max_ram_mb") or 0),
        "max_cpu_pct": int(limits.get("max_cpu_pct") or 0),
        "idle_timeout_min": int(limits.get("idle_timeout_min") or 0),
        "max_session_min": int(limits.get("max_session_min") or 0),
        "daily_quota_min": daily_m,
        "daily_used_sec": int(used_today_sec),
        "remaining_sec": rem_sec,
        "downloads_disabled": bool(limits.get("disable_downloads", False)),
    }


def _probe_ws_handshake(host, port, path, use_tls=False, host_header=None, timeout=2.5):
    import base64 as _b64
    import ssl as _ssl
    s = None
    try:
        raw = socket.create_connection((host, int(port)), timeout=timeout)
        if use_tls:
            ctx = _ssl._create_unverified_context()
            s = ctx.wrap_socket(raw, server_hostname=host_header or host)
        else:
            s = raw
        s.settimeout(timeout)
        key = _b64.b64encode(os.urandom(16)).decode("ascii")
        hh = host_header or f"{host}:{port}"
        req = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {hh}\r\n"
            f"Upgrade: websocket\r\n"
            f"Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            f"Sec-WebSocket-Version: 13\r\n"
            f"Sec-WebSocket-Protocol: binary\r\n\r\n"
        )
        s.sendall(req.encode("ascii"))
        resp = s.recv(1024)
        first_line = resp.split(b"\r\n", 1)[0].decode("utf-8", errors="replace").strip() if resp else "EMPTY_RESPONSE"
        ok = "101" in first_line
        rfb_ok = False
        if ok:
            try:
                s.settimeout(1.2)
                frame = s.recv(64)
                rfb_ok = b"RFB " in frame
            except Exception:
                pass
        return {"ok": ok, "status": first_line, "rfb_ok": rfb_ok}
    except Exception as e:
        return {"ok": False, "status": str(e), "rfb_ok": False}
    finally:
        if s:
            try:
                s.close()
            except Exception:
                pass


def _detect_apache_vhost_target():
    port = 8088
    server_name = "localhost"
    for p in _apache_site_conf_paths():
        try:
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
            m_p = re.search(r"<VirtualHost\s+[^:>]*:(\d+)>", txt)
            if m_p:
                port = int(m_p.group(1))
            m_sn = re.search(r"^\s*ServerName\s+(\S+)", txt, re.M)
            if m_sn:
                server_name = m_sn.group(1)
            break
        except Exception:
            pass
    return port, server_name


def firefox_diagnose(username):
    u = _validate_user(username)
    with _LOCK:
        stack = check_stack_installed()
        sess = _read_session(u)
        alive = bool(sess and _is_session_alive(sess))
        vnc_port = int(sess.get("vnc_port") or 0) if sess else 0
        token = str(sess.get("token") or "") if sess else ""

        # 1. Direct x11vnc RFB banner check
        vnc_rfb_ok = False
        vnc_rfb_banner = ""
        if vnc_port > 0:
            try:
                with socket.create_connection(("127.0.0.1", vnc_port), timeout=1.5) as vs:
                    vs.settimeout(1.5)
                    banner = vs.recv(32).decode("ascii", errors="replace").strip()
                    vnc_rfb_banner = banner
                    vnc_rfb_ok = banner.startswith("RFB ")
            except Exception as e:
                vnc_rfb_banner = str(e)

        # 2. Token in tokens.cfg
        token_in_file = False
        try:
            if token and os.path.isfile(TOKENS_FILE):
                token_in_file = (f"{token}: 127.0.0.1:{vnc_port}" in open(TOKENS_FILE, "r", encoding="utf-8", errors="ignore").read())
        except Exception:
            pass

        # 3. Direct websockify WS handshake
        ws_port_open = _is_port_open(WEBSOCKIFY_PORT)
        ws_probe = (
            _probe_ws_handshake("127.0.0.1", WEBSOCKIFY_PORT, f"/websockify?token={token}", use_tls=False)
            if (ws_port_open and token) else {"ok": False, "status": "websockify not listening or no token", "rfb_ok": False}
        )

        # 4. Apache HTTPS WS handshake on loopback
        web_port, srv_name = _detect_apache_vhost_target()
        ap_probe = (
            _probe_ws_handshake("127.0.0.1", web_port, f"/firefox-vnc/websockify?token={token}", use_tls=True, host_header=srv_name)
            if token else {"ok": False, "status": "no active session token", "rfb_ok": False}
        )

        # 5. Apache modules & configs
        wstunnel_loaded = False
        if shutil.which("apache2ctl"):
            try:
                rm = subprocess.run(["apache2ctl", "-M"], capture_output=True, text=True, timeout=6)
                wstunnel_loaded = "proxy_wstunnel_module" in (rm.stdout + rm.stderr)
            except Exception:
                pass

        ap_confs = _apache_site_conf_paths()
        ws_log = _tail_file(os.path.join(RUN_DIR, "websockify.log"), 600)
        vnc_log = _tail_file(os.path.join(PROFILE_BASE_DIR, u, "x11vnc.log"), 500)
        ff_log = _tail_file(os.path.join(PROFILE_BASE_DIR, u, "firefox.log"), 600)
        portal_log = _tail_file(os.path.join(PROFILE_BASE_DIR, u, "portal.log"), 500) or _tail_file(os.path.join(PROFILE_BASE_DIR, "portal-deps.log"), 500)
        ap_err = _tail_file("/var/log/apache2/samba-manager-error.log", 600)
        ws_pid = 0
        ws_cmdline = ""
        if os.path.isfile(WEBSOCKIFY_PID_FILE):
            try:
                ws_pid = int(open(WEBSOCKIFY_PID_FILE).read().strip())
                ws_cmdline = open(f"/proc/{ws_pid}/cmdline", "rb").read().replace(b"\x00", b" ").decode("utf-8", errors="ignore").strip()
            except Exception:
                pass

        return {
            "ok": True,
            "session_alive": alive,
            "xvfb_alive": bool(sess and _is_pid_alive(sess.get("xvfb_pid"))),
            "vnc_alive": bool(sess and _is_pid_alive(sess.get("vnc_pid"))),
            "firefox_alive": bool(sess and _is_pid_alive(sess.get("firefox_pid"))),
            "portal_alive": bool(sess and sess.get("portal_pid") and _is_pid_alive(sess.get("portal_pid"))),
            "display": sess.get("display") if sess else None,
            "vnc_port": vnc_port,
            "vnc_rfb_ok": vnc_rfb_ok,
            "vnc_rfb_banner": vnc_rfb_banner,
            "token_in_file": token_in_file,
            "websockify_port_open": ws_port_open,
            "websockify_pid": ws_pid,
            "websockify_cmdline": ws_cmdline,
            "websockify_ws": ws_probe,
            "apache_proxy_ok": stack.get("apache_proxy_ok", False),
            "apache_wstunnel_loaded": wstunnel_loaded,
            "apache_confs": ap_confs,
            "apache_web_port": web_port,
            "apache_server_name": srv_name,
            "apache_ws": ap_probe,
            "websockify_log": ws_log,
            "x11vnc_log": vnc_log,
            "firefox_log": ff_log,
            "portal_log": portal_log,
            "apache_error_log": ap_err,
        }


def firefox_status(username):
    u = _validate_user(username)
    with _LOCK:
        limits = get_firefox_limits()
        stack = check_stack_installed()
        proxy_err = ""
        if stack["installed"] and not stack["apache_proxy_ok"]:
            try:
                ensure_apache_proxy()
                stack = check_stack_installed()
            except Exception as e:
                proxy_err = str(e)
        sess = _read_session(u)
        if sess and not _is_session_alive(sess):
            _cleanup_user_session_unlocked(u)
            sess = None
        if sess:
            used_sec = _account_session_usage_unlocked(u, sess)
            try:
                _sync_tokens_file()
                _ensure_websockify_running()
            except Exception:
                pass
            return {
                "ok": True,
                **stack,
                "apache_proxy_error": proxy_err,
                "running": True,
                "display": sess["display"],
                "width": sess.get("width", 1280),
                "height": sess.get("height", 800),
                "started_at": sess.get("started_at", 0),
                "downloads_rel": "Downloads",
                "url": _build_novnc_url(sess["token"], sess["vnc_password"], "remote" if sess.get("backend") == "tigervnc" else "scale"),
                "ws_path": f"firefox-vnc/websockify?token={sess['token']}",
                "limits": _build_user_limits_meta(limits, u, sess, used_sec),
            }
        stop_info = _LAST_STOP_REASONS.get(u)
        return {
            "ok": True,
            **stack,
            "apache_proxy_error": proxy_err,
            "running": False,
            "stop_reason": stop_info["reason"] if stop_info else "",
            "limits": _build_user_limits_meta(limits, u, None),
        }


def _build_cgroup_firefox_cmd(username, env_info, limits, ff_cmd):
    """Wrap Firefox in a systemd cgroups v2 transient scope (valid resource-control props only).
    Privilege dropping (uid, gid, supplementary smbusers group) is done via os.execvp inside the scope
    because systemd .scope units reject service-only properties like SupplementaryGroups=.
    """
    max_ram = int(limits.get("max_ram_mb") or 0)
    max_cpu = int(limits.get("max_cpu_pct") or 0)
    max_tasks = int(limits.get("max_tasks") or 0)
    if not (max_ram > 0 or max_cpu > 0 or max_tasks > 0):
        return None, ff_cmd
    if not (os.path.isdir("/run/systemd/system") and shutil.which("systemd-run")):
        return None, ff_cmd
    safe_u = re.sub(r"[^a-zA-Z0-9_-]", "_", username)
    unit = f"isrbox-ff-{safe_u}-{int(time.time())}.scope"
    cmd = [
        "systemd-run",
        "--scope",
        "--quiet",
        f"--unit={unit}",
        "--slice=isrbox-firefox.slice",
        "-p", "MemoryAccounting=yes",
        "-p", "CPUAccounting=yes",
        "-p", "TasksAccounting=yes",
    ]
    if max_ram > 0:
        cmd += ["-p", f"MemoryMax={max_ram}M", "-p", "MemorySwapMax=512M"]
    if max_cpu > 0:
        cmd += ["-p", f"CPUQuota={max_cpu}%"]
    if max_tasks > 0:
        cmd += ["-p", f"TasksMax={max_tasks}"]

    uid = int(env_info["uid"])
    gid = int(env_info["gid"])
    groups = sorted(list({gid, int(env_info.get("smb_gid") or gid)}))
    user_home = str(env_info.get("user_home") or env_info.get("user_root") or "/tmp")
    py_bin = "/usr/bin/python3" if os.path.isfile("/usr/bin/python3") else (shutil.which("python3") or "python3")
    drop_code = (
        f"import os,sys; os.setgroups({groups!r}); os.setgid({gid}); os.setuid({uid}); "
        f"os.chdir({user_home!r}); os.execvp(sys.argv[1], sys.argv[1:])"
    )
    cmd += ["--", py_bin, "-c", drop_code] + ff_cmd
    return unit, cmd


_PORTAL_DEPS_ATTEMPTED = False


def _ensure_portal_deps():
    """Verify dbus-daemon + python3-gi + GTK3 GIR are available; install once if missing."""
    global _PORTAL_DEPS_ATTEMPTED
    dbus_bin = shutil.which("dbus-daemon")
    py_bin = "/usr/bin/python3" if os.path.isfile("/usr/bin/python3") else (shutil.which("python3") or "python3")

    def _has_gi_gtk():
        try:
            r = subprocess.run(
                [py_bin, "-c", "import gi; gi.require_version('Gtk','3.0'); from gi.repository import Gio, Gtk"],
                capture_output=True, timeout=6,
            )
            return r.returncode == 0
        except Exception:
            return False

    if dbus_bin and _has_gi_gtk():
        return True
    if _PORTAL_DEPS_ATTEMPTED:
        return False
    _PORTAL_DEPS_ATTEMPTED = True
    try:
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        cmd_ins = [
            "apt-get", "-o", "DPkg::Lock::Timeout=45", "install", "-y", "-qq",
            "dbus", "python3-gi", "gir1.2-gtk-3.0",
        ]
        r1 = subprocess.run(cmd_ins, env=env, capture_output=True, text=True, timeout=90)
        if r1.returncode != 0:
            subprocess.run(
                ["apt-get", "-o", "DPkg::Lock::Timeout=45", "update", "-qq"],
                env=env, capture_output=True, text=True, timeout=90,
            )
            r1 = subprocess.run(cmd_ins, env=env, capture_output=True, text=True, timeout=120)
        if r1.returncode != 0:
            try:
                with open(os.path.join(PROFILE_BASE_DIR, "portal-deps.log"), "w", encoding="utf-8") as lf:
                    lf.write((r1.stdout or "") + "\n" + (r1.stderr or ""))
            except OSError:
                pass
    except Exception:
        return False
    return bool(shutil.which("dbus-daemon")) and _has_gi_gtk()


def _start_jailed_portal(env_info, base_env, preexec):
    """Start a private per-session dbus-daemon and IsrBox Home-only FileChooser portal.
    Returns (dbus_proc, portal_proc, dbus_addr) or (None, None, None) on fallback.
    """
    portal_script = os.path.join(os.path.dirname(os.path.abspath(__file__)), "firefox_portal.py")
    if not os.path.isfile(portal_script) or not _ensure_portal_deps():
        return None, None, None
    try:
        os.chmod(portal_script, 0o755)
    except OSError:
        pass

    dbus_bin = shutil.which("dbus-daemon")
    py_bin = "/usr/bin/python3" if os.path.isfile("/usr/bin/python3") else (shutil.which("python3") or "python3")
    dbus_sock = os.path.join(env_info["user_root"], "dbus.sock")
    ready_file = os.path.join(env_info["user_root"], "portal.ready")
    for fp in (dbus_sock, ready_file):
        try:
            if os.path.lexists(fp):
                os.unlink(fp)
        except OSError:
            pass
    dbus_addr = f"unix:path={dbus_sock}"
    dbus_proc = None
    portal_proc = None
    try:
        dbus_proc = subprocess.Popen(
            [dbus_bin, "--session", "--nofork", f"--address={dbus_addr}"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            env=base_env,
            preexec_fn=preexec,
        )
        deadline = time.time() + 2.5
        while time.time() < deadline:
            if os.path.exists(dbus_sock):
                break
            if dbus_proc.poll() is not None:
                raise RuntimeError("dbus-daemon exited early")
            time.sleep(0.05)
        if not os.path.exists(dbus_sock):
            raise RuntimeError("dbus-daemon socket timeout")

        portal_env = dict(
            base_env,
            DBUS_SESSION_BUS_ADDRESS=dbus_addr,
            ISRBOX_HOME_ROOT=env_info["user_home"],
            ISRBOX_DOWNLOADS_DIR=env_info["downloads_dir"],
            ISRBOX_PORTAL_READY_FILE=ready_file,
        )
        portal_log_path = os.path.join(env_info["user_root"], "portal.log")
        portal_log = open(portal_log_path, "wb")
        os.chown(portal_log_path, env_info["uid"], env_info["gid"])
        os.chmod(portal_log_path, 0o600)
        portal_proc = subprocess.Popen(
            [py_bin, portal_script],
            stdin=subprocess.DEVNULL,
            stdout=portal_log,
            stderr=portal_log,
            env=portal_env,
            preexec_fn=preexec,
        )
        portal_log.close()

        ready = False
        p_deadline = time.time() + 4.0
        while time.time() < p_deadline:
            if portal_proc.poll() is not None:
                break
            if os.path.isfile(ready_file):
                ready = True
                break
            time.sleep(0.08)

        if ready and portal_proc.poll() is None:
            return dbus_proc, portal_proc, dbus_addr
    except Exception:
        pass

    for p in (portal_proc, dbus_proc):
        if p and p.pid:
            _kill_pid(p.pid, wait_sec=0.8)
    for fp in (dbus_sock, ready_file):
        try:
            if os.path.lexists(fp):
                os.unlink(fp)
        except OSError:
            pass
    return None, None, None


def firefox_start(username, width=1280, height=800, lang="en", data_dir="/data"):
    u = _validate_user(username)
    w = max(640, min(2560, int(width or 1280)))
    h = max(480, min(1600, int(height or 800)))
    limits = get_firefox_limits()
    if not limits.get("enabled", True):
        return {
            "ok": False,
            "code": "FIREFOX_DISABLED",
            "error": "Firefox has been disabled by the administrator.",
        }
    if u in (limits.get("disabled_users") or []):
        return {
            "ok": False,
            "code": "FIREFOX_USER_FORBIDDEN",
            "error": "Your account does not have permission to use Firefox.",
        }

    stack = check_stack_installed()
    if not stack["installed"]:
        firefox_install()
        stack = check_stack_installed()
    with _LOCK:
        limits = get_firefox_limits()
        if not limits.get("enabled", True):
            return {"ok": False, "code": "FIREFOX_DISABLED", "error": "Firefox has been disabled by the administrator."}
        if u in (limits.get("disabled_users") or []):
            return {"ok": False, "code": "FIREFOX_USER_FORBIDDEN", "error": "Your account does not have permission to use Firefox."}
        if not stack["installed"]:
            return {
                "ok": False,
                "installed": False,
                "missing": stack["missing"],
                "apache_proxy_ok": stack["apache_proxy_ok"],
                "error": "Firefox stack is not installed on the server (" + ", ".join(stack["missing"]) + ").",
            }
        if not stack["apache_proxy_ok"]:
            ensure_apache_proxy()

        # Check daily quota before starting/reusing
        usage_today = _load_usage_today()
        used_sec = int(usage_today.get(u, 0))
        daily_m = get_effective_daily_quota_min(limits, u)
        if daily_m > 0 and used_sec >= daily_m * 60:
            _cleanup_user_session_unlocked(u)
            return {
                "ok": False,
                "code": "FIREFOX_DAILY_QUOTA_REACHED",
                "error": f"Daily Firefox quota reached ({daily_m} min/day).",
                "limits": _build_user_limits_meta(limits, u, None, used_sec),
            }

        # STRICT SINGLETON PER USER: reuse existing live session instead of starting a 2nd Firefox
        existing = _read_session(u)
        if existing and _is_session_alive(existing):
            now_ts = int(time.time())
            existing["last_activity"] = now_ts
            used_sec = _account_session_usage_unlocked(u, existing, now_ts)
            _write_session(u, existing)
            _sync_tokens_file()
            _ensure_websockify_running()
            return {
                "ok": True,
                "installed": True,
                "running": True,
                "already_running": True,
                "display": existing["display"],
                "width": existing.get("width", w),
                "height": existing.get("height", h),
                "started_at": existing.get("started_at", 0),
                "downloads_rel": "Downloads",
                "url": _build_novnc_url(existing["token"], existing["vnc_password"], "remote" if existing.get("backend") == "tigervnc" else "scale"),
                "ws_path": f"firefox-vnc/websockify?token={existing['token']}",
                "limits": _build_user_limits_meta(limits, u, existing, used_sec),
            }

        # Enforce global max concurrent sessions
        max_conc = int(limits.get("max_concurrent") or 0)
        if max_conc > 0:
            live_others = [
                usr for usr, s in _list_all_sessions().items()
                if usr != u and _is_session_alive(s)
            ]
            if len(live_others) >= max_conc:
                return {
                    "ok": False,
                    "code": "FIREFOX_MAX_SESSIONS_REACHED",
                    "error": f"Maximum simultaneous Firefox sessions reached ({len(live_others)}/{max_conc}). Please try again later.",
                }

        _LAST_STOP_REASONS.pop(u, None)

        # Clean any stale remnants before launching fresh single session
        _cleanup_user_session_unlocked(u)
        _ensure_x11_unix_dir()

        env_info = _prepare_user_env(u, lang, data_dir)
        disp = _allocate_display_unlocked()
        vnc_port = 5900 + disp
        token = secrets.token_urlsafe(32)
        # RFC 6143 VNC DES auth truncates passwords to 8 chars; token is the 256-bit primary secret
        vnc_pass = secrets.token_hex(4)

        tiger_bin = _find_tigervnc_bin()
        use_tiger = bool(tiger_bin and _find_tigervnc_passwd_bin())

        pw_file = _passwd_file(u)
        _write_vnc_passwd(pw_file, vnc_pass, env_info["uid"], env_info["gid"], use_tiger)

        xvfb_log_path = os.path.join(env_info["user_root"], "xvfb.log")
        vnc_log_path = os.path.join(env_info["user_root"], "x11vnc.log")
        ff_log_path = os.path.join(env_info["user_root"], "firefox.log")
        for lp in (xvfb_log_path, vnc_log_path, ff_log_path):
            with open(lp, "wb") as lf:
                lf.write(b"")
            os.chown(lp, env_info["uid"], env_info["gid"])
            os.chmod(lp, 0o600)

        base_env = {
            "HOME": env_info["user_root"],
            "USER": u,
            "LOGNAME": u,
            "DISPLAY": f":{disp}",
            "XDG_CONFIG_HOME": os.path.join(env_info["user_root"], ".config"),
            "XDG_CACHE_HOME": env_info["cache_dir"],
            "XDG_RUNTIME_DIR": env_info["user_root"],
            "PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
            "LANG": "fr_FR.UTF-8" if lang == "fr" else ("es_ES.UTF-8" if lang == "es" else "en_US.UTF-8"),
            "MOZ_ENABLE_WAYLAND": "0",
            "MOZ_DISABLE_SAFE_MODE_KEY": "1",
            "MOZ_CRASHREPORTER_DISABLE": "1",
            "GTK_THEME": "Adwaita",
        }
        groups = list({env_info["gid"], env_info["smb_gid"]})
        preexec = _drop_privs_fn(env_info["uid"], env_info["gid"], groups)

        xvfb_proc = wm_proc = ff_proc = vnc_proc = dbus_proc = portal_proc = None
        cgroup_unit = None
        try:
            try:
                apply_firefox_policies(limits)
            except Exception:
                pass
            sock_x = f"/tmp/.X11-unix/X{disp}"
            if use_tiger:
                vnc_log = open(vnc_log_path, "ab")
                xvnc_cmd = [
                    tiger_bin,
                    f":{disp}",
                    "-desktop", f"IsrBox-Firefox-{u}",
                    "-geometry", f"{w}x{h}",
                    "-depth", "24",
                    "-interface", "127.0.0.1",
                    "-rfbport", str(vnc_port),
                    "-rfbauth", pw_file,
                    "-SecurityTypes", "VncAuth",
                    "-AlwaysShared",
                    "-AcceptSetDesktopSize=1",
                    "-nolisten", "tcp",
                ]
                xvfb_proc = subprocess.Popen(
                    xvnc_cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=vnc_log,
                    stderr=vnc_log,
                    env=base_env,
                    preexec_fn=preexec,
                )
                vnc_log.close()
                vnc_proc = xvfb_proc

                deadline = time.time() + 6.0
                while time.time() < deadline:
                    if os.path.exists(sock_x) and _is_port_open(vnc_port):
                        break
                    if xvfb_proc.poll() is not None:
                        detail = _tail_file(vnc_log_path)
                        raise RuntimeError(f"Xtigervnc failed to start. {detail}".strip())
                    time.sleep(0.08)
                if not (os.path.exists(sock_x) and _is_port_open(vnc_port)):
                    detail = _tail_file(vnc_log_path)
                    raise RuntimeError(f"Timed out waiting for Xtigervnc display/port. {detail}".strip())
                time.sleep(0.15)
            else:
                xvfb_log = open(xvfb_log_path, "ab")
                xvfb_proc = subprocess.Popen(
                    ["Xvfb", f":{disp}", "-screen", "0", f"{w}x{h}x24", "-nolisten", "tcp", "+extension", "RANDR"],
                    stdin=subprocess.DEVNULL,
                    stdout=xvfb_log,
                    stderr=xvfb_log,
                    env=base_env,
                    preexec_fn=preexec,
                )
                xvfb_log.close()

                deadline = time.time() + 5.0
                while time.time() < deadline:
                    if os.path.exists(sock_x):
                        break
                    if xvfb_proc.poll() is not None:
                        detail = _tail_file(xvfb_log_path)
                        raise RuntimeError(f"Xvfb failed to start. {detail}".strip())
                    time.sleep(0.08)
                if not os.path.exists(sock_x):
                    detail = _tail_file(xvfb_log_path)
                    raise RuntimeError(f"Timed out waiting for Xvfb display. {detail}".strip())
                time.sleep(0.2)

            wm_proc = subprocess.Popen(
                ["openbox", "--config-file", env_info["rc_path"]],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                env=base_env,
                cwd=env_info["user_home"],
                preexec_fn=preexec,
            )

            ff_env = dict(base_env)
            dbus_proc, portal_proc, dbus_addr = _start_jailed_portal(env_info, base_env, preexec)
            if dbus_addr:
                ff_env["DBUS_SESSION_BUS_ADDRESS"] = dbus_addr
                ff_env["GTK_USE_PORTAL"] = "1"
                try:
                    ujs_path = os.path.join(env_info["prof_dir"], "user.js")
                    if os.path.isfile(ujs_path):
                        with open(ujs_path, "r", encoding="utf-8") as uf:
                            ujs_txt = uf.read()
                        ujs_txt = ujs_txt.replace(
                            'user_pref("widget.use-xdg-desktop-portal.file-picker", 0);',
                            'user_pref("widget.use-xdg-desktop-portal.file-picker", 1);',
                        )
                        _safe_write_owned(ujs_path, ujs_txt, env_info["uid"], env_info["smb_gid"], 0o600)
                except OSError:
                    pass

            ff_log = open(ff_log_path, "ab")
            ff_cmd = [
                stack["firefox_bin"],
                "--no-remote",
                "--profile", env_info["prof_dir"],
                "--width", str(w),
                "--height", str(h),
                "about:newtab",
            ]
            cgroup_unit, launch_cmd = _build_cgroup_firefox_cmd(u, env_info, limits, ff_cmd)
            if cgroup_unit:
                ff_proc = subprocess.Popen(
                    launch_cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=ff_log,
                    stderr=ff_log,
                    env=ff_env,
                    cwd=env_info["user_home"],
                    start_new_session=True,
                )
            else:
                ff_proc = subprocess.Popen(
                    ff_cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=ff_log,
                    stderr=ff_log,
                    env=ff_env,
                    cwd=env_info["user_home"],
                    preexec_fn=preexec,
                )
            ff_log.close()

            if not use_tiger:
                vnc_log = open(vnc_log_path, "ab")
                vnc_cmd = [
                    "x11vnc",
                    "-display", f":{disp}",
                    "-rfbport", str(vnc_port),
                    "-listen", "127.0.0.1",
                    "-localhost",
                    "-passwdfile", pw_file,
                    "-forever",
                    "-shared",
                    "-noxdamage",
                    "-xrandr", "resize",
                    "-ncache", "0",
                ]
                vnc_proc = subprocess.Popen(
                    vnc_cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=vnc_log,
                    stderr=vnc_log,
                    env=base_env,
                    preexec_fn=preexec,
                )
                vnc_log.close()

                deadline = time.time() + 6.0
                while time.time() < deadline:
                    if _is_port_open(vnc_port):
                        break
                    if vnc_proc.poll() is not None:
                        detail = _tail_file(vnc_log_path)
                        raise RuntimeError(f"x11vnc failed to start. {detail}".strip())
                    time.sleep(0.1)
                if not _is_port_open(vnc_port):
                    detail = _tail_file(vnc_log_path)
                    raise RuntimeError(f"Timed out waiting for x11vnc port. {detail}".strip())

            # Verify Firefox process stayed alive; if systemd-run --scope failed (e.g. container/cgroup restriction), fall back cleanly
            time.sleep(0.35)
            if ff_proc.poll() is not None and cgroup_unit:
                try:
                    with open(ff_log_path, "ab") as lf:
                        lf.write(f"\n[isrbox] systemd-run scope exited (rc={ff_proc.returncode}); falling back to direct Firefox launch.\n".encode("utf-8"))
                except OSError:
                    pass
                cgroup_unit = None
                ff_log2 = open(ff_log_path, "ab")
                ff_proc = subprocess.Popen(
                    ff_cmd,
                    stdin=subprocess.DEVNULL,
                    stdout=ff_log2,
                    stderr=ff_log2,
                    env=ff_env,
                    cwd=env_info["user_home"],
                    preexec_fn=preexec,
                )
                ff_log2.close()
                time.sleep(0.5)
            if ff_proc.poll() is not None:
                detail = _tail_file(ff_log_path)
                raise RuntimeError(f"Firefox exited immediately (rc={ff_proc.returncode}). {detail}".strip())

            now_ts = int(time.time())
            backend = "tigervnc" if use_tiger else "xvfb"
            sess = {
                "username": u,
                "backend": backend,
                "display": disp,
                "vnc_port": vnc_port,
                "token": token,
                "vnc_password": vnc_pass,
                "width": w,
                "height": h,
                "started_at": now_ts,
                "last_activity": now_ts,
                "last_accounted_at": now_ts,
                "cgroup_unit": cgroup_unit or "",
                "xvfb_pid": xvfb_proc.pid,
                "wm_pid": wm_proc.pid,
                "firefox_pid": ff_proc.pid,
                "vnc_pid": vnc_proc.pid,
                "dbus_pid": dbus_proc.pid if dbus_proc else 0,
                "portal_pid": portal_proc.pid if portal_proc else 0,
                "jailed_portal": bool(dbus_addr),
            }
            _write_session(u, sess)
            _sync_tokens_file()
            _ensure_websockify_running()

            return {
                "ok": True,
                "installed": True,
                "running": True,
                "already_running": False,
                "backend": backend,
                "display": disp,
                "width": w,
                "height": h,
                "started_at": now_ts,
                "downloads_rel": "Downloads",
                "url": _build_novnc_url(token, vnc_pass, "remote" if use_tiger else "scale"),
                "ws_path": f"firefox-vnc/websockify?token={token}",
                "limits": _build_user_limits_meta(limits, u, sess, used_sec),
            }
        except Exception:
            seen_err_pids = set()
            for p in (ff_proc, portal_proc, dbus_proc, wm_proc, vnc_proc, xvfb_proc):
                if p and p.pid and p.pid not in seen_err_pids:
                    seen_err_pids.add(p.pid)
                    _kill_pid(p.pid)
            if cgroup_unit and shutil.which("systemctl"):
                try:
                    subprocess.run(["systemctl", "stop", cgroup_unit], capture_output=True, timeout=4)
                except Exception:
                    pass
            _cleanup_user_session_unlocked(u)
            raise


def firefox_stop(username):
    u = _validate_user(username)
    with _LOCK:
        _LAST_STOP_REASONS.pop(u, None)
        _cleanup_user_session_unlocked(u)
        return {"ok": True, "running": False}


def firefox_kill(username, reason="admin_killed"):
    u = _validate_user(username)
    with _LOCK:
        _LAST_STOP_REASONS[u] = {"reason": reason, "at": int(time.time())}
        _cleanup_user_session_unlocked(u)
        return {"ok": True, "running": False, "killed": u}


def firefox_kill_all(reason="admin_killed"):
    killed = []
    with _LOCK:
        for u in list(_list_all_sessions().keys()):
            _LAST_STOP_REASONS[u] = {"reason": reason, "at": int(time.time())}
            _cleanup_user_session_unlocked(u)
            killed.append(u)
    return {"ok": True, "killed": killed, "count": len(killed)}


def firefox_reset_usage(username):
    u = _validate_user(username)
    with _LOCK:
        usage = _load_usage_today()
        usage[u] = 0
        _save_usage_today(usage)
        sess = _read_session(u)
        if sess:
            sess["last_accounted_at"] = int(time.time())
            _write_session(u, sess)
        if _LAST_STOP_REASONS.get(u, {}).get("reason") == "daily_quota":
            _LAST_STOP_REASONS.pop(u, None)
    return {"ok": True, "username": u, "used_sec": 0}


def _check_session_limits_unlocked(limits, username, sess, now_ts):
    """Returns stop reason string if session must be terminated, else ''."""
    if not limits.get("enabled", True) or username in (limits.get("disabled_users") or []):
        return "admin_disabled"
    used_sec = _account_session_usage_unlocked(username, sess, now_ts)
    idle_m = int(limits.get("idle_timeout_min") or 0)
    if idle_m > 0:
        last_act = int(sess.get("last_activity") or sess.get("started_at") or now_ts)
        if (now_ts - last_act) >= idle_m * 60:
            return "idle_timeout"
    max_sess_m = int(limits.get("max_session_min") or 0)
    if max_sess_m > 0:
        if (now_ts - int(sess.get("started_at") or now_ts)) >= max_sess_m * 60:
            return "max_session"
    daily_m = get_effective_daily_quota_min(limits, username)
    if daily_m > 0 and used_sec >= daily_m * 60:
        return "daily_quota"
    return ""


def firefox_heartbeat(username, active=True):
    u = _validate_user(username)
    with _LOCK:
        limits = get_firefox_limits()
        sess = _read_session(u)
        if not sess or not _is_session_alive(sess):
            if sess:
                _cleanup_user_session_unlocked(u)
            stop_info = _LAST_STOP_REASONS.get(u)
            return {
                "ok": True,
                "running": False,
                "stop_reason": stop_info["reason"] if stop_info else "stopped",
                "limits": _build_user_limits_meta(limits, u, None),
            }
        now_ts = int(time.time())
        if active:
            sess["last_activity"] = now_ts
            _write_session(u, sess)
        reason = _check_session_limits_unlocked(limits, u, sess, now_ts)
        if reason:
            _LAST_STOP_REASONS[u] = {"reason": reason, "at": now_ts}
            _cleanup_user_session_unlocked(u)
            return {
                "ok": True,
                "running": False,
                "stop_reason": reason,
                "limits": _build_user_limits_meta(limits, u, None),
            }
        used_sec = int(_load_usage_today().get(u, 0))
        return {
            "ok": True,
            "running": True,
            "elapsed_sec": max(0, now_ts - int(sess.get("started_at") or now_ts)),
            "limits": _build_user_limits_meta(limits, u, sess, used_sec),
        }


def firefox_admin_overview(all_users=None):
    with _LOCK:
        limits = get_firefox_limits()
        stack = check_stack_installed()
        now_ts = int(time.time())
        usage = _load_usage_today()
        active_sessions = []
        total_ram_mb = 0.0
        for u, sess in list(_list_all_sessions().items()):
            if not _is_session_alive(sess):
                _cleanup_user_session_unlocked(u)
                continue
            used_sec = _account_session_usage_unlocked(u, sess, now_ts)
            usage[u] = used_sec
            ram_mb, procs = _read_session_resource_usage(u, sess)
            total_ram_mb += ram_mb
            elapsed = max(0, now_ts - int(sess.get("started_at") or now_ts))
            idle_sec = max(0, now_ts - int(sess.get("last_activity") or sess.get("started_at") or now_ts))
            rem_sec = _compute_session_remaining_sec(limits, u, sess, used_sec, now_ts)
            active_sessions.append({
                "username": u,
                "display": sess.get("display"),
                "started_at": sess.get("started_at", 0),
                "elapsed_sec": elapsed,
                "idle_sec": idle_sec,
                "ram_mb": ram_mb,
                "procs": procs,
                "cgroup_unit": sess.get("cgroup_unit") or "",
                "daily_used_sec": used_sec,
                "daily_quota_min": get_effective_daily_quota_min(limits, u),
                "remaining_sec": rem_sec,
            })
        active_sessions.sort(key=lambda x: x["username"])
        user_list = sorted(set((all_users or []) + list(usage.keys()) + [s["username"] for s in active_sessions]))
        users_meta = []
        for u in user_list:
            users_meta.append({
                "username": u,
                "allowed": u not in (limits.get("disabled_users") or []),
                "daily_used_sec": int(usage.get(u, 0)),
                "custom_quota_min": (limits.get("user_daily_quotas") or {}).get(u, None),
                "effective_quota_min": get_effective_daily_quota_min(limits, u),
                "running": any(s["username"] == u for s in active_sessions),
            })
        return {
            "ok": True,
            "installed": stack["installed"],
            "cgroups_available": bool(os.path.isdir("/run/systemd/system") and shutil.which("systemd-run")),
            "policies_path": POLICIES_PATH,
            "policies_active": os.path.isfile(POLICIES_PATH),
            "limits": limits,
            "active_sessions": active_sessions,
            "active_count": len(active_sessions),
            "total_ram_mb": round(total_ram_mb, 1),
            "users": users_meta,
        }


def watchdog_tick():
    with _LOCK:
        limits = get_firefox_limits()
        now_ts = int(time.time())
        for u, sess in list(_list_all_sessions().items()):
            if not _is_session_alive(sess):
                _cleanup_user_session_unlocked(u)
                continue
            reason = _check_session_limits_unlocked(limits, u, sess, now_ts)
            if reason:
                _LAST_STOP_REASONS[u] = {"reason": reason, "at": now_ts}
                _cleanup_user_session_unlocked(u)


def start_watchdog():
    global _WATCHDOG_STARTED
    if _WATCHDOG_STARTED:
        return
    _WATCHDOG_STARTED = True

    def _loop():
        while True:
            time.sleep(15)
            try:
                watchdog_tick()
            except Exception:
                pass

    threading.Thread(target=_loop, daemon=True, name="firefox-watchdog").start()


def firefox_resize(username, width, height):
    u = _validate_user(username)
    with _LOCK:
        sess = _read_session(u)
        if not sess or not _is_session_alive(sess):
            return {"ok": False, "error": "Firefox is not running."}
        # Do not invoke `xrandr --fb` on Xvfb: shrinking Xvfb's framebuffer mid-poll triggers
        # fatal `BadMatch (73 X_GetImage)` crashes in x11vnc, while noVNC `resize=scale` already
        # scales smoothly to any window or fullscreen dimension.
        return {"ok": True, "width": int(sess.get("width") or 1280), "height": int(sess.get("height") or 800)}


UNATTENDED_FF_CONF = "/etc/apt/apt.conf.d/51unattended-upgrades-firefox"


def ensure_firefox_unattended_upgrades():
    """Configure unattended-upgrades to automatically keep Mozilla APT Firefox updated."""
    if not os.path.isdir("/etc/apt/apt.conf.d"):
        return False
    if not os.path.isfile("/etc/apt/sources.list.d/mozilla.list"):
        return False
    desired = (
        "// Managed by IsrBox: automatically update official Mozilla Firefox .deb via unattended-upgrades\n"
        'Unattended-Upgrade::Origins-Pattern {\n'
        '    "origin=mozilla,archive=mozilla";\n'
        '};\n'
    )
    try:
        cur = ""
        if os.path.isfile(UNATTENDED_FF_CONF):
            with open(UNATTENDED_FF_CONF, "r", encoding="utf-8", errors="ignore") as f:
                cur = f.read()
        if cur != desired:
            with open(UNATTENDED_FF_CONF, "w", encoding="utf-8") as f:
                f.write(desired)
            os.chmod(UNATTENDED_FF_CONF, 0o644)
        return True
    except OSError:
        return False


def firefox_install():
    """Admin-only: install native Firefox (.deb on Ubuntu/Debian) + Xvfb + Openbox + x11vnc + noVNC + Apache WS proxy."""
    with _LOCK:
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")

        # Detect OS (Ubuntu vs Debian)
        os_id = ""
        try:
            with open("/etc/os-release", "r", encoding="utf-8") as f:
                for line in f:
                    if line.startswith("ID="):
                        os_id = line.split("=", 1)[1].strip().strip('"').lower()
        except Exception:
            pass

        # Base X11 / VNC / noVNC packages
        base_pkgs = [
            "xvfb", "openbox", "x11vnc", "novnc", "python3-websockify",
            "dbus", "python3-gi", "gir1.2-gtk-3.0",
            "xclip", "x11-xserver-utils", "fonts-dejavu-core", "fonts-liberation",
            "ca-certificates", "curl", "gnupg", "unattended-upgrades",
        ]
        r0 = subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
        if r0.returncode != 0:
            raise RuntimeError(f"apt-get update failed: {r0.stderr[-400:]}")

        r1 = subprocess.run(["apt-get", "install", "-y", "-qq"] + base_pkgs, env=env, capture_output=True, text=True, timeout=300)
        if r1.returncode != 0:
            raise RuntimeError(f"Base package installation failed: {r1.stderr[-400:]}")
        # Install TigerVNC standalone server for native RFB SetDesktopSize dynamic window resizing
        subprocess.run(["apt-get", "install", "-y", "-qq", "tigervnc-standalone-server"], env=env, capture_output=True, text=True, timeout=180)

        # Install native Firefox .deb (avoiding Ubuntu Snap wrapper)
        if not _find_firefox_binary():
            if os_id == "ubuntu":
                os.makedirs("/etc/apt/keyrings", mode=0o755, exist_ok=True)
                key_path = "/etc/apt/keyrings/packages.mozilla.org.asc"
                rk = subprocess.run(
                    ["curl", "-fsSL", "https://packages.mozilla.org/apt/repo-signing-key.gpg", "-o", key_path],
                    capture_output=True, text=True, timeout=60,
                )
                if rk.returncode != 0:
                    raise RuntimeError(f"Failed to download Mozilla APT key: {rk.stderr}")
                os.chmod(key_path, 0o644)
                with open("/etc/apt/sources.list.d/mozilla.list", "w", encoding="utf-8") as f:
                    f.write(f"deb [signed-by={key_path}] https://packages.mozilla.org/apt mozilla main\n")
                with open("/etc/apt/preferences.d/mozilla", "w", encoding="utf-8") as f:
                    f.write("Package: *\nPin: origin packages.mozilla.org\nPin-Priority: 1000\n")
                subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
                rf = subprocess.run(
                    ["apt-get", "install", "-y", "-qq", "--allow-downgrades", "firefox"],
                    env=env, capture_output=True, text=True, timeout=360,
                )
                if rf.returncode != 0:
                    raise RuntimeError(f"Native Firefox installation failed: {rf.stderr[-400:]}")
            else:
                rf = subprocess.run(
                    ["apt-get", "install", "-y", "-qq", "firefox-esr"],
                    env=env, capture_output=True, text=True, timeout=360,
                )
                if rf.returncode != 0:
                    rf2 = subprocess.run(
                        ["apt-get", "install", "-y", "-qq", "firefox"],
                        env=env, capture_output=True, text=True, timeout=360,
                    )
                    if rf2.returncode != 0:
                        raise RuntimeError(f"Firefox installation failed: {rf2.stderr[-400:]}")

        ensure_firefox_unattended_upgrades()
        ensure_apache_proxy()
        st = check_stack_installed()
        if not st["installed"]:
            raise RuntimeError("Installation completed, but components are still missing: " + ", ".join(st["missing"]))
        return {"ok": True, **st, "message": "Firefox & noVNC installed and configured successfully!"}


def stop_all_sessions():
    with _LOCK:
        for u in list(_list_all_sessions().keys()):
            _cleanup_user_session_unlocked(u)
        if os.path.isfile(WEBSOCKIFY_PID_FILE):
            try:
                with open(WEBSOCKIFY_PID_FILE, "r", encoding="utf-8") as f:
                    _kill_pid(int(f.read().strip()))
                os.unlink(WEBSOCKIFY_PID_FILE)
            except Exception:
                pass
