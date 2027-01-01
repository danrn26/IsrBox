#!/usr/bin/env python3
"""
IsrBox Chat & Peer-to-Peer Server Federation Engine.

Supports:
- Local 1-to-1 DMs and Group Rooms (including Samba group rooms) between IsrBox users.
- Peer-to-peer signed HTTPS federation between paired IsrBox servers via 1-click
  `ISRBOX-PEER-...` pairing codes (HMAC-SHA256 + timestamp anti-replay, zero central server).
- Offline federation outbox with automatic retry via `isrbox-mail-queue.timer`.
- File & image attachments stored under `<data_dir>/.isrbox_chat/<username>/` owned by
  the sender so they count natively toward the unified Linux/Samba user quota.
- Reactions, replies, read receipts, search, and remote user directory discovery.
"""
import base64
import datetime
import hashlib
import hmac
import ipaddress
import json
import mimetypes
import os
import pwd
import re
import secrets
import shutil
import socket
import ssl
import time
import urllib.error
import urllib.parse
import urllib.request

APP_DIR = "/opt/samba-manager"
UPLOAD_TMP_DIR = f"{APP_DIR}/tmp"
SECRET_KEY_FILE = f"{APP_DIR}/config/chat_secret.key"
CHAT_CACHE_SUBDIR = ".isrbox_chat"
MAX_LOCAL_ATT_BYTES = 25 * 1024 * 1024   # 25 MB local chat attachment
MAX_FED_ATT_BYTES = 8 * 1024 * 1024      # 8 MB federated inline attachment
MAX_MSG_LEN = 16000
ALLOWED_REACTIONS = ("👍", "❤️", "😂", "🔥", "😮", "😢", "✅", "🙏", "🎉")

_TABLES_READY = False
_SAFE_USER_RE = re.compile(r"^[a-zA-Z0-9._-]{1,64}\Z")
_SAFE_SRV_RE = re.compile(r"^[a-zA-Z0-9._-]{4,64}\Z")


# ==================== CRYPTO HELPERS ====================

def _get_or_create_key():
    os.makedirs(os.path.dirname(SECRET_KEY_FILE), exist_ok=True)
    if os.path.isfile(SECRET_KEY_FILE):
        try:
            k = open(SECRET_KEY_FILE, "rb").read().strip()
            if len(k) >= 32:
                return k
        except Exception:
            pass
    k = secrets.token_bytes(32)
    fd = os.open(SECRET_KEY_FILE, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "wb") as f:
        f.write(k)
    return k


def _encrypt_secret(plain):
    if not plain:
        return ""
    try:
        import mail_helper as mh
        return "mh:" + mh.encrypt_secret(plain)
    except Exception:
        key = _get_or_create_key()
        raw = str(plain).encode("utf-8")
        nonce = secrets.token_bytes(16)
        ks = hashlib.sha256(key + nonce).digest()
        enc = bytes(b ^ ks[i % len(ks)] for i, b in enumerate(raw))
        return "x1:" + base64.urlsafe_b64encode(nonce + enc).decode("ascii")


def _decrypt_secret(blob):
    if not blob:
        return ""
    s = str(blob)
    if s.startswith("mh:"):
        try:
            import mail_helper as mh
            return mh.decrypt_secret(s[3:])
        except Exception:
            return ""
    if s.startswith("x1:"):
        try:
            key = _get_or_create_key()
            raw = base64.urlsafe_b64decode(s[3:].encode("ascii"))
            nonce, enc = raw[:16], raw[16:]
            ks = hashlib.sha256(key + nonce).digest()
            return bytes(b ^ ks[i % len(ks)] for i, b in enumerate(enc)).decode("utf-8")
        except Exception:
            return ""
    return s


def sign_federation_payload(shared_secret, timestamp_str, raw_body_bytes):
    key = str(shared_secret).encode("utf-8")
    msg = str(timestamp_str).encode("utf-8") + b"." + (raw_body_bytes if isinstance(raw_body_bytes, bytes) else str(raw_body_bytes).encode("utf-8"))
    return hmac.new(key, msg, hashlib.sha256).hexdigest()


def verify_federation_signature(shared_secret, timestamp_str, raw_body_bytes, sig_hex, max_skew_sec=300):
    if not shared_secret or not timestamp_str or not sig_hex:
        return False
    try:
        ts = int(str(timestamp_str).strip())
    except ValueError:
        return False
    if abs(int(time.time()) - ts) > int(max_skew_sec):
        return False
    expected = sign_federation_payload(shared_secret, str(ts), raw_body_bytes)
    return hmac.compare_digest(expected, str(sig_hex).strip().lower())


# ==================== SCHEMA ====================

def ensure_chat_tables(conn):
    global _TABLES_READY
    if _TABLES_READY:
        return
    with conn.cursor() as cur:
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_server_config (
                id TINYINT PRIMARY KEY DEFAULT 1,
                server_id VARCHAR(64) NOT NULL,
                display_name VARCHAR(120) NOT NULL DEFAULT '',
                public_url VARCHAR(255) NOT NULL DEFAULT '',
                federation_enabled TINYINT(1) NOT NULL DEFAULT 1,
                share_directory TINYINT(1) NOT NULL DEFAULT 1,
                allow_self_signed TINYINT(1) NOT NULL DEFAULT 1,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_peers (
                id INT AUTO_INCREMENT PRIMARY KEY,
                peer_server_id VARCHAR(64) UNIQUE NOT NULL,
                peer_name VARCHAR(120) NOT NULL DEFAULT '',
                peer_url VARCHAR(255) NOT NULL DEFAULT '',
                shared_secret_enc TEXT NOT NULL,
                enabled TINYINT(1) NOT NULL DEFAULT 1,
                last_seen_at DATETIME NULL DEFAULT NULL,
                last_status VARCHAR(255) NOT NULL DEFAULT '',
                directory_json LONGTEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_pairing_codes (
                token VARCHAR(64) PRIMARY KEY,
                secret_enc TEXT NOT NULL,
                created_by VARCHAR(64) NOT NULL DEFAULT '',
                expires_at DATETIME NOT NULL,
                used_at DATETIME NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_rooms (
                id INT AUTO_INCREMENT PRIMARY KEY,
                room_uid VARCHAR(96) UNIQUE NOT NULL,
                kind ENUM('dm','group') NOT NULL DEFAULT 'dm',
                name VARCHAR(120) NOT NULL DEFAULT '',
                description VARCHAR(255) NOT NULL DEFAULT '',
                created_by VARCHAR(160) NOT NULL DEFAULT '',
                is_federated TINYINT(1) NOT NULL DEFAULT 0,
                peer_id INT NOT NULL DEFAULT 0,
                samba_group VARCHAR(64) NOT NULL DEFAULT '',
                last_message_at DATETIME NULL DEFAULT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_members (
                room_id INT NOT NULL,
                member_addr VARCHAR(160) NOT NULL,
                display_name VARCHAR(120) NOT NULL DEFAULT '',
                is_remote TINYINT(1) NOT NULL DEFAULT 0,
                peer_id INT NOT NULL DEFAULT 0,
                role ENUM('owner','member') NOT NULL DEFAULT 'member',
                last_read_msg_id BIGINT NOT NULL DEFAULT 0,
                muted TINYINT(1) NOT NULL DEFAULT 0,
                joined_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (room_id, member_addr),
                INDEX idx_member_addr (member_addr)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_messages (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                msg_uid VARCHAR(64) UNIQUE NOT NULL,
                room_id INT NOT NULL,
                sender_addr VARCHAR(160) NOT NULL,
                sender_name VARCHAR(120) NOT NULL DEFAULT '',
                body MEDIUMTEXT NOT NULL,
                reply_to_id BIGINT NOT NULL DEFAULT 0,
                attachment_json TEXT,
                reactions_json TEXT,
                delivery_state ENUM('local','pending','delivered','failed') NOT NULL DEFAULT 'local',
                deleted TINYINT(1) NOT NULL DEFAULT 0,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_chat_room_msg (room_id, id)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS chat_federation_outbox (
                id BIGINT AUTO_INCREMENT PRIMARY KEY,
                peer_id INT NOT NULL,
                msg_id BIGINT NOT NULL DEFAULT 0,
                event_type VARCHAR(32) NOT NULL DEFAULT 'message',
                payload_json LONGTEXT NOT NULL,
                status ENUM('pending','sent','failed') NOT NULL DEFAULT 'pending',
                retries INT NOT NULL DEFAULT 0,
                next_try_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                last_error VARCHAR(255) NOT NULL DEFAULT '',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_outbox_pending (status, next_try_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
    _TABLES_READY = True


# ==================== SERVER IDENTITY & CONFIG ====================

def _detect_apache_web_endpoint():
    """Read actual IsrBox Apache VirtualHost port, scheme (https/http) and ServerName."""
    port = 8088
    scheme = "https"
    srv_name = ""
    conf = "/etc/apache2/sites-available/samba-manager.conf"
    try:
        if os.path.isfile(conf):
            txt = open(conf, "r", encoding="utf-8", errors="ignore").read()
            m_port = re.search(r"<VirtualHost\s+\*:(\d+)>", txt)
            if m_port:
                p = int(m_port.group(1))
                if 1 <= p <= 65535:
                    port = p
            if re.search(r"^\s*SSLEngine\s+off\b", txt, re.I | re.M):
                scheme = "http"
            elif not re.search(r"^\s*SSLEngine\s+on\b", txt, re.I | re.M):
                scheme = "http" if port == 80 else "https"
            m_sn = re.search(r"^\s*ServerName\s+(\S+)", txt, re.M)
            if m_sn:
                cand = m_sn.group(1).strip().lower()
                if cand and cand not in ("localhost", "_default_") and "." in cand:
                    srv_name = cand
    except Exception:
        pass
    return scheme, port, srv_name


def _format_endpoint_url(scheme, host, port):
    default_p = 443 if scheme == "https" else 80
    sfx = "" if int(port) == default_p else f":{int(port)}"
    return f"{scheme}://{host}{sfx}"


def _is_private_or_local_url(url):
    """Return True if url targets a private/NAT IP (RFC1918/loopback/link-local) or local-only hostname."""
    s = str(url or "").strip()
    if not s:
        return True
    try:
        host = (urllib.parse.urlparse(s).hostname or "").strip().lower()
    except Exception:
        return True
    if not host:
        return True
    if host in ("localhost",) or host.endswith((".local", ".lan", ".home", ".internal", ".arpa")):
        return True
    try:
        ip = ipaddress.ip_address(host)
        return bool(ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved)
    except ValueError:
        pass
    # Single-label hostname without dot (e.g. "svr222") is LAN-only
    return "." not in host


def _detect_default_public_url(conn):
    """Best-effort auto-detection of this IsrBox server's reachable URL (QuickConnect > domain > Apache ServerName > LAN IP)."""
    # 1) QuickConnect active client URL
    try:
        qc_file = "/var/lib/isrbox-quickconnect/client.json"
        if os.path.isfile(qc_file):
            qc = json.load(open(qc_file, "r", encoding="utf-8"))
            if qc.get("active") and qc.get("public_url"):
                return str(qc["public_url"]).rstrip("/")
    except Exception:
        pass
    # 2) Configured domain + real Apache VirtualHost port/scheme
    try:
        scheme, port, apache_sn = _detect_apache_web_endpoint()
        with conn.cursor() as cur:
            cur.execute("SELECT k, v FROM settings WHERE k IN ('public_domain', 'security_mode')")
            st = {r["k"]: r["v"] for r in cur.fetchall()}
        dom = str(st.get("public_domain") or "").strip()
        if not dom:
            try:
                sm = json.loads(st.get("security_mode") or "{}")
                dom = str(sm.get("domain") or "").strip()
            except Exception:
                dom = ""
        if not dom and apache_sn and not apache_sn.endswith(".local"):
            dom = apache_sn
        if dom:
            return _format_endpoint_url(scheme, dom, port)
        # 3) LAN IP fallback with real Apache port
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("1.1.1.1", 80))
            ip = s.getsockname()[0]
        finally:
            s.close()
        if ip and not ip.startswith("127."):
            return _format_endpoint_url(scheme, ip, port)
    except Exception:
        pass
    return ""


def get_server_config(conn):
    ensure_chat_tables(conn)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM chat_server_config WHERE id=1")
        row = cur.fetchone()
        if not row:
            host = re.sub(r"[^a-zA-Z0-9._-]", "", socket.gethostname() or "isrbox").lower()[:24] or "isrbox"
            srv_id = f"{host}-{secrets.token_hex(4)}"
            pub_url = _detect_default_public_url(conn)
            cur.execute(
                "INSERT INTO chat_server_config (id, server_id, display_name, public_url, federation_enabled, share_directory, allow_self_signed) "
                "VALUES (1, %s, %s, %s, 1, 1, 1)",
                (srv_id, socket.gethostname() or "IsrBox", pub_url),
            )
            cur.execute("SELECT * FROM chat_server_config WHERE id=1")
            row = cur.fetchone()
    # Auto-populate public_url if still empty
    if not row.get("public_url"):
        det = _detect_default_public_url(conn)
        if det:
            with conn.cursor() as cur:
                cur.execute("UPDATE chat_server_config SET public_url=%s WHERE id=1", (det,))
            row["public_url"] = det
    pub_clean = str(row.get("public_url") or "").rstrip("/")
    return {
        "server_id": str(row["server_id"]),
        "display_name": str(row.get("display_name") or socket.gethostname() or "IsrBox"),
        "public_url": pub_clean,
        "federation_enabled": bool(row.get("federation_enabled", 1)),
        "share_directory": bool(row.get("share_directory", 1)),
        "allow_self_signed": bool(row.get("allow_self_signed", 1)),
        "is_nat_mode": _is_private_or_local_url(pub_clean),
    }


def save_server_config(conn, payload):
    ensure_chat_tables(conn)
    cur_cfg = get_server_config(conn)
    d = payload if isinstance(payload, dict) else json.loads(payload or "{}")
    disp = str(d.get("display_name", cur_cfg["display_name"])).strip()[:100] or cur_cfg["display_name"]
    pub_url = str(d.get("public_url", cur_cfg["public_url"])).strip().rstrip("/")[:240]
    if pub_url and not re.match(r"^https?://[a-zA-Z0-9._:\-\[\]]+(/[^\s]*)?\Z", pub_url):
        raise RuntimeError("URL publique invalide (doit commencer par https:// ou http://).")
    fed_en = 1 if bool(d.get("federation_enabled", cur_cfg["federation_enabled"])) else 0
    sh_dir = 1 if bool(d.get("share_directory", cur_cfg["share_directory"])) else 0
    allow_ss = 1 if bool(d.get("allow_self_signed", cur_cfg["allow_self_signed"])) else 0
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE chat_server_config SET display_name=%s, public_url=%s, federation_enabled=%s, share_directory=%s, allow_self_signed=%s WHERE id=1",
            (disp, pub_url, fed_en, sh_dir, allow_ss),
        )
    return get_server_config(conn)


def _list_local_users(conn):
    with conn.cursor() as cur:
        cur.execute("SELECT username FROM smb_users ORDER BY username ASC")
        return [str(r["username"]) for r in cur.fetchall() if r.get("username")]


def _canonical_dm_uid(addr_a, addr_b):
    pair = sorted([str(addr_a).strip().lower(), str(addr_b).strip().lower()])
    digest = hashlib.sha256(f"{pair[0]}|{pair[1]}".encode("utf-8")).hexdigest()[:24]
    return f"dm_{digest}"


def _format_local_addr(username, srv_id):
    return f"{username}@{srv_id}"


def _parse_addr(addr, local_srv_id):
    s = str(addr or "").strip()
    if "@" in s:
        u, srv = s.split("@", 1)
        return u.strip(), srv.strip(), (srv.strip() != local_srv_id)
    return s, local_srv_id, False


# ==================== HTTP FEDERATION CLIENT ====================

def _http_post_federation(peer_url, peer_server_id, shared_secret, local_server_id, payload_obj, allow_self_signed=True, timeout=12):
    url = peer_url.rstrip("/") + "/api/chat_federation.php"
    raw = json.dumps(payload_obj, ensure_ascii=False).encode("utf-8")
    ts = str(int(time.time()))
    sig = sign_federation_payload(shared_secret, ts, raw)
    req = urllib.request.Request(
        url,
        data=raw,
        method="POST",
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "IsrBox-Chat-Federation/1.0",
            "X-IsrBox-Peer": local_server_id,
            "X-IsrBox-Timestamp": ts,
            "X-IsrBox-Signature": sig,
        },
    )
    ctx = None
    if url.lower().startswith("https://"):
        if allow_self_signed:
            ctx = ssl._create_unverified_context()
            if hasattr(ssl, "OP_LEGACY_SERVER_CONNECT"):
                ctx.options |= ssl.OP_LEGACY_SERVER_CONNECT
        else:
            ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            txt = resp.read().decode("utf-8", errors="replace")
            dec = json.loads(txt) if txt.strip().startswith("{") else {"ok": False, "error": txt[:200]}
            return resp.status, dec
    except urllib.error.HTTPError as he:
        body = ""
        try:
            body = he.read().decode("utf-8", errors="replace")
            dec = json.loads(body)
            return he.code, dec
        except Exception:
            return he.code, {"ok": False, "error": f"HTTP {he.code}: {body[:160]}"}
    except Exception as e:
        msg = str(e)
        if "RECORD_LAYER_FAILURE" in msg or "WRONG_VERSION_NUMBER" in msg or "TLSV1_ALERT" in msg:
            msg = (
                f"Erreur TLS ({msg}) — le port cible ne répond pas en HTTPS. "
                f"Vérifiez l'URL publique du serveur distant (ajoutez le port ex. :8088 ou :8443 si IsrBox n'est pas sur 443, "
                f"ou utilisez son nom de domaine HTTPS / http://)."
            )
        return 0, {"ok": False, "error": msg}


# ==================== PAIRING & PEERS (ADMIN) ====================

def create_pairing_code(conn, admin_user):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    if not cfg["public_url"]:
        raise RuntimeError("Configurez d'abord l'URL publique HTTPS de ce serveur avant de générer un code d'appairage.")
    token = secrets.token_hex(16)
    secret = secrets.token_urlsafe(32)
    exp = (datetime.datetime.now() + datetime.timedelta(minutes=30)).strftime("%Y-%m-%d %H:%M:%S")
    with conn.cursor() as cur:
        cur.execute("DELETE FROM chat_pairing_codes WHERE expires_at < NOW() OR used_at IS NOT NULL")
        cur.execute(
            "INSERT INTO chat_pairing_codes (token, secret_enc, created_by, expires_at) VALUES (%s, %s, %s, %s)",
            (token, _encrypt_secret(secret), str(admin_user or "admin"), exp),
        )
    bundle = {
        "v": 1,
        "url": cfg["public_url"],
        "sid": cfg["server_id"],
        "name": cfg["display_name"],
        "tok": token,
        "sec": secret,
    }
    code = "ISRBOX-PEER-" + base64.urlsafe_b64encode(json.dumps(bundle, separators=(",", ":")).encode("utf-8")).decode("ascii")
    return {"ok": True, "code": code, "expires_at": exp, "public_url": cfg["public_url"]}


def accept_pairing_code_outbound(conn, code_str, override_url=""):
    """Server B pastes Server A's ISRBOX-PEER-... code and performs mutual signed handshake."""
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    if not cfg["public_url"]:
        raise RuntimeError("Configurez d'abord l'URL publique HTTPS de CE serveur avant d'appairer un serveur distant.")
    raw_code = str(code_str or "").strip()
    if not raw_code.startswith("ISRBOX-PEER-"):
        raise RuntimeError("Code d'appairage invalide (doit commencer par ISRBOX-PEER-).")
    try:
        b64 = raw_code[len("ISRBOX-PEER-"):].strip()
        pad = "=" * ((4 - len(b64) % 4) % 4)
        bundle = json.loads(base64.urlsafe_b64decode((b64 + pad).encode("ascii")).decode("utf-8"))
    except Exception:
        raise RuntimeError("Code d'appairage corrompu ou illisible.")

    a_url = str(override_url or "").strip().rstrip("/") or str(bundle.get("url") or "").strip().rstrip("/")
    if a_url and not re.match(r"^https?://[a-zA-Z0-9._:\-\[\]]+(/[^\s]*)?\Z", a_url):
        raise RuntimeError("URL du serveur distant invalide (doit commencer par https:// ou http://).")
    a_sid = str(bundle.get("sid") or "").strip()
    a_name = str(bundle.get("name") or a_sid).strip()[:120]
    tok = str(bundle.get("tok") or "").strip()
    secret = str(bundle.get("sec") or "").strip()
    if not a_url or not a_sid or not tok or not secret:
        raise RuntimeError("Code d'appairage incomplet.")
    if a_sid == cfg["server_id"]:
        raise RuntimeError("Impossible d'appairer ce serveur avec lui-même.")

    local_dir = _list_local_users(conn) if cfg["share_directory"] else []
    payload = {
        "action": "pair_accept",
        "token": tok,
        "peer_server_id": cfg["server_id"],
        "peer_name": cfg["display_name"],
        "peer_url": cfg["public_url"],
        "directory": local_dir,
    }
    status, resp = _http_post_federation(
        a_url, a_sid, secret, cfg["server_id"], payload, allow_self_signed=cfg["allow_self_signed"], timeout=15
    )
    if not resp.get("ok"):
        raise RuntimeError(f"Échec appairage avec {a_url} : {resp.get('error') or f'HTTP {status}'}")

    remote_name = str(resp.get("display_name") or a_name)[:120]
    remote_dir = resp.get("directory") if isinstance(resp.get("directory"), list) else []
    with conn.cursor() as cur:
        cur.execute(
            """INSERT INTO chat_peers (peer_server_id, peer_name, peer_url, shared_secret_enc, enabled, last_seen_at, last_status, directory_json)
               VALUES (%s, %s, %s, %s, 1, NOW(), 'Appairé', %s)
               ON DUPLICATE KEY UPDATE
                 peer_name=VALUES(peer_name), peer_url=VALUES(peer_url), shared_secret_enc=VALUES(shared_secret_enc),
                 enabled=1, last_seen_at=NOW(), last_status='Appairé', directory_json=VALUES(directory_json)""",
            (a_sid, remote_name, a_url, _encrypt_secret(secret), json.dumps(remote_dir, ensure_ascii=False)),
        )
    return {"ok": True, "peer_server_id": a_sid, "peer_name": remote_name, "peer_url": a_url, "remote_users": len(remote_dir)}


def list_peers(conn, include_secret=False):
    ensure_chat_tables(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, peer_server_id, peer_name, peer_url, enabled, "
            "DATE_FORMAT(last_seen_at, '%Y-%m-%d %H:%i') AS last_seen, last_status, directory_json, shared_secret_enc "
            "FROM chat_peers ORDER BY peer_name ASC, id ASC"
        )
        rows = cur.fetchall()
    out = []
    for r in rows:
        try:
            d_list = json.loads(r.get("directory_json") or "[]")
            if not isinstance(d_list, list):
                d_list = []
        except Exception:
            d_list = []
        item = {
            "id": int(r["id"]),
            "peer_server_id": str(r["peer_server_id"]),
            "peer_name": str(r["peer_name"] or r["peer_server_id"]),
            "peer_url": str(r["peer_url"]),
            "is_private_peer": _is_private_or_local_url(r["peer_url"]),
            "enabled": bool(r["enabled"]),
            "last_seen": str(r.get("last_seen") or ""),
            "last_status": str(r.get("last_status") or ""),
            "users": d_list,
        }
        if include_secret:
            item["shared_secret"] = _decrypt_secret(r.get("shared_secret_enc"))
        out.append(item)
    return out


def toggle_peer(conn, peer_id, enabled):
    ensure_chat_tables(conn)
    with conn.cursor() as cur:
        cur.execute("UPDATE chat_peers SET enabled=%s WHERE id=%s", (1 if enabled else 0, int(peer_id)))
    return {"ok": True}


def delete_peer(conn, peer_id):
    ensure_chat_tables(conn)
    pid = int(peer_id)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM chat_federation_outbox WHERE peer_id=%s", (pid,))
        cur.execute("DELETE FROM chat_peers WHERE id=%s", (pid,))
    return {"ok": True}


def ping_and_sync_peer(conn, peer_id):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM chat_peers WHERE id=%s", (int(peer_id),))
        peer = cur.fetchone()
    if not peer:
        raise RuntimeError("Serveur pair introuvable.")
    # If this server is public and the peer is on a private NAT IP, direct outbound push cannot reach it.
    if _is_private_or_local_url(peer["peer_url"]) and not _is_private_or_local_url(cfg["public_url"]):
        try:
            d_list = json.loads(peer.get("directory_json") or "[]")
        except Exception:
            d_list = []
        return {
            "ok": True,
            "peer_name": str(peer.get("peer_name") or peer["peer_server_id"]),
            "users": d_list if isinstance(d_list, list) else [],
            "detail": "Serveur NAT privé — la synchronisation s'effectue automatiquement depuis ce serveur (NAT Pull).",
        }
    secret = _decrypt_secret(peer["shared_secret_enc"])
    local_dir = _list_local_users(conn) if cfg["share_directory"] else []
    status, resp = _http_post_federation(
        peer["peer_url"],
        peer["peer_server_id"],
        secret,
        cfg["server_id"],
        {"action": "ping", "peer_name": cfg["display_name"], "peer_url": cfg["public_url"], "directory": local_dir},
        allow_self_signed=cfg["allow_self_signed"],
        timeout=12,
    )
    if resp.get("ok"):
        r_dir = resp.get("directory") if isinstance(resp.get("directory"), list) else []
        r_name = str(resp.get("display_name") or peer["peer_name"])[:120]
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE chat_peers SET peer_name=%s, last_seen_at=NOW(), last_status=%s, directory_json=%s WHERE id=%s",
                (r_name, f"OK ({len(r_dir)} utilisateur(s))", json.dumps(r_dir, ensure_ascii=False), int(peer_id)),
            )
        pulled = 0
        try:
            pr = pull_from_peers(conn, peer_id=int(peer_id), force_all=True, limit=40)
            pulled = int(pr.get("pulled", 0))
        except Exception:
            pass
        extra = f" · {pulled} événement(s) récupéré(s)" if pulled > 0 else ""
        return {"ok": True, "peer_name": r_name, "users": r_dir, "pulled": pulled, "detail": f"Connecté ({len(r_dir)} utilisateur(s)){extra}"}
    err = str(resp.get("error") or f"HTTP {status}")[:240]
    with conn.cursor() as cur:
        cur.execute("UPDATE chat_peers SET last_status=%s WHERE id=%s", (f"Erreur: {err[:200]}", int(peer_id)))
    return {"ok": False, "error": err}


def get_admin_overview(conn):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    peers = list_peers(conn)
    with conn.cursor() as cur:
        cur.execute("SELECT COUNT(*) AS c FROM chat_rooms")
        rooms_cnt = int((cur.fetchone() or {}).get("c", 0))
        cur.execute("SELECT COUNT(*) AS c FROM chat_messages WHERE deleted=0")
        msgs_cnt = int((cur.fetchone() or {}).get("c", 0))
        cur.execute("SELECT COUNT(*) AS c FROM chat_federation_outbox WHERE status='pending'")
        outbox_pending = int((cur.fetchone() or {}).get("c", 0))
        cur.execute("SELECT COUNT(*) AS c FROM chat_federation_outbox WHERE status='failed'")
        outbox_failed = int((cur.fetchone() or {}).get("c", 0))
    return {
        "ok": True,
        "config": cfg,
        "peers": peers,
        "stats": {
            "rooms": rooms_cnt,
            "messages": msgs_cnt,
            "outbox_pending": outbox_pending,
            "outbox_failed": outbox_failed,
        },
    }


def _ack_peer_outbox_ids(conn, pid, ack_ids):
    clean_ids = []
    for raw_i in (ack_ids or []):
        try:
            v = int(raw_i)
            if v > 0:
                clean_ids.append(v)
        except Exception:
            pass
    if not clean_ids:
        return 0
    clean_ids = clean_ids[:100]
    ph = ",".join(["%s"] * len(clean_ids))
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT id, msg_id FROM chat_federation_outbox WHERE peer_id=%s AND id IN ({ph})",
            [int(pid)] + clean_ids,
        )
        rows = cur.fetchall()
        if not rows:
            return 0
        valid_ids = [int(r["id"]) for r in rows]
        msg_ids = [int(r["msg_id"]) for r in rows if int(r.get("msg_id") or 0) > 0]
        ph_v = ",".join(["%s"] * len(valid_ids))
        cur.execute(
            f"UPDATE chat_federation_outbox SET status='sent', last_error='' WHERE peer_id=%s AND id IN ({ph_v})",
            [int(pid)] + valid_ids,
        )
        if msg_ids:
            ph_m = ",".join(["%s"] * len(msg_ids))
            cur.execute(
                f"UPDATE chat_messages SET delivery_state='delivered' WHERE id IN ({ph_m})",
                msg_ids,
            )
    return len(valid_ids)


# ==================== INBOUND FEDERATION RECEIVER ====================

def handle_inbound_federation(conn, peer_header, ts_header, sig_header, raw_body_str):
    """Validate and process an inbound signed HTTPS federation request from another IsrBox."""
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    if not cfg["federation_enabled"]:
        return {"ok": False, "error": "Federation disabled on this server."}

    raw_bytes = raw_body_str.encode("utf-8") if isinstance(raw_body_str, str) else raw_body_str
    try:
        data = json.loads(raw_bytes.decode("utf-8"))
    except Exception:
        return {"ok": False, "error": "Invalid JSON body."}
    if not isinstance(data, dict):
        return {"ok": False, "error": "Invalid payload."}

    action = str(data.get("action") or "").strip()

    # 1) Mutual pairing acceptance (authenticated by one-time pairing token + secret)
    if action == "pair_accept":
        tok = str(data.get("token") or "").strip()
        p_sid = str(data.get("peer_server_id") or "").strip()
        p_name = str(data.get("peer_name") or p_sid).strip()[:120]
        p_url = str(data.get("peer_url") or "").strip().rstrip("/")[:240]
        p_dir = data.get("directory") if isinstance(data.get("directory"), list) else []
        if not tok or not _SAFE_SRV_RE.match(p_sid) or not p_url.startswith(("https://", "http://")):
            return {"ok": False, "error": "Invalid pairing parameters."}
        with conn.cursor() as cur:
            cur.execute("SELECT * FROM chat_pairing_codes WHERE token=%s AND used_at IS NULL AND expires_at >= NOW()", (tok,))
            prow = cur.fetchone()
        if not prow:
            return {"ok": False, "error": "Pairing code invalid or expired."}
        secret = _decrypt_secret(prow["secret_enc"])
        if not verify_federation_signature(secret, ts_header, raw_bytes, sig_header):
            return {"ok": False, "error": "Invalid signature."}
        with conn.cursor() as cur:
            cur.execute("UPDATE chat_pairing_codes SET used_at=NOW() WHERE token=%s", (tok,))
            cur.execute(
                """INSERT INTO chat_peers (peer_server_id, peer_name, peer_url, shared_secret_enc, enabled, last_seen_at, last_status, directory_json)
                   VALUES (%s, %s, %s, %s, 1, NOW(), 'Appairé', %s)
                   ON DUPLICATE KEY UPDATE
                     peer_name=VALUES(peer_name), peer_url=VALUES(peer_url), shared_secret_enc=VALUES(shared_secret_enc),
                     enabled=1, last_seen_at=NOW(), last_status='Appairé', directory_json=VALUES(directory_json)""",
                (p_sid, p_name, p_url, _encrypt_secret(secret), json.dumps(p_dir, ensure_ascii=False)),
            )
        local_dir = _list_local_users(conn) if cfg["share_directory"] else []
        return {
            "ok": True,
            "server_id": cfg["server_id"],
            "display_name": cfg["display_name"],
            "directory": local_dir,
        }

    # 2) All other events require an existing enabled peer in chat_peers
    p_sid = str(peer_header or "").strip()
    if not p_sid:
        return {"ok": False, "error": "Missing peer header."}
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM chat_peers WHERE peer_server_id=%s", (p_sid,))
        peer = cur.fetchone()
    if not peer or not peer.get("enabled"):
        return {"ok": False, "error": "Unknown or disabled peer."}
    secret = _decrypt_secret(peer["shared_secret_enc"])
    if not verify_federation_signature(secret, ts_header, raw_bytes, sig_header):
        return {"ok": False, "error": "Signature verification failed."}

    pid = int(peer["id"])
    st_label = "Connecté (NAT Pull)" if action in ("pull", "pull_ack") else "Connecté"
    with conn.cursor() as cur:
        cur.execute("UPDATE chat_peers SET last_seen_at=NOW(), last_status=%s WHERE id=%s", (st_label, pid))

    if action == "ping":
        r_dir = data.get("directory") if isinstance(data.get("directory"), list) else None
        r_name = str(data.get("peer_name") or peer["peer_name"])[:120]
        r_url = str(data.get("peer_url") or "").strip().rstrip("/")[:240]
        with conn.cursor() as cur:
            if r_dir is not None and r_url.startswith(("https://", "http://")):
                cur.execute(
                    "UPDATE chat_peers SET peer_name=%s, peer_url=%s, directory_json=%s WHERE id=%s",
                    (r_name, r_url, json.dumps(r_dir, ensure_ascii=False), pid),
                )
            elif r_dir is not None:
                cur.execute(
                    "UPDATE chat_peers SET peer_name=%s, directory_json=%s WHERE id=%s",
                    (r_name, json.dumps(r_dir, ensure_ascii=False), pid),
                )
        local_dir = _list_local_users(conn) if cfg["share_directory"] else []
        return {"ok": True, "server_id": cfg["server_id"], "display_name": cfg["display_name"], "directory": local_dir}

    if action == "pull_ack":
        acked = _ack_peer_outbox_ids(conn, pid, data.get("ack_ids"))
        return {"ok": True, "acked": acked}

    if action == "pull":
        # Acknowledge any previously pulled events first
        _ack_peer_outbox_ids(conn, pid, data.get("ack_ids"))
        # Optional opportunistic directory/name refresh
        r_dir = data.get("directory") if isinstance(data.get("directory"), list) else None
        r_name = str(data.get("peer_name") or peer["peer_name"])[:120]
        if r_dir is not None:
            with conn.cursor() as cur:
                cur.execute(
                    "UPDATE chat_peers SET peer_name=%s, directory_json=%s WHERE id=%s",
                    (r_name, json.dumps(r_dir, ensure_ascii=False), pid),
                )
        lim = max(0, min(50, int(data.get("limit") or 30)))
        events = []
        if lim > 0:
            with conn.cursor() as cur:
                cur.execute(
                    """SELECT id, event_type, payload_json
                       FROM chat_federation_outbox
                       WHERE peer_id=%s
                         AND (status='pending' OR (status='failed' AND created_at >= DATE_SUB(NOW(), INTERVAL 7 DAY)))
                       ORDER BY id ASC
                       LIMIT %s""",
                    (pid, lim),
                )
                for erow in cur.fetchall():
                    try:
                        pl = json.loads(erow["payload_json"])
                    except Exception:
                        continue
                    events.append({
                        "id": int(erow["id"]),
                        "event_type": str(erow["event_type"]),
                        "payload": pl,
                    })
        resp_out = {
            "ok": True,
            "server_id": cfg["server_id"],
            "display_name": cfg["display_name"],
            "events": events,
        }
        if data.get("want_directory"):
            resp_out["directory"] = _list_local_users(conn) if cfg["share_directory"] else []
        return resp_out

    if action == "message":
        return _receive_federated_message(conn, cfg, peer, data)
    if action == "reaction":
        return _receive_federated_reaction(conn, data)
    if action == "delete":
        return _receive_federated_delete(conn, data)
    return {"ok": False, "error": "Unsupported federation action."}


def _receive_federated_message(conn, cfg, peer, data):
    pid = int(peer["id"])
    p_sid = str(peer["peer_server_id"])
    p_name = str(peer["peer_name"] or p_sid)
    room_uid = str(data.get("room_uid") or "").strip()[:90]
    kind = "group" if str(data.get("room_kind") or "dm") == "group" else "dm"
    room_name = str(data.get("room_name") or "").strip()[:120]
    msg_uid = str(data.get("msg_uid") or "").strip()[:60]
    sender_user = str(data.get("sender_user") or "").strip()
    body = str(data.get("body") or "")[:MAX_MSG_LEN]
    recipients = data.get("recipients") if isinstance(data.get("recipients"), list) else []
    att_in = data.get("attachment") if isinstance(data.get("attachment"), dict) else None

    if not room_uid or not msg_uid or not _SAFE_USER_RE.match(sender_user):
        return {"ok": False, "error": "Invalid message fields."}

    # Deduplicate on retry
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM chat_messages WHERE msg_uid=%s", (msg_uid,))
        if cur.fetchone():
            return {"ok": True, "dedup": True}

    local_users = set(_list_local_users(conn))
    valid_locals = [str(u).strip() for u in recipients if str(u).strip() in local_users]
    if not valid_locals:
        return {"ok": False, "error": "No valid local recipient found on this server."}

    sender_addr = f"{sender_user}@{p_sid}"
    sender_disp = f"{sender_user} ({p_name})"

    with conn.cursor() as cur:
        cur.execute("SELECT id FROM chat_rooms WHERE room_uid=%s", (room_uid,))
        rrow = cur.fetchone()
        if rrow:
            room_id = int(rrow["id"])
        else:
            cur.execute(
                "INSERT INTO chat_rooms (room_uid, kind, name, created_by, is_federated, peer_id, last_message_at) "
                "VALUES (%s, %s, %s, %s, 1, %s, NOW())",
                (room_uid, kind, room_name if kind == "group" else sender_disp, sender_addr, pid),
            )
            room_id = cur.lastrowid

        # Ensure sender & local recipients are room members
        cur.execute(
            "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
            "VALUES (%s, %s, %s, 1, %s, 'member')",
            (room_id, sender_addr, sender_disp, pid),
        )
        for lu in valid_locals:
            cur.execute(
                "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
                "VALUES (%s, %s, %s, 0, 0, 'member')",
                (room_id, lu, lu),
            )

        att_saved = None
        if att_in and att_in.get("data_b64") and att_in.get("name"):
            try:
                raw_att = base64.b64decode(str(att_in["data_b64"]).encode("ascii"))
                if 0 < len(raw_att) <= MAX_FED_ATT_BYTES:
                    att_saved = _store_chat_attachment_bytes(
                        conn, valid_locals[0], str(att_in["name"]), raw_att, str(att_in.get("mime") or "")
                    )
            except Exception:
                att_saved = None

        cur.execute(
            "INSERT INTO chat_messages (msg_uid, room_id, sender_addr, sender_name, body, attachment_json, reactions_json, delivery_state) "
            "VALUES (%s, %s, %s, %s, %s, %s, '{}', 'delivered')",
            (msg_uid, room_id, sender_addr, sender_disp, body, json.dumps(att_saved, ensure_ascii=False) if att_saved else None),
        )
        cur.execute("UPDATE chat_rooms SET last_message_at=NOW() WHERE id=%s", (room_id,))

    return {"ok": True}


def _receive_federated_reaction(conn, data):
    msg_uid = str(data.get("msg_uid") or "").strip()
    emoji = str(data.get("emoji") or "").strip()
    actor = str(data.get("actor_addr") or "").strip()
    if not msg_uid or emoji not in ALLOWED_REACTIONS or not actor:
        return {"ok": False, "error": "Invalid reaction."}
    with conn.cursor() as cur:
        cur.execute("SELECT id, reactions_json FROM chat_messages WHERE msg_uid=%s", (msg_uid,))
        row = cur.fetchone()
        if not row:
            return {"ok": True}
        rx = _toggle_reaction_dict(row.get("reactions_json"), emoji, actor)
        cur.execute("UPDATE chat_messages SET reactions_json=%s WHERE id=%s", (json.dumps(rx, ensure_ascii=False), int(row["id"])))
    return {"ok": True}


def _receive_federated_delete(conn, data):
    msg_uid = str(data.get("msg_uid") or "").strip()
    actor = str(data.get("actor_addr") or "").strip()
    if not msg_uid or not actor:
        return {"ok": False, "error": "Invalid delete."}
    with conn.cursor() as cur:
        cur.execute("UPDATE chat_messages SET deleted=1, body='', attachment_json=NULL WHERE msg_uid=%s AND sender_addr=%s", (msg_uid, actor))
    return {"ok": True}


# ==================== OUTBOX DELIVERY ====================

def _queue_and_deliver_event(conn, peer_id, msg_id, event_type, payload_obj):
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO chat_federation_outbox (peer_id, msg_id, event_type, payload_json, status, retries, next_try_at) "
            "VALUES (%s, %s, %s, %s, 'pending', 0, NOW())",
            (int(peer_id), int(msg_id or 0), event_type, json.dumps(payload_obj, ensure_ascii=False)),
        )
        oid = cur.lastrowid
    return _deliver_single_outbox(conn, oid)


def _deliver_single_outbox(conn, outbox_id):
    cfg = get_server_config(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT o.*, p.peer_server_id, p.peer_url, p.shared_secret_enc, p.enabled AS peer_enabled "
            "FROM chat_federation_outbox o LEFT JOIN chat_peers p ON p.id=o.peer_id WHERE o.id=%s",
            (int(outbox_id),),
        )
        row = cur.fetchone()
    if not row:
        return False
    if not row.get("peer_enabled") or not row.get("peer_url"):
        with conn.cursor() as cur:
            cur.execute("UPDATE chat_federation_outbox SET status='failed', last_error='Peer disabled or missing' WHERE id=%s", (int(outbox_id),))
        return False

    # If this server is public and the peer is on a private/NAT address, do not block trying to push;
    # keep pending so the NAT peer pulls it via outbound HTTPS (NAT Pull Sync).
    if _is_private_or_local_url(row["peer_url"]) and not _is_private_or_local_url(cfg["public_url"]):
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE chat_federation_outbox SET status='pending', last_error='En attente NAT Pull', "
                "next_try_at=DATE_ADD(NOW(), INTERVAL 15 MINUTE) WHERE id=%s",
                (int(outbox_id),),
            )
        return False

    secret = _decrypt_secret(row["shared_secret_enc"])
    payload = json.loads(row["payload_json"])
    status, resp = _http_post_federation(
        row["peer_url"], row["peer_server_id"], secret, cfg["server_id"], payload,
        allow_self_signed=cfg["allow_self_signed"], timeout=10,
    )
    if resp.get("ok"):
        with conn.cursor() as cur:
            cur.execute("UPDATE chat_federation_outbox SET status='sent', last_error='' WHERE id=%s", (int(outbox_id),))
            cur.execute("UPDATE chat_peers SET last_seen_at=NOW(), last_status='Connecté' WHERE id=%s", (int(row["peer_id"]),))
            if int(row.get("msg_id") or 0) > 0:
                cur.execute("UPDATE chat_messages SET delivery_state='delivered' WHERE id=%s", (int(row["msg_id"]),))
        return True

    retries = int(row.get("retries") or 0) + 1
    next_status = "failed" if retries >= 12 else "pending"
    backoff_min = min(30, retries * 2)
    err = str(resp.get("error") or f"HTTP {status}")[:240]
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE chat_federation_outbox SET status=%s, retries=%s, last_error=%s, "
            "next_try_at=DATE_ADD(NOW(), INTERVAL %s MINUTE) WHERE id=%s",
            (next_status, retries, err, backoff_min, int(outbox_id)),
        )
        if int(row.get("msg_id") or 0) > 0 and next_status == "failed":
            cur.execute("UPDATE chat_messages SET delivery_state='failed' WHERE id=%s", (int(row["msg_id"]),))
    return False


def _select_pullable_peers(conn, cfg, peer_id=0, force_all=False):
    with conn.cursor() as cur:
        if int(peer_id or 0) > 0:
            cur.execute("SELECT * FROM chat_peers WHERE id=%s AND enabled=1", (int(peer_id),))
        else:
            cur.execute("SELECT * FROM chat_peers WHERE enabled=1 ORDER BY id ASC")
        peers = cur.fetchall()
    local_is_nat = _is_private_or_local_url(cfg["public_url"])
    targets = []
    for p in peers:
        purl = str(p.get("peer_url") or "").strip()
        if not purl:
            continue
        peer_is_priv = _is_private_or_local_url(purl)
        # Never try to pull from a private peer if we are a public server
        if peer_is_priv and not local_is_nat:
            continue
        # Automatic NAT Pull: pull from reachable public peers when local is behind NAT (or all peers if forced)
        if force_all or local_is_nat:
            targets.append(p)
    return targets


def pull_from_peers(conn, peer_id=0, force_all=False, limit=30):
    """Outbound HTTPS pull for NAT/private-IP IsrBox servers to fetch queued events from paired servers."""
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    if not cfg["federation_enabled"]:
        return {"ok": True, "pulled": 0, "peers_polled": 0, "has_targets": False}

    targets = _select_pullable_peers(conn, cfg, peer_id=peer_id, force_all=force_all)
    if not targets:
        return {"ok": True, "pulled": 0, "peers_polled": 0, "has_targets": False}

    total_pulled = 0
    errors = []
    for peer in targets:
        pid = int(peer["id"])
        secret = _decrypt_secret(peer["shared_secret_enc"])
        payload = {
            "action": "pull",
            "peer_name": cfg["display_name"],
            "limit": int(limit),
        }
        status, resp = _http_post_federation(
            peer["peer_url"],
            peer["peer_server_id"],
            secret,
            cfg["server_id"],
            payload,
            allow_self_signed=cfg["allow_self_signed"],
            timeout=8,
        )
        if not resp.get("ok"):
            errors.append(f"{peer.get('peer_name') or pid}: {resp.get('error') or f'HTTP {status}'}")
            continue

        events = resp.get("events") if isinstance(resp.get("events"), list) else []
        r_name = str(resp.get("display_name") or peer["peer_name"])[:120]
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE chat_peers SET peer_name=%s, last_seen_at=NOW(), last_status='Connecté (NAT Pull)' WHERE id=%s",
                (r_name, pid),
            )
        if not events:
            continue

        ack_ids = []
        for ev in events:
            if not isinstance(ev, dict):
                continue
            eid = int(ev.get("id") or 0)
            ev_payload = ev.get("payload") if isinstance(ev.get("payload"), dict) else {}
            ev_act = str(ev_payload.get("action") or ev.get("event_type") or "").strip()
            try:
                if ev_act == "message":
                    res = _receive_federated_message(conn, cfg, peer, ev_payload)
                elif ev_act == "reaction":
                    res = _receive_federated_reaction(conn, ev_payload)
                elif ev_act == "delete":
                    res = _receive_federated_delete(conn, ev_payload)
                else:
                    res = {"ok": True}
                if res.get("ok"):
                    if eid > 0:
                        ack_ids.append(eid)
                    if not res.get("dedup"):
                        total_pulled += 1
            except Exception as ex:
                errors.append(f"ev#{eid}: {ex}")

        if ack_ids:
            _http_post_federation(
                peer["peer_url"],
                peer["peer_server_id"],
                secret,
                cfg["server_id"],
                {"action": "pull_ack", "ack_ids": ack_ids},
                allow_self_signed=cfg["allow_self_signed"],
                timeout=8,
            )

    return {
        "ok": True,
        "pulled": total_pulled,
        "peers_polled": len(targets),
        "has_targets": True,
        "errors": errors[:5],
    }


def flush_federation_outbox(conn, limit=30):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    if not cfg["federation_enabled"]:
        return {"sent": 0, "failed": 0, "pulled": 0}
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id FROM chat_federation_outbox WHERE status='pending' AND next_try_at <= NOW() ORDER BY id ASC LIMIT %s",
            (int(limit),),
        )
        ids = [int(r["id"]) for r in cur.fetchall()]
    sent, failed = 0, 0
    for oid in ids:
        if _deliver_single_outbox(conn, oid):
            sent += 1
        else:
            failed += 1
    pulled = 0
    try:
        pr = pull_from_peers(conn, force_all=False, limit=limit)
        pulled = int(pr.get("pulled", 0))
    except Exception:
        pass
    return {"sent": sent, "failed": failed, "pulled": pulled}


# ==================== ATTACHMENTS (QUOTA-UNIFIED) ====================

def _get_data_dir(conn):
    with conn.cursor() as cur:
        cur.execute("SELECT v FROM settings WHERE k='data_dir' LIMIT 1")
        row = cur.fetchone()
    d = str((row or {}).get("v") or "/data").strip().rstrip("/")
    return d if d and d != "/" else "/data"


def _store_chat_attachment_bytes(conn, owner_user, orig_name, raw_bytes, mime=""):
    safe_u = re.sub(r"[^a-zA-Z0-9._-]", "", str(owner_user or "")) or "shared"
    clean_name = re.sub(r"[^\w.\- ()]", "_", os.path.basename(str(orig_name or "file")))[:120] or "file.bin"
    ddir = _get_data_dir(conn)
    u_dir = os.path.join(ddir, CHAT_CACHE_SUBDIR, safe_u)
    os.makedirs(u_dir, exist_ok=True)
    tok = secrets.token_hex(12)
    ext = os.path.splitext(clean_name)[1][:12]
    dst = os.path.join(u_dir, f"{tok}{ext}")
    with open(dst, "wb") as f:
        f.write(raw_bytes)
    try:
        pw = pwd.getpwnam(safe_u)
        os.chown(u_dir, pw.pw_uid, pw.pw_gid)
        os.chown(dst, pw.pw_uid, pw.pw_gid)
        os.chmod(u_dir, 0o700)
        os.chmod(dst, 0o600)
    except Exception:
        pass
    guess_mime = mime or (mimetypes.guess_type(clean_name)[0] or "application/octet-stream")
    is_img = guess_mime.startswith("image/") and not guess_mime.endswith("svg+xml")
    return {
        "name": clean_name,
        "size": len(raw_bytes),
        "mime": guess_mime,
        "is_image": is_img,
        "storage_path": dst,
    }


def stage_chat_attachment_download(conn, username, msg_id):
    ensure_chat_tables(conn)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT m.attachment_json FROM chat_messages m "
            "INNER JOIN chat_members cm ON cm.room_id=m.room_id AND cm.member_addr=%s "
            "WHERE m.id=%s AND m.deleted=0 LIMIT 1",
            (username, int(msg_id)),
        )
        row = cur.fetchone()
    if not row or not row.get("attachment_json"):
        raise RuntimeError("Pièce jointe introuvable ou accès refusé.")
    att = json.loads(row["attachment_json"])
    sp = str(att.get("storage_path") or "")
    ddir = os.path.realpath(_get_data_dir(conn))
    chat_root = os.path.realpath(os.path.join(ddir, CHAT_CACHE_SUBDIR))
    real_sp = os.path.realpath(sp) if sp else ""
    if not real_sp.startswith(chat_root + os.sep) or not os.path.isfile(real_sp):
        raise RuntimeError("Fichier introuvable sur disque.")
    os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
    staged = os.path.join(UPLOAD_TMP_DIR, "chatatt_" + secrets.token_hex(10) + os.path.splitext(att.get("name", ""))[1][:10])
    shutil.copy2(real_sp, staged)
    try:
        import grp
        os.chown(staged, pwd.getpwnam("www-data").pw_uid, grp.getgrnam("www-data").gr_gid)
        os.chmod(staged, 0o640)
    except Exception:
        pass
    return {
        "path": staged,
        "name": str(att.get("name") or "file"),
        "mime": str(att.get("mime") or "application/octet-stream"),
        "size": os.path.getsize(staged),
        "is_image": bool(att.get("is_image")),
    }


# ==================== USER CHAT API ====================

def get_directory(conn, username):
    """Return local users, Samba groups, and federated remote users from enabled paired servers."""
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    local_users = [u for u in _list_local_users(conn) if u != username]
    with conn.cursor() as cur:
        cur.execute("SELECT group_name FROM smb_group_members WHERE username=%s ORDER BY group_name ASC", (username,))
        my_groups = [str(r["group_name"]) for r in cur.fetchall()]
    remote_peers = []
    if cfg["federation_enabled"]:
        for p in list_peers(conn):
            if not p["enabled"]:
                continue
            remote_peers.append({
                "peer_id": p["id"],
                "server_id": p["peer_server_id"],
                "server_name": p["peer_name"],
                "users": p["users"],
            })
    return {
        "ok": True,
        "me": username,
        "server": {"id": cfg["server_id"], "name": cfg["display_name"], "federation_enabled": cfg["federation_enabled"]},
        "local_users": local_users,
        "my_groups": my_groups,
        "remote_peers": remote_peers,
    }


def list_rooms(conn, username):
    ensure_chat_tables(conn)
    with conn.cursor() as cur:
        cur.execute(
            """SELECT r.id, r.room_uid, r.kind, r.name, r.description, r.is_federated, r.peer_id, r.samba_group,
                      UNIX_TIMESTAMP(COALESCE(r.last_message_at, r.created_at)) AS last_ts,
                      cm.last_read_msg_id, cm.muted, cm.role
               FROM chat_members cm
               INNER JOIN chat_rooms r ON r.id = cm.room_id
               WHERE cm.member_addr = %s AND cm.is_remote = 0
               ORDER BY COALESCE(r.last_message_at, r.created_at) DESC, r.id DESC""",
            (username,),
        )
        rooms = cur.fetchall()
        if not rooms:
            return {"ok": True, "rooms": [], "total_unread": 0}

        rids = [int(r["id"]) for r in rooms]
        ph = ",".join(["%s"] * len(rids))

        cur.execute(f"SELECT room_id, member_addr, display_name, is_remote, peer_id FROM chat_members WHERE room_id IN ({ph})", rids)
        members_by_room = {}
        for m in cur.fetchall():
            members_by_room.setdefault(int(m["room_id"]), []).append({
                "addr": m["member_addr"],
                "name": m["display_name"] or m["member_addr"],
                "is_remote": bool(m["is_remote"]),
                "peer_id": int(m["peer_id"] or 0),
            })

        # Last message per room + unread count
        out = []
        total_unread = 0
        for r in rooms:
            rid = int(r["id"])
            last_read = int(r.get("last_read_msg_id") or 0)
            cur.execute(
                "SELECT COUNT(*) AS c FROM chat_messages WHERE room_id=%s AND id > %s AND sender_addr != %s AND deleted=0",
                (rid, last_read, username),
            )
            unread = int((cur.fetchone() or {}).get("c", 0))
            if not r.get("muted"):
                total_unread += unread
            cur.execute(
                "SELECT id, sender_name, body, attachment_json, deleted, UNIX_TIMESTAMP(created_at) AS ts "
                "FROM chat_messages WHERE room_id=%s ORDER BY id DESC LIMIT 1",
                (rid,),
            )
            lm = cur.fetchone()
            preview = ""
            if lm:
                if lm.get("deleted"):
                    preview = "Message supprimé"
                elif lm.get("body"):
                    preview = str(lm["body"]).replace("\n", " ")[:90]
                elif lm.get("attachment_json"):
                    try:
                        preview = "📎 " + str(json.loads(lm["attachment_json"]).get("name") or "Fichier")
                    except Exception:
                        preview = "📎 Fichier"

            mems = members_by_room.get(rid, [])
            title = str(r.get("name") or "")
            if r["kind"] == "dm":
                other = next((x for x in mems if x["addr"] != username), None)
                if other:
                    title = other["name"]

            out.append({
                "id": rid,
                "room_uid": r["room_uid"],
                "kind": r["kind"],
                "name": title or f"Salon #{rid}",
                "description": str(r.get("description") or ""),
                "is_federated": bool(r["is_federated"]),
                "peer_id": int(r["peer_id"] or 0),
                "samba_group": str(r.get("samba_group") or ""),
                "members": mems,
                "unread": unread,
                "muted": bool(r.get("muted")),
                "role": r.get("role") or "member",
                "last_preview": preview,
                "last_sender": str(lm["sender_name"]) if lm else "",
                "last_ts": int((lm.get("ts") if lm else None) or r.get("last_ts") or 0),
            })

    return {"ok": True, "rooms": out, "total_unread": total_unread}


def get_unread_summary(conn, username):
    ensure_chat_tables(conn)
    with conn.cursor() as cur:
        cur.execute(
            """SELECT COUNT(m.id) AS total
               FROM chat_members cm
               INNER JOIN chat_messages m ON m.room_id = cm.room_id
               WHERE cm.member_addr = %s AND cm.is_remote = 0 AND cm.muted = 0
                 AND m.id > cm.last_read_msg_id AND m.sender_addr != %s AND m.deleted = 0""",
            (username, username),
        )
        total = int((cur.fetchone() or {}).get("total", 0))
    return {"ok": True, "total_unread": total}


def create_dm_room(conn, username, target_str, peer_id=0):
    """Create or return an existing 1-to-1 DM room (local user OR remote user@server_id)."""
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    target = str(target_str or "").strip()
    pid = int(peer_id or 0)
    if not target:
        raise RuntimeError("Destinataire manquant.")

    if pid > 0 or "@" in target:
        if not cfg["federation_enabled"]:
            raise RuntimeError("La fédération inter-serveurs est désactivée par l'administrateur.")
        if "@" in target:
            r_user, r_sid = target.split("@", 1)
            r_user, r_sid = r_user.strip(), r_sid.strip()
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM chat_peers WHERE peer_server_id=%s AND enabled=1", (r_sid,))
                peer = cur.fetchone()
        else:
            r_user = target
            with conn.cursor() as cur:
                cur.execute("SELECT * FROM chat_peers WHERE id=%s AND enabled=1", (pid,))
                peer = cur.fetchone()
        if not peer:
            raise RuntimeError("Serveur distant introuvable ou désactivé.")
        if not _SAFE_USER_RE.match(r_user):
            raise RuntimeError("Nom d'utilisateur distant invalide.")
        p_sid = str(peer["peer_server_id"])
        p_name = str(peer["peer_name"] or p_sid)
        peer_db_id = int(peer["id"])
        my_full = _format_local_addr(username, cfg["server_id"])
        other_full = f"{r_user}@{p_sid}"
        other_disp = f"{r_user} ({p_name})"
        room_uid = _canonical_dm_uid(my_full, other_full)
        with conn.cursor() as cur:
            cur.execute("SELECT id FROM chat_rooms WHERE room_uid=%s", (room_uid,))
            ex = cur.fetchone()
            if ex:
                rid = int(ex["id"])
            else:
                cur.execute(
                    "INSERT INTO chat_rooms (room_uid, kind, name, created_by, is_federated, peer_id, last_message_at) "
                    "VALUES (%s, 'dm', %s, %s, 1, %s, NOW())",
                    (room_uid, other_disp, username, peer_db_id),
                )
                rid = cur.lastrowid
            cur.execute(
                "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
                "VALUES (%s, %s, %s, 0, 0, 'owner')",
                (rid, username, username),
            )
            cur.execute(
                "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
                "VALUES (%s, %s, %s, 1, %s, 'member')",
                (rid, other_full, other_disp, peer_db_id),
            )
        return {"ok": True, "room_id": rid, "room_uid": room_uid, "is_federated": True}

    # Local DM
    if target == username:
        raise RuntimeError("Vous ne pouvez pas démarrer un DM avec vous-même.")
    if target not in set(_list_local_users(conn)):
        raise RuntimeError(f"Utilisateur local « {target} » introuvable.")
    room_uid = _canonical_dm_uid(f"{username}@local", f"{target}@local")
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM chat_rooms WHERE room_uid=%s", (room_uid,))
        ex = cur.fetchone()
        if ex:
            rid = int(ex["id"])
        else:
            cur.execute(
                "INSERT INTO chat_rooms (room_uid, kind, name, created_by, is_federated, peer_id, last_message_at) "
                "VALUES (%s, 'dm', %s, %s, 0, 0, NOW())",
                (room_uid, target, username),
            )
            rid = cur.lastrowid
        for u_m, role in ((username, "owner"), (target, "member")):
            cur.execute(
                "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
                "VALUES (%s, %s, %s, 0, 0, %s)",
                (rid, u_m, u_m, role),
            )
    return {"ok": True, "room_id": rid, "room_uid": room_uid, "is_federated": False}


def create_group_room(conn, username, name, member_addrs, description="", samba_group=""):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    clean_name = str(name or "").strip()[:100]
    clean_desc = str(description or "").strip()[:240]
    clean_sg = str(samba_group or "").strip()[:64]
    if not clean_name and not clean_sg:
        raise RuntimeError("Veuillez saisir un nom de salon.")
    if clean_sg:
        clean_name = clean_name or f"#{clean_sg}"
        with conn.cursor() as cur:
            cur.execute("SELECT id, room_uid FROM chat_rooms WHERE samba_group=%s LIMIT 1", (clean_sg,))
            ex = cur.fetchone()
            cur.execute("SELECT username FROM smb_group_members WHERE group_name=%s", (clean_sg,))
            sg_users = [str(r["username"]) for r in cur.fetchall()]
            if username not in sg_users:
                sg_users.append(username)
        if ex:
            rid = int(ex["id"])
            with conn.cursor() as cur:
                for u in sg_users:
                    cur.execute(
                        "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
                        "VALUES (%s, %s, %s, 0, 0, 'member')",
                        (rid, u, u),
                    )
            return {"ok": True, "room_id": rid, "room_uid": ex["room_uid"]}
        member_addrs = sg_users

    local_users = set(_list_local_users(conn))
    peers_by_sid = {p["peer_server_id"]: p for p in list_peers(conn) if p["enabled"]}

    members_clean = [(username, username, False, 0, "owner")]
    seen = {username}
    is_fed = False
    first_peer_id = 0

    for raw_m in (member_addrs or []):
        m = str(raw_m or "").strip()
        if not m or m in seen:
            continue
        if "@" in m:
            ru, rsid = m.split("@", 1)
            ru, rsid = ru.strip(), rsid.strip()
            p = peers_by_sid.get(rsid)
            if p and _SAFE_USER_RE.match(ru) and cfg["federation_enabled"]:
                seen.add(m)
                members_clean.append((m, f"{ru} ({p['peer_name']})", True, int(p["id"]), "member"))
                is_fed = True
                if not first_peer_id:
                    first_peer_id = int(p["id"])
        elif m in local_users:
            seen.add(m)
            members_clean.append((m, m, False, 0, "member"))

    room_uid = f"grp_{secrets.token_hex(12)}"
    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO chat_rooms (room_uid, kind, name, description, created_by, is_federated, peer_id, samba_group, last_message_at) "
            "VALUES (%s, 'group', %s, %s, %s, %s, %s, %s, NOW())",
            (room_uid, clean_name, clean_desc, username, 1 if is_fed else 0, first_peer_id, clean_sg),
        )
        rid = cur.lastrowid
        for addr, disp, is_rem, pid, role in members_clean:
            cur.execute(
                "INSERT IGNORE INTO chat_members (room_id, member_addr, display_name, is_remote, peer_id, role) "
                "VALUES (%s, %s, %s, %s, %s, %s)",
                (rid, addr, disp, 1 if is_rem else 0, pid, role),
            )
    return {"ok": True, "room_id": rid, "room_uid": room_uid, "is_federated": is_fed}


def _assert_room_member(conn, room_id, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT r.*, cm.role, cm.muted FROM chat_members cm "
            "INNER JOIN chat_rooms r ON r.id=cm.room_id "
            "WHERE cm.room_id=%s AND cm.member_addr=%s AND cm.is_remote=0 LIMIT 1",
            (int(room_id), username),
        )
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Accès refusé à cette conversation.")
    return row


def fetch_messages(conn, username, room_id, after_id=0, limit=80, query=""):
    ensure_chat_tables(conn)
    rid = int(room_id)
    _assert_room_member(conn, rid, username)
    lim = max(10, min(200, int(limit or 80)))
    after = max(0, int(after_id or 0))
    q = str(query or "").strip()

    with conn.cursor() as cur:
        if q:
            cur.execute(
                "SELECT * FROM chat_messages WHERE room_id=%s AND deleted=0 AND body LIKE %s ORDER BY id DESC LIMIT %s",
                (rid, f"%{q}%", lim),
            )
            rows = list(reversed(cur.fetchall()))
        elif after > 0:
            cur.execute(
                "SELECT * FROM chat_messages WHERE room_id=%s AND id > %s ORDER BY id ASC LIMIT %s",
                (rid, after, lim),
            )
            rows = cur.fetchall()
        else:
            cur.execute(
                "SELECT * FROM chat_messages WHERE room_id=%s ORDER BY id DESC LIMIT %s",
                (rid, lim),
            )
            rows = list(reversed(cur.fetchall()))

        # Build reply lookup
        reply_ids = {int(r["reply_to_id"]) for r in rows if int(r.get("reply_to_id") or 0) > 0}
        reply_map = {}
        if reply_ids:
            ph = ",".join(["%s"] * len(reply_ids))
            cur.execute(f"SELECT id, sender_name, body, deleted FROM chat_messages WHERE id IN ({ph})", list(reply_ids))
            for rr in cur.fetchall():
                reply_map[int(rr["id"])] = {
                    "id": int(rr["id"]),
                    "sender_name": str(rr["sender_name"]),
                    "body": "Message supprimé" if rr.get("deleted") else str(rr["body"] or "")[:120],
                }

        # Mark read up to latest message
        if rows and not q:
            max_id = max(int(r["id"]) for r in rows)
            cur.execute(
                "UPDATE chat_members SET last_read_msg_id = GREATEST(last_read_msg_id, %s) WHERE room_id=%s AND member_addr=%s",
                (max_id, rid, username),
            )

        cur.execute("SELECT member_addr, display_name, is_remote, peer_id FROM chat_members WHERE room_id=%s", (rid,))
        members = [
            {"addr": m["member_addr"], "name": m["display_name"] or m["member_addr"], "is_remote": bool(m["is_remote"])}
            for m in cur.fetchall()
        ]

    msgs = []
    for r in rows:
        att = None
        if r.get("attachment_json"):
            try:
                raw_a = json.loads(r["attachment_json"])
                att = {
                    "name": raw_a.get("name", ""),
                    "size": int(raw_a.get("size", 0)),
                    "mime": raw_a.get("mime", ""),
                    "is_image": bool(raw_a.get("is_image")),
                }
            except Exception:
                att = None
        try:
            rx = json.loads(r.get("reactions_json") or "{}")
            if not isinstance(rx, dict):
                rx = {}
        except Exception:
            rx = {}
        dt = r.get("created_at")
        ts_sec = int(dt.timestamp()) if hasattr(dt, "timestamp") else 0
        msgs.append({
            "id": int(r["id"]),
            "msg_uid": str(r["msg_uid"]),
            "sender_addr": str(r["sender_addr"]),
            "sender_name": str(r["sender_name"] or r["sender_addr"]),
            "mine": str(r["sender_addr"]) == username,
            "body": "" if r.get("deleted") else str(r["body"] or ""),
            "deleted": bool(r.get("deleted")),
            "reply_to": reply_map.get(int(r.get("reply_to_id") or 0)),
            "attachment": att,
            "reactions": rx,
            "delivery_state": str(r.get("delivery_state") or "local"),
            "ts": ts_sec,
        })
    return {"ok": True, "room_id": rid, "messages": msgs, "members": members}


def send_message(conn, username, room_id, body, reply_to_id=0, staged_att_path="", att_orig_name="", att_mime=""):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    rid = int(room_id)
    room = _assert_room_member(conn, rid, username)
    clean_body = str(body or "").strip()[:MAX_MSG_LEN]

    att_obj = None
    att_raw_for_fed = None
    if staged_att_path and os.path.isfile(staged_att_path):
        sz = os.path.getsize(staged_att_path)
        if sz > MAX_LOCAL_ATT_BYTES:
            raise RuntimeError("Fichier trop volumineux (max 25 Mo).")
        with open(staged_att_path, "rb") as f:
            raw_b = f.read()
        att_obj = _store_chat_attachment_bytes(conn, username, att_orig_name or os.path.basename(staged_att_path), raw_b, att_mime)
        if sz <= MAX_FED_ATT_BYTES:
            att_raw_for_fed = {
                "name": att_obj["name"],
                "mime": att_obj["mime"],
                "data_b64": base64.b64encode(raw_b).decode("ascii"),
            }

    if not clean_body and not att_obj:
        raise RuntimeError("Message vide.")

    # Check remote recipients in this room
    with conn.cursor() as cur:
        cur.execute("SELECT member_addr, peer_id FROM chat_members WHERE room_id=%s AND is_remote=1", (rid,))
        remote_mems = cur.fetchall()

    msg_uid = f"msg_{secrets.token_hex(12)}"
    init_state = "pending" if remote_mems else "local"

    with conn.cursor() as cur:
        cur.execute(
            "INSERT INTO chat_messages (msg_uid, room_id, sender_addr, sender_name, body, reply_to_id, attachment_json, reactions_json, delivery_state) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, '{}', %s)",
            (
                msg_uid, rid, username, username, clean_body, int(reply_to_id or 0),
                json.dumps(att_obj, ensure_ascii=False) if att_obj else None, init_state,
            ),
        )
        mid = cur.lastrowid
        cur.execute("UPDATE chat_rooms SET last_message_at=NOW() WHERE id=%s", (rid,))
        cur.execute(
            "UPDATE chat_members SET last_read_msg_id = GREATEST(last_read_msg_id, %s) WHERE room_id=%s AND member_addr=%s",
            (mid, rid, username),
        )

    # Fan-out to remote paired servers by peer_id
    if remote_mems and cfg["federation_enabled"]:
        by_peer = {}
        for rm in remote_mems:
            pid = int(rm["peer_id"] or 0)
            ru = str(rm["member_addr"]).split("@", 1)[0]
            if pid > 0 and ru:
                by_peer.setdefault(pid, []).append(ru)
        for pid, recip_list in by_peer.items():
            fed_payload = {
                "action": "message",
                "room_uid": room["room_uid"],
                "room_kind": room["kind"],
                "room_name": room["name"],
                "msg_uid": msg_uid,
                "sender_user": username,
                "body": clean_body,
                "recipients": recip_list,
                "attachment": att_raw_for_fed,
            }
            _queue_and_deliver_event(conn, pid, mid, "message", fed_payload)

    return {"ok": True, "msg_id": mid, "msg_uid": msg_uid}


def _toggle_reaction_dict(raw_json, emoji, actor):
    try:
        rx = json.loads(raw_json or "{}")
        if not isinstance(rx, dict):
            rx = {}
    except Exception:
        rx = {}
    lst = rx.get(emoji) if isinstance(rx.get(emoji), list) else []
    if actor in lst:
        lst = [x for x in lst if x != actor]
    else:
        lst.append(actor)
    if lst:
        rx[emoji] = lst
    else:
        rx.pop(emoji, None)
    return rx


def toggle_reaction(conn, username, msg_id, emoji):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    if emoji not in ALLOWED_REACTIONS:
        raise RuntimeError("Réaction non autorisée.")
    with conn.cursor() as cur:
        cur.execute("SELECT id, msg_uid, room_id, reactions_json FROM chat_messages WHERE id=%s AND deleted=0", (int(msg_id),))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Message introuvable.")
    rid = int(row["room_id"])
    _assert_room_member(conn, rid, username)
    rx = _toggle_reaction_dict(row.get("reactions_json"), emoji, username)
    with conn.cursor() as cur:
        cur.execute("UPDATE chat_messages SET reactions_json=%s WHERE id=%s", (json.dumps(rx, ensure_ascii=False), int(row["id"])))
        cur.execute("SELECT DISTINCT peer_id FROM chat_members WHERE room_id=%s AND is_remote=1 AND peer_id > 0", (rid,))
        pids = [int(r["peer_id"]) for r in cur.fetchall()]
    if pids and cfg["federation_enabled"]:
        actor_full = _format_local_addr(username, cfg["server_id"])
        for pid in pids:
            _queue_and_deliver_event(conn, pid, 0, "reaction", {
                "action": "reaction",
                "msg_uid": row["msg_uid"],
                "emoji": emoji,
                "actor_addr": actor_full,
            })
    return {"ok": True, "reactions": rx}


def delete_message(conn, username, msg_id):
    ensure_chat_tables(conn)
    cfg = get_server_config(conn)
    with conn.cursor() as cur:
        cur.execute("SELECT id, msg_uid, room_id, sender_addr, attachment_json FROM chat_messages WHERE id=%s", (int(msg_id),))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Message introuvable.")
    if str(row["sender_addr"]) != username:
        raise RuntimeError("Vous ne pouvez supprimer que vos propres messages.")
    if row.get("attachment_json"):
        try:
            sp = json.loads(row["attachment_json"]).get("storage_path")
            if sp and os.path.isfile(sp):
                os.unlink(sp)
        except Exception:
            pass
    rid = int(row["room_id"])
    with conn.cursor() as cur:
        cur.execute("UPDATE chat_messages SET deleted=1, body='', attachment_json=NULL WHERE id=%s", (int(row["id"]),))
        cur.execute("SELECT DISTINCT peer_id FROM chat_members WHERE room_id=%s AND is_remote=1 AND peer_id > 0", (rid,))
        pids = [int(r["peer_id"]) for r in cur.fetchall()]
    if pids and cfg["federation_enabled"]:
        actor_full = _format_local_addr(username, cfg["server_id"])
        for pid in pids:
            _queue_and_deliver_event(conn, pid, 0, "delete", {
                "action": "delete",
                "msg_uid": row["msg_uid"],
                "actor_addr": actor_full,
            })
    return {"ok": True}


def toggle_room_mute(conn, username, room_id, muted):
    ensure_chat_tables(conn)
    _assert_room_member(conn, int(room_id), username)
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE chat_members SET muted=%s WHERE room_id=%s AND member_addr=%s AND is_remote=0",
            (1 if muted else 0, int(room_id), username),
        )
    return {"ok": True}


def leave_or_delete_room(conn, username, room_id):
    ensure_chat_tables(conn)
    rid = int(room_id)
    _assert_room_member(conn, rid, username)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM chat_members WHERE room_id=%s AND member_addr=%s AND is_remote=0", (rid, username))
        cur.execute("SELECT COUNT(*) AS c FROM chat_members WHERE room_id=%s AND is_remote=0", (rid,))
        rem = int((cur.fetchone() or {}).get("c", 0))
        if rem == 0:
            cur.execute("DELETE FROM chat_messages WHERE room_id=%s", (rid,))
            cur.execute("DELETE FROM chat_members WHERE room_id=%s", (rid,))
            cur.execute("DELETE FROM chat_rooms WHERE id=%s", (rid,))
    return {"ok": True}
