#!/usr/bin/env python3
"""
IsrBox App Store & Per-User/Group Access Control Engine.

Provides a 2-tier application catalog:
  1. Server/Admin Store: Admin enables/disables apps, installs optional Linux
     backends (Firefox, Collabora Office, Calibre), controls default desktop
     pinning, and configures per-group / per-user allow/deny permissions.
  2. User Store: Each user sees only server-enabled apps they are permitted to
     access, and can pin/unpin them on their personal desktop (synced in MariaDB).
"""
import json
import os
import re
import shutil

CORE_APPS = ("explorer", "settings", "store", "admin")

APP_CATALOG = [
    {
        "id": "office",
        "category": "office",
        "icon": "office",
        "emoji": "📊",
        "server_module": "office",
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "IsrBox Office", "en": "IsrBox Office", "es": "IsrBox Office"},
        "desc": {
            "fr": "Suite bureautique Collabora Online pour éditer DOCX, XLSX et PPTX directement dans le navigateur.",
            "en": "Collabora Online office suite to edit DOCX, XLSX and PPTX files directly in your browser.",
            "es": "Suite ofimática Collabora Online para editar DOCX, XLSX y PPTX directamente en el navegador.",
        },
    },
    {
        "id": "pdf",
        "category": "office",
        "icon": "pdf",
        "emoji": "📕",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Éditeur PDF", "en": "PDF Studio", "es": "Editor PDF"},
        "desc": {
            "fr": "Organiser, annoter, signer, fusionner, compresser et chiffrer vos documents PDF en AES-256.",
            "en": "Organize, annotate, sign, merge, compress and AES-256 protect your PDF documents.",
            "es": "Organizar, anotar, firmar, unir, comprimir y cifrar tus documentos PDF con AES-256.",
        },
    },
    {
        "id": "epub",
        "category": "office",
        "icon": "epub",
        "emoji": "📖",
        "server_module": "calibre",
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Éditeur EPUB", "en": "EPUB Studio", "es": "Editor EPUB"},
        "desc": {
            "fr": "Création et édition complète de livres numériques EPUB 3 (RTL, sommaire, conversion Calibre).",
            "en": "Full EPUB 3 ebook authoring studio (RTL, nested TOC, XHTML validator, Calibre conversion).",
            "es": "Creación y edición completa de libros electrónicos EPUB 3 (RTL, índice, conversión Calibre).",
        },
    },
    {
        "id": "notepad",
        "category": "office",
        "icon": "notepad",
        "emoji": "📝",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Bloc-notes Pro", "en": "Notepad Pro", "es": "Bloc de notas Pro"},
        "desc": {
            "fr": "Éditeur texte et code multi-onglets avec recherche, tri, aperçu lecture, synthèse vocale et PDF.",
            "en": "Multi-tab text & code editor with search/replace, line sort, reader preview, TTS and PDF print.",
            "es": "Editor de texto y código con pestañas, búsqueda, ordenación, lectura en voz alta e impresión PDF.",
        },
    },
    {
        "id": "photos",
        "category": "media",
        "icon": "photos",
        "emoji": "🖼️",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Photos", "en": "Photos", "es": "Fotos"},
        "desc": {
            "fr": "Galerie photo rapide avec métadonnées EXIF/GPS, albums, favoris, détection de doublons et diaporama.",
            "en": "Fast photo gallery with EXIF/GPS metadata, albums, favorites, duplicate finder and slideshow.",
            "es": "Galería de fotos rápida con metadatos EXIF/GPS, álbumes, favoritos, duplicados y presentación.",
        },
    },
    {
        "id": "photo",
        "category": "media",
        "icon": "photo",
        "emoji": "🎨",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Éditeur Photo", "en": "Photo Studio", "es": "Editor de Fotos"},
        "desc": {
            "fr": "Retouche d'image complète (filtres, recadrage, réglages, dessin) reliée en direct à Photos.",
            "en": "Complete image retouching studio (filters, crop, adjustments, drawing) linked live with Photos.",
            "es": "Estudio completo de retoque fotográfico conectado en vivo con la aplicación Fotos.",
        },
    },
    {
        "id": "archive",
        "category": "tools",
        "icon": "archive",
        "emoji": "📦",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Archiveur", "en": "Archive Studio", "es": "Archivador"},
        "desc": {
            "fr": "Compression, aperçu et extraction ZIP, 7z, RAR, TAR, GZ, XZ et ZST avec mot de passe AES.",
            "en": "Compress, preview and extract ZIP, 7z, RAR, TAR, GZ, XZ and ZST archives with AES encryption.",
            "es": "Compresión, vista previa y extracción de ZIP, 7z, RAR, TAR, GZ, XZ y ZST con cifrado AES.",
        },
    },
    {
        "id": "mail",
        "category": "tools",
        "icon": "mail",
        "emoji": "📧",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Messagerie", "en": "Mail & Calendar", "es": "Correo y Calendario"},
        "desc": {
            "fr": "Client email IMAP/SMTP complet avec carnet de contacts et calendrier personnel intégrés.",
            "en": "Full IMAP/SMTP webmail client with integrated contacts directory and personal calendar.",
            "es": "Cliente de correo IMAP/SMTP completo con libreta de contactos y calendario integrados.",
        },
    },
    {
        "id": "chat",
        "category": "tools",
        "icon": "chat",
        "emoji": "💬",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "IsrBox Chat", "en": "IsrBox Chat", "es": "IsrBox Chat"},
        "desc": {
            "fr": "Messagerie instantanée entre utilisateurs IsrBox et entre serveurs IsrBox appairés (salons, fichiers, réactions, RTL).",
            "en": "Instant messaging between IsrBox users and paired IsrBox servers (rooms, file sharing, reactions, RTL).",
            "es": "Mensajería instantánea entre usuarios de IsrBox y servidores IsrBox emparejados (salas, archivos, reacciones, RTL).",
        },
    },
    {
        "id": "notes",
        "category": "tools",
        "icon": "notes",
        "emoji": "🗒️",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "IsrBox Notes", "en": "IsrBox Notes", "es": "IsrBox Notas"},
        "desc": {
            "fr": "Prise de notes & Post-it Bureau (carnets, checklists, couleurs, partage entre utilisateurs, rappels, IA et export Markdown).",
            "en": "Notes & Desktop Post-it stickies (notebooks, checklists, colors, multi-user sharing, reminders, AI & Markdown export).",
            "es": "Notas y Post-it de escritorio (cuadernos, listas, colores, uso compartido, recordatorios, IA y exportación Markdown).",
        },
    },
    {
        "id": "contacts",
        "category": "tools",
        "icon": "contacts",
        "emoji": "📇",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Contacts", "en": "Contacts", "es": "Contactos"},
        "desc": {
            "fr": "Carnet d'adresses Pro avec photos, QR vCard, doublons, annuaire partagé et synchronisation CardDAV bidirectionnelle.",
            "en": "Pro address book with photos, QR vCard, duplicate merge, shared directory and 2-way CardDAV sync.",
            "es": "Libreta de contactos Pro con fotos, QR vCard, fusión de duplicados, directorio compartido y sincronización CardDAV.",
        },
    },
    {
        "id": "calendar",
        "category": "tools",
        "icon": "calendar",
        "emoji": "📅",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Calendrier", "en": "Calendar", "es": "Calendario"},
        "desc": {
            "fr": "Agenda Pro 5 vues (Jour/Semaine/Mois/Année/Agenda) avec récurrence, rappels, tâches, IA, abonnements ICS et synchro CalDAV.",
            "en": "Pro 5-view calendar (Day/Week/Month/Year/Agenda) with recurrence, reminders, tasks, AI, ICS feeds and 2-way CalDAV sync.",
            "es": "Calendario Pro con 5 vistas, recurrencia, recordatorios, tareas, IA, suscripciones ICS y sincronización CalDAV.",
        },
    },
    {
        "id": "firefox",
        "category": "tools",
        "icon": "firefox",
        "emoji": "🦊",
        "server_module": "firefox",
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Firefox", "en": "Firefox", "es": "Firefox"},
        "desc": {
            "fr": "Navigateur Linux Firefox isolé en streaming haute définition avec quotas et téléchargements sécurisés.",
            "en": "Sandboxed native Linux Firefox browser streamed in HD with usage quotas and jailed downloads.",
            "es": "Navegador Linux Firefox aislado en HD con cuotas de uso y descargas seguras.",
        },
    },
    {
        "id": "calculator",
        "category": "tools",
        "icon": "calculator",
        "emoji": "🧮",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Calculatrice", "en": "Calculator", "es": "Calculadora"},
        "desc": {
            "fr": "Calculatrice 4 modes : Standard, Scientifique, Convertisseur d'unités et Finance (TVA / Prêt).",
            "en": "4-mode calculator: Standard, Scientific, 8-category Unit Converter and Finance (VAT / Loan).",
            "es": "Calculadora de 4 modos: Estándar, Científica, Conversor de unidades y Finanzas (IVA / Préstamo).",
        },
    },
    {
        "id": "solitaire",
        "category": "games",
        "icon": "solitaire",
        "emoji": "🃏",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Solitaire", "en": "Solitaire", "es": "Solitario"},
        "desc": {
            "fr": "Jeu de cartes Klondike moderne avec thèmes, indices intelligents, annulation et statistiques.",
            "en": "Modern Klondike card game with themes, smart hints, undo and personal statistics.",
            "es": "Juego de cartas Klondike moderno con temas, pistas inteligentes, deshacer y estadísticas.",
        },
    },
    {
        "id": "mines",
        "category": "games",
        "icon": "mines",
        "emoji": "💣",
        "server_module": None,
        "default_enabled": True,
        "default_pinned": True,
        "name": {"fr": "Démineur", "en": "Mines", "es": "Buscaminas"},
        "desc": {
            "fr": "Démineur moderne multi-niveaux avec chording, indices, effets sonores et records.",
            "en": "Modern Minesweeper with multiple difficulties, chording, hints, sound effects and best times.",
            "es": "Buscaminas moderno con varios niveles, chording, pistas, sonidos y récords.",
        },
    },
    {
        "id": "ai",
        "category": "tools",
        "icon": "ai",
        "emoji": "✨",
        "server_module": "ai",
        "default_enabled": False,
        "default_pinned": True,
        "name": {"fr": "IsrBox AI", "en": "IsrBox AI", "es": "IsrBox AI"},
        "desc": {
            "fr": "Assistant IA 100 % local (Ollama, sans carte graphique) : chat privé, analyse de PDF/DOCX/EPUB, aide Bloc-notes et Messagerie.",
            "en": "100% local private AI assistant (Ollama, CPU-only ready): streaming chat, PDF/DOCX/EPUB analysis, Notepad & Mail helper.",
            "es": "Asistente IA 100% local (Ollama, sin GPU): chat privado, análisis de PDF/DOCX/EPUB, ayuda en Bloc de notas y Correo.",
        },
    },
]

APP_IDS = {a["id"] for a in APP_CATALOG}
APP_BY_ID = {a["id"]: a for a in APP_CATALOG}

SERVER_SETTINGS_KEY = "app_store_server"


def _user_pref_key(username):
    clean = re.sub(r"[^a-zA-Z0-9._-]", "_", str(username or "").strip())[:64]
    return f"app_store_user_{clean}"


def _clean_str_list(val):
    if not isinstance(val, list):
        return []
    out = []
    seen = set()
    for item in val:
        s = str(item or "").strip()
        if s and s not in seen:
            seen.add(s)
            out.append(s)
    return out


def _default_app_policy(app_meta):
    return {
        "enabled": bool(app_meta.get("default_enabled", True)),
        "default_pinned": bool(app_meta.get("default_pinned", True)),
        "access_mode": "all",  # "all" | "allow" | "deny"
        "allowed_users": [],
        "allowed_groups": [],
        "denied_users": [],
        "denied_groups": [],
    }


def sanitize_server_config(raw):
    d = raw if isinstance(raw, dict) else {}
    out = {}
    for app in APP_CATALOG:
        aid = app["id"]
        base = _default_app_policy(app)
        src = d.get(aid)
        if isinstance(src, dict):
            if "enabled" in src:
                base["enabled"] = bool(src["enabled"])
            if "default_pinned" in src:
                base["default_pinned"] = bool(src["default_pinned"])
            am = str(src.get("access_mode") or "all").strip().lower()
            if am in ("all", "allow", "deny"):
                base["access_mode"] = am
            base["allowed_users"] = _clean_str_list(src.get("allowed_users"))
            base["allowed_groups"] = _clean_str_list(src.get("allowed_groups"))
            base["denied_users"] = _clean_str_list(src.get("denied_users"))
            base["denied_groups"] = _clean_str_list(src.get("denied_groups"))
        out[aid] = base
    return out


def load_server_config(conn):
    raw = {}
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT v FROM settings WHERE k=%s", (SERVER_SETTINGS_KEY,))
            row = cur.fetchone()
            if row and row.get("v"):
                raw = json.loads(row["v"])
    except Exception:
        raw = {}
    return sanitize_server_config(raw)


def save_server_config(conn, cfg):
    clean = sanitize_server_config(cfg)
    with conn.cursor() as cur:
        cur.execute(
            "REPLACE INTO settings (k, v) VALUES (%s, %s)",
            (SERVER_SETTINGS_KEY, json.dumps(clean, ensure_ascii=False)),
        )
    conn.commit()
    return clean


def update_single_app_policy(conn, app_id, patch):
    aid = str(app_id or "").strip().lower()
    if aid not in APP_IDS:
        raise ValueError(f"Unknown app id: {app_id}")
    cfg = load_server_config(conn)
    cur_pol = dict(cfg[aid])
    if isinstance(patch, dict):
        for k in ("enabled", "default_pinned", "access_mode", "allowed_users", "allowed_groups", "denied_users", "denied_groups"):
            if k in patch:
                cur_pol[k] = patch[k]
    cfg[aid] = cur_pol
    return save_server_config(conn, cfg)


def apply_bulk_preset(conn, preset):
    p = str(preset or "").strip().lower()
    cfg = load_server_config(conn)
    if p == "enable_all":
        for aid in cfg:
            cfg[aid]["enabled"] = True
    elif p == "pin_all_default":
        for aid in cfg:
            cfg[aid]["default_pinned"] = True
    elif p == "minimal_default":
        for aid in cfg:
            cfg[aid]["default_pinned"] = False
    elif p == "disable_games":
        for app in APP_CATALOG:
            if app["category"] == "games":
                cfg[app["id"]]["enabled"] = False
    elif p == "enable_games":
        for app in APP_CATALOG:
            if app["category"] == "games":
                cfg[app["id"]]["enabled"] = True
    else:
        raise ValueError(f"Unknown store preset: {preset}")
    return save_server_config(conn, cfg)


def _get_user_groups(conn, username):
    groups = set()
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT group_name FROM group_members WHERE username=%s", (username,))
            for r in cur.fetchall() or []:
                if r.get("group_name"):
                    groups.add(str(r["group_name"]))
    except Exception:
        pass
    return groups


def is_user_allowed_app(app_id, pol, username, user_groups, is_admin=False):
    if app_id in CORE_APPS:
        return True
    if not pol or not pol.get("enabled", False):
        return False
    mode = pol.get("access_mode", "all")
    u = str(username or "")
    u_grps = set(user_groups or ())
    if mode == "allow":
        if is_admin:
            return True
        a_users = set(pol.get("allowed_users") or [])
        a_grps = set(pol.get("allowed_groups") or [])
        return (u in a_users) or bool(u_grps & a_grps)
    if mode == "deny":
        d_users = set(pol.get("denied_users") or [])
        d_grps = set(pol.get("denied_groups") or [])
        if (u in d_users) or bool(u_grps & d_grps):
            return False
    return True


def _load_user_store_pref(conn, username):
    key = _user_pref_key(username)
    try:
        with conn.cursor() as cur:
            cur.execute("SELECT v FROM settings WHERE k=%s", (key,))
            row = cur.fetchone()
            if row and row.get("v"):
                obj = json.loads(row["v"])
                if isinstance(obj, dict) and isinstance(obj.get("pinned"), list):
                    return {
                        "initialized": True,
                        "pinned": [a for a in obj["pinned"] if a in APP_IDS],
                    }
    except Exception:
        pass
    return {"initialized": False, "pinned": []}


def _save_user_store_pref(conn, username, pinned_list):
    key = _user_pref_key(username)
    clean_pinned = []
    seen = set()
    for a in pinned_list:
        if a in APP_IDS and a not in seen:
            seen.add(a)
            clean_pinned.append(a)
    payload = {"initialized": True, "pinned": clean_pinned}
    with conn.cursor() as cur:
        cur.execute(
            "REPLACE INTO settings (k, v) VALUES (%s, %s)",
            (key, json.dumps(payload, ensure_ascii=False)),
        )
    conn.commit()
    return clean_pinned


def _detect_server_modules(opt_mods=None):
    if isinstance(opt_mods, dict):
        return {
            "firefox": bool((opt_mods.get("firefox") or {}).get("installed")),
            "office": bool((opt_mods.get("office") or {}).get("installed")),
            "calibre": bool((opt_mods.get("calibre") or {}).get("installed")),
            "ai": bool((opt_mods.get("ai") or {}).get("installed")),
        }
    return {
        "firefox": bool(shutil.which("firefox") or shutil.which("firefox-esr")),
        "office": bool(shutil.which("coolwsd")),
        "calibre": bool(shutil.which("ebook-convert")),
        "ai": bool(shutil.which("ollama") or os.path.isfile("/usr/local/bin/ollama")),
    }


def get_admin_store_overview(conn, opt_mods=None):
    cfg = load_server_config(conn)
    mod_status = _detect_server_modules(opt_mods)
    apps = []
    for meta in APP_CATALOG:
        aid = meta["id"]
        pol = cfg[aid]
        smod = meta.get("server_module")
        apps.append({
            **meta,
            **pol,
            "module_installed": True if not smod else bool(mod_status.get(smod, False)),
        })
    return {
        "apps": apps,
        "enabled_count": sum(1 for a in apps if a["enabled"]),
        "restricted_count": sum(1 for a in apps if a["access_mode"] != "all"),
        "total_count": len(apps),
    }


def get_user_store_state(conn, username, is_admin=False, opt_mods=None):
    cfg = load_server_config(conn)
    u_groups = _get_user_groups(conn, username)
    mod_status = _detect_server_modules(opt_mods)

    allowed_ids = []
    available_apps = []
    for meta in APP_CATALOG:
        aid = meta["id"]
        pol = cfg[aid]
        if not is_user_allowed_app(aid, pol, username, u_groups, is_admin=is_admin):
            continue
        allowed_ids.append(aid)
        smod = meta.get("server_module")
        available_apps.append({
            "id": aid,
            "category": meta["category"],
            "icon": meta["icon"],
            "emoji": meta["emoji"],
            "name": meta["name"],
            "desc": meta["desc"],
            "default_pinned": bool(pol.get("default_pinned", True)),
            "server_module": smod,
            "module_installed": True if not smod else bool(mod_status.get(smod, False)),
        })

    pref = _load_user_store_pref(conn, username)
    allowed_set = set(allowed_ids)
    if not pref["initialized"]:
        pinned = [a["id"] for a in available_apps if a["default_pinned"]]
        _save_user_store_pref(conn, username, pinned)
    else:
        pinned = [a for a in pref["pinned"] if a in allowed_set]

    pinned_set = set(pinned)
    for item in available_apps:
        item["pinned"] = item["id"] in pinned_set

    return {
        "allowed_ids": allowed_ids,
        "pinned_ids": pinned,
        "apps": available_apps,
    }


def toggle_user_app_pin(conn, username, app_id, pin_flag, is_admin=False):
    aid = str(app_id or "").strip().lower()
    if aid not in APP_IDS:
        raise ValueError(f"Unknown app id: {app_id}")
    state = get_user_store_state(conn, username, is_admin=is_admin)
    if aid not in set(state["allowed_ids"]):
        raise RuntimeError("This application is not enabled or authorized for your account.")
    pinned = list(state["pinned_ids"])
    if pin_flag:
        if aid not in pinned:
            pinned.append(aid)
    else:
        pinned = [x for x in pinned if x != aid]
    _save_user_store_pref(conn, username, pinned)
    return get_user_store_state(conn, username, is_admin=is_admin)
