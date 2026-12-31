#!/usr/bin/env python3
"""
IsrBox Local AI Engine & Ollama Manager (CPU-friendly, privacy-first).

Features:
  - Hardware auto-detection (CPU cores, RAM, optional GPU) with recommended model sizing
  - On-demand Ollama installation locked to 127.0.0.1:11434 (never exposed to LAN/WAN)
  - Optional remote LAN Ollama server mode for users who have a dedicated GPU PC
  - Background model download with live percentage tracking (/run/isrbox-ai-pull.json)
  - Per-user conversation history in MariaDB (ai_conversations)
  - Safe text extraction from user files (TXT, MD, Code, PDF, DOCX, ODT, EPUB, XLSX)
"""
from datetime import datetime
import fcntl
import json
import os
import re
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
import zipfile

AI_SETTINGS_KEY = "ai_config"
LOCAL_OLLAMA_URL = "http://127.0.0.1:11434"
PULL_STATE_PATH = "/run/isrbox-ai-pull.json"
SYSTEMD_OVERRIDE_DIR = "/etc/systemd/system/ollama.service.d"
SYSTEMD_OVERRIDE_FILE = os.path.join(SYSTEMD_OVERRIDE_DIR, "isrbox.conf")

MODEL_NAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._:/-]{1,79}$")

RECOMMENDED_MODELS = [
    {
        "id": "qwen2.5:1.5b",
        "label": "Qwen 2.5 — 1.5B",
        "size_gb": 1.0,
        "min_ram_gb": 3,
        "tier": "light",
        "speed": {"fr": "Très rapide (CPU)", "en": "Very fast (CPU)", "es": "Muy rápido (CPU)"},
        "desc": {
            "fr": "Ultra-léger et rapide sur tout PC sans carte graphique. Idéal pour le chat, les résumés courts et la traduction.",
            "en": "Ultra-light and fast on any CPU-only machine. Great for chat, quick summaries and translation.",
            "es": "Ultraligero y rápido en cualquier PC sin GPU. Ideal para chat, resúmenes cortos y traducción.",
        },
    },
    {
        "id": "llama3.2:1b",
        "label": "Llama 3.2 — 1B",
        "size_gb": 1.3,
        "min_ram_gb": 3,
        "tier": "light",
        "speed": {"fr": "Très rapide (CPU)", "en": "Very fast (CPU)", "es": "Muy rápido (CPU)"},
        "desc": {
            "fr": "Modèle compact signé Meta, très réactif sur les petits serveurs et mini-PC.",
            "en": "Compact Meta model, very responsive on low-power servers and mini-PCs.",
            "es": "Modelo compacto de Meta, muy ágil en servidores modestos y mini-PC.",
        },
    },
    {
        "id": "qwen2.5:3b",
        "label": "Qwen 2.5 — 3B",
        "size_gb": 1.9,
        "min_ram_gb": 6,
        "tier": "balanced",
        "speed": {"fr": "Fluide (CPU 8 Go+)", "en": "Smooth (8 GB+ CPU)", "es": "Fluido (CPU 8 GB+)"},
        "desc": {
            "fr": "Meilleur compromis qualité / vitesse en français sur CPU. Excellent pour résumer PDF, mails et documents.",
            "en": "Best quality/speed balance on CPU. Excellent for summarizing PDFs, emails and documents.",
            "es": "Mejor equilibrio calidad/velocidad en CPU. Excelente para resumir PDFs, correos y documentos.",
        },
    },
    {
        "id": "llama3.2:3b",
        "label": "Llama 3.2 — 3B",
        "size_gb": 2.0,
        "min_ram_gb": 6,
        "tier": "balanced",
        "speed": {"fr": "Fluide (CPU 8 Go+)", "en": "Smooth (8 GB+ CPU)", "es": "Fluido (CPU 8 GB+)"},
        "desc": {
            "fr": "Modèle polyvalent de Meta, très bon pour la rédaction d'emails et les questions-réponses.",
            "en": "Versatile Meta model, great for drafting emails and Q&A.",
            "es": "Modelo versátil de Meta, muy bueno para redactar correos y preguntas.",
        },
    },
    {
        "id": "qwen2.5-coder:3b",
        "label": "Qwen 2.5 Coder — 3B",
        "size_gb": 1.9,
        "min_ram_gb": 6,
        "tier": "balanced",
        "speed": {"fr": "Fluide (CPU 8 Go+)", "en": "Smooth (8 GB+ CPU)", "es": "Fluido (CPU 8 GB+)"},
        "desc": {
            "fr": "Spécialisé en programmation, scripts Bash/Python/PHP et aide technique dans le Bloc-notes.",
            "en": "Specialized in coding, Bash/Python/PHP scripts and technical help in Notepad.",
            "es": "Especializado en programación, scripts Bash/Python/PHP y ayuda técnica.",
        },
    },
    {
        "id": "gemma3:4b",
        "label": "Gemma 3 — 4B",
        "size_gb": 3.3,
        "min_ram_gb": 8,
        "tier": "quality",
        "speed": {"fr": "Modéré (CPU 8-16 Go)", "en": "Moderate (8-16 GB CPU)", "es": "Moderado (CPU 8-16 GB)"},
        "desc": {
            "fr": "Modèle Google très soigné en rédaction, synthèse de documents et multilingue.",
            "en": "Polished Google model for writing, document synthesis and multilingual tasks.",
            "es": "Modelo de Google muy cuidado para redacción, síntesis de documentos e idiomas.",
        },
    },
    {
        "id": "mistral:7b",
        "label": "Mistral — 7B",
        "size_gb": 4.1,
        "min_ram_gb": 12,
        "tier": "heavy",
        "speed": {"fr": "Lent sur CPU / Rapide GPU", "en": "Slow on CPU / Fast GPU", "es": "Lento en CPU / Rápido GPU"},
        "desc": {
            "fr": "Excellent en français et en raisonnement. Recommandé avec 16 Go de RAM ou un GPU.",
            "en": "Strong French & reasoning quality. Recommended with 16 GB RAM or GPU.",
            "es": "Excelente razonamiento y redacción. Recomendado con 16 GB RAM o GPU.",
        },
    },
    {
        "id": "qwen2.5:7b",
        "label": "Qwen 2.5 — 7B",
        "size_gb": 4.7,
        "min_ram_gb": 12,
        "tier": "heavy",
        "speed": {"fr": "Lent sur CPU / Rapide GPU", "en": "Slow on CPU / Fast GPU", "es": "Lento en CPU / Rápido GPU"},
        "desc": {
            "fr": "Modèle avancé très précis pour l'analyse longue de fichiers. Recommandé avec 16 Go RAM ou GPU.",
            "en": "Advanced model with high precision on long document analysis (16 GB RAM or GPU).",
            "es": "Modelo avanzado muy preciso para análisis largo de archivos (16 GB RAM o GPU).",
        },
    },
]

DEFAULT_SYSTEM_PROMPT = (
    "Tu es IsrBox AI, l'assistant personnel privé intégré au serveur NAS/Cloud IsrBox. "
    "Réponds toujours dans la langue de l'utilisateur de manière claire, structurée et concise. "
    "Toutes les données restent strictement privées sur le serveur local. "
    "Lorsque l'utilisateur joint un document ou un email, appuie-toi fidèlement sur son contenu sans inventer de faits."
)

_PULL_LOCK = threading.Lock()


def detect_hardware():
    cores = os.cpu_count() or 2
    ram_total_gb = 4.0
    ram_avail_gb = 2.0
    try:
        info = {}
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                if ":" in line:
                    k, v = line.split(":", 1)
                    parts = v.strip().split()
                    if parts and parts[0].isdigit():
                        info[k.strip()] = int(parts[0])
        if "MemTotal" in info:
            ram_total_gb = round(info["MemTotal"] / (1024 * 1024), 1)
        if "MemAvailable" in info:
            ram_avail_gb = round(info["MemAvailable"] / (1024 * 1024), 1)
    except Exception:
        pass

    gpu_name = ""
    has_gpu = False
    if shutil.which("nvidia-smi"):
        try:
            r = subprocess.run(
                ["nvidia-smi", "--query-gpu=name", "--format=csv,noheader"],
                capture_output=True, text=True, timeout=3,
            )
            if r.returncode == 0 and r.stdout.strip():
                gpu_name = r.stdout.strip().splitlines()[0].strip()
                has_gpu = True
        except Exception:
            pass
    elif os.path.exists("/dev/kfd"):
        has_gpu = True
        gpu_name = "AMD ROCm GPU"

    if has_gpu and ram_total_gb >= 8:
        rec_model = "qwen2.5:7b"
        profile = "gpu"
    elif ram_total_gb < 5.5:
        rec_model = "qwen2.5:1.5b"
        profile = "light"
    elif ram_total_gb < 13.0:
        rec_model = "qwen2.5:3b"
        profile = "balanced"
    else:
        rec_model = "gemma3:4b"
        profile = "comfortable"

    # Keep at least 1 core free for Samba/Apache/Firefox on CPU-only servers
    rec_threads = max(1, min(cores - 1, max(2, cores // 2))) if cores > 2 else max(1, cores)

    return {
        "cpu_cores": cores,
        "ram_total_gb": ram_total_gb,
        "ram_avail_gb": ram_avail_gb,
        "has_gpu": has_gpu,
        "gpu_name": gpu_name,
        "profile": profile,
        "recommended_model": rec_model,
        "recommended_threads": rec_threads,
    }


def validate_remote_url(raw_url):
    u = str(raw_url or "").strip().rstrip("/")
    if not u:
        return ""
    p = urllib.parse.urlparse(u)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("Invalid remote Ollama URL (must start with http:// or https://).")
    if p.username or p.password:
        raise ValueError("Credentials in remote URL are not supported.")
    port_part = f":{p.port}" if p.port else ""
    return f"{p.scheme}://{p.hostname}{port_part}"


def sanitize_ai_config(raw):
    hw = detect_hardware()
    d = raw if isinstance(raw, dict) else {}
    mode = str(d.get("mode") or "local").strip().lower()
    if mode not in ("local", "remote"):
        mode = "local"
    remote_url = ""
    if d.get("remote_url"):
        try:
            remote_url = validate_remote_url(d.get("remote_url"))
        except ValueError:
            remote_url = ""
    try:
        threads = int(d.get("cpu_threads", 0) or 0)
    except Exception:
        threads = 0
    threads = max(0, min(threads, max(1, hw["cpu_cores"])))

    try:
        max_tokens = int(d.get("max_tokens", 1024) or 1024)
    except Exception:
        max_tokens = 1024
    max_tokens = max(128, min(max_tokens, 4096))

    try:
        ctx_chars = int(d.get("context_chars", 12000) or 12000)
    except Exception:
        ctx_chars = 12000
    ctx_chars = max(2000, min(ctx_chars, 40000))

    try:
        temp = float(d.get("temperature", 0.4))
    except Exception:
        temp = 0.4
    temp = round(max(0.0, min(temp, 1.5)), 2)

    def_model = str(d.get("default_model") or "").strip()
    if def_model and not MODEL_NAME_RE.match(def_model):
        def_model = ""

    sys_prompt = str(d.get("system_prompt") or "").strip()
    if not sys_prompt:
        sys_prompt = DEFAULT_SYSTEM_PROMPT
    sys_prompt = sys_prompt[:2000]

    return {
        "enabled": bool(d.get("enabled", False)),
        "mode": mode,
        "remote_url": remote_url,
        "default_model": def_model,
        "cpu_threads": threads,
        "max_tokens": max_tokens,
        "context_chars": ctx_chars,
        "temperature": temp,
        "system_prompt": sys_prompt,
    }


def load_ai_config(conn):
    raw = {}
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT v FROM settings WHERE k=%s", (AI_SETTINGS_KEY,))
            row = cur.fetchone()
            if row and row.get("v"):
                raw = json.loads(row["v"])
    except Exception:
        raw = {}
    return sanitize_ai_config(raw)


def save_ai_config(conn, patch_or_cfg):
    cur_cfg = load_ai_config(conn)
    if isinstance(patch_or_cfg, dict):
        merged = dict(cur_cfg)
        for k in ("enabled", "mode", "remote_url", "default_model", "cpu_threads", "max_tokens", "context_chars", "temperature", "system_prompt"):
            if k in patch_or_cfg:
                merged[k] = patch_or_cfg[k]
    else:
        merged = cur_cfg
    clean = sanitize_ai_config(merged)
    with conn.cursor() as cur:
        cur.execute(
            "REPLACE INTO settings (k, v) VALUES (%s, %s)",
            (AI_SETTINGS_KEY, json.dumps(clean, ensure_ascii=False)),
        )
    conn.commit()
    return clean


def get_effective_endpoint(cfg):
    if cfg.get("mode") == "remote" and cfg.get("remote_url"):
        return cfg["remote_url"]
    return LOCAL_OLLAMA_URL


def is_ollama_installed():
    return bool(shutil.which("ollama") or os.path.isfile("/usr/local/bin/ollama"))


def is_ollama_service_active():
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        return False
    try:
        r = subprocess.run(["systemctl", "is-active", "ollama"], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() == "active"
    except Exception:
        return False


def _ollama_http_json(endpoint, path, method="GET", payload=None, timeout=4):
    url = endpoint.rstrip("/") + path
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        raw = resp.read().decode("utf-8", errors="replace")
        return json.loads(raw) if raw.strip() else {}


def list_installed_models(endpoint):
    try:
        res = _ollama_http_json(endpoint, "/api/tags", method="GET", timeout=3)
        models = []
        for m in res.get("models") or []:
            name = str(m.get("name") or "").strip()
            if not name:
                continue
            sz = int(m.get("size") or 0)
            models.append({
                "name": name,
                "size_bytes": sz,
                "size_gb": round(sz / (1024 ** 3), 2) if sz > 0 else 0,
                "modified_at": str(m.get("modified_at") or ""),
                "family": str((m.get("details") or {}).get("family") or ""),
                "parameter_size": str((m.get("details") or {}).get("parameter_size") or ""),
                "quantization": str((m.get("details") or {}).get("quantization_level") or ""),
            })
        return True, models
    except Exception:
        return False, []


def ensure_ollama_override():
    os.makedirs(SYSTEMD_OVERRIDE_DIR, exist_ok=True)
    content = (
        "[Service]\n"
        "Environment=\"OLLAMA_HOST=127.0.0.1:11434\"\n"
        "Environment=\"OLLAMA_NUM_PARALLEL=1\"\n"
        "Environment=\"OLLAMA_MAX_LOADED_MODELS=1\"\n"
        "Environment=\"OLLAMA_KEEP_ALIVE=5m\"\n"
    )
    with open(SYSTEMD_OVERRIDE_FILE, "w", encoding="utf-8") as f:
        f.write(content)
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.run(["systemctl", "daemon-reload"], capture_output=True, text=True, timeout=15)


def start_ollama_service():
    if not is_ollama_installed():
        raise RuntimeError("Ollama is not installed on this server.")
    ensure_ollama_override()
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.run(["systemctl", "enable", "ollama"], capture_output=True, text=True, timeout=15)
        r = subprocess.run(["systemctl", "restart", "ollama"], capture_output=True, text=True, timeout=30)
        if r.returncode != 0:
            raise RuntimeError(f"Failed to start ollama service: {(r.stderr or r.stdout)[-300:]}")
    for _ in range(15):
        ok, _ = list_installed_models(LOCAL_OLLAMA_URL)
        if ok:
            return True
        time.sleep(0.5)
    return is_ollama_service_active()


def stop_ollama_service():
    if shutil.which("systemctl") and os.path.isdir("/run/systemd/system"):
        subprocess.run(["systemctl", "stop", "ollama"], capture_output=True, text=True, timeout=20)
    return True


def install_ollama(conn, auto_pull_recommended=True):
    if not is_ollama_installed():
        env = dict(os.environ, DEBIAN_FRONTEND="noninteractive")
        # Official Ollama Linux installer (installs binary + ollama systemd unit)
        cmd = "curl -fsSL https://ollama.com/install.sh | sh"
        r = subprocess.run(["bash", "-lc", cmd], env=env, capture_output=True, text=True, timeout=600)
        if r.returncode != 0 and not is_ollama_installed():
            raise RuntimeError(f"Ollama installation failed: {(r.stderr or r.stdout)[-400:]}")
        if not is_ollama_installed():
            raise RuntimeError("Ollama installer finished but binary was not found.")

    start_ollama_service()
    hw = detect_hardware()
    cfg = load_ai_config(conn)
    patch = {"enabled": True, "mode": "local"}
    if not cfg.get("default_model"):
        patch["default_model"] = hw["recommended_model"]
    cfg = save_ai_config(conn, patch)

    ok, models = list_installed_models(LOCAL_OLLAMA_URL)
    if auto_pull_recommended and ok and not models:
        start_pull_model(conn, cfg["default_model"] or hw["recommended_model"])

    return get_ai_admin_status(conn)


def _write_pull_state(state):
    try:
        tmp = PULL_STATE_PATH + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(state, f, ensure_ascii=False)
        os.chmod(tmp, 0o644)
        os.replace(tmp, PULL_STATE_PATH)
    except Exception:
        pass


def get_pull_state():
    try:
        if os.path.isfile(PULL_STATE_PATH):
            with open(PULL_STATE_PATH, "r", encoding="utf-8") as f:
                st = json.load(f)
            if isinstance(st, dict):
                # Clear stale state older than 2 hours if not running
                if not st.get("running") and (time.time() - float(st.get("ts") or 0)) > 7200:
                    return {"running": False}
                return st
    except Exception:
        pass
    return {"running": False}


def start_pull_model(conn, model_name):
    m = str(model_name or "").strip()
    if not MODEL_NAME_RE.match(m):
        raise ValueError("Invalid model name.")
    cfg = load_ai_config(conn)
    endpoint = get_effective_endpoint(cfg)

    with _PULL_LOCK:
        cur_st = get_pull_state()
        if cur_st.get("running"):
            return cur_st
        init_st = {
            "running": True,
            "model": m,
            "status": "starting",
            "completed": 0,
            "total": 0,
            "pct": 0,
            "error": "",
            "ts": time.time(),
        }
        _write_pull_state(init_st)

    def _worker():
        state = dict(init_st)
        try:
            url = endpoint.rstrip("/") + "/api/pull"
            req = urllib.request.Request(
                url,
                data=json.dumps({"name": m, "stream": True}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=1800) as resp:
                for raw_line in resp:
                    line = raw_line.decode("utf-8", errors="replace").strip()
                    if not line:
                        continue
                    try:
                        evt = json.loads(line)
                    except Exception:
                        continue
                    if evt.get("error"):
                        raise RuntimeError(str(evt["error"]))
                    state["status"] = str(evt.get("status") or state["status"])
                    if evt.get("total"):
                        state["total"] = int(evt.get("total") or 0)
                        state["completed"] = int(evt.get("completed") or 0)
                        if state["total"] > 0:
                            state["pct"] = min(100, int((state["completed"] / state["total"]) * 100))
                    state["ts"] = time.time()
                    _write_pull_state(state)
            state["running"] = False
            state["status"] = "success"
            state["pct"] = 100
            state["ts"] = time.time()
            _write_pull_state(state)
        except Exception as e:
            state["running"] = False
            state["status"] = "error"
            state["error"] = str(e)[:300]
            state["ts"] = time.time()
            _write_pull_state(state)

    threading.Thread(target=_worker, daemon=True).start()
    return init_st


def delete_model(conn, model_name):
    m = str(model_name or "").strip()
    if not MODEL_NAME_RE.match(m):
        raise ValueError("Invalid model name.")
    cfg = load_ai_config(conn)
    endpoint = get_effective_endpoint(cfg)
    _ollama_http_json(endpoint, "/api/delete", method="DELETE", payload={"name": m}, timeout=20)
    # If deleted model was default, fall back to another installed model
    if cfg.get("default_model") == m:
        _, mods = list_installed_models(endpoint)
        save_ai_config(conn, {"default_model": mods[0]["name"] if mods else ""})
    return True


def get_ai_admin_status(conn):
    cfg = load_ai_config(conn)
    hw = detect_hardware()
    installed = is_ollama_installed()
    endpoint = get_effective_endpoint(cfg)
    reachable, models = list_installed_models(endpoint) if (installed or cfg["mode"] == "remote") else (False, [])
    svc_active = is_ollama_service_active() if cfg["mode"] == "local" else reachable
    ready = bool(cfg["enabled"] and reachable and len(models) > 0)

    active_model = cfg.get("default_model") or ""
    model_names = [m["name"] for m in models]
    if active_model and model_names and active_model not in model_names:
        # Match tagless prefix (e.g. qwen2.5:3b vs qwen2.5:3b-instruct) or fallback
        if f"{active_model}:latest" in model_names:
            active_model = f"{active_model}:latest"
        else:
            active_model = model_names[0]
    elif not active_model and model_names:
        active_model = model_names[0]

    try:
        adm_tasks = list_admin_tasks(conn)
        adm_runs = list_admin_runs(conn, limit=30)
    except Exception:
        adm_tasks = []
        adm_runs = []

    return {
        "installed": installed,
        "service_active": svc_active,
        "reachable": reachable,
        "ready": ready,
        "endpoint": endpoint,
        "active_model": active_model,
        "config": cfg,
        "hardware": hw,
        "models": models,
        "catalog": RECOMMENDED_MODELS,
        "pull": get_pull_state(),
        "timer_active": is_ai_tasks_timer_active(),
        "task_presets": ADMIN_TASK_PRESETS,
        "admin_tasks": adm_tasks,
        "admin_runs": adm_runs,
    }


def ensure_ai_tables(conn):
    with conn.cursor() as cur:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS ai_conversations (
              id VARCHAR(40) PRIMARY KEY,
              username VARCHAR(64) NOT NULL,
              title VARCHAR(255) NOT NULL,
              model VARCHAR(80) NOT NULL DEFAULT '',
              messages MEDIUMTEXT NOT NULL,
              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
              INDEX idx_ai_user_upd (username, updated_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """
        )
    conn.commit()


def list_conversations(conn, username, limit=40):
    ensure_ai_tables(conn)
    out = []
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, title, model, updated_at FROM ai_conversations WHERE username=%s ORDER BY updated_at DESC LIMIT %s",
            (username, int(limit)),
        )
        for r in cur.fetchall() or []:
            out.append({
                "id": str(r["id"]),
                "title": str(r["title"] or "Conversation"),
                "model": str(r["model"] or ""),
                "updated_at": str(r["updated_at"] or ""),
            })
    return out


def get_conversation(conn, username, conv_id):
    ensure_ai_tables(conn)
    cid = str(conv_id or "").strip()
    if not cid:
        return None
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, title, model, messages, updated_at FROM ai_conversations WHERE id=%s AND username=%s",
            (cid, username),
        )
        row = cur.fetchone()
        if not row:
            return None
        try:
            msgs = json.loads(row["messages"] or "[]")
            if not isinstance(msgs, list):
                msgs = []
        except Exception:
            msgs = []
        return {
            "id": str(row["id"]),
            "title": str(row["title"] or "Conversation"),
            "model": str(row["model"] or ""),
            "messages": msgs,
            "updated_at": str(row["updated_at"] or ""),
        }


def delete_conversation(conn, username, conv_id):
    ensure_ai_tables(conn)
    cid = str(conv_id or "").strip()
    if not cid:
        return False
    with conn.cursor() as cur:
        cur.execute("DELETE FROM ai_conversations WHERE id=%s AND username=%s", (cid, username))
    conn.commit()
    return True


def save_conversation_turn(conn, username, conv_id, model, user_text, assistant_text, attachment_label=""):
    ensure_ai_tables(conn)
    cid = str(conv_id or "").strip()
    if cid and not re.match(r"^[a-zA-Z0-9_-]{4,40}$", cid):
        cid = ""
    existing = get_conversation(conn, username, cid) if cid else None
    msgs = list(existing["messages"]) if existing else []

    now_str = time.strftime("%Y-%m-%d %H:%M:%S")
    u_entry = {"role": "user", "content": str(user_text or ""), "ts": now_str}
    if attachment_label:
        u_entry["attachment"] = str(attachment_label)[:200]
    msgs.append(u_entry)
    msgs.append({"role": "assistant", "content": str(assistant_text or ""), "ts": now_str})
    # Keep last 40 turns max to prevent unbounded DB growth
    if len(msgs) > 80:
        msgs = msgs[-80:]

    if existing:
        title = existing["title"]
        cid = existing["id"]
    else:
        cid = cid or ("ai_" + uuid.uuid4().hex[:16])
        raw_t = str(user_text or attachment_label or "Conversation").strip().splitlines()[0]
        title = (raw_t[:72] + ("…" if len(raw_t) > 72 else "")) or "Conversation"

    mod_clean = str(model or "")[:80]
    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO ai_conversations (id, username, title, model, messages)
            VALUES (%s, %s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE
              model = VALUES(model),
              messages = VALUES(messages),
              updated_at = CURRENT_TIMESTAMP
            """,
            (cid, username, title, mod_clean, json.dumps(msgs, ensure_ascii=False)),
        )
    conn.commit()
    return {"id": cid, "title": title, "model": mod_clean, "messages": msgs}


TEXT_EXTS = {
    "txt", "md", "markdown", "csv", "tsv", "json", "xml", "yml", "yaml", "log",
    "py", "php", "js", "ts", "jsx", "tsx", "html", "htm", "css", "scss", "sql",
    "sh", "bash", "conf", "ini", "cfg", "env", "c", "cpp", "h", "java", "go", "rs",
}


def _strip_html_tags(raw_html):
    txt = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", raw_html, flags=re.S | re.I)
    txt = re.sub(r"<(br|p|div|li|h[1-6]|tr)[^>]*>", "\n", txt, flags=re.I)
    txt = re.sub(r"<[^>]+>", " ", txt)
    txt = re.sub(r"[ \t]+", " ", txt)
    txt = re.sub(r"\n{3,}", "\n\n", txt)
    return txt.strip()


def extract_text_from_file(filepath, max_chars=12000):
    if not os.path.isfile(filepath):
        raise RuntimeError("File not found.")
    size = os.path.getsize(filepath)
    if size > 25 * 1024 * 1024:
        raise RuntimeError("File is too large for AI analysis (max 25 MB).")

    ext = os.path.splitext(filepath)[1].lower().lstrip(".")
    text = ""

    if ext in TEXT_EXTS or ext == "":
        with open(filepath, "rb") as f:
            raw = f.read(min(size, max_chars * 4 + 4096))
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            text = raw.decode("latin-1", errors="replace")

    elif ext == "pdf":
        extracted = False
        try:
            import fitz  # PyMuPDF
            doc = fitz.open(filepath)
            parts = []
            total = 0
            for idx, page in enumerate(doc):
                pt = page.get_text("text") or ""
                if pt.strip():
                    parts.append(f"--- Page {idx + 1} ---\n{pt.strip()}")
                    total += len(pt)
                if total >= max_chars + 1500:
                    break
            doc.close()
            text = "\n\n".join(parts)
            extracted = True
        except Exception:
            pass
        if not extracted and shutil.which("pdftotext"):
            r = subprocess.run(["pdftotext", filepath, "-"], capture_output=True, text=True, timeout=20)
            if r.returncode == 0:
                text = r.stdout
                extracted = True
        if not extracted:
            raise RuntimeError("PDF text extraction requires PyMuPDF or pdftotext.")

    elif ext == "docx":
        with zipfile.ZipFile(filepath, "r") as zf:
            if "word/document.xml" not in zf.namelist():
                raise RuntimeError("Invalid DOCX file.")
            root = ET.fromstring(zf.read("word/document.xml"))
            paras = []
            for p in root.iter():
                if p.tag.endswith("}p"):
                    runs = [t.text for t in p.iter() if t.tag.endswith("}t") and t.text]
                    if runs:
                        paras.append("".join(runs))
            text = "\n".join(paras)

    elif ext == "odt":
        with zipfile.ZipFile(filepath, "r") as zf:
            if "content.xml" not in zf.namelist():
                raise RuntimeError("Invalid ODT file.")
            root = ET.fromstring(zf.read("content.xml"))
            paras = []
            for p in root.iter():
                if p.tag.endswith("}p") or p.tag.endswith("}h"):
                    line = "".join(p.itertext()).strip()
                    if line:
                        paras.append(line)
            text = "\n".join(paras)

    elif ext == "xlsx":
        with zipfile.ZipFile(filepath, "r") as zf:
            shared = []
            if "xl/sharedStrings.xml" in zf.namelist():
                sroot = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                for si in sroot.iter():
                    if si.tag.endswith("}si"):
                        shared.append("".join(si.itertext()))
            sheets = sorted(n for n in zf.namelist() if n.startswith("xl/worksheets/sheet") and n.endswith(".xml"))
            lines = []
            for sname in sheets[:5]:
                sroot = ET.fromstring(zf.read(sname))
                lines.append(f"[{os.path.basename(sname)}]")
                for row in sroot.iter():
                    if row.tag.endswith("}row"):
                        vals = []
                        for c in row:
                            ctype = c.attrib.get("t", "")
                            v_el = next((ch for ch in c if ch.tag.endswith("}v")), None)
                            if v_el is not None and v_el.text is not None:
                                if ctype == "s" and v_el.text.isdigit() and int(v_el.text) < len(shared):
                                    vals.append(shared[int(v_el.text)])
                                else:
                                    vals.append(v_el.text)
                        if vals:
                            lines.append(" | ".join(vals))
                if sum(len(x) for x in lines) > max_chars + 1000:
                    break
            text = "\n".join(lines)

    elif ext == "epub":
        with zipfile.ZipFile(filepath, "r") as zf:
            htmls = sorted(n for n in zf.namelist() if n.lower().endswith((".xhtml", ".html", ".htm")))
            parts = []
            total = 0
            for hn in htmls:
                try:
                    chunk = _strip_html_tags(zf.read(hn).decode("utf-8", errors="replace"))
                    if chunk:
                        parts.append(chunk)
                        total += len(chunk)
                    if total >= max_chars + 1500:
                        break
                except Exception:
                    continue
            text = "\n\n".join(parts)

    else:
        raise RuntimeError(f"Unsupported file type for AI text analysis (.{ext}). Supported: TXT, MD, Code, PDF, DOCX, ODT, XLSX, EPUB.")

    text = text.strip()
    truncated = False
    if len(text) > max_chars:
        text = text[:max_chars] + "\n\n[… contenu tronqué pour optimiser la vitesse sur CPU …]"
        truncated = True
    return {"text": text, "chars": len(text), "truncated": truncated}


# ═════════════════════════════════════════════════════════════════════════════
# ADMIN AI AUTOMATION TASKS (SCHEDULED BRIEFINGS, AUDITS, ALERT WATCHDOG)
# ═════════════════════════════════════════════════════════════════════════════

AI_INFER_LOCK_PATH = "/tmp/isrbox-ai-infer.lock"
AI_TASKS_SERVICE_FILE = "/etc/systemd/system/isrbox-ai-tasks.service"
AI_TASKS_TIMER_FILE = "/etc/systemd/system/isrbox-ai-tasks.timer"

ADMIN_TASK_PRESETS = [
    {
        "task_type": "server_briefing",
        "icon": "🛡️",
        "default_schedule": "daily",
        "default_time": "07:30",
        "name": {"fr": "Briefing santé serveur", "en": "Server Health Briefing", "es": "Resumen de salud del servidor"},
        "desc": {
            "fr": "Synthèse claire CPU, RAM, disques, services, sauvegardes, sessions SMB et journal d'audit.",
            "en": "Clear daily/weekly briefing of CPU, RAM, disks, services, backups, SMB sessions and audit logs.",
            "es": "Resumen claro de CPU, RAM, discos, servicios, copias y registro de auditoría.",
        },
    },
    {
        "task_type": "security_audit",
        "icon": "🔒",
        "default_schedule": "daily",
        "default_time": "08:00",
        "name": {"fr": "Audit Sécurité & Fail2ban", "en": "Security & Fail2ban Audit", "es": "Auditoría de Seguridad y Fail2ban"},
        "desc": {
            "fr": "Analyse les IP bannies, le pare-feu, le 2FA des comptes, le SSL et les connexions suspectes.",
            "en": "Reviews banned IPs, firewall rules, account 2FA coverage, SSL certs and suspicious auth events.",
            "es": "Analiza IPs bloqueadas, cortafuegos, 2FA, SSL y accesos sospechosos.",
        },
    },
    {
        "task_type": "storage_backup_audit",
        "icon": "💾",
        "default_schedule": "weekly",
        "default_time": "07:00",
        "name": {"fr": "Contrôle Stockage & Sauvegardes", "en": "Storage, Quotas & Backups Audit", "es": "Control de Almacenamiento y Copias"},
        "desc": {
            "fr": "Vérifie l'espace disque, les comptes proches de leur quota et la fraîcheur des sauvegardes.",
            "en": "Checks disk usage, accounts nearing quota limits and backup freshness / retention.",
            "es": "Verifica espacio en disco, cuotas de usuarios y estado de las copias de seguridad.",
        },
    },
    {
        "task_type": "alert_watchdog",
        "icon": "⚠️",
        "default_schedule": "hourly",
        "default_time": "00:00",
        "name": {"fr": "Sentinelle Diagnostic sur Alerte", "en": "Smart Alert Watchdog", "es": "Vigilante de Alertas IA"},
        "desc": {
            "fr": "0 % CPU si tout va bien : ne réveille l'IA que si un service tombe, un disque dépasse le seuil ou une sauvegarde manque.",
            "en": "0% CPU when healthy: wakes the AI only if a service is down, disk exceeds threshold, or backups fail.",
            "es": "0 % CPU si todo va bien: solo activa la IA ante fallos de servicio, disco lleno o copias atrasadas.",
        },
    },
    {
        "task_type": "custom_admin",
        "icon": "✍️",
        "default_schedule": "daily",
        "default_time": "08:30",
        "name": {"fr": "Tâche Admin personnalisée", "en": "Custom Admin AI Task", "es": "Tarea Admin personalizada"},
        "desc": {
            "fr": "Exécute automatiquement votre propre consigne d'analyse sur les données temps réel du serveur.",
            "en": "Automatically runs your custom prompt against live read-only server telemetry.",
            "es": "Ejecuta automáticamente tus propias instrucciones sobre las métricas del servidor.",
        },
    },
]

VALID_ADMIN_TASK_TYPES = {p["task_type"] for p in ADMIN_TASK_PRESETS}
VALID_SCHED_KINDS = ("manual", "hourly", "interval_6h", "daily", "weekly")


def ensure_ai_admin_tables(conn):
    with conn.cursor() as cur:
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS ai_admin_tasks (
              id VARCHAR(40) PRIMARY KEY,
              name VARCHAR(160) NOT NULL,
              task_type VARCHAR(40) NOT NULL,
              enabled TINYINT(1) NOT NULL DEFAULT 1,
              schedule_kind VARCHAR(20) NOT NULL DEFAULT 'daily',
              schedule_time VARCHAR(5) NOT NULL DEFAULT '07:30',
              schedule_dow TINYINT NOT NULL DEFAULT 0,
              model VARCHAR(80) NOT NULL DEFAULT '',
              custom_prompt TEXT,
              threshold_disk_pct INT NOT NULL DEFAULT 85,
              save_to_home TINYINT(1) NOT NULL DEFAULT 1,
              save_owner VARCHAR(64) NOT NULL DEFAULT '',
              last_run_at DATETIME NULL,
              last_status VARCHAR(24) NOT NULL DEFAULT '',
              last_duration_s INT NOT NULL DEFAULT 0,
              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS ai_admin_runs (
              id VARCHAR(40) PRIMARY KEY,
              task_id VARCHAR(40) NOT NULL,
              task_name VARCHAR(160) NOT NULL,
              task_type VARCHAR(40) NOT NULL,
              status VARCHAR(24) NOT NULL DEFAULT 'ok',
              model VARCHAR(80) NOT NULL DEFAULT '',
              summary VARCHAR(280) NOT NULL DEFAULT '',
              report_md MEDIUMTEXT NOT NULL,
              saved_path VARCHAR(255) NOT NULL DEFAULT '',
              duration_s INT NOT NULL DEFAULT 0,
              error_msg TEXT,
              created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
              INDEX idx_ai_runs_created (created_at),
              INDEX idx_ai_runs_task (task_id, created_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
            """
        )
    conn.commit()


def _norm_task_row(r):
    if not r:
        return None
    return {
        "id": str(r.get("id") or ""),
        "name": str(r.get("name") or ""),
        "task_type": str(r.get("task_type") or "server_briefing"),
        "enabled": bool(r.get("enabled")),
        "schedule_kind": str(r.get("schedule_kind") or "daily"),
        "schedule_time": str(r.get("schedule_time") or "07:30"),
        "schedule_dow": int(r.get("schedule_dow") or 0),
        "model": str(r.get("model") or ""),
        "custom_prompt": str(r.get("custom_prompt") or ""),
        "threshold_disk_pct": int(r.get("threshold_disk_pct") or 85),
        "save_to_home": bool(r.get("save_to_home")),
        "save_owner": str(r.get("save_owner") or ""),
        "last_run_at": str(r["last_run_at"]) if r.get("last_run_at") else "",
        "last_status": str(r.get("last_status") or ""),
        "last_duration_s": int(r.get("last_duration_s") or 0),
    }


def list_admin_tasks(conn):
    ensure_ai_admin_tables(conn)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM ai_admin_tasks ORDER BY created_at ASC")
        return [_norm_task_row(r) for r in (cur.fetchall() or [])]


def get_admin_task(conn, task_id):
    ensure_ai_admin_tables(conn)
    tid = str(task_id or "").strip()
    if not tid:
        return None
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM ai_admin_tasks WHERE id=%s", (tid,))
        return _norm_task_row(cur.fetchone())


def save_admin_task(conn, payload, default_owner=""):
    ensure_ai_admin_tables(conn)
    d = payload if isinstance(payload, dict) else {}
    tid = str(d.get("id") or "").strip()
    if tid and not re.match(r"^[a-zA-Z0-9_-]{4,40}$", tid):
        raise ValueError("Invalid task ID.")
    if not tid:
        tid = "aitask_" + uuid.uuid4().hex[:12]

    ttype = str(d.get("task_type") or "server_briefing").strip().lower()
    if ttype not in VALID_ADMIN_TASK_TYPES:
        raise ValueError(f"Unknown admin AI task type: {ttype}")

    preset = next((p for p in ADMIN_TASK_PRESETS if p["task_type"] == ttype), ADMIN_TASK_PRESETS[0])
    name = str(d.get("name") or "").strip()[:160] or preset["name"]["fr"]

    enabled = 1 if d.get("enabled", True) else 0
    skind = str(d.get("schedule_kind") or preset["default_schedule"]).strip().lower()
    if skind not in VALID_SCHED_KINDS:
        skind = "daily"

    stime = str(d.get("schedule_time") or preset["default_time"]).strip()
    if not re.match(r"^([01]\d|2[0-3]):[0-5]\d$", stime):
        stime = "07:30"

    try:
        sdow = max(0, min(6, int(d.get("schedule_dow", 0) or 0)))
    except Exception:
        sdow = 0

    model = str(d.get("model") or "").strip()
    if model and not MODEL_NAME_RE.match(model):
        model = ""

    cprompt = str(d.get("custom_prompt") or "").strip()[:3000]
    try:
        thresh = max(50, min(98, int(d.get("threshold_disk_pct", 85) or 85)))
    except Exception:
        thresh = 85

    save_home = 1 if d.get("save_to_home", True) else 0
    owner = re.sub(r"[^a-zA-Z0-9._-]", "", str(d.get("save_owner") or default_owner or "").strip())[:64]

    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO ai_admin_tasks
              (id, name, task_type, enabled, schedule_kind, schedule_time, schedule_dow,
               model, custom_prompt, threshold_disk_pct, save_to_home, save_owner)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON DUPLICATE KEY UPDATE
              name = VALUES(name),
              task_type = VALUES(task_type),
              enabled = VALUES(enabled),
              schedule_kind = VALUES(schedule_kind),
              schedule_time = VALUES(schedule_time),
              schedule_dow = VALUES(schedule_dow),
              model = VALUES(model),
              custom_prompt = VALUES(custom_prompt),
              threshold_disk_pct = VALUES(threshold_disk_pct),
              save_to_home = VALUES(save_to_home),
              save_owner = VALUES(save_owner),
              updated_at = CURRENT_TIMESTAMP
            """,
            (tid, name, ttype, enabled, skind, stime, sdow, model, cprompt, thresh, save_home, owner),
        )
    conn.commit()
    return get_admin_task(conn, tid)


def toggle_admin_task(conn, task_id, enabled):
    ensure_ai_admin_tables(conn)
    with conn.cursor() as cur:
        cur.execute("UPDATE ai_admin_tasks SET enabled=%s WHERE id=%s", (1 if enabled else 0, str(task_id or "").strip()))
    conn.commit()
    return get_admin_task(conn, task_id)


def delete_admin_task(conn, task_id):
    ensure_ai_admin_tables(conn)
    tid = str(task_id or "").strip()
    with conn.cursor() as cur:
        cur.execute("DELETE FROM ai_admin_tasks WHERE id=%s", (tid,))
    conn.commit()
    return True


def list_admin_runs(conn, limit=30):
    ensure_ai_admin_tables(conn)
    out = []
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, task_id, task_name, task_type, status, model, summary, saved_path, duration_s, error_msg, created_at "
            "FROM ai_admin_runs ORDER BY created_at DESC LIMIT %s",
            (int(limit),),
        )
        for r in cur.fetchall() or []:
            out.append({
                "id": str(r["id"]),
                "task_id": str(r["task_id"]),
                "task_name": str(r["task_name"]),
                "task_type": str(r["task_type"]),
                "status": str(r["status"]),
                "model": str(r["model"] or ""),
                "summary": str(r["summary"] or ""),
                "saved_path": str(r["saved_path"] or ""),
                "duration_s": int(r["duration_s"] or 0),
                "error_msg": str(r["error_msg"] or ""),
                "created_at": str(r["created_at"] or ""),
            })
    return out


def get_admin_run(conn, run_id):
    ensure_ai_admin_tables(conn)
    rid = str(run_id or "").strip()
    if not rid:
        return None
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM ai_admin_runs WHERE id=%s", (rid,))
        r = cur.fetchone()
        if not r:
            return None
        return {
            "id": str(r["id"]),
            "task_id": str(r["task_id"]),
            "task_name": str(r["task_name"]),
            "task_type": str(r["task_type"]),
            "status": str(r["status"]),
            "model": str(r["model"] or ""),
            "summary": str(r["summary"] or ""),
            "report_md": str(r["report_md"] or ""),
            "saved_path": str(r["saved_path"] or ""),
            "duration_s": int(r["duration_s"] or 0),
            "error_msg": str(r["error_msg"] or ""),
            "created_at": str(r["created_at"] or ""),
        }


def delete_admin_run(conn, run_id):
    ensure_ai_admin_tables(conn)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM ai_admin_runs WHERE id=%s", (str(run_id or "").strip(),))
    conn.commit()
    return True


def _parse_dt(val):
    if not val:
        return None
    if isinstance(val, datetime):
        return val
    s = str(val).strip()[:19]
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S"):
        try:
            return datetime.strptime(s, fmt)
        except Exception:
            continue
    return None


def is_task_due(task, now_dt=None):
    if not task or not task.get("enabled"):
        return False
    kind = str(task.get("schedule_kind") or "manual")
    if kind == "manual":
        return False
    if str(task.get("last_status") or "") == "running":
        # Avoid double-triggering if currently running (unless stuck > 30 min)
        last_dt = _parse_dt(task.get("last_run_at"))
        if last_dt and ((now_dt or datetime.now()) - last_dt).total_seconds() < 1800:
            return False

    now = now_dt or datetime.now()
    last = _parse_dt(task.get("last_run_at"))

    if kind == "hourly":
        return (last is None) or ((now - last).total_seconds() >= 3300)

    if kind == "interval_6h":
        return (last is None) or ((now - last).total_seconds() >= 21300)

    hh, mm = 7, 30
    try:
        p = str(task.get("schedule_time") or "07:30").split(":")
        hh, mm = int(p[0]), int(p[1])
    except Exception:
        pass
    sched_today = now.replace(hour=hh, minute=mm, second=0, microsecond=0)

    if kind == "daily":
        if now < sched_today:
            return False
        return (last is None) or (last < sched_today)

    if kind == "weekly":
        target_dow = int(task.get("schedule_dow") or 0)
        if now.weekday() != target_dow or now < sched_today:
            return False
        return (last is None) or (last < sched_today)

    return False


def detect_server_alerts(snap, disk_threshold_pct=85):
    alerts = []
    mon = snap.get("monitoring") if isinstance(snap.get("monitoring"), dict) else {}
    disk = snap.get("disk") if isinstance(snap.get("disk"), dict) else {}
    bk_disk = snap.get("backup_disk") if isinstance(snap.get("backup_disk"), dict) else {}

    try:
        d_pct = int(disk.get("used_pct") or mon.get("disk_pct") or 0)
        if d_pct >= int(disk_threshold_pct or 85):
            alerts.append(f"Disque Données saturé à {d_pct}% (seuil : {disk_threshold_pct}%).")
    except Exception:
        pass
    try:
        b_pct = int(bk_disk.get("used_pct") or 0)
        if b_pct >= int(disk_threshold_pct or 85):
            alerts.append(f"Disque Sauvegardes saturé à {b_pct}% (seuil : {disk_threshold_pct}%).")
    except Exception:
        pass
    try:
        ram_raw = mon.get("ram_pct")
        if ram_raw is None and isinstance(mon.get("ram"), dict):
            ram_raw = mon["ram"].get("pct")
        ram_pct = float(ram_raw or 0)
        if ram_pct >= 90.0:
            alerts.append(f"Mémoire RAM très élevée : {ram_pct:.1f}%.")
    except Exception:
        pass

    svcs = snap.get("services") if isinstance(snap.get("services"), dict) else {}
    if "smbd" in svcs and not svcs.get("smbd"):
        alerts.append("Service critique arrêté : Samba (smbd).")
    svc_det = mon.get("services_detail") if isinstance(mon.get("services_detail"), list) else []
    for sd in svc_det:
        if not isinstance(sd, dict):
            continue
        unit = str(sd.get("unit") or sd.get("id") or "").lower()
        state = str(sd.get("state") or sd.get("status") or "").lower()
        if any(k in unit for k in ("smbd", "apache2", "mariadb")) and state in ("down", "inactive", "failed", "stopped", "dead"):
            alerts.append(f"Service critique arrêté : {sd.get('label') or unit} ({state}).")

    sec = snap.get("security") if isinstance(snap.get("security"), dict) else {}
    f2b = sec.get("fail2ban") if isinstance(sec.get("fail2ban"), dict) else {}
    try:
        banned_list = f2b.get("banned_ips") if isinstance(f2b.get("banned_ips"), list) else []
        banned_total = int(f2b.get("total_banned") or len(banned_list))
        if banned_total >= 10:
            alerts.append(f"Activité suspecte Fail2ban : {banned_total} IP actuellement bannies.")
    except Exception:
        pass

    backups = snap.get("backups") if isinstance(snap.get("backups"), list) else []
    if not backups:
        alerts.append("Aucune sauvegarde enregistrée sur le serveur.")
    else:
        b0 = backups[0] if isinstance(backups[0], dict) else {}
        latest_dt = _parse_dt(b0.get("created_at") or b0.get("date") or b0.get("dt"))
        if latest_dt and (datetime.now() - latest_dt).total_seconds() > 48 * 3600:
            alerts.append(f"Dernière sauvegarde ancienne (> 48h) : {b0.get('created_at') or b0.get('date') or b0.get('dt')}.")

    return alerts


def build_admin_task_prompt(task, snap, alerts=None):
    ttype = str(task.get("task_type") or "server_briefing")
    mon = snap.get("monitoring") if isinstance(snap.get("monitoring"), dict) else {}
    disk = snap.get("disk") if isinstance(snap.get("disk"), dict) else {}
    bk_disk = snap.get("backup_disk") if isinstance(snap.get("backup_disk"), dict) else {}
    users = snap.get("users") if isinstance(snap.get("users"), list) else []
    groups = snap.get("groups") if isinstance(snap.get("groups"), list) else []
    backups = snap.get("backups") if isinstance(snap.get("backups"), list) else []
    logs = (snap.get("logs") if isinstance(snap.get("logs"), list) else [])[:20]
    sec = snap.get("security") if isinstance(snap.get("security"), dict) else {}
    fw = snap.get("firewall") if isinstance(snap.get("firewall"), dict) else {}
    net = snap.get("network") if isinstance(snap.get("network"), dict) else {}
    svcs = snap.get("services") if isinstance(snap.get("services"), dict) else {}

    # Safely support both flat get_system_monitoring() keys and nested dict shapes
    cpu_pct = mon.get("cpu_pct")
    if cpu_pct is None and isinstance(mon.get("cpu"), dict):
        cpu_pct = mon["cpu"].get("pct")
    cpu_pct = "?" if cpu_pct is None else cpu_pct

    ram_dict = mon.get("ram") if isinstance(mon.get("ram"), dict) else {}
    ram_used = mon.get("ram_used_gb", ram_dict.get("used_gb", "?"))
    ram_total = mon.get("ram_total_gb", ram_dict.get("total_gb", "?"))
    ram_pct = mon.get("ram_pct", ram_dict.get("pct", "?"))

    raw_load = mon.get("load")
    if isinstance(raw_load, dict):
        load_str = f"{raw_load.get('1m','?')}/{raw_load.get('5m','?')}/{raw_load.get('15m','?')}"
    else:
        load_str = str(raw_load or "?")

    uptime = str(mon.get("uptime") or "?")
    d_used = disk.get("used_gb", disk.get("used", "?"))
    d_tot = disk.get("total_gb", disk.get("total", "?"))
    d_pct = disk.get("used_pct", "?")
    b_pct = bk_disk.get("used_pct", "?")

    svc_det = mon.get("services_detail") if isinstance(mon.get("services_detail"), list) else []
    if svc_det:
        svc_str = ", ".join(
            f"{sd.get('label') or sd.get('unit','?')}={sd.get('state') or sd.get('status','?')}"
            for sd in svc_det[:15] if isinstance(sd, dict)
        )
    else:
        svc_str = ", ".join(f"{k}={'OK' if v else 'STOP'}" for k, v in svcs.items())

    smb_sess = mon.get("sessions") if isinstance(mon.get("sessions"), list) else (mon.get("smb_sessions") if isinstance(mon.get("smb_sessions"), list) else [])

    lines = [
        f"Serveur : {snap.get('hostname', 'IsrBox')} (IsrBox v{snap.get('version', '?')}) · Date : {datetime.now().strftime('%Y-%m-%d %H:%M')}",
        f"Uptime : {uptime} · CPU : {cpu_pct}% (load {load_str}) · RAM : {ram_used}/{ram_total} Go ({ram_pct}%)",
        f"Disque Données : {d_pct}% utilisé ({d_used}/{d_tot} Go) · Disque Sauvegardes : {b_pct}%",
        f"Services : {svc_str or 'n/a'}",
        f"Comptes : {len(users)} utilisateurs, {len(groups)} groupes · Sessions SMB actives : {len(smb_sess)}",
    ]

    if ttype in ("server_briefing", "storage_backup_audit", "alert_watchdog", "custom_admin"):
        top_users = []
        for u in users[:15]:
            if not isinstance(u, dict):
                continue
            q = u.get("quota_gb", 0)
            used = u.get("used_gb", 0)
            top_users.append(f"{u.get('name')} ({used}Go/{'∞' if not q else str(q)+'Go'})")
        lines.append("Quotas utilisateurs : " + (", ".join(top_users) or "aucun"))
        if backups and isinstance(backups[0], dict):
            b0 = backups[0]
            lines.append(
                f"Sauvegardes ({len(backups)} total) : dernière = {b0.get('name','?')} le "
                f"{b0.get('created_at') or b0.get('date') or b0.get('dt','?')} ({b0.get('size_h') or b0.get('size','?')})"
            )
        else:
            lines.append("Sauvegardes : AUCUNE sauvegarde trouvée.")

    if ttype in ("server_briefing", "security_audit", "alert_watchdog", "custom_admin"):
        f2b = sec.get("fail2ban") if isinstance(sec.get("fail2ban"), dict) else {}
        sec_st = sec.get("settings") if isinstance(sec.get("settings"), dict) else {}
        tls_info = sec.get("tls") if isinstance(sec.get("tls"), dict) else (sec.get("ssl") if isinstance(sec.get("ssl"), dict) else {})
        fw_chains = fw.get("chains") if isinstance(fw.get("chains"), dict) else {}
        fw_in_dict = fw_chains.get("INPUT") if isinstance(fw_chains.get("INPUT"), dict) else {}
        fw_in = fw_in_dict.get("policy") or fw.get("policy") or "?"

        raw_2fa = sec.get("users_2fa")
        enabled_2fa = set()
        if isinstance(raw_2fa, list):
            for it in raw_2fa:
                if isinstance(it, dict) and it.get("enabled") and it.get("username"):
                    enabled_2fa.add(str(it["username"]))
        elif isinstance(raw_2fa, dict):
            for uname, uobj in raw_2fa.items():
                if isinstance(uobj, dict) and uobj.get("enabled"):
                    enabled_2fa.add(str(uname))
        no_2fa = [str(u.get("name")) for u in users if isinstance(u, dict) and u.get("name") and str(u.get("name")) not in enabled_2fa]

        banned_list = f2b.get("banned_ips") if isinstance(f2b.get("banned_ips"), list) else []
        banned_cnt = f2b.get("total_banned", len(banned_list))
        lines.append(f"Réseau & Pare-feu : mode={net.get('mode','?')}, domaine={net.get('domain') or net.get('public_domain') or 'aucun'}, INPUT policy={fw_in}")
        lines.append(f"SSL : émetteur={tls_info.get('issuer','?')}, expiration={tls_info.get('not_after','?')}, HSTS={sec_st.get('hsts_enabled')}")
        lines.append(f"Fail2ban : actif={f2b.get('active')}, IP bannies={banned_cnt}")
        lines.append(f"2FA : comptes sans 2FA ({len(no_2fa)}/{len(users)}) = {', '.join(no_2fa[:12]) if no_2fa else 'tous protégés'}")

    if logs:
        log_lines = [
            f"- [{lg.get('created_at') or lg.get('dt') or lg.get('ts','')}] {lg.get('action','')} {lg.get('target','')}: {str(lg.get('details',''))[:100]}"
            for lg in logs[:12] if isinstance(lg, dict)
        ]
        if log_lines:
            lines.append("Derniers événements d'audit :\n" + "\n".join(log_lines))

    if alerts:
        lines.append("ALERTES DÉTECTÉES :\n" + "\n".join(f"- {a}" for a in alerts))

    telemetry = "\n".join(lines)

    instructions = {
        "server_briefing": (
            "Rédige un briefing administrateur clair et concis en français (format Markdown) avec exactement ces 4 sections :\n"
            "### 1. État global (Sain / À surveiller / Critique)\n"
            "### 2. Points positifs\n"
            "### 3. Points d'attention\n"
            "### 4. Actions recommandées\n"
            "Appuie-toi strictement sur les données fournies sans rien inventer."
        ),
        "security_audit": (
            "Rédige un audit de sécurité administrateur clair en français (format Markdown) avec :\n"
            "### Niveau de risque global (Faible / Modéré / Élevé)\n"
            "### Analyse Pare-feu, SSL & Réseau\n"
            "### Analyse 2FA, Comptes & Fail2ban\n"
            "### Recommandations prioritaires\n"
            "Sois factuel et concret."
        ),
        "storage_backup_audit": (
            "Rédige un rapport stockage, quotas & sauvegardes en français (format Markdown) avec :\n"
            "### État des disques\n"
            "### Quotas utilisateurs à surveiller\n"
            "### Fiabilité des sauvegardes\n"
            "### Actions recommandées"
        ),
        "alert_watchdog": (
            "Des alertes serveur viennent d'être détectées. Rédige un diagnostic d'urgence clair et structuré en français (format Markdown) :\n"
            "### Résumé des alertes\n"
            "### Causes probables\n"
            "### Plan d'action immédiat étape par étape (dans l'interface IsrBox)"
        ),
        "custom_admin": str(task.get("custom_prompt") or "").strip() or "Analyse l'état du serveur et résume les points essentiels en français.",
    }
    instr = instructions.get(ttype, instructions["server_briefing"])
    if ttype != "custom_admin" and task.get("custom_prompt"):
        instr += "\n\nConsigne supplémentaire de l'administrateur :\n" + str(task["custom_prompt"]).strip()

    return f"{instr}\n\n=== DONNÉES SERVEUR (LECTURE SEULE) ===\n{telemetry}"


def execute_admin_task(conn, task_id, status_snapshot, save_file_cb=None, force=False):
    ensure_ai_admin_tables(conn)
    task = get_admin_task(conn, task_id)
    if not task:
        raise RuntimeError(f"Admin AI task not found: {task_id}")

    t0 = time.time()
    ttype = task["task_type"]

    # Smart watchdog: 0% CPU when everything is healthy (unless forced manually for test!)
    alerts = detect_server_alerts(status_snapshot, task.get("threshold_disk_pct", 85)) if ttype == "alert_watchdog" else []
    if ttype == "alert_watchdog" and not alerts and not force:
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE ai_admin_tasks SET last_run_at=NOW(), last_status='skipped_ok', last_duration_s=0 WHERE id=%s",
                (task["id"],),
            )
        conn.commit()
        return {"ok": True, "skipped": True, "reason": "No server alerts detected (0% AI CPU used)."}

    st_ai = get_ai_admin_status(conn)
    cfg = st_ai["config"]
    if not st_ai["reachable"]:
        raise RuntimeError("Local AI engine (Ollama) is not reachable.")
    model_names = [m["name"] for m in st_ai["models"]]
    if not model_names:
        raise RuntimeError("No AI model installed yet.")
    model = task["model"] if (task["model"] and task["model"] in model_names) else (st_ai["active_model"] or model_names[0])

    with conn.cursor() as cur:
        cur.execute("UPDATE ai_admin_tasks SET last_status='running', last_run_at=NOW() WHERE id=%s", (task["id"],))
    conn.commit()

    prompt = build_admin_task_prompt(task, status_snapshot, alerts=alerts)
    threads = int(cfg.get("cpu_threads") or 0) or int(st_ai["hardware"].get("recommended_threads") or 2)
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": cfg.get("system_prompt") or DEFAULT_SYSTEM_PROMPT},
            {"role": "user", "content": prompt},
        ],
        "stream": False,
        "options": {
            "num_thread": threads,
            "num_predict": int(cfg.get("max_tokens") or 1024),
            "temperature": 0.25,
        },
    }

    run_id = "airun_" + uuid.uuid4().hex[:12]
    report_md = ""
    err_msg = ""
    saved_path = ""
    status = "ok"

    lock_fp = None
    try:
        try:
            lock_fp = open(AI_INFER_LOCK_PATH, "a+")
            fcntl.flock(lock_fp.fileno(), fcntl.LOCK_EX)
        except Exception:
            lock_fp = None

        res = _ollama_http_json(st_ai["endpoint"], "/api/chat", method="POST", payload=payload, timeout=540)
        report_md = str((res.get("message") or {}).get("content") or "").strip()
        if not report_md:
            raise RuntimeError("Ollama returned an empty response.")

        header = (
            f"# {task['name']}\n"
            f"_Généré automatiquement par IsrBox AI ({model}) le {datetime.now().strftime('%Y-%m-%d %H:%M')}_\n\n"
        )
        full_md = header + report_md

        if task.get("save_to_home") and save_file_cb and task.get("save_owner"):
            slug = re.sub(r"[^a-z0-9_-]+", "-", task["task_type"].lower()).strip("-") or "rapport"
            fname = f"{slug}-{datetime.now().strftime('%Y-%m-%d_%H%M')}.md"
            rel_out = f"Rapports-IA/{fname}"
            try:
                saved_path = str(save_file_cb(task["save_owner"], rel_out, full_md) or rel_out)
            except Exception as se:
                saved_path = f"(erreur export fichier: {str(se)[:80]})"
        report_md = full_md
    except Exception as e:
        status = "error"
        err_msg = str(e)[:400]
        report_md = f"⚠️ Échec de la tâche automatique : {err_msg}"
    finally:
        if lock_fp:
            try:
                fcntl.flock(lock_fp.fileno(), fcntl.LOCK_UN)
                lock_fp.close()
            except Exception:
                pass

    dur = max(1, int(time.time() - t0))
    first_lines = [ln.strip("#*-_ ") for ln in report_md.splitlines() if ln.strip() and not ln.startswith("#") and not ln.startswith("_Généré")]
    summary = (first_lines[0][:240] if first_lines else (err_msg[:240] or task["name"]))

    with conn.cursor() as cur:
        cur.execute(
            """
            INSERT INTO ai_admin_runs
              (id, task_id, task_name, task_type, status, model, summary, report_md, saved_path, duration_s, error_msg)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (run_id, task["id"], task["name"], ttype, status, model, summary, report_md, saved_path, dur, err_msg),
        )
        cur.execute(
            "UPDATE ai_admin_tasks SET last_run_at=NOW(), last_status=%s, last_duration_s=%s WHERE id=%s",
            (status, dur, task["id"]),
        )
        # Retain latest 60 reports
        cur.execute(
            "DELETE FROM ai_admin_runs WHERE id NOT IN "
            "(SELECT id FROM (SELECT id FROM ai_admin_runs ORDER BY created_at DESC LIMIT 60) t)"
        )
    conn.commit()
    return get_admin_run(conn, run_id)


def is_ai_tasks_timer_active():
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        return False
    try:
        r = subprocess.run(["systemctl", "is-active", "isrbox-ai-tasks.timer"], capture_output=True, text=True, timeout=5)
        return r.stdout.strip() == "active"
    except Exception:
        return False


def ensure_ai_tasks_timer(bin_dir):
    if not shutil.which("systemctl") or not os.path.isdir("/run/systemd/system"):
        return False
    script_path = os.path.join(bin_dir, "samba-manager-db.py")
    svc_txt = (
        "[Unit]\n"
        "Description=IsrBox Admin AI Scheduled Tasks Runner\n"
        "After=network.target mariadb.service\n\n"
        "[Service]\n"
        "Type=oneshot\n"
        "Nice=15\n"
        "IOSchedulingClass=idle\n"
        f"ExecStart=/usr/bin/python3 {script_path} --cron-ai-tasks\n"
    )
    tmr_txt = (
        "[Unit]\n"
        "Description=Run IsrBox Admin AI Scheduled Tasks every 5 minutes\n\n"
        "[Timer]\n"
        "OnBootSec=3min\n"
        "OnUnitActiveSec=5min\n"
        "Persistent=true\n\n"
        "[Install]\n"
        "WantedBy=timers.target\n"
    )
    changed = False
    for path, content in ((AI_TASKS_SERVICE_FILE, svc_txt), (AI_TASKS_TIMER_FILE, tmr_txt)):
        prev = ""
        if os.path.isfile(path):
            try:
                prev = open(path, encoding="utf-8").read()
            except Exception:
                pass
        if prev != content:
            with open(path, "w", encoding="utf-8") as f:
                f.write(content)
            changed = True
    if changed:
        subprocess.run(["systemctl", "daemon-reload"], capture_output=True, text=True, timeout=15)
    if not is_ai_tasks_timer_active():
        subprocess.run(["systemctl", "enable", "--now", "isrbox-ai-tasks.timer"], capture_output=True, text=True, timeout=15)
    return is_ai_tasks_timer_active()

