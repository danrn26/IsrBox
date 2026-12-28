const windowsRegistry = new Map();
let internalDragItems = null;
let pickerTargetWinId = null;

const WIN_GEOM_KEY = 'win11_geom_' + CUR_USER;
function loadWinGeom(key) {
  try { return (JSON.parse(localStorage.getItem(WIN_GEOM_KEY) || '{}'))[key] || null; }
  catch (e) { return null; }
}
function saveWinGeom(key, winEl) {
  if (!key || !winEl || winEl.classList.contains('minimized')) return;
  try {
    const all = JSON.parse(localStorage.getItem(WIN_GEOM_KEY) || '{}');
    const isMax = winEl.classList.contains('maximized');
    const prev = all[key] || {};
    all[key] = isMax ? { ...prev, maximized: true } : {
      left: winEl.offsetLeft, top: winEl.offsetTop,
      width: winEl.offsetWidth, height: winEl.offsetHeight, maximized: false
    };
    localStorage.setItem(WIN_GEOM_KEY, JSON.stringify(all));
  } catch (e) {}
}

function createOSWindow({ title, icon, width = 940, height = 600, type = 'generic', singletonKey = null, resizable = true }) {
  if (singletonKey) {
    for (const [id, meta] of windowsRegistry.entries()) {
      if (meta.singletonKey === singletonKey) {
        if (meta.el.classList.contains('minimized')) meta.el.classList.remove('minimized');
        focusOSWindow(id);
        return meta;
      }
    }
  }

  windowCounter++;
  const winId = 'oswin_' + windowCounter;
  const offset = ((windowCounter - 1) % 7) * 28;
  const geomKey = singletonKey || type;
  const savedGeom = loadWinGeom(geomKey);
  const safeW = Math.min(window.innerWidth - 40, savedGeom?.width || width);
  const safeH = Math.min(window.innerHeight - 70, savedGeom?.height || height);
  const defLeft = Math.max(16, Math.min(window.innerWidth - safeW - 16, 120 + offset));
  const defTop = Math.max(12, Math.min(window.innerHeight - safeH - 56, 24 + offset));

  const winEl = document.createElement('div');
  winEl.className = 'os-window' + (resizable ? '' : ' no-resize');
  winEl.id = winId;
  winEl.style.width = safeW + 'px';
  winEl.style.height = safeH + 'px';
  winEl.style.left = Math.max(0, Math.min(window.innerWidth - 100, savedGeom?.left ?? defLeft)) + 'px';
  winEl.style.top = Math.max(0, Math.min(window.innerHeight - 90, savedGeom?.top ?? defTop)) + 'px';
  if (resizable && savedGeom?.maximized) winEl.classList.add('maximized');

  winEl.innerHTML = `
    <div class="os-win-header">
      <div class="os-win-title"><span>${icon}</span> <span class="os-win-title-text">${escHtml(title)}</span></div>
      <div class="os-win-controls">
        <button type="button" class="os-ctrl-btn act-min">—</button>
        ${resizable ? '<button type="button" class="os-ctrl-btn act-max">□</button>' : ''}
        <button type="button" class="os-ctrl-btn close act-close">✕</button>
      </div>
    </div>
    <div class="os-win-body"></div>
  `;
  document.body.appendChild(winEl);

  const taskBtn = document.createElement('button');
  taskBtn.type = 'button';
  taskBtn.className = 'taskbar-app-btn';
  taskBtn.innerHTML = `<span>${icon}</span> <span class="tb-lbl">${escHtml(title)}</span>`;
  document.getElementById('taskbar-apps').appendChild(taskBtn);

  const meta = {
    id: winId,
    el: winEl,
    bodyEl: winEl.querySelector('.os-win-body'),
    titleEl: winEl.querySelector('.os-win-title-text'),
    taskBtn,
    taskLabelEl: taskBtn.querySelector('.tb-lbl'),
    type,
    singletonKey,
    explorerState: null,
    cleanups: []
  };
  windowsRegistry.set(winId, meta);

  winEl.addEventListener('mousedown', () => focusOSWindow(winId));

  const header = winEl.querySelector('.os-win-header');
  let dragging = false, startX = 0, startY = 0;

  header.addEventListener('mousedown', (e) => {
    if (e.target.closest('.os-win-controls') || winEl.classList.contains('maximized')) return;
    dragging = true;
    startX = e.clientX - winEl.offsetLeft;
    startY = e.clientY - winEl.offsetTop;
    focusOSWindow(winId);
  });

  const onWinMove = (e) => {
    if (!dragging) return;
    const maxL = window.innerWidth - 100;
    const maxT = window.innerHeight - 90;
    winEl.style.left = Math.max(-winEl.offsetWidth + 100, Math.min(maxL, e.clientX - startX)) + 'px';
    winEl.style.top = Math.max(0, Math.min(maxT, e.clientY - startY)) + 'px';
  };
  const onWinUp = () => {
    if (dragging) { dragging = false; saveWinGeom(geomKey, winEl); }
  };
  window.addEventListener('mousemove', onWinMove);
  window.addEventListener('mouseup', onWinUp);
  meta.cleanups.push(() => {
    window.removeEventListener('mousemove', onWinMove);
    window.removeEventListener('mouseup', onWinUp);
  });

  if (resizable) {
    winEl.addEventListener('mouseup', () => {
      if (!winEl.classList.contains('maximized')) saveWinGeom(geomKey, winEl);
    });
    header.addEventListener('dblclick', (e) => {
      if (!e.target.closest('.os-win-controls')) {
        winEl.classList.toggle('maximized');
        saveWinGeom(geomKey, winEl);
      }
    });
    winEl.querySelector('.act-max').addEventListener('click', (e) => {
      e.stopPropagation();
      winEl.classList.toggle('maximized');
      saveWinGeom(geomKey, winEl);
      focusOSWindow(winId);
    });
  }

  winEl.querySelector('.act-min').addEventListener('click', (e) => {
    e.stopPropagation();
    winEl.classList.add('minimized');
    taskBtn.classList.add('is-minimized');
    taskBtn.classList.remove('is-focused');
    if (focusedWindowId === winId) focusedWindowId = null;
  });

  winEl.querySelector('.act-close').addEventListener('click', (e) => {
    e.stopPropagation();
    meta.cleanups.forEach(fn => fn());
    winEl.remove();
    taskBtn.remove();
    windowsRegistry.delete(winId);
    if (focusedWindowId === winId) {
      const rem = Array.from(windowsRegistry.keys());
      focusedWindowId = rem.length ? rem[rem.length - 1] : null;
      if (focusedWindowId) focusOSWindow(focusedWindowId);
    }
  });

  taskBtn.addEventListener('click', () => {
    if (winEl.classList.contains('minimized')) {
      winEl.classList.remove('minimized');
      taskBtn.classList.remove('is-minimized');
      focusOSWindow(winId);
    } else if (focusedWindowId === winId) {
      winEl.classList.add('minimized');
      taskBtn.classList.add('is-minimized');
      taskBtn.classList.remove('is-focused');
      focusedWindowId = null;
    } else {
      focusOSWindow(winId);
    }
  });

  focusOSWindow(winId);
  return meta;
}

function focusOSWindow(winId) {
  const meta = windowsRegistry.get(winId);
  if (!meta) return;
  focusedWindowId = winId;
  meta.el.style.zIndex = ++topZIndex;
  windowsRegistry.forEach((m, id) => {
    const isFoc = id === winId && !m.el.classList.contains('minimized');
    m.el.classList.toggle('focused', isFoc);
    m.taskBtn.classList.toggle('is-focused', isFoc);
  });
}

function getActiveExplorerMeta() {
  if (focusedWindowId && windowsRegistry.has(focusedWindowId)) {
    const m = windowsRegistry.get(focusedWindowId);
    if (m.type === 'explorer' && !m.el.classList.contains('minimized')) return m;
  }
  for (const m of Array.from(windowsRegistry.values()).reverse()) {
    if (m.type === 'explorer' && !m.el.classList.contains('minimized')) return m;
  }
  return null;
}

function tileOpenWindows() {
  const openWins = Array.from(windowsRegistry.values()).filter(m => !m.el.classList.contains('minimized'));
  if (!openWins.length) return;
  const cols = Math.ceil(Math.sqrt(openWins.length));
  const rows = Math.ceil(openWins.length / cols);
  const availW = window.innerWidth - 130;
  const availH = window.innerHeight - 54;
  const w = Math.floor(availW / cols);
  const h = Math.floor(availH / rows);

  openWins.forEach((m, idx) => {
    m.el.classList.remove('maximized');
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    m.el.style.left = (124 + c * w) + 'px';
    m.el.style.top = (6 + r * h) + 'px';
    m.el.style.width = (w - 8) + 'px';
    m.el.style.height = (h - 8) + 'px';
  });
}

function toggleStartMenu(forceState = null) {
  const sm = document.getElementById('start-menu');
  if (forceState === null) sm.classList.toggle('open');
  else sm.classList.toggle('open', forceState);
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#start-menu') && !e.target.closest('.start-btn')) toggleStartMenu(false);
});

function getDesktopShortcuts() {
  try { return JSON.parse(localStorage.getItem(DESK_SC_KEY) || '[]'); }
  catch (e) { return []; }
}

function saveDesktopShortcuts(list) {
  localStorage.setItem(DESK_SC_KEY, JSON.stringify(list));
  renderDesktopShortcuts();
}

function addDesktopShortcutsFromItems(srcShare, items) {
  const list = getDesktopShortcuts();
  for (const it of items) {
    if (!list.some(x => x.share === srcShare && x.rel === it.rel)) {
      list.push({
        share: srcShare,
        rel: it.rel,
        name: it.name,
        is_dir: !!it.is_dir
      });
    }
  }
  saveDesktopShortcuts(list);
}

function removeDesktopShortcut(share, rel) {
  const list = getDesktopShortcuts().filter(x => !(x.share === share && x.rel === rel));
  saveDesktopShortcuts(list);
}

function renderDesktopShortcuts() {
  const container = document.getElementById('desktop-shortcuts-container');
  if (!container) return;
  container.innerHTML = '';
  const list = getDesktopShortcuts();

  list.forEach(sc => {
    const el = document.createElement('div');
    el.className = 'desktop-icon';
    el.title = `${sc.share} / ${sc.rel}`;
    const ico = getFileIcon(sc.name, sc.is_dir);

    el.innerHTML = `
      <button type="button" class="d-del-btn" title="Supprimer le raccourci">×</button>
      <span class="d-ico">${ico}<span class="d-shortcut-badge">↗</span></span>
      <span class="d-lbl">${escHtml(sc.name)}</span>
    `;

    el.querySelector('.d-del-btn').onclick = (e) => {
      e.stopPropagation();
      removeDesktopShortcut(sc.share, sc.rel);
    };

    el.onclick = () => {
      if (sc.is_dir) {
        openExplorerWindow(sc.share, sc.rel, sc.name);
      } else if (isTxtFile(sc.name)) {
        openNotepadWithFile(sc.share, sc.rel, sc.name);
      } else if (isPreviewable(sc.name)) {
        openViewerWindow(sc.share, sc.rel, sc.name);
      } else {
        window.location.href = `/?share=${encodeURIComponent(sc.share)}&download_file=${encodeURIComponent(sc.rel)}`;
      }
    };

    container.appendChild(el);
  });
}

function triggerCreateDesktopShortcutSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  addDesktopShortcutsFromItems(meta.explorerState.data.current_share || 'home', selList);
  hideContextMenus();
}

(function bindDesktopDropZone() {
  const desk = document.getElementById('desktop-area');
  desk.addEventListener('dragover', (e) => {
    if (!internalDragItems) return;
    if (e.target.closest('.os-window')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'link';
    desk.classList.add('desktop-drop-active');
  });
  desk.addEventListener('dragleave', (e) => {
    if (e.target === desk) desk.classList.remove('desktop-drop-active');
  });
  desk.addEventListener('drop', (e) => {
    desk.classList.remove('desktop-drop-active');
    if (!internalDragItems) return;
    if (e.target.closest('.os-window')) return;
    e.preventDefault();
    e.stopPropagation();
    addDesktopShortcutsFromItems(internalDragItems.srcShare, internalDragItems.items);
    internalDragItems = null;
  });
})();

function openCalculatorWindow() {
  const meta = createOSWindow({
    title: t('desk_calc'),
    icon: '🧮',
    width: 315,
    height: 440,
    type: 'calculator',
    singletonKey: 'app_calculator',
    resizable: false
  });
  if (meta.bodyEl.hasChildNodes()) return;

  const tpl = document.getElementById('tpl-calculator-body');
  meta.bodyEl.appendChild(tpl.content.cloneNode(true));

  const exprEl = meta.bodyEl.querySelector('.calc-expr');
  const valEl = meta.bodyEl.querySelector('.calc-val');

  let current = '0';
  let prev = null;
  let operator = null;
  let resetNext = false;

  const fmtNum = (n) => {
    if (!isFinite(n)) return 'Error';
    const rounded = Math.round(n * 1e10) / 1e10;
    return String(rounded).replace('.', ',');
  };
  const parseNum = (s) => parseFloat(String(s).replace(',', '.')) || 0;

  const refreshDisplay = () => {
    valEl.textContent = current;
    const opSym = { '+': '+', '-': '−', '*': '×', '/': '÷' }[operator] || '';
    exprEl.textContent = (prev !== null && operator) ? `${fmtNum(prev)} ${opSym}` : '';
  };

  const compute = (a, b, op) => {
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (op === '/') return b === 0 ? NaN : a / b;
    return b;
  };

  const handleKey = (k) => {
    if (/^[0-9]$/.test(k)) {
      if (resetNext || current === '0' || current === 'Error') {
        current = k;
        resetNext = false;
      } else if (current.length < 16) {
        current += k;
      }
    } else if (k === '.' || k === ',') {
      if (resetNext || current === 'Error') {
        current = '0,';
        resetNext = false;
      } else if (!current.includes(',')) {
        current += ',';
      }
    } else if (k === 'c') {
      current = '0';
      prev = null;
      operator = null;
      resetNext = false;
    } else if (k === 'ce') {
      current = '0';
      resetNext = false;
    } else if (k === 'bs') {
      if (resetNext || current === 'Error') {
        current = '0';
      } else {
        current = current.slice(0, -1);
        if (!current || current === '-') current = '0';
      }
    } else if (k === 'neg') {
      if (current !== '0' && current !== 'Error') {
        current = current.startsWith('-') ? current.slice(1) : '-' + current;
      }
    } else if (k === 'pct') {
      const v = parseNum(current);
      current = fmtNum(prev !== null ? (prev * v / 100) : (v / 100));
      resetNext = true;
    } else if (k === 'inv') {
      const v = parseNum(current);
      current = v === 0 ? 'Error' : fmtNum(1 / v);
      resetNext = true;
    } else if (k === 'sqr') {
      const v = parseNum(current);
      current = fmtNum(v * v);
      resetNext = true;
    } else if (k === 'sqrt') {
      const v = parseNum(current);
      current = v < 0 ? 'Error' : fmtNum(Math.sqrt(v));
      resetNext = true;
    } else if (['+', '-', '*', '/'].includes(k)) {
      const v = parseNum(current);
      if (prev !== null && operator && !resetNext) {
        prev = compute(prev, v, operator);
        current = fmtNum(prev);
      } else {
        prev = v;
      }
      operator = k;
      resetNext = true;
    } else if (k === '=') {
      if (prev !== null && operator) {
        const v = parseNum(current);
        const res = compute(prev, v, operator);
        exprEl.textContent = `${fmtNum(prev)} ${({ '+': '+', '-': '−', '*': '×', '/': '÷' }[operator])} ${fmtNum(v)} =`;
        valEl.textContent = fmtNum(res);
        current = fmtNum(res);
        prev = null;
        operator = null;
        resetNext = true;
        return;
      }
    }
    refreshDisplay();
  };

  meta.bodyEl.querySelectorAll('.calc-btn').forEach(btn => {
    btn.addEventListener('click', () => handleKey(btn.dataset.k));
  });
  meta.calcHandler = handleKey;
}

async function renderDetailedQuotas(container) {
  if (!container) return;
  let fdata = INITIAL_FDATA;
  try {
    const r = await fetch('/?ajax_list=1&share=home&path=');
    const j = await r.json();
    if (j.ok) fdata = j;
  } catch (e) {}

  let html = '';
  const uq = fdata.user_quota || { used_kb: 0, hard_kb: 0 };
  const uUsed = (uq.used_kb / 1048576).toFixed(2);
  if (uq.hard_kb > 0) {
    const uHard = Math.round(uq.hard_kb / 1048576);
    const pct = Math.min(100, Math.round((uq.used_kb / uq.hard_kb) * 100));
    html += `<div class="quota-detail-row">
      <div style="display:flex;justify-content:space-between"><strong>🏠 Home (${escHtml(CUR_USER)})</strong><span>${uUsed} / ${uHard} GB (${pct}%)</span></div>
      <div class="bar ${pct>=95?'crit':(pct>=80?'warn':'')}"><div style="width:${pct}%"></div></div>
    </div>`;
  } else {
    html += `<div class="quota-detail-row"><div style="display:flex;justify-content:space-between"><strong>🏠 Home (${escHtml(CUR_USER)})</strong><span>${uUsed} GB / ${t('unlimited')}</span></div></div>`;
  }

  (fdata.group_quotas || []).forEach(gq => {
    const gUsed = (gq.used_kb / 1048576).toFixed(2);
    if (gq.hard_kb > 0) {
      const gHard = Math.round(gq.hard_kb / 1048576);
      const gpct = Math.min(100, Math.round((gq.used_kb / gq.hard_kb) * 100));
      html += `<div class="quota-detail-row">
        <div style="display:flex;justify-content:space-between"><strong>👥 ${escHtml(gq.label)}</strong><span>${gUsed} / ${gHard} GB (${gpct}%)</span></div>
        <div class="bar ${gpct>=95?'crit':(gpct>=80?'warn':'')}"><div style="width:${gpct}%"></div></div>
      </div>`;
    } else {
      html += `<div class="quota-detail-row"><div style="display:flex;justify-content:space-between"><strong>👥 ${escHtml(gq.label)}</strong><span>${gUsed} GB / ${t('unlimited')}</span></div></div>`;
    }
  });

  if (fdata.server_disk) {
    const sd = fdata.server_disk;
    const spct = sd.total_gb > 0 ? Math.min(100, Math.round((sd.used_gb / sd.total_gb) * 100)) : 0;
    html += `<div class="quota-detail-row">
      <div style="display:flex;justify-content:space-between"><strong>🌐 Public (${escHtml(sd.path || '/data')})</strong><span>${sd.used_gb} / ${sd.total_gb} GB (${spct}%)</span></div>
      <div class="bar"><div style="width:${spct}%"></div></div>
    </div>`;
  }
  container.innerHTML = html;
}

async function renderUserWireGuardBox(container) {
  if (!container) return;
  const res = await postExplorerAction({ action: 'ajax_wg_my_config' });
  if (!res.ok) {
    container.innerHTML = `<small style="color:var(--win-muted)">${escHtml(res.error || 'WireGuard unavailable')}</small>`;
    return;
  }
  const statusBadge = res.enabled
    ? `<span class="tag" style="border-color:var(--ok);color:var(--ok)">● ${escHtml(t('wg_active'))}</span>`
    : `<span class="tag" style="border-color:var(--danger);color:var(--danger)">● ${escHtml(t('wg_disabled'))}</span>`;

  container.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
      <div style="font-size:.83rem">
        ${statusBadge}
        <strong>IP VPN :</strong> ${escHtml(res.ip)} &nbsp;|&nbsp;
        <strong>Endpoint :</strong> ${escHtml(res.endpoint)}:${escHtml(res.port)}<br>
        <small style="color:var(--win-muted)">SMB VPN : \\\\${escHtml(res.server_ip)}\\Public &nbsp;•&nbsp; Web VPN : https://${escHtml(res.server_ip)}:8088</small>
      </div>
      <div class="act-row">
        <button type="button" class="btn-win sec" id="btn-user-wg-qr">📱 QR / Config</button>
        <a class="btn-win" href="?download_wg=1">⬇️ .conf</a>
      </div>
    </div>`;
  const qrBtn = container.querySelector('#btn-user-wg-qr');
  if (qrBtn) qrBtn.onclick = () => showWgConfigModal(res);
}

function openSettingsWindow() {
  const meta = createOSWindow({
    title: `${t('desk_settings')} — ${CUR_USER}`,
    icon: '⚙️',
    width: 760,
    height: 550,
    type: 'settings',
    singletonKey: 'app_settings'
  });
  if (!meta.bodyEl.hasChildNodes()) {
    const tpl = document.getElementById('tpl-settings-body');
    meta.bodyEl.appendChild(tpl.content.cloneNode(true));
  }
  applyTranslations(meta.el);
  setExplorerTheme(localStorage.getItem('win_explorer_theme') || 'dark');
  renderDetailedQuotas(meta.bodyEl.querySelector('.settings-quota-details'));
  renderUserWireGuardBox(meta.bodyEl.querySelector('.settings-wg-box'));
}

function isTxtFile(name) {
  return /\.txt$/i.test(String(name || ''));
}
const IMG_EXTS = new Set(['jpg','jpeg','png','gif','webp','bmp']);
function isPreviewable(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return ext === 'pdf' || IMG_EXTS.has(ext);
}
function openViewerWindow(share, rel, name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  const isPdf = ext === 'pdf';
  const urlInline = `/?share=${encodeURIComponent(share)}&download_file=${encodeURIComponent(rel)}&inline=1`;
  const urlDl = `/?share=${encodeURIComponent(share)}&download_file=${encodeURIComponent(rel)}`;

  const meta = createOSWindow({
    title: name,
    icon: isPdf ? '📕' : '🖼️',
    width: 920,
    height: 650,
    type: 'viewer',
    singletonKey: 'view_' + share + '::' + rel
  });
  if (meta.bodyEl.hasChildNodes()) return meta;

  let zoom = 100;
  meta.bodyEl.innerHTML = `
    <div class="np-toolbar">
      <div class="win-cmd-group">
        <strong style="font-size:.84rem;padding:0 6px">${escHtml(name)}</strong>
      </div>
      <div class="win-cmd-group">
        ${isPdf ? '' : `
          <button type="button" class="cmd-btn vw-zout">➖</button>
          <span class="vw-zlbl" style="font-size:.8rem;min-width:44px;text-align:center">100%</span>
          <button type="button" class="cmd-btn vw-zin">➕</button>
          <button type="button" class="cmd-btn vw-zfit">1:1</button>
          <div class="cmd-sep"></div>
        `}
        <a class="cmd-btn" href="${urlInline}" target="_blank" rel="noopener">↗️</a>
        <a class="cmd-btn primary" href="${urlDl}">⬇️</a>
      </div>
    </div>
    <div class="vw-stage" style="flex:1;min-height:0;overflow:auto;background:#111;display:flex;align-items:center;justify-content:center">
      ${isPdf
        ? `<iframe src="${urlInline}" style="width:100%;height:100%;border:none;background:#fff"></iframe>`
        : `<img class="vw-img" src="${urlInline}" alt="${escHtml(name)}" style="max-width:100%;max-height:100%;object-fit:contain;transition:transform .12s">`
      }
    </div>
  `;

  if (!isPdf) {
    const img = meta.bodyEl.querySelector('.vw-img');
    const lbl = meta.bodyEl.querySelector('.vw-zlbl');
    const applyZoom = () => {
      lbl.textContent = zoom + '%';
      img.style.transform = `scale(${zoom / 100})`;
    };
    meta.bodyEl.querySelector('.vw-zin').onclick = () => { zoom = Math.min(400, zoom + 25); applyZoom(); };
    meta.bodyEl.querySelector('.vw-zout').onclick = () => { zoom = Math.max(25, zoom - 25); applyZoom(); };
    meta.bodyEl.querySelector('.vw-zfit').onclick = () => { zoom = 100; applyZoom(); };
  }
  return meta;
}
function isTextEditable(name) {
  const ext = (String(name || '').split('.').pop() || '').toLowerCase();
  return TEXT_EXTS.has(ext);
}

function showToast(msg, kind = 'ok') {
  const el = document.getElementById('ajax-flash');
  el.className = 'desktop-toast ' + kind;
  el.textContent = (kind === 'ok' ? '✅ ' : '❌ ') + msg;
  el.style.display = 'block';
  clearTimeout(el._timer);
  el._timer = setTimeout(() => { el.style.display = 'none'; }, 4500);
}

/* ==================== NOTEPAD (FULL-FEATURED) ==================== */
let npOpenCurShare = 'home';
let npOpenCurPath = '';

function openNotepadWindow(fileInfo = null) {
  const singleton = fileInfo ? ('np_' + fileInfo.share + '::' + fileInfo.rel) : null;
  const initTitle = fileInfo ? fileInfo.name : t('np_untitled');
  const meta = createOSWindow({
    title: `${t('desk_notepad')} — ${initTitle}`,
    icon: '📝',
    width: 860,
    height: 590,
    type: 'notepad',
    singletonKey: singleton
  });
  if (meta.bodyEl.hasChildNodes()) {
    if (fileInfo && meta.npState) meta.npState.loadContent(fileInfo);
    return meta;
  }

  const tpl = document.getElementById('tpl-notepad-body');
  meta.bodyEl.appendChild(tpl.content.cloneNode(true));
  applyTranslations(meta.el);

  const b = meta.bodyEl;
  const editor = b.querySelector('.np-editor');
  const gutter = b.querySelector('.np-gutter');
  const pathLbl = b.querySelector('.np-path-lbl');
  const statsLbl = b.querySelector('.np-stats-lbl');
  const findBar = b.querySelector('.np-findbar');
  const findInp = b.querySelector('.np-find-inp');
  const replInp = b.querySelector('.np-repl-inp');
  const chkCase = b.querySelector('.np-find-case');
  const chkRegex = b.querySelector('.np-find-regex');
  const matchCnt = b.querySelector('.np-match-cnt');

  const st = {
    share: fileInfo ? fileInfo.share : null,
    shareLabel: fileInfo ? (fileInfo.share_label || fileInfo.share) : '',
    rel: fileInfo ? fileInfo.rel : null,
    name: initTitle,
    dirty: false,
    fontSize: 14,
    wrap: true,
    showNums: true,
    history: [''],
    histIdx: 0
  };

  const pushHistory = () => {
    if (st.history[st.histIdx] === editor.value) return;
    st.history = st.history.slice(0, st.histIdx + 1);
    st.history.push(editor.value);
    if (st.history.length > 80) st.history.shift();
    st.histIdx = st.history.length - 1;
  };

  const updateGutter = () => {
    const lines = editor.value.split('\n').length;
    let out = '';
    for (let i = 1; i <= lines; i++) out += i + '\n';
    gutter.textContent = out;
    gutter.scrollTop = editor.scrollTop;
  };

  const updateTitleAndStatus = () => {
    const mark = st.dirty ? ' •' : '';
    meta.titleEl.textContent = `${t('desk_notepad')} — ${st.name}${mark}`;
    meta.taskLabelEl.textContent = `${st.name}${mark}`;
    pathLbl.textContent = st.rel ? `${st.shareLabel || st.share} / ${st.rel}${mark}` : `${t('np_untitled')}${mark}`;

    const txt = editor.value;
    const pos = editor.selectionStart || 0;
    const selLen = Math.abs((editor.selectionEnd || 0) - pos);
    const before = txt.slice(0, pos);
    const curLine = before.split('\n').length;
    const curCol = pos - before.lastIndexOf('\n');
    const totalLines = txt ? txt.split('\n').length : 1;
    const words = txt.trim() ? txt.trim().split(/\s+/).length : 0;
    const selPart = selLen > 0 ? ` (${selLen} sel)` : '';
    statsLbl.textContent = `Ln ${curLine}/${totalLines}, Col ${curCol}${selPart} | ${words} mots | ${txt.length} car. | UTF-8`;
    updateGutter();
  };

  const buildFindRegex = (global = true) => {
    const q = findInp.value;
    if (!q) return null;
    const flags = (global ? 'g' : '') + (chkCase.checked ? '' : 'i');
    try {
      return new RegExp(chkRegex.checked ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
    } catch (e) {
      return null;
    }
  };

  const getAllMatches = () => {
    const re = buildFindRegex(true);
    if (!re) { matchCnt.textContent = ''; return []; }
    const res = [];
    let m;
    while ((m = re.exec(editor.value)) !== null) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      res.push([m.index, m.index + m[0].length]);
      if (res.length > 5000) break;
    }
    matchCnt.textContent = res.length ? `${res.length}` : '0';
    return res;
  };

  const findStep = (dir = 1) => {
    const matches = getAllMatches();
    if (!matches.length) return;
    const curPos = dir > 0 ? editor.selectionEnd : editor.selectionStart;
    let chosenIdx = -1;
    if (dir > 0) {
      chosenIdx = matches.findIndex(([s]) => s >= curPos);
      if (chosenIdx === -1) chosenIdx = 0;
    } else {
      for (let i = matches.length - 1; i >= 0; i--) {
        if (matches[i][1] <= curPos) { chosenIdx = i; break; }
      }
      if (chosenIdx === -1) chosenIdx = matches.length - 1;
    }
    const [s, e] = matches[chosenIdx];
    matchCnt.textContent = `${chosenIdx + 1}/${matches.length}`;
    editor.focus();
    editor.setSelectionRange(s, e);
    updateTitleAndStatus();
  };

  st.loadContent = (info) => {
    st.share = info.share;
    st.shareLabel = info.share_label || info.share;
    st.rel = info.rel;
    st.name = info.name;
    st.dirty = false;
    editor.value = info.content ?? '';
    st.history = [editor.value];
    st.histIdx = 0;
    updateTitleAndStatus();
  };

  st.saveCurrent = async () => {
    if (!st.share || !st.rel) {
      openNotepadSaveAsModal(meta);
      return;
    }
    const res = await postExplorerAction({
      action: 'ajax_write_file',
      share: st.share,
      item_rel: st.rel,
      content: editor.value
    });
    if (!res.ok) {
      showAjaxError(res.error || 'Save error');
    } else {
      st.dirty = false;
      st.name = res.name || st.name;
      st.rel = res.rel || st.rel;
      st.shareLabel = res.share_label || st.shareLabel;
      updateTitleAndStatus();
      showToast(t('np_saved_ok').replace(/^✅\s*/, ''), 'ok');
      reloadAllExplorerWindows();
    }
  };

  const replaceSelectionOrAll = (transformFn) => {
    pushHistory();
    const s = editor.selectionStart, e = editor.selectionEnd;
    if (s !== e) {
      const rep = transformFn(editor.value.slice(s, e));
      editor.value = editor.value.slice(0, s) + rep + editor.value.slice(e);
      editor.setSelectionRange(s, s + rep.length);
    } else {
      editor.value = transformFn(editor.value);
    }
    st.dirty = true;
    pushHistory();
    updateTitleAndStatus();
  };

  const duplicateCurrentLine = () => {
    pushHistory();
    const val = editor.value;
    const pos = editor.selectionStart;
    const ls = val.lastIndexOf('\n', pos - 1) + 1;
    let le = val.indexOf('\n', pos);
    if (le === -1) le = val.length;
    const lineTxt = val.slice(ls, le);
    editor.value = val.slice(0, le) + '\n' + lineTxt + val.slice(le);
    editor.setSelectionRange(le + 1, le + 1 + lineTxt.length);
    st.dirty = true;
    pushHistory();
    updateTitleAndStatus();
  };

  const insertDateTime = () => {
    pushHistory();
    const now = new Date();
    const str = now.toLocaleString(currentLang === 'en' ? 'en-GB' : 'fr-FR');
    const s = editor.selectionStart, e = editor.selectionEnd;
    editor.value = editor.value.slice(0, s) + str + editor.value.slice(e);
    editor.setSelectionRange(s + str.length, s + str.length);
    st.dirty = true;
    pushHistory();
    updateTitleAndStatus();
  };

  const gotoLinePrompt = () => {
    const total = editor.value.split('\n').length;
    const ans = prompt(`${t('np_goto')} (1 - ${total}) :`, '1');
    const n = parseInt(ans, 10);
    if (!n || n < 1) return;
    const lines = editor.value.split('\n');
    const target = Math.min(lines.length, n);
    let offset = 0;
    for (let i = 0; i < target - 1; i++) offset += lines[i].length + 1;
    editor.focus();
    editor.setSelectionRange(offset, offset + (lines[target - 1] || '').length);
    updateTitleAndStatus();
  };

  meta.npState = st;

  // Confirm unsaved changes on window close
  const closeBtn = meta.el.querySelector('.act-close');
  closeBtn.addEventListener('click', (e) => {
    if (st.dirty && !confirm(t('np_unsaved'))) {
      e.stopImmediatePropagation();
      e.preventDefault();
    }
  }, true);

  if (fileInfo) st.loadContent(fileInfo);
  else updateTitleAndStatus();

  editor.addEventListener('input', () => {
    st.dirty = true;
    pushHistory();
    updateTitleAndStatus();
    if (findBar.classList.contains('open')) getAllMatches();
  });
  editor.addEventListener('click', updateTitleAndStatus);
  editor.addEventListener('keyup', updateTitleAndStatus);
  editor.addEventListener('scroll', () => { gutter.scrollTop = editor.scrollTop; });

  editor.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      if (e.shiftKey) openNotepadSaveAsModal(meta);
      else st.saveCurrent();
    } else if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase() === 'f' || e.key.toLowerCase() === 'h')) {
      e.preventDefault();
      findBar.classList.add('open');
      findInp.focus(); findInp.select();
      getAllMatches();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      gotoLinePrompt();
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      duplicateCurrentLine();
    } else if (e.key === 'F5') {
      e.preventDefault();
      insertDateTime();
    } else if (e.key === 'Tab') {
      e.preventDefault();
      pushHistory();
      const s = editor.selectionStart, end = editor.selectionEnd;
      if (e.shiftKey) {
        const ls = editor.value.lastIndexOf('\n', s - 1) + 1;
        if (editor.value.slice(ls, ls + 4) === '    ') {
          editor.value = editor.value.slice(0, ls) + editor.value.slice(ls + 4);
          editor.setSelectionRange(Math.max(ls, s - 4), Math.max(ls, end - 4));
        }
      } else {
        editor.value = editor.value.substring(0, s) + '    ' + editor.value.substring(end);
        editor.setSelectionRange(s + 4, s + 4);
      }
      st.dirty = true;
      pushHistory();
      updateTitleAndStatus();
    }
  });

  b.querySelector('.np-new').onclick = () => {
    if (st.dirty && !confirm(t('np_unsaved'))) return;
    st.share = null; st.shareLabel = ''; st.rel = null; st.name = t('np_untitled'); st.dirty = false;
    editor.value = '';
    st.history = ['']; st.histIdx = 0;
    updateTitleAndStatus();
    editor.focus();
  };
  b.querySelector('.np-open').onclick = () => openNotepadFilePicker(meta);
  b.querySelector('.np-save').onclick = () => st.saveCurrent();
  b.querySelector('.np-saveas').onclick = () => openNotepadSaveAsModal(meta);

  b.querySelector('.np-undo').onclick = () => {
    if (st.histIdx > 0) {
      st.histIdx--;
      editor.value = st.history[st.histIdx];
      st.dirty = true;
      updateTitleAndStatus();
    }
  };
  b.querySelector('.np-redo').onclick = () => {
    if (st.histIdx < st.history.length - 1) {
      st.histIdx++;
      editor.value = st.history[st.histIdx];
      st.dirty = true;
      updateTitleAndStatus();
    }
  };

  b.querySelector('.np-find-toggle').onclick = () => {
    findBar.classList.toggle('open');
    if (findBar.classList.contains('open')) { findInp.focus(); findInp.select(); getAllMatches(); }
  };
  b.querySelector('.np-find-close').onclick = () => findBar.classList.remove('open');
  findInp.addEventListener('input', getAllMatches);
  chkCase.addEventListener('change', getAllMatches);
  chkRegex.addEventListener('change', getAllMatches);
  findInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); findStep(e.shiftKey ? -1 : 1); } });

  b.querySelector('.np-find-next').onclick = () => findStep(1);
  b.querySelector('.np-find-prev').onclick = () => findStep(-1);
  b.querySelector('.np-repl-one').onclick = () => {
    const re = buildFindRegex(false);
    if (!re) return;
    const sel = editor.value.substring(editor.selectionStart, editor.selectionEnd);
    if (re.test(sel)) {
      pushHistory();
      const s = editor.selectionStart;
      editor.value = editor.value.substring(0, s) + replInp.value + editor.value.substring(editor.selectionEnd);
      editor.setSelectionRange(s, s + replInp.value.length);
      st.dirty = true;
      pushHistory();
      updateTitleAndStatus();
      getAllMatches();
    } else {
      findStep(1);
    }
  };
  b.querySelector('.np-repl-all').onclick = () => {
    const re = buildFindRegex(true);
    if (!re) return;
    pushHistory();
    editor.value = editor.value.replace(re, replInp.value);
    st.dirty = true;
    pushHistory();
    updateTitleAndStatus();
    getAllMatches();
  };

  b.querySelector('.np-goto').onclick = gotoLinePrompt;
  b.querySelector('.np-date').onclick = insertDateTime;
  b.querySelector('.np-upper').onclick = () => replaceSelectionOrAll(s => s.toUpperCase());
  b.querySelector('.np-lower').onclick = () => replaceSelectionOrAll(s => s.toLowerCase());
  b.querySelector('.np-sort').onclick = () => replaceSelectionOrAll(s => s.split('\n').sort((a, bL) => a.localeCompare(bL, currentLang, { numeric: true })).join('\n'));
  b.querySelector('.np-trim').onclick = () => replaceSelectionOrAll(s => s.split('\n').map(l => l.replace(/[ \t]+$/g, '')).join('\n'));
  b.querySelector('.np-dup').onclick = duplicateCurrentLine;

  b.querySelector('.np-nums-toggle').onclick = (e) => {
    st.showNums = !st.showNums;
    gutter.classList.toggle('hidden', !st.showNums);
    e.currentTarget.classList.toggle('active-toggle', st.showNums);
  };
  b.querySelector('.np-wrap-toggle').onclick = (e) => {
    st.wrap = !st.wrap;
    editor.classList.toggle('nowrap', !st.wrap);
    e.currentTarget.classList.toggle('active-toggle', st.wrap);
  };
  b.querySelector('.np-font-sel').onchange = (e) => {
    editor.classList.remove('sans', 'serif');
    if (e.target.value !== 'mono') editor.classList.add(e.target.value);
  };
  b.querySelector('.np-font-dec').onclick = () => {
    st.fontSize = Math.max(10, st.fontSize - 1);
    editor.style.fontSize = st.fontSize + 'px';
    gutter.style.fontSize = st.fontSize + 'px';
  };
  b.querySelector('.np-font-inc').onclick = () => {
    st.fontSize = Math.min(28, st.fontSize + 1);
    editor.style.fontSize = st.fontSize + 'px';
    gutter.style.fontSize = st.fontSize + 'px';
  };
  b.querySelector('.np-print').onclick = () => {
    const w = window.open('', '_blank', 'width=800,height=600');
    if (!w) return;
    w.document.write(`<pre style="font-family:monospace;white-space:pre-wrap;font-size:13px">${escHtml(editor.value)}</pre>`);
    w.document.close();
    w.print();
  };
  b.querySelector('.np-dl-local').onclick = () => {
    const blob = new Blob([editor.value], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = st.name.includes('.') ? st.name : (st.name + '.txt');
    a.click();
    URL.revokeObjectURL(url);
  };

  editor.focus();
  return meta;
}

function openNotepadFilePicker(meta) {
  document.getElementById('np-open-win-id').value = meta.id;
  const sel = document.getElementById('np-open-share');
  sel.innerHTML = '';
  const shares = (INITIAL_FDATA && INITIAL_FDATA.shares) || [{ key: 'home', label: `Home (${CUR_USER})` }, { key: 'public', label: 'Public' }];
  shares.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.key;
    opt.textContent = s.label;
    sel.appendChild(opt);
  });
  const initSh = (meta.npState && meta.npState.share) || 'home';
  sel.value = initSh;
  document.getElementById('np-open-up-btn').onclick = () => {
    if (!npOpenCurPath) return;
    const p = npOpenCurPath.split('/');
    p.pop();
    loadNpOpenBrowser(npOpenCurShare, p.join('/'));
  };
  openModal('modal-np-open');
  loadNpOpenBrowser(initSh, '');
}

async function loadNpOpenBrowser(share, path) {
  npOpenCurShare = share;
  npOpenCurPath = path;
  document.getElementById('np-open-curpath').textContent = `${share} / ${path}`;
  const listEl = document.getElementById('np-open-list');
  listEl.innerHTML = '<div style="padding:12px;color:var(--win-muted)">...</div>';
  try {
    const r = await fetch(`/?ajax_list=1&share=${encodeURIComponent(share)}&path=${encodeURIComponent(path)}`);
    const j = await r.json();
    if (!j.ok) { listEl.innerHTML = `<div style="padding:12px;color:var(--danger)">${escHtml(j.error || 'Error')}</div>`; return; }
    listEl.innerHTML = '';
    const entries = j.entries || [];
    if (!entries.length) {
      listEl.innerHTML = `<div style="padding:12px;color:var(--win-muted)">${escHtml(t('empty_dir'))}</div>`;
      return;
    }
    entries.forEach(ent => {
      const row = document.createElement('div');
      row.className = 'np-open-row';
      row.innerHTML = `<span>${getFileIcon(ent.name, ent.is_dir)} ${escHtml(ent.name)}</span><small style="color:var(--win-muted)">${ent.is_dir ? '' : formatBytes(ent.size)}</small>`;
      row.onclick = async () => {
        if (ent.is_dir) {
          loadNpOpenBrowser(share, ent.rel);
        } else {
          const winId = document.getElementById('np-open-win-id').value;
          const targetMeta = windowsRegistry.get(winId);
          const res = await postExplorerAction({ action: 'ajax_read_file', share, item_rel: ent.rel });
          closeModal('modal-np-open');
          if (!res.ok) { showAjaxError(res.error || 'Cannot open file'); return; }
          if (targetMeta && targetMeta.npState) targetMeta.npState.loadContent(res);
          else openNotepadWindow(res);
        }
      };
      listEl.appendChild(row);
    });
  } catch (e) {
    listEl.innerHTML = '<div style="padding:12px;color:var(--danger)">Network error</div>';
  }
}

async function openNotepadWithFile(share, rel, name) {
  const res = await postExplorerAction({ action: 'ajax_read_file', share, item_rel: rel });
  if (!res.ok) {
    showAjaxError(res.error || 'Cannot open file');
    return;
  }
  openNotepadWindow(res);
}

function openNotepadSaveAsModal(meta) {
  document.getElementById('saveas-win-id').value = meta.id;
  const sel = document.getElementById('saveas-share');
  sel.innerHTML = '';
  const shares = (INITIAL_FDATA && INITIAL_FDATA.shares) || [{ key: 'home', label: `Home (${CUR_USER})` }, { key: 'public', label: 'Public' }];
  shares.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s.key;
    opt.textContent = s.label;
    sel.appendChild(opt);
  });
  const st = meta.npState;
  if (st.share) sel.value = st.share;
  document.getElementById('saveas-path').value = st.rel || (st.name === t('np_untitled') ? 'notes.txt' : st.name);
  openModal('modal-saveas');
}

async function submitNotepadSaveAs(e) {
  e.preventDefault();
  const winId = document.getElementById('saveas-win-id').value;
  const meta = windowsRegistry.get(winId);
  if (!meta || !meta.npState) { closeModal('modal-saveas'); return; }
  const share = document.getElementById('saveas-share').value;
  let rel = document.getElementById('saveas-path').value.trim();
  if (!rel) return;
  closeModal('modal-saveas');
  meta.npState.share = share;
  meta.npState.rel = rel;
  await meta.npState.saveCurrent();
}

function triggerOpenNotepadSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || selList[0].is_dir) return;
  hideContextMenus();
  openNotepadWithFile(meta.explorerState.data.current_share || 'home', selList[0].rel, selList[0].name);
}

/* ==================== WIREGUARD USER & QR HELPERS ==================== */


function copyWgModalConf() {
  const txt = document.getElementById('wg-qr-conf').textContent;
  navigator.clipboard?.writeText(txt).then(() => showToast('Config copied / Copiée', 'ok'));
}





/* ==================== UNIFIED ADMIN HUB (AJAX, PERSISTENT WINDOW) ==================== */




async function runAppUpdate(meta) {
  if (!confirm('Installer la mise à jour maintenant ? L\'interface va se recharger.')) return;
  const busy = meta && meta.bodyEl.querySelector('.admin-busy-bar');
  if (busy) busy.style.display = 'block';
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'do_update');
    const r = await fetch('/', { method: 'POST', body: fd });
    const j = await r.json();
    if (j.ok) {
      showToast(j.message || 'Mise à jour installée !', 'ok');
      setTimeout(() => window.location.reload(), 2500);
    } else {
      showToast(j.error || 'Erreur mise à jour', 'err');
      if (busy) busy.style.display = 'none';
    }
  } catch (e) {
    showToast('Redémarrage du service en cours...', 'ok');
    setTimeout(() => window.location.reload(), 3000);
  }
}



async function submitAdminAction(payloadObj) {
  const meta = Array.from(windowsRegistry.values()).find(m => m.type === 'admin');
  const busy = meta && meta.bodyEl.querySelector('.admin-busy-bar');
  if (busy) busy.style.display = 'block';
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    for (const [k, v] of Object.entries(payloadObj)) {
      if (Array.isArray(v)) {
        v.forEach(item => fd.append(k + '[]', item));
      } else {
        fd.append(k, v);
      }
    }
    const resp = await fetch('/', { method: 'POST', body: fd });
    const res = await resp.json();
    if (res.status) adminStatusData = res.status;
    if (res.ok) {
      showToast(res.message || 'OK', 'ok');
    } else {
      showToast(res.error || 'Error', 'err');
    }
    if (meta) renderAdminHub(meta);
    reloadAllExplorerWindows();
  } catch (e) {
    showToast('Network error', 'err');
  } finally {
    if (busy) busy.style.display = 'none';
  }
}

function handleAdminForm(e, formEl) {
  e.preventDefault();
  const payload = {};
  const fd = new FormData(formEl);
  for (const [k, v] of fd.entries()) {
    if (k.endsWith('[]')) {
      const cleanK = k.slice(0, -2);
      if (!payload[cleanK]) payload[cleanK] = [];
      payload[cleanK].push(v);
    } else {
      payload[k] = v;
    }
  }
  submitAdminAction(payload);
}



function pickDataMountPath(pathStr) {
  const inp = document.getElementById('inp-admin-data-dir');
  if (inp) { inp.value = pathStr; inp.focus(); }
}
function pickBackupMountPath(pathStr) {
  const inp = document.getElementById('inp-admin-backup-dir');
  if (inp) { inp.value = pathStr; inp.focus(); }
}
function openExplorerWindow(initialShare = 'home', initialPath = '', initialTitle = null, useInitialCache = false) {
  const title = initialTitle || (initialPath ? initialPath.split('/').pop() : (initialShare === 'public' ? 'Public' : `Home (${CUR_USER})`));
  const meta = createOSWindow({
    title: `${t('desk_explorer')} — ${title}`,
    icon: '📁',
    width: 960,
    height: 610,
    type: 'explorer'
  });

  const tpl = document.getElementById('tpl-explorer-body');
  meta.bodyEl.appendChild(tpl.content.cloneNode(true));
  applyTranslations(meta.el);

  const firstTabId = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  const state = {
    tabs: [{ id: firstTabId, share: initialShare, path: initialPath, title }],
    activeTabId: firstTabId,
    data: useInitialCache ? INITIAL_FDATA : { current_share: initialShare, rel_path: initialPath, entries: [] },
    renderedEntries: [],
    selectedRels: new Set(),
    lastSelectedIndex: -1,
    sortField: localStorage.getItem('win_explorer_sort_field') || 'name',
    sortDir: localStorage.getItem('win_explorer_sort_dir') || 'asc',
    viewMode: localStorage.getItem('win_explorer_view') || 'list'
  };
  meta.explorerState = state;

  bindExplorerWindowEvents(meta);
  setWindowExplorerView(meta, state.viewMode);

  if (useInitialCache) renderExplorerWindow(meta, INITIAL_FDATA);
  else navigateExplorerWindowTab(meta, firstTabId, initialShare, initialPath);
  return meta;
}

function bindExplorerWindowEvents(meta) {
  const b = meta.bodyEl;
  const st = meta.explorerState;

  b.querySelector('.new-tab-btn').onclick = () => {
    const tid = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
    st.tabs.push({ id: tid, share: 'home', path: '', title: `Home (${CUR_USER})` });
    st.activeTabId = tid;
    navigateExplorerWindowTab(meta, tid, 'home', '');
  };

  b.querySelector('.act-mkdir').onclick = () => { focusOSWindow(meta.id); openModal('modal-mkdir'); };
  b.querySelector('.act-up-files').onclick = () => { pickerTargetWinId = meta.id; document.getElementById('picker-files').click(); };
  b.querySelector('.act-up-folder').onclick = () => { pickerTargetWinId = meta.id; document.getElementById('picker-folder').click(); };
  b.querySelector('.act-cut').onclick = () => { focusOSWindow(meta.id); triggerClipboard('cut'); };
  b.querySelector('.act-copy').onclick = () => { focusOSWindow(meta.id); triggerClipboard('copy'); };
  b.querySelector('.act-paste').onclick = () => { focusOSWindow(meta.id); triggerPaste(); };
  b.querySelector('.act-rename').onclick = () => { focusOSWindow(meta.id); triggerRenameSelected(); };
  b.querySelector('.act-pin').onclick = () => { focusOSWindow(meta.id); triggerPinSelected(); };
  b.querySelector('.act-download').onclick = () => { focusOSWindow(meta.id); triggerDownloadSelected(); };
  b.querySelector('.act-delete').onclick = () => { focusOSWindow(meta.id); triggerDeleteSelected(); };

  b.querySelector('.act-sel-all').onclick = () => { focusOSWindow(meta.id); selectAllItemsInWindow(meta); };
  b.querySelector('.act-view-list').onclick = () => setWindowExplorerView(meta, 'list');
  b.querySelector('.act-view-grid').onclick = () => setWindowExplorerView(meta, 'grid');
  b.querySelector('.act-reload').onclick = () => reloadExplorerWindow(meta);

  b.querySelector('.act-nav-up').onclick = () => {
    const rel = st.data.rel_path || '';
    if (!rel) return;
    const parts = rel.split('/');
    parts.pop();
    navigateExplorerWindowTab(meta, st.activeTabId, st.data.current_share, parts.join('/'));
  };

  b.querySelector('.filter-input').oninput = (e) => {
    const term = e.target.value.trim().toLowerCase();
    b.querySelectorAll('.explorer-item').forEach(el => {
      el.style.display = el.dataset.name.toLowerCase().includes(term) ? '' : 'none';
    });
  };

  b.querySelector('.chk-select-all').onchange = (e) => {
    if (e.target.checked) selectAllItemsInWindow(meta);
    else clearSelectionInWindow(meta);
  };

  b.querySelectorAll('th.sortable').forEach(th => {
    th.onclick = () => {
      const f = th.dataset.sort;
      if (st.sortField === f) st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
      else { st.sortField = f; st.sortDir = (f === 'mtime' || f === 'size') ? 'desc' : 'asc'; }
      localStorage.setItem('win_explorer_sort_field', st.sortField);
      localStorage.setItem('win_explorer_sort_dir', st.sortDir);
      renderExplorerWindow(meta, st.data);
    };
  });

  const mainArea = b.querySelector('.explorer-dropzone');
  mainArea.oncontextmenu = (e) => {
    if (e.target.closest('.explorer-item')) return;
    e.preventDefault();
    focusOSWindow(meta.id);
    clearSelectionInWindow(meta);
    const menu = document.getElementById('win-bg-ctx-menu');
    const cb = getClipboard();
    const hasCb = cb && cb.items && cb.items.length > 0;
    const bgPaste = document.getElementById('bg-ctx-paste');
    bgPaste.style.opacity = hasCb ? '1' : '0.4';
    bgPaste.style.pointerEvents = hasCb ? 'auto' : 'none';
    menu.style.display = 'block';
    menu.style.left = Math.min(e.clientX, window.innerWidth - 260) + 'px';
    menu.style.top = Math.min(e.clientY, window.innerHeight - 170) + 'px';
  };

  bindInternalDropTarget(mainArea, () => ({
    dstShare: st.data.current_share || 'home',
    dstRel: st.data.rel_path || ''
  }));

  let dragCounter = 0;
  mainArea.addEventListener('dragenter', (e) => {
    if (internalDragItems) return;
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
    dragCounter++;
    mainArea.classList.add('drag-over');
  });
  mainArea.addEventListener('dragover', (e) => {
    if (internalDragItems) return;
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    e.preventDefault();
  });
  mainArea.addEventListener('dragleave', (e) => {
    if (internalDragItems) return;
    e.preventDefault();
    dragCounter--;
    if (dragCounter <= 0) { dragCounter = 0; mainArea.classList.remove('drag-over'); }
  });
  mainArea.addEventListener('drop', async (e) => {
    if (internalDragItems) return;
    e.preventDefault();
    dragCounter = 0;
    mainArea.classList.remove('drag-over');
    focusOSWindow(meta.id);

    const items = e.dataTransfer?.items;
    const queue = [];
    if (items && items.length > 0 && items[0].webkitGetAsEntry) {
      for (let i = 0; i < items.length; i++) {
        const entry = items[i].webkitGetAsEntry();
        if (entry) await traverseEntry(entry, '', queue);
      }
    } else if (e.dataTransfer?.files) {
      for (const f of e.dataTransfer.files) queue.push({ file: f, relPath: f.name });
    }
    if (queue.length > 0) await uploadQueueToWindow(meta, queue);
  });

  const scrollArea = b.querySelector('.files-scroll-area');
  const lasso = document.getElementById('lasso-box');
  let isLasso = false, sx = 0, sy = 0, initSel = new Set();

  scrollArea.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (e.target.closest('.explorer-item') || e.target.closest('th') || e.target.closest('input') || e.target.closest('a')) return;
    hideContextMenus();
    isLasso = true;
    sx = e.clientX;
    sy = e.clientY;
    if (e.ctrlKey || e.metaKey) initSel = new Set(st.selectedRels);
    else { st.selectedRels.clear(); initSel = new Set(); syncWindowSelectionUI(meta); }

    lasso.style.left = sx + 'px';
    lasso.style.top = sy + 'px';
    lasso.style.width = '0px';
    lasso.style.height = '0px';
    lasso.style.display = 'block';
  });

  const onLassoMove = (e) => {
    if (!isLasso) return;
    const left = Math.min(sx, e.clientX);
    const top = Math.min(sy, e.clientY);
    const width = Math.abs(e.clientX - sx);
    const height = Math.abs(e.clientY - sy);
    lasso.style.left = left + 'px';
    lasso.style.top = top + 'px';
    lasso.style.width = width + 'px';
    lasso.style.height = height + 'px';
    if (width < 4 && height < 4) return;

    const nextSel = new Set(initSel);
    const isGrid = b.querySelector('.view-grid').classList.contains('active');
    const selector = isGrid ? '.view-grid .explorer-item' : '.explorer-tbody .explorer-item';
    b.querySelectorAll(selector).forEach(el => {
      if (el.style.display === 'none') return;
      const r = el.getBoundingClientRect();
      if (!(r.right < left || r.left > left + width || r.bottom < top || r.top > top + height)) {
        nextSel.add(el.dataset.rel);
      }
    });
    st.selectedRels = nextSel;
    syncWindowSelectionUI(meta);
  };
  const onLassoUp = () => {
    if (isLasso) { isLasso = false; lasso.style.display = 'none'; }
  };
  window.addEventListener('mousemove', onLassoMove);
  window.addEventListener('mouseup', onLassoUp);
  meta.cleanups.push(() => {
    window.removeEventListener('mousemove', onLassoMove);
    window.removeEventListener('mouseup', onLassoUp);
  });
}

function renderExplorerTabsInWindow(meta) {
  const st = meta.explorerState;
  const strip = meta.bodyEl.querySelector('.exp-tabs-strip');
  strip.innerHTML = '';

  st.tabs.forEach((tab, idx) => {
    const btn = document.createElement('div');
    btn.className = 'win-tab' + (tab.id === st.activeTabId ? ' active' : '');
    btn.title = tab.title;
    btn.onclick = () => {
      st.activeTabId = tab.id;
      navigateExplorerWindowTab(meta, tab.id, tab.share, tab.path);
    };

    const lbl = document.createElement('span');
    lbl.className = 'win-tab-title';
    lbl.textContent = '📁 ' + tab.title;
    btn.appendChild(lbl);

    if (st.tabs.length > 1) {
      const closeBtn = document.createElement('button');
      closeBtn.type = 'button';
      closeBtn.className = 'tab-close-btn';
      closeBtn.textContent = '×';
      closeBtn.onclick = (e) => {
        e.stopPropagation();
        st.tabs.splice(idx, 1);
        if (st.activeTabId === tab.id) {
          const nxt = st.tabs[Math.max(0, idx - 1)];
          st.activeTabId = nxt.id;
          navigateExplorerWindowTab(meta, nxt.id, nxt.share, nxt.path);
        } else {
          renderExplorerTabsInWindow(meta);
        }
      };
      btn.appendChild(closeBtn);
    }
    strip.appendChild(btn);
  });
}

async function navigateExplorerWindowTab(meta, tabId, share, path) {
  try {
    const resp = await fetch(`/?ajax_list=1&share=${encodeURIComponent(share)}&path=${encodeURIComponent(path)}`);
    const res = await resp.json();
    if (!res.ok) { showAjaxError(res.error || 'Error'); return; }
    const st = meta.explorerState;
    const tab = st.tabs.find(t => t.id === tabId);
    const shortTitle = res.rel_path ? res.rel_path.split('/').pop() : res.current_label;
    if (tab) {
      tab.share = res.current_share;
      tab.path = res.rel_path;
      tab.title = shortTitle;
    }
    if (tabId === st.activeTabId) {
      st.data = res;
      meta.titleEl.textContent = `${t('desk_explorer')} — ${shortTitle}`;
      meta.taskLabelEl.textContent = `${t('desk_explorer')} — ${shortTitle}`;
      renderExplorerTabsInWindow(meta);
      renderExplorerWindow(meta, res);
    }
  } catch (e) {
    showAjaxError('Network error');
  }
}

function reloadExplorerWindow(meta) {
  const st = meta.explorerState;
  const tab = st.tabs.find(t => t.id === st.activeTabId) || st.tabs[0];
  navigateExplorerWindowTab(meta, tab.id, tab.share, tab.path);
}

function reloadAllExplorerWindows() {
  windowsRegistry.forEach(m => { if (m.type === 'explorer') reloadExplorerWindow(m); });
}

function renderExplorerWindow(meta, fdata) {
  const st = meta.explorerState;
  const b = meta.bodyEl;
  st.selectedRels.clear();
  st.lastSelectedIndex = -1;
  b.querySelector('.filter-input').value = '';
  applyTranslations(b);

  const curShare = fdata.current_share || 'home';
  const relPath = fdata.rel_path || '';

  ['name', 'owner', 'mtime', 'type', 'size'].forEach(col => {
    const th = b.querySelector(`th[data-sort="${col}"]`);
    const ind = b.querySelector(`.sort-ind-${col}`);
    if (!th || !ind) return;
    if (col === st.sortField) {
      th.classList.add('sort-active');
      ind.textContent = st.sortDir === 'asc' ? '▲' : '▼';
    } else {
      th.classList.remove('sort-active');
      ind.textContent = '';
    }
  });

  const mult = st.sortDir === 'asc' ? 1 : -1;
  const entries = [...(fdata.entries || [])].sort((a, bItem) => {
    if (a.is_dir !== bItem.is_dir) return a.is_dir ? -1 : 1;
    let cmp = 0;
    if (st.sortField === 'name') cmp = a.name.localeCompare(bItem.name, currentLang, { numeric: true, sensitivity: 'base' });
    else if (st.sortField === 'owner') cmp = (a.owner || '').localeCompare(bItem.owner || '', currentLang, { sensitivity: 'base' });
    else if (st.sortField === 'mtime') cmp = (a.mtime_ts || 0) - (bItem.mtime_ts || 0);
    else if (st.sortField === 'type') cmp = (a.ext || '').localeCompare(bItem.ext || '', currentLang, { sensitivity: 'base' });
    else if (st.sortField === 'size') cmp = (a.size || 0) - (bItem.size || 0);
    return cmp * mult;
  });
  st.renderedEntries = entries;

  b.querySelector('.drop-target-label').textContent = `→ ${fdata.current_label}${relPath ? '/' + relPath : ''}`;
  b.querySelector('.act-nav-up').disabled = !relPath;

  const addr = b.querySelector('.address-box');
  addr.innerHTML = '<span>💻</span>';
  const hostLink = document.createElement('a');
  hostLink.textContent = HOSTNAME;
  hostLink.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, '');
  bindInternalDropTarget(hostLink, () => ({ dstShare: curShare, dstRel: '' }));
  addr.appendChild(hostLink);

  addr.insertAdjacentHTML('beforeend', '<span style="color:var(--win-muted)">›</span>');
  const rootLink = document.createElement('a');
  rootLink.innerHTML = `<strong>${escHtml(fdata.current_label || curShare)}</strong>`;
  rootLink.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, '');
  bindInternalDropTarget(rootLink, () => ({ dstShare: curShare, dstRel: '' }));
  addr.appendChild(rootLink);

  let acc = '';
  relPath.split('/').filter(Boolean).forEach(part => {
    acc = acc ? `${acc}/${part}` : part;
    const targetRel = acc;
    addr.insertAdjacentHTML('beforeend', '<span style="color:var(--win-muted)">›</span>');
    const segLink = document.createElement('a');
    segLink.textContent = part;
    segLink.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, targetRel);
    bindInternalDropTarget(segLink, () => ({ dstShare: curShare, dstRel: targetRel }));
    addr.appendChild(segLink);
  });

  const sb = b.querySelector('.shares-sidebar-list');
  sb.innerHTML = '';
  (fdata.shares || []).forEach(sh => {
    const isAct = curShare === sh.key && !relPath;
    const ico = sh.key === 'home' ? '🏠' : (sh.key === 'public' ? '🌐' : '👥');
    const a = document.createElement('a');
    a.className = 'side-item' + (isAct ? ' active' : '');
    a.innerHTML = `<div class="side-item-left"><span>${ico}</span><span>${escHtml(sh.label)}</span></div>`;
    a.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, sh.key, '');
    a.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); openExplorerWindow(sh.key, '', sh.label); } };
    bindInternalDropTarget(a, () => ({ dstShare: sh.key, dstRel: '' }));
    sb.appendChild(a);
  });

  renderQuickAccessInWindow(meta);

  const uUsedKb = (fdata.user_quota && fdata.user_quota.used_kb) || 0;
  const uHardKb = (fdata.user_quota && fdata.user_quota.hard_kb) || 0;
  const uUsedGb = (uUsedKb / 1048576).toFixed(2);
  const qTextEl = b.querySelector('.sidebar-quota-text');
  const qBarEl = b.querySelector('.sidebar-quota-bar');
  const qFillEl = b.querySelector('.sidebar-quota-fill');
  if (uHardKb > 0) {
    const uHardGb = Math.round(uHardKb / 1048576);
    const pct = Math.min(100, Math.round((uUsedKb / uHardKb) * 100));
    qTextEl.textContent = `${uUsedGb} / ${uHardGb} GB (${pct}%)`;
    qBarEl.style.display = 'block';
    qBarEl.className = 'bar sidebar-quota-bar ' + (pct >= 95 ? 'crit' : (pct >= 80 ? 'warn' : ''));
    qFillEl.style.width = pct + '%';
  } else {
    qTextEl.textContent = `${uUsedGb} GB / ${t('unlimited')}`;
    qBarEl.style.display = 'none';
  }

  const tbody = b.querySelector('.explorer-tbody');
  const grid = b.querySelector('.view-grid');
  tbody.innerHTML = '';
  grid.innerHTML = '';

  if (relPath) {
    const pParts = relPath.split('/');
    pParts.pop();
    const pRel = pParts.join('/');
    const trUp = document.createElement('tr');
    trUp.className = 'file-row';
    trUp.innerHTML = `<td></td><td colspan="5"><div class="item-name-cell"><span>⬆️</span><a>${escHtml(t('parent_dir'))}</a></div></td>`;
    const goUp = () => navigateExplorerWindowTab(meta, st.activeTabId, curShare, pRel);
    trUp.ondblclick = goUp;
    trUp.querySelector('a').onclick = (e) => { e.stopPropagation(); goUp(); };
    bindInternalDropTarget(trUp, () => ({ dstShare: curShare, dstRel: pRel }));
    tbody.appendChild(trUp);
  }

  entries.forEach((ent, idx) => {
    const ico = getFileIcon(ent.name, ent.is_dir);
    const typeLabel = ent.is_dir ? t('dir_type') : `${t('file_type')} ${ent.ext}`;
    const sizeLabel = ent.is_dir ? '—' : formatBytes(ent.size);

    const tr = document.createElement('tr');
    tr.className = 'file-row explorer-item';
    tr.dataset.idx = idx;
    tr.dataset.rel = ent.rel;
    tr.dataset.name = ent.name;
    tr.dataset.isdir = ent.is_dir ? '1' : '0';

    tr.innerHTML = `
      <td style="text-align:center"><input type="checkbox" class="row-chk"></td>
      <td><div class="item-name-cell"><span>${ico}</span><a>${escHtml(ent.name)}</a></div></td>
      <td style="color:var(--win-muted)">👤 ${escHtml(ent.owner || '-')}</td>
      <td style="color:var(--win-muted)">${escHtml(ent.mtime)}</td>
      <td style="color:var(--win-muted)">${escHtml(typeLabel)}</td>
      <td style="color:var(--win-muted)">${escHtml(sizeLabel)}</td>
    `;
    bindItemRowEvents(meta, tr, ent, idx);
    tbody.appendChild(tr);

    const card = document.createElement('div');
    card.className = 'grid-card explorer-item';
    card.dataset.idx = idx;
    card.dataset.rel = ent.rel;
    card.dataset.name = ent.name;
    card.dataset.isdir = ent.is_dir ? '1' : '0';
    card.title = `${ent.name}\n${t('col_owner')}: ${ent.owner}\n${t('col_size')}: ${sizeLabel}`;
    card.innerHTML = `<div class="big-ico">${ico}</div><div class="grid-lbl">${escHtml(ent.name)}</div>`;
    bindItemRowEvents(meta, card, ent, idx);
    grid.appendChild(card);
  });

  if (!entries.length && !relPath) {
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:var(--win-muted);padding:34px">${escHtml(t('empty_dir'))}</td></tr>`;
  }

  syncWindowSelectionUI(meta);
}

function bindItemRowEvents(meta, el, ent, idx) {
  const st = meta.explorerState;
  const curShare = st.data.current_share || 'home';
  const chk = el.querySelector('.row-chk');
  const link = el.querySelector('a');

  el.draggable = true;
  el.addEventListener('dragstart', (e) => {
    focusOSWindow(meta.id);
    if (!st.selectedRels.has(ent.rel)) {
      st.selectedRels.clear();
      st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
      syncWindowSelectionUI(meta);
    }
    const items = getWindowSelectedList(meta);
    internalDragItems = {
      srcWinId: meta.id,
      srcShare: curShare,
      items
    };
    e.dataTransfer.effectAllowed = 'copyMove';
    e.dataTransfer.setData('text/plain', JSON.stringify(internalDragItems));
  });
  el.addEventListener('dragend', () => {
    internalDragItems = null;
    document.querySelectorAll('.internal-drop-target').forEach(x => x.classList.remove('internal-drop-target'));
    document.getElementById('desktop-area').classList.remove('desktop-drop-active');
  });

  if (ent.is_dir) {
    bindInternalDropTarget(el, () => ({
      dstShare: curShare,
      dstRel: ent.rel
    }));
  }

  const openAction = () => {
    if (ent.is_dir) navigateExplorerWindowTab(meta, st.activeTabId, curShare, ent.rel);
    else if (isTxtFile(ent.name) || (window.isEpubFile && window.isEpubFile(ent.name))) openNotepadWithFile(curShare, ent.rel, ent.name);
    else if (isPreviewable(ent.name)) openViewerWindow(curShare, ent.rel, ent.name);
    else window.location.href = `/?share=${encodeURIComponent(curShare)}&download_file=${encodeURIComponent(ent.rel)}`;
  };

  if (link) {
    link.onclick = (e) => { e.preventDefault(); e.stopPropagation(); openAction(); };
    link.onauxclick = (e) => {
      if (e.button === 1 && ent.is_dir) { e.preventDefault(); openExplorerWindow(curShare, ent.rel, ent.name); }
    };
  }

  if (chk) {
    chk.onclick = (e) => {
      e.stopPropagation();
      focusOSWindow(meta.id);
      if (chk.checked) st.selectedRels.add(ent.rel);
      else st.selectedRels.delete(ent.rel);
      st.lastSelectedIndex = idx;
      syncWindowSelectionUI(meta);
    };
  }

  el.onclick = (e) => {
    if (e.target.closest('a') || e.target.closest('input')) return;
    focusOSWindow(meta.id);
    if (e.shiftKey && st.lastSelectedIndex >= 0) {
      const start = Math.min(st.lastSelectedIndex, idx);
      const end = Math.max(st.lastSelectedIndex, idx);
      if (!e.ctrlKey && !e.metaKey) st.selectedRels.clear();
      for (let i = start; i <= end; i++) {
        if (st.renderedEntries[i]) st.selectedRels.add(st.renderedEntries[i].rel);
      }
    } else if (e.ctrlKey || e.metaKey) {
      if (st.selectedRels.has(ent.rel)) st.selectedRels.delete(ent.rel);
      else st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
    } else {
      st.selectedRels.clear();
      st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
    }
    syncWindowSelectionUI(meta);
  };

  el.ondblclick = (e) => {
    if (e.target.closest('input')) return;
    openAction();
  };

  el.oncontextmenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    focusOSWindow(meta.id);
    if (!st.selectedRels.has(ent.rel)) {
      st.selectedRels.clear();
      st.selectedRels.add(ent.rel);
      st.lastSelectedIndex = idx;
      syncWindowSelectionUI(meta);
    }
    showItemContextMenu(e.clientX, e.clientY, meta);
  };
}

function bindInternalDropTarget(el, getTargetFn) {
  el.addEventListener('dragover', (e) => {
    if (!internalDragItems) return;
    const tgt = getTargetFn();
    if (internalDragItems.srcShare === tgt.dstShare) {
      const invalid = internalDragItems.items.some(it =>
        it.rel === tgt.dstRel || (it.is_dir && tgt.dstRel.startsWith(it.rel + '/'))
      );
      if (invalid) return;
    }
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = e.ctrlKey ? 'copy' : 'move';
    el.classList.add('internal-drop-target');
  });

  el.addEventListener('dragleave', (e) => {
    if (!el.contains(e.relatedTarget)) el.classList.remove('internal-drop-target');
  });

  el.addEventListener('drop', async (e) => {
    el.classList.remove('internal-drop-target');
    if (!internalDragItems) return;
    e.preventDefault();
    e.stopPropagation();

    const dragData = internalDragItems;
    internalDragItems = null;
    const tgt = getTargetFn();
    const opMode = e.ctrlKey ? 'copy' : 'cut';

    if (dragData.srcShare === tgt.dstShare) {
      const sameDir = dragData.items.every(it => {
        const parent = it.rel.includes('/') ? it.rel.slice(0, it.rel.lastIndexOf('/')) : '';
        return parent === tgt.dstRel;
      });
      if (sameDir && opMode === 'cut') return;
    }

    for (const item of dragData.items) {
      const res = await postExplorerAction({
        action: 'ajax_paste',
        cb_mode: opMode,
        src_share: dragData.srcShare,
        src_rel: item.rel,
        dst_share: tgt.dstShare,
        dst_path: tgt.dstRel
      });
      if (!res.ok) { showAjaxError(res.error || 'Error'); break; }
    }
    reloadAllExplorerWindows();
  });
}

function getWindowSelectedList(meta) {
  const st = meta.explorerState;
  return (st.renderedEntries || []).filter(e => st.selectedRels.has(e.rel));
}

function syncWindowSelectionUI(meta) {
  const st = meta.explorerState;
  const b = meta.bodyEl;
  const cb = getClipboard();
  const hasCb = cb && cb.items && cb.items.length > 0;
  const curShare = st.data.current_share || 'home';
  const cutSet = new Set((cb && cb.mode === 'cut' && cb.share === curShare) ? cb.items.map(i => i.rel) : []);

  b.querySelectorAll('.explorer-item').forEach(el => {
    const rel = el.dataset.rel;
    const isSel = st.selectedRels.has(rel);
    el.classList.toggle('selected', isSel);
    el.classList.toggle('cut-ghost', cutSet.has(rel));
    const chk = el.querySelector('.row-chk');
    if (chk) chk.checked = isSel;
  });

  const selList = getWindowSelectedList(meta);
  const count = selList.length;
  const totalCount = (st.renderedEntries || []).length;

  const chkAll = b.querySelector('.chk-select-all');
  if (chkAll) {
    chkAll.checked = totalCount > 0 && count === totalCount;
    chkAll.indeterminate = count > 0 && count < totalCount;
  }

  b.querySelector('.act-cut').disabled = count === 0;
  b.querySelector('.act-copy').disabled = count === 0;
  b.querySelector('.act-delete').disabled = count === 0;
  b.querySelector('.act-rename').disabled = count !== 1;
  b.querySelector('.act-download').disabled = !(count === 1 && !selList[0].is_dir);
  b.querySelector('.act-pin').disabled = !selList.some(x => x.is_dir);

  const btnPaste = b.querySelector('.act-paste');
  btnPaste.disabled = !hasCb;
  btnPaste.classList.toggle('paste-ready', hasCb);

  let statusTxt = `${totalCount} ${t('items_cnt')}`;
  if (count > 0) {
    const filesOnly = selList.filter(x => !x.is_dir);
    const bytesSum = filesOnly.reduce((acc, x) => acc + (x.size || 0), 0);
    statusTxt += `  |  ${count} ${count > 1 ? t('selected_many') : t('selected_one')}`;
    if (bytesSum > 0) statusTxt += ` (${formatBytes(bytesSum)})`;
  }
  b.querySelector('.status-count').textContent = statusTxt;
  b.querySelector('.clipboard-status').textContent = hasCb
    ? `📋 ${cb.items.length} (${cb.mode === 'cut' ? t('cmd_cut') : t('cmd_copy')})`
    : t('hint_bar');
}

function selectAllItemsInWindow(meta) {
  const st = meta.explorerState;
  (st.renderedEntries || []).forEach(e => st.selectedRels.add(e.rel));
  syncWindowSelectionUI(meta);
}

function selectAllItems() {
  const meta = getActiveExplorerMeta();
  if (meta) selectAllItemsInWindow(meta);
}

function clearSelectionInWindow(meta) {
  meta.explorerState.selectedRels.clear();
  meta.explorerState.lastSelectedIndex = -1;
  syncWindowSelectionUI(meta);
}

function setWindowExplorerView(meta, mode) {
  meta.explorerState.viewMode = mode;
  localStorage.setItem('win_explorer_view', mode);
  const b = meta.bodyEl;
  const isGrid = mode === 'grid';
  b.querySelector('.view-list').style.display = isGrid ? 'none' : 'block';
  b.querySelector('.view-grid').classList.toggle('active', isGrid);
  b.querySelector('.act-view-list').classList.toggle('active-toggle', !isGrid);
  b.querySelector('.act-view-grid').classList.toggle('active-toggle', isGrid);
}

function reloadActiveExplorer() {
  const meta = getActiveExplorerMeta();
  if (meta) reloadExplorerWindow(meta);
}

function getQuickAccess() {
  try { return JSON.parse(localStorage.getItem(QA_STORAGE_KEY) || '[]'); }
  catch (e) { return []; }
}
function saveQuickAccess(list) {
  localStorage.setItem(QA_STORAGE_KEY, JSON.stringify(list));
  windowsRegistry.forEach(m => { if (m.type === 'explorer') renderQuickAccessInWindow(m); });
}
function renderQuickAccessInWindow(meta) {
  const st = meta.explorerState;
  const b = meta.bodyEl;
  const list = getQuickAccess();
  const sec = b.querySelector('.quick-access-section');
  const box = b.querySelector('.quick-access-list');
  box.innerHTML = '';
  if (!list.length) { sec.style.display = 'none'; return; }
  sec.style.display = 'block';

  list.forEach(item => {
    const isAct = st.data.current_share === item.share && (st.data.rel_path || '') === item.path;
    const row = document.createElement('div');
    row.className = 'side-item' + (isAct ? ' active' : '');
    row.title = `${item.share}/${item.path}`;
    row.innerHTML = `<div class="side-item-left"><span>📁</span><span>${escHtml(item.label)}</span></div>`;
    row.onclick = () => navigateExplorerWindowTab(meta, st.activeTabId, item.share, item.path);
    row.onauxclick = (e) => { if (e.button === 1) { e.preventDefault(); openExplorerWindow(item.share, item.path, item.label); } };
    bindInternalDropTarget(row, () => ({ dstShare: item.share, dstRel: item.path }));

    const unpin = document.createElement('button');
    unpin.type = 'button';
    unpin.className = 'unpin-btn';
    unpin.textContent = '×';
    unpin.onclick = (e) => {
      e.stopPropagation();
      saveQuickAccess(getQuickAccess().filter(x => !(x.share === item.share && x.path === item.path)));
    };
    row.appendChild(unpin);
    box.appendChild(row);
  });
}

function triggerPinSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const dirs = getWindowSelectedList(meta).filter(x => x.is_dir);
  if (!dirs.length) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  const list = getQuickAccess();
  dirs.forEach(d => {
    if (!list.some(x => x.share === curShare && x.path === d.rel)) {
      list.push({ share: curShare, path: d.rel, label: d.name });
    }
  });
  saveQuickAccess(list);
  hideContextMenus();
}

function getClipboard() {
  try { return JSON.parse(localStorage.getItem(CB_STORAGE_KEY) || 'null'); }
  catch (e) { return null; }
}
function setClipboard(data) {
  if (!data) localStorage.removeItem(CB_STORAGE_KEY);
  else localStorage.setItem(CB_STORAGE_KEY, JSON.stringify(data));
  windowsRegistry.forEach(m => { if (m.type === 'explorer') syncWindowSelectionUI(m); });
}
function triggerClipboard(mode) {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  setClipboard({
    mode,
    share: meta.explorerState.data.current_share || 'home',
    items: selList.map(x => ({ rel: x.rel, name: x.name, is_dir: x.is_dir }))
  });
  hideContextMenus();
}
async function triggerPaste() {
  hideContextMenus();
  const meta = getActiveExplorerMeta();
  const cb = getClipboard();
  if (!meta || !cb || !cb.items || !cb.items.length) return;

  const dstShare = meta.explorerState.data.current_share || 'home';
  const dstPath = meta.explorerState.data.rel_path || '';

  for (const item of cb.items) {
    const res = await postExplorerAction({
      action: 'ajax_paste',
      cb_mode: cb.mode,
      src_share: cb.share,
      src_rel: item.rel,
      dst_share: dstShare,
      dst_path: dstPath
    });
    if (!res.ok) { showAjaxError(res.error || 'Error'); break; }
  }
  if (cb.mode === 'cut') setClipboard(null);
  reloadAllExplorerWindows();
}

function showItemContextMenu(x, y, meta) {
  hideContextMenus();
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  const singleDir = selList.length === 1 && selList[0].is_dir;
  const cb = getClipboard();
  const hasCb = cb && cb.items && cb.items.length > 0;

  document.getElementById('ctx-open').style.display = selList.length === 1 ? 'flex' : 'none';
  document.getElementById('ctx-notepad').style.display = (selList.length === 1 && !selList[0].is_dir && isTextEditable(selList[0].name)) ? 'flex' : 'none';
  document.getElementById('ctx-newtab').style.display = singleDir ? 'flex' : 'none';
  document.getElementById('ctx-newwin').style.display = singleDir ? 'flex' : 'none';
  document.getElementById('ctx-pin').style.display = selList.some(i => i.is_dir) ? 'flex' : 'none';
  document.getElementById('ctx-rename').style.display = selList.length === 1 ? 'flex' : 'none';
  document.getElementById('ctx-paste').style.display = hasCb ? 'flex' : 'none';

  const menu = document.getElementById('win-ctx-menu');
  menu.style.display = 'block';
  menu.style.left = Math.min(x, window.innerWidth - 260) + 'px';
  menu.style.top = Math.min(y, window.innerHeight - 340) + 'px';
}

function hideContextMenus() {
  document.getElementById('win-ctx-menu').style.display = 'none';
  document.getElementById('win-bg-ctx-menu').style.display = 'none';
}
document.addEventListener('click', (e) => { if (!e.target.closest('.ctx-menu')) hideContextMenus(); });

function triggerOpenSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1) return;
  const item = selList[0];
  const curShare = meta.explorerState.data.current_share || 'home';
  hideContextMenus();
  if (item.is_dir) navigateExplorerWindowTab(meta, meta.explorerState.activeTabId, curShare, item.rel);
  else if (isTxtFile(item.name)) openNotepadWithFile(curShare, item.rel, item.name);
  else if (isPreviewable(item.name)) openViewerWindow(curShare, item.rel, item.name);
  else window.location.href = `/?share=${encodeURIComponent(curShare)}&download_file=${encodeURIComponent(item.rel)}`;
}
function triggerOpenNewTabSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || !selList[0].is_dir) return;
  const curShare = meta.explorerState.data.current_share || 'home';
  const tid = 'tab_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
  meta.explorerState.tabs.push({ id: tid, share: curShare, path: selList[0].rel, title: selList[0].name });
  meta.explorerState.activeTabId = tid;
  hideContextMenus();
  navigateExplorerWindowTab(meta, tid, curShare, selList[0].rel);
}
function triggerOpenNewWindowSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1 || !selList[0].is_dir) return;
  hideContextMenus();
  openExplorerWindow(meta.explorerState.data.current_share || 'home', selList[0].rel, selList[0].name);
}
function triggerDownloadSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length === 1 && !selList[0].is_dir) {
    window.location.href = `/?share=${encodeURIComponent(meta.explorerState.data.current_share || 'home')}&download_file=${encodeURIComponent(selList[0].rel)}`;
  }
}
function triggerRenameSelected() {
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (selList.length !== 1) return;
  document.getElementById('rename-item-rel').value = selList[0].rel;
  document.getElementById('inp-rename-name').value = selList[0].name;
  hideContextMenus();
  openModal('modal-rename');
}
async function triggerDeleteSelected() {
  hideContextMenus();
  const meta = getActiveExplorerMeta();
  if (!meta) return;
  const selList = getWindowSelectedList(meta);
  if (!selList.length) return;
  const msg = selList.length === 1
    ? t('confirm_del_one').replace('{name}', selList[0].name)
    : t('confirm_del_many').replace('{count}', selList.length);
  if (!confirm(msg)) return;

  const curShare = meta.explorerState.data.current_share || 'home';
  for (const item of selList) {
    const res = await postExplorerAction({ action: 'ajax_delete', share: curShare, item_rel: item.rel });
    if (!res.ok) { showAjaxError(res.error || 'Error'); break; }
  }
  reloadAllExplorerWindows();
}

async function postExplorerAction(payloadObj) {
  const fd = new FormData();
  fd.append('csrf', CSRF_TOKEN);
  for (const [k, v] of Object.entries(payloadObj)) fd.append(k, v);
  const resp = await fetch('/', { method: 'POST', body: fd });
  return await resp.json();
}
async function submitMkdir(e) {
  e.preventDefault();
  const meta = getActiveExplorerMeta();
  const name = document.getElementById('inp-mkdir-name').value.trim();
  if (!meta || !name) return;
  const res = await postExplorerAction({
    action: 'ajax_mkdir',
    share: meta.explorerState.data.current_share || 'home',
    path: meta.explorerState.data.rel_path || '',
    folder_name: name
  });
  closeModal('modal-mkdir');
  if (!res.ok) showAjaxError(res.error || 'Error');
  else reloadAllExplorerWindows();
}
async function submitRename(e) {
  e.preventDefault();
  const meta = getActiveExplorerMeta();
  const itemRel = document.getElementById('rename-item-rel').value;
  const newName = document.getElementById('inp-rename-name').value.trim();
  if (!meta || !itemRel || !newName) return;
  const res = await postExplorerAction({
    action: 'ajax_rename',
    share: meta.explorerState.data.current_share || 'home',
    item_rel: itemRel,
    new_name: newName
  });
  closeModal('modal-rename');
  if (!res.ok) showAjaxError(res.error || 'Error');
  else reloadAllExplorerWindows();
}

async function handlePickerFiles(fileList) {
  const meta = (pickerTargetWinId && windowsRegistry.get(pickerTargetWinId)) || getActiveExplorerMeta();
  if (!meta || !fileList || !fileList.length) return;
  const queue = [];
  for (const f of fileList) queue.push({ file: f, relPath: f.webkitRelativePath || f.name });
  await uploadQueueToWindow(meta, queue);
  document.getElementById('picker-files').value = '';
  document.getElementById('picker-folder').value = '';
}
function traverseEntry(entry, prefix, queue) {
  return new Promise((resolve) => {
    if (entry.isFile) {
      entry.file((file) => { queue.push({ file, relPath: prefix + file.name }); resolve(); }, () => resolve());
    } else if (entry.isDirectory) {
      const reader = entry.createReader();
      const readAll = () => {
        reader.readEntries(async (entries) => {
          if (!entries.length) { resolve(); return; }
          for (const ent of entries) await traverseEntry(ent, prefix + entry.name + '/', queue);
          readAll();
        }, () => resolve());
      };
      readAll();
    } else resolve();
  });
}
async function uploadQueueToWindow(meta, queue) {
  const b = meta.bodyEl;
  const prog = b.querySelector('.upload-progress');
  const txt = b.querySelector('.upload-status-text');
  const fill = b.querySelector('.upload-bar-fill');
  prog.style.display = 'block';

  const curShare = meta.explorerState.data.current_share || 'home';
  const curPath = meta.explorerState.data.rel_path || '';

  for (let i = 0; i < queue.length; i++) {
    const item = queue[i];
    txt.textContent = `⏳ (${i + 1}/${queue.length}) : ${item.relPath}`;
    fill.style.width = Math.round(((i + 1) / queue.length) * 100) + '%';

    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_upload');
    fd.append('share', curShare);
    fd.append('path', curPath);
    fd.append('rel_file_path', item.relPath);
    fd.append('file', item.file);

    try {
      const resp = await fetch('/', { method: 'POST', body: fd });
      const res = await resp.json();
      if (!res.ok) { showAjaxError(res.error || `Error: ${item.relPath}`); break; }
    } catch (err) {
      showAjaxError(`Network error: ${item.relPath}`);
      break;
    }
  }
  prog.style.display = 'none';
  reloadAllExplorerWindows();
}

function setExplorerTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('win_explorer_theme', theme);
  document.querySelectorAll('[data-set-theme]').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.setTheme === theme);
  });
}

async function submitOwnPasswordChange(e, formEl) {
  e.preventDefault();
  const msgEl = formEl.querySelector('.own-pass-msg');
  msgEl.style.display = 'none';
  const res = await postExplorerAction({
    action: 'ajax_change_own_pass',
    old_pass: formEl.querySelector('.inp-own-old-pass').value,
    new_pass: formEl.querySelector('.inp-own-new-pass').value,
    confirm_pass: formEl.querySelector('.inp-own-cnf-pass').value
  });
  msgEl.style.display = 'block';
  if (res.ok) {
    msgEl.style.color = 'var(--ok)';
    msgEl.textContent = t('pass_ok');
    formEl.reset();
  } else {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = '❌ ' + (res.error || 'Error');
  }
}



document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;

  if (focusedWindowId && windowsRegistry.has(focusedWindowId)) {
    const activeWin = windowsRegistry.get(focusedWindowId);
    if (activeWin.type === 'calculator' && !activeWin.el.classList.contains('minimized') && activeWin.calcHandler) {
      const k = e.key;
      if (/^[0-9+\-*/.,]$/.test(k)) { e.preventDefault(); activeWin.calcHandler(k); return; }
      if (k === 'Enter' || k === '=') { e.preventDefault(); activeWin.calcHandler('='); return; }
      if (k === 'Backspace') { e.preventDefault(); activeWin.calcHandler('bs'); return; }
      if (k === 'Escape') { e.preventDefault(); activeWin.calcHandler('c'); return; }
    }
  }

  const meta = getActiveExplorerMeta();
  if (!meta) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selectAllItemsInWindow(meta); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') { e.preventDefault(); triggerClipboard('copy'); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') { e.preventDefault(); triggerClipboard('cut'); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') { e.preventDefault(); triggerPaste(); }
  else if (e.key === 'F2') { e.preventDefault(); triggerRenameSelected(); }
  else if (e.key === 'Delete') { e.preventDefault(); triggerDeleteSelected(); }
  else if (e.key === 'Escape') { clearSelectionInWindow(meta); hideContextMenus(); }
});

function openModal(id) {
  document.getElementById(id).classList.add('open');
  const inp = document.querySelector(`#${id} input[type="text"]`);
  if (inp) { inp.focus(); inp.select(); }
}
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
function toggleDrawer(btn, drawerSlug) {
  const row = btn.closest('tr');
  const target = row.querySelector('.drawer-' + drawerSlug);
  const wasOpen = target.classList.contains('open');
  row.querySelectorAll('.drawer').forEach(d => d.classList.remove('open'));
  if (!wasOpen) target.classList.add('open');
}
function setSiblingInputVal(btn, val) {
  btn.closest('.drawer').querySelector('input[type="number"]').value = val;
}
function showAjaxError(msg) {
  const el = document.getElementById('ajax-flash');
  el.textContent = '❌ ' + msg;
  el.style.display = 'block';
  setTimeout(() => { el.style.display = 'none'; }, 5000);
}
function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 o';
  const units = ['o', 'Ko', 'Mo', 'Go', 'To'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / Math.pow(1024, i);
  return (i === 0 ? val : val.toFixed(1)) + ' ' + units[i];
}
function getFileIcon(name, isDir) {
  if (isDir) return '📁';
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (['jpg','jpeg','png','gif','webp','svg'].includes(ext)) return '🖼️';
  if (['mp4','mkv','avi','mov','webm'].includes(ext)) return '🎬';
  if (['mp3','wav','flac','ogg'].includes(ext)) return '🎵';
  if (['zip','tar','gz','7z','rar'].includes(ext)) return '📦';
  if (['pdf'].includes(ext)) return '📕';
  if (['doc','docx','odt','txt','md'].includes(ext)) return '📝';
  if (['xls','xlsx','csv','ods'].includes(ext)) return '📊';
  return '📄';
}

if (typeof createOSWindow === 'function') window.createOSWindow = createOSWindow;
if (typeof focusOSWindow === 'function') window.focusOSWindow = focusOSWindow;
if (typeof getActiveExplorerMeta === 'function') window.getActiveExplorerMeta = getActiveExplorerMeta;
if (typeof tileOpenWindows === 'function') window.tileOpenWindows = tileOpenWindows;
if (typeof openCalculatorWindow === 'function') window.openCalculatorWindow = openCalculatorWindow;
if (typeof openSettingsWindow === 'function') window.openSettingsWindow = openSettingsWindow;
if (typeof isTxtFile === 'function') window.isTxtFile = isTxtFile;
if (typeof openViewerWindow === 'function') window.openViewerWindow = openViewerWindow;
if (typeof openNotepadWindow === 'function' && !window.__notepadProLoaded) window.openNotepadWindow = openNotepadWindow;
if (typeof openNotepadFilePicker === 'function') window.openNotepadFilePicker = openNotepadFilePicker;
if (typeof openNotepadWithFile === 'function' && !window.__notepadProLoaded) window.openNotepadWithFile = openNotepadWithFile;
if (typeof openExplorerWindow === 'function') window.openExplorerWindow = openExplorerWindow;
if (typeof bindExplorerWindowEvents === 'function') window.bindExplorerWindowEvents = bindExplorerWindowEvents;
if (typeof renderExplorerTabsInWindow === 'function') window.renderExplorerTabsInWindow = renderExplorerTabsInWindow;
if (typeof navigateExplorerWindowTab === 'function') window.navigateExplorerWindowTab = navigateExplorerWindowTab;
if (typeof reloadExplorerWindow === 'function') window.reloadExplorerWindow = reloadExplorerWindow;
if (typeof reloadAllExplorerWindows === 'function') window.reloadAllExplorerWindows = reloadAllExplorerWindows;
if (typeof renderExplorerWindow === 'function') window.renderExplorerWindow = renderExplorerWindow;
if (typeof bindInternalDropTarget === 'function') window.bindInternalDropTarget = bindInternalDropTarget;
if (typeof getWindowSelectedList === 'function') window.getWindowSelectedList = getWindowSelectedList;
if (typeof syncWindowSelectionUI === 'function') window.syncWindowSelectionUI = syncWindowSelectionUI;
if (typeof selectAllItemsInWindow === 'function') window.selectAllItemsInWindow = selectAllItemsInWindow;
if (typeof clearSelectionInWindow === 'function') window.clearSelectionInWindow = clearSelectionInWindow;
if (typeof setWindowExplorerView === 'function') window.setWindowExplorerView = setWindowExplorerView;
if (typeof reloadActiveExplorer === 'function') window.reloadActiveExplorer = reloadActiveExplorer;
if (typeof getQuickAccess === 'function') window.getQuickAccess = getQuickAccess;
if (typeof saveQuickAccess === 'function') window.saveQuickAccess = saveQuickAccess;
if (typeof renderQuickAccessInWindow === 'function') window.renderQuickAccessInWindow = renderQuickAccessInWindow;
if (typeof getClipboard === 'function') window.getClipboard = getClipboard;
if (typeof setClipboard === 'function') window.setClipboard = setClipboard;
if (typeof triggerClipboard === 'function') window.triggerClipboard = triggerClipboard;
if (typeof triggerOpenNewWindowSelected === 'function') window.triggerOpenNewWindowSelected = triggerOpenNewWindowSelected;
if (typeof postExplorerAction === 'function') window.postExplorerAction = postExplorerAction;
if (typeof handlePickerFiles === 'function') window.handlePickerFiles = handlePickerFiles;
if (typeof uploadQueueToWindow === 'function') window.uploadQueueToWindow = uploadQueueToWindow;
if (typeof setExplorerTheme === 'function') window.setExplorerTheme = setExplorerTheme;
if (typeof getFileIcon === 'function') window.getFileIcon = getFileIcon;
