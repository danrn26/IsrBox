#!/usr/bin/env python3
"""
IsrBox Collabora Online (CODE) & WOPI Service Manager.
Manages native Debian/Ubuntu installation of coolwsd + code-brand,
/etc/coolwsd/coolwsd.xml configuration (loopback + SSL termination),
Apache HTTPS/WebSocket reverse proxy, isrbox-wopi.service (127.0.0.1:8090),
HMAC-signed WOPI tokens, blank OOXML templates, and diagnostics.
"""
import io
import os
import re
import ssl
import hmac
import json
import time
import base64
import shutil
import zipfile
import hashlib
import subprocess
import urllib.parse
import http.client
import xml.etree.ElementTree as ET

APP_DIR = "/opt/samba-manager"
BIN_DIR = f"{APP_DIR}/bin"
OFFICE_DIR = "/var/lib/isrbox-office"
OFFICE_CONF = f"{OFFICE_DIR}/config.json"
OFFICE_KEY_FILE = f"{OFFICE_DIR}/wopi.key"
WOPI_PORT = 8090
COOL_PORT = 9980
WOPI_UNIT = "/etc/systemd/system/isrbox-wopi.service"
WOPI_SERVICE = "isrbox-wopi.service"
COOL_SERVICE = "coolwsd.service"
COOL_XML = "/etc/coolwsd/coolwsd.xml"

SUPPORTED_OFFICE_EXTS = {
    "docx", "doc", "odt", "rtf", "dotx",
    "xlsx", "xls", "ods", "csv", "xltx",
    "pptx", "ppt", "odp", "ppsx", "potx",
}

APACHE_OFFICE_MARKER = "# IsrBox Collabora Office Proxy v4"
APACHE_OFFICE_BLOCK = f"""    {APACHE_OFFICE_MARKER}
    AllowEncodedSlashes NoDecode
    ProxyPreserveHost On
    <LocationMatch "^/(browser|hosting|cool|lool)">
        RequestHeader set X-Forwarded-Proto "https"
        LimitRequestBody 268435456
    </LocationMatch>
    ProxyPass /browser http://127.0.0.1:{COOL_PORT}/browser retry=0
    ProxyPassReverse /browser http://127.0.0.1:{COOL_PORT}/browser
    ProxyPass /hosting/discovery http://127.0.0.1:{COOL_PORT}/hosting/discovery retry=0
    ProxyPassReverse /hosting/discovery http://127.0.0.1:{COOL_PORT}/hosting/discovery
    ProxyPass /hosting/capabilities http://127.0.0.1:{COOL_PORT}/hosting/capabilities retry=0
    ProxyPassReverse /hosting/capabilities http://127.0.0.1:{COOL_PORT}/hosting/capabilities
    ProxyPassMatch "/cool/(.*)/ws$" ws://127.0.0.1:{COOL_PORT}/cool/$1/ws nocanon timeout=3600
    ProxyPass /cool/ws ws://127.0.0.1:{COOL_PORT}/cool/ws nocanon timeout=3600
    ProxyPass /cool/adminws !
    ProxyPass /cool http://127.0.0.1:{COOL_PORT}/cool timeout=3600
    ProxyPassReverse /cool http://127.0.0.1:{COOL_PORT}/cool
    ProxyPass /lool http://127.0.0.1:{COOL_PORT}/cool timeout=3600
    ProxyPassReverse /lool http://127.0.0.1:{COOL_PORT}/cool
    # End IsrBox Collabora Office Proxy"""

DEFAULT_CONFIG = {
    "enabled": False,
    "read_only": False,
    "max_file_mb": 100,
    "wopi_port": WOPI_PORT,
    "cool_port": COOL_PORT,
}

_DISCOVERY_CACHE = {"ts": 0.0, "actions": {}}
_WOPI_KEY_CACHE = None


# ==================== CONFIG & WOPI TOKENS ====================

def load_config():
    cfg = dict(DEFAULT_CONFIG)
    if os.path.isfile(OFFICE_CONF):
        try:
            with open(OFFICE_CONF, "r", encoding="utf-8") as f:
                raw = json.load(f)
            if isinstance(raw, dict):
                cfg["enabled"] = bool(raw.get("enabled", False))
                cfg["read_only"] = bool(raw.get("read_only", False))
                mf = int(raw.get("max_file_mb", 100))
                cfg["max_file_mb"] = max(5, min(1024, mf))
        except Exception:
            pass
    return cfg


def save_config(cfg):
    clean = {
        "enabled": bool(cfg.get("enabled", False)),
        "read_only": bool(cfg.get("read_only", False)),
        "max_file_mb": max(5, min(1024, int(cfg.get("max_file_mb", 100)))),
        "wopi_port": WOPI_PORT,
        "cool_port": COOL_PORT,
    }
    os.makedirs(OFFICE_DIR, mode=0o750, exist_ok=True)
    tmp = OFFICE_CONF + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(clean, f, indent=2)
    os.replace(tmp, OFFICE_CONF)
    return clean


def _get_wopi_secret_key():
    global _WOPI_KEY_CACHE
    if _WOPI_KEY_CACHE is not None and len(_WOPI_KEY_CACHE) >= 32:
        return _WOPI_KEY_CACHE
    if os.path.isfile(OFFICE_KEY_FILE):
        try:
            with open(OFFICE_KEY_FILE, "rb") as f:
                raw = f.read()
            if len(raw) >= 32:
                _WOPI_KEY_CACHE = raw[:64]
                return _WOPI_KEY_CACHE
        except OSError:
            pass
    os.makedirs(OFFICE_DIR, mode=0o750, exist_ok=True)
    key = os.urandom(32).hex().encode("ascii")
    try:
        fd = os.open(OFFICE_KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "wb") as f:
            f.write(key)
        _WOPI_KEY_CACHE = key
        return key
    except FileExistsError:
        with open(OFFICE_KEY_FILE, "rb") as f:
            raw = f.read()
        if len(raw) >= 32:
            _WOPI_KEY_CACHE = raw[:64]
            return _WOPI_KEY_CACHE
    tmp = OFFICE_KEY_FILE + ".tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(key)
    os.replace(tmp, OFFICE_KEY_FILE)
    _WOPI_KEY_CACHE = key
    return key


def make_wopi_file_id(share_key, rel_path):
    """Deterministic per-file ID so concurrent users collaborate on the exact same WOPISrc."""
    sk = (share_key or "home").strip().lower()
    if sk == "commun":
        sk = "public"
    rp = (rel_path or "").strip().strip("/").replace("\\", "/")
    raw = f"{sk}\n{rp}".encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def decode_wopi_file_id(file_id):
    pad = "=" * ((4 - len(file_id) % 4) % 4)
    raw = base64.urlsafe_b64decode((file_id + pad).encode("ascii")).decode("utf-8")
    if "\n" not in raw:
        raise ValueError("Invalid WOPI file_id")
    sk, rp = raw.split("\n", 1)
    return sk, rp


def issue_wopi_token(username, share_key, rel_path, can_write=True, ttl=28800, display_name=None):
    fid = make_wopi_file_id(share_key, rel_path)
    exp = int(time.time()) + int(ttl)
    payload = {
        "u": str(username),
        "n": str(display_name or username),
        "f": fid,
        "w": 1 if can_write else 0,
        "e": exp,
    }
    b64 = base64.urlsafe_b64encode(json.dumps(payload, separators=(",", ":")).encode("utf-8")).decode("ascii").rstrip("=")
    sig = hmac.new(_get_wopi_secret_key(), b64.encode("ascii"), hashlib.sha256).hexdigest()
    return fid, f"{b64}.{sig}", exp * 1000


def verify_wopi_token(token, expected_file_id=None):
    if not token or "." not in token:
        return None
    b64, sig = token.rsplit(".", 1)
    expected_sig = hmac.new(_get_wopi_secret_key(), b64.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected_sig):
        return None
    try:
        pad = "=" * ((4 - len(b64) % 4) % 4)
        payload = json.loads(base64.urlsafe_b64decode((b64 + pad).encode("ascii")).decode("utf-8"))
        if int(payload.get("e", 0)) < int(time.time()):
            return None
        if expected_file_id and payload.get("f") != expected_file_id:
            return None
        return payload
    except Exception:
        return None


# ==================== BLANK OOXML TEMPLATES ====================

def create_blank_office_bytes(doc_type):
    """Generate a minimal, valid OOXML (.docx, .xlsx, .pptx) file in memory."""
    dt = str(doc_type or "docx").strip().lower().lstrip(".")
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        if dt == "docx":
            zf.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Default Extension="xml" ContentType="application/xml"/>'
                '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
                '</Types>'
            )
            zf.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
                '</Relationships>'
            )
            zf.writestr(
                "word/document.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
                '<w:body><w:p><w:r><w:t></w:t></w:r></w:p><w:sectPr/></w:body></w:document>'
            )
        elif dt == "xlsx":
            zf.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Default Extension="xml" ContentType="application/xml"/>'
                '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
                '</Types>'
            )
            zf.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
                '</Relationships>'
            )
            zf.writestr(
                "xl/workbook.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
                '<sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>'
            )
            zf.writestr(
                "xl/_rels/workbook.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
                '</Relationships>'
            )
            zf.writestr(
                "xl/worksheets/sheet1.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
                '<sheetData/></worksheet>'
            )
        elif dt == "pptx":
            zf.writestr(
                "[Content_Types].xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                '<Default Extension="xml" ContentType="application/xml"/>'
                '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>'
                '<Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>'
                '</Types>'
            )
            zf.writestr(
                "_rels/.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>'
                '</Relationships>'
            )
            zf.writestr(
                "ppt/presentation.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
                '<p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>'
                '<p:sldSz cx="9144000" cy="6858000" type="screen4x3"/>'
                '<p:notesSz cx="6858000" cy="9144000"/>'
                '</p:presentation>'
            )
            zf.writestr(
                "ppt/_rels/presentation.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
                '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>'
                '</Relationships>'
            )
            zf.writestr(
                "ppt/slides/slide1.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                '<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" '
                'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" '
                'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">'
                '<p:cSld><p:spTree>'
                '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>'
                '<p:grpSpPr><a:xfrm/></p:grpSpPr>'
                '</p:spTree></p:cSld></p:sld>'
            )
        else:
            raise ValueError(f"Unsupported template type: {doc_type}")
    return buf.getvalue()


# ==================== APACHE, SYSTEMD & COOLWSD ====================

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


def _replace_office_proxy_block(orig_txt, new_block):
    pat = re.compile(
        r"[ \t]*# IsrBox Collabora Office Proxy[^\n]*\n[\s\S]*?# End IsrBox Collabora Office Proxy[ \t]*",
        re.M,
    )
    if pat.search(orig_txt):
        return pat.sub(new_block, orig_txt)
    if "</VirtualHost>" not in orig_txt:
        return None
    return orig_txt.replace("</VirtualHost>", f"{new_block}\n</VirtualHost>")


def check_apache_proxy_configured():
    paths = _apache_site_conf_paths()
    if not paths:
        return False
    for p in paths:
        try:
            txt = open(p, "r", encoding="utf-8", errors="ignore").read()
            if APACHE_OFFICE_MARKER not in txt:
                return False
        except OSError:
            return False
    return True


def _schedule_apache_reload():
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.Popen(
            ["/bin/sh", "-c", "sleep 1 && (systemctl reload apache2 >/dev/null 2>&1 || systemctl restart apache2 >/dev/null 2>&1)"],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            start_new_session=True,
            close_fds=True,
        )


def ensure_apache_proxy():
    paths = _apache_site_conf_paths()
    if not paths:
        return False
    backups = {}
    try:
        if shutil.which("a2enmod"):
            subprocess.run(["a2enmod", "proxy", "proxy_http", "proxy_wstunnel", "headers"], capture_output=True, timeout=20)
        for p in paths:
            with open(p, "r", encoding="utf-8") as f:
                backups[p] = f.read()
        changed = False
        for p, orig_txt in backups.items():
            if APACHE_OFFICE_MARKER in orig_txt:
                continue
            new_txt = _replace_office_proxy_block(orig_txt, APACHE_OFFICE_BLOCK)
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
        if changed:
            _schedule_apache_reload()
        return True
    except Exception as e:
        for p, orig_txt in backups.items():
            try:
                with open(p, "w", encoding="utf-8") as f:
                    f.write(orig_txt)
            except OSError:
                pass
        raise RuntimeError(f"Failed to configure Apache Collabora proxy: {e}")


def ensure_wopi_systemd_unit():
    if not os.path.isdir("/etc/systemd/system"):
        return False
    unit_txt = (
        "[Unit]\n"
        "Description=IsrBox Native WOPI Server for Collabora Online\n"
        "After=network.target mariadb.service smbd.service\n\n"
        "[Service]\n"
        "Type=simple\n"
        "User=root\n"
        f"WorkingDirectory={BIN_DIR}\n"
        f"ExecStart=/usr/bin/python3 {BIN_DIR}/office_wopi_server.py\n"
        "Restart=always\n"
        "RestartSec=2\n\n"
        "[Install]\n"
        "WantedBy=multi-user.target\n"
    )
    need_reload = True
    if os.path.isfile(WOPI_UNIT):
        try:
            if open(WOPI_UNIT, "r", encoding="utf-8").read() == unit_txt:
                need_reload = False
        except OSError:
            pass
    if need_reload:
        with open(WOPI_UNIT, "w", encoding="utf-8") as f:
            f.write(unit_txt)
        os.chmod(WOPI_UNIT, 0o644)
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=20)
    return True


def is_coolwsd_installed():
    return bool(shutil.which("coolwsd") or os.path.isfile("/usr/bin/coolwsd"))


def _is_unit_active(unit):
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        return False
    try:
        r = subprocess.run(["systemctl", "is-active", unit], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() == "active"
    except Exception:
        return False


def check_coolwsd_configured():
    """Return True if coolwsd.xml already has IPv4 loopback + SSL termination + local WOPI host."""
    if not os.path.isfile(COOL_XML):
        return False
    try:
        root = ET.parse(COOL_XML).getroot()
        if (root.findtext("./ssl/enable") or "").strip().lower() != "false":
            return False
        if (root.findtext("./ssl/termination") or "").strip().lower() != "true":
            return False
        if (root.findtext("./net/proto") or "").strip() != "IPv4":
            return False
        if (root.findtext("./net/listen") or "").strip().lower() != "loopback":
            return False
        ag = root.find("./storage/wopi/alias_groups")
        if ag is None or (ag.get("mode") or "").strip() != "groups":
            return False
        hosts = {h.text.strip() for h in ag.findall(".//host") if h.text}
        return r"http://127\.0\.0\.1:8090" in hosts
    except Exception:
        return False


def restart_coolwsd_if_active():
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system") and _is_unit_active(COOL_SERVICE):
        subprocess.run(["systemctl", "restart", COOL_SERVICE], capture_output=True, text=True, timeout=45)
        _DISCOVERY_CACHE["ts"] = 0.0


def configure_coolwsd_xml():
    """Configure /etc/coolwsd/coolwsd.xml for IPv4 loopback + Apache SSL termination + local WOPI."""
    if not os.path.isfile(COOL_XML):
        raise RuntimeError(f"{COOL_XML} not found. Is coolwsd installed?")

    if shutil.which("coolconfig"):
        cmds = [
            ["coolconfig", "set", "ssl.enable", "false"],
            ["coolconfig", "set", "ssl.termination", "true"],
            ["coolconfig", "set", "net.proto", "IPv4"],
            ["coolconfig", "set", "net.listen", "loopback"],
            ["coolconfig", "set", "storage.wopi.alias_groups[@mode]", "groups"],
            ["coolconfig", "set", "user_interface.mode", "tabbed"],
            ["coolconfig", "set", "logging.level", "warning"],
            ["coolconfig", "set", "admin_console.enable", "false"],
        ]
        for c in cmds:
            subprocess.run(c, capture_output=True, text=True, timeout=15)

    # Also ensure XML tags directly (handles any coolwsd version cleanly)
    tree = ET.parse(COOL_XML)
    root = tree.getroot()

    def _set_text(xpath, val):
        el = root.find(xpath)
        if el is not None:
            el.text = val

    _set_text("./ssl/enable", "false")
    _set_text("./ssl/termination", "true")
    _set_text("./admin_console/enable", "false")
    net_el = root.find("./net")
    if net_el is not None:
        proto_el = net_el.find("proto")
        if proto_el is None:
            proto_el = ET.SubElement(net_el, "proto")
            proto_el.set("type", "string")
        proto_el.text = "IPv4"
    _set_text("./net/listen", "loopback")
    _set_text("./user_interface/mode", "tabbed")

    wopi = root.find("./storage/wopi")
    if wopi is not None:
        wopi.set("allow", "true")
        ag = wopi.find("alias_groups")
        if ag is None:
            ag = ET.SubElement(wopi, "alias_groups")
        ag.set("mode", "groups")
        wopi_host_re = r"http://127\.0\.0\.1:8090"
        existing_hosts = {h.text.strip() for h in ag.findall(".//host") if h.text}
        if wopi_host_re not in existing_hosts:
            grp = ag.find("group")
            if grp is None:
                grp = ET.SubElement(ag, "group")
            h = ET.SubElement(grp, "host")
            h.set("allow", "true")
            h.text = wopi_host_re

    tmp = COOL_XML + ".isrbox.tmp"
    tree.write(tmp, encoding="utf-8", xml_declaration=True)
    shutil.copymode(COOL_XML, tmp)
    try:
        st = os.stat(COOL_XML)
        os.chown(tmp, st.st_uid, st.st_gid)
    except OSError:
        pass
    os.replace(tmp, COOL_XML)
    return True


def install_collabora_code():
    """Install official Collabora Online Development Edition (coolwsd + code-brand) via APT."""
    os.makedirs("/usr/share/keyrings", mode=0o755, exist_ok=True)
    keyring = "/usr/share/keyrings/collaboraonline-release-keyring.gpg"
    sources = "/etc/apt/sources.list.d/collaboraonline.sources"

    # 1. Fetch official Collabora signing keyring
    dl_ok = False
    for cmd in (
        ["curl", "-fsSL", "-o", keyring, "https://collaboraoffice.com/downloads/gpg/collaboraonline-release-keyring.gpg"],
        ["wget", "-qO", keyring, "https://collaboraoffice.com/downloads/gpg/collaboraonline-release-keyring.gpg"],
    ):
        if shutil.which(cmd[0]):
            r = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
            if r.returncode == 0 and os.path.isfile(keyring) and os.path.getsize(keyring) > 100:
                dl_ok = True
                break
    if not dl_ok:
        raise RuntimeError("Impossible de télécharger la clé GPG Collabora Online.")
    os.chmod(keyring, 0o644)

    # 2. Configure DEB822 APT source
    src_txt = (
        "Types: deb\n"
        "URIs: https://www.collaboraoffice.com/repos/CollaboraOnline/CODE-deb\n"
        "Suites: ./\n"
        f"Signed-By: {keyring}\n"
    )
    with open(sources, "w", encoding="utf-8") as f:
        f.write(src_txt)
    os.chmod(sources, 0o644)

    env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
    r_upd = subprocess.run(["apt-get", "update", "-qq"], env=env, capture_output=True, text=True, timeout=180)
    if r_upd.returncode != 0:
        raise RuntimeError(f"apt-get update failed: {(r_upd.stderr or r_upd.stdout)[-400:]}")

    r_ins = subprocess.run(
        ["apt-get", "install", "-y", "-qq", "coolwsd", "code-brand"],
        env=env, capture_output=True, text=True, timeout=600,
    )
    if r_ins.returncode != 0:
        raise RuntimeError(f"coolwsd installation failed: {(r_ins.stderr or r_ins.stdout)[-500:]}")

    # Install FR/EN/ES spellcheck dictionaries (best-effort, non-fatal)
    subprocess.run(
        ["apt-get", "install", "-y", "-qq", "collaboraoffice-dict-fr", "collaboraoffice-dict-en", "collaboraoffice-dict-es"],
        env=env, capture_output=True, text=True, timeout=240,
    )

    configure_coolwsd_xml()
    return apply_office_settings(enabled=True, read_only=load_config().get("read_only", False))


def apply_office_settings(enabled, read_only=False, max_file_mb=None):
    cur = load_config()
    cfg = save_config({
        "enabled": bool(enabled),
        "read_only": bool(read_only),
        "max_file_mb": cur["max_file_mb"] if max_file_mb is None else max_file_mb,
    })
    ensure_wopi_systemd_unit()
    if cfg["enabled"]:
        if not is_coolwsd_installed():
            raise RuntimeError("Collabora Online (coolwsd) n'est pas encore installé. Cliquez sur « Installer Collabora Online ».")
        configure_coolwsd_xml()
        ensure_apache_proxy()
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.run(["systemctl", "enable", WOPI_SERVICE, COOL_SERVICE], capture_output=True, timeout=20)
            r1 = subprocess.run(["systemctl", "restart", WOPI_SERVICE], capture_output=True, text=True, timeout=25)
            if r1.returncode != 0:
                raise RuntimeError(f"Failed to start {WOPI_SERVICE}: {(r1.stderr or r1.stdout)[-300:]}")
            r2 = subprocess.run(["systemctl", "restart", COOL_SERVICE], capture_output=True, text=True, timeout=45)
            if r2.returncode != 0:
                raise RuntimeError(f"Failed to start {COOL_SERVICE}: {(r2.stderr or r2.stdout)[-300:]}")
        _DISCOVERY_CACHE["ts"] = 0.0
    else:
        if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
            subprocess.run(["systemctl", "disable", "--now", WOPI_SERVICE], capture_output=True, timeout=20)
            if is_coolwsd_installed():
                subprocess.run(["systemctl", "disable", "--now", COOL_SERVICE], capture_output=True, timeout=30)
    return get_office_status()


# ==================== DISCOVERY & DIAGNOSTICS ====================

def fetch_discovery_actions(force=False):
    now = time.time()
    if not force and _DISCOVERY_CACHE["actions"] and (now - _DISCOVERY_CACHE["ts"]) < 60:
        return _DISCOVERY_CACHE["actions"]
    actions = {}
    conn = None
    try:
        conn = http.client.HTTPConnection("127.0.0.1", COOL_PORT, timeout=4)
        conn.request("GET", "/hosting/discovery", headers={"Host": "127.0.0.1", "X-Forwarded-Proto": "https"})
        resp = conn.getresponse()
        body = resp.read()
        if resp.status == 200 and body:
            root = ET.fromstring(body)
            for act in root.findall(".//action"):
                ext = (act.attrib.get("ext") or "").strip().lower()
                urlsrc = (act.attrib.get("urlsrc") or "").strip()
                name = (act.attrib.get("name") or "").strip().lower()
                if not ext or not urlsrc:
                    continue
                parsed = urllib.parse.urlsplit(urlsrc)
                path_only = parsed.path or ""
                if not path_only.startswith("/"):
                    path_only = "/" + path_only
                # Prefer 'edit' over 'view' if multiple actions exist for an ext
                if ext not in actions or name == "edit":
                    actions[ext] = path_only
            if actions:
                _DISCOVERY_CACHE["ts"] = now
                _DISCOVERY_CACHE["actions"] = actions
    except Exception:
        pass
    finally:
        if conn:
            try:
                conn.close()
            except Exception:
                pass
    return actions


def get_cool_action_path(ext):
    e = str(ext or "").strip().lower().lstrip(".")
    actions = fetch_discovery_actions()
    if e in actions:
        return actions[e]
    # Fallback to any discovered cool.html path
    for p in actions.values():
        if "cool.html" in p:
            return p
    return None


def _get_ram_info_mb():
    total, avail = 0, 0
    try:
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for ln in f:
                if ln.startswith("MemTotal:"):
                    total = int(ln.split()[1]) // 1024
                elif ln.startswith("MemAvailable:"):
                    avail = int(ln.split()[1]) // 1024
    except OSError:
        pass
    return total, avail


def get_office_status():
    cfg = load_config()
    installed = is_coolwsd_installed()
    cool_act = _is_unit_active(COOL_SERVICE) if installed else False
    wopi_act = _is_unit_active(WOPI_SERVICE)
    proxy_ok = check_apache_proxy_configured()
    actions = fetch_discovery_actions() if cool_act else {}
    ram_total, ram_avail = _get_ram_info_mb()
    return {
        "installed": installed,
        "enabled": bool(cfg.get("enabled", False)),
        "read_only": bool(cfg.get("read_only", False)),
        "max_file_mb": int(cfg.get("max_file_mb", 100)),
        "coolwsd_active": cool_act,
        "wopi_active": wopi_act,
        "ready": bool(cfg.get("enabled") and installed and cool_act and wopi_act and proxy_ok and bool(actions)),
        "proxy_configured": proxy_ok,
        "discovery_ok": bool(actions),
        "discovered_exts": len(actions),
        "ram_total_mb": ram_total,
        "ram_avail_mb": ram_avail,
        "supported_exts": sorted(SUPPORTED_OFFICE_EXTS),
    }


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


def _probe_get(host, port, path, use_tls=False, timeout=4):
    conn = None
    try:
        if use_tls:
            ctx = ssl._create_unverified_context()
            conn = http.client.HTTPSConnection(host, port, timeout=timeout, context=ctx)
        else:
            conn = http.client.HTTPConnection(host, port, timeout=timeout)
        conn.request("GET", path, headers={"Host": f"{host}:{port}"})
        resp = conn.getresponse()
        body = resp.read(2048)
        return {"ok": True, "status": resp.status, "reason": resp.reason, "bytes": len(body)}
    except Exception as e:
        return {"ok": False, "error": str(e)}
    finally:
        if conn:
            try:
                conn.close()
            except Exception:
                pass


def diagnose_office():
    st = get_office_status()
    web_port = _detect_apache_web_port()
    direct_disc = _probe_get("127.0.0.1", COOL_PORT, "/hosting/discovery", use_tls=False)
    apache_disc = _probe_get("127.0.0.1", web_port, "/hosting/discovery", use_tls=True)
    wopi_health = _probe_get("127.0.0.1", WOPI_PORT, "/wopi/health", use_tls=False)

    cfg_test = ""
    if shutil.which("apache2ctl"):
        try:
            r = subprocess.run(["apache2ctl", "configtest"], capture_output=True, text=True, timeout=10)
            cfg_test = ((r.stderr or "") + (r.stdout or "")).strip()[-300:]
        except Exception as e:
            cfg_test = str(e)

    def _journal(unit):
        if not shutil.which("journalctl"):
            return ""
        try:
            r = subprocess.run(["journalctl", "-u", unit, "-n", "18", "--no-pager", "-a"], capture_output=True, text=True, timeout=8)
            txt = re.sub(r"\x1b\[[0-9;]*[A-Za-z]", "", (r.stdout or ""))
            return txt.strip()[-2000:]
        except Exception as e:
            return str(e)

    return {
        **st,
        "web_port": web_port,
        "vhosts": _apache_site_conf_paths(),
        "direct_discovery": direct_disc,
        "apache_discovery": apache_disc,
        "wopi_health": wopi_health,
        "apache_configtest": cfg_test,
        "coolwsd_journal": _journal(COOL_SERVICE),
        "wopi_journal": _journal(WOPI_SERVICE),
    }
