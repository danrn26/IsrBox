// IsrBox Office — Collabora Online (CODE / LibreOffice Online via WOPI) Desktop App
(function () {
  'use strict';

  const OFFICE_EXTS = new Set([
    'docx', 'doc', 'odt', 'rtf', 'dotx',
    'xlsx', 'xls', 'ods', 'csv', 'xltx',
    'pptx', 'ppt', 'odp', 'ppsx', 'potx',
  ]);

  function offTri(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : 'fr');
    return l === 'fr' ? fr : (l === 'es' ? (es || en) : en);
  }

  function isOfficeFile(name) {
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    return OFFICE_EXTS.has(ext);
  }
  window.isOfficeFile = isOfficeFile;

  function officeIconFor(name) {
    const ext = (String(name || '').split('.').pop() || '').toLowerCase();
    if (['xlsx', 'xls', 'ods', 'csv', 'xltx'].includes(ext)) return '📗';
    if (['pptx', 'ppt', 'odp', 'ppsx', 'potx'].includes(ext)) return '📙';
    return '📘';
  }

  async function officeApi(action, fields = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    for (const [k, v] of Object.entries(fields)) fd.append(k, String(v ?? ''));
    const r = await fetch('/api/office.php', { method: 'POST', body: fd });
    const txt = await r.text();
    try {
      return JSON.parse(txt);
    } catch (_) {
      return { ok: false, error: `HTTP ${r.status}: ${txt.slice(0, 180) || 'Empty response from /api/office.php'}` };
    }
  }

  function getAvailableShares() {
    const out = [
      { key: 'home', label: `🏠 Home (${CUR_USER})` },
      { key: 'public', label: '🌐 Public' },
    ];
    try {
      const roots = (typeof INITIAL_DATA !== 'undefined' && INITIAL_DATA && INITIAL_DATA.roots) ? INITIAL_DATA.roots : null;
      if (roots && typeof roots === 'object') {
        Object.values(roots).forEach(r => {
          if (r && typeof r.key === 'string' && r.key.startsWith('group:')) {
            out.push({ key: r.key, label: `👥 ${r.label || r.key}` });
          }
        });
      }
    } catch (_) {}
    return out;
  }

  function openOfficeLauncherWindow() {
    const meta = createOSWindow({
      title: 'IsrBox Office',
      icon: '📊',
      width: 780,
      height: 510,
      type: 'office',
      singletonKey: 'app_office_home',
    });
    meta.sessionFile = { share: '', rel: '', name: '' };
    saveOpenWindowsSession();

    meta.bodyEl.innerHTML = `
      <div class="admin-pad" style="display:flex;flex-direction:column;gap:14px;height:100%;box-sizing:border-box;overflow:auto">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 14px;border-radius:10px;background:var(--win-card);border:1px solid var(--win-border)">
          <div>
            <h3 style="margin:0;font-size:1.05rem">📊 IsrBox Office <small style="color:var(--win-muted);font-weight:400">(Collabora Online / LibreOffice)</small></h3>
            <small style="color:var(--win-muted)">${escHtml(offTri(
              'Create and collaboratively edit Word, Excel and PowerPoint files directly inside IsrBox.',
              'Créez et éditez en collaboration vos fichiers Word, Excel et PowerPoint directement dans IsrBox.',
              'Crea y edita en colaboración archivos de Word, Excel y PowerPoint directamente en IsrBox.'
            ))}</small>
          </div>
          <div class="off-status-pill"><span class="tag">⏳ ...</span></div>
        </div>

        <div class="off-not-ready-banner" style="display:none;padding:12px 14px;border-radius:10px;background:rgba(245,158,11,0.14);border:1px solid #f59e0b;color:#f59e0b;font-size:.84rem"></div>

        <div style="padding:14px;border-radius:10px;background:var(--win-card);border:1px solid var(--win-border);display:flex;flex-direction:column;gap:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
            <strong style="font-size:.9rem">✨ ${escHtml(offTri('Create a new Office document', 'Créer un nouveau document Office', 'Crear un nuevo documento Office'))}</strong>
            <div class="act-row" style="gap:8px;flex-wrap:wrap">
              <select class="off-new-share" style="min-width:160px">
                ${getAvailableShares().map(s => `<option value="${escHtml(s.key)}">${escHtml(s.label)}</option>`).join('')}
              </select>
              <input type="text" class="off-new-name" placeholder="${escHtml(offTri('File name (optional)', 'Nom du fichier (optionnel)', 'Nombre del archivo (opcional)'))}" style="width:210px">
            </div>
          </div>

          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">
            <button type="button" class="off-tpl-card" data-dtype="docx" style="cursor:pointer;text-align:left;padding:16px;border-radius:10px;border:1px solid var(--win-border);background:var(--win-layer);color:var(--win-text);display:flex;flex-direction:column;gap:6px">
              <span style="font-size:1.8rem">📘</span>
              <strong style="font-size:.92rem">${escHtml(offTri('Text Document (.docx)', 'Document Texte (.docx)', 'Documento de Texto (.docx)'))}</strong>
              <small style="color:var(--win-muted)">${escHtml(offTri('Collabora Writer — Word & ODT', 'Collabora Writer — Word & ODT', 'Collabora Writer — Word y ODT'))}</small>
            </button>
            <button type="button" class="off-tpl-card" data-dtype="xlsx" style="cursor:pointer;text-align:left;padding:16px;border-radius:10px;border:1px solid var(--win-border);background:var(--win-layer);color:var(--win-text);display:flex;flex-direction:column;gap:6px">
              <span style="font-size:1.8rem">📗</span>
              <strong style="font-size:.92rem">${escHtml(offTri('Spreadsheet (.xlsx)', 'Tableur (.xlsx)', 'Hoja de cálculo (.xlsx)'))}</strong>
              <small style="color:var(--win-muted)">${escHtml(offTri('Collabora Calc — Excel, ODS & CSV', 'Collabora Calc — Excel, ODS & CSV', 'Collabora Calc — Excel, ODS y CSV'))}</small>
            </button>
            <button type="button" class="off-tpl-card" data-dtype="pptx" style="cursor:pointer;text-align:left;padding:16px;border-radius:10px;border:1px solid var(--win-border);background:var(--win-layer);color:var(--win-text);display:flex;flex-direction:column;gap:6px">
              <span style="font-size:1.8rem">📙</span>
              <strong style="font-size:.92rem">${escHtml(offTri('Presentation (.pptx)', 'Présentation (.pptx)', 'Presentación (.pptx)'))}</strong>
              <small style="color:var(--win-muted)">${escHtml(offTri('Collabora Impress — PowerPoint & ODP', 'Collabora Impress — PowerPoint & ODP', 'Collabora Impress — PowerPoint y ODP'))}</small>
            </button>
          </div>
        </div>

        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;padding:12px 14px;border-radius:10px;background:var(--win-card);border:1px solid var(--win-border)">
          <small style="color:var(--win-muted)">💡 ${escHtml(offTri(
            'Tip: Double-click any .docx, .xlsx, .pptx, .odt, .ods or .odp file in Explorer to open it here.',
            'Astuce : double-cliquez sur n\'importe quel fichier .docx, .xlsx, .pptx, .odt, .ods ou .odp dans l\'Explorateur pour l\'ouvrir ici.',
            'Consejo: haz doble clic en cualquier .docx, .xlsx, .pptx, .odt, .ods u .odp en el Explorador para abrirlo aquí.'
          ))}</small>
          <button type="button" class="btn-win sec off-open-exp">📁 ${escHtml(offTri('Open Explorer', 'Ouvrir l\'Explorateur', 'Abrir Explorador'))}</button>
        </div>
      </div>`;

    const statusPill = meta.bodyEl.querySelector('.off-status-pill');
    const warnBanner = meta.bodyEl.querySelector('.off-not-ready-banner');
    meta.bodyEl.querySelector('.off-open-exp').onclick = () => {
      if (typeof openExplorerWindow === 'function') openExplorerWindow('home', '');
    };

    async function refreshOfficeStatus() {
      statusPill.innerHTML = `<span class="tag">⏳ ...</span>`;
      try {
        const st = await officeApi('status');
        if (st.ok && st.ready) {
          statusPill.innerHTML = `<span class="tag" style="background:rgba(22,163,74,0.2);color:#16a34a;font-weight:700">● ${escHtml(offTri('Collabora Active', 'Collabora Actif', 'Collabora Activo'))}</span>`;
          warnBanner.style.display = 'none';
        } else {
          const isStarting = !!(st.ok && st.installed && st.enabled);
          statusPill.innerHTML = `<span class="tag" style="background:rgba(245,158,11,0.2);color:#f59e0b;font-weight:700">${isStarting ? '⏳ ' + escHtml(offTri('Starting / Unreachable', 'Démarrage / Indisponible', 'Iniciando / No disponible')) : '⚠️ ' + escHtml(offTri('Not Ready', 'Non configuré', 'No configurado'))}</span>`;
          warnBanner.style.display = 'block';
          const adminBtn = (typeof IS_ADMIN !== 'undefined' && IS_ADMIN)
            ? ` <button type="button" class="btn-win" style="margin-left:8px;padding:4px 10px;font-size:.78rem" onclick="if(typeof openAdminWindow==='function')openAdminWindow('office')">⚙️ ${escHtml(offTri('Open Admin → Office', 'Ouvrir Admin → Office', 'Abrir Admin → Office'))}</button>`
            : '';
          const msg = isStarting
            ? offTri(
                'Collabora Online is enabled but not responding yet (wait a few seconds or run Diagnostic in Admin → Office).',
                'Collabora Online est activé mais ne répond pas encore (patientez quelques secondes ou lancez le Diagnostic dans Admin → Office).',
                'Collabora Online está activado pero aún no responde (espera unos segundos o ejecuta el Diagnóstico en Admin → Office).'
              )
            : offTri(
                'Collabora Online is not yet installed or enabled on this server.',
                'Collabora Online n\'est pas encore installé ou activé sur ce serveur.',
                'Collabora Online aún no está instalado o activado en este servidor.'
              );
          warnBanner.innerHTML = `⚠️ ${escHtml(msg)} <button type="button" class="btn-win sec off-retry-st" style="margin-left:8px;padding:4px 10px;font-size:.78rem">🔄 ${escHtml(offTri('Refresh', 'Actualiser', 'Actualizar'))}</button>${adminBtn}`;
          const retryBtn = warnBanner.querySelector('.off-retry-st');
          if (retryBtn) retryBtn.onclick = refreshOfficeStatus;
        }
      } catch (e) {
        statusPill.innerHTML = `<span class="tag" style="color:var(--danger)">Error</span>`;
      }
    }
    refreshOfficeStatus();

    meta.bodyEl.querySelectorAll('.off-tpl-card').forEach(btn => {
      btn.onclick = async () => {
        const dtype = btn.getAttribute('data-dtype') || 'docx';
        const share = meta.bodyEl.querySelector('.off-new-share')?.value || 'home';
        const name = (meta.bodyEl.querySelector('.off-new-name')?.value || '').trim();
        btn.disabled = true;
        try {
          const r = await officeApi('create', { share, parent: '', doc_type: dtype, name });
          if (!r.ok) {
            showToast(r.error || 'Error', 'err');
            return;
          }
          showToast(`✅ ${r.name}`, 'ok');
          if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
          openOfficeWindow(r.share, r.rel, r.name);
        } catch (e) {
          showToast(t('err_network'), 'err');
        } finally {
          btn.disabled = false;
        }
      };
    });

    return meta;
  }

  function openOfficeWindow(share = '', rel = '', name = '') {
    if (!rel) return openOfficeLauncherWindow();

    const fname = name || rel.split('/').pop() || 'Document';
    const icon = officeIconFor(fname);
    const sk = share || 'home';
    const meta = createOSWindow({
      title: `${fname} — IsrBox Office`,
      icon,
      width: 1140,
      height: 730,
      type: 'office',
      singletonKey: 'office_' + sk + '::' + rel,
    });
    meta.sessionFile = { share: sk, rel, name: fname };
    saveOpenWindowsSession();

    const frameName = 'isrbox_office_frame_' + Math.random().toString(36).slice(2, 10);
    const urlDl = `/?share=${encodeURIComponent(sk)}&download_file=${encodeURIComponent(rel)}`;

    meta.bodyEl.innerHTML = `
      <div class="off-shell" style="display:flex;flex-direction:column;height:100%;width:100%;background:var(--win-bg)">
        <div class="np-toolbar" style="flex:0 0 auto">
          <div class="win-cmd-group" style="min-width:0">
            <span style="font-size:1rem">${icon}</span>
            <strong style="font-size:.84rem;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px" title="${escHtml(rel)}">${escHtml(fname)}</strong>
            <span class="tag" style="font-size:.7rem">${escHtml(sk)}/${escHtml(rel)}</span>
            <span class="off-ro-badge tag" style="display:none;background:rgba(245,158,11,0.2);color:#f59e0b;font-size:.7rem">👁️ ${escHtml(offTri('Read-Only', 'Lecture seule', 'Solo lectura'))}</span>
          </div>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn off-btn-new">➕ ${escHtml(offTri('New', 'Nouveau', 'Nuevo'))}</button>
            <button type="button" class="cmd-btn off-btn-reload">🔄</button>
            <button type="button" class="cmd-btn off-btn-fs" title="Fullscreen">⛶</button>
            <a class="cmd-btn primary" href="${urlDl}" title="Download">⬇️</a>
          </div>
        </div>
        <div class="off-stage" style="position:relative;flex:1;min-height:0;background:var(--win-card)">
          <div class="off-loading" style="position:absolute;inset:0;z-index:2;background:var(--win-card);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center">
            <div style="font-size:2rem">⏳</div>
            <div class="off-loading-msg" style="font-size:.9rem;color:var(--win-muted)">${escHtml(offTri('Opening in Collabora Online...', 'Ouverture dans Collabora Online...', 'Abriendo en Collabora Online...'))}</div>
          </div>
          <iframe name="${frameName}" class="off-iframe" style="display:block;opacity:0;width:100%;height:100%;border:0;background:#fff;transition:opacity .15s ease" allow="clipboard-read; clipboard-write; fullscreen"></iframe>
        </div>
      </div>`;

    const shell = meta.bodyEl.querySelector('.off-shell');
    const iframe = meta.bodyEl.querySelector('.off-iframe');
    const loading = meta.bodyEl.querySelector('.off-loading');
    const loadMsg = meta.bodyEl.querySelector('.off-loading-msg');
    const roBadge = meta.bodyEl.querySelector('.off-ro-badge');

    meta.bodyEl.querySelector('.off-btn-new').onclick = () => openOfficeLauncherWindow();
    meta.bodyEl.querySelector('.off-btn-fs').onclick = () => {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      } else if (shell && shell.requestFullscreen) {
        shell.requestFullscreen().catch(() => {});
      }
    };

    const loadDoc = async () => {
      loading.style.display = 'flex';
      iframe.style.opacity = '0';
      loadMsg.style.color = 'var(--win-muted)';
      loadMsg.textContent = offTri('Opening in Collabora Online...', 'Ouverture dans Collabora Online...', 'Abriendo en Collabora Online...');
      try {
        const uiLang = (typeof currentLang !== 'undefined' ? currentLang : 'fr');
        const r = await officeApi('open', { share: sk, rel, lang: uiLang });
        if (!r.ok) {
          loadMsg.style.color = 'var(--danger)';
          const adminHtml = (typeof IS_ADMIN !== 'undefined' && IS_ADMIN)
            ? `<div style="margin-top:10px"><button type="button" class="btn-win" onclick="if(typeof openAdminWindow==='function')openAdminWindow('office')">⚙️ ${escHtml(offTri('Configure in Admin → Office', 'Configurer dans Admin → Office', 'Configurar en Admin → Office'))}</button></div>`
            : '';
          loadMsg.innerHTML = `❌ ${escHtml(r.error || 'Error')}${adminHtml}`;
          return;
        }
        if (roBadge) roBadge.style.display = r.read_only ? 'inline-flex' : 'none';

        // Standard WOPI POST form submission into the Collabora iframe
        const coolUrl = `${window.location.origin}${r.cool_path}?WOPISrc=${encodeURIComponent(r.wopi_src)}&lang=${encodeURIComponent(r.lang || uiLang)}`;
        const form = document.createElement('form');
        form.method = 'POST';
        form.action = coolUrl;
        form.target = frameName;
        form.style.display = 'none';

        const inpTok = document.createElement('input');
        inpTok.type = 'hidden';
        inpTok.name = 'access_token';
        inpTok.value = r.access_token;
        form.appendChild(inpTok);

        const inpTtl = document.createElement('input');
        inpTtl.type = 'hidden';
        inpTtl.name = 'access_token_ttl';
        inpTtl.value = String(r.access_token_ttl || 0);
        form.appendChild(inpTtl);

        document.body.appendChild(form);
        iframe.onload = () => {
          loading.style.display = 'none';
          iframe.style.opacity = '1';
        };
        form.submit();
        setTimeout(() => form.remove(), 2000);
      } catch (e) {
        loadMsg.style.color = 'var(--danger)';
        loadMsg.textContent = `❌ ${String(e)}`;
      }
    };

    meta.bodyEl.querySelector('.off-btn-reload').onclick = loadDoc;
    loadDoc();
    return meta;
  }

  window.openOfficeWindow = openOfficeWindow;
  window.openOfficeLauncherWindow = openOfficeLauncherWindow;
})();
