/* IsrBox Archive Studio — Complete Compression & Decompression App */
(function () {
  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    if (l === 'en') return en;
    if (l === 'es') return es || en;
    return fr;
  }

  const ARCHIVE_RE = /\.(?:tar\.(?:gz|bz2|xz|zst)|tgz|tbz2|tbz|txz|tzst|zip|7z|rar|tar|gz|bz2|xz|zst|cbz|cbr|jar)$/i;
  window.isArchiveFile = function (name) {
    return ARCHIVE_RE.test(String(name || '').trim());
  };

  function fmtSz(b) {
    if (typeof formatBytes === 'function') return formatBytes(b || 0);
    const n = Number(b) || 0;
    if (n < 1024) return n + ' o';
    const u = ['Ko', 'Mo', 'Go', 'To'];
    let v = n / 1024, i = 0;
    while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
    return v.toFixed(1) + ' ' + u[i];
  }

  async function apiPost(action, fields = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    Object.entries(fields).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, typeof v === 'string' ? v : JSON.stringify(v));
    });
    const r = await fetch('/api/archive.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.error) || tr('Operation failed.', 'Échec de l’opération.', 'Operación fallida.'));
    return j;
  }

  async function uploadTempFile(file) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'upload_temp');
    fd.append('file', file, file.name);
    const r = await fetch('/api/archive.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j || !j.ok) throw new Error((j && j.error) || tr('Upload failed.', 'Échec de l’import.', 'Error al subir.'));
    return j;
  }

  function triggerTempDownload(token, filename) {
    const url = `/api/archive.php?download_temp=${encodeURIComponent(token)}&name=${encodeURIComponent(filename || 'archive.zip')}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = filename || 'archive.zip';
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function getSharesList() {
    if (typeof INITIAL_FDATA !== 'undefined' && INITIAL_FDATA && Array.isArray(INITIAL_FDATA.shares) && INITIAL_FDATA.shares.length) {
      return INITIAL_FDATA.shares;
    }
    return [{ key: 'home', label: 'Home' }, { key: 'public', label: 'Public' }];
  }

  function notify(msg, type = 'ok') {
    if (typeof showAjaxFlash === 'function') showAjaxFlash(msg, type);
  }

  function stripArcExt(name) {
    return String(name || 'archive').replace(ARCHIVE_RE, '') || 'archive';
  }

  /* ── Multi-Select IsrBox Items Picker (Files & Folders) ─────────────────── */
  function openMultiItemPicker({ initialShare = 'home', initialDir = '', title, onConfirm }) {
    const old = document.getElementById('arc-multi-picker');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'arc-multi-picker';
    modal.className = 'win-modal-bg';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:620px">
        <h3>📦 ${escHtml(title || tr('Select files and folders', 'Sélectionner des fichiers et dossiers', 'Seleccionar archivos y carpetas'))}</h3>
        <div class="act-row" style="margin-bottom:8px">
          <select id="amp-share" class="arc-select" style="flex:1"></select>
          <button type="button" class="arc-btn" id="amp-up">⬆️ ${tr('Up', 'Parent', 'Subir')}</button>
          <button type="button" class="arc-btn" id="amp-all">☑️ ${tr('All', 'Tout', 'Todo')}</button>
        </div>
        <div class="act-row" style="margin-bottom:6px;justify-content:space-between;gap:8px">
          <small style="color:var(--win-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
            ${tr('Folder:', 'Dossier :')} <strong id="amp-path" style="color:var(--win-text)">/</strong>
          </small>
          <input type="search" id="amp-filter" class="arc-search" placeholder="🔍 ${tr('Filter...', 'Filtrer...')}">
        </div>
        <div id="amp-list" class="np-open-list" style="max-height:290px;margin-bottom:10px"></div>
        <div class="act-row" style="justify-content:space-between;align-items:center">
          <small id="amp-count" style="color:var(--win-accent);font-weight:600"></small>
          <div class="act-row">
            <button type="button" class="arc-btn" id="amp-cancel">${tr('Cancel', 'Annuler', 'Cancelar')}</button>
            <button type="button" class="arc-btn primary" id="amp-ok" disabled>➕ ${tr('Add selected', 'Ajouter la sélection', 'Añadir selección')}</button>
          </div>
        </div>
      </div>
    `;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    document.body.appendChild(modal);

    const selShare = modal.querySelector('#amp-share');
    const pathEl = modal.querySelector('#amp-path');
    const filterEl = modal.querySelector('#amp-filter');
    const listEl = modal.querySelector('#amp-list');
    const countEl = modal.querySelector('#amp-count');
    const okBtn = modal.querySelector('#amp-ok');

    selShare.innerHTML = getSharesList().map(s => `<option value="${escHtml(s.key)}">${escHtml(s.label)}</option>`).join('');
    let curShare = initialShare || 'home';
    let curDir = initialDir || '';
    selShare.value = curShare;

    let cached = [];
    const picked = new Map(); // key = share::rel -> item

    function syncCount() {
      const n = picked.size;
      countEl.textContent = n ? `${n} ${tr('item(s) selected', 'élément(s) sélectionné(s)', 'elemento(s) seleccionado(s)')}` : tr('Check files or folders (double-click folder to enter)', 'Cochez des fichiers/dossiers (double-clic pour ouvrir un dossier)', 'Marca archivos/carpetas (doble clic para entrar)');
      okBtn.disabled = n === 0;
    }

    function render() {
      const q = (filterEl.value || '').trim().toLowerCase();
      listEl.innerHTML = '';
      const rows = cached.filter(e => !q || String(e.name).toLowerCase().includes(q));
      if (!rows.length) {
        listEl.innerHTML = `<div style="padding:12px;color:var(--win-muted)">${tr('Empty folder', 'Dossier vide', 'Carpeta vacía')}</div>`;
        return;
      }
      rows.forEach(ent => {
        const k = curShare + '::' + ent.rel;
        const isChecked = picked.has(k);
        const row = document.createElement('div');
        row.className = 'arc-pick-row' + (isChecked ? ' checked' : '');
        const ico = typeof getFileIcon === 'function' ? getFileIcon(ent.name, ent.is_dir) : (ent.is_dir ? '📁' : '📄');
        row.innerHTML = `
          <label style="display:flex;align-items:center;gap:8px;flex:1;min-width:0;cursor:pointer">
            <input type="checkbox" ${isChecked ? 'checked' : ''}>
            <span>${ico}</span>
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:.83rem">${escHtml(ent.name)}</span>
          </label>
          <div style="display:flex;align-items:center;gap:6px;flex-shrink:0">
            <small style="color:var(--win-muted);font-size:.74rem">${ent.is_dir ? tr('Folder', 'Dossier', 'Carpeta') : fmtSz(ent.size)}</small>
            ${ent.is_dir ? `<button type="button" class="arc-mini-btn amp-open-dir">→</button>` : ''}
          </div>
        `;
        const cb = row.querySelector('input[type="checkbox"]');
        cb.onchange = () => {
          if (cb.checked) {
            picked.set(k, { share: curShare, rel: ent.rel, name: ent.name, is_dir: !!ent.is_dir, size: ent.size || 0 });
            row.classList.add('checked');
          } else {
            picked.delete(k);
            row.classList.remove('checked');
          }
          syncCount();
        };
        if (ent.is_dir) {
          row.querySelector('.amp-open-dir').onclick = (e) => { e.stopPropagation(); load(curShare, ent.rel); };
          row.ondblclick = () => load(curShare, ent.rel);
        }
        listEl.appendChild(row);
      });
    }

    async function load(sh, dir) {
      curShare = sh; curDir = dir;
      pathEl.textContent = `${sh} / ${dir}`;
      listEl.innerHTML = `<div style="padding:12px;color:var(--win-muted)">${tr('Loading...', 'Chargement...')}</div>`;
      try {
        const r = await fetch(`/?ajax_list=1&share=${encodeURIComponent(sh)}&path=${encodeURIComponent(dir)}`);
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || 'Error');
        cached = j.entries || [];
        render();
      } catch (e) {
        listEl.innerHTML = `<div style="padding:12px;color:var(--danger)">${escHtml(e.message)}</div>`;
      }
    }

    selShare.onchange = () => load(selShare.value, '');
    filterEl.oninput = render;
    modal.querySelector('#amp-up').onclick = () => {
      if (!curDir) return;
      const p = curDir.split('/'); p.pop();
      load(curShare, p.join('/'));
    };
    modal.querySelector('#amp-all').onclick = () => {
      const q = (filterEl.value || '').trim().toLowerCase();
      const vis = cached.filter(e => !q || String(e.name).toLowerCase().includes(q));
      const allSelected = vis.length > 0 && vis.every(e => picked.has(curShare + '::' + e.rel));
      vis.forEach(e => {
        const k = curShare + '::' + e.rel;
        if (allSelected) picked.delete(k);
        else picked.set(k, { share: curShare, rel: e.rel, name: e.name, is_dir: !!e.is_dir, size: e.size || 0 });
      });
      render();
      syncCount();
    };
    modal.querySelector('#amp-cancel').onclick = () => modal.remove();
    okBtn.onclick = () => {
      const list = Array.from(picked.values());
      modal.remove();
      if (typeof onConfirm === 'function') onConfirm(list);
    };

    syncCount();
    load(curShare, curDir);
  }

  /* ── Destination Folder Picker Modal (with New Folder) ──────────────────── */
  function openFolderPicker({ initialShare = 'home', initialDir = '', title, onConfirm }) {
    const old = document.getElementById('arc-folder-picker');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'arc-folder-picker';
    modal.className = 'win-modal-bg';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:540px">
        <h3>📁 ${escHtml(title || tr('Choose destination folder', 'Choisir le dossier de destination', 'Elegir carpeta de destino'))}</h3>
        <div class="act-row" style="margin-bottom:8px">
          <select id="afp-share" class="arc-select" style="flex:1"></select>
          <button type="button" class="arc-btn" id="afp-up">⬆️</button>
          <button type="button" class="arc-btn" id="afp-mkdir">➕ ${tr('Folder', 'Dossier', 'Carpeta')}</button>
        </div>
        <div style="font-size:.8rem;color:var(--win-muted);margin-bottom:8px">
          ${tr('Location:', 'Emplacement :')} <strong id="afp-path" style="color:var(--win-text)">/</strong>
        </div>
        <div id="afp-list" class="np-open-list" style="max-height:250px;margin-bottom:12px"></div>
        <div class="act-row" style="justify-content:flex-end">
          <button type="button" class="arc-btn" id="afp-cancel">${tr('Cancel', 'Annuler', 'Cancelar')}</button>
          <button type="button" class="arc-btn primary" id="afp-ok">✅ ${tr('Select this folder', 'Choisir ce dossier', 'Elegir esta carpeta')}</button>
        </div>
      </div>
    `;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    document.body.appendChild(modal);

    const selShare = modal.querySelector('#afp-share');
    const pathEl = modal.querySelector('#afp-path');
    const listEl = modal.querySelector('#afp-list');
    selShare.innerHTML = getSharesList().map(s => `<option value="${escHtml(s.key)}">${escHtml(s.label)}</option>`).join('');

    let curShare = initialShare || 'home';
    let curDir = initialDir || '';
    selShare.value = curShare;

    async function load(sh, dir) {
      curShare = sh; curDir = dir;
      pathEl.textContent = `${sh} / ${dir}`;
      listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('Loading...', 'Chargement...')}</div>`;
      try {
        const r = await fetch(`/?ajax_list=1&share=${encodeURIComponent(sh)}&path=${encodeURIComponent(dir)}`);
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || 'Error');
        const dirs = (j.entries || []).filter(e => e.is_dir);
        listEl.innerHTML = '';
        if (!dirs.length) {
          listEl.innerHTML = `<div style="padding:10px;color:var(--win-muted)">${tr('No subfolders here', 'Aucun sous-dossier ici', 'Sin subcarpetas aquí')}</div>`;
          return;
        }
        dirs.forEach(d => {
          const row = document.createElement('div');
          row.className = 'np-open-row';
          const ico = typeof getFileIcon === 'function' ? getFileIcon(d.name, true) : '📁';
          row.innerHTML = `<span>${ico} ${escHtml(d.name)}</span><small style="color:var(--win-muted)">${tr('Open →', 'Ouvrir →', 'Abrir →')}</small>`;
          row.onclick = () => load(curShare, d.rel);
          listEl.appendChild(row);
        });
      } catch (e) {
        listEl.innerHTML = `<div style="padding:10px;color:var(--danger)">${escHtml(e.message)}</div>`;
      }
    }

    selShare.onchange = () => load(selShare.value, '');
    modal.querySelector('#afp-up').onclick = () => {
      if (!curDir) return;
      const p = curDir.split('/'); p.pop();
      load(curShare, p.join('/'));
    };
    modal.querySelector('#afp-mkdir').onclick = async () => {
      const name = prompt(tr('New folder name:', 'Nom du nouveau dossier :', 'Nombre de la nueva carpeta:'));
      if (!name || !name.trim()) return;
      try {
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', 'mkdir');
        fd.append('share', curShare);
        fd.append('path', curDir);
        fd.append('folder_name', name.trim());
        const r = await fetch('/?ajax=1', { method: 'POST', body: fd });
        const j = await r.json();
        if (!j.ok) throw new Error(j.error || 'Error');
        load(curShare, curDir);
      } catch (e) {
        alert(e.message);
      }
    };
    modal.querySelector('#afp-cancel').onclick = () => modal.remove();
    modal.querySelector('#afp-ok').onclick = () => {
      modal.remove();
      if (typeof onConfirm === 'function') onConfirm(curShare, curDir);
    };

    load(curShare, curDir);
  }

  /* ── Main Archive Studio Window ─────────────────────────────────────────── */
  window.openArchiveWindow = function (share = '', rel = '', name = '', opts = {}) {
    const startMode = opts.mode || (opts.items && opts.items.length ? 'create' : 'browse');
    const winTitle = name ? `${name} — ${tr('Archive Studio', 'Archiveur', 'Archivador')}` : tr('Archive Studio', 'Archiveur IsrBox', 'Archivador IsrBox');

    const meta = createOSWindow({
      title: winTitle,
      icon: '📦',
      width: 1040,
      height: 670,
      type: 'archive'
    });

    const st = {
      mode: startMode,
      status: null,
      // Active opened archive
      arcShare: share || '',
      arcRel: rel || '',
      arcName: name || (rel ? rel.split('/').pop() : ''),
      arcPassword: '',
      listing: null,
      curSubdir: '',
      search: '',
      sortCol: 'name',
      sortDir: 'asc',
      selected: new Set(),
      previewEntry: null,
      // Create queue
      queue: Array.isArray(opts.items) ? opts.items.map(it => ({ ...it })) : [],
      createFmt: 'zip',
      createLevel: 'normal',
      createDestMode: 'share', // 'share' | 'download'
      createDstShare: opts.dstShare || share || 'home',
      createDstDir: opts.dstDir !== undefined ? opts.dstDir : (rel && rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''),
      lastCreated: null,
    };
    meta.archiveState = st;

    meta.bodyEl.innerHTML = `
      <div class="arc-shell">
        <div class="arc-topbar">
          <div class="arc-mode-seg">
            <button type="button" class="arc-mode-btn" data-mode="browse">📂 ${tr('Explore & Extract', 'Explorer & Extraire', 'Explorar y Extraer')}</button>
            <button type="button" class="arc-mode-btn" data-mode="create">🗜️ ${tr('Compress / Create', 'Compresser / Créer', 'Comprimir / Crear')}</button>
          </div>
          <div class="arc-top-actions">
            <button type="button" class="arc-btn act-open-smb">📁 ${tr('Open from IsrBox', 'Ouvrir d’IsrBox', 'Abrir de IsrBox')}</button>
            <button type="button" class="arc-btn act-open-pc">💻 ${tr('Open from PC', 'Ouvrir du PC', 'Abrir del PC')}</button>
            <span class="arc-codec-pill act-codec-pill" title="Codecs">⏳ Codecs…</span>
            <input type="file" class="arc-pc-open-inp" style="display:none">
            <input type="file" class="arc-pc-add-inp" multiple style="display:none">
          </div>
        </div>

        <!-- BROWSE / EXTRACT PANE -->
        <div class="arc-pane arc-pane-browse">
          <div class="arc-welcome">
            <div class="arc-welcome-hero">
              <div data-app-icon="archive" data-icon-size="xl">📦</div>
              <h3>${tr('IsrBox Archive Studio', 'Archiveur IsrBox', 'Archivador IsrBox')}</h3>
              <p>${tr('Inspect, preview, extract, create, encrypt, test and convert archives directly on your server.', 'Explorez, prévisualisez, extrayez, créez, chiffrez, testez et convertissez vos archives directement sur votre serveur.', 'Explora, previsualiza, extrae, crea, cifra, prueba y convierte archivos directamente en tu servidor.')}</p>
            </div>
            <div class="arc-welcome-cards">
              <button type="button" class="arc-wcard act-open-smb">
                <span class="awc-ico">📁</span>
                <strong>${tr('Open an Archive', 'Ouvrir une archive', 'Abrir un archivo')}</strong>
                <small>${tr('Browse ZIP, 7Z, RAR, TAR, GZ, XZ… on IsrBox', 'Parcourir ZIP, 7Z, RAR, TAR, GZ, XZ… sur IsrBox', 'Explorar ZIP, 7Z, RAR, TAR, GZ, XZ…')}</small>
              </button>
              <button type="button" class="arc-wcard act-open-pc">
                <span class="awc-ico">💻</span>
                <strong>${tr('Drop / Upload from PC', 'Importer depuis le PC', 'Subir desde el PC')}</strong>
                <small>${tr('Inspect or extract a local archive into IsrBox', 'Inspecter ou extraire une archive locale', 'Inspeccionar o extraer un archivo local')}</small>
              </button>
              <button type="button" class="arc-wcard act-go-create">
                <span class="awc-ico">🗜️</span>
                <strong>${tr('Create New Archive', 'Créer une archive', 'Crear nuevo archivo')}</strong>
                <small>${tr('Compress folders & files with optional AES-256 encryption', 'Compresser fichiers & dossiers avec chiffrement AES-256', 'Comprimir archivos y carpetas con cifrado AES-256')}</small>
              </button>
            </div>
            <div class="arc-formats-strip">
              <span class="arc-fmt-tag">.ZIP</span><span class="arc-fmt-tag">.7Z</span><span class="arc-fmt-tag">.RAR</span>
              <span class="arc-fmt-tag">.TAR.GZ</span><span class="arc-fmt-tag">.TAR.XZ</span><span class="arc-fmt-tag">.TAR.BZ2</span>
              <span class="arc-fmt-tag">.TAR.ZST</span><span class="arc-fmt-tag">.TAR</span><span class="arc-fmt-tag">.GZ / .XZ / .BZ2</span>
            </div>
          </div>

          <div class="arc-loaded" style="display:none;flex:1;min-height:0;flex-direction:column;overflow:hidden">
            <div class="arc-actionbar">
              <div class="arc-action-group">
                <button type="button" class="arc-btn primary act-extract-all">📂 ${tr('Extract All…', 'Tout extraire…', 'Extraer todo…')}</button>
                <button type="button" class="arc-btn act-extract-sel" disabled>📤 ${tr('Extract Selected', 'Extraire la sélection', 'Extraer selección')}</button>
                <div class="arc-sep"></div>
                <button type="button" class="arc-btn act-add-items" title="${tr('Add files/folders into archive', 'Ajouter des fichiers/dossiers à l’archive')}">➕ ${tr('Add', 'Ajouter', 'Añadir')}</button>
                <button type="button" class="arc-btn danger act-del-entries" disabled>🗑️ ${tr('Delete', 'Supprimer', 'Eliminar')}</button>
              </div>
              <div class="arc-action-group">
                <button type="button" class="arc-btn act-test">✅ ${tr('Test Integrity', 'Tester', 'Probar')}</button>
                <button type="button" class="arc-btn act-convert">🔄 ${tr('Convert', 'Convertir', 'Convertir')}</button>
                <button type="button" class="arc-btn act-dl-arc">⬇️ ${tr('Download', 'Télécharger', 'Descargar')}</button>
              </div>
            </div>

            <div class="arc-pw-banner">
              <span>🔐 <strong>${tr('Encrypted archive:', 'Archive chiffrée :')}</strong></span>
              <input type="password" class="arc-pw-inp" placeholder="${tr('Enter archive password…', 'Mot de passe de l’archive…')}">
              <button type="button" class="arc-btn primary sm act-pw-unlock">🔓 ${tr('Unlock', 'Déverrouiller', 'Desbloquear')}</button>
            </div>

            <div class="arc-browse-body">
              <aside class="arc-sidebar">
                <div class="arc-stats-card"></div>
                <div class="arc-tree-hdr">${tr('Folders', 'Arborescence', 'Carpetas')}</div>
                <div class="arc-tree"></div>
              </aside>
              <section class="arc-main">
                <div class="arc-nav-bar">
                  <div class="arc-crumbs"></div>
                  <input type="search" class="arc-search" placeholder="🔍 ${tr('Search inside archive…', 'Rechercher dans l’archive…', 'Buscar en el archivo…')}">
                </div>
                <div class="arc-table-wrap">
                  <table class="arc-table">
                    <thead>
                      <tr>
                        <th style="width:32px"><input type="checkbox" class="arc-chk-all"></th>
                        <th data-sort="name">${tr('Name', 'Nom', 'Nombre')}</th>
                        <th data-sort="size" style="width:92px">${tr('Size', 'Taille', 'Tamaño')}</th>
                        <th data-sort="packed" style="width:96px">${tr('Packed', 'Compressé', 'Comprimido')}</th>
                        <th data-sort="mtime" style="width:128px">${tr('Modified', 'Modifié', 'Modificado')}</th>
                        <th style="width:82px"></th>
                      </tr>
                    </thead>
                    <tbody class="arc-tbody"></tbody>
                  </table>
                </div>
              </section>
              <aside class="arc-preview">
                <div class="arc-prev-head">
                  <span class="arc-prev-title"></span>
                  <button type="button" class="arc-mini-btn act-prev-close">✕</button>
                </div>
                <div class="arc-prev-body"></div>
                <div class="arc-prev-foot">
                  <button type="button" class="arc-btn sm act-prev-dl">⬇️ ${tr('Download', 'Télécharger', 'Descargar')}</button>
                </div>
              </aside>
            </div>
          </div>
        </div>

        <!-- CREATE / COMPRESS PANE -->
        <div class="arc-pane arc-pane-create">
          <div class="arc-create-grid">
            <div class="arc-card">
              <div class="arc-card-head">
                <h4>📋 ${tr('Files & Folders to Compress', 'Fichiers & Dossiers à compresser', 'Archivos y Carpetas a comprimir')} <span class="arc-q-badge" style="color:var(--win-accent)">(0)</span></h4>
                <div class="arc-action-group">
                  <button type="button" class="arc-btn sm primary act-q-add-smb">➕ ${tr('From IsrBox', 'Depuis IsrBox', 'Desde IsrBox')}</button>
                  <button type="button" class="arc-btn sm act-q-add-pc">💻 ${tr('From PC', 'Du PC', 'Del PC')}</button>
                  <button type="button" class="arc-btn sm danger act-q-clear">🧹</button>
                </div>
              </div>
              <div class="arc-card-body">
                <div class="arc-queue-list"></div>
              </div>
            </div>

            <div class="arc-card">
              <div class="arc-card-head">
                <h4>⚙️ ${tr('Compression Settings', 'Paramètres de compression', 'Ajustes de compresión')}</h4>
              </div>
              <div class="arc-card-body">
                <div class="arc-field">
                  <label>${tr('Archive Name', 'Nom de l’archive', 'Nombre del archivo')}</label>
                  <input type="text" class="arc-input arc-cr-name" value="archive.zip" placeholder="mon-archive.zip">
                </div>

                <div class="arc-field">
                  <label>${tr('Archive Format', 'Format d’archive', 'Formato')}</label>
                  <div class="arc-fmt-grid">
                    <button type="button" class="arc-fmt-opt active" data-fmt="zip"><strong>.ZIP</strong><small>${tr('Universal', 'Universel')}</small></button>
                    <button type="button" class="arc-fmt-opt" data-fmt="7z"><strong>.7Z</strong><small>${tr('Ultra LZMA2', 'Ultra LZMA2')}</small></button>
                    <button type="button" class="arc-fmt-opt" data-fmt="tar.gz"><strong>.TAR.GZ</strong><small>${tr('Linux Fast', 'Rapide')}</small></button>
                    <button type="button" class="arc-fmt-opt" data-fmt="tar.xz"><strong>.TAR.XZ</strong><small>${tr('High Ratio', 'Compact')}</small></button>
                    <button type="button" class="arc-fmt-opt" data-fmt="tar.bz2"><strong>.TAR.BZ2</strong><small>BZip2</small></button>
                    <button type="button" class="arc-fmt-opt" data-fmt="tar.zst"><strong>.TAR.ZST</strong><small>Zstandard</small></button>
                    <button type="button" class="arc-fmt-opt" data-fmt="tar"><strong>.TAR</strong><small>${tr('No Comp.', 'Sans comp.')}</small></button>
                  </div>
                </div>

                <div class="arc-field">
                  <label>${tr('Compression Level', 'Niveau de compression', 'Nivel de compresión')}</label>
                  <div class="arc-lvl-seg">
                    <button type="button" class="arc-lvl-btn" data-lvl="store">${tr('Store', 'Stockage', 'Sin comp.')}</button>
                    <button type="button" class="arc-lvl-btn" data-lvl="fast">${tr('Fast', 'Rapide', 'Rápido')}</button>
                    <button type="button" class="arc-lvl-btn active" data-lvl="normal">${tr('Normal', 'Normal', 'Normal')}</button>
                    <button type="button" class="arc-lvl-btn" data-lvl="max">${tr('Maximum', 'Maximum', 'Máximo')}</button>
                  </div>
                </div>

                <div class="arc-field arc-cr-pw-wrap">
                  <label>🔐 ${tr('Password Protection (Optional AES-256)', 'Mot de passe (Optionnel AES-256)', 'Contraseña (Opcional AES-256)')}</label>
                  <input type="password" class="arc-input arc-cr-pw" autocomplete="new-password" placeholder="${tr('Leave empty for no encryption', 'Laisser vide pour ne pas chiffrer', 'Dejar vacío sin cifrado')}">
                </div>

                <div class="arc-field">
                  <label>${tr('Destination', 'Destination', 'Destino')}</label>
                  <div class="arc-mode-seg" style="width:100%">
                    <button type="button" class="arc-mode-btn active act-dst-mode" data-dmode="share" style="flex:1;justify-content:center">📁 ${tr('Save to IsrBox', 'Enregistrer sur IsrBox', 'Guardar en IsrBox')}</button>
                    <button type="button" class="arc-mode-btn act-dst-mode" data-dmode="download" style="flex:1;justify-content:center">⬇️ ${tr('Download to PC', 'Télécharger sur PC', 'Descargar al PC')}</button>
                  </div>
                  <div class="arc-dest-row arc-cr-dst-row" style="margin-top:4px">
                    <div class="arc-dest-path"></div>
                    <button type="button" class="arc-btn sm act-pick-dst">${tr('Browse…', 'Parcourir…', 'Explorar…')}</button>
                  </div>
                </div>

                <div class="arc-field">
                  <label>${tr('Exclude Patterns (comma-separated)', 'Exclure (séparés par virgule)', 'Excluir patrones')}</label>
                  <input type="text" class="arc-input arc-cr-excl" value=".DS_Store, Thumbs.db, *.tmp" placeholder=".DS_Store, *.tmp, node_modules">
                </div>

                <div class="arc-cr-result" style="display:none"></div>

                <button type="button" class="arc-btn primary act-do-create" style="padding:10px 14px;font-size:.88rem;width:100%;margin-top:auto">
                  🗜️ ${tr('Create Archive', 'Créer l’archive', 'Crear archivo')}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div class="arc-statusbar">
          <span class="arc-st-left">${tr('Ready', 'Prêt', 'Listo')}</span>
          <span class="arc-st-right"></span>
        </div>

        <div class="arc-busy">
          <div class="arc-busy-card"><div class="arc-spin"></div><span class="arc-busy-txt">${tr('Processing…', 'Traitement…')}</span></div>
        </div>
      </div>
    `;

    if (window.IsrIcons) window.IsrIcons.hydrate(meta.bodyEl);

    const root = meta.bodyEl.querySelector('.arc-shell');
    const busyEl = root.querySelector('.arc-busy');
    const busyTxt = root.querySelector('.arc-busy-txt');
    const stLeft = root.querySelector('.arc-st-left');
    const stRight = root.querySelector('.arc-st-right');
    const codecPill = root.querySelector('.act-codec-pill');

    function setBusy(on, label = '') {
      busyEl.classList.toggle('show', !!on);
      if (label) busyTxt.textContent = label;
    }

    function setMode(m) {
      st.mode = m;
      root.querySelectorAll('.arc-topbar .arc-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === m));
      root.querySelector('.arc-pane-browse').classList.toggle('active', m === 'browse');
      root.querySelector('.arc-pane-create').classList.toggle('active', m === 'create');
      if (m === 'create') renderQueue();
    }

    /* ── Codec status & optional admin install ─────────────────────────── */
    async function loadCodecStatus() {
      try {
        const res = await apiPost('status');
        st.status = res;
        const t = res.tools || {};
        if (res.full_codecs) {
          codecPill.className = 'arc-codec-pill full act-codec-pill';
          codecPill.textContent = '✅ ZIP · 7Z · RAR · TAR · ZSTD';
          codecPill.title = tr('All archive codecs installed', 'Tous les codecs d’archives sont installés');
          codecPill.onclick = null;
        } else {
          codecPill.className = 'arc-codec-pill partial act-codec-pill';
          const avail = ['ZIP', 'TAR', t['7z'] ? '7Z' : null, t.zstd ? 'ZSTD' : null].filter(Boolean).join(' · ');
          codecPill.textContent = (IS_ADMIN ? '⚡ ' : 'ℹ️ ') + avail + (IS_ADMIN ? ' (+7Z/ZSTD)' : '');
          codecPill.title = IS_ADMIN
            ? tr('Click to install p7zip-full + zip + zstd for 7Z, RAR & AES-256 support', 'Cliquez pour installer p7zip-full + zip + zstd (support 7Z, RAR & AES-256)')
            : tr('Standard ZIP & TAR active (Admin can install 7Z/ZSTD)', 'ZIP & TAR actifs (un admin peut installer 7Z/ZSTD)');
          codecPill.onclick = IS_ADMIN ? async () => {
            if (!confirm(tr('Install extra archive codecs (p7zip-full, zip, unzip, zstd)?', 'Installer le pack de codecs complet (p7zip-full, zip, unzip, zstd) ?', '¿Instalar códecs adicionales (p7zip-full, zip, unzip, zstd)?'))) return;
            setBusy(true, tr('Installing 7z & zstd codecs…', 'Installation des codecs 7z & zstd…'));
            try {
              await apiPost('install');
              notify(tr('Archive codecs installed!', 'Codecs d’archives installés !'), 'ok');
              await loadCodecStatus();
            } catch (e) {
              notify(e.message, 'err');
            } finally {
              setBusy(false);
            }
          } : null;
        }
        // Enable/disable format cards based on write_formats
        const wf = new Set(res.write_formats || ['zip', 'tar.gz', 'tar.xz', 'tar.bz2', 'tar']);
        root.querySelectorAll('.arc-fmt-opt').forEach(btn => {
          btn.disabled = !wf.has(btn.dataset.fmt);
        });
      } catch (e) {
        codecPill.textContent = '⚠️ Codecs';
      }
    }

    /* ── Archive Loading & Tree/Table Rendering ────────────────────────── */
    async function loadArchive(sh, rPath, dispName, password = '') {
      st.arcShare = sh;
      st.arcRel = rPath;
      st.arcName = dispName || (rPath ? rPath.split('/').pop() : 'archive');
      st.arcPassword = password || '';
      st.curSubdir = '';
      st.search = '';
      st.selected.clear();
      closePreview();
      setMode('browse');
      setBusy(true, tr('Reading archive…', 'Lecture de l’archive…'));
      try {
        const res = await apiPost('list', { share: sh, rel: rPath, password: st.arcPassword, name: st.arcName });
        st.listing = res;
        meta.titleEl.textContent = `${st.arcName} — ${tr('Archive Studio', 'Archiveur')}`;
        meta.taskLabelEl.textContent = st.arcName;
        if (typeof saveOpenWindowsSession === 'function') saveOpenWindowsSession();

        root.querySelector('.arc-welcome').style.display = 'none';
        root.querySelector('.arc-loaded').style.display = 'flex';
        const pwBanner = root.querySelector('.arc-pw-banner');
        pwBanner.classList.toggle('show', !!(res.needs_password || (res.encrypted && !st.arcPassword)));

        root.querySelector('.act-add-items').disabled = !res.can_modify;
        root.querySelector('.arc-search').value = '';
        renderStats();
        renderTree();
        renderTable();
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    function renderStats() {
      const box = root.querySelector('.arc-stats-card');
      const L = st.listing;
      if (!L) { box.innerHTML = ''; return; }
      const ratio = Math.max(0, Math.min(100, Number(L.ratio_pct) || 0));
      const shortSha = L.sha256 ? (L.sha256.slice(0, 12) + '…' + L.sha256.slice(-6)) : '';
      box.innerHTML = `
        <div class="arc-stats-head">
          <span class="arc-stats-name" title="${escHtml(st.arcName)}">${escHtml(st.arcName)}</span>
          <span class="arc-fmt-badge">${escHtml(L.format || '')}</span>
        </div>
        <div>
          <div class="arc-ratio-row">
            <span>${tr('Compression saved', 'Gain compression', 'Ahorro')}</span>
            <strong style="color:var(--win-accent)">${L.ratio_pct > 0 ? '-' + L.ratio_pct + '%' : '0%'}</strong>
          </div>
          <div class="arc-ratio-bar"><div class="arc-ratio-fill" style="width:${ratio}%"></div></div>
        </div>
        <div class="arc-stats-grid">
          <div class="arc-stat-box"><small>${tr('Archive', 'Archive')}</small><strong>${fmtSz(L.archive_size)}</strong></div>
          <div class="arc-stat-box"><small>${tr('Unpacked', 'Décompressé')}</small><strong>${fmtSz(L.total_size)}</strong></div>
          <div class="arc-stat-box"><small>${tr('Files', 'Fichiers')}</small><strong>${L.file_count}</strong></div>
          <div class="arc-stat-box"><small>${tr('Security', 'Sécurité')}</small><strong>${L.encrypted ? '🔐 ' + tr('Encrypted', 'Chiffré') : '🔓 ' + tr('Standard', 'Standard')}</strong></div>
        </div>
        ${L.sha256 ? `
          <div class="arc-sha-row" title="SHA-256: ${escHtml(L.sha256)}">
            <span>SHA256</span>
            <code>${escHtml(shortSha)}</code>
            <button type="button" class="act-copy-sha" title="${tr('Copy SHA-256', 'Copier SHA-256')}">📋</button>
          </div>
        ` : ''}
      `;
      const copyBtn = box.querySelector('.act-copy-sha');
      if (copyBtn) {
        copyBtn.onclick = () => {
          navigator.clipboard?.writeText(L.sha256);
          notify(tr('SHA-256 copied!', 'Empreinte SHA-256 copiée !'), 'ok');
        };
      }
    }

    function buildVirtualDirs(entries) {
      const dirs = new Map(); // '' -> count
      dirs.set('', 0);
      for (const e of entries) {
        const parts = String(e.path || '').split('/');
        if (e.is_dir) {
          let acc = '';
          for (const p of parts) {
            acc = acc ? acc + '/' + p : p;
            if (!dirs.has(acc)) dirs.set(acc, 0);
          }
        } else {
          dirs.set('', (dirs.get('') || 0) + 1);
          let acc = '';
          for (let i = 0; i < parts.length - 1; i++) {
            acc = acc ? acc + '/' + parts[i] : parts[i];
            dirs.set(acc, (dirs.get(acc) || 0) + 1);
          }
        }
      }
      return Array.from(dirs.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    }

    function renderTree() {
      const treeEl = root.querySelector('.arc-tree');
      const L = st.listing;
      if (!L) { treeEl.innerHTML = ''; return; }
      const dirs = buildVirtualDirs(L.entries || []);
      treeEl.innerHTML = '';
      dirs.forEach(([dirPath, fileCnt]) => {
        const depth = dirPath ? dirPath.split('/').length : 0;
        const label = dirPath ? dirPath.split('/').pop() : tr('Root', 'Racine', 'Raíz');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'arc-tree-node' + (st.curSubdir === dirPath ? ' active' : '');
        btn.style.paddingLeft = (8 + Math.min(depth, 5) * 14) + 'px';
        btn.innerHTML = `<span>${dirPath ? '📁' : '📦'}</span><span class="atn-lbl">${escHtml(label)}</span><span class="atn-cnt">${fileCnt}</span>`;
        btn.onclick = () => {
          st.curSubdir = dirPath;
          st.search = '';
          root.querySelector('.arc-search').value = '';
          renderTree();
          renderTable();
        };
        treeEl.appendChild(btn);
      });
    }

    function getVisibleItems() {
      const L = st.listing;
      if (!L || !Array.isArray(L.entries)) return [];
      const q = (st.search || '').trim().toLowerCase();

      // If searching, show flat filtered list across entire archive
      if (q) {
        return L.entries.filter(e => String(e.path).toLowerCase().includes(q));
      }

      // Otherwise synthesize immediate children of st.curSubdir
      const prefix = st.curSubdir ? st.curSubdir + '/' : '';
      const childMap = new Map();
      for (const e of L.entries) {
        if (!e.path.startsWith(prefix)) continue;
        const rest = e.path.slice(prefix.length);
        if (!rest) continue;
        const slash = rest.indexOf('/');
        if (slash === -1) {
          childMap.set(e.path, e);
        } else {
          const dirName = rest.slice(0, slash);
          const dirFull = prefix + dirName;
          if (!childMap.has(dirFull)) {
            childMap.set(dirFull, {
              path: dirFull, name: dirName, is_dir: true, size: 0, compressed_size: 0, mtime: e.mtime || '', encrypted: false
            });
          }
        }
      }
      const list = Array.from(childMap.values());
      const mult = st.sortDir === 'asc' ? 1 : -1;
      list.sort((a, b) => {
        if (a.is_dir !== b.is_dir) return a.is_dir ? -1 : 1;
        if (st.sortCol === 'size') return ((a.size || 0) - (b.size || 0)) * mult;
        if (st.sortCol === 'packed') return ((a.compressed_size || 0) - (b.compressed_size || 0)) * mult;
        if (st.sortCol === 'mtime') return String(a.mtime || '').localeCompare(String(b.mtime || '')) * mult;
        return String(a.name || '').localeCompare(String(b.name || '')) * mult;
      });
      return list;
    }

    function renderCrumbs() {
      const box = root.querySelector('.arc-crumbs');
      box.innerHTML = '';
      const addCrumb = (lbl, path, isCur) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'arc-crumb' + (isCur ? ' current' : '');
        b.textContent = lbl;
        b.onclick = () => { st.curSubdir = path; renderTree(); renderTable(); };
        box.appendChild(b);
      };
      const parts = st.curSubdir ? st.curSubdir.split('/') : [];
      addCrumb('📦 ' + tr('Root', 'Racine', 'Raíz'), '', parts.length === 0);
      let acc = '';
      parts.forEach((p, idx) => {
        const sep = document.createElement('span');
        sep.textContent = '/';
        sep.style.color = 'var(--win-muted)';
        box.appendChild(sep);
        acc = acc ? acc + '/' + p : p;
        addCrumb(p, acc, idx === parts.length - 1);
      });
    }

    function syncSelectionButtons() {
      const n = st.selected.size;
      const extSelBtn = root.querySelector('.act-extract-sel');
      const delBtn = root.querySelector('.act-del-entries');
      extSelBtn.disabled = n === 0;
      extSelBtn.textContent = n ? `📤 ${tr('Extract Selected', 'Extraire sélection')} (${n})` : `📤 ${tr('Extract Selected', 'Extraire sélection')}`;
      delBtn.disabled = n === 0 || !(st.listing && st.listing.can_modify);
      stRight.textContent = n ? `${n} ${tr('selected', 'sélectionné(s)')}` : '';
    }

    function renderTable() {
      renderCrumbs();
      const tbody = root.querySelector('.arc-tbody');
      const chkAll = root.querySelector('.arc-chk-all');
      const items = getVisibleItems();
      tbody.innerHTML = '';

      if (!items.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--win-muted)">${st.listing && st.listing.needs_password ? '🔐 ' + tr('Enter password above to unlock archive', 'Saisissez le mot de passe ci-dessus pour déverrouiller') : tr('No entries in this folder', 'Aucun élément dans ce dossier')}</td></tr>`;
        if (chkAll) chkAll.checked = false;
        syncSelectionButtons();
        return;
      }

      // Parent ".." row when inside a subfolder
      if (st.curSubdir && !st.search) {
        const upTr = document.createElement('tr');
        upTr.className = 'arc-row';
        upTr.innerHTML = `<td></td><td colspan="5"><div class="arc-name-cell"><span>⬆️</span><span class="arc-name-txt">..</span></div></td>`;
        upTr.onclick = () => {
          const p = st.curSubdir.split('/'); p.pop();
          st.curSubdir = p.join('/');
          renderTree();
          renderTable();
        };
        tbody.appendChild(upTr);
      }

      items.forEach(item => {
        const isSel = st.selected.has(item.path);
        const trEl = document.createElement('tr');
        trEl.className = 'arc-row' + (isSel ? ' selected' : '');
        const ico = typeof getFileIcon === 'function' ? getFileIcon(item.name, item.is_dir) : (item.is_dir ? '📁' : '📄');
        const disp = st.search ? item.path : item.name;
        trEl.innerHTML = `
          <td><input type="checkbox" class="arc-row-chk" ${isSel ? 'checked' : ''}></td>
          <td>
            <div class="arc-name-cell">
              <span>${ico}</span>
              <span class="arc-name-txt" title="${escHtml(item.path)}">${escHtml(disp)}</span>
              ${item.encrypted ? '<span class="arc-lock-tag" title="Encrypted">🔐</span>' : ''}
            </div>
          </td>
          <td style="font-variant-numeric:tabular-nums">${item.is_dir ? '—' : fmtSz(item.size)}</td>
          <td style="font-variant-numeric:tabular-nums;color:var(--win-muted)">${item.is_dir || !item.compressed_size ? '—' : fmtSz(item.compressed_size)}</td>
          <td style="color:var(--win-muted);font-size:.76rem">${escHtml(item.mtime || '—')}</td>
          <td>
            ${item.is_dir ? '' : `
              <div class="arc-row-acts">
                <button type="button" class="arc-mini-btn act-row-prev" title="${tr('Preview', 'Aperçu')}">👁️</button>
                <button type="button" class="arc-mini-btn act-row-dl" title="${tr('Download file', 'Télécharger ce fichier')}">⬇️</button>
              </div>
            `}
          </td>
        `;
        const chk = trEl.querySelector('.arc-row-chk');
        chk.onclick = (e) => e.stopPropagation();
        chk.onchange = () => {
          if (chk.checked) st.selected.add(item.path);
          else st.selected.delete(item.path);
          trEl.classList.toggle('selected', chk.checked);
          syncSelectionButtons();
        };
        trEl.onclick = () => {
          if (item.is_dir) return;
          openPreview(item);
        };
        trEl.ondblclick = () => {
          if (item.is_dir) {
            st.curSubdir = item.path;
            st.search = '';
            root.querySelector('.arc-search').value = '';
            renderTree();
            renderTable();
          } else {
            openPreview(item);
          }
        };
        if (!item.is_dir) {
          trEl.querySelector('.act-row-prev').onclick = (e) => { e.stopPropagation(); openPreview(item); };
          trEl.querySelector('.act-row-dl').onclick = (e) => { e.stopPropagation(); downloadSingleEntry(item.path); };
        }
        tbody.appendChild(trEl);
      });

      if (chkAll) {
        chkAll.checked = items.length > 0 && items.every(i => st.selected.has(i.path));
      }
      stLeft.textContent = `${items.length} ${tr('item(s) shown', 'élément(s) affiché(s)')} • ${st.listing.file_count} ${tr('files total', 'fichiers au total')}`;
      syncSelectionButtons();
    }

    /* ── Slide-Over File Preview & Single Download ─────────────────────── */
    function closePreview() {
      st.previewEntry = null;
      root.querySelector('.arc-preview').classList.remove('open');
    }

    async function openPreview(item) {
      st.previewEntry = item;
      const drawer = root.querySelector('.arc-preview');
      const titleEl = drawer.querySelector('.arc-prev-title');
      const bodyEl = drawer.querySelector('.arc-prev-body');
      titleEl.textContent = item.name;
      drawer.classList.add('open');
      bodyEl.innerHTML = `<div style="color:var(--win-muted);padding:12px">${tr('Loading preview…', 'Chargement de l’aperçu…')}</div>`;
      try {
        const res = await apiPost('preview', {
          share: st.arcShare, rel: st.arcRel, entry: item.path, password: st.arcPassword, name: st.arcName
        });
        if (res.kind === 'image') {
          const okUri = /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,[A-Za-z0-9+/=\s]+$/i.test(String(res.data_uri || ''));
          bodyEl.innerHTML = okUri
            ? `<img class="arc-prev-img" alt="${escHtml(res.name)}"><small style="color:var(--win-muted)">${escHtml(res.mime)} · ${fmtSz(res.size)}</small>`
            : `<small style="color:var(--win-muted)">${tr('Image preview blocked (invalid data URI).', 'Aperçu image bloqué.')}</small>`;
          if (okUri) bodyEl.querySelector('.arc-prev-img').src = res.data_uri;
        } else if (res.kind === 'text') {
          bodyEl.innerHTML = `
            <small style="color:var(--win-muted)">${fmtSz(res.size)}${res.truncated ? ' (' + tr('truncated', 'tronqué') + ')' : ''}</small>
            <pre class="arc-prev-code"></pre>
          `;
          bodyEl.querySelector('.arc-prev-code').textContent = res.content || '';
        } else {
          bodyEl.innerHTML = `
            <div style="padding:18px;text-align:center;color:var(--win-muted)">
              <div style="font-size:2.2rem;margin-bottom:8px">📦</div>
              <strong>${escHtml(res.name)}</strong><br>
              <small>${tr('Binary file', 'Fichier binaire')} · ${fmtSz(res.size)}</small><br><br>
              <small>${tr('Click Download below to save this file to your computer.', 'Cliquez sur Télécharger ci-dessous pour enregistrer ce fichier.')}</small>
            </div>
          `;
        }
      } catch (e) {
        if (String(e.message).includes('PASSWORD_REQUIRED')) {
          root.querySelector('.arc-pw-banner').classList.add('show');
          bodyEl.innerHTML = `<div style="color:var(--warn);padding:12px">🔐 ${tr('Archive password required. Unlock above first.', 'Mot de passe requis. Déverrouillez l’archive ci-dessus.')}</div>`;
        } else {
          bodyEl.innerHTML = `<div style="color:var(--danger);padding:12px">${escHtml(e.message)}</div>`;
        }
      }
    }

    async function downloadSingleEntry(entryPath) {
      setBusy(true, tr('Extracting file for download…', 'Extraction du fichier…'));
      try {
        const res = await apiPost('extract_one', {
          share: st.arcShare, rel: st.arcRel, entry: entryPath, password: st.arcPassword, name: st.arcName
        });
        triggerTempDownload(res.token, res.name);
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    /* ── Extract Modal ─────────────────────────────────────────────────── */
    function openExtractModal(onlySelected = false) {
      if (!st.listing) return;
      const old = document.getElementById('arc-extract-modal');
      if (old) old.remove();

      let dstShare = (st.arcShare && st.arcShare !== '__temp__') ? st.arcShare : 'home';
      let dstDir = (st.arcShare && st.arcShare !== '__temp__' && st.arcRel.includes('/'))
        ? st.arcRel.slice(0, st.arcRel.lastIndexOf('/'))
        : '';

      const modal = document.createElement('div');
      modal.id = 'arc-extract-modal';
      modal.className = 'win-modal-bg';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:500px">
          <h3>📂 ${onlySelected ? tr('Extract Selected Entries', 'Extraire la sélection', 'Extraer selección') : tr('Extract Archive', 'Extraire l’archive', 'Extraer archivo')}</h3>
          <div style="display:flex;flex-direction:column;gap:12px;margin:12px 0">
            <div class="arc-field">
              <label>${tr('Destination Folder', 'Dossier de destination', 'Carpeta de destino')}</label>
              <div class="arc-dest-row">
                <div class="arc-dest-path" id="aem-dst">${escHtml(dstShare + ' / ' + dstDir)}</div>
                <button type="button" class="arc-btn sm" id="aem-pick">${tr('Browse…', 'Parcourir…', 'Explorar…')}</button>
              </div>
            </div>

            <label style="display:flex;align-items:center;gap:8px;font-size:.83rem;cursor:pointer">
              <input type="checkbox" id="aem-sub" checked>
              <span>${tr('Create subfolder', 'Créer un sous-dossier')} <strong>${escHtml(stripArcExt(st.arcName))}/</strong></span>
            </label>

            <label style="display:flex;align-items:center;gap:8px;font-size:.83rem;cursor:pointer">
              <input type="checkbox" id="aem-flat">
              <span>${tr('Flatten directory structure (extract all files into one folder)', 'Aplatir les dossiers (tous les fichiers au même niveau)')}</span>
            </label>

            <div class="arc-field">
              <label>${tr('If file already exists', 'Si un fichier existe déjà')}</label>
              <select id="aem-ov" class="arc-select">
                <option value="overwrite">${tr('Overwrite existing files', 'Remplacer les fichiers existants')}</option>
                <option value="skip">${tr('Skip existing files', 'Ignorer les fichiers existants')}</option>
                <option value="rename">${tr('Auto-rename (file (1).ext)', 'Renommer automatiquement (fichier (1))')}</option>
              </select>
            </div>

            ${st.listing.encrypted ? `
              <div class="arc-field">
                <label>🔐 ${tr('Password', 'Mot de passe')}</label>
                <input type="password" id="aem-pw" class="arc-input" value="${escHtml(st.arcPassword)}" placeholder="${tr('Archive password', 'Mot de passe de l’archive')}">
              </div>
            ` : ''}
          </div>
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="arc-btn" id="aem-cancel">${tr('Cancel', 'Annuler', 'Cancelar')}</button>
            <button type="button" class="arc-btn primary" id="aem-go">📂 ${tr('Extract Now', 'Extraire maintenant', 'Extraer ahora')}</button>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      modal.querySelector('#aem-pick').onclick = () => {
        openFolderPicker({
          initialShare: dstShare,
          initialDir: dstDir,
          onConfirm: (sh, dir) => {
            dstShare = sh; dstDir = dir;
            modal.querySelector('#aem-dst').textContent = `${sh} / ${dir}`;
          }
        });
      };
      modal.querySelector('#aem-cancel').onclick = () => modal.remove();
      modal.querySelector('#aem-go').onclick = async () => {
        const pwInp = modal.querySelector('#aem-pw');
        const pw = pwInp ? pwInp.value : st.arcPassword;
        if (pwInp) st.arcPassword = pw;
        const payload = {
          src_share: st.arcShare,
          src_rel: st.arcRel,
          filename_hint: st.arcName,
          dst_share: dstShare,
          dst_dir: dstDir,
          create_subfolder: modal.querySelector('#aem-sub').checked,
          flatten: modal.querySelector('#aem-flat').checked,
          overwrite: modal.querySelector('#aem-ov').value,
          password: pw,
          selected: onlySelected ? Array.from(st.selected) : null
        };
        modal.remove();
        setBusy(true, tr('Extracting files…', 'Extraction en cours…'));
        try {
          const res = await apiPost('extract', { payload });
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          notify(
            `✅ ${res.extracted_files} ${tr('file(s) extracted', 'fichier(s) extrait(s)')} (${fmtSz(res.total_bytes)}) → ${res.dst_share}/${res.dst_dir || ''}`,
            'ok'
          );
          if (typeof openExplorerWindow === 'function' && confirm(tr('Extraction complete! Open the destination folder in File Explorer?', 'Extraction terminée ! Ouvrir le dossier de destination dans l’Explorateur ?'))) {
            openExplorerWindow(res.dst_share, res.dst_dir || '', (res.dst_dir || res.dst_share).split('/').pop());
          }
        } catch (e) {
          notify(e.message, 'err');
        } finally {
          setBusy(false);
        }
      };
    }

    /* ── Integrity Test Modal ──────────────────────────────────────────── */
    async function runIntegrityTest() {
      if (!st.listing) return;
      setBusy(true, tr('Verifying archive integrity…', 'Vérification de l’intégrité…'));
      try {
        const res = await apiPost('test', {
          share: st.arcShare, rel: st.arcRel, password: st.arcPassword, name: st.arcName
        });
        const old = document.getElementById('arc-test-modal');
        if (old) old.remove();
        const modal = document.createElement('div');
        modal.id = 'arc-test-modal';
        modal.className = 'win-modal-bg';
        modal.innerHTML = `
          <div class="win-modal" style="max-width:460px">
            <h3>${res.valid ? '✅' : '❌'} ${tr('Integrity Test Result', 'Résultat du test d’intégrité', 'Resultado de integridad')}</h3>
            <div style="margin:12px 0;padding:12px;border-radius:10px;background:${res.valid ? 'rgba(34,197,94,0.14)' : 'rgba(239,68,68,0.14)'};border:1px solid ${res.valid ? 'rgba(74,222,128,0.4)' : 'rgba(239,68,68,0.45)'}">
              <strong>${res.valid ? tr('Archive is healthy and intact.', 'L’archive est saine et intacte.', 'El archivo está sano e intacto.') : tr('Errors detected in archive!', 'Erreurs détectées dans l’archive !', '¡Errores detectados!')}</strong>
              <div style="font-size:.8rem;color:var(--win-muted);margin-top:5px">
                ${tr('Checked:', 'Vérifiés :')} <strong>${res.tested_count}</strong> · ${tr('Duration:', 'Durée :')} <strong>${res.elapsed_ms} ms</strong>
              </div>
              ${(res.errors && res.errors.length) ? `<pre style="margin:8px 0 0;font-size:.74rem;max-height:160px;overflow:auto;white-space:pre-wrap;color:var(--danger)">${escHtml(res.errors.join('\n'))}</pre>` : ''}
            </div>
            <div class="act-row" style="justify-content:flex-end">
              <button type="button" class="arc-btn primary" id="atm-ok">OK</button>
            </div>
          </div>
        `;
        modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
        modal.querySelector('#atm-ok').onclick = () => modal.remove();
        document.body.appendChild(modal);
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    /* ── Convert Archive Modal ─────────────────────────────────────────── */
    function openConvertModal() {
      if (!st.listing) return;
      const old = document.getElementById('arc-cvt-modal');
      if (old) old.remove();

      const wf = (st.status && st.status.write_formats) ? st.status.write_formats : ['zip', 'tar.gz', 'tar.xz', 'tar.bz2', 'tar'];
      let dstShare = (st.arcShare && st.arcShare !== '__temp__') ? st.arcShare : 'home';
      let dstDir = (st.arcShare && st.arcShare !== '__temp__' && st.arcRel.includes('/'))
        ? st.arcRel.slice(0, st.arcRel.lastIndexOf('/'))
        : '';

      const modal = document.createElement('div');
      modal.id = 'arc-cvt-modal';
      modal.className = 'win-modal-bg';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:480px">
          <h3>🔄 ${tr('Convert Archive Format', 'Convertir le format d’archive', 'Convertir formato')}</h3>
          <div style="display:flex;flex-direction:column;gap:11px;margin:12px 0">
            <div class="arc-field">
              <label>${tr('Target Format', 'Format cible')}</label>
              <select id="acm-fmt" class="arc-select">
                ${wf.map(f => `<option value="${escHtml(f)}">.${escHtml(f.toUpperCase())}</option>`).join('')}
              </select>
            </div>
            <div class="arc-field">
              <label>${tr('Compression Level', 'Niveau de compression')}</label>
              <select id="acm-lvl" class="arc-select">
                <option value="store">${tr('Store (0)', 'Stockage (0)')}</option>
                <option value="fast">${tr('Fast (1)', 'Rapide (1)')}</option>
                <option value="normal" selected>${tr('Normal (6)', 'Normal (6)')}</option>
                <option value="max">${tr('Maximum (9)', 'Maximum (9)')}</option>
              </select>
            </div>
            <div class="arc-field">
              <label>${tr('Output Name', 'Nom du fichier')}</label>
              <input type="text" id="acm-name" class="arc-input" value="${escHtml(stripArcExt(st.arcName))}.zip">
            </div>
            <div class="arc-field">
              <label>🔐 ${tr('New Password (optional, ZIP/7Z)', 'Nouveau mot de passe (optionnel, ZIP/7Z)')}</label>
              <input type="password" id="acm-pw" class="arc-input" autocomplete="new-password" placeholder="${tr('Leave empty for no encryption', 'Laisser vide sans chiffrement')}">
            </div>
            <div class="arc-field">
              <label>${tr('Destination Folder', 'Dossier de destination')}</label>
              <div class="arc-dest-row">
                <div class="arc-dest-path" id="acm-dst">${escHtml(dstShare + ' / ' + dstDir)}</div>
                <button type="button" class="arc-btn sm" id="acm-pick">${tr('Browse…', 'Parcourir…')}</button>
              </div>
            </div>
          </div>
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="arc-btn" id="acm-cancel">${tr('Cancel', 'Annuler')}</button>
            <button type="button" class="arc-btn primary" id="acm-go">🔄 ${tr('Convert', 'Convertir')}</button>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      const fmtSel = modal.querySelector('#acm-fmt');
      const nameInp = modal.querySelector('#acm-name');
      fmtSel.onchange = () => {
        nameInp.value = stripArcExt(nameInp.value) + '.' + fmtSel.value;
      };
      modal.querySelector('#acm-pick').onclick = () => {
        openFolderPicker({
          initialShare: dstShare, initialDir: dstDir,
          onConfirm: (sh, dir) => { dstShare = sh; dstDir = dir; modal.querySelector('#acm-dst').textContent = `${sh} / ${dir}`; }
        });
      };
      modal.querySelector('#acm-cancel').onclick = () => modal.remove();
      modal.querySelector('#acm-go').onclick = async () => {
        const fmt = fmtSel.value;
        let fn = nameInp.value.trim() || (stripArcExt(st.arcName) + '.' + fmt);
        if (!fn.toLowerCase().endsWith('.' + fmt)) fn += '.' + fmt;
        const dstRel = dstDir ? (dstDir + '/' + fn) : fn;
        const payload = {
          src_share: st.arcShare, src_rel: st.arcRel, filename_hint: st.arcName,
          dst_share: dstShare, dst_rel: dstRel, format: fmt,
          level: modal.querySelector('#acm-lvl').value,
          src_password: st.arcPassword,
          dst_password: modal.querySelector('#acm-pw').value
        };
        modal.remove();
        setBusy(true, tr('Converting archive…', 'Conversion de l’archive…'));
        try {
          const res = await apiPost('convert', { payload });
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          notify(`✅ ${tr('Converted!', 'Converti !')} ${fn} (${fmtSz(res.archive_bytes)})`, 'ok');
          loadArchive(dstShare, res.saved_rel, fn, payload.dst_password);
        } catch (e) {
          notify(e.message, 'err');
        } finally {
          setBusy(false);
        }
      };
    }

    /* ── Create / Compress Queue Helpers ───────────────────────────────── */
    function syncCreateDestUI() {
      const dstRow = root.querySelector('.arc-cr-dst-row');
      dstRow.style.display = st.createDestMode === 'share' ? 'flex' : 'none';
      root.querySelector('.arc-cr-dst-row .arc-dest-path').textContent = `${st.createDstShare} / ${st.createDstDir}`;
    }

    function syncCreateNameSuggestion() {
      const nameInp = root.querySelector('.arc-cr-name');
      if (!nameInp) return;
      const base = st.queue.length === 1 ? stripArcExt(st.queue[0].name) : (st.queue.length > 1 ? 'archive-' + new Date().toISOString().slice(0, 10) : 'archive');
      const cur = nameInp.value.trim();
      if (!cur || cur === 'archive.zip' || /^archive-\d{4}-\d{2}-\d{2}\./.test(cur)) {
        nameInp.value = base + '.' + st.createFmt;
      } else {
        nameInp.value = stripArcExt(cur) + '.' + st.createFmt;
      }
    }

    function renderQueue() {
      const listEl = root.querySelector('.arc-queue-list');
      const badge = root.querySelector('.arc-q-badge');
      badge.textContent = `(${st.queue.length})`;
      syncCreateDestUI();
      if (!st.queue.length) {
        listEl.innerHTML = `
          <div style="text-align:center;padding:32px 14px;color:var(--win-muted);font-size:.83rem">
            <div style="font-size:2rem;margin-bottom:8px">📂</div>
            ${tr('No files or folders queued yet.<br>Click <strong>From IsrBox</strong> or <strong>From PC</strong> above to add items.', 'Aucun fichier ou dossier dans la file.<br>Cliquez sur <strong>Depuis IsrBox</strong> ou <strong>Du PC</strong> ci-dessus pour ajouter des éléments.')}
          </div>
        `;
        stLeft.textContent = tr('Select items to compress', 'Sélectionnez les éléments à compresser');
        return;
      }
      listEl.innerHTML = '';
      let totalB = 0;
      st.queue.forEach((it, idx) => {
        totalB += Number(it.size) || 0;
        const row = document.createElement('div');
        row.className = 'arc-q-item';
        const ico = typeof getFileIcon === 'function' ? getFileIcon(it.name, !!it.is_dir) : (it.is_dir ? '📁' : '📄');
        const loc = it.share === '__temp__' ? tr('Uploaded from PC', 'Importé du PC') : `${it.share} / ${it.rel}`;
        row.innerHTML = `
          <div class="arc-q-left">
            <span>${ico}</span>
            <div class="arc-q-meta">
              <strong title="${escHtml(it.name)}">${escHtml(it.name)}</strong>
              <small title="${escHtml(loc)}">${escHtml(loc)}${it.size ? ' · ' + fmtSz(it.size) : ''}</small>
            </div>
          </div>
          <button type="button" class="arc-q-del" title="${tr('Remove', 'Retirer')}">×</button>
        `;
        row.querySelector('.arc-q-del').onclick = () => {
          st.queue.splice(idx, 1);
          renderQueue();
        };
        listEl.appendChild(row);
      });
      stLeft.textContent = `${st.queue.length} ${tr('item(s) ready to compress', 'élément(s) prêt(s) à compresser')}${totalB ? ' (' + fmtSz(totalB) + ')' : ''}`;
    }

    async function runCreateArchive() {
      if (!st.queue.length) {
        notify(tr('Add at least one file or folder first.', 'Ajoutez au moins un fichier ou dossier.'), 'warn');
        return;
      }
      const nameInp = root.querySelector('.arc-cr-name');
      let fn = (nameInp.value || '').trim() || ('archive.' + st.createFmt);
      if (!fn.toLowerCase().endsWith('.' + st.createFmt)) fn += '.' + st.createFmt;
      const pw = (root.querySelector('.arc-cr-pw').value || '').trim();
      const exclRaw = (root.querySelector('.arc-cr-excl').value || '');
      const excl = exclRaw.split(',').map(s => s.trim()).filter(Boolean);

      const dstShare = st.createDestMode === 'download' ? '__temp__' : st.createDstShare;
      const dstRel = st.createDestMode === 'download' ? fn : (st.createDstDir ? (st.createDstDir + '/' + fn) : fn);

      setBusy(true, tr('Compressing files…', 'Compression en cours…'));
      try {
        const res = await apiPost('create', {
          payload: {
            items: st.queue,
            format: st.createFmt,
            level: st.createLevel,
            password: pw,
            exclude_patterns: excl,
            dst_share: dstShare,
            dst_rel: dstRel
          }
        });
        st.lastCreated = { ...res, name: fn, password: pw };
        if (dstShare === '__temp__') {
          triggerTempDownload(res.saved_rel, fn);
          notify(`✅ ${fn} ${tr('ready and downloading!', 'créé et téléchargé !')} (${fmtSz(res.archive_bytes)})`, 'ok');
        } else {
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          notify(`✅ ${fn} ${tr('saved!', 'enregistré !')} (${fmtSz(res.archive_bytes)}, -${Math.max(0, res.ratio_pct)}%)`, 'ok');
        }

        const resBox = root.querySelector('.arc-cr-result');
        resBox.style.display = 'block';
        resBox.innerHTML = `
          <div class="arc-result-banner">
            <div><strong>✅ ${escHtml(fn)}</strong> · ${res.file_count} ${tr('files', 'fichiers')} · ${fmtSz(res.source_bytes)} → <strong>${fmtSz(res.archive_bytes)}</strong> (${res.ratio_pct > 0 ? '-' + res.ratio_pct + '%' : '0%'}) · ${res.elapsed_ms} ms</div>
            ${dstShare !== '__temp__' ? `
              <div class="arc-action-group">
                <button type="button" class="arc-btn sm primary act-open-created">📂 ${tr('Inspect Archive', 'Ouvrir dans l’Archiveur')}</button>
                <button type="button" class="arc-btn sm act-show-exp">📁 ${tr('Show in Explorer', 'Afficher dans l’Explorateur')}</button>
              </div>
            ` : ''}
          </div>
        `;
        const openBtn = resBox.querySelector('.act-open-created');
        if (openBtn) openBtn.onclick = () => loadArchive(dstShare, res.saved_rel, fn, pw);
        const expBtn = resBox.querySelector('.act-show-exp');
        if (expBtn && typeof openExplorerWindow === 'function') {
          expBtn.onclick = () => openExplorerWindow(dstShare, st.createDstDir, (st.createDstDir || dstShare).split('/').pop());
        }
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    }

    /* ── Wire Event Listeners ──────────────────────────────────────────── */
    root.querySelectorAll('.arc-topbar .arc-mode-btn').forEach(btn => {
      btn.onclick = () => setMode(btn.dataset.mode);
    });
    root.querySelector('.act-go-create').onclick = () => setMode('create');

    const openFromSmb = () => {
      if (typeof window.openSambaFileModal === 'function') {
        window.openSambaFileModal({
          mode: 'open',
          title: '📦 ' + tr('Open Archive from IsrBox', 'Ouvrir une archive depuis IsrBox'),
          initialShare: (st.arcShare && st.arcShare !== '__temp__') ? st.arcShare : 'home',
          filterFn: (n) => window.isArchiveFile(n),
          onConfirm: (sh, rPath, fName) => loadArchive(sh, rPath, fName)
        });
      }
    };
    root.querySelectorAll('.act-open-smb').forEach(b => { b.onclick = openFromSmb; });

    const pcOpenInp = root.querySelector('.arc-pc-open-inp');
    root.querySelectorAll('.act-open-pc').forEach(b => { b.onclick = () => pcOpenInp.click(); });
    pcOpenInp.onchange = async () => {
      const f = pcOpenInp.files && pcOpenInp.files[0];
      pcOpenInp.value = '';
      if (!f) return;
      setBusy(true, tr('Uploading archive…', 'Import de l’archive…'));
      try {
        const up = await uploadTempFile(f);
        await loadArchive(up.share, up.rel, up.name);
      } catch (e) {
        notify(e.message, 'err');
        setBusy(false);
      }
    };

    // Drag & drop archive onto window
    root.addEventListener('dragover', (e) => {
      if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
        e.preventDefault();
        root.classList.add('arc-drag-over');
      }
    });
    root.addEventListener('dragleave', (e) => {
      if (e.target === root) root.classList.remove('arc-drag-over');
    });
    root.addEventListener('drop', async (e) => {
      root.classList.remove('arc-drag-over');
      const files = e.dataTransfer && e.dataTransfer.files;
      if (!files || !files.length) return;
      e.preventDefault();
      if (st.mode === 'create') {
        setBusy(true, tr('Uploading files…', 'Import des fichiers…'));
        try {
          for (const f of Array.from(files)) {
            const up = await uploadTempFile(f);
            st.queue.push({ share: up.share, rel: up.rel, name: up.name, is_dir: false, size: up.size });
          }
          syncCreateNameSuggestion();
          renderQueue();
        } catch (err) {
          notify(err.message, 'err');
        } finally {
          setBusy(false);
        }
      } else {
        const f = files[0];
        setBusy(true, tr('Uploading archive…', 'Import de l’archive…'));
        try {
          const up = await uploadTempFile(f);
          await loadArchive(up.share, up.rel, up.name);
        } catch (err) {
          notify(err.message, 'err');
          setBusy(false);
        }
      }
    });

    // Browse actions
    root.querySelector('.act-extract-all').onclick = () => openExtractModal(false);
    root.querySelector('.act-extract-sel').onclick = () => openExtractModal(true);
    root.querySelector('.act-test').onclick = runIntegrityTest;
    root.querySelector('.act-convert').onclick = openConvertModal;
    root.querySelector('.act-dl-arc').onclick = () => {
      if (!st.arcRel) return;
      if (st.arcShare === '__temp__') {
        notify(tr('This archive was uploaded from your PC.', 'Cette archive provient déjà de votre PC.'), 'warn');
        return;
      }
      window.location.href = `/?share=${encodeURIComponent(st.arcShare)}&download_file=${encodeURIComponent(st.arcRel)}`;
    };

    root.querySelector('.act-add-items').onclick = () => {
      if (!st.listing || !st.listing.can_modify) return;
      openMultiItemPicker({
        initialShare: (st.arcShare && st.arcShare !== '__temp__') ? st.arcShare : 'home',
        title: tr('Add files/folders into archive', 'Ajouter des fichiers/dossiers à l’archive'),
        onConfirm: async (pickedItems) => {
          setBusy(true, tr('Updating archive…', 'Mise à jour de l’archive…'));
          try {
            const res = await apiPost('add', {
              payload: {
                share: st.arcShare, rel: st.arcRel, filename_hint: st.arcName,
                subdir: st.curSubdir, password: st.arcPassword, items: pickedItems
              }
            });
            notify(`✅ ${res.added_count} ${tr('item(s) added!', 'élément(s) ajouté(s) !')}`, 'ok');
            await loadArchive(st.arcShare, st.arcRel, st.arcName, st.arcPassword);
          } catch (e) {
            notify(e.message, 'err');
            setBusy(false);
          }
        }
      });
    };

    root.querySelector('.act-del-entries').onclick = async () => {
      if (!st.selected.size || !st.listing || !st.listing.can_modify) return;
      if (!confirm(tr(`Delete ${st.selected.size} selected item(s) from this archive?`, `Supprimer ${st.selected.size} élément(s) sélectionné(s) de cette archive ?`))) return;
      setBusy(true, tr('Deleting entries…', 'Suppression en cours…'));
      try {
        const res = await apiPost('delete', {
          payload: {
            share: st.arcShare, rel: st.arcRel, filename_hint: st.arcName,
            paths: Array.from(st.selected), password: st.arcPassword
          }
        });
        notify(`✅ ${res.removed_count} ${tr('entry(ies) removed.', 'élément(s) supprimé(s).')}`, 'ok');
        await loadArchive(st.arcShare, st.arcRel, st.arcName, st.arcPassword);
      } catch (e) {
        notify(e.message, 'err');
        setBusy(false);
      }
    };

    root.querySelector('.act-pw-unlock').onclick = () => {
      const pw = root.querySelector('.arc-pw-inp').value || '';
      loadArchive(st.arcShare, st.arcRel, st.arcName, pw);
    };
    root.querySelector('.arc-pw-inp').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') root.querySelector('.act-pw-unlock').click();
    });

    root.querySelector('.arc-search').oninput = (e) => {
      st.search = e.target.value;
      renderTable();
    };
    root.querySelector('.arc-chk-all').onchange = (e) => {
      const items = getVisibleItems();
      if (e.target.checked) items.forEach(i => st.selected.add(i.path));
      else items.forEach(i => st.selected.delete(i.path));
      renderTable();
    };
    root.querySelectorAll('.arc-table th[data-sort]').forEach(th => {
      th.onclick = () => {
        const col = th.dataset.sort;
        if (st.sortCol === col) st.sortDir = st.sortDir === 'asc' ? 'desc' : 'asc';
        else { st.sortCol = col; st.sortDir = 'asc'; }
        renderTable();
      };
    });
    root.querySelector('.act-prev-close').onclick = closePreview;
    root.querySelector('.act-prev-dl').onclick = () => {
      if (st.previewEntry) downloadSingleEntry(st.previewEntry.path);
    };

    // Create pane controls
    root.querySelector('.act-q-add-smb').onclick = () => {
      openMultiItemPicker({
        initialShare: st.createDstShare,
        initialDir: st.createDstDir,
        onConfirm: (pickedItems) => {
          pickedItems.forEach(it => {
            if (!st.queue.some(q => q.share === it.share && q.rel === it.rel)) st.queue.push(it);
          });
          syncCreateNameSuggestion();
          renderQueue();
        }
      });
    };
    const pcAddInp = root.querySelector('.arc-pc-add-inp');
    root.querySelector('.act-q-add-pc').onclick = () => pcAddInp.click();
    pcAddInp.onchange = async () => {
      const files = pcAddInp.files ? Array.from(pcAddInp.files) : [];
      pcAddInp.value = '';
      if (!files.length) return;
      setBusy(true, tr('Uploading files…', 'Import des fichiers…'));
      try {
        for (const f of files) {
          const up = await uploadTempFile(f);
          st.queue.push({ share: up.share, rel: up.rel, name: up.name, is_dir: false, size: up.size });
        }
        syncCreateNameSuggestion();
        renderQueue();
      } catch (e) {
        notify(e.message, 'err');
      } finally {
        setBusy(false);
      }
    };
    root.querySelector('.act-q-clear').onclick = () => { st.queue = []; renderQueue(); };

    root.querySelectorAll('.arc-fmt-opt').forEach(btn => {
      btn.onclick = () => {
        if (btn.disabled) return;
        st.createFmt = btn.dataset.fmt;
        root.querySelectorAll('.arc-fmt-opt').forEach(b => b.classList.toggle('active', b === btn));
        const pwWrap = root.querySelector('.arc-cr-pw-wrap');
        pwWrap.style.display = (st.createFmt === 'zip' || st.createFmt === '7z') ? 'flex' : 'none';
        syncCreateNameSuggestion();
      };
    });
    root.querySelectorAll('.arc-lvl-btn').forEach(btn => {
      btn.onclick = () => {
        st.createLevel = btn.dataset.lvl;
        root.querySelectorAll('.arc-lvl-btn').forEach(b => b.classList.toggle('active', b === btn));
      };
    });
    root.querySelectorAll('.act-dst-mode').forEach(btn => {
      btn.onclick = () => {
        st.createDestMode = btn.dataset.dmode;
        root.querySelectorAll('.act-dst-mode').forEach(b => b.classList.toggle('active', b === btn));
        syncCreateDestUI();
      };
    });
    root.querySelector('.act-pick-dst').onclick = () => {
      openFolderPicker({
        initialShare: st.createDstShare,
        initialDir: st.createDstDir,
        onConfirm: (sh, dir) => { st.createDstShare = sh; st.createDstDir = dir; syncCreateDestUI(); }
      });
    };
    root.querySelector('.act-do-create').onclick = runCreateArchive;

    // Initialize state
    setMode(startMode);
    if (st.queue.length) syncCreateNameSuggestion();
    renderQueue();
    loadCodecStatus();

    if (share && rel && startMode === 'browse') {
      loadArchive(share, rel, st.arcName).then(() => {
        if (opts.autoExtract && st.listing) openExtractModal(false);
      });
    }

    return meta;
  };
})();
