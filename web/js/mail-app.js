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

  const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
  const LTR_CHAR_RE = /[A-Za-z\u00C0-\u024F\u0370-\u03FF\u0400-\u04FF]/;

  function detectFirstStrongDir(text) {
    for (const ch of String(text || '')) {
      if (RTL_CHAR_RE.test(ch)) return 'rtl';
      if (LTR_CHAR_RE.test(ch)) return 'ltr';
    }
    return null;
  }

  function detectDominantDir(text) {
    let rtl = 0, ltr = 0, first = null;
    for (const ch of String(text || '')) {
      if (RTL_CHAR_RE.test(ch)) {
        if (!first) first = 'rtl';
        rtl++;
      } else if (LTR_CHAR_RE.test(ch)) {
        if (!first) first = 'ltr';
        ltr++;
      }
      if (rtl + ltr >= 120) break;
    }
    if (rtl === 0 && ltr === 0) return null;
    if (rtl > ltr) return 'rtl';
    if (ltr > rtl) return 'ltr';
    return first;
  }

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

  function openMailWindow(initialSection = 'mail') {
    const meta = createOSWindow({
      title: initialSection === 'contacts'
        ? mT('Contacts', 'Contacts')
        : (initialSection === 'calendar' ? mT('Calendar', 'Calendrier') : mT('Mail', 'Messagerie')),
      icon: initialSection === 'contacts' ? '📇' : (initialSection === 'calendar' ? '📅' : '📧'),
      width: 1260,
      height: 760,
      type: 'mail',
      singletonKey: 'isrmail_main'
    });
    if (meta.bodyEl.hasChildNodes()) {
      if (initialSection && typeof meta._switchSection === 'function') meta._switchSection(initialSection);
      return meta;
    }

    const EX = () => window.IsrMailExtras;
    const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
    const prefsKey = 'isrmail_prefs_' + userKey;
    const defaultPrefs = {
      refreshSec: 60,
      pageSize: 30,
      allowRemoteByDefault: false,
      weekStart: 1, // 1 = Monday, 0 = Sunday
      composeFontSize: 15,
      undoSendSec: 7,
      darkReadMode: true,
      threadView: true,
      autoSaveDraft: true,
      soundNotif: true,
      desktopNotif: false,
      sideWidth: 210,
      listWidth: 340,
      ctListWidth: 345,
      // Extended Mail preferences
      mailDefaultUnified: false,
      mailWarnAttachment: true,
      mailAutoAdvance: true,
      // Contacts preferences
      ctDefaultSort: 'name',
      ctDefaultView: 'split',
      ctDefaultGroup: 'Personnel',
      ctDefaultColor: '#38bdf8',
      ctDefaultShared: false,
      // Calendar preferences
      calDefaultView: 'month',
      calWorkStartHour: 8,
      calDefaultDurationMin: 60,
      calDefaultReminderMin: 15,
      calDefaultCat: 'blue',
      calShowShared: true,
      calShowBirthdays: true,
      calShowTasks: true,
      calRemindersEnabled: true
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
      unifiedMode: !!prefs.mailDefaultUnified,
      quota: null,
      delimiter: '/',
      templates: [],
      tags: [],
      rules: [],
      scheduled: [],
      snoozes: [],
      activeTagId: null,
      specialView: null, // null | 'scheduled' | 'snoozes'
      advOpen: false,
      advSearch: { from: '', to: '', subject: '', since: '', before: '', has_att: false, all_folders: false },
      expandedThreads: new Set(),
      darkReadOverride: null,
      contacts: [],
      sharedContacts: [],
      directory: [],
      contactCat: 'all',
      contactSearch: '',
      contactLetter: '',
      contactSort: prefs.ctDefaultSort || 'name',
      contactViewMode: prefs.ctDefaultView || 'split',
      selectedContactIds: new Set(),
      activeContactId: null,
      events: [],
      sharedEvents: [],
      calBirthdays: [],
      tasks: [],
      caldavAccounts: [],
      calYear: now.getFullYear(),
      calMonth: now.getMonth(), // 0-11
      calSelectedDate: toIsoDate(now),
      calView: prefs.calDefaultView || 'month', // 'day' | 'week' | 'month' | 'year' | 'agenda'
      calCatFilter: 'all',
      calSearch: '',
      calLayers: {
        shared: prefs.calShowShared !== false,
        birthdays: prefs.calShowBirthdays !== false,
        tasks: prefs.calShowTasks !== false
      },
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

    const initSideW = Math.max(150, Math.min(420, Number(prefs.sideWidth) || 210));
    const initListW = Math.max(220, Math.min(680, Number(prefs.listWidth) || 340));

    meta.bodyEl.innerHTML = `
      <div class="ml-wrap">
        <!-- Unified Clean Top Bar -->
        <div class="np-toolbar ml-topbar">
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary ml-primary-cta">✉️ ${mT('New Message', 'Nouveau message')}</button>
            <select class="ml-acc-sel" style="width:auto;min-width:185px;max-width:255px;padding:4px 8px;font-size:.8rem"></select>
            <button type="button" class="cmd-btn ml-refresh" title="${mT('Refresh', 'Actualiser')}">🔄</button>
            <button type="button" class="cmd-btn ml-thread-toggle ${prefs.threadView ? 'primary' : ''}" title="${mT('Group by conversation threads', 'Grouper par conversations (fils)')}">🧵</button>
            <button type="button" class="cmd-btn ml-ai-digest" title="${mT('AI Digest of unread emails', 'IA : Résumer mes mails non lus')}">✨ ${mT('Digest', 'Résumé')}</button>
            <button type="button" class="cmd-btn ml-run-rules" title="${mT('Apply auto-filter rules now', 'Appliquer les règles de tri')}">⚡</button>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <input type="text" class="ml-search-in" placeholder="🔍 ${mT('Search (/)...', 'Rechercher (/)...')}" style="width:190px;padding:4px 8px;font-size:.8rem">
            <button type="button" class="cmd-btn ml-adv-toggle" title="${mT('Advanced search', 'Recherche avancée')}">🔍+</button>
            <button type="button" class="cmd-btn ml-search-go">${mT('Go', 'OK')}</button>
            <button type="button" class="cmd-btn ml-config-btn" title="${mT('Accounts, Rules, Templates & Settings', 'Comptes, Règles, Modèles & Paramètres')}">⚙️ ${mT('Config', 'Config')}</button>
            <span class="ml-sync-led-box" title="${mT('Sync status', 'État de synchronisation')}">
              <span class="ml-led ok"></span>
            </span>
          </div>
        </div>

        <!-- Collapsible Advanced Multi-Criteria Search Bar -->
        <div class="ml-adv-bar">
          <input type="text" class="ml-adv-from" placeholder="${mT('From...', 'De...')}">
          <input type="text" class="ml-adv-to" placeholder="${mT('To...', 'À...')}">
          <input type="text" class="ml-adv-subj" placeholder="${mT('Subject...', 'Objet...')}">
          <label style="display:inline-flex;align-items:center;gap:3px">${mT('From:', 'Du')}<input type="date" class="ml-adv-since"></label>
          <label style="display:inline-flex;align-items:center;gap:3px">${mT('To:', 'Au')}<input type="date" class="ml-adv-before"></label>
          <label style="display:inline-flex;align-items:center;gap:3px"><input type="checkbox" class="ml-adv-att"> 📎 ${mT('Attachments', 'PJ')}</label>
          <label style="display:inline-flex;align-items:center;gap:3px"><input type="checkbox" class="ml-adv-allf"> 📂 ${mT('All folders', 'Tous les dossiers')}</label>
          <button type="button" class="cmd-btn primary ml-adv-apply">🔎 ${mT('Filter', 'Filtrer')}</button>
          <button type="button" class="cmd-btn ml-adv-clear">✖ ${mT('Clear', 'Effacer')}</button>
        </div>

        <!-- Evolution-Style Workspace -->
        <div class="ml-workspace">
          <!-- Left Sidebar: Contextual Pane + Evolution Category Switcher -->
          <div class="ml-folders-col" style="width:${initSideW}px">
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

          <div class="ml-resizer ml-resizer-side" title="${mT('Drag to resize sidebar (double-click to reset)', 'Glisser pour redimensionner le menu (double-clic pour réinitialiser)')}"></div>

          <!-- Right Main Content Area (switches between Mail / Contacts / Calendar) -->
          <div class="ml-main-area">
            <!-- Section 1: Mail 2-pane (List + Reader) -->
            <div class="ml-sec-mail" style="display:flex;flex:1;min-width:0;min-height:0">
              <div class="ml-list-col" style="width:${initListW}px">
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
                <div class="ml-offline-banner">
                  <span class="ml-off-txt"></span>
                  <button type="button" class="cmd-btn ml-off-retry" style="padding:2px 7px;font-size:.72rem">🔄 ${mT('Sync now', 'Synchroniser')}</button>
                </div>
                <div class="ml-msg-list"></div>
                <div class="ml-pager">
                  <button type="button" class="cmd-btn ml-prev-p">◀</button>
                  <span class="ml-page-lbl">0</span>
                  <button type="button" class="cmd-btn ml-next-p">▶</button>
                </div>
              </div>
              <div class="ml-resizer ml-resizer-list" title="${mT('Drag to resize list (double-click to reset)', 'Glisser pour redimensionner la liste (double-clic pour réinitialiser)')}"></div>
              <div class="ml-reader-col">
                <div class="ml-empty-reader">
                  <div style="font-size:2.6rem;margin-bottom:8px">📧</div>
                  <div style="font-weight:600">${mT('Select a message to read', 'Sélectionnez un message à lire')}</div>
                  <small style="color:var(--win-muted)">${mT('Configure accounts, rules & templates in ⚙️ Config', 'Configurez vos comptes, règles et modèles dans ⚙️ Config')}</small>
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
    const mlWrap = b.querySelector('.ml-wrap');
    const foldersCol = b.querySelector('.ml-folders-col');
    const mailListCol = b.querySelector('.ml-sec-mail > .ml-list-col');

    function attachVerticalResizer(handleEl, targetEl, opts = {}) {
      if (!handleEl || !targetEl) return;
      const minW = opts.min || 150;
      const maxW = opts.max || 650;
      const defW = opts.defaultWidth || 240;
      const prefKey = opts.prefKey || '';
      const applyW = (w) => {
        const parentW = targetEl.parentElement ? targetEl.parentElement.clientWidth : 1200;
        const dynamicMax = Math.max(minW, Math.min(maxW, parentW - 220));
        const clamped = Math.round(Math.max(minW, Math.min(dynamicMax, w)));
        targetEl.style.width = `${clamped}px`;
        return clamped;
      };
      handleEl.addEventListener('dblclick', () => {
        const w = applyW(defW);
        if (prefKey) { prefs[prefKey] = w; savePrefs(); }
      });
      handleEl.addEventListener('pointerdown', (e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX;
        const startW = targetEl.getBoundingClientRect().width;
        let lastW = startW;
        handleEl.classList.add('dragging');
        mlWrap.classList.add('ml-resizing');
        try { handleEl.setPointerCapture(e.pointerId); } catch (_) {}

        const onMove = (ev) => {
          lastW = applyW(startW + (ev.clientX - startX));
        };
        const onUp = () => {
          handleEl.classList.remove('dragging');
          mlWrap.classList.remove('ml-resizing');
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          window.removeEventListener('pointercancel', onUp);
          if (prefKey) { prefs[prefKey] = lastW; savePrefs(); }
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
      });
    }

    attachVerticalResizer(b.querySelector('.ml-resizer-side'), foldersCol, {
      min: 150, max: 420, defaultWidth: 210, prefKey: 'sideWidth'
    });
    attachVerticalResizer(b.querySelector('.ml-resizer-list'), mailListCol, {
      min: 220, max: 680, defaultWidth: 340, prefKey: 'listWidth'
    });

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
    const advBar = b.querySelector('.ml-adv-bar');
    const selAllCb = b.querySelector('.ml-sel-all');
    const bulkStrip = b.querySelector('.ml-bulk-strip');
    const bulkCntEl = b.querySelector('.ml-bulk-cnt');
    const emptyFolderBtn = b.querySelector('.ml-empty-folder');
    const pageLbl = b.querySelector('.ml-page-lbl');
    const evoMailBadge = b.querySelector('.ml-evo-mail-badge');
    const evoCtBadge = b.querySelector('.ml-evo-ct-badge');
    const evoEvBadge = b.querySelector('.ml-evo-ev-badge');
    const offlineBanner = b.querySelector('.ml-offline-banner');
    const offlineTxt = b.querySelector('.ml-off-txt');
    const offlineRetryBtn = b.querySelector('.ml-off-retry');

    function updateOfflineBanner(isOffline, pendingQueue = 0) {
      state.isOffline = !!isOffline;
      state.pendingQueue = parseInt(pendingQueue, 10) || 0;
      if (state.isOffline || state.pendingQueue > 0) {
        const parts = [];
        if (state.isOffline) parts.push(`📡 ${mT('Offline mode (local database)', 'Mode hors-ligne (base locale)')}`);
        if (state.pendingQueue > 0) parts.push(`📤 ${state.pendingQueue} ${mT('queued', 'en attente')}`);
        offlineTxt.textContent = parts.join(' • ');
        offlineBanner.classList.add('show');
      } else {
        offlineBanner.classList.remove('show');
      }
    }

    function setSyncState(mode, errMsg = '') {
      state.busy = (mode === 'syncing');
      [topLed, sideLed].forEach(led => {
        led.classList.remove('ok', 'syncing', 'err', 'offline');
        led.classList.add(mode === 'syncing' ? 'syncing' : (mode === 'err' ? 'err' : (mode === 'offline' ? 'offline' : 'ok')));
      });
      if (mode === 'syncing') {
        const msg = mT('Syncing...', 'Synchro...');
        sideSyncTxt.textContent = msg;
        topLedBox.title = msg;
      } else if (mode === 'offline') {
        const msg = mT('Offline (Local DB)', 'Hors-ligne (Base locale)');
        sideSyncTxt.textContent = msg;
        topLedBox.title = errMsg || msg;
      } else if (mode === 'err') {
        sideSyncTxt.textContent = mT('Error', 'Erreur');
        topLedBox.title = errMsg || mT('Sync error', 'Erreur synchro');
      } else {
        state.lastSyncAt = (typeof fmtUserTime === 'function')
          ? fmtUserTime(new Date(), { forceSeconds: false })
          : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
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
      if (EX()) EX().updateDesktopMailBadge(unseen);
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
      emptyFolderBtn.style.display = Boolean(!state.unifiedMode && !state.specialView && curF && (curF.role === 'trash' || curF.role === 'junk')) ? 'inline-flex' : 'none';
    }

    function renderAccountsSelect() {
      if (!state.accounts.length) {
        accSel.innerHTML = `<option value="">${mT('No account configured', 'Aucun compte configuré')}</option>`;
        return;
      }
      const unifiedOpt = state.accounts.length > 1
        ? `<option value="__UNIFIED__" ${state.unifiedMode ? 'selected' : ''}>🌐 ${mT('Unified Inbox (All accounts)', 'Boîte unifiée (Tous les comptes)')}</option>`
        : '';
      accSel.innerHTML = unifiedOpt + state.accounts.map(a =>
        `<option value="${a.id}" ${!state.unifiedMode && String(a.id) === String(state.accountId) ? 'selected' : ''}>${escHtml(a.label || a.email_address)} (${escHtml(a.email_address)})</option>`
      ).join('');
    }

    function switchSection(sec) {
      state.section = sec;
      b.querySelectorAll('.ml-evo-btn').forEach(btn => btn.classList.toggle('active', btn.dataset.sec === sec));
      secMail.style.display = sec === 'mail' ? 'flex' : 'none';
      secContacts.style.display = sec === 'contacts' ? 'flex' : 'none';
      secCalendar.style.display = sec === 'calendar' ? 'flex' : 'none';
      accSel.style.display = sec === 'mail' ? 'inline-block' : 'none';
      b.querySelector('.ml-thread-toggle').style.display = sec === 'mail' ? 'inline-flex' : 'none';
      b.querySelector('.ml-ai-digest').style.display = sec === 'mail' ? 'inline-flex' : 'none';
      b.querySelector('.ml-run-rules').style.display = sec === 'mail' ? 'inline-flex' : 'none';
      b.querySelector('.ml-adv-toggle').style.display = sec === 'mail' ? 'inline-flex' : 'none';
      if (sec !== 'mail') advBar.classList.remove('open');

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
    meta._switchSection = switchSection;

    const contactsCtx = {
      state,
      prefs,
      sideDynamic,
      secContacts,
      mailApi,
      openComposeWindow: (opts) => openComposeWindow(opts),
      loadEvents: () => loadEvents(),
      reloadContacts: async () => {
        await loadContacts();
        if (state.section === 'contacts') {
          renderLeftSidebar();
          renderContactsWorkspace(false);
        }
      },
      openMailFromHistory: (uid, fld) => {
        switchSection('mail');
        openMessage(uid, state.accountId, fld || state.folder);
      },
      attachResizer: attachVerticalResizer,
      getCtListWidth: () => Math.max(230, Math.min(620, Number(prefs.ctListWidth) || 345))
    };

    const calendarCtx = {
      state,
      prefs,
      sideDynamic,
      secCalendar,
      mailApi,
      openComposeWindow: (opts) => openComposeWindow(opts),
      reloadEvents: async () => {
        await loadEvents();
        if (state.section === 'calendar') {
          renderLeftSidebar();
          renderCalendarWorkspace();
        }
      }
    };

    async function moveDraggedUidsToFolder(targetFolder, dragInfo) {
      if (!targetFolder || !dragInfo || !dragInfo.uids || !dragInfo.uids.length) return;
      const srcAcc = dragInfo.accountId || state.accountId;
      const srcFolder = dragInfo.folder || state.folder;
      if (targetFolder === srcFolder && String(srcAcc) === String(state.accountId)) return;
      setSyncState('syncing');
      const res = await mailApi('message_action', {
        account_id: srcAcc, folder: srcFolder, uids: dragInfo.uids.join(','), op: 'move', target_folder: targetFolder
      });
      if (res.ok) {
        if (state.currentMsg && dragInfo.uids.includes(state.currentMsg.uid)) { state.currentMsg = null; renderReader(); }
        state.selectedUids.clear();
        await loadFolders(true);
        await loadMessages(true);
        showToast(mT(`Moved ${dragInfo.uids.length} message(s)`, `${dragInfo.uids.length} message(s) déplacé(s)`), 'ok');
      } else {
        setSyncState('err', res.error);
        showToast(res.error || 'Error', 'err');
      }
    }

    function renderLeftSidebar() {
      if (state.section === 'mail') {
        updateFolderRoleButtons();
        const unifiedRow = state.accounts.length > 1 ? `
          <div class="ml-folder-row ml-uni-row ${state.unifiedMode && !state.specialView && !state.activeTagId ? 'active' : ''}">
            <span class="ml-folder-lbl">🌐 ${mT('Unified Inbox', 'Boîte unifiée')}</span>
          </div>` : '';
        const rows = state.folders.length
          ? state.folders.map(f => {
              const depth = (f.display.match(/\//g) || []).length;
              const pad = depth > 0 ? `padding-left:${10 + Math.min(depth, 3) * 12}px` : '';
              const isActive = !state.unifiedMode && !state.specialView && !state.activeTagId && f.name === state.folder;
              return `
                <div class="ml-folder-row ${isActive ? 'active' : ''}" data-fn="${escHtml(f.name)}" data-role="${escHtml(f.role)}" style="${pad}">
                  <span class="ml-folder-lbl" title="${escHtml(f.display)}">${folderIcon(f.role)} ${escHtml(f.display)}</span>
                  ${f.unseen > 0 ? `<span class="ml-badge">${f.unseen}</span>` : ''}
                </div>`;
            }).join('')
          : `<div style="padding:10px;color:var(--win-muted);font-size:.78rem">${mT('No folders', 'Aucun dossier')}</div>`;

        const pendSched = state.scheduled.filter(s => s.status === 'pending').length;
        const pendSnooze = state.snoozes.length;
        const fmtQSz = (b) => typeof formatBytes === 'function' ? formatBytes(b || 0) : `${((b || 0) / 1048576).toFixed(1)} Mo`;
        const imapQuotaHtml = state.quota ? (() => {
          const usedMb = (state.quota.used_kb / 1024).toFixed(1);
          const limMb = (state.quota.limit_kb / 1024).toFixed(0);
          const cls = state.quota.pct >= 90 ? 'crit' : (state.quota.pct >= 75 ? 'warn' : '');
          return `
            <div class="ml-quota-box" title="IMAP : ${usedMb} Mo / ${limMb} Mo (${state.quota.pct}%)">
              <div style="display:flex;justify-content:space-between"><span>☁️ IMAP</span><span>${state.quota.pct}%</span></div>
              <div class="ml-quota-bar"><div class="ml-quota-fill ${cls}" style="width:${state.quota.pct}%"></div></div>
            </div>`;
        })() : '';
        const localQuotaHtml = (state.localQuota && state.localQuota.quota_bytes > 0) ? (() => {
          const lq = state.localQuota;
          const pct = Math.min(100, Math.round(lq.pct || 0));
          const cls = pct >= 95 ? 'crit' : (pct >= 80 ? 'warn' : '');
          const tip = `${mT('IsrBox Unified Quota', 'Quota global IsrBox')} : ${fmtQSz(lq.total_used_bytes)} / ${lq.quota_gb} Go (${mT('Files', 'Fichiers')}: ${fmtQSz(lq.files_bytes)} · ${mT('Mail', 'Mails')}: ${fmtQSz(lq.mail_bytes)})`;
          return `
            <div class="ml-quota-box" title="${escHtml(tip)}">
              <div style="display:flex;justify-content:space-between"><span>💾 IsrBox</span><span>${pct}%</span></div>
              <div class="ml-quota-bar"><div class="ml-quota-fill ${cls}" style="width:${pct}%"></div></div>
              <div style="font-size:.66rem;color:var(--win-muted);margin-top:2px;display:flex;justify-content:space-between">
                <span>📁 ${fmtQSz(lq.files_bytes)}</span><span>📧 ${fmtQSz(lq.mail_bytes)}</span>
              </div>
            </div>`;
        })() : '';
        const quotaHtml = `${localQuotaHtml}${imapQuotaHtml}`;

        const tagsRows = state.tags.map(t => `
          <div class="ml-folder-row ml-tag-row ${String(state.activeTagId) === String(t.id) ? 'active' : ''}" data-tid="${t.id}">
            <span class="ml-folder-lbl" style="display:flex;align-items:center;gap:6px"><span class="ml-tag-dot" style="background:${escHtml(t.color)}"></span>${escHtml(t.name)}</span>
            ${t.msg_count > 0 ? `<span class="ml-count-pill">${t.msg_count}</span>` : ''}
          </div>`).join('');

        sideDynamic.innerHTML = `
          <div class="ml-folders-list">
            ${unifiedRow}
            ${rows}
            <div class="ml-side-section-hdr"><span>${mT('Follow-up', 'Suivi')}</span></div>
            <div class="ml-folder-row ml-sp-row ${state.specialView === 'scheduled' ? 'active' : ''}" data-sp="scheduled">
              <span class="ml-folder-lbl">⏰ ${mT('Scheduled', 'Programmés')}</span>
              ${pendSched > 0 ? `<span class="ml-count-pill">${pendSched}</span>` : ''}
            </div>
            <div class="ml-folder-row ml-sp-row ${state.specialView === 'snoozes' ? 'active' : ''}" data-sp="snoozes">
              <span class="ml-folder-lbl">🔔 ${mT('Reminders', 'Rappels')}</span>
              ${pendSnooze > 0 ? `<span class="ml-badge">${pendSnooze}</span>` : ''}
            </div>
            <div class="ml-side-section-hdr">
              <span>🏷️ ${mT('Tags', 'Étiquettes')}</span>
              <button type="button" class="cmd-btn ml-quick-add-tag" style="padding:0 5px;font-size:.68rem" title="${mT('New tag', 'Nouvelle étiquette')}">+</button>
            </div>
            ${tagsRows || `<div style="padding:4px 8px;font-size:.72rem;color:var(--win-muted)">${mT('No tags yet', 'Aucune étiquette')}</div>`}
          </div>
          ${quotaHtml}
          <div style="padding:6px 8px;border-top:1px solid var(--win-border)">
            <button type="button" class="btn-win sec ml-new-folder" style="width:100%;font-size:.74rem">➕ ${mT('New Folder', 'Nouveau dossier')}</button>
          </div>`;

        const uniEl = sideDynamic.querySelector('.ml-uni-row');
        if (uniEl) {
          uniEl.onclick = () => {
            state.unifiedMode = true; state.specialView = null; state.activeTagId = null;
            state.page = 1; state.selectedUids.clear();
            renderAccountsSelect(); renderLeftSidebar(); loadMessages(false);
          };
        }
        sideDynamic.querySelectorAll('.ml-folder-row[data-fn]').forEach(row => {
          row.onclick = () => {
            state.unifiedMode = false; state.specialView = null; state.activeTagId = null;
            state.folder = row.dataset.fn; state.page = 1; state.selectedUids.clear();
            renderAccountsSelect(); renderLeftSidebar(); loadMessages(false);
          };
          // Drag & Drop target to move emails into folder
          row.addEventListener('dragover', (e) => { e.preventDefault(); row.classList.add('drag-target'); });
          row.addEventListener('dragleave', () => row.classList.remove('drag-target'));
          row.addEventListener('drop', (e) => {
            e.preventDefault(); row.classList.remove('drag-target');
            try {
              const info = JSON.parse(e.dataTransfer.getData('application/x-isrmail-uids') || '{}');
              moveDraggedUidsToFolder(row.dataset.fn, info);
            } catch (_) {}
          });
          // Right-click folder management menu
          row.addEventListener('contextmenu', (e) => {
            e.preventDefault();
            if (!EX() || !state.accountId) return;
            const fn = row.dataset.fn;
            const role = row.dataset.role;
            const items = [
              { ico: '✓✓', label: mT('Mark all as read', 'Tout marquer comme lu'), onClick: async () => {
                const r = await mailApi('folder_action', { account_id: state.accountId, folder: fn, op: 'mark_all_read' });
                if (r.ok) { await loadFolders(true); if (state.folder === fn) await loadMessages(true); showToast(mT('Marked as read', 'Marqué comme lu'), 'ok'); }
              }},
              { ico: '📂', label: mT('New subfolder...', 'Nouveau sous-dossier...'), onClick: async () => {
                const sub = (prompt(mT(`Subfolder inside "${fn}":`, `Sous-dossier dans « ${fn} » :`)) || '').trim();
                if (!sub) return;
                const r = await mailApi('folder_create', { account_id: state.accountId, folder_name: sub, parent_folder: fn });
                if (r.ok) { state.folders = r.folders || state.folders; renderLeftSidebar(); showToast(mT('Subfolder created!', 'Sous-dossier créé !'), 'ok'); }
                else showToast(r.error || 'Error', 'err');
              }}
            ];
            if (role !== 'inbox') {
              items.push({ ico: '✏️', label: mT('Rename folder...', 'Renommer le dossier...'), onClick: async () => {
                const nn = (prompt(mT('New folder name:', 'Nouveau nom du dossier :'), fn) || '').trim();
                if (!nn || nn === fn) return;
                const r = await mailApi('folder_rename', { account_id: state.accountId, old_folder: fn, new_folder: nn });
                if (r.ok) { state.folders = r.folders || state.folders; if (state.folder === fn) state.folder = nn; renderLeftSidebar(); showToast(mT('Folder renamed!', 'Dossier renommé !'), 'ok'); }
                else showToast(r.error || 'Error', 'err');
              }});
            }
            if (role === 'trash' || role === 'junk') {
              items.push({ ico: '🧹', label: mT('Empty folder', 'Vider le dossier'), danger: true, onClick: async () => {
                if (!confirm(mT(`Empty "${fn}" permanently?`, `Vider définitivement « ${fn} » ?`))) return;
                const r = await mailApi('folder_action', { account_id: state.accountId, folder: fn, op: 'empty_folder' });
                if (r.ok) { await loadFolders(true); if (state.folder === fn) await loadMessages(true); showToast(mT('Folder emptied!', 'Dossier vidé !'), 'ok'); }
              }});
            }
            if (role === 'custom') {
              items.push('sep');
              items.push({ ico: '🗑️', label: mT('Delete folder', 'Supprimer le dossier'), danger: true, onClick: async () => {
                if (!confirm(mT(`Delete folder "${fn}"?`, `Supprimer le dossier « ${fn} » ?`))) return;
                const r = await mailApi('folder_delete', { account_id: state.accountId, folder: fn });
                if (r.ok) { state.folders = r.folders || state.folders; if (state.folder === fn) state.folder = 'INBOX'; renderLeftSidebar(); loadMessages(true); showToast(mT('Folder deleted', 'Dossier supprimé'), 'ok'); }
                else showToast(r.error || 'Error', 'err');
              }});
            }
            EX().showMailContextMenu(e.clientX, e.clientY, items);
          });
        });

        sideDynamic.querySelectorAll('.ml-sp-row').forEach(row => {
          row.onclick = () => {
            state.specialView = row.dataset.sp; state.activeTagId = null; state.unifiedMode = false;
            renderLeftSidebar(); renderSpecialListView();
          };
        });
        sideDynamic.querySelectorAll('.ml-tag-row').forEach(row => {
          row.onclick = () => {
            state.activeTagId = parseInt(row.dataset.tid, 10); state.specialView = null; state.unifiedMode = false;
            state.page = 1; renderLeftSidebar(); loadMessages(false);
          };
        });
        const addTagBtn = sideDynamic.querySelector('.ml-quick-add-tag');
        if (addTagBtn) addTagBtn.onclick = () => openConfigModal('tags');

        sideDynamic.querySelector('.ml-new-folder').onclick = async () => {
          if (!state.accountId) return;
          const fname = (prompt(mT('New folder name:', 'Nom du nouveau dossier :')) || '').trim();
          if (!fname) return;
          const res = await mailApi('folder_create', { account_id: state.accountId, folder_name: fname });
          if (res.ok) { state.folders = res.folders || state.folders; renderLeftSidebar(); showToast(mT('Folder created!', 'Dossier créé !'), 'ok'); }
          else showToast(res.error || 'Error', 'err');
        };
      } else if (state.section === 'contacts') {
        if (window.IsrContactsPro) {
          window.IsrContactsPro.renderSidebar(contactsCtx);
        }
      } else {
        if (window.IsrCalendarPro) {
          window.IsrCalendarPro.renderSidebar(calendarCtx);
        }
      }
    }

    /* ==================== CONTACTS WORKSPACE (CONTACTS PRO SUITE) ==================== */
    function renderContactsWorkspace(editNew = false, prefill = null) {
      if (window.IsrContactsPro) {
        window.IsrContactsPro.renderWorkspace(contactsCtx, editNew, prefill);
      }
    }

    /* ==================== CALENDAR WORKSPACE (CALENDRIER PRO SUITE) ==================== */
    function openEventModal(ev = null, defaultDate = '') {
      if (window.IsrCalendarPro) {
        window.IsrCalendarPro.openEventModal(calendarCtx, ev, defaultDate);
      }
    }

    function renderCalendarWorkspace() {
      if (window.IsrCalendarPro) {
        window.IsrCalendarPro.renderWorkspace(calendarCtx);
      }
    }

    /* ==================== SPECIAL VIEWS (SCHEDULED / SNOOZES), SNOOZE & TAG MODALS ==================== */
    function renderSpecialListView() {
      bulkStrip.style.display = 'none';
      if (state.specialView === 'scheduled') {
        pageLbl.textContent = `${state.scheduled.length} ${mT('scheduled', 'programmé(s)')}`;
        if (!state.scheduled.length) {
          msgListEl.innerHTML = `<div style="padding:20px;text-align:center;color:var(--win-muted);font-size:.82rem">⏰ ${mT('No scheduled emails.', 'Aucun email programmé.')}</div>`;
          return;
        }
        msgListEl.innerHTML = state.scheduled.map(s => `
          <div class="ml-msg-row" style="cursor:default">
            <div class="ml-msg-meta">
              <div class="ml-msg-top">
                <span class="ml-msg-from">⏰ ${escHtml(s.to)}</span>
                <span class="ml-msg-date">${escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(s.send_at, { forceSeconds: false }) : s.send_at)}</span>
              </div>
              <div class="ml-msg-subj">${escHtml(s.subject)}</div>
              <div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px;font-size:.72rem">
                <span style="color:${s.status === 'sent' ? '#4ade80' : (s.status === 'error' ? '#f87171' : 'var(--win-accent)')}">${escHtml(s.status)}${s.last_error ? ' — ' + escHtml(s.last_error) : ''}</span>
                <button type="button" class="cmd-btn ml-sched-cancel" data-sid="${s.id}" style="padding:2px 6px;font-size:.7rem">🗑️ ${mT('Cancel', 'Annuler')}</button>
              </div>
            </div>
          </div>`).join('');
        msgListEl.querySelectorAll('.ml-sched-cancel').forEach(btn => {
          btn.onclick = async () => {
            const r = await mailApi('scheduled_cancel', { scheduled_id: btn.dataset.sid });
            if (r.ok) { await loadMetaCollections(); renderLeftSidebar(); renderSpecialListView(); showToast(mT('Scheduled send cancelled', 'Envoi programmé annulé'), 'ok'); }
          };
        });
      } else if (state.specialView === 'snoozes') {
        pageLbl.textContent = `${state.snoozes.length} ${mT('reminders', 'rappel(s)')}`;
        if (!state.snoozes.length) {
          msgListEl.innerHTML = `<div style="padding:20px;text-align:center;color:var(--win-muted);font-size:.82rem">🔔 ${mT('No reminders.', 'Aucun rappel en attente.')}</div>`;
          return;
        }
        msgListEl.innerHTML = state.snoozes.map(sn => `
          <div class="ml-msg-row ${sn.status === 'due' ? 'unread' : ''}" data-sn-id="${sn.id}" data-sn-acc="${sn.account_id}" data-sn-fld="${escHtml(sn.folder)}" data-sn-uid="${escHtml(sn.uid)}">
            <div class="ml-msg-meta">
              <div class="ml-msg-top">
                <span class="ml-msg-from">${sn.status === 'due' ? '🔔 ' : '⏰ '}${escHtml(senderNameOnly(sn.sender))}</span>
                <span class="ml-msg-date">${escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(sn.remind_at, { forceSeconds: false }) : sn.remind_at)}</span>
              </div>
              <div class="ml-msg-subj">${escHtml(sn.subject)}</div>
              <div style="display:flex;justify-content:flex-end;margin-top:4px">
                <button type="button" class="cmd-btn ml-sn-dismiss" data-snid="${sn.id}" style="padding:2px 6px;font-size:.7rem">✓ ${mT('Dismiss', 'Terminé')}</button>
              </div>
            </div>
          </div>`).join('');
        msgListEl.querySelectorAll('.ml-sn-dismiss').forEach(btn => {
          btn.onclick = async (e) => {
            e.stopPropagation();
            const r = await mailApi('snooze_dismiss', { snooze_id: btn.dataset.snid });
            if (r.ok) { await loadMetaCollections(); renderLeftSidebar(); renderSpecialListView(); showToast(mT('Reminder dismissed', 'Rappel retiré'), 'ok'); }
          };
        });
        msgListEl.querySelectorAll('[data-sn-uid]').forEach(row => {
          row.onclick = (e) => {
            if (e.target.closest('button')) return;
            openMessage(row.dataset.snUid, row.dataset.snAcc, row.dataset.snFld);
          };
        });
      }
    }

    function openSnoozeModal(m) {
      const old = document.getElementById('ml-snooze-modal');
      if (old) old.remove();
      const nowD = new Date();
      const mkIso = (d) => `${toIsoDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
      const tonight = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate(), 18, 0);
      if (tonight <= nowD) tonight.setDate(tonight.getDate() + 1);
      const tomorrow = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() + 1, 9, 0);
      const in3d = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() + 3, 9, 0);
      const nextMon = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() + ((8 - nowD.getDay()) % 7 || 7), 9, 0);

      const modal = document.createElement('div');
      modal.id = 'ml-snooze-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:420px;width:92vw">
          <h3 style="margin:0 0 8px">🔔 ${mT('Remind me about this email', 'Me rappeler ce mail')}</h3>
          <div style="font-size:.78rem;color:var(--win-muted);margin-bottom:10px">${escHtml(m.subject)}</div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px">
            <button type="button" class="btn-win sec ml-sn-pre" data-dt="${mkIso(tonight)}">🌆 ${mT('This evening 18:00', 'Ce soir 18h00')}</button>
            <button type="button" class="btn-win sec ml-sn-pre" data-dt="${mkIso(tomorrow)}">🌅 ${mT('Tomorrow 09:00', 'Demain 09h00')}</button>
            <button type="button" class="btn-win sec ml-sn-pre" data-dt="${mkIso(in3d)}">📆 ${mT('In 3 days 09:00', 'Dans 3 jours 09h00')}</button>
            <button type="button" class="btn-win sec ml-sn-pre" data-dt="${mkIso(nextMon)}">🗓️ ${mT('Next Monday 09:00', 'Lundi prochain 09h')}</button>
          </div>
          <label class="ep-fld" style="margin-bottom:12px">${mT('Custom date & time', 'Date et heure personnalisées')}
            <input type="datetime-local" id="ml-sn-dt" value="${mkIso(tomorrow)}">
          </label>
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="btn-win sec" id="ml-sn-x">${mT('Cancel', 'Annuler')}</button>
            <button type="button" class="btn-win" id="ml-sn-ok">🔔 ${mT('Set Reminder', 'Planifier')}</button>
          </div>
        </div>`;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      modal.querySelector('#ml-sn-x').onclick = () => modal.remove();
      const saveSnooze = async (dtVal) => {
        const res = await mailApi('snooze_save', {
          payload: JSON.stringify({
            account_id: m.account_id || state.accountId,
            folder: m.folder || state.folder,
            uid: m.uid,
            subject: m.subject,
            sender: m.from,
            remind_at: dtVal
          })
        });
        if (res.ok) {
          modal.remove();
          await loadMetaCollections();
          renderLeftSidebar();
          showToast(mT(`Reminder set for ${res.remind_at}`, `Rappel planifié pour le ${res.remind_at}`), 'ok');
        } else showToast(res.error || 'Error', 'err');
      };
      modal.querySelectorAll('.ml-sn-pre').forEach(btn => btn.onclick = () => saveSnooze(btn.dataset.dt));
      modal.querySelector('#ml-sn-ok').onclick = () => saveSnooze(modal.querySelector('#ml-sn-dt').value);
      document.body.appendChild(modal);
    }

    function openTagPickerModal(m) {
      const old = document.getElementById('ml-tag-modal');
      if (old) old.remove();
      const curIds = new Set((m.tags || []).map(t => String(t.id)));
      const modal = document.createElement('div');
      modal.id = 'ml-tag-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:380px;width:92vw">
          <h3 style="margin:0 0 8px">🏷️ ${mT('Tags for email', 'Étiquettes du message')}</h3>
          <div style="display:flex;flex-direction:column;gap:5px;max-height:240px;overflow-y:auto;margin-bottom:10px" id="ml-tp-list">
            ${state.tags.length
              ? state.tags.map(t => `
                  <label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--win-border);border-radius:6px;cursor:pointer">
                    <input type="checkbox" class="ml-tp-chk" data-tid="${t.id}" ${curIds.has(String(t.id)) ? 'checked' : ''}>
                    <span class="ml-tag-dot" style="background:${escHtml(t.color)}"></span>
                    <span style="font-size:.83rem;font-weight:600">${escHtml(t.name)}</span>
                  </label>`).join('')
              : `<div style="font-size:.8rem;color:var(--win-muted)">${mT('No tags created yet. Create one below:', 'Aucune étiquette. Créez-en une ci-dessous :')}</div>`}
          </div>
          <div style="display:flex;gap:5px;margin-bottom:12px">
            <input type="color" id="ml-tp-col" value="#f59e0b" style="width:36px;height:30px;padding:2px">
            <input type="text" id="ml-tp-new" placeholder="${mT('New tag name...', 'Nouvelle étiquette...')}" style="flex:1">
            <button type="button" class="btn-win sec" id="ml-tp-add">+</button>
          </div>
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="btn-win" id="ml-tp-close">${mT('Done', 'Fermer')}</button>
          </div>
        </div>`;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      modal.querySelector('#ml-tp-close').onclick = () => modal.remove();
      modal.querySelectorAll('.ml-tp-chk').forEach(chk => {
        chk.onchange = async () => {
          const r = await mailApi('msg_tag_toggle', {
            account_id: m.account_id || state.accountId,
            folder: m.folder || state.folder,
            uid: m.uid,
            tag_id: chk.dataset.tid,
            mode: chk.checked ? 'add' : 'remove'
          });
          if (r.ok) {
            m.tags = r.tags || [];
            const lm = state.messages.find(x => x.uid === m.uid && String(x.account_id || state.accountId) === String(m.account_id || state.accountId));
            if (lm) lm.tags = m.tags;
            if (state.currentMsg && state.currentMsg.uid === m.uid) state.currentMsg.tags = m.tags;
            await loadMetaCollections();
            renderLeftSidebar(); renderMessages(); if (state.currentMsg && state.currentMsg.uid === m.uid) renderReader();
          }
        };
      });
      modal.querySelector('#ml-tp-add').onclick = async () => {
        const nm = modal.querySelector('#ml-tp-new').value.trim();
        const col = modal.querySelector('#ml-tp-col').value;
        if (!nm) return;
        const r = await mailApi('tag_save', { payload: JSON.stringify({ name: nm, color: col }) });
        if (r.ok) {
          if (r.id) {
            const tr = await mailApi('msg_tag_toggle', { account_id: m.account_id || state.accountId, folder: m.folder || state.folder, uid: m.uid, tag_id: r.id, mode: 'add' });
            if (tr.ok) m.tags = tr.tags || [];
          }
          await loadMetaCollections();
          renderLeftSidebar(); renderMessages(); if (state.currentMsg && state.currentMsg.uid === m.uid) renderReader();
          modal.remove(); openTagPickerModal(m);
        }
      };
      document.body.appendChild(modal);
    }

    function openPdfArchiveDialog(m) {
      const defName = (m.subject || 'email').replace(/[<>:"/\\|?*]+/g, '_').slice(0, 60) + '.pdf';
      U().openServerFileModal({
        mode: 'save',
        title: '📄 ' + mT('Archive email as PDF in IsrBox', 'Archiver ce mail en PDF dans IsrBox'),
        initialShare: 'home',
        initialRel: defName,
        placeholder: defName,
        onConfirm: async (sh, fullRel) => {
          const slash = fullRel.lastIndexOf('/');
          const relDir = slash >= 0 ? fullRel.slice(0, slash) : '';
          setSyncState('syncing');
          const res = await mailApi('export_pdf_share', {
            account_id: m.account_id || state.accountId,
            folder: m.folder || state.folder,
            uid: m.uid,
            share: sh,
            rel_dir: relDir
          });
          if (!res.ok) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); return; }
          setSyncState('ok');
          showToast(mT(`PDF saved to ${sh}/${res.rel}`, `PDF enregistré dans ${sh}/${res.rel}`), 'ok');
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        }
      });
    }

    /* ==================== MAIL LIST & READER ==================== */
    function renderMessages() {
      if (state.specialView) { renderSpecialListView(); return; }
      updateBulkBar();
      const totalPages = Math.max(1, Math.ceil(state.total / prefs.pageSize));
      pageLbl.textContent = `${state.page} / ${totalPages} (${state.total})`;
      if (!state.messages.length) {
        msgListEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--win-muted);font-size:.82rem">${mT('No messages in this folder.', 'Aucun message dans ce dossier.')}</div>`;
        return;
      }

      // Build display items (grouped by conversation thread if prefs.threadView is enabled)
      const displayRows = [];
      if (prefs.threadView) {
        const groups = new Map();
        state.messages.forEach(m => {
          const tk = `${m.account_id || state.accountId}:${m.thread_key || m.uid}`;
          if (!groups.has(tk)) groups.set(tk, []);
          groups.get(tk).push(m);
        });
        groups.forEach((arr, tk) => {
          displayRows.push({ msg: arr[0], threadKey: tk, threadCount: arr.length, isChild: false });
          if (arr.length > 1 && state.expandedThreads.has(tk)) {
            arr.slice(1).forEach(child => displayRows.push({ msg: child, threadKey: tk, threadCount: 0, isChild: true }));
          }
        });
      } else {
        state.messages.forEach(m => displayRows.push({ msg: m, threadKey: '', threadCount: 1, isChild: false }));
      }

      const curFolderObj = state.folders.find(f => f.name === state.folder);
      const isDraftsFolder = Boolean(!state.unifiedMode && curFolderObj && curFolderObj.role === 'drafts');

      msgListEl.innerHTML = displayRows.map(({ msg: m, threadKey, threadCount, isChild }) => {
        const mAccId = m.account_id || state.accountId;
        const mFld = m.folder || state.folder;
        const isActive = state.currentMsg && state.currentMsg.uid === m.uid && state.currentMsg.folder === mFld && String(state.currentMsg.account_id || state.accountId) === String(mAccId);
        const sender = senderNameOnly(m.from);
        const init = (sender[0] || '?').toUpperCase();
        const accPill = state.unifiedMode
          ? `<span class="ml-acc-pill" style="background:${escHtml(m.account_color || '#38bdf8')}">${escHtml((m.account_label || '').slice(0, 12))}</span>`
          : '';
        const folderPill = (state.advSearch.all_folders || state.activeTagId) && m.folder
          ? `<span class="ml-count-pill" style="font-size:.62rem;margin-right:4px">${escHtml(m.folder)}</span>`
          : '';
        const tagHtml = (m.tags && m.tags.length)
          ? `<div style="display:flex;gap:3px;flex-wrap:wrap;margin-top:2px">${m.tags.map(t => `<span class="ml-tag-chip" style="background:${escHtml(t.color)}">${escHtml(t.name)}</span>`).join('')}</div>`
          : '';
        const threadBtn = threadCount > 1
          ? `<button type="button" class="ml-thread-badge ml-th-exp" data-tk="${escHtml(threadKey)}" title="${mT('Expand conversation', 'Déplier la conversation')}">${state.expandedThreads.has(threadKey) ? '▾' : '▸'} ${threadCount}</button>`
          : '';
        return `
          <div class="ml-msg-row ${m.seen ? '' : 'unread'} ${isActive ? 'active' : ''} ${isChild ? 'ml-thread-child' : ''}" draggable="true" data-uid="${escHtml(m.uid)}" data-acc="${escHtml(mAccId)}" data-fld="${escHtml(mFld)}">
            <input type="checkbox" class="ml-msg-chk" data-uid="${escHtml(m.uid)}" ${state.selectedUids.has(m.uid) ? 'checked' : ''}>
            <button type="button" class="ml-star-btn ${m.starred ? 'on' : ''}" data-uid="${escHtml(m.uid)}" data-acc="${escHtml(mAccId)}" data-fld="${escHtml(mFld)}" title="${mT('Star', 'Favori')}">${m.starred ? '★' : '☆'}</button>
            <div class="ml-avatar" style="${state.unifiedMode ? `border:2px solid ${escHtml(m.account_color || '#38bdf8')}` : ''}">${escHtml(init)}</div>
            <div class="ml-msg-meta">
              <div class="ml-msg-top">
                <span class="ml-msg-from">${accPill}${m.high_priority ? '<span style="color:#ef4444" title="High priority">❗</span> ' : ''}${escHtml(sender)}</span>
                <span class="ml-msg-date" title="${escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(m.date) : m.date)}">${m.snooze ? '🔔 ' : ''}${m.has_attachments ? '📎 ' : ''}${escHtml(typeof fmtUserSmartDate === 'function' ? fmtUserSmartDate(m.date) : m.date)}</span>
              </div>
              <div class="ml-msg-subj" style="display:flex;align-items:center">${folderPill}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${m.answered ? '↩ ' : ''}${escHtml(m.subject)}</span>${threadBtn}</div>
              ${tagHtml}
            </div>
          </div>`;
      }).join('');

      msgListEl.querySelectorAll('.ml-th-exp').forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
          const tk = btn.dataset.tk;
          if (state.expandedThreads.has(tk)) state.expandedThreads.delete(tk);
          else state.expandedThreads.add(tk);
          renderMessages();
        };
      });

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
          const accId = btn.dataset.acc || state.accountId;
          const fld = btn.dataset.fld || state.folder;
          const m = state.messages.find(x => x.uid === uid && String(x.account_id || state.accountId) === String(accId));
          if (!m) return;
          const res = await mailApi('message_action', { account_id: accId, folder: fld, uids: uid, op: m.starred ? 'unstar' : 'star' });
          if (res.ok) {
            m.starred = !m.starred;
            if (state.currentMsg && state.currentMsg.uid === uid) state.currentMsg.starred = m.starred;
            renderMessages();
            if (state.currentMsg && state.currentMsg.uid === uid) renderReader();
          }
        };
      });
      msgListEl.querySelectorAll('.ml-msg-row').forEach(row => {
        const uid = row.dataset.uid;
        const accId = row.dataset.acc || state.accountId;
        const fld = row.dataset.fld || state.folder;
        const mObj = state.messages.find(x => x.uid === uid && String(x.account_id || state.accountId) === String(accId));

        row.onclick = (e) => {
          if (e.target.closest('input,button')) return;
          openMessage(uid, accId, fld);
        };
        if (isDraftsFolder) {
          row.ondblclick = async () => {
            await openMessage(uid, accId, fld);
            if (state.currentMsg && state.currentMsg.uid === uid) openComposeWindow({ mode: 'draft', msg: state.currentMsg });
          };
        }
        // Drag emails onto sidebar folders
        row.addEventListener('dragstart', (e) => {
          const uids = state.selectedUids.has(uid) && state.selectedUids.size > 0 ? Array.from(state.selectedUids) : [uid];
          e.dataTransfer.setData('application/x-isrmail-uids', JSON.stringify({ accountId: accId, folder: fld, uids }));
          e.dataTransfer.effectAllowed = 'move';
        });
        // Rich right-click context menu
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          if (!EX() || !mObj) return;
          const items = [
            { ico: '↩️', label: mT('Reply', 'Répondre'), onClick: async () => { await openMessage(uid, accId, fld); if (state.currentMsg) openComposeWindow({ mode: 'reply', msg: state.currentMsg }); } },
            { ico: '↪️', label: mT('Forward', 'Transférer'), onClick: async () => { await openMessage(uid, accId, fld); if (state.currentMsg) openComposeWindow({ mode: 'forward', msg: state.currentMsg }); } },
            'sep',
            { ico: mObj.seen ? '✉️' : '✓', label: mObj.seen ? mT('Mark as unread', 'Marquer non lu') : mT('Mark as read', 'Marquer lu'), onClick: async () => {
              const r = await mailApi('message_action', { account_id: accId, folder: fld, uids: uid, op: mObj.seen ? 'mark_unread' : 'mark_read' });
              if (r.ok) { mObj.seen = !mObj.seen; renderMessages(); loadFolders(true); }
            }},
            { ico: mObj.starred ? '☆' : '⭐', label: mObj.starred ? mT('Unstar', 'Retirer des favoris') : mT('Star', 'Ajouter aux favoris'), onClick: async () => {
              const r = await mailApi('message_action', { account_id: accId, folder: fld, uids: uid, op: mObj.starred ? 'unstar' : 'star' });
              if (r.ok) { mObj.starred = !mObj.starred; renderMessages(); }
            }},
            { ico: '🏷️', label: mT('Tags...', 'Étiquettes...'), onClick: () => openTagPickerModal(mObj) },
            { ico: '🔔', label: mT('Snooze / Remind...', 'Mettre en rappel (Snooze)...'), onClick: () => openSnoozeModal(mObj) },
            { ico: '⚡', label: mT('Create filter rule from sender', 'Créer une règle depuis l\'expéditeur'), onClick: () => {
              openConfigModal('rules', null, {
                name: 'Règle ' + senderNameOnly(mObj.from),
                match_field: 'from',
                match_op: 'contains',
                match_value: extractEmailOnly(mObj.from)
              });
            }},
            { ico: '📄', label: mT('Archive as PDF in IsrBox', 'Archiver en PDF dans IsrBox'), onClick: () => openPdfArchiveDialog(mObj) },
            'sep',
            { ico: '🗑️', label: mT('Delete', 'Supprimer'), danger: true, onClick: async () => {
              const r = await mailApi('message_action', { account_id: accId, folder: fld, uids: uid, op: 'delete' });
              if (r.ok) { if (state.currentMsg && state.currentMsg.uid === uid) { state.currentMsg = null; renderReader(); } await loadFolders(true); await loadMessages(true); }
            }}
          ];
          EX().showMailContextMenu(e.clientX, e.clientY, items);
        });
      });
    }

    function openRawSourceModal(m) {
      setSyncState('syncing');
      const mAccId = m.account_id || state.accountId;
      mailApi('message_raw', { account_id: mAccId, folder: m.folder, uid: m.uid }).then(res => {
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
                <a class="btn-win" href="/api/mail.php?download_eml=1&account_id=${encodeURIComponent(mAccId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}">⬇️ .eml</a>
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

      const mAccId = m.account_id || state.accountId;
      const hasHtml = Boolean(m.body_html && m.body_html.trim());
      const usePlain = state.showPlainText || !hasHtml;
      let cleanRes = { html: '', blockedRemote: 0 };
      if (!usePlain) cleanRes = sanitizeMailHtml(m.body_html, state.allowRemoteImgs);

      const isSiteDark = document.documentElement.getAttribute('data-theme') !== 'light';
      const useDarkRead = state.darkReadOverride !== null ? state.darkReadOverride : (prefs.darkReadMode && isSiteDark);

      const sec = m.auth_security || { level: 'unknown', spf: 'n/a', dkim: 'n/a', dmarc: 'n/a', warnings: [] };
      const secIcon = sec.level === 'ok' ? '🛡️' : (sec.level === 'danger' ? '🚨' : (sec.level === 'warn' ? '⚠️' : '❔'));
      const secLbl = sec.level === 'ok' ? mT('Verified', 'Vérifié') : (sec.level === 'danger' ? mT('Suspicious', 'Suspect') : (sec.level === 'warn' ? mT('Caution', 'Prudence') : 'SPF/DKIM'));

      const attHtml = (m.attachments && m.attachments.length) ? `
        <div class="ml-att-bar">
          <div style="font-size:.76rem;font-weight:600;color:var(--win-muted)">📎 ${mT('Attachments', 'Pièces jointes')} (${m.attachments.length}) <small style="font-weight:400">(${mT('click to preview', 'cliquer pour prévisualiser')})</small></div>
          <div class="ml-att-chips">
            ${m.attachments.map(a => `
              <div class="ml-att-chip clickable ml-att-prev" data-pid="${escHtml(a.part_id)}" title="${a.cached ? mT('Available offline • Click to preview', 'Disponible hors-ligne • Cliquer pour prévisualiser') : mT('Click to preview', 'Cliquer pour prévisualiser')}">
                <span>${typeof getFileIcon === 'function' ? getFileIcon(a.filename, false) : '📄'} ${escHtml(a.filename)} <small>(${typeof formatBytes === 'function' ? formatBytes(a.size) : (a.size + ' B')})</small>${a.cached ? `<span class="ml-att-cached-dot" title="${mT('Cached locally (available offline)', 'En cache local (disponible hors-ligne)')}">●</span>` : ''}</span>
                <a class="cmd-btn" href="/api/mail.php?download_att=1&account_id=${encodeURIComponent(mAccId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}&part_id=${encodeURIComponent(a.part_id)}" title="${mT('Download', 'Télécharger')}" onclick="event.stopPropagation()">⬇️</a>
                <button type="button" class="cmd-btn ml-att-save" data-pid="${escHtml(a.part_id)}" data-fn="${escHtml(a.filename)}" title="${mT('Save to IsrBox share', 'Enregistrer sur IsrBox')}">💾</button>
              </div>`).join('')}
          </div>
        </div>` : '';

      const curFolderObj = state.folders.find(f => f.name === m.folder);
      const isDraftMsg = Boolean(curFolderObj && curFolderObj.role === 'drafts');
      const folderOpts = state.folders.filter(f => f.name !== m.folder).map(f => `<option value="${escHtml(f.name)}">${escHtml(f.display)}</option>`).join('');
      const fromEmail = extractEmailOnly(m.from);
      const alreadyContact = state.contacts.some(c => c.email.toLowerCase() === fromEmail.toLowerCase());
      const tagChips = (m.tags || []).map(t => `<span class="ml-tag-chip" style="background:${escHtml(t.color)}">${escHtml(t.name)}</span>`).join(' ');

      const secWarnBanner = (sec.warnings && sec.warnings.length) ? `
        <div class="ml-banner-bar danger">
          <span>🚨 <strong>${mT('Security warning:', 'Alerte sécurité :')}</strong> ${escHtml(sec.warnings.join(' · '))}</span>
          <small style="opacity:.85">SPF: ${escHtml(sec.spf)} · DKIM: ${escHtml(sec.dkim)} · DMARC: ${escHtml(sec.dmarc)}</small>
        </div>` : '';

      const unsubBanner = m.unsubscribe ? `
        <div class="ml-banner-bar info">
          <span>📰 ${mT('Newsletter / mailing list detected', 'Newsletter / liste de diffusion détectée')}</span>
          <button type="button" class="cmd-btn ml-r-unsub">🚫 ${mT('Unsubscribe', 'Se désabonner')}</button>
        </div>` : '';

      const icsBanner = (m.ics_texts && m.ics_texts.length) ? `
        <div class="ml-banner-bar ics">
          <span>📅 ${mT('Calendar invitation (.ics) detected in this email', 'Invitation calendrier (.ics) détectée dans cet email')}</span>
          <button type="button" class="cmd-btn primary ml-r-imp-ics">➕ ${mT('Import into Calendar', 'Importer dans le Calendrier')}</button>
        </div>` : '';

      const draftBanner = isDraftMsg ? `
        <div class="ml-banner-bar info">
          <span>📝 ${mT('This message is a draft.', 'Ce message est un brouillon.')}</span>
          <button type="button" class="cmd-btn primary ml-r-edit-draft">✏️ ${mT('Continue editing draft', 'Continuer ce brouillon')}</button>
        </div>` : '';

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
            <button type="button" class="cmd-btn ml-r-tags" title="${mT('Tags', 'Étiquettes')}">🏷️</button>
            <button type="button" class="cmd-btn ml-r-snooze" title="${mT('Snooze / Reminder', 'Rappel (Snooze)')}">🔔</button>
            ${folderOpts ? `<select class="ml-r-move" style="width:auto;padding:3px 6px;font-size:.76rem"><option value="">📁 ${mT('Move...', 'Déplacer...')}</option>${folderOpts}</select>` : ''}
            <button type="button" class="cmd-btn ml-r-del" title="${mT('Delete (Del)', 'Supprimer (Suppr)')}">🗑️</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn ml-r-to-cal" title="${mT('Smart calendar event from email', 'Créer un événement calendrier (auto-détection)')}">📅+</button>
            <button type="button" class="cmd-btn ml-r-pdf" title="${mT('Archive email as PDF in IsrBox', 'Archiver le mail en PDF sur IsrBox')}">📄 PDF</button>
            ${hasHtml ? `<button type="button" class="cmd-btn ml-r-dark" title="${mT('Toggle Dark/Light reading mode', 'Basculer lecture sombre / claire')}">${useDarkRead ? '☀️' : '🌙'}</button>` : ''}
            ${hasHtml ? `<button type="button" class="cmd-btn ml-r-plain">${usePlain ? '🌐 HTML' : '📄 Text'}</button>` : ''}
            <button type="button" class="cmd-btn ml-r-dir" title="${mT('Switch reading direction (RTL / LTR)', 'Basculer le sens de lecture (Droite↔Gauche)')}">⇄ ${((state.readerDirOverride || detectDominantDir((m.body_text || U().stripHtmlToText(m.body_html) || '') + ' ' + (m.subject || ''))) === 'rtl') ? 'RTL' : 'LTR'}</button>
            <button type="button" class="cmd-btn ml-r-raw" title="${mT('Raw source (.eml)', 'Source brute (.eml)')}">&lt;/&gt;</button>
            <a class="cmd-btn" href="/api/mail.php?download_eml=1&account_id=${encodeURIComponent(mAccId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}" title="${mT('Download .eml', 'Télécharger .eml')}">⬇️ .eml</a>
            <button type="button" class="cmd-btn ml-r-print" title="${mT('Print', 'Imprimer')}">🖨️</button>
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px">
            <h3 class="ml-reader-subj" dir="auto" style="margin:0">${escHtml(m.subject)}</h3>
            <span class="ml-sec-badge ${sec.level}" title="SPF: ${escHtml(sec.spf)} | DKIM: ${escHtml(sec.dkim)} | DMARC: ${escHtml(sec.dmarc)}">${secIcon} ${escHtml(secLbl)}</span>
            ${tagChips}
          </div>
          <div class="ml-reader-meta">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span><strong>${mT('From:', 'De :')}</strong> ${escHtml(m.from)}</span>
              ${fromEmail && !alreadyContact ? `<button type="button" class="cmd-btn ml-add-sender-contact" style="padding:1px 6px;font-size:.7rem">➕ ${mT('Add contact', 'Ajouter contact')}</button>` : ''}
            </div>
            <div><strong>${mT('To:', 'À :')}</strong> ${escHtml(m.to)}</div>
            ${m.cc ? `<div><strong>Cc :</strong> ${escHtml(m.cc)}</div>` : ''}
            <div><strong>${mT('Date:', 'Date :')}</strong> ${escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(m.date) : m.date)}${m.snooze ? ` · <span style="color:var(--win-accent)">🔔 ${escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(m.snooze.remind_at, { forceSeconds: false }) : m.snooze.remind_at)}</span>` : ''}</div>
          </div>
        </div>
        ${secWarnBanner}
        ${draftBanner}
        ${icsBanner}
        ${unsubBanner}
        ${cleanRes.blockedRemote > 0 ? `
          <div class="ml-img-shield">
            <span>🛡️ ${mT(`${cleanRes.blockedRemote} remote image(s) blocked for privacy.`, `${cleanRes.blockedRemote} image(s) distante(s) bloquée(s) par sécurité.`, `${cleanRes.blockedRemote} imagen(es) remota(s) bloqueada(s) por privacidad.`)}</span>
            <button type="button" class="cmd-btn ml-load-imgs">🖼️ ${mT('Load remote images', 'Afficher les images')}</button>
          </div>` : ''}
        ${attHtml}
        <div class="ml-reader-body">
          ${usePlain
            ? (() => {
                const rDir = state.readerDirOverride || detectDominantDir((m.body_text || U().stripHtmlToText(m.body_html) || '') + ' ' + (m.subject || '')) || 'ltr';
                return `<pre class="ml-plain-body" dir="${rDir}" style="text-align:${rDir === 'rtl' ? 'right' : 'left'}">${escHtml(m.body_text || U().stripHtmlToText(m.body_html))}</pre>`;
              })()
            : `<iframe class="ml-html-frame ${useDarkRead ? 'dark-read' : ''}" sandbox="allow-popups allow-popups-to-escape-sandbox"></iframe>`}
        </div>`;

      const effReadDir = state.readerDirOverride || detectDominantDir((m.body_text || U().stripHtmlToText(m.body_html) || '') + ' ' + (m.subject || '')) || 'ltr';
      if (!usePlain) {
        const iframe = readerCol.querySelector('.ml-html-frame');
        const darkStyle = useDarkRead
          ? 'html,body{background:#111113 !important;color:#e4e4e7 !important}a{color:#38bdf8 !important}blockquote{border-color:#52525b;color:#a1a1aa}table,td,th,div,p,span{background-color:transparent !important;color:inherit !important;border-color:#3f3f46 !important}img{border-radius:4px}'
          : 'body{background:#ffffff;color:#1f2937}blockquote{border-color:#cbd5e1;color:#475569}a{color:#2563eb}';
        const dirStyle = effReadDir === 'rtl'
          ? 'body{direction:rtl;text-align:right}blockquote{margin:8px 0;padding-right:12px;border-right:3px solid}'
          : 'body{direction:ltr;text-align:left}blockquote{margin:8px 0;padding-left:12px;border-left:3px solid}';
        iframe.srcdoc = `<!DOCTYPE html><html dir="${effReadDir}"><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${state.allowRemoteImgs ? ' https: http:' : ''}; style-src 'unsafe-inline';"><style>body{font-family:'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.6;margin:16px;word-wrap:break-word}img{max-width:100%;height:auto}${dirStyle}${darkStyle}</style></head><body dir="${effReadDir}">${cleanRes.html}</body></html>`;
      }

      const secBadge = readerCol.querySelector('.ml-sec-badge');
      if (secBadge) {
        secBadge.onclick = () => {
          const lines = [
            `SPF : ${sec.spf}`,
            `DKIM : ${sec.dkim}`,
            `DMARC : ${sec.dmarc}`,
            sec.return_path ? `Return-Path : ${sec.return_path}` : '',
            sec.warnings && sec.warnings.length ? `\n⚠️ ${sec.warnings.join('\n⚠️ ')}` : '\n✅ Aucune anomalie détectée.'
          ].filter(Boolean).join('\n');
          alert(`🛡️ ${mT('Email Security Analysis', 'Analyse de sécurité de l\'email')}\n\n${lines}`);
        };
      }

      const loadImgBtn = readerCol.querySelector('.ml-load-imgs');
      if (loadImgBtn) loadImgBtn.onclick = () => { state.allowRemoteImgs = true; renderReader(); };
      const darkBtn = readerCol.querySelector('.ml-r-dark');
      if (darkBtn) darkBtn.onclick = () => { state.darkReadOverride = !useDarkRead; renderReader(); };
      const plainBtn = readerCol.querySelector('.ml-r-plain');
      if (plainBtn) plainBtn.onclick = () => { state.showPlainText = !state.showPlainText; renderReader(); };
      const dirBtn = readerCol.querySelector('.ml-r-dir');
      if (dirBtn) dirBtn.onclick = () => { state.readerDirOverride = (effReadDir === 'rtl' ? 'ltr' : 'rtl'); renderReader(); };

      const editDraftBtn = readerCol.querySelector('.ml-r-edit-draft');
      if (editDraftBtn) editDraftBtn.onclick = () => openComposeWindow({ mode: 'draft', msg: m });

      const unsubBtn = readerCol.querySelector('.ml-r-unsub');
      if (unsubBtn && m.unsubscribe) {
        unsubBtn.onclick = async () => {
          if (m.unsubscribe.http_url) {
            if (confirm(mT(`Open unsubscribe link?\n${m.unsubscribe.http_url}`, `Ouvrir le lien de désabonnement ?\n${m.unsubscribe.http_url}`))) {
              window.open(m.unsubscribe.http_url, '_blank', 'noopener,noreferrer');
            }
          } else if (m.unsubscribe.mailto) {
            if (!confirm(mT(`Send automatic unsubscribe email to ${m.unsubscribe.mailto}?`, `Envoyer un email de désabonnement automatique à ${m.unsubscribe.mailto} ?`))) return;
            const r = await mailApi('unsubscribe_mailto', { account_id: mAccId, mailto: m.unsubscribe.mailto });
            if (r.ok) showToast(mT(`Unsubscribe sent to ${r.sent_to}`, `Désabonnement envoyé à ${r.sent_to}`), 'ok');
            else showToast(r.error || 'Error', 'err');
          }
        };
      }

      const importIcsTextToCal = async (rawIcs) => {
        const parsed = parseIcsText(rawIcs);
        if (!parsed.length) { showToast(mT('No valid event found in .ics', 'Aucun événement valide trouvé dans le .ics'), 'err'); return; }
        let okCnt = 0;
        for (const ev of parsed) {
          const r = await mailApi('event_save', { payload: JSON.stringify(ev) });
          if (r.ok) okCnt++;
        }
        await loadEvents();
        showToast(mT(`Imported ${okCnt} calendar event(s)!`, `${okCnt} événement(s) ajouté(s) au Calendrier !`), 'ok');
      };

      const icsBtn = readerCol.querySelector('.ml-r-imp-ics');
      if (icsBtn && m.ics_texts) {
        icsBtn.onclick = () => importIcsTextToCal(m.ics_texts.join('\n'));
      }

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
      readerCol.querySelector('.ml-r-tags').onclick = () => openTagPickerModal(m);
      readerCol.querySelector('.ml-r-snooze').onclick = () => openSnoozeModal(m);
      readerCol.querySelector('.ml-r-pdf').onclick = () => openPdfArchiveDialog(m);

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
              { id: 'mail_summarize',     ico: '📝', lbl: mT('Summarize', 'Résumer') },
              { id: 'mail_reply',         ico: '✍️', lbl: mT('Draft reply', 'Rédiger réponse') },
              { id: 'mail_extract_event', ico: '📅', lbl: mT('Extract event', 'Extraire RDV') },
              { id: 'translate_fr',       ico: '🇫🇷', lbl: '→ FR' },
              { id: 'translate_en',       ico: '🇬🇧', lbl: '→ EN' },
              { id: 'translate_es',       ico: '🇪🇸', lbl: '→ ES' },
            ],
            applyLabel: mT('Use result', 'Utiliser le résultat'),
            onApply: (aiText) => {
              const trimmed = String(aiText || '').trim();
              if (trimmed.startsWith('{') && trimmed.includes('start_dt')) {
                try {
                  const evObj = JSON.parse(trimmed.replace(/^```json\s*|\s*```$/g, ''));
                  openEventModal({
                    id: null,
                    title: evObj.title || m.subject,
                    start_dt: evObj.start_dt || (toIsoDate(new Date()) + 'T10:00'),
                    end_dt: evObj.end_dt || evObj.start_dt || (toIsoDate(new Date()) + 'T11:00'),
                    all_day: 0,
                    location: evObj.location || '',
                    category: 'blue',
                    description: evObj.description || `From: ${m.from}`
                  });
                  return;
                } catch (_) {}
              }
              const htmlReply = escHtml(aiText).replace(/\n/g, '<br>');
              openComposeWindow({ mode: 'reply', msg: m, bodyHtml: htmlReply });
            }
          });
        };
      }
      readerCol.querySelector('.ml-r-raw').onclick = () => openRawSourceModal(m);
      readerCol.querySelector('.ml-r-to-cal').onclick = () => {
        const plainTxt = m.body_text || U().stripHtmlToText(m.body_html) || '';
        const guess = EX() ? EX().extractEventHeuristic(m.subject, plainTxt) : { title: m.subject, start_dt: toIsoDate(new Date()) + 'T10:00', end_dt: toIsoDate(new Date()) + 'T11:00', location: '' };
        openEventModal({ id: null, title: guess.title, start_dt: guess.start_dt, end_dt: guess.end_dt, all_day: 0, location: guess.location, category: 'blue', description: `From: ${m.from}\n\n${plainTxt.slice(0, 600)}` });
      };
      readerCol.querySelector('.ml-r-star').onclick = async () => {
        const res = await mailApi('message_action', { account_id: mAccId, folder: m.folder, uids: m.uid, op: m.starred ? 'unstar' : 'star' });
        if (res.ok) {
          m.starred = !m.starred;
          const lm = state.messages.find(x => x.uid === m.uid);
          if (lm) lm.starred = m.starred;
          renderMessages(); renderReader();
        }
      };
      readerCol.querySelector('.ml-r-unread').onclick = async () => {
        const res = await mailApi('message_action', { account_id: mAccId, folder: m.folder, uids: m.uid, op: 'mark_unread' });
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
          const res = await mailApi('message_action', { account_id: mAccId, folder: m.folder, uids: m.uid, op: 'move', target_folder: target });
          if (res.ok) { state.currentMsg = null; renderReader(); await loadFolders(true); await loadMessages(true); showToast(mT('Message moved!', 'Message déplacé !'), 'ok'); }
          else showToast(res.error || 'Error', 'err');
        };
      }
      readerCol.querySelector('.ml-r-del').onclick = async () => {
        const res = await mailApi('message_action', { account_id: mAccId, folder: m.folder, uids: m.uid, op: 'delete' });
        if (res.ok) { state.currentMsg = null; renderReader(); await loadFolders(true); await loadMessages(true); showToast(mT('Message deleted', 'Message supprimé'), 'ok'); }
        else showToast(res.error || 'Error', 'err');
      };
      readerCol.querySelector('.ml-r-print').onclick = () => {
        const bodyOut = usePlain ? `<pre style="white-space:pre-wrap">${escHtml(m.body_text)}</pre>` : cleanRes.html;
        const pFrame = document.createElement('iframe');
        pFrame.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden;pointer-events:none';
        pFrame.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:${state.allowRemoteImgs ? ' https: http:' : ''}; style-src 'unsafe-inline';"><title>${escHtml(m.subject)}</title></head><body style="font-family:Segoe UI,Arial,sans-serif;padding:24px"><h2>${escHtml(m.subject)}</h2><p><strong>From:</strong> ${escHtml(m.from)}<br><strong>To:</strong> ${escHtml(m.to)}<br><strong>Date:</strong> ${escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(m.date) : m.date)}</p><hr>${bodyOut}</body></html>`;
        document.body.appendChild(pFrame);
        pFrame.onload = () => {
          try { pFrame.contentWindow.focus(); pFrame.contentWindow.print(); } catch (_) {}
          setTimeout(() => pFrame.remove(), 60000);
        };
      };
      readerCol.querySelectorAll('.ml-att-prev').forEach(chip => {
        chip.onclick = (e) => {
          if (e.target.closest('a,button')) return;
          const att = (m.attachments || []).find(a => String(a.part_id) === String(chip.dataset.pid));
          if (att && EX()) {
            EX().openAttachmentPreviewModal({
              accountId: mAccId, folder: m.folder, uid: m.uid, att, mailApi,
              onImportIcs: importIcsTextToCal
            });
          }
        };
      });
      readerCol.querySelectorAll('.ml-att-save').forEach(btn => {
        btn.onclick = (e) => {
          e.stopPropagation();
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
              const res = await mailApi('attachment_save_share', { account_id: mAccId, folder: m.folder, uid: m.uid, part_id: partId, share: sh, rel_dir: relDir });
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
      const targetAccId = (opts.msg && opts.msg.account_id) || opts.accountId || state.accountId;
      if (!targetAccId) {
        showToast(mT('Configure a mail account first.', 'Configurez d\'abord un compte mail.'), 'err');
        openConfigModal('accounts');
        return;
      }
      const acc = state.accounts.find(a => String(a.id) === String(targetAccId)) || state.accounts[0];
      const identities = getAccountIdentities(acc);

      let toVal = opts.to || '', ccVal = opts.cc || '', bccVal = opts.bcc || '', subjVal = opts.subject || '', initHtml = opts.bodyHtml || '', inReplyTo = opts.inReplyTo || '';
      let draftUid = opts.draftUid || '';
      let draftFolder = opts.draftFolder || '';

      if (opts.msg && opts.mode === 'draft') {
        const orig = opts.msg;
        toVal = orig.to || '';
        ccVal = orig.cc || '';
        subjVal = orig.subject === '(Sans objet)' ? '' : (orig.subject || '');
        initHtml = orig.body_html
          ? sanitizeMailHtml(orig.body_html, state.allowRemoteImgs).html
          : escHtml(orig.body_text || '').replace(/\n/g, '<br>');
        draftUid = orig.uid || '';
        draftFolder = orig.folder || '';
      } else if (opts.msg) {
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
          initHtml = `${opts.bodyHtml ? opts.bodyHtml : '<p></p>'}${quote}`;
        } else if (opts.mode === 'forward') {
          subjVal = /^(fwd|tr):/i.test(orig.subject) ? orig.subject : ('Fwd: ' + orig.subject);
          initHtml = `<p></p>${quote}`;
        }
      }

      if (!opts.skipAutoSig && opts.mode !== 'draft') {
        const sigHtml = EX() ? EX().getSignatureHtmlForIdentity(acc, identities[0]?.email) : (acc && acc.signature ? `<p style="color:#64748b">--<br>${escHtml(acc.signature).replace(/\n/g, '<br>')}</p>` : '');
        if (sigHtml) {
          initHtml = `<p></p><div class="mc-sig-block">${sigHtml}</div>` + initHtml;
        }
      }

      const winTitle = opts.mode === 'draft'
        ? mT('Edit Draft', 'Modifier brouillon')
        : (opts.mode === 'reply'
          ? mT('Reply', 'Répondre')
          : (opts.mode === 'replyall' ? mT('Reply All', 'Répondre à tous') : (opts.mode === 'forward' ? mT('Forward', 'Transférer') : mT('New Message', 'Nouveau message'))));

      const cWin = createOSWindow({
        title: subjVal ? `${winTitle} — ${subjVal}` : winTitle,
        icon: '✉️',
        width: 880,
        height: 675,
        resizable: true,
        type: 'mail_compose'
      });

      const pcFiles = Array.isArray(opts.pcFiles) ? opts.pcFiles.slice() : [];
      const shareFiles = Array.isArray(opts.shareFiles) ? opts.shareFiles.slice() : [];
      const contactOpts = state.contacts.map(c => `<option value="${escHtml(c.email)}">${escHtml(c.name)} (${escHtml(c.email)})</option>`).join('');
      const tplOpts = state.templates.map(t => `<option value="${t.id}">${escHtml(t.name)}</option>`).join('');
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
              <select class="mc-prio" title="${mT('Priority', 'Priorité')}" style="width:112px;padding:4px 6px;font-size:.78rem">
                <option value="normal">${mT('Normal', 'Normale')}</option>
                <option value="high">🔴 ${mT('High', 'Haute')}</option>
                <option value="low">🔵 ${mT('Low', 'Basse')}</option>
              </select>
              <label style="display:inline-flex;align-items:center;gap:4px;font-size:.74rem;color:var(--win-muted);white-space:nowrap" title="${mT('Request read receipt', 'Demander un accusé de lecture')}">
                <input type="checkbox" class="mc-receipt" ${opts.readReceipt ? 'checked' : ''}> ✓ ${mT('Receipt', 'Accusé')}
              </label>
            </div>
            <div class="mc-row">
              <label class="mc-lbl">${mT('To:', 'À :')}</label>
              <input type="text" class="mc-to" list="${dlId}" value="${escHtml(toVal)}" placeholder="${mT('Recipients (comma-separated)...', 'Destinataires (séparés par des virgules)...')}" style="flex:1">
              ${state.contacts.length ? `<select class="mc-pick-ct" style="width:140px;font-size:.76rem;padding:4px 6px"><option value="">📇 ${mT('+ Contact', '+ Contact')}</option>${contactOpts}</select>` : ''}
            </div>
            <div class="mc-row">
              <label class="mc-lbl">Cc / Bcc :</label>
              <input type="text" class="mc-cc" list="${dlId}" value="${escHtml(ccVal)}" placeholder="Cc" style="flex:1">
              <input type="text" class="mc-bcc" list="${dlId}" value="${escHtml(bccVal)}" placeholder="Bcc / Cci" style="flex:1">
            </div>
            <div class="mc-row">
              <label class="mc-lbl">${mT('Subject:', 'Objet :')}</label>
              <input type="text" class="mc-subj" dir="auto" value="${escHtml(subjVal)}" placeholder="${mT('Message subject...', 'Objet du message...')}" style="flex:1;font-weight:600">
            </div>
          </div>

          <!-- Rich Editorial Formatting Toolbar -->
          <div class="np-subbar mc-rich-bar">
            <button type="button" class="cmd-btn" data-mc="undo" title="${mT('Undo', 'Annuler')}">↶</button>
            <button type="button" class="cmd-btn" data-mc="redo" title="${mT('Redo', 'Rétablir')}">↷</button>
            <div class="cmd-sep"></div>
            <select class="mc-tpl-sel" title="${mT('Insert template', 'Insérer un modèle')}" style="width:auto;max-width:140px;padding:2px 5px;font-size:.75rem">
              <option value="">📋 ${mT('Templates', 'Modèles')}</option>
              ${tplOpts}
            </select>
            <button type="button" class="cmd-btn mc-tpl-save" title="${mT('Save current email as template', 'Enregistrer comme modèle')}">📋+</button>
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
            <label class="cmd-btn" title="${mT('Text color', 'Couleur du texte')}" style="gap:2px;padding:2px 5px">🎨<input type="color" class="mc-fore" value="#1a1a1a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
            <label class="cmd-btn" title="${mT('Highlight color', 'Surlignage')}" style="gap:2px;padding:2px 5px">🖍️<input type="color" class="mc-hilite" value="#fef08a" style="width:16px;height:16px;padding:0;border:none;background:none;cursor:pointer"></label>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" data-mblk="H2" title="H2">H2</button>
            <button type="button" class="cmd-btn" data-mblk="P" title="P">P</button>
            <button type="button" class="cmd-btn" data-mblk="BLOCKQUOTE" title="${mT('Quote', 'Citation')}">❝</button>
            <button type="button" class="cmd-btn" data-mblk="PRE" title="${mT('Code block', 'Bloc code')}">&lt;/&gt;</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" data-mc="justifyLeft" title="${mT('Align left', 'Gauche')}">⬅</button>
            <button type="button" class="cmd-btn" data-mc="justifyCenter" title="${mT('Center', 'Centrer')}">⬌</button>
            <button type="button" class="cmd-btn" data-mc="justifyRight" title="${mT('Align right', 'Droite')}">➡</button>
            <button type="button" class="cmd-btn mc-dir-ltr" title="${mT('Left-to-Right (Ctrl+Shift+L)', 'Écrire de gauche à droite (Ctrl+Maj+L)')}" style="font-size:.72rem;font-weight:700">LTR ⇥</button>
            <button type="button" class="cmd-btn mc-dir-rtl" title="${mT('Right-to-Left — Hebrew / Arabic (Ctrl+Shift+R)', 'Écrire de droite à gauche — Hébreu / Arabe (Ctrl+Maj+R)')}" style="font-size:.72rem;font-weight:700">⇤ RTL</button>
            <button type="button" class="cmd-btn primary mc-dir-auto" title="${mT('Auto-detect Hebrew/RTL or Latin/LTR as you type', 'Détection automatique clavier Hébreu / Français')}" style="font-size:.7rem">🌐 Auto</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" data-mc="insertUnorderedList" title="${mT('Bullets', 'Puces')}">•</button>
            <button type="button" class="cmd-btn" data-mc="insertOrderedList" title="${mT('Numbered', 'Numérotée')}">1.</button>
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
          <div class="mc-editor" contenteditable="true" dir="auto" style="font-size:${prefs.composeFontSize || 15}px">${initHtml}</div>

          <!-- Compose Footer Actions -->
          <div class="mc-footer">
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec mc-draft">💾 ${mT('Save Draft', 'Brouillon')}</button>
              <button type="button" class="btn-win sec mc-ai-btn" title="${mT('IsrBox AI: Polish, fix, tone or draft email', 'IsrBox AI : Peaufiner, corriger, changer le ton ou rédiger')}">✨ IA</button>
              <span class="ml-autosave-lbl"></span>
            </div>
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec mc-cancel">${mT('Discard', 'Fermer')}</button>
              <button type="button" class="btn-win sec mc-sched-btn" title="${mT('Schedule send for later', 'Envoyer plus tard (programmé)')}">⏰ ${mT('Later', 'Plus tard')}</button>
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
      const autosaveLbl = cw.querySelector('.ml-autosave-lbl');
      const btnDirLtr = cw.querySelector('.mc-dir-ltr');
      const btnDirRtl = cw.querySelector('.mc-dir-rtl');
      const btnDirAuto = cw.querySelector('.mc-dir-auto');

      // Smart Hebrew/Arabic RTL & Latin LTR Auto-Detection + Manual Toggle
      let dirAutoEnabled = true;
      let composeDocDir = detectFirstStrongDir(subjVal) || 'ltr';

      const updateDirButtons = (activeDir) => {
        const eff = activeDir || composeDocDir || 'ltr';
        btnDirAuto.classList.toggle('primary', dirAutoEnabled);
        btnDirRtl.classList.toggle('primary', eff === 'rtl');
        btnDirLtr.classList.toggle('primary', eff === 'ltr');
      };

      const getActiveComposeBlock = () => {
        const sel = window.getSelection();
        let node = (sel && sel.rangeCount > 0 && bodyEl.contains(sel.anchorNode)) ? sel.anchorNode : null;
        if (!node) return null;
        if (node.nodeType === 3) node = node.parentNode;
        while (node && node !== bodyEl) {
          if (node.classList && (node.classList.contains('mc-sig-block') || node.classList.contains('mc-quote'))) return null;
          if (/^(P|DIV|LI|BLOCKQUOTE|H[1-6]|PRE)$/.test(node.tagName)) return node;
          node = node.parentNode;
        }
        return null;
      };

      const applyDirToEl = (el, dir, isManual = false) => {
        if (!el) return;
        const d = (dir === 'rtl') ? 'rtl' : 'ltr';
        el.setAttribute('dir', d);
        el.style.direction = d;
        el.style.textAlign = (d === 'rtl') ? 'right' : 'left';
        if (isManual) el.dataset.manualDir = d;
      };

      const setComposeDirection = (dir, isManual = true) => {
        const d = (dir === 'rtl') ? 'rtl' : 'ltr';
        if (isManual) dirAutoEnabled = false;
        const blk = getActiveComposeBlock();
        if (blk) {
          applyDirToEl(blk, d, isManual);
        }
        // Also update the root editor direction when manual or when editing the main body
        if (isManual || !blk || blk === bodyEl.firstElementChild) {
          composeDocDir = d;
          applyDirToEl(bodyEl, d, false);
        }
        updateDirButtons(d);
      };

      const syncSubjectDir = () => {
        const d = detectFirstStrongDir(subjInp.value);
        if (d) {
          subjInp.dir = d;
          subjInp.style.textAlign = d === 'rtl' ? 'right' : 'left';
        } else {
          subjInp.dir = 'auto';
          subjInp.style.textAlign = '';
        }
      };
      syncSubjectDir();

      const autoDetectEditorDir = (hintKey = '') => {
        if (!dirAutoEnabled) return;
        const keyDir = hintKey && hintKey.length === 1 ? detectFirstStrongDir(hintKey) : null;
        const blk = getActiveComposeBlock();
        if (blk) {
          if (blk.dataset.manualDir) {
            updateDirButtons(blk.dataset.manualDir);
            return;
          }
          const txt = (blk.innerText || blk.textContent || '').trim();
          const detected = detectFirstStrongDir(txt) || keyDir;
          if (detected) {
            applyDirToEl(blk, detected, false);
            if (blk === bodyEl.firstElementChild) {
              composeDocDir = detected;
              applyDirToEl(bodyEl, detected, false);
            }
            updateDirButtons(detected);
          }
          return;
        }
        // Typing directly inside root bodyEl (exclude signature/quote)
        const clone = bodyEl.cloneNode(true);
        clone.querySelectorAll('.mc-sig-block, .mc-quote').forEach(x => x.remove());
        const plain = (clone.innerText || clone.textContent || '').trim();
        const detected = detectFirstStrongDir(plain) || keyDir;
        if (detected) {
          composeDocDir = detected;
          applyDirToEl(bodyEl, detected, false);
          updateDirButtons(detected);
        }
      };

      btnDirLtr.onclick = () => { restoreSel(); setComposeDirection('ltr', true); };
      btnDirRtl.onclick = () => { restoreSel(); setComposeDirection('rtl', true); };
      btnDirAuto.onclick = () => {
        dirAutoEnabled = !dirAutoEnabled;
        if (dirAutoEnabled) {
          bodyEl.querySelectorAll('[data-manual-dir]').forEach(el => delete el.dataset.manualDir);
          autoDetectEditorDir();
          showToast(mT('Auto direction detection ON (Hebrew / Latin)', 'Détection automatique activée (Hébreu / Français)'), 'ok');
        } else {
          showToast(mT('Direction locked manually', 'Sens d\'écriture verrouillé manuellement'), 'info');
        }
        updateDirButtons();
      };

      bodyEl.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.shiftKey) {
          if (e.key.toLowerCase() === 'r') { e.preventDefault(); setComposeDirection('rtl', true); return; }
          if (e.key.toLowerCase() === 'l') { e.preventDefault(); setComposeDirection('ltr', true); return; }
        }
        if (dirAutoEnabled && !e.ctrlKey && !e.metaKey && !e.altKey && e.key && e.key.length === 1) {
          const kd = detectFirstStrongDir(e.key);
          if (kd) {
            const blk = getActiveComposeBlock();
            const curTxt = blk ? (blk.innerText || '').trim() : '';
            if (!curTxt) autoDetectEditorDir(e.key);
          }
        }
      });

      let dirty = false;
      const markDirty = () => { dirty = true; };
      bodyEl.addEventListener('input', () => { markDirty(); autoDetectEditorDir(); });
      bodyEl.addEventListener('paste', () => { setTimeout(() => { markDirty(); autoDetectEditorDir(); }, 20); });
      bodyEl.addEventListener('mouseup', () => {
        const blk = getActiveComposeBlock();
        const cur = (blk && blk.getAttribute('dir')) || bodyEl.getAttribute('dir') || composeDocDir;
        updateDirButtons(cur);
      });
      toInp.addEventListener('input', markDirty);
      subjInp.addEventListener('input', () => { markDirty(); syncSubjectDir(); });
      if (composeDocDir === 'rtl') applyDirToEl(bodyEl, 'rtl', false);
      updateDirButtons(composeDocDir);

      // Update per-alias HTML signature dynamically when switching From identity
      fromSel.onchange = () => {
        if (!EX()) return;
        const sigHtml = EX().getSignatureHtmlForIdentity(acc, fromSel.value);
        const existingSig = bodyEl.querySelector('.mc-sig-block');
        if (existingSig) {
          existingSig.innerHTML = sigHtml || '';
        } else if (sigHtml) {
          bodyEl.insertAdjacentHTML('beforeend', `<div class="mc-sig-block">${sigHtml}</div>`);
        }
      };

      // Templates insert & quick save
      const tplSel = cw.querySelector('.mc-tpl-sel');
      tplSel.onchange = () => {
        const tid = tplSel.value; tplSel.value = '';
        if (!tid) return;
        const tpl = state.templates.find(x => String(x.id) === String(tid));
        if (!tpl) return;
        if (tpl.subject && !subjInp.value.trim()) subjInp.value = tpl.subject;
        restoreSel();
        document.execCommand('insertHTML', false, U().sanitizeHtml(tpl.body_html || ''));
        markDirty();
      };
      cw.querySelector('.mc-tpl-save').onclick = async () => {
        const name = (prompt(mT('Template name:', 'Nom du modèle :'), subjInp.value.trim() || '') || '').trim();
        if (!name) return;
        const r = await mailApi('template_save', {
          payload: JSON.stringify({ name, subject: subjInp.value.trim(), body_html: U().sanitizeHtml(bodyEl.innerHTML) })
        });
        if (r.ok) {
          await loadMetaCollections();
          tplSel.innerHTML = `<option value="">📋 ${mT('Templates', 'Modèles')}</option>` + state.templates.map(t => `<option value="${t.id}">${escHtml(t.name)}</option>`).join('');
          showToast(mT('Template saved!', 'Modèle enregistré !'), 'ok');
        } else showToast(r.error || 'Error', 'err');
      };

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
          markDirty();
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
      renderComposeAtts();

      // Rich bar bindings
      cw.querySelectorAll('[data-mc]').forEach(btn => btn.onclick = () => { restoreSel(); document.execCommand(btn.dataset.mc, false, null); markDirty(); });
      cw.querySelectorAll('[data-mblk]').forEach(btn => btn.onclick = () => { restoreSel(); document.execCommand('formatBlock', false, btn.dataset.mblk); markDirty(); });
      cw.querySelector('.mc-font-fam').onchange = (e) => { restoreSel(); document.execCommand('fontName', false, e.target.value); markDirty(); };
      cw.querySelector('.mc-font-sz').onchange = (e) => { restoreSel(); document.execCommand('fontSize', false, e.target.value); markDirty(); };
      cw.querySelector('.mc-fore').oninput = (e) => { restoreSel(); document.execCommand('foreColor', false, e.target.value); markDirty(); };
      cw.querySelector('.mc-hilite').oninput = (e) => { restoreSel(); if (!document.execCommand('hiliteColor', false, e.target.value)) document.execCommand('backColor', false, e.target.value); markDirty(); };
      cw.querySelector('.mc-emoji-sel').onchange = (e) => {
        const em = e.target.value; e.target.value = '';
        if (!em) return;
        restoreSel(); document.execCommand('insertText', false, em); markDirty();
      };
      const imgInp = cw.querySelector('.mc-img-inp');
      cw.querySelector('.mc-ins-img').onclick = () => { saveSel(); imgInp.click(); };
      imgInp.onchange = (e) => {
        const f = e.target.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = () => { restoreSel(); document.execCommand('insertHTML', false, `<img src="${rd.result}" style="max-width:100%;height:auto;border-radius:4px;margin:4px 0"/>`); markDirty(); };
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
        restoreSel(); document.execCommand('insertHTML', false, html); markDirty();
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
        markDirty();
      };

      const attInp = cw.querySelector('.mc-att-inp');
      cw.querySelector('.mc-att-pc').onclick = () => attInp.click();
      attInp.onchange = (e) => { for (const f of e.target.files) pcFiles.push(f); attInp.value = ''; renderComposeAtts(); markDirty(); };
      cw.querySelector('.mc-att-share').onclick = () => {
        U().openServerFileModal({
          mode: 'open',
          title: '📁 ' + mT('Attach file from IsrBox', 'Joindre un fichier depuis IsrBox'),
          initialShare: 'home',
          onConfirm: (sh, rel, name) => { shareFiles.push({ share: sh, rel, name }); renderComposeAtts(); markDirty(); }
        });
      };

      let autoSaveTimer = null;
      const closeCompose = () => {
        if (autoSaveTimer) { clearInterval(autoSaveTimer); autoSaveTimer = null; }
        cWin.el.querySelector('.act-close')?.click();
      };
      cWin.cleanups.push(() => { if (autoSaveTimer) clearInterval(autoSaveTimer); });

      const buildPayload = () => {
        const selOpt = fromSel.options[fromSel.selectedIndex];
        const cleanBody = U().sanitizeHtml(bodyEl.innerHTML);
        const plainBody = bodyEl.innerText || '';
        const effDir = (bodyEl.getAttribute('dir') === 'rtl' || bodyEl.getAttribute('dir') === 'ltr')
          ? bodyEl.getAttribute('dir')
          : (detectDominantDir(plainBody) || composeDocDir || 'ltr');
        const wrappedHtml = `<div dir="${effDir}" style="direction:${effDir};text-align:${effDir === 'rtl' ? 'right' : 'left'}">${cleanBody}</div>`;
        return {
          from_email: fromSel.value,
          from_name: selOpt ? (selOpt.dataset.name || '') : '',
          to: toInp.value.trim(),
          cc: cw.querySelector('.mc-cc').value.trim(),
          bcc: cw.querySelector('.mc-bcc').value.trim(),
          subject: subjInp.value.trim(),
          priority: cw.querySelector('.mc-prio').value,
          read_receipt: cw.querySelector('.mc-receipt').checked,
          body_html: wrappedHtml,
          body_text: plainBody,
          in_reply_to: inReplyTo,
          share_attachments: shareFiles,
          replace_draft_uid: draftUid,
          replace_draft_folder: draftFolder
        };
      };

      async function transmitMail(actionName, payloadObj, filesList, extraFields = {}, silent = false) {
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', actionName);
        fd.append('account_id', String(acc.id));
        fd.append('payload', JSON.stringify(payloadObj));
        for (const [k, v] of Object.entries(extraFields)) fd.append(k, v);
        (filesList || []).forEach(f => fd.append('attachments[]', f));
        const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
        const res = await r.json();
        if (!res.ok) {
          if (!silent) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); }
          return res;
        }
        if (!silent) setSyncState('ok');
        return res;
      }

      // Auto-save draft every 30s when dirty
      if (prefs.autoSaveDraft) {
        autoSaveTimer = setInterval(async () => {
          if (!dirty || !cWin.el.isConnected) return;
          if (!toInp.value.trim() && !subjInp.value.trim() && !(bodyEl.innerText || '').trim()) return;
          dirty = false;
          try {
            const res = await transmitMail('save_draft', buildPayload(), [], {}, true);
            if (res && res.ok) {
              if (res.draft_uid) draftUid = res.draft_uid;
              if (res.draft_folder) draftFolder = res.draft_folder;
              const hhmm = (typeof fmtUserTime === 'function')
                ? fmtUserTime(new Date(), { forceSeconds: false })
                : new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              autosaveLbl.textContent = `💾 ${mT('Auto-saved', 'Brouillon')} ${hhmm}`;
            }
          } catch (_) {}
        }, 30000);
      }

      async function submitCompose(isDraft) {
        const payload = buildPayload();
        if (!isDraft) {
          if (!payload.to) { showToast(mT('Recipient (To) is required.', 'Destinataire (À) requis.'), 'err'); return; }
          // Forgotten attachment detector
          if (prefs.mailWarnAttachment !== false && pcFiles.length === 0 && shareFiles.length === 0 && EX() && EX().detectForgottenAttachment(payload.subject, payload.body_text)) {
            if (!confirm(mT('You mentioned an attachment in your email, but none is attached.\nSend anyway?', 'Vous avez mentionné une pièce jointe dans votre message, mais aucun fichier n\'est attaché.\nEnvoyer quand même ?'))) {
              return;
            }
          }
          const delay = parseInt(prefs.undoSendSec, 10) || 0;
          const snapPc = pcFiles.slice();
          const snapSh = shareFiles.slice();
          if (delay > 0 && EX()) {
            closeCompose();
            EX().scheduleUndoSend({
              delaySec: delay,
              label: mT(`Sending to ${payload.to}...`, `Envoi vers ${payload.to}...`),
              onCommit: async () => {
                setSyncState('syncing');
                const res = await transmitMail('send', payload, snapPc);
                if (res.ok) {
                  if (res.queued_offline) {
                    showToast(mT('Offline: message queued and will send automatically when back online.', 'Hors-ligne : message mis en file d\'attente, envoi automatique dès le retour d\'Internet.'), 'ok');
                    updateOfflineBanner(true, (state.pendingQueue || 0) + 1);
                    setSyncState('offline');
                  } else {
                    showToast(mT('Message sent!', 'Message envoyé !'), 'ok');
                    loadFolders(true);
                  }
                }
              },
              onUndo: () => {
                showToast(mT('Send cancelled — draft restored', 'Envoi annulé — message rouvert'), 'ok');
                openComposeWindow({
                  accountId: acc.id, to: payload.to, cc: payload.cc, bcc: payload.bcc,
                  subject: payload.subject, bodyHtml: payload.body_html, inReplyTo: payload.in_reply_to,
                  readReceipt: payload.read_receipt, draftUid, draftFolder,
                  pcFiles: snapPc, shareFiles: snapSh, skipAutoSig: true
                });
              }
            });
            return;
          }
        }

        const sendBtn = cw.querySelector('.mc-send');
        const draftBtn = cw.querySelector('.mc-draft');
        sendBtn.disabled = draftBtn.disabled = true;
        setSyncState('syncing');
        try {
          const res = await transmitMail(isDraft ? 'save_draft' : 'send', payload, pcFiles);
          if (!res.ok) return;
          closeCompose();
          if (res.queued_offline) {
            showToast(
              isDraft
                ? mT('Offline: draft queued locally, will sync when back online.', 'Hors-ligne : brouillon en file d\'attente, synchronisé dès le retour d\'Internet.')
                : mT('Offline: message queued locally, will send automatically when back online.', 'Hors-ligne : message mis en file d\'attente, envoi automatique dès le retour d\'Internet.'),
              'ok'
            );
            updateOfflineBanner(true, (state.pendingQueue || 0) + 1);
            setSyncState('offline');
          } else {
            showToast(isDraft ? mT('Draft saved!', 'Brouillon enregistré !') : mT('Message sent!', 'Message envoyé !'), 'ok');
            loadFolders(true);
          }
        } catch (err) {
          setSyncState('err', 'Network error');
          showToast(mT('Network error', 'Erreur réseau'), 'err');
        } finally {
          sendBtn.disabled = draftBtn.disabled = false;
        }
      }

      // Schedule Send Modal
      cw.querySelector('.mc-sched-btn').onclick = () => {
        const payload = buildPayload();
        if (!payload.to) { showToast(mT('Recipient (To) is required.', 'Destinataire (À) requis.'), 'err'); return; }
        const old = document.getElementById('ml-sched-modal');
        if (old) old.remove();
        const nowD = new Date();
        const mkIso = (d) => `${toIsoDate(d)}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
        const in1h = new Date(nowD.getTime() + 3600000);
        const tom8 = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() + 1, 8, 0);
        const mon9 = new Date(nowD.getFullYear(), nowD.getMonth(), nowD.getDate() + ((8 - nowD.getDay()) % 7 || 7), 9, 0);

        const sm = document.createElement('div');
        sm.id = 'ml-sched-modal';
        sm.className = 'win-modal-bg open';
        sm.innerHTML = `
          <div class="win-modal" style="max-width:420px;width:92vw">
            <h3 style="margin:0 0 8px">⏰ ${mT('Schedule Send', 'Programmer l\'envoi')}</h3>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px">
              <button type="button" class="btn-win sec ml-sc-pre" data-dt="${mkIso(in1h)}">🕐 ${mT('In 1 hour', 'Dans 1 heure')}</button>
              <button type="button" class="btn-win sec ml-sc-pre" data-dt="${mkIso(tom8)}">🌅 ${mT('Tomorrow 08:00', 'Demain 08h00')}</button>
              <button type="button" class="btn-win sec ml-sc-pre" data-dt="${mkIso(mon9)}">🗓️ ${mT('Monday 09:00', 'Lundi 09h00')}</button>
            </div>
            <label class="ep-fld" style="margin-bottom:12px">${mT('Custom date & time', 'Date et heure d\'envoi')}
              <input type="datetime-local" id="ml-sc-dt" value="${mkIso(tom8)}">
            </label>
            <div class="act-row" style="justify-content:flex-end">
              <button type="button" class="btn-win sec" id="ml-sc-x">${mT('Cancel', 'Annuler')}</button>
              <button type="button" class="btn-win" id="ml-sc-ok">⏰ ${mT('Schedule', 'Programmer')}</button>
            </div>
          </div>`;
        sm.onclick = (e) => { if (e.target === sm) sm.remove(); };
        sm.querySelector('#ml-sc-x').onclick = () => sm.remove();
        const doSched = async (dtVal) => {
          const res = await transmitMail('scheduled_save', payload, pcFiles, { send_at: dtVal });
          if (res.ok) {
            sm.remove(); closeCompose();
            await loadMetaCollections(); renderLeftSidebar();
            showToast(mT(`Email scheduled for ${res.send_at}`, `Mail programmé pour le ${res.send_at}`), 'ok');
          }
        };
        sm.querySelectorAll('.ml-sc-pre').forEach(btn => btn.onclick = () => doSched(btn.dataset.dt));
        sm.querySelector('#ml-sc-ok').onclick = () => doSched(sm.querySelector('#ml-sc-dt').value);
        document.body.appendChild(sm);
      };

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
              { id: 'mail_polish',   ico: '✨', lbl: mT('Polish', 'Peaufiner') },
              { id: 'fix',           ico: '✅', lbl: mT('Fix spelling', 'Corriger') },
              { id: 'mail_formal',   ico: '👔', lbl: mT('Formal tone', 'Ton formel') },
              { id: 'mail_friendly', ico: '😊', lbl: mT('Friendly', 'Amical') },
              { id: 'mail_short',    ico: '⚡', lbl: mT('Shorter', 'Plus court') },
              { id: 'translate_fr',  ico: '🇫🇷', lbl: '→ FR' },
              { id: 'translate_en',  ico: '🇬🇧', lbl: '→ EN' },
              { id: 'translate_es',  ico: '🇪🇸', lbl: '→ ES' },
              { id: 'custom',        ico: '✍️', lbl: mT('Prompt', 'Consigne') },
            ],
            applyLabel: mT('Insert into email', 'Insérer dans l\'email'),
            onApply: (aiText) => {
              const existingSig = bodyEl.querySelector('.mc-sig-block');
              const sigClone = existingSig ? existingSig.outerHTML : '';
              bodyEl.innerHTML = escHtml(aiText).replace(/\n/g, '<br>') + (sigClone ? '<br>' + sigClone : '');
              bodyEl.focus();
              markDirty();
            }
          });
        };
      }
      return cWin;
    }

    /* ==================== UNIFIED CONFIGURATION MODAL (ACCOUNTS + RULES + TEMPLATES + TAGS + GENERAL + SHORTCUTS) ==================== */
    function openConfigModal(initialTab = 'accounts', editAcc = null, prefillRule = null) {
      const old = document.getElementById('ml-cfg-modal');
      if (old) old.remove();

      let activeTab = initialTab;
      let curEdit = editAcc;
      let curRule = prefillRule;
      let curTpl = null;

      const modal = document.createElement('div');
      modal.id = 'ml-cfg-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal ml-cfg-dialog">
          <div class="ml-cfg-head">
            <h3 style="margin:0">⚙️ ${mT('Configuration — Mail, Contacts & Calendar', 'Configuration — Messagerie, Contacts & Calendrier')}</h3>
            <button type="button" class="btn-win sec" id="cfg-x" aria-label="Fermer">✖</button>
          </div>
          <div class="ml-cfg-layout">
            <aside class="ml-cfg-side">
              <div class="ml-cfg-group-lbl">${mT('Mail Management', 'Messagerie')}</div>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="accounts"><span class="ml-cfg-ico">📬</span><span>${mT('Accounts', 'Comptes')}</span></button>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="rules"><span class="ml-cfg-ico">⚡</span><span>${mT('Rules', 'Règles')}</span></button>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="templates"><span class="ml-cfg-ico">📋</span><span>${mT('Templates', 'Modèles')}</span></button>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="tags"><span class="ml-cfg-ico">🏷️</span><span>${mT('Tags', 'Étiquettes')}</span></button>
              <div class="ml-cfg-group-lbl" style="margin-top:10px">${mT('Preferences & Sync', 'Préférences & Synchro')}</div>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="general"><span class="ml-cfg-ico">📧</span><span>${mT('Mail Options', 'Messagerie')}</span></button>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="contacts_cfg"><span class="ml-cfg-ico">📇</span><span>${mT('Contacts', 'Contacts')}</span></button>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="calendar_cfg"><span class="ml-cfg-ico">📅</span><span>${mT('Calendar', 'Calendrier')}</span></button>
              <button type="button" class="ml-cfg-nav cfg-tab" data-ct="shortcuts"><span class="ml-cfg-ico">⌨️</span><span>${mT('Shortcuts', 'Raccourcis')}</span></button>
            </aside>
            <div id="cfg-body" class="ml-cfg-body"></div>
          </div>
        </div>`;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      modal.querySelector('#cfg-x').onclick = () => modal.remove();
      document.body.appendChild(modal);

      const cfgBody = modal.querySelector('#cfg-body');

      function renderConfigTab() {
        modal.querySelectorAll('.cfg-tab').forEach(btn => {
          const isAct = btn.dataset.ct === activeTab;
          btn.classList.toggle('active', isAct);
          btn.classList.toggle('primary', isAct);
        });
        cfgBody.scrollTop = 0;

        if (activeTab === 'accounts') {
          const a = curEdit || { label: '', color: '#38bdf8', display_name: '', email_address: '', aliases: '', imap_host: '', imap_port: 993, imap_security: 'ssl', smtp_host: '', smtp_port: 465, smtp_security: 'ssl', login_user: '', signature: '', signature_html: '', alias_signatures: '', allow_self_signed: 0 };
          let customMode = !curEdit;
          const sigInitHtml = a.signature_html && a.signature_html.trim()
            ? U().sanitizeHtml(a.signature_html)
            : (a.signature ? escHtml(a.signature).replace(/\n/g, '<br>') : '');

          cfgBody.innerHTML = `
            ${state.accounts.length ? `
              <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px">
                ${state.accounts.map(x => `
                  <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.82rem">
                    <div style="display:flex;align-items:center;gap:8px">
                      <span class="ml-tag-dot" style="width:12px;height:12px;background:${escHtml(x.color || '#38bdf8')}"></span>
                      <div>
                        <strong>${escHtml(x.label)}</strong> — ${escHtml(x.display_name ? `${x.display_name} <${x.email_address}>` : x.email_address)}
                        ${x.aliases ? `<div style="font-size:.72rem;color:var(--win-muted)">Alias : ${escHtml(x.aliases)}</div>` : ''}
                      </div>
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
              <label class="ep-fld">
                <span>${mT('Account Label & Color', 'Libellé & Couleur du compte')}</span>
                <div style="display:flex;gap:5px">
                  <input type="color" id="ma-color" value="${escHtml(a.color || '#38bdf8')}" style="width:36px;height:30px;padding:2px">
                  <input type="text" id="ma-lbl" value="${escHtml(a.label)}" placeholder="${mT('Work, Personal...', 'Pro, Perso...')}" style="flex:1">
                </div>
              </label>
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
            <div style="margin-bottom:8px">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
                <span style="font-size:.76rem;font-weight:600">${mT('Rich HTML Signature', 'Signature HTML riche')}</span>
                <div class="win-cmd-group">
                  <button type="button" class="cmd-btn ma-sig-cmd" data-sc="bold"><b>B</b></button>
                  <button type="button" class="cmd-btn ma-sig-cmd" data-sc="italic"><i>I</i></button>
                  <button type="button" class="cmd-btn ma-sig-cmd" data-sc="underline"><u>U</u></button>
                  <button type="button" class="cmd-btn" id="ma-sig-link">🔗</button>
                  <button type="button" class="cmd-btn" id="ma-sig-img">🖼️</button>
                  <input type="file" id="ma-sig-img-in" accept="image/*" style="display:none">
                </div>
              </div>
              <div id="ma-sig-html" class="ml-sig-editor" contenteditable="true">${sigInitHtml}</div>
            </div>
            <details style="margin-bottom:8px;font-size:.76rem">
              <summary style="cursor:pointer;color:var(--win-muted)">${mT('Per-alias custom signatures (optional JSON)', 'Signatures personnalisées par alias (JSON optionnel)')}</summary>
              <textarea id="ma-alias-sigs" rows="2" style="width:100%;margin-top:4px;font-family:monospace;font-size:.74rem" placeholder='{"support@domaine.fr": "<b>Support Technique</b>"}'>${escHtml(a.alias_signatures || '')}</textarea>
            </details>
            <label style="display:flex;align-items:center;gap:6px;font-size:.78rem;margin-bottom:10px"><input type="checkbox" id="ma-ss" ${a.allow_self_signed ? 'checked' : ''}> ${mT('Allow self-signed SSL certificate', 'Autoriser les certificats SSL auto-signés')}</label>
            <div class="act-row" style="justify-content:space-between">
              <button type="button" class="btn-win sec" id="ma-test">🔌 ${mT('Test connection', 'Tester la connexion')}</button>
              <button type="button" class="btn-win" id="ma-save">💾 ${mT('Save account', 'Enregistrer le compte')}</button>
            </div>`;

          const sigEd = cfgBody.querySelector('#ma-sig-html');
          cfgBody.querySelectorAll('.ma-sig-cmd').forEach(btn => btn.onclick = () => { sigEd.focus(); document.execCommand(btn.dataset.sc, false, null); });
          cfgBody.querySelector('#ma-sig-link').onclick = () => {
            const u = (prompt('URL (https://...):', 'https://') || '').trim();
            if (!/^https?:\/\//i.test(u)) return;
            sigEd.focus();
            document.execCommand('insertHTML', false, `<a href="${escHtml(u)}" target="_blank">${escHtml(u)}</a>`);
          };
          const sigImgIn = cfgBody.querySelector('#ma-sig-img-in');
          cfgBody.querySelector('#ma-sig-img').onclick = () => sigImgIn.click();
          sigImgIn.onchange = (e) => {
            const f = e.target.files[0]; if (!f) return;
            const rd = new FileReader();
            rd.onload = () => { sigEd.focus(); document.execCommand('insertHTML', false, `<img src="${rd.result}" style="max-height:64px;width:auto;vertical-align:middle"/>`); };
            rd.readAsDataURL(f);
            sigImgIn.value = '';
          };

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
            color: cfgBody.querySelector('#ma-color').value,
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
            signature: sigEd.innerText || '',
            signature_html: U().sanitizeHtml(sigEd.innerHTML),
            alias_signatures: cfgBody.querySelector('#ma-alias-sigs').value.trim(),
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
        } else if (activeTab === 'rules') {
          const r = curRule || { name: '', account_id: 0, enabled: 1, priority: 10, match_field: 'from', match_op: 'contains', match_value: '', action_type: 'move', action_value: '' };
          const fldOpts = state.folders.map(f => `<option value="${escHtml(f.name)}" ${r.action_value === f.name ? 'selected' : ''}>${escHtml(f.display)}</option>`).join('');
          const tagOpts = state.tags.map(t => `<option value="${t.id}" ${String(r.action_value) === String(t.id) ? 'selected' : ''}>${escHtml(t.name)}</option>`).join('');
          cfgBody.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong style="font-size:.84rem">⚡ ${mT('Auto-Filter Rules', 'Règles de tri automatique')}</strong>
              <button type="button" class="cmd-btn primary" id="mr-run-now">⚡ ${mT('Run rules on INBOX now', 'Appliquer sur INBOX maintenant')}</button>
            </div>
            ${state.rules.length ? `
              <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:12px">
                ${state.rules.map(x => `
                  <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.8rem">
                    <div>
                      <strong>${x.enabled ? '🟢' : '⚪'} ${escHtml(x.name)}</strong>
                      <div style="font-size:.73rem;color:var(--win-muted)">Si <code>${escHtml(x.match_field)}</code> ${escHtml(x.match_op)} <code>${escHtml(x.match_value)}</code> → <strong>${escHtml(x.action_type)}</strong> ${escHtml(x.action_value || '')}</div>
                    </div>
                    <div class="win-cmd-group">
                      <button type="button" class="cmd-btn mr-edit" data-id="${x.id}">✏️</button>
                      <button type="button" class="cmd-btn mr-del" data-id="${x.id}">🗑️</button>
                    </div>
                  </div>`).join('')}
              </div>` : `<div style="font-size:.8rem;color:var(--win-muted);margin-bottom:10px">${mT('No filter rules yet.', 'Aucune règle configurée.')}</div>`}
            <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
              <strong style="font-size:.82rem;display:block;margin-bottom:8px">${r.id ? mT('Edit rule', 'Modifier la règle') : mT('New rule', 'Nouvelle règle')}</strong>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
                <label class="ep-fld">${mT('Rule Name', 'Nom de la règle')}<input type="text" id="mr-name" value="${escHtml(r.name)}" placeholder="Ex: Factures Amazon"></label>
                <label class="ep-fld">${mT('Account', 'Compte')}
                  <select id="mr-acc">
                    <option value="0">${mT('All accounts', 'Tous les comptes')}</option>
                    ${state.accounts.map(a => `<option value="${a.id}" ${String(r.account_id) === String(a.id) ? 'selected' : ''}>${escHtml(a.label || a.email_address)}</option>`).join('')}
                  </select>
                </label>
                <label class="ep-fld">${mT('If field', 'Si le champ')}
                  <select id="mr-fld">
                    <option value="from" ${r.match_field === 'from' ? 'selected' : ''}>De (From)</option>
                    <option value="to" ${r.match_field === 'to' ? 'selected' : ''}>À (To)</option>
                    <option value="subject" ${r.match_field === 'subject' ? 'selected' : ''}>Objet (Subject)</option>
                    <option value="any" ${r.match_field === 'any' ? 'selected' : ''}>N'importe lequel</option>
                  </select>
                </label>
                <label class="ep-fld">${mT('Condition', 'Condition')}
                  <select id="mr-op">
                    <option value="contains" ${r.match_op === 'contains' ? 'selected' : ''}>Contient</option>
                    <option value="equals" ${r.match_op === 'equals' ? 'selected' : ''}>Est égal à</option>
                    <option value="starts_with" ${r.match_op === 'starts_with' ? 'selected' : ''}>Commence par</option>
                    <option value="ends_with" ${r.match_op === 'ends_with' ? 'selected' : ''}>Se termine par</option>
                  </select>
                </label>
                <label class="ep-fld" style="grid-column:1 / -1">${mT('Value to match', 'Valeur recherchée')}<input type="text" id="mr-val" value="${escHtml(r.match_value)}" placeholder="Ex: @amazon.fr, facture..."></label>
                <label class="ep-fld">${mT('Then action', 'Action à exécuter')}
                  <select id="mr-act">
                    <option value="move" ${r.action_type === 'move' ? 'selected' : ''}>📁 Déplacer dans dossier</option>
                    <option value="tag" ${r.action_type === 'tag' ? 'selected' : ''}>🏷️ Appliquer étiquette</option>
                    <option value="star" ${r.action_type === 'star' ? 'selected' : ''}>⭐ Mettre en favori</option>
                    <option value="mark_read" ${r.action_type === 'mark_read' ? 'selected' : ''}>✓ Marquer comme lu</option>
                    <option value="spam" ${r.action_type === 'spam' ? 'selected' : ''}>🚫 Déplacer vers Spam</option>
                    <option value="delete" ${r.action_type === 'delete' ? 'selected' : ''}>🗑️ Supprimer</option>
                  </select>
                </label>
                <label class="ep-fld" id="mr-aval-wrap">${mT('Target (Folder / Tag)', 'Cible (Dossier / Étiquette)')}
                  <input type="text" id="mr-aval-txt" value="${escHtml(r.action_value || '')}" placeholder="Nom du dossier">
                  <select id="mr-aval-fld" style="display:none"><option value="">-- Dossier --</option>${fldOpts}</select>
                  <select id="mr-aval-tag" style="display:none"><option value="">-- Étiquette --</option>${tagOpts}</select>
                </label>
              </div>
              <div class="act-row" style="justify-content:space-between">
                <label style="display:flex;align-items:center;gap:6px;font-size:.78rem"><input type="checkbox" id="mr-en" ${r.enabled ? 'checked' : ''}> ${mT('Rule enabled', 'Règle active')}</label>
                <button type="button" class="btn-win" id="mr-save">💾 ${mT('Save rule', 'Enregistrer la règle')}</button>
              </div>
            </div>`;
          const actSel = cfgBody.querySelector('#mr-act');
          const txtIn = cfgBody.querySelector('#mr-aval-txt');
          const fldSel = cfgBody.querySelector('#mr-aval-fld');
          const tagSel = cfgBody.querySelector('#mr-aval-tag');
          const syncTargetInput = () => {
            const at = actSel.value;
            fldSel.style.display = at === 'move' && state.folders.length ? 'block' : 'none';
            tagSel.style.display = at === 'tag' ? 'block' : 'none';
            txtIn.style.display = (at === 'move' && !state.folders.length) ? 'block' : 'none';
          };
          actSel.onchange = syncTargetInput;
          syncTargetInput();
          cfgBody.querySelector('#mr-run-now').onclick = async () => {
            if (!state.accountId) return;
            const res = await mailApi('rules_apply', { account_id: state.accountId, folder: 'INBOX' });
            if (res.ok) { showToast(mT(`Applied ${res.actions} action(s) on ${res.matched} match(es)`, `${res.actions} action(s) appliquée(s) sur ${res.matched} correspondance(s)`), 'ok'); loadFolders(true); loadMessages(true); }
            else showToast(res.error || 'Error', 'err');
          };
          cfgBody.querySelectorAll('.mr-edit').forEach(btn => btn.onclick = () => { curRule = state.rules.find(x => String(x.id) === btn.dataset.id) || null; renderConfigTab(); });
          cfgBody.querySelectorAll('.mr-del').forEach(btn => btn.onclick = async () => {
            const res = await mailApi('rule_delete', { rule_id: btn.dataset.id });
            if (res.ok) { curRule = null; await loadMetaCollections(); renderConfigTab(); }
          });
          cfgBody.querySelector('#mr-save').onclick = async () => {
            const at = actSel.value;
            const aval = at === 'tag' ? tagSel.value : (at === 'move' ? (state.folders.length ? fldSel.value : txtIn.value.trim()) : '');
            const res = await mailApi('rule_save', {
              payload: JSON.stringify({
                id: r.id || null,
                name: cfgBody.querySelector('#mr-name').value.trim(),
                account_id: parseInt(cfgBody.querySelector('#mr-acc').value, 10) || 0,
                enabled: cfgBody.querySelector('#mr-en').checked,
                match_field: cfgBody.querySelector('#mr-fld').value,
                match_op: cfgBody.querySelector('#mr-op').value,
                match_value: cfgBody.querySelector('#mr-val').value.trim(),
                action_type: at,
                action_value: aval
              })
            });
            if (res.ok) { curRule = null; await loadMetaCollections(); renderConfigTab(); showToast(mT('Rule saved!', 'Règle enregistrée !'), 'ok'); }
            else showToast(res.error || 'Error', 'err');
          };
        } else if (activeTab === 'templates') {
          const t = curTpl || { name: '', subject: '', body_html: '' };
          cfgBody.innerHTML = `
            ${state.templates.length ? `
              <div style="display:flex;flex-direction:column;gap:5px;margin-bottom:12px">
                ${state.templates.map(x => `
                  <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.8rem">
                    <div><strong>📋 ${escHtml(x.name)}</strong>${x.subject ? ` — <span style="color:var(--win-muted)">${escHtml(x.subject)}</span>` : ''}</div>
                    <div class="win-cmd-group">
                      <button type="button" class="cmd-btn mt-edit" data-id="${x.id}">✏️</button>
                      <button type="button" class="cmd-btn mt-del" data-id="${x.id}">🗑️</button>
                    </div>
                  </div>`).join('')}
              </div>` : `<div style="font-size:.8rem;color:var(--win-muted);margin-bottom:10px">${mT('No templates saved yet.', 'Aucun modèle enregistré.')}</div>`}
            <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
              <strong style="font-size:.82rem;display:block;margin-bottom:8px">${t.id ? mT('Edit template', 'Modifier le modèle') : mT('New template', 'Nouveau modèle')}</strong>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
                <label class="ep-fld">${mT('Template Name', 'Nom du modèle')}<input type="text" id="mt-name" value="${escHtml(t.name)}" placeholder="Ex: Relance facture"></label>
                <label class="ep-fld">${mT('Default Subject', 'Objet par défaut')}<input type="text" id="mt-subj" value="${escHtml(t.subject || '')}" placeholder="Ex: Rappel de facture"></label>
              </div>
              <div style="font-size:.76rem;font-weight:600;margin-bottom:4px">${mT('Template Body (HTML)', 'Corps du modèle (HTML)')}</div>
              <div id="mt-body" class="ml-sig-editor" contenteditable="true" style="min-height:110px;margin-bottom:10px">${U().sanitizeHtml(t.body_html || '')}</div>
              <div class="act-row" style="justify-content:flex-end">
                ${t.id ? `<button type="button" class="btn-win sec" id="mt-new">+ ${mT('New', 'Nouveau')}</button>` : ''}
                <button type="button" class="btn-win" id="mt-save">💾 ${mT('Save template', 'Enregistrer le modèle')}</button>
              </div>
            </div>`;
          const newBtn = cfgBody.querySelector('#mt-new');
          if (newBtn) newBtn.onclick = () => { curTpl = null; renderConfigTab(); };
          cfgBody.querySelectorAll('.mt-edit').forEach(btn => btn.onclick = () => { curTpl = state.templates.find(x => String(x.id) === btn.dataset.id) || null; renderConfigTab(); });
          cfgBody.querySelectorAll('.mt-del').forEach(btn => btn.onclick = async () => {
            const res = await mailApi('template_delete', { template_id: btn.dataset.id });
            if (res.ok) { curTpl = null; await loadMetaCollections(); renderConfigTab(); }
          });
          cfgBody.querySelector('#mt-save').onclick = async () => {
            const res = await mailApi('template_save', {
              payload: JSON.stringify({
                id: t.id || null,
                name: cfgBody.querySelector('#mt-name').value.trim(),
                subject: cfgBody.querySelector('#mt-subj').value.trim(),
                body_html: U().sanitizeHtml(cfgBody.querySelector('#mt-body').innerHTML)
              })
            });
            if (res.ok) { curTpl = null; await loadMetaCollections(); renderConfigTab(); showToast(mT('Template saved!', 'Modèle enregistré !'), 'ok'); }
            else showToast(res.error || 'Error', 'err');
          };
        } else if (activeTab === 'tags') {
          cfgBody.innerHTML = `
            <div style="display:flex;gap:6px;margin-bottom:12px">
              <input type="color" id="mtag-col" value="#ef4444" style="width:40px;height:32px;padding:2px">
              <input type="text" id="mtag-name" placeholder="${mT('Tag name (e.g. Urgent, Invoices, Personal)...', 'Nom d\'étiquette (ex: Urgent, Factures, Perso)...')}" style="flex:1">
              <button type="button" class="btn-win" id="mtag-add">➕ ${mT('Add', 'Ajouter')}</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px">
              ${state.tags.length
                ? state.tags.map(t => `
                    <div style="display:flex;align-items:center;justify-content:space-between;padding:7px 10px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.82rem">
                      <span style="display:flex;align-items:center;gap:8px"><span class="ml-tag-chip" style="background:${escHtml(t.color)}">${escHtml(t.name)}</span><small style="color:var(--win-muted)">${t.msg_count || 0} mail(s)</small></span>
                      <button type="button" class="cmd-btn mtag-del" data-id="${t.id}">🗑️</button>
                    </div>`).join('')
                : `<div style="font-size:.8rem;color:var(--win-muted)">${mT('No tags yet.', 'Aucune étiquette créée.')}</div>`}
            </div>`;
          cfgBody.querySelector('#mtag-add').onclick = async () => {
            const nm = cfgBody.querySelector('#mtag-name').value.trim();
            const col = cfgBody.querySelector('#mtag-col').value;
            if (!nm) return;
            const res = await mailApi('tag_save', { payload: JSON.stringify({ name: nm, color: col }) });
            if (res.ok) { await loadMetaCollections(); renderLeftSidebar(); renderConfigTab(); showToast(mT('Tag saved!', 'Étiquette créée !'), 'ok'); }
            else showToast(res.error || 'Error', 'err');
          };
          cfgBody.querySelectorAll('.mtag-del').forEach(btn => btn.onclick = async () => {
            const res = await mailApi('tag_delete', { tag_id: btn.dataset.id });
            if (res.ok) { await loadMetaCollections(); renderLeftSidebar(); renderConfigTab(); }
          });
        } else if (activeTab === 'general') {
          cfgBody.innerHTML = `
            <div style="font-weight:700;font-size:.86rem;margin-bottom:8px">📧 ${mT('Mail Preferences', 'Préférences de Messagerie')}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px">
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
                ${mT('Undo Send delay', 'Délai « Annuler l\'envoi »')}
                <select id="cfg-undo">
                  <option value="0" ${prefs.undoSendSec === 0 ? 'selected' : ''}>${mT('Immediate (0s)', 'Immédiat (0 s)')}</option>
                  <option value="5" ${prefs.undoSendSec === 5 ? 'selected' : ''}>5 ${mT('seconds', 'secondes')}</option>
                  <option value="7" ${prefs.undoSendSec === 7 ? 'selected' : ''}>7 ${mT('seconds', 'secondes')}</option>
                  <option value="10" ${prefs.undoSendSec === 10 ? 'selected' : ''}>10 ${mT('seconds', 'secondes')}</option>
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
            </div>
            <div style="display:flex;flex-direction:column;gap:7px;margin-bottom:14px;font-size:.82rem">
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-uni" ${prefs.mailDefaultUnified ? 'checked' : ''}> 🌐 ${mT('Open Unified Inbox (all accounts) by default', 'Ouvrir la Boîte unifiée (tous les comptes) par défaut')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-thr" ${prefs.threadView ? 'checked' : ''}> 🧵 ${mT('Group emails into conversation threads', 'Regrouper les emails par conversations (fils)')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-darkr" ${prefs.darkReadMode ? 'checked' : ''}> 🌙 ${mT('Dark reading mode for HTML emails when dark theme is active', 'Adapter la lecture des emails HTML au thème sombre')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-autosave" ${prefs.autoSaveDraft ? 'checked' : ''}> 💾 ${mT('Auto-save drafts every 30 seconds', 'Sauvegarde automatique des brouillons toutes les 30 s')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-warnatt" ${prefs.mailWarnAttachment !== false ? 'checked' : ''}> 📎 ${mT('Warn if attachment seems forgotten before sending', 'Alerte en cas de pièce jointe oubliée avant l\'envoi')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-snd" ${prefs.soundNotif ? 'checked' : ''}> 🔔 ${mT('Play subtle sound on new mail / reminder', 'Son discret à la réception d\'un nouveau mail ou rappel')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-dnot" ${prefs.desktopNotif ? 'checked' : ''}> 🖥️ ${mT('Browser desktop notifications', 'Notifications bureau du navigateur')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-rimg" ${prefs.allowRemoteByDefault ? 'checked' : ''}> 🖼️ ${mT('Automatically load remote images (less private)', 'Charger automatiquement les images distantes (moins confidentiel)')}</label>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:16px">
              <button type="button" class="btn-win" id="cfg-gen-save">💾 ${mT('Save Mail Settings', 'Enregistrer les paramètres Messagerie')}</button>
              <button type="button" class="btn-win sec" id="cfg-reset-panes">↔️ ${mT('Reset column widths', 'Réinitialiser la largeur des colonnes')}</button>
            </div>
            <div style="border-top:1px solid var(--win-border);padding-top:12px" id="cfg-cache-section">
              <div style="font-weight:700;font-size:.86rem;margin-bottom:6px">🗄️ ${mT('Local Database Cache & Offline Mode (MariaDB)', 'Base de données locale & Mode Hors-ligne (MariaDB)')}</div>
              <div style="font-size:.76rem;color:var(--win-muted);margin-bottom:10px">
                ${mT('Stores emails and attachments locally on IsrBox for instant loading, fast local search, and full LAN offline usage (outgoing mail & actions are queued automatically).', 'Stocke vos emails et pièces jointes dans la base MariaDB de l\'IsrBox pour un affichage instantané, une recherche ultra-rapide et un fonctionnement hors-ligne (les envois et actions sont mis en file d\'attente).')}
              </div>
              <div id="cfg-cache-body" style="font-size:.8rem;color:var(--win-muted)">⏳ ${mT('Loading cache status...', 'Chargement de l\'état du cache...')}</div>
            </div>`;
          cfgBody.querySelector('#cfg-gen-save').onclick = () => {
            prefs.refreshSec = parseInt(cfgBody.querySelector('#cfg-ref').value, 10) || 0;
            prefs.undoSendSec = parseInt(cfgBody.querySelector('#cfg-undo').value, 10) || 0;
            prefs.pageSize = parseInt(cfgBody.querySelector('#cfg-ps').value, 10) || 30;
            prefs.composeFontSize = parseInt(cfgBody.querySelector('#cfg-fs').value, 10) || 15;
            prefs.mailDefaultUnified = cfgBody.querySelector('#cfg-uni').checked;
            prefs.threadView = cfgBody.querySelector('#cfg-thr').checked;
            prefs.darkReadMode = cfgBody.querySelector('#cfg-darkr').checked;
            prefs.autoSaveDraft = cfgBody.querySelector('#cfg-autosave').checked;
            prefs.mailWarnAttachment = cfgBody.querySelector('#cfg-warnatt').checked;
            prefs.soundNotif = cfgBody.querySelector('#cfg-snd').checked;
            prefs.desktopNotif = cfgBody.querySelector('#cfg-dnot').checked;
            prefs.allowRemoteByDefault = cfgBody.querySelector('#cfg-rimg').checked;
            if (prefs.desktopNotif && 'Notification' in window && Notification.permission === 'default') {
              Notification.requestPermission().catch(() => {});
            }
            savePrefs();
            b.querySelector('.ml-thread-toggle').classList.toggle('primary', prefs.threadView);
            scheduleAutoRefresh();
            renderMessages();
            if (state.currentMsg) renderReader();
            showToast(mT('Mail settings saved!', 'Paramètres Messagerie enregistrés !'), 'ok');
          };
          cfgBody.querySelector('#cfg-reset-panes').onclick = () => {
            prefs.sideWidth = 210; prefs.listWidth = 340; prefs.ctListWidth = 345;
            savePrefs();
            foldersCol.style.width = '210px';
            mailListCol.style.width = '340px';
            if (state.section === 'contacts') renderContactsWorkspace(false);
            showToast(mT('Column widths reset!', 'Largeur des colonnes réinitialisée !'), 'ok');
          };

          const cacheBody = cfgBody.querySelector('#cfg-cache-body');
          let selCacheAcc = 0;
          const fmtSz = (n) => typeof formatBytes === 'function' ? formatBytes(n || 0) : `${Math.round((n || 0) / 1024)} Ko`;
          async function loadCachePanel() {
            const st = await mailApi('cache_status');
            if (!st.ok) {
              cacheBody.innerHTML = `<div style="color:#ef4444">${escHtml(st.error || 'Error')}</div>`;
              return;
            }
            const accs = st.accounts || [];
            if (!accs.length) {
              cacheBody.innerHTML = `<div>${mT('Add a mail account first to configure local database caching.', 'Ajoutez d\'abord un compte mail pour configurer le cache local.')}</div>`;
              return;
            }
            const refAcc = selCacheAcc > 0 ? (accs.find(a => a.id === selCacheAcc) || accs[0]) : accs[0];
            const tot = st.totals || {};
            const qItems = st.queue || [];
            const lq = st.local_quota || null;
            if (lq) state.localQuota = lq;
            const lqHtml = lq ? (() => {
              const hasLim = (lq.quota_bytes || 0) > 0;
              const pct = hasLim ? Math.min(100, Math.round(lq.pct || 0)) : 0;
              const barCol = pct >= 95 ? '#ef4444' : (pct >= 80 ? '#f59e0b' : '#22c55e');
              return `
                <div style="padding:9px 10px;border:1px solid ${lq.over_quota ? '#ef4444' : 'var(--win-border)'};border-radius:8px;background:var(--win-bg);margin-bottom:10px">
                  <div style="display:flex;justify-content:space-between;align-items:center;font-size:.78rem;margin-bottom:5px">
                    <strong>💾 ${mT('Unified User Quota (Files + Mail)', 'Quota global utilisateur (Fichiers + Mails)')}</strong>
                    <span style="font-weight:700;color:${lq.over_quota ? '#ef4444' : 'var(--win-text)'}">
                      ${hasLim ? `${fmtSz(lq.total_used_bytes)} / ${lq.quota_gb} Go (${pct}%)` : `${fmtSz(lq.total_used_bytes)} / ∞ (${mT('Unlimited', 'Illimité')})`}
                    </span>
                  </div>
                  ${hasLim ? `<div style="height:7px;border-radius:999px;background:var(--win-border);overflow:hidden;margin-bottom:5px"><div style="height:100%;width:${pct}%;background:${barCol};transition:width .25s"></div></div>` : ''}
                  <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;font-size:.72rem;color:var(--win-muted)">
                    <span>📁 ${mT('Samba Files', 'Fichiers Samba')} : <strong>${fmtSz(lq.files_bytes)}</strong> · 📧 ${mT('Local Mail (DB + Att.)', 'Mails locaux (BDD + PJ)')} : <strong>${fmtSz(lq.mail_bytes)}</strong></span>
                    <span>${hasLim ? mT('Auto-evicts oldest mail cache if quota is reached (IMAP & files untouched)', 'Nettoyage auto du cache mail le plus ancien si quota atteint (fichiers & IMAP intacts)') : ''}</span>
                  </div>
                  ${lq.files_full ? `<div style="margin-top:5px;font-size:.74rem;color:#ef4444">⚠️ ${mT('Your Samba files have reached your global quota. Free disk space to resume local email caching.', 'Vos fichiers Samba atteignent le quota global. Libérez de l\'espace disque pour reprendre le cache local des mails.')}</div>` : ''}
                </div>`;
            })() : '';
            cacheBody.innerHTML = `
              ${lqHtml}
              <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:10px">
                <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)">
                  <div style="font-size:.7rem;color:var(--win-muted)">${mT('Cached emails', 'Emails en base')}</div>
                  <div style="font-weight:700;font-size:.95rem;color:var(--win-text)">${tot.messages || 0} <small style="font-weight:400;font-size:.72rem">(${tot.bodies || 0} ${mT('full', 'complets')})</small></div>
                </div>
                <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)">
                  <div style="font-size:.7rem;color:var(--win-muted)">${mT('DB size', 'Taille BDD')}</div>
                  <div style="font-weight:700;font-size:.95rem;color:var(--win-text)">${fmtSz(tot.db_bytes)}</div>
                </div>
                <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)">
                  <div style="font-size:.7rem;color:var(--win-muted)">${mT('Cached attachments', 'PJ en cache')}</div>
                  <div style="font-weight:700;font-size:.95rem;color:var(--win-text)">${tot.attachments || 0} <small style="font-weight:400;font-size:.72rem">(${fmtSz(tot.att_bytes)})</small></div>
                </div>
                <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)">
                  <div style="font-size:.7rem;color:var(--win-muted)">${mT('Offline queue', 'File hors-ligne')}</div>
                  <div style="font-weight:700;font-size:.95rem;color:${(st.pending_queue || 0) > 0 ? '#f59e0b' : 'var(--win-text)'}">${st.pending_queue || 0}</div>
                </div>
              </div>
              <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
                <label class="ep-fld">
                  ${mT('Target account', 'Compte ciblé')}
                  <select id="mc-cache-acc">
                    <option value="0" ${selCacheAcc === 0 ? 'selected' : ''}>🌐 ${mT('All accounts', 'Tous les comptes')}</option>
                    ${accs.map(a => `<option value="${a.id}" ${selCacheAcc === a.id ? 'selected' : ''}>${escHtml(a.label)} (${a.messages} msgs${a.last_sync_status === 'offline' ? ' · 📡 Hors-ligne' : ''})</option>`).join('')}
                  </select>
                </label>
                <label class="ep-fld">
                  ${mT('Sync history depth', 'Profondeur de synchronisation')}
                  <select id="mc-cache-days">
                    <option value="30" ${refAcc.sync_days === 30 ? 'selected' : ''}>30 ${mT('days', 'jours')}</option>
                    <option value="90" ${refAcc.sync_days === 90 ? 'selected' : ''}>90 ${mT('days (recommended)', 'jours (recommandé)')}</option>
                    <option value="180" ${refAcc.sync_days === 180 ? 'selected' : ''}>6 ${mT('months', 'mois')}</option>
                    <option value="365" ${refAcc.sync_days === 365 ? 'selected' : ''}>1 ${mT('year', 'an')}</option>
                    <option value="0" ${refAcc.sync_days === 0 ? 'selected' : ''}>${mT('All emails (full archive)', 'Tous les emails (archive complète)')}</option>
                  </select>
                </label>
                <label class="ep-fld">
                  ${mT('Background IMAP sync', 'Synchro IMAP en arrière-plan')}
                  <select id="mc-cache-int">
                    <option value="0" ${refAcc.sync_interval_min === 0 ? 'selected' : ''}>${mT('Manual only', 'Manuelle uniquement')}</option>
                    <option value="1" ${refAcc.sync_interval_min === 1 ? 'selected' : ''}>1 min</option>
                    <option value="2" ${refAcc.sync_interval_min === 2 ? 'selected' : ''}>2 min</option>
                    <option value="5" ${refAcc.sync_interval_min === 5 ? 'selected' : ''}>5 min (${mT('recommended', 'recommandé')})</option>
                    <option value="15" ${refAcc.sync_interval_min === 15 ? 'selected' : ''}>15 min</option>
                    <option value="30" ${refAcc.sync_interval_min === 30 ? 'selected' : ''}>30 min</option>
                    <option value="60" ${refAcc.sync_interval_min === 60 ? 'selected' : ''}>1 ${mT('hour', 'heure')}</option>
                  </select>
                </label>
                <label class="ep-fld">
                  ${mT('Auto-cache attachments (max size)', 'Mise en cache auto des pièces jointes')}
                  <select id="mc-cache-att">
                    <option value="0" ${refAcc.cache_att_max_mb === 0 ? 'selected' : ''}>${mT('On demand only', 'À la demande uniquement')}</option>
                    <option value="2" ${refAcc.cache_att_max_mb === 2 ? 'selected' : ''}>≤ 2 Mo</option>
                    <option value="5" ${refAcc.cache_att_max_mb === 5 ? 'selected' : ''}>≤ 5 Mo</option>
                    <option value="10" ${refAcc.cache_att_max_mb === 10 ? 'selected' : ''}>≤ 10 Mo (${mT('default', 'défaut')})</option>
                    <option value="25" ${refAcc.cache_att_max_mb === 25 ? 'selected' : ''}>≤ 25 Mo</option>
                  </select>
                </label>
              </div>
              <label style="display:flex;align-items:center;gap:8px;margin-bottom:10px;font-size:.82rem;color:var(--win-text)">
                <input type="checkbox" id="mc-cache-en" ${refAcc.cache_enabled ? 'checked' : ''}>
                🗄️ ${mT('Enable local MariaDB mail cache & offline mode', 'Activer la base locale MariaDB & le mode hors-ligne')}
              </label>
              <div style="display:flex;gap:7px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
                <button type="button" class="btn-win" id="mc-cache-save">💾 ${mT('Save Cache Settings', 'Enregistrer le cache')}</button>
                <button type="button" class="btn-win sec" id="mc-cache-sync">🔄 ${mT('Sync Now', 'Synchroniser maintenant')}</button>
                <button type="button" class="btn-win sec" id="mc-cache-resync">🔁 ${mT('Full Resync', 'Resynchro complète')}</button>
                <button type="button" class="btn-win sec" id="mc-cache-purge" style="color:#ef4444">🧹 ${mT('Clear Cache', 'Vider le cache')}</button>
              </div>
              <div style="font-size:.74rem;color:var(--win-muted);margin-bottom:8px">
                ${accs.map(a => {
                  const dot = a.last_sync_status === 'ok' ? '🟢' : (a.last_sync_status === 'offline' ? '🟠' : (a.last_sync_status === 'error' ? '🔴' : '⚪'));
                  return `<div>${dot} <strong>${escHtml(a.label)}</strong> : ${a.folders} ${mT('folders', 'dossiers')} · ${a.messages} msgs (${a.bodies} ${mT('bodies', 'corps')}) · ${a.attachments} PJ (${fmtSz(a.att_bytes)}) · ${a.last_sync_at ? mT('Last sync', 'Dernière synchro') + ' ' + escHtml(typeof fmtUserDateTime === 'function' ? fmtUserDateTime(a.last_sync_at) : a.last_sync_at) : mT('Never synced', 'Jamais synchronisé')}${a.last_sync_error ? ` — <span style="color:#ef4444">${escHtml(a.last_sync_error)}</span>` : ''}</div>`;
                }).join('')}
              </div>
              ${qItems.length ? `
                <div style="margin-top:8px;border:1px solid var(--win-border);border-radius:8px;padding:8px;background:var(--win-bg)">
                  <div style="font-weight:600;font-size:.78rem;margin-bottom:6px;color:var(--win-text)">📤 ${mT('Offline Queue (pending actions & emails)', 'File d\'attente hors-ligne (actions & envois)')} (${qItems.length})</div>
                  ${qItems.map(q => `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 0;border-top:1px solid var(--win-border);font-size:.75rem">
                      <div style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                        <span style="font-weight:600">[${escHtml(q.action_type)}]</span> ${escHtml(q.summary)}
                        <small style="color:${q.status === 'error' ? '#ef4444' : '#f59e0b'}">(${escHtml(q.status)}${q.last_error ? ': ' + escHtml(q.last_error) : ''})</small>
                      </div>
                      <div style="display:flex;gap:4px;flex-shrink:0">
                        <button type="button" class="cmd-btn mc-q-op" data-id="${q.id}" data-op="retry" title="${mT('Retry now', 'Réessayer')}">🔁</button>
                        <button type="button" class="cmd-btn mc-q-op" data-id="${q.id}" data-op="delete" title="${mT('Delete', 'Supprimer')}">🗑️</button>
                      </div>
                    </div>`).join('')}
                </div>` : ''}
            `;
            cacheBody.querySelector('#mc-cache-acc').onchange = (e) => {
              selCacheAcc = parseInt(e.target.value, 10) || 0;
              loadCachePanel();
            };
            cacheBody.querySelector('#mc-cache-save').onclick = async () => {
              const payload = {
                account_id: selCacheAcc,
                cache_enabled: cacheBody.querySelector('#mc-cache-en').checked,
                sync_days: parseInt(cacheBody.querySelector('#mc-cache-days').value, 10),
                sync_interval_min: parseInt(cacheBody.querySelector('#mc-cache-int').value, 10),
                cache_att_max_mb: parseInt(cacheBody.querySelector('#mc-cache-att').value, 10),
              };
              const res = await mailApi('cache_config', { payload: JSON.stringify(payload) });
              if (res.ok) {
                showToast(mT('Local cache settings saved!', 'Paramètres de base locale enregistrés !'), 'ok');
                loadCachePanel();
              } else showToast(res.error || 'Error', 'err');
            };
            const doCacheSync = async (full) => {
              const btn = cacheBody.querySelector(full ? '#mc-cache-resync' : '#mc-cache-sync');
              btn.disabled = true;
              setSyncState('syncing');
              try {
                const res = await mailApi('cache_sync', { account_id: selCacheAcc, full: full ? '1' : '0' });
                if (res.offline) {
                  showToast(mT('IMAP unreachable — staying in offline mode.', 'Serveur IMAP inaccessible — maintien du mode hors-ligne.'), 'err');
                  setSyncState('offline');
                } else if (res.ok) {
                  showToast(mT('Mail database synchronized!', 'Base de mails synchronisée !'), 'ok');
                  await loadFolders(true);
                  await loadMessages(true);
                } else {
                  showToast(res.error || 'Sync error', 'err');
                  setSyncState('err', res.error);
                }
                loadCachePanel();
              } finally {
                btn.disabled = false;
              }
            };
            cacheBody.querySelector('#mc-cache-sync').onclick = () => doCacheSync(false);
            cacheBody.querySelector('#mc-cache-resync').onclick = () => doCacheSync(true);
            cacheBody.querySelector('#mc-cache-purge').onclick = async () => {
              if (!confirm(mT('Clear local cached emails and attachments? (Your emails remain untouched on the IMAP server.)', 'Vider le cache local (emails et pièces jointes en base) ? Vos emails restent intacts sur le serveur IMAP.'))) return;
              const res = await mailApi('cache_purge', { account_id: selCacheAcc });
              if (res.ok) {
                showToast(mT('Local mail cache cleared!', 'Cache local vidé !'), 'ok');
                loadCachePanel();
              } else showToast(res.error || 'Error', 'err');
            };
            cacheBody.querySelectorAll('.mc-q-op').forEach(btn => {
              btn.onclick = async () => {
                const res = await mailApi('offline_queue_op', { queue_id: btn.dataset.id, op: btn.dataset.op });
                if (res.ok) {
                  showToast(btn.dataset.op === 'retry' ? mT('Queue item retried', 'Action relancée') : mT('Queue item removed', 'Élément supprimé'), 'ok');
                  loadCachePanel();
                } else showToast(res.error || 'Error', 'err');
              };
            });
          }
          loadCachePanel();
        } else if (activeTab === 'contacts_cfg') {
          cfgBody.innerHTML = `
            <div style="font-weight:700;font-size:.86rem;margin-bottom:8px">📇 ${mT('Contacts Preferences', 'Préférences des Contacts')}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
              <label class="ep-fld">
                ${mT('Default sorting', 'Tri par défaut')}
                <select id="cfg-ct-sort">
                  <option value="name" ${(prefs.ctDefaultSort || 'name') === 'name' ? 'selected' : ''}>A–Z (${mT('Name', 'Nom')})</option>
                  <option value="fav" ${prefs.ctDefaultSort === 'fav' ? 'selected' : ''}>⭐ ${mT('Favorites first', 'Favoris d\'abord')}</option>
                  <option value="company" ${prefs.ctDefaultSort === 'company' ? 'selected' : ''}>🏢 ${mT('Company', 'Société')}</option>
                  <option value="recent" ${prefs.ctDefaultSort === 'recent' ? 'selected' : ''}>🕒 ${mT('Most recent', 'Plus récents')}</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Default view mode', 'Affichage par défaut')}
                <select id="cfg-ct-view">
                  <option value="split" ${(prefs.ctDefaultView || 'split') === 'split' ? 'selected' : ''}>☰ ${mT('List + Details', 'Liste + Fiche')}</option>
                  <option value="cards" ${prefs.ctDefaultView === 'cards' ? 'selected' : ''}>⊞ ${mT('Cards grid', 'Grille de cartes')}</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Default group for new contacts', 'Groupe par défaut (nouveau contact)')}
                <input type="text" id="cfg-ct-grp" value="${escHtml(prefs.ctDefaultGroup || 'Personnel')}" placeholder="Personnel, Travail...">
              </label>
              <label class="ep-fld">
                ${mT('Default avatar color', 'Couleur d\'avatar par défaut')}
                <input type="color" id="cfg-ct-col" value="${escHtml(prefs.ctDefaultColor || '#38bdf8')}" style="height:32px;padding:2px">
              </label>
            </div>
            <label style="display:flex;align-items:center;gap:8px;font-size:.82rem;margin-bottom:12px">
              <input type="checkbox" id="cfg-ct-sh" ${prefs.ctDefaultShared ? 'checked' : ''}> 🤝 ${mT('Share newly created contacts with IsrBox users by default', 'Partager par défaut les nouveaux contacts avec les utilisateurs IsrBox')}
            </label>
            <button type="button" class="btn-win" id="cfg-ct-save" style="margin-bottom:16px">💾 ${mT('Save Contacts Settings', 'Enregistrer les paramètres Contacts')}</button>

            <div style="padding:12px;border:1px solid var(--win-border);border-radius:10px;background:var(--win-layer);margin-bottom:12px">
              <div style="font-weight:700;font-size:.84rem;margin-bottom:8px">📥📤 ${mT('Import & Export Contacts', 'Importer & Exporter vos contacts')}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn-win sec" id="cfg-ct-imp">📥 ${mT('Import vCard (.vcf) or CSV', 'Importer vCard (.vcf) ou CSV')}</button>
                <input type="file" id="cfg-ct-imp-in" accept=".vcf,.vcard,.csv" style="display:none">
                <button type="button" class="btn-win sec" id="cfg-ct-exp-vcf">📤 ${mT('Export vCard (.vcf)', 'Exporter vCard (.vcf)')}</button>
                <button type="button" class="btn-win sec" id="cfg-ct-exp-csv">📊 ${mT('Export CSV (Google / Excel)', 'Exporter CSV (Google / Excel)')}</button>
              </div>
            </div>

            <div style="padding:12px;border:1px solid var(--win-border);border-radius:10px;background:var(--win-layer)">
              <div style="font-weight:700;font-size:.84rem;margin-bottom:8px">🔄 ${mT('CardDAV Sync & Addressbook Tools', 'Synchronisation CardDAV & Outils du carnet')}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn-win" id="cfg-ct-cdav">🔄 ${mT('CardDAV Sync (External + Server)', 'Synchro CardDAV (Externe + Serveur)')}</button>
                <button type="button" class="btn-win sec" id="cfg-ct-dups">🧹 ${mT('Find & merge duplicates', 'Détecter / fusionner doublons')}</button>
                <button type="button" class="btn-win sec" id="cfg-ct-disc">🔎 ${mT('Discover from recent emails', 'Extraire depuis les emails')}</button>
                <button type="button" class="btn-win sec" id="cfg-ct-bday">🎂 ${mT('Sync birthdays to Calendar', 'Synchro anniversaires → Calendrier')}</button>
              </div>
            </div>`;

          cfgBody.querySelector('#cfg-ct-save').onclick = () => {
            prefs.ctDefaultSort = cfgBody.querySelector('#cfg-ct-sort').value;
            prefs.ctDefaultView = cfgBody.querySelector('#cfg-ct-view').value;
            prefs.ctDefaultGroup = cfgBody.querySelector('#cfg-ct-grp').value.trim() || 'Personnel';
            prefs.ctDefaultColor = cfgBody.querySelector('#cfg-ct-col').value || '#38bdf8';
            prefs.ctDefaultShared = cfgBody.querySelector('#cfg-ct-sh').checked;
            savePrefs();
            state.contactSort = prefs.ctDefaultSort;
            state.contactViewMode = prefs.ctDefaultView;
            if (state.section === 'contacts') renderContactsWorkspace(false);
            showToast(mT('Contacts settings saved!', 'Paramètres Contacts enregistrés !'), 'ok');
          };
          const ctImpIn = cfgBody.querySelector('#cfg-ct-imp-in');
          cfgBody.querySelector('#cfg-ct-imp').onclick = () => ctImpIn.click();
          ctImpIn.onchange = async (e) => {
            const f = e.target.files[0]; if (!f) return;
            const text = await f.text();
            if (f.name.toLowerCase().endsWith('.csv')) {
              const r = await mailApi('contacts_import_csv', { csv: text });
              ctImpIn.value = '';
              if (r.ok) { await contactsCtx.reloadContacts(); showToast(mT(`Imported ${r.imported} contact(s) from CSV!`, `${r.imported} contact(s) importé(s) depuis CSV !`), 'ok'); }
              else showToast(r.error || 'CSV error', 'err');
            } else if (window.IsrContactsPro) {
              const parsed = window.IsrContactsPro.parseVcfRich(text);
              let ok = 0;
              for (const ct of parsed) {
                const r = await mailApi('contact_save', { payload: JSON.stringify(ct) });
                if (r.ok) ok++;
              }
              ctImpIn.value = '';
              await contactsCtx.reloadContacts();
              showToast(mT(`Imported ${ok} contact(s) from vCard!`, `${ok} contact(s) importé(s) depuis vCard !`), 'ok');
            }
          };
          cfgBody.querySelector('#cfg-ct-exp-vcf').onclick = () => {
            if (window.IsrContactsPro) U().downloadBlob(window.IsrContactsPro.exportContactsVcfRich(state.contacts), 'isrbox-contacts.vcf', 'text/vcard;charset=utf-8');
          };
          cfgBody.querySelector('#cfg-ct-exp-csv').onclick = () => {
            if (window.IsrContactsPro) U().downloadBlob(window.IsrContactsPro.exportContactsCsv(state.contacts), 'isrbox-contacts.csv', 'text/csv;charset=utf-8');
          };
          cfgBody.querySelector('#cfg-ct-cdav').onclick = () => { modal.remove(); if (window.IsrContactsPro) window.IsrContactsPro.openCardDavModal(contactsCtx); };
          cfgBody.querySelector('#cfg-ct-dups').onclick = () => { modal.remove(); if (window.IsrContactsPro) window.IsrContactsPro.openDuplicatesModal(contactsCtx); };
          cfgBody.querySelector('#cfg-ct-disc').onclick = () => { modal.remove(); if (window.IsrContactsPro) window.IsrContactsPro.openDiscoverModal(contactsCtx); };
          cfgBody.querySelector('#cfg-ct-bday').onclick = async () => {
            const r = await mailApi('contacts_sync_birthdays');
            if (r.ok) { await loadEvents(); showToast(mT(`Added ${r.created} birthday(s) to Calendar!`, `${r.created} anniversaire(s) ajouté(s) au Calendrier !`), 'ok'); }
          };
        } else if (activeTab === 'calendar_cfg') {
          cfgBody.innerHTML = `
            <div style="font-weight:700;font-size:.86rem;margin-bottom:8px">📅 ${mT('Calendar Preferences', 'Préférences du Calendrier')}</div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
              <label class="ep-fld">
                ${mT('Default view', 'Vue par défaut')}
                <select id="cfg-cal-view">
                  <option value="day" ${prefs.calDefaultView === 'day' ? 'selected' : ''}>${mT('Day', 'Jour')}</option>
                  <option value="week" ${prefs.calDefaultView === 'week' ? 'selected' : ''}>${mT('Week', 'Semaine')}</option>
                  <option value="month" ${(prefs.calDefaultView || 'month') === 'month' ? 'selected' : ''}>${mT('Month', 'Mois')}</option>
                  <option value="year" ${prefs.calDefaultView === 'year' ? 'selected' : ''}>${mT('Year', 'Année')}</option>
                  <option value="agenda" ${prefs.calDefaultView === 'agenda' ? 'selected' : ''}>${mT('Agenda', 'Agenda')}</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Week starts on', 'Premier jour de la semaine')}
                <select id="cfg-ws">
                  <option value="1" ${prefs.weekStart === 1 ? 'selected' : ''}>${mT('Monday', 'Lundi')}</option>
                  <option value="0" ${prefs.weekStart === 0 ? 'selected' : ''}>${mT('Sunday', 'Dimanche')}</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Day start hour (timeline)', 'Heure de début de journée')}
                <select id="cfg-cal-hr">
                  ${[6, 7, 8, 9, 10].map(h => `<option value="${h}" ${(prefs.calWorkStartHour || 8) == h ? 'selected' : ''}>${String(h).padStart(2, '0')}:00</option>`).join('')}
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Default event duration', 'Durée par défaut d\'un événement')}
                <select id="cfg-cal-dur">
                  <option value="15" ${prefs.calDefaultDurationMin == 15 ? 'selected' : ''}>15 min</option>
                  <option value="30" ${prefs.calDefaultDurationMin == 30 ? 'selected' : ''}>30 min</option>
                  <option value="45" ${prefs.calDefaultDurationMin == 45 ? 'selected' : ''}>45 min</option>
                  <option value="60" ${(prefs.calDefaultDurationMin || 60) == 60 ? 'selected' : ''}>1 heure</option>
                  <option value="120" ${prefs.calDefaultDurationMin == 120 ? 'selected' : ''}>2 heures</option>
                </select>
              </label>
              <label class="ep-fld">
                🔔 ${mT('Default reminder', 'Rappel par défaut')}
                <select id="cfg-cal-rem">
                  <option value="0" ${Number(prefs.calDefaultReminderMin) === 0 ? 'selected' : ''}>${mT('None', 'Aucun')}</option>
                  <option value="5" ${prefs.calDefaultReminderMin == 5 ? 'selected' : ''}>5 min avant</option>
                  <option value="15" ${(prefs.calDefaultReminderMin ?? 15) == 15 ? 'selected' : ''}>15 min avant</option>
                  <option value="30" ${prefs.calDefaultReminderMin == 30 ? 'selected' : ''}>30 min avant</option>
                  <option value="60" ${prefs.calDefaultReminderMin == 60 ? 'selected' : ''}>1 heure avant</option>
                  <option value="1440" ${prefs.calDefaultReminderMin == 1440 ? 'selected' : ''}>1 jour avant</option>
                </select>
              </label>
              <label class="ep-fld">
                ${mT('Default category color', 'Catégorie par défaut')}
                <select id="cfg-cal-cat">
                  ${Object.entries(EVENT_COLORS).map(([k, cfg]) => `<option value="${k}" ${(prefs.calDefaultCat || 'blue') === k ? 'selected' : ''}>${escHtml(cfg.label())}</option>`).join('')}
                </select>
              </label>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;font-size:.82rem;margin-bottom:12px">
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-cal-sh" ${prefs.calShowShared !== false ? 'checked' : ''}> 🤝 ${mT('Show shared IsrBox calendars by default', 'Afficher les agendas partagés par défaut')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-cal-bd" ${prefs.calShowBirthdays !== false ? 'checked' : ''}> 🎂 ${mT('Show Contacts birthdays overlay by default', 'Afficher le calque Anniversaires (Contacts) par défaut')}</label>
              <label style="display:flex;align-items:center;gap:8px"><input type="checkbox" id="cfg-cal-tk" ${prefs.calShowTasks !== false ? 'checked' : ''}> ☑️ ${mT('Show To-Do tasks on calendar by default', 'Afficher les tâches To-Do sur le calendrier par défaut')}</label>
            </div>
            <button type="button" class="btn-win" id="cfg-cal-save" style="margin-bottom:16px">💾 ${mT('Save Calendar Settings', 'Enregistrer les paramètres Calendrier')}</button>

            <div style="padding:12px;border:1px solid var(--win-border);border-radius:10px;background:var(--win-layer);margin-bottom:12px">
              <div style="font-weight:700;font-size:.84rem;margin-bottom:8px">📥📤 ${mT('Import & Export iCalendar (.ics)', 'Importer & Exporter iCalendar (.ics)')}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn-win sec" id="cfg-cal-imp">📥 ${mT('Import iCal (.ics)', 'Importer un fichier .ics')}</button>
                <input type="file" id="cfg-cal-imp-in" accept=".ics" style="display:none">
                <button type="button" class="btn-win sec" id="cfg-cal-exp">📤 ${mT('Export Calendar (.ics)', 'Exporter le calendrier (.ics)')}</button>
              </div>
            </div>

            <div style="padding:12px;border:1px solid var(--win-border);border-radius:10px;background:var(--win-layer)">
              <div style="font-weight:700;font-size:.84rem;margin-bottom:8px">🔄 ${mT('CalDAV Sync & Remote ICS Subscriptions', 'Synchronisation CalDAV & Abonnements ICS')}</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap">
                <button type="button" class="btn-win" id="cfg-cal-cdav">🔄 ${mT('CalDAV & ICS Subscriptions (External + Server)', 'CalDAV & Abonnements .ics (Externe + Serveur)')}</button>
              </div>
            </div>`;

          cfgBody.querySelector('#cfg-cal-save').onclick = () => {
            prefs.calDefaultView = cfgBody.querySelector('#cfg-cal-view').value;
            prefs.weekStart = parseInt(cfgBody.querySelector('#cfg-ws').value, 10);
            prefs.calWorkStartHour = parseInt(cfgBody.querySelector('#cfg-cal-hr').value, 10) || 8;
            prefs.calDefaultDurationMin = parseInt(cfgBody.querySelector('#cfg-cal-dur').value, 10) || 60;
            prefs.calDefaultReminderMin = parseInt(cfgBody.querySelector('#cfg-cal-rem').value, 10) || 0;
            prefs.calDefaultCat = cfgBody.querySelector('#cfg-cal-cat').value || 'blue';
            prefs.calShowShared = cfgBody.querySelector('#cfg-cal-sh').checked;
            prefs.calShowBirthdays = cfgBody.querySelector('#cfg-cal-bd').checked;
            prefs.calShowTasks = cfgBody.querySelector('#cfg-cal-tk').checked;
            savePrefs();
            state.calView = prefs.calDefaultView;
            state.calLayers = { shared: prefs.calShowShared, birthdays: prefs.calShowBirthdays, tasks: prefs.calShowTasks };
            if (state.section === 'calendar') { renderLeftSidebar(); renderCalendarWorkspace(); }
            showToast(mT('Calendar settings saved!', 'Paramètres Calendrier enregistrés !'), 'ok');
          };
          const calImpIn = cfgBody.querySelector('#cfg-cal-imp-in');
          cfgBody.querySelector('#cfg-cal-imp').onclick = () => calImpIn.click();
          calImpIn.onchange = async (e) => {
            const f = e.target.files[0]; if (!f) return;
            const parsed = window.IsrCalendarPro ? window.IsrCalendarPro.parseIcsRich(await f.text()) : parseIcsText(await f.text());
            let okCount = 0;
            for (const ev of parsed) {
              const r = await mailApi('event_save', { payload: JSON.stringify(ev) });
              if (r.ok) okCount++;
            }
            calImpIn.value = '';
            await calendarCtx.reloadEvents();
            showToast(mT(`Imported ${okCount} event(s)!`, `${okCount} événement(s) importé(s) !`), 'ok');
          };
          cfgBody.querySelector('#cfg-cal-exp').onclick = () => {
            const icsTxt = window.IsrCalendarPro ? window.IsrCalendarPro.exportEventsIcsRich(state.events) : exportEventsIcs(state.events);
            U().downloadBlob(icsTxt, 'isrbox-calendar.ics', 'text/calendar;charset=utf-8');
          };
          cfgBody.querySelector('#cfg-cal-cdav').onclick = () => { modal.remove(); if (window.IsrCalendarPro) window.IsrCalendarPro.openCalDavModal(calendarCtx); };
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
        if (res.ok) {
          state.contacts = res.contacts || [];
          state.sharedContacts = res.shared_contacts || [];
          state.directory = res.directory || [];
          updateEvoBadges();
          if (state.section === 'contacts') {
            renderLeftSidebar();
            renderContactsWorkspace(false);
          }
        } else if (state.section === 'contacts' && res.error) {
          showToast(res.error, 'err');
        }
      } catch (e) {}
    }

    async function loadEvents() {
      try {
        const res = await mailApi('events_list');
        if (res.ok) {
          state.events = res.events || [];
          state.sharedEvents = res.shared_events || [];
          state.calBirthdays = res.birthdays || [];
          state.tasks = res.tasks || [];
          state.caldavAccounts = res.caldav_accounts || [];
          updateEvoBadges();
          if (state.section === 'calendar') {
            renderLeftSidebar();
            renderCalendarWorkspace();
          }
        } else if (state.section === 'calendar' && res.error) {
          showToast(res.error, 'err');
        }
      } catch (e) {}
    }

    async function loadMetaCollections() {
      try {
        const [tRes, gRes, rRes, scRes, snRes] = await Promise.all([
          mailApi('templates_list'),
          mailApi('tags_list'),
          mailApi('rules_list'),
          mailApi('scheduled_list'),
          mailApi('snooze_list')
        ]);
        if (tRes.ok) state.templates = tRes.templates || [];
        if (gRes.ok) state.tags = gRes.tags || [];
        if (rRes.ok) state.rules = rRes.rules || [];
        if (scRes.ok) state.scheduled = scRes.scheduled || [];
        if (snRes.ok) state.snoozes = snRes.snoozes || [];
      } catch (_) {}
    }

    async function loadAccounts() {
      setSyncState('syncing');
      try {
        const [res] = await Promise.all([mailApi('accounts_list'), loadContacts(), loadEvents(), loadMetaCollections()]);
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
        state.quota = res.quota || null;
        if (res.local_quota) state.localQuota = res.local_quota;
        state.delimiter = res.delimiter || '/';
        if (!state.folders.some(f => f.name === state.folder)) {
          const inbox = state.folders.find(f => f.role === 'inbox');
          state.folder = inbox ? inbox.name : (state.folders[0]?.name || 'INBOX');
        }
        const inbox = state.folders.find(f => f.role === 'inbox');
        const curUnseen = inbox ? (inbox.unseen || 0) : 0;
        if (silent && state.lastInboxUnseen !== null && curUnseen > state.lastInboxUnseen) {
          const diff = curUnseen - state.lastInboxUnseen;
          showToast(mT(`📧 ${diff} new email(s) received!`, `📧 ${diff} nouveau(x) mail(s) reçu(s) !`, `📧 ¡${diff} nuevo(s) correo(s) recibido(s)!`), 'ok');
          if (prefs.soundNotif && EX()) EX().playMailChime();
        }
        state.lastInboxUnseen = curUnseen;
        if (state.section === 'mail') renderLeftSidebar();
        updateEvoBadges();
        updateOfflineBanner(res.offline, res.pending_queue || 0);
        setSyncState(res.offline ? 'offline' : 'ok');
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    async function loadMessages(silent = false) {
      if (state.specialView) { renderSpecialListView(); return; }
      if (!state.accountId && !state.unifiedMode) return;
      setSyncState('syncing');
      try {
        const advObj = Object.assign({}, state.advSearch);
        if (state.activeTagId) advObj.tag_id = state.activeTagId;
        const hasAdv = Object.values(advObj).some(v => v !== '' && v !== false && v !== null && v !== undefined);
        const res = state.unifiedMode
          ? await mailApi('unified_messages', {
              page: state.page, limit: prefs.pageSize, query: state.query, filter: state.filter,
              adv_json: hasAdv ? JSON.stringify(advObj) : ''
            })
          : await mailApi('messages', {
              account_id: state.accountId, folder: state.folder, page: state.page, limit: prefs.pageSize,
              query: state.query, filter: state.filter,
              adv_json: hasAdv ? JSON.stringify(advObj) : ''
            });
        if (!res.ok) { setSyncState('err', res.error); if (!silent) showToast(res.error || 'IMAP error', 'err'); return; }
        state.messages = res.messages || [];
        state.total = res.total || 0;
        if (!silent) state.selectedUids.clear();
        renderMessages();
        updateOfflineBanner(res.offline, res.pending_queue || 0);
        setSyncState(res.offline ? 'offline' : 'ok');
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    async function openMessage(uid, overrideAccId = null, overrideFolder = null) {
      const mAccId = overrideAccId || state.accountId;
      const mFld = overrideFolder || state.folder;
      if (!mAccId) return;
      setSyncState('syncing');
      try {
        const res = await mailApi('message_read', { account_id: mAccId, folder: mFld, uid });
        if (!res.ok) { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); return; }
        state.currentMsg = res;
        state.allowRemoteImgs = !!prefs.allowRemoteByDefault;
        state.showPlainText = false;
        state.darkReadOverride = null;
        state.readerDirOverride = null;
        const lm = state.messages.find(x => x.uid === uid && String(x.account_id || state.accountId) === String(mAccId));
        if (lm && !lm.seen) {
          lm.seen = true;
          const fld = state.folders.find(f => f.name === mFld);
          if (fld && fld.unseen > 0 && String(mAccId) === String(state.accountId)) {
            fld.unseen--;
            if (fld.role === 'inbox' && state.lastInboxUnseen !== null && state.lastInboxUnseen > 0) state.lastInboxUnseen--;
            if (state.section === 'mail') renderLeftSidebar();
            updateEvoBadges();
          }
        }
        renderMessages();
        renderReader();
        setSyncState(res.offline ? 'offline' : 'ok');
      } catch (e) {
        setSyncState('err', 'Network error');
      }
    }

    async function syncMailNow(silent = false) {
      if (!state.accountId && !state.unifiedMode) return;
      setSyncState('syncing');
      try {
        const syncRes = await mailApi('cache_sync', { account_id: state.unifiedMode ? 0 : state.accountId, full: '0' });
        if (syncRes.offline) {
          if (!silent) showToast(mT('Offline mode — showing local database.', 'Mode hors-ligne — affichage depuis la base locale.'), 'ok');
        } else if (!syncRes.ok && syncRes.error && !silent) {
          showToast(syncRes.error, 'err');
        }
      } catch (_) {}
      await loadMetaCollections();
      await loadFolders(silent);
      await loadMessages(silent);
    }
    offlineRetryBtn.onclick = () => syncMailNow(false);

    let autoRefreshTimer = null;
    let _lastMailRefreshAt = Date.now();
    const runAutoRefreshTick = async () => {
      if (!meta.el || !meta.el.isConnected || !state.accountId || state.busy) return;
      if (document.visibilityState === 'hidden') return;
      _lastMailRefreshAt = Date.now();
      await loadFolders(true);
      if (state.section === 'mail' && !state.specialView && state.page === 1 && !state.query) {
        await loadMessages(true);
      }
    };
    function scheduleAutoRefresh() {
      if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; }
      if (prefs.refreshSec > 0) {
        autoRefreshTimer = setInterval(runAutoRefreshTick, prefs.refreshSec * 1000);
      }
    }
    const onMailVisibility = () => {
      if (document.visibilityState === 'visible' && prefs.refreshSec > 0 && (Date.now() - _lastMailRefreshAt) >= Math.max(15000, prefs.refreshSec * 500)) {
        runAutoRefreshTick();
      }
    };
    document.addEventListener('visibilitychange', onMailVisibility);
    if (Array.isArray(meta.cleanups)) {
      meta.cleanups.push(() => {
        document.removeEventListener('visibilitychange', onMailVisibility);
        if (autoRefreshTimer) { clearInterval(autoRefreshTimer); autoRefreshTimer = null; }
      });
    }

    // Bind main navigation & toolbar
    b.querySelectorAll('.ml-evo-btn').forEach(btn => btn.onclick = () => switchSection(btn.dataset.sec));
    primaryCta.onclick = () => {
      if (state.section === 'contacts') renderContactsWorkspace(true);
      else if (state.section === 'calendar') openEventModal();
      else openComposeWindow();
    };
    b.querySelector('.ml-config-btn').onclick = () => {
      if (state.section === 'contacts') openConfigModal('contacts_cfg');
      else if (state.section === 'calendar') openConfigModal('calendar_cfg');
      else openConfigModal('accounts');
    };
    b.querySelector('.ml-refresh').onclick = async () => {
      if (state.section === 'contacts') { await loadContacts(); renderLeftSidebar(); renderContactsWorkspace(); }
      else if (state.section === 'calendar') { await loadEvents(); renderLeftSidebar(); renderCalendarWorkspace(); }
      else { await syncMailNow(false); }
    };
    b.querySelector('.ml-thread-toggle').onclick = (e) => {
      prefs.threadView = !prefs.threadView;
      savePrefs();
      e.currentTarget.classList.toggle('primary', prefs.threadView);
      renderMessages();
    };
    b.querySelector('.ml-run-rules').onclick = async () => {
      if (!state.accountId) return;
      setSyncState('syncing');
      const res = await mailApi('rules_apply', { account_id: state.accountId, folder: state.folder });
      if (res.ok) {
        await loadFolders(true); await loadMessages(true);
        showToast(mT(`Rules applied: ${res.actions} action(s) on ${res.matched} match(es)`, `Règles appliquées : ${res.actions} action(s) sur ${res.matched} mail(s)`), 'ok');
      } else { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); }
    };
    b.querySelector('.ml-ai-digest').onclick = async () => {
      if (typeof window.openAiAssistModal !== 'function') { showToast(mT('Local AI is not available.', 'IA locale non disponible.'), 'err'); return; }
      setSyncState('syncing');
      const sum = await mailApi('unread_summary', { include_recent: '1' });
      setSyncState('ok');
      const unreadList = (sum && sum.ok && sum.recent_unread) ? sum.recent_unread : state.messages.filter(x => !x.seen).slice(0, 15);
      if (!unreadList.length) { showToast(mT('No unread emails to summarize!', 'Aucun email non lu à résumer !'), 'ok'); return; }
      const textFeed = unreadList.map((m, i) => `${i + 1}. [${m.date}] De: ${m.from} | Compte: ${m.account_label || ''} | Objet: ${m.subject}`).join('\n');
      window.openAiAssistModal({
        title: `✨ ${mT('AI Digest — Unread Emails', 'Résumé IA — Emails non lus')} (${unreadList.length})`,
        sourceText: textFeed,
        defaultTask: 'mail_digest',
        tasks: [
          { id: 'mail_digest',  ico: '✨', lbl: mT('Summarize unread', 'Résumer non lus') },
          { id: 'translate_fr', ico: '🇫🇷', lbl: '→ FR' },
          { id: 'translate_en', ico: '🇬🇧', lbl: '→ EN' }
        ]
      });
    };

    // Advanced Search Bar bindings
    b.querySelector('.ml-adv-toggle').onclick = () => {
      state.advOpen = !state.advOpen;
      advBar.classList.toggle('open', state.advOpen);
      b.querySelector('.ml-adv-toggle').classList.toggle('primary', state.advOpen);
    };
    b.querySelector('.ml-adv-apply').onclick = () => {
      state.advSearch = {
        from: b.querySelector('.ml-adv-from').value.trim(),
        to: b.querySelector('.ml-adv-to').value.trim(),
        subject: b.querySelector('.ml-adv-subj').value.trim(),
        since: b.querySelector('.ml-adv-since').value,
        before: b.querySelector('.ml-adv-before').value,
        has_att: b.querySelector('.ml-adv-att').checked,
        all_folders: b.querySelector('.ml-adv-allf').checked
      };
      state.specialView = null;
      state.page = 1;
      loadMessages(false);
    };
    b.querySelector('.ml-adv-clear').onclick = () => {
      b.querySelector('.ml-adv-from').value = '';
      b.querySelector('.ml-adv-to').value = '';
      b.querySelector('.ml-adv-subj').value = '';
      b.querySelector('.ml-adv-since').value = '';
      b.querySelector('.ml-adv-before').value = '';
      b.querySelector('.ml-adv-att').checked = false;
      b.querySelector('.ml-adv-allf').checked = false;
      searchIn.value = '';
      state.query = '';
      state.activeTagId = null;
      state.advSearch = { from: '', to: '', subject: '', since: '', before: '', has_att: false, all_folders: false };
      state.page = 1;
      renderLeftSidebar();
      loadMessages(false);
    };

    accSel.onchange = async () => {
      state.specialView = null; state.activeTagId = null;
      if (accSel.value === '__UNIFIED__') {
        state.unifiedMode = true;
        state.page = 1; state.currentMsg = null;
        renderLeftSidebar(); renderReader();
        await loadMessages(false);
        return;
      }
      state.unifiedMode = false;
      state.accountId = accSel.value || null;
      state.folder = 'INBOX'; state.page = 1; state.currentMsg = null; state.lastInboxUnseen = null;
      renderReader();
      if (state.accountId) { await loadFolders(false); await loadMessages(false); }
    };
    const triggerSearch = () => {
      const q = searchIn.value.trim();
      if (state.section === 'contacts') { state.contactSearch = q; renderContactsWorkspace(); }
      else if (state.section === 'calendar') { state.calSearch = q; renderCalendarWorkspace(); }
      else if (state.section === 'mail') { state.specialView = null; state.query = q; state.page = 1; loadMessages(false); }
    };
    b.querySelector('.ml-search-go').onclick = triggerSearch;
    searchIn.onkeydown = (e) => { if (e.key === 'Enter') triggerSearch(); };
    searchIn.oninput = () => {
      if (state.section === 'contacts') { state.contactSearch = searchIn.value.trim(); renderContactsWorkspace(); }
      else if (state.section === 'calendar') { state.calSearch = searchIn.value.trim(); renderCalendarWorkspace(); }
    };

    b.querySelectorAll('.ml-flt').forEach(btn => btn.onclick = () => {
      state.specialView = null;
      state.filter = btn.dataset.f; state.page = 1;
      b.querySelectorAll('.ml-flt').forEach(x => x.classList.toggle('primary', x === btn));
      loadMessages(false);
    });
    b.querySelector('.ml-mark-all-read').onclick = async () => {
      if (!state.accountId || state.unifiedMode) return;
      setSyncState('syncing');
      const res = await mailApi('folder_action', { account_id: state.accountId, folder: state.folder, op: 'mark_all_read' });
      if (res.ok) { await loadFolders(true); await loadMessages(true); showToast(mT('Folder marked as read!', 'Dossier marqué comme lu !'), 'ok'); }
      else { setSyncState('err', res.error); showToast(res.error || 'Error', 'err'); }
    };
    emptyFolderBtn.onclick = async () => {
      if (!state.accountId || state.unifiedMode) return;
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
          const nextM = state.messages[Math.min(state.messages.length - 1, curIdx + 1)];
          openMessage(nextM.uid, nextM.account_id, nextM.folder);
        } else if ((k === 'k' || e.key === 'ArrowUp') && state.messages.length) {
          e.preventDefault();
          const curIdx = state.currentMsg ? state.messages.findIndex(x => x.uid === state.currentMsg.uid) : 1;
          const prevM = state.messages[Math.max(0, curIdx - 1)];
          openMessage(prevM.uid, prevM.account_id, prevM.folder);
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

    const onUserPrefsChanged = () => {
      if (!meta.el || !meta.el.isConnected) return;
      renderLeftSidebar();
      if (state.section === 'mail') {
        if (state.specialView) renderSpecialListView();
        else renderMessages();
        if (state.currentMsg) renderReader();
      } else if (state.section === 'calendar') {
        renderCalendarWorkspace();
      } else if (state.section === 'contacts') {
        renderContactsWorkspace(false);
      }
    };
    window.addEventListener('isrbox:prefs-changed', onUserPrefsChanged);

    meta.cleanups.push(() => {
      if (autoRefreshTimer) clearInterval(autoRefreshTimer);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('isrbox:prefs-changed', onUserPrefsChanged);
    });

    scheduleAutoRefresh();
    if (initialSection && initialSection !== 'mail') {
      switchSection(initialSection);
    }
    loadAccounts();
    return meta;
  }

  window.openMailWindow = openMailWindow;
  window.openContactsWindow = () => openMailWindow('contacts');
  window.openCalendarWindow = () => openMailWindow('calendar');
})();
