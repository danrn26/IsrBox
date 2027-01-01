/* ============================================================================
   IsrBox Notes & Desktop Post-it Stickies
   - Notebooks, colored cards, Markdown notes & interactive checklists
   - Desktop Post-it widgets (drag, resize, live checklist, inline edit)
   - Multi-user sharing (read / edit), attachments (Ctrl+V paste), reminders
   - Local AI assist & 1-click Markdown (.md) export to Explorer
   ============================================================================ */
(function () {
  'use strict';

  const NOTE_COLORS = [
    { id: 'default', label: 'Neutre',  dot: '#64748b' },
    { id: 'yellow',  label: 'Jaune',   dot: '#eab308' },
    { id: 'green',   label: 'Vert',    dot: '#22c55e' },
    { id: 'blue',    label: 'Bleu',    dot: '#38bdf8' },
    { id: 'pink',    label: 'Rose',    dot: '#ec4899' },
    { id: 'purple',  label: 'Violet',  dot: '#a855f7' },
    { id: 'orange',  label: 'Orange',  dot: '#f97316' },
    { id: 'teal',    label: 'Turquoise', dot: '#14b8a6' },
  ];

  const NOTEBOOK_ICONS = ['📒', '📘', '📗', '📕', '📙', '💡', '💼', '🏠', '🛠️', '🎯', '📌', '🧪'];
  const NOTEBOOK_COLORS = ['#38bdf8', '#f59e0b', '#10b981', '#ec4899', '#8b5cf6', '#ef4444', '#14b8a6', '#64748b'];

  function nT(en, fr, es) {
    const lang = (typeof CURRENT_LANG !== 'undefined' ? CURRENT_LANG : 'fr') || 'fr';
    if (lang === 'en') return en;
    if (lang === 'es') return es || en;
    return fr;
  }

  function esc(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function hasRtlChars(txt) {
    return /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F]/.test(String(txt || ''));
  }

  function fmtNoteDate(isoStr, ts) {
    try {
      let d = null;
      if (ts && Number(ts) > 0) d = new Date(Number(ts) * 1000);
      else if (isoStr) d = new Date(String(isoStr).replace(' ', 'T'));
      if (d && !isNaN(d.getTime())) {
        if (window.IsrPrefs && typeof window.IsrPrefs.formatDateTime === 'function') {
          return window.IsrPrefs.formatDateTime(d);
        }
        return d.toLocaleString();
      }
    } catch (_) {}
    return String(isoStr || '');
  }

  function fmtBytes(n) {
    const b = Number(n || 0);
    if (b < 1024) return b + ' o';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + ' Ko';
    return (b / (1024 * 1024)).toFixed(1) + ' Mo';
  }

  function renderSimpleMarkdown(md) {
    const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    let inList = false;
    const inline = (str) => {
      let s = esc(str);
      s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
      s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
      s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
      s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
      return s;
    };
    for (const raw of lines) {
      const l = raw;
      const hm = l.match(/^(#{1,3})\s+(.*)$/);
      if (hm) {
        if (inList) { out.push('</ul>'); inList = false; }
        const lvl = hm[1].length + 2; // h3..h5
        out.push(`<h${lvl}>${inline(hm[2])}</h${lvl}>`);
        continue;
      }
      const lm = l.match(/^\s*[-*•]\s+(.*)$/);
      if (lm) {
        if (!inList) { out.push('<ul>'); inList = true; }
        out.push(`<li>${inline(lm[1])}</li>`);
        continue;
      }
      if (inList) { out.push('</ul>'); inList = false; }
      if (!l.trim()) {
        out.push('<div class="notes-md-gap"></div>');
      } else if (/^>\s?/.test(l)) {
        out.push(`<blockquote>${inline(l.replace(/^>\s?/, ''))}</blockquote>`);
      } else {
        out.push(`<p>${inline(l)}</p>`);
      }
    }
    if (inList) out.push('</ul>');
    return out.join('');
  }

  async function notesApi(action, params = {}) {
    const fd = new FormData();
    if (typeof CSRF_TOKEN !== 'undefined' && CSRF_TOKEN) {
      fd.append('csrf_token', CSRF_TOKEN);
    }
    fd.append('action', action);
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    });
    const r = await fetch('/api/notes.php', { method: 'POST', body: fd, credentials: 'same-origin' });
    return await r.json();
  }

  async function notesUploadAtt(noteId, file) {
    const fd = new FormData();
    if (typeof CSRF_TOKEN !== 'undefined' && CSRF_TOKEN) {
      fd.append('csrf_token', CSRF_TOKEN);
    }
    fd.append('action', 'att_add');
    fd.append('note_id', String(noteId));
    fd.append('file', file, file.name || ('capture_' + Date.now() + '.png'));
    const r = await fetch('/api/notes.php', { method: 'POST', body: fd, credentials: 'same-origin' });
    return await r.json();
  }

  function noteAttUrl(noteId, attId, download = false) {
    return `/api/notes.php?att_note_id=${encodeURIComponent(noteId)}&att_id=${encodeURIComponent(attId)}${download ? '&download=1' : ''}`;
  }

  // Track active open Notes window controller so Desktop Post-its & Notes App stay in sync
  let _notesWinCtrl = null;
  let _stickiesCache = [];

  function notifyNotesWindowReload() {
    if (_notesWinCtrl && typeof _notesWinCtrl.reload === 'function') {
      _notesWinCtrl.reload();
    }
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     1. DESKTOP POST-IT STICKY WIDGETS
     ═══════════════════════════════════════════════════════════════════════════ */
  function getDesktopArea() {
    return document.getElementById('desktop-area');
  }

  function computeDefaultStickyPos(idx, desk) {
    const dw = desk ? desk.clientWidth : window.innerWidth;
    const dh = desk ? desk.clientHeight : (window.innerHeight - 60);
    const w = 270;
    const h = 250;
    const col = Math.floor(idx / 2);
    const row = idx % 2;
    const x = Math.max(120, dw - (w + 26) - col * (w + 18));
    const y = Math.max(24, Math.min(dh - h - 24, 28 + row * (h + 18)));
    return { x, y, w, h };
  }

  function renderDesktopStickies(stickies) {
    const desk = getDesktopArea();
    if (!desk) return;
    _stickiesCache = Array.isArray(stickies) ? stickies : [];

    // Remove stickies that are no longer pinned
    const activeIds = new Set(_stickiesCache.map(n => String(n.id)));
    desk.querySelectorAll('.isr-sticky-note').forEach(el => {
      if (!activeIds.has(String(el.dataset.noteId))) el.remove();
    });

    _stickiesCache.forEach((note, idx) => {
      let el = desk.querySelector(`.isr-sticky-note[data-note-id="${note.id}"]`);
      const isNew = !el;
      if (!el) {
        el = document.createElement('div');
        el.className = 'isr-sticky-note';
        el.dataset.noteId = String(note.id);
        desk.appendChild(el);
      }
      // Don't clobber textarea if user is currently typing inside this sticky
      const focusedInside = el.contains(document.activeElement) && document.activeElement &&
        (document.activeElement.tagName === 'TEXTAREA' || document.activeElement.tagName === 'INPUT');

      const col = note.color && note.color !== 'default' ? note.color : 'yellow';
      el.dataset.color = col;

      const defPos = computeDefaultStickyPos(idx, desk);
      const sx = note.sticky_x > 0 ? Math.min(note.sticky_x, Math.max(40, desk.clientWidth - 220)) : defPos.x;
      const sy = note.sticky_y > 0 ? Math.min(note.sticky_y, Math.max(20, desk.clientHeight - 160)) : defPos.y;
      const sw = Math.max(200, Math.min(600, note.sticky_w || defPos.w));
      const sh = Math.max(160, Math.min(620, note.sticky_h || defPos.h));

      if (isNew || !el.dataset.dragging) {
        el.style.left = sx + 'px';
        el.style.top = sy + 'px';
        el.style.width = sw + 'px';
        el.style.height = sh + 'px';
      }

      if (focusedInside && !isNew) return;

      const titleText = note.title || nT('Post-it', 'Post-it', 'Nota');
      const rtl = hasRtlChars(titleText + ' ' + (note.content_md || ''));

      let bodyHtml = '';
      if (note.kind === 'checklist') {
        const items = Array.isArray(note.checklist) ? note.checklist : [];
        bodyHtml = `<div class="isr-sticky-checklist" dir="${rtl ? 'rtl' : 'ltr'}">
          ${items.map((it, i) => `
            <label class="isr-sticky-chk-row ${it.done ? 'done' : ''}">
              <input type="checkbox" class="isr-sticky-chk" data-idx="${i}" ${it.done ? 'checked' : ''}>
              <span>${esc(it.text || '')}</span>
            </label>
          `).join('')}
          <div class="isr-sticky-chk-add">
            <input type="text" class="isr-sticky-chk-new" placeholder="${esc(nT('+ Add item…', '+ Ajouter…', '+ Añadir…'))}">
          </div>
        </div>`;
      } else {
        bodyHtml = `<textarea class="isr-sticky-textarea" dir="${rtl ? 'rtl' : 'auto'}" placeholder="${esc(nT('Write a quick note…', 'Écrire une note rapide…', 'Escribir nota…'))}">${esc(note.content_md || '')}</textarea>`;
      }

      el.innerHTML = `
        <div class="isr-sticky-head" title="${esc(nT('Drag to move', 'Glisser pour déplacer', 'Arrastrar para mover'))}">
          <span class="isr-sticky-title" dir="${hasRtlChars(titleText) ? 'rtl' : 'auto'}">${esc(titleText)}</span>
          <div class="isr-sticky-actions">
            <button type="button" class="isr-sticky-btn" data-act="color" title="${esc(nT('Change color', 'Changer de couleur', 'Cambiar color'))}">🎨</button>
            <button type="button" class="isr-sticky-btn" data-act="open" title="${esc(nT('Open in Notes', 'Ouvrir dans Notes', 'Abrir en Notas'))}">⤢</button>
            <button type="button" class="isr-sticky-btn" data-act="unpin" title="${esc(nT('Unpin from Desktop', 'Retirer du Bureau (garde la note)', 'Desanclar del escritorio'))}">✕</button>
          </div>
        </div>
        <div class="isr-sticky-body">${bodyHtml}</div>
        <div class="isr-sticky-resize" title="${esc(nT('Resize', 'Redimensionner', 'Redimensionar'))}"></div>
      `;

      wireStickyEvents(el, note);
    });
  }

  function wireStickyEvents(el, note) {
    const desk = getDesktopArea();
    const head = el.querySelector('.isr-sticky-head');
    const resizer = el.querySelector('.isr-sticky-resize');

    const savePos = () => {
      const x = Math.max(0, Math.round(parseFloat(el.style.left) || 0));
      const y = Math.max(0, Math.round(parseFloat(el.style.top) || 0));
      const w = Math.max(200, Math.round(el.offsetWidth || 270));
      const h = Math.max(160, Math.round(el.offsetHeight || 250));
      note.sticky_x = x; note.sticky_y = y; note.sticky_w = w; note.sticky_h = h;
      notesApi('sticky_pos', { note_id: note.id, x, y, w, h }).catch(() => {});
    };

    // Bring sticky above sibling stickies (still below .os-window)
    el.addEventListener('mousedown', () => {
      if (!desk) return;
      let maxZ = 4;
      desk.querySelectorAll('.isr-sticky-note').forEach(s => {
        const z = parseInt(s.style.zIndex || '4', 10);
        if (z > maxZ && z < 35) maxZ = z;
      });
      el.style.zIndex = String(Math.min(35, maxZ + 1));
    });

    // Drag by header
    if (head) {
      head.addEventListener('mousedown', (e) => {
        if (e.target.closest('button')) return;
        e.preventDefault();
        el.dataset.dragging = '1';
        const startX = e.clientX;
        const startY = e.clientY;
        const origL = parseFloat(el.style.left) || 0;
        const origT = parseFloat(el.style.top) || 0;
        const onMove = (ev) => {
          const maxL = Math.max(0, (desk ? desk.clientWidth : window.innerWidth) - el.offsetWidth);
          const maxT = Math.max(0, (desk ? desk.clientHeight : window.innerHeight - 60) - el.offsetHeight);
          const nl = Math.max(0, Math.min(maxL, origL + (ev.clientX - startX)));
          const nt = Math.max(0, Math.min(maxT, origT + (ev.clientY - startY)));
          el.style.left = nl + 'px';
          el.style.top = nt + 'px';
        };
        const onUp = () => {
          delete el.dataset.dragging;
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          savePos();
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    // Resize handle
    if (resizer) {
      resizer.addEventListener('mousedown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        el.dataset.dragging = '1';
        const startX = e.clientX;
        const startY = e.clientY;
        const origW = el.offsetWidth;
        const origH = el.offsetHeight;
        const onMove = (ev) => {
          const nw = Math.max(200, Math.min(600, origW + (ev.clientX - startX)));
          const nh = Math.max(160, Math.min(620, origH + (ev.clientY - startY)));
          el.style.width = nw + 'px';
          el.style.height = nh + 'px';
        };
        const onUp = () => {
          delete el.dataset.dragging;
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          savePos();
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      });
    }

    // Header buttons
    el.querySelectorAll('.isr-sticky-btn').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const act = btn.dataset.act;
        if (act === 'open') {
          window.openNotesWindow(note.id);
        } else if (act === 'unpin') {
          const res = await notesApi('note_action', { note_id: note.id, op: 'sticky_off' });
          if (res && res.ok) {
            el.remove();
            notifyNotesWindowReload();
            if (typeof showToast === 'function') showToast(nT('Post-it unpinned (kept in Notes)', 'Post-it retiré du Bureau (conservé dans Notes)', 'Nota desanclada'), 'ok');
          }
        } else if (act === 'color') {
          const palette = ['yellow', 'green', 'blue', 'pink', 'purple', 'orange', 'teal'];
          const curIdx = palette.indexOf(el.dataset.color || 'yellow');
          const nextColor = palette[(curIdx + 1) % palette.length];
          el.dataset.color = nextColor;
          note.color = nextColor;
          await notesApi('save', {
            payload: {
              id: note.id, notebook_id: note.notebook_id, title: note.title, kind: note.kind,
              content_md: note.content_md, checklist: note.checklist, color: nextColor,
              tags: note.tags, pinned: note.pinned, desktop_sticky: true, remind_at: note.remind_at,
            },
          });
          notifyNotesWindowReload();
        }
      });
    });

    // Live checklist toggling on sticky
    el.querySelectorAll('.isr-sticky-chk').forEach(chk => {
      chk.addEventListener('change', async () => {
        const idx = parseInt(chk.dataset.idx, 10);
        const res = await notesApi('check_toggle', { note_id: note.id, idx });
        if (res && res.ok) {
          note.checklist = res.checklist;
          chk.closest('.isr-sticky-chk-row')?.classList.toggle('done', chk.checked);
          notifyNotesWindowReload();
        }
      });
    });

    // Add checklist item inline on sticky
    const addInp = el.querySelector('.isr-sticky-chk-new');
    if (addInp) {
      addInp.addEventListener('keydown', async (e) => {
        if (e.key !== 'Enter') return;
        const txt = addInp.value.trim();
        if (!txt) return;
        addInp.value = '';
        const list = Array.isArray(note.checklist) ? [...note.checklist] : [];
        list.push({ text: txt, done: false });
        const res = await notesApi('save', {
          payload: {
            id: note.id, notebook_id: note.notebook_id, title: note.title, kind: 'checklist',
            content_md: note.content_md, checklist: list, color: note.color,
            tags: note.tags, pinned: note.pinned, desktop_sticky: true, remind_at: note.remind_at,
          },
        });
        if (res && res.ok && res.note) {
          note.checklist = res.note.checklist;
          window.refreshDesktopStickies();
          notifyNotesWindowReload();
        }
      });
    }

    // Inline textarea autosave on sticky
    const ta = el.querySelector('.isr-sticky-textarea');
    if (ta) {
      let timer = null;
      const pushSave = async () => {
        const val = ta.value;
        if (val === note.content_md) return;
        note.content_md = val;
        ta.dir = hasRtlChars(val) ? 'rtl' : 'ltr';
        await notesApi('save', {
          payload: {
            id: note.id, notebook_id: note.notebook_id, title: note.title, kind: 'note',
            content_md: val, checklist: note.checklist, color: note.color,
            tags: note.tags, pinned: note.pinned, desktop_sticky: true, remind_at: note.remind_at,
          },
        }).catch(() => {});
        notifyNotesWindowReload();
      };
      ta.addEventListener('input', () => {
        ta.dir = hasRtlChars(ta.value) ? 'rtl' : 'ltr';
        clearTimeout(timer);
        timer = setTimeout(pushSave, 900);
      });
      ta.addEventListener('blur', () => {
        clearTimeout(timer);
        pushSave();
      });
    }
  }

  window.refreshDesktopStickies = async function () {
    if (!getDesktopArea()) return;
    if (typeof window.isAppAllowedForUser === 'function' && !window.isAppAllowedForUser('notes')) {
      document.querySelectorAll('.isr-sticky-note').forEach(el => el.remove());
      return;
    }
    try {
      const res = await notesApi('stickies');
      if (res && res.ok) renderDesktopStickies(res.stickies || []);
    } catch (_) {}
  };

  /* ═══════════════════════════════════════════════════════════════════════════
     2. BACKGROUND STARTUP (POST-ITS + REMINDER POLLING)
     ═══════════════════════════════════════════════════════════════════════════ */
  function initNotesBackground() {
    if (window.__isrNotesBgInit) return;
    window.__isrNotesBgInit = true;
    if (!getDesktopArea()) return;

    setTimeout(() => { window.refreshDesktopStickies(); }, 1100);

    let lastRemCheck = 0;
    const pollReminders = async () => {
      if (document.visibilityState === 'hidden') return;
      if (typeof window.isAppAllowedForUser === 'function' && !window.isAppAllowedForUser('notes')) return;
      lastRemCheck = Date.now();
      try {
        const res = await notesApi('reminders');
        if (!res || !res.ok || !Array.isArray(res.reminders) || !res.reminders.length) return;
        const dnd = typeof window.isIsrDndEnabled === 'function' && window.isIsrDndEnabled();
        res.reminders.forEach(rem => {
          if (typeof window.pushIsrNotification === 'function') {
            window.pushIsrNotification({
              app: 'notes',
              icon: '🗒️',
              title: nT('Note Reminder: ', 'Rappel Note : ', 'Recordatorio: ') + (rem.title || 'Note'),
              body: rem.preview || nT('Scheduled reminder reached.', 'Rappel programmé arrivé à échéance.', 'Recordatorio programado.'),
              level: 'warn',
              duration: 8000,
              onClick: () => window.openNotesWindow(rem.id),
            });
          } else if (typeof showToast === 'function') {
            showToast(`🗒️ ${rem.title || 'Note'}`, 'ok');
          }
        });
        if (!dnd && window.IsrMailExtras && typeof window.IsrMailExtras.playMailChime === 'function') {
          window.IsrMailExtras.playMailChime();
        }
      } catch (_) {}
    };

    setTimeout(pollReminders, 9000);
    setInterval(pollReminders, 60000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (Date.now() - lastRemCheck) >= 30000) {
        pollReminders();
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initNotesBackground);
  } else {
    initNotesBackground();
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     3. FULL DESKTOP NOTES APPLICATION WINDOW
     ═══════════════════════════════════════════════════════════════════════════ */
  window.openNotesWindow = function (focusNoteId = 0) {
    if (typeof window.isAppAllowedForUser === 'function' && !window.isAppAllowedForUser('notes')) {
      if (typeof showToast === 'function') {
        showToast(nT('Notes app is disabled by administrator.', 'L’application Notes est désactivée.', 'Notes está desactivada.'), 'err');
      }
      return;
    }

    const meta = createOSWindow({
      title: nT('IsrBox Notes', 'IsrBox Notes', 'IsrBox Notas'),
      icon: '🗒️',
      width: 1060,
      height: 680,
      type: 'notes',
      singletonKey: 'app_notes',
    });

    if (meta._notesCtrl && meta.bodyEl.hasChildNodes()) {
      meta._notesCtrl.reload(focusNoteId);
      return meta;
    }

    const body = meta.bodyEl;
    body.style.padding = '0';
    body.style.overflow = 'hidden';

    const state = {
      notebooks: [],
      notes: [],
      users: [],
      filter: 'all',     // all | stickies | shared | reminders | archived | trash | nb:<id> | tag:<tag>
      search: '',
      viewMode: 'grid',  // grid | list
      editingNote: null, // note object currently open in editor
      editorPreview: false,
      editorDir: 'auto', // auto | ltr | rtl
      shareModalNoteId: 0,
    };

    body.innerHTML = `
      <div class="notes-shell">
        <aside class="notes-sidebar">
          <div class="notes-side-head">
            <button type="button" class="notes-btn-primary" id="notes-new-btn">＋ ${esc(nT('New note', 'Nouvelle note', 'Nueva nota'))}</button>
            <button type="button" class="notes-btn-ghost" id="notes-new-chk-btn" title="${esc(nT('New checklist', 'Nouvelle checklist', 'Nueva lista'))}">☑️</button>
          </div>
          <nav class="notes-nav" id="notes-nav"></nav>
          <div class="notes-side-sec">
            <div class="notes-side-sec-hdr">
              <span>${esc(nT('Notebooks', 'Carnets', 'Cuadernos'))}</span>
              <button type="button" class="notes-mini-btn" id="notes-add-nb-btn" title="${esc(nT('New notebook', 'Nouveau carnet', 'Nuevo cuaderno'))}">＋</button>
            </div>
            <div class="notes-nb-list" id="notes-nb-list"></div>
          </div>
          <div class="notes-side-sec">
            <div class="notes-side-sec-hdr"><span>${esc(nT('Tags', 'Étiquettes', 'Etiquetas'))}</span></div>
            <div class="notes-tag-cloud" id="notes-tag-cloud"></div>
          </div>
        </aside>

        <section class="notes-main">
          <header class="notes-topbar">
            <div class="notes-search-wrap">
              <span>🔍</span>
              <input type="search" id="notes-search" placeholder="${esc(nT('Search notes, checklists, #tags…', 'Rechercher une note, checklist, #étiquette…', 'Buscar notas…'))}">
            </div>
            <div class="notes-topbar-actions">
              <button type="button" class="notes-btn-ghost" id="notes-view-btn" title="${esc(nT('Toggle grid/list', 'Vue grille / liste', 'Cambiar vista'))}">⊞</button>
              <button type="button" class="notes-btn-ghost" id="notes-refresh-btn" title="${esc(nT('Refresh', 'Actualiser', 'Actualizar'))}">🔄</button>
            </div>
          </header>

          <div class="notes-subbar" id="notes-subbar"></div>
          <div class="notes-stage" id="notes-stage"></div>
        </section>

        <div class="notes-modal-backdrop" id="notes-editor-backdrop" style="display:none;"></div>
        <div class="notes-modal-backdrop" id="notes-aux-backdrop" style="display:none;"></div>
      </div>
    `;

    const navEl = body.querySelector('#notes-nav');
    const nbListEl = body.querySelector('#notes-nb-list');
    const tagCloudEl = body.querySelector('#notes-tag-cloud');
    const subbarEl = body.querySelector('#notes-subbar');
    const stageEl = body.querySelector('#notes-stage');
    const searchEl = body.querySelector('#notes-search');
    const viewBtn = body.querySelector('#notes-view-btn');
    const editorBackdrop = body.querySelector('#notes-editor-backdrop');
    const auxBackdrop = body.querySelector('#notes-aux-backdrop');

    function getFilteredNotes() {
      const q = state.search.trim().toLowerCase();
      return state.notes.filter(n => {
        if (state.filter === 'trash') {
          if (!n.trashed) return false;
        } else if (state.filter === 'archived') {
          if (n.trashed || !n.archived) return false;
        } else if (state.filter === 'stickies') {
          if (n.trashed || n.archived || !n.desktop_sticky) return false;
        } else if (state.filter === 'shared') {
          const isSharedWithMe = n.access !== 'owner';
          const isSharedByMe = n.access === 'owner' && Array.isArray(n.shares) && n.shares.length > 0;
          if (n.trashed || (!isSharedWithMe && !isSharedByMe)) return false;
        } else if (state.filter === 'reminders') {
          if (n.trashed || !n.remind_at) return false;
        } else if (state.filter.startsWith('nb:')) {
          const nid = parseInt(state.filter.slice(3), 10);
          if (n.trashed || n.archived || n.notebook_id !== nid) return false;
        } else if (state.filter.startsWith('tag:')) {
          const tg = state.filter.slice(4).toLowerCase();
          if (n.trashed || !(n.tags || []).some(t => String(t).toLowerCase() === tg)) return false;
        } else {
          // 'all' = active own + shared notes (not archived, not trashed)
          if (n.trashed || n.archived) return false;
        }

        if (!q) return true;
        const hay = [
          n.title, n.content_md, n.owner,
          ...(n.tags || []),
          ...((n.checklist || []).map(c => c.text || '')),
        ].join(' ').toLowerCase();
        return hay.includes(q);
      });
    }

    function renderSidebar() {
      const activeNotes = state.notes.filter(n => !n.trashed && !n.archived);
      const cntAll = activeNotes.length;
      const cntStickies = activeNotes.filter(n => n.desktop_sticky).length;
      const cntShared = state.notes.filter(n => !n.trashed && (n.access !== 'owner' || (n.shares && n.shares.length > 0))).length;
      const cntRem = state.notes.filter(n => !n.trashed && !!n.remind_at).length;
      const cntArch = state.notes.filter(n => !n.trashed && n.archived).length;
      const cntTrash = state.notes.filter(n => n.trashed).length;

      const items = [
        { id: 'all',       ico: '🗒️', lbl: nT('All notes', 'Toutes les notes', 'Todas'), cnt: cntAll },
        { id: 'stickies',  ico: '📌', lbl: nT('Desktop Post-its', 'Post-it Bureau', 'Post-its'), cnt: cntStickies },
        { id: 'shared',    ico: '👥', lbl: nT('Shared', 'Partagées', 'Compartidas'), cnt: cntShared },
        { id: 'reminders', ico: '⏰', lbl: nT('Reminders', 'Rappels', 'Recordatorios'), cnt: cntRem },
        { id: 'archived',  ico: '📦', lbl: nT('Archive', 'Archives', 'Archivo'), cnt: cntArch },
        { id: 'trash',     ico: '🗑️', lbl: nT('Trash', 'Corbeille', 'Papelera'), cnt: cntTrash },
      ];

      navEl.innerHTML = items.map(it => `
        <button type="button" class="notes-nav-item ${state.filter === it.id ? 'active' : ''}" data-filter="${it.id}">
          <span class="notes-nav-ico">${it.ico}</span>
          <span class="notes-nav-lbl">${esc(it.lbl)}</span>
          ${it.cnt > 0 ? `<span class="notes-nav-cnt">${it.cnt}</span>` : ''}
        </button>
      `).join('');

      navEl.querySelectorAll('.notes-nav-item').forEach(btn => {
        btn.addEventListener('click', () => {
          state.filter = btn.dataset.filter;
          renderAll();
        });
      });

      // Notebooks
      if (!state.notebooks.length) {
        nbListEl.innerHTML = `<div class="notes-side-empty">${esc(nT('No notebooks yet', 'Aucun carnet', 'Sin cuadernos'))}</div>`;
      } else {
        nbListEl.innerHTML = state.notebooks.map(nb => {
          const cnt = activeNotes.filter(n => n.notebook_id === nb.id).length;
          const fid = 'nb:' + nb.id;
          return `
            <div class="notes-nb-row ${state.filter === fid ? 'active' : ''}" data-filter="${fid}">
              <span class="notes-nb-dot" style="background:${esc(nb.color)};"></span>
              <span class="notes-nb-ico">${esc(nb.icon || '📒')}</span>
              <span class="notes-nb-name">${esc(nb.name)}</span>
              ${cnt > 0 ? `<span class="notes-nav-cnt">${cnt}</span>` : ''}
              <button type="button" class="notes-nb-del" data-nb-del="${nb.id}" title="${esc(nT('Delete notebook', 'Supprimer le carnet', 'Eliminar'))}">✕</button>
            </div>
          `;
        }).join('');

        nbListEl.querySelectorAll('.notes-nb-row').forEach(row => {
          row.addEventListener('click', (e) => {
            if (e.target.closest('.notes-nb-del')) return;
            state.filter = row.dataset.filter;
            renderAll();
          });
        });
        nbListEl.querySelectorAll('.notes-nb-del').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const nid = parseInt(btn.dataset.nbDel, 10);
            if (!confirm(nT('Delete this notebook? Notes inside will be kept.', 'Supprimer ce carnet ? Les notes seront conservées.', '¿Eliminar cuaderno?'))) return;
            const r = await notesApi('nb_del', { id: nid });
            if (r && r.ok) {
              if (state.filter === 'nb:' + nid) state.filter = 'all';
              await loadWorkspace();
            }
          });
        });
      }

      // Tags cloud
      const tagCounts = new Map();
      state.notes.filter(n => !n.trashed).forEach(n => {
        (n.tags || []).forEach(t => {
          tagCounts.set(t, (tagCounts.get(t) || 0) + 1);
        });
      });
      if (!tagCounts.size) {
        tagCloudEl.innerHTML = `<div class="notes-side-empty">${esc(nT('No tags yet', 'Aucune étiquette', 'Sin etiquetas'))}</div>`;
      } else {
        tagCloudEl.innerHTML = [...tagCounts.entries()]
          .sort((a, b) => b[1] - a[1])
          .map(([t, c]) => {
            const fid = 'tag:' + t;
            return `<button type="button" class="notes-tag-pill ${state.filter === fid ? 'active' : ''}" data-filter="${esc(fid)}">#${esc(t)} <span>${c}</span></button>`;
          }).join('');
        tagCloudEl.querySelectorAll('.notes-tag-pill').forEach(btn => {
          btn.addEventListener('click', () => {
            state.filter = state.filter === btn.dataset.filter ? 'all' : btn.dataset.filter;
            renderAll();
          });
        });
      }
    }

    function renderSubbar(list) {
      let title = nT('All notes', 'Toutes les notes', 'Todas las notas');
      if (state.filter === 'stickies') title = '📌 ' + nT('Desktop Post-its', 'Post-it sur le Bureau', 'Post-its en escritorio');
      else if (state.filter === 'shared') title = '👥 ' + nT('Shared notes', 'Notes partagées', 'Notas compartidas');
      else if (state.filter === 'reminders') title = '⏰ ' + nT('Reminders', 'Rappels', 'Recordatorios');
      else if (state.filter === 'archived') title = '📦 ' + nT('Archive', 'Archives', 'Archivo');
      else if (state.filter === 'trash') title = '🗑️ ' + nT('Trash', 'Corbeille', 'Papelera');
      else if (state.filter.startsWith('nb:')) {
        const nb = state.notebooks.find(x => x.id === parseInt(state.filter.slice(3), 10));
        title = nb ? `${nb.icon} ${nb.name}` : nT('Notebook', 'Carnet', 'Cuaderno');
      } else if (state.filter.startsWith('tag:')) {
        title = '#' + state.filter.slice(4);
      }

      subbarEl.innerHTML = `
        <div class="notes-subbar-title">${esc(title)} <span class="notes-subbar-count">(${list.length})</span></div>
        <div class="notes-subbar-right">
          ${state.filter === 'trash' && list.length ? `<button type="button" class="notes-btn-danger" id="notes-empty-trash">🗑️ ${esc(nT('Empty trash', 'Vider la corbeille', 'Vaciar papelera'))}</button>` : ''}
        </div>
      `;
      const emptyBtn = subbarEl.querySelector('#notes-empty-trash');
      if (emptyBtn) {
        emptyBtn.addEventListener('click', async () => {
          if (!confirm(nT('Permanently delete all trashed notes?', 'Supprimer définitivement toutes les notes de la corbeille ?', '¿Vaciar papelera?'))) return;
          const r = await notesApi('note_action', { note_id: 0, op: 'empty_trash' });
          if (r && r.ok) {
            if (typeof showToast === 'function') showToast(nT('Trash emptied', 'Corbeille vidée', 'Papelera vaciada'), 'ok');
            await loadWorkspace();
          }
        });
      }
    }

    function buildCardHtml(n) {
      const nb = state.notebooks.find(x => x.id === n.notebook_id);
      const isOwner = n.access === 'owner';
      const canEdit = isOwner || n.access === 'edit';
      const rtl = hasRtlChars((n.title || '') + ' ' + (n.content_md || ''));

      let previewHtml = '';
      if (n.kind === 'checklist') {
        const items = Array.isArray(n.checklist) ? n.checklist : [];
        const shown = items.slice(0, 6);
        const doneCount = items.filter(x => x.done).length;
        previewHtml = `
          <div class="notes-card-chk-list" dir="${rtl ? 'rtl' : 'ltr'}">
            ${shown.map((it, idx) => `
              <label class="notes-card-chk ${it.done ? 'done' : ''}" data-stop="1">
                <input type="checkbox" class="notes-card-chk-box" data-note-id="${n.id}" data-idx="${idx}" ${it.done ? 'checked' : ''} ${canEdit && !n.trashed ? '' : 'disabled'}>
                <span>${esc(it.text || '')}</span>
              </label>
            `).join('')}
            ${items.length > 6 ? `<div class="notes-card-more">+${items.length - 6} ${esc(nT('more…', 'autres…', 'más…'))}</div>` : ''}
            ${items.length ? `<div class="notes-card-progress">${doneCount}/${items.length} ✓</div>` : `<div class="notes-card-empty-txt">${esc(nT('Empty checklist', 'Checklist vide', 'Lista vacía'))}</div>`}
          </div>
        `;
      } else {
        const snippet = String(n.content_md || '').trim().slice(0, 260);
        previewHtml = snippet
          ? `<div class="notes-card-text" dir="${rtl ? 'rtl' : 'auto'}">${esc(snippet)}${String(n.content_md || '').length > 260 ? '…' : ''}</div>`
          : `<div class="notes-card-empty-txt">${esc(nT('Empty note', 'Note vide', 'Nota vacía'))}</div>`;
      }

      const imgs = (n.attachments || []).filter(a => a.is_image).slice(0, 3);
      const thumbsHtml = imgs.length ? `
        <div class="notes-card-thumbs">
          ${imgs.map(a => `<img src="${noteAttUrl(n.id, a.id)}" alt="${esc(a.name)}" loading="lazy">`).join('')}
        </div>
      ` : '';

      const badges = [];
      if (nb) badges.push(`<span class="notes-badge" style="border-color:${esc(nb.color)}55;">${esc(nb.icon)} ${esc(nb.name)}</span>`);
      if (n.desktop_sticky) badges.push(`<span class="notes-badge notes-badge-sticky">📌 ${esc(nT('Desktop', 'Bureau', 'Escritorio'))}</span>`);
      if (!isOwner) {
        badges.push(`<span class="notes-badge notes-badge-shared">👥 ${esc(n.owner)} · ${n.access === 'edit' ? nT('Edit', 'Édition', 'Editar') : nT('Read', 'Lecture', 'Lectura')}</span>`);
      } else if (n.shares && n.shares.length > 0) {
        badges.push(`<span class="notes-badge notes-badge-shared">👥 ${n.shares.length}</span>`);
      }
      if (n.remind_at) {
        badges.push(`<span class="notes-badge ${n.remind_fired ? 'notes-badge-fired' : 'notes-badge-rem'}">⏰ ${esc(fmtNoteDate(n.remind_at))}</span>`);
      }
      if ((n.attachments || []).length > imgs.length) {
        badges.push(`<span class="notes-badge">📎 ${(n.attachments || []).length}</span>`);
      }

      const tagsHtml = (n.tags || []).length
        ? `<div class="notes-card-tags">${n.tags.map(t => `<span class="notes-card-tag">#${esc(t)}</span>`).join('')}</div>`
        : '';

      let actionsHtml = '';
      if (n.trashed) {
        actionsHtml = `
          <button type="button" data-act="restore" title="${esc(nT('Restore', 'Restaurer', 'Restaurar'))}">♻️</button>
          <button type="button" data-act="delete_forever" title="${esc(nT('Delete permanently', 'Supprimer définitivement', 'Eliminar'))}">💥</button>
        `;
      } else if (isOwner) {
        actionsHtml = `
          <button type="button" data-act="${n.pinned ? 'unpin' : 'pin'}" class="${n.pinned ? 'on' : ''}" title="${esc(n.pinned ? nT('Unpin', 'Désépingler', 'Desfijar') : nT('Pin to top', 'Épingler en haut', 'Fijar'))}">⭐</button>
          <button type="button" data-act="${n.desktop_sticky ? 'sticky_off' : 'sticky_on'}" class="${n.desktop_sticky ? 'on' : ''}" title="${esc(n.desktop_sticky ? nT('Remove Post-it from Desktop', 'Retirer le Post-it du Bureau', 'Quitar Post-it') : nT('Pin as Desktop Post-it', 'Épingler en Post-it sur le Bureau', 'Post-it en escritorio'))}">📌</button>
          <button type="button" data-act="share" title="${esc(nT('Share with users', 'Partager avec des utilisateurs', 'Compartir'))}">👥</button>
          <button type="button" data-act="duplicate" title="${esc(nT('Duplicate', 'Dupliquer', 'Duplicar'))}">📋</button>
          <button type="button" data-act="${n.archived ? 'unarchive' : 'archive'}" title="${esc(n.archived ? nT('Unarchive', 'Désarchiver', 'Desarchivar') : nT('Archive', 'Archiver', 'Archivar'))}">📦</button>
          <button type="button" data-act="trash" title="${esc(nT('Move to trash', 'Mettre à la corbeille', 'Papelera'))}">🗑️</button>
        `;
      } else {
        actionsHtml = `
          <button type="button" data-act="leave_share" title="${esc(nT('Remove shared note from my view', 'Retirer cette note partagée', 'Salir'))}">🚪</button>
        `;
      }

      return `
        <article class="notes-card" data-note-id="${n.id}" data-color="${esc(n.color || 'default')}">
          ${thumbsHtml}
          <div class="notes-card-head">
            <div class="notes-card-title" dir="${hasRtlChars(n.title || '') ? 'rtl' : 'auto'}">${esc(n.title || nT('Untitled note', 'Note sans titre', 'Sin título'))}</div>
            ${n.pinned && !n.trashed ? '<span class="notes-pin-star" title="Épinglée">⭐</span>' : ''}
          </div>
          ${previewHtml}
          ${tagsHtml}
          ${badges.length ? `<div class="notes-card-badges">${badges.join('')}</div>` : ''}
          <div class="notes-card-foot">
            <span class="notes-card-date">${esc(fmtNoteDate(n.updated_at, n.updated_ts))}</span>
            <div class="notes-card-acts" data-stop="1">${actionsHtml}</div>
          </div>
        </article>
      `;
    }

    function renderStage() {
      const list = getFilteredNotes();
      renderSubbar(list);
      viewBtn.textContent = state.viewMode === 'grid' ? '☰' : '⊞';

      if (!list.length) {
        stageEl.innerHTML = `
          <div class="notes-empty">
            <div class="notes-empty-ico">🗒️</div>
            <div class="notes-empty-title">${esc(nT('No notes here', 'Aucune note ici', 'No hay notas aquí'))}</div>
            <div class="notes-empty-sub">${esc(nT('Create a note, a checklist, or pin a Post-it right onto your Desktop.', 'Créez une note, une checklist ou épinglez un Post-it directement sur votre Bureau.', 'Crea una nota o un Post-it.'))}</div>
            ${state.filter !== 'trash' && state.filter !== 'archived' ? `
              <div class="notes-empty-btns">
                <button type="button" class="notes-btn-primary" id="notes-empty-new">＋ ${esc(nT('New note', 'Nouvelle note', 'Nueva nota'))}</button>
                <button type="button" class="notes-btn-ghost" id="notes-empty-chk">☑️ ${esc(nT('New checklist', 'Nouvelle checklist', 'Nueva lista'))}</button>
              </div>
            ` : ''}
          </div>
        `;
        stageEl.querySelector('#notes-empty-new')?.addEventListener('click', () => openNoteEditor(null, 'note'));
        stageEl.querySelector('#notes-empty-chk')?.addEventListener('click', () => openNoteEditor(null, 'checklist'));
        return;
      }

      const modeCls = state.viewMode === 'list' ? 'notes-list' : 'notes-grid';
      const splitPinned = state.filter === 'all' && list.some(n => n.pinned) && list.some(n => !n.pinned);

      if (splitPinned) {
        const pinned = list.filter(n => n.pinned);
        const others = list.filter(n => !n.pinned);
        stageEl.innerHTML = `
          <div class="notes-group-lbl">⭐ ${esc(nT('Pinned', 'Épinglées', 'Fijadas'))}</div>
          <div class="${modeCls}">${pinned.map(buildCardHtml).join('')}</div>
          <div class="notes-group-lbl">${esc(nT('Others', 'Autres notes', 'Otras notas'))}</div>
          <div class="${modeCls}">${others.map(buildCardHtml).join('')}</div>
        `;
      } else {
        stageEl.innerHTML = `<div class="${modeCls}">${list.map(buildCardHtml).join('')}</div>`;
      }

      // Wire card clicks
      stageEl.querySelectorAll('.notes-card').forEach(card => {
        const nid = parseInt(card.dataset.noteId, 10);
        card.addEventListener('click', (e) => {
          if (e.target.closest('[data-stop="1"]')) return;
          const note = state.notes.find(x => x.id === nid);
          if (note) openNoteEditor(note);
        });
      });

      // Live card checklist toggles
      stageEl.querySelectorAll('.notes-card-chk-box').forEach(chk => {
        chk.addEventListener('change', async (e) => {
          e.stopPropagation();
          const nid = parseInt(chk.dataset.noteId, 10);
          const idx = parseInt(chk.dataset.idx, 10);
          const res = await notesApi('check_toggle', { note_id: nid, idx });
          if (res && res.ok) {
            const note = state.notes.find(x => x.id === nid);
            if (note) note.checklist = res.checklist;
            renderStage();
            if (note && note.desktop_sticky) window.refreshDesktopStickies();
          }
        });
      });

      // Quick hover actions
      stageEl.querySelectorAll('.notes-card-acts button').forEach(btn => {
        btn.addEventListener('click', async (e) => {
          e.stopPropagation();
          const card = btn.closest('.notes-card');
          const nid = parseInt(card.dataset.noteId, 10);
          const op = btn.dataset.act;
          if (op === 'share') {
            openShareModal(nid);
            return;
          }
          if (op === 'delete_forever' && !confirm(nT('Delete this note forever?', 'Supprimer définitivement cette note ?', '¿Eliminar para siempre?'))) return;
          const r = await notesApi('note_action', { note_id: nid, op });
          if (r && r.ok) {
            if (op === 'sticky_on' && typeof showToast === 'function') showToast(nT('Pinned as Post-it on Desktop!', 'Post-it épinglé sur votre Bureau !', 'Post-it anclado'), 'ok');
            if (op === 'sticky_off' && typeof showToast === 'function') showToast(nT('Removed from Desktop', 'Retiré du Bureau', 'Desanclado'), 'ok');
            await loadWorkspace();
            window.refreshDesktopStickies();
          } else if (typeof showToast === 'function') {
            showToast((r && r.error) || 'Erreur', 'err');
          }
        });
      });
    }

    function renderAll() {
      renderSidebar();
      renderStage();
    }

    /* ── Note Editor Modal ─────────────────────────────────────────────────── */
    function openNoteEditor(existingNote, defaultKind = 'note') {
      const nbPref = state.filter.startsWith('nb:') ? parseInt(state.filter.slice(3), 10) : 0;
      const draft = existingNote ? JSON.parse(JSON.stringify(existingNote)) : {
        id: 0,
        owner: '',
        access: 'owner',
        notebook_id: nbPref,
        title: '',
        kind: defaultKind,
        content_md: '',
        checklist: defaultKind === 'checklist' ? [{ id: 'c1', text: '', done: false }] : [],
        color: 'default',
        tags: state.filter.startsWith('tag:') ? [state.filter.slice(4)] : [],
        pinned: false,
        desktop_sticky: state.filter === 'stickies',
        archived: false,
        trashed: false,
        remind_at: '',
        attachments: [],
        shares: [],
      };

      state.editingNote = draft;
      state.editorPreview = false;
      state.editorDir = hasRtlChars((draft.title || '') + ' ' + (draft.content_md || '')) ? 'rtl' : 'ltr';
      renderEditorModal();
    }

    function closeEditorModal() {
      state.editingNote = null;
      editorBackdrop.style.display = 'none';
      editorBackdrop.innerHTML = '';
    }

    function renderEditorModal() {
      const d = state.editingNote;
      if (!d) return;
      const isOwner = d.access === 'owner';
      const canEdit = (isOwner || d.access === 'edit') && !d.trashed;
      const remInputVal = d.remind_at ? String(d.remind_at).replace(' ', 'T').slice(0, 16) : '';

      editorBackdrop.style.display = 'flex';
      editorBackdrop.innerHTML = `
        <div class="notes-editor-modal" data-color="${esc(d.color || 'default')}">
          <div class="notes-ed-top">
            <input type="text" class="notes-ed-title" id="ned-title" dir="${state.editorDir}" value="${esc(d.title)}" placeholder="${esc(nT('Note title…', 'Titre de la note…', 'Título…'))}" ${canEdit ? '' : 'readonly'}>
            <div class="notes-ed-top-btns">
              ${canEdit ? `<button type="button" class="notes-btn-ghost ${d.kind === 'checklist' ? 'active' : ''}" id="ned-toggle-kind" title="${esc(nT('Switch Note / Checklist', 'Basculer Note / Checklist', 'Cambiar tipo'))}">${d.kind === 'checklist' ? '📝 Note' : '☑️ Checklist'}</button>` : ''}
              ${d.kind === 'note' ? `<button type="button" class="notes-btn-ghost ${state.editorPreview ? 'active' : ''}" id="ned-preview-btn" title="${esc(nT('Markdown preview', 'Aperçu Markdown', 'Vista previa'))}">${state.editorPreview ? '✏️' : '👁️'}</button>` : ''}
              <button type="button" class="notes-btn-ghost" id="ned-dir-btn" title="${esc(nT('Switch text direction LTR/RTL', 'Direction du texte LTR / RTL (Hébreu)', 'Dirección LTR/RTL'))}">${state.editorDir === 'rtl' ? 'RTL ⬅️' : 'LTR ➡️'}</button>
              <button type="button" class="notes-btn-ghost" id="ned-close">✕</button>
            </div>
          </div>

          ${!canEdit ? `<div class="notes-ed-readonly">🔒 ${esc(d.trashed ? nT('Note in Trash (restore to edit)', 'Note dans la corbeille (restaurez-la pour modifier)', 'En papelera') : nT('Shared in read-only mode by ', 'Partagée en lecture seule par ', 'Solo lectura por ') + d.owner)}</div>` : ''}

          <div class="notes-ed-body">
            ${d.kind === 'checklist' ? `
              <div class="notes-ed-checklist" id="ned-checklist" dir="${state.editorDir}">
                ${(d.checklist || []).map((it, idx) => `
                  <div class="notes-ed-chk-row ${it.done ? 'done' : ''}" data-idx="${idx}">
                    <input type="checkbox" class="ned-chk-box" ${it.done ? 'checked' : ''} ${canEdit ? '' : 'disabled'}>
                    <input type="text" class="ned-chk-txt" value="${esc(it.text || '')}" placeholder="${esc(nT('Task item…', 'Élément de liste…', 'Elemento…'))}" ${canEdit ? '' : 'readonly'}>
                    ${canEdit ? `<button type="button" class="ned-chk-del" title="${esc(nT('Remove', 'Retirer', 'Quitar'))}">✕</button>` : ''}
                  </div>
                `).join('')}
                ${canEdit ? `<button type="button" class="notes-btn-ghost notes-add-chk-row" id="ned-add-chk">＋ ${esc(nT('Add item', 'Ajouter un élément', 'Añadir elemento'))}</button>` : ''}
              </div>
            ` : (state.editorPreview ? `
              <div class="notes-ed-md-preview" dir="${state.editorDir}">${renderSimpleMarkdown(d.content_md || '')}</div>
            ` : `
              <textarea class="notes-ed-textarea" id="ned-content" dir="${state.editorDir}" placeholder="${esc(nT('Write in plain text or Markdown… (Ctrl+V to paste an image)', 'Écrivez en texte libre ou Markdown… (Ctrl+V pour coller une capture d’écran)', 'Escribe tu nota…'))}" ${canEdit ? '' : 'readonly'}>${esc(d.content_md || '')}</textarea>
            `)}

            ${(d.attachments || []).length ? `
              <div class="notes-ed-atts">
                ${d.attachments.map(a => `
                  <div class="notes-att-chip">
                    ${a.is_image
                      ? `<a href="${noteAttUrl(d.id, a.id)}" target="_blank" rel="noopener"><img src="${noteAttUrl(d.id, a.id)}" alt="${esc(a.name)}"></a>`
                      : `<a href="${noteAttUrl(d.id, a.id, true)}" class="notes-att-file">📎 ${esc(a.name)} <span>(${fmtBytes(a.size)})</span></a>`}
                    ${canEdit ? `<button type="button" class="notes-att-del" data-att-id="${esc(a.id)}" title="${esc(nT('Delete attachment', 'Supprimer', 'Eliminar'))}">✕</button>` : ''}
                  </div>
                `).join('')}
              </div>
            ` : ''}
          </div>

          <div class="notes-ed-meta">
            <div class="notes-ed-meta-row">
              <div class="notes-swatches" title="${esc(nT('Card color', 'Couleur', 'Color'))}">
                ${NOTE_COLORS.map(c => `<button type="button" class="notes-swatch ${d.color === c.id ? 'active' : ''}" data-color="${c.id}" style="background:${c.dot};" title="${esc(c.label)}" ${canEdit ? '' : 'disabled'}></button>`).join('')}
              </div>
              ${isOwner ? `
                <select id="ned-notebook" class="notes-ed-select" ${canEdit ? '' : 'disabled'}>
                  <option value="0">📂 ${esc(nT('No notebook', 'Sans carnet', 'Sin cuaderno'))}</option>
                  ${state.notebooks.map(nb => `<option value="${nb.id}" ${d.notebook_id === nb.id ? 'selected' : ''}>${esc(nb.icon)} ${esc(nb.name)}</option>`).join('')}
                </select>
              ` : ''}
              <input type="text" id="ned-tags" class="notes-ed-tags-inp" value="${esc((d.tags || []).join(', '))}" placeholder="#tags (séparés par virgule)" ${canEdit ? '' : 'readonly'}>
            </div>

            ${isOwner ? `
              <div class="notes-ed-meta-row">
                <label class="notes-ed-rem-wrap">
                  <span>⏰ ${esc(nT('Reminder', 'Rappel', 'Recordatorio'))}:</span>
                  <input type="datetime-local" id="ned-remind" value="${esc(remInputVal)}" ${canEdit ? '' : 'disabled'}>
                  ${remInputVal && canEdit ? `<button type="button" class="notes-mini-btn" id="ned-clear-rem" title="${esc(nT('Clear reminder', 'Effacer le rappel', 'Borrar'))}">✕</button>` : ''}
                </label>
                <label class="notes-ed-toggle-pill ${d.desktop_sticky ? 'on' : ''}">
                  <input type="checkbox" id="ned-sticky" ${d.desktop_sticky ? 'checked' : ''} ${canEdit ? '' : 'disabled'}>
                  <span>📌 ${esc(nT('Post-it on Desktop', 'Post-it sur le Bureau', 'Post-it en escritorio'))}</span>
                </label>
                <label class="notes-ed-toggle-pill ${d.pinned ? 'on' : ''}">
                  <input type="checkbox" id="ned-pinned" ${d.pinned ? 'checked' : ''} ${canEdit ? '' : 'disabled'}>
                  <span>⭐ ${esc(nT('Pin', 'Épingler', 'Fijar'))}</span>
                </label>
              </div>
            ` : ''}
          </div>

          <div class="notes-ed-foot">
            <div class="notes-ed-tools">
              ${canEdit ? `
                <label class="notes-btn-ghost notes-file-lbl" title="${esc(nT('Attach image or file', 'Joindre une image ou un fichier', 'Adjuntar'))}">
                  📎 ${esc(nT('Attach', 'Joindre', 'Adjuntar'))}
                  <input type="file" id="ned-file-inp" style="display:none;">
                </label>
              ` : ''}
              ${isOwner && d.id > 0 ? `<button type="button" class="notes-btn-ghost" id="ned-share-btn">👥 ${esc(nT('Share', 'Partager', 'Compartir'))}${d.shares && d.shares.length ? ` (${d.shares.length})` : ''}</button>` : ''}
              ${canEdit && typeof window.openAiAssistModal === 'function' ? `<button type="button" class="notes-btn-ghost" id="ned-ai-btn">✨ ${esc(nT('AI Assist', 'IA Locale', 'IA Local'))}</button>` : ''}
              ${d.id > 0 ? `<button type="button" class="notes-btn-ghost" id="ned-export-btn" title="${esc(nT('Export as Markdown (.md) to Explorer', 'Exporter en Markdown (.md) dans Home/Notes', 'Exportar .md'))}">📄 .md</button>` : ''}
            </div>
            <div class="notes-ed-save-wrap">
              <button type="button" class="notes-btn-ghost" id="ned-cancel">${esc(nT('Close', 'Fermer', 'Cerrar'))}</button>
              ${canEdit ? `<button type="button" class="notes-btn-primary" id="ned-save">💾 ${esc(nT('Save', 'Enregistrer', 'Guardar'))}</button>` : ''}
            </div>
          </div>
        </div>
      `;

      const modal = editorBackdrop.querySelector('.notes-editor-modal');

      const syncDraftFromDom = () => {
        d.title = (editorBackdrop.querySelector('#ned-title')?.value || '').trim();
        if (d.kind === 'note' && !state.editorPreview) {
          d.content_md = editorBackdrop.querySelector('#ned-content')?.value || '';
        } else if (d.kind === 'checklist') {
          const rows = [...editorBackdrop.querySelectorAll('.notes-ed-chk-row')];
          d.checklist = rows.map(r => ({
            text: (r.querySelector('.ned-chk-txt')?.value || '').trim(),
            done: !!r.querySelector('.ned-chk-box')?.checked,
          })).filter((x, i, arr) => x.text || arr.length === 1);
        }
        const nbSel = editorBackdrop.querySelector('#ned-notebook');
        if (nbSel) d.notebook_id = parseInt(nbSel.value || '0', 10) || 0;
        const tagsInp = editorBackdrop.querySelector('#ned-tags');
        if (tagsInp) {
          d.tags = tagsInp.value.split(',').map(s => s.trim().replace(/^#/, '')).filter(Boolean);
        }
        const remEl = editorBackdrop.querySelector('#ned-remind');
        if (remEl) d.remind_at = remEl.value ? remEl.value.replace('T', ' ') : '';
        const stEl = editorBackdrop.querySelector('#ned-sticky');
        if (stEl) d.desktop_sticky = !!stEl.checked;
        const pinEl = editorBackdrop.querySelector('#ned-pinned');
        if (pinEl) d.pinned = !!pinEl.checked;
      };

      const saveCurrentDraft = async (closeAfter = true) => {
        syncDraftFromDom();
        if (!d.title && !d.content_md.trim() && !(d.checklist || []).some(c => c.text)) {
          if (typeof showToast === 'function') showToast(nT('Please write a title or content.', 'Ajoutez un titre ou du contenu.', 'Añade contenido.'), 'err');
          return null;
        }
        const res = await notesApi('save', {
          payload: {
            id: d.id,
            notebook_id: d.notebook_id,
            title: d.title,
            kind: d.kind,
            content_md: d.content_md,
            checklist: d.checklist,
            color: d.color,
            tags: d.tags,
            pinned: d.pinned,
            desktop_sticky: d.desktop_sticky,
            remind_at: d.remind_at,
          },
        });
        if (!res || !res.ok || !res.note) {
          if (typeof showToast === 'function') showToast((res && res.error) || 'Erreur', 'err');
          return null;
        }
        Object.assign(d, res.note);
        await loadWorkspace();
        window.refreshDesktopStickies();
        if (closeAfter) {
          closeEditorModal();
          if (typeof showToast === 'function') showToast(nT('Note saved', 'Note enregistrée', 'Nota guardada'), 'ok');
        }
        return res.note;
      };

      // Close handlers
      editorBackdrop.querySelector('#ned-close')?.addEventListener('click', closeEditorModal);
      editorBackdrop.querySelector('#ned-cancel')?.addEventListener('click', closeEditorModal);
      editorBackdrop.addEventListener('click', (e) => {
        if (e.target === editorBackdrop) closeEditorModal();
      });

      // Direction toggle + auto Hebrew detection
      const dirBtn = editorBackdrop.querySelector('#ned-dir-btn');
      dirBtn?.addEventListener('click', () => {
        syncDraftFromDom();
        state.editorDir = state.editorDir === 'rtl' ? 'ltr' : 'rtl';
        renderEditorModal();
      });

      const taEl = editorBackdrop.querySelector('#ned-content');
      if (taEl) {
        taEl.addEventListener('input', () => {
          const isRtl = hasRtlChars(taEl.value);
          if (isRtl && state.editorDir !== 'rtl') {
            state.editorDir = 'rtl';
            taEl.dir = 'rtl';
            if (dirBtn) dirBtn.textContent = 'RTL ⬅️';
          }
        });
        // Paste image from clipboard (Ctrl+V)
        taEl.addEventListener('paste', async (e) => {
          if (!canEdit) return;
          const items = e.clipboardData && e.clipboardData.items;
          if (!items) return;
          for (const it of items) {
            if (it.kind === 'file' && it.type.startsWith('image/')) {
              const file = it.getAsFile();
              if (!file) continue;
              e.preventDefault();
              await handleAttachmentUpload(file);
              break;
            }
          }
        });
      }

      // Toggle Note <-> Checklist
      editorBackdrop.querySelector('#ned-toggle-kind')?.addEventListener('click', () => {
        syncDraftFromDom();
        if (d.kind === 'note') {
          d.kind = 'checklist';
          if (!(d.checklist || []).length && d.content_md.trim()) {
            d.checklist = d.content_md.split('\n').map(l => l.replace(/^\s*[-*•\[\]xX ]+\s*/, '').trim()).filter(Boolean).map(t => ({ text: t, done: false }));
          }
          if (!(d.checklist || []).length) d.checklist = [{ text: '', done: false }];
        } else {
          d.kind = 'note';
          if (!d.content_md.trim() && (d.checklist || []).length) {
            d.content_md = d.checklist.filter(x => x.text).map(x => `- ${x.text}`).join('\n');
          }
        }
        state.editorPreview = false;
        renderEditorModal();
      });

      // Toggle Markdown Preview
      editorBackdrop.querySelector('#ned-preview-btn')?.addEventListener('click', () => {
        syncDraftFromDom();
        state.editorPreview = !state.editorPreview;
        renderEditorModal();
      });

      // Checklist row wiring
      const addChkBtn = editorBackdrop.querySelector('#ned-add-chk');
      addChkBtn?.addEventListener('click', () => {
        syncDraftFromDom();
        d.checklist.push({ text: '', done: false });
        renderEditorModal();
        const inputs = editorBackdrop.querySelectorAll('.ned-chk-txt');
        inputs[inputs.length - 1]?.focus();
      });

      editorBackdrop.querySelectorAll('.notes-ed-chk-row').forEach(row => {
        const box = row.querySelector('.ned-chk-box');
        const txt = row.querySelector('.ned-chk-txt');
        const del = row.querySelector('.ned-chk-del');
        box?.addEventListener('change', () => row.classList.toggle('done', box.checked));
        txt?.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' && canEdit) {
            e.preventDefault();
            syncDraftFromDom();
            const idx = parseInt(row.dataset.idx, 10);
            d.checklist.splice(idx + 1, 0, { text: '', done: false });
            renderEditorModal();
            const inputs = editorBackdrop.querySelectorAll('.ned-chk-txt');
            inputs[idx + 1]?.focus();
          }
        });
        del?.addEventListener('click', () => {
          syncDraftFromDom();
          const idx = parseInt(row.dataset.idx, 10);
          d.checklist.splice(idx, 1);
          if (!d.checklist.length) d.checklist.push({ text: '', done: false });
          renderEditorModal();
        });
      });

      // Color swatches
      editorBackdrop.querySelectorAll('.notes-swatch').forEach(sw => {
        sw.addEventListener('click', () => {
          d.color = sw.dataset.color;
          modal.dataset.color = d.color;
          editorBackdrop.querySelectorAll('.notes-swatch').forEach(x => x.classList.toggle('active', x === sw));
        });
      });

      // Clear reminder
      editorBackdrop.querySelector('#ned-clear-rem')?.addEventListener('click', () => {
        syncDraftFromDom();
        d.remind_at = '';
        renderEditorModal();
      });

      // Sticky & Pin pill visual toggle
      ['#ned-sticky', '#ned-pinned'].forEach(sel => {
        const inp = editorBackdrop.querySelector(sel);
        inp?.addEventListener('change', () => {
          inp.closest('.notes-ed-toggle-pill')?.classList.toggle('on', inp.checked);
        });
      });

      // Attachment upload
      async function handleAttachmentUpload(file) {
        if (!d.id) {
          if (!d.title && !d.content_md.trim()) d.title = file.name || nT('Image note', 'Note avec image', 'Nota con imagen');
          const created = await saveCurrentDraft(false);
          if (!created) return;
        }
        const up = await notesUploadAtt(d.id, file);
        if (up && up.ok && up.attachment) {
          d.attachments = [...(d.attachments || []), up.attachment];
          renderEditorModal();
          await loadWorkspace();
          if (typeof showToast === 'function') showToast(nT('Attachment added', 'Pièce jointe ajoutée', 'Adjunto añadido'), 'ok');
        } else if (typeof showToast === 'function') {
          showToast((up && up.error) || 'Erreur upload', 'err');
        }
      }

      editorBackdrop.querySelector('#ned-file-inp')?.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (file) await handleAttachmentUpload(file);
        e.target.value = '';
      });

      editorBackdrop.querySelectorAll('.notes-att-del').forEach(btn => {
        btn.addEventListener('click', async () => {
          const aid = btn.dataset.attId;
          const r = await notesApi('att_del', { note_id: d.id, att_id: aid });
          if (r && r.ok) {
            d.attachments = (d.attachments || []).filter(a => a.id !== aid);
            renderEditorModal();
            await loadWorkspace();
          }
        });
      });

      // Share button inside editor
      editorBackdrop.querySelector('#ned-share-btn')?.addEventListener('click', () => {
        openShareModal(d.id);
      });

      // Local AI Assist button
      editorBackdrop.querySelector('#ned-ai-btn')?.addEventListener('click', () => {
        syncDraftFromDom();
        const src = d.kind === 'checklist'
          ? (d.checklist || []).map(x => `- [${x.done ? 'x' : ' '}] ${x.text}`).join('\n')
          : (d.content_md || d.title || '');
        window.openAiAssistModal({
          title: '✨ ' + nT('AI Assist — Notes', 'IA Locale — Notes', 'IA Local — Notas'),
          sourceText: src,
          defaultTask: 'improve',
          applyLabel: nT('Apply to note', 'Appliquer à la note', 'Aplicar a la nota'),
          onApply: (outText) => {
            if (!state.editingNote) return;
            if (state.editingNote.kind === 'checklist') {
              const items = String(outText || '').split('\n').map(l => l.replace(/^\s*[-*•0-9.)\[\]xX ]+\s*/, '').trim()).filter(Boolean);
              if (items.length) state.editingNote.checklist = items.map(t => ({ text: t, done: false }));
            } else {
              state.editingNote.content_md = String(outText || '').trim();
            }
            state.editorPreview = false;
            renderEditorModal();
          },
        });
      });

      // Export .md to Explorer
      editorBackdrop.querySelector('#ned-export-btn')?.addEventListener('click', async () => {
        if (canEdit) await saveCurrentDraft(false);
        const r = await notesApi('export_md', { note_id: d.id, share: 'home', dir: 'Notes' });
        if (r && r.ok) {
          if (typeof showToast === 'function') {
            showToast(`📄 ${nT('Exported to Home/', 'Exportée dans Home/', 'Exportado a Home/')}${r.rel_path}`, 'ok');
          }
        } else if (typeof showToast === 'function') {
          showToast((r && r.error) || 'Erreur export', 'err');
        }
      });

      // Save button + Ctrl+S
      editorBackdrop.querySelector('#ned-save')?.addEventListener('click', () => saveCurrentDraft(true));
      modal.addEventListener('keydown', (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && canEdit) {
          e.preventDefault();
          saveCurrentDraft(true);
        } else if (e.key === 'Escape') {
          closeEditorModal();
        }
      });
    }

    /* ── Share Note Modal ──────────────────────────────────────────────────── */
    function openShareModal(noteId) {
      const note = state.notes.find(x => x.id === noteId);
      if (!note || note.access !== 'owner') return;
      const shareMap = new Map((note.shares || []).map(s => [s.user, s.perm]));

      const renderShare = () => {
        auxBackdrop.style.display = 'flex';
        auxBackdrop.innerHTML = `
          <div class="notes-aux-modal">
            <div class="notes-aux-head">
              <h3>👥 ${esc(nT('Share note', 'Partager la note', 'Compartir nota'))}</h3>
              <button type="button" class="notes-btn-ghost" id="nsh-close">✕</button>
            </div>
            <div class="notes-aux-sub">${esc(note.title || nT('Untitled note', 'Note sans titre', 'Sin título'))}</div>
            ${!state.users.length ? `
              <div class="notes-side-empty" style="padding:18px 0;">${esc(nT('No other IsrBox users available.', 'Aucun autre utilisateur IsrBox disponible.', 'No hay otros usuarios.'))}</div>
            ` : `
              <div class="notes-share-list">
                ${state.users.map(u => {
                  const perm = shareMap.get(u) || 'none';
                  return `
                    <div class="notes-share-row">
                      <span class="notes-share-user">👤 ${esc(u)}</span>
                      <select class="notes-ed-select nsh-perm" data-user="${esc(u)}">
                        <option value="none" ${perm === 'none' ? 'selected' : ''}>— ${esc(nT('No access', 'Aucun accès', 'Sin acceso'))}</option>
                        <option value="read" ${perm === 'read' ? 'selected' : ''}>👁️ ${esc(nT('Read only', 'Lecture seule', 'Solo lectura'))}</option>
                        <option value="edit" ${perm === 'edit' ? 'selected' : ''}>✏️ ${esc(nT('Can edit', 'Modification', 'Puede editar'))}</option>
                      </select>
                    </div>
                  `;
                }).join('')}
              </div>
            `}
            <div class="notes-aux-foot">
              <button type="button" class="notes-btn-ghost" id="nsh-cancel">${esc(nT('Cancel', 'Annuler', 'Cancelar'))}</button>
              <button type="button" class="notes-btn-primary" id="nsh-save">💾 ${esc(nT('Save sharing', 'Enregistrer le partage', 'Guardar'))}</button>
            </div>
          </div>
        `;

        const closeAux = () => { auxBackdrop.style.display = 'none'; auxBackdrop.innerHTML = ''; };
        auxBackdrop.querySelector('#nsh-close')?.addEventListener('click', closeAux);
        auxBackdrop.querySelector('#nsh-cancel')?.addEventListener('click', closeAux);
        auxBackdrop.addEventListener('click', (e) => { if (e.target === auxBackdrop) closeAux(); });

        auxBackdrop.querySelector('#nsh-save')?.addEventListener('click', async () => {
          const payload = [];
          auxBackdrop.querySelectorAll('.nsh-perm').forEach(sel => {
            if (sel.value === 'read' || sel.value === 'edit') {
              payload.push({ user: sel.dataset.user, perm: sel.value });
            }
          });
          const r = await notesApi('share', { note_id: note.id, shares: payload });
          if (r && r.ok) {
            note.shares = r.shares || [];
            if (state.editingNote && state.editingNote.id === note.id) {
              state.editingNote.shares = note.shares;
              renderEditorModal();
            }
            closeAux();
            renderAll();
            if (typeof showToast === 'function') showToast(nT('Sharing updated', 'Partage mis à jour', 'Compartir actualizado'), 'ok');
          } else if (typeof showToast === 'function') {
            showToast((r && r.error) || 'Erreur', 'err');
          }
        });
      };
      renderShare();
    }

    /* ── New Notebook Modal ────────────────────────────────────────────────── */
    function openNewNotebookModal() {
      let chosenIcon = NOTEBOOK_ICONS[0];
      let chosenColor = NOTEBOOK_COLORS[0];
      auxBackdrop.style.display = 'flex';
      auxBackdrop.innerHTML = `
        <div class="notes-aux-modal">
          <div class="notes-aux-head">
            <h3>📒 ${esc(nT('New notebook', 'Nouveau carnet', 'Nuevo cuaderno'))}</h3>
            <button type="button" class="notes-btn-ghost" id="nnb-close">✕</button>
          </div>
          <div class="notes-aux-field">
            <label>${esc(nT('Name', 'Nom du carnet', 'Nombre'))}</label>
            <input type="text" id="nnb-name" class="notes-ed-tags-inp" style="width:100%;" placeholder="${esc(nT('e.g. Work, Personal, Projects…', 'ex: Travail, Personnel, Projets…', 'ej: Trabajo…'))}">
          </div>
          <div class="notes-aux-field">
            <label>${esc(nT('Icon', 'Icône', 'Icono'))}</label>
            <div class="notes-ico-grid">
              ${NOTEBOOK_ICONS.map((ic, i) => `<button type="button" class="notes-ico-opt ${i === 0 ? 'active' : ''}" data-ico="${ic}">${ic}</button>`).join('')}
            </div>
          </div>
          <div class="notes-aux-field">
            <label>${esc(nT('Color', 'Couleur', 'Color'))}</label>
            <div class="notes-swatches">
              ${NOTEBOOK_COLORS.map((c, i) => `<button type="button" class="notes-swatch ${i === 0 ? 'active' : ''}" data-col="${c}" style="background:${c};"></button>`).join('')}
            </div>
          </div>
          <div class="notes-aux-foot">
            <button type="button" class="notes-btn-ghost" id="nnb-cancel">${esc(nT('Cancel', 'Annuler', 'Cancelar'))}</button>
            <button type="button" class="notes-btn-primary" id="nnb-save">＋ ${esc(nT('Create', 'Créer', 'Crear'))}</button>
          </div>
        </div>
      `;

      const closeAux = () => { auxBackdrop.style.display = 'none'; auxBackdrop.innerHTML = ''; };
      auxBackdrop.querySelector('#nnb-close')?.addEventListener('click', closeAux);
      auxBackdrop.querySelector('#nnb-cancel')?.addEventListener('click', closeAux);
      auxBackdrop.querySelector('#nnb-name')?.focus();

      auxBackdrop.querySelectorAll('.notes-ico-opt').forEach(b => {
        b.addEventListener('click', () => {
          chosenIcon = b.dataset.ico;
          auxBackdrop.querySelectorAll('.notes-ico-opt').forEach(x => x.classList.toggle('active', x === b));
        });
      });
      auxBackdrop.querySelectorAll('.notes-swatch').forEach(b => {
        b.addEventListener('click', () => {
          chosenColor = b.dataset.col;
          auxBackdrop.querySelectorAll('.notes-swatch').forEach(x => x.classList.toggle('active', x === b));
        });
      });

      auxBackdrop.querySelector('#nnb-save')?.addEventListener('click', async () => {
        const name = (auxBackdrop.querySelector('#nnb-name')?.value || '').trim();
        if (!name) return;
        const r = await notesApi('nb_save', { name, icon: chosenIcon, color: chosenColor });
        if (r && r.ok) {
          closeAux();
          await loadWorkspace();
        } else if (typeof showToast === 'function') {
          showToast((r && r.error) || 'Erreur', 'err');
        }
      });
    }

    async function loadWorkspace(openId = 0) {
      try {
        const res = await notesApi('workspace');
        if (!res || !res.ok) {
          stageEl.innerHTML = `<div class="notes-empty"><div class="notes-empty-title">${esc((res && res.error) || 'Erreur de chargement')}</div></div>`;
          return;
        }
        state.notebooks = res.notebooks || [];
        state.notes = res.notes || [];
        state.users = res.users || [];
        renderAll();
        if (openId > 0) {
          const target = state.notes.find(x => x.id === Number(openId));
          if (target) openNoteEditor(target);
        }
      } catch (err) {
        stageEl.innerHTML = `<div class="notes-empty"><div class="notes-empty-title">${esc(err.message || 'Erreur réseau')}</div></div>`;
      }
    }

    // Wire toolbar controls
    body.querySelector('#notes-new-btn')?.addEventListener('click', () => openNoteEditor(null, 'note'));
    body.querySelector('#notes-new-chk-btn')?.addEventListener('click', () => openNoteEditor(null, 'checklist'));
    body.querySelector('#notes-add-nb-btn')?.addEventListener('click', openNewNotebookModal);
    body.querySelector('#notes-refresh-btn')?.addEventListener('click', () => {
      loadWorkspace();
      window.refreshDesktopStickies();
    });
    viewBtn?.addEventListener('click', () => {
      state.viewMode = state.viewMode === 'grid' ? 'list' : 'grid';
      renderStage();
    });
    searchEl?.addEventListener('input', () => {
      state.search = searchEl.value || '';
      renderStage();
    });

    const ctrl = { reload: loadWorkspace };
    meta._notesCtrl = ctrl;
    _notesWinCtrl = ctrl;

    const origClose = meta.el?.querySelector('.os-win-close');
    if (origClose) {
      origClose.addEventListener('click', () => {
        if (_notesWinCtrl === ctrl) _notesWinCtrl = null;
      });
    }

    loadWorkspace(focusNoteId);
    return meta;
  };
})();
