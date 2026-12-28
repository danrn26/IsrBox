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
    let isClosing = false;
    let currentUrl = '';
    let resizeTimer = null;

    function sendStopNow(useBeacon = false) {
      isRunning = false;
      try { frameEl.src = 'about:blank'; } catch (e) {}
      const fd = new FormData();
      fd.append('csrf', CSRF_TOKEN);
      fd.append('action', 'stop');
      if (useBeacon && navigator.sendBeacon) {
        navigator.sendBeacon('/api/firefox.php', fd);
      } else {
        fetch('/api/firefox.php', {
          method: 'POST',
          body: fd,
          keepalive: true,
          credentials: 'same-origin'
        }).catch(() => {});
      }
    }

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
      if (isClosing) return;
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
      if (isClosing) return;
      setLed('busy', ffT('Starting Firefox...', 'Démarrage de Firefox...', 'Iniciando Firefox...'));
      showOverlay(
        ffT('Starting your isolated Firefox session...', 'Démarrage de votre session Firefox isolée...', 'Iniciando tu sesión aislada de Firefox...'),
        ffT('Downloads are saved automatically into your personal Home/Downloads folder.', 'Les téléchargements sont enregistrés automatiquement dans votre dossier personnel Home/Downloads.', 'Las descargas se guardan automáticamente en tu carpeta personal Home/Downloads.')
      );
      try {
        const dims = getStageDims();
        const lang = (typeof currentLang !== 'undefined' ? currentLang : 'en');
        const res = await ffApi('start', { width: dims.width, height: dims.height, lang });
        if (isClosing) {
          sendStopNow(false);
          return;
        }
        if (!res.ok) {
          if (res.installed === false) {
            await autoInstallAndLaunch();
            return;
          }
          setLed('is-err', ffT('Error', 'Erreur', 'Error'));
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
        if (isClosing) return;
        setLed('is-err', ffT('Network error', 'Erreur réseau', 'Error de red'));
        showOverlay(
          ffT('Network error', 'Erreur réseau', 'Error de red'),
          String(e && e.message ? e.message : e),
          `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
        );
        const retryBtn = actEl.querySelector('.ff-retry-btn');
        if (retryBtn) retryBtn.onclick = launchSession;
      }
    }

    async function autoInstallAndLaunch() {
      if (isClosing) return;
      setLed('busy', ffT('Auto-installing...', 'Installation auto...', 'Instalación auto...'));
      showOverlay(
        ffT('Preparing Firefox & noVNC automatically (first launch)...', 'Installation automatique de Firefox & noVNC (1ère ouverture)...', 'Instalación automática de Firefox y noVNC (primer uso)...'),
        ffT('This only happens once (~1–2 min). Firefox will open automatically as soon as it is ready.', 'Cela ne se fait qu\'une seule fois (~1–2 min). Firefox s\'ouvrira automatiquement dès que tout est prêt.', 'Esto solo ocurre una vez (~1–2 min). Firefox se abrirá automáticamente en cuanto esté listo.')
      );
      try {
        const r = await ffApi('install');
        if (isClosing) return;
        if (!r.ok) {
          setLed('is-err', ffT('Install failed', 'Échec installation', 'Error de instalación'));
          showOverlay(
            ffT('Automatic installation failed', 'Échec de l\'installation automatique', 'Error en la instalación automática'),
            r.error || 'Error',
            `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
          );
          const rb = actEl.querySelector('.ff-retry-btn');
          if (rb) rb.onclick = () => checkAndBoot();
          return;
        }
        showToast(ffT('Firefox ready!', 'Firefox prêt !', '¡Firefox listo!'), 'ok');
        await launchSession();
      } catch (err) {
        if (isClosing) return;
        setLed('is-err', ffT('Error', 'Erreur', 'Error'));
        showOverlay(
          ffT('Installation error', 'Erreur d\'installation', 'Error de instalación'),
          String(err && err.message ? err.message : err),
          `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
        );
        const rb = actEl.querySelector('.ff-retry-btn');
        if (rb) rb.onclick = () => checkAndBoot();
      }
    }

    async function checkAndBoot() {
      if (isClosing) return;
      setLed('busy', ffT('Checking...', 'Vérification...', 'Comprobando...'));
      try {
        const st = await ffApi('status');
        if (isClosing) {
          if (st && st.running) sendStopNow(false);
          return;
        }
        if (!st.ok) {
          setLed('is-err', ffT('Error', 'Erreur', 'Error'));
          showOverlay(ffT('Firefox unavailable', 'Firefox indisponible', 'Firefox no disponible'), st.error || 'Error');
          return;
        }
        if (!st.installed) {
          await autoInstallAndLaunch();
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
        if (isClosing) return;
        setLed('is-err', ffT('Network error', 'Erreur réseau', 'Error de red'));
        showOverlay(ffT('Network error', 'Erreur réseau', 'Error de red'), String(e));
      }
    }

    async function stopSession(showStoppedUi = true) {
      isRunning = false;
      frameEl.src = 'about:blank';
      try { await ffApi('stop'); } catch (e) {}
      if (showStoppedUi && !isClosing) {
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
      frameEl.src = 'about:blank';
      checkAndBoot();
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
        if (!isRunning || isClosing) return;
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          if (!isRunning || isClosing) return;
          const dims = getStageDims();
          ffApi('resize', dims).catch(() => {});
        }, 450);
      });
      ro.observe(stageEl);
    }

    const onPageHide = () => {
      if (!isClosing) {
        isClosing = true;
        sendStopNow(true);
      }
    };
    window.addEventListener('pagehide', onPageHide);

    // Stop server-side Firefox automatically whenever user closes the Firefox window -> 0 RAM
    meta.cleanups.push(() => {
      isClosing = true;
      clearTimeout(resizeTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('pagehide', onPageHide);
      sendStopNow(false);
    });

    checkAndBoot();
    return meta;
  }

  window.openFirefoxWindow = openFirefoxWindow;
})();
