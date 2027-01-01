/* IsrBox User App Store & Live Desktop Pinning Sync */
(function () {
  const CORE_APP_IDS = new Set(['explorer', 'settings', 'store', 'admin', 'public']);
  const MANAGED_APP_IDS = new Set([
    'office', 'pdf', 'epub', 'notepad',
    'photos', 'photo', 'archive', 'mail', 'contacts', 'calendar',
    'firefox', 'calculator', 'solitaire', 'mines', 'ai'
  ]);

  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    if (l === 'en') return en;
    if (l === 'es') return es || en;
    return fr;
  }

  function uiLang() {
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    return (l === 'en' || l === 'es' || l === 'fr') ? l : 'fr';
  }

  function pickLoc(obj, fallback) {
    if (!obj || typeof obj !== 'object') return fallback || '';
    const l = uiLang();
    return obj[l] || obj.fr || obj.en || fallback || '';
  }

  function getStoreState() {
    if (typeof userStoreState !== 'undefined' && userStoreState && Array.isArray(userStoreState.apps)) {
      return userStoreState;
    }
    return { allowed_ids: [], pinned_ids: [], apps: [] };
  }

  window.isAppAllowedForUser = function (appId) {
    const id = String(appId || '').toLowerCase();
    if (!id || CORE_APP_IDS.has(id) || !MANAGED_APP_IDS.has(id)) return true;
    const st = getStoreState();
    if (!Array.isArray(st.allowed_ids) || (!st.allowed_ids.length && !Array.isArray(st.apps))) return true;
    return st.allowed_ids.includes(id);
  };

  window.applyUserAppStoreVisibility = function (newState) {
    if (newState && typeof newState === 'object' && Array.isArray(newState.allowed_ids)) {
      userStoreState = newState;
    }
    const st = getStoreState();
    if (!Array.isArray(st.allowed_ids) || !Array.isArray(st.pinned_ids)) return;
    // Fail-open if backend did not provide store metadata yet (e.g. 2FA forced setup)
    if (!st.apps || (st.apps.length === 0 && st.allowed_ids.length === 0 && !st.ok && typeof FORCE_2FA_SETUP !== 'undefined' && FORCE_2FA_SETUP)) {
      return;
    }

    const allowedSet = new Set(st.allowed_ids);
    const pinnedSet = new Set(st.pinned_ids);

    // 1. Desktop icons: show pinned managed apps + always keep core apps visible
    document.querySelectorAll('#desktop-area .desktop-icon[data-desk-id^="app:"]').forEach(el => {
      const id = String(el.dataset.deskId || '').slice(4);
      if (!MANAGED_APP_IDS.has(id)) return;
      const showOnDesk = allowedSet.has(id) && pinnedSet.has(id);
      el.classList.toggle('store-hidden', !showOnDesk);
    });

    // 2. Start Menu tiles: show all apps allowed for this user (core + allowed managed)
    document.querySelectorAll('#start-apps-grid .start-app-tile[data-app-id]').forEach(tile => {
      const id = String(tile.dataset.appId || '');
      if (!MANAGED_APP_IDS.has(id)) return;
      tile.classList.toggle('store-hidden', !allowedSet.has(id));
    });

    if (typeof layoutDesktopIcons === 'function') {
      layoutDesktopIcons();
    }
    if (typeof window._storeWinRerender === 'function') {
      window._storeWinRerender();
    }
  };

  window.refreshUserAppStore = async function () {
    try {
      const fd = new FormData();
      fd.append('action', 'ajax_store_get');
      fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
      const resp = await fetch('/api/desktop.php', { method: 'POST', body: fd });
      const res = await resp.json();
      if (res && res.ok) {
        window.applyUserAppStoreVisibility(res);
      }
      return res;
    } catch (e) {
      return null;
    }
  };

  window.launchStoreApp = function (appId) {
    const id = String(appId || '').toLowerCase();
    if (!window.isAppAllowedForUser(id)) {
      if (typeof showToast === 'function') {
        showToast(tr('This app is disabled by your administrator.', 'Cette application est désactivée par votre administrateur.', 'Esta app está desactivada por tu administrador.'), 'err');
      }
      return;
    }
    const map = {
      office: () => typeof openOfficeWindow === 'function' && openOfficeWindow(),
      pdf: () => typeof openPdfEditorWindow === 'function' && openPdfEditorWindow(),
      epub: () => typeof openEpubEditor === 'function' && openEpubEditor(),
      notepad: () => typeof openNotepadWindow === 'function' && openNotepadWindow(),
      photos: () => typeof openPhotosWindow === 'function' && openPhotosWindow(),
      photo: () => typeof openPhotoEditorWindow === 'function' && openPhotoEditorWindow(),
      archive: () => typeof openArchiveWindow === 'function' && openArchiveWindow(),
      mail: () => typeof openMailWindow === 'function' && openMailWindow(),
      chat: () => typeof openChatWindow === 'function' && openChatWindow(),
      notes: () => typeof openNotesWindow === 'function' && openNotesWindow(),
      contacts: () => typeof openContactsWindow === 'function' && openContactsWindow(),
      calendar: () => typeof openCalendarWindow === 'function' && openCalendarWindow(),
      firefox: () => typeof openFirefoxWindow === 'function' && openFirefoxWindow(),
      calculator: () => typeof openCalculatorWindow === 'function' && openCalculatorWindow(),
      solitaire: () => typeof openSolitaireWindow === 'function' && openSolitaireWindow(),
      mines: () => typeof openMinesWindow === 'function' && openMinesWindow(),
      ai: () => typeof openAiWindow === 'function' && openAiWindow(),
    };
    const fn = map[id];
    if (fn) fn();
  };

  window.openAppStoreWindow = function () {
    const meta = createOSWindow({
      title: tr('IsrBox App Store', 'IsrBox App Store', 'IsrBox App Store'),
      icon: '🏪',
      width: 980,
      height: 670,
      type: 'store',
      singletonKey: 'isrbox-app-store'
    });

    if (meta._storeApi) {
      meta._storeApi.refresh();
      return meta;
    }

    const ui = {
      cat: 'all',
      query: '',
      busyIds: new Set(),
    };

    const CATS = [
      { id: 'all',       ico: '✨', label: () => tr('All', 'Tout', 'Todo') },
      { id: 'installed', ico: '📌', label: () => tr('On my desktop', 'Sur mon bureau', 'En mi escritorio') },
      { id: 'office',    ico: '📄', label: () => tr('Office & Docs', 'Bureautique', 'Ofimática') },
      { id: 'media',     ico: '🖼️', label: () => tr('Media & Photo', 'Médias', 'Multimedia') },
      { id: 'tools',     ico: '🧰', label: () => tr('Utilities & Web', 'Utilitaires', 'Utilidades') },
      { id: 'games',     ico: '🎮', label: () => tr('Games', 'Jeux', 'Juegos') },
    ];

    const CAT_BADGES = {
      office: () => tr('Office', 'Bureautique', 'Ofimática'),
      media:  () => tr('Media', 'Média', 'Multimedia'),
      tools:  () => tr('Utility', 'Utilitaire', 'Utilidad'),
      games:  () => tr('Game', 'Jeu', 'Juego'),
    };

    const body = meta.bodyEl;
    if (!body) return meta;
    body.style.padding = '0';
    body.style.overflow = 'hidden';

    body.innerHTML = `
      <div class="isr-store-shell">
        <div class="isr-store-hero">
          <div class="isr-store-hero-left">
            <div class="isr-store-hero-ico">${window.IsrIcons ? window.IsrIcons.app('store', 'lg') : '🏪'}</div>
            <div>
              <h2>IsrBox App Store</h2>
              <p class="isr-store-sub">${escHtml(tr(
                'Add or remove applications authorized by your administrator on your personal desktop.',
                'Ajoutez ou retirez sur votre bureau les applications activées par votre administrateur.',
                'Añade o quita de tu escritorio las aplicaciones activadas por tu administrador.'
              ))}</p>
            </div>
          </div>
          <div class="isr-store-hero-right">
            <div class="isr-store-kpi" id="${meta.id}-kpi"></div>
            <div class="isr-store-hero-actions">
              ${(typeof IS_ADMIN !== 'undefined' && IS_ADMIN)
                ? `<button type="button" class="btn-win sec isr-store-adm-btn">🛡️ ${escHtml(tr('Manage (Admin)', 'Gérer (Admin)', 'Gestionar (Admin)'))}</button>`
                : ''}
              <button type="button" class="btn-win sec isr-store-refresh-btn" title="${escHtml(tr('Refresh', 'Actualiser', 'Actualizar'))}">🔄</button>
            </div>
          </div>
        </div>

        <div class="isr-store-toolbar">
          <div class="isr-store-cats" id="${meta.id}-cats"></div>
          <div class="isr-store-search-wrap">
            <span>🔍</span>
            <input type="search" class="isr-store-search" placeholder="${escHtml(tr('Search an app…', 'Rechercher une application…', 'Buscar una aplicación…'))}" autocomplete="off">
          </div>
        </div>

        <div class="isr-store-grid-wrap">
          <div class="isr-store-grid" id="${meta.id}-grid"></div>
        </div>
      </div>
    `;

    const shell = body.querySelector('.isr-store-shell');
    const catsEl = body.querySelector(`#${meta.id}-cats`);
    const gridEl = body.querySelector(`#${meta.id}-grid`);
    const kpiEl = body.querySelector(`#${meta.id}-kpi`);
    const searchEl = body.querySelector('.isr-store-search');
    const refreshBtn = body.querySelector('.isr-store-refresh-btn');
    const admBtn = body.querySelector('.isr-store-adm-btn');

    if (admBtn) {
      admBtn.onclick = () => {
        if (typeof openAdminWindow === 'function') openAdminWindow('store');
      };
    }

    refreshBtn.onclick = async () => {
      refreshBtn.disabled = true;
      await window.refreshUserAppStore();
      refreshBtn.disabled = false;
      render();
    };

    searchEl.oninput = () => {
      ui.query = searchEl.value.trim();
      render();
    };

    async function togglePin(appId, nextPin) {
      if (ui.busyIds.has(appId)) return;
      ui.busyIds.add(appId);
      render();
      try {
        const fd = new FormData();
        fd.append('action', 'ajax_store_toggle');
        fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
        fd.append('app_id', appId);
        fd.append('pin', nextPin ? '1' : '0');
        const resp = await fetch('/api/desktop.php', { method: 'POST', body: fd });
        const res = await resp.json();
        if (res && res.ok) {
          window.applyUserAppStoreVisibility(res);
          if (typeof showToast === 'function') {
            showToast(
              nextPin
                ? tr('Added to your desktop!', 'Application ajoutée sur votre Bureau !', '¡Aplicación añadida a tu escritorio!')
                : tr('Removed from your desktop.', 'Application retirée du Bureau.', 'Aplicación quitada del escritorio.'),
              'ok'
            );
          }
        } else if (typeof showToast === 'function') {
          showToast((res && res.error) || tr('Error updating App Store.', 'Erreur lors de la mise à jour.', 'Error al actualizar.'), 'err');
        }
      } catch (e) {
        if (typeof showToast === 'function') showToast(String(e.message || e), 'err');
      } finally {
        ui.busyIds.delete(appId);
        render();
      }
    }

    function render() {
      const st = getStoreState();
      const apps = Array.isArray(st.apps) ? st.apps : [];
      const pinnedCount = apps.filter(a => a.pinned).length;

      kpiEl.innerHTML = `
        <span class="isr-store-kpi-pill is-ok">📌 <strong>${pinnedCount}</strong> ${escHtml(tr('on desktop', 'sur le bureau', 'en escritorio'))}</span>
        <span class="isr-store-kpi-pill">🏪 <strong>${apps.length}</strong> ${escHtml(tr('available', 'disponibles', 'disponibles'))}</span>
      `;

      catsEl.innerHTML = CATS.map(c => {
        const cnt = c.id === 'all'
          ? apps.length
          : (c.id === 'installed' ? pinnedCount : apps.filter(a => a.category === c.id).length);
        return `<button type="button" class="isr-store-cat-btn ${ui.cat === c.id ? 'active' : ''}" data-cat="${c.id}">
          <span>${c.ico}</span><span>${escHtml(c.label())}</span><span class="isr-store-cat-cnt">${cnt}</span>
        </button>`;
      }).join('');

      catsEl.querySelectorAll('.isr-store-cat-btn').forEach(btn => {
        btn.onclick = () => {
          ui.cat = btn.dataset.cat;
          render();
        };
      });

      const normQ = ui.query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      const filtered = apps.filter(a => {
        if (ui.cat === 'installed' && !a.pinned) return false;
        if (ui.cat !== 'all' && ui.cat !== 'installed' && a.category !== ui.cat) return false;
        if (!normQ) return true;
        const hay = (pickLoc(a.name, a.id) + ' ' + pickLoc(a.desc, '') + ' ' + a.id + ' ' + a.category)
          .toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        return hay.includes(normQ);
      });

      if (!filtered.length) {
        gridEl.innerHTML = `
          <div class="isr-store-empty">
            <div class="isr-store-empty-ico">🏪</div>
            <strong>${escHtml(apps.length === 0
              ? tr('No optional apps enabled by your administrator.', 'Aucune application optionnelle activée par votre administrateur.', 'No hay aplicaciones opcionales activadas por tu administrador.')
              : tr('No applications match this filter.', 'Aucune application ne correspond à ce filtre.', 'Ninguna aplicación coincide con este filtro.')
            )}</strong>
            <small>${escHtml(apps.length === 0
              ? tr('Ask your server admin to enable applications in Administration → App Store.', 'Demandez à votre administrateur d\'activer des apps dans Administration → App Store.', 'Pide al administrador que active apps en Administración → App Store.')
              : tr('Try another category or clear your search.', 'Essayez une autre catégorie ou videz la recherche.', 'Prueba otra categoría o borra la búsqueda.')
            )}</small>
          </div>
        `;
        return;
      }

      gridEl.innerHTML = filtered.map(a => {
        const name = pickLoc(a.name, a.id);
        const desc = pickLoc(a.desc, '');
        const catLbl = CAT_BADGES[a.category] ? CAT_BADGES[a.category]() : a.category;
        const busy = ui.busyIds.has(a.id);
        const icoHtml = window.IsrIcons ? window.IsrIcons.app(a.icon || a.id, 'lg') : escHtml(a.emoji || '📦');
        const needsMod = a.server_module && !a.module_installed;

        return `
          <div class="isr-store-card ${a.pinned ? 'is-pinned' : ''}" data-app-id="${escHtml(a.id)}">
            <div class="isr-store-card-top">
              <div class="isr-store-card-ico">${icoHtml}</div>
              <div class="isr-store-card-meta">
                <div class="isr-store-card-title-row">
                  <h4>${escHtml(name)}</h4>
                  <span class="isr-store-badge-cat">${escHtml(catLbl)}</span>
                </div>
                <div class="isr-store-card-status">
                  ${a.pinned
                    ? `<span class="isr-store-pill ok">✓ ${escHtml(tr('On desktop', 'Sur le bureau', 'En escritorio'))}</span>`
                    : `<span class="isr-store-pill">${escHtml(tr('Available', 'Disponible', 'Disponible'))}</span>`}
                  ${needsMod
                    ? `<span class="isr-store-pill warn" title="${escHtml(tr('Server module not yet installed by admin', 'Module serveur non encore installé par l\'administrateur', 'Módulo del servidor aún no instalado'))}">⚠️ ${escHtml(tr('Module missing', 'Module requis', 'Falta módulo'))}</span>`
                    : ''}
                </div>
              </div>
            </div>
            <p class="isr-store-card-desc">${escHtml(desc)}</p>
            <div class="isr-store-card-actions">
              <button type="button" class="btn-win sec isr-store-open-btn" data-id="${escHtml(a.id)}">🚀 ${escHtml(tr('Open', 'Ouvrir', 'Abrir'))}</button>
              ${a.pinned
                ? `<button type="button" class="btn-win sec isr-store-toggle-btn is-remove" data-id="${escHtml(a.id)}" data-pin="0" ${busy ? 'disabled' : ''}>${busy ? '⏳' : '✖️ ' + escHtml(tr('Remove', 'Retirer', 'Quitar'))}</button>`
                : `<button type="button" class="btn-win isr-store-toggle-btn is-add" data-id="${escHtml(a.id)}" data-pin="1" ${busy ? 'disabled' : ''}>${busy ? '⏳' : '➕ ' + escHtml(tr('Add to desktop', 'Ajouter au bureau', 'Añadir al escritorio'))}</button>`}
            </div>
          </div>
        `;
      }).join('');

      gridEl.querySelectorAll('.isr-store-open-btn').forEach(b => {
        b.onclick = () => window.launchStoreApp(b.dataset.id);
      });
      gridEl.querySelectorAll('.isr-store-toggle-btn').forEach(b => {
        b.onclick = () => togglePin(b.dataset.id, b.dataset.pin === '1');
      });
    }

    window._storeWinRerender = render;
    meta.cleanups.push(() => {
      if (window._storeWinRerender === render) window._storeWinRerender = null;
    });

    meta._storeApi = {
      refresh: async () => {
        render();
        await window.refreshUserAppStore();
        render();
      }
    };

    render();
    window.refreshUserAppStore().then(render);
    return meta;
  };
})();
