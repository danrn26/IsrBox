/* IsrBox Photos — Complete Photo Manager, Organizer, Album & Cinema Viewer */
(function () {
  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    if (l === 'en') return en;
    if (l === 'es') return es || en;
    return fr;
  }

  function fmtSz(b) {
    if (typeof formatBytes === 'function') return formatBytes(b || 0);
    const n = Number(b) || 0;
    if (n < 1024) return n + ' o';
    const u = ['Ko', 'Mo', 'Go', 'To'];
    let v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return v.toFixed(1) + ' ' + u[i];
  }

  function fmtDateFull(ts) {
    if (!ts) return '—';
    if (typeof fmtUserDateTime === 'function') return fmtUserDateTime(ts);
    const d = new Date(ts * 1000);
    const loc = (typeof getUILocale === 'function') ? getUILocale() : 'fr-FR';
    return d.toLocaleDateString(loc, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function fmtMonthHeading(ym) {
    const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
    if (!m) return ym || '—';
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, 15));
    const loc = (typeof getUILocale === 'function') ? getUILocale() : 'fr-FR';
    return d.toLocaleDateString(loc, { year: 'numeric', month: 'long', timeZone: 'UTC' });
  }

  function notify(msg, type = 'ok') {
    if (typeof showToast === 'function') showToast(msg, type);
    else if (typeof showAjaxFlash === 'function') showAjaxFlash(msg, type);
  }

  async function apiPost(action, fields = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
    });
    const r = await fetch('/api/photos.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.error) || tr('Operation failed.', 'Échec de l’opération.'));
    return j;
  }

  function thumbUrl(p, bust = 0) {
    return `/api/photos.php?thumb=1&share=${encodeURIComponent(p.share)}&rel=${encodeURIComponent(p.rel)}&dim=420${bust ? '&t=' + bust : ''}`;
  }

  function fullUrl(p, bust = 0) {
    return `/?share=${encodeURIComponent(p.share)}&download_file=${encodeURIComponent(p.rel)}&inline=1${bust ? '&t=' + bust : ''}`;
  }

  function dlUrl(p) {
    return `/?share=${encodeURIComponent(p.share)}&download_file=${encodeURIComponent(p.rel)}`;
  }

  /* ── Simple Destination Folder Picker Modal ───────────────────────────── */
  function openPhotosFolderPicker({ shares, initialShare = 'home', initialDir = '', title, onConfirm }) {
    const old = document.getElementById('ph-folder-picker');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'ph-folder-picker';
    modal.className = 'win-modal-bg';
    const shList = (shares && shares.length) ? shares : [{ key: 'home', label: 'Home' }, { key: 'public', label: 'Public' }];
    modal.innerHTML = `
      <div class="win-modal" style="max-width:520px">
        <h3>📁 ${escHtml(title || tr('Choose folder', 'Choisir un dossier', 'Elegir carpeta'))}</h3>
        <div class="act-row" style="margin-bottom:8px">
          <select id="pfp-share" class="ph-sel" style="flex:1">
            ${shList.map(s => `<option value="${escHtml(s.key)}">${escHtml(s.label)}</option>`).join('')}
          </select>
          <button type="button" class="ph-btn" id="pfp-up">⬆️</button>
          <button type="button" class="ph-btn" id="pfp-mkdir">➕ ${tr('Folder', 'Dossier')}</button>
        </div>
        <div style="font-size:.8rem;color:var(--win-muted);margin-bottom:8px">
          ${tr('Location:', 'Emplacement :')} <strong id="pfp-path" style="color:var(--win-text)">/</strong>
        </div>
        <div id="pfp-list" class="np-open-list" style="max-height:240px;margin-bottom:12px"></div>
        <div class="act-row" style="justify-content:flex-end">
          <button type="button" class="ph-btn" id="pfp-cancel">${tr('Cancel', 'Annuler')}</button>
          <button type="button" class="ph-btn primary" id="pfp-ok">✅ ${tr('Select folder', 'Choisir ce dossier')}</button>
        </div>
      </div>
    `;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    document.body.appendChild(modal);

    const selShare = modal.querySelector('#pfp-share');
    const pathEl = modal.querySelector('#pfp-path');
    const listEl = modal.querySelector('#pfp-list');
    let curSh = initialShare || shList[0].key;
    let curDir = initialDir || '';
    selShare.value = curSh;

    async function load(sh, dir) {
      curSh = sh; curDir = dir;
      pathEl.textContent = `${sh} / ${dir}`;
      listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('Loading…', 'Chargement…')}</div>`;
      try {
        const r = await fetch(`/?ajax_list=1&share=${encodeURIComponent(sh)}&path=${encodeURIComponent(dir)}`);
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || 'Error');
        const dirs = (j.entries || []).filter(e => e.is_dir);
        listEl.innerHTML = '';
        if (!dirs.length) {
          listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('No subfolders', 'Aucun sous-dossier')}</div>`;
          return;
        }
        dirs.forEach(d => {
          const row = document.createElement('div');
          row.className = 'np-open-row';
          row.innerHTML = `<span>📁 ${escHtml(d.name)}</span><small style="color:var(--win-muted)">→</small>`;
          row.onclick = () => load(curSh, d.rel);
          listEl.appendChild(row);
        });
      } catch (e) {
        listEl.innerHTML = `<div style="padding:10px;color:var(--danger)">${escHtml(e.message)}</div>`;
      }
    }

    selShare.onchange = () => load(selShare.value, '');
    modal.querySelector('#pfp-up').onclick = () => {
      if (!curDir) return;
      const p = curDir.split('/'); p.pop();
      load(curSh, p.join('/'));
    };
    modal.querySelector('#pfp-mkdir').onclick = async () => {
      const n = prompt(tr('New folder name:', 'Nom du nouveau dossier :'));
      if (!n || !n.trim()) return;
      const fd = new FormData();
      fd.append('csrf', CSRF_TOKEN); fd.append('action', 'mkdir');
      fd.append('share', curSh); fd.append('path', curDir); fd.append('folder_name', n.trim());
      const r = await fetch('/?ajax=1', { method: 'POST', body: fd });
      const j = await r.json();
      if (!j.ok) alert(j.error || 'Error');
      else load(curSh, curDir);
    };
    modal.querySelector('#pfp-cancel').onclick = () => modal.remove();
    modal.querySelector('#pfp-ok').onclick = () => {
      modal.remove();
      if (typeof onConfirm === 'function') onConfirm(curSh, curDir);
    };
    load(curSh, curDir);
  }

  /* ── Main Photos Window ───────────────────────────────────────────────── */
  window.openPhotosWindow = function (opts = {}) {
    const meta = createOSWindow({
      title: tr('Photos', 'Photos', 'Fotos'),
      icon: '🖼️',
      width: 1080,
      height: 700,
      type: 'photos',
      singletonKey: 'photos-app'
    });
    if (meta._photosApi) {
      if (opts.share && opts.folder !== undefined) {
        meta._photosApi.jumpFolder(opts.share, opts.folder);
      } else {
        meta._photosApi.refresh();
      }
      return meta;
    }

    const st = {
      shares: [],
      folders: [],
      albums: [],
      allTags: [],
      photos: [],
      stats: { total_count: 0, total_bytes: 0, fav_count: 0, rated_count: 0, geo_count: 0 },
      view: opts.share ? ('folder:' + opts.share + '::' + (opts.folder || '')) : 'all', // all | recent | fav | rated | geo | duplicates | album:<id> | folder:<share>::<path>
      tagFilter: '',
      search: '',
      sort: 'date_desc', // date_desc | date_asc | name_asc | name_desc | size_desc | rating_desc
      groupByDate: true,
      tileSize: 'md', // sm | md | lg
      selected: new Set(),
      duplicates: null,
      cacheBust: 0,
      // Lightbox state
      lbList: [],
      lbIdx: -1,
      lbZoom: 100,
      lbInfoOpen: false,
      slideshowTimer: null,
    };
    const geoMemCache = new Map();

    function uiLang() {
      return (typeof currentLang !== 'undefined' && currentLang) || localStorage.getItem('win_ui_lang') || 'fr';
    }

    function openInPhotoEditor(p) {
      if (!p) return;
      if (typeof openPhotoEditorWindow === 'function') {
        openPhotoEditorWindow(p.share, p.rel, p.name);
      } else {
        notify(tr('Photo Editor is not available.', 'L’Éditeur Photo n’est pas disponible.', 'El Editor de Fotos no está disponible.'), 'err');
      }
    }

    meta.bodyEl.innerHTML = `
      <div class="ph-shell ph-sz-md">
        <aside class="ph-sidebar">
          <div class="ph-side-scroll">
            <div class="ph-nav-sec">
              <div class="ph-nav-head"><span>${tr('Library', 'Bibliothèque', 'Biblioteca')}</span></div>
              <button type="button" class="ph-nav-btn active" data-view="all"><span class="ph-nav-left"><span>🖼️</span><span class="ph-nav-lbl">${tr('All Photos', 'Toutes les photos', 'Todas las fotos')}</span></span><span class="ph-nav-cnt" data-cnt="all">0</span></button>
              <button type="button" class="ph-nav-btn" data-view="recent"><span class="ph-nav-left"><span>🕒</span><span class="ph-nav-lbl">${tr('Recent (30d)', 'Récentes (30j)', 'Recientes')}</span></span><span class="ph-nav-cnt" data-cnt="recent">0</span></button>
              <button type="button" class="ph-nav-btn" data-view="fav"><span class="ph-nav-left"><span>❤️</span><span class="ph-nav-lbl">${tr('Favorites', 'Favoris', 'Favoritos')}</span></span><span class="ph-nav-cnt" data-cnt="fav">0</span></button>
              <button type="button" class="ph-nav-btn" data-view="rated"><span class="ph-nav-left"><span>⭐</span><span class="ph-nav-lbl">${tr('Top Rated', 'Mieux notées', 'Mejor valoradas')}</span></span><span class="ph-nav-cnt" data-cnt="rated">0</span></button>
              <button type="button" class="ph-nav-btn" data-view="geo"><span class="ph-nav-left"><span>📍</span><span class="ph-nav-lbl">${tr('Geotagged', 'Géolocalisées', 'Con ubicación')}</span></span><span class="ph-nav-cnt" data-cnt="geo">0</span></button>
              <button type="button" class="ph-nav-btn" data-view="duplicates"><span class="ph-nav-left"><span>🔍</span><span class="ph-nav-lbl">${tr('Duplicates', 'Doublons', 'Duplicados')}</span></span><span class="ph-nav-cnt" data-cnt="dups">—</span></button>
            </div>

            <div class="ph-nav-sec">
              <div class="ph-nav-head">
                <span>${tr('Albums', 'Albums', 'Álbumes')}</span>
                <button type="button" class="ph-nav-add act-new-album" title="${tr('New Album', 'Nouvel album')}">+</button>
              </div>
              <div class="ph-albums-list"></div>
            </div>

            <div class="ph-nav-sec">
              <div class="ph-nav-head"><span>${tr('Folders', 'Dossiers', 'Carpetas')}</span></div>
              <div class="ph-folders-list"></div>
            </div>

            <div class="ph-nav-sec ph-tags-sec" style="display:none">
              <div class="ph-nav-head"><span>${tr('Tags', 'Étiquettes', 'Etiquetas')}</span></div>
              <div class="ph-tags-wrap"></div>
            </div>
          </div>
          <div class="ph-side-foot">
            <strong class="ph-foot-cnt">0 photos</strong>
            <span class="ph-foot-sz">0 o</span>
          </div>
        </aside>

        <main class="ph-main">
          <div class="ph-topbar">
            <div class="ph-bar-grp">
              <input type="search" class="ph-search" placeholder="🔍 ${tr('Search name, place, camera, tag…', 'Rechercher nom, lieu, appareil, tag…', 'Buscar nombre, lugar, cámara…')}">
              <select class="ph-sel act-sort" title="${tr('Sort by', 'Trier par')}">
                <option value="date_desc">📅 ${tr('Newest first', 'Plus récentes', 'Más recientes')}</option>
                <option value="date_asc">📅 ${tr('Oldest first', 'Plus anciennes', 'Más antiguas')}</option>
                <option value="name_asc">🔤 ${tr('Name A → Z', 'Nom A → Z')}</option>
                <option value="name_desc">🔤 ${tr('Name Z → A', 'Nom Z → A')}</option>
                <option value="size_desc">💾 ${tr('Largest first', 'Plus lourdes')}</option>
                <option value="rating_desc">⭐ ${tr('Highest rated', 'Meilleure note')}</option>
              </select>
              <div class="ph-seg" title="${tr('Layout', 'Affichage')}">
                <button type="button" class="act-grp active" data-g="1">🗓️ ${tr('Timeline', 'Chrono')}</button>
                <button type="button" class="act-grp" data-g="0">▦ ${tr('Grid', 'Grille')}</button>
              </div>
              <div class="ph-seg" title="${tr('Thumbnail size', 'Taille des miniatures')}">
                <button type="button" class="act-sz" data-s="sm">S</button>
                <button type="button" class="act-sz active" data-s="md">M</button>
                <button type="button" class="act-sz" data-s="lg">L</button>
              </div>
            </div>

            <div class="ph-bar-grp">
              <button type="button" class="ph-btn primary act-upload">⬆️ ${tr('Import', 'Importer', 'Importar')}</button>
              <button type="button" class="ph-btn act-organize" title="${tr('Auto-sort photos into Year/Month folders', 'Trier automatiquement par Année/Mois')}">✨ ${tr('Auto-Sort', 'Classer')}</button>
              <button type="button" class="ph-btn act-slideshow">▶️ ${tr('Slideshow', 'Diaporama', 'Presentación')}</button>
              <button type="button" class="ph-btn act-refresh" title="${tr('Refresh', 'Actualiser')}">🔄</button>
              <input type="file" class="ph-up-inp" accept="image/*" multiple style="display:none">
            </div>
          </div>

          <div class="ph-gallery-scroll"></div>

          <div class="ph-selbar">
            <span class="ph-sel-cnt">0</span>
            <button type="button" class="ph-btn sm ph-edit-cta act-sel-edit" style="display:none" title="${tr('Edit in Photo Editor', 'Modifier dans Éditeur Photo', 'Editar en Editor de Fotos')}">🎨 ${tr('Edit', 'Éditer', 'Editar')}</button>
            <button type="button" class="ph-btn sm act-sel-fav">❤️ ${tr('Favorite', 'Favori')}</button>
            <button type="button" class="ph-btn sm act-sel-alb">📚 ${tr('+ Album', '+ Album')}</button>
            <button type="button" class="ph-btn sm act-sel-rm-alb" style="display:none">➖ ${tr('Remove from Album', 'Retirer de l’album')}</button>
            <button type="button" class="ph-btn sm act-sel-move">📁 ${tr('Move', 'Déplacer')}</button>
            <button type="button" class="ph-btn sm act-sel-zip">📦 ${tr('Compress', 'Compresser')}</button>
            <button type="button" class="ph-btn sm danger act-sel-del">🗑️ ${tr('Delete', 'Supprimer')}</button>
            <button type="button" class="ph-btn sm act-sel-clear">✕</button>
          </div>
        </main>

        <!-- CINEMA LIGHTBOX -->
        <div class="ph-lightbox">
          <div class="ph-lb-top">
            <div class="ph-bar-grp">
              <button type="button" class="ph-btn sm act-lb-close">← ${tr('Back', 'Retour')}</button>
              <span class="ph-lb-title"></span>
              <small class="ph-lb-pos" style="color:#94a3b8"></small>
            </div>
            <div class="ph-bar-grp">
              <button type="button" class="ph-btn sm act-lb-play" title="Space">▶️</button>
              <button type="button" class="ph-btn sm act-lb-zout" title="-">➖</button>
              <span class="ph-lb-zlbl" style="font-size:.76rem;min-width:40px;text-align:center">100%</span>
              <button type="button" class="ph-btn sm act-lb-zin" title="+">➕</button>
              <button type="button" class="ph-btn sm act-lb-rotl" title="${tr('Rotate Left', 'Pivoter à gauche')}">↺</button>
              <button type="button" class="ph-btn sm act-lb-rotr" title="${tr('Rotate Right (R)', 'Pivoter à droite (R)')}">↻</button>
              <button type="button" class="ph-btn sm act-lb-fav" title="F">🤍</button>
              <button type="button" class="ph-btn sm ph-edit-cta act-lb-edit" title="${tr('Edit in Photo Editor', 'Modifier dans Éditeur Photo', 'Editar en Editor de Fotos')}">🎨 ${tr('Edit', 'Éditer', 'Editar')}</button>
              <button type="button" class="ph-btn sm act-lb-wp" title="${tr('Set as Wallpaper', 'Définir comme fond d’écran')}">🖼️</button>
              <button type="button" class="ph-btn sm act-lb-dl" title="${tr('Download', 'Télécharger')}">⬇️</button>
              <button type="button" class="ph-btn sm act-lb-info" title="${tr('EXIF & Location Info (I)', 'Infos EXIF & Localisation (I)', 'Info EXIF y ubicación (I)')}">ℹ️ ${tr('Info', 'Infos', 'Info')}</button>
            </div>
          </div>
          <div class="ph-lb-mid">
            <div class="ph-lb-stage">
              <button type="button" class="ph-lb-nav prev">‹</button>
              <img class="ph-lb-img" alt="">
              <button type="button" class="ph-lb-nav next">›</button>
            </div>
            <aside class="ph-lb-info"><div class="ph-info-scroll"></div></aside>
          </div>
          <div class="ph-filmstrip"></div>
        </div>

        <div class="ph-busy">
          <div class="arc-busy-card"><div class="arc-spin"></div><span class="ph-busy-txt">${tr('Scanning photos…', 'Analyse des photos…')}</span></div>
        </div>
      </div>
    `;

    const shell = meta.bodyEl.querySelector('.ph-shell');
    const galleryEl = shell.querySelector('.ph-gallery-scroll');
    const selBar = shell.querySelector('.ph-selbar');
    const busyEl = shell.querySelector('.ph-busy');
    const busyTxt = shell.querySelector('.ph-busy-txt');
    const lightbox = shell.querySelector('.ph-lightbox');
    const lbImg = lightbox.querySelector('.ph-lb-img');
    const lbInfo = lightbox.querySelector('.ph-lb-info');
    const lbFilm = lightbox.querySelector('.ph-filmstrip');

    function setBusy(on, label = '') {
      busyEl.classList.toggle('show', !!on);
      if (label) busyTxt.textContent = label;
    }

    function applyLibraryState(lib) {
      if (!lib) return;
      st.albums = lib.albums || [];
      const favs = new Set(lib.favorites || []);
      const ratings = lib.ratings || {};
      const tags = lib.tags || {};
      st.photos.forEach(p => {
        p.fav = favs.has(p.id);
        p.rating = Number(ratings[p.id] || 0);
        p.tags = Array.isArray(tags[p.id]) ? tags[p.id] : [];
      });
      st.allTags = Array.from(new Set(st.photos.flatMap(p => p.tags))).sort();
      st.stats.fav_count = st.photos.filter(p => p.fav).length;
      st.stats.rated_count = st.photos.filter(p => p.rating >= 4).length;
    }

    async function loadLibraryScan(silent = false) {
      if (!silent) setBusy(true, tr('Indexing photos…', 'Indexation des photos…'));
      try {
        const res = await apiPost('scan', { share: '' });
        st.shares = res.shares || [];
        st.folders = res.folders || [];
        st.albums = res.albums || [];
        st.allTags = res.all_tags || [];
        st.photos = res.photos || [];
        st.stats = res.stats || { total_count: st.photos.length, total_bytes: 0, fav_count: 0, rated_count: 0 };
        // Clean selected IDs that no longer exist
        const validIds = new Set(st.photos.map(p => p.id));
        st.selected.forEach(id => { if (!validIds.has(id)) st.selected.delete(id); });
        renderAll();
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        if (!silent) setBusy(false);
      }
    }

    function getFilteredPhotos() {
      let list = st.photos;
      const nowSec = Math.floor(Date.now() / 1000);

      if (st.view === 'recent') {
        list = list.filter(p => (nowSec - (p.date || p.mtime)) <= 30 * 86400);
      } else if (st.view === 'fav') {
        list = list.filter(p => p.fav);
      } else if (st.view === 'rated') {
        list = list.filter(p => p.rating >= 4);
      } else if (st.view === 'geo') {
        list = list.filter(p => p.gps_lat != null && p.gps_lon != null);
      } else if (st.view.startsWith('album:')) {
        const aid = st.view.slice(6);
        const alb = st.albums.find(a => a.id === aid);
        const aset = new Set(alb ? (alb.items || []) : []);
        list = list.filter(p => aset.has(p.id));
      } else if (st.view.startsWith('folder:')) {
        const fkey = st.view.slice(7);
        const sep = fkey.indexOf('::');
        const sh = fkey.slice(0, sep);
        const fp = fkey.slice(sep + 2);
        list = list.filter(p => p.share === sh && p.folder === fp);
      }

      if (st.tagFilter) {
        list = list.filter(p => p.tags && p.tags.includes(st.tagFilter));
      }

      const q = (st.search || '').trim().toLowerCase();
      if (q) {
        list = list.filter(p => {
          const hay = `${p.name} ${p.folder} ${p.camera || ''} ${p.lens || ''} ${p.place || ''} ${p.software || ''} ${p.artist || ''} ${p.ym || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
          return hay.includes(q);
        });
      }

      const sorted = list.slice();
      switch (st.sort) {
        case 'date_asc': sorted.sort((a, b) => (a.date - b.date) || a.name.localeCompare(b.name)); break;
        case 'name_asc': sorted.sort((a, b) => a.name.localeCompare(b.name)); break;
        case 'name_desc': sorted.sort((a, b) => b.name.localeCompare(a.name)); break;
        case 'size_desc': sorted.sort((a, b) => b.size - a.size); break;
        case 'rating_desc': sorted.sort((a, b) => (b.rating - a.rating) || (b.date - a.date)); break;
        default: sorted.sort((a, b) => (b.date - a.date) || b.mtime - a.mtime); break;
      }
      return sorted;
    }

    function renderSidebar() {
      const nowSec = Math.floor(Date.now() / 1000);
      const recCnt = st.photos.filter(p => (nowSec - (p.date || p.mtime)) <= 30 * 86400).length;
      const geoCnt = st.photos.filter(p => p.gps_lat != null && p.gps_lon != null).length;
      shell.querySelector('[data-cnt="all"]').textContent = String(st.photos.length);
      shell.querySelector('[data-cnt="recent"]').textContent = String(recCnt);
      shell.querySelector('[data-cnt="fav"]').textContent = String(st.stats.fav_count || 0);
      shell.querySelector('[data-cnt="rated"]').textContent = String(st.stats.rated_count || 0);
      shell.querySelector('[data-cnt="geo"]').textContent = String(geoCnt);
      if (st.duplicates) shell.querySelector('[data-cnt="dups"]').textContent = String(st.duplicates.duplicate_files || 0);

      shell.querySelectorAll('.ph-sidebar .ph-nav-btn[data-view]').forEach(b => {
        b.classList.toggle('active', b.dataset.view === st.view);
      });

      // Albums
      const albBox = shell.querySelector('.ph-albums-list');
      albBox.innerHTML = '';
      if (!st.albums.length) {
        albBox.innerHTML = `<div style="padding:4px 10px;font-size:.74rem;color:var(--win-muted)">${tr('No albums yet', 'Aucun album')}</div>`;
      } else {
        st.albums.forEach(alb => {
          const vKey = 'album:' + alb.id;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'ph-nav-btn' + (st.view === vKey ? ' active' : '');
          btn.innerHTML = `
            <span class="ph-nav-left"><span>📚</span><span class="ph-nav-lbl">${escHtml(alb.name)}</span></span>
            <span class="ph-alb-acts"><span class="act-ren-alb" title="${tr('Rename', 'Renommer')}">✏️</span><span class="act-del-alb" title="${tr('Delete', 'Supprimer')}">🗑️</span></span>
            <span class="ph-nav-cnt">${(alb.items || []).length}</span>
          `;
          btn.onclick = () => { st.view = vKey; renderAll(); };
          btn.querySelector('.act-ren-alb').onclick = async (e) => {
            e.stopPropagation();
            const n = prompt(tr('Rename album:', 'Renommer l’album :'), alb.name);
            if (!n || !n.trim()) return;
            const res = await apiPost('meta', { op: 'album_rename', payload: { album_id: alb.id, name: n.trim() } });
            applyLibraryState(res.library);
            renderAll();
          };
          btn.querySelector('.act-del-alb').onclick = async (e) => {
            e.stopPropagation();
            if (!confirm(tr(`Delete album "${alb.name}"? (Photos stay safe on disk)`, `Supprimer l’album « ${alb.name} » ? (Vos fichiers photo ne seront pas supprimés)`))) return;
            const res = await apiPost('meta', { op: 'album_delete', payload: { album_id: alb.id } });
            if (st.view === vKey) st.view = 'all';
            applyLibraryState(res.library);
            renderAll();
          };
          albBox.appendChild(btn);
        });
      }

      // Folders
      const fldBox = shell.querySelector('.ph-folders-list');
      fldBox.innerHTML = '';
      st.folders.forEach(f => {
        const vKey = 'folder:' + f.key;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ph-nav-btn' + (st.view === vKey ? ' active' : '');
        const lbl = f.path ? `${f.name}` : f.share_label;
        btn.title = `${f.share_label} / ${f.path}`;
        btn.innerHTML = `
          <span class="ph-nav-left"><span>📁</span><span class="ph-nav-lbl">${escHtml(lbl)}</span></span>
          <span class="ph-nav-cnt">${f.count}</span>
        `;
        btn.onclick = () => { st.view = vKey; renderAll(); };
        fldBox.appendChild(btn);
      });

      // Tags
      const tagSec = shell.querySelector('.ph-tags-sec');
      const tagWrap = shell.querySelector('.ph-tags-wrap');
      if (st.allTags.length) {
        tagSec.style.display = 'flex';
        tagWrap.innerHTML = '';
        st.allTags.forEach(tg => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'ph-tag-chip' + (st.tagFilter === tg ? ' active' : '');
          b.textContent = '#' + tg;
          b.onclick = () => { st.tagFilter = (st.tagFilter === tg) ? '' : tg; renderAll(); };
          tagWrap.appendChild(b);
        });
      } else {
        tagSec.style.display = 'none';
      }

      shell.querySelector('.ph-foot-cnt').textContent = `${st.photos.length} ${tr('photo(s)', 'photo(s)')}`;
      shell.querySelector('.ph-foot-sz').textContent = fmtSz(st.stats.total_bytes || 0);
    }

    function syncSelBar() {
      const n = st.selected.size;
      shell.classList.toggle('has-sel', n > 0);
      selBar.classList.toggle('show', n > 0);
      selBar.querySelector('.ph-sel-cnt').textContent = `${n} ${tr('selected', 'sélectionnée(s)')}`;
      selBar.querySelector('.act-sel-edit').style.display = n === 1 ? 'inline-flex' : 'none';
      selBar.querySelector('.act-sel-rm-alb').style.display = st.view.startsWith('album:') ? 'inline-flex' : 'none';
    }

    function buildPhotoTile(p, listRef, idx) {
      const isSel = st.selected.has(p.id);
      const hasGps = p.gps_lat != null && p.gps_lon != null;
      const tile = document.createElement('div');
      tile.className = 'ph-tile' + (isSel ? ' selected' : '') + (p.fav ? ' is-fav' : '');
      tile.innerHTML = `
        <button type="button" class="ph-tile-chk" title="${tr('Select', 'Sélectionner')}">${isSel ? '✓' : ''}</button>
        <button type="button" class="ph-tile-edit" title="${tr('Edit in Photo Editor', 'Modifier dans Éditeur Photo', 'Editar en Editor de Fotos')}">🎨</button>
        <button type="button" class="ph-tile-fav" title="${tr('Favorite', 'Favori')}">${p.fav ? '❤️' : '🤍'}</button>
        <img src="${thumbUrl(p, st.cacheBust)}" loading="lazy" decoding="async" alt="${escHtml(p.name)}">
        ${hasGps ? `<span class="ph-tile-gps" title="${escHtml(p.place || `${Number(p.gps_lat).toFixed(4)}, ${Number(p.gps_lon).toFixed(4)}`)}">📍</span>` : ''}
        <div class="ph-tile-cap">
          <span class="ph-tile-name">${escHtml(p.name)}</span>
          ${p.rating ? `<span class="ph-tile-stars">${'★'.repeat(p.rating)}</span>` : ''}
        </div>
      `;
      tile.querySelector('.ph-tile-chk').onclick = (e) => {
        e.stopPropagation();
        if (st.selected.has(p.id)) st.selected.delete(p.id);
        else st.selected.add(p.id);
        tile.classList.toggle('selected', st.selected.has(p.id));
        tile.querySelector('.ph-tile-chk').textContent = st.selected.has(p.id) ? '✓' : '';
        syncSelBar();
      };
      tile.querySelector('.ph-tile-edit').onclick = (e) => {
        e.stopPropagation();
        openInPhotoEditor(p);
      };
      tile.querySelector('.ph-tile-fav').onclick = async (e) => {
        e.stopPropagation();
        try {
          const res = await apiPost('meta', { op: 'toggle_favorite', payload: { id: p.id } });
          applyLibraryState(res.library);
          renderAll();
        } catch (err) {
          notify(err.message, 'err');
        }
      };
      tile.onclick = (e) => {
        if (e.ctrlKey || e.metaKey) {
          tile.querySelector('.ph-tile-chk').click();
          return;
        }
        openLightbox(listRef, idx);
      };
      return tile;
    }

    async function loadDuplicatesView() {
      setBusy(true, tr('Scanning for exact duplicates (SHA-256)…', 'Recherche des doublons exacts (SHA-256)…'));
      try {
        st.duplicates = await apiPost('duplicates', { share: '' });
        renderSidebar();
        renderDuplicatesPane();
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    function renderDuplicatesPane() {
      const D = st.duplicates;
      galleryEl.innerHTML = '';
      if (!D) {
        loadDuplicatesView();
        return;
      }
      const hdr = document.createElement('div');
      hdr.className = 'ph-view-title';
      hdr.innerHTML = `
        <div>
          <h3>🔍 ${tr('Duplicate Photos', 'Photos en double', 'Fotos duplicadas')}</h3>
          <small>${D.group_count} ${tr('group(s)', 'groupe(s)')} · ${D.duplicate_files} ${tr('extra copy(ies)', 'copie(s) en trop')} · ${fmtSz(D.wasted_bytes)} ${tr('recoverable', 'récupérables')}</small>
        </div>
        <button type="button" class="ph-btn sm act-rescan-dups">🔄 ${tr('Rescan', 'Relancer l’analyse')}</button>
      `;
      hdr.querySelector('.act-rescan-dups').onclick = loadDuplicatesView;
      galleryEl.appendChild(hdr);

      if (!D.groups || !D.groups.length) {
        galleryEl.insertAdjacentHTML('beforeend', `<div class="ph-empty"><div style="font-size:2.4rem">✨</div><strong>${tr('No duplicate photos found!', 'Aucun doublon trouvé !')}</strong><span>${tr('Your photo library is clean.', 'Votre photothèque est parfaitement propre.')}</span></div>`);
        return;
      }

      D.groups.forEach(grp => {
        const card = document.createElement('div');
        card.className = 'ph-dup-card';
        card.innerHTML = `
          <div class="ph-dup-head">
            <span><strong>${grp.items.length}×</strong> ${tr('identical files', 'fichiers identiques')} · ${fmtSz(grp.size)} ${tr('each', 'chacun')} (${tr('save', 'gain')} <strong>${fmtSz(grp.wasted)}</strong>)</span>
            <button type="button" class="ph-btn sm danger act-keep-first">🧹 ${tr('Keep 1st, delete duplicates', 'Garder le 1er, supprimer les copies')}</button>
          </div>
          <div class="ph-dup-items"></div>
        `;
        const itemsBox = card.querySelector('.ph-dup-items');
        grp.items.forEach((it, idx) => {
          const box = document.createElement('div');
          box.className = 'ph-dup-item';
          box.innerHTML = `
            <img src="${thumbUrl(it, st.cacheBust)}" loading="lazy" alt="${escHtml(it.name)}">
            <div class="ph-dup-meta">
              <strong title="${escHtml(it.name)}">${idx === 0 ? '✅ ' : ''}${escHtml(it.name)}</strong>
              <small title="${escHtml(it.share + '/' + it.rel)}">${escHtml(it.share + ' / ' + it.rel)}</small>
              <button type="button" class="ph-btn sm danger act-del-one" style="margin-top:4px">🗑️ ${tr('Delete this copy', 'Supprimer cette copie')}</button>
            </div>
          `;
          box.querySelector('.act-del-one').onclick = async () => {
            if (!confirm(tr(`Delete ${it.name}?`, `Supprimer ${it.name} ?`))) return;
            await apiPost('delete', { payload: { items: [{ share: it.share, rel: it.rel }] } });
            notify(tr('Duplicate deleted.', 'Doublon supprimé.'), 'ok');
            if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            await loadLibraryScan(true);
            await loadDuplicatesView();
          };
          itemsBox.appendChild(box);
        });
        card.querySelector('.act-keep-first').onclick = async () => {
          const toDel = grp.items.slice(1).map(x => ({ share: x.share, rel: x.rel }));
          if (!confirm(tr(`Delete ${toDel.length} duplicate copy(ies)?`, `Supprimer ${toDel.length} copie(s) en double ?`))) return;
          await apiPost('delete', { payload: { items: toDel } });
          notify(tr('Duplicates cleaned!', 'Doublons nettoyés !'), 'ok');
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          await loadLibraryScan(true);
          await loadDuplicatesView();
        };
        galleryEl.appendChild(card);
      });
    }

    function getCurrentViewTitle() {
      if (st.view === 'all') return tr('All Photos', 'Toutes les photos', 'Todas las fotos');
      if (st.view === 'recent') return tr('Recent (30 days)', 'Récentes (30 jours)', 'Recientes');
      if (st.view === 'fav') return tr('Favorites', 'Favoris', 'Favoritos');
      if (st.view === 'rated') return tr('Top Rated (4–5★)', 'Mieux notées (4–5★)', 'Mejor valoradas');
      if (st.view === 'geo') return '📍 ' + tr('Geotagged Photos', 'Photos géolocalisées', 'Fotos geolocalizadas');
      if (st.view.startsWith('album:')) {
        const a = st.albums.find(x => x.id === st.view.slice(6));
        return '📚 ' + (a ? a.name : 'Album');
      }
      if (st.view.startsWith('folder:')) {
        const f = st.folders.find(x => x.key === st.view.slice(7));
        return '📁 ' + (f ? (f.path ? `${f.share_label} / ${f.path}` : f.share_label) : st.view.slice(7));
      }
      return 'Photos';
    }

    function renderGallery() {
      if (st.view === 'duplicates') {
        renderDuplicatesPane();
        return;
      }
      const list = getFilteredPhotos();
      galleryEl.innerHTML = '';

      const titleBar = document.createElement('div');
      titleBar.className = 'ph-view-title';
      titleBar.innerHTML = `
        <div>
          <h3>${escHtml(getCurrentViewTitle())}${st.tagFilter ? ` <span class="ph-tag-chip active">#${escHtml(st.tagFilter)}</span>` : ''}</h3>
          <small>${list.length} ${tr('photo(s)', 'photo(s)')}</small>
        </div>
        ${list.length ? `<button type="button" class="ph-btn sm act-sel-all">☑️ ${tr('Select All', 'Tout sélectionner')}</button>` : ''}
      `;
      const selAllBtn = titleBar.querySelector('.act-sel-all');
      if (selAllBtn) {
        selAllBtn.onclick = () => {
          const allSel = list.every(p => st.selected.has(p.id));
          list.forEach(p => allSel ? st.selected.delete(p.id) : st.selected.add(p.id));
          renderGallery();
          syncSelBar();
        };
      }
      galleryEl.appendChild(titleBar);

      if (!list.length) {
        galleryEl.insertAdjacentHTML('beforeend', `
          <div class="ph-empty">
            <div style="font-size:2.6rem">🖼️</div>
            <strong>${tr('No photos in this view', 'Aucune photo dans cette vue', 'No hay fotos aquí')}</strong>
            <span>${tr('Drop photos here or click Import above to add pictures to your IsrBox library.', 'Glissez des photos ici ou cliquez sur Importer ci-dessus pour enrichir votre galerie.')}</span>
          </div>
        `);
        return;
      }

      if (st.groupByDate && (st.sort === 'date_desc' || st.sort === 'date_asc')) {
        const groups = new Map();
        list.forEach((p, idx) => {
          const k = p.ym || '1970-01';
          if (!groups.has(k)) groups.set(k, []);
          groups.get(k).push({ p, idx });
        });
        groups.forEach((items, ym) => {
          const gh = document.createElement('div');
          gh.className = 'ph-group-hdr';
          gh.innerHTML = `<strong>${escHtml(fmtMonthHeading(ym))}</strong><small>${items.length} ${tr('photo(s)', 'photo(s)')}</small>`;
          galleryEl.appendChild(gh);
          const grid = document.createElement('div');
          grid.className = 'ph-grid';
          items.forEach(({ p, idx }) => grid.appendChild(buildPhotoTile(p, list, idx)));
          galleryEl.appendChild(grid);
        });
      } else {
        const grid = document.createElement('div');
        grid.className = 'ph-grid';
        list.forEach((p, idx) => grid.appendChild(buildPhotoTile(p, list, idx)));
        galleryEl.appendChild(grid);
      }
    }

    function renderAll() {
      renderSidebar();
      renderGallery();
      syncSelBar();
    }

    /* ── Cinema Lightbox Viewer ───────────────────────────────────────── */
    function stopSlideshow() {
      if (st.slideshowTimer) { clearInterval(st.slideshowTimer); st.slideshowTimer = null; }
      const btn = lightbox.querySelector('.act-lb-play');
      if (btn) { btn.textContent = '▶️'; btn.classList.remove('is-on'); }
    }

    function toggleSlideshow() {
      if (st.slideshowTimer) {
        stopSlideshow();
      } else {
        if (!lightbox.classList.contains('open')) {
          const list = getFilteredPhotos();
          if (!list.length) return;
          openLightbox(list, 0);
        }
        const btn = lightbox.querySelector('.act-lb-play');
        btn.textContent = '⏸️';
        btn.classList.add('is-on');
        st.slideshowTimer = setInterval(() => stepLightbox(1), 4000);
      }
    }

    function closeLightbox() {
      stopSlideshow();
      lightbox.classList.remove('open');
      st.lbIdx = -1;
    }

    function stepLightbox(delta) {
      if (!st.lbList.length) return;
      st.lbIdx = (st.lbIdx + delta + st.lbList.length) % st.lbList.length;
      st.lbZoom = 100;
      renderLightbox();
    }

    function openLightbox(list, idx) {
      st.lbList = list;
      st.lbIdx = idx;
      st.lbZoom = 100;
      lightbox.classList.add('open');
      renderLightbox();
    }

    function renderLightboxInfo(p) {
      const box = lbInfo.querySelector('.ph-info-scroll');
      const dimParts = [];
      if (p.w && p.h) dimParts.push(`${p.w} × ${p.h} px`);
      if (p.mp) dimParts.push(p.mp);
      if (p.aspect) dimParts.push(`(${p.aspect})`);
      const techLine = [p.format, p.color_mode, p.dpi].filter(Boolean).join(' · ');
      const focalLbl = p.focal ? (p.focal35 ? `${p.focal} (${p.focal35})` : p.focal) : (p.focal35 || '');
      const shootPills = [focalLbl, p.fnumber, p.exposure, p.iso, p.exp_bias].filter(Boolean);
      const exifRows = [
        [tr('Camera', 'Appareil', 'Cámara'), p.camera],
        [tr('Lens', 'Objectif', 'Lente'), p.lens],
        [tr('Program', 'Mode', 'Modo'), p.exp_program],
        [tr('Metering', 'Mesure', 'Medición'), p.metering],
        [tr('White Bal.', 'Balance Bl.', 'Balance Bl.'), p.white_balance],
        [tr('Flash', 'Flash', 'Flash'), p.flash],
        [tr('Software', 'Logiciel', 'Software'), p.software],
        [tr('Author', 'Auteur', 'Autor'), p.artist],
        [tr('Copyright', 'Droits', 'Derechos'), p.copyright],
        [tr('Description', 'Description', 'Descripción'), p.description],
      ].filter(([, v]) => Boolean(v));
      const hasExifBlock = shootPills.length > 0 || exifRows.length > 0;

      const hasGps = p.gps_lat != null && p.gps_lon != null;
      let geoHtml = `<small style="color:#64748b">${tr('No GPS coordinates in EXIF metadata.', 'Aucune coordonnée GPS dans les métadonnées EXIF.', 'Sin coordenadas GPS en los metadatos EXIF.')}</small>`;
      let lat = 0, lon = 0, geoKey = '';
      if (hasGps) {
        lat = Number(p.gps_lat);
        lon = Number(p.gps_lon);
        geoKey = `${lat.toFixed(2)},${lon.toFixed(2)}:${uiLang()}`;
        const cachedPlace = p.place || geoMemCache.get(geoKey) || '';
        const coordText = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
        const dLat = 0.008, dLon = 0.012;
        const osmEmbed = `https://www.openstreetmap.org/export/embed.html?bbox=${(lon - dLon).toFixed(5)},${(lat - dLat).toFixed(5)},${(lon + dLon).toFixed(5)},${(lat + dLat).toFixed(5)}&layer=mapnik&marker=${lat.toFixed(5)},${lon.toFixed(5)}`;
        const osmLink = `https://www.openstreetmap.org/?mlat=${lat.toFixed(6)}&mlon=${lon.toFixed(6)}#map=15/${lat.toFixed(6)}/${lon.toFixed(6)}`;
        const gmapLink = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;
        geoHtml = `
          <div class="ph-geo-card">
            <div class="ph-geo-place"><span>📍</span><span class="act-geo-place-txt">${escHtml(cachedPlace || tr('Looking up locality…', 'Recherche de la localité…', 'Buscando localidad…'))}</span></div>
            <div class="ph-geo-coords">
              <span>${escHtml(coordText)}${p.gps_alt != null ? ` · ⛰️ ${Math.round(Number(p.gps_alt))} m` : ''}</span>
              <button type="button" class="ph-btn sm act-copy-gps" title="${tr('Copy GPS coordinates', 'Copier les coordonnées GPS')}">📋</button>
            </div>
            <iframe class="ph-geo-map-frame" src="${osmEmbed}" loading="lazy" referrerpolicy="no-referrer" title="OpenStreetMap"></iframe>
            <div class="ph-geo-links">
              <a href="${osmLink}" target="_blank" rel="noopener noreferrer">🗺️ OpenStreetMap</a>
              <a href="${gmapLink}" target="_blank" rel="noopener noreferrer">📍 Google Maps</a>
            </div>
          </div>
        `;
      }

      box.innerHTML = `
        <div class="ph-info-sec">
          <button type="button" class="ph-info-edit-cta act-info-edit">🎨 ${tr('Edit in Photo Editor', 'Modifier dans Éditeur Photo', 'Editar en Editor de Fotos')}</button>
        </div>

        <div class="ph-info-sec">
          <h5>📄 ${tr('File & Image', 'Fichier & Image', 'Archivo e Imagen')}</h5>
          <div style="display:flex;gap:5px;align-items:center;margin-bottom:8px">
            <input type="text" class="ph-search act-lb-ren-inp" value="${escHtml(p.name)}" style="flex:1;width:auto">
            <button type="button" class="ph-btn sm act-lb-ren-ok">✓</button>
          </div>
          <div class="ph-info-kv">
            <span>${tr('Date', 'Date')}</span><span>${escHtml(fmtDateFull(p.date))}${p.date_source === 'exif' ? '<span class="ph-src-badge">EXIF</span>' : ''}</span>
            <span>${tr('Dimensions', 'Dimensions')}</span><span>${dimParts.length ? escHtml(dimParts.join(' · ')) : '—'}</span>
            ${techLine ? `<span>${tr('Format', 'Format')}</span><span>${escHtml(techLine)}</span>` : ''}
            <span>${tr('Size', 'Taille')}</span><span>${fmtSz(p.size)}</span>
            <span>${tr('Folder', 'Dossier')}</span><span>${escHtml(p.share + (p.folder ? ' / ' + p.folder : ''))}</span>
          </div>
        </div>

        <div class="ph-info-sec">
          <h5>📷 ${tr('Camera & EXIF', 'Appareil & EXIF', 'Cámara y EXIF')}</h5>
          ${hasExifBlock ? `
            ${shootPills.length ? `<div class="ph-exif-pills">${shootPills.map(v => `<span class="ph-exif-pill">${escHtml(v)}</span>`).join('')}</div>` : ''}
            ${exifRows.length ? `<div class="ph-info-kv">${exifRows.map(([k, v]) => `<span>${escHtml(k)}</span><span>${escHtml(v)}</span>`).join('')}</div>` : ''}
          ` : `<small style="color:#64748b">${tr('No EXIF camera data embedded in this image.', 'Aucune donnée EXIF appareil enregistrée dans cette image.', 'Sin datos EXIF de cámara.')}</small>`}
        </div>

        <div class="ph-info-sec">
          <h5>📍 ${tr('Location & Map', 'Localité & Carte', 'Ubicación y Mapa')}</h5>
          ${geoHtml}
        </div>

        <div class="ph-info-sec">
          <h5>⭐ ${tr('Rating', 'Note')}</h5>
          <div class="ph-stars-row">
            ${[1, 2, 3, 4, 5].map(n => `<button type="button" class="ph-star-btn ${p.rating >= n ? 'on' : ''}" data-star="${n}">★</button>`).join('')}
          </div>
        </div>

        <div class="ph-info-sec">
          <h5>🏷️ ${tr('Tags', 'Étiquettes')}</h5>
          <div class="ph-tags-wrap" style="padding:0;margin-bottom:7px">
            ${(p.tags || []).map(t => `<span class="ph-tag-chip active act-rm-tag" data-t="${escHtml(t)}" title="${tr('Click to remove', 'Cliquer pour retirer')}">#${escHtml(t)} ×</span>`).join('') || `<small style="color:#64748b">${tr('No tags', 'Aucune étiquette')}</small>`}
          </div>
          <div style="display:flex;gap:5px">
            <input type="text" class="ph-search act-tag-inp" placeholder="${tr('Add tag…', 'Ajouter un tag…')}" style="flex:1;width:auto">
            <button type="button" class="ph-btn sm act-tag-add">+</button>
          </div>
        </div>

        <div class="ph-info-sec">
          <h5>📚 ${tr('Albums', 'Albums')}</h5>
          <div style="display:flex;flex-direction:column;gap:5px">
            ${st.albums.length ? st.albums.map(a => {
              const inA = (a.items || []).includes(p.id);
              return `<label style="display:flex;align-items:center;gap:7px;cursor:pointer"><input type="checkbox" class="act-lb-alb" data-aid="${escHtml(a.id)}" ${inA ? 'checked' : ''}><span>📚 ${escHtml(a.name)}</span></label>`;
            }).join('') : `<small style="color:#64748b">${tr('Create an album in the sidebar first.', 'Créez un album dans la barre latérale.')}</small>`}
          </div>
        </div>
      `;

      box.querySelector('.act-info-edit').onclick = () => openInPhotoEditor(p);

      if (hasGps) {
        const copyBtn = box.querySelector('.act-copy-gps');
        if (copyBtn) {
          copyBtn.onclick = () => {
            const txt = `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(txt).then(() => notify('📋 ' + tr('Coordinates copied!', 'Coordonnées copiées !'), 'ok')).catch(() => {});
            }
          };
        }
        const placeEl = box.querySelector('.act-geo-place-txt');
        const alreadyKnown = p.place || geoMemCache.get(geoKey);
        if (!alreadyKnown && placeEl) {
          const targetId = p.id;
          apiPost('geocode', { lat: String(lat), lon: String(lon), lang: uiLang() }).then(res => {
            const resolved = (res && res.place) ? res.place : `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
            geoMemCache.set(geoKey, resolved);
            p.place = resolved;
            const cur = st.lbList[st.lbIdx];
            if (cur && cur.id === targetId && placeEl.isConnected) {
              placeEl.textContent = resolved;
            }
          }).catch(() => {
            if (placeEl.isConnected) placeEl.textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
          });
        }
      }

      box.querySelector('.act-lb-ren-ok').onclick = async () => {
        const nn = (box.querySelector('.act-lb-ren-inp').value || '').trim();
        if (!nn || nn === p.name) return;
        try {
          const res = await apiPost('rename', { share: p.share, rel: p.rel, new_name: nn });
          p.rel = res.new_rel;
          p.name = res.new_name;
          p.id = `${p.share}::${p.rel}`;
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          notify(tr('Photo renamed!', 'Photo renommée !'), 'ok');
          await loadLibraryScan(true);
          renderLightbox();
        } catch (e) {
          notify(e.message, 'err');
        }
      };

      box.querySelectorAll('.ph-star-btn').forEach(btn => {
        btn.onclick = async () => {
          const v = Number(btn.dataset.star);
          const next = (p.rating === v) ? 0 : v;
          const res = await apiPost('meta', { op: 'set_rating', payload: { id: p.id, rating: next } });
          applyLibraryState(res.library);
          renderAll();
          renderLightboxInfo(p);
        };
      });

      const addTagFn = async () => {
        const inp = box.querySelector('.act-tag-inp');
        const tag = (inp.value || '').trim().replace(/^#/, '');
        if (!tag) return;
        const res = await apiPost('meta', { op: 'add_tag', payload: { id: p.id, tag } });
        applyLibraryState(res.library);
        renderAll();
        renderLightboxInfo(p);
      };
      box.querySelector('.act-tag-add').onclick = addTagFn;
      box.querySelector('.act-tag-inp').addEventListener('keydown', (e) => { if (e.key === 'Enter') addTagFn(); });
      box.querySelectorAll('.act-rm-tag').forEach(ch => {
        ch.onclick = async () => {
          const res = await apiPost('meta', { op: 'remove_tag', payload: { id: p.id, tag: ch.dataset.t } });
          applyLibraryState(res.library);
          renderAll();
          renderLightboxInfo(p);
        };
      });
      box.querySelectorAll('.act-lb-alb').forEach(cb => {
        cb.onchange = async () => {
          const op = cb.checked ? 'album_add_items' : 'album_remove_items';
          const res = await apiPost('meta', { op, payload: { album_id: cb.dataset.aid, id: p.id } });
          applyLibraryState(res.library);
          renderAll();
        };
      });
    }

    function renderLightbox() {
      const p = st.lbList[st.lbIdx];
      if (!p) { closeLightbox(); return; }
      lightbox.querySelector('.ph-lb-title').textContent = p.name;
      lightbox.querySelector('.ph-lb-pos').textContent = `${st.lbIdx + 1} / ${st.lbList.length}`;
      lightbox.querySelector('.ph-lb-zlbl').textContent = st.lbZoom + '%';
      lightbox.querySelector('.act-lb-fav').textContent = p.fav ? '❤️' : '🤍';
      lbImg.src = fullUrl(p, st.cacheBust);
      lbImg.style.transform = `scale(${st.lbZoom / 100})`;
      lbInfo.classList.toggle('open', st.lbInfoOpen);
      lightbox.querySelector('.act-lb-info').classList.toggle('is-on', st.lbInfoOpen);
      if (st.lbInfoOpen) renderLightboxInfo(p);

      // Render nearby filmstrip (up to 60 items centered around current)
      lbFilm.innerHTML = '';
      const start = Math.max(0, st.lbIdx - 30);
      const end = Math.min(st.lbList.length, start + 60);
      for (let i = start; i < end; i++) {
        const it = st.lbList[i];
        const cell = document.createElement('div');
        cell.className = 'ph-fs-item' + (i === st.lbIdx ? ' active' : '');
        cell.innerHTML = `<img src="${thumbUrl(it, st.cacheBust)}" loading="lazy" alt="">`;
        cell.onclick = () => { st.lbIdx = i; st.lbZoom = 100; renderLightbox(); };
        lbFilm.appendChild(cell);
        if (i === st.lbIdx) setTimeout(() => cell.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' }), 10);
      }
    }

    async function rotateCurrentPhoto(deg) {
      const p = st.lbList[st.lbIdx];
      if (!p) return;
      setBusy(true, tr('Rotating photo…', 'Rotation en cours…'));
      try {
        const res = await apiPost('rotate', { share: p.share, rel: p.rel, degrees: deg });
        p.w = res.width || p.w;
        p.h = res.height || p.h;
        st.cacheBust = Date.now();
        renderAll();
        renderLightbox();
        notify(tr('Photo rotated & saved!', 'Photo pivotée et enregistrée !'), 'ok');
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    /* ── Auto-Organize by Date Wizard ─────────────────────────────────── */
    function openOrganizeModal() {
      const old = document.getElementById('ph-org-modal');
      if (old) old.remove();
      let orgSh = 'home';
      let orgDir = '';
      if (st.view.startsWith('folder:')) {
        const fk = st.view.slice(7);
        const sep = fk.indexOf('::');
        orgSh = fk.slice(0, sep) || 'home';
        orgDir = fk.slice(sep + 2) || '';
      }
      const modal = document.createElement('div');
      modal.id = 'ph-org-modal';
      modal.className = 'win-modal-bg';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:500px">
          <h3>✨ ${tr('Auto-Sort Photos by Date (EXIF)', 'Classer automatiquement par date (EXIF)')}</h3>
          <p style="font-size:.82rem;color:var(--win-muted);margin:0 0 12px">
            ${tr('Automatically moves loose photos in a folder into clean Year/Month subfolders using their EXIF capture date.', 'Range automatiquement les photos d’un dossier dans des sous-dossiers Année/Mois selon leur date de prise de vue EXIF.')}
          </p>
          <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:14px">
            <div style="display:flex;gap:6px;align-items:center">
              <div class="ph-sel" id="pom-path" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(orgSh + ' / ' + orgDir)}</div>
              <button type="button" class="ph-btn sm" id="pom-pick">${tr('Browse…', 'Parcourir…')}</button>
            </div>
            <select id="pom-pat" class="ph-sel">
              <option value="YYYY/YYYY-MM">📁 2026 / 2026-12 / photo.jpg</option>
              <option value="YYYY-MM">📁 2026-12 / photo.jpg</option>
              <option value="YYYY">📁 2026 / photo.jpg</option>
            </select>
            <label style="display:flex;align-items:center;gap:8px;font-size:.82rem;cursor:pointer">
              <input type="checkbox" id="pom-rec">
              <span>${tr('Also include subfolders', 'Inclure également les sous-dossiers')}</span>
            </label>
            <div id="pom-preview" style="font-size:.8rem;color:var(--win-accent)"></div>
          </div>
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="ph-btn" id="pom-cancel">${tr('Cancel', 'Annuler')}</button>
            <button type="button" class="ph-btn" id="pom-test">👁️ ${tr('Preview', 'Aperçu')}</button>
            <button type="button" class="ph-btn primary" id="pom-go">✨ ${tr('Organize Now', 'Classer maintenant')}</button>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      modal.querySelector('#pom-pick').onclick = () => {
        openPhotosFolderPicker({
          shares: st.shares, initialShare: orgSh, initialDir: orgDir,
          onConfirm: (sh, dir) => { orgSh = sh; orgDir = dir; modal.querySelector('#pom-path').textContent = `${sh} / ${dir}`; }
        });
      };
      modal.querySelector('#pom-cancel').onclick = () => modal.remove();

      const runOrg = async (dryRun) => {
        const payload = {
          share: orgSh, dir: orgDir,
          pattern: modal.querySelector('#pom-pat').value,
          recursive: modal.querySelector('#pom-rec').checked,
          dry_run: dryRun
        };
        setBusy(true, dryRun ? tr('Analyzing folder…', 'Analyse du dossier…') : tr('Organizing photos…', 'Classement des photos…'));
        try {
          const res = await apiPost('organize', { payload });
          if (dryRun) {
            const pv = modal.querySelector('#pom-preview');
            pv.textContent = res.count
              ? `✅ ${res.count} ${tr('photo(s) will be organized into date folders.', 'photo(s) seront classées par date.')}`
              : tr('All photos in this folder are already organized.', 'Toutes les photos de ce dossier sont déjà classées.');
          } else {
            modal.remove();
            if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            notify(`✨ ${res.moved} ${tr('photo(s) organized by date!', 'photo(s) classées par date !')}`, 'ok');
            await loadLibraryScan(true);
          }
        } catch (e) {
          notify(e.message, 'err');
        } finally {
          setBusy(false);
        }
      };
      modal.querySelector('#pom-test').onclick = () => runOrg(true);
      modal.querySelector('#pom-go').onclick = () => runOrg(false);
    }

    /* ── Upload Photos Helper ─────────────────────────────────────────── */
    async function uploadPhotoFiles(fileList) {
      const files = Array.from(fileList || []).filter(f => f && f.size > 0);
      if (!files.length) return;
      let dstSh = 'home', dstDir = 'Photos';
      if (st.view.startsWith('folder:')) {
        const fk = st.view.slice(7);
        const sep = fk.indexOf('::');
        dstSh = fk.slice(0, sep) || 'home';
        dstDir = fk.slice(sep + 2) || '';
      }
      setBusy(true, `${tr('Importing', 'Importation')} (0/${files.length})…`);
      let ok = 0;
      try {
        for (let i = 0; i < files.length; i++) {
          busyTxt.textContent = `${tr('Importing', 'Importation')} (${i + 1}/${files.length})…`;
          const fd = new FormData();
          fd.append('csrf', CSRF_TOKEN);
          fd.append('action', 'upload');
          fd.append('share', dstSh);
          fd.append('dir', dstDir);
          fd.append('file', files[i], files[i].name);
          const r = await fetch('/api/photos.php', { method: 'POST', body: fd });
          const j = await r.json();
          if (j && j.ok) ok++;
        }
        if (ok) {
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          notify(`✅ ${ok} ${tr('photo(s) imported into', 'photo(s) importée(s) dans')} ${dstSh}/${dstDir}`, 'ok');
          await loadLibraryScan(true);
        }
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    /* ── Wire Controls & Events ───────────────────────────────────────── */
    shell.querySelectorAll('.ph-sidebar .ph-nav-btn[data-view]').forEach(btn => {
      btn.onclick = () => {
        st.view = btn.dataset.view;
        st.tagFilter = '';
        renderAll();
      };
    });

    shell.querySelector('.act-new-album').onclick = async () => {
      const name = prompt(tr('New album name:', 'Nom du nouvel album :'));
      if (!name || !name.trim()) return;
      try {
        const res = await apiPost('meta', { op: 'album_create', payload: { name: name.trim(), ids: Array.from(st.selected) } });
        applyLibraryState(res.library);
        renderAll();
        notify(`📚 ${tr('Album created!', 'Album créé !')}`, 'ok');
      } catch (e) {
        notify(e.message, 'err');
      }
    };

    let searchDebounce = null;
    shell.querySelector('.ph-search').oninput = (e) => {
      st.search = e.target.value;
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(renderGallery, 150);
    };
    shell.querySelector('.act-sort').onchange = (e) => { st.sort = e.target.value; renderGallery(); };
    shell.querySelectorAll('.act-grp').forEach(btn => {
      btn.onclick = () => {
        st.groupByDate = btn.dataset.g === '1';
        shell.querySelectorAll('.act-grp').forEach(b => b.classList.toggle('active', b === btn));
        renderGallery();
      };
    });
    shell.querySelectorAll('.act-sz').forEach(btn => {
      btn.onclick = () => {
        st.tileSize = btn.dataset.s;
        shell.classList.remove('ph-sz-sm', 'ph-sz-md', 'ph-sz-lg');
        shell.classList.add('ph-sz-' + st.tileSize);
        shell.querySelectorAll('.act-sz').forEach(b => b.classList.toggle('active', b === btn));
      };
    });

    const upInp = shell.querySelector('.ph-up-inp');
    shell.querySelector('.act-upload').onclick = () => upInp.click();
    upInp.onchange = () => { uploadPhotoFiles(upInp.files); upInp.value = ''; };

    shell.querySelector('.act-organize').onclick = openOrganizeModal;
    shell.querySelector('.act-slideshow').onclick = () => toggleSlideshow();
    shell.querySelector('.act-refresh').onclick = () => { st.duplicates = null; st.cacheBust = Date.now(); loadLibraryScan(false); };

    // Drag & drop photo import onto Photos window
    shell.addEventListener('dragover', (e) => {
      if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
        e.preventDefault();
        shell.classList.add('ph-drag-over');
      }
    });
    shell.addEventListener('dragleave', (e) => { if (e.target === shell) shell.classList.remove('ph-drag-over'); });
    shell.addEventListener('drop', (e) => {
      shell.classList.remove('ph-drag-over');
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        e.preventDefault();
        uploadPhotoFiles(e.dataTransfer.files);
      }
    });

    // Multi-select batch actions
    const getSelectedObjects = () => st.photos.filter(p => st.selected.has(p.id));
    selBar.querySelector('.act-sel-edit').onclick = () => {
      const objs = getSelectedObjects();
      if (objs.length === 1) openInPhotoEditor(objs[0]);
    };
    selBar.querySelector('.act-sel-clear').onclick = () => { st.selected.clear(); renderAll(); };
    selBar.querySelector('.act-sel-fav').onclick = async () => {
      const res = await apiPost('meta', { op: 'toggle_favorite', payload: { ids: Array.from(st.selected), value: true } });
      applyLibraryState(res.library);
      renderAll();
      notify('❤️ ' + tr('Added to favorites!', 'Ajouté aux favoris !'), 'ok');
    };
    selBar.querySelector('.act-sel-alb').onclick = async () => {
      if (!st.albums.length) {
        const name = prompt(tr('No albums yet. Enter a name to create one:', 'Aucun album. Nom du nouvel album :'));
        if (!name || !name.trim()) return;
        const res = await apiPost('meta', { op: 'album_create', payload: { name: name.trim(), ids: Array.from(st.selected) } });
        applyLibraryState(res.library);
        renderAll();
        notify('📚 ' + tr('Album created & photos added!', 'Album créé et photos ajoutées !'), 'ok');
        return;
      }
      const choices = st.albums.map((a, i) => `${i + 1}. ${a.name}`).join('\n');
      const pick = prompt(`${tr('Choose album number (or type a new album name):', 'Numéro de l’album (ou saisissez un nouveau nom) :')}\n${choices}`);
      if (!pick || !pick.trim()) return;
      const idx = parseInt(pick.trim(), 10) - 1;
      let res;
      if (!Number.isNaN(idx) && st.albums[idx]) {
        res = await apiPost('meta', { op: 'album_add_items', payload: { album_id: st.albums[idx].id, ids: Array.from(st.selected) } });
      } else {
        res = await apiPost('meta', { op: 'album_create', payload: { name: pick.trim(), ids: Array.from(st.selected) } });
      }
      applyLibraryState(res.library);
      renderAll();
      notify('📚 ' + tr('Photos added to album!', 'Photos ajoutées à l’album !'), 'ok');
    };
    selBar.querySelector('.act-sel-rm-alb').onclick = async () => {
      if (!st.view.startsWith('album:')) return;
      const aid = st.view.slice(6);
      const res = await apiPost('meta', { op: 'album_remove_items', payload: { album_id: aid, ids: Array.from(st.selected) } });
      st.selected.clear();
      applyLibraryState(res.library);
      renderAll();
    };
    selBar.querySelector('.act-sel-move').onclick = () => {
      const objs = getSelectedObjects();
      if (!objs.length) return;
      openPhotosFolderPicker({
        shares: st.shares,
        title: tr(`Move ${objs.length} photo(s) to…`, `Déplacer ${objs.length} photo(s) vers…`),
        onConfirm: async (dstSh, dstDir) => {
          setBusy(true, tr('Moving photos…', 'Déplacement des photos…'));
          try {
            const res = await apiPost('move', {
              payload: { items: objs.map(o => ({ share: o.share, rel: o.rel })), dst_share: dstSh, dst_dir: dstDir }
            });
            st.selected.clear();
            if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            notify(`📁 ${res.moved} ${tr('photo(s) moved!', 'photo(s) déplacée(s) !')}`, 'ok');
            await loadLibraryScan(true);
          } catch (e) {
            notify(e.message, 'err');
          } finally {
            setBusy(false);
          }
        }
      });
    };
    selBar.querySelector('.act-sel-zip').onclick = () => {
      const objs = getSelectedObjects();
      if (!objs.length || typeof openArchiveWindow !== 'function') return;
      openArchiveWindow('', '', '', {
        mode: 'create',
        items: objs.map(o => ({ share: o.share, rel: o.rel, name: o.name, is_dir: false, size: o.size })),
        dstShare: objs[0].share,
        dstDir: objs[0].folder
      });
    };
    selBar.querySelector('.act-sel-del').onclick = async () => {
      const objs = getSelectedObjects();
      if (!objs.length) return;
      if (!confirm(tr(`Permanently delete ${objs.length} selected photo(s) from IsrBox?`, `Supprimer définitivement ${objs.length} photo(s) sélectionnée(s) ?`))) return;
      setBusy(true, tr('Deleting photos…', 'Suppression…'));
      try {
        const res = await apiPost('delete', { payload: { items: objs.map(o => ({ share: o.share, rel: o.rel })) } });
        st.selected.clear();
        if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
        notify(`🗑️ ${res.deleted} ${tr('photo(s) deleted.', 'photo(s) supprimée(s).')}`, 'ok');
        await loadLibraryScan(true);
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    };

    // Lightbox events
    lightbox.querySelector('.act-lb-close').onclick = closeLightbox;
    lightbox.querySelector('.ph-lb-nav.prev').onclick = () => stepLightbox(-1);
    lightbox.querySelector('.ph-lb-nav.next').onclick = () => stepLightbox(1);
    lightbox.querySelector('.act-lb-play').onclick = toggleSlideshow;
    lightbox.querySelector('.act-lb-zin').onclick = () => { st.lbZoom = Math.min(400, st.lbZoom + 25); renderLightbox(); };
    lightbox.querySelector('.act-lb-zout').onclick = () => { st.lbZoom = Math.max(25, st.lbZoom - 25); renderLightbox(); };
    lightbox.querySelector('.act-lb-rotl').onclick = () => rotateCurrentPhoto(270);
    lightbox.querySelector('.act-lb-rotr').onclick = () => rotateCurrentPhoto(90);
    lightbox.querySelector('.act-lb-fav').onclick = async () => {
      const p = st.lbList[st.lbIdx];
      if (!p) return;
      const res = await apiPost('meta', { op: 'toggle_favorite', payload: { id: p.id } });
      applyLibraryState(res.library);
      renderAll();
      renderLightbox();
    };
    lightbox.querySelector('.act-lb-edit').onclick = () => openInPhotoEditor(st.lbList[st.lbIdx]);
    lightbox.querySelector('.act-lb-wp').onclick = () => {
      const p = st.lbList[st.lbIdx];
      if (p && typeof setDesktopWallpaper === 'function') {
        setDesktopWallpaper('custom', fullUrl(p), p.name);
        notify('🖼️ ' + tr('Desktop wallpaper updated!', 'Fond d’écran appliqué !'), 'ok');
      }
    };
    lightbox.querySelector('.act-lb-dl').onclick = () => {
      const p = st.lbList[st.lbIdx];
      if (p) window.location.href = dlUrl(p);
    };
    lightbox.querySelector('.act-lb-info').onclick = () => {
      st.lbInfoOpen = !st.lbInfoOpen;
      renderLightbox();
    };

    // Keyboard navigation in lightbox
    const onKey = (e) => {
      if (!lightbox.classList.contains('open')) return;
      if (typeof focusedWindowId !== 'undefined' && focusedWindowId !== meta.id) return;
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.key === 'Escape') { e.preventDefault(); closeLightbox(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepLightbox(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); stepLightbox(1); }
      else if (e.key === ' ') { e.preventDefault(); toggleSlideshow(); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); st.lbZoom = Math.min(400, st.lbZoom + 25); renderLightbox(); }
      else if (e.key === '-') { e.preventDefault(); st.lbZoom = Math.max(25, st.lbZoom - 25); renderLightbox(); }
      else if (e.key === 'i' || e.key === 'I') { e.preventDefault(); st.lbInfoOpen = !st.lbInfoOpen; renderLightbox(); }
      else if (e.key === 'e' || e.key === 'E') { e.preventDefault(); openInPhotoEditor(st.lbList[st.lbIdx]); }
      else if (e.key === 'f' || e.key === 'F') { e.preventDefault(); lightbox.querySelector('.act-lb-fav').click(); }
      else if (e.key === 'r' || e.key === 'R') { e.preventDefault(); rotateCurrentPhoto(90); }
    };
    window.addEventListener('keydown', onKey);

    // Live two-way collaboration sync when Éditeur Photo saves an image
    const onPhotoSaved = async (e) => {
      const detail = (e && e.detail) || {};
      const prevOpen = lightbox.classList.contains('open');
      const prevCurId = prevOpen && st.lbList[st.lbIdx] ? st.lbList[st.lbIdx].id : '';
      const savedId = (detail.share && detail.rel) ? `${detail.share}::${detail.rel}` : '';
      st.duplicates = null;
      st.cacheBust = Date.now();
      await loadLibraryScan(true);
      if (prevOpen) {
        const refreshed = getFilteredPhotos();
        const targetId = (prevCurId && refreshed.some(x => x.id === prevCurId)) ? prevCurId : savedId;
        const nextIdx = refreshed.findIndex(x => x.id === targetId);
        if (nextIdx >= 0) {
          st.lbList = refreshed;
          st.lbIdx = nextIdx;
          renderLightbox();
        } else if (refreshed.length) {
          st.lbList = refreshed;
          st.lbIdx = Math.min(st.lbIdx, refreshed.length - 1);
          renderLightbox();
        }
      }
    };
    window.addEventListener('isrbox:photo-saved', onPhotoSaved);

    meta.cleanups.push(() => {
      clearTimeout(searchDebounce);
      stopSlideshow();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('isrbox:photo-saved', onPhotoSaved);
    });

    meta._photosApi = {
      refresh: () => { st.cacheBust = Date.now(); return loadLibraryScan(false); },
      jumpFolder: (sh, folder) => {
        st.view = `folder:${sh}::${folder || ''}`;
        loadLibraryScan(false);
      }
    };

    loadLibraryScan(false);
    return meta;
  };
})();
