#!/usr/bin/env python3
"""
IsrBox Notes & Desktop Post-it Engine.

Supports:
- Rich text / Markdown notes & interactive checklists stored in MariaDB (backed up automatically).
- Notebooks, colored cards, tags, pinning, archive & trash bin.
- Desktop Sticky Notes (Post-it widgets pinned directly onto the IsrBox Desktop with saved geometry).
- Multi-user sharing between local IsrBox users (read-only or collaborative edit).
- Image/file attachments stored in `<data_dir>/.isrbox_notes/<owner>/` (counted in unified Samba quota).
- Timed reminders integrated with the Desktop Notification Center.
- 1-click Markdown (.md) export to IsrBox Explorer shares.
"""
import datetime
import json
import mimetypes
import os
import pwd
import re
import secrets
import shutil

NOTES_CACHE_SUBDIR = ".isrbox_notes"
MAX_ATT_BYTES = 15 * 1024 * 1024
MAX_ATTACHMENTS_PER_NOTE = 10
MAX_TITLE_LEN = 180
MAX_CONTENT_LEN = 65000
VALID_COLORS = ("default", "yellow", "green", "blue", "pink", "purple", "orange", "teal")

_TABLES_READY = False


def ensure_notes_tables(conn):
    global _TABLES_READY
    if _TABLES_READY:
        return
    with conn.cursor() as cur:
        cur.execute("""
            CREATE TABLE IF NOT EXISTS notes_notebooks (
                id INT AUTO_INCREMENT PRIMARY KEY,
                owner VARCHAR(64) NOT NULL,
                name VARCHAR(80) NOT NULL,
                color VARCHAR(24) NOT NULL DEFAULT '#38bdf8',
                icon VARCHAR(16) NOT NULL DEFAULT '📒',
                sort_order INT NOT NULL DEFAULT 0,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                INDEX idx_nb_owner (owner)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS notes_items (
                id INT AUTO_INCREMENT PRIMARY KEY,
                owner VARCHAR(64) NOT NULL,
                notebook_id INT NULL,
                title VARCHAR(200) NOT NULL DEFAULT '',
                kind VARCHAR(16) NOT NULL DEFAULT 'note',
                content_md MEDIUMTEXT,
                checklist_json MEDIUMTEXT,
                color VARCHAR(16) NOT NULL DEFAULT 'default',
                tags_json TEXT,
                pinned TINYINT(1) NOT NULL DEFAULT 0,
                desktop_sticky TINYINT(1) NOT NULL DEFAULT 0,
                sticky_x INT NOT NULL DEFAULT 0,
                sticky_y INT NOT NULL DEFAULT 0,
                sticky_w INT NOT NULL DEFAULT 270,
                sticky_h INT NOT NULL DEFAULT 250,
                archived TINYINT(1) NOT NULL DEFAULT 0,
                trashed TINYINT(1) NOT NULL DEFAULT 0,
                remind_at DATETIME NULL,
                remind_fired TINYINT(1) NOT NULL DEFAULT 0,
                attachments_json TEXT,
                updated_by VARCHAR(64) NOT NULL DEFAULT '',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                INDEX idx_notes_owner (owner, trashed, archived),
                INDEX idx_notes_sticky (owner, desktop_sticky, trashed),
                INDEX idx_notes_remind (owner, remind_fired, remind_at)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
        cur.execute("""
            CREATE TABLE IF NOT EXISTS notes_shares (
                id INT AUTO_INCREMENT PRIMARY KEY,
                note_id INT NOT NULL,
                target_user VARCHAR(64) NOT NULL,
                perm VARCHAR(12) NOT NULL DEFAULT 'read',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                UNIQUE KEY uq_note_target (note_id, target_user),
                INDEX idx_ns_target (target_user)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
        """)
    _TABLES_READY = True


def _get_data_dir(conn):
    with conn.cursor() as cur:
        cur.execute("SELECT v FROM settings WHERE k='data_dir' LIMIT 1")
        row = cur.fetchone()
    d = str((row or {}).get("v") or "/data").strip().rstrip("/")
    return d if d and d != "/" else "/data"


def _list_local_users(conn):
    with conn.cursor() as cur:
        cur.execute("SELECT username FROM smb_users ORDER BY username ASC")
        return [str(r["username"]) for r in cur.fetchall() if r.get("username")]


def _safe_json_list(raw):
    try:
        v = json.loads(raw or "[]")
        return v if isinstance(v, list) else []
    except Exception:
        return []


def _normalize_checklist(items):
    out = []
    for it in (items or [])[:200]:
        if isinstance(it, dict):
            txt = str(it.get("text") or "").strip()[:500]
            done = bool(it.get("done"))
            cid = str(it.get("id") or secrets.token_hex(4))[:16]
            if txt or len(items) == 1:
                out.append({"id": cid, "text": txt, "done": done})
        elif isinstance(it, str) and it.strip():
            out.append({"id": secrets.token_hex(4), "text": it.strip()[:500], "done": False})
    return out


def _normalize_tags(tags):
    seen = set()
    out = []
    for raw in (tags or []):
        t = re.sub(r"\s+", " ", str(raw or "").strip().lstrip("#"))[:32]
        low = t.lower()
        if t and low not in seen:
            seen.add(low)
            out.append(t)
        if len(out) >= 12:
            break
    return out


def _parse_remind_at(raw):
    s = str(raw or "").strip()
    if not s:
        return None
    s = s.replace("T", " ")
    if len(s) == 16:
        s += ":00"
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
        try:
            dt = datetime.datetime.strptime(s[:19], fmt)
            return dt.strftime("%Y-%m-%d %H:%M:%S")
        except ValueError:
            continue
    return None


def _format_dt_iso(val):
    if not val:
        return ""
    if isinstance(val, (datetime.datetime, datetime.date)):
        return val.strftime("%Y-%m-%d %H:%M:%S")
    return str(val)


def _get_note_access(conn, note_id, username):
    """Return (row, access_level) where access_level is 'owner', 'edit', 'read', or None."""
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM notes_items WHERE id=%s", (int(note_id),))
        row = cur.fetchone()
        if not row:
            return None, None
        if str(row["owner"]) == str(username):
            return row, "owner"
        if row.get("trashed"):
            return None, None
        cur.execute("SELECT perm FROM notes_shares WHERE note_id=%s AND target_user=%s LIMIT 1", (int(note_id), str(username)))
        sh = cur.fetchone()
        if not sh:
            return None, None
        return row, ("edit" if str(sh.get("perm")) == "edit" else "read")


def _serialize_note(row, access, shares_list=None):
    atts = []
    for a in _safe_json_list(row.get("attachments_json")):
        if isinstance(a, dict) and a.get("id"):
            atts.append({
                "id": str(a["id"]),
                "name": str(a.get("name") or "file"),
                "mime": str(a.get("mime") or "application/octet-stream"),
                "size": int(a.get("size") or 0),
                "is_image": bool(a.get("is_image")),
            })
    rem_str = _format_dt_iso(row.get("remind_at"))
    return {
        "id": int(row["id"]),
        "owner": str(row["owner"]),
        "access": access,
        "notebook_id": int(row["notebook_id"]) if row.get("notebook_id") else 0,
        "title": str(row.get("title") or ""),
        "kind": "checklist" if str(row.get("kind")) == "checklist" else "note",
        "content_md": str(row.get("content_md") or ""),
        "checklist": _safe_json_list(row.get("checklist_json")),
        "color": str(row.get("color") or "default") if str(row.get("color") or "default") in VALID_COLORS else "default",
        "tags": _safe_json_list(row.get("tags_json")),
        "pinned": bool(row.get("pinned")),
        "desktop_sticky": bool(row.get("desktop_sticky")),
        "sticky_x": int(row.get("sticky_x") or 0),
        "sticky_y": int(row.get("sticky_y") or 0),
        "sticky_w": int(row.get("sticky_w") or 270),
        "sticky_h": int(row.get("sticky_h") or 250),
        "archived": bool(row.get("archived")),
        "trashed": bool(row.get("trashed")),
        "remind_at": rem_str,
        "remind_fired": bool(row.get("remind_fired")),
        "attachments": atts,
        "shares": shares_list if shares_list is not None else [],
        "updated_by": str(row.get("updated_by") or row["owner"]),
        "created_at": _format_dt_iso(row.get("created_at")),
        "updated_at": _format_dt_iso(row.get("updated_at")),
        "updated_ts": int(row.get("updated_ts") or 0),
    }


def list_workspace(conn, username):
    ensure_notes_tables(conn)
    u = str(username)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, name, color, icon, sort_order FROM notes_notebooks WHERE owner=%s ORDER BY sort_order ASC, name ASC",
            (u,),
        )
        notebooks = [
            {
                "id": int(r["id"]),
                "name": str(r["name"]),
                "color": str(r.get("color") or "#38bdf8"),
                "icon": str(r.get("icon") or "📒"),
            }
            for r in cur.fetchall()
        ]

        # Own notes
        cur.execute(
            "SELECT n.*, UNIX_TIMESTAMP(n.updated_at) AS updated_ts FROM notes_items n WHERE n.owner=%s "
            "ORDER BY n.pinned DESC, n.updated_at DESC, n.id DESC",
            (u,),
        )
        own_rows = cur.fetchall()

        # Notes shared with this user (not trashed)
        cur.execute(
            "SELECT n.*, UNIX_TIMESTAMP(n.updated_at) AS updated_ts, s.perm AS share_perm "
            "FROM notes_shares s INNER JOIN notes_items n ON n.id = s.note_id "
            "WHERE s.target_user=%s AND n.trashed=0 AND n.owner != %s "
            "ORDER BY n.updated_at DESC, n.id DESC",
            (u, u),
        )
        shared_rows = cur.fetchall()

        all_ids = [int(r["id"]) for r in own_rows] + [int(r["id"]) for r in shared_rows]
        shares_by_note = {}
        if all_ids:
            ph = ",".join(["%s"] * len(all_ids))
            cur.execute(
                f"SELECT note_id, target_user, perm FROM notes_shares WHERE note_id IN ({ph}) ORDER BY target_user ASC",
                all_ids,
            )
            for sr in cur.fetchall():
                shares_by_note.setdefault(int(sr["note_id"]), []).append({
                    "user": str(sr["target_user"]),
                    "perm": "edit" if str(sr.get("perm")) == "edit" else "read",
                })

    notes = []
    for r in own_rows:
        notes.append(_serialize_note(r, "owner", shares_by_note.get(int(r["id"]), [])))
    for r in shared_rows:
        acc = "edit" if str(r.get("share_perm")) == "edit" else "read"
        notes.append(_serialize_note(r, acc, shares_by_note.get(int(r["id"]), [])))

    users = [x for x in _list_local_users(conn) if x != u]
    return {"ok": True, "notebooks": notebooks, "notes": notes, "users": users}


def list_sticky_notes(conn, username):
    """Lightweight fetch of active desktop Post-it notes (own + shared stickies if owned)."""
    ensure_notes_tables(conn)
    u = str(username)
    with conn.cursor() as cur:
        cur.execute(
            "SELECT n.*, UNIX_TIMESTAMP(n.updated_at) AS updated_ts FROM notes_items n "
            "WHERE n.owner=%s AND n.desktop_sticky=1 AND n.trashed=0 AND n.archived=0 "
            "ORDER BY n.id ASC LIMIT 16",
            (u,),
        )
        rows = cur.fetchall()
    return {"ok": True, "stickies": [_serialize_note(r, "owner") for r in rows]}


def save_notebook(conn, username, payload):
    ensure_notes_tables(conn)
    u = str(username)
    d = payload if isinstance(payload, dict) else json.loads(payload or "{}")
    nb_id = int(d.get("id") or 0)
    name = str(d.get("name") or "").strip()[:80]
    if not name:
        raise RuntimeError("Le nom du carnet est requis.")
    color = str(d.get("color") or "#38bdf8").strip()[:24]
    if not re.match(r"^#[0-9a-fA-F]{3,8}\Z", color):
        color = "#38bdf8"
    icon = str(d.get("icon") or "📒").strip()[:12] or "📒"
    with conn.cursor() as cur:
        if nb_id > 0:
            cur.execute("UPDATE notes_notebooks SET name=%s, color=%s, icon=%s WHERE id=%s AND owner=%s", (name, color, icon, nb_id, u))
        else:
            cur.execute("INSERT INTO notes_notebooks (owner, name, color, icon) VALUES (%s, %s, %s, %s)", (u, name, color, icon))
            nb_id = cur.lastrowid
    return {"ok": True, "id": int(nb_id)}


def delete_notebook(conn, username, nb_id):
    ensure_notes_tables(conn)
    u = str(username)
    nid = int(nb_id)
    with conn.cursor() as cur:
        cur.execute("UPDATE notes_items SET notebook_id=NULL WHERE notebook_id=%s AND owner=%s", (nid, u))
        cur.execute("DELETE FROM notes_notebooks WHERE id=%s AND owner=%s", (nid, u))
    return {"ok": True}


def save_note(conn, username, payload):
    ensure_notes_tables(conn)
    u = str(username)
    d = payload if isinstance(payload, dict) else json.loads(payload or "{}")
    note_id = int(d.get("id") or 0)
    title = str(d.get("title") or "").strip()[:MAX_TITLE_LEN]
    kind = "checklist" if str(d.get("kind") or "note") == "checklist" else "note"
    content_md = str(d.get("content_md") or "")[:MAX_CONTENT_LEN]
    checklist = _normalize_checklist(d.get("checklist") if isinstance(d.get("checklist"), list) else [])
    color = str(d.get("color") or "default").strip().lower()
    if color not in VALID_COLORS:
        color = "default"
    tags = _normalize_tags(d.get("tags") if isinstance(d.get("tags"), list) else [])
    nb_id = int(d.get("notebook_id") or 0) or None
    pinned = 1 if d.get("pinned") else 0
    sticky = 1 if d.get("desktop_sticky") else 0
    rem_dt = _parse_remind_at(d.get("remind_at"))

    if note_id > 0:
        row, access = _get_note_access(conn, note_id, u)
        if not row or access not in ("owner", "edit"):
            raise RuntimeError("Accès refusé ou note introuvable.")
        if access == "owner":
            if nb_id:
                with conn.cursor() as cur:
                    cur.execute("SELECT id FROM notes_notebooks WHERE id=%s AND owner=%s", (nb_id, u))
                    if not cur.fetchone():
                        nb_id = None
            old_rem = _format_dt_iso(row.get("remind_at"))
            rem_fired = 0 if (rem_dt and rem_dt != old_rem) else (int(row.get("remind_fired") or 0) if rem_dt else 0)
            with conn.cursor() as cur:
                cur.execute(
                    """UPDATE notes_items
                       SET notebook_id=%s, title=%s, kind=%s, content_md=%s, checklist_json=%s,
                           color=%s, tags_json=%s, pinned=%s, desktop_sticky=%s,
                           remind_at=%s, remind_fired=%s, updated_by=%s
                       WHERE id=%s""",
                    (
                        nb_id, title, kind, content_md, json.dumps(checklist, ensure_ascii=False),
                        color, json.dumps(tags, ensure_ascii=False), pinned, sticky,
                        rem_dt, rem_fired, u, note_id,
                    ),
                )
        else:
            # Collaborator with edit access can update content/title/checklist/tags/color only
            with conn.cursor() as cur:
                cur.execute(
                    """UPDATE notes_items
                       SET title=%s, kind=%s, content_md=%s, checklist_json=%s,
                           color=%s, tags_json=%s, updated_by=%s
                       WHERE id=%s""",
                    (
                        title, kind, content_md, json.dumps(checklist, ensure_ascii=False),
                        color, json.dumps(tags, ensure_ascii=False), u, note_id,
                    ),
                )
    else:
        if nb_id:
            with conn.cursor() as cur:
                cur.execute("SELECT id FROM notes_notebooks WHERE id=%s AND owner=%s", (nb_id, u))
                if not cur.fetchone():
                    nb_id = None
        with conn.cursor() as cur:
            cur.execute(
                """INSERT INTO notes_items
                   (owner, notebook_id, title, kind, content_md, checklist_json, color, tags_json,
                    pinned, desktop_sticky, remind_at, remind_fired, attachments_json, updated_by)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, 0, '[]', %s)""",
                (
                    u, nb_id, title, kind, content_md, json.dumps(checklist, ensure_ascii=False),
                    color, json.dumps(tags, ensure_ascii=False), pinned, sticky, rem_dt, u,
                ),
            )
            note_id = cur.lastrowid

    with conn.cursor() as cur:
        cur.execute("SELECT n.*, UNIX_TIMESTAMP(n.updated_at) AS updated_ts FROM notes_items n WHERE n.id=%s", (int(note_id),))
        saved_row = cur.fetchone()
        cur.execute("SELECT target_user, perm FROM notes_shares WHERE note_id=%s ORDER BY target_user ASC", (int(note_id),))
        shs = [{"user": str(s["target_user"]), "perm": str(s["perm"])} for s in cur.fetchall()]
    acc = "owner" if str(saved_row["owner"]) == u else "edit"
    return {"ok": True, "note": _serialize_note(saved_row, acc, shs)}


def toggle_checklist_item(conn, username, note_id, item_idx):
    ensure_notes_tables(conn)
    u = str(username)
    row, access = _get_note_access(conn, note_id, u)
    if not row or access not in ("owner", "edit"):
        raise RuntimeError("Accès en modification requis.")
    items = _safe_json_list(row.get("checklist_json"))
    idx = int(item_idx)
    if idx < 0 or idx >= len(items):
        raise RuntimeError("Élément introuvable.")
    if isinstance(items[idx], dict):
        items[idx]["done"] = not bool(items[idx].get("done"))
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE notes_items SET checklist_json=%s, updated_by=%s WHERE id=%s",
            (json.dumps(items, ensure_ascii=False), u, int(note_id)),
        )
    return {"ok": True, "checklist": items}


def update_sticky_pos(conn, username, note_id, x, y, w, h):
    ensure_notes_tables(conn)
    u = str(username)
    nx = max(0, min(6000, int(x)))
    ny = max(0, min(4000, int(y)))
    nw = max(200, min(620, int(w)))
    nh = max(160, min(640, int(h)))
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE notes_items SET sticky_x=%s, sticky_y=%s, sticky_w=%s, sticky_h=%s WHERE id=%s AND owner=%s",
            (nx, ny, nw, nh, int(note_id), u),
        )
    return {"ok": True}


def _cleanup_note_files(row):
    for a in _safe_json_list(row.get("attachments_json")):
        p = str((a or {}).get("path") or "")
        if p and os.path.isfile(p):
            try:
                os.unlink(p)
            except OSError:
                pass


def note_action(conn, username, note_id, op):
    ensure_notes_tables(conn)
    u = str(username)
    op = str(op or "").strip().lower()

    if op == "empty_trash":
        with conn.cursor() as cur:
            cur.execute("SELECT id, attachments_json FROM notes_items WHERE owner=%s AND trashed=1", (u,))
            rows = cur.fetchall()
            for r in rows:
                _cleanup_note_files(r)
                cur.execute("DELETE FROM notes_shares WHERE note_id=%s", (int(r["id"]),))
            cur.execute("DELETE FROM notes_items WHERE owner=%s AND trashed=1", (u,))
        return {"ok": True, "deleted": len(rows)}

    row, access = _get_note_access(conn, note_id, u)
    if not row:
        raise RuntimeError("Note introuvable.")
    nid = int(note_id)

    if op == "leave_share":
        with conn.cursor() as cur:
            cur.execute("DELETE FROM notes_shares WHERE note_id=%s AND target_user=%s", (nid, u))
        return {"ok": True}

    if access != "owner":
        raise RuntimeError("Seul le propriétaire de la note peut effectuer cette action.")

    with conn.cursor() as cur:
        if op == "pin":
            cur.execute("UPDATE notes_items SET pinned=1 WHERE id=%s", (nid,))
        elif op == "unpin":
            cur.execute("UPDATE notes_items SET pinned=0 WHERE id=%s", (nid,))
        elif op == "sticky_on":
            cur.execute("UPDATE notes_items SET desktop_sticky=1, archived=0, trashed=0 WHERE id=%s", (nid,))
        elif op == "sticky_off":
            cur.execute("UPDATE notes_items SET desktop_sticky=0 WHERE id=%s", (nid,))
        elif op == "archive":
            cur.execute("UPDATE notes_items SET archived=1, desktop_sticky=0, pinned=0 WHERE id=%s", (nid,))
        elif op == "unarchive":
            cur.execute("UPDATE notes_items SET archived=0 WHERE id=%s", (nid,))
        elif op == "trash":
            cur.execute("UPDATE notes_items SET trashed=1, desktop_sticky=0, pinned=0 WHERE id=%s", (nid,))
        elif op == "restore":
            cur.execute("UPDATE notes_items SET trashed=0 WHERE id=%s", (nid,))
        elif op == "delete_forever":
            _cleanup_note_files(row)
            cur.execute("DELETE FROM notes_shares WHERE note_id=%s", (nid,))
            cur.execute("DELETE FROM notes_items WHERE id=%s", (nid,))
        elif op == "duplicate":
            new_title = (str(row.get("title") or "Note") + " (copie)")[:MAX_TITLE_LEN]
            cur.execute(
                """INSERT INTO notes_items
                   (owner, notebook_id, title, kind, content_md, checklist_json, color, tags_json,
                    pinned, desktop_sticky, archived, trashed, attachments_json, updated_by)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 0, 0, 0, 0, '[]', %s)""",
                (
                    u, row.get("notebook_id"), new_title, row.get("kind") or "note",
                    row.get("content_md") or "", row.get("checklist_json") or "[]",
                    row.get("color") or "default", row.get("tags_json") or "[]", u,
                ),
            )
            return {"ok": True, "new_id": int(cur.lastrowid)}
        else:
            raise RuntimeError(f"Action non supportée: {op}")
    return {"ok": True}


def set_note_shares(conn, username, note_id, shares_payload):
    ensure_notes_tables(conn)
    u = str(username)
    row, access = _get_note_access(conn, note_id, u)
    if not row or access != "owner":
        raise RuntimeError("Seul le propriétaire peut gérer le partage de cette note.")
    raw_list = shares_payload if isinstance(shares_payload, list) else json.loads(shares_payload or "[]")
    valid_users = set(_list_local_users(conn))
    clean = {}
    for item in (raw_list or []):
        if not isinstance(item, dict):
            continue
        tu = str(item.get("user") or "").strip()
        if not tu or tu == u or tu not in valid_users:
            continue
        perm = "edit" if str(item.get("perm") or "read") == "edit" else "read"
        clean[tu] = perm
    nid = int(note_id)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM notes_shares WHERE note_id=%s", (nid,))
        for tu, perm in clean.items():
            cur.execute(
                "INSERT INTO notes_shares (note_id, target_user, perm) VALUES (%s, %s, %s)",
                (nid, tu, perm),
            )
    return {"ok": True, "shares": [{"user": k, "perm": v} for k, v in sorted(clean.items())]}


def attach_file(conn, username, note_id, staged_path, orig_name, mime=""):
    ensure_notes_tables(conn)
    u = str(username)
    row, access = _get_note_access(conn, note_id, u)
    if not row or access not in ("owner", "edit"):
        raise RuntimeError("Accès en modification requis.")
    if not staged_path or not os.path.isfile(staged_path):
        raise RuntimeError("Fichier introuvable.")
    fsize = os.path.getsize(staged_path)
    if fsize <= 0 or fsize > MAX_ATT_BYTES:
        raise RuntimeError("Taille de fichier invalide (max 15 Mo).")

    atts = _safe_json_list(row.get("attachments_json"))
    if len(atts) >= MAX_ATTACHMENTS_PER_NOTE:
        raise RuntimeError(f"Maximum {MAX_ATTACHMENTS_PER_NOTE} pièces jointes par note.")

    owner = str(row["owner"])
    safe_owner = re.sub(r"[^a-zA-Z0-9._-]", "", owner) or "user"
    clean_name = re.sub(r"[^\w.\- ()]", "_", os.path.basename(str(orig_name or "file")))[:120] or "file.bin"
    ext = os.path.splitext(clean_name)[1][:12]
    aid = secrets.token_hex(10)
    ddir = _get_data_dir(conn)
    udir = os.path.join(ddir, NOTES_CACHE_SUBDIR, safe_owner)
    os.makedirs(udir, exist_ok=True)
    dst = os.path.join(udir, f"{aid}{ext}")
    shutil.copyfile(staged_path, dst)
    try:
        pw = pwd.getpwnam(safe_owner)
        os.chown(udir, pw.pw_uid, pw.pw_gid)
        os.chown(dst, pw.pw_uid, pw.pw_gid)
        os.chmod(udir, 0o700)
        os.chmod(dst, 0o600)
    except Exception:
        pass

    guess_mime = mime or (mimetypes.guess_type(clean_name)[0] or "application/octet-stream")
    is_img = guess_mime.startswith("image/") and not guess_mime.endswith("svg+xml")
    entry = {
        "id": aid,
        "name": clean_name,
        "mime": guess_mime,
        "size": int(fsize),
        "is_image": is_img,
        "path": dst,
    }
    atts.append(entry)
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE notes_items SET attachments_json=%s, updated_by=%s WHERE id=%s",
            (json.dumps(atts, ensure_ascii=False), u, int(note_id)),
        )
    return {"ok": True, "attachment": {k: v for k, v in entry.items() if k != "path"}}


def remove_attachment(conn, username, note_id, att_id):
    ensure_notes_tables(conn)
    u = str(username)
    row, access = _get_note_access(conn, note_id, u)
    if not row or access not in ("owner", "edit"):
        raise RuntimeError("Accès en modification requis.")
    atts = _safe_json_list(row.get("attachments_json"))
    kept = []
    for a in atts:
        if str((a or {}).get("id")) == str(att_id):
            p = str((a or {}).get("path") or "")
            if p and os.path.isfile(p):
                try:
                    os.unlink(p)
                except OSError:
                    pass
        else:
            kept.append(a)
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE notes_items SET attachments_json=%s, updated_by=%s WHERE id=%s",
            (json.dumps(kept, ensure_ascii=False), u, int(note_id)),
        )
    return {"ok": True}


UPLOAD_TMP_DIR = "/opt/samba-manager/tmp"


def stage_attachment_download(conn, username, note_id, att_id):
    ensure_notes_tables(conn)
    u = str(username)
    row, access = _get_note_access(conn, note_id, u)
    if not row or not access:
        raise RuntimeError("Accès refusé.")
    ddir = os.path.realpath(_get_data_dir(conn))
    allowed_root = os.path.realpath(os.path.join(ddir, NOTES_CACHE_SUBDIR))
    for a in _safe_json_list(row.get("attachments_json")):
        if str((a or {}).get("id")) == str(att_id):
            rp = os.path.realpath(str(a.get("path") or ""))
            if not rp.startswith(allowed_root + os.sep) or not os.path.isfile(rp):
                raise RuntimeError("Pièce jointe introuvable.")
            os.makedirs(UPLOAD_TMP_DIR, exist_ok=True)
            ext = os.path.splitext(str(a.get("name") or ""))[1][:12]
            staged = os.path.join(UPLOAD_TMP_DIR, "noteatt_" + secrets.token_hex(10) + ext)
            shutil.copy2(rp, staged)
            try:
                import grp
                os.chown(staged, pwd.getpwnam("www-data").pw_uid, grp.getgrnam("www-data").gr_gid)
                os.chmod(staged, 0o640)
            except Exception:
                pass
            return {
                "ok": True,
                "path": staged,
                "name": str(a.get("name") or "file"),
                "mime": str(a.get("mime") or "application/octet-stream"),
                "size": os.path.getsize(staged),
                "is_image": bool(a.get("is_image")),
            }
    raise RuntimeError("Pièce jointe introuvable.")


def get_note_markdown_export(conn, username, note_id):
    ensure_notes_tables(conn)
    row, access = _get_note_access(conn, note_id, str(username))
    if not row or not access:
        raise RuntimeError("Note introuvable ou accès refusé.")
    title = str(row.get("title") or "Note").strip()
    slug = re.sub(r"[^\w.\- ]+", "_", title)[:64].strip(" ._") or f"note_{int(note_id)}"
    return {"filename": f"{slug}.md", "content": build_note_markdown(row)}


def get_due_reminders(conn, username):
    ensure_notes_tables(conn)
    u = str(username)
    with conn.cursor() as cur:
        cur.execute(
            """SELECT id, title, kind, content_md, remind_at
               FROM notes_items
               WHERE owner=%s AND trashed=0 AND remind_fired=0
                 AND remind_at IS NOT NULL AND remind_at <= NOW()
               ORDER BY remind_at ASC LIMIT 10""",
            (u,),
        )
        rows = cur.fetchall()
        out = []
        for r in rows:
            cur.execute("UPDATE notes_items SET remind_fired=1 WHERE id=%s", (int(r["id"]),))
            out.append({
                "id": int(r["id"]),
                "title": str(r.get("title") or "Note"),
                "preview": str(r.get("content_md") or "").replace("\n", " ")[:120],
                "remind_at": _format_dt_iso(r.get("remind_at")),
            })
    return {"ok": True, "reminders": out}


def build_note_markdown(row):
    """Render a note or checklist as clean portable Markdown."""
    title = str(row.get("title") or "Note").strip()
    tags = _safe_json_list(row.get("tags_json"))
    lines = [f"# {title}"]
    if tags:
        lines.append("Tags: " + " ".join(f"#{t}" for t in tags))
    lines.append("")
    if str(row.get("kind")) == "checklist":
        for it in _safe_json_list(row.get("checklist_json")):
            if isinstance(it, dict):
                chk = "x" if it.get("done") else " "
                lines.append(f"- [{chk}] {str(it.get('text') or '').strip()}")
        if str(row.get("content_md") or "").strip():
            lines.append("")
            lines.append(str(row.get("content_md") or "").strip())
    else:
        lines.append(str(row.get("content_md") or "").rstrip())
    lines.append("")
    return "\n".join(lines)
