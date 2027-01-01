/* ============================================================================
   ISRBOX DESKTOP SHELL PRO
   - Taskbar Pinning (Apps + File/Folder Shortcuts, per-user persistence, reorder, live badges)
   - Rich Right-Click Context Menus (Desktop icons, Start tiles, Taskbar pins, Open windows, Taskbar)
   - Notification Center near Clock + Ephemeral Corner Toast Cards (Mail, Chat, Calendar, System)
   ============================================================================ */
(function () {
  const USER_KEY = (typeof CUR_USER !== 'undefined' && CUR_USER) ? CUR_USER : 'user';
  const PINS_KEY = 'isrbox_tb_pins_' + USER_KEY;
  const HIDDEN_DESK_KEY = 'isrbox_desk_hidden_apps_' + USER_KEY;
  const NOTIFS_KEY = 'isrbox_notif_history_' + USER_KEY;
  const DND_KEY = 'isrbox_notif_dnd_' + USER_KEY;

  function shT(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    return l === 'en' ? en : (l === 'es' ? (es || en) : fr);
  }

  function shEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // Central app registry: id -> { label(), winType, launch() }
  const APP_REGISTRY = {
    explorer:   { winType: 'explorer',   label: () => shT('Explorer', 'Explorateur', 'Explorador'),            launch: () => typeof openExplorerWindow === 'function' && openExplorerWindow('home', '', null) },
    public:     { winType: 'explorer',   label: () => shT('Public Share', 'Partage Public', 'Público'),        launch: () => typeof openExplorerWindow === 'function' && openExplorerWindow('public', '', 'Public') },
    store:      { winType: 'store',      label: () => shT('App Store', 'App Store', 'Tienda'),                 launch: () => typeof openAppStoreWindow === 'function' && openAppStoreWindow() },
    notepad:    { winType: 'notepad',    label: () => shT('Notepad Pro', 'Bloc-notes Pro', 'Bloc de notas'),   launch: () => typeof openNotepadWindow === 'function' && openNotepadWindow() },
    epub:       { winType: 'epub',       label: () => shT('EPUB Editor', 'Éditeur EPUB', 'Editor EPUB'),       launch: () => typeof openEpubEditor === 'function' && openEpubEditor() },
    photos:     { winType: 'photos',     label: () => shT('Photos', 'Photos', 'Fotos'),                        launch: () => typeof openPhotosWindow === 'function' && openPhotosWindow() },
    photo:      { winType: 'photo',      label: () => shT('Photo Studio', 'Éditeur Photo', 'Editor Foto'),     launch: () => typeof openPhotoEditorWindow === 'function' && openPhotoEditorWindow() },
    pdf:        { winType: 'pdf',        label: () => shT('PDF Studio', 'Éditeur PDF', 'Editor PDF'),          launch: () => typeof openPdfEditorWindow === 'function' && openPdfEditorWindow() },
    archive:    { winType: 'archive',    label: () => shT('Archiver', 'Archiveur', 'Archivador'),              launch: () => typeof openArchiveWindow === 'function' && openArchiveWindow() },
    office:     { winType: 'office',     label: () => shT('IsrBox Office', 'IsrBox Office', 'IsrBox Office'),  launch: () => typeof openOfficeWindow === 'function' && openOfficeWindow() },
    mail:       { winType: 'mail',       label: () => shT('Mail', 'Messagerie', 'Correo'),                     launch: () => typeof openMailWindow === 'function' && openMailWindow() },
    chat:       { winType: 'chat',       label: () => shT('IsrBox Chat', 'IsrBox Chat', 'IsrBox Chat'),        launch: () => typeof openChatWindow === 'function' && openChatWindow() },
    notes:      { winType: 'notes',      label: () => shT('Notes', 'Notes', 'Notas'),                            launch: () => typeof openNotesWindow === 'function' && openNotesWindow() },
    contacts:   { winType: 'contacts',   label: () => shT('Contacts', 'Contacts', 'Contactos'),                launch: () => typeof openContactsWindow === 'function' && openContactsWindow() },
    calendar:   { winType: 'calendar',   label: () => shT('Calendar', 'Calendrier', 'Calendario'),             launch: () => typeof openCalendarWindow === 'function' && openCalendarWindow() },
    firefox:    { winType: 'firefox',    label: () => 'Firefox',                                               launch: () => typeof openFirefoxWindow === 'function' && openFirefoxWindow() },
    calculator: { winType: 'calculator', label: () => shT('Calculator', 'Calculatrice', 'Calculadora'),        launch: () => typeof openCalculatorWindow === 'function' && openCalculatorWindow() },
    solitaire:  { winType: 'solitaire',  label: () => shT('Solitaire', 'Solitaire', 'Solitario'),              launch: () => typeof openSolitaireWindow === 'function' && openSolitaireWindow() },
    mines:      { winType: 'mines',      label: () => shT('Minesweeper', 'Démineur', 'Buscaminas'),            launch: () => typeof openMinesWindow === 'function' && openMinesWindow() },
    ai:         { winType: 'ai',         label: () => 'IsrBox AI',                                             launch: () => typeof openAiWindow === 'function' && openAiWindow() },
    settings:   { winType: 'settings',   label: () => shT('Settings', 'Paramètres', 'Ajustes'),                launch: () => typeof openSettingsWindow === 'function' && openSettingsWindow() },
    admin:      { winType: 'admin',      label: () => shT('Administration', 'Administration', 'Administración'), launch: () => typeof openAdminWindow === 'function' && openAdminWindow('overview') },
  };

  function getAppLabelFromDom(appId) {
    const tile = document.querySelector(`.start-app-tile[data-app-id="${CSS.escape(appId)}"] .st-lbl`);
    if (tile && tile.textContent.trim()) return tile.textContent.trim();
    const desk = document.querySelector(`.desktop-icon[data-desk-id="app:${CSS.escape(appId)}"] .d-lbl`);
    if (desk && desk.textContent.trim()) return desk.textContent.trim();
    return APP_REGISTRY[appId] ? APP_REGISTRY[appId].label() : appId;
  }

  function getAppIconHtml(appId, size = 'sm') {
    if (window.IsrIcons && typeof window.IsrIcons.hasApp === 'function' && window.IsrIcons.hasApp(appId)) {
      return window.IsrIcons.app(appId, size);
    }
    const tileIco = document.querySelector(`.start-app-tile[data-app-id="${CSS.escape(appId)}"] .st-ico`);
    return tileIco ? tileIco.innerHTML : '📦';
  }

  /* ==========================================================================
     1. TASKBAR PINNING (Apps & Shortcuts)
     ========================================================================== */
  let _tbBadges = {}; // appId -> count

  function loadTaskbarPins() {
    try {
      const raw = JSON.parse(localStorage.getItem(PINS_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      return raw.filter(p => p && (p.kind === 'app' || p.kind === 'sc') && p.id);
    } catch (_) {
      return [];
    }
  }

  function saveTaskbarPins(list) {
    try { localStorage.setItem(PINS_KEY, JSON.stringify(list)); } catch (_) {}
  }

  function isPinnedToTaskbar(pinId) {
    return loadTaskbarPins().some(p => p.id === pinId);
  }

  function pinAppToTaskbar(appId) {
    if (!appId || !APP_REGISTRY[appId]) return;
    const list = loadTaskbarPins();
    const pinId = 'app:' + appId;
    if (list.some(p => p.id === pinId)) return;
    list.push({ kind: 'app', id: pinId, appId });
    saveTaskbarPins(list);
    renderTaskbarPins();
    if (typeof showToast === 'function') {
      showToast(`📌 ${getAppLabelFromDom(appId)} — ${shT('pinned to taskbar', 'épinglé à la barre des tâches', 'anclado a la barra')}`, 'ok');
    }
  }

  function pinShortcutToTaskbar(sc) {
    if (!sc || !sc.share || !sc.rel) return;
    const list = loadTaskbarPins();
    const pinId = 'sc:' + sc.share + '::' + sc.rel;
    if (list.some(p => p.id === pinId)) return;
    list.push({ kind: 'sc', id: pinId, share: sc.share, rel: sc.rel, name: sc.name || sc.rel.split('/').pop(), is_dir: !!sc.is_dir });
    saveTaskbarPins(list);
    renderTaskbarPins();
    if (typeof showToast === 'function') {
      showToast(`📌 ${sc.name || sc.rel} — ${shT('pinned to taskbar', 'épinglé à la barre des tâches', 'anclado a la barra')}`, 'ok');
    }
  }

  function unpinFromTaskbar(pinId) {
    const list = loadTaskbarPins().filter(p => p.id !== pinId);
    saveTaskbarPins(list);
    renderTaskbarPins();
    if (typeof showToast === 'function') {
      showToast(shT('Unpinned from taskbar', 'Retiré de la barre des tâches', 'Desanclado de la barra'), 'info');
    }
  }

  function moveTaskbarPin(pinId, delta) {
    const list = loadTaskbarPins();
    const idx = list.findIndex(p => p.id === pinId);
    if (idx < 0) return;
    const next = idx + delta;
    if (next < 0 || next >= list.length) return;
    const tmp = list[idx];
    list[idx] = list[next];
    list[next] = tmp;
    saveTaskbarPins(list);
    renderTaskbarPins();
  }

  function openOrTogglePinnedApp(appId) {
    const spec = APP_REGISTRY[appId];
    if (!spec) return;
    // Check if a window of this app is already open (except explorer/public which can have multiple)
    if (appId !== 'explorer' && appId !== 'public' && typeof windowsRegistry !== 'undefined') {
      let existing = null;
      for (const m of windowsRegistry.values()) {
        if (m && m.type === spec.winType && m.el && m.el.isConnected) {
          existing = m;
          break;
        }
      }
      if (existing) {
        if (existing.el.classList.contains('minimized')) {
          existing.el.classList.remove('minimized');
          if (existing.taskBtn) existing.taskBtn.classList.remove('is-minimized');
          if (typeof focusOSWindow === 'function') focusOSWindow(existing.id);
        } else if (typeof focusedWindowId !== 'undefined' && focusedWindowId === existing.id) {
          existing.el.classList.add('minimized');
          if (existing.taskBtn) existing.taskBtn.classList.add('is-minimized');
        } else {
          if (typeof focusOSWindow === 'function') focusOSWindow(existing.id);
        }
        syncTaskbarPinsActiveState();
        return;
      }
    }
    spec.launch();
    setTimeout(syncTaskbarPinsActiveState, 60);
  }

  function openPinnedShortcut(pin) {
    if (pin.is_dir) {
      if (typeof openExplorerWindow === 'function') openExplorerWindow(pin.share, pin.rel, pin.name);
    } else if (window.isArchiveFile && window.isArchiveFile(pin.name) && typeof openArchiveWindow === 'function') {
      openArchiveWindow(pin.share, pin.rel, pin.name);
    } else if (window.isOfficeFile && window.isOfficeFile(pin.name) && typeof openOfficeWindow === 'function') {
      openOfficeWindow(pin.share, pin.rel, pin.name);
    } else if (window.isEpubFile && window.isEpubFile(pin.name) && typeof openEpubEditor === 'function') {
      openEpubEditor(pin.share, pin.rel, pin.name);
    } else if (typeof isTxtFile === 'function' && isTxtFile(pin.name) && typeof openNotepadWithFile === 'function') {
      openNotepadWithFile(pin.share, pin.rel, pin.name);
    } else if (typeof isPreviewable === 'function' && isPreviewable(pin.name) && typeof openViewerWindow === 'function') {
      openViewerWindow(pin.share, pin.rel, pin.name);
    } else {
      window.location.href = `/?share=${encodeURIComponent(pin.share)}&download_file=${encodeURIComponent(pin.rel)}`;
    }
  }

  function syncTaskbarPinsActiveState() {
    const box = document.getElementById('taskbar-pins');
    if (!box) return;
    const openTypes = new Set();
    let focusedType = '';
    if (typeof windowsRegistry !== 'undefined') {
      for (const m of windowsRegistry.values()) {
        if (m && m.el && m.el.isConnected) {
          openTypes.add(m.type);
          if (typeof focusedWindowId !== 'undefined' && m.id === focusedWindowId && !m.el.classList.contains('minimized')) {
            focusedType = m.type;
          }
        }
      }
    }
    box.querySelectorAll('.tb-pin-btn[data-pin-app]').forEach(btn => {
      const appId = btn.dataset.pinApp;
      const spec = APP_REGISTRY[appId];
      const wType = spec ? spec.winType : appId;
      btn.classList.toggle('is-open', openTypes.has(wType));
      btn.classList.toggle('is-focused', focusedType === wType);
    });
  }

  function setTaskbarPinBadge(appId, count) {
    _tbBadges[appId] = Math.max(0, parseInt(count, 10) || 0);
    const btn = document.querySelector(`.tb-pin-btn[data-pin-app="${CSS.escape(appId)}"]`);
    if (!btn) return;
    let b = btn.querySelector('.tb-pin-badge');
    const n = _tbBadges[appId];
    if (n > 0) {
      if (!b) {
        b = document.createElement('span');
        b.className = 'tb-pin-badge';
        btn.appendChild(b);
      }
      b.textContent = n > 99 ? '99+' : String(n);
    } else if (b) {
      b.remove();
    }
  }

  function renderTaskbarPins() {
    const box = document.getElementById('taskbar-pins');
    const sep = document.getElementById('taskbar-pins-sep');
    if (!box) return;
    const pins = loadTaskbarPins();
    box.innerHTML = '';
    if (!pins.length) {
      if (sep) sep.style.display = 'none';
      return;
    }
    if (sep) sep.style.display = '';
    pins.forEach((pin, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tb-pin-btn';
      btn.dataset.pinId = pin.id;
      if (pin.kind === 'app') {
        btn.dataset.pinApp = pin.appId;
        const lbl = getAppLabelFromDom(pin.appId);
        btn.title = lbl;
        btn.setAttribute('aria-label', lbl);
        btn.innerHTML = `<span class="tb-pin-ico">${getAppIconHtml(pin.appId, 'sm')}</span>`;
        btn.onclick = () => openOrTogglePinnedApp(pin.appId);
        if (_tbBadges[pin.appId] > 0) {
          const b = document.createElement('span');
          b.className = 'tb-pin-badge';
          b.textContent = _tbBadges[pin.appId] > 99 ? '99+' : String(_tbBadges[pin.appId]);
          btn.appendChild(b);
        }
      } else {
        btn.title = `${pin.name} (${pin.share})`;
        btn.setAttribute('aria-label', pin.name);
        const ico = typeof getFileIcon === 'function' ? getFileIcon(pin.name, pin.is_dir) : (pin.is_dir ? '📁' : '📄');
        btn.innerHTML = `<span class="tb-pin-ico tb-pin-file-ico">${ico}</span>`;
        btn.onclick = () => openPinnedShortcut(pin);
      }
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const items = [
          { ico: '🚀', label: shT('Open', 'Ouvrir', 'Abrir'), onClick: () => btn.click() },
          'sep',
        ];
        if (idx > 0) {
          items.push({ ico: '⬅️', label: shT('Move left', 'Déplacer à gauche', 'Mover a la izquierda'), onClick: () => moveTaskbarPin(pin.id, -1) });
        }
        if (idx < pins.length - 1) {
          items.push({ ico: '➡️', label: shT('Move right', 'Déplacer à droite', 'Mover a la derecha'), onClick: () => moveTaskbarPin(pin.id, 1) });
        }
        items.push('sep');
        items.push({ ico: '✖️', label: shT('Unpin from taskbar', 'Désépingler de la barre des tâches', 'Desanclar de la barra'), danger: true, onClick: () => unpinFromTaskbar(pin.id) });
        showShellContextMenu(e.clientX, e.clientY, items);
      });
      box.appendChild(btn);
    });
    syncTaskbarPinsActiveState();
  }

  /* ==========================================================================
     2. HIDDEN DESKTOP APPS (Per-user hide/show from Desktop while keeping in Start)
     ========================================================================== */
  function loadHiddenDeskApps() {
    try {
      const arr = JSON.parse(localStorage.getItem(HIDDEN_DESK_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveHiddenDeskApps(arr) {
    try { localStorage.setItem(HIDDEN_DESK_KEY, JSON.stringify(arr)); } catch (_) {}
  }

  function applyHiddenDeskApps() {
    const hidden = new Set(loadHiddenDeskApps());
    document.querySelectorAll('.desktop-icon[data-desk-id^="app:"]').forEach(el => {
      const appId = el.dataset.deskId.slice(4);
      el.classList.toggle('user-desk-hidden', hidden.has(appId));
    });
    if (typeof layoutDesktopIcons === 'function') layoutDesktopIcons();
  }

  function toggleDesktopAppVisibility(appId, hide) {
    const set = new Set(loadHiddenDeskApps());
    if (hide) set.add(appId);
    else set.delete(appId);
    saveHiddenDeskApps(Array.from(set));
    applyHiddenDeskApps();
    if (typeof showToast === 'function') {
      showToast(
        hide
          ? shT(`${getAppLabelFromDom(appId)} hidden from Desktop (still in Start Menu)`, `${getAppLabelFromDom(appId)} masqué du Bureau (toujours dans Démarrer)`, 'Oculto del escritorio')
          : shT(`${getAppLabelFromDom(appId)} restored to Desktop`, `${getAppLabelFromDom(appId)} réaffiché sur le Bureau`, 'Restaurado en el escritorio'),
        'info'
      );
    }
  }

  function restoreAllHiddenDeskApps() {
    saveHiddenDeskApps([]);
    applyHiddenDeskApps();
    if (typeof showToast === 'function') {
      showToast(shT('All desktop icons restored', 'Toutes les icônes du Bureau ont été réaffichées', 'Iconos restaurados'), 'ok');
    }
  }

  /* ==========================================================================
     3. DYNAMIC RIGHT-CLICK CONTEXT MENU ENGINE
     ========================================================================== */
  let _shellCtxEl = null;

  function hideShellContextMenu() {
    if (_shellCtxEl) {
      _shellCtxEl.remove();
      _shellCtxEl = null;
    }
  }

  function showShellContextMenu(x, y, items) {
    if (typeof hideContextMenus === 'function') hideContextMenus();
    hideShellContextMenu();
    const menu = document.createElement('div');
    menu.id = 'shell-ctx-menu';
    menu.className = 'ctx-menu shell-ctx-menu';
    menu.style.display = 'block';

    items.forEach(it => {
      if (it === 'sep') {
        const s = document.createElement('div');
        s.className = 'ctx-sep';
        menu.appendChild(s);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ctx-item' + (it.danger ? ' danger' : '');
      btn.innerHTML = `<span class="sh-ctx-ico">${shEsc(it.ico || '')}</span><span>${shEsc(it.label || '')}</span>`;
      btn.onclick = (ev) => {
        ev.stopPropagation();
        hideShellContextMenu();
        try { it.onClick && it.onClick(); } catch (_) {}
      };
      menu.appendChild(btn);
    });

    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - r.width - 10));
    const top = Math.max(8, Math.min(y, window.innerHeight - r.height - 10));
    menu.style.left = left + 'px';
    menu.style.top = top + 'px';
    _shellCtxEl = menu;
  }

  function minimizeAllWindows() {
    if (typeof windowsRegistry === 'undefined') return;
    for (const m of windowsRegistry.values()) {
      if (m && m.el && m.el.isConnected && !m.el.classList.contains('minimized')) {
        m.el.classList.add('minimized');
        if (m.taskBtn) m.taskBtn.classList.add('is-minimized');
      }
    }
    syncTaskbarPinsActiveState();
  }

  function bindShellContextMenus() {
    // A) Right-click on Desktop icons (Apps + Pinned File/Folder shortcuts)
    const desk = document.getElementById('desktop-area');
    if (desk) {
      desk.addEventListener('contextmenu', (e) => {
        const iconEl = e.target.closest('.desktop-icon');
        if (!iconEl) {
          // If hidden apps exist, inject a quick restore button into #desktop-ctx-menu
          const dMenu = document.getElementById('desktop-ctx-menu');
          if (dMenu) {
            let rBtn = dMenu.querySelector('.act-restore-hidden-desk');
            const hidCnt = loadHiddenDeskApps().length;
            if (hidCnt > 0) {
              if (!rBtn) {
                rBtn = document.createElement('button');
                rBtn.type = 'button';
                rBtn.className = 'ctx-item act-restore-hidden-desk';
                rBtn.onclick = () => { if (typeof hideContextMenus === 'function') hideContextMenus(); restoreAllHiddenDeskApps(); };
                dMenu.appendChild(rBtn);
              }
              rBtn.textContent = `👁️ ${shT(`Show hidden icons (${hidCnt})`, `Réafficher icônes masquées (${hidCnt})`, `Mostrar iconos ocultos (${hidCnt})`)}`;
            } else if (rBtn) {
              rBtn.remove();
            }
          }
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        const did = iconEl.dataset.deskId || '';
        if (did.startsWith('app:')) {
          const appId = did.slice(4);
          const pinned = isPinnedToTaskbar('app:' + appId);
          const items = [
            { ico: '🚀', label: shT('Open', 'Ouvrir', 'Abrir'), onClick: () => openOrTogglePinnedApp(appId) },
            pinned
              ? { ico: '✖️', label: shT('Unpin from taskbar', 'Désépingler de la barre des tâches', 'Desanclar de la barra'), onClick: () => unpinFromTaskbar('app:' + appId) }
              : { ico: '📌', label: shT('Pin to taskbar', 'Épingler à la barre des tâches', 'Anclar a la barra de tareas'), onClick: () => pinAppToTaskbar(appId) },
            'sep',
            { ico: '👁️', label: shT('Hide from Desktop', 'Masquer du Bureau', 'Ocultar del escritorio'), onClick: () => toggleDesktopAppVisibility(appId, true) },
          ];
          if (typeof resetDesktopIconPositions === 'function') {
            items.push({ ico: '📐', label: shT('Auto-arrange icons', 'Réorganiser les icônes', 'Ordenar iconos'), onClick: () => resetDesktopIconPositions() });
          }
          showShellContextMenu(e.clientX, e.clientY, items);
        } else if (did.startsWith('sc:')) {
          const rest = did.slice(3);
          const sepIdx = rest.indexOf('::');
          const share = sepIdx >= 0 ? rest.slice(0, sepIdx) : 'home';
          const rel = sepIdx >= 0 ? rest.slice(sepIdx + 2) : rest;
          const scList = typeof getDesktopShortcuts === 'function' ? getDesktopShortcuts() : [];
          const sc = scList.find(x => x.share === share && x.rel === rel) || { share, rel, name: rel.split('/').pop(), is_dir: false };
          const pinned = isPinnedToTaskbar(did);
          const parentRel = rel.includes('/') ? rel.split('/').slice(0, -1).join('/') : '';
          const items = [
            { ico: '🚀', label: shT('Open', 'Ouvrir', 'Abrir'), onClick: () => openPinnedShortcut(sc) },
            { ico: '📁', label: shT('Open containing folder', 'Ouvrir le dossier parent', 'Abrir carpeta contenedora'), onClick: () => typeof openExplorerWindow === 'function' && openExplorerWindow(share, parentRel, null) },
            pinned
              ? { ico: '✖️', label: shT('Unpin from taskbar', 'Désépingler de la barre des tâches', 'Desanclar de la barra'), onClick: () => unpinFromTaskbar(did) }
              : { ico: '📌', label: shT('Pin to taskbar', 'Épingler à la barre des tâches', 'Anclar a la barra de tareas'), onClick: () => pinShortcutToTaskbar(sc) },
            'sep',
            { ico: '🗑️', label: shT('Remove from Desktop', 'Retirer du Bureau', 'Quitar del escritorio'), danger: true, onClick: () => typeof removeDesktopShortcut === 'function' && removeDesktopShortcut(share, rel) },
          ];
          showShellContextMenu(e.clientX, e.clientY, items);
        }
      });
    }

    // B) Right-click on Start Menu App Tiles
    const startGrid = document.getElementById('start-apps-grid');
    if (startGrid) {
      startGrid.addEventListener('contextmenu', (e) => {
        const tile = e.target.closest('.start-app-tile[data-app-id]');
        if (!tile) return;
        e.preventDefault();
        e.stopPropagation();
        const appId = tile.dataset.appId;
        const pinned = isPinnedToTaskbar('app:' + appId);
        const deskEl = document.querySelector(`.desktop-icon[data-desk-id="app:${CSS.escape(appId)}"]`);
        const isHiddenOnDesk = loadHiddenDeskApps().includes(appId);
        const items = [
          { ico: '🚀', label: shT('Open', 'Ouvrir', 'Abrir'), onClick: () => { if (typeof toggleStartMenu === 'function') toggleStartMenu(false); openOrTogglePinnedApp(appId); } },
          pinned
            ? { ico: '✖️', label: shT('Unpin from taskbar', 'Désépingler de la barre des tâches', 'Desanclar de la barra'), onClick: () => unpinFromTaskbar('app:' + appId) }
            : { ico: '📌', label: shT('Pin to taskbar', 'Épingler à la barre des tâches', 'Anclar a la barra de tareas'), onClick: () => pinAppToTaskbar(appId) },
        ];
        if (deskEl) {
          items.push('sep');
          items.push(
            isHiddenOnDesk
              ? { ico: '🖥️', label: shT('Show on Desktop', 'Afficher sur le Bureau', 'Mostrar en el escritorio'), onClick: () => toggleDesktopAppVisibility(appId, false) }
              : { ico: '👁️', label: shT('Hide from Desktop', 'Masquer du Bureau', 'Ocultar del escritorio'), onClick: () => toggleDesktopAppVisibility(appId, true) }
          );
        }
        showShellContextMenu(e.clientX, e.clientY, items);
      });
    }

    // C) Right-click on Open Window Taskbar Buttons & Empty Taskbar Space
    const taskbar = document.querySelector('.taskbar');
    if (taskbar) {
      taskbar.addEventListener('contextmenu', (e) => {
        if (e.target.closest('.tb-pin-btn')) return; // handled on pin button itself
        const appBtn = e.target.closest('.taskbar-app-btn');
        e.preventDefault();
        e.stopPropagation();

        if (appBtn && typeof windowsRegistry !== 'undefined') {
          let meta = null;
          for (const m of windowsRegistry.values()) {
            if (m && m.taskBtn === appBtn) { meta = m; break; }
          }
          if (meta) {
            const isMin = meta.el.classList.contains('minimized');
            const items = [
              {
                ico: isMin ? '⬆️' : '—',
                label: isMin ? shT('Restore', 'Restaurer', 'Restaurar') : shT('Minimize', 'Réduire', 'Minimizar'),
                onClick: () => appBtn.click(),
              },
            ];
            if (APP_REGISTRY[meta.type]) {
              const pid = 'app:' + meta.type;
              items.push(
                isPinnedToTaskbar(pid)
                  ? { ico: '✖️', label: shT('Unpin from taskbar', 'Désépingler de la barre des tâches', 'Desanclar'), onClick: () => unpinFromTaskbar(pid) }
                  : { ico: '📌', label: shT('Pin to taskbar', 'Épingler à la barre des tâches', 'Anclar a la barra'), onClick: () => pinAppToTaskbar(meta.type) }
              );
            }
            items.push('sep');
            items.push({
              ico: '✕',
              label: shT('Close window', 'Fermer la fenêtre', 'Cerrar ventana'),
              danger: true,
              onClick: () => {
                const closeBtn = meta.el.querySelector('.act-close');
                if (closeBtn) closeBtn.click();
              },
            });
            showShellContextMenu(e.clientX, e.clientY, items);
            return;
          }
        }

        // Empty taskbar space right-click
        const items = [
          { ico: '🪟', label: shT('Tile open windows', 'Organiser les fenêtres (Mosaïque)', 'Organizar ventanas'), onClick: () => typeof tileOpenWindows === 'function' && tileOpenWindows() },
          { ico: '⬇️', label: shT('Show Desktop (minimize all)', 'Afficher le Bureau (tout réduire)', 'Mostrar escritorio'), onClick: minimizeAllWindows },
          'sep',
          { ico: '🔔', label: shT('Notification Center', 'Centre de notifications', 'Notificaciones'), onClick: () => toggleNotificationCenter(true) },
          { ico: '🎨', label: shT('Theme & Wallpaper', 'Thème & Fond d’écran', 'Tema y fondo'), onClick: () => typeof toggleAppearancePopover === 'function' && toggleAppearancePopover(true) },
          { ico: '⚙️', label: shT('Settings', 'Paramètres', 'Ajustes'), onClick: () => typeof openSettingsWindow === 'function' && openSettingsWindow() },
        ];
        showShellContextMenu(e.clientX, e.clientY, items);
      });
    }

    document.addEventListener('click', (e) => {
      if (!e.target.closest('#shell-ctx-menu')) hideShellContextMenu();
      if (!e.target.closest('#notif-center-panel') && !e.target.closest('#tray-notif-btn')) {
        toggleNotificationCenter(false);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideShellContextMenu();
        toggleNotificationCenter(false);
      }
    });
  }

  /* ==========================================================================
     4. NOTIFICATION CENTER + EPHEMERAL CORNER TOAST CARDS
     ========================================================================== */
  let _notifFilter = 'all';
  let _notifActionMap = new Map(); // notifId -> fn

  function isDndEnabled() {
    return localStorage.getItem(DND_KEY) === '1';
  }

  function setDndEnabled(val) {
    try { localStorage.setItem(DND_KEY, val ? '1' : '0'); } catch (_) {}
    syncNotifTrayUI();
    renderNotificationCenter();
  }

  function loadNotifs() {
    try {
      const arr = JSON.parse(localStorage.getItem(NOTIFS_KEY) || '[]');
      return Array.isArray(arr) ? arr : [];
    } catch (_) {
      return [];
    }
  }

  function saveNotifs(arr) {
    try { localStorage.setItem(NOTIFS_KEY, JSON.stringify(arr.slice(0, 40))); } catch (_) {}
  }

  function fmtNotifTime(tsMs) {
    if (!tsMs) return '';
    const d = new Date(Number(tsMs));
    if (window.IsrPrefs && typeof window.IsrPrefs.formatTime === 'function') {
      const now = new Date();
      const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
      if (sameDay) return window.IsrPrefs.formatTime(d);
      if (typeof window.IsrPrefs.formatDateTime === 'function') return window.IsrPrefs.formatDateTime(d);
    }
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function syncNotifTrayUI() {
    const btn = document.getElementById('tray-notif-btn');
    const badge = document.getElementById('tray-notif-badge');
    const dnd = isDndEnabled();
    const list = loadNotifs();
    const unread = list.filter(x => !x.read).length;
    if (btn) {
      btn.classList.toggle('is-dnd', dnd);
      btn.title = dnd
        ? shT('Notifications (Do Not Disturb ON)', 'Notifications (Ne pas déranger activé)', 'No molestar activado')
        : shT('Notifications', 'Centre de notifications', 'Notificaciones');
    }
    if (badge) {
      if (unread > 0) {
        badge.textContent = unread > 99 ? '99+' : String(unread);
        badge.style.display = 'inline-flex';
      } else {
        badge.style.display = 'none';
      }
    }
  }

  function triggerNotifAction(n) {
    if (n && _notifActionMap.has(n.id)) {
      try { _notifActionMap.get(n.id)(); } catch (_) {}
      return;
    }
    const app = (n && n.app) || 'system';
    if (APP_REGISTRY[app]) {
      openOrTogglePinnedApp(app);
    }
  }

  function showCornerToastCard(notif, durationMs = 5500) {
    const stack = document.getElementById('isr-notif-toasts');
    if (!stack) return;
    // Keep at most 3 visible ephemeral cards at once
    while (stack.children.length >= 3) {
      stack.firstElementChild.remove();
    }

    const card = document.createElement('div');
    card.className = `isr-nt-card isr-nt-${notif.level || 'info'}`;
    const icoHtml = (notif.app && APP_REGISTRY[notif.app])
      ? getAppIconHtml(notif.app, 'xs')
      : shEsc(notif.icon || '🔔');

    card.innerHTML = `
      <div class="isr-nt-ico">${icoHtml}</div>
      <div class="isr-nt-body">
        <div class="isr-nt-top">
          <strong>${shEsc(notif.title)}</strong>
          <small>${shEsc(fmtNotifTime(notif.ts))}</small>
        </div>
        ${notif.body ? `<div class="isr-nt-msg">${shEsc(notif.body)}</div>` : ''}
      </div>
      <button type="button" class="isr-nt-close" aria-label="Fermer">×</button>
      <div class="isr-nt-prog"><div class="isr-nt-prog-fill"></div></div>
    `;

    const fill = card.querySelector('.isr-nt-prog-fill');
    let remaining = durationMs;
    let startedAt = Date.now();
    let timer = null;

    const dismiss = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      card.classList.add('leaving');
      setTimeout(() => card.remove(), 220);
    };

    const startTimer = () => {
      startedAt = Date.now();
      if (fill) {
        fill.style.transition = `width ${remaining}ms linear`;
        requestAnimationFrame(() => { fill.style.width = '0%'; });
      }
      timer = setTimeout(dismiss, remaining);
    };

    const pauseTimer = () => {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      remaining = Math.max(800, remaining - (Date.now() - startedAt));
      if (fill) {
        const pct = Math.max(0, Math.min(100, (remaining / durationMs) * 100));
        fill.style.transition = 'none';
        fill.style.width = pct + '%';
      }
    };

    card.addEventListener('mouseenter', pauseTimer);
    card.addEventListener('mouseleave', startTimer);
    card.querySelector('.isr-nt-close').onclick = (e) => { e.stopPropagation(); dismiss(); };
    card.onclick = () => {
      // Mark as read on click
      const all = loadNotifs();
      const hit = all.find(x => x.id === notif.id);
      if (hit) { hit.read = true; saveNotifs(all); syncNotifTrayUI(); }
      dismiss();
      triggerNotifAction(notif);
    };

    stack.appendChild(card);
    if (fill) fill.style.width = '100%';
    requestAnimationFrame(() => {
      card.classList.add('show');
      startTimer();
    });
  }

  function pushIsrNotification(opts = {}) {
    const app = String(opts.app || 'system').toLowerCase();
    const id = 'nt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const notif = {
      id,
      app,
      icon: opts.icon || (app === 'mail' ? '📧' : (app === 'chat' ? '💬' : (app === 'calendar' ? '📅' : (app === 'notes' ? '🗒️' : '🔔')))),
      title: String(opts.title || shT('Notification', 'Notification', 'Notificación')).slice(0, 120),
      body: String(opts.body || '').slice(0, 260),
      level: opts.level || 'info',
      ts: Date.now(),
      read: false,
    };
    if (typeof opts.onClick === 'function') {
      _notifActionMap.set(id, opts.onClick);
      if (_notifActionMap.size > 60) {
        const firstK = _notifActionMap.keys().next().value;
        _notifActionMap.delete(firstK);
      }
    }

    const list = loadNotifs();
    list.unshift(notif);
    saveNotifs(list);
    syncNotifTrayUI();

    const panel = document.getElementById('notif-center-panel');
    if (panel && panel.classList.contains('open')) {
      renderNotificationCenter();
    }

    if (!isDndEnabled() && opts.silent !== true) {
      showCornerToastCard(notif, Number(opts.duration || 5500));
    }
    return notif;
  }

  function renderNotificationCenter() {
    const panel = document.getElementById('notif-center-panel');
    if (!panel) return;
    const dnd = isDndEnabled();
    const all = loadNotifs();
    const filtered = _notifFilter === 'all'
      ? all
      : all.filter(n => (_notifFilter === 'system' ? !['mail', 'chat', 'calendar', 'notes'].includes(n.app) : n.app === _notifFilter));

    const tabs = [
      { id: 'all',      lbl: shT('All', 'Tout', 'Todo') },
      { id: 'mail',     lbl: '📧 Mail' },
      { id: 'chat',     lbl: '💬 Chat' },
      { id: 'notes',    lbl: '🗒️ ' + shT('Notes', 'Notes', 'Notas') },
      { id: 'calendar', lbl: '📅 ' + shT('Cal', 'Agenda', 'Agenda') },
      { id: 'system',   lbl: '⚙️ ' + shT('System', 'Système', 'Sistema') },
    ];

    const listHtml = filtered.length
      ? filtered.map(n => {
          const icoHtml = (n.app && APP_REGISTRY[n.app]) ? getAppIconHtml(n.app, 'xs') : shEsc(n.icon || '🔔');
          return `
            <div class="nc-item ${n.read ? '' : 'unread'}" data-nid="${shEsc(n.id)}">
              <div class="nc-item-ico">${icoHtml}</div>
              <div class="nc-item-main">
                <div class="nc-item-top">
                  <strong>${shEsc(n.title)}</strong>
                  <small>${shEsc(fmtNotifTime(n.ts))}</small>
                </div>
                ${n.body ? `<div class="nc-item-body">${shEsc(n.body)}</div>` : ''}
              </div>
              <button type="button" class="nc-item-del" data-del-nid="${shEsc(n.id)}" title="${shEsc(shT('Dismiss', 'Retirer', 'Quitar'))}">×</button>
            </div>`;
        }).join('')
      : `<div class="nc-empty">
           <div style="font-size:1.7rem;margin-bottom:5px;opacity:.65">${dnd ? '🔕' : '✨'}</div>
           <div>${shEsc(dnd
             ? shT('Do Not Disturb is active', 'Mode Ne pas déranger activé', 'Modo No molestar activo')
             : shT('No notifications yet', 'Aucune notification pour le moment', 'Sin notificaciones'))}</div>
         </div>`;

    panel.innerHTML = `
      <div class="nc-head">
        <strong>🔔 ${shEsc(shT('Notifications', 'Notifications', 'Notificaciones'))}</strong>
        <div class="nc-head-acts">
          <button type="button" class="nc-act-btn ${dnd ? 'active' : ''}" data-nc-dnd title="${shEsc(shT('Do Not Disturb', 'Ne pas déranger', 'No molestar'))}">${dnd ? '🔕 ' + shT('DND On', 'NPD Actif', 'No molestar') : '🔔 ' + shT('DND', 'NPD', 'Silencio')}</button>
          ${all.length ? `<button type="button" class="nc-act-btn" data-nc-clear title="${shEsc(shT('Clear all', 'Tout effacer', 'Borrar todo'))}">🧹 ${shEsc(shT('Clear', 'Effacer', 'Borrar'))}</button>` : ''}
        </div>
      </div>
      <div class="nc-tabs">
        ${tabs.map(tb => `<button type="button" class="nc-tab ${_notifFilter === tb.id ? 'active' : ''}" data-nc-flt="${tb.id}">${shEsc(tb.lbl)}</button>`).join('')}
      </div>
      <div class="nc-list">${listHtml}</div>
    `;

    panel.querySelector('[data-nc-dnd]').onclick = () => setDndEnabled(!isDndEnabled());
    const clrBtn = panel.querySelector('[data-nc-clear]');
    if (clrBtn) {
      clrBtn.onclick = () => {
        saveNotifs([]);
        _notifActionMap.clear();
        syncNotifTrayUI();
        renderNotificationCenter();
      };
    }
    panel.querySelectorAll('[data-nc-flt]').forEach(b => {
      b.onclick = () => {
        _notifFilter = b.dataset.ncFlt;
        renderNotificationCenter();
      };
    });
    panel.querySelectorAll('[data-del-nid]').forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        const nid = b.dataset.delNid;
        saveNotifs(loadNotifs().filter(x => x.id !== nid));
        _notifActionMap.delete(nid);
        syncNotifTrayUI();
        renderNotificationCenter();
      };
    });
    panel.querySelectorAll('.nc-item').forEach(el => {
      el.onclick = () => {
        const nid = el.dataset.nid;
        const arr = loadNotifs();
        const hit = arr.find(x => x.id === nid);
        if (hit) {
          hit.read = true;
          saveNotifs(arr);
          syncNotifTrayUI();
          toggleNotificationCenter(false);
          triggerNotifAction(hit);
        }
      };
    });
  }

  function toggleNotificationCenter(forceState = null) {
    const panel = document.getElementById('notif-center-panel');
    if (!panel) return;
    const willOpen = forceState === null ? !panel.classList.contains('open') : !!forceState;
    if (willOpen) {
      if (typeof toggleStartMenu === 'function') toggleStartMenu(false);
      if (typeof toggleAppearancePopover === 'function') toggleAppearancePopover(false);
      hideShellContextMenu();
      // Mark all currently listed notifications as read when user opens center
      const arr = loadNotifs();
      let changed = false;
      arr.forEach(n => { if (!n.read) { n.read = true; changed = true; } });
      if (changed) saveNotifs(arr);
      syncNotifTrayUI();
      renderNotificationCenter();
      panel.classList.add('open');
    } else {
      panel.classList.remove('open');
    }
  }

  /* ==========================================================================
     5. BOOTSTRAP
     ========================================================================== */
  function initDesktopShellPro() {
    applyHiddenDeskApps();
    renderTaskbarPins();
    bindShellContextMenus();
    syncNotifTrayUI();

    // Observe taskbar-apps mutations to keep active indicators synced automatically
    const tbApps = document.getElementById('taskbar-apps');
    if (tbApps && typeof MutationObserver !== 'undefined') {
      new MutationObserver(() => syncTaskbarPinsActiveState()).observe(tbApps, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initDesktopShellPro);
  } else {
    initDesktopShellPro();
  }

  window.pushIsrNotification = pushIsrNotification;
  window.toggleNotificationCenter = toggleNotificationCenter;
  window.isIsrDndEnabled = isDndEnabled;
  window.pinAppToTaskbar = pinAppToTaskbar;
  window.unpinFromTaskbar = unpinFromTaskbar;
  window.renderTaskbarPins = renderTaskbarPins;
  window.setTaskbarPinBadge = setTaskbarPinBadge;
  window.syncTaskbarPinsActiveState = syncTaskbarPinsActiveState;
  window.hideShellContextMenu = hideShellContextMenu;
})();
