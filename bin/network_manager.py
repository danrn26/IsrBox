#!/usr/bin/env python3
"""
IsrBox Network, Gateway (NAT + DHCP/DNS), Domain & Local Root CA Manager.

Supports 3 deployment modes (switchable anytime):
  1. lan      — Local network only, no firewall (INPUT/FORWARD ACCEPT)
  2. internet — Public Web exposure, strict firewall (INPUT DROP, SMB blocked on WAN)
  3. gateway  — Public Web + LAN Router/Gateway (strict WAN firewall, trusted LAN,
                NAT MASQUERADE + optional dnsmasq DHCP & local/Split-DNS)

Also manages Internet & Local domains, live DNS A-record checks, and a built-in
IsrBox Local Root CA so LAN browsers trust the server HTTPS certificate without warnings.
"""
import datetime
import ipaddress
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile

CA_DIR = "/etc/ssl/isrbox-ca"
CA_KEY = os.path.join(CA_DIR, "isrbox-local-ca.key")
CA_CRT = os.path.join(CA_DIR, "isrbox-local-ca.crt")
SRV_KEY = "/etc/ssl/private/samba-manager.key"
SRV_CRT = "/etc/ssl/certs/samba-manager.crt"
DNSMASQ_CONF = "/etc/dnsmasq.d/isrbox.conf"
DNSMASQ_LEASES = "/var/lib/misc/dnsmasq.leases"
NETPLAN_LAN_CONF = "/etc/netplan/90-isrbox-lan.yaml"
SYSCTL_GW_CONF = "/etc/sysctl.d/99-isrbox-gateway.conf"
APACHE_SITES_DIR = "/etc/apache2/sites-available"

DOMAIN_RE = re.compile(r"^[a-zA-Z0-9]([a-zA-Z0-9.-]{0,251}[a-zA-Z0-9])?$")
IFACE_RE = re.compile(r"^[a-zA-Z0-9._:@-]{1,32}$")
LEASE_RE = re.compile(r"^[0-9]{1,5}[smhd]$", re.IGNORECASE)


def _run(cmd, timeout=25, env=None):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)


def validate_domain(raw):
    d = (raw or "").strip().lower().rstrip(".")
    if not d:
        return ""
    if not DOMAIN_RE.match(d) or ".." in d or len(d) > 253:
        raise ValueError(f"Invalid domain name: {raw}")
    return d


def validate_iface(raw):
    s = (raw or "").strip()
    if not s:
        return ""
    if not IFACE_RE.match(s) or s == "lo":
        raise ValueError(f"Invalid network interface: {raw}")
    return s


def validate_ipv4(raw):
    s = (raw or "").strip()
    if not s:
        return ""
    try:
        return str(ipaddress.IPv4Address(s))
    except Exception:
        raise ValueError(f"Invalid IPv4 address: {raw}")


def validate_ipv4_cidr(raw):
    s = (raw or "").strip()
    if not s:
        return ""
    try:
        iface = ipaddress.IPv4Interface(s)
        if iface.network.prefixlen < 8 or iface.network.prefixlen > 30:
            raise ValueError("Prefix must be between /8 and /30.")
        return str(iface)
    except Exception as e:
        raise ValueError(f"Invalid IPv4 CIDR ({raw}): {e}")


def list_network_interfaces():
    """Return physical/virtual non-loopback network interfaces with IPv4, CIDR, MAC & state."""
    default_wan = ""
    try:
        r_rt = _run(["ip", "-4", "route", "show", "default"], timeout=5)
        if r_rt.returncode == 0:
            m = re.search(r"\bdev\s+(\S+)", r_rt.stdout or "")
            if m:
                default_wan = m.group(1).strip()
    except Exception:
        pass

    links = {}
    try:
        r_ln = _run(["ip", "-j", "link", "show"], timeout=5)
        if r_ln.returncode == 0 and r_ln.stdout.strip():
            for item in json.loads(r_ln.stdout):
                name = str(item.get("ifname") or "")
                if not name or name == "lo" or name.startswith(("wg", "docker", "br-", "veth", "virbr", "tailscale")):
                    continue
                links[name] = {
                    "name": name,
                    "state": str(item.get("operstate") or "UNKNOWN").upper(),
                    "mac": str(item.get("address") or ""),
                    "ipv4": "",
                    "cidr": "",
                    "is_default_wan": (name == default_wan),
                }
    except Exception:
        pass

    try:
        r_ip = _run(["ip", "-j", "-4", "addr", "show"], timeout=5)
        if r_ip.returncode == 0 and r_ip.stdout.strip():
            for item in json.loads(r_ip.stdout):
                name = str(item.get("ifname") or "")
                if name not in links:
                    continue
                for ai in (item.get("addr_info") or []):
                    if ai.get("family") == "inet" and ai.get("local"):
                        links[name]["ipv4"] = str(ai["local"])
                        links[name]["cidr"] = f"{ai['local']}/{ai.get('prefixlen', 24)}"
                        break
    except Exception:
        pass

    res = sorted(links.values(), key=lambda x: (not x["is_default_wan"], x["name"]))
    return {"default_wan": default_wan, "interfaces": res}


def sanitize_network_config(raw):
    d = raw if isinstance(raw, dict) else {}
    mode = str(d.get("mode") or "lan").strip().lower()
    if mode not in ("lan", "internet", "gateway"):
        mode = "lan"

    dom_type = str(d.get("domain_type") or ("internet" if mode in ("internet", "gateway") else "local")).strip().lower()
    if dom_type not in ("local", "internet"):
        dom_type = "local"

    domain = validate_domain(d.get("domain") or "")
    wan_iface = validate_iface(d.get("wan_iface") or "")
    lan_iface = validate_iface(d.get("lan_iface") or "")
    lan_cidr = validate_ipv4_cidr(d.get("lan_cidr") or "") if (d.get("lan_cidr") or "").strip() else ""

    dhcp_enabled = bool(d.get("dhcp_enabled", False))
    dns_enabled = bool(d.get("dns_enabled", dhcp_enabled))
    dhcp_start = validate_ipv4(d.get("dhcp_start") or "") if (d.get("dhcp_start") or "").strip() else ""
    dhcp_end = validate_ipv4(d.get("dhcp_end") or "") if (d.get("dhcp_end") or "").strip() else ""
    dhcp_lease = str(d.get("dhcp_lease") or "24h").strip()
    if not LEASE_RE.match(dhcp_lease):
        dhcp_lease = "24h"

    raw_up = str(d.get("dns_upstream") or "1.1.1.1,9.9.9.9").strip()
    upstreams = []
    for tok in re.split(r"[\s,;]+", raw_up):
        tok = tok.strip()
        if not tok:
            continue
        try:
            upstreams.append(str(ipaddress.IPv4Address(tok)))
        except Exception:
            pass
    if not upstreams:
        upstreams = ["1.1.1.1", "9.9.9.9"]

    # Custom local DNS records: list of {"host": "...", "ip": "..."} or multiline "host=ip"
    records = []
    raw_recs = d.get("local_dns_records")
    if isinstance(raw_recs, str):
        lines = raw_recs.splitlines()
        for ln in lines:
            ln = ln.strip()
            if not ln or ln.startswith("#"):
                continue
            parts = re.split(r"[=\s]+", ln, maxsplit=1)
            if len(parts) == 2:
                try:
                    h = validate_domain(parts[0])
                    ip = validate_ipv4(parts[1])
                    if h and ip:
                        records.append({"host": h, "ip": ip})
                except ValueError:
                    pass
    elif isinstance(raw_recs, list):
        for item in raw_recs:
            if isinstance(item, dict):
                try:
                    h = validate_domain(item.get("host") or "")
                    ip = validate_ipv4(item.get("ip") or "")
                    if h and ip:
                        records.append({"host": h, "ip": ip})
                except ValueError:
                    pass

    return {
        "mode": mode,
        "domain_type": dom_type,
        "domain": domain,
        "wan_iface": wan_iface,
        "lan_iface": lan_iface,
        "lan_cidr": lan_cidr,
        "dhcp_enabled": dhcp_enabled,
        "dns_enabled": dns_enabled,
        "dhcp_start": dhcp_start,
        "dhcp_end": dhcp_end,
        "dhcp_lease": dhcp_lease,
        "dns_upstream": ",".join(upstreams[:4]),
        "local_dns_records": records[:64],
    }


def derive_dhcp_defaults(lan_cidr):
    """Given e.g. '192.168.50.1/24', suggest ('192.168.50.1', '192.168.50.100', '192.168.50.240', '255.255.255.0')."""
    iface = ipaddress.IPv4Interface(lan_cidr)
    net = iface.network
    lan_ip = str(iface.ip)
    netmask = str(net.netmask)
    hosts = list(net.hosts())
    if len(hosts) >= 200:
        start_ip = str(hosts[99])
        end_ip = str(hosts[min(len(hosts) - 10, 239)])
    elif len(hosts) >= 10:
        start_ip = str(hosts[2])
        end_ip = str(hosts[-2])
    else:
        start_ip = str(hosts[0]) if hosts else lan_ip
        end_ip = str(hosts[-1]) if hosts else lan_ip
    return lan_ip, start_ip, end_ip, netmask


def configure_lan_interface(lan_iface, lan_cidr):
    """Assign static IPv4 CIDR to the LAN gateway interface & persist via Netplan if present."""
    iface = validate_iface(lan_iface)
    cidr = validate_ipv4_cidr(lan_cidr)
    if not iface or not cidr:
        return {"applied": False}

    # Bring link up and ensure CIDR is assigned immediately
    _run(["ip", "link", "set", iface, "up"], timeout=10)
    r_cur = _run(["ip", "-4", "addr", "show", "dev", iface], timeout=5)
    if cidr not in (r_cur.stdout or ""):
        _run(["ip", "addr", "replace", cidr, "dev", iface], timeout=10)

    # Persist via Netplan when Ubuntu netplan is installed
    if os.path.isdir("/etc/netplan"):
        yaml_txt = (
            "# Managed by IsrBox Gateway Mode\n"
            "network:\n"
            "  version: 2\n"
            "  ethernets:\n"
            f"    {iface}:\n"
            "      dhcp4: false\n"
            "      optional: true\n"
            "      addresses:\n"
            f"        - {cidr}\n"
        )
        try:
            fd = os.open(NETPLAN_LAN_CONF, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(yaml_txt)
        except OSError:
            pass
    return {"applied": True, "lan_iface": iface, "lan_cidr": cidr}


def remove_gateway_nat_rules():
    """Remove only IsrBox Gateway NAT/FORWARD rules without disturbing WireGuard NAT."""
    for table, chain in (("filter", "FORWARD"), ("nat", "POSTROUTING")):
        r = _run(["iptables", "-t", table, "-S", chain], timeout=10)
        if r.returncode != 0:
            continue
        import shlex
        for line in (r.stdout or "").splitlines():
            if "IsrBox Gateway" in line and line.startswith(f"-A {chain} "):
                parts = shlex.split(line)
                if len(parts) >= 2:
                    _run(["iptables", "-t", table, "-D", chain] + parts[2:], timeout=10)


def apply_gateway_nat(wan_iface, lan_iface, enable=True):
    """Enable or disable IPv4 forwarding + NAT MASQUERADE between LAN and WAN NICs."""
    remove_gateway_nat_rules()
    if not enable:
        return {"enabled": False}

    wan = validate_iface(wan_iface)
    lan = validate_iface(lan_iface)
    if not wan or not lan or wan == lan:
        raise ValueError("Gateway mode requires distinct WAN and LAN network interfaces.")

    # Persist IPv4 forwarding
    _run(["sysctl", "-w", "net.ipv4.ip_forward=1"], timeout=5)
    try:
        with open(SYSCTL_GW_CONF, "w", encoding="utf-8") as f:
            f.write("net.ipv4.ip_forward=1\n")
    except OSError:
        pass

    # Allow LAN -> WAN and return traffic WAN -> LAN
    _run([
        "iptables", "-A", "FORWARD", "-i", lan, "-o", wan,
        "-m", "comment", "--comment", "IsrBox Gateway LAN-to-WAN", "-j", "ACCEPT",
    ], timeout=10)
    _run([
        "iptables", "-A", "FORWARD", "-i", wan, "-o", lan,
        "-m", "conntrack", "--ctstate", "ESTABLISHED,RELATED",
        "-m", "comment", "--comment", "IsrBox Gateway WAN-to-LAN", "-j", "ACCEPT",
    ], timeout=10)
    # NAT Masquerade outgoing traffic on WAN
    _run([
        "iptables", "-t", "nat", "-A", "POSTROUTING", "-o", wan,
        "-m", "comment", "--comment", "IsrBox Gateway NAT", "-j", "MASQUERADE",
    ], timeout=10)
    return {"enabled": True, "wan_iface": wan, "lan_iface": lan}


def _ensure_dnsmasq_installed():
    if shutil.which("dnsmasq"):
        return True
    env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
    cmd = ["apt-get", "-o", "DPkg::Lock::Timeout=45", "install", "-y", "-qq", "dnsmasq"]
    r = _run(cmd, timeout=120, env=env)
    if r.returncode != 0:
        _run(["apt-get", "-o", "DPkg::Lock::Timeout=45", "update", "-qq"], timeout=90, env=env)
        r = _run(cmd, timeout=120, env=env)
    return bool(shutil.which("dnsmasq"))


def configure_dnsmasq(cfg, lan_ip_fallback=""):
    """Configure dnsmasq for LAN DHCP + Local/Split DNS without conflicting with systemd-resolved."""
    want_active = bool(cfg.get("dhcp_enabled") or cfg.get("dns_enabled"))
    if not want_active:
        try:
            if os.path.isfile(DNSMASQ_CONF):
                os.unlink(DNSMASQ_CONF)
        except OSError:
            pass
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            _run(["systemctl", "disable", "--now", "dnsmasq"], timeout=15)
        return {"active": False, "installed": bool(shutil.which("dnsmasq"))}

    if not _ensure_dnsmasq_installed():
        raise RuntimeError("Failed to install dnsmasq package.")

    lan_iface = cfg.get("lan_iface") or ""
    lan_cidr = cfg.get("lan_cidr") or ""
    if not lan_iface:
        nics = list_network_interfaces()
        for nic in nics["interfaces"]:
            if nic["name"] != (cfg.get("wan_iface") or "") and nic.get("ipv4"):
                lan_iface = nic["name"]
                lan_cidr = lan_cidr or nic.get("cidr") or ""
                break
        if not lan_iface and nics["interfaces"]:
            lan_iface = nics["interfaces"][0]["name"]
            lan_cidr = lan_cidr or nics["interfaces"][0].get("cidr") or ""

    if lan_cidr:
        lan_ip, def_start, def_end, netmask = derive_dhcp_defaults(lan_cidr)
    else:
        lan_ip = lan_ip_fallback or "127.0.0.1"
        def_start, def_end, netmask = "", "", "255.255.255.0"

    if not lan_ip or lan_ip == "127.0.0.1":
        raise ValueError("Cannot enable dnsmasq DHCP/DNS without a valid LAN IPv4 address.")

    dhcp_start = cfg.get("dhcp_start") or def_start
    dhcp_end = cfg.get("dhcp_end") or def_end
    dhcp_lease = cfg.get("dhcp_lease") or "24h"
    domain = cfg.get("domain") or ""
    upstreams = [u.strip() for u in (cfg.get("dns_upstream") or "1.1.1.1,9.9.9.9").split(",") if u.strip()]

    lines = [
        "# Managed by IsrBox Network Manager — do not edit manually",
        "domain-needed",
        "bogus-priv",
        "no-resolv",
        "bind-interfaces",
        f"listen-address={lan_ip}",
    ]
    if lan_iface:
        lines.append(f"interface={lan_iface}")
        lines.append("except-interface=lo")

    for up in upstreams:
        lines.append(f"server={up}")

    if domain:
        lines.append(f"domain={domain}")
        lines.append("expand-hosts")
        if cfg.get("domain_type") == "local":
            lines.append(f"local=/{domain}/")
        # Split-DNS / Local resolution: always resolve the IsrBox domain directly to LAN IP on the LAN
        lines.append(f"address=/{domain}/{lan_ip}")

    if cfg.get("dhcp_enabled") and dhcp_start and dhcp_end:
        lines.append(f"dhcp-range={dhcp_start},{dhcp_end},{netmask},{dhcp_lease}")
        lines.append(f"dhcp-option=option:router,{lan_ip}")
        lines.append(f"dhcp-option=option:dns-server,{lan_ip}")
        if domain:
            lines.append(f"dhcp-option=option:domain-name,{domain}")
        lines.append("dhcp-authoritative")

    for rec in (cfg.get("local_dns_records") or []):
        h = rec.get("host")
        ip = rec.get("ip")
        if h and ip:
            lines.append(f"address=/{h}/{ip}")

    os.makedirs(os.path.dirname(DNSMASQ_CONF), exist_ok=True)
    with open(DNSMASQ_CONF, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")

    # Test syntax before restarting
    rt = _run(["dnsmasq", "--test"], timeout=10)
    if rt.returncode != 0:
        raise RuntimeError(f"dnsmasq config syntax error: {(rt.stderr or rt.stdout).strip()}")

    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        _run(["systemctl", "enable", "dnsmasq"], timeout=15)
        rr = _run(["systemctl", "restart", "dnsmasq"], timeout=20)
        if rr.returncode != 0:
            raise RuntimeError(f"Failed to start dnsmasq: {(rr.stderr or rr.stdout).strip()}")

    return {
        "active": True,
        "installed": True,
        "lan_iface": lan_iface,
        "lan_ip": lan_ip,
        "dhcp_enabled": bool(cfg.get("dhcp_enabled")),
        "dhcp_range": f"{dhcp_start} – {dhcp_end}" if (cfg.get("dhcp_enabled") and dhcp_start and dhcp_end) else "",
    }


def get_dnsmasq_status():
    installed = bool(shutil.which("dnsmasq"))
    active = False
    if installed and shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        r = _run(["systemctl", "is-active", "dnsmasq"], timeout=5)
        active = (r.stdout.strip() == "active")

    leases = []
    if os.path.isfile(DNSMASQ_LEASES):
        try:
            with open(DNSMASQ_LEASES, "r", encoding="utf-8", errors="ignore") as f:
                for line in f:
                    parts = line.strip().split()
                    if len(parts) >= 4:
                        exp_ts = int(parts[0]) if parts[0].isdigit() else 0
                        exp_str = (
                            datetime.datetime.fromtimestamp(exp_ts).strftime("%Y-%m-%d %H:%M")
                            if exp_ts > 0 else "static"
                        )
                        leases.append({
                            "expires": exp_str,
                            "mac": parts[1],
                            "ip": parts[2],
                            "hostname": parts[3] if parts[3] != "*" else "—",
                        })
        except OSError:
            pass

    return {
        "installed": installed,
        "active": active,
        "configured": os.path.isfile(DNSMASQ_CONF),
        "leases": leases[:100],
    }


def apply_local_domain_avahi(domain, lan_ip=""):
    """Ensure local hostname / Avahi mDNS resolves cleanly for .local domains and /etc/hosts."""
    dom = validate_domain(domain)
    if not dom:
        return
    short = dom.split(".")[0]
    if dom.endswith(".local") and short:
        if shutil.which("hostnamectl") and os.path.isdir("/run/systemd/system"):
            _run(["hostnamectl", "set-hostname", short], timeout=10)
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            _run(["systemctl", "restart", "avahi-daemon"], timeout=15)

    # Ensure /etc/hosts maps the configured domain cleanly to LAN IP / 127.0.1.1
    ip_target = lan_ip or "127.0.1.1"
    try:
        hosts_path = "/etc/hosts"
        if os.path.isfile(hosts_path):
            with open(hosts_path, "r", encoding="utf-8", errors="ignore") as f:
                orig_lines = f.readlines()
            marker = "# isrbox-domain"
            kept = [ln for ln in orig_lines if marker not in ln]
            entry = f"{ip_target}\t{dom} {short}  {marker}\n"
            kept.append(entry)
            with open(hosts_path, "w", encoding="utf-8") as f:
                f.writelines(kept)
    except OSError:
        pass


def check_domain_dns(domain, public_ip="", lan_ip=""):
    """Resolve DNS A records for a domain and compare with server public & LAN IPv4."""
    dom = validate_domain(domain)
    if not dom:
        return {"ok": False, "domain": "", "ips": [], "matches_public": False, "matches_lan": False, "error": "Empty domain"}
    ips = []
    err = ""
    try:
        infos = socket.getaddrinfo(dom, None, socket.AF_INET)
        ips = sorted(list({ai[4][0] for ai in infos if ai and ai[4]}))
    except Exception as e:
        err = str(e)
    return {
        "ok": len(ips) > 0,
        "domain": dom,
        "ips": ips,
        "public_ip": public_ip,
        "lan_ip": lan_ip,
        "matches_public": bool(public_ip and public_ip in ips),
        "matches_lan": bool(lan_ip and lan_ip in ips),
        "error": err,
    }


def ensure_local_ca(org_name="IsrBox Local CA"):
    """Create persistent 10-year IsrBox Local Root CA if not already present."""
    os.makedirs(CA_DIR, mode=0o755, exist_ok=True)
    if os.path.isfile(CA_KEY) and os.path.isfile(CA_CRT):
        return {"created": False, "ca_crt": CA_CRT, "ca_key": CA_KEY}

    with tempfile.NamedTemporaryFile("w", suffix=".cnf", delete=False) as cf:
        cf.write(
            "[req]\n"
            "distinguished_name = dn\n"
            "x509_extensions = v3_ca\n"
            "prompt = no\n"
            "[dn]\n"
            f"CN = {org_name}\n"
            "O = IsrBox Private Cloud\n"
            "[v3_ca]\n"
            "subjectKeyIdentifier = hash\n"
            "authorityKeyIdentifier = keyid:always,issuer\n"
            "basicConstraints = critical, CA:TRUE, pathlen:0\n"
            "keyUsage = critical, digitalSignature, cRLSign, keyCertSign\n"
        )
        cnf_path = cf.name

    try:
        old_umask = os.umask(0o077)
        try:
            r = _run([
                "openssl", "req", "-x509", "-new", "-nodes",
                "-newkey", "rsa:4096",
                "-sha256", "-days", "3650",
                "-keyout", CA_KEY,
                "-out", CA_CRT,
                "-config", cnf_path,
            ], timeout=45)
        finally:
            os.umask(old_umask)
        if r.returncode != 0:
            raise RuntimeError(f"OpenSSL Local CA generation failed: {(r.stderr or r.stdout).strip()}")
        os.chmod(CA_KEY, 0o600)
        os.chmod(CA_CRT, 0o644)
    finally:
        try:
            os.unlink(cnf_path)
        except OSError:
            pass
    return {"created": True, "ca_crt": CA_CRT, "ca_key": CA_KEY}


def _patch_apache_ssl_paths(crt_path, key_path, server_name=None):
    """Point Apache samba-manager vhost(s) to the signed Local CA server cert & key."""
    if not os.path.isdir(APACHE_SITES_DIR):
        return []
    patched = []
    for fname in ("samba-manager.conf", "default-ssl.conf"):
        p = os.path.join(APACHE_SITES_DIR, fname)
        if not os.path.isfile(p):
            continue
        try:
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
        except OSError:
            continue
        if "SSLEngine" not in txt or ("samba-manager" not in txt and fname != "samba-manager.conf"):
            continue
        new_txt = re.sub(r"(^\s*SSLCertificateFile\s+).+$", rf"\g<1>{crt_path}", txt, flags=re.MULTILINE)
        new_txt = re.sub(r"(^\s*SSLCertificateKeyFile\s+).+$", rf"\g<1>{key_path}", new_txt, flags=re.MULTILINE)
        if server_name:
            if re.search(r"^\s*ServerName\s+", new_txt, flags=re.MULTILINE):
                new_txt = re.sub(r"(^\s*ServerName\s+).+$", rf"\g<1>{server_name}", new_txt, flags=re.MULTILINE)
            else:
                new_txt = re.sub(r"(<VirtualHost[^>]+>\n)", rf"\g<1>    ServerName {server_name}\n", new_txt, count=1)
        if new_txt != txt:
            with open(p, "w", encoding="utf-8") as f:
                f.write(new_txt)
            patched.append(p)
    return patched


def issue_local_ca_server_cert(domain="", extra_hosts=None, extra_ips=None):
    """Generate/re-sign Apache HTTPS leaf certificate with IsrBox Local Root CA (825 days, full SANs)."""
    ensure_local_ca()
    dom = validate_domain(domain) if domain else ""
    host_short = ""
    try:
        host_short = socket.gethostname().split(".")[0].strip().lower()
    except Exception:
        pass

    dns_sans = []
    ip_sans = []
    for h in [dom, f"*.{dom}" if (dom and "." in dom and not dom.startswith("*.")) else "", f"{host_short}.local" if host_short else "", host_short, "localhost"] + list(extra_hosts or []):
        h = (h or "").strip().lower()
        if h and h not in dns_sans:
            dns_sans.append(h)

    # Collect all current non-loopback IPv4s + 127.0.0.1
    nics = list_network_interfaces()
    cand_ips = list(extra_ips or []) + [n["ipv4"] for n in nics["interfaces"] if n.get("ipv4")] + ["127.0.0.1"]
    for ip in cand_ips:
        ip = (ip or "").strip()
        if not ip:
            continue
        try:
            norm_ip = str(ipaddress.IPv4Address(ip))
            if norm_ip not in ip_sans:
                ip_sans.append(norm_ip)
        except Exception:
            pass

    san_entries = [f"DNS:{d}" for d in dns_sans] + [f"IP:{i}" for i in ip_sans]
    cn = dom or (f"{host_short}.local" if host_short else "isrbox.local")

    os.makedirs(os.path.dirname(SRV_KEY), exist_ok=True)
    os.makedirs(os.path.dirname(SRV_CRT), exist_ok=True)

    csr_path = None
    ext_path = None
    try:
        with tempfile.NamedTemporaryFile("w", suffix=".csr", delete=False) as tf:
            csr_path = tf.name
        with tempfile.NamedTemporaryFile("w", suffix=".ext", delete=False) as ef:
            ef.write(
                "authorityKeyIdentifier=keyid,issuer\n"
                "basicConstraints=CA:FALSE\n"
                "keyUsage=critical,digitalSignature,keyEncipherment\n"
                "extendedKeyUsage=serverAuth\n"
                f"subjectAltName={','.join(san_entries)}\n"
            )
            ext_path = ef.name

        old_umask = os.umask(0o077)
        try:
            r1 = _run([
                "openssl", "req", "-new", "-nodes",
                "-newkey", "rsa:2048",
                "-keyout", SRV_KEY,
                "-out", csr_path,
                "-subj", f"/CN={cn}/O=IsrBox",
            ], timeout=30)
            if r1.returncode != 0:
                raise RuntimeError(f"OpenSSL CSR failed: {(r1.stderr or r1.stdout).strip()}")

            r2 = _run([
                "openssl", "x509", "-req",
                "-in", csr_path,
                "-CA", CA_CRT,
                "-CAkey", CA_KEY,
                "-CAcreateserial",
                "-out", SRV_CRT,
                "-days", "825",
                "-sha256",
                "-extfile", ext_path,
            ], timeout=30)
            if r2.returncode != 0:
                raise RuntimeError(f"OpenSSL Local CA signing failed: {(r2.stderr or r2.stdout).strip()}")
        finally:
            os.umask(old_umask)

        os.chmod(SRV_KEY, 0o600)
        os.chmod(SRV_CRT, 0o644)
    finally:
        for p in (csr_path, ext_path):
            if p and os.path.exists(p):
                try:
                    os.unlink(p)
                except OSError:
                    pass

    _patch_apache_ssl_paths(SRV_CRT, SRV_KEY, server_name=(dom or None))
    return {
        "ok": True,
        "cn": cn,
        "dns_sans": dns_sans,
        "ip_sans": ip_sans,
        "cert_path": SRV_CRT,
        "ca_path": CA_CRT,
    }


def get_local_ca_info():
    """Return metadata about the IsrBox Local Root CA and whether the active server cert is CA-signed."""
    exists = os.path.isfile(CA_CRT) and os.path.isfile(CA_KEY)
    fp = ""
    not_after = ""
    srv_signed_by_ca = False
    if exists:
        r = _run(["openssl", "x509", "-in", CA_CRT, "-noout", "-fingerprint", "-sha256", "-enddate"], timeout=8)
        if r.returncode == 0:
            for ln in (r.stdout or "").splitlines():
                if ln.lower().startswith("sha256 fingerprint="):
                    fp = ln.split("=", 1)[1].strip()
                elif ln.startswith("notAfter="):
                    not_after = ln.split("=", 1)[1].strip()
        if os.path.isfile(SRV_CRT):
            rv = _run(["openssl", "verify", "-CAfile", CA_CRT, SRV_CRT], timeout=8)
            srv_signed_by_ca = (rv.returncode == 0 and ": OK" in (rv.stdout or ""))
    return {
        "exists": exists,
        "fingerprint": fp,
        "not_after": not_after,
        "server_cert_signed": srv_signed_by_ca,
    }


def read_local_ca_pem():
    """Ensure the Local Root CA exists and return its PEM bytes for browser download."""
    ensure_local_ca()
    with open(CA_CRT, "r", encoding="utf-8") as f:
        return f.read()
