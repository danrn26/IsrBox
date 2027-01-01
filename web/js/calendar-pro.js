/* IsrBox Calendrier Pro Suite — 5 Views (Day/Week/Month/Year/Agenda), Mini-Calendar, ISO Weeks, RRULE Recurrence, Drag & Drop, Right-Click Menu, Reminders Watcher, Tasks, Shared Calendars, Birthdays Layer, SMTP Invites, AI Natural Language + Briefing & 2-Way CalDAV / ICS Subscriptions */
(function () {
  const U = () => window.EditorUtils;
  const mT = (en, fr, es) => (window.EditorUtils ? window.EditorUtils.t(en, fr, es) : (fr || en));

  const EVENT_COLORS = {
    blue:   { hex: '#3b82f6', label: () => mT('Work / Default', 'Travail / Défaut', 'Trabajo') },
    green:  { hex: '#22c55e', label: () => mT('Personal', 'Personnel', 'Personal') },
    amber:  { hex: '#f59e0b', label: () => mT('Reminder', 'Rappel', 'Recordatorio') },
    red:    { hex: '#ef4444', label: () => mT('Urgent / Important', 'Urgent / Important', 'Urgente') },
    purple: { hex: '#a855f7', label: () => mT('Family / Event', 'Famille / Événement', 'Familia') }
  };

  const CALDAV_PRESETS = {
    nextcloud:  { label: 'Nextcloud / ownCloud', url: 'https://cloud.example.com/remote.php/dav', hint: mT('Use your Nextcloud URL + /remote.php/dav and an App Password.', 'URL Nextcloud + /remote.php/dav avec un mot de passe d\'application.') },
    icloud:     { label: 'Apple iCloud', url: 'https://caldav.icloud.com', hint: mT('Use your Apple ID email and an Apple App-Specific Password.', 'Utilisez votre identifiant Apple et un mot de passe spécifique d\'application.') },
    infomaniak: { label: 'Infomaniak', url: 'https://sync.infomaniak.com', hint: mT('Use your Infomaniak email and app password.', 'Utilisez votre email Infomaniak et mot de passe d\'application.') },
    fastmail:   { label: 'Fastmail', url: 'https://caldav.fastmail.com', hint: mT('Requires a Fastmail App Password with CalDAV access.', 'Nécessite un mot de passe d\'application Fastmail avec accès CalDAV.') },
    baikal:     { label: 'Baïkal / Radicale', url: 'https://dav.example.com/dav.php', hint: mT('Enter your Baïkal (/dav.php) or Radicale root URL.', 'Saisissez l\'URL racine Baïkal (/dav.php) ou Radicale.') },
    synology:   { label: 'Synology Calendar', url: 'https://nas.example.com:5001/caldav', hint: '' },
    custom:     { label: 'CalDAV Personnalisé', url: 'https://', hint: mT('Auto-discovers calendar via PROPFIND or paste direct calendar URL.', 'Découverte auto via PROPFIND ou collez directement l\'URL du calendrier.') }
  };

  const ICS_FEED_PRESETS = {
    holidays_fr: { label: 'Jours fériés France', color: '#a855f7', url: 'https://etalab.github.io/jours-feries-france-data/ics/jours_feries_metropole.ics' },
    holidays_il: { label: 'Jours fériés Israël (Hebcal)', color: '#3b82f6', url: 'https://www.hebcal.com/hebcal?v=1&cfg=ics&maj=on&min=on&i=on&lg=fr&year=now' },
    google_ics:  { label: 'Google Calendar (.ics)', color: '#22c55e', url: 'https://calendar.google.com/calendar/ical/.../basic.ics' },
    custom_ics:  { label: 'Flux .ics personnalisé', color: '#f59e0b', url: 'https://' }
  };

  const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const DAY_LABELS_FR = { MO: 'Lun', TU: 'Mar', WE: 'Mer', TH: 'Jeu', FR: 'Ven', SA: 'Sam', SU: 'Dim' };

  function pad2(n) { return String(n).padStart(2, '0'); }
  function toIsoDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
  function parseIsoDate(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  }
  function getIsoWeek(date) {
    const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    const dayNum = d.getUTCDay() || 7;
    d.setUTCDate(d.getUTCDate() + 4 - dayNum);
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
  }
  function getLocale() {
    if (typeof getUILocale === 'function') return getUILocale();
    const l = (typeof currentLang !== 'undefined' ? currentLang : 'fr');
    return l === 'en' ? 'en-US' : (l === 'es' ? 'es-ES' : 'fr-FR');
  }
  function showCtxMenu(x, y, items) {
    if (window.IsrMailExtras && typeof window.IsrMailExtras.showMailContextMenu === 'function') {
      window.IsrMailExtras.showMailContextMenu(x, y, items);
    }
  }
  function eventTimeHm(dtStr) {
    const m = String(dtStr || '').match(/[T ](\d{2}:\d{2})/);
    return m ? m[1] : '';
  }
  function eventMinutes(dtStr) {
    const hm = eventTimeHm(dtStr);
    if (!hm) return 9 * 60;
    const [h, m] = hm.split(':').map(Number);
    return h * 60 + m;
  }
  function effWeekStart(prefs) {
    if (window.IsrPrefs && typeof window.IsrPrefs.getWeekStart === 'function') {
      return window.IsrPrefs.getWeekStart();
    }
    const v = prefs ? Number(prefs.weekStart) : 1;
    return [0, 1, 6].includes(v) ? v : 1;
  }
  function fmtCalTime(dtOrHm) {
    const hm = String(dtOrHm || '').match(/[T ](\d{2}:\d{2})/) ? eventTimeHm(dtOrHm) : String(dtOrHm || '');
    if (!hm) return '';
    return (typeof fmtUserTime === 'function') ? fmtUserTime(hm, { forceSeconds: false }) : hm;
  }
  function fmtCalDate(d) {
    return (typeof fmtUserDate === 'function') ? fmtUserDate(d) : toIsoDate(parseIsoDate(d));
  }
  function fmtCalDt(dtStr, allDay) {
    if (!dtStr) return '';
    if (allDay) return fmtCalDate(String(dtStr).slice(0, 10));
    if (typeof fmtUserDateTime === 'function') return fmtUserDateTime(dtStr, { forceSeconds: false });
    return String(dtStr).replace('T', ' ');
  }

  /* ==================== RRULE RECURRENCE EXPANSION ==================== */
  function parseRruleStr(rrule) {
    const out = {};
    String(rrule || '').replace(/^RRULE:/i, '').split(';').forEach(part => {
      const [k, v] = part.split('=');
      if (k && v) out[k.trim().toUpperCase()] = v.trim().toUpperCase();
    });
    return out;
  }

  function expandRecurringEvents(events, rangeStartIso, rangeEndIso) {
    const rStart = parseIsoDate(rangeStartIso);
    const rEnd = parseIsoDate(rangeEndIso);
    const expanded = [];

    (events || []).forEach(ev => {
      const stDateStr = String(ev.start_dt || '').slice(0, 10);
      const enDateStr = String(ev.end_dt || ev.start_dt || '').slice(0, 10);
      if (!stDateStr) return;

      if (!ev.rrule) {
        if (enDateStr >= rangeStartIso && stDateStr <= rangeEndIso) {
          expanded.push(Object.assign({}, ev, { _occDate: stDateStr, _occEndDate: enDateStr }));
        }
        return;
      }

      const rule = parseRruleStr(ev.rrule);
      const freq = rule.FREQ;
      if (!freq) {
        if (enDateStr >= rangeStartIso && stDateStr <= rangeEndIso) {
          expanded.push(Object.assign({}, ev, { _occDate: stDateStr, _occEndDate: enDateStr }));
        }
        return;
      }
      const interval = Math.max(1, parseInt(rule.INTERVAL || '1', 10) || 1);
      const maxCount = rule.COUNT ? Math.min(400, parseInt(rule.COUNT, 10) || 400) : 400;
      let untilDate = null;
      if (rule.UNTIL) {
        const um = rule.UNTIL.match(/^(\d{4})(\d{2})(\d{2})/);
        if (um) untilDate = new Date(Number(um[1]), Number(um[2]) - 1, Number(um[3]));
      }
      const byDay = rule.BYDAY ? rule.BYDAY.split(',').map(s => s.slice(-2)) : null;

      const baseStart = parseIsoDate(stDateStr);
      const baseEnd = parseIsoDate(enDateStr);
      const spanDays = Math.max(0, Math.round((baseEnd - baseStart) / 86400000));
      const stTime = eventTimeHm(ev.start_dt);
      const enTime = eventTimeHm(ev.end_dt || ev.start_dt);
      const hardEnd = (untilDate && untilDate < rEnd) ? untilDate : rEnd;

      let produced = 0;
      const pushOcc = (d) => {
        if (d < baseStart || d > hardEnd) return;
        const dIso = toIsoDate(d);
        const endD = new Date(d.getFullYear(), d.getMonth(), d.getDate() + spanDays);
        const eIso = toIsoDate(endD);
        if (eIso >= rangeStartIso && dIso <= rangeEndIso) {
          expanded.push(Object.assign({}, ev, {
            _occDate: dIso,
            _occEndDate: eIso,
            _isOccurrence: dIso !== stDateStr,
            start_dt: ev.all_day ? dIso : (stTime ? `${dIso}T${stTime}` : dIso),
            end_dt: ev.all_day ? eIso : (enTime ? `${eIso}T${enTime}` : eIso)
          }));
        }
      };

      if (freq === 'DAILY') {
        let cur = new Date(baseStart);
        let guard = 0;
        while (cur <= hardEnd && produced < maxCount && guard++ < 1200) {
          pushOcc(cur);
          produced++;
          cur.setDate(cur.getDate() + interval);
        }
      } else if (freq === 'WEEKLY') {
        if (byDay && byDay.length) {
          let weekStart = new Date(baseStart);
          weekStart.setDate(weekStart.getDate() - weekStart.getDay());
          let guard = 0;
          while (weekStart <= hardEnd && produced < maxCount && guard++ < 300) {
            for (let dow = 0; dow < 7; dow++) {
              if (!byDay.includes(DAY_CODES[dow])) continue;
              const cand = new Date(weekStart.getFullYear(), weekStart.getMonth(), weekStart.getDate() + dow);
              if (cand < baseStart || cand > hardEnd) continue;
              pushOcc(cand);
              produced++;
              if (produced >= maxCount) break;
            }
            weekStart.setDate(weekStart.getDate() + 7 * interval);
          }
        } else {
          let cur = new Date(baseStart);
          let guard = 0;
          while (cur <= hardEnd && produced < maxCount && guard++ < 400) {
            pushOcc(cur);
            produced++;
            cur.setDate(cur.getDate() + 7 * interval);
          }
        }
      } else if (freq === 'MONTHLY') {
        let step = 0;
        while (produced < maxCount && step < 180) {
          const cand = new Date(baseStart.getFullYear(), baseStart.getMonth() + step * interval, baseStart.getDate());
          if (cand > hardEnd) break;
          pushOcc(cand);
          produced++;
          step++;
        }
      } else if (freq === 'YEARLY') {
        let step = 0;
        while (produced < maxCount && step < 40) {
          const cand = new Date(baseStart.getFullYear() + step * interval, baseStart.getMonth(), baseStart.getDate());
          if (cand > hardEnd) break;
          pushOcc(cand);
          produced++;
          step++;
        }
      }
    });
    return expanded;
  }

  /* ==================== ICS EXPORT / PARSE ==================== */
  function exportEventsIcsRich(events) {
    const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
    const fmt = (s, ad) => {
      const d = String(s || '').replace(/[^0-9]/g, '');
      if (ad) return d.slice(0, 8);
      return d.length >= 12 ? `${d.slice(0, 8)}T${d.slice(8, 12)}00` : `${d.slice(0, 8)}T090000`;
    };
    const out = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IsrBox//Calendrier Pro//FR'];
    (events || []).forEach(ev => {
      out.push('BEGIN:VEVENT');
      out.push(`UID:${ev.uid || `isrbox-ev-${ev.id}@local`}`);
      out.push(`SUMMARY:${esc(ev.title)}`);
      out.push(ev.all_day ? `DTSTART;VALUE=DATE:${fmt(ev.start_dt, true)}` : `DTSTART:${fmt(ev.start_dt, false)}`);
      out.push(ev.all_day ? `DTEND;VALUE=DATE:${fmt(ev.end_dt || ev.start_dt, true)}` : `DTEND:${fmt(ev.end_dt || ev.start_dt, false)}`);
      if (ev.rrule) out.push(`RRULE:${ev.rrule}`);
      if (ev.location) out.push(`LOCATION:${esc(ev.location)}`);
      if (ev.meeting_url) out.push(`URL:${ev.meeting_url}`);
      if (ev.description) out.push(`DESCRIPTION:${esc(ev.description)}`);
      if (ev.category) out.push(`CATEGORIES:${String(ev.category).toUpperCase()}`);
      if (ev.status) out.push(`STATUS:${String(ev.status).toUpperCase()}`);
      if (ev.reminder_min > 0) {
        out.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(ev.title)}`, `TRIGGER:-PT${ev.reminder_min}M`, 'END:VALARM');
      }
      out.push('END:VEVENT');
    });
    out.push('END:VCALENDAR');
    return out.join('\r\n');
  }

  function parseIcsRich(text) {
    const unfolded = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
    const out = [];
    const parseDt = (v) => {
      const m1 = String(v || '').match(/^(\d{4})(\d{2})(\d{2})$/);
      if (m1) return { val: `${m1[1]}-${m1[2]}-${m1[3]}`, allDay: true };
      const m2 = String(v || '').match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})/);
      if (m2) return { val: `${m2[1]}-${m2[2]}-${m2[3]}T${m2[4]}:${m2[5]}`, allDay: false };
      return { val: '', allDay: false };
    };
    unfolded.split(/BEGIN:VEVENT/i).slice(1).forEach(rawBlk => {
      const blk = rawBlk.split(/END:VEVENT/i)[0] || '';
      const noAlarm = blk.replace(/BEGIN:VALARM[\s\S]*?END:VALARM/gi, '');
      const getVal = (key) => {
        const m = noAlarm.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'im'));
        return m ? m[1].trim() : '';
      };
      const title = getVal('SUMMARY').replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';');
      const st = parseDt(getVal('DTSTART'));
      const en = parseDt(getVal('DTEND'));
      if (!title || !st.val) return;
      out.push({
        uid: getVal('UID'),
        title,
        start_dt: st.val,
        end_dt: en.val || st.val,
        all_day: st.allDay,
        rrule: getVal('RRULE'),
        location: getVal('LOCATION').replace(/\\,/g, ','),
        meeting_url: getVal('URL'),
        category: 'blue',
        description: getVal('DESCRIPTION').replace(/\\n/gi, '\n')
      });
    });
    return out;
  }

  /* ==================== COLLECT VISIBLE ITEMS (EVENTS + SHARED + BIRTHDAYS + TASKS) ==================== */
  function buildVisibleItems(state, rangeStartIso, rangeEndIso) {
    const cq = String(state.calSearch || '').trim().toLowerCase();
    const layers = state.calLayers || { shared: true, birthdays: true, tasks: true };
    const filterFn = (ev) => {
      if (state.calCatFilter !== 'all' && ev.category !== state.calCatFilter) return false;
      if (cq && !`${ev.title || ''} ${ev.location || ''} ${ev.description || ''}`.toLowerCase().includes(cq)) return false;
      return true;
    };

    const rawEvents = (state.events || []).filter(filterFn);
    if (layers.shared) {
      (state.sharedEvents || []).filter(filterFn).forEach(se => rawEvents.push(se));
    }
    const items = expandRecurringEvents(rawEvents, rangeStartIso, rangeEndIso);

    // Dynamic Birthdays layer from Contacts (zero duplication)
    if (layers.birthdays && (state.calCatFilter === 'all' || state.calCatFilter === 'purple')) {
      const y1 = parseInt(rangeStartIso.slice(0, 4), 10);
      const y2 = parseInt(rangeEndIso.slice(0, 4), 10);
      (state.calBirthdays || []).forEach(b => {
        if (cq && !`${b.name} anniversaire birthday`.toLowerCase().includes(cq)) return;
        for (let y = y1; y <= y2; y++) {
          const dIso = `${y}-${pad2(b.month)}-${pad2(b.day)}`;
          if (dIso >= rangeStartIso && dIso <= rangeEndIso) {
            const age = y - (b.birth_year || y);
            items.push({
              id: `bday_${b.contact_id}_${y}`,
              _kind: 'birthday',
              contact_id: b.contact_id,
              title: `🎂 ${b.name}${age > 0 && age < 130 ? ` (${age} ans)` : ''}`,
              start_dt: dIso,
              end_dt: dIso,
              _occDate: dIso,
              _occEndDate: dIso,
              all_day: true,
              category: 'purple',
              readonly_shared: true
            });
          }
        }
      });
    }

    // Due Tasks overlay
    if (layers.tasks) {
      (state.tasks || []).forEach(tk => {
        if (!tk.due_date || tk.completed) return;
        if (state.calCatFilter !== 'all' && tk.category !== state.calCatFilter) return;
        if (cq && !`${tk.title} ${tk.notes || ''}`.toLowerCase().includes(cq)) return;
        if (tk.due_date >= rangeStartIso && tk.due_date <= rangeEndIso) {
          items.push({
            id: `task_${tk.id}`,
            task_id: tk.id,
            _kind: 'task',
            title: `${tk.priority === 'high' ? '🔴' : '☑️'} ${tk.title}`,
            start_dt: tk.due_date,
            end_dt: tk.due_date,
            _occDate: tk.due_date,
            _occEndDate: tk.due_date,
            all_day: true,
            category: tk.category || 'amber',
            taskObj: tk
          });
        }
      });
    }
    return items;
  }

  /* ==================== CALDAV & ICS SUBSCRIPTIONS MODAL ==================== */
  async function openCalDavModal(ctx) {
    const old = document.getElementById('ml-caldav-modal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'ml-caldav-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:740px;width:95vw;max-height:88vh;display:flex;flex-direction:column">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <h3 style="margin:0">🔄 ${mT('CalDAV Sync & ICS Subscriptions', 'Synchronisation CalDAV & Abonnements ICS')}</h3>
          <button type="button" class="cmd-btn" id="caldav-x">✖</button>
        </div>
        <div class="win-cmd-group" style="margin-bottom:10px;border-bottom:1px solid var(--win-border);padding-bottom:8px">
          <button type="button" class="cmd-btn primary cd-tab" data-t="ext">🌐 ${mT('External CalDAV (2-Way)', 'CalDAV externe (2 sens)')}</button>
          <button type="button" class="cmd-btn cd-tab" data-t="ics">📡 ${mT('ICS Subscriptions', 'Abonnements .ics')}</button>
          <button type="button" class="cmd-btn cd-tab" data-t="srv">📱 ${mT('IsrBox CalDAV Server', 'Serveur CalDAV IsrBox')}</button>
        </div>
        <div id="caldav-body" style="overflow-y:auto;flex:1;padding-right:4px"></div>
      </div>`;
    document.body.appendChild(modal);
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#caldav-x').onclick = () => modal.remove();

    let tab = 'ext';
    let accounts = [];
    const loadAccs = async () => {
      const r = await ctx.mailApi('caldav_accounts');
      accounts = (r && r.ok) ? (r.accounts || []) : [];
    };
    await loadAccs();

    const body = modal.querySelector('#caldav-body');
    const renderTab = () => {
      modal.querySelectorAll('.cd-tab').forEach(b => b.classList.toggle('primary', b.dataset.t === tab));
      if (tab === 'srv') {
        const srvUrl = `${location.origin}/api/caldav.php/`;
        const curU = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'votre_utilisateur');
        body.innerHTML = `
          <div style="padding:12px;border:1px solid var(--win-border);border-radius:10px;background:var(--win-layer);margin-bottom:12px">
            <div style="font-weight:700;margin-bottom:6px">📱 ${mT('Sync IsrBox Calendar on iPhone, Android, macOS & Thunderbird', 'Synchronisez votre calendrier IsrBox sur iPhone, Android, macOS & Thunderbird')}</div>
            <div style="font-size:.8rem;color:var(--win-muted);margin-bottom:10px">
              ${mT('Built-in RFC 4791 CalDAV server authenticated with your IsrBox account.', 'Serveur CalDAV intégré (RFC 4791) authentifié directement par votre compte IsrBox.')}
            </div>
            <div style="display:flex;gap:6px;align-items:center;margin-bottom:8px">
              <input type="text" readonly id="caldav-srv-url" value="${escHtml(srvUrl)}" style="flex:1;font-family:monospace;font-size:.82rem">
              <button type="button" class="btn-win" id="caldav-copy-url">📋 ${mT('Copy', 'Copier')}</button>
            </div>
            <div style="font-size:.79rem;display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <div><strong>${mT('Username', 'Identifiant')} :</strong> <code>${escHtml(curU)}</code></div>
              <div><strong>${mT('Password', 'Mot de passe')} :</strong> ${mT('Your IsrBox password', 'Votre mot de passe IsrBox')}</div>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;font-size:.78rem">
            <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px">
              <strong>🍎 iPhone / iPad / macOS</strong>
              <p style="margin:6px 0 0;color:var(--win-muted)">Réglages → Calendrier → Comptes → Ajouter un compte → Autre → <em>Ajouter un compte CalDAV</em> → collez l'URL ci-dessus.</p>
            </div>
            <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px">
              <strong>🤖 Android (DAVx5) / Thunderbird</strong>
              <p style="margin:6px 0 0;color:var(--win-muted)">Dans DAVx5 ou Thunderbird (Nouvel agenda → Sur le réseau), collez l'URL et saisissez votre identifiant IsrBox.</p>
            </div>
          </div>`;
        body.querySelector('#caldav-copy-url').onclick = () => {
          navigator.clipboard?.writeText(srvUrl).then(() => showToast(mT('CalDAV URL copied!', 'URL CalDAV copiée !'), 'ok'));
        };
        return;
      }

      const isIcs = (tab === 'ics');
      const filteredAccs = accounts.filter(a => (a.kind || 'caldav') === (isIcs ? 'ics' : 'caldav'));
      const presetsObj = isIcs ? ICS_FEED_PRESETS : CALDAV_PRESETS;
      const presetOpts = Object.entries(presetsObj).map(([k, v]) => `<option value="${k}">${escHtml(v.label)}</option>`).join('');

      body.innerHTML = `
        <div style="margin-bottom:12px">
          ${filteredAccs.length ? filteredAccs.map(a => `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 10px;border:1px solid var(--win-border);border-radius:8px;margin-bottom:6px;background:var(--win-layer)">
              <div style="min-width:0;flex:1">
                <div style="display:flex;align-items:center;gap:6px;font-weight:700;font-size:.84rem">
                  <span style="width:10px;height:10px;border-radius:50%;background:${escHtml(a.color || '#38bdf8')};display:inline-block"></span>
                  <span>${escHtml(a.label)}</span>
                  <span class="ml-count-pill">${a.kind === 'ics' ? '📡 ICS' : escHtml(a.sync_mode)}</span>
                  ${a.last_status === 'ok' ? '<span style="color:#4ade80;font-size:.72rem">● OK</span>' : (a.last_status === 'error' ? `<span style="color:#f87171;font-size:.72rem" title="${escHtml(a.last_error || '')}">● Erreur</span>` : '')}
                </div>
                <div style="font-size:.73rem;color:var(--win-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                  ${escHtml(a.calendar_url || a.server_url)} ${a.last_sync_at ? `· Synchro ${escHtml(a.last_sync_at)}` : ''}
                </div>
              </div>
              <div class="win-cmd-group">
                <button type="button" class="btn-win cd-sync" data-id="${a.id}" style="font-size:.74rem">🔄 ${mT('Sync', 'Synchro')}</button>
                <button type="button" class="btn-win danger cd-del" data-id="${a.id}" style="font-size:.74rem">🗑️</button>
              </div>
            </div>`).join('')
            : `<div style="padding:10px;font-size:.8rem;color:var(--win-muted);text-align:center;border:1px dashed var(--win-border);border-radius:8px">${isIcs ? mT('No ICS subscription configured yet.', 'Aucun abonnement .ics configuré.') : mT('No external CalDAV server configured yet.', 'Aucun serveur CalDAV externe configuré.')}</div>`}
        </div>
        <div style="padding:12px;border:1px solid var(--win-border);border-radius:10px;background:var(--win-surface)">
          <div style="font-weight:700;font-size:.84rem;margin-bottom:8px">➕ ${isIcs ? mT('Add an ICS Feed Subscription (Holidays, Google Calendar...)', 'Ajouter un abonnement .ics (Jours fériés, Google Calendar...)') : mT('Connect External CalDAV Server', 'Connecter un serveur CalDAV externe')}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <label class="ep-fld">${mT('Preset', 'Modèle')}<select id="cd-preset">${presetOpts}</select></label>
            <label class="ep-fld">${mT('Label', 'Nom')}<input type="text" id="cd-label" placeholder="${isIcs ? 'Jours fériés' : 'Nextcloud / iCloud'}"></label>
            <label class="ep-fld" style="grid-column:1/-1">${isIcs ? mT('ICS Feed URL', 'URL du flux .ics') : mT('CalDAV Server URL', 'URL du serveur CalDAV')}<input type="url" id="cd-url" placeholder="https://..."></label>
            ${!isIcs ? `
              <label class="ep-fld">${mT('Username / Email', 'Identifiant / Email')}<input type="text" id="cd-user"></label>
              <label class="ep-fld">${mT('App Password', 'Mot de passe d\'application')}<input type="password" id="cd-pass"></label>
              <label class="ep-fld">${mT('Sync Mode', 'Mode de synchro')}<select id="cd-mode"><option value="both">Bidirectionnel (Pull + Push)</option><option value="pull">Import uniquement (Pull)</option><option value="push">Export uniquement (Push)</option></select></label>
            ` : ''}
            <label class="ep-fld">${mT('Color', 'Couleur')}<input type="color" id="cd-color" value="#3b82f6" style="height:30px;padding:2px"></label>
          </div>
          <div id="cd-hint" style="font-size:.74rem;color:var(--win-muted);margin-bottom:8px"></div>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <label style="font-size:.76rem;display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="cd-ss"> ${mT('Allow self-signed SSL', 'Accepter SSL auto-signé')}</label>
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec" id="cd-test">🧪 ${mT('Test', 'Tester')}</button>
              <button type="button" class="btn-win" id="cd-save">💾 ${mT('Save & Sync', 'Enregistrer & Synchroniser')}</button>
            </div>
          </div>
        </div>`;

      const presetSel = body.querySelector('#cd-preset');
      const applyPreset = () => {
        const p = presetsObj[presetSel.value];
        if (!p) return;
        body.querySelector('#cd-url').value = p.url;
        body.querySelector('#cd-label').value = p.label;
        if (p.color) body.querySelector('#cd-color').value = p.color;
        body.querySelector('#cd-hint').textContent = p.hint || '';
      };
      presetSel.onchange = applyPreset;
      applyPreset();

      const buildPayload = () => ({
        kind: isIcs ? 'ics' : 'caldav',
        label: body.querySelector('#cd-label').value.trim(),
        server_url: body.querySelector('#cd-url').value.trim(),
        login_user: isIcs ? '' : body.querySelector('#cd-user').value.trim(),
        password: isIcs ? '' : body.querySelector('#cd-pass').value,
        sync_mode: isIcs ? 'pull' : body.querySelector('#cd-mode').value,
        color: body.querySelector('#cd-color').value,
        allow_self_signed: body.querySelector('#cd-ss').checked
      });

      body.querySelector('#cd-test').onclick = async () => {
        showToast(mT('Testing connection...', 'Test de connexion...'), 'info');
        const r = await ctx.mailApi('caldav_test', { payload: JSON.stringify(buildPayload()) });
        if (r.ok) {
          if (r.kind === 'ics') showToast(mT(`ICS valid: ${r.events_found} event(s) found!`, `Flux ICS valide : ${r.events_found} événement(s) détecté(s) !`), 'ok');
          else showToast(mT(`CalDAV OK: ${(r.calendars || []).length} calendar(s) discovered!`, `CalDAV OK : ${(r.calendars || []).length} calendrier(s) détecté(s) !`), 'ok');
        } else showToast(r.error || 'Error', 'err');
      };

      body.querySelector('#cd-save').onclick = async () => {
        const r = await ctx.mailApi('caldav_save', { payload: JSON.stringify(buildPayload()) });
        if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
        showToast(mT('Saved! Syncing now...', 'Enregistré ! Synchronisation en cours...'), 'info');
        const sr = await ctx.mailApi('caldav_sync', { account_id: r.id });
        await loadAccs();
        await ctx.reloadEvents();
        renderTab();
        if (sr.ok) showToast(mT(`Synced: ${sr.pulled} imported, ${sr.pushed} pushed`, `Synchro OK : ${sr.pulled} importé(s), ${sr.pushed} envoyé(s)`), 'ok');
        else showToast(sr.error || 'Sync error', 'err');
      };

      body.querySelectorAll('.cd-sync').forEach(btn => btn.onclick = async () => {
        btn.disabled = true;
        const sr = await ctx.mailApi('caldav_sync', { account_id: btn.dataset.id });
        btn.disabled = false;
        await loadAccs();
        await ctx.reloadEvents();
        renderTab();
        if (sr.ok) showToast(mT(`Synced: ${sr.pulled} imported, ${sr.pushed} pushed`, `Synchro OK : ${sr.pulled} importé(s), ${sr.pushed} envoyé(s)`), 'ok');
        else showToast(sr.error || 'Sync error', 'err');
      });

      body.querySelectorAll('.cd-del').forEach(btn => btn.onclick = async () => {
        if (!confirm(mT('Remove this calendar connection?', 'Supprimer cette connexion calendrier ?'))) return;
        const delEv = confirm(mT('Also delete events imported from this calendar?', 'Supprimer aussi les événements importés depuis ce calendrier ?'));
        const r = await ctx.mailApi('caldav_delete', { account_id: btn.dataset.id, delete_events: delEv ? '1' : '0' });
        if (r.ok) { await loadAccs(); await ctx.reloadEvents(); renderTab(); showToast(mT('Removed', 'Supprimé'), 'ok'); }
      });
    };

    modal.querySelectorAll('.cd-tab').forEach(b => b.onclick = () => { tab = b.dataset.t; renderTab(); });
    renderTab();
  }

  /* ==================== TASK MODAL ==================== */
  function openTaskModal(ctx, task = null, defaultDate = '') {
    const old = document.getElementById('ml-task-modal');
    if (old) old.remove();
    const tObj = task || { id: null, title: '', due_date: defaultDate || '', priority: 'normal', category: 'amber', completed: false, notes: '' };
    const modal = document.createElement('div');
    modal.id = 'ml-task-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:460px;width:92vw">
        <h3>☑️ ${tObj.id ? mT('Edit Task', 'Modifier la tâche') : mT('New Task', 'Nouvelle tâche')}</h3>
        <div style="display:flex;flex-direction:column;gap:8px">
          <label class="ep-fld">${mT('Title', 'Titre')}<input type="text" id="tk-title" value="${escHtml(tObj.title)}"></label>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <label class="ep-fld">${mT('Due Date', 'Échéance')}<input type="date" id="tk-due" value="${escHtml(tObj.due_date || '')}"></label>
            <label class="ep-fld">${mT('Priority', 'Priorité')}
              <select id="tk-prio">
                <option value="low" ${tObj.priority === 'low' ? 'selected' : ''}>🟢 Basse</option>
                <option value="normal" ${tObj.priority === 'normal' ? 'selected' : ''}>🟡 Normale</option>
                <option value="high" ${tObj.priority === 'high' ? 'selected' : ''}>🔴 Haute</option>
              </select>
            </label>
          </div>
          <label class="ep-fld">${mT('Color', 'Couleur')}
            <select id="tk-cat">${Object.entries(EVENT_COLORS).map(([k, v]) => `<option value="${k}" ${tObj.category === k ? 'selected' : ''}>${escHtml(v.label())}</option>`).join('')}</select>
          </label>
          <label class="ep-fld">${mT('Notes', 'Notes')}<textarea id="tk-notes" rows="3">${escHtml(tObj.notes || '')}</textarea></label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:.8rem"><input type="checkbox" id="tk-done" ${tObj.completed ? 'checked' : ''}> ${mT('Completed', 'Terminée')}</label>
        </div>
        <div class="act-row" style="margin-top:12px;justify-content:space-between">
          ${tObj.id ? `<button type="button" class="btn-win danger" id="tk-del">🗑️ ${mT('Delete', 'Supprimer')}</button>` : '<span></span>'}
          <div class="win-cmd-group">
            <button type="button" class="btn-win sec" id="tk-cancel">${mT('Cancel', 'Annuler')}</button>
            <button type="button" class="btn-win" id="tk-save">💾 ${mT('Save', 'Enregistrer')}</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#tk-cancel').onclick = () => modal.remove();
    const delBtn = modal.querySelector('#tk-del');
    if (delBtn) delBtn.onclick = async () => {
      const r = await ctx.mailApi('task_delete', { task_id: tObj.id });
      if (r.ok) { modal.remove(); await ctx.reloadEvents(); showToast(mT('Task deleted', 'Tâche supprimée'), 'ok'); }
    };
    modal.querySelector('#tk-save').onclick = async () => {
      const title = modal.querySelector('#tk-title').value.trim();
      if (!title) return;
      const r = await ctx.mailApi('task_save', {
        payload: JSON.stringify({
          id: tObj.id || null,
          title,
          due_date: modal.querySelector('#tk-due').value,
          priority: modal.querySelector('#tk-prio').value,
          category: modal.querySelector('#tk-cat').value,
          completed: modal.querySelector('#tk-done').checked,
          notes: modal.querySelector('#tk-notes').value.trim()
        })
      });
      if (r.ok) { modal.remove(); await ctx.reloadEvents(); showToast(mT('Task saved!', 'Tâche enregistrée !'), 'ok'); }
      else showToast(r.error || 'Error', 'err');
    };
  }

  /* ==================== RICH EVENT MODAL (RECURRENCE, REMINDERS, ATTENDEES, AI, VISIO) ==================== */
  function openEventModal(ctx, ev = null, defaultDate = '', defaultHour = null) {
    const old = document.getElementById('ml-event-modal');
    if (old) old.remove();

    const p = ctx.prefs || {};
    const dStr = defaultDate || toIsoDate(new Date());
    const startHr = (defaultHour !== null && defaultHour !== undefined) ? Number(defaultHour) : (Number(p.calWorkStartHour) || 9);
    const durMin = Math.max(15, Number(p.calDefaultDurationMin) || 60);
    const startTot = Math.min(23 * 60 + 45, Math.max(0, startHr * 60));
    const endTot = Math.min(23 * 60 + 55, startTot + durMin);
    const hStr = `${pad2(Math.floor(startTot / 60))}:${pad2(startTot % 60)}`;
    const hEndStr = `${pad2(Math.floor(endTot / 60))}:${pad2(endTot % 60)}`;
    const eObj = ev || {
      id: null, title: '', start_dt: `${dStr}T${hStr}`, end_dt: `${dStr}T${hEndStr}`,
      all_day: false, location: '', category: p.calDefaultCat || 'blue', rrule: '',
      reminder_min: (p.calDefaultReminderMin !== undefined ? Number(p.calDefaultReminderMin) : 15),
      meeting_url: '', attendees: [], status: 'confirmed', busy: 'busy', is_shared: false, description: ''
    };
    const readonly = Boolean(eObj.readonly_shared);
    const stVal = eObj.all_day ? String(eObj.start_dt).slice(0, 10) : (String(eObj.start_dt).includes('T') ? String(eObj.start_dt).slice(0, 16) : `${String(eObj.start_dt).slice(0, 10)}T${hStr}:00`);
    const enVal = eObj.all_day ? String(eObj.end_dt || eObj.start_dt).slice(0, 10) : (String(eObj.end_dt || '').includes('T') ? String(eObj.end_dt).slice(0, 16) : stVal);
    const parsedRule = parseRruleStr(eObj.rrule);
    const rFreq = parsedRule.FREQ || '';
    const rDays = parsedRule.BYDAY ? parsedRule.BYDAY.split(',') : [];
    const rUntil = parsedRule.UNTIL && /^(\d{4})(\d{2})(\d{2})/.test(parsedRule.UNTIL)
      ? `${parsedRule.UNTIL.slice(0, 4)}-${parsedRule.UNTIL.slice(4, 6)}-${parsedRule.UNTIL.slice(6, 8)}`
      : '';
    let attendees = Array.isArray(eObj.attendees) ? eObj.attendees.map(a => Object.assign({}, a)) : [];
    const contactOpts = (ctx.state.contacts || []).filter(c => c.email).map(c => `<option value="${escHtml(c.email)}">${escHtml(c.name)} (${escHtml(c.email)})</option>`).join('');

    const modal = document.createElement('div');
    modal.id = 'ml-event-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:640px;width:95vw;max-height:90vh;overflow-y:auto">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <h3 style="margin:0">📅 ${eObj.id ? (readonly ? mT('Shared Event', 'Événement partagé') : mT('Edit Event', 'Modifier l\'événement')) : mT('New Event', 'Nouvel événement')}</h3>
          <div class="win-cmd-group">
            ${!readonly && !eObj.id ? `<button type="button" class="cmd-btn" id="ev-ai-nl" title="${mT('Fill with Natural Language AI', 'Remplir en langage naturel avec l\'IA')}">✨ ${mT('AI Fill', 'IA rapide')}</button>` : ''}
            <button type="button" class="cmd-btn" id="ev-x">✖</button>
          </div>
        </div>
        <div style="display:flex;flex-direction:column;gap:8px">
          <label class="ep-fld">${mT('Title', 'Titre')}<input type="text" id="ev-title" value="${escHtml(eObj.title)}" ${readonly ? 'disabled' : ''} required></label>
          <div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap;font-size:.8rem">
            <label style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="ev-allday" ${eObj.all_day ? 'checked' : ''} ${readonly ? 'disabled' : ''}> ${mT('All-day', 'Toute la journée')}</label>
            <label style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="ev-shared" ${eObj.is_shared ? 'checked' : ''} ${readonly ? 'disabled' : ''}> 🤝 ${mT('Share with IsrBox users', 'Partager avec les utilisateurs IsrBox')}</label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <label class="ep-fld">${mT('Start', 'Début')}<input type="${eObj.all_day ? 'date' : 'datetime-local'}" id="ev-start" value="${escHtml(stVal)}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('End', 'Fin')}<input type="${eObj.all_day ? 'date' : 'datetime-local'}" id="ev-end" value="${escHtml(enVal)}" ${readonly ? 'disabled' : ''}></label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px">
            <label class="ep-fld">${mT('Category', 'Catégorie')}
              <select id="ev-cat" ${readonly ? 'disabled' : ''}>${Object.entries(EVENT_COLORS).map(([k, cfg]) => `<option value="${k}" ${eObj.category === k ? 'selected' : ''}>${escHtml(cfg.label())}</option>`).join('')}</select>
            </label>
            <label class="ep-fld">🔔 ${mT('Reminder', 'Rappel')}
              <select id="ev-rem" ${readonly ? 'disabled' : ''}>
                <option value="0" ${!eObj.reminder_min ? 'selected' : ''}>${mT('None', 'Aucun')}</option>
                <option value="5" ${eObj.reminder_min == 5 ? 'selected' : ''}>5 min avant</option>
                <option value="15" ${eObj.reminder_min == 15 ? 'selected' : ''}>15 min avant</option>
                <option value="30" ${eObj.reminder_min == 30 ? 'selected' : ''}>30 min avant</option>
                <option value="60" ${eObj.reminder_min == 60 ? 'selected' : ''}>1 heure avant</option>
                <option value="1440" ${eObj.reminder_min == 1440 ? 'selected' : ''}>1 jour avant</option>
              </select>
            </label>
            <label class="ep-fld">${mT('Status', 'Statut')}
              <select id="ev-status" ${readonly ? 'disabled' : ''}>
                <option value="confirmed" ${eObj.status === 'confirmed' ? 'selected' : ''}>✅ Confirmé</option>
                <option value="tentative" ${eObj.status === 'tentative' ? 'selected' : ''}>❓ Provisoire</option>
                <option value="cancelled" ${eObj.status === 'cancelled' ? 'selected' : ''}>🚫 Annulé</option>
              </select>
            </label>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <label class="ep-fld">🔁 ${mT('Recurrence', 'Récurrence')}
              <select id="ev-rrule-freq" ${readonly ? 'disabled' : ''}>
                <option value="" ${!rFreq ? 'selected' : ''}>${mT('Does not repeat', 'Ne se répète pas')}</option>
                <option value="DAILY" ${rFreq === 'DAILY' ? 'selected' : ''}>${mT('Daily', 'Tous les jours')}</option>
                <option value="WEEKLY" ${rFreq === 'WEEKLY' ? 'selected' : ''}>${mT('Weekly', 'Toutes les semaines')}</option>
                <option value="MONTHLY" ${rFreq === 'MONTHLY' ? 'selected' : ''}>${mT('Monthly', 'Tous les mois')}</option>
                <option value="YEARLY" ${rFreq === 'YEARLY' ? 'selected' : ''}>${mT('Yearly', 'Tous les ans')}</option>
              </select>
            </label>
            <label class="ep-fld">${mT('Repeat until', 'Répéter jusqu\'au')}<input type="date" id="ev-rrule-until" value="${escHtml(rUntil)}" ${readonly ? 'disabled' : ''}></label>
          </div>
          <div id="ev-wkdays" style="display:${rFreq === 'WEEKLY' ? 'flex' : 'none'};gap:6px;flex-wrap:wrap;font-size:.76rem">
            ${['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'].map(d => `<label style="display:inline-flex;align-items:center;gap:3px;padding:2px 6px;border:1px solid var(--win-border);border-radius:6px"><input type="checkbox" class="ev-wd" value="${d}" ${rDays.includes(d) ? 'checked' : ''} ${readonly ? 'disabled' : ''}> ${DAY_LABELS_FR[d]}</label>`).join('')}
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
            <label class="ep-fld">📍 ${mT('Location', 'Lieu')}
              <div style="display:flex;gap:4px">
                <input type="text" id="ev-loc" value="${escHtml(eObj.location || '')}" style="flex:1" ${readonly ? 'disabled' : ''}>
                ${eObj.location ? `<a class="cmd-btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(eObj.location)}" target="_blank" rel="noopener" style="text-decoration:none" title="Maps">🗺️</a>` : ''}
              </div>
            </label>
            <label class="ep-fld">🎥 ${mT('Video meeting URL', 'Lien visioconférence')}
              <div style="display:flex;gap:4px">
                <input type="url" id="ev-meet" value="${escHtml(eObj.meeting_url || '')}" placeholder="https://meet.jit.si/..." style="flex:1" ${readonly ? 'disabled' : ''}>
                ${!readonly ? `<button type="button" class="cmd-btn" id="ev-gen-jitsi" title="${mT('Generate Jitsi Meet link', 'Générer une salle Jitsi Meet')}">🎥+</button>` : ''}
                ${eObj.meeting_url ? `<a class="cmd-btn primary" href="${escHtml(eObj.meeting_url)}" target="_blank" rel="noopener" style="text-decoration:none">↗</a>` : ''}
              </div>
            </label>
          </div>

          <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
              <strong style="font-size:.78rem">👥 ${mT('Attendees & Invitations', 'Participants & Invitations')}</strong>
              ${eObj.id && !readonly && ctx.state.accountId ? `<button type="button" class="cmd-btn primary" id="ev-send-inv" style="font-size:.72rem">📧 ${mT('Send .ics Invite', 'Envoyer invitation .ics')}</button>` : ''}
            </div>
            <div id="ev-att-chips" style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:6px"></div>
            ${!readonly ? `
              <div style="display:flex;gap:5px">
                <input type="email" id="ev-att-in" list="ev-att-dl" placeholder="${mT('Add attendee email from Contacts...', 'Ajouter un invité (email)...')}" style="flex:1;font-size:.78rem">
                <datalist id="ev-att-dl">${contactOpts}</datalist>
                <button type="button" class="cmd-btn" id="ev-att-add">＋</button>
              </div>` : ''}
          </div>

          <label class="ep-fld">${mT('Description / Notes', 'Description / Notes')}<textarea id="ev-desc" rows="3" ${readonly ? 'disabled' : ''}>${escHtml(eObj.description || '')}</textarea></label>
        </div>
        <div class="act-row" style="margin-top:12px;justify-content:space-between">
          <div class="win-cmd-group">
            ${eObj.id && !readonly ? `<button type="button" class="btn-win danger" id="ev-del">🗑️ ${mT('Delete', 'Supprimer')}</button>` : ''}
            ${eObj.id ? `<button type="button" class="btn-win sec" id="ev-dl-ics">📤 .ics</button>` : ''}
          </div>
          <div class="win-cmd-group">
            <button type="button" class="btn-win sec" id="ev-cancel">${mT('Close', 'Fermer')}</button>
            ${!readonly ? `<button type="button" class="btn-win" id="ev-save">💾 ${mT('Save', 'Enregistrer')}</button>` : ''}
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#ev-x').onclick = () => modal.remove();
    modal.querySelector('#ev-cancel').onclick = () => modal.remove();

    const renderAttChips = () => {
      const box = modal.querySelector('#ev-att-chips');
      box.innerHTML = attendees.length
        ? attendees.map((a, idx) => `<span class="ml-att-chip">${escHtml(a.name || a.email)} <small style="color:var(--win-muted)">(${escHtml(a.email)})</small>${!readonly ? ` <button type="button" class="ev-att-rm" data-i="${idx}" style="border:none;background:none;color:inherit;cursor:pointer;padding:0 2px">×</button>` : ''}</span>`).join('')
        : `<small style="color:var(--win-muted)">${mT('No attendees yet.', 'Aucun participant.')}</small>`;
      box.querySelectorAll('.ev-att-rm').forEach(b => b.onclick = () => { attendees.splice(Number(b.dataset.i), 1); renderAttChips(); });
    };
    renderAttChips();

    const addAttBtn = modal.querySelector('#ev-att-add');
    if (addAttBtn) {
      const addAtt = () => {
        const inp = modal.querySelector('#ev-att-in');
        const em = inp.value.trim().toLowerCase();
        if (!em || !em.includes('@')) return;
        const ct = (ctx.state.contacts || []).find(c => (c.email || '').toLowerCase() === em);
        if (!attendees.some(a => a.email === em)) attendees.push({ name: ct ? ct.name : em.split('@')[0], email: em, status: 'needs-action' });
        inp.value = '';
        renderAttChips();
      };
      addAttBtn.onclick = addAtt;
      modal.querySelector('#ev-att-in').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); addAtt(); } };
    }

    const genJitsi = modal.querySelector('#ev-gen-jitsi');
    if (genJitsi) genJitsi.onclick = () => {
      const slug = 'IsrBox-' + Math.random().toString(36).slice(2, 10);
      modal.querySelector('#ev-meet').value = `https://meet.jit.si/${slug}`;
    };

    const dlIcs = modal.querySelector('#ev-dl-ics');
    if (dlIcs) dlIcs.onclick = () => U().downloadBlob(exportEventsIcsRich([eObj]), `${(eObj.title || 'event').replace(/[^\w.-]+/g, '_')}.ics`, 'text/calendar;charset=utf-8');

    const freqSel = modal.querySelector('#ev-rrule-freq');
    freqSel.onchange = () => { modal.querySelector('#ev-wkdays').style.display = freqSel.value === 'WEEKLY' ? 'flex' : 'none'; };

    const allDayCb = modal.querySelector('#ev-allday');
    allDayCb.onchange = () => {
      const stIn = modal.querySelector('#ev-start');
      const enIn = modal.querySelector('#ev-end');
      if (allDayCb.checked) {
        stIn.type = 'date'; stIn.value = stIn.value.slice(0, 10);
        enIn.type = 'date'; enIn.value = enIn.value.slice(0, 10);
      } else {
        stIn.type = 'datetime-local'; stIn.value = `${stIn.value.slice(0, 10)}T09:00`;
        enIn.type = 'datetime-local'; enIn.value = `${enIn.value.slice(0, 10)}T10:00`;
      }
    };

    const aiNlBtn = modal.querySelector('#ev-ai-nl');
    if (aiNlBtn) aiNlBtn.onclick = () => openAiNaturalLanguageEvent(ctx, (obj) => {
      if (obj.title) modal.querySelector('#ev-title').value = obj.title;
      if (obj.all_day) { allDayCb.checked = true; allDayCb.onchange(); }
      if (obj.start_dt) modal.querySelector('#ev-start').value = obj.all_day ? obj.start_dt.slice(0, 10) : obj.start_dt.slice(0, 16);
      if (obj.end_dt) modal.querySelector('#ev-end').value = obj.all_day ? obj.end_dt.slice(0, 10) : obj.end_dt.slice(0, 16);
      if (obj.location) modal.querySelector('#ev-loc').value = obj.location;
      if (obj.meeting_url) modal.querySelector('#ev-meet').value = obj.meeting_url;
      if (obj.category && EVENT_COLORS[obj.category]) modal.querySelector('#ev-cat').value = obj.category;
      if (obj.reminder_min) modal.querySelector('#ev-rem').value = String(obj.reminder_min);
      if (obj.description) modal.querySelector('#ev-desc').value = obj.description;
    });

    const invBtn = modal.querySelector('#ev-send-inv');
    if (invBtn) invBtn.onclick = async () => {
      if (!attendees.length) { showToast(mT('Add at least one attendee first.', 'Ajoutez au moins un participant.'), 'err'); return; }
      invBtn.disabled = true;
      const r = await ctx.mailApi('event_invite', { account_id: ctx.state.accountId, event_id: eObj.id });
      invBtn.disabled = false;
      if (r.ok) showToast(mT(`Invitation sent to ${(r.sent_to || []).length} attendee(s)!`, `Invitation .ics envoyée à ${(r.sent_to || []).length} participant(s) !`), 'ok');
      else showToast(r.error || 'Error', 'err');
    };

    const delBtn = modal.querySelector('#ev-del');
    if (delBtn) delBtn.onclick = async () => {
      if (!confirm(mT(`Delete "${eObj.title}"?`, `Supprimer « ${eObj.title} » ?`))) return;
      const r = await ctx.mailApi('event_delete', { event_id: eObj.id });
      if (r.ok) { modal.remove(); await ctx.reloadEvents(); showToast(mT('Event deleted', 'Événement supprimé'), 'ok'); }
    };

    const saveBtn = modal.querySelector('#ev-save');
    if (saveBtn) saveBtn.onclick = async () => {
      const title = modal.querySelector('#ev-title').value.trim();
      const start_dt = modal.querySelector('#ev-start').value;
      if (!title || !start_dt) { showToast(mT('Title and start date required.', 'Titre et date de début requis.'), 'err'); return; }
      let rrule = '';
      if (freqSel.value) {
        const parts = [`FREQ=${freqSel.value}`];
        if (freqSel.value === 'WEEKLY') {
          const checkedDays = Array.from(modal.querySelectorAll('.ev-wd:checked')).map(c => c.value);
          if (checkedDays.length) parts.push(`BYDAY=${checkedDays.join(',')}`);
        }
        const uVal = modal.querySelector('#ev-rrule-until').value;
        if (uVal) parts.push(`UNTIL=${uVal.replace(/-/g, '')}T235959Z`);
        rrule = parts.join(';');
      }
      const payload = {
        id: eObj.id || null,
        title,
        all_day: allDayCb.checked,
        start_dt,
        end_dt: modal.querySelector('#ev-end').value || start_dt,
        category: modal.querySelector('#ev-cat').value,
        rrule,
        reminder_min: Number(modal.querySelector('#ev-rem').value || 0),
        status: modal.querySelector('#ev-status').value,
        location: modal.querySelector('#ev-loc').value.trim(),
        meeting_url: modal.querySelector('#ev-meet').value.trim(),
        attendees,
        is_shared: modal.querySelector('#ev-shared').checked,
        description: modal.querySelector('#ev-desc').value.trim()
      };
      const r = await ctx.mailApi('event_save', { payload: JSON.stringify(payload) });
      if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
      modal.remove();
      await ctx.reloadEvents();
      showToast(mT('Event saved!', 'Événement enregistré !'), 'ok');
    };
  }

  /* ==================== AI NATURAL LANGUAGE + BRIEFING ==================== */
  function openAiNaturalLanguageEvent(ctx, onParsedCallback = null) {
    if (typeof window.openAiAssistModal !== 'function') {
      showToast(mT('Local AI is not available.', 'IA locale non disponible.'), 'err');
      return;
    }
    const raw = prompt(mT('Describe your event (e.g. "Dentist Tuesday 14:30 for 1h at 12 rue de la Paix, reminder 30 min"):', 'Décrivez votre rendez-vous (ex : « RDV dentiste mardi prochain à 14h30 pendant 1h rue de la Paix, rappel 30 min ») :'));
    if (!raw || !raw.trim()) return;
    const nowStr = `${toIsoDate(new Date())} (${new Date().toLocaleDateString('fr-FR', { weekday: 'long' })})`;
    window.openAiAssistModal({
      title: '✨ ' + mT('AI Event Creation', 'Création d\'événement par IA'),
      sourceText: `Date de référence aujourd'hui : ${nowStr}\nDemande utilisateur : ${raw.trim()}`,
      defaultTask: 'calendar_nl',
      tasks: [{ id: 'calendar_nl', ico: '📅', lbl: mT('Extract Event', 'Créer l\'événement') }],
      applyLabel: mT('Open in Calendar Form', 'Remplir la fiche'),
      onApply: (aiText) => {
        try {
          const clean = String(aiText || '').trim().replace(/^```json\s*|\s*```$/g, '');
          const obj = JSON.parse(clean);
          if (typeof onParsedCallback === 'function') onParsedCallback(obj);
          else openEventModal(ctx, Object.assign({ id: null, category: 'blue', status: 'confirmed', busy: 'busy', attendees: [] }, obj));
        } catch (_) {
          showToast(mT('Could not parse AI JSON.', 'Format JSON IA non reconnu.'), 'err');
        }
      }
    });
  }

  function openAiBriefing(ctx) {
    if (typeof window.openAiAssistModal !== 'function') {
      showToast(mT('Local AI is not available.', 'IA locale non disponible.'), 'err');
      return;
    }
    const start = new Date();
    const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 14);
    const items = buildVisibleItems(ctx.state, toIsoDate(start), toIsoDate(end));
    const lines = items.slice(0, 40).map(ev => `- [${ev.start_dt.replace('T', ' ')} → ${(ev.end_dt || ev.start_dt).replace('T', ' ')}] ${ev.title}${ev.location ? ' @ ' + ev.location : ''}`);
    const openTasks = (ctx.state.tasks || []).filter(t => !t.completed).slice(0, 15).map(t => `- [Tâche${t.due_date ? ' ' + t.due_date : ''}, priorité ${t.priority}] ${t.title}`);
    const feed = `Période : ${toIsoDate(start)} au ${toIsoDate(end)}\n\nÉVÉNEMENTS :\n${lines.join('\n') || 'Aucun'}\n\nTÂCHES EN COURS :\n${openTasks.join('\n') || 'Aucune'}`;
    window.openAiAssistModal({
      title: '🧠 ' + mT('AI Schedule Briefing & Conflict Check', 'Briefing IA & Détection de conflits'),
      sourceText: feed,
      defaultTask: 'calendar_briefing',
      tasks: [
        { id: 'calendar_briefing', ico: '🧠', lbl: mT('Briefing 14 days', 'Briefing 14 jours') },
        { id: 'translate_en', ico: '🇬🇧', lbl: '→ EN' }
      ]
    });
  }

  /* ==================== SIDEBAR (MINI-CAL + LAYERS + TO-DO TASKS) ==================== */
  function renderSidebar(ctx) {
    const { state, sideDynamic, prefs } = ctx;
    if (!state.calLayers) state.calLayers = { shared: true, birthdays: true, tasks: true };
    const locale = getLocale();
    const todayIso = toIsoDate(new Date());
    const selIso = state.calSelectedDate || todayIso;
    const selDate = parseIsoDate(selIso);
    const miniY = state.calYear;
    const miniM = state.calMonth;
    const first = new Date(miniY, miniM, 1);
    const wkStart = effWeekStart(prefs);
    const startOff = (first.getDay() - wkStart + 7) % 7;
    const miniDays = [];
    for (let i = 0; i < 42; i++) {
      const d = new Date(miniY, miniM, 1 - startOff + i);
      miniDays.push({ iso: toIsoDate(d), num: d.getDate(), inMonth: d.getMonth() === miniM });
    }
    const dayH = (window.IsrPrefs && typeof window.IsrPrefs.getDayLetters === 'function')
      ? window.IsrPrefs.getDayLetters(wkStart)
      : ((wkStart === 0) ? ['D', 'L', 'M', 'M', 'J', 'V', 'S'] : ['L', 'M', 'M', 'J', 'V', 'S', 'D']);
    const miniTitle = first.toLocaleDateString(locale, { month: 'short', year: 'numeric' });
    const allMonthEvs = buildVisibleItems(state, miniDays[0].iso, miniDays[41].iso);
    const busySet = new Set(allMonthEvs.map(e => e._occDate));

    const openTasks = (state.tasks || []).filter(t => !t.completed);
    const doneTasks = (state.tasks || []).filter(t => t.completed);

    sideDynamic.innerHTML = `
      <div class="ml-folders-list" style="gap:4px">
        <!-- Mini-Calendar -->
        <div class="cal-mini-box">
          <div class="cal-mini-hdr">
            <button type="button" class="cmd-btn cal-mini-prev" style="padding:1px 5px;font-size:.7rem">◀</button>
            <strong style="font-size:.76rem;text-transform:capitalize">${escHtml(miniTitle)}</strong>
            <button type="button" class="cmd-btn cal-mini-next" style="padding:1px 5px;font-size:.7rem">▶</button>
          </div>
          <div class="cal-mini-grid">
            ${dayH.map(h => `<div class="cal-mini-dow">${h}</div>`).join('')}
            ${miniDays.map(d => `<button type="button" class="cal-mini-day ${!d.inMonth ? 'other' : ''} ${d.iso === todayIso ? 'today' : ''} ${d.iso === selIso ? 'sel' : ''} ${busySet.has(d.iso) ? 'has-ev' : ''}" data-d="${d.iso}">${d.num}</button>`).join('')}
          </div>
        </div>

        <div class="ml-side-section-hdr"><span>📅 ${mT('Calendars', 'Agendas')}</span></div>
        <div class="ml-folder-row ${state.calCatFilter === 'all' ? 'active' : ''}" data-ec="all">
          <span>📅 ${mT('All calendars', 'Tous les agendas')}</span>
          <span class="ml-count-pill">${(state.events || []).length}</span>
        </div>
        ${Object.entries(EVENT_COLORS).map(([k, cfg]) => `
          <div class="ml-folder-row ${state.calCatFilter === k ? 'active' : ''}" data-ec="${k}">
            <span style="display:flex;align-items:center;gap:6px"><span style="width:9px;height:9px;border-radius:50%;background:${cfg.hex};display:inline-block"></span> ${escHtml(cfg.label())}</span>
            <span class="ml-count-pill">${(state.events || []).filter(e => e.category === k).length}</span>
          </div>`).join('')}

        <div class="ml-side-section-hdr"><span>🧩 ${mT('Overlays', 'Calques')}</span></div>
        <label class="cal-layer-chk"><input type="checkbox" class="cal-ly" data-ly="shared" ${state.calLayers.shared ? 'checked' : ''}> 🤝 ${mT('Shared', 'Partagés')} <span class="ml-count-pill" style="margin-left:auto">${(state.sharedEvents || []).length}</span></label>
        <label class="cal-layer-chk"><input type="checkbox" class="cal-ly" data-ly="birthdays" ${state.calLayers.birthdays ? 'checked' : ''}> 🎂 ${mT('Birthdays', 'Anniversaires')} <span class="ml-count-pill" style="margin-left:auto">${(state.calBirthdays || []).length}</span></label>
        <label class="cal-layer-chk"><input type="checkbox" class="cal-ly" data-ly="tasks" ${state.calLayers.tasks ? 'checked' : ''}> ☑️ ${mT('Tasks', 'Tâches')} <span class="ml-count-pill" style="margin-left:auto">${openTasks.length}</span></label>

        <!-- Integrated Quick Tasks Panel -->
        <div class="ml-side-section-hdr">
          <span>☑️ ${mT('To-Do Tasks', 'Tâches')}</span>
          <button type="button" class="cmd-btn cal-tk-new" style="padding:0 5px;font-size:.68rem" title="${mT('New task', 'Nouvelle tâche')}">＋</button>
        </div>
        <div style="display:flex;gap:3px;padding:0 2px">
          <input type="text" class="cal-tk-quick" placeholder="${mT('+ Quick task...', '+ Tâche rapide...')}" style="flex:1;font-size:.73rem;padding:3px 6px">
        </div>
        <div class="cal-tk-list">
          ${openTasks.slice(0, 8).map(t => `
            <div class="cal-tk-row" data-tid="${t.id}">
              <input type="checkbox" class="cal-tk-cb" data-tid="${t.id}">
              <span class="cal-tk-txt" title="${escHtml(t.title)}">${t.priority === 'high' ? '🔴 ' : ''}${escHtml(t.title)}${t.due_date ? ` <small style="color:var(--win-muted)">(${t.due_date.slice(5)})</small>` : ''}</span>
            </div>`).join('')}
          ${doneTasks.slice(0, 3).map(t => `
            <div class="cal-tk-row done" data-tid="${t.id}">
              <input type="checkbox" class="cal-tk-cb" data-tid="${t.id}" checked>
              <span class="cal-tk-txt">${escHtml(t.title)}</span>
            </div>`).join('')}
        </div>
      </div>`;

    sideDynamic.querySelector('.cal-mini-prev').onclick = () => {
      state.calMonth--; if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; }
      renderSidebar(ctx); renderWorkspace(ctx);
    };
    sideDynamic.querySelector('.cal-mini-next').onclick = () => {
      state.calMonth++; if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; }
      renderSidebar(ctx); renderWorkspace(ctx);
    };
    sideDynamic.querySelectorAll('.cal-mini-day').forEach(btn => btn.onclick = () => {
      state.calSelectedDate = btn.dataset.d;
      const d = parseIsoDate(btn.dataset.d);
      state.calYear = d.getFullYear();
      state.calMonth = d.getMonth();
      renderSidebar(ctx); renderWorkspace(ctx);
    });
    sideDynamic.querySelectorAll('[data-ec]').forEach(row => row.onclick = () => {
      state.calCatFilter = row.dataset.ec;
      renderSidebar(ctx); renderWorkspace(ctx);
    });
    sideDynamic.querySelectorAll('.cal-ly').forEach(cb => cb.onchange = () => {
      state.calLayers[cb.dataset.ly] = cb.checked;
      renderSidebar(ctx); renderWorkspace(ctx);
    });
    sideDynamic.querySelector('.cal-tk-new').onclick = () => openTaskModal(ctx, null, state.calSelectedDate || todayIso);
    const qIn = sideDynamic.querySelector('.cal-tk-quick');
    qIn.onkeydown = async (e) => {
      if (e.key !== 'Enter') return;
      const title = qIn.value.trim(); if (!title) return;
      const r = await ctx.mailApi('task_save', { payload: JSON.stringify({ title, due_date: state.calSelectedDate || todayIso, priority: 'normal', category: 'amber' }) });
      if (r.ok) { qIn.value = ''; await ctx.reloadEvents(); }
    };
    sideDynamic.querySelectorAll('.cal-tk-cb').forEach(cb => cb.onclick = async (e) => {
      e.stopPropagation();
      const r = await ctx.mailApi('task_toggle', { task_id: cb.dataset.tid });
      if (r.ok) await ctx.reloadEvents();
    });
    sideDynamic.querySelectorAll('.cal-tk-row').forEach(row => row.onclick = (e) => {
      if (e.target.closest('input')) return;
      const tk = (state.tasks || []).find(t => String(t.id) === row.dataset.tid);
      if (tk) openTaskModal(ctx, tk);
    });
  }

  /* ==================== EVENT RIGHT-CLICK CONTEXT MENU ==================== */
  function openEventContextMenu(ctx, evObj, x, y) {
    if (!evObj || evObj._kind === 'birthday') return;
    if (evObj._kind === 'task' && evObj.taskObj) {
      openTaskModal(ctx, evObj.taskObj);
      return;
    }
    const items = [];
    items.push({ ico: '✏️', label: evObj.readonly_shared ? mT('View details', 'Voir les détails') : mT('Edit event', 'Modifier l\'événement'), onClick: () => openEventModal(ctx, evObj) });
    if (evObj.meeting_url) items.push({ ico: '🎥', label: mT('Join video meeting', 'Rejoindre la visio'), onClick: () => window.open(evObj.meeting_url, '_blank', 'noopener') });
    if (evObj.location) items.push({ ico: '🗺️', label: mT('Open in Maps', 'Voir sur la carte'), onClick: () => window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(evObj.location)}`, '_blank', 'noopener') });
    if (!evObj.readonly_shared) {
      items.push('sep');
      items.push({
        ico: '📋',
        label: mT('Duplicate (+1 day)', 'Dupliquer (+1 jour)'),
        onClick: async () => {
          const d = parseIsoDate(evObj.start_dt);
          d.setDate(d.getDate() + 1);
          const dEnd = parseIsoDate(evObj.end_dt || evObj.start_dt);
          dEnd.setDate(dEnd.getDate() + 1);
          const stHm = eventTimeHm(evObj.start_dt);
          const enHm = eventTimeHm(evObj.end_dt || evObj.start_dt);
          const copy = Object.assign({}, evObj, {
            id: null, uid: '',
            start_dt: evObj.all_day ? toIsoDate(d) : `${toIsoDate(d)}T${stHm || '09:00'}`,
            end_dt: evObj.all_day ? toIsoDate(dEnd) : `${toIsoDate(dEnd)}T${enHm || '10:00'}`
          });
          const r = await ctx.mailApi('event_save', { payload: JSON.stringify(copy) });
          if (r.ok) { await ctx.reloadEvents(); showToast(mT('Event duplicated!', 'Événement dupliqué !'), 'ok'); }
        }
      });
      items.push({
        ico: '🎨',
        label: mT('Change color...', 'Changer de couleur...'),
        onClick: () => {
          const cItems = Object.entries(EVENT_COLORS).map(([k, cfg]) => ({
            ico: '●',
            label: cfg.label(),
            onClick: async () => {
              const r = await ctx.mailApi('event_save', { payload: JSON.stringify(Object.assign({}, evObj, { category: k })) });
              if (r.ok) await ctx.reloadEvents();
            }
          }));
          setTimeout(() => showCtxMenu(x, y, cItems), 10);
        }
      });
      if (ctx.state.accountId && (evObj.attendees || []).length) {
        items.push({
          ico: '📧',
          label: mT('Send .ics invite', 'Envoyer invitation .ics'),
          onClick: async () => {
            const r = await ctx.mailApi('event_invite', { account_id: ctx.state.accountId, event_id: evObj.id });
            if (r.ok) showToast(mT('Invitation sent!', 'Invitation envoyée !'), 'ok');
            else showToast(r.error || 'Error', 'err');
          }
        });
      }
    }
    items.push('sep');
    items.push({ ico: '📤', label: mT('Export .ics', 'Exporter (.ics)'), onClick: () => U().downloadBlob(exportEventsIcsRich([evObj]), `${(evObj.title || 'event').replace(/[^\w.-]+/g, '_')}.ics`, 'text/calendar;charset=utf-8') });
    if (!evObj.readonly_shared) {
      items.push('sep');
      items.push({
        ico: '🗑️', danger: true,
        label: mT('Delete event', 'Supprimer l\'événement'),
        onClick: async () => {
          if (!confirm(mT(`Delete "${evObj.title}"?`, `Supprimer « ${evObj.title} » ?`))) return;
          const r = await ctx.mailApi('event_delete', { event_id: evObj.id });
          if (r.ok) { await ctx.reloadEvents(); showToast(mT('Event deleted', 'Événement supprimé'), 'ok'); }
        }
      });
    }
    showCtxMenu(x, y, items);
  }

  /* ==================== 5-VIEW MAIN WORKSPACE ==================== */
  let _draggedEvId = null;

  function renderWorkspace(ctx) {
    const { state, secCalendar, prefs } = ctx;
    const locale = getLocale();
    const todayIso = toIsoDate(new Date());
    if (!state.calSelectedDate) state.calSelectedDate = todayIso;
    if (!['day', 'week', 'month', 'year', 'agenda'].includes(state.calView)) state.calView = 'month';

    const selDate = parseIsoDate(state.calSelectedDate);
    const wkStart = effWeekStart(prefs);
    let titleLabel = '';
    if (state.calView === 'day') {
      const wkDay = selDate.toLocaleDateString(locale, { weekday: 'long' });
      titleLabel = `${wkDay} ${fmtCalDate(selDate)}`;
    } else if (state.calView === 'week') {
      const ws = new Date(selDate);
      const off = (ws.getDay() - wkStart + 7) % 7;
      ws.setDate(ws.getDate() - off);
      const we = new Date(ws); we.setDate(we.getDate() + 6);
      titleLabel = `S${pad2(getIsoWeek(ws))} · ${fmtCalDate(ws)} – ${fmtCalDate(we)}`;
    } else if (state.calView === 'year') {
      titleLabel = String(state.calYear);
    } else {
      titleLabel = new Date(state.calYear, state.calMonth, 1).toLocaleDateString(locale, { month: 'long', year: 'numeric' });
    }

    let bodyHtml = '';
    let renderedItemsMap = new Map();

    const registerItem = (ev) => {
      const key = `${ev.id}_${ev._occDate || ''}`;
      renderedItemsMap.set(key, ev);
      return key;
    };

    if (state.calView === 'month') {
      const firstDay = new Date(state.calYear, state.calMonth, 1);
      const startOffset = (firstDay.getDay() - wkStart + 7) % 7;
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const d = new Date(state.calYear, state.calMonth, 1 - startOffset + i);
        cells.push({ iso: toIsoDate(d), num: d.getDate(), inMonth: d.getMonth() === state.calMonth, dObj: d });
      }
      const items = buildVisibleItems(state, cells[0].iso, cells[41].iso);
      const dows = (window.IsrPrefs && typeof window.IsrPrefs.getDayHeadersShort === 'function')
        ? window.IsrPrefs.getDayHeadersShort(wkStart)
        : (wkStart === 0
          ? (locale.startsWith('en') ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] : ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'])
          : (locale.startsWith('en') ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] : ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']));

      const weeksHtml = [];
      for (let w = 0; w < 6; w++) {
        const wkCells = cells.slice(w * 7, w * 7 + 7);
        const wkNum = getIsoWeek(wkCells[3].dObj);
        weeksHtml.push(`<div class="cal-wk-num" title="Semaine ${wkNum}">S${pad2(wkNum)}</div>`);
        wkCells.forEach(c => {
          const dayEvs = items.filter(ev => ev._occDate <= c.iso && ev._occEndDate >= c.iso);
          weeksHtml.push(`
            <div class="ml-cal-cell ${c.inMonth ? '' : 'other-m'} ${c.iso === todayIso ? 'today' : ''}" data-cdate="${c.iso}">
              <div class="ml-cal-daynum">${c.num}</div>
              <div class="ml-cal-evs">
                ${dayEvs.slice(0, 4).map(ev => {
                  const k = registerItem(ev);
                  const col = (EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex;
                  const tm = !ev.all_day ? fmtCalTime(ev.start_dt) + ' ' : '';
                  const canDrag = !ev.readonly_shared && ev._kind !== 'birthday' && ev._kind !== 'task';
                  return `<div class="ml-cal-pill ${ev.status === 'cancelled' ? 'cancelled' : ''}" data-ek="${escHtml(k)}" draggable="${canDrag ? 'true' : 'false'}" style="background:${col}" title="${escHtml(fmtCalDt(ev.start_dt, ev.all_day) + ' · ' + ev.title)}">${ev.rrule ? '🔁 ' : ''}${escHtml(tm + ev.title)}</div>`;
                }).join('')}
                ${dayEvs.length > 4 ? `<div class="ml-cal-more" data-jump-day="${c.iso}">+${dayEvs.length - 4} ${mT('more', 'autres')}</div>` : ''}
              </div>
            </div>`);
        });
      }
      bodyHtml = `
        <div class="cal-month-grid-wk">
          <div class="ml-cal-dow">S#</div>
          ${dows.map(d => `<div class="ml-cal-dow">${d}</div>`).join('')}
          ${weeksHtml.join('')}
        </div>`;
    } else if (state.calView === 'week' || state.calView === 'day') {
      const cols = [];
      if (state.calView === 'day') {
        cols.push({ dObj: selDate, iso: toIsoDate(selDate) });
      } else {
        const ws = new Date(selDate);
        const off = (ws.getDay() - wkStart + 7) % 7;
        ws.setDate(ws.getDate() - off);
        for (let i = 0; i < 7; i++) {
          const d = new Date(ws.getFullYear(), ws.getMonth(), ws.getDate() + i);
          cols.push({ dObj: d, iso: toIsoDate(d) });
        }
      }
      const items = buildVisibleItems(state, cols[0].iso, cols[cols.length - 1].iso);
      const nowD = new Date();
      const nowMins = nowD.getHours() * 60 + nowD.getMinutes();
      const hourH = 44;
      const hours = Array.from({ length: 24 }, (_, i) => i);

      bodyHtml = `
        <div class="cal-time-wrap">
          <div class="cal-time-head" style="grid-template-columns:64px repeat(${cols.length}, minmax(0,1fr))">
            <div class="cal-time-corner"></div>
            ${cols.map(c => `
              <div class="cal-time-colhdr ${c.iso === todayIso ? 'today' : ''}" title="${escHtml(fmtCalDate(c.dObj))}">
                <span>${c.dObj.toLocaleDateString(locale, { weekday: 'short' })}</span>
                <strong>${c.dObj.getDate()}</strong>
              </div>`).join('')}
          </div>
          <div class="cal-allday-row" style="grid-template-columns:64px repeat(${cols.length}, minmax(0,1fr))">
            <div class="cal-allday-lbl">${mT('All day', 'Journée')}</div>
            ${cols.map(c => {
              const adEvs = items.filter(ev => ev.all_day && ev._occDate <= c.iso && ev._occEndDate >= c.iso);
              return `<div class="cal-allday-cell" data-drop-date="${c.iso}">
                ${adEvs.map(ev => {
                  const k = registerItem(ev);
                  const col = (EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex;
                  const canDrag = !ev.readonly_shared && ev._kind !== 'birthday' && ev._kind !== 'task';
                  return `<div class="ml-cal-pill" data-ek="${escHtml(k)}" draggable="${canDrag ? 'true' : 'false'}" style="background:${col}">${ev.rrule ? '🔁 ' : ''}${escHtml(ev.title)}</div>`;
                }).join('')}
              </div>`;
            }).join('')}
          </div>
          <div class="cal-time-scroll">
            <div class="cal-time-body" style="grid-template-columns:64px repeat(${cols.length}, minmax(0,1fr))">
              <div class="cal-hours-gutter">
                ${hours.map(h => `<div class="cal-hour-lbl" style="height:${hourH}px">${escHtml(fmtCalTime(`${pad2(h)}:00`))}</div>`).join('')}
              </div>
              ${cols.map(c => {
                const timed = items.filter(ev => !ev.all_day && ev._occDate === c.iso);
                return `
                  <div class="cal-day-col ${c.iso === todayIso ? 'today' : ''}" data-col-date="${c.iso}" style="height:${24 * hourH}px">
                    ${hours.map(h => `<div class="cal-hour-slot" data-slot-date="${c.iso}" data-slot-hr="${h}" style="height:${hourH}px"></div>`).join('')}
                    ${c.iso === todayIso ? `<div class="cal-now-line" style="top:${(nowMins / 60) * hourH}px"></div>` : ''}
                    ${timed.map(ev => {
                      const k = registerItem(ev);
                      const col = (EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex;
                      const stM = eventMinutes(ev.start_dt);
                      const enM = Math.max(stM + 30, eventMinutes(ev.end_dt || ev.start_dt));
                      const topPx = (stM / 60) * hourH;
                      const hPx = Math.max(22, ((enM - stM) / 60) * hourH - 2);
                      const canDrag = !ev.readonly_shared && ev._kind !== 'birthday' && ev._kind !== 'task';
                      const dispTm = fmtCalTime(ev.start_dt);
                      return `
                        <div class="cal-time-ev ${ev.status === 'cancelled' ? 'cancelled' : ''}" data-ek="${escHtml(k)}" draggable="${canDrag ? 'true' : 'false'}" style="top:${topPx}px;height:${hPx}px;background:${col}" title="${escHtml(fmtCalDt(ev.start_dt, false) + ' · ' + ev.title)}">
                          <div style="font-weight:700;font-size:.73rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${ev.rrule ? '🔁 ' : ''}${escHtml(dispTm)} ${escHtml(ev.title)}</div>
                          ${hPx > 34 && ev.location ? `<div style="font-size:.66rem;opacity:.9;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📍 ${escHtml(ev.location)}</div>` : ''}
                        </div>`;
                    }).join('')}
                  </div>`;
              }).join('')}
            </div>
          </div>
        </div>`;
    } else if (state.calView === 'year') {
      const yStart = `${state.calYear}-01-01`;
      const yEnd = `${state.calYear}-12-31`;
      const items = buildVisibleItems(state, yStart, yEnd);
      const countByDay = {};
      items.forEach(ev => { countByDay[ev._occDate] = (countByDay[ev._occDate] || 0) + 1; });
      const monthsHtml = [];
      for (let mo = 0; mo < 12; mo++) {
        const mf = new Date(state.calYear, mo, 1);
        const mOff = (mf.getDay() - wkStart + 7) % 7;
        const mName = mf.toLocaleDateString(locale, { month: 'long' });
        const dCells = [];
        for (let i = 0; i < 42; i++) {
          const d = new Date(state.calYear, mo, 1 - mOff + i);
          const iso = toIsoDate(d);
          const inM = d.getMonth() === mo;
          const cnt = inM ? (countByDay[iso] || 0) : 0;
          const heat = cnt >= 3 ? 'h3' : (cnt === 2 ? 'h2' : (cnt === 1 ? 'h1' : ''));
          dCells.push(`<button type="button" class="cal-yr-day ${inM ? '' : 'other'} ${iso === todayIso ? 'today' : ''} ${heat}" data-jump-day="${iso}" title="${escHtml(fmtCalDate(d))}${cnt ? ` · ${cnt} événement(s)` : ''}">${inM ? d.getDate() : ''}</button>`);
        }
        monthsHtml.push(`
          <div class="cal-yr-card">
            <div class="cal-yr-mname">${escHtml(mName)}</div>
            <div class="cal-yr-grid">${dCells.join('')}</div>
          </div>`);
      }
      bodyHtml = `<div class="cal-year-wrap">${monthsHtml.join('')}</div>`;
    } else {
      // Agenda view (next 60 days + conflict detection)
      const aStart = new Date(state.calYear, state.calMonth, 1);
      const aEnd = new Date(state.calYear, state.calMonth + 2, 0);
      const items = buildVisibleItems(state, toIsoDate(aStart), toIsoDate(aEnd))
        .sort((a, b) => String(a.start_dt).localeCompare(String(b.start_dt)));
      const conflictIds = new Set();
      for (let i = 0; i < items.length; i++) {
        if (items[i].all_day) continue;
        for (let j = i + 1; j < items.length; j++) {
          if (items[j].all_day || items[j]._occDate !== items[i]._occDate) continue;
          if (items[j].start_dt < (items[i].end_dt || items[i].start_dt)) {
            conflictIds.add(`${items[i].id}_${items[i]._occDate}`);
            conflictIds.add(`${items[j].id}_${items[j]._occDate}`);
          }
        }
      }
      bodyHtml = `
        <div class="ml-cal-agenda">
          ${items.length ? items.map(ev => {
            const k = registerItem(ev);
            const col = (EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex;
            const hasConf = conflictIds.has(k);
            const startDisp = fmtCalDt(ev.start_dt, ev.all_day);
            let endDisp = '';
            if (ev.end_dt && ev.end_dt !== ev.start_dt) {
              const sameDay = String(ev.start_dt).slice(0, 10) === String(ev.end_dt).slice(0, 10);
              endDisp = (!ev.all_day && sameDay) ? fmtCalTime(ev.end_dt) : fmtCalDt(ev.end_dt, ev.all_day);
            }
            return `
              <div class="ml-agenda-card" data-ek="${escHtml(k)}" style="border-left:4px solid ${col}">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <strong>${ev.rrule ? '🔁 ' : ''}${escHtml(ev.title)} ${hasConf ? '<span class="ml-count-pill" style="background:#ef4444;color:#fff">⚠️ Conflit</span>' : ''} ${ev.readonly_shared && ev._kind !== 'birthday' ? '<span class="ml-count-pill">🤝 Partagé</span>' : ''}</strong>
                  <span style="font-size:.76rem;color:var(--win-muted)">${escHtml(startDisp)}${endDisp ? ' → ' + escHtml(endDisp) : ''}</span>
                </div>
                <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:4px;font-size:.77rem;color:var(--win-muted)">
                  ${ev.location ? `<span>📍 ${escHtml(ev.location)}</span>` : ''}
                  ${ev.meeting_url ? `<a href="${escHtml(ev.meeting_url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()" style="color:var(--win-accent)">🎥 Rejoindre visio</a>` : ''}
                  ${ev.reminder_min > 0 ? `<span>🔔 ${ev.reminder_min} min</span>` : ''}
                  ${(ev.attendees || []).length ? `<span>👥 ${ev.attendees.length} invité(s)</span>` : ''}
                </div>
                ${ev.description ? `<div style="font-size:.78rem;margin-top:4px;white-space:pre-wrap">${escHtml(ev.description)}</div>` : ''}
              </div>`;
          }).join('') : `<div class="ml-empty-reader"><div style="font-size:2.4rem">📅</div><div>${mT('No events for this period.', 'Aucun événement sur cette période.')}</div></div>`}
        </div>`;
    }

    secCalendar.innerHTML = `
      <div class="ml-cal-wrap">
        <div class="ml-cal-hdr">
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn cal-prev">◀</button>
            <button type="button" class="cmd-btn cal-today">${mT('Today', 'Aujourd\'hui')}</button>
            <button type="button" class="cmd-btn cal-next">▶</button>
            <h3 style="margin:0 0 0 8px;font-size:.98rem;text-transform:capitalize">${escHtml(titleLabel)}</h3>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <button type="button" class="cmd-btn ${state.calView === 'day' ? 'primary' : ''} cal-vm" data-v="day">${mT('Day', 'Jour')}</button>
            <button type="button" class="cmd-btn ${state.calView === 'week' ? 'primary' : ''} cal-vm" data-v="week">${mT('Week', 'Semaine')}</button>
            <button type="button" class="cmd-btn ${state.calView === 'month' ? 'primary' : ''} cal-vm" data-v="month">${mT('Month', 'Mois')}</button>
            <button type="button" class="cmd-btn ${state.calView === 'year' ? 'primary' : ''} cal-vm" data-v="year">${mT('Year', 'Année')}</button>
            <button type="button" class="cmd-btn ${state.calView === 'agenda' ? 'primary' : ''} cal-vm" data-v="agenda">${mT('Agenda', 'Agenda')}</button>
            <button type="button" class="cmd-btn cal-ai-nl" title="${mT('Create event with AI (natural language)', 'Créer un événement en langage naturel (IA)')}">✨</button>
            <button type="button" class="cmd-btn cal-ai-brief" title="${mT('AI Briefing & conflict check', 'Briefing IA & conflits d\'horaires')}">🧠</button>
            <button type="button" class="cmd-btn cal-print" title="${mT('Print', 'Imprimer')}">🖨️</button>
            <button type="button" class="cmd-btn primary cal-new">➕ ${mT('Event', 'Événement')}</button>
          </div>
        </div>
        ${bodyHtml}
      </div>`;

    // Scroll timeline to configured work start hour (default 07:30)
    const tScroll = secCalendar.querySelector('.cal-time-scroll');
    const scrollHr = Math.max(0, Math.min(20, (prefs && prefs.calWorkStartHour !== undefined) ? (Number(prefs.calWorkStartHour) - 0.5) : 7.5));
    if (tScroll) tScroll.scrollTop = scrollHr * 44;

    // Navigation buttons
    const stepDate = (dir) => {
      const d = parseIsoDate(state.calSelectedDate);
      if (state.calView === 'day') d.setDate(d.getDate() + dir);
      else if (state.calView === 'week') d.setDate(d.getDate() + 7 * dir);
      else if (state.calView === 'year') d.setFullYear(d.getFullYear() + dir);
      else d.setMonth(d.getMonth() + dir);
      state.calSelectedDate = toIsoDate(d);
      state.calYear = d.getFullYear();
      state.calMonth = d.getMonth();
      renderSidebar(ctx); renderWorkspace(ctx);
    };
    secCalendar.querySelector('.cal-prev').onclick = () => stepDate(-1);
    secCalendar.querySelector('.cal-next').onclick = () => stepDate(1);
    secCalendar.querySelector('.cal-today').onclick = () => {
      const t = new Date();
      state.calSelectedDate = toIsoDate(t);
      state.calYear = t.getFullYear();
      state.calMonth = t.getMonth();
      renderSidebar(ctx); renderWorkspace(ctx);
    };
    secCalendar.querySelectorAll('.cal-vm').forEach(btn => btn.onclick = () => {
      state.calView = btn.dataset.v;
      renderWorkspace(ctx);
    });
    secCalendar.querySelector('.cal-ai-nl').onclick = () => openAiNaturalLanguageEvent(ctx);
    secCalendar.querySelector('.cal-ai-brief').onclick = () => openAiBriefing(ctx);
    secCalendar.querySelector('.cal-new').onclick = () => openEventModal(ctx, null, state.calSelectedDate);
    secCalendar.querySelector('.cal-print').onclick = () => {
      const aStart = new Date(state.calYear, state.calMonth, 1);
      const aEnd = new Date(state.calYear, state.calMonth + 1, 0);
      const pItems = buildVisibleItems(state, toIsoDate(aStart), toIsoDate(aEnd)).sort((a, b) => String(a.start_dt).localeCompare(String(b.start_dt)));
      const pf = document.createElement('iframe');
      pf.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
      pf.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Calendrier IsrBox</title><style>body{font-family:Segoe UI,Arial,sans-serif;padding:20px;font-size:12px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}th{background:#f1f5f9}</style></head><body><h2>Calendrier IsrBox — ${escHtml(titleLabel)}</h2><table><thead><tr><th>Début</th><th>Fin</th><th>Événement</th><th>Lieu</th></tr></thead><tbody>${pItems.map(e => `<tr><td>${escHtml(String(e.start_dt).replace('T', ' '))}</td><td>${escHtml(String(e.end_dt || '').replace('T', ' '))}</td><td>${escHtml(e.title)}</td><td>${escHtml(e.location || '')}</td></tr>`).join('')}</tbody></table></body></html>`;
      document.body.appendChild(pf);
      pf.onload = () => { try { pf.contentWindow.focus(); pf.contentWindow.print(); } catch (_) {} setTimeout(() => pf.remove(), 60000); };
    };

    // Jump to Day view from Year view or "+more"
    secCalendar.querySelectorAll('[data-jump-day]').forEach(el => el.onclick = (e) => {
      e.stopPropagation();
      const iso = el.dataset.jumpDay;
      if (!iso) return;
      state.calSelectedDate = iso;
      const d = parseIsoDate(iso);
      state.calYear = d.getFullYear(); state.calMonth = d.getMonth();
      state.calView = 'day';
      renderSidebar(ctx); renderWorkspace(ctx);
    });

    // Click empty cell / hour slot to create event
    secCalendar.querySelectorAll('.ml-cal-cell').forEach(cell => {
      cell.onclick = (e) => {
        if (e.target.closest('[data-ek],[data-jump-day]')) return;
        openEventModal(ctx, null, cell.dataset.cdate);
      };
      cell.addEventListener('dragover', (e) => { if (!_draggedEvId) return; e.preventDefault(); cell.classList.add('cal-drop-over'); });
      cell.addEventListener('dragleave', () => cell.classList.remove('cal-drop-over'));
      cell.addEventListener('drop', async (e) => {
        e.preventDefault(); cell.classList.remove('cal-drop-over');
        const eid = _draggedEvId || e.dataTransfer.getData('application/x-isrcal-eid');
        _draggedEvId = null;
        if (!eid) return;
        const r = await ctx.mailApi('event_move', { event_id: eid, start_dt: cell.dataset.cdate });
        if (r.ok) { await ctx.reloadEvents(); showToast(mT('Event moved!', 'Événement déplacé !'), 'ok'); }
      });
    });

    secCalendar.querySelectorAll('.cal-hour-slot').forEach(slot => {
      slot.onclick = () => openEventModal(ctx, null, slot.dataset.slotDate, Number(slot.dataset.slotHr || 9));
      slot.addEventListener('dragover', (e) => { if (!_draggedEvId) return; e.preventDefault(); slot.classList.add('cal-drop-over'); });
      slot.addEventListener('dragleave', () => slot.classList.remove('cal-drop-over'));
      slot.addEventListener('drop', async (e) => {
        e.preventDefault(); slot.classList.remove('cal-drop-over');
        const eid = _draggedEvId || e.dataTransfer.getData('application/x-isrcal-eid');
        _draggedEvId = null;
        if (!eid) return;
        const ns = `${slot.dataset.slotDate}T${pad2(Number(slot.dataset.slotHr || 9))}:00`;
        const r = await ctx.mailApi('event_move', { event_id: eid, start_dt: ns });
        if (r.ok) { await ctx.reloadEvents(); showToast(mT('Event moved!', 'Événement déplacé !'), 'ok'); }
      });
    });

    secCalendar.querySelectorAll('[data-drop-date]').forEach(ad => {
      ad.addEventListener('dragover', (e) => { if (!_draggedEvId) return; e.preventDefault(); ad.classList.add('cal-drop-over'); });
      ad.addEventListener('dragleave', () => ad.classList.remove('cal-drop-over'));
      ad.addEventListener('drop', async (e) => {
        e.preventDefault(); ad.classList.remove('cal-drop-over');
        const eid = _draggedEvId || e.dataTransfer.getData('application/x-isrcal-eid');
        _draggedEvId = null;
        if (!eid) return;
        const r = await ctx.mailApi('event_move', { event_id: eid, start_dt: ad.dataset.dropDate });
        if (r.ok) { await ctx.reloadEvents(); showToast(mT('Event moved!', 'Événement déplacé !'), 'ok'); }
      });
    });

    // Click, drag, and right-click on event pills/blocks
    secCalendar.querySelectorAll('[data-ek]').forEach(el => {
      const evObj = renderedItemsMap.get(el.dataset.ek);
      if (!evObj) return;
      el.onclick = (e) => {
        e.stopPropagation();
        if (evObj._kind === 'birthday') { showToast(evObj.title, 'info'); return; }
        if (evObj._kind === 'task' && evObj.taskObj) { openTaskModal(ctx, evObj.taskObj); return; }
        openEventModal(ctx, evObj);
      };
      el.addEventListener('contextmenu', (e) => {
        e.preventDefault(); e.stopPropagation();
        openEventContextMenu(ctx, evObj, e.clientX, e.clientY);
      });
      if (!evObj.readonly_shared && evObj._kind !== 'birthday' && evObj._kind !== 'task') {
        el.addEventListener('dragstart', (e) => {
          _draggedEvId = String(evObj.id);
          try { e.dataTransfer.setData('application/x-isrcal-eid', String(evObj.id)); } catch (_) {}
          e.dataTransfer.effectAllowed = 'move';
          el.classList.add('ct-dragging');
        });
        el.addEventListener('dragend', () => {
          _draggedEvId = null;
          el.classList.remove('ct-dragging');
          secCalendar.querySelectorAll('.cal-drop-over').forEach(x => x.classList.remove('cal-drop-over'));
        });
      }
    });
  }

  /* ==================== DESKTOP BACKGROUND REMINDER WATCHER ==================== */
  function initReminderWatcher() {
    if (typeof CSRF_TOKEN === 'undefined' || !CSRF_TOKEN) return;
    let _lastPollAt = 0;
    const poll = async (force = false) => {
      if (!force && document.visibilityState === 'hidden') return;
      _lastPollAt = Date.now();
      try {
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', 'calendar_reminders');
        const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
        const d = await r.json();
        if (!d || !d.ok || !Array.isArray(d.reminders)) return;
        let seen = {};
        try { seen = JSON.parse(sessionStorage.getItem('isrbox_cal_rem_seen') || '{}'); } catch (_) {}
        let changed = false;
        d.reminders.forEach(rem => {
          if (seen[rem.key]) return;
          seen[rem.key] = Date.now();
          changed = true;
          const whenTxt = rem.mins_left <= 1 ? mT('starting now!', 'commence maintenant !') : mT(`in ${rem.mins_left} min`, `dans ${rem.mins_left} min`);
          const bodyTxt = `${rem.title} (${whenTxt})${rem.location ? ' · ' + rem.location : ''}`;
          const dnd = typeof window.isIsrDndEnabled === 'function' && window.isIsrDndEnabled();
          if (typeof window.pushIsrNotification === 'function') {
            window.pushIsrNotification({
              app: 'calendar',
              title: mT('Calendar Reminder', 'Rappel Agenda', 'Recordatorio'),
              body: bodyTxt,
              level: 'info',
              onClick: () => typeof openCalendarWindow === 'function' && openCalendarWindow(),
            });
          } else if (typeof showToast === 'function') {
            showToast(`🔔 ${bodyTxt}`, 'info');
          }
          if (!dnd && window.IsrMailExtras && typeof window.IsrMailExtras.playMailChime === 'function') {
            window.IsrMailExtras.playMailChime();
          }
        });
        if (changed) {
          try { sessionStorage.setItem('isrbox_cal_rem_seen', JSON.stringify(seen)); } catch (_) {}
        }
      } catch (_) {}
    };
    setTimeout(() => poll(false), 8000);
    setInterval(() => poll(false), 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (Date.now() - _lastPollAt) >= 20000) {
        poll(true);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initReminderWatcher);
  } else {
    initReminderWatcher();
  }

  window.IsrCalendarPro = {
    renderSidebar,
    renderWorkspace,
    openEventModal,
    openTaskModal,
    openCalDavModal,
    expandRecurringEvents,
    exportEventsIcsRich,
    parseIcsRich,
    initReminderWatcher
  };
})();
