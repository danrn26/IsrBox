#!/usr/bin/env python3
"""
IsrBox Connect Manager — P2P NAT Traversal (Tailscale Client + Self-Hosted Headscale Coordination Server)
Allows home LAN IsrBox servers behind dynamic IPs / CGNAT (0 open ports) to establish direct P2P
encrypted WireGuard connections with mobile phones via a self-hosted Headscale coordinator (e.g. sr7.isrbox.com).
"""
import json
import os
import re
import shutil
import subprocess
import tempfile
import urllib.request

STATE_DIR = "/var/lib/isrbox-connect"
CLIENT_STATE_FILE = os.path.join(STATE_DIR, "client.json")
SERVER_STATE_FILE = os.path.join(STATE_DIR, "server.json")

HEADSCALE_CONFIG = "/etc/headscale/config.yaml"
HEADSCALE_DATA_DIR = "/var/lib/headscale"
HEADSCALE_LISTEN_PORT = 8085
HEADSCALE_METRICS_PORT = 9095
HEADSCALE_GRPC_PORT = 50443
APACHE_MAIN_SITE = "/etc/apache2/sites-available/samba-manager.conf"
APACHE_HS_SITE = "/etc/apache2/sites-available/isrbox-headscale.conf"
APACHE_PORTS_CONF = "/etc/apache2/ports.conf"

_HOST_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$")
_USER_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{0,31}$")
_URL_RE = re.compile(r"^https?://[a-zA-Z0-9._-]+(:\d{1,5})?(/[^\s]*)?$")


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
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
    os.chmod(tmp, 0o600)
    os.replace(tmp, path)


def _run(cmd, timeout=60, env=None):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)


def _is_service_active(unit):
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        return False
    try:
        return _run(["systemctl", "is-active", unit], timeout=8).stdout.strip() == "active"
    except Exception:
        return False


def _detect_web_port():
    try:
        if os.path.isfile(APACHE_MAIN_SITE):
            txt = open(APACHE_MAIN_SITE, "r", encoding="utf-8", errors="ignore").read()
            m = re.search(r"<VirtualHost\s+\*:(\d+)>", txt)
            if m:
                return int(m.group(1))
    except Exception:
        pass
    return 8088


def _detect_ssl_cert_paths():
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


def _apt_env():
    return dict(os.environ, DEBIAN_FRONTEND="noninteractive")


def _apt_update_safe():
    env = _apt_env()
    r = _run(["apt-get", "-o", "DPkg::Lock::Timeout=120", "update", "-qq"], timeout=180, env=env)
    if r.returncode != 0 and "not valid yet" in ((r.stderr or "") + (r.stdout or "")).lower():
        try:
            hdr = _run(["curl", "-sI", "--max-time", "10", "http://security.ubuntu.com"], timeout=15)
            m = re.search(r"^Date:\s*(.+)$", hdr.stdout or "", re.I | re.M)
            if m:
                _run(["date", "-s", m.group(1).strip()], timeout=10)
                r = _run(["apt-get", "-o", "DPkg::Lock::Timeout=120", "update", "-qq"], timeout=180, env=env)
        except Exception:
            pass
    return r


def _ensure_firewall_allow_tailscale():
    try:
        if shutil.which("iptables"):
            chk = _run(["iptables", "-C", "INPUT", "-i", "tailscale0", "-j", "ACCEPT"], timeout=8)
            if chk.returncode != 0:
                _run(["iptables", "-I", "INPUT", "2", "-i", "tailscale0", "-m", "comment", "--comment", "IsrBox Connect P2P", "-j", "ACCEPT"], timeout=8)
                os.makedirs("/etc/iptables", exist_ok=True)
                r_s = _run(["iptables-save"], timeout=10)
                if r_s.returncode == 0 and r_s.stdout:
                    open("/etc/iptables/rules.v4", "w", encoding="utf-8").write(r_s.stdout)
        if shutil.which("ufw"):
            st = _run(["ufw", "status"], timeout=8)
            if "Status: active" in (st.stdout or ""):
                _run(["ufw", "allow", "in", "on", "tailscale0"], timeout=8)
    except Exception:
        pass


def _ensure_firewall_allow_tcp_port(port, comment="IsrBox Connect Headscale"):
    p = str(int(port))
    try:
        if shutil.which("iptables"):
            chk = _run(["iptables", "-C", "INPUT", "-p", "tcp", "--dport", p, "-j", "ACCEPT"], timeout=8)
            if chk.returncode != 0:
                _run(["iptables", "-I", "INPUT", "3", "-p", "tcp", "--dport", p, "-m", "comment", "--comment", comment, "-j", "ACCEPT"], timeout=8)
                os.makedirs("/etc/iptables", exist_ok=True)
                r_s = _run(["iptables-save"], timeout=10)
                if r_s.returncode == 0 and r_s.stdout:
                    open("/etc/iptables/rules.v4", "w", encoding="utf-8").write(r_s.stdout)
        if shutil.which("ufw"):
            st = _run(["ufw", "status"], timeout=8)
            if "Status: active" in (st.stdout or ""):
                _run(["ufw", "allow", f"{p}/tcp"], timeout=8)
    except Exception:
        pass


# =============================================================================
# PART A — LAN CLIENT (TAILSCALE AGENT FOR P2P DIRECT CONNECTIONS)
# =============================================================================

def client_install():
    """Install official Tailscale APT repository and package (Ubuntu / Debian)."""
    if shutil.which("tailscale"):
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            _run(["systemctl", "enable", "--now", "tailscaled"], timeout=25)
        return {"ok": True, "already_installed": True}

    os_id, codename = "ubuntu", "noble"
    try:
        for line in open("/etc/os-release", "r", encoding="utf-8"):
            if line.startswith("ID="):
                os_id = line.split("=", 1)[1].strip().strip('"').lower()
            elif line.startswith("VERSION_CODENAME="):
                codename = line.split("=", 1)[1].strip().strip('"').lower()
    except Exception:
        pass
    if os_id not in ("ubuntu", "debian"):
        os_id = "ubuntu"

    os.makedirs("/usr/share/keyrings", mode=0o755, exist_ok=True)
    key_url = f"https://pkgs.tailscale.com/stable/{os_id}/{codename}.noarmor.gpg"
    list_url = f"https://pkgs.tailscale.com/stable/{os_id}/{codename}.tailscale-keyring.list"
    key_dst = "/usr/share/keyrings/tailscale-archive-keyring.gpg"
    list_dst = "/etc/apt/sources.list.d/tailscale.list"

    try:
        req = urllib.request.Request(key_url, headers={"User-Agent": "IsrBox-Connect/1.0"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            open(key_dst, "wb").write(resp.read())
        os.chmod(key_dst, 0o644)

        req2 = urllib.request.Request(list_url, headers={"User-Agent": "IsrBox-Connect/1.0"})
        with urllib.request.urlopen(req2, timeout=20) as resp2:
            open(list_dst, "wb").write(resp2.read())
        os.chmod(list_dst, 0o644)
    except Exception:
        # Fallback for bleeding-edge Ubuntu codenames (e.g., resolute -> noble)
        fallback_code = "noble" if os_id == "ubuntu" else "bookworm"
        req = urllib.request.Request(
            f"https://pkgs.tailscale.com/stable/{os_id}/{fallback_code}.noarmor.gpg",
            headers={"User-Agent": "IsrBox-Connect/1.0"},
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            open(key_dst, "wb").write(resp.read())
        os.chmod(key_dst, 0o644)
        req2 = urllib.request.Request(
            f"https://pkgs.tailscale.com/stable/{os_id}/{fallback_code}.tailscale-keyring.list",
            headers={"User-Agent": "IsrBox-Connect/1.0"},
        )
        with urllib.request.urlopen(req2, timeout=20) as resp2:
            open(list_dst, "wb").write(resp2.read())
        os.chmod(list_dst, 0o644)

    r_upd = _apt_update_safe()
    if r_upd.returncode != 0:
        raise RuntimeError(f"apt-get update failed: {(r_upd.stderr or r_upd.stdout)[-350:]}")

    r_ins = _run(
        ["apt-get", "-o", "DPkg::Lock::Timeout=180", "install", "-y", "-qq", "tailscale"],
        timeout=300,
        env=_apt_env(),
    )
    if r_ins.returncode != 0:
        raise RuntimeError(f"Tailscale install failed: {(r_ins.stderr or r_ins.stdout)[-350:]}")

    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        _run(["systemctl", "enable", "--now", "tailscaled"], timeout=25)
    _ensure_firewall_allow_tailscale()
    return {"ok": True, "installed": True}


def get_client_status():
    saved = _read_json(CLIENT_STATE_FILE, {"login_server": "", "auth_url": ""})
    installed = bool(shutil.which("tailscale"))
    service_active = _is_service_active("tailscaled")
    web_port = _detect_web_port()
    out = {
        "installed": installed,
        "service_active": service_active,
        "connected": False,
        "backend_state": "NotInstalled" if not installed else "Stopped",
        "login_server": saved.get("login_server") or "",
        "auth_url": saved.get("auth_url") or "",
        "self_ip": "",
        "self_dns": "",
        "hostname": "",
        "web_port": web_port,
        "mobile_url": "",
        "peers": [],
        "direct_count": 0,
        "relay_count": 0,
    }
    if not installed or not service_active:
        return out

    try:
        r = _run(["tailscale", "status", "--json"], timeout=10)
        if r.returncode != 0 or not r.stdout.strip():
            return out
        st = json.loads(r.stdout)
        bstate = str(st.get("BackendState") or "Unknown")
        out["backend_state"] = bstate
        out["connected"] = (bstate == "Running")
        if st.get("AuthURL"):
            out["auth_url"] = str(st["AuthURL"])
        elif out["connected"]:
            out["auth_url"] = ""

        self_node = st.get("Self") or {}
        ts_ips = self_node.get("TailscaleIPs") or []
        ipv4 = next((ip for ip in ts_ips if "." in str(ip)), ts_ips[0] if ts_ips else "")
        out["self_ip"] = str(ipv4)
        out["self_dns"] = str(self_node.get("DNSName") or "").rstrip(".")
        out["hostname"] = str(self_node.get("HostName") or "")
        if out["self_ip"]:
            psuf = "" if web_port == 443 else f":{web_port}"
            out["mobile_url"] = f"https://{out['self_ip']}{psuf}/m/"

        peers = []
        direct_c, relay_c = 0, 0
        for _pk, p in (st.get("Peer") or {}).items():
            p_ips = p.get("TailscaleIPs") or []
            p_ip4 = next((ip for ip in p_ips if "." in str(ip)), p_ips[0] if p_ips else "")
            cur_addr = str(p.get("CurAddr") or "")
            relay = str(p.get("Relay") or "")
            online = bool(p.get("Online"))
            is_direct = bool(cur_addr)
            if online:
                if is_direct:
                    direct_c += 1
                else:
                    relay_c += 1
            peers.append({
                "hostname": str(p.get("HostName") or ""),
                "dns": str(p.get("DNSName") or "").rstrip("."),
                "ip": str(p_ip4),
                "os": str(p.get("OS") or ""),
                "online": online,
                "direct": is_direct,
                "cur_addr": cur_addr,
                "relay": relay,
                "rx_bytes": int(p.get("RxBytes") or 0),
                "tx_bytes": int(p.get("TxBytes") or 0),
            })
        peers.sort(key=lambda x: (not x["online"], x["hostname"].lower()))
        out["peers"] = peers
        out["direct_count"] = direct_c
        out["relay_count"] = relay_c
    except Exception:
        pass
    return out


def client_connect(login_server="", auth_key="", hostname=""):
    srv = (login_server or "").strip().rstrip("/")
    if srv and not _URL_RE.match(srv):
        raise ValueError("Invalid coordination server URL (expected https://host:port).")
    akey = (auth_key or "").strip()
    hname = re.sub(r"[^a-zA-Z0-9-]", "-", (hostname or "").strip()).strip("-")[:48]

    if not shutil.which("tailscale"):
        client_install()
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        _run(["systemctl", "enable", "--now", "tailscaled"], timeout=20)
    _ensure_firewall_allow_tailscale()

    cmd = ["tailscale", "up", "--accept-dns=false", "--reset"]
    if srv:
        cmd.append(f"--login-server={srv}")
    if akey:
        cmd.append(f"--authkey={akey}")
    if hname:
        cmd.append(f"--hostname={hname}")

    auth_url = ""
    if akey:
        r = _run(cmd, timeout=45)
        if r.returncode != 0:
            raise RuntimeError(f"tailscale up failed: {(r.stderr or r.stdout)[-400:]}")
    else:
        # Interactive login: run briefly to obtain AuthURL without blocking forever
        try:
            r = _run(cmd + ["--timeout=12s"], timeout=18)
            combined = (r.stdout or "") + "\n" + (r.stderr or "")
        except subprocess.TimeoutExpired as te:
            combined = (te.stdout or "") + "\n" + (te.stderr or "")
        m = re.search(r"(https?://\S+)", combined)
        if m:
            auth_url = m.group(1).strip()

    _write_json(CLIENT_STATE_FILE, {"login_server": srv, "auth_url": auth_url})
    st = get_client_status()
    if auth_url and not st.get("auth_url"):
        st["auth_url"] = auth_url
    return st


def client_disconnect(logout=False):
    if not shutil.which("tailscale"):
        return get_client_status()
    if logout:
        _run(["tailscale", "logout"], timeout=20)
        _write_json(CLIENT_STATE_FILE, {"login_server": "", "auth_url": ""})
    else:
        _run(["tailscale", "down"], timeout=20)
    return get_client_status()


# =============================================================================
# PART B — SELF-HOSTED COORDINATION SERVER (HEADSCALE ON PUBLIC VPS)
# =============================================================================

def _headscale_cmd(args, timeout=20):
    if not shutil.which("headscale"):
        raise RuntimeError("Headscale is not installed.")
    return _run(["headscale"] + list(args), timeout=timeout)


def _headscale_json(args, timeout=20):
    r = _headscale_cmd(list(args) + ["-o", "json"], timeout=timeout)
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "headscale command failed").strip()[-350:])
    txt = (r.stdout or "").strip()
    if not txt or txt == "null":
        return []
    return json.loads(txt)


def _download_and_install_headscale():
    if shutil.which("headscale"):
        return _run(["headscale", "version"], timeout=10).stdout.strip()

    arch = _run(["dpkg", "--print-architecture"], timeout=8).stdout.strip() or "amd64"
    if arch not in ("amd64", "arm64", "armhf"):
        arch = "amd64"

    api_req = urllib.request.Request(
        "https://api.github.com/repos/juanfont/headscale/releases/latest",
        headers={"User-Agent": "IsrBox-Connect/1.0", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.urlopen(api_req, timeout=20) as resp:
        rel = json.loads(resp.read().decode("utf-8", errors="ignore"))

    deb_url = ""
    for a in rel.get("assets") or []:
        nm = str(a.get("name") or "")
        if nm.endswith(f"_linux_{arch}.deb"):
            deb_url = str(a.get("browser_download_url") or "")
            break
    if not deb_url:
        raise RuntimeError(f"Could not find Headscale .deb package for architecture '{arch}'.")

    fd, deb_path = tempfile.mkstemp(prefix="headscale_", suffix=".deb")
    os.close(fd)
    try:
        dl_req = urllib.request.Request(deb_url, headers={"User-Agent": "IsrBox-Connect/1.0"})
        with urllib.request.urlopen(dl_req, timeout=120) as resp, open(deb_path, "wb") as out:
            shutil.copyfileobj(resp, out)
        r_ins = _run(
            ["apt-get", "-o", "DPkg::Lock::Timeout=180", "install", "-y", "-qq", deb_path],
            timeout=240,
            env=_apt_env(),
        )
        if r_ins.returncode != 0:
            raise RuntimeError(f"Headscale package install failed: {(r_ins.stderr or r_ins.stdout)[-400:]}")
    finally:
        if os.path.exists(deb_path):
            os.remove(deb_path)

    return _run(["headscale", "version"], timeout=10).stdout.strip()


def _minimal_headscale_config(server_url, base_domain="isrbox.internal"):
    """Clean, minimal Headscale YAML config compatible with Headscale 0.25–0.29+."""
    return (
        f'server_url: "{server_url}"\n'
        f'listen_addr: "127.0.0.1:{HEADSCALE_LISTEN_PORT}"\n'
        f'metrics_listen_addr: "127.0.0.1:{HEADSCALE_METRICS_PORT}"\n'
        f'grpc_listen_addr: "127.0.0.1:{HEADSCALE_GRPC_PORT}"\n'
        'grpc_allow_insecure: false\n'
        'noise:\n'
        '  private_key_path: /var/lib/headscale/noise_private.key\n'
        'prefixes:\n'
        '  v4: 100.64.0.0/10\n'
        '  v6: fd7a:115c:a1e0::/48\n'
        '  allocation: sequential\n'
        'derp:\n'
        '  server:\n'
        '    enabled: false\n'
        '  urls:\n'
        '    - https://controlplane.tailscale.com/derpmap/default\n'
        '  auto_update_enabled: true\n'
        '  update_frequency: 24h\n'
        'disable_check_updates: true\n'
        'ephemeral_node_inactivity_timeout: 30m\n'
        'database:\n'
        '  type: sqlite\n'
        '  sqlite:\n'
        '    path: /var/lib/headscale/db.sqlite\n'
        '    write_ahead_log: true\n'
        'unix_socket: /var/run/headscale/headscale.sock\n'
        'unix_socket_permission: "0770"\n'
        'log:\n'
        '  level: warn\n'
        'dns:\n'
        '  magic_dns: true\n'
        f'  base_domain: "{base_domain}"\n'
        '  override_local_dns: false\n'
    )


def _render_headscale_config(server_url, base_domain="isrbox.internal"):
    """Build a version-compatible Headscale config.yaml starting from pristine installed defaults."""
    base_txt = ""
    # 1) Headscale 0.30+: `headscale generate config --no-docs`
    if shutil.which("headscale"):
        r_gen = _run(["headscale", "generate", "config", "--no-docs"], timeout=15)
        if r_gen.returncode == 0 and "server_url:" in (r_gen.stdout or ""):
            base_txt = r_gen.stdout
    # 2) Pristine example shipped by official Headscale .deb (never re-read a possibly broken config.yaml)
    if not base_txt:
        for tpl_path in ("/usr/share/doc/headscale/examples/config-example.yaml", "/etc/headscale/config.yaml.dpkg-dist"):
            if os.path.isfile(tpl_path):
                base_txt = open(tpl_path, "r", encoding="utf-8", errors="ignore").read()
                break

    if base_txt:
        # Patch ONLY uncommented column-0 keys (never touch comments or nested indented keys!)
        def _sub_top_key(txt, key, val):
            pat = re.compile(rf"^{re.escape(key)}:.*$", re.M)
            if pat.search(txt):
                return pat.sub(f"{key}: {val}", txt, count=1)
            return txt

        cfg = base_txt
        cfg = _sub_top_key(cfg, "server_url", f'"{server_url}"')
        cfg = _sub_top_key(cfg, "listen_addr", f'"127.0.0.1:{HEADSCALE_LISTEN_PORT}"')
        cfg = _sub_top_key(cfg, "metrics_listen_addr", f'"127.0.0.1:{HEADSCALE_METRICS_PORT}"')
        cfg = _sub_top_key(cfg, "grpc_listen_addr", f'"127.0.0.1:{HEADSCALE_GRPC_PORT}"')
        cfg = _sub_top_key(cfg, "tls_letsencrypt_hostname", '""')
        cfg = _sub_top_key(cfg, "tls_cert_path", '""')
        cfg = _sub_top_key(cfg, "tls_key_path", '""')
        # Patch only uncommented 2-space-indented keys under dns:
        cfg = re.sub(r"^  base_domain:.*$", f'  base_domain: "{base_domain}"', cfg, count=1, flags=re.M)
        cfg = re.sub(r"^  magic_dns:.*$", "  magic_dns: true", cfg, count=1, flags=re.M)
        return cfg

    return _minimal_headscale_config(server_url, base_domain)


def _validate_headscale_config():
    """Validate /etc/headscale/config.yaml using configtest (0.25–0.29) or check config (0.30+)."""
    for args in (["headscale", "configtest"], ["headscale", "check", "config"]):
        r = _run(args, timeout=15)
        if r.returncode == 0:
            return True, ""
        combined = ((r.stderr or "") + "\n" + (r.stdout or "")).strip()
        if "unknown command" in combined.lower():
            continue
        return False, combined[-400:]
    # If neither validation subcommand exists, let systemd startup validate
    return True, ""


def _configure_apache_headscale_vhost(public_host, public_port):
    port = int(public_port)
    cert_path, key_path = _detect_ssl_cert_paths()
    # If dedicated Let's Encrypt cert exists for public_host, prefer it!
    le_cert = f"/etc/letsencrypt/live/{public_host}/fullchain.pem"
    le_key = f"/etc/letsencrypt/live/{public_host}/privkey.pem"
    if os.path.isfile(le_cert) and os.path.isfile(le_key):
        cert_path, key_path = le_cert, le_key

    # Ensure Listen <port> in ports.conf when port != 443
    orig_ports = open(APACHE_PORTS_CONF, "r", encoding="utf-8", errors="ignore").read() if os.path.isfile(APACHE_PORTS_CONF) else None
    ports_changed = False
    if orig_ports is not None and port != 443:
        if not re.search(rf"^\s*Listen\s+{port}(?:\s|$)", orig_ports, re.M):
            new_ports = orig_ports + ("" if orig_ports.endswith("\n") else "\n") + f"Listen {port}\n"
            open(APACHE_PORTS_CONF, "w", encoding="utf-8").write(new_ports)
            ports_changed = True

    vhost = (
        "# Managed by IsrBox Connect (Headscale Coordination Server)\n"
        f"<VirtualHost *:{port}>\n"
        f"    ServerName {public_host}\n"
        "    SSLEngine On\n"
        f"    SSLCertificateFile {cert_path}\n"
        f"    SSLCertificateKeyFile {key_path}\n"
        '    RequestHeader set True-Client-IP "%{REMOTE_ADDR}s"\n'
        '    RequestHeader set X-Real-IP "%{REMOTE_ADDR}s"\n'
        "    ProxyPreserveHost On\n"
        "    ProxyTimeout 3600\n"
        f"    ProxyPass / http://127.0.0.1:{HEADSCALE_LISTEN_PORT}/ upgrade=any\n"
        f"    ProxyPassReverse / http://127.0.0.1:{HEADSCALE_LISTEN_PORT}/\n"
        "    ErrorLog ${APACHE_LOG_DIR}/isrbox-headscale-error.log\n"
        "    CustomLog ${APACHE_LOG_DIR}/isrbox-headscale-access.log combined\n"
        "</VirtualHost>\n"
    )
    orig_vhost = open(APACHE_HS_SITE, "r", encoding="utf-8", errors="ignore").read() if os.path.isfile(APACHE_HS_SITE) else None
    open(APACHE_HS_SITE, "w", encoding="utf-8").write(vhost)

    if shutil.which("a2enmod"):
        _run(["a2enmod", "ssl", "headers", "proxy", "proxy_http", "proxy_wstunnel"], timeout=15)
    if shutil.which("a2ensite"):
        _run(["a2ensite", "isrbox-headscale.conf"], timeout=15)
    if shutil.which("apache2ctl"):
        chk = _run(["apache2ctl", "configtest"], timeout=15)
        if chk.returncode != 0:
            # Rollback cleanly
            if orig_vhost is not None:
                open(APACHE_HS_SITE, "w", encoding="utf-8").write(orig_vhost)
            else:
                if shutil.which("a2dissite"):
                    _run(["a2dissite", "isrbox-headscale.conf"], timeout=15)
                if os.path.exists(APACHE_HS_SITE):
                    os.remove(APACHE_HS_SITE)
            if ports_changed and orig_ports is not None:
                open(APACHE_PORTS_CONF, "w", encoding="utf-8").write(orig_ports)
            raise RuntimeError(f"Apache configtest failed for Headscale vhost: {(chk.stderr or chk.stdout)[-400:]}")

    # Schedule clean detached Apache reload/restart
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.Popen(
            ["/bin/sh", "-c", "sleep 1 && (systemctl reload apache2 >/dev/null 2>&1 || systemctl restart apache2 >/dev/null 2>&1)"],
            stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            start_new_session=True, close_fds=True,
        )


def server_install_and_setup(public_host, public_port=8443, base_domain="isrbox.internal"):
    host = (public_host or "").strip().lower()
    if not host or not _HOST_RE.match(host) or ".." in host:
        raise ValueError("Invalid public hostname or domain (e.g. sr7.isrbox.com).")
    port = int(public_port or 8443)
    if port < 1 or port > 65535:
        raise ValueError("Invalid HTTPS port (1-65535).")
    if port == _detect_web_port() and host == _get_main_server_name():
        raise ValueError(f"Port {port} is already used by IsrBox Web on {host}. Choose another port (e.g. 8443) or a dedicated subdomain (e.g. connect.isrbox.com).")

    bdom = re.sub(r"[^a-z0-9.-]", "", (base_domain or "isrbox.internal").strip().lower()) or "isrbox.internal"
    ver = _download_and_install_headscale()

    port_suffix = "" if port == 443 else f":{port}"
    server_url = f"https://{host}{port_suffix}"

    os.makedirs(os.path.dirname(HEADSCALE_CONFIG), exist_ok=True)
    os.makedirs(HEADSCALE_DATA_DIR, exist_ok=True)
    os.makedirs("/var/run/headscale", exist_ok=True)

    cfg_txt = _render_headscale_config(server_url, bdom)
    open(HEADSCALE_CONFIG, "w", encoding="utf-8").write(cfg_txt)
    os.chmod(HEADSCALE_CONFIG, 0o640)
    _run(["chown", "-R", "headscale:headscale", HEADSCALE_DATA_DIR, "/var/run/headscale"], timeout=10)
    _run(["chown", "root:headscale", HEADSCALE_CONFIG], timeout=10)

    # Validate config; if patched template fails for any reason, retry cleanly with minimal config
    ok_cfg, err_cfg = _validate_headscale_config()
    if not ok_cfg:
        open(HEADSCALE_CONFIG, "w", encoding="utf-8").write(_minimal_headscale_config(server_url, bdom))
        os.chmod(HEADSCALE_CONFIG, 0o640)
        _run(["chown", "root:headscale", HEADSCALE_CONFIG], timeout=10)
        ok_cfg, err_cfg = _validate_headscale_config()
        if not ok_cfg:
            raise RuntimeError(f"Headscale config invalid: {err_cfg}")

    _configure_apache_headscale_vhost(host, port)
    _ensure_firewall_allow_tcp_port(port, "IsrBox Connect Headscale")

    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        _run(["systemctl", "enable", "headscale"], timeout=15)
        r_st = _run(["systemctl", "restart", "headscale"], timeout=25)
        if r_st.returncode != 0:
            raise RuntimeError(f"Headscale service failed to start: {(r_st.stderr or r_st.stdout)[-350:]}")

    _write_json(SERVER_STATE_FILE, {
        "enabled": True,
        "public_host": host,
        "public_port": port,
        "server_url": server_url,
        "base_domain": bdom,
        "version": ver,
    })

    # Ensure at least one default namespace/user exists so admin can generate keys right away
    try:
        users = _headscale_json(["users", "list"])
        if not users:
            _headscale_cmd(["users", "create", "default"])
    except Exception:
        pass

    return get_server_status()


def _get_main_server_name():
    try:
        if os.path.isfile(APACHE_MAIN_SITE):
            txt = open(APACHE_MAIN_SITE, "r", encoding="utf-8", errors="ignore").read()
            m = re.search(r"^\s*ServerName\s+(\S+)", txt, re.M)
            if m:
                return m.group(1).strip().lower()
    except Exception:
        pass
    return ""


def server_toggle(enable=True):
    if not shutil.which("headscale"):
        raise RuntimeError("Headscale is not installed.")
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        if enable:
            _run(["systemctl", "enable", "--now", "headscale"], timeout=20)
        else:
            _run(["systemctl", "disable", "--now", "headscale"], timeout=20)
    saved = _read_json(SERVER_STATE_FILE, {})
    saved["enabled"] = bool(enable)
    _write_json(SERVER_STATE_FILE, saved)
    return get_server_status()


def _resolve_headscale_user(user_ref):
    users = _headscale_json(["users", "list"])
    ref = str(user_ref or "").strip()
    for u in users:
        if str(u.get("id")) == ref or str(u.get("name") or "").lower() == ref.lower():
            return u
    raise ValueError(f"Headscale user/group not found: {ref}")


def server_create_user(name):
    nm = (name or "").strip().lower()
    if not _USER_RE.match(nm):
        raise ValueError("Invalid client group name (lowercase letters, digits, '.', '_' or '-').")
    r = _headscale_cmd(["users", "create", nm])
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "Failed to create Headscale user").strip()[-300:])
    return get_server_status()


def server_create_preauth_key(user_ref, reusable=True, expiration="24h"):
    u = _resolve_headscale_user(user_ref)
    exp = (expiration or "24h").strip().lower()
    if not re.match(r"^\d+[mhd]$", exp):
        exp = "24h"
    uid = str(u.get("id"))
    uname = str(u.get("name"))
    base_args = ["preauthkeys", "create", "--expiration", exp]
    if reusable:
        base_args.append("--reusable")
    # Headscale v0.26+ uses numeric --user <ID>; older versions accept username
    try:
        res = _headscale_json(base_args + ["--user", uid])
    except Exception:
        res = _headscale_json(base_args + ["--user", uname])

    key_val = ""
    if isinstance(res, dict):
        key_val = str(res.get("key") or "")
    saved = _read_json(SERVER_STATE_FILE, {})
    return {
        "ok": True,
        "key": key_val,
        "user": uname,
        "expiration": exp,
        "reusable": bool(reusable),
        "server_url": saved.get("server_url") or "",
    }


def server_register_node(user_ref, node_key):
    u = _resolve_headscale_user(user_ref)
    k = re.sub(r"\s+", "", (node_key or "").strip())
    if not k or len(k) < 10 or len(k) > 256:
        raise ValueError("Invalid device registration key (expected mkey:... or nodekey:...).")
    r = _headscale_cmd(["nodes", "register", "--user", str(u.get("name")), "--key", k])
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "Failed to register node").strip()[-350:])
    return get_server_status()


def server_delete_node(node_id):
    nid = str(int(node_id))
    r = _headscale_cmd(["nodes", "delete", "--identifier", nid, "--force"])
    if r.returncode != 0:
        raise RuntimeError((r.stderr or r.stdout or "Failed to delete node").strip()[-350:])
    return get_server_status()


def get_server_status():
    saved = _read_json(SERVER_STATE_FILE, {})
    installed = bool(shutil.which("headscale"))
    active = _is_service_active("headscale")
    proxy_ok = os.path.isfile(APACHE_HS_SITE)
    out = {
        "installed": installed,
        "active": active,
        "proxy_configured": proxy_ok,
        "public_host": saved.get("public_host") or _get_main_server_name() or "",
        "public_port": int(saved.get("public_port") or 8443),
        "server_url": saved.get("server_url") or "",
        "base_domain": saved.get("base_domain") or "isrbox.internal",
        "version": saved.get("version") or "",
        "users": [],
        "nodes": [],
    }
    if not installed or not active:
        return out

    try:
        raw_users = _headscale_json(["users", "list"], timeout=10)
        out["users"] = [
            {"id": u.get("id"), "name": str(u.get("name") or "")}
            for u in (raw_users if isinstance(raw_users, list) else [])
        ]
    except Exception:
        pass

    try:
        raw_nodes = _headscale_json(["nodes", "list"], timeout=10)
        nodes = []
        for n in (raw_nodes if isinstance(raw_nodes, list) else []):
            ips = n.get("ip_addresses") or n.get("ipAddresses") or []
            ip4 = next((ip for ip in ips if "." in str(ip)), ips[0] if ips else "")
            usr = n.get("user") or {}
            uname = usr.get("name") if isinstance(usr, dict) else str(usr or "")
            nodes.append({
                "id": n.get("id"),
                "name": str(n.get("given_name") or n.get("givenName") or n.get("name") or ""),
                "user": str(uname),
                "ip": str(ip4),
                "online": bool(n.get("online")),
                "last_seen": str(n.get("last_seen") or n.get("lastSeen") or ""),
            })
        out["nodes"] = nodes
    except Exception:
        pass
    return out


def get_connect_overview():
    return {
        "client": get_client_status(),
        "server": get_server_status(),
    }
