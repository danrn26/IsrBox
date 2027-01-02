#!/usr/bin/env python3
"""
IsrBox Pro Open-Core Extension & Ed25519 License Engine.

Design principles:
- Zero overhead & zero UI clutter when no Pro pack is installed (pure Community).
- Offline Ed25519 cryptographic license verification via system `openssl pkeyutl`
  (zero external pip dependencies).
- Safe modular discovery under `/opt/samba-manager/pro/` (preserved across all
  Community 1-click updates).
- Safe `.tar.gz` pack installation (offline upload or authenticated online release
  server) with strict path-traversal & symlink containment checks.
"""
import base64
import datetime
import hashlib
import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.error
import urllib.request

APP_DIR = "/opt/samba-manager"
PRO_DIR = os.path.join(APP_DIR, "pro")
PRO_STATE_DIR = "/var/lib/isrbox-pro"
LICENSE_FILE = os.path.join(PRO_STATE_DIR, "license.key")
UPDATE_CFG_FILE = os.path.join(PRO_STATE_DIR, "update.json")
AUTOUPDATE_STATUS_FILE = os.path.join(PRO_STATE_DIR, "autoupdate_status.json")
AUTOUPDATE_SERVICE_FILE = "/etc/systemd/system/isrbox-auto-update.service"
AUTOUPDATE_TIMER_FILE = "/etc/systemd/system/isrbox-auto-update.timer"
CUSTOM_PUBKEY_FILE = os.path.join(PRO_STATE_DIR, "pro_public.pem")
EMBEDDED_PUBKEY_FILE = os.path.join(APP_DIR, "bin", "pro_public.pem")
LOCAL_PUBKEY_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "pro_public.pem")

LICENSE_PREFIX = "ISRBOX-PRO."
FREE_MAX_USERS = 10
UPGRADE_URL = "https://isrgo.com/#pricing"
MAX_PACK_BYTES = 120 * 1024 * 1024  # 120 MB safety cap
SAFE_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,48}\Z")
ALLOWED_AUTOUPDATE_INTERVALS = ("6h", "12h", "daily")


def _b64u_decode(s: str) -> bytes:
    s = str(s or "").strip()
    pad = "=" * ((4 - len(s) % 4) % 4)
    return base64.urlsafe_b64decode(s + pad)


def _read_pubkey_path() -> str:
    """Return path to the first valid Ed25519 PEM public key found."""
    for cand in (CUSTOM_PUBKEY_FILE, EMBEDDED_PUBKEY_FILE, LOCAL_PUBKEY_FILE):
        if cand and os.path.isfile(cand):
            try:
                txt = open(cand, encoding="utf-8", errors="ignore").read()
                if "-----BEGIN PUBLIC KEY-----" in txt:
                    return cand
            except OSError:
                continue
    return ""


def _ed25519_verify(pubkey_path: str, payload_bytes: bytes, sig_bytes: bytes) -> bool:
    if not pubkey_path or not os.path.isfile(pubkey_path):
        return False
    if not payload_bytes or len(sig_bytes) != 64:
        return False
    tmp_dir = tempfile.mkdtemp(prefix="isrpro_ver_")
    try:
        msg_p = os.path.join(tmp_dir, "msg")
        sig_p = os.path.join(tmp_dir, "sig")
        with open(msg_p, "wb") as f:
            f.write(payload_bytes)
        with open(sig_p, "wb") as f:
            f.write(sig_bytes)
        res = subprocess.run(
            ["openssl", "pkeyutl", "-verify", "-pubin", "-inkey", pubkey_path, "-rawin", "-in", msg_p, "-sigfile", sig_p],
            capture_output=True,
            text=True,
            timeout=10,
        )
        return res.returncode == 0
    except Exception:
        return False
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def read_stored_license() -> str:
    if not os.path.isfile(LICENSE_FILE):
        return ""
    try:
        return open(LICENSE_FILE, encoding="utf-8", errors="ignore").read().strip()
    except OSError:
        return ""


def verify_license_key(raw_key: str, pubkey_path: str = "", today: datetime.date = None) -> dict:
    """Verify an Ed25519-signed `ISRBOX-PRO.<b64u_json>.<b64u_sig>` license key."""
    key = re.sub(r"\s+", "", str(raw_key or ""))
    if not key:
        return {"valid": False, "reason": "no_license", "payload": {}}
    if not key.startswith(LICENSE_PREFIX):
        return {"valid": False, "reason": "invalid_format", "payload": {}}

    parts = key.split(".")
    if len(parts) != 3:
        return {"valid": False, "reason": "invalid_format", "payload": {}}

    payload_b64, sig_b64 = parts[1], parts[2]
    try:
        payload_bytes = _b64u_decode(payload_b64)
        sig_bytes = _b64u_decode(sig_b64)
        payload = json.loads(payload_bytes.decode("utf-8"))
        if not isinstance(payload, dict):
            return {"valid": False, "reason": "invalid_payload", "payload": {}}
    except Exception:
        return {"valid": False, "reason": "invalid_encoding", "payload": {}}

    pk = pubkey_path or _read_pubkey_path()
    if not pk:
        return {"valid": False, "reason": "pubkey_not_configured", "payload": payload}

    if not _ed25519_verify(pk, payload_bytes, sig_bytes):
        return {"valid": False, "reason": "invalid_signature", "payload": {}}

    exp_str = str(payload.get("expires_at") or "").strip()
    expired = False
    days_left = None
    if exp_str:
        try:
            exp_dt = datetime.date.fromisoformat(exp_str[:10])
            now_dt = today or datetime.date.today()
            days_left = (exp_dt - now_dt).days
            if days_left < 0:
                expired = True
        except ValueError:
            return {"valid": False, "reason": "invalid_expiry", "payload": payload}

    clean_payload = {
        "v": int(payload.get("v") or 1),
        "id": str(payload.get("id") or "")[:64],
        "customer": str(payload.get("customer") or "")[:120],
        "email": str(payload.get("email") or "")[:120],
        "plan": str(payload.get("plan") or "pro").lower()[:32],
        "max_users": max(0, int(payload.get("max_users") or 0)),
        "features": [str(x)[:48] for x in (payload.get("features") or ["*"]) if isinstance(x, str)][:64],
        "issued_at": str(payload.get("issued_at") or "")[:32],
        "expires_at": exp_str[:32],
        "days_left": days_left,
    }
    if expired:
        return {"valid": False, "reason": "expired", "payload": clean_payload}

    return {"valid": True, "reason": "ok", "payload": clean_payload}


def _safe_rel_asset(rel: str) -> str:
    s = str(rel or "").strip().lstrip("/")
    if not s or ".." in s.split("/") or "\\" in s or "\x00" in s:
        return ""
    if not re.match(r"^[a-zA-Z0-9._/\-]+\Z", s):
        return ""
    return s


def _has_feature(payload: dict, feat: str) -> bool:
    if not feat:
        return True
    feats = payload.get("features") or []
    return ("*" in feats) or (feat in feats)


def discover_pro_pack(pro_dir: str = PRO_DIR, license_payload: dict = None) -> dict:
    """Inspect `/opt/samba-manager/pro/manifest.json` and any module sub-manifests."""
    out = {
        "installed": False,
        "version": "",
        "modules": [],
        "apps": [],
        "admin_tabs": [],
        "js": [],
        "css": [],
        "mobile_js": [],
        "mobile_css": [],
        "python_handlers": {},
        "php_apis": {},
    }
    manifest_path = os.path.join(pro_dir, "manifest.json")
    if not os.path.isfile(manifest_path):
        return out
    try:
        root_m = json.loads(open(manifest_path, encoding="utf-8").read())
        if not isinstance(root_m, dict):
            return out
    except Exception:
        return out

    out["installed"] = True
    out["version"] = str(root_m.get("version") or "1.0.0")[:32]
    lic_p = license_payload if isinstance(license_payload, dict) else {}

    def _ingest_manifest(m: dict, mod_prefix: str = ""):
        if not isinstance(m, dict):
            return
        req_feat = str(m.get("feature") or "").strip()
        if lic_p and req_feat and not _has_feature(lic_p, req_feat):
            return

        def _norm(p):
            rel = _safe_rel_asset((mod_prefix + "/" + str(p).lstrip("/")) if mod_prefix else str(p))
            return rel

        for k in ("js", "css", "mobile_js", "mobile_css"):
            for item in (m.get(k) or []):
                rel = _norm(item)
                if rel and rel not in out[k]:
                    out[k].append(rel)

        for app in (m.get("apps") or []):
            if not isinstance(app, dict):
                continue
            aid = str(app.get("id") or "").strip().lower()
            if not SAFE_ID_RE.match(aid):
                continue
            out["apps"].append({
                "id": aid,
                "name": str(app.get("name") or aid)[:64],
                "emoji": str(app.get("emoji") or "👑")[:8],
                "launch_fn": str(app.get("launch_fn") or "")[:64],
                "keywords": str(app.get("keywords") or aid)[:200],
                "desktop": bool(app.get("desktop", True)),
                "start_menu": bool(app.get("start_menu", True)),
                "mobile": bool(app.get("mobile", False)),
            })

        for tab in (m.get("admin_tabs") or []):
            if not isinstance(tab, dict):
                continue
            tid = str(tab.get("id") or "").strip().lower()
            if not SAFE_ID_RE.match(tid):
                continue
            out["admin_tabs"].append({
                "id": tid,
                "label": str(tab.get("label") or tid)[:64],
                "icon": str(tab.get("icon") or "👑")[:8],
                "render_fn": str(tab.get("render_fn") or "")[:64],
                "keywords": str(tab.get("keywords") or tid)[:200],
            })

        for cmd_name, py_rel in (m.get("python_handlers") or {}).items():
            cn = str(cmd_name or "").strip()
            rel = _norm(py_rel)
            if cn and re.match(r"^[a-z0-9][a-z0-9_-]{0,63}\Z", cn) and rel.endswith(".py"):
                out["python_handlers"][cn] = rel

        for api_name, php_rel in (m.get("php_apis") or {}).items():
            an = str(api_name or "").strip()
            rel = _norm(php_rel)
            if an and SAFE_ID_RE.match(an) and rel.endswith(".php"):
                out["php_apis"][an] = rel

    _ingest_manifest(root_m, "")

    mods_dir = os.path.join(pro_dir, "modules")
    if os.path.isdir(mods_dir):
        for entry in sorted(os.listdir(mods_dir)):
            if not SAFE_ID_RE.match(entry):
                continue
            mdir = os.path.join(mods_dir, entry)
            mm_path = os.path.join(mdir, "manifest.json")
            if os.path.isfile(mm_path):
                try:
                    mm = json.loads(open(mm_path, encoding="utf-8").read())
                    if isinstance(mm, dict):
                        out["modules"].append({
                            "id": entry,
                            "name": str(mm.get("name") or entry)[:80],
                            "version": str(mm.get("version") or out["version"])[:32],
                            "description": str(mm.get("description") or "")[:240],
                            "icon": str(mm.get("icon") or "👑")[:8],
                            "feature": str(mm.get("feature") or "")[:48],
                            "active": (not lic_p) or _has_feature(lic_p, str(mm.get("feature") or "")),
                        })
                        _ingest_manifest(mm, f"modules/{entry}")
                except Exception:
                    continue

    return out


DEFAULT_PRO_UPDATE_URL = "https://isrgo.com/api/pro/latest.tar.gz"


def _parse_ver_tuple(v) -> tuple:
    nums = re.findall(r"\d+", str(v or "0"))
    return tuple(int(x) for x in nums) if nums else (0,)


def _to_bool(val, default: bool = False) -> bool:
    if isinstance(val, bool):
        return val
    if val is None:
        return default
    s = str(val).strip().lower()
    if s in ("1", "true", "yes", "on"):
        return True
    if s in ("0", "false", "no", "off"):
        return False
    return default


def read_update_config() -> dict:
    cfg = {
        "update_url": DEFAULT_PRO_UPDATE_URL,
        "channel": "stable",
        "auto_update": True,
        "auto_update_core": True,
        "auto_update_interval": "6h",
    }
    if os.path.isfile(UPDATE_CFG_FILE):
        try:
            d = json.loads(open(UPDATE_CFG_FILE, encoding="utf-8").read())
            if isinstance(d, dict):
                u = str(d.get("update_url") or "").strip()[:300]
                cfg["update_url"] = u or DEFAULT_PRO_UPDATE_URL
                ch = str(d.get("channel") or "stable").strip().lower()[:32]
                cfg["channel"] = ch if ch in ("stable", "beta") else "stable"
                cfg["auto_update"] = _to_bool(d.get("auto_update"), True)
                cfg["auto_update_core"] = _to_bool(d.get("auto_update_core"), True)
                iv = str(d.get("auto_update_interval") or "6h").strip().lower()
                cfg["auto_update_interval"] = iv if iv in ALLOWED_AUTOUPDATE_INTERVALS else "6h"
        except Exception:
            pass
    return cfg


def get_autoupdate_status() -> dict:
    st = {
        "checked_at": "",
        "status": "never",
        "pro_updated": False,
        "pro_version": "",
        "core_updated": False,
        "core_version": "",
        "message": "",
        "error": "",
    }
    if os.path.isfile(AUTOUPDATE_STATUS_FILE):
        try:
            d = json.loads(open(AUTOUPDATE_STATUS_FILE, encoding="utf-8").read())
            if isinstance(d, dict):
                st.update(d)
        except Exception:
            pass
    return st


def write_autoupdate_status(data: dict) -> dict:
    st = get_autoupdate_status()
    st.update(data or {})
    st["checked_at"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")
    try:
        os.makedirs(PRO_STATE_DIR, exist_ok=True)
        os.chmod(PRO_STATE_DIR, 0o750)
        with open(AUTOUPDATE_STATUS_FILE, "w", encoding="utf-8") as f:
            json.dump(st, f, ensure_ascii=False, indent=2)
        os.chmod(AUTOUPDATE_STATUS_FILE, 0o640)
    except OSError:
        pass
    return st


def is_autoupdate_timer_active() -> bool:
    try:
        res = subprocess.run(
            ["systemctl", "is-active", "isrbox-auto-update.timer"],
            capture_output=True, text=True, timeout=5,
        )
        return res.returncode == 0 and res.stdout.strip() == "active"
    except Exception:
        return False


def apply_pro_autoupdate_timer() -> dict:
    """Enable/configure or disable isrbox-auto-update.timer based on valid Pro license & config."""
    cfg = read_update_config()
    lic = verify_license_key(read_stored_license())
    should_enable = bool(lic.get("valid") and cfg.get("auto_update"))
    iv = cfg.get("auto_update_interval") or "6h"
    cal_map = {
        "6h": "00/6:15:00",
        "12h": "00/12:15:00",
        "daily": "*-*-* 03:30:00",
    }
    on_cal = cal_map.get(iv, "00/6:15:00")

    try:
        if should_enable:
            svc_txt = (
                "[Unit]\n"
                "Description=IsrBox Pro Automatic Updater\n"
                "After=network-online.target mariadb.service\n"
                "Wants=network-online.target\n\n"
                "[Service]\n"
                "Type=oneshot\n"
                "Nice=15\n"
                f"ExecStart={APP_DIR}/bin/samba-manager --cron-auto-update\n"
            )
            tmr_txt = (
                "[Unit]\n"
                "Description=Timer for IsrBox Pro Automatic Updates\n\n"
                "[Timer]\n"
                f"OnCalendar={on_cal}\n"
                "RandomizedDelaySec=15m\n"
                "Persistent=true\n\n"
                "[Install]\n"
                "WantedBy=timers.target\n"
            )
            with open(AUTOUPDATE_SERVICE_FILE, "w", encoding="utf-8") as f:
                f.write(svc_txt)
            with open(AUTOUPDATE_TIMER_FILE, "w", encoding="utf-8") as f:
                f.write(tmr_txt)
            subprocess.run(["systemctl", "daemon-reload"], capture_output=True, timeout=15)
            subprocess.run(["systemctl", "enable", "--now", "isrbox-auto-update.timer"], capture_output=True, timeout=15)
            subprocess.run(["systemctl", "restart", "isrbox-auto-update.timer"], capture_output=True, timeout=15)
        else:
            if os.path.exists(AUTOUPDATE_TIMER_FILE):
                subprocess.run(["systemctl", "disable", "--now", "isrbox-auto-update.timer"], capture_output=True, timeout=15)
    except Exception as e:
        return {"ok": False, "enabled": should_enable, "error": str(e)}
    return {"ok": True, "enabled": should_enable, "active": is_autoupdate_timer_active(), "interval": iv}


def save_update_config(payload) -> dict:
    d = payload if isinstance(payload, dict) else json.loads(payload or "{}")
    cur = read_update_config()
    url = str(d.get("update_url") if "update_url" in d else cur["update_url"]).strip()[:300]
    if url and not re.match(r"^https?://[^\s]+\Z", url):
        raise RuntimeError("URL de mise à jour Pro invalide (https:// requis).")
    ch = str(d.get("channel") if "channel" in d else cur["channel"]).strip().lower()
    if ch not in ("stable", "beta"):
        ch = "stable"
    auto_upd = _to_bool(d.get("auto_update"), cur["auto_update"]) if "auto_update" in d else cur["auto_update"]
    auto_core = _to_bool(d.get("auto_update_core"), cur["auto_update_core"]) if "auto_update_core" in d else cur["auto_update_core"]
    iv = str(d.get("auto_update_interval") if "auto_update_interval" in d else cur["auto_update_interval"]).strip().lower()
    if iv not in ALLOWED_AUTOUPDATE_INTERVALS:
        iv = "6h"

    os.makedirs(PRO_STATE_DIR, exist_ok=True)
    os.chmod(PRO_STATE_DIR, 0o750)
    cfg = {
        "update_url": url or DEFAULT_PRO_UPDATE_URL,
        "channel": ch,
        "auto_update": auto_upd,
        "auto_update_core": auto_core,
        "auto_update_interval": iv,
    }
    with open(UPDATE_CFG_FILE, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False, indent=2)
    os.chmod(UPDATE_CFG_FILE, 0o640)
    timer_info = apply_pro_autoupdate_timer()
    return {"ok": True, "config": cfg, "timer": timer_info}


def get_user_limit_info(conn=None, current_users=None, lic=None) -> dict:
    """Compute effective Samba user quota based on active Ed25519 license (10 on Free)."""
    if lic is None:
        lic = verify_license_key(read_stored_license())
    if current_users is not None:
        user_count = max(0, int(current_users))
    else:
        user_count = 0
        if conn is not None:
            try:
                with conn.cursor() as cur:
                    cur.execute("SELECT COUNT(*) AS c FROM smb_users")
                    row = cur.fetchone()
                    if isinstance(row, dict):
                        user_count = int(row.get("c") or 0)
                    elif row:
                        user_count = int(row[0] or 0)
            except Exception:
                user_count = 0

    payload = lic.get("payload") or {}
    if lic.get("valid"):
        plan = str(payload.get("plan") or "pro").lower()
        plan_label = "IsrBox Pro+" if plan == "pro_cloud" else "IsrBox Pro"
        max_users = max(0, int(payload.get("max_users") or 0))
    else:
        plan = "free"
        plan_label = "IsrBox Free"
        max_users = FREE_MAX_USERS

    at_limit = bool(max_users > 0 and user_count >= max_users)
    exceeded = bool(max_users > 0 and user_count > max_users)
    remaining = max(0, max_users - user_count) if max_users > 0 else None
    return {
        "edition": "pro" if lic.get("valid") else "free",
        "plan": plan,
        "plan_label": plan_label,
        "license_valid": bool(lic.get("valid")),
        "max_users": max_users,
        "user_count": user_count,
        "remaining": remaining,
        "at_limit": at_limit,
        "exceeded": exceeded,
        "upgrade_url": UPGRADE_URL,
    }


def check_can_add_user(conn, username: str = "") -> dict:
    """Enforce Free (10) / Pro (25) / Pro+ (50) user limit before adding a new Samba user."""
    u = str(username or "").strip()
    if conn is not None and u:
        try:
            with conn.cursor() as cur:
                cur.execute("SELECT 1 FROM smb_users WHERE username=%s LIMIT 1", (u,))
                if cur.fetchone():
                    return get_user_limit_info(conn)
        except Exception:
            pass
    info = get_user_limit_info(conn)
    if info["at_limit"]:
        raise RuntimeError(
            f"Limite d'utilisateurs atteinte ({info['user_count']}/{info['max_users']} sur {info['plan_label']}). "
            f"Passez à IsrBox Pro (25 utilisateurs) ou Pro+ (50 utilisateurs) sur {UPGRADE_URL} "
            f"puis activez votre clé dans Administration → Édition Pro."
        )
    return info


def get_pro_status(conn=None, pro_dir: str = PRO_DIR) -> dict:
    """Return full status bundle for Admin panel and Desktop/Mobile boot."""
    raw_key = read_stored_license()
    lic = verify_license_key(raw_key)
    pack = discover_pro_pack(pro_dir=pro_dir, license_payload=lic.get("payload") if lic["valid"] else None)

    ulim = get_user_limit_info(conn=conn, lic=lic)
    user_count = ulim["user_count"]
    user_limit_exceeded = bool(lic["valid"] and ulim["exceeded"])

    active = bool(lic["valid"] and pack["installed"] and not user_limit_exceeded)
    pubkey_ok = bool(_read_pubkey_path())
    masked_key = ""
    if raw_key:
        masked_key = raw_key[:20] + "…" + raw_key[-10:] if len(raw_key) > 36 else raw_key

    return {
        "ok": True,
        "edition": "pro" if active else "community",
        "pro_active": active,
        "pubkey_configured": pubkey_ok,
        "license_valid": bool(lic["valid"]),
        "license_reason": lic["reason"],
        "license_masked": masked_key,
        "license": lic.get("payload") or {},
        "user_count": user_count,
        "user_limit": ulim,
        "user_limit_exceeded": user_limit_exceeded,
        "pro_installed": bool(pack["installed"]),
        "pro_version": pack["version"],
        "modules": pack["modules"],
        "apps": pack["apps"] if active else [],
        "admin_tabs": pack["admin_tabs"] if active else [],
        "js": pack["js"] if active else [],
        "css": pack["css"] if active else [],
        "mobile_js": pack["mobile_js"] if active else [],
        "mobile_css": pack["mobile_css"] if active else [],
        "update_config": read_update_config(),
        "autoupdate_timer_active": is_autoupdate_timer_active(),
        "autoupdate_status": get_autoupdate_status(),
    }


def save_license_key(raw_key: str, conn=None) -> dict:
    key = re.sub(r"\s+", "", str(raw_key or ""))
    res = verify_license_key(key)
    if not res["valid"]:
        reason_map = {
            "no_license": "Clé de licence vide.",
            "invalid_format": "Format de clé invalide (doit commencer par ISRBOX-PRO.).",
            "invalid_encoding": "Encodage de clé invalide.",
            "invalid_payload": "Contenu de licence invalide.",
            "pubkey_not_configured": "Clé publique Ed25519 non configurée (bin/pro_public.pem).",
            "invalid_signature": "Signature cryptographique Ed25519 invalide.",
            "expired": "Cette licence IsrBox Pro est expirée.",
        }
        raise RuntimeError(reason_map.get(res["reason"], f"Licence invalide ({res['reason']})."))

    os.makedirs(PRO_STATE_DIR, exist_ok=True)
    os.chmod(PRO_STATE_DIR, 0o750)
    with open(LICENSE_FILE, "w", encoding="utf-8") as f:
        f.write(key + "\n")
    os.chmod(LICENSE_FILE, 0o600)
    apply_pro_autoupdate_timer()
    return get_pro_status(conn=conn)


def clear_license_key(conn=None) -> dict:
    if os.path.isfile(LICENSE_FILE):
        try:
            os.unlink(LICENSE_FILE)
        except OSError:
            pass
    apply_pro_autoupdate_timer()
    return get_pro_status(conn=conn)


def _safe_extract_tar(tgz_path: str, dest_dir: str):
    real_dest = os.path.realpath(dest_dir)
    with tarfile.open(tgz_path, "r:*") as tf:
        members = tf.getmembers()
        if len(members) > 5000:
            raise RuntimeError("Archive Pro trop grande (> 5000 fichiers).")
        total_size = 0
        for m in members:
            if m.issym() or m.islnk() or m.isdev():
                raise RuntimeError(f"Entrée non autorisée dans le pack Pro : {m.name}")
            raw_name = str(m.name or "")
            if raw_name.startswith("/") or "\\" in raw_name or ".." in raw_name.split("/"):
                raise RuntimeError(f"Chemin interdit dans le pack Pro : {m.name}")
            name = raw_name[2:] if raw_name.startswith("./") else raw_name
            if not name or name == ".":
                continue
            total_size += int(m.size or 0)
            if total_size > MAX_PACK_BYTES * 2:
                raise RuntimeError("Taille décompressée excessive.")
            target = os.path.realpath(os.path.join(real_dest, name))
            if target != real_dest and not target.startswith(real_dest + os.sep):
                raise RuntimeError(f"Traversée de chemin bloquée : {m.name}")
        for m in members:
            raw_name = str(m.name or "")
            name = raw_name[2:] if raw_name.startswith("./") else raw_name
            if not name or name == ".":
                continue
            target = os.path.join(real_dest, name)
            if m.isdir():
                os.makedirs(target, exist_ok=True)
            elif m.isfile():
                os.makedirs(os.path.dirname(target), exist_ok=True)
                src_f = tf.extractfile(m)
                if src_f is not None:
                    with src_f, open(target, "wb") as out_f:
                        shutil.copyfileobj(src_f, out_f)


def install_pro_pack(tgz_path: str, pro_dir: str = PRO_DIR, conn=None) -> dict:
    """Safely extract and atomically install an IsrBox Pro `.tar.gz` pack."""
    if not tgz_path or not os.path.isfile(tgz_path):
        raise RuntimeError("Fichier pack Pro (.tar.gz) introuvable.")
    if os.path.getsize(tgz_path) > MAX_PACK_BYTES:
        raise RuntimeError("Pack Pro trop volumineux (max 120 Mo).")

    stage_root = tempfile.mkdtemp(prefix="isrpro_stage_")
    try:
        _safe_extract_tar(tgz_path, stage_root)
        # Support archive having manifest.json at root OR under a single `pro/` top folder
        src_root = stage_root
        if not os.path.isfile(os.path.join(src_root, "manifest.json")):
            cand = os.path.join(stage_root, "pro")
            if os.path.isfile(os.path.join(cand, "manifest.json")):
                src_root = cand
            else:
                raise RuntimeError("Archive Pro invalide : manifest.json introuvable.")

        # Validate manifest JSON before swapping
        m = json.loads(open(os.path.join(src_root, "manifest.json"), encoding="utf-8").read())
        if not isinstance(m, dict) or not m.get("version"):
            raise RuntimeError("manifest.json Pro invalide (champ version requis).")

        parent = os.path.dirname(os.path.abspath(pro_dir))
        os.makedirs(parent, exist_ok=True)
        backup_dir = pro_dir + ".old"
        new_dir = pro_dir + ".new"
        if os.path.exists(new_dir):
            shutil.rmtree(new_dir, ignore_errors=True)
        shutil.copytree(src_root, new_dir)

        # Normalize permissions (readable by www-data for web/ assets, 0750 for bin/)
        for root, dirs, files in os.walk(new_dir):
            os.chmod(root, 0o755)
            for fn in files:
                fp = os.path.join(root, fn)
                os.chmod(fp, 0o755 if fn.endswith(".py") or fn.endswith(".sh") else 0o644)

        if os.path.exists(backup_dir):
            shutil.rmtree(backup_dir, ignore_errors=True)
        if os.path.exists(pro_dir):
            os.rename(pro_dir, backup_dir)
        os.rename(new_dir, pro_dir)
        if os.path.exists(backup_dir):
            shutil.rmtree(backup_dir, ignore_errors=True)
        # Restart running Pro background agent(s) so updated code loads into memory immediately
        try:
            subprocess.run(["systemctl", "try-restart", "isrbox-remote-agent.service"], capture_output=True, timeout=15)
        except Exception:
            pass
    finally:
        shutil.rmtree(stage_root, ignore_errors=True)

    apply_pro_autoupdate_timer()
    return get_pro_status(conn=conn, pro_dir=pro_dir)


def uninstall_pro_pack(pro_dir: str = PRO_DIR, conn=None) -> dict:
    if os.path.isdir(pro_dir):
        shutil.rmtree(pro_dir, ignore_errors=True)
    return get_pro_status(conn=conn, pro_dir=pro_dir)


def _derive_pro_meta_url(download_url: str) -> str:
    u = str(download_url or "").strip()
    if u.endswith(".tar.gz"):
        return u[:-7]
    if u.endswith(".tgz"):
        return u[:-4]
    return u


def check_pro_update(conn=None, pro_dir: str = PRO_DIR) -> dict:
    """Query configured Pro update server metadata endpoint to see if a newer pack is available."""
    cfg = read_update_config()
    raw_key = read_stored_license()
    lic = verify_license_key(raw_key)
    pack = discover_pro_pack(pro_dir=pro_dir, license_payload=lic.get("payload") if lic["valid"] else None)
    cur_v = str(pack.get("version") or "")
    installed = bool(pack.get("installed"))

    if not lic["valid"]:
        return {
            "ok": True,
            "pro_licensed": False,
            "installed": installed,
            "current_version": cur_v,
            "remote_version": "",
            "update_available": False,
            "channel": cfg.get("channel") or "stable",
            "notes": "",
            "sha256": "",
            "error": "",
        }

    meta_url = _derive_pro_meta_url(cfg.get("update_url") or DEFAULT_PRO_UPDATE_URL)
    if not meta_url:
        return {
            "ok": True,
            "pro_licensed": True,
            "installed": installed,
            "current_version": cur_v,
            "remote_version": "",
            "update_available": False,
            "channel": cfg.get("channel") or "stable",
            "notes": "",
            "sha256": "",
            "error": "URL de mise à jour Pro non configurée.",
        }

    req = urllib.request.Request(
        meta_url,
        headers={
            "User-Agent": "IsrBox-Pro-Updater/1.1",
            "X-IsrBox-License": raw_key,
            "X-IsrBox-Channel": cfg.get("channel") or "stable",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read(65536).decode("utf-8", errors="replace"))
        if not isinstance(data, dict):
            raise RuntimeError("Réponse métadonnées Pro invalide.")
        rem_v = str(data.get("version") or "").strip()
        avail = bool(data.get("available", bool(rem_v)))
        upd = False
        if avail and rem_v:
            if not installed or not cur_v:
                upd = True
            else:
                upd = _parse_ver_tuple(rem_v) > _parse_ver_tuple(cur_v)
        return {
            "ok": True,
            "pro_licensed": True,
            "installed": installed,
            "current_version": cur_v,
            "remote_version": rem_v,
            "update_available": upd,
            "channel": str(data.get("channel") or cfg.get("channel") or "stable"),
            "notes": str(data.get("notes") or ""),
            "sha256": str(data.get("sha256") or ""),
            "error": "",
        }
    except urllib.error.HTTPError as e:
        err_msg = f"HTTP {e.code} : {e.reason}"
        return {
            "ok": True,
            "pro_licensed": True,
            "installed": installed,
            "current_version": cur_v,
            "remote_version": "",
            "update_available": False,
            "channel": cfg.get("channel") or "stable",
            "notes": "",
            "sha256": "",
            "error": err_msg,
        }
    except Exception as e:
        return {
            "ok": True,
            "pro_licensed": True,
            "installed": installed,
            "current_version": cur_v,
            "remote_version": "",
            "update_available": False,
            "channel": cfg.get("channel") or "stable",
            "notes": "",
            "sha256": "",
            "error": str(e),
        }


def update_pro_online(conn=None, pro_dir: str = PRO_DIR) -> dict:
    """Download, verify SHA-256, and install latest Pro pack from configured release server."""
    cfg = read_update_config()
    url = cfg.get("update_url") or ""
    if not url:
        raise RuntimeError("Aucune URL de serveur de mise à jour Pro configurée.")
    raw_key = read_stored_license()
    lic = verify_license_key(raw_key)
    if not lic["valid"]:
        raise RuntimeError("Une licence IsrBox Pro valide est requise pour télécharger la mise à jour.")

    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "IsrBox-Pro-Updater/1.1",
            "X-IsrBox-License": raw_key,
            "X-IsrBox-Channel": cfg.get("channel") or "stable",
        },
    )
    tmp_f = tempfile.NamedTemporaryFile(prefix="isrpro_dl_", suffix=".tar.gz", delete=False)
    tmp_path = tmp_f.name
    try:
        hasher = hashlib.sha256()
        expected_sha = ""
        with urllib.request.urlopen(req, timeout=60) as resp:
            expected_sha = str(resp.headers.get("X-IsrBox-Pro-SHA256") or "").strip().lower()
            total = 0
            while True:
                chunk = resp.read(65536)
                if not chunk:
                    break
                total += len(chunk)
                if total > MAX_PACK_BYTES:
                    raise RuntimeError("Téléchargement Pro trop volumineux (> 120 Mo).")
                hasher.update(chunk)
                tmp_f.write(chunk)
        tmp_f.close()
        if expected_sha and re.match(r"^[0-9a-f]{64}\Z", expected_sha):
            got_sha = hasher.hexdigest().lower()
            if got_sha != expected_sha:
                raise RuntimeError(f"Intégrité SHA-256 invalide pour le pack Pro (attendu {expected_sha[:12]}…, reçu {got_sha[:12]}…).")
        return install_pro_pack(tmp_path, pro_dir=pro_dir, conn=conn)
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Serveur Pro a répondu HTTP {e.code} : {e.reason}")
    except urllib.error.URLError as e:
        raise RuntimeError(f"Impossible de joindre le serveur Pro : {e.reason}")
    finally:
        try:
            tmp_f.close()
        except Exception:
            pass
        if os.path.isfile(tmp_path):
            try:
                os.unlink(tmp_path)
            except OSError:
                pass


def exec_pro_handler(conn, subcmd: str, args: list, pro_dir: str = PRO_DIR):
    """Dynamically dispatch a `--api-pro-exec <subcmd>` call to a Pro module Python handler."""
    st = get_pro_status(conn=conn, pro_dir=pro_dir)
    if not st["pro_active"]:
        raise RuntimeError("IsrBox Pro n'est pas activé (licence valide requise).")

    pack = discover_pro_pack(pro_dir=pro_dir, license_payload=st.get("license"))
    py_rel = pack["python_handlers"].get(str(subcmd))
    if not py_rel:
        raise RuntimeError(f"Commande Pro inconnue : {subcmd}")

    real_pro = os.path.realpath(pro_dir)
    py_path = os.path.realpath(os.path.join(real_pro, py_rel))
    if not py_path.startswith(real_pro + os.sep) or not os.path.isfile(py_path):
        raise RuntimeError("Module Pro introuvable ou hors périmètre.")

    mod_name = "isrbox_pro_mod_" + re.sub(r"[^a-zA-Z0-9_]", "_", subcmd)
    spec = importlib.util.spec_from_file_location(mod_name, py_path)
    if spec is None or spec.loader is None:
        raise RuntimeError("Impossible de charger le module Pro.")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    if not hasattr(mod, "handle_pro_command"):
        raise RuntimeError("Le module Pro ne définit pas handle_pro_command(conn, cmd, args).")
    return mod.handle_pro_command(conn, str(subcmd), list(args or []))
