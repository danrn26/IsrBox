#!/usr/bin/env python3
"""
IsrBox Calendrier Pro & Bidirectional CalDAV / ICS Subscriptions Engine.

Features:
- Rich events (UID, RRULE recurrence, reminders, meeting URL, attendees, status, busy/free, shared)
- Dynamic Birthdays overlay from mail_contacts (zero duplication)
- Integrated To-Do Tasks (due dates, priorities, completion toggle, sharing)
- Full RFC 5545 iCalendar (.ics) generator & parser (VEVENT + RRULE + VALARM + ATTENDEE)
- External CalDAV 2-way Sync Client (Nextcloud, iCloud, Infomaniak, Fastmail, Baikal/Radicale, Synology, Custom)
- Read-only Remote ICS Feed Subscriptions (Holidays, Google Calendar .ics, Sports/School)
- Built-in CalDAV Server backend helpers (RFC 4791)
- Real SMTP Calendar Invitation sender (METHOD:REQUEST .ics attachment)
- Upcoming Reminder feed for desktop background notifications
"""
import base64
import hashlib
import json
import re
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from datetime import datetime, timedelta
from email.message import EmailMessage

import mail_helper as mh

VALID_CATEGORIES = ("blue", "green", "amber", "red", "purple")
VALID_STATUSES = ("confirmed", "tentative", "cancelled")
VALID_BUSY = ("busy", "free")
VALID_PRIORITIES = ("low", "normal", "high")


def _clean_str(val, maxlen=255):
    return str(val or "").strip()[:maxlen]


def _parse_attendees(raw):
    if isinstance(raw, list):
        items = raw
    elif isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            items = parsed if isinstance(parsed, list) else []
        except Exception:
            items = []
    else:
        items = []
    out = []
    seen = set()
    for it in items:
        if isinstance(it, str):
            em = it.strip().lower()
            if em and "@" in em and em not in seen:
                seen.add(em)
                out.append({"name": em.split("@")[0], "email": em, "status": "needs-action"})
        elif isinstance(it, dict):
            em = _clean_str(it.get("email"), 255).lower()
            if not em or "@" not in em or em in seen:
                continue
            seen.add(em)
            out.append({
                "name": _clean_str(it.get("name") or em.split("@")[0], 120),
                "email": em,
                "status": _clean_str(it.get("status") or "needs-action", 32).lower(),
            })
    return out[:60]


def _sanitize_url(val):
    u = _clean_str(val, 512)
    if not u:
        return ""
    if re.match(r"^https?://", u, re.I):
        return u
    return ""


def _sanitize_rrule(val):
    r = _clean_str(val, 255).upper()
    if not r:
        return ""
    if r.startswith("RRULE:"):
        r = r[6:]
    if not re.match(r"^FREQ=(DAILY|WEEKLY|MONTHLY|YEARLY)(;[A-Z0-9=,_-]+)*$", r):
        return ""
    return r


def _hydrate_event(r):
    row = dict(r)
    row["id"] = int(row["id"])
    row["all_day"] = bool(row.get("all_day"))
    row["is_shared"] = bool(row.get("is_shared"))
    row["reminder_min"] = int(row.get("reminder_min") or 0)
    row["caldav_account_id"] = int(row.get("caldav_account_id") or 0)
    row["attendees"] = _parse_attendees(row.get("attendees_json"))
    for k in ("created_at", "updated_at"):
        if hasattr(row.get(k), "strftime"):
            row[k] = row[k].strftime("%Y-%m-%d %H:%M:%S")
    return row


def _hydrate_task(r):
    row = dict(r)
    row["id"] = int(row["id"])
    row["completed"] = bool(row.get("completed"))
    row["is_shared"] = bool(row.get("is_shared"))
    for k in ("created_at", "updated_at"):
        if hasattr(row.get(k), "strftime"):
            row[k] = row[k].strftime("%Y-%m-%d %H:%M:%S")
    return row


def _event_etag(ev):
    sig = "|".join([
        str(ev.get("uid", "")),
        str(ev.get("title", "")),
        str(ev.get("start_dt", "")),
        str(ev.get("end_dt", "")),
        str(ev.get("rrule", "")),
        str(ev.get("location", "")),
        str(ev.get("description", "")),
        str(ev.get("updated_at", "")),
    ])
    return hashlib.md5(sig.encode("utf-8")).hexdigest()


# ==================== EVENTS & TASKS CRUD ====================

def events_list(conn, username, start_from="", end_to=""):
    sf = _clean_str(start_from, 32)
    et = _clean_str(end_to, 32)
    cols = (
        "id, username, uid, title, start_dt, end_dt, all_day, location, category, rrule, "
        "reminder_min, meeting_url, attendees_json, status, busy, is_shared, "
        "caldav_account_id, caldav_href, caldav_etag, description, created_at, updated_at"
    )
    with conn.cursor() as cur:
        q = f"SELECT {cols} FROM mail_events WHERE username=%s"
        params = [username]
        if sf:
            q += " AND (end_dt >= %s OR rrule <> '')"
            params.append(sf)
        if et:
            q += " AND start_dt <= %s"
            params.append(et)
        q += " ORDER BY start_dt ASC, id ASC"
        cur.execute(q, params)
        mine = [_hydrate_event(r) for r in cur.fetchall()]

        # Shared events from other IsrBox users
        cur.execute(
            f"SELECT {cols} FROM mail_events WHERE is_shared=1 AND username<>%s ORDER BY start_dt ASC, id ASC",
            (username,),
        )
        shared = []
        for r in cur.fetchall():
            ev = _hydrate_event(r)
            ev["readonly_shared"] = True
            shared.append(ev)

        # Dynamic birthdays from mail_contacts (zero duplication)
        birthdays = []
        try:
            cur.execute(
                "SELECT id, name, birthday, email FROM mail_contacts WHERE username=%s AND birthday <> ''",
                (username,),
            )
            for b in cur.fetchall():
                m = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", str(b.get("birthday") or "").strip())
                if m:
                    birthdays.append({
                        "contact_id": int(b["id"]),
                        "name": b["name"],
                        "birthday": b["birthday"],
                        "month": int(m.group(2)),
                        "day": int(m.group(3)),
                        "birth_year": int(m.group(1)),
                        "email": b.get("email") or "",
                    })
        except Exception:
            birthdays = []

        # Integrated tasks
        tasks = []
        try:
            cur.execute(
                "SELECT id, username, title, due_date, priority, category, completed, notes, is_shared, created_at, updated_at "
                "FROM mail_tasks WHERE username=%s ORDER BY completed ASC, (due_date = '') ASC, due_date ASC, id DESC",
                (username,),
            )
            tasks = [_hydrate_task(r) for r in cur.fetchall()]
        except Exception:
            tasks = []

        # CalDAV & ICS accounts summary (for color/badges)
        caldav_accounts = []
        try:
            cur.execute(
                "SELECT id, label, color, kind, server_url, calendar_url, login_user, sync_mode, "
                "allow_self_signed, last_sync_at, last_status, last_error "
                "FROM mail_caldav_accounts WHERE username=%s ORDER BY id ASC",
                (username,),
            )
            for a in cur.fetchall():
                row = dict(a)
                row["id"] = int(row["id"])
                row["allow_self_signed"] = bool(row.get("allow_self_signed"))
                if hasattr(row.get("last_sync_at"), "strftime"):
                    row["last_sync_at"] = row["last_sync_at"].strftime("%Y-%m-%d %H:%M")
                caldav_accounts.append(row)
        except Exception:
            caldav_accounts = []

    return {
        "events": mine,
        "shared_events": shared,
        "birthdays": birthdays,
        "tasks": tasks,
        "caldav_accounts": caldav_accounts,
    }


def event_save(conn, username, payload_json):
    d = json.loads(payload_json or "{}") if isinstance(payload_json, str) else dict(payload_json or {})
    eid = d.get("id")
    title = _clean_str(d.get("title"), 200)
    start_dt = _clean_str(d.get("start_dt"), 32)
    end_dt = _clean_str(d.get("end_dt") or start_dt, 32)
    if not title or not start_dt:
        raise RuntimeError("Event title and start date are required.")
    all_day = 1 if d.get("all_day") else 0
    location = _clean_str(d.get("location"), 255)
    cat = _clean_str(d.get("category") or "blue", 32).lower()
    if cat not in VALID_CATEGORIES:
        cat = "blue"
    rrule = _sanitize_rrule(d.get("rrule"))
    try:
        reminder_min = max(0, min(40320, int(d.get("reminder_min") or 0)))
    except Exception:
        reminder_min = 0
    meeting_url = _sanitize_url(d.get("meeting_url"))
    attendees = _parse_attendees(d.get("attendees") or d.get("attendees_json"))
    attendees_json = json.dumps(attendees, ensure_ascii=False)
    status = _clean_str(d.get("status") or "confirmed", 24).lower()
    if status not in VALID_STATUSES:
        status = "confirmed"
    busy = _clean_str(d.get("busy") or "busy", 16).lower()
    if busy not in VALID_BUSY:
        busy = "busy"
    is_shared = 1 if d.get("is_shared") else 0
    desc = str(d.get("description") or "").strip()[:16000]
    uid_val = _clean_str(d.get("uid"), 128) or f"isrbox-ev-{uuid.uuid4()}@local"
    cdav_acc_id = int(d.get("caldav_account_id") or 0)
    cdav_href = _clean_str(d.get("caldav_href"), 512)
    cdav_etag = _clean_str(d.get("caldav_etag"), 128)

    with conn.cursor() as cur:
        if eid:
            cur.execute(
                "SELECT uid, caldav_account_id, caldav_href, caldav_etag FROM mail_events WHERE id=%s AND username=%s",
                (int(eid), username),
            )
            ex = cur.fetchone()
            if not ex:
                raise RuntimeError("Event not found.")
            uid_val = ex["uid"] or uid_val
            if "caldav_account_id" not in d:
                cdav_acc_id = int(ex.get("caldav_account_id") or 0)
            if "caldav_href" not in d:
                cdav_href = ex.get("caldav_href") or ""
            if "caldav_etag" not in d:
                cdav_etag = ex.get("caldav_etag") or ""
            cur.execute(
                "UPDATE mail_events SET uid=%s, title=%s, start_dt=%s, end_dt=%s, all_day=%s, location=%s, "
                "category=%s, rrule=%s, reminder_min=%s, meeting_url=%s, attendees_json=%s, status=%s, "
                "busy=%s, is_shared=%s, caldav_account_id=%s, caldav_href=%s, caldav_etag=%s, description=%s "
                "WHERE id=%s AND username=%s",
                (uid_val, title, start_dt, end_dt, all_day, location, cat, rrule, reminder_min, meeting_url,
                 attendees_json, status, busy, is_shared, cdav_acc_id, cdav_href, cdav_etag, desc, int(eid), username),
            )
            new_id = int(eid)
        else:
            cur.execute(
                "INSERT INTO mail_events (username, uid, title, start_dt, end_dt, all_day, location, category, "
                "rrule, reminder_min, meeting_url, attendees_json, status, busy, is_shared, "
                "caldav_account_id, caldav_href, caldav_etag, description) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                (username, uid_val, title, start_dt, end_dt, all_day, location, cat, rrule, reminder_min,
                 meeting_url, attendees_json, status, busy, is_shared, cdav_acc_id, cdav_href, cdav_etag, desc),
            )
            new_id = cur.lastrowid
    return {"id": new_id, "uid": uid_val}


def event_move(conn, username, event_id, new_start_dt, new_end_dt=""):
    eid = int(event_id)
    ns = _clean_str(new_start_dt, 32)
    ne = _clean_str(new_end_dt, 32)
    if not ns:
        raise RuntimeError("New start date required.")
    with conn.cursor() as cur:
        cur.execute(
            "SELECT start_dt, end_dt, all_day FROM mail_events WHERE id=%s AND username=%s",
            (eid, username),
        )
        ex = cur.fetchone()
        if not ex:
            raise RuntimeError("Event not found.")
        if not ne:
            # Preserve duration automatically
            try:
                if ex.get("all_day"):
                    d1 = datetime.strptime(str(ex["start_dt"])[:10], "%Y-%m-%d")
                    d2 = datetime.strptime(str(ex["end_dt"] or ex["start_dt"])[:10], "%Y-%m-%d")
                    delta = max(timedelta(0), d2 - d1)
                    nd1 = datetime.strptime(ns[:10], "%Y-%m-%d")
                    ns = nd1.strftime("%Y-%m-%d")
                    ne = (nd1 + delta).strftime("%Y-%m-%d")
                else:
                    s_old = str(ex["start_dt"]).replace(" ", "T")[:16]
                    e_old = str(ex["end_dt"] or ex["start_dt"]).replace(" ", "T")[:16]
                    t1 = datetime.strptime(s_old if "T" in s_old else s_old[:10] + "T09:00", "%Y-%m-%dT%H:%M")
                    t2 = datetime.strptime(e_old if "T" in e_old else e_old[:10] + "T10:00", "%Y-%m-%dT%H:%M")
                    dur = max(timedelta(minutes=15), t2 - t1)
                    ns_norm = ns.replace(" ", "T")[:16]
                    if "T" not in ns_norm:
                        ns_norm = ns_norm[:10] + t1.strftime("T%H:%M")
                    nt1 = datetime.strptime(ns_norm, "%Y-%m-%dT%H:%M")
                    ns = nt1.strftime("%Y-%m-%dT%H:%M")
                    ne = (nt1 + dur).strftime("%Y-%m-%dT%H:%M")
            except Exception:
                ne = ns
        cur.execute(
            "UPDATE mail_events SET start_dt=%s, end_dt=%s WHERE id=%s AND username=%s",
            (ns, ne, eid, username),
        )
    return {"ok": True, "id": eid, "start_dt": ns, "end_dt": ne}


def event_delete(conn, username, event_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_events WHERE id=%s AND username=%s", (int(event_id), username))
    return {"ok": True}


# ==================== TASKS (TO-DO) ====================

def tasks_list(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, username, title, due_date, priority, category, completed, notes, is_shared, created_at, updated_at "
            "FROM mail_tasks WHERE username=%s ORDER BY completed ASC, (due_date = '') ASC, due_date ASC, id DESC",
            (username,),
        )
        return {"tasks": [_hydrate_task(r) for r in cur.fetchall()]}


def task_save(conn, username, payload_json):
    d = json.loads(payload_json or "{}") if isinstance(payload_json, str) else dict(payload_json or {})
    tid = d.get("id")
    title = _clean_str(d.get("title"), 220)
    if not title:
        raise RuntimeError("Task title is required.")
    due_date = _clean_str(d.get("due_date"), 16)
    prio = _clean_str(d.get("priority") or "normal", 16).lower()
    if prio not in VALID_PRIORITIES:
        prio = "normal"
    cat = _clean_str(d.get("category") or "blue", 32).lower()
    if cat not in VALID_CATEGORIES:
        cat = "blue"
    completed = 1 if d.get("completed") else 0
    is_shared = 1 if d.get("is_shared") else 0
    notes = str(d.get("notes") or "").strip()[:8000]
    with conn.cursor() as cur:
        if tid:
            cur.execute(
                "UPDATE mail_tasks SET title=%s, due_date=%s, priority=%s, category=%s, completed=%s, notes=%s, is_shared=%s "
                "WHERE id=%s AND username=%s",
                (title, due_date, prio, cat, completed, notes, is_shared, int(tid), username),
            )
            return {"id": int(tid)}
        cur.execute(
            "INSERT INTO mail_tasks (username, title, due_date, priority, category, completed, notes, is_shared) "
            "VALUES (%s,%s,%s,%s,%s,%s,%s,%s)",
            (username, title, due_date, prio, cat, completed, notes, is_shared),
        )
        return {"id": cur.lastrowid}


def task_toggle(conn, username, task_id):
    with conn.cursor() as cur:
        cur.execute(
            "UPDATE mail_tasks SET completed = IF(completed=1, 0, 1) WHERE id=%s AND username=%s",
            (int(task_id), username),
        )
    return {"ok": True}


def task_delete(conn, username, task_id):
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_tasks WHERE id=%s AND username=%s", (int(task_id), username))
    return {"ok": True}


# ==================== RFC 5545 iCALENDAR (.ICS) ====================

def _ics_escape(s):
    return (
        str(s or "")
        .replace("\\", "\\\\")
        .replace("\r\n", "\\n")
        .replace("\n", "\\n")
        .replace(";", "\\;")
        .replace(",", "\\,")
    )


def _ics_unescape(s):
    return (
        str(s or "")
        .replace("\\n", "\n")
        .replace("\\N", "\n")
        .replace("\\,", ",")
        .replace("\\;", ";")
        .replace("\\\\", "\\")
    )


def _fmt_ics_dt(dt_str, all_day=False):
    s = str(dt_str or "").strip()
    if all_day:
        return re.sub(r"[^0-9]", "", s[:10])[:8]
    digits = re.sub(r"[^0-9]", "", s)
    if len(digits) >= 12:
        return f"{digits[:8]}T{digits[8:12]}00"
    if len(digits) >= 8:
        return f"{digits[:8]}T090000"
    return datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")


def event_to_ics(ev, method=None, organizer_email=""):
    uid = ev.get("uid") or f"isrbox-ev-{ev.get('id', uuid.uuid4())}@local"
    all_day = bool(ev.get("all_day"))
    st_ics = _fmt_ics_dt(ev.get("start_dt"), all_day)
    en_ics = _fmt_ics_dt(ev.get("end_dt") or ev.get("start_dt"), all_day)
    if all_day and len(en_ics) == 8:
        # RFC 5545 DTEND for VALUE=DATE is exclusive (+1 day)
        try:
            d_end = datetime.strptime(en_ics, "%Y%m%d") + timedelta(days=1)
            en_ics = d_end.strftime("%Y%m%d")
        except Exception:
            pass
    dtstamp = datetime.utcnow().strftime("%Y%m%dT%H%M%SZ")
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//IsrBox//Calendrier Pro//FR",
    ]
    if method:
        lines.append(f"METHOD:{method.upper()}")
    lines.extend([
        "BEGIN:VEVENT",
        f"UID:{uid}",
        f"DTSTAMP:{dtstamp}",
        f"SUMMARY:{_ics_escape(ev.get('title', 'Event'))}",
        f"DTSTART;VALUE=DATE:{st_ics}" if all_day else f"DTSTART:{st_ics}",
        f"DTEND;VALUE=DATE:{en_ics}" if all_day else f"DTEND:{en_ics}",
    ])
    if ev.get("rrule"):
        lines.append(f"RRULE:{ev['rrule']}")
    if ev.get("location"):
        lines.append(f"LOCATION:{_ics_escape(ev['location'])}")
    if ev.get("meeting_url"):
        lines.append(f"URL:{ev['meeting_url']}")
    if ev.get("description"):
        lines.append(f"DESCRIPTION:{_ics_escape(ev['description'])}")
    if ev.get("category"):
        lines.append(f"CATEGORIES:{ev['category'].upper()}")
    st_val = str(ev.get("status") or "confirmed").upper()
    if st_val in ("CONFIRMED", "TENTATIVE", "CANCELLED"):
        lines.append(f"STATUS:{st_val}")
    lines.append("TRANSP:TRANSPARENT" if ev.get("busy") == "free" else "TRANSP:OPAQUE")
    if organizer_email:
        lines.append(f"ORGANIZER:mailto:{organizer_email}")
    for att in _parse_attendees(ev.get("attendees") or ev.get("attendees_json")):
        cn = _ics_escape(att.get("name") or att["email"])
        lines.append(f"ATTENDEE;CN={cn};RSVP=TRUE:mailto:{att['email']}")
    rem = int(ev.get("reminder_min") or 0)
    if rem > 0:
        lines.extend([
            "BEGIN:VALARM",
            "ACTION:DISPLAY",
            f"DESCRIPTION:{_ics_escape(ev.get('title', 'Reminder'))}",
            f"TRIGGER:-PT{rem}M",
            "END:VALARM",
        ])
    lines.extend(["END:VEVENT", "END:VCALENDAR"])
    return "\r\n".join(lines) + "\r\n"


def _parse_ics_dt(raw_val):
    v = str(raw_val or "").strip()
    m_date = re.match(r"^(\d{4})(\d{2})(\d{2})$", v)
    if m_date:
        return f"{m_date.group(1)}-{m_date.group(2)}-{m_date.group(3)}", True
    m_dt = re.match(r"^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})", v)
    if m_dt:
        return f"{m_dt.group(1)}-{m_dt.group(2)}-{m_dt.group(3)}T{m_dt.group(4)}:{m_dt.group(5)}", False
    return "", False


def _parse_trigger_minutes(val):
    v = str(val or "").strip().upper()
    m = re.search(r"-P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?", v)
    if not m:
        return 0
    days = int(m.group(1) or 0)
    hrs = int(m.group(2) or 0)
    mins = int(m.group(3) or 0)
    return days * 1440 + hrs * 60 + mins


def parse_ics_events(ics_text):
    unfolded = re.sub(r"\r\n|\r", "\n", str(ics_text or ""))
    unfolded = re.sub(r"\n[ \t]", "", unfolded)
    out = []
    for blk in re.split(r"BEGIN:VEVENT", unfolded, flags=re.I)[1:]:
        body = re.split(r"END:VEVENT", blk, flags=re.I)[0]
        # Extract VALARM triggers first, then remove VALARM blocks so DESCRIPTION inside VALARM doesn't overwrite VEVENT DESCRIPTION
        rem_min = 0
        for ablk in re.findall(r"BEGIN:VALARM(.*?)END:VALARM", body, flags=re.I | re.S):
            tm = re.search(r"^TRIGGER(?:;[^:]*)?:(.*)$", ablk, flags=re.I | re.M)
            if tm:
                rem_min = max(rem_min, _parse_trigger_minutes(tm.group(1)))
        body_no_alarm = re.sub(r"BEGIN:VALARM.*?END:VALARM", "", body, flags=re.I | re.S)

        ev = {
            "uid": "",
            "title": "",
            "start_dt": "",
            "end_dt": "",
            "all_day": False,
            "location": "",
            "category": "blue",
            "rrule": "",
            "reminder_min": rem_min,
            "meeting_url": "",
            "attendees": [],
            "status": "confirmed",
            "busy": "busy",
            "description": "",
        }
        for line in body_no_alarm.split("\n"):
            if ":" not in line:
                continue
            lhs, val = line.split(":", 1)
            val = val.strip()
            parts = lhs.split(";")
            prop = parts[0].split(".")[-1].upper().strip()
            params = ";".join(parts[1:])
            if prop == "UID":
                ev["uid"] = val[:128]
            elif prop == "SUMMARY":
                ev["title"] = _ics_unescape(val)[:200]
            elif prop == "DTSTART":
                dt, ad = _parse_ics_dt(val)
                if dt:
                    ev["start_dt"] = dt
                    ev["all_day"] = ad or ("VALUE=DATE" in params.upper() and "DATE-TIME" not in params.upper())
            elif prop == "DTEND":
                dt, ad = _parse_ics_dt(val)
                if dt:
                    ev["end_dt"] = dt
            elif prop == "RRULE":
                ev["rrule"] = _sanitize_rrule(val)
            elif prop == "LOCATION":
                ev["location"] = _ics_unescape(val)[:255]
            elif prop == "URL":
                ev["meeting_url"] = _sanitize_url(val)
            elif prop == "DESCRIPTION":
                ev["description"] = _ics_unescape(val)[:16000]
            elif prop == "STATUS":
                st = val.lower()
                if st in VALID_STATUSES:
                    ev["status"] = st
            elif prop == "TRANSP":
                ev["busy"] = "free" if val.upper() == "TRANSPARENT" else "busy"
            elif prop == "CATEGORIES":
                c0 = val.split(",")[0].strip().lower()
                if c0 in VALID_CATEGORIES:
                    ev["category"] = c0
            elif prop == "ATTENDEE":
                em = re.sub(r"^mailto:", "", val, flags=re.I).strip().lower()
                if "@" in em:
                    m_cn = re.search(r'CN="?([^";]+)"?', params, re.I)
                    cn = _ics_unescape(m_cn.group(1)) if m_cn else em.split("@")[0]
                    ev["attendees"].append({"name": cn[:120], "email": em[:255], "status": "needs-action"})

        if ev["all_day"] and ev["end_dt"] and ev["end_dt"] > ev["start_dt"]:
            # Adjust exclusive RFC 5545 all-day DTEND back by 1 day for inclusive UI storage
            try:
                d_en = datetime.strptime(ev["end_dt"][:10], "%Y-%m-%d") - timedelta(days=1)
                if d_en.strftime("%Y-%m-%d") >= ev["start_dt"][:10]:
                    ev["end_dt"] = d_en.strftime("%Y-%m-%d")
            except Exception:
                pass
        if not ev["end_dt"]:
            ev["end_dt"] = ev["start_dt"]
        if ev["title"] and ev["start_dt"]:
            out.append(ev)
    return out


# ==================== CALDAV CLIENT & ICS SUBSCRIPTIONS ====================

def _validate_caldav_url(url_str):
    u = str(url_str or "").strip()
    p = urllib.parse.urlparse(u)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise ValueError("URL invalide (http:// ou https:// requis).")
    mh._validate_host(p.hostname, resolve=True)
    return u


def _dav_request(url, method="GET", username="", password="", body=None, headers=None, allow_self_signed=False, timeout=22):
    _validate_caldav_url(url)
    hdrs = {"User-Agent": "IsrBox-CalDAV/1.0"}
    if headers:
        hdrs.update(headers)
    if username or password:
        tok = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
        hdrs["Authorization"] = f"Basic {tok}"
    data = body.encode("utf-8") if isinstance(body, str) else body
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    ctx = mh._make_ssl_ctx(allow_self_signed=allow_self_signed)
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=timeout) as resp:
            return resp.status, dict(resp.headers.items()), resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as e:
        raw = ""
        try:
            raw = e.read().decode("utf-8", errors="replace")[:400]
        except Exception:
            pass
        return e.code, dict(e.headers.items()) if e.headers else {}, raw
    except urllib.error.URLError as e:
        raise RuntimeError(f"CalDAV connection error: {mh._format_safe_mail_error(e.reason)}")


def _extract_xml_hrefs(xml_text, tag_local):
    out = []
    try:
        root = ET.fromstring(xml_text)
    except Exception:
        return out
    for el in root.iter():
        if el.tag.split("}")[-1].lower() == tag_local.lower():
            for child in el.iter():
                if child.tag.split("}")[-1].lower() == "href" and child.text:
                    out.append(child.text.strip())
    return out


def _discover_caldav_calendar(server_url, login_user, password, allow_self_signed=False):
    base = _validate_caldav_url(server_url)
    propfind_principal = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<d:propfind xmlns:d="DAV:"><d:prop><d:current-user-principal/></d:prop></d:propfind>'
    )
    st, _, txt = _dav_request(
        base, "PROPFIND", login_user, password, propfind_principal,
        headers={"Depth": "0", "Content-Type": "application/xml; charset=utf-8"},
        allow_self_signed=allow_self_signed,
    )
    if st == 401:
        raise RuntimeError("Authentification CalDAV refusée (identifiant ou mot de passe d'application incorrect).")
    if st not in (200, 207):
        # Try .well-known/caldav fallback
        p = urllib.parse.urlparse(base)
        wk = f"{p.scheme}://{p.netloc}/.well-known/caldav"
        st2, _, txt2 = _dav_request(
            wk, "PROPFIND", login_user, password, propfind_principal,
            headers={"Depth": "0", "Content-Type": "application/xml; charset=utf-8"},
            allow_self_signed=allow_self_signed,
        )
        if st2 in (200, 207):
            base, st, txt = wk, st2, txt2
        elif st2 == 401:
            raise RuntimeError("Authentification CalDAV refusée.")
        else:
            raise RuntimeError(f"Serveur CalDAV injoignable (HTTP {st}).")

    principals = _extract_xml_hrefs(txt, "current-user-principal")
    principal_url = urllib.parse.urljoin(base, principals[0]) if principals else base

    propfind_home = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'
        '<d:prop><c:calendar-home-set/></d:prop></d:propfind>'
    )
    st_h, _, txt_h = _dav_request(
        principal_url, "PROPFIND", login_user, password, propfind_home,
        headers={"Depth": "0", "Content-Type": "application/xml; charset=utf-8"},
        allow_self_signed=allow_self_signed,
    )
    homes = _extract_xml_hrefs(txt_h, "calendar-home-set") if st_h in (200, 207) else []
    home_url = urllib.parse.urljoin(principal_url, homes[0]) if homes else principal_url

    propfind_cals = (
        '<?xml version="1.0" encoding="utf-8"?>'
        '<d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'
        '<d:prop><d:resourcetype/><d:displayname/></d:prop></d:propfind>'
    )
    st_c, _, txt_c = _dav_request(
        home_url, "PROPFIND", login_user, password, propfind_cals,
        headers={"Depth": "1", "Content-Type": "application/xml; charset=utf-8"},
        allow_self_signed=allow_self_signed,
    )
    calendars = []
    if st_c in (200, 207):
        try:
            root = ET.fromstring(txt_c)
            for resp in root.iter():
                if resp.tag.split("}")[-1].lower() != "response":
                    continue
                href = ""
                dname = ""
                is_cal = False
                for el in resp.iter():
                    ln = el.tag.split("}")[-1].lower()
                    if ln == "href" and not href and el.text:
                        href = el.text.strip()
                    elif ln == "displayname" and el.text:
                        dname = el.text.strip()
                    elif ln == "calendar":
                        is_cal = True
                if is_cal and href:
                    full_u = urllib.parse.urljoin(home_url, href)
                    if not full_u.endswith("/"):
                        full_u += "/"
                    calendars.append({"url": full_u, "name": dname or "Calendrier"})
        except Exception:
            pass
    if not calendars:
        # User may have passed a direct calendar URL
        direct = base if base.endswith("/") else (base + "/")
        calendars.append({"url": direct, "name": "Calendrier"})
    return calendars


def caldav_list_accounts(conn, username):
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, label, color, kind, server_url, calendar_url, login_user, sync_mode, "
            "allow_self_signed, last_sync_at, last_status, last_error, created_at "
            "FROM mail_caldav_accounts WHERE username=%s ORDER BY id ASC",
            (username,),
        )
        out = []
        for r in cur.fetchall():
            row = dict(r)
            row["id"] = int(row["id"])
            row["allow_self_signed"] = bool(row.get("allow_self_signed"))
            for k in ("last_sync_at", "created_at"):
                if hasattr(row.get(k), "strftime"):
                    row[k] = row[k].strftime("%Y-%m-%d %H:%M")
            out.append(row)
    return {"accounts": out}


def caldav_save_account(conn, username, payload_json):
    d = json.loads(payload_json or "{}") if isinstance(payload_json, str) else dict(payload_json or {})
    acc_id = d.get("id")
    label = _clean_str(d.get("label"), 120)
    kind = _clean_str(d.get("kind") or "caldav", 16).lower()
    if kind not in ("caldav", "ics"):
        kind = "caldav"
    server_url = _validate_caldav_url(d.get("server_url"))
    calendar_url = _clean_str(d.get("calendar_url"), 512)
    if calendar_url:
        calendar_url = _validate_caldav_url(calendar_url)
    login_user = _clean_str(d.get("login_user"), 255)
    raw_pass = str(d.get("password") or "")
    color = mh._sanitize_hex_color(d.get("color"), "#38bdf8")
    sync_mode = _clean_str(d.get("sync_mode") or ("pull" if kind == "ics" else "both"), 16).lower()
    if sync_mode not in ("both", "pull", "push"):
        sync_mode = "pull" if kind == "ics" else "both"
    allow_ss = 1 if d.get("allow_self_signed") else 0
    if not label:
        label = urllib.parse.urlparse(server_url).hostname or "Calendrier"

    with conn.cursor() as cur:
        if acc_id:
            cur.execute("SELECT password_enc FROM mail_caldav_accounts WHERE id=%s AND username=%s", (int(acc_id), username))
            ex = cur.fetchone()
            if not ex:
                raise RuntimeError("CalDAV/ICS account not found.")
            enc_pass = mh.encrypt_secret(raw_pass) if raw_pass else ex["password_enc"]
            cur.execute(
                "UPDATE mail_caldav_accounts SET label=%s, color=%s, kind=%s, server_url=%s, calendar_url=%s, "
                "login_user=%s, password_enc=%s, sync_mode=%s, allow_self_signed=%s WHERE id=%s AND username=%s",
                (label, color, kind, server_url, calendar_url, login_user, enc_pass, sync_mode, allow_ss, int(acc_id), username),
            )
            return {"id": int(acc_id)}
        enc_pass = mh.encrypt_secret(raw_pass) if raw_pass else ""
        cur.execute(
            "INSERT INTO mail_caldav_accounts (username, label, color, kind, server_url, calendar_url, "
            "login_user, password_enc, sync_mode, allow_self_signed) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)",
            (username, label, color, kind, server_url, calendar_url, login_user, enc_pass, sync_mode, allow_ss),
        )
        return {"id": cur.lastrowid}


def caldav_delete_account(conn, username, account_id, delete_events=False):
    aid = int(account_id)
    with conn.cursor() as cur:
        if delete_events:
            cur.execute("DELETE FROM mail_events WHERE username=%s AND caldav_account_id=%s", (username, aid))
        else:
            cur.execute(
                "UPDATE mail_events SET caldav_account_id=0, caldav_href='', caldav_etag='' "
                "WHERE username=%s AND caldav_account_id=%s",
                (username, aid),
            )
        cur.execute("DELETE FROM mail_caldav_accounts WHERE id=%s AND username=%s", (aid, username))
    return {"ok": True}


def caldav_test_connection(conn, username, payload_json):
    d = json.loads(payload_json or "{}") if isinstance(payload_json, str) else dict(payload_json or {})
    kind = _clean_str(d.get("kind") or "caldav", 16).lower()
    url = _validate_caldav_url(d.get("server_url"))
    login_user = _clean_str(d.get("login_user"), 255)
    raw_pass = str(d.get("password") or "")
    allow_ss = bool(d.get("allow_self_signed"))
    if not raw_pass and d.get("id"):
        with conn.cursor() as cur:
            cur.execute("SELECT password_enc FROM mail_caldav_accounts WHERE id=%s AND username=%s", (int(d["id"]), username))
            r = cur.fetchone()
            if r and r.get("password_enc"):
                raw_pass = mh.decrypt_secret(r["password_enc"])

    if kind == "ics":
        st, _, txt = _dav_request(url, "GET", login_user, raw_pass, allow_self_signed=allow_ss)
        if st != 200 or "BEGIN:VCALENDAR" not in txt.upper():
            raise RuntimeError(f"Flux ICS invalide ou inaccessible (HTTP {st}).")
        evs = parse_ics_events(txt)
        return {"ok": True, "kind": "ics", "events_found": len(evs)}

    cals = _discover_caldav_calendar(url, login_user, raw_pass, allow_self_signed=allow_ss)
    return {"ok": True, "kind": "caldav", "calendars": cals}


def _color_to_category(hex_color):
    h = str(hex_color or "").lower()
    if h.startswith("#22") or h.startswith("#10") or h.startswith("#16"):
        return "green"
    if h.startswith("#f5") or h.startswith("#fb") or h.startswith("#ea"):
        return "amber"
    if h.startswith("#ef") or h.startswith("#dc") or h.startswith("#f4"):
        return "red"
    if h.startswith("#a8") or h.startswith("#8b") or h.startswith("#93"):
        return "purple"
    return "blue"


def caldav_sync_account(conn, username, account_id):
    aid = int(account_id)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_caldav_accounts WHERE id=%s AND username=%s", (aid, username))
        acc = cur.fetchone()
    if not acc:
        raise RuntimeError("CalDAV/ICS account not found.")

    password = mh.decrypt_secret(acc["password_enc"]) if acc.get("password_enc") else ""
    allow_ss = bool(acc.get("allow_self_signed"))
    kind = acc.get("kind") or "caldav"
    sync_mode = acc.get("sync_mode") or "both"
    def_cat = _color_to_category(acc.get("color"))
    pulled = 0
    pushed = 0

    try:
        if kind == "ics":
            st, _, txt = _dav_request(acc["server_url"], "GET", acc.get("login_user", ""), password, allow_self_signed=allow_ss)
            if st != 200 or "BEGIN:VCALENDAR" not in txt.upper():
                raise RuntimeError(f"Flux ICS inaccessible (HTTP {st}).")
            evs = parse_ics_events(txt)[:600]
            with conn.cursor() as cur:
                cur.execute("SELECT id, uid FROM mail_events WHERE username=%s AND caldav_account_id=%s", (username, aid))
                existing_by_uid = {r["uid"]: int(r["id"]) for r in cur.fetchall() if r.get("uid")}
            for ev in evs:
                uid = ev.get("uid") or f"ics-{aid}-{hashlib.md5((ev['title'] + ev['start_dt']).encode()).hexdigest()[:12]}@local"
                ev["uid"] = uid
                ev["category"] = ev.get("category") if ev.get("category") in VALID_CATEGORIES and ev.get("category") != "blue" else def_cat
                ev["caldav_account_id"] = aid
                if uid in existing_by_uid:
                    ev["id"] = existing_by_uid[uid]
                event_save(conn, username, ev)
                pulled += 1
        else:
            cal_url = acc.get("calendar_url") or ""
            if not cal_url:
                cals = _discover_caldav_calendar(acc["server_url"], acc["login_user"], password, allow_self_signed=allow_ss)
                cal_url = cals[0]["url"]
                with conn.cursor() as cur:
                    cur.execute("UPDATE mail_caldav_accounts SET calendar_url=%s WHERE id=%s", (cal_url, aid))

            # 1. PULL from external CalDAV server
            if sync_mode in ("both", "pull"):
                report_body = (
                    '<?xml version="1.0" encoding="utf-8"?>'
                    '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">'
                    '<d:prop><d:getetag/><c:calendar-data/></d:prop>'
                    '<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>'
                    '</c:calendar-query>'
                )
                st_r, _, txt_r = _dav_request(
                    cal_url, "REPORT", acc["login_user"], password, report_body,
                    headers={"Depth": "1", "Content-Type": "application/xml; charset=utf-8"},
                    allow_self_signed=allow_ss,
                )
                if st_r not in (200, 207):
                    # Fallback PROPFIND + GET
                    pf_body = (
                        '<?xml version="1.0" encoding="utf-8"?>'
                        '<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/></d:prop></d:propfind>'
                    )
                    st_r, _, txt_r = _dav_request(
                        cal_url, "PROPFIND", acc["login_user"], password, pf_body,
                        headers={"Depth": "1", "Content-Type": "application/xml; charset=utf-8"},
                        allow_self_signed=allow_ss,
                    )
                if st_r not in (200, 207):
                    raise RuntimeError(f"CalDAV pull failed (HTTP {st_r}).")

                with conn.cursor() as cur:
                    cur.execute("SELECT id, uid, caldav_href, caldav_etag FROM mail_events WHERE username=%s", (username,))
                    by_uid = {}
                    by_href = {}
                    for r in cur.fetchall():
                        if r.get("uid"):
                            by_uid[r["uid"]] = r
                        if r.get("caldav_href"):
                            by_href[r["caldav_href"]] = r

                root = ET.fromstring(txt_r)
                for resp in root.iter():
                    if resp.tag.split("}")[-1].lower() != "response":
                        continue
                    href = ""
                    etag = ""
                    caldata = ""
                    for el in resp.iter():
                        ln = el.tag.split("}")[-1].lower()
                        if ln == "href" and not href and el.text:
                            href = el.text.strip()
                        elif ln == "getetag" and el.text:
                            etag = el.text.strip().strip('"')
                        elif ln == "calendar-data" and el.text:
                            caldata = el.text
                    if not href or href.rstrip("/") == urllib.parse.urlparse(cal_url).path.rstrip("/"):
                        continue
                    full_href = urllib.parse.urljoin(cal_url, href)
                    if not caldata and full_href.lower().endswith(".ics"):
                        ex_h = by_href.get(full_href)
                        if ex_h and etag and ex_h.get("caldav_etag") == etag:
                            continue
                        stg, _, caldata = _dav_request(full_href, "GET", acc["login_user"], password, allow_self_signed=allow_ss)
                        if stg != 200:
                            continue
                    if not caldata:
                        continue
                    for ev in parse_ics_events(caldata):
                        uid = ev.get("uid") or f"cdav-{hashlib.md5(full_href.encode()).hexdigest()[:14]}@local"
                        ex = by_uid.get(uid) or by_href.get(full_href)
                        ev["uid"] = uid
                        ev["caldav_account_id"] = aid
                        ev["caldav_href"] = full_href
                        ev["caldav_etag"] = etag
                        if ex:
                            ev["id"] = ex["id"]
                        elif ev.get("category") == "blue":
                            ev["category"] = def_cat
                        event_save(conn, username, ev)
                        pulled += 1

            # 2. PUSH local events to external CalDAV server
            if sync_mode in ("both", "push"):
                with conn.cursor() as cur:
                    if sync_mode == "push":
                        cur.execute(
                            "SELECT * FROM mail_events WHERE username=%s AND (caldav_account_id=%s OR caldav_account_id=0) LIMIT 200",
                            (username, aid),
                        )
                    else:
                        cur.execute(
                            "SELECT * FROM mail_events WHERE username=%s AND caldav_account_id=%s LIMIT 200",
                            (username, aid),
                        )
                    to_push = [_hydrate_event(r) for r in cur.fetchall()]
                for ev in to_push:
                    uid = ev.get("uid") or f"isrbox-ev-{ev['id']}@local"
                    target_href = ev.get("caldav_href") or urllib.parse.urljoin(cal_url, f"{urllib.parse.quote(uid, safe='@._-')}.ics")
                    ics_body = event_to_ics(ev)
                    stp, hdrs_p, _ = _dav_request(
                        target_href, "PUT", acc["login_user"], password, ics_body,
                        headers={"Content-Type": "text/calendar; charset=utf-8"},
                        allow_self_signed=allow_ss,
                    )
                    if stp in (200, 201, 204):
                        new_etag = (hdrs_p.get("ETag") or hdrs_p.get("etag") or "").strip('"')
                        with conn.cursor() as cur:
                            cur.execute(
                                "UPDATE mail_events SET caldav_account_id=%s, caldav_href=%s, caldav_etag=%s WHERE id=%s",
                                (aid, target_href, new_etag[:128], ev["id"]),
                            )
                        pushed += 1

        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_caldav_accounts SET last_sync_at=NOW(), last_status='ok', last_error='' WHERE id=%s",
                (aid,),
            )
        return {"ok": True, "pulled": pulled, "pushed": pushed}
    except Exception as e:
        err = mh._format_safe_mail_error(e)[:500]
        with conn.cursor() as cur:
            cur.execute(
                "UPDATE mail_caldav_accounts SET last_sync_at=NOW(), last_status='error', last_error=%s WHERE id=%s",
                (err, aid),
            )
        raise RuntimeError(err)


# ==================== BUILT-IN CALDAV SERVER HELPERS (RFC 4791) ====================

def caldav_server_list(conn, username):
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_events WHERE username=%s ORDER BY id ASC", (username,))
        items = []
        for r in cur.fetchall():
            ev = _hydrate_event(r)
            uid = ev.get("uid") or f"isrbox-ev-{ev['id']}@local"
            ev["uid"] = uid
            items.append({
                "id": ev["id"],
                "uid": uid,
                "etag": _event_etag(ev),
                "ics": event_to_ics(ev),
            })
    return {"items": items}


def caldav_server_put(conn, username, uid_hint, ics_text):
    evs = parse_ics_events(ics_text)
    if not evs:
        raise RuntimeError("Invalid iCalendar data.")
    ev = evs[0]
    uid = _clean_str(ev.get("uid") or uid_hint, 128) or f"isrbox-ev-{uuid.uuid4()}@local"
    uid = re.sub(r"\.ics$", "", uid, flags=re.I)
    ev["uid"] = uid
    with conn.cursor() as cur:
        cur.execute("SELECT id FROM mail_events WHERE username=%s AND uid=%s LIMIT 1", (username, uid))
        ex = cur.fetchone()
    if ex:
        ev["id"] = int(ex["id"])
    res = event_save(conn, username, ev)
    return {"ok": True, "id": res["id"], "uid": uid, "etag": _event_etag(ev)}


def caldav_server_delete(conn, username, uid_slug):
    uid = re.sub(r"\.ics$", "", _clean_str(uid_slug, 128), flags=re.I)
    with conn.cursor() as cur:
        cur.execute("DELETE FROM mail_events WHERE username=%s AND uid=%s", (username, uid))
    return {"ok": True}


# ==================== SMTP INVITATION (.ICS REQUEST) ====================

def event_send_invite(conn, username, account_id, event_id):
    acc = mh._get_account_row(conn, username, account_id, with_password=True)
    with conn.cursor() as cur:
        cur.execute("SELECT * FROM mail_events WHERE id=%s AND username=%s LIMIT 1", (int(event_id), username))
        row = cur.fetchone()
    if not row:
        raise RuntimeError("Event not found.")
    ev = _hydrate_event(row)
    attendees = ev.get("attendees") or []
    rcpts = [a["email"] for a in attendees if a.get("email")]
    if not rcpts:
        raise RuntimeError("Aucun participant avec une adresse email sur cet événement.")

    org_email = acc["email_address"]
    ics_payload = event_to_ics(ev, method="REQUEST", organizer_email=org_email)
    msg = EmailMessage()
    msg["From"] = f"{acc.get('display_name') or username} <{org_email}>"
    msg["To"] = ", ".join(rcpts)
    msg["Subject"] = f"Invitation : {ev['title']}"
    lines = [
        f"Vous êtes invité(e) à l'événement : {ev['title']}",
        f"Début : {ev['start_dt'].replace('T', ' ')}",
        f"Fin : {(ev['end_dt'] or ev['start_dt']).replace('T', ' ')}",
    ]
    if ev.get("location"):
        lines.append(f"Lieu : {ev['location']}")
    if ev.get("meeting_url"):
        lines.append(f"Visioconférence : {ev['meeting_url']}")
    if ev.get("description"):
        lines.append("\n" + ev["description"])
    msg.set_content("\n".join(lines))
    msg.add_attachment(
        ics_payload.encode("utf-8"),
        maintype="text",
        subtype="calendar",
        filename="invite.ics",
        params={"method": "REQUEST", "charset": "UTF-8"},
    )
    S = mh._connect_smtp(acc)
    try:
        S.send_message(msg)
    finally:
        try:
            S.quit()
        except Exception:
            pass
    return {"ok": True, "sent_to": rcpts}


# ==================== BACKGROUND REMINDERS ====================

def calendar_reminders_due(conn, username):
    now = datetime.now()
    horizon = now + timedelta(days=2)
    due = []
    with conn.cursor() as cur:
        cur.execute(
            "SELECT id, title, start_dt, end_dt, all_day, location, meeting_url, reminder_min, category "
            "FROM mail_events WHERE username=%s AND reminder_min > 0 AND status <> 'cancelled'",
            (username,),
        )
        for r in cur.fetchall():
            st_raw = str(r.get("start_dt") or "").strip()
            try:
                if r.get("all_day"):
                    dt = datetime.strptime(st_raw[:10] + "T09:00", "%Y-%m-%dT%H:%M")
                else:
                    s = st_raw.replace(" ", "T")[:16]
                    dt = datetime.strptime(s if "T" in s else s[:10] + "T09:00", "%Y-%m-%dT%H:%M")
            except Exception:
                continue
            rem_min = int(r.get("reminder_min") or 0)
            trigger_at = dt - timedelta(minutes=rem_min)
            if trigger_at <= now <= dt + timedelta(minutes=5) and dt <= horizon:
                mins_left = max(0, int((dt - now).total_seconds() // 60))
                due.append({
                    "id": int(r["id"]),
                    "title": r["title"],
                    "start_dt": st_raw,
                    "location": r.get("location") or "",
                    "meeting_url": r.get("meeting_url") or "",
                    "reminder_min": rem_min,
                    "mins_left": mins_left,
                    "key": f"{r['id']}_{st_raw[:16]}",
                })
    return {"reminders": due}
