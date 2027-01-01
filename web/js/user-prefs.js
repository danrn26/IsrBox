/* ==================== ISRBOX PROFILE-WIDE USER PREFERENCES & DATE/TIME ENGINE ==================== */
(function () {
  const DEFAULTS = {
    // Regional & Date/Time
    dateFormat: 'DD/MM/YYYY',    // DD/MM/YYYY | DD.MM.YYYY | DD-MM-YYYY | MM/DD/YYYY | YYYY-MM-DD | D MMM YYYY | DDD D MMM YYYY | D MMMM YYYY
    timeFormat: '24h',           // 24h | 24h_sec | 12h | 12h_sec
    weekStart: 1,                // 1 = Monday, 0 = Sunday, 6 = Saturday
    timeZone: 'auto',            // 'auto' or IANA tz like 'Asia/Jerusalem', 'Europe/Paris'
    relativeDates: true,         // "Aujourd'hui 14:22" / "Hier 09:15" in Mail & Files
    clockShowSeconds: false,     // Live seconds on taskbar clock
    clockShowWeekday: true,      // Weekday abbreviation on taskbar clock

    // Appearance & Accessibility
    accentColor: '',             // '' (theme default) or hex like '#3b82f6'
    fontScale: 100,              // 92 | 100 | 108 | 116
    compactLists: false,         // Tighter rows in Files / Mail / Contacts
    reduceMotion: false,         // Disable UI transitions/animations

    // Desktop & Behavior
    desktopIconSize: 'md',       // sm | md | lg
    defaultShare: 'home',        // home | public
    showHiddenFiles: false,      // Show dotfiles in Explorer
    confirmDelete: true,         // Confirm before deleting files
    restoreSession: true,        // Restore open windows on sign-in
    uiSounds: true,              // Subtle UI/mail notification sounds
    toastDurationSec: 4          // 2 | 4 | 7
  };

  const PRESETS = [
    { id: 'fr',   flag: '🇫🇷', label: { fr: 'France / Europe', en: 'France / Europe', es: 'Francia / Europa' },
      dateFormat: 'DD/MM/YYYY', timeFormat: '24h', weekStart: 1, relativeDates: true },
    { id: 'il',   flag: '🇮🇱', label: { fr: 'Israël', en: 'Israel', es: 'Israel' },
      dateFormat: 'DD/MM/YYYY', timeFormat: '24h', weekStart: 0, relativeDates: true },
    { id: 'us',   flag: '🇺🇸', label: { fr: 'États-Unis (12h)', en: 'United States (12h)', es: 'Estados Unidos (12h)' },
      dateFormat: 'MM/DD/YYYY', timeFormat: '12h', weekStart: 0, relativeDates: true },
    { id: 'ch',   flag: '🇨🇭', label: { fr: 'Suisse / Allemagne', en: 'Switzerland / Germany', es: 'Suiza / Alemania' },
      dateFormat: 'DD.MM.YYYY', timeFormat: '24h', weekStart: 1, relativeDates: true },
    { id: 'iso',  flag: '🌍', label: { fr: 'ISO International', en: 'ISO International', es: 'ISO Internacional' },
      dateFormat: 'YYYY-MM-DD', timeFormat: '24h', weekStart: 1, relativeDates: false },
    { id: 'text', flag: '📝', label: { fr: 'Textuel élégant', en: 'Readable Text', es: 'Texto legible' },
      dateFormat: 'D MMM YYYY', timeFormat: '24h', weekStart: 1, relativeDates: true }
  ];

  const ACCENT_PALETTE = [
    { id: '',        hex: '',        label: { fr: 'Défaut', en: 'Default', es: 'Defecto' } },
    { id: '#3b82f6', hex: '#3b82f6', label: { fr: 'Bleu', en: 'Blue', es: 'Azul' } },
    { id: '#6366f1', hex: '#6366f1', label: { fr: 'Indigo', en: 'Indigo', es: 'Índigo' } },
    { id: '#8b5cf6', hex: '#8b5cf6', label: { fr: 'Violet', en: 'Purple', es: 'Violeta' } },
    { id: '#06b6d4', hex: '#06b6d4', label: { fr: 'Cyan', en: 'Cyan', es: 'Cian' } },
    { id: '#10b981', hex: '#10b981', label: { fr: 'Émeraude', en: 'Emerald', es: 'Esmeralda' } },
    { id: '#f59e0b', hex: '#f59e0b', label: { fr: 'Ambre', en: 'Amber', es: 'Ámbar' } },
    { id: '#f43f5e', hex: '#f43f5e', label: { fr: 'Corail', en: 'Rose', es: 'Coral' } }
  ];

  const DATE_FORMAT_OPTIONS = [
    'DD/MM/YYYY',
    'DD.MM.YYYY',
    'DD-MM-YYYY',
    'MM/DD/YYYY',
    'YYYY-MM-DD',
    'D MMM YYYY',
    'DDD D MMM YYYY',
    'D MMMM YYYY'
  ];

  const TIME_FORMAT_OPTIONS = [
    { id: '24h',     label: { fr: '24 heures', en: '24-hour', es: '24 horas' } },
    { id: '24h_sec', label: { fr: '24 heures + secondes', en: '24-hour + seconds', es: '24 horas + segundos' } },
    { id: '12h',     label: { fr: '12 heures (AM/PM)', en: '12-hour (AM/PM)', es: '12 horas (AM/PM)' } },
    { id: '12h_sec', label: { fr: '12 heures + secondes', en: '12-hour + seconds', es: '12 horas + segundos' } }
  ];

  const TIMEZONE_OPTIONS = [
    { id: 'auto', label: { fr: 'Automatique (navigateur)', en: 'Automatic (browser)', es: 'Automático (navegador)' } },
    { id: 'Asia/Jerusalem', label: { fr: 'Jérusalem / Tel-Aviv (IST/IDT)', en: 'Jerusalem / Tel Aviv', es: 'Jerusalén / Tel Aviv' } },
    { id: 'Europe/Paris', label: { fr: 'Paris / Bruxelles / Genève (CET)', en: 'Paris / Brussels / Geneva', es: 'París / Bruselas / Ginebra' } },
    { id: 'Europe/London', label: { fr: 'Londres (GMT/BST)', en: 'London (GMT/BST)', es: 'Londres (GMT/BST)' } },
    { id: 'America/New_York', label: { fr: 'New York / Montréal (EST)', en: 'New York / Montreal (EST)', es: 'Nueva York / Montreal' } },
    { id: 'America/Los_Angeles', label: { fr: 'Los Angeles (PST)', en: 'Los Angeles (PST)', es: 'Los Ángeles (PST)' } },
    { id: 'UTC', label: { fr: 'UTC (Temps universel)', en: 'UTC (Universal Time)', es: 'UTC (Tiempo universal)' } }
  ];

  function _userKey() {
    const u = (typeof CUR_USER !== 'undefined' && CUR_USER) ? CUR_USER : 'default';
    return 'isrbox_user_prefs_v1_' + u;
  }

  function _lang() {
    if (typeof currentLang !== 'undefined' && currentLang) return currentLang;
    if (typeof DEFAULT_LANG !== 'undefined' && DEFAULT_LANG) return DEFAULT_LANG;
    return 'fr';
  }

  function _locale() {
    if (typeof getUILocale === 'function') return getUILocale();
    const l = _lang();
    return l === 'fr' ? 'fr-FR' : (l === 'es' ? 'es-ES' : 'en-GB');
  }

  function _sanitize(raw) {
    const out = Object.assign({}, DEFAULTS);
    if (!raw || typeof raw !== 'object') return out;
    if (DATE_FORMAT_OPTIONS.includes(raw.dateFormat)) out.dateFormat = raw.dateFormat;
    if (['24h', '24h_sec', '12h', '12h_sec'].includes(raw.timeFormat)) out.timeFormat = raw.timeFormat;
    if ([0, 1, 6].includes(Number(raw.weekStart))) out.weekStart = Number(raw.weekStart);
    if (typeof raw.timeZone === 'string' && raw.timeZone.length <= 64) out.timeZone = raw.timeZone || 'auto';
    if (typeof raw.relativeDates === 'boolean') out.relativeDates = raw.relativeDates;
    if (typeof raw.clockShowSeconds === 'boolean') out.clockShowSeconds = raw.clockShowSeconds;
    if (typeof raw.clockShowWeekday === 'boolean') out.clockShowWeekday = raw.clockShowWeekday;
    if (typeof raw.accentColor === 'string' && (raw.accentColor === '' || /^#[0-9a-fA-F]{6}$/.test(raw.accentColor))) out.accentColor = raw.accentColor;
    if ([92, 100, 108, 116].includes(Number(raw.fontScale))) out.fontScale = Number(raw.fontScale);
    if (typeof raw.compactLists === 'boolean') out.compactLists = raw.compactLists;
    if (typeof raw.reduceMotion === 'boolean') out.reduceMotion = raw.reduceMotion;
    if (['sm', 'md', 'lg'].includes(raw.desktopIconSize)) out.desktopIconSize = raw.desktopIconSize;
    if (['home', 'public'].includes(raw.defaultShare)) out.defaultShare = raw.defaultShare;
    if (typeof raw.showHiddenFiles === 'boolean') out.showHiddenFiles = raw.showHiddenFiles;
    if (typeof raw.confirmDelete === 'boolean') out.confirmDelete = raw.confirmDelete;
    if (typeof raw.restoreSession === 'boolean') out.restoreSession = raw.restoreSession;
    if (typeof raw.uiSounds === 'boolean') out.uiSounds = raw.uiSounds;
    if ([2, 4, 7].includes(Number(raw.toastDurationSec))) out.toastDurationSec = Number(raw.toastDurationSec);
    return out;
  }

  let _prefs = (function loadInitial() {
    try {
      const saved = JSON.parse(localStorage.getItem(_userKey()) || 'null');
      return _sanitize(saved);
    } catch (_) {
      return Object.assign({}, DEFAULTS);
    }
  })();

  function _saveLocal() {
    try { localStorage.setItem(_userKey(), JSON.stringify(_prefs)); } catch (_) {}
  }

  let _saveTimer = null;
  function _syncServer() {
    clearTimeout(_saveTimer);
    _saveTimer = setTimeout(async () => {
      try {
        const fd = new FormData();
        if (typeof CSRF_TOKEN !== 'undefined' && CSRF_TOKEN) fd.append('csrf', CSRF_TOKEN);
        fd.append('prefs', JSON.stringify(_prefs));
        await fetch('/api/user_prefs.php', { method: 'POST', credentials: 'include', body: fd });
      } catch (_) {}
    }, 250);
  }

  async function hydrateFromServer() {
    try {
      const resp = await fetch('/api/user_prefs.php', { method: 'GET', credentials: 'include' });
      if (!resp.ok) return _prefs;
      const data = await resp.json();
      if (data && data.ok && data.prefs && typeof data.prefs === 'object' && Object.keys(data.prefs).length > 0) {
        _prefs = _sanitize(Object.assign({}, _prefs, data.prefs));
        _saveLocal();
        applyVisualPrefs();
        window.dispatchEvent(new CustomEvent('isrbox:prefs-changed', { detail: get() }));
      }
    } catch (_) {}
    return _prefs;
  }

  function _hexToRgb(hex) {
    const h = String(hex || '').replace('#', '');
    if (h.length !== 6) return null;
    const n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function applyVisualPrefs() {
    const root = document.documentElement;
    if (!root) return;

    // 1. Accent color override
    if (_prefs.accentColor) {
      const rgb = _hexToRgb(_prefs.accentColor);
      root.style.setProperty('--win-accent', _prefs.accentColor);
      root.style.setProperty('--accent', _prefs.accentColor);
      if (rgb) {
        root.style.setProperty('--win-sel', `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.18)`);
        root.style.setProperty('--win-accent-rgb', `${rgb[0]},${rgb[1]},${rgb[2]}`);
      }
    } else {
      root.style.removeProperty('--win-accent');
      root.style.removeProperty('--accent');
      root.style.removeProperty('--win-sel');
      root.style.removeProperty('--win-accent-rgb');
    }

    // 2. Font scale
    const fs = Number(_prefs.fontScale) || 100;
    root.style.fontSize = fs === 100 ? '' : `${fs}%`;

    // 3. Body utility classes (compact lists, reduced motion, desktop icon size)
    const body = document.body;
    if (body) {
      body.classList.toggle('isr-compact-lists', !!_prefs.compactLists);
      body.classList.toggle('isr-reduce-motion', !!_prefs.reduceMotion);
      body.classList.remove('isr-icon-sm', 'isr-icon-md', 'isr-icon-lg');
      body.classList.add('isr-icon-' + (_prefs.desktopIconSize || 'md'));
    }

    // 4. Refresh taskbar clock immediately if present
    if (typeof window.updateClock === 'function') {
      try { window.updateClock(); } catch (_) {}
    }
    if (typeof window.rescheduleTaskbarClock === 'function') {
      try { window.rescheduleTaskbarClock(); } catch (_) {}
    }
  }

  function get() {
    return Object.assign({}, _prefs);
  }

  function set(patch, opts = {}) {
    _prefs = _sanitize(Object.assign({}, _prefs, patch || {}));
    _saveLocal();
    applyVisualPrefs();
    if (!opts.skipServer) _syncServer();
    window.dispatchEvent(new CustomEvent('isrbox:prefs-changed', { detail: get() }));
    return get();
  }

  function reset() {
    _prefs = Object.assign({}, DEFAULTS);
    _saveLocal();
    applyVisualPrefs();
    _syncServer();
    window.dispatchEvent(new CustomEvent('isrbox:prefs-changed', { detail: get() }));
    return get();
  }

  /* ==================== UNIVERSAL DATE & TIME PARSING + FORMATTING ==================== */
  function parseAnyDate(input) {
    if (input instanceof Date) return isNaN(input.getTime()) ? null : input;
    if (input === null || input === undefined || input === '') return null;
    if (typeof input === 'number') {
      if (!isFinite(input) || input <= 0) return null;
      const ms = input < 1e12 ? input * 1000 : input;
      const d = new Date(ms);
      return isNaN(d.getTime()) ? null : d;
    }
    const s = String(input).trim();
    if (!s) return null;
    if (/^\d{10,13}$/.test(s)) {
      const n = Number(s);
      const d = new Date(s.length <= 10 ? n * 1000 : n);
      return isNaN(d.getTime()) ? null : d;
    }
    // Date-only YYYY-MM-DD -> local noon to avoid UTC midnight day-shift
    const dm = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (dm) {
      return new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), 12, 0, 0);
    }
    // SQL / ISO local without TZ: YYYY-MM-DD HH:MM[:SS] or YYYY-MM-DDTHH:MM[:SS]
    const dtm = s.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/);
    if (dtm) {
      return new Date(
        Number(dtm[1]), Number(dtm[2]) - 1, Number(dtm[3]),
        Number(dtm[4]), Number(dtm[5]), Number(dtm[6] || 0)
      );
    }
    // Standard ISO with timezone or RFC-2822
    const d = new Date(s);
    return isNaN(d.getTime()) ? null : d;
  }

  function _getParts(dateObj, tzOverride) {
    const loc = _locale();
    const tz = tzOverride !== undefined ? tzOverride : _prefs.timeZone;
    const baseOpts = {
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23'
    };
    if (tz && tz !== 'auto') {
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(dateObj);
        baseOpts.timeZone = tz;
      } catch (_) {}
    }
    const pMap = {};
    try {
      new Intl.DateTimeFormat('en-US', baseOpts).formatToParts(dateObj).forEach(p => { pMap[p.type] = p.value; });
    } catch (_) {
      pMap.year = String(dateObj.getFullYear());
      pMap.month = String(dateObj.getMonth() + 1);
      pMap.day = String(dateObj.getDate());
      pMap.hour = String(dateObj.getHours()).padStart(2, '0');
      pMap.minute = String(dateObj.getMinutes()).padStart(2, '0');
      pMap.second = String(dateObj.getSeconds()).padStart(2, '0');
    }
    const yr = parseInt(pMap.year, 10);
    const mo = parseInt(pMap.month, 10);
    const dy = parseInt(pMap.day, 10);
    let hr = parseInt(pMap.hour, 10);
    if (hr === 24) hr = 0;
    const mn = parseInt(pMap.minute, 10);
    const sc = parseInt(pMap.second, 10);

    const tzOpt = baseOpts.timeZone ? { timeZone: baseOpts.timeZone } : {};
    let monShort = '', monLong = '', wkShort = '', wkLong = '';
    try {
      monShort = new Intl.DateTimeFormat(loc, Object.assign({ month: 'short' }, tzOpt)).format(dateObj);
      monLong  = new Intl.DateTimeFormat(loc, Object.assign({ month: 'long' }, tzOpt)).format(dateObj);
      wkShort  = new Intl.DateTimeFormat(loc, Object.assign({ weekday: 'short' }, tzOpt)).format(dateObj);
      wkLong   = new Intl.DateTimeFormat(loc, Object.assign({ weekday: 'long' }, tzOpt)).format(dateObj);
    } catch (_) {
      monShort = String(mo).padStart(2, '0');
      monLong = monShort;
    }

    return {
      yr, mo, dy, hr, mn, sc,
      YYYY: String(yr).padStart(4, '0'),
      MM: String(mo).padStart(2, '0'),
      DD: String(dy).padStart(2, '0'),
      D: String(dy),
      HH: String(hr).padStart(2, '0'),
      mm: String(mn).padStart(2, '0'),
      ss: String(sc).padStart(2, '0'),
      monShort, monLong, wkShort, wkLong,
      isoDay: `${String(yr).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(dy).padStart(2, '0')}`
    };
  }

  function formatDate(input, opts = {}) {
    const d = parseAnyDate(input);
    if (!d) return String(input || '');
    const p = _getParts(d, opts.timeZone);
    const fmt = opts.dateFormat || _prefs.dateFormat || 'DD/MM/YYYY';
    switch (fmt) {
      case 'DD.MM.YYYY':     return `${p.DD}.${p.MM}.${p.YYYY}`;
      case 'DD-MM-YYYY':     return `${p.DD}-${p.MM}-${p.YYYY}`;
      case 'MM/DD/YYYY':     return `${p.MM}/${p.DD}/${p.YYYY}`;
      case 'YYYY-MM-DD':     return `${p.YYYY}-${p.MM}-${p.DD}`;
      case 'D MMM YYYY':     return `${p.D} ${p.monShort} ${p.YYYY}`;
      case 'DDD D MMM YYYY': return `${p.wkShort} ${p.D} ${p.monShort} ${p.YYYY}`;
      case 'D MMMM YYYY':    return `${p.D} ${p.monLong} ${p.YYYY}`;
      case 'DD/MM/YYYY':
      default:               return `${p.DD}/${p.MM}/${p.YYYY}`;
    }
  }

  function formatTime(input, opts = {}) {
    // Allow direct "HH:MM" string input (e.g. Calendar event times)
    let hr = 0, mn = 0, sc = 0;
    const hmOnly = typeof input === 'string' && input.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (hmOnly) {
      hr = parseInt(hmOnly[1], 10);
      mn = parseInt(hmOnly[2], 10);
      sc = parseInt(hmOnly[3] || '0', 10);
    } else {
      const d = parseAnyDate(input);
      if (!d) return String(input || '');
      const p = _getParts(d, opts.timeZone);
      hr = p.hr; mn = p.mn; sc = p.sc;
    }
    const tf = opts.timeFormat || _prefs.timeFormat || '24h';
    const withSec = opts.forceSeconds !== undefined
      ? !!opts.forceSeconds
      : (tf === '24h_sec' || tf === '12h_sec');
    const is12 = (tf === '12h' || tf === '12h_sec');
    const mm = String(mn).padStart(2, '0');
    const ss = String(sc).padStart(2, '0');
    if (is12) {
      const ampm = hr >= 12 ? 'PM' : 'AM';
      const h12 = (hr % 12) || 12;
      return withSec ? `${h12}:${mm}:${ss} ${ampm}` : `${h12}:${mm} ${ampm}`;
    }
    const hh = String(hr).padStart(2, '0');
    return withSec ? `${hh}:${mm}:${ss}` : `${hh}:${mm}`;
  }

  function formatDateTime(input, opts = {}) {
    const d = parseAnyDate(input);
    if (!d) return String(input || '');
    const sep = opts.sep !== undefined ? opts.sep : ' ';
    return `${formatDate(d, opts)}${sep}${formatTime(d, opts)}`;
  }

  function formatSmartDate(input, opts = {}) {
    const d = parseAnyDate(input);
    if (!d) return String(input || '');
    const useRel = opts.relative !== undefined ? !!opts.relative : !!_prefs.relativeDates;
    if (useRel) {
      const now = new Date();
      const pIn = _getParts(d, opts.timeZone);
      const pNow = _getParts(now, opts.timeZone);
      const yest = new Date(now.getTime() - 86400000);
      const pYest = _getParts(yest, opts.timeZone);
      const l = _lang();
      if (pIn.isoDay === pNow.isoDay) {
        const tm = formatTime(d, Object.assign({ forceSeconds: false }, opts));
        if (opts.compactToday) return tm;
        const lbl = l === 'fr' ? "Aujourd'hui" : (l === 'es' ? 'Hoy' : 'Today');
        return `${lbl} ${tm}`;
      }
      if (pIn.isoDay === pYest.isoDay) {
        const tm = formatTime(d, Object.assign({ forceSeconds: false }, opts));
        const lbl = l === 'fr' ? 'Hier' : (l === 'es' ? 'Ayer' : 'Yesterday');
        return `${lbl} ${tm}`;
      }
    }
    return formatDateTime(d, Object.assign({ forceSeconds: false }, opts));
  }

  function formatClock(dateObj = new Date()) {
    const p = _getParts(dateObj);
    const tStr = formatTime(dateObj, { forceSeconds: !!_prefs.clockShowSeconds });
    let dStr = formatDate(dateObj);
    if (_prefs.clockShowWeekday && !String(_prefs.dateFormat || '').startsWith('DDD')) {
      dStr = `${p.wkShort} ${dStr}`;
    }
    return { time: tStr, date: dStr };
  }

  function getWeekStart(override) {
    if (override === 0 || override === 1 || override === 6) return override;
    return [0, 1, 6].includes(Number(_prefs.weekStart)) ? Number(_prefs.weekStart) : 1;
  }

  function getDayHeadersShort(weekStartVal) {
    const ws = getWeekStart(weekStartVal);
    const l = _lang();
    const base = l === 'fr'
      ? ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']
      : (l === 'es' ? ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'] : ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']);
    const out = [];
    for (let i = 0; i < 7; i++) out.push(base[(ws + i) % 7]);
    return out;
  }

  function getDayLetters(weekStartVal) {
    return getDayHeadersShort(weekStartVal).map(s => s.charAt(0).toUpperCase());
  }

  const api = {
    DEFAULTS,
    PRESETS,
    ACCENT_PALETTE,
    DATE_FORMAT_OPTIONS,
    TIME_FORMAT_OPTIONS,
    TIMEZONE_OPTIONS,
    get,
    set,
    reset,
    hydrateFromServer,
    applyVisualPrefs,
    parseAnyDate,
    formatDate,
    formatTime,
    formatDateTime,
    formatSmartDate,
    formatClock,
    getWeekStart,
    getDayHeadersShort,
    getDayLetters
  };

  window.IsrPrefs = api;
  window.fmtUserDate = formatDate;
  window.fmtUserTime = formatTime;
  window.fmtUserDateTime = formatDateTime;
  window.fmtUserSmartDate = formatSmartDate;
  window.getUserWeekStart = getWeekStart;

  // Apply immediately on script load and hydrate from MariaDB once DOM is ready
  applyVisualPrefs();
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { applyVisualPrefs(); hydrateFromServer(); });
  } else {
    hydrateFromServer();
  }
})();
