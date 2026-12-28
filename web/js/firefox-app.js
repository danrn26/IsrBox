/* Dedicated IsrBox Firefox Application — Strictly 1 On-Demand Native Firefox Session per User (noVNC) */
(function () {
  function ffT(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    if (l === 'fr') return fr;
    if (l === 'es') return es || en;
    return en;
  }

  async function ffApi(action, params = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    for (const [k, v] of Object.entries(params)) {
      fd.append(k, String(v));
    }
    const r = await fetch('/api/firefox.php', { method: 'POST', body: fd });
    return await r.json();
  }

  function openFirefoxWindow() {
    const meta = createOSWindow({
      title: 'Firefox',
      icon: '🦊',
      width: 1120,
      height: 720,
      type: 'firefox',
      singletonKey: 'app_firefox'
    });

    // Already open: createOSWindow focused & un-minimized the single instance
    if (meta.bodyEl.hasChildNodes()) return meta;

    const b = meta.bodyEl;
    b.innerHTML = `
      <div class="ff-wrap">
        <div class="np-toolbar ff-toolbar">
          <div class="win-cmd-group">
            <span class="ff-status-pill">
              <span class="ff-led idle"></span>
              <span class="ff-status-txt">${escHtml(ffT('Checking...', 'Vérification...', 'Comprobando...'))}</span>
            </span>
          </div>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn ff-btn-dl" title="${escHtml(ffT('Open Downloads folder in Explorer', 'Ouvrir le dossier Téléchargements dans Explorateur', 'Abrir carpeta Descargas en Explorador'))}">📂 ${escHtml(ffT('Downloads', 'Téléchargements', 'Descargas'))}</button>
            <button type="button" class="cmd-btn ff-btn-reconn" style="display:none" title="${escHtml(ffT('Reconnect display', 'Reconnecter l\'affichage', 'Reconectar pantalla'))}">🔄 ${escHtml(ffT('Reconnect', 'Reconnecter', 'Reconectar'))}</button>
            <button type="button" class="cmd-btn ff-btn-fs" style="display:none" title="${escHtml(ffT('Fullscreen', 'Plein écran', 'Pantalla completa'))}">⛶</button>
            <button type="button" class="cmd-btn danger-txt ff-btn-stop" style="display:none" title="${escHtml(ffT('Stop Firefox & free server RAM', 'Arrêter Firefox et libérer la RAM serveur', 'Detener Firefox y liberar RAM del servidor'))}">⏹️ ${escHtml(ffT('Stop', 'Arrêter', 'Detener'))}</button>
          </div>
        </div>
        <div class="ff-stage">
          <div class="ff-overlay">
            <div style="font-size:3rem;margin-bottom:8px">🦊</div>
            <div class="ff-msg" style="font-size:.95rem;font-weight:600"></div>
            <div class="ff-sub" style="font-size:.82rem;color:var(--win-muted);margin-top:6px;max-width:480px"></div>
            <div class="ff-actions" style="margin-top:16px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"></div>
          </div>
          <iframe class="ff-frame" style="display:none" allow="clipboard-read; clipboard-write; fullscreen"></iframe>
        </div>
      </div>
    `;

    const ledEl = b.querySelector('.ff-led');
    const statusTxt = b.querySelector('.ff-status-txt');
    const stageEl = b.querySelector('.ff-stage');
    const overlayEl = b.querySelector('.ff-overlay');
    const msgEl = b.querySelector('.ff-msg');
    const subEl = b.querySelector('.ff-sub');
    const actEl = b.querySelector('.ff-actions');
    const frameEl = b.querySelector('.ff-frame');
    const btnReconn = b.querySelector('.ff-btn-reconn');
    const btnFs = b.querySelector('.ff-btn-fs');
    const btnStop = b.querySelector('.ff-btn-stop');
    const btnDl = b.querySelector('.ff-btn-dl');

    let isRunning = false;
    let currentUrl = '';
    let resizeTimer = null;

    function setLed(state, label) {
      ledEl.className = 'ff-led ' + state;
      statusTxt.textContent = label;
    }

    function showOverlay(msg, sub, buttonsHtml = '') {
      frameEl.style.display = 'none';
      overlayEl.style.display = 'flex';
      msgEl.textContent = msg;
      subEl.textContent = sub || '';
      actEl.innerHTML = buttonsHtml;
      btnReconn.style.display = 'none';
      btnFs.style.display = 'none';
      btnStop.style.display = 'none';
    }

    function showFrame(url) {
      currentUrl = url;
      overlayEl.style.display = 'none';
      frameEl.style.display = 'block';
      frameEl.src = url;
      btnReconn.style.display = 'inline-flex';
      btnFs.style.display = 'inline-flex';
      btnStop.style.display = 'inline-flex';
    }

    function getStageDims() {
      const rect = stageEl.getBoundingClientRect ? stageEl.getBoundingClientRect() : { width: 1100, height: 640 };
      return {
        width: Math.max(640, Math.min(2560, Math.round(rect.width || 1100))),
        height: Math.max(480, Math.min(1600, Math.round(rect.height || 640)))
      };
    }

    async function launchSession() {
      setLed('busy', ffT('Starting Firefox...', 'Démarrage de Firefox...', 'Iniciando Firefox...'));
      showOverlay(
        ffT('Starting your isolated Firefox session...', 'Démarrage de votre session Firefox isolée...', 'Iniciando tu sesión aislada de Firefox...'),
        ffT('Downloads are saved automatically into your personal Home/Downloads folder.', 'Les téléchargements sont enregistrés automatiquement dans votre dossier personnel Home/Downloads.', 'Las descargas se guardan automáticamente en tu carpeta personal Home/Downloads.')
      );
      try {
        const dims = getStageDims();
        const lang = (typeof currentLang !== 'undefined' ? currentLang : 'en');
        const res = await ffApi('start', { width: dims.width, height: dims.height, lang });
        if (!res.ok) {
          if (res.installed === false) {
            renderInstallPrompt(res.missing || []);
            return;
          }
          setLed('err', ffT('Error', 'Erreur', 'Error'));
          showOverlay(
            ffT('Failed to start Firefox', 'Impossible de démarrer Firefox', 'No se pudo iniciar Firefox'),
            res.error || 'Error',
            `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
          );
          const retryBtn = actEl.querySelector('.ff-retry-btn');
          if (retryBtn) retryBtn.onclick = launchSession;
          return;
        }
        isRunning = true;
        setLed('ok', ffT('Active (1 session)', 'Actif (1 session)', 'Activo (1 sesión)'));
        showFrame(res.url);
      } catch (e) {
        setLed('err', ffT('Network error', 'Erreur réseau', 'Error de red'));
        showOverlay(
          ffT('Network error', 'Erreur réseau', 'Error de red'),
          String(e && e.message ? e.message : e),
          `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
        );
        const retryBtn = actEl.querySelector('.ff-retry-btn');
        if (retryBtn) retryBtn.onclick = launchSession;
      }
    }

    function renderInstallPrompt(missingList) {
      setLed('idle', ffT('Not installed', 'Non installé', 'No instalado'));
      const missStr = (missingList && missingList.length)
        ? ffT('Missing packages: ', 'Paquets manquants : ', 'Paquetes faltantes: ') + missingList.join(', ')
        : '';
      if (typeof IS_ADMIN !== 'undefined' && IS_ADMIN) {
        showOverlay(
          ffT('Native Firefox is not installed on this server yet.', 'Firefox natif n\'est pas encore installé sur ce serveur.', 'Firefox nativo aún no está instalado en este servidor.'),
          missStr + ' — ' + ffT('Click below to automatically install native Firefox + noVNC + Apache WebSocket proxy (~1–2 min).', 'Cliquez ci-dessous pour installer automatiquement Firefox natif + noVNC + proxy WebSocket Apache (~1–2 min).', 'Haz clic abajo para instalar automáticamente Firefox nativo + noVNC + proxy WebSocket Apache (~1–2 min).'),
          `<button type="button" class="btn-win ff-install-btn">⬇️ ${escHtml(ffT('Install Firefox on server', 'Installer Firefox sur le serveur', 'Instalar Firefox en el servidor'))}</button>`
        );
        const instBtn = actEl.querySelector('.ff-install-btn');
        if (instBtn) {
          instBtn.onclick = async () => {
            setLed('busy', ffT('Installing...', 'Installation...', 'Instalando...'));
            showOverlay(
              ffT('Installing native Firefox & noVNC...', 'Installation de Firefox natif & noVNC en cours...', 'Instalando Firefox nativo y noVNC...'),
              ffT('Please wait 1 to 2 minutes while packages and Apache proxy are configured...', 'Veuillez patienter 1 à 2 minutes pendant la configuration des paquets et du proxy Apache...', 'Espera 1 a 2 minutos mientras se configuran los paquetes y el proxy Apache...')
            );
            try {
              const r = await ffApi('install');
              if (!r.ok) {
                setLed('err', ffT('Install failed', 'Échec installation', 'Error de instalación'));
                showOverlay(
                  ffT('Installation failed', 'Échec de l\'installation', 'Error de instalación'),
                  r.error || 'Error',
                  `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
                );
                const rb = actEl.querySelector('.ff-retry-btn');
                if (rb) rb.onclick = () => checkAndBoot();
                return;
              }
              showToast(ffT('Firefox installed successfully!', 'Firefox installé avec succès !', '¡Firefox instalado correctamente!'), 'ok');
              await launchSession();
            } catch (err) {
              setLed('err', ffT('Error', 'Erreur', 'Error'));
              showOverlay(ffT('Installation error', 'Erreur d\'installation', 'Error de instalación'), String(err));
            }
          };
        }
      } else {
        showOverlay(
          ffT('Firefox is not installed on this server.', 'Firefox n\'est pas installé sur ce serveur.', 'Firefox no está instalado en este servidor.'),
          ffT('Ask an IsrBox administrator to open Firefox once and click "Install Firefox on server".', 'Demandez à un administrateur IsrBox d\'ouvrir Firefox une fois et de cliquer sur « Installer Firefox sur le serveur ».', 'Pide a un administrador de IsrBox que abra Firefox una vez y haga clic en «Instalar Firefox en el servidor».')
        );
      }
    }

    async function checkAndBoot() {
      setLed('busy', ffT('Checking...', 'Vérification...', 'Comprobando...'));
      try {
        const st = await ffApi('status');
        if (!st.ok) {
          setLed('err', ffT('Error', 'Erreur', 'Error'));
          showOverlay(ffT('Firefox unavailable', 'Firefox indisponible', 'Firefox no disponible'), st.error || 'Error');
          return;
        }
        if (!st.installed) {
          renderInstallPrompt(st.missing || []);
          return;
        }
        if (st.running && st.url) {
          isRunning = true;
          setLed('ok', ffT('Active (1 session)', 'Actif (1 session)', 'Activo (1 sesión)'));
          showFrame(st.url);
        } else {
          await launchSession();
        }
      } catch (e) {
        setLed('err', ffT('Network error', 'Erreur réseau', 'Error de red'));
        showOverlay(ffT('Network error', 'Erreur réseau', 'Error de red'), String(e));
      }
    }

    async function stopSession(showStoppedUi = true) {
      isRunning = false;
      frameEl.src = 'about:blank';
      try { await ffApi('stop'); } catch (e) {}
      if (showStoppedUi) {
        setLed('idle', ffT('Stopped (0 RAM)', 'Arrêté (0 RAM)', 'Detenido (0 RAM)'));
        showOverlay(
          ffT('Firefox session stopped', 'Session Firefox arrêtée', 'Sesión de Firefox detenida'),
          ffT('Server memory has been freed. Click below to start again.', 'La mémoire serveur a été libérée. Cliquez ci-dessous pour relancer.', 'Se ha liberado la memoria del servidor. Haz clic abajo para iniciar de nuevo.'),
          `<button type="button" class="btn-win ff-start-btn">🦊 ${escHtml(ffT('Start Firefox', 'Lancer Firefox', 'Iniciar Firefox'))}</button>`
        );
        const sb = actEl.querySelector('.ff-start-btn');
        if (sb) sb.onclick = launchSession;
      }
    }

    btnDl.onclick = () => {
      if (typeof openExplorerWindow === 'function') {
        openExplorerWindow('home', 'Downloads', ffT('Downloads', 'Téléchargements', 'Descargas'));
      }
    };
    btnReconn.onclick = () => {
      if (currentUrl) frameEl.src = currentUrl + '&_r=' + Date.now();
      else launchSession();
    };
    btnFs.onclick = () => {
      if (document.fullscreenElement) document.exitFullscreen?.();
      else stageEl.requestFullscreen?.();
    };
    btnStop.onclick = () => stopSession(true);

    // Debounced resize sync when user resizes or maximizes the OS window
    let ro = null;
    if (typeof ResizeObserver === 'function') {
      ro = new ResizeObserver(() => {
        if (!isRunning) return;
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          const dims = getStageDims();
          ffApi('resize', dims).catch(() => {});
        }, 450);
      });
      ro.observe(stageEl);
    }

    // Stop server-side Firefox automatically when user closes the window -> 0 RAM when closed
    meta.cleanups.push(() => {
      clearTimeout(resizeTimer);
      if (ro) ro.disconnect();
      if (isRunning) {
        isRunning = false;
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', 'stop');
        if (navigator.sendBeacon) navigator.sendBeacon('/api/firefox.php', fd);
        else fetch('/api/firefox.php', { method: 'POST', body: fd, keepalive: true }).catch(() => {});
      }
    });

    checkAndBoot();
    return meta;
  }

  window.openFirefoxWindow = openFirefoxWindow;
})();
