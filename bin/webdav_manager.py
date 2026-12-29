#!/usr/bin/env python3
"""
IsrBox WebDAV Service & Apache Proxy Manager.
Manages the dedicated local WebDAV daemon (127.0.0.1:8089), systemd unit,
and Apache HTTPS reverse proxy at /webdav/.
"""
import os
import re
import json
import shutil
import subprocess

APP_DIR = "/opt/samba-manager"
BIN_DIR = f"{APP_DIR}/bin"
WEBDAV_DIR = "/var/lib/isrbox-webdav"
WEBDAV_CONF = f"{WEBDAV_DIR}/config.json"
WEBDAV_PORT = 8089
WEBDAV_UNIT = "/etc/systemd/system/isrbox-webdav.service"
WEBDAV_SERVICE = "isrbox-webdav.service"

APACHE_PROXY_MARKER = "# IsrBox WebDAV Proxy v3"
APACHE_PROXY_BLOCK = f"""    {APACHE_PROXY_MARKER}
    <Location /webdav>
        LimitRequestBody 0
        RequestHeader set X-Forwarded-Proto "https"
    </Location>
    ProxyPass /webdav/ http://127.0.0.1:{WEBDAV_PORT}/webdav/ flushpackets=on timeout=3600 disablereuse=On
    ProxyPassReverse /webdav/ http://127.0.0.1:{WEBDAV_PORT}/webdav/
    ProxyPassMatch ^(/webdav)$ http://127.0.0.1:{WEBDAV_PORT}$1/ flushpackets=on timeout=3600 disablereuse=On
    # End IsrBox WebDAV Proxy"""

DEFAULT_CONFIG = {
    "enabled": False,
    "read_only": False,
    "port": WEBDAV_PORT,
}


def load_config():
    cfg = dict(DEFAULT_CONFIG)
    if os.path.isfile(WEBDAV_CONF):
        try:
            with open(WEBDAV_CONF, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                cfg["enabled"] = bool(raw.get("enabled", False))
                cfg["read_only"] = bool(raw.get("read_only", False))
                p = int(raw.get("port", WEBDAV_PORT))
                if 1024 <= p <= 65535:
                    cfg["port"] = p
        except Exception:
            pass
    return cfg


def save_config(cfg):
    clean = {
        "enabled": bool(cfg.get("enabled", False)),
        "read_only": bool(cfg.get("read_only", False)),
        "port": WEBDAV_PORT,
    }
    os.makedirs(WEBDAV_DIR, mode=0o750, exist_ok=True)
    tmp = WEBDAV_CONF + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(clean, f, indent=2)
    os.replace(tmp, WEBDAV_CONF)
    return clean


def touch_auth_epoch():
    """Bump auth_epoch mtime so webdav_server immediately invalidates cached credentials."""
    try:
        os.makedirs(WEBDAV_DIR, mode=0o750, exist_ok=True)
        ep = os.path.join(WEBDAV_DIR, "auth_epoch")
        with open(ep, "w", encoding="utf-8") as f:
            f.write(str(os.getpid()))
        os.chmod(ep, 0o600)
    except OSError:
        pass


def _apache_site_conf_paths():
    found = []
    for base in ("/etc/apache2/sites-enabled", "/etc/apache2/sites-available"):
        if not os.path.isdir(base):
            continue
        for fn in sorted(os.listdir(base)):
            if not fn.endswith(".conf"):
                continue
            full = os.path.join(base, fn)
            real = os.path.realpath(full)
            if not os.path.isfile(real) or real in found:
                continue
            try:
                txt = open(real, "r", encoding="utf-8", errors="ignore").read()
            except OSError:
                continue
            if "samba-manager" in fn or f"{APP_DIR}/web" in txt:
                found.append(real)
    return found


def _replace_proxy_block(orig_txt, new_block):
    pat = re.compile(
        r"[ \t]*# IsrBox WebDAV Proxy[^\n]*\n[\s\S]*?# End IsrBox WebDAV Proxy[ \t]*",
        re.M,
    )
    if pat.search(orig_txt):
        return pat.sub(new_block, orig_txt)
    if "</VirtualHost>" not in orig_txt:
        return None
    # Insert inside every VirtualHost serving IsrBox
    return orig_txt.replace("</VirtualHost>", f"{new_block}\n</VirtualHost>")


def check_apache_proxy_configured():
    paths = _apache_site_conf_paths()
    if not paths:
        return False
    for p in paths:
        try:
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
            if APACHE_PROXY_MARKER not in txt:
                return False
        except OSError:
            return False
    return True


def ensure_apache_proxy():
    paths = _apache_site_conf_paths()
    if not paths:
        return False
    backups = {}
    try:
        if shutil.which("a2enmod"):
            subprocess.run(["a2enmod", "proxy", "proxy_http", "headers"], capture_output=True, timeout=20)
        for p in paths:
            with open(p, "r", encoding="utf-8") as f:
                backups[p] = f.read()
        changed = False
        for p, orig_txt in backups.items():
            if APACHE_PROXY_MARKER in orig_txt:
                continue
            new_txt = _replace_proxy_block(orig_txt, APACHE_PROXY_BLOCK)
            if new_txt and new_txt != orig_txt:
                with open(p, "w", encoding="utf-8") as f:
                    f.write(new_txt)
                changed = True
        if changed and shutil.which("apache2ctl"):
            chk = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
            if chk.returncode != 0:
                for p, orig_txt in backups.items():
                    with open(p, "w", encoding="utf-8") as f:
                        f.write(orig_txt)
                raise RuntimeError(f"Apache configtest failed: {(chk.stderr or chk.stdout)[-400:]}")
        if changed and shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.Popen(
                ["/bin/sh", "-c", "sleep 1 && (systemctl reload apache2 >/dev/null 2>&1 || systemctl restart apache2 >/dev/null 2>&1)"],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
                close_fds=True,
            )
        return True
    except Exception as e:
        for p, orig_txt in backups.items():
            try:
                with open(p, "w", encoding="utf-8") as f:
                    f.write(orig_txt)
            except OSError:
                pass
        raise RuntimeError(f"Failed to configure Apache WebDAV proxy: {e}")


def ensure_systemd_unit():
    if not os.path.isdir("/etc/systemd/system"):
        return False
    unit_txt = (
        "[Unit]\n"
        "Description=IsrBox Native WebDAV Server (Samba Users & Quotas)\n"
        "After=network.target mariadb.service smbd.service\n\n"
        "[Service]\n"
        "Type=simple\n"
        "User=root\n"
        f"WorkingDirectory={BIN_DIR}\n"
        f"ExecStart=/usr/bin/python3 {BIN_DIR}/webdav_server.py\n"
        "Restart=always\n"
        "RestartSec=2\n\n"
        "[Install]\n"
        "WantedBy=multi-user.target\n"
    )
    need_reload = True
    if os.path.isfile(WEBDAV_UNIT):
        try:
            if open(WEBDAV_UNIT, "r", encoding="utf-8").read() == unit_txt:
                need_reload = False
        except OSError:
            pass
    if need_reload:
        with open(WEBDAV_UNIT, "w", encoding="utf-8") as f:
            f.write(unit_txt)
        os.chmod(WEBDAV_UNIT, 0o644)
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=20)
    return True


def is_service_active():
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        return False
    try:
        r = subprocess.run(["systemctl", "is-active", WEBDAV_SERVICE], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() == "active"
    except Exception:
        return False


def get_webdav_status():
    cfg = load_config()
    return {
        "enabled": bool(cfg.get("enabled", False)),
        "read_only": bool(cfg.get("read_only", False)),
        "active": is_service_active(),
        "proxy_configured": check_apache_proxy_configured(),
        "port": WEBDAV_PORT,
        "url_path": "/webdav/",
    }


def apply_webdav_settings(enabled, read_only=False):
    cfg = save_config({"enabled": bool(enabled), "read_only": bool(read_only)})
    ensure_systemd_unit()
    if cfg["enabled"]:
        ensure_apache_proxy()
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.run(["systemctl", "enable", WEBDAV_SERVICE], capture_output=True, timeout=15)
            r = subprocess.run(["systemctl", "restart", WEBDAV_SERVICE], capture_output=True, text=True, timeout=20)
            if r.returncode != 0:
                raise RuntimeError(f"Failed to start WebDAV service: {(r.stderr or r.stdout)[-300:]}")
    else:
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.run(["systemctl", "disable", "--now", WEBDAV_SERVICE], capture_output=True, timeout=20)
    return get_webdav_status()


def _detect_apache_web_port():
    for p in _apache_site_conf_paths():
        try:
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
            m = re.search(r"<VirtualHost\s+[^:>]+:(\d+)\s*>", txt)
            if m:
                return int(m.group(1))
        except Exception:
            pass
    return 8088


def _probe_http(host, port, method, path, use_tls=False, timeout=4):
    import http.client
    import ssl
    conn = None
    try:
        if use_tls:
            ctx = ssl._create_unverified_context()
            conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn.request(method, path, headers={"Host": f"{host}:{port}", "Depth": "0"})
        resp = conn.getresponse()
        resp.read(4096)
        hdrs = {k.lower(): v for k, v in resp.getheaders()}
        return {
            "ok": True,
            "status": resp.status,
            "reason": resp.reason,
            "dav": hdrs.get("dav", ""),
            "www_auth": hdrs.get("www-authenticate", ""),
            "ms_author": hdrs.get("ms-author-via", ""),
        }
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if conn:
            try:
                conn.close()
            except Exception:
                pass


def diagnose_webdav():
    cfg = load_config()
    svc_active = is_service_active()
    proxy_ok = check_apache_proxy_configured()
    vhosts = _apache_site_conf_paths()
    web_port = _detect_apache_web_port()

    direct_opt = _probe_http("127.0.0.1", WEBDAV_PORT, "OPTIONS", "/webdav/", use_tls=False)
    direct_pf = _probe_http("127.0.0.1", WEBDAV_PORT, "PROPFIND", "/webdav/", use_tls=False)
    apache_opt = _probe_http("127.0.0.1", web_port, "OPTIONS", "/webdav/", use_tls=True)
    apache_pf = _probe_http("127.0.0.1", web_port, "PROPFIND", "/webdav/", use_tls=True)
    apache_pf_ns = _probe_http("127.0.0.1", web_port, "PROPFIND", "/webdav", use_tls=True)
    apache_root_opt = _probe_http("127.0.0.1", web_port, "OPTIONS", "/", use_tls=True)

    cfg_test = ""
    if shutil.which("apache2ctl"):
        try:
            r = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=10)
            cfg_test = ((r.stderr or "") + (r.stdout or "")).strip()[-300:]
        except Exception as e:
            cfg_test = str(e)

    journal = ""
    if shutil.which("journalctl"):
        try:
            r = subprocess.run(["journalctl", "-u", WEBDAV_SERVICE, "-n", "20", "--no-pager"], capture_output=True, text=True, timeout=8)
            journal = (r.stdout or "").strip()[-1500:]
        except Exception as e:
            journal = str(e)

    apache_err = ""
    for lp in ("/var/log/apache2/samba-manager-error.log", "/var/log/apache2/error.log"):
        if os.path.isfile(lp):
            try:
                lines = open(lp, "r", encoding="utf-8", errors="ignore").read().splitlines()[-25:]
                apache_err = "\n".join(lines)[-1500:]
                break
            except OSError:
                pass

    return {
        "enabled": bool(cfg.get("enabled", False)),
        "read_only": bool(cfg.get("read_only", False)),
        "service_active": svc_active,
        "proxy_configured": proxy_ok,
        "vhosts": vhosts,
        "web_port": web_port,
        "direct_options": direct_opt,
        "direct_propfind": direct_pf,
        "apache_options": apache_opt,
        "apache_propfind": apache_pf,
        "apache_propfind_noslash": apache_pf_ns,
        "apache_root_options": apache_root_opt,
        "apache_configtest": cfg_test,
        "journal_tail": journal,
        "apache_error_tail": apache_err,
    }
