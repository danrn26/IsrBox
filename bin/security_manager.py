#!/usr/bin/env python3
"""
IsrBox Internet Exposure Security Engine:
- RFC 6238 TOTP Two-Factor Authentication (pure Python + qrencode SVG + recovery codes)
- Apache TLS/HSTS & HTTP security header hardening
- Let's Encrypt (Certbot) automatic certificate issuance & renewal hook
- Dedicated auth failure log + automatic Fail2ban filter/jail & live ban management
- Fast web session inactivity timeout policy file
"""
import base64
import datetime
import hashlib
import hmac
import ipaddress
import json
import os
import re
import secrets
import shutil
import struct
import subprocess
import time

SEC_DIR = "/var/lib/isrbox-security"
WEB_POLICY_FILE = os.path.join(SEC_DIR, "web_policy.json")
AUTH_LOG_FILE = "/var/log/isrbox-auth.log"
F2B_FILTER_PATH = "/etc/fail2ban/filter.d/isrbox-auth.conf"
F2B_JAIL_PATH = "/etc/fail2ban/jail.d/isrbox.conf"
APACHE_SEC_CONF = "/etc/apache2/conf-available/isrbox-security.conf"
APACHE_SITE_CONF = "/etc/apache2/sites-available/samba-manager.conf"
LE_DEPLOY_HOOK = "/etc/letsencrypt/renewal-hooks/deploy/reload-apache-isrbox.sh"

_DOMAIN_RE = re.compile(r"^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$")
_EMAIL_RE = re.compile(r"^[a-zA-Z0-9._%+-]{1,64}@[a-zA-Z0-9.-]{1,253}\.[a-zA-Z]{2,63}$")

DEFAULT_SECURITY_SETTINGS = {
    "require_2fa_admins": False,
    "require_2fa_all": False,
    "session_idle_timeout_min": 60,
    "hsts_enabled": False,
    "fail2ban_enabled": False,
    "fail2ban_maxretry": 5,
    "fail2ban_findtime_min": 15,
    "fail2ban_bantime_min": 60,
    "fail2ban_protect_ssh": True,
    "trust_proxy_headers": False,
    "le_domain": "",
    "le_email": "",
}


# =============================================================================
# 1. RFC 6238 TOTP 2FA & Recovery Codes
# =============================================================================

def totp_generate_secret(num_bytes=20):
    return base64.b32encode(secrets.token_bytes(num_bytes)).decode("ascii").rstrip("=")


def _b32_decode(secret):
    s = re.sub(r"[\s-]", "", str(secret or "")).upper()
    pad = (-len(s)) % 8
    return base64.b32decode(s + ("=" * pad), casefold=True)


def totp_code(secret, counter, digits=6):
    key = _b32_decode(secret)
    msg = struct.pack(">Q", int(counter))
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF
    return str(code_int % (10 ** digits)).zfill(digits)


def totp_verify(secret, code, last_step=0, window=1, period=30, now=None):
    clean = re.sub(r"[\s-]", "", str(code or ""))
    if not re.match(r"^\d{6}$", clean):
        return False, int(last_step or 0)
    ts = int(now if now is not None else time.time())
    cur_step = ts // int(period)
    last_s = int(last_step or 0)
    for delta in range(-window, window + 1):
        step = cur_step + delta
        if step <= last_s:
            continue
        expected = totp_code(secret, step)
        if hmac.compare_digest(expected, clean):
            return True, step
    return False, last_s


def totp_provisioning_uri(username, secret, issuer="IsrBox"):
    from urllib.parse import quote
    label = quote(f"{issuer}:{username}", safe=":")
    iss = quote(issuer, safe="")
    return f"otpauth://totp/{label}?secret={secret}&issuer={iss}&algorithm=SHA1&digits=6&period=30"


def generate_qr_svg(text):
    if not shutil.which("qrencode"):
        return ""
    try:
        r = subprocess.run(
            ["qrencode", "-t", "SVG", "-m", "2", "--inline"],
            input=text,
            capture_output=True,
            text=True,
            timeout=5,
        )
        if r.returncode == 0:
            return r.stdout
    except Exception:
        pass
    return ""


def _hash_recovery_code(code):
    norm = re.sub(r"[^A-Z0-9]", "", str(code or "").upper())
    return hashlib.sha256(f"isrbox-rc:{norm}".encode("utf-8")).hexdigest()


def generate_recovery_codes(count=8):
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    plain = []
    hashes = []
    for _ in range(count):
        part1 = "".join(secrets.choice(alphabet) for _ in range(4))
        part2 = "".join(secrets.choice(alphabet) for _ in range(4))
        code = f"{part1}-{part2}"
        plain.append(code)
        hashes.append(_hash_recovery_code(code))
    return plain, hashes


def verify_and_consume_recovery_code(code, hashes_list):
    if not hashes_list or not code:
        return False, list(hashes_list or [])
    cand = _hash_recovery_code(code)
    remaining = []
    matched = False
    for h in hashes_list:
        if not matched and hmac.compare_digest(str(h), cand):
            matched = True
            continue
        remaining.append(str(h))
    return matched, remaining


# =============================================================================
# 2. Security Settings & Fast Web Policy File
# =============================================================================

def sanitize_security_settings(raw):
    src = raw if isinstance(raw, dict) else {}
    cfg = dict(DEFAULT_SECURITY_SETTINGS)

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

    cfg["require_2fa_admins"] = _b("require_2fa_admins")
    cfg["require_2fa_all"] = _b("require_2fa_all")
    cfg["session_idle_timeout_min"] = _i("session_idle_timeout_min", 0, 1440)
    cfg["hsts_enabled"] = _b("hsts_enabled")
    cfg["fail2ban_enabled"] = _b("fail2ban_enabled")
    cfg["fail2ban_maxretry"] = _i("fail2ban_maxretry", 2, 20)
    cfg["fail2ban_findtime_min"] = _i("fail2ban_findtime_min", 1, 1440)
    cfg["fail2ban_bantime_min"] = _i("fail2ban_bantime_min", 5, 43200)
    cfg["fail2ban_protect_ssh"] = _b("fail2ban_protect_ssh")
    cfg["trust_proxy_headers"] = _b("trust_proxy_headers")

    dom = str(src.get("le_domain", cfg["le_domain"]) or "").strip().lower()
    cfg["le_domain"] = dom if (dom == "" or _DOMAIN_RE.match(dom)) else ""
    em = str(src.get("le_email", cfg["le_email"]) or "").strip()
    cfg["le_email"] = em if (em == "" or _EMAIL_RE.match(em)) else ""
    return cfg


def write_web_policy(cfg):
    clean = sanitize_security_settings(cfg)
    try:
        os.makedirs(SEC_DIR, mode=0o755, exist_ok=True)
        policy = {
            "session_idle_timeout_min": clean["session_idle_timeout_min"],
            "trust_proxy_headers": clean["trust_proxy_headers"],
            "require_2fa_admins": clean["require_2fa_admins"],
            "require_2fa_all": clean["require_2fa_all"],
            "hsts_enabled": clean["hsts_enabled"],
        }
        tmp_p = WEB_POLICY_FILE + ".tmp"
        with open(tmp_p, "w", encoding="utf-8") as f:
            json.dump(policy, f, indent=2)
        os.chmod(tmp_p, 0o644)
        os.replace(tmp_p, WEB_POLICY_FILE)
    except OSError:
        pass
    return clean


def read_web_policy():
    try:
        if os.path.isfile(WEB_POLICY_FILE):
            with open(WEB_POLICY_FILE, "r", encoding="utf-8") as f:
                return sanitize_security_settings(json.load(f))
    except Exception:
        pass
    return dict(DEFAULT_SECURITY_SETTINGS)


# =============================================================================
# 3. Dedicated Auth Failure Log & Fail2ban Management
# =============================================================================

def log_auth_failure(ip_addr, username="", reason="invalid_credentials"):
    raw_ip = str(ip_addr or "0.0.0.0").strip()
    try:
        clean_ip = str(ipaddress.ip_address(raw_ip))
    except ValueError:
        clean_ip = "0.0.0.0"
    clean_user = re.sub(r"[^a-zA-Z0-9._-]", "_", str(username or "unknown").strip())[:64] or "unknown"
    clean_reason = re.sub(r"[^a-zA-Z0-9._-]", "_", str(reason or "invalid_credentials").strip())[:48] or "fail"
    ts = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"{ts} AUTH_FAIL ip={clean_ip} user={clean_user} reason={clean_reason}\n"
    try:
        log_dir = os.path.dirname(AUTH_LOG_FILE)
        if log_dir:
            os.makedirs(log_dir, exist_ok=True)
        # Rotate if log exceeds 5 MB
        if os.path.isfile(AUTH_LOG_FILE) and os.path.getsize(AUTH_LOG_FILE) > 5 * 1024 * 1024:
            try:
                os.replace(AUTH_LOG_FILE, AUTH_LOG_FILE + ".1")
            except OSError:
                pass
        with open(AUTH_LOG_FILE, "a", encoding="utf-8") as f:
            f.write(line)
        os.chmod(AUTH_LOG_FILE, 0o644)
    except OSError:
        pass
    return {"ok": True, "ip": clean_ip}


def tail_auth_failures(limit=20):
    if not os.path.isfile(AUTH_LOG_FILE):
        return []
    out = []
    try:
        with open(AUTH_LOG_FILE, "r", encoding="utf-8", errors="ignore") as f:
            lines = f.readlines()[-max(1, min(100, int(limit))):]
        for ln in reversed(lines):
            m = re.match(r"^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}) AUTH_FAIL ip=(\S+) user=(\S+) reason=(\S+)", ln.strip())
            if m:
                out.append({
                    "dt": m.group(1),
                    "ip": m.group(2),
                    "user": m.group(3),
                    "reason": m.group(4),
                })
    except OSError:
        pass
    return out


def configure_fail2ban(cfg):
    clean = sanitize_security_settings(cfg)
    enabled = bool(clean["fail2ban_enabled"])

    if enabled and not shutil.which("fail2ban-client"):
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
        r_ins = subprocess.run(["apt-get", "install", "-y", "-qq", "fail2ban"], env=env, capture_output=True, text=True, timeout=240)
        if r_ins.returncode != 0:
            raise RuntimeError(f"Fail2ban installation failed: {(r_ins.stderr or r_ins.stdout)[-400:]}")

    # Ensure auth log file exists so Fail2ban can always monitor it
    try:
        log_dir = os.path.dirname(AUTH_LOG_FILE)
        if log_dir:
            os.makedirs(log_dir, exist_ok=True)
        if not os.path.exists(AUTH_LOG_FILE):
            with open(AUTH_LOG_FILE, "a", encoding="utf-8"):
                pass
            os.chmod(AUTH_LOG_FILE, 0o644)
    except OSError:
        pass

    if os.path.isdir("/etc/fail2ban/filter.d"):
        filter_txt = (
            "# Managed by IsrBox Security Manager\n"
            "[Definition]\n"
            "failregex = ^.*AUTH_FAIL ip=<HOST>\\b.*$\n"
            "ignoreregex =\n"
        )
        with open(F2B_FILTER_PATH, "w", encoding="utf-8") as f:
            f.write(filter_txt)
        os.chmod(F2B_FILTER_PATH, 0o644)

    if os.path.isdir("/etc/fail2ban/jail.d"):
        maxretry = int(clean["fail2ban_maxretry"])
        findtime = int(clean["fail2ban_findtime_min"]) * 60
        bantime = int(clean["fail2ban_bantime_min"]) * 60
        ssh_en = "true" if (enabled and clean["fail2ban_protect_ssh"]) else "false"
        web_en = "true" if enabled else "false"
        jail_txt = (
            "# Managed by IsrBox Security Manager\n"
            "[isrbox-auth]\n"
            f"enabled = {web_en}\n"
            "filter = isrbox-auth\n"
            f"logpath = {AUTH_LOG_FILE}\n"
            "backend = auto\n"
            "banaction = iptables-allports\n"
            f"maxretry = {maxretry}\n"
            f"findtime = {findtime}\n"
            f"bantime = {bantime}\n"
            "ignoreip = 127.0.0.1/8 ::1\n\n"
            "[sshd]\n"
            f"enabled = {ssh_en}\n"
            f"maxretry = {maxretry}\n"
            f"findtime = {findtime}\n"
            f"bantime = {bantime}\n"
        )
        with open(F2B_JAIL_PATH, "w", encoding="utf-8") as f:
            f.write(jail_txt)
        os.chmod(F2B_JAIL_PATH, 0o644)

    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system") and shutil.which("fail2ban-client"):
        if enabled:
            subprocess.run(["systemctl", "enable", "fail2ban"], capture_output=True, timeout=15)
            r = subprocess.run(["systemctl", "restart", "fail2ban"], capture_output=True, text=True, timeout=25)
            if r.returncode != 0:
                raise RuntimeError(f"Fail2ban restart failed: {(r.stderr or r.stdout)[-300:]}")
        else:
            subprocess.run(["systemctl", "reload-or-restart", "fail2ban"], capture_output=True, timeout=20)
    return get_fail2ban_status()


def get_fail2ban_status():
    installed = bool(shutil.which("fail2ban-client"))
    active = False
    jails = []
    if installed:
        r_ping = subprocess.run(["fail2ban-client", "ping"], capture_output=True, text=True, timeout=5)
        active = (r_ping.returncode == 0 and "pong" in (r_ping.stdout or "").lower())
        if active:
            for jname in ("isrbox-auth", "sshd"):
                r_st = subprocess.run(["fail2ban-client", "status", jname], capture_output=True, text=True, timeout=5)
                if r_st.returncode != 0:
                    continue
                out = r_st.stdout or ""
                def _num(pat):
                    m = re.search(pat, out)
                    return int(m.group(1)) if m else 0
                m_ips = re.search(r"Banned IP list:\s*(.*)", out)
                ips = [x.strip() for x in (m_ips.group(1).split() if m_ips else []) if x.strip()]
                jails.append({
                    "name": jname,
                    "currently_failed": _num(r"Currently failed:\s*(\d+)"),
                    "total_failed": _num(r"Total failed:\s*(\d+)"),
                    "currently_banned": _num(r"Currently banned:\s*(\d+)"),
                    "total_banned": _num(r"Total banned:\s*(\d+)"),
                    "banned_ips": ips,
                })
    return {
        "installed": installed,
        "active": active,
        "log_file": AUTH_LOG_FILE,
        "jails": jails,
    }


def unban_fail2ban_ip(jail, ip_addr):
    j = str(jail or "").strip()
    if j not in ("isrbox-auth", "sshd"):
        raise ValueError("Invalid Fail2ban jail.")
    try:
        clean_ip = str(ipaddress.ip_address(str(ip_addr or "").strip()))
    except ValueError:
        raise ValueError("Invalid IP address.")
    if not shutil.which("fail2ban-client"):
        raise RuntimeError("Fail2ban is not installed.")
    r = subprocess.run(["fail2ban-client", "set", j, "unbanip", clean_ip], capture_output=True, text=True, timeout=10)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "Failed to unban IP").strip())
    return {"ok": True, "jail": j, "ip": clean_ip}


# =============================================================================
# 4. Apache TLS Hardening & Let's Encrypt (Certbot) Assistant
# =============================================================================

def schedule_apache_reload(force_restart=False):
    """Reload/restart Apache detached ~1.2s later so the current HTTPS PHP response completes cleanly."""
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        cmd = (
            "sleep 1.2 && systemctl restart apache2 >/dev/null 2>&1"
            if force_restart else
            "sleep 1 && (systemctl reload apache2 >/dev/null 2>&1 || systemctl restart apache2 >/dev/null 2>&1)"
        )
        subprocess.Popen(
            ["/bin/sh", "-c", cmd],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            close_fds=True,
        )


def detect_lan_ipv4():
    """Return the primary LAN IPv4 address of this host."""
    try:
        r = subprocess.run(["ip", "-4", "route", "get", "1.1.1.1"], capture_output=True, text=True, timeout=5)
        if r.returncode == 0:
            m = re.search(r"\bsrc\s+(\d+\.\d+\.\d+\.\d+)\b", r.stdout)
            if m:
                return m.group(1)
    except Exception:
        pass
    try:
        r = subprocess.run(["hostname", "-I"], capture_output=True, text=True, timeout=5)
        if r.returncode == 0:
            for tok in r.stdout.split():
                if re.match(r"^\d+\.\d+\.\d+\.\d+$", tok) and not tok.startswith("127."):
                    return tok
    except Exception:
        pass
    return "127.0.0.1"


def detect_public_ipv4():
    """Best-effort public IPv4 lookup for WireGuard Internet endpoint."""
    for url in ("https://api.ipify.org", "https://ifconfig.me"):
        try:
            r = subprocess.run(["curl", "-4", "-fsS", "--max-time", "5", url], capture_output=True, text=True, timeout=7)
            if r.returncode == 0:
                ip = r.stdout.strip()
                if re.match(r"^\d{1,3}(\.\d{1,3}){3}$", ip):
                    return ip
        except Exception:
            continue
    return ""


def update_apache_web_port(new_port, server_name=None, ports_conf_path="/etc/apache2/ports.conf"):
    """Safely switch Apache VirtualHost HTTPS port (and optional ServerName) with configtest + rollback."""
    port = int(new_port)
    if port < 1 or port > 65535:
        raise ValueError("Invalid HTTPS port (must be 1-65535).")
    if not os.path.isfile(APACHE_SITE_CONF):
        raise RuntimeError(f"Apache site config not found: {APACHE_SITE_CONF}")

    orig_site = open(APACHE_SITE_CONF, "r", encoding="utf-8", errors="ignore").read()
    ports_conf = ports_conf_path
    orig_ports = open(ports_conf, "r", encoding="utf-8", errors="ignore").read() if os.path.isfile(ports_conf) else None

    m_old = re.search(r"<VirtualHost\s+\*:(\d+)>", orig_site)
    old_port = int(m_old.group(1)) if m_old else 8088

    new_site = re.sub(r"<VirtualHost\s+\*:\d+>", f"<VirtualHost *:{port}>", orig_site, count=1)
    dom_clean = (server_name or "").strip().lower()
    if dom_clean:
        if not re.match(r"^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$", dom_clean) or ".." in dom_clean:
            raise ValueError("Invalid domain / server name.")
        if re.search(r"^\s*ServerName\s+\S+", new_site, re.M):
            new_site = re.sub(r"^(\s*ServerName\s+)\S+", rf"\g<1>{dom_clean}", new_site, count=1, flags=re.M)
        else:
            new_site = re.sub(r"(<VirtualHost\s+\*:\d+>)", rf"\1\n    ServerName {dom_clean}", new_site, count=1)

    port_changed = (port != old_port)
    site_changed = (new_site != orig_site)
    ports_changed = False

    if orig_ports is not None:
        new_ports = orig_ports
        if port != 443 and not re.search(rf"^\s*Listen\s+{port}(?:\s|$)", new_ports, re.M):
            if not new_ports.endswith("\n"):
                new_ports += "\n"
            new_ports += f"Listen {port}\n"
            ports_changed = True
        if port == 443 and shutil.which("a2dissite"):
            subprocess.run(["a2dissite", "default-ssl.conf"], capture_output=True, timeout=15)
        if ports_changed:
            with open(ports_conf, "w", encoding="utf-8") as f:
                f.write(new_ports)

    if site_changed:
        with open(APACHE_SITE_CONF, "w", encoding="utf-8") as f:
            f.write(new_site)

    if (site_changed or ports_changed) and shutil.which("apache2ctl"):
        chk = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
        if chk.returncode != 0:
            # Roll back both files cleanly
            try:
                if site_changed:
                    with open(APACHE_SITE_CONF, "w", encoding="utf-8") as f:
                        f.write(orig_site)
                if ports_changed and orig_ports is not None:
                    with open(ports_conf, "w", encoding="utf-8") as f:
                        f.write(orig_ports)
            except OSError:
                pass
            raise RuntimeError(f"Apache configtest failed: {(chk.stderr or chk.stdout)[-400:]}")

    return {"old_port": old_port, "new_port": port, "port_changed": port_changed, "site_changed": site_changed}


def apply_apache_hardening(enable_hsts=False, reload_now=True):
    if not os.path.isdir("/etc/apache2/conf-available"):
        return {"applied": False, "reason": "Apache2 config directory not found"}

    prev_exists = os.path.isfile(APACHE_SEC_CONF)
    prev_txt = None
    if prev_exists:
        try:
            prev_txt = open(APACHE_SEC_CONF, "r", encoding="utf-8").read()
        except OSError:
            prev_txt = None

    hsts_line = (
        '    Header always set Strict-Transport-Security "max-age=31536000; includeSubDomains"\n'
        if enable_hsts else
        '    # HSTS disabled (enable once a valid Let\'s Encrypt certificate is active)\n'
    )
    conf_txt = (
        "# Managed by IsrBox Security Manager\n"
        "ServerTokens Prod\n"
        "ServerSignature Off\n"
        "TraceEnable Off\n\n"
        "<IfModule mod_ssl.c>\n"
        "    SSLProtocol all -SSLv3 -TLSv1 -TLSv1.1\n"
        "    SSLCipherSuite ECDHE-ECDSA-AES128-GCM-SHA256:ECDHE-RSA-AES128-GCM-SHA256:ECDHE-ECDSA-AES256-GCM-SHA384:ECDHE-RSA-AES256-GCM-SHA384:ECDHE-ECDSA-CHACHA20-POLY1305:ECDHE-RSA-CHACHA20-POLY1305\n"
        "    SSLHonorCipherOrder off\n"
        "    SSLCompression off\n"
        "    SSLSessionTickets off\n"
        "</IfModule>\n\n"
        "<IfModule mod_headers.c>\n"
        '    Header always set X-Content-Type-Options "nosniff"\n'
        '    Header always set X-Frame-Options "SAMEORIGIN"\n'
        '    Header always set Referrer-Policy "same-origin"\n'
        '    Header always set Permissions-Policy "geolocation=(), microphone=(), camera=(), payment=(), usb=()"\n'
        '    Header always set Content-Security-Policy "object-src \'none\'; base-uri \'self\'; frame-ancestors \'self\'"\n'
        f"{hsts_line}"
        "</IfModule>\n\n"
        "<IfModule mod_deflate.c>\n"
        "    AddOutputFilterByType DEFLATE text/html text/plain text/css text/javascript application/javascript application/json image/svg+xml\n"
        "</IfModule>\n\n"
        "<IfModule mod_expires.c>\n"
        "    ExpiresActive On\n"
        '    <LocationMatch "^/(js|css|img)/">\n'
        '        ExpiresDefault "access plus 1 year"\n'
        "        <IfModule mod_headers.c>\n"
        '            Header set Cache-Control "public, max-age=31536000, immutable"\n'
        "        </IfModule>\n"
        "    </LocationMatch>\n"
        "</IfModule>\n"
    )
    with open(APACHE_SEC_CONF, "w", encoding="utf-8") as f:
        f.write(conf_txt)
    os.chmod(APACHE_SEC_CONF, 0o644)

    # Also apply hardened PHP Apache INI (fixes PCRE JIT warnings & disables expose_php)
    try:
        import glob as _glob
        php_ini_txt = (
            "; Managed by IsrBox Security Manager\n"
            "pcre.jit = 0\n"
            "expose_php = Off\n"
            "display_errors = Off\n"
            "log_errors = On\n"
            "session.use_strict_mode = 1\n"
            "session.use_only_cookies = 1\n"
            "session.cookie_httponly = 1\n"
            "session.cookie_samesite = Lax\n"
        )
        for conf_d in _glob.glob("/etc/php/*/apache2/conf.d"):
            if os.path.isdir(conf_d):
                ini_p = os.path.join(conf_d, "99-isrbox-hardening.ini")
                with open(ini_p, "w", encoding="utf-8") as pf:
                    pf.write(php_ini_txt)
                os.chmod(ini_p, 0o644)
    except OSError:
        pass

    if shutil.which("a2enmod"):
        subprocess.run(["a2enmod", "headers", "ssl", "deflate", "expires"], capture_output=True, timeout=15)
    if shutil.which("a2enconf"):
        subprocess.run(["a2enconf", "isrbox-security"], capture_output=True, timeout=15)
    if shutil.which("apache2ctl"):
        chk = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
        if chk.returncode != 0:
            # Roll back so Apache config stays healthy
            try:
                if prev_exists and prev_txt is not None:
                    with open(APACHE_SEC_CONF, "w", encoding="utf-8") as f:
                        f.write(prev_txt)
                else:
                    if shutil.which("a2disconf"):
                        subprocess.run(["a2disconf", "isrbox-security"], capture_output=True, timeout=15)
                    if os.path.exists(APACHE_SEC_CONF):
                        os.remove(APACHE_SEC_CONF)
            except OSError:
                pass
            raise RuntimeError(f"Apache configtest failed: {(chk.stderr or chk.stdout)[-400:]}")
    if reload_now:
        schedule_apache_reload()
    return {"applied": True, "hsts_enabled": bool(enable_hsts)}


def get_tls_certificate_info():
    cert_path = "/etc/ssl/certs/samba-manager.crt"
    server_name = ""
    if os.path.isfile(APACHE_SITE_CONF):
        try:
            txt = open(APACHE_SITE_CONF, "r", encoding="utf-8", errors="ignore").read()
            m_c = re.search(r"^\s*SSLCertificateFile\s+(\S+)", txt, re.M)
            if m_c:
                cert_path = m_c.group(1)
            m_sn = re.search(r"^\s*ServerName\s+(\S+)", txt, re.M)
            if m_sn:
                server_name = m_sn.group(1)
        except OSError:
            pass

    subject = ""
    issuer = ""
    not_after = ""
    days_left = None
    is_le = False

    if os.path.isfile(cert_path) and shutil.which("openssl"):
        r = subprocess.run(
            ["openssl", "x509", "-in", cert_path, "-noout", "-subject", "-issuer", "-enddate"],
            capture_output=True, text=True, timeout=5
        )
        if r.returncode == 0:
            for ln in (r.stdout or "").splitlines():
                if ln.startswith("subject="):
                    subject = ln.split("=", 1)[1].strip()
                elif ln.startswith("issuer="):
                    issuer = ln.split("=", 1)[1].strip()
                elif ln.startswith("notAfter="):
                    not_after = ln.split("=", 1)[1].strip()
            is_le = ("let's encrypt" in issuer.lower()) or ("/etc/letsencrypt/" in cert_path)
            if not_after:
                try:
                    dt = datetime.datetime.strptime(re.sub(r"\s+", " ", not_after), "%b %d %H:%M:%S %Y %Z")
                    days_left = (dt - datetime.datetime.utcnow()).days
                except Exception:
                    pass

    hardened = os.path.isfile(APACHE_SEC_CONF)
    hsts_on = False
    if hardened:
        try:
            sec_txt = open(APACHE_SEC_CONF, "r", encoding="utf-8", errors="ignore").read()
            hsts_on = bool(re.search(r"^\s*Header\s+always\s+set\s+Strict-Transport-Security\b", sec_txt, re.M))
        except OSError:
            pass

    return {
        "cert_path": cert_path,
        "server_name": server_name,
        "subject": subject,
        "issuer": issuer,
        "is_letsencrypt": is_le,
        "not_after": not_after,
        "days_left": days_left,
        "hardened": hardened,
        "hsts_enabled": hsts_on,
        "certbot_installed": bool(shutil.which("certbot")),
    }


def issue_letsencrypt_cert(domain, email, mode="standalone"):
    dom = str(domain or "").strip().lower()
    em = str(email or "").strip()
    if not _DOMAIN_RE.match(dom):
        raise ValueError("Invalid domain name (e.g. box.example.com).")
    if not _EMAIL_RE.match(em):
        raise ValueError("Invalid email address for Let's Encrypt notifications.")
    m = str(mode or "standalone").strip().lower()
    if m not in ("standalone", "webroot"):
        m = "standalone"

    if not shutil.which("certbot"):
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
        r_ins = subprocess.run(["apt-get", "install", "-y", "-qq", "certbot"], env=env, capture_output=True, text=True, timeout=240)
        if r_ins.returncode != 0:
            raise RuntimeError(f"Certbot installation failed: {(r_ins.stderr or r_ins.stdout)[-400:]}")

    cmd = [
        "certbot", "certonly",
        "--non-interactive", "--agree-tos",
        "--keep-until-expiring",
        "--email", em,
        "-d", dom,
    ]
    if m == "webroot":
        cmd += ["--webroot", "-w", "/opt/samba-manager/web"]
    else:
        cmd += ["--standalone"]

    r = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
    if r.returncode != 0:
        err = (r.stderr or r.stdout or "Certbot failed").strip()
        raise RuntimeError(f"Let's Encrypt issuance failed (check DNS A record & port 80): {err[-500:]}")

    fullchain = f"/etc/letsencrypt/live/{dom}/fullchain.pem"
    privkey = f"/etc/letsencrypt/live/{dom}/privkey.pem"
    if not (os.path.isfile(fullchain) and os.path.isfile(privkey)):
        raise RuntimeError("Certificate files were not found after certbot completed.")

    # Wire new certificate into Apache site config atomically with rollback safety
    if os.path.isfile(APACHE_SITE_CONF):
        orig_txt = open(APACHE_SITE_CONF, "r", encoding="utf-8").read()
        new_txt = re.sub(r"^(\s*SSLCertificateFile\s+).*$", rf"\1{fullchain}", orig_txt, flags=re.M)
        new_txt = re.sub(r"^(\s*SSLCertificateKeyFile\s+).*$", rf"\1{privkey}", new_txt, flags=re.M)
        if re.search(r"^\s*ServerName\s+", new_txt, re.M):
            new_txt = re.sub(r"^(\s*ServerName\s+).*$", rf"\1{dom}", new_txt, flags=re.M)
        else:
            new_txt = re.sub(r"(<VirtualHost[^>]*>)", rf"\1\n    ServerName {dom}", new_txt, count=1)

        with open(APACHE_SITE_CONF, "w", encoding="utf-8") as f:
            f.write(new_txt)

        if shutil.which("apache2ctl"):
            chk = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=15)
            if chk.returncode != 0:
                with open(APACHE_SITE_CONF, "w", encoding="utf-8") as f:
                    f.write(orig_txt)
                raise RuntimeError(f"Apache configtest failed after updating SSL cert: {(chk.stderr or chk.stdout)[-400:]}")

    # Automatic renewal reload hook + certbot timer
    try:
        os.makedirs(os.path.dirname(LE_DEPLOY_HOOK), mode=0o755, exist_ok=True)
        with open(LE_DEPLOY_HOOK, "w", encoding="utf-8") as f:
            f.write("#!/bin/sh\nsystemctl reload apache2 >/dev/null 2>&1 || true\n")
        os.chmod(LE_DEPLOY_HOOK, 0o755)
    except OSError:
        pass

    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.run(["systemctl", "enable", "--now", "certbot.timer"], capture_output=True, timeout=15)
    schedule_apache_reload()

    return {"ok": True, "domain": dom, "tls": get_tls_certificate_info()}
