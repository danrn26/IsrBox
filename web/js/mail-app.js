/* Dedicated IsrMail PIM Suite (Evolution-style Mail, Contacts & Calendar + Unified Configuration + Floating Rich Compose Window) */
(function () {
  const U = () => window.EditorUtils;
  const mT = (en, fr, es) => U().t(en, fr, es);

  const MAIL_PRESETS = {
    gmail: { label: 'Gmail', imap_host: 'imap.gmail.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_security: 'ssl', hint: mT('Requires a Google App Password (2FA enabled).', 'Nécessite un mot de passe d\'application Google (2FA activé).') },
    outlook: { label: 'Outlook / Office 365', imap_host: 'outlook.office365.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_security: 'starttls', hint: mT('Enable IMAP and use an App Password if 2FA is active.', 'Activez IMAP et utilisez un mot de passe d\'application si la 2FA est active.') },
    icloud: { label: 'iCloud Mail', imap_host: 'imap.mail.me.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.mail.me.com', smtp_port: 587, smtp_security: 'starttls', hint: mT('Requires an Apple app-specific password.', 'Nécessite un mot de passe spécifique pour app Apple.') },
    ovh: { label: 'OVH Mail', imap_host: 'ssl0.ovh.net', imap_port: 993, imap_security: 'ssl', smtp_host: 'ssl0.ovh.net', smtp_port: 465, smtp_security: 'ssl', hint: '' },
    infomaniak: { label: 'Infomaniak', imap_host: 'mail.infomaniak.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'mail.infomaniak.com', smtp_port: 465, smtp_security: 'ssl', hint: '' },
    yahoo: { label: 'Yahoo Mail', imap_host: 'imap.mail.yahoo.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, smtp_security: 'ssl', hint: mT('Requires a Yahoo App Password.', 'Nécessite un mot de passe d\'application Yahoo.') },
    custom: { label: 'Custom Email (config-v1.1.xml)', imap_host: '', imap_port: 993, imap_security: 'ssl', smtp_host: '', smtp_port: 465, smtp_security: 'ssl', hint: mT('Enter your email address to automatically discover IMAP/SMTP settings via config-v1.1.xml.', 'Saisissez votre adresse email pour détecter automatiquement les serveurs IMAP/SMTP via config-v1.1.xml.') }
  };

  const EVENT_COLORS = {
    blue: { hex: '#3b82f6', label: () => mT('Work / Default', 'Travail / Défaut') },
    green: { hex: '#22c55e', label: () => mT('Personal', 'Personnel') },
    amber: { hex: '#f59e0b', label: () => mT('Reminder', 'Rappel') },
    red: { hex: '#ef4444', label: () => mT('Urgent / Important', 'Urgent / Important') },
    purple: { hex: '#a855f7', label: () => mT('Family / Event', 'Famille / Événement') }
  };

  const QUICK_EMOJIS = ['😊', '👍', '🙏', '🎉', '✅', '❤️', '🔥', '📌', '📅', '📎', '⚠️', '💡', '🚀', '👋', '🤝', '⭐'];

  async function mailApi(action, fields = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && v !== null) fd.append(k, v);
    }
    const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
    return await r.json();
  }

  function folderIcon(role) {
    return ({ inbox: '📥', sent: '📤', drafts: '📝', trash: '🗑️', junk: '🚫', archive: '📦' }[role]) || '📁';
  }

  function senderNameOnly(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/^"?([^"<]+)"?\s*</);
    if (m && m[1].trim()) return m[1].trim();
    return s.replace(/[<>]/g, '') || '?';
  }

  function extractEmailOnly(raw) {
    const m = String(raw || '').match(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/);
    return m ? m[0] : String(raw || '').trim();
  }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function toIsoDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }

  function sanitizeMailHtml(rawHtml, allowRemoteImages) {
    let blockedRemote = 0;
    try {
      const clean = U().sanitizeHtml(rawHtml);
      const doc = new DOMParser().parseFromString(clean, 'text/html');
      doc.querySelectorAll('a[href]').forEach(a => {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      });
      if (!allowRemoteImages) {
        const isRemoteUrl = (u) => /^(?:https?:\/\/|\/\/)/i.test(String(u || '').trim());
        doc.querySelectorAll('[srcset],[poster],[background]').forEach(el => {
          ['srcset', 'poster', 'background'].forEach(attr => {
            if (el.hasAttribute(attr)) {
              el.removeAttribute(attr);
              blockedRemote++;
            }
          });
        });
        doc.querySelectorAll('[style]').forEach(el => {
          const st = el.getAttribute('style') || '';
          if (/url\s*\(/i.test(st)) {
            el.setAttribute('style', st.replace(/url\s*\([^)]*\)/gi, 'none'));
            blockedRemote++;
          }
        });
        doc.querySelectorAll('img[src]').forEach(img => {
          const src = (img.getAttribute('src') || '').trim();
          if (isRemoteUrl(src)) {
            blockedRemote++;
            img.removeAttribute('src');
            img.setAttribute('alt', (img.getAttribute('alt') || 'Image') + ' [blocked]');
            img.style.border = '1px dashed #9ca3af';
            img.style.padding = '4px 8px';
            img.style.display = 'inline-block';
          }
        });
      }
      return { html: doc.body.innerHTML, blockedRemote };
    } catch (e) {
      return { html: escHtml(rawHtml || ''), blockedRemote: 0 };
    }
  }

  function getAccountIdentities(acc) {
    if (!acc) return [];
    const displayName = (acc.display_name || acc.label || '').trim();
    const list = [{ email: acc.email_address, name: displayName, primary: true }];
    const seen = new Set([String(acc.email_address || '').toLowerCase()]);
    String(acc.aliases || '').split(/[,;\r\n]+/).forEach(al => {
      const c = al.trim();
      if (c && c.includes('@') && !seen.has(c.toLowerCase())) {
        seen.add(c.toLowerCase());
        list.push({ email: c, name: displayName, primary: false });
      }
    });
    return list;
  }

  function exportContactsVcf(contacts) {
    const cards = (contacts || []).map(c => [
      'BEGIN:VCARD',
      'VERSION:3.0',
      `FN:${(c.name || '').replace(/\r?\n/g, ' ')}`,
      `EMAIL:${(c.email || '').replace(/\r?\n/g, '')}`,
      c.phone ? `TEL:${c.phone.replace(/\r?\n/g, '')}` : '',
      c.company ? `ORG:${c.company.replace(/\r?\n/g, ' ')}` : '',
      c.category ? `CATEGORIES:${c.category.replace(/\r?\n/g, ' ')}` : '',
      c.birthday ? `BDAY:${c.birthday}` : '',
      c.notes ? `NOTE:${c.notes.replace(/\r?\n/g, '\\n')}` : '',
      'END:VCARD'
    ].filter(Boolean).join('\r\n'));
    return cards.join('\r\n');
  }

  function parseVcfText(text) {
    const out = [];
    const blocks = String(text || '').split(/BEGIN:VCARD/i).slice(1);
    blocks.forEach(blk => {
      const getVal = (key) => {
        const m = blk.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'im'));
        return m ? m[1].trim() : '';
      };
      const email = getVal('EMAIL');
      if (!email || !email.includes('@')) return;
      out.push({
        name: getVal('FN') || email.split('@')[0],
        email,
        phone: getVal('TEL'),
        company: getVal('ORG'),
        category: getVal('CATEGORIES'),
        birthday: getVal('BDAY').slice(0, 10),
        notes: getVal('NOTE').replace(/\\n/g, '\n')
      });
    });
    return out;
  }

  function exportEventsIcs(events) {
    const fmt = (dt, allDay) => {
      if (allDay) return String(dt || '').slice(0, 10).replace(/-/g, '');
      return String(dt || '').replace(/[-:]/g, '').replace(' ', 'T').slice(0, 15).padEnd(15, '0');
    };
    const items = (events || []).map(ev => [
      'BEGIN:VEVENT',
      `UID:isrmail-${ev.id}@isrbox`,
      `SUMMARY:${(ev.title || '').replace(/\r?\n/g, ' ')}`,
      ev.all_day ? `DTSTART;VALUE=DATE:${fmt(ev.start_dt, true)}` : `DTSTART:${fmt(ev.start_dt, false)}`,
      ev.all_day ? `DTEND;VALUE=DATE:${fmt(ev.end_dt || ev.start_dt, true)}` : `DTEND:${fmt(ev.end_dt || ev.start_dt, false)}`,
      ev.location ? `LOCATION:${ev.location.replace(/\r?\n/g, ' ')}` : '',
      ev.description ? `DESCRIPTION:${ev.description.replace(/\r?\n/g, '\\n')}` : '',
      'END:VEVENT'
    ].filter(Boolean).join('\r\n'));
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//IsrBox//IsrMail//EN', ...items, 'END:VCALENDAR'].join('\r\n');
  }

  function parseIcsText(text) {
    const out = [];
    const blocks = String(text || '').split(/BEGIN:VEVENT/i).slice(1);
    const parseDt = (raw) => {
      const m = String(raw || '').match(/(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/);
      if (!m) return { val: '', allDay: false };
      if (!m[4]) return { val: `${m[1]}-${m[2]}-${m[3]}`, allDay: true };
      return { val: `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`, allDay: false };
    };
    blocks.forEach(blk => {
      const getVal = (key) => {
        const m = blk.match(new RegExp(`^${key}(?:;[^:]*)?:(.*)$`, 'im'));
        return m ? m[1].trim() : '';
      };
      const title = getVal('SUMMARY');
      const st = parseDt(getVal('DTSTART'));
      const en = parseDt(getVal('DTEND'));
      if (!title || !st.val) return;
      out.push({
        title,
        start_dt: st.val,
        end_dt: en.val || st.val,
        all_day: st.allDay,
        location: getVal('LOCATION'),
        category: 'blue',
        description: getVal('DESCRIPTION').replace(/\\n/g, '\n')
      });
    });
    return out;
  }

  function openMailWindow() {
    const meta = createOSWindow({
      title: mT('Mail', 'Messagerie'),
      icon: '📧',
      width: 1260,
      height: 760,
      type: 'mail',
      singletonKey: 'isrmail_main'
    });
    if (meta.bodyEl.hasChildNodes()) return meta;

    const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
    const prefsKey = 'isrmail_prefs_' + userKey;
    const defaultPrefs = {
      refreshSec: 60,
      pageSize: 30,
      allowRemoteByDefault: false,
      weekStart: 1, // 1 = Monday, 0 = Sunday
      composeFontSize: 15
    };
    let prefs = Object.assign({}, defaultPrefs);
    try {
      const rawP = localStorage.getItem(prefsKey);
      if (rawP) prefs = Object.assign(prefs, JSON.parse(rawP));
    } catch (e) {}

    function savePrefs() {
      try { localStorage.setItem(prefsKey, JSON.stringify(prefs)); } catch (e) {}
    }

    const now = new Date();
    const state = {
      section: 'mail', // 'mail' | 'contacts' | 'calendar'
      accounts: [],
      accountId: null,
      contacts: [],
      contactCat: 'all',
      contactSearch: '',
      activeContactId: null,
      events: [],
      calYear: now.getFullYear(),
      calMonth: now.getMonth(), // 0-11
      calView: 'month', // 'month' | 'agenda'
      calCatFilter: 'all',
      folders: [],
      folder: 'INBOX',
      page: 1,
      total: 0,
      query: '',
      filter: 'all',
      messages: [],
      selectedUids: new Set(),
      currentMsg: null,
      allowRemoteImgs: !!prefs.allowRemoteByDefault,
      showPlainText: false,
      busy: false,
      lastInboxUnseen: null,
      lastSyncAt: ''
    };

    meta.bodyEl.innerHTML = `
      <div class="ml-wrap">
        <!-- Unified Clean Top Bar -->
        <div class="np-toolbar ml-topbar">
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary ml-primary-cta">✉️ ${mT('New Message', 'Nouveau message')}</button>
            <select class="ml-acc-sel" style="width:auto;min-width:190px;max-width:260px;padding:4px 8px;font-size:.8rem"></select>
            <button type="button" class="cmd-btn ml-refresh" title="${mT('Refresh', 'Actualiser')}">🔄</button>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <input type="text" class="ml-search-in" placeholder="🔍 ${mT('Search (/)...', 'Rechercher (/)...')}" style="width:210px;padding:4px 8px;font-size:.8rem">
            <button type="button" class="cmd-btn ml-search-go">${mT('Go', 'OK')}</button>
            <button type="button" class="cmd-btn ml-config-btn" title="${mT('Accounts & Settings', 'Comptes & Paramètres')}">⚙️ ${mT('Configuration', 'Configuration')}</button>
            <span class="ml-sync-led-box" title="${mT('Sync status', 'État de synchronisation')}">
              <span class="ml-led ok"></span>
            </span>
          </div>
        </div>

        <!-- Evolution-Style Workspace -->
        <div class="ml-workspace">
          <!-- Left Sidebar: Contextual Pane + Evolution Category Switcher -->
          <div class="ml-folders-col">
            <div class="ml-side-dynamic"></div>
            <div class="ml-evo-switcher">
              <button type="button" class="ml-evo-btn active" data-sec="mail">
                <span>📧 ${mT('Mail', 'Courrier')}</span>
                <span class="ml-evo-mail-badge" style="display:none"></span>
              </button>
              <button type="button" class="ml-evo-btn" data-sec="contacts">
                <span>📇 ${mT('Contacts', 'Contacts')}</span>
                <span class="ml-evo-ct-badge">0</span>
              </button>
              <button type="button" class="ml-evo-btn" data-sec="calendar">
                <span>📅 ${mT('Calendar', 'Calendrier')}</span>
                <span class="ml-evo-ev-badge">0</span>
              </button>
              <div class="ml-side-status">
                <span class="ml-led ml-side-led ok"></span>
                <span class="ml-side-sync-txt">${mT('Ready', 'Prêt')}</span>
              </div>
            </div>
          </div>

          <!-- Right Main Content Area (switches between Mail / Contacts / Calendar) -->
          <div class="ml-main-area">
            <!-- Section 1: Mail 2-pane (List + Reader) -->
            <div class="ml-sec-mail" style="display:flex;flex:1;min-width:0;min-height:0">
              <div class="ml-list-col">
                <div class="ml-list-bar">
                  <div class="win-cmd-group">
                    <input type="checkbox" class="ml-sel-all" title="${mT('Select all', 'Tout sélectionner')}">
                    <button type="button" class="cmd-btn ml-flt primary" data-f="all">${mT('All', 'Tous')}</button>
                    <button type="button" class="cmd-btn ml-flt" data-f="unread">${mT('Unread', 'Non lus')}</button>
                    <button type="button" class="cmd-btn ml-flt" data-f="starred" title="${mT('Starred', 'Favoris')}">⭐</button>
                    <button type="button" class="cmd-btn ml-flt" data-f="attachments" title="${mT('With attachments', 'Avec pièces jointes')}">📎</button>
                  </div>
                  <div class="win-cmd-group" style="margin-left:auto">
                    <button type="button" class="cmd-btn ml-mark-all-read" title="${mT('Mark folder as read', 'Tout marquer lu')}">✓✓</button>
                    <button type="button" class="cmd-btn ml-empty-folder" style="display:none" title="${mT('Empty Trash / Spam', 'Vider le dossier')}">🧹</button>
                  </div>
                </div>
                <div class="ml-bulk-strip" style="display:none">
                  <span class="ml-bulk-cnt" style="font-size:.74rem;font-weight:600">0</span>
                  <div class="win-cmd-group" style="margin-left:auto">
                    <button type="button" class="cmd-btn ml-bulk" data-op="mark_read" title="${mT('Mark read', 'Lu')}">✓</button>
                    <button type="button" class="cmd-btn ml-bulk" data-op="mark_unread" title="${mT('Mark unread', 'Non lu')}">✉️</button>
                    <button type="button" class="cmd-btn ml-bulk" data-op="star" title="${mT('Star', 'Favori')}">⭐</button>
                    <button type="button" class="cmd-btn ml-bulk" data-op="move" title="${mT('Move', 'Déplacer')}">📁</button>
                    <button type="button" class="cmd-btn ml-bulk" data-op="delete" title="${mT('Delete', 'Supprimer')}">🗑️</button>
                  </div>
                </div>
                <div class="ml-msg-list"></div>
                <div class="ml-pager">
                  <button type="button" class="cmd-btn ml-prev-p">◀</button>
                  <span class="ml-page-lbl">0</span>
                  <button type="button" class="cmd-btn ml-next-p">▶</button>
                </div>
              </div>
              <div class="ml-reader-col">
                <div class="ml-empty-reader">
                  <div style="font-size:2.6rem;margin-bottom:8px">📧</div>
                  <div style="font-weight:600">${mT('Select a message to read', 'Sélectionnez un message à lire')}</div>
                  <small style="color:var(--win-muted)">${mT('Configure accounts & settings in ⚙️ Configuration', 'Configurez vos comptes et préférences dans ⚙️ Configuration')}</small>
                </div>
              </div>
            </div>

            <!-- Section 2: Contacts Workspace -->
            <div class="ml-sec-contacts" style="display:none;flex:1;min-width:0;min-height:0"></div>

            <!-- Section 3: Calendar Workspace -->
            <div class="ml-sec-calendar" style="display:none;flex:1;min-width:0;min-height:0"></div>
          </div>
        </div>
      </div>
    `;

    const b = meta.bodyEl;
    const primaryCta = b.querySelector('.ml-primary-cta');
    const accSel = b.querySelector('.ml-acc-sel');
    const topLedBox = b.querySelector('.ml-sync-led-box');
    const topLed = topLedBox.querySelector('.ml-led');
    const sideLed = b.querySelector('.ml-side-led');
    const sideSyncTxt = b.querySelector('.ml-side-sync-txt');
    const sideDynamic = b.querySelector('.ml-side-dynamic');
    const secMail = b.querySelector('.ml-sec-mail');
    const secContacts = b.querySelector('.ml-sec-contacts');
    const secCalendar = b.querySelector('.ml-sec-calendar');
    const msgListEl = b.querySelector('.ml-msg-list');
    const readerCol = b.querySelector('.ml-reader-col');
    const searchIn = b.querySelector('.ml-search-in');
    const selAllCb = b.querySelector('.ml-sel-all');
    const bulkStrip = b.querySelector('.ml-bulk-strip');
    const bulkCntEl = b.querySelector('.ml-bulk-cnt');
    const emptyFolderBtn = b.querySelector('.ml-empty-folder');
    const pageLbl = b.querySelector('.ml-page-lbl');
    const evoMailBadge = b.querySelector('.ml-evo-mail-badge');
    const evoCtBadge = b.querySelector('.ml-evo-ct-badge');
    const evoEvBadge = b.querySelector('.ml-evo-ev-badge');

    function setSyncState(mode, errMsg = '') {
      state.busy = (mode === 'syncing');
      [topLed, sideLed].forEach(led => {
        led.classList.remove('ok', 'syncing', 'err');
        led.classList.add(mode === 'syncing' ? 'syncing' : (mode === 'err' ? 'err' : 'ok'));
      });
      if (mode === 'syncing') {
        const msg = mT('Syncing...', 'Synchro...');
        sideSyncTxt.textContent = msg;
        topLedBox.title = msg;
      } else if (mode === 'err') {
        sideSyncTxt.textContent = mT('Error', 'Erreur');
        topLedBox.title = errMsg || mT('Sync error', 'Erreur synchro');
      } else {
        state.lastSyncAt = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const msg = `${mT('Synced', 'Synchro')} ${state.lastSyncAt}`;
        sideSyncTxt.textContent = msg;
        topLedBox.title = msg;
      }
    }

    function updateEvoBadges() {
      const inbox = state.folders.find(f => f.role === 'inbox');
      const unseen = inbox ? (inbox.unseen || 0) : 0;
      if (unseen > 0) {
        evoMailBadge.textContent = String(unseen);
        evoMailBadge.style.display = 'inline-block';
      } else {
        evoMailBadge.style.display = 'none';
      }
      evoCtBadge.textContent = String(state.contacts.length);
      evoEvBadge.textContent = String(state.events.length);
      if (meta.titleEl) {
        const secLbl = state.section === 'contacts'
          ? mT('Contacts', 'Contacts')
          : (state.section === 'calendar' ? mT('Calendar', 'Calendrier') : mT('Mail', 'Messagerie'));
        meta.titleEl.textContent = `${secLbl}${state.section === 'mail' && unseen > 0 ? ` (${unseen})` : ''}`;
      }
    }

    function updateBulkBar() {
      const n = state.selectedUids.size;
      bulkStrip.style.display = n > 0 ? 'flex' : 'none';
      bulkCntEl.textContent = `${n} ${mT('selected', 'sélectionné(s)')}`;
      selAllCb.checked = state.messages.length > 0 && n === state.messages.length;
    }

    function updateFolderRoleButtons() {
      const curF = state.folders.find(f => f.name === state.folder);
      emptyFolderBtn.style.display = Boolean(curF && (curF.role === 'trash' || curF.role === 'junk')) ? 'inline-flex' : 'none';
    }

    function renderAccountsSelect() {
      if (!state.accounts.length) {
        accSel.innerHTML = `<option value="">${mT('No account configured', 'Aucun compte configuré')}</option>`;
        return;
      }
      accSel.innerHTML = state.accounts.map(a =>
        `<option value="${a.id}" ${String(a.id) === String(state.accountId) ? 'selected' : ''}>${escHtml(a.label || a.email_address)} (${escHtml(a.email_address)})</option>`
      ).join('');
    }

    function switchSection(sec) {
      state.section = sec;
      b.querySelectorAll('.ml-evo-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.sec === sec));
      secMail.style.display = sec === 'mail' ? 'flex' : 'none';
      secContacts.style.display = sec === 'contacts' ? 'flex' : 'none';
      secCalendar.style.display = sec === 'calendar' ? 'flex' : 'none';
      accSel.style.display = sec === 'mail' ? 'inline-block' : 'none';

      if (sec === 'mail') {
        primaryCta.textContent = '✉️ ' + mT('New Message', 'Nouveau message');
        searchIn.placeholder = '🔍 ' + mT('Search mail (/)...', 'Rechercher mail (/)...');
        searchIn.value = state.query;
      } else if (sec === 'contacts') {
        primaryCta.textContent = '➕ ' + mT('New Contact', 'Nouveau contact');
        searchIn.placeholder = '🔍 ' + mT('Search contacts...', 'Rechercher contacts...');
        searchIn.value = state.contactSearch;
      } else {
        primaryCta.textContent = '➕ ' + mT('New Event', 'Nouvel événement');
        searchIn.placeholder = '🔍 ' + mT('Search events...', 'Rechercher événements...');
        searchIn.value = '';
      }

      renderLeftSidebar();
      if (sec === 'contacts') renderContactsWorkspace();
      if (sec === 'calendar') renderCalendarWorkspace();
      updateEvoBadges();
    }

    function renderLeftSidebar() {
      if (state.section === 'mail') {
        updateFolderRoleButtons();
        const rows = state.folders.length
          ? state.folders.map(f => `
              <div class="ml-folder-row ${f.name === state.folder ? 'active' : ''}" data-fn="${escHtml(f.name)}">
                <span class="ml-folder-lbl">${folderIcon(f.role)} ${escHtml(f.display)}</span>
                ${f.unseen > 0 ? `<span class="ml-badge">${f.unseen}</span>` : ''}
              </div>`).join('')
          : `<div style="padding:10px;color:var(--win-muted);font-size:.78rem">${mT('No folders', 'Aucun dossier')}</div>`;
        sideDynamic.innerHTML = `
          <div class="ml-folders-list">${rows}</div>
          <div style="padding:6px 8px;border-top:1px solid var(--win-border)">
            <button type="button" class="btn-win sec ml-new-folder" style="width:100%;font-size:.74rem">➕ ${mT('New Folder', 'Nouveau dossier')}</button>
          </div>`;
        sideDynamic.querySelectorAll('.ml-folder-row').forEach(row => {
          row.onclick = () => {
            state.folder = row.dataset.fn;
            state.page = 1;
            state.selectedUids.clear();
            renderLeftSidebar();
            loadMessages(false);
          };
        });
        sideDynamic.querySelector('.ml-new-folder').onclick = async () => {
          if (!state.accountId) return;
          const fname = (prompt(mT('New folder name:', 'Nom du nouveau dossier :')) || '').trim();
          if (!fname) return;
          const res = await mailApi('folder_create', { account_id: state.accountId, folder_name: fname });
          if (res.ok) { state.folders = res.folders || state.folders; renderLeftSidebar(); showToast(mT('Folder created!', 'Dossier créé !'), 'ok'); }
          else showToast(res.error || 'Error', 'err');
        };
      } else if (state.section === 'contacts') {
        const cats = new Set(['Personnel', 'Travail', 'Famille']);
        state.contacts.forEach(c => { if (c.category && c.category.trim()) cats.add(c.category.trim()); });
        const catItems = [
          { key: 'all', lbl: '📇 ' + mT('All contacts', 'Tous les contacts'), cnt: state.contacts.length },
          ...Array.from(cats).map(cat => ({
            key: cat,
            lbl: '🏷️ ' + cat,
            cnt: state.contacts.filter(c => (c.category || '').trim().toLowerCase() === cat.toLowerCase()).length
          }))
        ];
        sideDynamic.innerHTML = `
          <div class="ml-folders-list">
            <div style="font-size:.72rem;font-weight:700;color:var(--win-muted);padding:4px 6px;text-transform:uppercase">${mT('Groups', 'Groupes')}</div>
            ${catItems.map(it => `
              <div class="ml-folder-row ${state.contactCat === it.key ? 'active' : ''}" data-cc="${escHtml(it.key)}">
                <span class="ml-folder-lbl">${escHtml(it.lbl)}</span>
                <span class="ml-count-pill">${it.cnt}</span>
              </div>`).join('')}
          </div>
          <div style="padding:6px 8px;border-top:1px solid var(--win-border);display:flex;flex-direction:column;gap:4px">
            <button type="button" class="btn-win sec ml-ct-imp-btn" style="width:100%;font-size:.73rem">📥 ${mT('Import vCard (.vcf)', 'Importer .vcf')}</button>
            <input type="file" class="ml-ct-imp-inp" accept=".vcf,.vcard" style="display:none">
            <button type="button" class="btn-win sec ml-ct-exp-btn" style="width:100%;font-size:.73rem">📤 ${mT('Export vCard (.vcf)', 'Exporter .vcf')}</button>
          </div>`;
        sideDynamic.querySelectorAll('[data-cc]').forEach(row => row.onclick = () => {
          state.contactCat = row.dataset.cc;
          renderLeftSidebar();
          renderContactsWorkspace();
        });
        const impInp = sideDynamic.querySelector('.ml-ct-imp-inp');
        sideDynamic.querySelector('.ml-ct-imp-btn').onclick = () => impInp.click();
        impInp.onchange = async (e) => {
          const f = e.target.files[0]; if (!f) return;
          const text = await f.text();
          const parsed = parseVcfText(text);
          let okCount = 0;
          for (const ct of parsed) {
            const r = await mailApi('contact_save', { payload: JSON.stringify(ct) });
            if (r.ok) okCount++;
          }
          impInp.value = '';
          await loadContacts();
          renderLeftSidebar();
          renderContactsWorkspace();
          showToast(mT(`Imported ${okCount} contact(s)!`, `${okCount} contact(s) importé(s) !`, `¡${okCount} contacto(s) importado(s)!`), 'ok');
        };
        sideDynamic.querySelector('.ml-ct-exp-btn').onclick = () => {
          U().downloadBlob(exportContactsVcf(state.contacts), 'isrbox-contacts.vcf', 'text/vcard;charset=utf-8');
        };
      } else {
        const todayIso = toIsoDate(new Date());
        const upcoming = state.events.filter(ev => String(ev.end_dt || ev.start_dt) >= todayIso).slice(0, 6);
        sideDynamic.innerHTML = `
          <div class="ml-folders-list">
            <div style="font-size:.72rem;font-weight:700;color:var(--win-muted);padding:4px 6px;text-transform:uppercase">${mT('Categories', 'Catégories')}</div>
            <div class="ml-folder-row ${state.calCatFilter === 'all' ? 'active' : ''}" data-ec="all">
              <span>📅 ${mT('All calendars', 'Tous les agendas')}</span>
              <span class="ml-count-pill">${state.events.length}</span>
            </div>
            ${Object.entries(EVENT_COLORS).map(([k, cfg]) => `
              <div class="ml-folder-row ${state.calCatFilter === k ? 'active' : ''}" data-ec="${k}">
                <span style="display:flex;align-items:center;gap:6px"><span style="width:9px;height:9px;border-radius:50%;background:${cfg.hex};display:inline-block"></span> ${escHtml(cfg.label())}</span>
                <span class="ml-count-pill">${state.events.filter(e => e.category === k).length}</span>
              </div>`).join('')}
            <div style="font-size:.72rem;font-weight:700;color:var(--win-muted);padding:10px 6px 4px;text-transform:uppercase">${mT('Upcoming', 'À venir')}</div>
            ${upcoming.length
              ? upcoming.map(ev => `
                  <div class="ml-up-item" data-eid="${ev.id}" style="border-left:3px solid ${(EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex}">
                    <div style="font-weight:600;font-size:.76rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(ev.title)}</div>
                    <small style="font-size:.69rem;color:var(--win-muted)">${escHtml(String(ev.start_dt).replace('T', ' '))}</small>
                  </div>`).join('')
              : `<div style="padding:6px;font-size:.74rem;color:var(--win-muted)">${mT('No upcoming events.', 'Aucun événement à venir.')}</div>`}
          </div>
          <div style="padding:6px 8px;border-top:1px solid var(--win-border);display:flex;flex-direction:column;gap:4px">
            <button type="button" class="btn-win sec ml-ev-imp-btn" style="width:100%;font-size:.73rem">📥 ${mT('Import iCal (.ics)', 'Importer .ics')}</button>
            <input type="file" class="ml-ev-imp-inp" accept=".ics" style="display:none">
            <button type="button" class="btn-win sec ml-ev-exp-btn" style="width:100%;font-size:.73rem">📤 ${mT('Export iCal (.ics)', 'Exporter .ics')}</button>
          </div>`;
        sideDynamic.querySelectorAll('[data-ec]').forEach(row => row.onclick = () => {
          state.calCatFilter = row.dataset.ec;
          renderLeftSidebar();
          renderCalendarWorkspace();
        });
        sideDynamic.querySelectorAll('.ml-up-item').forEach(el => el.onclick = () => {
          const ev = state.events.find(x => String(x.id) === el.dataset.eid);
          if (ev) openEventModal(ev);
        });
        const impInp = sideDynamic.querySelector('.ml-ev-imp-inp');
        sideDynamic.querySelector('.ml-ev-imp-btn').onclick = () => impInp.click();
        impInp.onchange = async (e) => {
          const f = e.target.files[0]; if (!f) return;
          const parsed = parseIcsText(await f.text());
          let okCount = 0;
          for (const ev of parsed) {
            const r = await mailApi('event_save', { payload: JSON.stringify(ev) });
            if (r.ok) okCount++;
          }
          impInp.value = '';
          await loadEvents();
          renderLeftSidebar();
          renderCalendarWorkspace();
          showToast(mT(`Imported ${okCount} event(s)!`, `${okCount} événement(s) importé(s) !`, `¡${okCount} evento(s) importado(s)!`), 'ok');
        };
        sideDynamic.querySelector('.ml-ev-exp-btn').onclick = () => {
          U().downloadBlob(exportEventsIcs(state.events), 'isrbox-calendar.ics', 'text/calendar;charset=utf-8');
        };
      }
    }

    /* ==================== CONTACTS WORKSPACE (EVOLUTION STYLE) ==================== */
    function renderContactsWorkspace(editNew = false) {
      const q = (state.contactSearch || '').trim().toLowerCase();
      const filtered = state.contacts.filter(c => {
        if (state.contactCat !== 'all' && (c.category || '').trim().toLowerCase() !== state.contactCat.toLowerCase()) return false;
        if (!q) return true;
        return (c.name || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q) ||
               (c.company || '').toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q);
      });

      const active = editNew
        ? { id: null, name: '', email: '', phone: '', company: '', category: state.contactCat !== 'all' ? state.contactCat : 'Personnel', birthday: '', notes: '' }
        : (filtered.find(c => String(c.id) === String(state.activeContactId)) || filtered[0] || null);
      if (active && active.id) state.activeContactId = active.id;

      secContacts.innerHTML = `
        <div class="ml-list-col" style="width:330px">
          <div class="ml-list-bar" style="justify-content:space-between">
            <strong style="font-size:.82rem">📇 ${mT('Contacts', 'Contacts')} (${filtered.length})</strong>
            <button type="button" class="cmd-btn primary ml-ct-new">➕ ${mT('New', 'Nouveau')}</button>
          </div>
          <div class="ml-msg-list">
            ${filtered.length
              ? filtered.map(c => {
                  const init = (c.name || c.email || '?')[0].toUpperCase();
                  return `
                    <div class="ml-msg-row ${!editNew && active && String(active.id) === String(c.id) ? 'active' : ''}" data-cid="${c.id}">
                      <div class="ml-avatar">${escHtml(init)}</div>
                      <div class="ml-msg-meta">
                        <div class="ml-msg-top">
                          <span class="ml-msg-from" style="font-weight:600">${escHtml(c.name)}</span>
                          ${c.category ? `<span class="ml-count-pill">${escHtml(c.category)}</span>` : ''}
                        </div>
                        <div class="ml-msg-subj">${escHtml(c.email)}${c.company ? ' · ' + escHtml(c.company) : ''}</div>
                      </div>
                    </div>`;
                }).join('')
              : `<div style="padding:20px;text-align:center;color:var(--win-muted);font-size:.82rem">${mT('No contacts found.', 'Aucun contact trouvé.')}</div>`}
          </div>
        </div>
        <div class="ml-reader-col" style="padding:18px 24px;overflow-y:auto">
          ${active ? `
            <div style="max-width:640px">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:14px">
                <div style="display:flex;align-items:center;gap:12px">
                  <div class="ml-avatar" style="width:46px;height:46px;font-size:1.25rem">${escHtml((active.name || active.email || '+')[0].toUpperCase())}</div>
                  <div>
                    <h3 style="margin:0">${active.id ? escHtml(active.name) : mT('New Contact', 'Nouveau contact')}</h3>
                    <small style="color:var(--win-muted)">${escHtml(active.email || mT('Fill contact details below', 'Remplissez la fiche contact'))}</small>
                  </div>
                </div>
                ${active.id ? `
                  <div class="win-cmd-group">
                    <button type="button" class="btn-win ml-ct-send-mail">✉️ ${mT('Send Email', 'Écrire un mail')}</button>
                    <button type="button" class="btn-win danger ml-ct-delete">🗑️</button>
                  </div>` : ''}
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
                <label class="ep-fld">${mT('Full Name', 'Nom complet')}<input type="text" id="ct-f-name" value="${escHtml(active.name)}"></label>
                <label class="ep-fld">${mT('Email Address', 'Adresse email')}<input type="email" id="ct-f-email" value="${escHtml(active.email)}" required></label>
                <label class="ep-fld">${mT('Phone', 'Téléphone')}<input type="text" id="ct-f-phone" value="${escHtml(active.phone || '')}" placeholder="+33 ..."></label>
                <label class="ep-fld">${mT('Company / Organization', 'Société / Organisation')}<input type="text" id="ct-f-comp" value="${escHtml(active.company || '')}"></label>
                <label class="ep-fld">${mT('Group / Category', 'Groupe / Catégorie')}<input type="text" id="ct-f-cat" list="ct-cat-dl" value="${escHtml(active.category || '')}" placeholder="Personnel, Travail..."><datalist id="ct-cat-dl"><option value="Personnel"><option value="Travail"><option value="Famille"></datalist></label>
                <label class="ep-fld">${mT('Birthday', 'Anniversaire')}<input type="date" id="ct-f-bday" value="${escHtml(active.birthday || '')}"></label>
              </div>
              <label class="ep-fld" style="margin-bottom:12px">${mT('Notes', 'Notes')}<textarea id="ct-f-notes" rows="4">${escHtml(active.notes || '')}</textarea></label>
              <div class="act-row">
                <button type="button" class="btn-win" id="ct-f-save">💾 ${mT('Save Contact', 'Enregistrer le contact')}</button>
              </div>
            </div>
          ` : `
            <div class="ml-empty-reader">
              <div style="font-size:2.4rem">📇</div>
              <div style="margin-bottom:10px">${mT('Select a contact or create a new one', 'Sélectionnez un contact ou créez-en un')}</div>
              <button type="button" class="btn-win ml-ct-new-empty">➕ ${mT('New Contact', 'Nouveau contact')}</button>
            </div>`}
        </div>`;

      secContacts.querySelector('.ml-ct-new').onclick = () => renderContactsWorkspace(true);
      const emptyBtn = secContacts.querySelector('.ml-ct-new-empty');
      if (emptyBtn) emptyBtn.onclick = () => renderContactsWorkspace(true);
      secContacts.querySelectorAll('[data-cid]').forEach(row => row.onclick = () => {
        state.activeContactId = row.dataset.cid;
        renderContactsWorkspace(false);
      });
      if (active) {
        const sendBtn = secContacts.querySelector('.ml-ct-send-mail');
        if (sendBtn) sendBtn.onclick = () => openComposeWindow({ to: active.email });
        const delBtn = secContacts.querySelector('.ml-ct-delete');
        if (delBtn) delBtn.onclick = async () => {
          if (!confirm(mT(`Delete "${active.name}"?`, `Supprimer « ${active.name} » ?`, `¿Eliminar «${active.name}»?`))) return;
          const res = await mailApi('contact_delete', { contact_id: active.id });
          if (res.ok) {
            state.activeContactId = null;
            await loadContacts();
            renderLeftSidebar();
            renderContactsWorkspace(false);
            showToast(mT('Contact deleted', 'Contact supprimé'), 'ok');
          }
        };
        secContacts.querySelector('#ct-f-save').onclick = async () => {
          const payload = {
            id: active.id || null,
            name: secContacts.querySelector('#ct-f-name').value.trim(),
            email: secContacts.querySelector('#ct-f-email').value.trim(),
            phone: secContacts.querySelector('#ct-f-phone').value.trim(),
            company: secContacts.querySelector('#ct-f-comp').value.trim(),
            category: secContacts.querySelector('#ct-f-cat').value.trim(),
            birthday: secContacts.querySelector('#ct-f-bday').value.trim(),
            notes: secContacts.querySelector('#ct-f-notes').value.trim()
          };
          const res = await mailApi('contact_save', { payload: JSON.stringify(payload) });
          if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
          state.activeContactId = res.id;
          await loadContacts();
          renderLeftSidebar();
          renderContactsWorkspace(false);
          showToast(mT('Contact saved!', 'Contact enregistré !'), 'ok');
        };
      }
    }

    /* ==================== CALENDAR WORKSPACE (EVOLUTION STYLE) ==================== */
    function openEventModal(ev = null, defaultDate = '') {
      const old = document.getElementById('ml-event-modal');
      if (old) old.remove();

      const dStr = defaultDate || toIsoDate(new Date());
      const eObj = ev || { id: null, title: '', start_dt: dStr + 'T09:00', end_dt: dStr + 'T10:00', all_day: 0, location: '', category: 'blue', description: '' };
      const stVal = eObj.all_day ? String(eObj.start_dt).slice(0, 10) : (String(eObj.start_dt).includes('T') ? String(eObj.start_dt).slice(0, 16) : String(eObj.start_dt).slice(0, 10) + 'T09:00');
      const enVal = eObj.all_day ? String(eObj.end_dt || eObj.start_dt).slice(0, 10) : (String(eObj.end_dt || '').includes('T') ? String(eObj.end_dt).slice(0, 16) : stVal);

      const modal = document.createElement('div');
      modal.id = 'ml-event-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:540px;width:94vw">
          <h3>📅 ${eObj.id ? mT('Edit Event', 'Modifier l\'événement') : mT('New Event', 'Nouvel événement')}</h3>
          <div style="display:flex;flex-direction:column;gap:8px">
            <label class="ep-fld">${mT('Title', 'Titre')}<input type="text" id="ev-title" value="${escHtml(eObj.title)}" required></label>
            <label style="display:flex;align-items:center;gap:6px;font-size:.8rem"><input type="checkbox" id="ev-allday" ${eObj.all_day ? 'checked' : ''}> ${mT('All-day event', 'Toute la journée')}</label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label class="ep-fld">${mT('Start', 'Début')}<input type="${eObj.all_day ? 'date' : 'datetime-local'}" id="ev-start" value="${escHtml(stVal)}"></label>
              <label class="ep-fld">${mT('End', 'Fin')}<input type="${eObj.all_day ? 'date' : 'datetime-local'}" id="ev-end" value="${escHtml(enVal)}"></label>
            </div>
            <div style="display:grid;grid-template-columns:2fr 1fr;gap:8px">
              <label class="ep-fld">${mT('Location', 'Lieu')}<input type="text" id="ev-loc" value="${escHtml(eObj.location || '')}" placeholder="${mT('Room, Zoom, Address...', 'Salle, Visio, Adresse...')}"></label>
              <label class="ep-fld">${mT('Category', 'Catégorie')}<select id="ev-cat">${Object.entries(EVENT_COLORS).map(([k, c]) => `<option value="${k}" ${eObj.category === k ? 'selected' : ''}>${escHtml(c.label())}</option>`).join('')}</select></label>
            </div>
            <label class="ep-fld">${mT('Description', 'Description')}<textarea id="ev-desc" rows="3">${escHtml(eObj.description || '')}</textarea></label>
          </div>
          <div class="act-row" style="justify-content:space-between;margin-top:12px">
            <div class="win-cmd-group">
              ${eObj.id ? `<button type="button" class="btn-win danger" id="ev-del">🗑️</button>` : ''}
              <button type="button" class="btn-win sec" id="ev-invite" title="${mT('Send invitation by email', 'Inviter par mail')}">✉️ ${mT('Invite', 'Inviter')}</button>
            </div>
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec" id="ev-cancel">${mT('Cancel', 'Annuler')}</button>
              <button type="button" class="btn-win" id="ev-save">💾 ${mT('Save', 'Enregistrer')}</button>
            </div>
          </div>
        </div>`;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      const adCb = modal.querySelector('#ev-allday');
      const stInp = modal.querySelector('#ev-start');
      const enInp = modal.querySelector('#ev-end');
      adCb.onchange = () => {
        if (adCb.checked) {
          stInp.type = 'date'; enInp.type = 'date';
          stInp.value = (stInp.value || dStr).slice(0, 10);
          enInp.value = (enInp.value || stInp.value).slice(0, 10);
        } else {
          stInp.type = 'datetime-local'; enInp.type = 'datetime-local';
          stInp.value = (stInp.value || dStr).slice(0, 10) + 'T09:00';
          enInp.value = (enInp.value || dStr).slice(0, 10) + 'T10:00';
        }
      };

      modal.querySelector('#ev-cancel').onclick = () => modal.remove();
      modal.querySelector('#ev-invite').onclick = () => {
        const t = modal.querySelector('#ev-title').value.trim() || mT('Invitation', 'Invitation');
        const loc = modal.querySelector('#ev-loc').value.trim();
        const desc = modal.querySelector('#ev-desc').value.trim();
        const html = `<p><strong>📅 ${escHtml(t)}</strong></p><p>${mT('When:', 'Quand :')} ${escHtml(stInp.value.replace('T', ' '))} → ${escHtml(enInp.value.replace('T', ' '))}${loc ? `<br>${mT('Where:', 'Lieu :')} ${escHtml(loc)}` : ''}</p>${desc ? `<p>${escHtml(desc).replace(/\n/g, '<br>')}</p>` : ''}`;
        modal.remove();
        openComposeWindow({ subject: `${mT('Invitation:', 'Invitation :')} ${t}`, bodyHtml: html });
      };
      const delBtn = modal.querySelector('#ev-del');
      if (delBtn) delBtn.onclick = async () => {
        if (!confirm(mT('Delete this event?', 'Supprimer cet événement ?'))) return;
        const res = await mailApi('event_delete', { event_id: eObj.id });
        if (res.ok) { modal.remove(); await loadEvents(); renderLeftSidebar(); renderCalendarWorkspace(); showToast(mT('Event deleted', 'Événement supprimé'), 'ok'); }
      };
      modal.querySelector('#ev-save').onclick = async () => {
        const payload = {
          id: eObj.id || null,
          title: modal.querySelector('#ev-title').value.trim(),
          start_dt: stInp.value,
          end_dt: enInp.value || stInp.value,
          all_day: adCb.checked,
          location: modal.querySelector('#ev-loc').value.trim(),
          category: modal.querySelector('#ev-cat').value,
          description: modal.querySelector('#ev-desc').value.trim()
        };
        const res = await mailApi('event_save', { payload: JSON.stringify(payload) });
        if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
        modal.remove();
        await loadEvents();
        renderLeftSidebar();
        renderCalendarWorkspace();
        showToast(mT('Event saved!', 'Événement enregistré !'), 'ok');
      };
    }

    function renderCalendarWorkspace() {
      const locale = (typeof getUILocale === 'function') ? getUILocale() : ((typeof currentLang !== 'undefined' && currentLang === 'en') ? 'en-US' : 'fr-FR');
      const monthDate = new Date(state.calYear, state.calMonth, 1);
      const monthTitle = monthDate.toLocaleDateString(locale, { month: 'long', year: 'numeric' });
      const todayIso = toIsoDate(new Date());
      const cq = String(state.calSearch || '').trim().toLowerCase();
      const visEvents = state.events.filter(ev => {
        if (state.calCatFilter !== 'all' && ev.category !== state.calCatFilter) return false;
        if (cq && !`${ev.title || ''} ${ev.location || ''} ${ev.description || ''}`.toLowerCase().includes(cq)) return false;
        return true;
      });

      const dayNamesMon = locale.startsWith('fr')
        ? ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']
        : locale.startsWith('es')
          ? ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']
          : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
      const dayNamesSun = locale.startsWith('fr')
        ? ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']
        : locale.startsWith('es')
          ? ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
          : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      const headers = prefs.weekStart === 0 ? dayNamesSun : dayNamesMon;

      let bodyHtml = '';
      if (state.calView === 'month') {
        const firstDow = monthDate.getDay(); // 0=Sun..6=Sat
        const offset = prefs.weekStart === 0 ? firstDow : ((firstDow + 6) % 7);
        const startCell = new Date(state.calYear, state.calMonth, 1 - offset);
        const cells = [];
        for (let i = 0; i < 42; i++) {
          const d = new Date(startCell.getFullYear(), startCell.getMonth(), startCell.getDate() + i);
          const iso = toIsoDate(d);
          const inMonth = d.getMonth() === state.calMonth;
          const dayEvs = visEvents.filter(ev => {
            const s = String(ev.start_dt).slice(0, 10);
            const e = String(ev.end_dt || ev.start_dt).slice(0, 10);
            return iso >= s && iso <= e;
          });
          cells.push(`
            <div class="ml-cal-cell ${inMonth ? '' : 'other'} ${iso === todayIso ? 'today' : ''}" data-day="${iso}">
              <div class="ml-cal-day-num">${d.getDate()}</div>
              <div class="ml-cal-ev-wrap">
                ${dayEvs.slice(0, 3).map(ev => {
                  const col = (EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex;
                  const tm = !ev.all_day && String(ev.start_dt).includes('T') ? String(ev.start_dt).slice(11, 16) + ' ' : '';
                  return `<div class="ml-cal-chip" data-eid="${ev.id}" style="background:${col}" title="${escHtml(ev.title)}">${escHtml(tm + ev.title)}</div>`;
                }).join('')}
                ${dayEvs.length > 3 ? `<div style="font-size:.66rem;color:var(--win-muted)">+${dayEvs.length - 3}</div>` : ''}
              </div>
            </div>`);
        }
        bodyHtml = `
          <div class="ml-cal-grid-head">${headers.map(h => `<div>${h}</div>`).join('')}</div>
          <div class="ml-cal-grid">${cells.join('')}</div>`;
      } else {
        bodyHtml = `
          <div style="flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px">
            ${visEvents.length
              ? visEvents.map(ev => {
                  const col = (EVENT_COLORS[ev.category] || EVENT_COLORS.blue).hex;
                  return `
                    <div class="ml-agenda-row" data-eid="${ev.id}" style="border-left:4px solid ${col}">
                      <div>
                        <div style="font-weight:700;font-size:.9rem">${escHtml(ev.title)}</div>
                        <div style="font-size:.78rem;color:var(--win-muted)">🕒 ${escHtml(String(ev.start_dt).replace('T', ' '))} → ${escHtml(String(ev.end_dt || ev.start_dt).replace('T', ' '))}${ev.location ? ' · 📍 ' + escHtml(ev.location) : ''}</div>
                        ${ev.description ? `<div style="font-size:.8rem;margin-top:4px">${escHtml(ev.description)}</div>` : ''}
                      </div>
                      <button type="button" class="cmd-btn">✏️</button>
                    </div>`;
                }).join('')
              : `<div class="ml-empty-reader"><div style="font-size:2.2rem">📅</div><div>${mT('No events scheduled.', 'Aucun événement planifié.')}</div></div>`}
          </div>`;
      }

      secCalendar.innerHTML = `
        <div style="display:flex;flex-direction:column;flex:1;min-width:0;min-height:0">
          <div class="ml-cal-bar">
            <div class="win-cmd-group">
              <button type="button" class="cmd-btn ml-cal-prev">◀</button>
              <button type="button" class="cmd-btn ml-cal-today">${mT('Today', 'Aujourd\'hui')}</button>
              <button type="button" class="cmd-btn ml-cal-next">▶</button>
              <strong style="margin-left:8px;text-transform:capitalize;font-size:.96rem">${escHtml(monthTitle)}</strong>
            </div>
            <div class="win-cmd-group" style="margin-left:auto">
              <button type="button" class="cmd-btn ml-cal-vm ${state.calView === 'month' ? 'primary' : ''}" data-cv="month">🗓️ ${mT('Month', 'Mois')}</button>
              <button type="button" class="cmd-btn ml-cal-vm ${state.calView === 'agenda' ? 'primary' : ''}" data-cv="agenda">📋 ${mT('Agenda', 'Agenda')}</button>
              <button type="button" class="cmd-btn primary ml-cal-add">➕ ${mT('Event', 'Événement')}</button>
            </div>
          </div>
          ${bodyHtml}
        </div>`;

      secCalendar.querySelector('.ml-cal-prev').onclick = () => { state.calMonth--; if (state.calMonth < 0) { state.calMonth = 11; state.calYear--; } renderCalendarWorkspace(); };
      secCalendar.querySelector('.ml-cal-next').onclick = () => { state.calMonth++; if (state.calMonth > 11) { state.calMonth = 0; state.calYear++; } renderCalendarWorkspace(); };
      secCalendar.querySelector('.ml-cal-today').onclick = () => { const n = new Date(); state.calYear = n.getFullYear(); state.calMonth = n.getMonth(); renderCalendarWorkspace(); };
      secCalendar.querySelectorAll('.ml-cal-vm').forEach(btn => btn.onclick = () => { state.calView = btn.dataset.cv; renderCalendarWorkspace(); });
      secCalendar.querySelector('.ml-cal-add').onclick = () => openEventModal();
      secCalendar.querySelectorAll('.ml-cal-cell').forEach(cell => {
        cell.onclick = (e) => {
          if (e.target.closest('.ml-cal-chip')) return;
          openEventModal(null, cell.dataset.day);
        };
      });
      secCalendar.querySelectorAll('[data-eid]').forEach(el => {
        el.onclick = (e) => {
          e.stopPropagation();
          const ev = state.events.find(x => String(x.id) === el.dataset.eid);
          if (ev) openEventModal(ev);
        };
      });
    }

    /* ==================== MAIL LIST & READER ==================== */
    function renderMessages() {
      updateBulkBar();
      const totalPages = Math.max(1, Math.ceil(state.total / prefs.pageSize));
      pageLbl.textContent = `${state.page} / ${totalPages} (${state.total})`;
      if (!state.messages.length) {
        msgListEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--win-muted);font-size:.82rem">${mT('No messages in this folder.', 'Aucun message dans ce dossier.')}</div>`;
        return;
      }
      msgListEl.innerHTML = state.messages.map(m => {
        const isActive = state.currentMsg && state.currentMsg.uid === m.uid && state.currentMsg.folder === state.folder;
        const sender = senderNameOnly(m.from);
        const init = (sender[0] || '?').toUpperCase();
        return `
          <div class="ml-msg-row ${m.seen ? '' : 'unread'} ${isActive ? 'active' : ''}" data-uid="${escHtml(m.uid)}">
            <input type="checkbox" class="ml-msg-chk" data-uid="${escHtml(m.uid)}" ${state.selectedUids.has(m.uid) ? 'checked' : ''}>
            <button type="button" class="ml-star-btn ${m.starred ? 'on' : ''}" data-uid="${escHtml(m.uid)}" title="${mT('Star', 'Favori')}">${m.starred ? '★' : '☆'}</button>
            <div class="ml-avatar">${escHtml(init)}</div>
            <div class="ml-msg-meta">
              <div class="ml-msg-top">
                <span class="ml-msg-from">${m.high_priority ? '<span style="color:#ef4444" title="High priority">❗</span> ' : ''}${escHtml(sender)}</span>
                <span class="ml-msg-date">${m.has_attachments ? '📎 ' : ''}${escHtml(m.date)}</span>
              </div>
              <div class="ml-msg-subj">${m.answered ? '↩ ' : ''}${escHtml(m.subject)}</div>
            </div>
          </div>`;
      }).join('');

      msgListEl.querySelectorAll('.ml-msg-chk').forEach(chk => {
        chk.onclick = (e) => {
          e.stopPropagation();
          if (chk.checked) state.selectedUids.add(chk.dataset.uid);
          else state.selectedUids.delete(chk.dataset.uid);
          updateBulkBar();
        };
      });
      msgListEl.querySelectorAll('.ml-star-btn').forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          const uid = btn.dataset.uid;
          const m = state.messages.find(x => x.uid === uid);
          if (!m) return;
          const res = await mailApi('message_action', { account_id: state.accountId, folder: state.folder, uids: uid, op: m.starred ? 'unstar' : 'star' });
          if (res.ok) {
            m.starred = !m.starred;
            if (state.currentMsg && state.currentMsg.uid === uid) state.currentMsg.starred = m.starred;
            renderMessages();
            if (state.currentMsg && state.currentMsg.uid === uid) renderReader();
          }
        };
      });
      msgListEl.querySelectorAll('.ml-msg-row').forEach(row => {
        row.onclick = (e) => {
          if (e.target.closest('input,button')) return;
          openMessage(row.dataset.uid);
        };
      });
    }

    function openRawSourceModal(m) {
      setSyncState('syncing');
      mailApi('message_raw', { account_id: state.accountId, folder: m.folder, uid: m.uid }).then(res => {
        if (!res.ok) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); return; }
        setSyncState('ok');
        const old = document.getElementById('ml-raw-modal');
        if (old) old.remove();
        const modal = document.createElement('div');
        modal.id = 'ml-raw-modal';
        modal.className = 'win-modal-bg open';
        modal.innerHTML = `
          <div class="win-modal" style="max-width:860px;width:94vw;max-height:86vh;display:flex;flex-direction:column;gap:8px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <h3 style="margin:0">&lt;/&gt; ${mT('Raw Source (.eml)', 'Source brute (.eml)')}</h3>
              <div class="win-cmd-group">
                <a class="btn-win" href="/api/mail.php?download_eml=1&account_id=${encodeURIComponent(state.accountId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}">⬇️ .eml</a>
                <button type="button" class="btn-win sec" id="mr-close">✖</button>
              </div>
            </div>
            <pre style="flex:1;overflow:auto;margin:0;padding:12px;border-radius:6px;background:var(--win-bg);border:1px solid var(--win-border);font-family:Consolas,monospace;font-size:.76rem;white-space:pre-wrap;word-break:break-all;user-select:text">${escHtml(res.raw || '')}</pre>
          </div>`;
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
        modal.querySelector('#mr-close').onclick = () => modal.remove();
        document.body.appendChild(modal);
      });
    }

    function renderReader() {
      const m = state.currentMsg;
      if (!m) {
        readerCol.innerHTML = `<div class="ml-empty-reader"><div style="font-size:2.4rem">📧</div><div>${mT('Select a message to read', 'Sélectionnez un message à lire')}</div></div>`;
        return;
      }

      const hasHtml = Boolean(m.body_html && m.body_html.trim());
      const usePlain = state.showPlainText || !hasHtml;
      let cleanRes = { html: '', blockedRemote: 0 };
      if (!usePlain) cleanRes = sanitizeMailHtml(m.body_html, state.allowRemoteImgs);

      const attHtml = (m.attachments && m.attachments.length) ? `
        <div class="ml-att-bar">
          <div style="font-size:.76rem;font-weight:600;color:var(--win-muted)">📎 ${mT('Attachments', 'Pièces jointes')} (${m.attachments.length})</div>
          <div class="ml-att-chips">
            ${m.attachments.map(a => `
              <div class="ml-att-chip">
                <span title="${escHtml(a.filename)}">${typeof getFileIcon === 'function' ? getFileIcon(a.filename, false) : '📄'} ${escHtml(a.filename)} <small>(${typeof formatBytes === 'function' ? formatBytes(a.size) : (a.size + ' B')})</small></span>
                <a class="cmd-btn" href="/api/mail.php?download_att=1&account_id=${encodeURIComponent(state.accountId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}&part_id=${encodeURIComponent(a.part_id)}" title="${mT('Download', 'Télécharger')}">⬇️</a>
                <button type="button" class="cmd-btn ml-att-save" data-pid="${escHtml(a.part_id)}" data-fn="${escHtml(a.filename)}" title="${mT('Save to IsrBox share', 'Enregistrer sur IsrBox')}">💾</button>
              </div>`).join('')}
          </div>
        </div>` : '';

      const folderOpts = state.folders.filter(f => f.name !== m.folder).map(f => `<option value="${escHtml(f.name)}">${escHtml(f.display)}</option>`).join('');
      const fromEmail = extractEmailOnly(m.from);
      const alreadyContact = state.contacts.some(c => c.email.toLowerCase() === fromEmail.toLowerCase());

      readerCol.innerHTML = `
        <div class="ml-reader-head">
          <div class="ml-reader-actions">
            <button type="button" class="cmd-btn primary ml-reply" title="R">↩️ ${mT('Reply', 'Répondre')}</button>
            <button type="button" class="cmd-btn ml-replyall" title="A">↩️ ${mT('All', 'Tous')}</button>
            <button type="button" class="cmd-btn ml-fwd" title="F">↪️ ${mT('Fwd', 'Transf.')}</button>
            <button type="button" class="cmd-btn ml-r-ai" title="${mT('IsrBox AI: Summarize or draft a reply', 'IsrBox AI : Résumer ou rédiger une réponse')}">✨ IA</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn ml-r-star" title="S">${m.starred ? '★' : '☆'}</button>
            <button type="button" class="cmd-btn ml-r-unread" title="${mT('Mark unread (U)', 'Marquer non lu (U)')}">✉️</button>
            ${folderOpts ? `<select class="ml-r-move" style="width:auto;padding:3px 6px;font-size:.76rem"><option value="">📁 ${mT('Move...', 'Déplacer...')}</option>${folderOpts}</select>` : ''}
            <button type="button" class="cmd-btn ml-r-del" title="${mT('Delete (Del)', 'Supprimer (Suppr)')}">🗑️</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn ml-r-to-cal" title="${mT('Create calendar event from email', 'Créer un événement calendrier')}">📅+</button>
            ${hasHtml ? `<button type="button" class="cmd-btn ml-r-plain">${usePlain ? '🌐 HTML' : '📄 Text'}</button>` : ''}
            <button type="button" class="cmd-btn ml-r-raw" title="${mT('Raw source (.eml)', 'Source brute (.eml)')}">&lt;/&gt;</button>
            <a class="cmd-btn" href="/api/mail.php?download_eml=1&account_id=${encodeURIComponent(state.accountId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}" title="${mT('Download .eml', 'Télécharger .eml')}">⬇️ .eml</a>
            <button type="button" class="cmd-btn ml-r-print" title="${mT('Print', 'Imprimer')}">🖨️</button>
          </div>
          <h3 class="ml-reader-subj">${escHtml(m.subject)}</h3>
          <div class="ml-reader-meta">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span><strong>${mT('From:', 'De :')}</strong> ${escHtml(m.from)}</span>
              ${fromEmail && !alreadyContact ? `<button type="button" class="cmd-btn ml-add-sender-contact" style="padding:1px 6px;font-size:.7rem">➕ ${mT('Add contact', 'Ajouter contact')}</button>` : ''}
            </div>
            <div><strong>${mT('To:', 'À :')}</strong> ${escHtml(m.to)}</div>
            ${m.cc ? `<div><strong>Cc :</strong> ${escHtml(m.cc)}</div>` : ''}
            <div><strong>${mT('Date:', 'Date :')}</strong> ${escHtml(m.date)}</div>
          </div>
        </div>
        ${cleanRes.blockedRemote > 0 ? `
          <div class="ml-img-shield">
            <span>🛡️ ${mT(`${cleanRes.blockedRemote} remote image(s) blocked for privacy.`, `${cleanRes.blockedRemote} image(s) distante(s) bloquée(s) par sécurité.`, `${cleanRes.blockedRemote} imagen(es) remota(s) bloqueada(s) por privacidad.`)}</span>
            <button type="button" class="cmd-btn ml-load-imgs">🖼️ ${mT('Load remote images', 'Afficher les images')}</button>
          </div>` : ''}
        ${attHtml}
        <div class="ml-reader-body">
          ${usePlain
            ? `<pre class="ml-plain-body">${escHtml(m.body_text || U().stripHtmlToText(m.body_html))}</pre>`
            : `<iframe class="ml-html-frame" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`}
        </div>`;

      if (!usePlain) {
        const iframe = readerCol.querySelector('.ml-html-frame');
        iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${state.allowRemoteImgs ? ' https: http:' : ''}; style-src 'unsafe-inline';"><style>body{font-family:'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;margin:16px;word-wrap:break-word}img{max-width:100%;height:auto}blockquote{border-left:3px solid #cbd5e1;margin:8px 0;padding-left:12px;color:#475569}a{color:#2563eb}</style></head><body>${cleanRes.html}</body></html>`;
      }

      const loadImgBtn = readerCol.querySelector('.ml-load-imgs');
      if (loadImgBtn) loadImgBtn.onclick = () => { state.allowRemoteImgs = true; renderReader(); };
      const plainBtn = readerCol.querySelector('.ml-r-plain');
      if (plainBtn) plainBtn.onclick = () => { state.showPlainText = !state.showPlainText; renderReader(); };
      const addContactBtn = readerCol.querySelector('.ml-add-sender-contact');
      if (addContactBtn) {
        addContactBtn.onclick = async () => {
          const res = await mailApi('contact_save', { payload: JSON.stringify({ name: senderNameOnly(m.from), email: fromEmail }) });
          if (res.ok) { await loadContacts(); renderReader(); showToast(mT('Contact saved!', 'Contact ajouté !'), 'ok'); }
          else showToast(res.error || 'Error', 'err');
        };
      }

      readerCol.querySelector('.ml-reply').onclick = () => openComposeWindow({ mode: 'reply', msg: m });
      readerCol.querySelector('.ml-replyall').onclick = () => openComposeWindow({ mode: 'replyall', msg: m });
      readerCol.querySelector('.ml-fwd').onclick = () => openComposeWindow({ mode: 'forward', msg: m });
      const aiReadBtn = readerCol.querySelector('.ml-r-ai');
      if (aiReadBtn) {
        aiReadBtn.onclick = () => {
          if (typeof window.openAiAssistModal !== 'function') return;
          const plainMail = `From: ${m.from}\nSubject: ${m.subject}\nDate: ${m.date}\n\n${(m.body_text || U().stripHtmlToText(m.body_html) || '').slice(0, 12000)}`;
          window.openAiAssistModal({
            title: '✨ IsrBox AI — ' + (m.subject || mT('Email', 'Email')),
            sourceText: plainMail,
            defaultTask: 'mail_summarize',
            tasks: [
              { id: 'mail_summarize', ico: '📝', lbl: mT('Summarize email', 'Résumer l\'email') },
              { id: 'mail_reply',     ico: '✍️', lbl: mT('Draft reply', 'Rédiger une réponse') },
              { id: 'translate_fr',   ico: '🇫🇷', lbl: '→ FR' },
              { id: 'translate_en',   ico: '🇬🇧', lbl: '→ EN' },
              { id: 'translate_es',   ico: '🇪🇸', lbl: '→ ES' },
            ],
            applyLabel: mT('Use as reply draft', 'Utiliser comme réponse'),
            onApply: (aiText) => {
              const htmlReply = escHtml(aiText).replace(/\n/g, '<br>');
              openComposeWindow({ mode: 'reply', msg: m, bodyHtml: htmlReply });
            }
          });
        };
      }
      readerCol.querySelector('.ml-r-raw').onclick = () => openRawSourceModal(m);
      readerCol.querySelector('.ml-r-to-cal').onclick = () => {
        openEventModal({ id: null, title: m.subject, start_dt: toIsoDate(new Date()) + 'T10:00', end_dt: toIsoDate(new Date()) + 'T11:00', all_day: 0, location: '', category: 'blue', description: `From: ${m.from}\n\n${(m.body_text || U().stripHtmlToText(m.body_html)).slice(0, 600)}` });
      };
      readerCol.querySelector('.ml-r-star').onclick = async () => {
        const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: m.starred ? 'unstar' : 'star' });
        if (res.ok) {
          m.starred = !m.starred;
          const lm = state.messages.find(x => x.uid === m.uid);
          if (lm) lm.starred = m.starred;
          renderMessages(); renderReader();
        }
      };
      readerCol.querySelector('.ml-r-unread').onclick = async () => {
        const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: 'mark_unread' });
        if (res.ok) {
          const lm = state.messages.find(x => x.uid === m.uid);
          if (lm) lm.seen = false;
          renderMessages(); loadFolders(true);
          showToast(mT('Marked as unread', 'Marqué comme non lu'), 'ok');
        }
      };
      const moveSel = readerCol.querySelector('.ml-r-move');
      if (moveSel) {
        moveSel.onchange = async () => {
          const target = moveSel.value;
          if (!target) return;
          const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: 'move', target_folder: target });
          if (res.ok) { state.currentMsg = null; renderReader(); await loadFolders(true); await loadMessages(true); showToast(mT('Message moved!', 'Message déplacé !'), 'ok'); }
          else showToast(res.error || 'Error', 'err');
        };
      }
      readerCol.querySelector('.ml-r-del').onclick = async () => {
        const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: 'delete' });
        if (res.ok) { state.currentMsg = null; renderReader(); await loadFolders(true); await loadMessages(true); showToast(mT('Message deleted', 'Message supprimé'), 'ok'); }
        else showToast(res.error || 'Error', 'err');
      };
      readerCol.querySelector('.ml-r-print').onclick = () => {
        const bodyOut = usePlain ? `<pre style="white-space:pre-wrap">${escHtml(m.body_text)}</pre>` : cleanRes.html;
        const pFrame = document.createElement('iframe');
        pFrame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
        pFrame.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${state.allowRemoteImgs ? ' https: http:' : ''}; style-src 'unsafe-inline';"><title>${escHtml(m.subject)}</title></head><body style="font-family:Segoe UI,Arial,sans-serif;padding:24px"><h2>${escHtml(m.subject)}</h2><p><strong>From:</strong> ${escHtml(m.from)}<br><strong>To:</strong> ${escHtml(m.to)}<br><strong>Date:</strong> ${escHtml(m.date)}</p><hr>${bodyOut}</body></html>`;
        document.body.appendChild(pFrame);
        pFrame.onload = () => {
          try { pFrame.contentWindow.focus(); pFrame.contentWindow.print(); } catch (_) {}
          setTimeout(() => pFrame.remove(), 60000);
        };
      };
      readerCol.querySelectorAll('.ml-att-save').forEach(btn => {
        btn.onclick = () => {
          const partId = btn.dataset.pid;
          const fname = btn.dataset.fn;
          U().openServerFileModal({
            mode: 'save',
            title: '💾 ' + mT(`Save "${fname}" to IsrBox`, `Enregistrer « ${fname} » sur IsrBox`, `Guardar «${fname}» en IsrBox`),
            initialShare: 'home',
            initialRel: fname,
            placeholder: fname,
            onConfirm: async (sh, fullRel) => {
              const slash = fullRel.lastIndexOf('/');
              const relDir = slash >= 0 ? fullRel.slice(0, slash) : '';
              const res = await mailApi('attachment_save_share', { account_id: state.accountId, folder: m.folder, uid: m.uid, part_id: partId, share: sh, rel_dir: relDir });
              if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
              showToast(mT(`Saved to ${sh}/${res.rel}`, `Enregistré dans ${sh}/${res.rel}`, `Guardado en ${sh}/${res.rel}`), 'ok');
              if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            }
          });
        };
      });
    }

    /* ==================== FLOATING MOVABLE & RESIZABLE RICH COMPOSE WINDOW ==================== */
    function openComposeWindow(opts = {}) {
      if (!state.accountId) {
        showToast(mT('Configure a mail account first.', 'Configurez d\'abord un compte mail.'), 'err');
        openConfigModal('accounts');
        return;
      }
      const acc = state.accounts.find(a => String(a.id) === String(state.accountId));
      const identities = getAccountIdentities(acc);

      let toVal = opts.to || '', ccVal = '', subjVal = opts.subject || '', initHtml = opts.bodyHtml || '', inReplyTo = '';
      if (opts.msg) {
        const orig = opts.msg;
        const safeQuoteBody = orig.body_html
          ? sanitizeMailHtml(orig.body_html, state.allowRemoteImgs).html
          : escHtml(orig.body_text).replace(/\n/g, '<br>');
        const quote = `<br><br><blockquote style="border-left:3px solid #9ca3af;margin:8px 0;padding-left:10px;color:#475569"><small>${escHtml(orig.date)} — ${escHtml(orig.from)}:</small><br>${safeQuoteBody}</blockquote>`;
        if (opts.mode === 'reply' || opts.mode === 'replyall') {
          toVal = extractEmailOnly(orig.reply_to || orig.from);
          if (opts.mode === 'replyall') {
            const others = [orig.to, orig.cc].filter(Boolean).join(', ')
              .split(/[,;]/).map(extractEmailOnly)
              .filter(e => e && e.toLowerCase() !== (acc?.email_address || '').toLowerCase() && e.toLowerCase() !== toVal.toLowerCase());
            ccVal = [...new Set(others)].join(', ');
          }
          subjVal = /^re:/i.test(orig.subject) ? orig.subject : ('Re: ' + orig.subject);
          inReplyTo = orig.message_id || '';
          initHtml = `<p></p>${quote}`;
        } else if (opts.mode === 'forward') {
          subjVal = /^(fwd|tr):/i.test(orig.subject) ? orig.subject : ('Fwd: ' + orig.subject);
          initHtml = `<p></p>${quote}`;
        }
      }
      if (acc && acc.signature && acc.signature.trim()) {
        initHtml = `<p></p><p style="color:#64748b">--<br>${escHtml(acc.signature).replace(/\n/g, '<br>')}</p>` + initHtml;
      }

      const winTitle = opts.mode === 'reply'
        ? mT('Reply', 'Répondre')
        : (opts.mode === 'replyall' ? mT('Reply All', 'Répondre à tous') : (opts.mode === 'forward' ? mT('Forward', 'Transférer') : mT('New Message', 'Nouveau message')));

      const cWin = createOSWindow({
        title: subjVal ? `${winTitle} — ${subjVal}` : winTitle,
        icon: '✉️',
        width: 860,
        height: 660,
        resizable: true,
        type: 'mail_compose'
      });

      const pcFiles = [];
      const shareFiles = [];
      const contactOpts = state.contacts.map(c => `<option value="${escHtml(c.email)}">${escHtml(c.name)} (${escHtml(c.email)})</option>`).join('');
      const dlId = 'mc-dl-' + Date.now();

      cWin.bodyEl.innerHTML = `
        <div class="mc-win-wrap">
          <div class="mc-fields">
            <datalist id="${dlId}">${contactOpts}</datalist>
            <div class="mc-row">
              <label class="mc-lbl">${mT('From:', 'De :')}</label>
              <select class="mc-from-sel" style="flex:1;padding:4px 8px;font-size:.82rem">
                ${identities.map(id => `<option value="${escHtml(id.email)}" data-name="${escHtml(id.name)}">${id.name ? escHtml(`"${id.name}" <${id.email}>`) : escHtml(id.email)}${!id.primary ? ' (alias)' : ''}</option>`).join('')}
              </select>
              <select class="mc-prio" title="${mT('Priority', 'Priorité')}" style="width:120px;padding:4px 6px;font-size:.78rem">
                <option value="normal">${mT('Normal', 'Normale')}</option>
                <option value="high">🔴 ${mT('High', 'Haute')}</option>
                <option value="low">🔵 ${mT('Low', 'Basse')}</option>
              </select>
            </div>
            <div class="mc-row">
              <label class="mc-lbl">${mT('To:', 'À :')}</label>
              <input type="text" class="mc-to" list="${dlId}" value="${escHtml(toVal)}" placeholder="${mT('Recipients (comma-separated)...', 'Destinataires (séparés par des virgules)...')}" style="flex:1">
              ${state.contacts.length ? `<select class="mc-pick-ct" style="width:150px;font-size:.76rem;padding:4px 6px"><option value="">📇 ${mT('+ Contact', '+ Contact')}</option>${contactOpts}</select>` : ''}
            </div>
            <div class="mc-row">
              <label class="mc-lbl">Cc / Bcc :</label>
              <input type="text" class="mc-cc" list="${dlId}" value="${escHtml(ccVal)}" placeholder="Cc" style="flex:1">
              <input type="text" class="mc-bcc" list="${dlId}" placeholder="Bcc / Cci" style="flex:1">
            </div>
            <div class="mc-row">
              <label class="mc-lbl">${mT('Subject:', 'Objet :')}</label>
              <input type="text" class="mc-subj" value="${escHtml(subjVal)}" placeholder="${mT('Message subject...', 'Objet du message...')}" style="flex:1;font-weight:600">
            </div>
          </div>

          <!-- Rich Editorial Formatting Toolbar -->
          <div class="np-subbar mc-rich-bar">
            <button type="button" class="cmd-btn" data-mc="undo" title="${mT('Undo', 'Annuler')}">↶</button>
            <button type="button" class="cmd-btn" data-mc="redo" title="${mT('Redo', 'Rétablir')}">↷</button>
            <div class="cmd-sep"></div>
            <select class="mc-font-fam" title="${mT('Font family', 'Police')}" style="width:auto;padding:2px 5px;font-size:.75rem">
              <option value="'Segoe UI', Arial, sans-serif">Segoe UI</option>
              <option value="Arial, sans-serif">Arial</option>
              <option value="Georgia, serif">Georgia</option>
              <option value="'Times New Roman', serif">Times New Roman</option>
              <option value="Verdana, sans-serif">Verdana</option>
              <option value="'Courier New', monospace">Courier New</option>
            </select>
            <select class="mc-font-sz" title="${mT('Font size', 'Taille')}" style="width:auto;padding:2px 5px;font-size:.75rem">
              <option value="2">${mT('Small', 'Petit')}</option>
              <option value="3" selected>${mT('Normal', 'Normal')}</option>
              <option value="4">${mT('Medium', 'Moyen')}</option>
              <option value="5">${mT('Large', 'Grand')}</option>
              <option value="6">${mT('Title', 'Titre')}</option>
            </select>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" data-mc="bold" title="${mT('Bold', 'Gras')}"><b>B</b></button>
            <button type="button" class="cmd-btn" data-mc="italic" title="${mT('Italic', 'Italique')}"><i>I</i></button>
            <button type="button" class="cmd-btn" data-mc="underline" title="${mT('Underline', 'Souligné')}"><u>U</u></button>
            <button type="button" class="cmd-btn" data-mc="strikeThrough" title="${mT('Strikethrough', 'Barré')}"><s>S</s></button>
            <button type="button" class="cmd-btn" data-mc="superscript" title="${mT('Superscript', 'Exposant')}">x²</button>
            <button type="button" class="cmd-btn" data-mc="subscript" title="${mT('Subscript', 'Indice')}">x₂</button>
            <label class="cmd-btn" title="${mT('Text color', 'Couleur du texte')}" style="gap:2px;padding:2px 5px">🎨<input type="color" class="mc-fore" value="#1a1a1a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
            <label class="cmd-btn" title="${mT('Highlight color', 'Surlignage')}" style="gap:2px;padding:2px 5px">🖍️<input type="color" class="mc-hilite" value="#fef08a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" data-mblk="H1" title="H1">H1</button>
            <button type="button" class="cmd-btn" data-mblk="H2" title="H2">H2</button>
            <button type="button" class="cmd-btn" data-mblk="P" title="P">P</button>
            <button type="button" class="cmd-btn" data-mblk="BLOCKQUOTE" title="${mT('Quote', 'Citation')}">❝</button>
            <button type="button" class="cmd-btn" data-mblk="PRE" title="${mT('Code block', 'Bloc code')}">&lt;/&gt;</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" data-mc="justifyLeft" title="${mT('Align left', 'Gauche')}">⬅</button>
            <button type="button" class="cmd-btn" data-mc="justifyCenter" title="${mT('Center', 'Centrer')}">⬌</button>
            <button type="button" class="cmd-btn" data-mc="justifyRight" title="${mT('Align right', 'Droite')}">➡</button>
            <button type="button" class="cmd-btn" data-mc="justifyFull" title="${mT('Justify', 'Justifier')}">☰</button>
            <button type="button" class="cmd-btn" data-mc="insertUnorderedList" title="${mT('Bullets', 'Puces')}">•</button>
            <button type="button" class="cmd-btn" data-mc="insertOrderedList" title="${mT('Numbered', 'Numérotée')}">1.</button>
            <button type="button" class="cmd-btn" data-mc="outdent" title="${mT('Outdent', 'Diminuer retrait')}">⇤</button>
            <button type="button" class="cmd-btn" data-mc="indent" title="${mT('Indent', 'Augmenter retrait')}">⇥</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn mc-ins-img" title="${mT('Insert inline image', 'Insérer une image')}">🖼️</button>
            <input type="file" class="mc-img-inp" accept="image/*" style="display:none">
            <button type="button" class="cmd-btn mc-ins-tbl" title="${mT('Insert table', 'Insérer un tableau')}">▦</button>
            <button type="button" class="cmd-btn mc-ins-link" title="${mT('Insert link', 'Insérer un lien')}">🔗</button>
            <button type="button" class="cmd-btn" data-mc="insertHorizontalRule" title="${mT('Horizontal line', 'Ligne')}">―</button>
            <select class="mc-emoji-sel" title="${mT('Insert emoji', 'Insérer un émoji')}" style="width:auto;padding:2px 4px;font-size:.78rem">
              <option value="">😊</option>
              ${QUICK_EMOJIS.map(em => `<option value="${em}">${em}</option>`).join('')}
            </select>
            <button type="button" class="cmd-btn" data-mc="removeFormat" title="${mT('Clear formatting', 'Effacer le formatage')}">🧹</button>
          </div>

          <!-- Attachments Strip -->
          <div class="mc-att-strip">
            <button type="button" class="cmd-btn mc-att-pc">📎 ${mT('Attach PC', 'Joindre PC')}</button>
            <input type="file" class="mc-att-inp" multiple style="display:none">
            <button type="button" class="cmd-btn mc-att-share">📁 ${mT('Attach IsrBox', 'Joindre IsrBox')}</button>
            <div class="mc-att-list" style="display:flex;flex-wrap:wrap;gap:5px;flex:1"></div>
          </div>

          <!-- Resizable Rich Editor Body -->
          <div class="mc-editor" contenteditable="true" style="font-size:${prefs.composeFontSize || 15}px">${initHtml}</div>

          <!-- Compose Footer Actions -->
          <div class="mc-footer">
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec mc-draft">💾 ${mT('Save Draft', 'Brouillon')}</button>
              <button type="button" class="btn-win sec mc-ai-btn" title="${mT('IsrBox AI: Polish, fix or draft email', 'IsrBox AI : Peaufiner, corriger ou rédiger cet email')}">✨ IA</button>
            </div>
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec mc-cancel">${mT('Discard', 'Fermer')}</button>
              <button type="button" class="btn-win mc-send">📤 ${mT('Send', 'Envoyer')}</button>
            </div>
          </div>
        </div>`;

      const cw = cWin.bodyEl;
      const bodyEl = cw.querySelector('.mc-editor');
      const toInp = cw.querySelector('.mc-to');
      const subjInp = cw.querySelector('.mc-subj');
      const attListEl = cw.querySelector('.mc-att-list');
      const fromSel = cw.querySelector('.mc-from-sel');

      let savedRange = null;
      const saveSel = () => {
        const s = window.getSelection();
        if (s && s.rangeCount > 0 && bodyEl.contains(s.anchorNode)) savedRange = s.getRangeAt(0).cloneRange();
      };
      const restoreSel = () => {
        bodyEl.focus();
        if (savedRange) { const s = window.getSelection(); s.removeAllRanges(); s.addRange(savedRange); }
      };
      bodyEl.addEventListener('mouseup', saveSel);
      bodyEl.addEventListener('keyup', saveSel);

      subjInp.addEventListener('input', () => {
        if (cWin.titleEl) cWin.titleEl.textContent = subjInp.value.trim() ? `${winTitle} — ${subjInp.value.trim()}` : winTitle;
      });

      const pickCt = cw.querySelector('.mc-pick-ct');
      if (pickCt) {
        pickCt.onchange = () => {
          const em = pickCt.value; pickCt.value = '';
          if (!em) return;
          toInp.value = toInp.value.trim() ? (toInp.value.trim().replace(/,\s*$/, '') + ', ' + em) : em;
        };
      }

      function renderComposeAtts() {
        const chips = [];
        pcFiles.forEach((f, idx) => chips.push(`<span class="tag">📎 ${escHtml(f.name)} <button type="button" class="mc-rm-pc" data-i="${idx}" style="background:none;border:none;color:inherit;cursor:pointer">×</button></span>`));
        shareFiles.forEach((sf, idx) => chips.push(`<span class="tag">📁 ${escHtml(sf.name)} <button type="button" class="mc-rm-sh" data-i="${idx}" style="background:none;border:none;color:inherit;cursor:pointer">×</button></span>`));
        attListEl.innerHTML = chips.join('');
        attListEl.querySelectorAll('.mc-rm-pc').forEach(btn => btn.onclick = () => { pcFiles.splice(parseInt(btn.dataset.i, 10), 1); renderComposeAtts(); });
        attListEl.querySelectorAll('.mc-rm-sh').forEach(btn => btn.onclick = () => { shareFiles.splice(parseInt(btn.dataset.i, 10), 1); renderComposeAtts(); });
      }

      // Rich bar bindings
      cw.querySelectorAll('[data-mc]').forEach(btn => btn.onclick = () => { restoreSel(); document.execCommand(btn.dataset.mc, false, null); });
      cw.querySelectorAll('[data-mblk]').forEach(btn => btn.onclick = () => { restoreSel(); document.execCommand('formatBlock', false, btn.dataset.mblk); });
      cw.querySelector('.mc-font-fam').onchange = (e) => { restoreSel(); document.execCommand('fontName', false, e.target.value); };
      cw.querySelector('.mc-font-sz').onchange = (e) => { restoreSel(); document.execCommand('fontSize', false, e.target.value); };
      cw.querySelector('.mc-fore').oninput = (e) => { restoreSel(); document.execCommand('foreColor', false, e.target.value); };
      cw.querySelector('.mc-hilite').oninput = (e) => { restoreSel(); if (!document.execCommand('hiliteColor', false, e.target.value)) document.execCommand('backColor', false, e.target.value); };
      cw.querySelector('.mc-emoji-sel').onchange = (e) => {
        const em = e.target.value; e.target.value = '';
        if (!em) return;
        restoreSel(); document.execCommand('insertText', false, em);
      };
      const imgInp = cw.querySelector('.mc-img-inp');
      cw.querySelector('.mc-ins-img').onclick = () => { saveSel(); imgInp.click(); };
      imgInp.onchange = (e) => {
        const f = e.target.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { restoreSel(); document.execCommand('insertHTML', false, `<img src="${rd.result}" style="max-width:100%;height:auto;border-radius:4px;margin:4px 0"/>`); };
        rd.readAsDataURL(f);
        imgInp.value = '';
      };
      cw.querySelector('.mc-ins-tbl').onclick = () => {
        saveSel();
        const dim = prompt(mT('Table dimensions (rows x cols, e.g. 3x3):', 'Dimensions du tableau (lignes x colonnes, ex : 3x3) :'), '3x3');
        if (!dim) return;
        const m = dim.match(/(\d+)\s*[xX×,]\s*(\d+)/);
        const rows = Math.max(1, Math.min(15, parseInt(m ? m[1] : 3, 10)));
        const cols = Math.max(1, Math.min(10, parseInt(m ? m[2] : 3, 10)));
        let html = '<table style="border-collapse:collapse;width:100%;margin:8px 0"><tbody>';
        for (let r = 0; r < rows; r++) {
          html += '<tr>';
          for (let c = 0; c < cols; c++) {
            const tag = r === 0 ? 'th' : 'td';
            html += `<${tag} style="border:1px solid #cbd5e1;padding:6px 8px;${r === 0 ? 'background:#f1f5f9;font-weight:600' : ''}">${r === 0 ? 'Col ' + (c + 1) : '&nbsp;'}</${tag}>`;
          }
          html += '</tr>';
        }
        html += '</tbody></table><p></p>';
        restoreSel(); document.execCommand('insertHTML', false, html);
      };
      cw.querySelector('.mc-ins-link').onclick = () => {
        saveSel();
        const u = (prompt('URL (https://...):', 'https://') || '').trim();
        if (!/^(?:https?:\/\/|mailto:)/i.test(u)) return;
        restoreSel();
        const sel = window.getSelection();
        if (sel && sel.toString().trim()) document.execCommand('createLink', false, u);
        else {
          const lbl = prompt(mT('Link text:', 'Texte du lien :'), u) || u;
          document.execCommand('insertHTML', false, `<a href="${escHtml(u)}" target="_blank" rel="noopener">${escHtml(lbl)}</a>`);
        }
      };

      const attInp = cw.querySelector('.mc-att-inp');
      cw.querySelector('.mc-att-pc').onclick = () => attInp.click();
      attInp.onchange = (e) => { for (const f of e.target.files) pcFiles.push(f); attInp.value = ''; renderComposeAtts(); };
      cw.querySelector('.mc-att-share').onclick = () => {
        U().openServerFileModal({
          mode: 'open',
          title: '📁 ' + mT('Attach file from IsrBox', 'Joindre un fichier depuis IsrBox'),
          initialShare: 'home',
          onConfirm: (sh, rel, name) => { shareFiles.push({ share: sh, rel, name }); renderComposeAtts(); }
        });
      };

      const closeCompose = () => { cWin.el.querySelector('.act-close')?.click(); };

      async function submitCompose(isDraft) {
        const sendBtn = cw.querySelector('.mc-send');
        const draftBtn = cw.querySelector('.mc-draft');
        sendBtn.disabled = draftBtn.disabled = true;
        setSyncState('syncing');
        const selOpt = fromSel.options[fromSel.selectedIndex];
        const payload = {
          from_email: fromSel.value,
          from_name: selOpt ? (selOpt.dataset.name || '') : '',
          to: toInp.value.trim(),
          cc: cw.querySelector('.mc-cc').value.trim(),
          bcc: cw.querySelector('.mc-bcc').value.trim(),
          subject: subjInp.value.trim(),
          priority: cw.querySelector('.mc-prio').value,
          body_html: U().sanitizeHtml(bodyEl.innerHTML),
          body_text: bodyEl.innerText || '',
          in_reply_to: inReplyTo,
          share_attachments: shareFiles
        };
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', isDraft ? 'save_draft' : 'send');
        fd.append('account_id', String(state.accountId));
        fd.append('payload', JSON.stringify(payload));
        pcFiles.forEach(f => fd.append('attachments[]', f));
        try {
          const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
          const res = await r.json();
          if (!res.ok) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); return; }
          setSyncState('ok');
          closeCompose();
          showToast(isDraft ? mT('Draft saved!', 'Brouillon enregistré !') : mT('Message sent!', 'Message envoyé !'), 'ok');
          loadFolders(true);
        } catch (err) {
          setSyncState('err', 'Network error');
          showToast(mT('Network error', 'Erreur réseau'), 'err');
        } finally {
          sendBtn.disabled = draftBtn.disabled = false;
        }
      }

      cw.querySelector('.mc-send').onclick = () => submitCompose(false);
      cw.querySelector('.mc-draft').onclick = () => submitCompose(true);
      cw.querySelector('.mc-cancel').onclick = closeCompose;
      const mcAiBtn = cw.querySelector('.mc-ai-btn');
      if (mcAiBtn) {
        mcAiBtn.onclick = () => {
          if (typeof window.openAiAssistModal !== 'function') return;
          const draftText = (bodyEl.innerText || '').trim();
          window.openAiAssistModal({
            title: '✨ IsrBox AI — ' + (subjInp.value.trim() || mT('Compose Email', 'Rédiger un email')),
            sourceText: draftText,
            defaultTask: draftText ? 'mail_polish' : 'custom',
            tasks: [
              { id: 'mail_polish',  ico: '✨', lbl: mT('Polish email', 'Peaufiner l\'email') },
              { id: 'fix',          ico: '✅', lbl: mT('Fix spelling', 'Corriger') },
              { id: 'translate_fr', ico: '🇫🇷', lbl: '→ FR' },
              { id: 'translate_en', ico: '🇬🇧', lbl: '→ EN' },
              { id: 'translate_es', ico: '🇪🇸', lbl: '→ ES' },
              { id: 'custom',       ico: '✍️', lbl: mT('Draft from prompt', 'Rédiger sur consigne') },
            ],
            applyLabel: mT('Insert into email', 'Insérer dans l\'email'),
            onApply: (aiText) => {
              bodyEl.innerHTML = escHtml(aiText).replace(/\n/g, '<br>');
              bodyEl.focus();
            }
          });
        };
      }
      return cWin;
    }

    /* ==================== UNIFIED CONFIGURATION MODAL (ACCOUNTS + GENERAL + SHORTCUTS) ==================== */
    function openConfigModal(initialTab = 'accounts', editAcc = null) {
      const old = document.getElementById('ml-cfg-modal');
      if (old) old.remove();

      let activeTab = initialTab;
      let curEdit = editAcc;

      const modal = document.createElement('div');
      modal.id = 'ml-cfg-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:720px;width:95vw;max-height:88vh;display:flex;flex-direction:column;gap:10px">
          <div style="display:flex;align-items:center;justify-content:space-between">
            <h3 style="margin:0">⚙️ ${mT('Configuration', 'Configuration')}</h3>
            <button type="button" class="btn-win sec" id="cfg-x">✖</button>
          </div>
          <div style="display:flex;gap:6px;border-bottom:1px solid var(--win-border);padding-bottom:8px">
            <button type="button" class="cmd-btn cfg-tab" data-ct="accounts">📬 ${mT('Mail Accounts & Aliases', 'Comptes Mail & Alias')}</button>
            <button type="button" class="cmd-btn cfg-tab" data-ct="general">⚙️ ${mT('General & Sync', 'Général & Synchro')}</button>
            <button type="button" class="cmd-btn cfg-tab" data-ct="shortcuts">⌨️ ${mT('Shortcuts', 'Raccourcis')}</button>
          </div>
          <div id="cfg-body" style="flex:1;overflow-y:auto;padding-right:2px"></div>
        </div>`;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      modal.querySelector('#cfg-x').onclick = () => modal.remove();
      document.body.appendChild(modal);

      const cfgBody = modal.querySelector('#cfg-body');

      function renderConfigTab() {
        modal.querySelectorAll('.cfg-tab').forEach(btn => btn.classList.toggle('primary', btn.dataset.ct === activeTab));

        if (activeTab === 'accounts') {
          const a = curEdit || { label: '', display_name: '', email_address: '', aliases: '', imap_host: '', imap_port: 993, imap_security: 'ssl', smtp_host: '', smtp_port: 465, smtp_security: 'ssl', login_user: '', signature: '', allow_self_signed: 0 };
          let customMode = !curEdit;

          cfgBody.innerHTML = `
            ${state.accounts.length ? `
              <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px">
                ${state.accounts.map(x => `
                  <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.82rem">
                    <div>
                      <strong>${escHtml(x.label)}</strong> — ${escHtml(x.display_name ? `${x.display_name} <${x.email_address}>` : x.email_address)}
                      ${x.aliases ? `<div style="font-size:.72rem;color:var(--win-muted)">Alias : ${escHtml(x.aliases)}</div>` : ''}
                    </div>
                    <div class="win-cmd-group">
                      <button type="button" class="cmd-btn ma-edit" data-id="${x.id}">✏️</button>
                      <button type="button" class="cmd-btn ma-del" data-id="${x.id}">🗑️</button>
                    </div>
                  </div>`).join('')}
              </div>` : ''}
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <strong style="font-size:.84rem">${a.id ? mT('Edit account', 'Modifier le compte') : mT('Add new account', 'Ajouter un compte')}</strong>
              ${a.id ? `<button type="button" class="cmd-btn ma-new-reset">+ ${mT('New', 'Nouveau')}</button>` : ''}
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">
              ${Object.entries(MAIL_PRESETS).map(([k, p]) => `<button type="button" class="preset-btn ma-pre" data-pk="${k}">${escHtml(p.label)}</button>`).join('')}
            </div>
            <div id="ma-hint" style="display:none;font-size:.76rem;color:#fcd34d;margin-bottom:8px;padding:6px 8px;border-radius:5px;background:rgba(245,158,11,0.16);border:1px solid #f59e0b"></div>
            <div id="ma-autoconf-msg" style="display:none;font-size:.76rem;margin-bottom:8px;padding:6px 8px;border-radius:5px"></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
              <label class="ep-fld">${mT('Account Label', 'Libellé du compte')}<input type="text" id="ma-lbl" value="${escHtml(a.label)}" placeholder="${mT('Work, Personal...', 'Pro, Perso...')}"></label>
              <label class="ep-fld">${mT('User / Sender Display Name', 'Nom de l\'utilisateur (affiché dans De :)')}<input type="text" id="ma-dname" value="${escHtml(a.display_name || '')}" placeholder="${mT('John Doe', 'Jean Dupont')}"></label>
              <label class="ep-fld">
                <span>${mT('Primary Email Address', 'Adresse email principale')}</span>
                <div style="display:flex;gap:4px">
                  <input type="email" id="ma-email" value="${escHtml(a.email_address)}" required style="flex:1">
                  <button type="button" class="cmd-btn primary" id="ma-discover" title="${mT('Auto-detect IMAP/SMTP via config-v1.1.xml', 'Auto-détecter via config-v1.1.xml')}" style="white-space:nowrap">🔎 Auto</button>
                </div>
              </label>
              <label class="ep-fld">${mT('Email Aliases (comma-separated)', 'Alias email (séparés par virgules)')}<input type="text" id="ma-aliases" value="${escHtml(a.aliases || '')}" placeholder="contact@domaine.fr, support@domaine.fr"></label>
              <label class="ep-fld">${mT('Login Username', 'Identifiant IMAP/SMTP')}<input type="text" id="ma-user" value="${escHtml(a.login_user)}"></label>
              <label class="ep-fld">${mT('Password / App Password', 'Mot de passe / App Password')}<input type="password" id="ma-pass" placeholder="${a.id ? mT('(unchanged)', '(inchangé)') : ''}"></label>
              <label class="ep-fld">IMAP Host<input type="text" id="ma-ihost" value="${escHtml(a.imap_host)}" placeholder="imap.example.com"></label>
              <div style="display:flex;gap:4px">
                <label class="ep-fld" style="flex:1">IMAP Port<input type="number" id="ma-iport" value="${a.imap_port || 993}"></label>
                <label class="ep-fld" style="flex:1">IMAP TLS<select id="ma-isec"><option value="ssl" ${a.imap_security === 'ssl' ? 'selected' : ''}>SSL/TLS</option><option value="starttls" ${a.imap_security === 'starttls' ? 'selected' : ''}>STARTTLS</option><option value="none" ${a.imap_security === 'none' ? 'selected' : ''}>None</option></select></label>
              </div>
              <label class="ep-fld">SMTP Host<input type="text" id="ma-shost" value="${escHtml(a.smtp_host)}" placeholder="smtp.example.com"></label>
              <div style="display:flex;gap:4px">
                <label class="ep-fld" style="flex:1">SMTP Port<input type="number" id="ma-sport" value="${a.smtp_port || 465}"></label>
                <label class="ep-fld" style="flex:1">SMTP TLS<select id="ma-ssec"><option value="ssl" ${a.smtp_security === 'ssl' ? 'selected' : ''}>SSL/TLS</option><option value="starttls" ${a.smtp_security === 'starttls' ? 'selected' : ''}>STARTTLS</option><option value="none" ${a.smtp_security === 'none' ? 'selected' : ''}>None</option></select></label>
              </div>
            </div>
            <label class="ep-fld" style="margin-bottom:8px">${mT('Signature', 'Signature')}<textarea id="ma-sig" rows="2">${escHtml(a.signature || '')}</textarea></label>
            <label style="display:flex;align-items:center;gap:6px;font-size:.78rem;margin-bottom:10px"><input type="checkbox" id="ma-ss" ${a.allow_self_signed ? 'checked' : ''}> ${mT('Allow self-signed SSL certificate', 'Autoriser les certificats SSL auto-signés')}</label>
            <div class="act-row" style="justify-content:space-between">
              <button type="button" class="btn-win sec" id="ma-test">🔌 ${mT('Test connection', 'Tester la connexion')}</button>
              <button type="button" class="btn-win" id="ma-save">💾 ${mT('Save account', 'Enregistrer le compte')}</button>
            </div>`;

          const emailInp = cfgBody.querySelector('#ma-email');
          const discoverBtn = cfgBody.querySelector('#ma-discover');
          const autoMsg = cfgBody.querySelector('#ma-autoconf-msg');

          async function runAutoconfig(silentIfNotFound = false) {
            const emailVal = emailInp.value.trim();
            if (!/^[^@\s]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(emailVal)) {
              if (!silentIfNotFound) showToast(mT('Enter a valid email address first.', 'Saisissez d\'abord une adresse email valide.'), 'err');
              return;
            }
            discoverBtn.disabled = true; discoverBtn.textContent = '⏳...'; autoMsg.style.display = 'none';
            try {
              const res = await mailApi('autoconfig', { email: emailVal });
              if (res.ok && res.found && res.profile) {
                const p = res.profile;
                if (p.imap_host) cfgBody.querySelector('#ma-ihost').value = p.imap_host;
                if (p.imap_port) cfgBody.querySelector('#ma-iport').value = p.imap_port;
                if (p.imap_security) cfgBody.querySelector('#ma-isec').value = p.imap_security;
                if (p.smtp_host) cfgBody.querySelector('#ma-shost').value = p.smtp_host;
                if (p.smtp_port) cfgBody.querySelector('#ma-sport').value = p.smtp_port;
                if (p.smtp_security) cfgBody.querySelector('#ma-ssec').value = p.smtp_security;
                if (p.login_user && !cfgBody.querySelector('#ma-user').value.trim()) cfgBody.querySelector('#ma-user').value = p.login_user;
                if (p.provider_name && !cfgBody.querySelector('#ma-lbl').value.trim()) cfgBody.querySelector('#ma-lbl').value = p.provider_name;
                autoMsg.style.background = 'rgba(22,163,74,0.18)'; autoMsg.style.border = '1px solid var(--ok)'; autoMsg.style.color = '#86efac';
                autoMsg.textContent = `✅ ${mT('Autoconfig profile found', 'Profil config-v1.1.xml trouvé')} (${p.provider_name || 'IMAP/SMTP'}) — ${p.source_url}`;
                autoMsg.style.display = 'block';
              } else if (!silentIfNotFound) {
                autoMsg.style.background = 'rgba(245,158,11,0.16)'; autoMsg.style.border = '1px solid #f59e0b'; autoMsg.style.color = '#fcd34d';
                autoMsg.textContent = `⚠️ ${mT('No config-v1.1.xml profile found for this domain.', 'Aucun profil config-v1.1.xml trouvé pour ce domaine.')}`;
                autoMsg.style.display = 'block';
              }
            } finally {
              discoverBtn.disabled = false; discoverBtn.textContent = '🔎 Auto';
            }
          }

          discoverBtn.onclick = () => runAutoconfig(false);
          emailInp.addEventListener('blur', () => {
            if (customMode && !cfgBody.querySelector('#ma-ihost').value.trim() && emailInp.value.includes('@')) runAutoconfig(true);
          });

          const collectPayload = () => ({
            id: a.id || null,
            label: cfgBody.querySelector('#ma-lbl').value.trim(),
            display_name: cfgBody.querySelector('#ma-dname').value.trim(),
            email_address: emailInp.value.trim(),
            aliases: cfgBody.querySelector('#ma-aliases').value.trim(),
            login_user: cfgBody.querySelector('#ma-user').value.trim() || emailInp.value.trim(),
            password: cfgBody.querySelector('#ma-pass').value,
            imap_host: cfgBody.querySelector('#ma-ihost').value.trim(),
            imap_port: parseInt(cfgBody.querySelector('#ma-iport').value, 10) || 993,
            imap_security: cfgBody.querySelector('#ma-isec').value,
            smtp_host: cfgBody.querySelector('#ma-shost').value.trim(),
            smtp_port: parseInt(cfgBody.querySelector('#ma-sport').value, 10) || 465,
            smtp_security: cfgBody.querySelector('#ma-ssec').value,
            signature: cfgBody.querySelector('#ma-sig').value,
            allow_self_signed: cfgBody.querySelector('#ma-ss').checked
          });

          const rstBtn = cfgBody.querySelector('.ma-new-reset');
          if (rstBtn) rstBtn.onclick = () => { curEdit = null; renderConfigTab(); };
          cfgBody.querySelectorAll('.ma-pre').forEach(btn => btn.onclick = () => {
            const pk = btn.dataset.pk; const p = MAIL_PRESETS[pk]; if (!p) return;
            customMode = (pk === 'custom');
            cfgBody.querySelector('#ma-ihost').value = p.imap_host;
            cfgBody.querySelector('#ma-iport').value = p.imap_port;
            cfgBody.querySelector('#ma-isec').value = p.imap_security;
            cfgBody.querySelector('#ma-shost').value = p.smtp_host;
            cfgBody.querySelector('#ma-sport').value = p.smtp_port;
            cfgBody.querySelector('#ma-ssec').value = p.smtp_security;
            const hintEl = cfgBody.querySelector('#ma-hint');
            if (p.hint) { hintEl.textContent = '💡 ' + p.hint; hintEl.style.display = 'block'; }
            else hintEl.style.display = 'none';
            if (customMode && emailInp.value.includes('@')) runAutoconfig(false);
          });
          cfgBody.querySelectorAll('.ma-edit').forEach(btn => btn.onclick = () => {
            curEdit = state.accounts.find(x => String(x.id) === btn.dataset.id) || null;
            renderConfigTab();
          });
          cfgBody.querySelectorAll('.ma-del').forEach(btn => btn.onclick = async () => {
            if (!confirm(mT('Remove this mail account from IsrBox?', 'Supprimer ce compte mail ?'))) return;
            const res = await mailApi('account_delete', { account_id: btn.dataset.id });
            if (res.ok) { curEdit = null; showToast(mT('Account removed', 'Compte supprimé'), 'ok'); await loadAccounts(); renderConfigTab(); }
            else showToast(res.error || 'Error', 'err');
          });
          cfgBody.querySelector('#ma-test').onclick = async () => {
            const btn = cfgBody.querySelector('#ma-test');
            btn.disabled = true; btn.textContent = '⏳...';
            const res = await mailApi('account_test', { payload: JSON.stringify(collectPayload()) });
            btn.disabled = false; btn.textContent = '🔌 ' + mT('Test connection', 'Tester la connexion');
            if (res.ok) showToast(mT('IMAP & SMTP connection OK!', 'Connexion IMAP & SMTP réussie !'), 'ok');
            else showToast(res.error || 'Connection failed', 'err');
          };
          cfgBody.querySelector('#ma-save').onclick = async () => {
            const res = await mailApi('account_save', { payload: JSON.stringify(collectPayload()) });
            if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
            state.accountId = res.id;
            curEdit = null;
            showToast(mT('Account saved!', 'Compte enregistré !'), 'ok');
            await loadAccounts();
            renderConfigTab();
          };
        } else if (activeTab === 'general') {
          cfgBody.innerHTML = `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
              <label class="ep-fld">
                ${mT('Auto-refresh interval', 'Intervalle d\'actualisation automatique')}
                <select id="cfg-ref">
                  <option value="0" ${prefs.refreshSec === 0 ? 'selected' : ''}>${mT('Disabled (Manual)', 'Désactivé (Manuel)')}</option>
                  <option value="15" ${prefs.refreshSec === 15 ? 'selected' : ''}>15 ${mT('seconds', 'secondes')}</option>
                  <option value="30" ${prefs.refreshSec === 30 ? 'selected' : ''}>30 ${mT('seconds', 'secondes')}</option>
                  <option value="60" ${prefs.refreshSec === 60 ? 'selected' : ''}>1 minute</option>
                  <option value="120" ${prefs.refreshSec === 120 ? 'selected' : ''}>2 minutes</option>
                  <option value="300" ${prefs.refreshSec === 300 ? 'selected' : ''}>5 minutes</option>
                  <option value="600" ${prefs.refreshSec === 600 ? 'selected' : ''}>10 minutes</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Messages per page', 'Messages par page')}
                <select id="cfg-ps">
                  <option value="20" ${prefs.pageSize === 20 ? 'selected' : ''}>20</option>
                  <option value="30" ${prefs.pageSize === 30 ? 'selected' : ''}>30</option>
                  <option value="50" ${prefs.pageSize === 50 ? 'selected' : ''}>50</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Default compose font size', 'Taille de police par défaut (rédaction)')}
                <select id="cfg-fs">
                  ${[13, 14, 15, 16, 18].map(sz => `<option value="${sz}" ${prefs.composeFontSize === sz ? 'selected' : ''}>${sz} px</option>`).join('')}
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Calendar week starts on', 'Début de semaine (Calendrier)')}
                <select id="cfg-ws">
                  <option value="1" ${prefs.weekStart === 1 ? 'selected' : ''}>${mT('Monday', 'Lundi')}</option>
                  <option value="0" ${prefs.weekStart === 0 ? 'selected' : ''}>${mT('Sunday', 'Dimanche')}</option>
                </select>
              </label>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:.82rem;margin-bottom:14px">
              <input type="checkbox" id="cfg-rimg" ${prefs.allowRemoteByDefault ? 'checked' : ''}>
              ${mT('Automatically load remote images in emails (less private)', 'Charger automatiquement les images distantes (moins confidentiel)')}
            </label>
            <button type="button" class="btn-win" id="cfg-gen-save">💾 ${mT('Save settings', 'Enregistrer les paramètres')}</button>`;
          cfgBody.querySelector('#cfg-gen-save').onclick = () => {
            prefs.refreshSec = parseInt(cfgBody.querySelector('#cfg-ref').value, 10) || 0;
            prefs.pageSize = parseInt(cfgBody.querySelector('#cfg-ps').value, 10) || 30;
            prefs.composeFontSize = parseInt(cfgBody.querySelector('#cfg-fs').value, 10) || 15;
            prefs.weekStart = parseInt(cfgBody.querySelector('#cfg-ws').value, 10);
            prefs.allowRemoteByDefault = cfgBody.querySelector('#cfg-rimg').checked;
            savePrefs();
            scheduleAutoRefresh();
            if (state.section === 'calendar') renderCalendarWorkspace();
            showToast(mT('Settings saved!', 'Paramètres enregistrés !'), 'ok');
          };
        } else {
          const rows = [
            ['C', mT('New Message / Contact / Event', 'Nouveau message / contact / événement')],
            ['R', mT('Reply to selected email', 'Répondre au mail sélectionné')],
            ['A', mT('Reply All', 'Répondre à tous')],
            ['F', mT('Forward email', 'Transférer le mail')],
            ['J / ↓', mT('Next email', 'Message suivant')],
            ['K / ↑', mT('Previous email', 'Message précédent')],
            ['S', mT('Toggle star', 'Marquer / retirer favori')],
            ['U', mT('Mark unread', 'Marquer comme non lu')],
            ['Delete', mT('Delete email', 'Supprimer le message')],
            ['/', mT('Focus search bar', 'Aller dans la recherche')]
          ];
          cfgBody.innerHTML = `
            <table class="win-table">
              <thead><tr><th style="width:120px">${mT('Key', 'Touche')}</th><th>${mT('Action', 'Action')}</th></tr></thead>
              <tbody>${rows.map(([k, d]) => `<tr><td><code>${escHtml(k)}</code></td><td>${escHtml(d)}</td></tr>`).join('')}</tbody>
            </table>`;
        }
      }

      modal.querySelectorAll('.cfg-tab').forEach(btn => btn.onclick = () => { activeTab = btn.dataset.ct; renderConfigTab(); });
      renderConfigTab();
    }

    /* ==================== DATA LOADERS ==================== */
    async function loadContacts() {
      try {
        const res = await mailApi('contacts_list');
        if (res.ok) { state.contacts = res.contacts || []; updateEvoBadges(); }
      } catch (e) {}
    }

    async function loadEvents() {
      try {
        const res = await mailApi('events_list');
        if (res.ok) { state.events = res.events || []; updateEvoBadges(); }
      } catch (e) {}
    }

    async function loadAccounts() {
      setSyncState('syncing');
      try {
        const [res] = await Promise.all([mailApi('accounts_list'), loadContacts(), loadEvents()]);
        if (!res.ok) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); return; }
        state.accounts = res.accounts || [];
        if (!state.accountId || !state.accounts.some(a => String(a.id) === String(state.accountId))) {
          state.accountId = state.accounts.length ? state.accounts[0].id : null;
        }
        renderAccountsSelect();
        if (state.accountId) {
          await loadFolders(false);
          await loadMessages(false);
        } else {
          state.folders = []; state.messages = []; state.currentMsg = null;
          renderLeftSidebar(); renderMessages(); renderReader();
          setSyncState('ok');
        }
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    async function loadFolders(silent = false) {
      if (!state.accountId) return;
      setSyncState('syncing');
      try {
        const res = await mailApi('folders', { account_id: state.accountId });
        if (!res.ok) { setSyncState('err', res.error); if (!silent) showToast(res.error || 'IMAP error', 'err'); return; }
        state.folders = res.folders || [];
        if (!state.folders.some(f => f.name === state.folder)) {
          const inbox = state.folders.find(f => f.role === 'inbox');
          state.folder = inbox ? inbox.name : (state.folders[0]?.name || 'INBOX');
        }
        const inbox = state.folders.find(f => f.role === 'inbox');
        const curUnseen = inbox ? (inbox.unseen || 0) : 0;
        if (silent && state.lastInboxUnseen !== null && curUnseen > state.lastInboxUnseen) {
          const diff = curUnseen - state.lastInboxUnseen;
          showToast(mT(`📧 ${diff} new email(s) received!`, `📧 ${diff} nouveau(x) mail(s) reçu(s) !`, `📧 ¡${diff} nuevo(s) correo(s) recibido(s)!`), 'ok');
        }
        state.lastInboxUnseen = curUnseen;
        if (state.section === 'mail') renderLeftSidebar();
        updateEvoBadges();
        setSyncState('ok');
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    async function loadMessages(silent = false) {
      if (!state.accountId) return;
      setSyncState('syncing');
      try {
        const res = await mailApi('messages', {
          account_id: state.accountId,
          folder: state.folder,
          page: state.page,
          limit: prefs.pageSize,
          query: state.query,
          filter: state.filter
        });
        if (!res.ok) { setSyncState('err', res.error); if (!silent) showToast(res.error || 'IMAP error', 'err'); return; }
        state.messages = res.messages || [];
        state.total = res.total || 0;
        if (!silent) state.selectedUids.clear();
        renderMessages();
        setSyncState('ok');
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    async function openMessage(uid) {
      if (!state.accountId) return;
      setSyncState('syncing');
      try {
        const res = await mailApi('message_read', { account_id: state.accountId, folder: state.folder, uid });
        if (!res.ok) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); return; }
        state.currentMsg = res;
        state.allowRemoteImgs = !!prefs.allowRemoteByDefault;
        state.showPlainText = false;
        const lm = state.messages.find(x => x.uid === uid);
        if (lm && !lm.seen) {
          lm.seen = true;
          const fld = state.folders.find(f => f.name === state.folder);
          if (fld && fld.unseen > 0) {
            fld.unseen--;
            if (fld.role === 'inbox' && state.lastInboxUnseen !== null && state.lastInboxUnseen > 0) state.lastInboxUnseen--;
            if (state.section === 'mail') renderLeftSidebar();
            updateEvoBadges();
          }
        }
        renderMessages();
        renderReader();
        setSyncState('ok');
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    let autoRefreshTimer = null;
    function scheduleAutoRefresh() {
      if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; }
      if (prefs.refreshSec > 0) {
        autoRefreshTimer = setInterval(async () => {
          if (!meta.el || !meta.el.isConnected || !state.accountId || state.busy) return;
          await loadFolders(true);
          if (state.section === 'mail' && state.page === 1 && !state.query) {
            await loadMessages(true);
          }
        }, prefs.refreshSec * 1000);
      }
    }

    // Bind main navigation & toolbar
    b.querySelectorAll('.ml-evo-btn').forEach(btn => btn.onclick = () => switchSection(btn.dataset.sec));
    primaryCta.onclick = () => {
      if (state.section === 'contacts') renderContactsWorkspace(true);
      else if (state.section === 'calendar') openEventModal();
      else openComposeWindow();
    };
    b.querySelector('.ml-config-btn').onclick = () => openConfigModal('accounts');
    b.querySelector('.ml-refresh').onclick = async () => {
      if (state.section === 'contacts') { await loadContacts(); renderLeftSidebar(); renderContactsWorkspace(); }
      else if (state.section === 'calendar') { await loadEvents(); renderLeftSidebar(); renderCalendarWorkspace(); }
      else { await loadFolders(false); await loadMessages(false); }
    };
    accSel.onchange = async () => {
      state.accountId = accSel.value || null;
      state.folder = 'INBOX'; state.page = 1; state.currentMsg = null; state.lastInboxUnseen = null;
      renderReader();
      if (state.accountId) { await loadFolders(false); await loadMessages(false); }
    };
    const triggerSearch = () => {
      const q = searchIn.value.trim();
      if (state.section === 'contacts') { state.contactSearch = q; renderContactsWorkspace(); }
      else if (state.section === 'calendar') { state.calSearch = q; renderCalendarWorkspace(); }
      else if (state.section === 'mail') { state.query = q; state.page = 1; loadMessages(false); }
    };
    b.querySelector('.ml-search-go').onclick = triggerSearch;
    searchIn.onkeydown = (e) => { if (e.key === 'Enter') triggerSearch(); };
    searchIn.oninput = () => {
      if (state.section === 'contacts') { state.contactSearch = searchIn.value.trim(); renderContactsWorkspace(); }
      else if (state.section === 'calendar') { state.calSearch = searchIn.value.trim(); renderCalendarWorkspace(); }
    };

    b.querySelectorAll('.ml-flt').forEach(btn => btn.onclick = () => {
      state.filter = btn.dataset.f; state.page = 1;
      b.querySelectorAll('.ml-flt').forEach(x => x.classList.toggle('primary', x === btn));
      loadMessages(false);
    });
    b.querySelector('.ml-mark-all-read').onclick = async () => {
      if (!state.accountId) return;
      setSyncState('syncing');
      const res = await mailApi('folder_action', { account_id: state.accountId, folder: state.folder, op: 'mark_all_read' });
      if (res.ok) { await loadFolders(true); await loadMessages(true); showToast(mT('Folder marked as read!', 'Dossier marqué comme lu !'), 'ok'); }
      else { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); }
    };
    emptyFolderBtn.onclick = async () => {
      if (!state.accountId) return;
      if (!confirm(mT(`Permanently empty "${state.folder}"?`, `Vider définitivement « ${state.folder} » ?`, `¿Vaciar permanentemente «${state.folder}»?`))) return;
      setSyncState('syncing');
      const res = await mailApi('folder_action', { account_id: state.accountId, folder: state.folder, op: 'empty_folder' });
      if (res.ok) { state.currentMsg = null; renderReader(); await loadFolders(true); await loadMessages(true); showToast(mT('Folder emptied!', 'Dossier vidé !'), 'ok'); }
      else { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); }
    };
    selAllCb.onchange = () => {
      state.selectedUids.clear();
      if (selAllCb.checked) state.messages.forEach(m => state.selectedUids.add(m.uid));
      renderMessages();
    };
    b.querySelectorAll('.ml-bulk').forEach(btn => btn.onclick = async () => {
      const uids = Array.from(state.selectedUids).join(',');
      if (!uids) return;
      const op = btn.dataset.op;
      let target = '';
      if (op === 'move') {
        const names = state.folders.map(f => f.name).join(', ');
        target = (prompt(mT(`Destination folder (${names}):`, `Dossier de destination (${names}) :`, `Carpeta de destino (${names}):`), '') || '').trim();
        if (!target) return;
      }
      setSyncState('syncing');
      const res = await mailApi('message_action', { account_id: state.accountId, folder: state.folder, uids, op, target_folder: target });
      if (res.ok) {
        if (op === 'delete' || op === 'move') { state.currentMsg = null; renderReader(); }
        await loadFolders(true); await loadMessages(true);
      } else { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); }
    });
    b.querySelector('.ml-prev-p').onclick = () => { if (state.page > 1) { state.page--; loadMessages(false); } };
    b.querySelector('.ml-next-p').onclick = () => { if (state.page * prefs.pageSize < state.total) { state.page++; loadMessages(false); } };

    // Keyboard shortcuts when Mail window is focused
    const onKeyDown = (e) => {
      if (typeof focusedWindowId !== 'undefined' && focusedWindowId !== meta.id) return;
      if (meta.el.classList.contains('minimized')) return;
      const tag = document.activeElement ? document.activeElement.tagName : '';
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(tag) || (document.activeElement && document.activeElement.isContentEditable)) return;
      if (document.querySelector('.win-modal-bg.open')) return;

      const k = e.key.toLowerCase();
      if (k === 'c') { e.preventDefault(); primaryCta.click(); }
      else if (k === '/') { e.preventDefault(); searchIn.focus(); searchIn.select(); }
      else if (state.section === 'mail') {
        if ((k === 'j' || e.key === 'ArrowDown') && state.messages.length) {
          e.preventDefault();
          const curIdx = state.currentMsg ? state.messages.findIndex(x => x.uid === state.currentMsg.uid) : -1;
          openMessage(state.messages[Math.min(state.messages.length - 1, curIdx + 1)].uid);
        } else if ((k === 'k' || e.key === 'ArrowUp') && state.messages.length) {
          e.preventDefault();
          const curIdx = state.currentMsg ? state.messages.findIndex(x => x.uid === state.currentMsg.uid) : 1;
          openMessage(state.messages[Math.max(0, curIdx - 1)].uid);
        } else if (state.currentMsg) {
          if (k === 'r') { e.preventDefault(); openComposeWindow({ mode: 'reply', msg: state.currentMsg }); }
          else if (k === 'a') { e.preventDefault(); openComposeWindow({ mode: 'replyall', msg: state.currentMsg }); }
          else if (k === 'f') { e.preventDefault(); openComposeWindow({ mode: 'forward', msg: state.currentMsg }); }
          else if (k === 's') { e.preventDefault(); readerCol.querySelector('.ml-r-star')?.click(); }
          else if (k === 'u') { e.preventDefault(); readerCol.querySelector('.ml-r-unread')?.click(); }
          else if (e.key === 'Delete') { e.preventDefault(); readerCol.querySelector('.ml-r-del')?.click(); }
        }
      }
    };
    document.addEventListener('keydown', onKeyDown);

    meta.cleanups.push(() => {
      if (autoRefreshTimer) clearInterval(autoRefreshTimer);
      document.removeEventListener('keydown', onKeyDown);
    });

    scheduleAutoRefresh();
    loadAccounts();
    return meta;
  }

  window.openMailWindow = openMailWindow;
})();
