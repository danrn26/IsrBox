#!/usr/bin/env python3
"""
IsrBox QuickConnect Manager — Synology QuickConnect-style Remote Access (Zero-Geek UX)
- Hub mode (on public VPS e.g. sr7.isrbox.com): runs dedicated WireGuard tunnel interface `wg-qc`
  (10.77.0.1/24, UDP 51821) + per-client Apache HTTPS/WebSocket/WebDAV reverse-proxy vhosts
  (<slug>.<base_domain>) + optional per-box tc bandwidth cap + 1-click Let's Encrypt SSL.
- Client mode (on home LAN IsrBox behind CGNAT / dynamic IP / 0 open ports): paste ONE
  activation code (`ISRBOX-QC-...`) to establish a permanent outbound tunnel and display
  the public HTTPS URL + scannable mobile QR code.
"""
import base64
import ipaddress
import json
import os
import re
import shutil
import subprocess
import time

STATE_DIR = "/var/lib/isrbox-quickconnect"
HUB_STATE_FILE = os.path.join(STATE_DIR, "hub.json")
CLIENT_STATE_FILE = os.path.join(STATE_DIR, "client.json")

WG_IFACE = "wg-qc"
WG_CONF_PATH = f"/etc/wireguard/{WG_IFACE}.conf"
WG_SUBNET_PREFIX = "10.77.0"
DEFAULT_WG_PORT = 51821

APACHE_SITES_DIR = "/etc/apache2/sites-available"
APACHE_MAIN_SITE = "/etc/apache2/sites-available/samba-manager.conf"
APACHE_PORTS_CONF = "/etc/apache2/ports.conf"

_DOMAIN_RE = re.compile(r"^[a-z0-9]([a-z0-9.-]{0,250}[a-z0-9])?\Z")
_SLUG_RE = re.compile(r"^([a-z0-9][a-z0-9-]{0,30}[a-z0-9]|[a-z0-9])\Z")
_EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+\Z")
_WG_KEY_RE = re.compile(r"^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw48]=\Z")
_QR_CACHE = {}


def _ensure_state_dir():
    os.makedirs(STATE_DIR, mode=0o750, exist_ok=True)


def _read_json(path, default=None):
    try:
        if os.path.isfile(path):
            with open(path, "r", encoding="utf-8") as f:
                d = json.load(f)
            if isinstance(d, dict):
                return d
    except Exception:
        pass
    return dict(default or {})


def _write_json(path, data):
    _ensure_state_dir()
    tmp = path + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.replace(tmp, path)


def _run(cmd, timeout=45, input_text=None):
    return subprocess.run(cmd, input=input_text, capture_output=True, text=True, timeout=timeout)


def _detect_local_web_port():
    try:
        if os.path.isfile(APACHE_MAIN_SITE):
            txt = open(APACHE_MAIN_SITE, "r", encoding="utf-8", errors="ignore").read()
            m = re.search(r"<VirtualHost\s+\*:(\d+)>", txt)
            if m:
                return int(m.group(1))
    except Exception:
        pass
    return 8088


def _detect_default_ssl_cert():
    cert = "/etc/ssl/certs/samba-manager.crt"
    key = "/etc/ssl/private/samba-manager.key"
    try:
        if os.path.isfile(APACHE_MAIN_SITE):
            txt = open(APACHE_MAIN_SITE, "r", encoding="utf-8", errors="ignore").read()
            mc = re.search(r"^\s*SSLCertificateFile\s+(\S+)", txt, re.M)
            mk = re.search(r"^\s*SSLCertificateKeyFile\s+(\S+)", txt, re.M)
            if mc and os.path.isfile(mc.group(1)):
                cert = mc.group(1)
            if mk and os.path.isfile(mk.group(1)):
                key = mk.group(1)
    except Exception:
        pass
    return cert, key


def _find_best_cert_for_fqdn(fqdn, base_domain=""):
    """Prefer dedicated LE cert for fqdn, then wildcard LE cert for base_domain, else default SSL cert."""
    candidates = [fqdn]
    if base_domain and base_domain != fqdn:
        candidates.append(base_domain)
    for c in candidates:
        fc = f"/etc/letsencrypt/live/{c}/fullchain.pem"
        fk = f"/etc/letsencrypt/live/{c}/privkey.pem"
        if os.path.isfile(fc) and os.path.isfile(fk):
            return fc, fk, True
    cert, key = _detect_default_ssl_cert()
    is_le = "/etc/letsencrypt/" in cert
    return cert, key, is_le


def _wg_gen_keypair():
    if not shutil.which("wg"):
        raise RuntimeError("WireGuard tools ('wg') are not installed.")
    priv = _run(["wg", "genkey"], timeout=10)
    if priv.returncode != 0 or not priv.stdout.strip():
        raise RuntimeError("Failed to generate WireGuard private key.")
    priv_k = priv.stdout.strip()
    pub = _run(["wg", "pubkey"], timeout=10, input_text=priv_k + "\n")
    if pub.returncode != 0 or not pub.stdout.strip():
        raise RuntimeError("Failed to derive WireGuard public key.")
    return priv_k, pub.stdout.strip()


def _qr_data_uri(text):
    if not text or not shutil.which("qrencode"):
        return ""
    if text in _QR_CACHE:
        return _QR_CACHE[text]
    try:
        r = subprocess.run(
            ["qrencode", "-t", "PNG", "-o", "-", "-s", "6", "-m", "2", text],
            capture_output=True,
            timeout=10,
        )
        if r.returncode == 0 and r.stdout:
            uri = "data:image/png;base64," + base64.b64encode(r.stdout).decode("ascii")
            if len(_QR_CACHE) > 256:
                _QR_CACHE.clear()
            _QR_CACHE[text] = uri
            return uri
    except Exception:
        pass
    return ""


def _wg_qc_is_active():
    if not shutil.which("wg"):
        return False
    try:
        return _run(["wg", "show", WG_IFACE], timeout=8).returncode == 0
    except Exception:
        return False


def _wg_qc_stats():
    """Return dict keyed by peer public key -> {handshake, rx_bytes, tx_bytes, endpoint}."""
    stats = {}
    if not shutil.which("wg"):
        return stats
    try:
        r = _run(["wg", "show", WG_IFACE, "dump"], timeout=8)
        if r.returncode != 0:
            return stats
        lines = (r.stdout or "").splitlines()
        for line in lines[1:]:
            parts = line.split("\t")
            if len(parts) >= 7:
                pk = parts[0]
                stats[pk] = {
                    "endpoint": "" if parts[2] == "(none)" else parts[2],
                    "handshake": int(parts[4] or 0),
                    "rx_bytes": int(parts[5] or 0),
                    "tx_bytes": int(parts[6] or 0),
                }
    except Exception:
        pass
    return stats


def _ensure_firewall_allow(port=None, proto="udp", iface=None, comment="IsrBox QuickConnect"):
    try:
        if shutil.which("iptables"):
            if iface:
                chk = _run(["iptables", "-C", "INPUT", "-i", iface, "-j", "ACCEPT"], timeout=8)
                if chk.returncode != 0:
                    _run(["iptables", "-I", "INPUT", "2", "-i", iface, "-m", "comment", "--comment", comment, "-j", "ACCEPT"], timeout=8)
            if port:
                p = str(int(port))
                chk = _run(["iptables", "-C", "INPUT", "-p", proto, "--dport", p, "-j", "ACCEPT"], timeout=8)
                if chk.returncode != 0:
                    _run(["iptables", "-I", "INPUT", "3", "-p", proto, "--dport", p, "-m", "comment", "--comment", comment, "-j", "ACCEPT"], timeout=8)
            os.makedirs("/etc/iptables", exist_ok=True)
            rs = _run(["iptables-save"], timeout=10)
            if rs.returncode == 0 and rs.stdout:
                open("/etc/iptables/rules.v4", "w", encoding="utf-8").write(rs.stdout)
        if shutil.which("ufw"):
            st = _run(["ufw", "status"], timeout=8)
            if "Status: active" in (st.stdout or ""):
                if iface:
                    _run(["ufw", "allow", "in", "on", iface], timeout=8)
                if port:
                    _run(["ufw", "allow", f"{int(port)}/{proto}"], timeout=8)
    except Exception:
        pass


def _schedule_apache_reload():
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.Popen(
            ["/bin/sh", "-c", "sleep 1 && (systemctl reload apache2 >/dev/null 2>&1 || systemctl restart apache2 >/dev/null 2>&1)"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True, close_fds=True,
        )


def _apply_tc_rate_limit(mbps):
    """Optional traffic-shaping cap on wg-qc interface so no single box can saturate the hub VPS."""
    if not shutil.which("tc") or not _wg_qc_is_active():
        return
    try:
        _run(["tc", "qdisc", "del", "dev", WG_IFACE, "root"], timeout=8)
        m = int(mbps or 0)
        if m > 0:
            _run(["tc", "qdisc", "add", "dev", WG_IFACE, "root", "tbf", "rate", f"{m}mbit", "burst", "256kbit", "latency", "400ms"], timeout=8)
    except Exception:
        pass


# =============================================================================
# PART A — HUB MODE (PUBLIC VPS e.g. sr7.isrbox.com)
# =============================================================================

def _write_hub_wg_config(hub):
    os.makedirs("/etc/wireguard", mode=0o700, exist_ok=True)
    lines = [
        "[Interface]",
        f"Address = {WG_SUBNET_PREFIX}.1/24",
        f"ListenPort = {int(hub.get('wg_port') or DEFAULT_WG_PORT)}",
        f"PrivateKey = {hub['server_priv']}",
        "SaveConfig = false",
        "",
    ]
    for c in hub.get("clients") or []:
        if not c.get("enabled", True):
            continue
        lines += [
            f"# QuickConnect box: {c['slug']} ({c['fqdn']})",
            "[Peer]",
            f"PublicKey = {c['client_pub']}",
            f"AllowedIPs = {c['tunnel_ip']}/32",
            "",
        ]
    fd = os.open(WG_CONF_PATH, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))


def _sync_hub_wg(hub):
    _write_hub_wg_config(hub)
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        if _wg_qc_is_active():
            # Live hot-reload without dropping existing boxes!
            r_strip = _run(["wg-quick", "strip", WG_IFACE], timeout=10)
            if r_strip.returncode == 0 and r_strip.stdout:
                r_sync = _run(["wg", "syncconf", WG_IFACE, "/dev/stdin"], timeout=10, input_text=r_strip.stdout)
                if r_sync.returncode != 0:
                    _run(["systemctl", "restart", f"wg-quick@{WG_IFACE}"], timeout=25)
            else:
                _run(["systemctl", "restart", f"wg-quick@{WG_IFACE}"], timeout=25)
        else:
            _run(["systemctl", "enable", f"wg-quick@{WG_IFACE}"], timeout=15)
            r_up = _run(["systemctl", "restart", f"wg-quick@{WG_IFACE}"], timeout=25)
            if r_up.returncode != 0:
                raise RuntimeError(f"Failed to start {WG_IFACE}: {(r_up.stderr or r_up.stdout)[-300:]}")
    _apply_tc_rate_limit(hub.get("rate_limit_mbps", 0))


def _vhost_filename(slug):
    return f"isrbox-qc-{slug}.conf"


def _write_client_vhost(hub, client):
    fqdn = client["fqdn"]
    port = int(hub.get("https_port") or 443)
    tunnel_ip = client["tunnel_ip"]
    local_port = int(client.get("local_port") or 8088)
    cert, key, _is_le = _find_best_cert_for_fqdn(fqdn, hub.get("base_domain") or "")

    # Ensure Listen <port> in ports.conf when port != 443
    orig_ports = open(APACHE_PORTS_CONF, "r", encoding="utf-8", errors="ignore").read() if os.path.isfile(APACHE_PORTS_CONF) else None
    ports_changed = False
    if orig_ports is not None and port != 443:
        if not re.search(rf"^\s*Listen\s+{port}(?:\s|$)", orig_ports, re.M):
            open(APACHE_PORTS_CONF, "w", encoding="utf-8").write(
                orig_ports + ("" if orig_ports.endswith("\n") else "\n") + f"Listen {port}\n"
            )
            ports_changed = True

    vhost_path = os.path.join(APACHE_SITES_DIR, _vhost_filename(client["slug"]))
    orig_vhost = open(vhost_path, "r", encoding="utf-8", errors="ignore").read() if os.path.isfile(vhost_path) else None

    vhost_txt = (
        f"# Managed by IsrBox QuickConnect Hub — box: {client['slug']}\n"
        f"<VirtualHost *:{port}>\n"
        f"    ServerName {fqdn}\n"
        "    SSLEngine On\n"
        f"    SSLCertificateFile {cert}\n"
        f"    SSLCertificateKeyFile {key}\n"
        "    SSLProxyEngine On\n"
        "    SSLProxyVerify none\n"
        "    SSLProxyCheckPeerCN off\n"
        "    SSLProxyCheckPeerName off\n"
        "    SSLProxyCheckPeerExpire off\n"
        "    ProxyPreserveHost On\n"
        "    ProxyTimeout 3600\n"
        "    LimitRequestBody 2147483648\n"
        "    RequestHeader unset CF-Connecting-IP\n"
        "    RequestHeader unset X-Forwarded-For\n"
        '    RequestHeader set X-Forwarded-Proto "https"\n'
        '    RequestHeader set X-Real-IP "%{REMOTE_ADDR}s"\n'
        "    RewriteEngine On\n"
        "    RewriteCond %{HTTP:Upgrade} =websocket [NC]\n"
        f"    RewriteRule ^/(.*)$ wss://{tunnel_ip}:{local_port}/$1 [P,L]\n"
        f"    ProxyPass / https://{tunnel_ip}:{local_port}/ flushpackets=on timeout=3600\n"
        f"    ProxyPassReverse / https://{tunnel_ip}:{local_port}/\n"
        f"    ErrorLog ${{APACHE_LOG_DIR}}/isrbox-qc-{client['slug']}-error.log\n"
        f"    CustomLog ${{APACHE_LOG_DIR}}/isrbox-qc-{client['slug']}-access.log combined\n"
        "</VirtualHost>\n"
    )
    os.makedirs(APACHE_SITES_DIR, exist_ok=True)
    open(vhost_path, "w", encoding="utf-8").write(vhost_txt)

    if shutil.which("a2enmod"):
        _run(["a2enmod", "ssl", "headers", "proxy", "proxy_http", "proxy_wstunnel", "rewrite"], timeout=15)
    if shutil.which("a2ensite"):
        _run(["a2ensite", _vhost_filename(client["slug"])], timeout=15)
    if shutil.which("apache2ctl"):
        chk = _run(["apache2ctl", "configtest"], timeout=15)
        if chk.returncode != 0:
            if orig_vhost is not None:
                open(vhost_path, "w", encoding="utf-8").write(orig_vhost)
            else:
                if shutil.which("a2dissite"):
                    _run(["a2dissite", _vhost_filename(client["slug"])], timeout=15)
                if os.path.exists(vhost_path):
                    os.remove(vhost_path)
            if ports_changed and orig_ports is not None:
                open(APACHE_PORTS_CONF, "w", encoding="utf-8").write(orig_ports)
            raise RuntimeError(f"Apache configtest failed for {fqdn}: {(chk.stderr or chk.stdout)[-350:]}")


def _remove_client_vhost(slug):
    fn = _vhost_filename(slug)
    vp = os.path.join(APACHE_SITES_DIR, fn)
    if shutil.which("a2dissite"):
        _run(["a2dissite", fn], timeout=15)
    if os.path.isfile(vp):
        try:
            os.remove(vp)
        except OSError:
            pass


def encode_activation_code(payload_dict):
    raw = json.dumps(payload_dict, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    b64 = base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")
    return f"ISRBOX-QC-{b64}"


def decode_activation_code(code_str):
    s = re.sub(r"\s+", "", (code_str or "").strip())
    if not s.startswith("ISRBOX-QC-"):
        raise ValueError("Invalid QuickConnect code (must start with ISRBOX-QC-).")
    b64 = s[len("ISRBOX-QC-"):]
    pad = "=" * ((4 - len(b64) % 4) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(b64 + pad).decode("utf-8"))
    except Exception:
        raise ValueError("Corrupted or invalid QuickConnect activation code.")
    if not isinstance(data, dict):
        raise ValueError("Invalid QuickConnect code format.")
    required = ("slug", "fqdn", "public_url", "hub_host", "hub_port", "hub_pub", "client_priv", "tunnel_ip")
    for k in required:
        if not data.get(k):
            raise ValueError(f"Incomplete QuickConnect code (missing {k}).")
    slug = str(data["slug"]).strip().lower()
    fqdn = str(data["fqdn"]).strip().lower()
    hub_host = str(data["hub_host"]).strip().lower()
    pub_url = str(data["public_url"]).strip()
    hub_pub = str(data["hub_pub"]).strip()
    client_priv = str(data["client_priv"]).strip()
    tunnel_ip = str(data["tunnel_ip"]).strip()
    if not _SLUG_RE.match(slug):
        raise ValueError("Invalid slug inside activation code.")
    if not _DOMAIN_RE.match(fqdn):
        raise ValueError("Invalid FQDN inside activation code.")
    if not _DOMAIN_RE.match(hub_host):
        raise ValueError("Invalid hub hostname inside activation code.")
    if not pub_url.startswith("https://") or any(ch in pub_url for ch in ("\r", "\n", " ", '"', "'", "<", ">")):
        raise ValueError("Invalid public URL inside activation code (HTTPS required).")
    if not _WG_KEY_RE.match(hub_pub) or not _WG_KEY_RE.match(client_priv):
        raise ValueError("Invalid WireGuard key format inside activation code.")
    try:
        hport = int(data["hub_port"])
        if not (1 <= hport <= 65535):
            raise ValueError()
    except Exception:
        raise ValueError("Invalid hub port inside activation code.")
    try:
        ip_obj = ipaddress.IPv4Address(tunnel_ip)
        octets = str(ip_obj).split(".")
        if octets[:3] != WG_SUBNET_PREFIX.split(".") or not (2 <= int(octets[3]) <= 254):
            raise ValueError()
    except Exception:
        raise ValueError("Invalid tunnel IP inside activation code.")
    data["slug"] = slug
    data["fqdn"] = fqdn
    data["hub_host"] = hub_host
    data["hub_port"] = hport
    data["hub_pub"] = hub_pub
    data["client_priv"] = client_priv
    data["tunnel_ip"] = str(ip_obj)
    data["public_url"] = pub_url
    return data


def hub_setup(base_domain, hub_host, https_port=443, wg_port=DEFAULT_WG_PORT, rate_limit_mbps=0):
    bdom = (base_domain or "").strip().lower().lstrip("*.")
    hhost = (hub_host or "").strip().lower()
    if not bdom or not _DOMAIN_RE.match(bdom) or "." not in bdom:
        raise ValueError("Invalid base domain (e.g. isrbox.com).")
    if not hhost or not _DOMAIN_RE.match(hhost):
        raise ValueError("Invalid public hub host (e.g. sr7.isrbox.com).")
    hport = int(https_port or 443)
    wport = int(wg_port or DEFAULT_WG_PORT)
    rl = max(0, min(10000, int(rate_limit_mbps or 0)))
    if not (1 <= hport <= 65535 and 1 <= wport <= 65535):
        raise ValueError("Invalid port number (1-65535).")

    hub = _read_json(HUB_STATE_FILE, {})
    if not hub.get("server_priv") or not hub.get("server_pub"):
        priv, pub = _wg_gen_keypair()
        hub["server_priv"] = priv
        hub["server_pub"] = pub

    hub["enabled"] = True
    hub["base_domain"] = bdom
    hub["hub_host"] = hhost
    hub["https_port"] = hport
    hub["wg_port"] = wport
    hub["rate_limit_mbps"] = rl
    hub.setdefault("clients", [])

    # Update FQDN/public URL & vhosts for existing clients if port/domain changed
    psuf = "" if hport == 443 else f":{hport}"
    for c in hub["clients"]:
        c["fqdn"] = f"{c['slug']}.{bdom}"
        c["public_url"] = f"https://{c['fqdn']}{psuf}"
        if c.get("enabled", True):
            _write_client_vhost(hub, c)

    _write_json(HUB_STATE_FILE, hub)
    _ensure_firewall_allow(port=wport, proto="udp", iface=WG_IFACE, comment="IsrBox QuickConnect Hub")
    _ensure_firewall_allow(port=hport, proto="tcp", comment="IsrBox QuickConnect HTTPS")
    _sync_hub_wg(hub)
    if hub["clients"]:
        _schedule_apache_reload()
    return get_hub_status()


def hub_add_client(slug, local_port=8088, note=""):
    hub = _read_json(HUB_STATE_FILE, {})
    if not hub.get("enabled") or not hub.get("server_pub"):
        raise RuntimeError("Please activate the QuickConnect Hub first.")

    s = (slug or "").strip().lower()
    if not s or not _SLUG_RE.match(s) or s in ("www", "mail", "ns1", "ns2", "ftp", "smtp", "imap"):
        raise ValueError("Invalid box name (use lowercase letters, digits and '-', e.g. maison1).")
    if any(c.get("slug") == s for c in (hub.get("clients") or [])):
        raise ValueError(f"A box named '{s}' already exists.")

    lport = int(local_port or 8088)
    if not (1 <= lport <= 65535):
        raise ValueError("Invalid LAN box HTTPS port.")

    used_octets = set()
    for c in hub.get("clients") or []:
        m = re.search(r"\.(\d+)$", str(c.get("tunnel_ip") or ""))
        if m:
            used_octets.add(int(m.group(1)))
    next_octet = next((i for i in range(2, 250) if i not in used_octets), None)
    if next_octet is None:
        raise RuntimeError("QuickConnect subnet full (max 248 boxes).")

    c_priv, c_pub = _wg_gen_keypair()
    tunnel_ip = f"{WG_SUBNET_PREFIX}.{next_octet}"
    bdom = hub["base_domain"]
    fqdn = f"{s}.{bdom}"
    hport = int(hub.get("https_port") or 443)
    psuf = "" if hport == 443 else f":{hport}"
    public_url = f"https://{fqdn}{psuf}"

    code = encode_activation_code({
        "v": 1,
        "slug": s,
        "fqdn": fqdn,
        "public_url": public_url,
        "hub_host": hub["hub_host"],
        "hub_port": int(hub.get("wg_port") or DEFAULT_WG_PORT),
        "hub_pub": hub["server_pub"],
        "client_priv": c_priv,
        "tunnel_ip": tunnel_ip,
        "local_port": lport,
    })

    client_rec = {
        "slug": s,
        "fqdn": fqdn,
        "public_url": public_url,
        "tunnel_ip": tunnel_ip,
        "local_port": lport,
        "client_pub": c_pub,
        "activation_code": code,
        "note": re.sub(r"[\r\n\x00]", "", (note or "").strip())[:100],
        "enabled": True,
        "created_at": int(time.time()),
    }

    _write_client_vhost(hub, client_rec)
    hub.setdefault("clients", []).append(client_rec)
    _write_json(HUB_STATE_FILE, hub)
    _sync_hub_wg(hub)
    _schedule_apache_reload()
    return {"ok": True, "client": client_rec, "hub": get_hub_status()}


def hub_toggle_client(slug, enable=True):
    hub = _read_json(HUB_STATE_FILE, {})
    s = (slug or "").strip().lower()
    target = next((c for c in (hub.get("clients") or []) if c.get("slug") == s), None)
    if not target:
        raise ValueError(f"Box '{s}' not found.")
    target["enabled"] = bool(enable)
    if target["enabled"]:
        _write_client_vhost(hub, target)
    else:
        _remove_client_vhost(s)
    _write_json(HUB_STATE_FILE, hub)
    _sync_hub_wg(hub)
    _schedule_apache_reload()
    return get_hub_status()


def hub_delete_client(slug):
    hub = _read_json(HUB_STATE_FILE, {})
    s = (slug or "").strip().lower()
    before = len(hub.get("clients") or [])
    hub["clients"] = [c for c in (hub.get("clients") or []) if c.get("slug") != s]
    if len(hub["clients"]) == before:
        raise ValueError(f"Box '{s}' not found.")
    _remove_client_vhost(s)
    _write_json(HUB_STATE_FILE, hub)
    _sync_hub_wg(hub)
    _schedule_apache_reload()
    return get_hub_status()


def hub_issue_client_ssl(slug, email):
    """Issue a free Let's Encrypt certificate for <slug>.<base_domain> and bind it to the box's vhost."""
    hub = _read_json(HUB_STATE_FILE, {})
    s = (slug or "").strip().lower()
    em = (email or "").strip()
    if not _EMAIL_RE.match(em):
        raise ValueError("Valid email address is required for Let's Encrypt.")
    target = next((c for c in (hub.get("clients") or []) if c.get("slug") == s), None)
    if not target:
        raise ValueError(f"Box '{s}' not found.")
    fqdn = target["fqdn"]

    if not shutil.which("certbot"):
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        _run(["apt-get", "-o", "DPkg::Lock::Timeout=120", "update", "-qq"], timeout=180)
        ri = subprocess.run(["apt-get", "-o", "DPkg::Lock::Timeout=120", "install", "-y", "-qq", "certbot"], env=env, capture_output=True, text=True, timeout=240)
        if ri.returncode != 0:
            raise RuntimeError(f"Certbot install failed: {(ri.stderr or ri.stdout)[-300:]}")

    # Check whether port 80 is currently bound (Apache default site -> webroot, free -> standalone)
    port80_busy = False
    try:
        ss_out = _run(["ss", "-tln"], timeout=8).stdout or ""
        port80_busy = bool(re.search(r":80\s", ss_out))
    except Exception:
        pass

    cmd = ["certbot", "certonly", "--non-interactive", "--agree-tos", "--keep-until-expiring", "--email", em, "-d", fqdn]
    if port80_busy:
        os.makedirs("/var/www/html", exist_ok=True)
        cmd += ["--webroot", "-w", "/var/www/html"]
    else:
        cmd += ["--standalone"]

    rc = _run(cmd, timeout=180)
    if rc.returncode != 0:
        raise RuntimeError(f"Let's Encrypt failed for {fqdn} (verify DNS A record & port 80): {(rc.stderr or rc.stdout)[-350:]}")

    _write_client_vhost(hub, target)
    _schedule_apache_reload()
    return get_hub_status()


def get_hub_status():
    hub = _read_json(HUB_STATE_FILE, {})
    wg_up = _wg_qc_is_active()
    stats = _wg_qc_stats() if wg_up else {}
    now = int(time.time())
    clients_out = []
    for c in hub.get("clients") or []:
        st = stats.get(c.get("client_pub"), {})
        hs = int(st.get("handshake") or 0)
        online = bool(hs and (now - hs) < 180)
        _, _, has_le = _find_best_cert_for_fqdn(c["fqdn"], hub.get("base_domain") or "")
        clients_out.append({
            "slug": c["slug"],
            "fqdn": c["fqdn"],
            "public_url": c["public_url"],
            "mobile_url": c["public_url"].rstrip("/") + "/m/",
            "tunnel_ip": c["tunnel_ip"],
            "local_port": int(c.get("local_port") or 8088),
            "enabled": bool(c.get("enabled", True)),
            "note": c.get("note") or "",
            "activation_code": c.get("activation_code") or "",
            "online": online,
            "handshake": hs,
            "rx_bytes": int(st.get("rx_bytes") or 0),
            "tx_bytes": int(st.get("tx_bytes") or 0),
            "has_letsencrypt": has_le,
            "qr_data_uri": _qr_data_uri(c["public_url"].rstrip("/") + "/m/"),
        })

    return {
        "enabled": bool(hub.get("enabled")),
        "active": bool(hub.get("enabled") and wg_up),
        "base_domain": hub.get("base_domain") or "",
        "hub_host": hub.get("hub_host") or "",
        "https_port": int(hub.get("https_port") or 443),
        "wg_port": int(hub.get("wg_port") or DEFAULT_WG_PORT),
        "rate_limit_mbps": int(hub.get("rate_limit_mbps") or 0),
        "clients": clients_out,
        "online_count": sum(1 for x in clients_out if x["online"]),
    }


# =============================================================================
# PART B — CLIENT MODE (HOME LAN BOX — 1 PASTE, 0 OPEN PORTS)
# =============================================================================

def client_activate(activation_code):
    hub = _read_json(HUB_STATE_FILE, {})
    if hub.get("enabled"):
        raise RuntimeError("This server is currently running as a QuickConnect Hub; cannot also run as a client on wg-qc.")

    data = decode_activation_code(activation_code)
    os.makedirs("/etc/wireguard", mode=0o700, exist_ok=True)
    wg_txt = "\n".join([
        "# Managed by IsrBox QuickConnect Client",
        "[Interface]",
        f"Address = {data['tunnel_ip']}/24",
        f"PrivateKey = {data['client_priv']}",
        "",
        "[Peer]",
        f"PublicKey = {data['hub_pub']}",
        f"Endpoint = {data['hub_host']}:{int(data['hub_port'])}",
        f"AllowedIPs = {WG_SUBNET_PREFIX}.1/32",
        "PersistentKeepalive = 25",
        "",
    ])
    fd = os.open(WG_CONF_PATH, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(wg_txt)

    _ensure_firewall_allow(iface=WG_IFACE, comment="IsrBox QuickConnect Tunnel")

    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        _run(["systemctl", "enable", f"wg-quick@{WG_IFACE}"], timeout=15)
        r_up = _run(["systemctl", "restart", f"wg-quick@{WG_IFACE}"], timeout=25)
        if r_up.returncode != 0:
            raise RuntimeError(f"Failed to start QuickConnect tunnel: {(r_up.stderr or r_up.stdout)[-300:]}")

    client_state = {
        "enabled": True,
        "slug": data["slug"],
        "fqdn": data["fqdn"],
        "public_url": data["public_url"],
        "mobile_url": data["public_url"].rstrip("/") + "/m/",
        "hub_host": data["hub_host"],
        "hub_port": int(data["hub_port"]),
        "hub_pub": data["hub_pub"],
        "tunnel_ip": data["tunnel_ip"],
        "local_port": int(data.get("local_port") or _detect_local_web_port()),
    }
    _write_json(CLIENT_STATE_FILE, client_state)
    return get_client_status()


def client_deactivate():
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        _run(["systemctl", "disable", "--now", f"wg-quick@{WG_IFACE}"], timeout=20)
    if os.path.isfile(WG_CONF_PATH) and not _read_json(HUB_STATE_FILE, {}).get("enabled"):
        try:
            os.remove(WG_CONF_PATH)
        except OSError:
            pass
    _write_json(CLIENT_STATE_FILE, {"enabled": False})
    return get_client_status()


def get_client_status():
    cl = _read_json(CLIENT_STATE_FILE, {})
    wg_up = _wg_qc_is_active()
    stats = _wg_qc_stats() if (wg_up and cl.get("enabled")) else {}
    st = stats.get(cl.get("hub_pub"), {})
    hs = int(st.get("handshake") or 0)
    online = bool(cl.get("enabled") and wg_up and hs and (int(time.time()) - hs) < 180)
    mob_url = cl.get("mobile_url") or (cl.get("public_url", "").rstrip("/") + "/m/" if cl.get("public_url") else "")
    return {
        "enabled": bool(cl.get("enabled")),
        "tunnel_up": bool(cl.get("enabled") and wg_up),
        "online": online,
        "slug": cl.get("slug") or "",
        "fqdn": cl.get("fqdn") or "",
        "public_url": cl.get("public_url") or "",
        "mobile_url": mob_url,
        "hub_host": cl.get("hub_host") or "",
        "tunnel_ip": cl.get("tunnel_ip") or "",
        "local_port": int(cl.get("local_port") or _detect_local_web_port()),
        "handshake": hs,
        "rx_bytes": int(st.get("rx_bytes") or 0),
        "tx_bytes": int(st.get("tx_bytes") or 0),
        "qr_data_uri": _qr_data_uri(mob_url) if cl.get("enabled") else "",
    }


def get_quickconnect_overview():
    return {
        "hub": get_hub_status(),
        "client": get_client_status(),
    }
