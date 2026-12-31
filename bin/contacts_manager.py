import os, re, csv, io, json, uuid, ssl, base64, hashlib, quopri, socket, ipaddress
import xml.etree.ElementTree as ET
from datetime import datetime
from urllib.parse import urlparse, urljoin, unquote
from urllib.request import Request, build_opener, HTTPSHandler, HTTPHandler
from urllib.error import HTTPError, URLError

import mail_helper as mh


AVATAR_PALETTE = ("#38bdf8", "#8b5cf6", "#22c55e", "#f59e0b", "#ef4444", "#ec4899", "#14b8a6", "#6366f1")


def _clean_str(val, maxlen=255):
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", str(val or "")).strip()[:maxlen]


def _pick_avatar_color(seed):
    h = hashlib.sha256(str(seed or "isr").encode("utf-8")).digest()[0]
    return AVATAR_PALETTE[h % len(AVATAR_PALETTE)]


def _sanitize_photo_data(raw):
    s = str(raw or "").strip()
    if not s:
        return ""
    if len(s) > 350000:
        raise RuntimeError("Contact photo is too large (max ~250 KB).")
    if re.match(r"^data:image/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$", s, re.I):
        return s
    return ""


def _parse_json_list(raw, fallback_single="", default_label="Mobile"):
    items = []
    if isinstance(raw, list):
        src = raw
    elif isinstance(raw, str) and raw.strip().startswith("["):
        try:
            src = json.loads(raw)
        except Exception:
            src = []
    else:
        src = []
    seen = set()
    for it in src:
        if not isinstance(it, dict):
            continue
        val = _clean_str(it.get("value"), 255)
        if not val:
            continue
        key = val.lower()
        if key in seen:
            continue
        seen.add(key)
        lbl = _clean_str(it.get("label") or default_label, 32) or default_label
        items.append({"label": lbl, "value": val})
    fb = _clean_str(fallback_single, 255)
    if fb and fb.lower() not in seen:
        items.insert(0, {"label": default_label, "value": fb})
    return items[:10]


def _parse_socials(raw):
    if isinstance(raw, dict):
        d = raw
    elif isinstance(raw, str) and raw.strip().startswith("{"):
        try:
            d = json.loads(raw)
        except Exception:
            d = {}
    else:
        d = {}
    out = {}
    for k in ("whatsapp", "linkedin", "telegram", "twitter", "instagram"):
        v = _clean_str(d.get(k), 255)
        if v:
            out[k] = v
    return out


def _hydrate_contact_row(r):
    row = dict(r)
    row["id"] = int(row["id"])
    row["favorite"] = bool(row.get("favorite"))
    row["is_shared"] = bool(row.get("is_shared"))
    row["carddav_account_id"] = int(row.get("carddav_account_id") or 0)
    row["emails"] = _parse_json_list(row.get("emails_json"), row.get("email") or "", "Principal")
    row["phones"] = _parse_json_list(row.get("phones_json"), row.get("phone") or "", "Mobile")
    row["socials"] = _parse_socials(row.get("socials_json"))
    row["categories"] = [c.strip() for c in str(row.get("category") or "").split(",") if c.strip()]
    if hasattr(row.get("updated_at"), "strftime"):
        row["updated_at"] = row["updated_at"].strftime("%Y-%m-%d %H:%M:%S")
    if hasattr(row.get("created_at"), "strftime"):
        row["created_at"] = row["created_at"].strftime("%Y-%m-%d %H:%M:%S")
    return row


def contacts_list(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, username, uid, name, first_name, last_name, nickname, job_title, email, emails_json, "
            "phone, phones_json, company, category, birthday, address_street, address_zip, address_city, "
            "address_country, website, socials_json, photo_data, avatar_color, favorite, is_shared, "
            "carddav_account_id, carddav_href, carddav_etag, notes, created_at, updated_at "
            "FROM mail_contacts WHERE username=%s ORDER BY favorite DESC, name ASC, email ASC",
            (username,),
        )
        mine = [_hydrate_contact_row(r) for r in cur.fetchall()]

        cur.execute(
            "SELECT id, username, uid, name, first_name, last_name, nickname, job_title, email, emails_json, "
            "phone, phones_json, company, category, birthday, address_street, address_zip, address_city, "
            "address_country, website, socials_json, photo_data, avatar_color, favorite, is_shared, "
            "carddav_account_id, carddav_href, carddav_etag, notes, created_at, updated_at "
            "FROM mail_contacts WHERE is_shared=1 AND username<>%s ORDER BY name ASC",
            (username,),
        )
        shared = [_hydrate_contact_row(r) for r in cur.fetchall()]
        for s in shared:
            s["readonly_shared"] = True

        # Server directory: active IsrBox users (smb_users) + their primary configured mail address if any
        directory = []
        try:
            admin_user = ""
            cur.execute("SELECT v FROM settings WHERE k='admin_user' LIMIT 1")
            arow = cur.fetchone()
            if arow and arow.get("v"):
                admin_user = str(arow["v"]).strip()
            cur.execute(
                "SELECT u.username, "
                "(SELECT ma.email_address FROM mail_accounts ma WHERE ma.username = u.username ORDER BY ma.id ASC LIMIT 1) AS email_address, "
                "(SELECT ma.display_name FROM mail_accounts ma WHERE ma.username = u.username ORDER BY ma.id ASC LIMIT 1) AS display_name "
                "FROM smb_users u ORDER BY u.username ASC"
            )
            for u in cur.fetchall():
                uname = u["username"]
                directory.append({
                    "username": uname,
                    "name": u.get("display_name") or uname,
                    "email": u.get("email_address") or "",
                    "role": "admin" if (admin_user and uname == admin_user) else "user",
                    "avatar_color": _pick_avatar_color(uname),
                })
        except Exception:
            directory = []

    return {"contacts": mine, "shared_contacts": shared, "directory": directory}


def contact_save(conn, username, payload_json):
    d = json.loads(payload_json or "{}") if isinstance(payload_json, str) else dict(payload_json or {})
    cid = d.get("id")
    first_name = _clean_str(d.get("first_name"), 80)
    last_name = _clean_str(d.get("last_name"), 80)
    name = _clean_str(d.get("name"), 120)
    if not name:
        name = f"{first_name} {last_name}".strip()
    nickname = _clean_str(d.get("nickname"), 80)
    job_title = _clean_str(d.get("job_title"), 120)
    company = _clean_str(d.get("company"), 120)

    emails = _parse_json_list(d.get("emails") or d.get("emails_json"), d.get("email") or "", "Principal")
    phones = _parse_json_list(d.get("phones") or d.get("phones_json"), d.get("phone") or "", "Mobile")
    primary_email = emails[0]["value"].lower() if emails else ""
    primary_phone = phones[0]["value"] if phones else ""

    if not name:
        name = primary_email.split("@")[0] if primary_email else (primary_phone or company)
    if not name:
        raise RuntimeError("Contact name, email, or phone is required.")

    cats = d.get("categories")
    if isinstance(cats, list):
        category = ", ".join(dict.fromkeys(_clean_str(c, 48) for c in cats if _clean_str(c, 48)))[:255]
    else:
        category = ", ".join(dict.fromkeys(c.strip() for c in str(d.get("category") or "").split(",") if c.strip()))[:255]

    birthday = _clean_str(d.get("birthday"), 16)
    addr_street = _clean_str(d.get("address_street"), 200)
    addr_zip = _clean_str(d.get("address_zip"), 32)
    addr_city = _clean_str(d.get("address_city"), 100)
    addr_country = _clean_str(d.get("address_country"), 100)
    website = _clean_str(d.get("website"), 255)
    socials = _parse_socials(d.get("socials") or d.get("socials_json"))
    photo_data = _sanitize_photo_data(d.get("photo_data"))
    avatar_color = mh._sanitize_hex_color(d.get("avatar_color"), _pick_avatar_color(name + primary_email))
    favorite = 1 if d.get("favorite") else 0
    is_shared = 1 if d.get("is_shared") else 0
    notes = str(d.get("notes") or "").strip()[:16000]
    uid_val = _clean_str(d.get("uid"), 128) or f"isrbox-{uuid.uuid4()}@local"
    cdav_acc_id = int(d.get("carddav_account_id") or 0)
    cdav_href = _clean_str(d.get("carddav_href"), 512)
    cdav_etag = _clean_str(d.get("carddav_etag"), 128)

    emails_json = json.dumps(emails, ensure_ascii=False)
    phones_json = json.dumps(phones, ensure_ascii=False)
    socials_json = json.dumps(socials, ensure_ascii=False)

    with conn.cursor() as cur:
        if cid:
            cur.execute(
                "SELECT uid, photo_data, carddav_account_id, carddav_href, carddav_etag "
                "FROM mail_contacts WHERE id=%s AND username=%s",
                (int(cid), username),
            )
            ex = cur.fetchone()
            if not ex:
                raise RuntimeError("Contact not found.")
            uid_val = ex["uid"] or uid_val
            if "photo_data" not in d:
                photo_data = ex.get("photo_data") or ""
            if "carddav_account_id" not in d:
                cdav_acc_id = int(ex.get("carddav_account_id") or 0)
            if "carddav_href" not in d:
                cdav_href = ex.get("carddav_href") or ""
            if "carddav_etag" not in d:
                cdav_etag = ex.get("carddav_etag") or ""
            cur.execute(
                "UPDATE mail_contacts SET uid=%s, name=%s, first_name=%s, last_name=%s, nickname=%s, job_title=%s, "
                "email=%s, emails_json=%s, phone=%s, phones_json=%s, company=%s, category=%s, birthday=%s, "
                "address_street=%s, address_zip=%s, address_city=%s, address_country=%s, website=%s, "
                "socials_json=%s, photo_data=%s, avatar_color=%s, favorite=%s, is_shared=%s, "
                "carddav_account_id=%s, carddav_href=%s, carddav_etag=%s, notes=%s "
                "WHERE id=%s AND username=%s",
                (uid_val, name, first_name, last_name, nickname, job_title, primary_email, emails_json,
                 primary_phone, phones_json, company, category, birthday, addr_street, addr_zip, addr_city,
                 addr_country, website, socials_json, photo_data, avatar_color, favorite, is_shared,
                 cdav_acc_id, cdav_href, cdav_etag, notes, int(cid), username),
            )
            new_id = int(cid)
        else:
            cur.execute(
                "INSERT INTO mail_contacts (username, uid, name, first_name, last_name, nickname, job_title, "
                "email, emails_json, phone, phones_json, company, category, birthday, address_street, address_zip, "
                "address_city, address_country, website, socials_json, photo_data, avatar_color, favorite, "
                "is_shared, carddav_account_id, carddav_href, carddav_etag, notes) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (username, uid_val, name, first_name, last_name, nickname, job_title, primary_email, emails_json,
                 primary_phone, phones_json, company, category, birthday, addr_street, addr_zip, addr_city,
                 addr_country, website, socials_json, photo_data, avatar_color, favorite, is_shared,
                 cdav_acc_id, cdav_href, cdav_etag, notes),
            )
            new_id = cur.lastrowid
    return {"id": new_id, "uid": uid_val}


def contacts_bulk_action(conn, username, ids_csv, op, value=""):
    ids = [int(x) for x in str(ids_csv or "").split(",") if x.strip().isdigit()]
    if not ids:
        raise RuntimeError("No contacts selected.")
    op = str(op or "").strip().lower()
    placeholders = ",".join(["%s"] * len(ids))
    with conn.cursor() as cur:
        if op == "delete":
            cur.execute(f"DELETE FROM mail_contacts WHERE username=%s AND id IN ({placeholders})", [username] + ids)
        elif op == "favorite":
            cur.execute(f"UPDATE mail_contacts SET favorite=1 WHERE username=%s AND id IN ({placeholders})", [username] + ids)
        elif op == "unfavorite":
            cur.execute(f"UPDATE mail_contacts SET favorite=0 WHERE username=%s AND id IN ({placeholders})", [username] + ids)
        elif op == "share":
            cur.execute(f"UPDATE mail_contacts SET is_shared=1 WHERE username=%s AND id IN ({placeholders})", [username] + ids)
        elif op == "unshare":
            cur.execute(f"UPDATE mail_contacts SET is_shared=0 WHERE username=%s AND id IN ({placeholders})", [username] + ids)
        elif op == "set_category":
            cat_val = _clean_str(value, 255)
            cur.execute(
                f"UPDATE mail_contacts SET category=%s WHERE username=%s AND id IN ({placeholders})",
                [cat_val, username] + ids,
            )
        elif op == "add_category":
            new_cat = _clean_str(value, 48)
            if not new_cat:
                raise RuntimeError("Category name required.")
            cur.execute(f"SELECT id, category FROM mail_contacts WHERE username=%s AND id IN ({placeholders})", [username] + ids)
            for row in cur.fetchall():
                existing = [c.strip() for c in str(row.get("category") or "").split(",") if c.strip()]
                if new_cat.lower() not in [c.lower() for c in existing]:
                    existing.append(new_cat)
                cur.execute("UPDATE mail_contacts SET category=%s WHERE id=%s AND username=%s", (", ".join(existing)[:255], int(row["id"]), username))
        else:
            raise RuntimeError(f"Unsupported bulk action: {op}")
    return {"ok": True, "count": len(ids)}


# ==================== DUPLICATE DETECTOR & SMART MERGE ====================

def _norm_phone(p):
    digits = re.sub(r"\D+", "", str(p or ""))
    return digits[-9:] if len(digits) >= 9 else digits


def contacts_find_duplicates(conn, username):
    data = contacts_list(conn, username)
    cts = data["contacts"]
    parent = {c["id"]: c["id"] for c in cts}

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    by_email, by_phone, by_name = {}, {}, {}
    reasons = {}
    for c in cts:
        cid = c["id"]
        for em in c["emails"]:
            k = em["value"].strip().lower()
            if k:
                if k in by_email:
                    union(by_email[k], cid)
                    reasons[find(cid)] = f"Email identique ({k})"
                else:
                    by_email[k] = cid
        for ph in c["phones"]:
            k = _norm_phone(ph["value"])
            if len(k) >= 7:
                if k in by_phone:
                    union(by_phone[k], cid)
                    reasons.setdefault(find(cid), f"Téléphone identique ({ph['value']})")
                else:
                    by_phone[k] = cid
        nk = re.sub(r"\s+", " ", (c["name"] or "").strip().lower())
        if len(nk) >= 3:
            if nk in by_name:
                union(by_name[nk], cid)
                reasons.setdefault(find(cid), f"Nom identique ({c['name']})")
            else:
                by_name[nk] = cid

    clusters = {}
    for c in cts:
        clusters.setdefault(find(c["id"]), []).append(c)

    groups = []
    for root, members in clusters.items():
        if len(members) >= 2:
            groups.append({
                "reason": reasons.get(root, "Doublon détecté"),
                "contacts": members,
            })
    return {"groups": groups}


def contacts_merge(conn, username, ids_csv):
    ids = [int(x) for x in str(ids_csv or "").split(",") if x.strip().isdigit()]
    if len(ids) < 2:
        raise RuntimeError("At least 2 contacts are required to merge.")
    placeholders = ",".join(["%s"] * len(ids))
    with conn.cursor() as cur:
        cur.execute(
            f"SELECT * FROM mail_contacts WHERE username=%s AND id IN ({placeholders}) ORDER BY id ASC",
            [username] + ids,
        )
        rows = [_hydrate_contact_row(r) for r in cur.fetchall()]
    if len(rows) < 2:
        raise RuntimeError("Contacts not found.")

    base = dict(rows[0])
    all_emails = list(base["emails"])
    all_phones = list(base["phones"])
    all_cats = list(base["categories"])
    all_socials = dict(base["socials"])
    notes_parts = [base["notes"]] if base.get("notes") else []

    for other in rows[1:]:
        for f in ("first_name", "last_name", "nickname", "job_title", "company", "birthday",
                  "address_street", "address_zip", "address_city", "address_country", "website", "photo_data"):
            if not base.get(f) and other.get(f):
                base[f] = other[f]
        if len(other.get("name") or "") > len(base.get("name") or ""):
            base["name"] = other["name"]
        if other.get("favorite"):
            base["favorite"] = True
        if other.get("is_shared"):
            base["is_shared"] = True
        all_emails.extend(other["emails"])
        all_phones.extend(other["phones"])
        all_cats.extend(other["categories"])
        for sk, sv in other["socials"].items():
            if sv and not all_socials.get(sk):
                all_socials[sk] = sv
        if other.get("notes") and other["notes"] not in notes_parts:
            notes_parts.append(other["notes"])

    merged_payload = {
        "id": base["id"],
        "name": base["name"],
        "first_name": base.get("first_name", ""),
        "last_name": base.get("last_name", ""),
        "nickname": base.get("nickname", ""),
        "job_title": base.get("job_title", ""),
        "emails": all_emails,
        "phones": all_phones,
        "company": base.get("company", ""),
        "categories": all_cats,
        "birthday": base.get("birthday", ""),
        "address_street": base.get("address_street", ""),
        "address_zip": base.get("address_zip", ""),
        "address_city": base.get("address_city", ""),
        "address_country": base.get("address_country", ""),
        "website": base.get("website", ""),
        "socials": all_socials,
        "photo_data": base.get("photo_data", ""),
        "avatar_color": base.get("avatar_color", "#38bdf8"),
        "favorite": base.get("favorite", False),
        "is_shared": base.get("is_shared", False),
        "notes": "\n---\n".join(notes_parts),
    }
    res = contact_save(conn, username, merged_payload)
    del_ids = [r["id"] for r in rows[1:]]
    with conn.cursor() as cur:
        ph = ",".join(["%s"] * len(del_ids))
        cur.execute(f"DELETE FROM mail_contacts WHERE username=%s AND id IN ({ph})", [username] + del_ids)
    return {"ok": True, "kept_id": res["id"], "deleted": len(del_ids)}


# ==================== BIRTHDAYS -> CALENDAR & DISCOVER FROM MAIL ====================

def contacts_sync_birthdays(conn, username):
    year = datetime.now().year
    with conn.cursor() as cur:
        cur.execute("SELECT id, name, birthday FROM mail_contacts WHERE username=%s AND birthday <> ''", (username,))
        rows = cur.fetchall()
        created = 0
        for r in rows:
            m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", str(r.get("birthday") or "").strip())
            if not m:
                continue
            byear, mo, dy = int(m.group(1)), int(m.group(2)), int(m.group(3))
            age = year - byear
            title = f"🎂 Anniversaire : {r['name']}" + (f" ({age} ans)" if 0 < age < 130 else "")
            target_dt = f"{year}-{mo:02d}-{dy:02d}"
            cur.execute(
                "SELECT id FROM mail_events WHERE username=%s AND start_dt=%s AND title LIKE %s LIMIT 1",
                (username, target_dt, f"🎂 Anniversaire : {r['name']}%"),
            )
            if cur.fetchone():
                continue
            cur.execute(
                "INSERT INTO mail_events (username, title, start_dt, end_dt, all_day, location, category, description) "
                "VALUES (%s,%s,%s,%s,1,'','purple',%s)",
                (username, title[:200], target_dt, target_dt, f"Né(e) le {r['birthday']}"),
            )
            created += 1
    return {"ok": True, "created": created}


def contacts_discover_from_mail(conn, username, account_id):
    acc = mh._get_account_row(conn, username, account_id, with_password=True)
    with conn.cursor() as cur:
        cur.execute("SELECT email, emails_json FROM mail_contacts WHERE username=%s", (username,))
        known = set()
        for r in cur.fetchall():
            if r.get("email"):
                known.add(r["email"].strip().lower())
            for em in _parse_json_list(r.get("emails_json"), ""):
                known.add(em["value"].strip().lower())
    own_low = (acc.get("email_address") or "").strip().lower()
    known.add(own_low)

    M = mh._connect_imap(acc)
    found = {}
    try:
        for box in ("INBOX", mh._find_folder_by_role(M, "sent")):
            if not box:
                continue
            if M.select(mh._quote_imap_box(box), readonly=True)[0] != "OK":
                continue
            styp, sdata = M.uid("SEARCH", None, "ALL")
            uids = sdata[0].split() if (styp == "OK" and sdata and sdata[0]) else []
            uids.reverse()
            slice_uids = uids[:70]
            if not slice_uids:
                continue
            msgs = mh._fetch_headers_for_uids(M, slice_uids, acc, box, {}, {})
            for msg in msgs:
                for raw_field in (msg.get("from", ""), msg.get("to", "")):
                    for part in re.split(r",", raw_field):
                        m_addr = re.search(r"([\w.+-]+@[\w.-]+\.[a-zA-Z]{2,})", part)
                        if not m_addr:
                            continue
                        em = m_addr.group(1).lower()
                        if em in known or any(skip in em for skip in ("noreply", "no-reply", "donotreply", "mailer-daemon", "bounce")):
                            continue
                        nm_m = re.match(r'^\s*"?([^"<]+)"?\s*<', part)
                        nm = nm_m.group(1).strip() if nm_m and nm_m.group(1).strip() else em.split("@")[0]
                        if em not in found:
                            found[em] = {"name": nm[:120], "email": em, "count": 1}
                        else:
                            found[em]["count"] += 1
    finally:
        try:
            M.logout()
        except Exception:
            pass

    suggestions = sorted(found.values(), key=lambda x: (-x["count"], x["name"].lower()))[:60]
    return {"suggestions": suggestions}


# ==================== VCARD 3.0/4.0 & CSV SERIALIZATION ====================

def _vc_esc(s):
    return str(s or "").replace("\\", "\\\\").replace("\r\n", "\\n").replace("\n", "\\n").replace(";", "\\;").replace(",", "\\,")


def _vc_unesc(s):
    return str(s or "").replace("\\n", "\n").replace("\\N", "\n").replace("\\,", ",").replace("\\;", ";").replace("\\\\", "\\")


def contact_to_vcard(c):
    c = _hydrate_contact_row(c) if "emails" not in c else c
    fn = c.get("name") or ""
    last = c.get("last_name") or ""
    first = c.get("first_name") or ""
    if not first and not last and fn:
        parts = fn.split(" ", 1)
        first = parts[0]
        last = parts[1] if len(parts) > 1 else ""
    lines = [
        "BEGIN:VCARD",
        "VERSION:3.0",
        f"UID:{c.get('uid') or ('isrbox-' + str(c.get('id', 0)) + '@local')}",
        f"FN:{_vc_esc(fn)}",
        f"N:{_vc_esc(last)};{_vc_esc(first)};;;",
    ]
    if c.get("nickname"):
        lines.append(f"NICKNAME:{_vc_esc(c['nickname'])}")
    if c.get("company"):
        lines.append(f"ORG:{_vc_esc(c['company'])}")
    if c.get("job_title"):
        lines.append(f"TITLE:{_vc_esc(c['job_title'])}")
    for em in c.get("emails") or []:
        t = re.sub(r"[^A-Za-z0-9]", "", (em.get("label") or "INTERNET").upper()) or "INTERNET"
        lines.append(f"EMAIL;TYPE={t}:{em['value']}")
    for ph in c.get("phones") or []:
        t = re.sub(r"[^A-Za-z0-9]", "", (ph.get("label") or "CELL").upper()) or "CELL"
        lines.append(f"TEL;TYPE={t}:{ph['value']}")
    if any(c.get(k) for k in ("address_street", "address_city", "address_zip", "address_country")):
        lines.append(
            f"ADR;TYPE=HOME:;;{_vc_esc(c.get('address_street'))};{_vc_esc(c.get('address_city'))};;"
            f"{_vc_esc(c.get('address_zip'))};{_vc_esc(c.get('address_country'))}"
        )
    if c.get("birthday"):
        lines.append(f"BDAY:{c['birthday']}")
    if c.get("website"):
        lines.append(f"URL:{c['website']}")
    if c.get("categories"):
        lines.append("CATEGORIES:" + ",".join(_vc_esc(x) for x in c["categories"]))
    if c.get("notes"):
        lines.append(f"NOTE:{_vc_esc(c['notes'])}")
    photo = str(c.get("photo_data") or "")
    m_ph = re.match(r"^data:image/(jpeg|jpg|png|webp|gif);base64,(.+)$", photo, re.I)
    if m_ph:
        ptype = "JPEG" if m_ph.group(1).lower() in ("jpg", "jpeg") else m_ph.group(1).upper()
        lines.append(f"PHOTO;ENCODING=b;TYPE={ptype}:{m_ph.group(2)}")
    lines.append("END:VCARD")
    return "\r\n".join(lines) + "\r\n"


def parse_vcards(raw_text):
    text = str(raw_text or "").replace("\r\n", "\n").replace("\r", "\n")
    # RFC 6350 line unfolding
    unfolded = re.sub(r"\n[ \t]", "", text)
    cards = []
    for blk in re.split(r"(?i)BEGIN:VCARD", unfolded)[1:]:
        end_idx = re.search(r"(?i)END:VCARD", blk)
        if end_idx:
            blk = blk[:end_idx.start()]
        ct = {
            "uid": "", "name": "", "first_name": "", "last_name": "", "nickname": "",
            "job_title": "", "company": "", "emails": [], "phones": [], "categories": [],
            "birthday": "", "address_street": "", "address_zip": "", "address_city": "",
            "address_country": "", "website": "", "photo_data": "", "notes": "",
        }
        for line in blk.split("\n"):
            if ":" not in line:
                continue
            lhs, val = line.split(":", 1)
            val = val.strip()
            parts = lhs.split(";")
            prop = parts[0].split(".")[-1].upper().strip()
            params = ";".join(parts[1:]).upper()
            if "QUOTED-PRINTABLE" in params:
                try:
                    val = quopri.decodestring(val.encode("latin-1")).decode("utf-8", errors="replace")
                except Exception:
                    pass
            if prop == "UID":
                ct["uid"] = val[:128]
            elif prop == "FN":
                ct["name"] = _vc_unesc(val)[:120]
            elif prop == "N":
                np = val.split(";")
                ct["last_name"] = _vc_unesc(np[0] if len(np) > 0 else "")[:80]
                ct["first_name"] = _vc_unesc(np[1] if len(np) > 1 else "")[:80]
            elif prop == "NICKNAME":
                ct["nickname"] = _vc_unesc(val)[:80]
            elif prop == "ORG":
                ct["company"] = _vc_unesc(val.split(";")[0])[:120]
            elif prop == "TITLE":
                ct["job_title"] = _vc_unesc(val)[:120]
            elif prop == "EMAIL" and val:
                m_t = re.search(r"TYPE=([^;,]+)", params)
                lbl = m_t.group(1).capitalize() if m_t else "Principal"
                ct["emails"].append({"label": lbl[:32], "value": val})
            elif prop == "TEL" and val:
                m_t = re.search(r"TYPE=([^;,]+)", params)
                lbl = m_t.group(1).capitalize() if m_t else "Mobile"
                ct["phones"].append({"label": lbl[:32], "value": val})
            elif prop == "ADR":
                ap = val.split(";")
                ct["address_street"] = _vc_unesc(ap[2] if len(ap) > 2 else "")[:200]
                ct["address_city"] = _vc_unesc(ap[3] if len(ap) > 3 else "")[:100]
                ct["address_zip"] = _vc_unesc(ap[5] if len(ap) > 5 else "")[:32]
                ct["address_country"] = _vc_unesc(ap[6] if len(ap) > 6 else "")[:100]
            elif prop == "BDAY":
                m_b = re.search(r"(\d{4})-?(\d{2})-?(\d{2})", val)
                if m_b:
                    ct["birthday"] = f"{m_b.group(1)}-{m_b.group(2)}-{m_b.group(3)}"
            elif prop == "URL" and not ct["website"]:
                ct["website"] = val[:255]
            elif prop == "CATEGORIES":
                for c_it in val.split(","):
                    c_cl = _vc_unesc(c_it).strip()
                    if c_cl:
                        ct["categories"].append(c_cl)
            elif prop == "NOTE":
                ct["notes"] = _vc_unesc(val)[:16000]
            elif prop == "PHOTO" and len(val) < 330000:
                if val.lower().startswith("data:image/"):
                    ct["photo_data"] = val
                elif "ENCODING=B" in params or "BASE64" in params:
                    m_pt = re.search(r"TYPE=(JPEG|JPG|PNG|WEBP|GIF)", params)
                    fmt = (m_pt.group(1).lower() if m_pt else "jpeg").replace("jpg", "jpeg")
                    clean_b64 = re.sub(r"\s+", "", val)
                    if re.match(r"^[A-Za-z0-9+/=]+$", clean_b64):
                        ct["photo_data"] = f"data:image/{fmt};base64,{clean_b64}"
        if not ct["name"]:
            ct["name"] = f"{ct['first_name']} {ct['last_name']}".strip()
        if ct["name"] or ct["emails"] or ct["phones"]:
            cards.append(ct)
    return cards


def contacts_import_csv(conn, username, csv_text):
    raw = str(csv_text or "").lstrip("\ufeff")
    reader = csv.DictReader(io.StringIO(raw))
    imported = 0
    for row in reader:
        low = {str(k or "").strip().lower(): str(v or "").strip() for k, v in row.items()}
        pick = lambda *keys: next((low[k] for k in keys if low.get(k)), "")
        first = pick("first name", "given name", "prénom", "prenom")
        last = pick("last name", "family name", "nom", "nom de famille")
        name = pick("name", "full name", "display name", "nom complet") or f"{first} {last}".strip()
        emails = []
        for ek in ("e-mail 1 - value", "email", "e-mail address", "email 1", "mail", "adresse e-mail"):
            if low.get(ek):
                emails.append({"label": "Principal", "value": low[ek]})
        for ek in ("e-mail 2 - value", "email 2", "e-mail 2 address"):
            if low.get(ek):
                emails.append({"label": "Autre", "value": low[ek]})
        phones = []
        for pk, lbl in (("phone 1 - value", "Mobile"), ("mobile phone", "Mobile"), ("phone", "Mobile"),
                        ("téléphone", "Mobile"), ("telephone", "Mobile"), ("business phone", "Travail"),
                        ("phone 2 - value", "Autre"), ("home phone", "Domicile")):
            if low.get(pk):
                phones.append({"label": lbl, "value": low[pk]})
        if not (name or emails or phones):
            continue
        contact_save(conn, username, {
            "name": name,
            "first_name": first,
            "last_name": last,
            "nickname": pick("nickname", "surnom"),
            "company": pick("organization 1 - name", "organization name", "company", "société", "societe"),
            "job_title": pick("organization 1 - title", "job title", "title", "poste", "fonction"),
            "emails": emails,
            "phones": phones,
            "birthday": pick("birthday", "anniversaire")[:16],
            "address_street": pick("address 1 - street", "home street", "street", "rue", "adresse"),
            "address_zip": pick("address 1 - postal code", "home postal code", "zip", "code postal"),
            "address_city": pick("address 1 - city", "home city", "city", "ville"),
            "address_country": pick("address 1 - country", "home country", "country", "pays"),
            "website": pick("website 1 - value", "web page", "website", "site web"),
            "category": pick("group membership", "categories", "category", "groupe", "catégorie").replace(" ::: ", ", ").replace("* myContacts", "").strip(" ,"),
            "notes": pick("notes", "note"),
        })
        imported += 1
    return {"ok": True, "imported": imported}


# ==================== EXTERNAL CARDDAV CLIENT (2-WAY SYNC) ====================

def _validate_carddav_url(url_str):
    u = str(url_str or "").strip()
    p = urlparse(u)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise RuntimeError("Invalid CardDAV URL (must start with https:// or http://).")
    mh._validate_host(p.hostname, resolve=True)
    return u


def _dav_request(url, method, username="", password="", body=None, headers=None, allow_self_signed=False, timeout=18):
    _validate_carddav_url(url)
    hdrs = {"User-Agent": "IsrBox-CardDAV/1.0"}
    if username or password:
        tok = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
        hdrs["Authorization"] = f"Basic {tok}"
    if headers:
        hdrs.update(headers)
    data = body.encode("utf-8") if isinstance(body, str) else body
    req = Request(url, data=data, headers=hdrs, method=method)
    ctx = mh._make_ssl_ctx(allow_self_signed=allow_self_signed)
    opener = build_opener(HTTPHandler(), HTTPSHandler(context=ctx))
    try:
        with opener.open(req, timeout=timeout) as resp:
            return resp.status, dict(resp.headers.items()), resp.read()
    except HTTPError as e:
        return e.code, dict(e.headers.items()) if e.headers else {}, e.read() if hasattr(e, "read") else b""
    except URLError as e:
        raise RuntimeError(f"CardDAV connection error: {mh._format_safe_mail_error(e.reason)}")


def _xml_find_hrefs(xml_bytes, tag_local):
    out = []
    try:
        root = ET.fromstring(xml_bytes)
    except Exception:
        return out
    for el in root.iter():
        if el.tag.split("}")[-1].lower() == tag_local.lower():
            for ch in el.iter():
                if ch.tag.split("}")[-1].lower() == "href" and ch.text:
                    out.append(ch.text.strip())
    return out


def _discover_addressbook_url(server_url, login_user, password, allow_self_signed=False):
    # 1. Check if server_url itself is already an addressbook collection
    prop_check = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">'
        '<D:prop><D:resourcetype/><D:current-user-principal/><C:addressbook-home-set/></D:prop></D:propfind>'
    )
    st, _, body = _dav_request(
        server_url, "PROPFIND", login_user, password, prop_check,
        {"Depth": "0", "Content-Type": "application/xml; charset=utf-8"}, allow_self_signed
    )
    if st in (401, 403):
        raise RuntimeError("CardDAV authentication failed (HTTP 401/403). Check username/password.")
    if st not in (200, 207):
        # Try /.well-known/carddav
        p = urlparse(server_url)
        wk = f"{p.scheme}://{p.netloc}/.well-known/carddav"
        st, _, body = _dav_request(
            wk, "PROPFIND", login_user, password, prop_check,
            {"Depth": "0", "Content-Type": "application/xml; charset=utf-8"}, allow_self_signed
        )
        if st in (401, 403):
            raise RuntimeError("CardDAV authentication failed (HTTP 401/403).")
        if st not in (200, 207):
            raise RuntimeError(f"CardDAV server returned HTTP {st}.")
        server_url = wk

    if b"addressbook" in body.lower() and b"resourcetype" in body.lower():
        try:
            root = ET.fromstring(body)
            for rt in root.iter():
                if rt.tag.split("}")[-1].lower() == "resourcetype":
                    if any(ch.tag.split("}")[-1].lower() == "addressbook" for ch in rt):
                        return server_url
        except Exception:
            pass

    home_hrefs = _xml_find_hrefs(body, "addressbook-home-set")
    if not home_hrefs:
        principals = _xml_find_hrefs(body, "current-user-principal")
        if principals:
            pr_url = urljoin(server_url, principals[0])
            st2, _, body2 = _dav_request(
                pr_url, "PROPFIND", login_user, password, prop_check,
                {"Depth": "0", "Content-Type": "application/xml; charset=utf-8"}, allow_self_signed
            )
            if st2 in (200, 207):
                home_hrefs = _xml_find_hrefs(body2, "addressbook-home-set")

    if not home_hrefs:
        return server_url

    home_url = urljoin(server_url, home_hrefs[0])
    prop_list = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<D:propfind xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">'
        '<D:prop><D:resourcetype/><D:displayname/></D:prop></D:propfind>'
    )
    st3, _, body3 = _dav_request(
        home_url, "PROPFIND", login_user, password, prop_list,
        {"Depth": "1", "Content-Type": "application/xml; charset=utf-8"}, allow_self_signed
    )
    if st3 in (200, 207):
        try:
            root = ET.fromstring(body3)
            for resp in root.iter():
                if resp.tag.split("}")[-1].lower() != "response":
                    continue
                is_ab = any(el.tag.split("}")[-1].lower() == "addressbook" for el in resp.iter())
                if is_ab:
                    for el in resp.iter():
                        if el.tag.split("}")[-1].lower() == "href" and el.text:
                            return urljoin(home_url, el.text.strip())
        except Exception:
            pass
    return home_url


def carddav_list_accounts(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, label, color, server_url, addressbook_url, login_user, sync_mode, "
            "allow_self_signed, last_sync_at, last_status, last_error "
            "FROM mail_carddav_accounts WHERE username=%s ORDER BY id ASC",
            (username,),
        )
        rows = cur.fetchall()
    for r in rows:
        if hasattr(r.get("last_sync_at"), "strftime"):
            r["last_sync_at"] = r["last_sync_at"].strftime("%Y-%m-%d %H:%M")
    return {"accounts": rows}


def carddav_save_account(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    acc_id = d.get("id")
    server_url = _validate_carddav_url(d.get("server_url"))
    ab_url = str(d.get("addressbook_url") or "").strip()
    if ab_url:
        ab_url = _validate_carddav_url(ab_url)
    label = _clean_str(d.get("label") or urlparse(server_url).hostname, 120)
    color = mh._sanitize_hex_color(d.get("color"), "#38bdf8")
    login_user = _clean_str(d.get("login_user"), 255)
    raw_pass = str(d.get("password") or "")
    sync_mode = str(d.get("sync_mode") or "both").strip().lower()
    if sync_mode not in ("both", "pull", "push"):
        sync_mode = "both"
    allow_ss = 1 if d.get("allow_self_signed") else 0

    with conn.cursor() as cur:
        if acc_id:
            cur.execute("SELECT * FROM mail_carddav_accounts WHERE id=%s AND username=%s", (int(acc_id), username))
            ex = cur.fetchone()
            if not ex:
                raise RuntimeError("CardDAV account not found.")
            enc_pass = mh.encrypt_secret(raw_pass) if raw_pass else ex["password_enc"]
            cur.execute(
                "UPDATE mail_carddav_accounts SET label=%s, color=%s, server_url=%s, addressbook_url=%s, "
                "login_user=%s, password_enc=%s, sync_mode=%s, allow_self_signed=%s WHERE id=%s AND username=%s",
                (label, color, server_url, ab_url, login_user, enc_pass, sync_mode, allow_ss, int(acc_id), username),
            )
            new_id = int(acc_id)
        else:
            enc_pass = mh.encrypt_secret(raw_pass) if raw_pass else ""
            cur.execute(
                "INSERT INTO mail_carddav_accounts (username, label, color, server_url, addressbook_url, "
                "login_user, password_enc, sync_mode, allow_self_signed) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (username, label, color, server_url, ab_url, login_user, enc_pass, sync_mode, allow_ss),
            )
            new_id = cur.lastrowid
    return {"id": new_id}


def carddav_delete_account(conn, username, account_id, delete_contacts=False):
    aid = int(account_id)
    with conn.cursor() as cur:
        if delete_contacts:
            cur.execute("DELETE FROM mail_contacts WHERE username=%s AND carddav_account_id=%s", (username, aid))
        else:
            cur.execute(
                "UPDATE mail_contacts SET carddav_account_id=0, carddav_href='', carddav_etag='' "
                "WHERE username=%s AND carddav_account_id=%s",
                (username, aid),
            )
        cur.execute("DELETE FROM mail_carddav_accounts WHERE id=%s AND username=%s", (aid, username))
    return {"ok": True}


def carddav_test_connection(conn, username, payload_json):
    d = json.loads(payload_json or "{}")
    server_url = _validate_carddav_url(d.get("server_url"))
    login_user = _clean_str(d.get("login_user"), 255)
    raw_pass = str(d.get("password") or "")
    if not raw_pass and d.get("id"):
        with conn.cursor() as cur:
            cur.execute("SELECT password_enc FROM mail_carddav_accounts WHERE id=%s AND username=%s", (int(d["id"]), username))
            r = cur.fetchone()
            if r and r.get("password_enc"):
                raw_pass = mh.decrypt_secret(r["password_enc"])
    allow_ss = bool(d.get("allow_self_signed"))
    ab_url = str(d.get("addressbook_url") or "").strip()
    target = _validate_carddav_url(ab_url) if ab_url else _discover_addressbook_url(server_url, login_user, raw_pass, allow_ss)
    return {"ok": True, "addressbook_url": target}


def carddav_sync_account(conn, username, account_id):
    aid = int(account_id)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_carddav_accounts WHERE id=%s AND username=%s", (aid, username))
        acc = cur.fetchone()
    if not acc:
        raise RuntimeError("CardDAV account not found.")

    password = mh.decrypt_secret(acc["password_enc"]) if acc.get("password_enc") else ""
    allow_ss = bool(acc.get("allow_self_signed"))
    sync_mode = (acc.get("sync_mode") or "both").lower()
    pulled, updated, pushed = 0, 0, 0

    try:
        ab_url = acc.get("addressbook_url") or _discover_addressbook_url(acc["server_url"], acc["login_user"], password, allow_ss)
        if not ab_url.endswith("/"):
            ab_url_dir = ab_url + "/"
        else:
            ab_url_dir = ab_url
        if ab_url != acc.get("addressbook_url"):
            with conn.cursor() as cur:
                cur.execute("UPDATE mail_carddav_accounts SET addressbook_url=%s WHERE id=%s", (ab_url, aid))

        # 1. PULL from remote CardDAV addressbook
        if sync_mode in ("both", "pull"):
            prop_etags = (
                '<?xml version="1.0" encoding="utf-8"?>'
                '<D:propfind xmlns:D="DAV:"><D:prop><D:getetag/><D:getcontenttype/></D:prop></D:propfind>'
            )
            st, _, body = _dav_request(
                ab_url, "PROPFIND", acc["login_user"], password, prop_etags,
                {"Depth": "1", "Content-Type": "application/xml; charset=utf-8"}, allow_ss
            )
            if st not in (200, 207):
                raise RuntimeError(f"CardDAV PROPFIND failed (HTTP {st}).")

            remote_items = []
            try:
                root = ET.fromstring(body)
                for resp in root.iter():
                    if resp.tag.split("}")[-1].lower() != "response":
                        continue
                    href, etag, ctype = "", "", ""
                    for el in resp.iter():
                        lname = el.tag.split("}")[-1].lower()
                        if lname == "href" and el.text and not href:
                            href = el.text.strip()
                        elif lname == "getetag" and el.text:
                            etag = el.text.strip().strip('"')
                        elif lname == "getcontenttype" and el.text:
                            ctype = el.text.strip().lower()
                    if not href:
                        continue
                    full_href = urljoin(ab_url_dir, href)
                    if full_href.rstrip("/") == ab_url.rstrip("/"):
                        continue
                    if href.lower().endswith(".vcf") or "vcard" in ctype or etag:
                        remote_items.append((full_href, etag))
            except Exception as e:
                raise RuntimeError(f"Invalid CardDAV XML response: {e}")

            with conn.cursor() as cur:
                cur.execute(
                    "SELECT id, uid, carddav_href, carddav_etag FROM mail_contacts WHERE username=%s",
                    (username,),
                )
                local_rows = cur.fetchall()
            by_href = {r["carddav_href"]: r for r in local_rows if r.get("carddav_href")}
            by_uid = {r["uid"]: r for r in local_rows if r.get("uid")}

            for full_href, etag in remote_items[:500]:
                ex_row = by_href.get(full_href)
                if ex_row and etag and ex_row.get("carddav_etag") == etag:
                    continue
                gst, _, vcf_bytes = _dav_request(full_href, "GET", acc["login_user"], password, None, {"Accept": "text/vcard"}, allow_ss)
                if gst != 200 or not vcf_bytes:
                    continue
                parsed_list = parse_vcards(vcf_bytes.decode("utf-8", errors="replace"))
                if not parsed_list:
                    continue
                ct = parsed_list[0]
                target_ex = ex_row or (by_uid.get(ct["uid"]) if ct.get("uid") else None)
                ct["carddav_account_id"] = aid
                ct["carddav_href"] = full_href
                ct["carddav_etag"] = etag
                if not ct.get("categories"):
                    ct["categories"] = [acc["label"]]
                if target_ex:
                    ct["id"] = target_ex["id"]
                    contact_save(conn, username, ct)
                    updated += 1
                else:
                    contact_save(conn, username, ct)
                    pulled += 1

        # 2. PUSH local contacts assigned to this CardDAV account (or created locally if sync_mode=='push')
        if sync_mode in ("both", "push"):
            with conn.cursor() as cur:
                if sync_mode == "push":
                    cur.execute(
                        "SELECT * FROM mail_contacts WHERE username=%s AND (carddav_account_id=%s OR carddav_account_id=0) LIMIT 200",
                        (username, aid),
                    )
                else:
                    cur.execute(
                        "SELECT * FROM mail_contacts WHERE username=%s AND carddav_account_id=%s LIMIT 200",
                        (username, aid),
                    )
                to_push = cur.fetchall()
            for r in to_push:
                uid_clean = re.sub(r"[^a-zA-Z0-9._@-]", "_", r.get("uid") or f"isrbox-{r['id']}")
                target_href = r.get("carddav_href") or urljoin(ab_url_dir, f"{uid_clean}.vcf")
                vcf_str = contact_to_vcard(r)
                pst, phdrs, _ = _dav_request(
                    target_href, "PUT", acc["login_user"], password, vcf_str,
                    {"Content-Type": "text/vcard; charset=utf-8"}, allow_ss
                )
                if pst in (200, 201, 204):
                    new_etag = ""
                    for hk, hv in phdrs.items():
                        if hk.lower() == "etag":
                            new_etag = str(hv).strip().strip('"')
                    with conn.cursor() as cur:
                        cur.execute(
                            "UPDATE mail_contacts SET carddav_account_id=%s, carddav_href=%s, carddav_etag=%s WHERE id=%s",
                            (aid, target_href, new_etag, int(r["id"])),
                        )
                    pushed += 1

        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_carddav_accounts SET last_sync_at=NOW(), last_status='ok', last_error='' WHERE id=%s",
                (aid,),
            )
        return {"ok": True, "pulled": pulled, "updated": updated, "pushed": pushed, "addressbook_url": ab_url}
    except Exception as e:
        err = mh._format_safe_mail_error(e)[:500]
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_carddav_accounts SET last_sync_at=NOW(), last_status='error', last_error=%s WHERE id=%s",
                (err, aid),
            )
        raise RuntimeError(err)


# ==================== BUILT-IN ISRBOX CARDDAV SERVER HELPERS ====================

def carddav_server_list(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM mail_contacts WHERE username=%s ORDER BY id ASC",
            (username,),
        )
        rows = cur.fetchall()
    out = []
    for r in rows:
        uid = r.get("uid") or f"isrbox-{r['id']}@local"
        vcf = contact_to_vcard(r)
        etag = hashlib.sha256(vcf.encode("utf-8")).hexdigest()[:24]
        out.append({"id": int(r["id"]), "uid": uid, "etag": etag, "vcard": vcf})
    return {"items": out}


def carddav_server_put(conn, username, uid_slug, vcard_text):
    parsed = parse_vcards(vcard_text)
    if not parsed:
        raise RuntimeError("Invalid vCard payload.")
    ct = parsed[0]
    uid = ct.get("uid") or re.sub(r"\.vcf$", "", str(uid_slug or ""), flags=re.I) or f"isrbox-{uuid.uuid4()}@local"
    ct["uid"] = uid
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM mail_contacts WHERE username=%s AND uid=%s LIMIT 1", (username, uid))
        ex = cur.fetchone()
    if ex:
        ct["id"] = ex["id"]
    res = contact_save(conn, username, ct)
    etag = hashlib.sha256(str(vcard_text).encode("utf-8")).hexdigest()[:24]
    return {"ok": True, "id": res["id"], "uid": uid, "etag": etag}


def carddav_server_delete(conn, username, uid_slug):
    uid = re.sub(r"\.vcf$", "", str(uid_slug or ""), flags=re.I)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_contacts WHERE username=%s AND uid=%s", (username, uid))
    return {"ok": True}


def contact_qr_svg(conn, username, contact_id):
    import security_manager as sm
    with conn.cursor() as cur:
        cur.execute(
            "SELECT * FROM mail_contacts WHERE id=%s AND (username=%s OR is_shared=1) LIMIT 1",
            (int(contact_id), username),
        )
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Contact not found.")
    compact = dict(row)
    compact["photo_data"] = ""
    compact["notes"] = ""
    vcf = contact_to_vcard(compact)
    return {"ok": True, "vcard": vcf, "qr_svg": sm.generate_qr_svg(vcf)}

