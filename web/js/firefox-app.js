/* Dedicated IsrBox Firefox Application — Strictly 1 On-Demand Native Firefox Session per User (noVNC) */
(function () {
  function ffT(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : 'en');
    if (l === 'fr') return fr;
    if (l === 'es') return es || en;
    return en;
  }

  function ffFmtRem(sec) {
    const s = Math.max(0, Math.round(Number(sec) || 0));
    const m = Math.ceil(s / 60);
    if (m < 60) return `${m} min`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm ? `${h}h ${rm}m` : `${h}h`;
  }

  function ffReasonText(code, fallback) {
    switch (String(code || '')) {
      case 'FIREFOX_DISABLED':
      case 'admin_disabled':
        return ffT(
          'Firefox has been disabled by the administrator.',
          'Firefox a été désactivé par l\'administrateur.',
          'Firefox ha sido desactivado por el administrador.'
        );
      case 'FIREFOX_USER_FORBIDDEN':
        return ffT(
          'Your account does not have permission to use Firefox.',
          'Votre compte n\'est pas autorisé à utiliser Firefox.',
          'Tu cuenta no tiene permiso para usar Firefox.'
        );
      case 'FIREFOX_DAILY_QUOTA_REACHED':
      case 'daily_quota':
        return ffT(
          'Your daily Firefox time quota has been reached. Try again tomorrow or contact your administrator.',
          'Votre quota journalier Firefox est atteint. Réessayez demain ou contactez l\'administrateur.',
          'Has alcanzado tu cuota diaria de Firefox. Inténtalo mañana o contacta con el administrador.'
        );
      case 'FIREFOX_MAX_SESSIONS_REACHED':
        return ffT(
          'Maximum simultaneous Firefox sessions reached on the server. Please try again later.',
          'Nombre maximal de sessions Firefox simultanées atteint sur le serveur. Veuillez réessayer plus tard.',
          'Se alcanzó el máximo de sesiones simultáneas de Firefox en el servidor. Inténtalo más tarde.'
        );
      case 'idle_timeout':
        return ffT(
          'Session automatically closed due to inactivity to free server memory.',
          'Session fermée automatiquement suite à une inactivité pour libérer la mémoire serveur.',
          'Sesión cerrada automáticamente por inactividad para liberar memoria del servidor.'
        );
      case 'max_session':
        return ffT(
          'Maximum session duration reached. You can start a new session if your daily quota allows it.',
          'Durée maximale de session atteinte. Vous pouvez relancer une session si votre quota journalier le permet.',
          'Se alcanzó la duración máxima de sesión. Puedes iniciar una nueva si tu cuota diaria lo permite.'
        );
      case 'admin_killed':
        return ffT(
          'Your Firefox session was stopped by an administrator.',
          'Votre session Firefox a été arrêtée par un administrateur.',
          'Tu sesión de Firefox fue detenida por un administrador.'
        );
      default:
        return fallback || ffT('Session stopped.', 'Session arrêtée.', 'Sesión detenida.');
    }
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
            <span class="ff-limit-pill" style="display:none;font-size:.76rem;padding:2px 8px;border-radius:999px;border:1px solid var(--win-border);background:var(--win-layer);color:var(--win-muted);font-weight:600"></span>
          </div>
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn ff-btn-dl" title="${escHtml(ffT('Open Downloads folder in Explorer', 'Ouvrir le dossier Téléchargements dans Explorateur', 'Abrir carpeta Descargas en Explorador'))}">📂 ${escHtml(ffT('Downloads', 'Téléchargements', 'Descargas'))}</button>
            <button type="button" class="cmd-btn ff-btn-diag" title="${escHtml(ffT('Run connection diagnostic', 'Diagnostic de connexion', 'Diagnóstico de conexión'))}">🩺 ${escHtml(ffT('Diagnostic', 'Diagnostic', 'Diagnóstico'))}</button>
            <button type="button" class="cmd-btn ff-btn-reconn" style="display:none" title="${escHtml(ffT('Reconnect display', 'Reconnecter l\'affichage', 'Reconectar pantalla'))}">🔄 ${escHtml(ffT('Reconnect', 'Reconnecter', 'Reconectar'))}</button>
            <button type="button" class="cmd-btn ff-btn-fs" style="display:none" title="${escHtml(ffT('Fullscreen', 'Plein écran', 'Pantalla completa'))}">⛶</button>
            <button type="button" class="cmd-btn danger-txt ff-btn-stop" style="display:none" title="${escHtml(ffT('Stop Firefox & free server RAM', 'Arrêter Firefox et libérer la RAM serveur', 'Detener Firefox y liberar RAM del servidor'))}">⏹️ ${escHtml(ffT('Stop', 'Arrêter', 'Detener'))}</button>
          </div>
        </div>
        <div class="ff-stage">
          <div class="ff-overlay">
            <div style="font-size:3rem;margin-bottom:8px">🦊</div>
            <div class="ff-msg" style="font-size:.95rem;font-weight:600"></div>
            <div class="ff-sub" style="font-size:.82rem;color:var(--win-muted);margin-top:6px;max-width:680px;width:100%"></div>
            <div class="ff-actions" style="margin-top:16px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"></div>
          </div>
          <iframe class="ff-frame" style="display:none" allow="clipboard-read; clipboard-write; fullscreen"></iframe>
        </div>
      </div>
    `;

    const ledEl = b.querySelector('.ff-led');
    const statusTxt = b.querySelector('.ff-status-txt');
    const limitPill = b.querySelector('.ff-limit-pill');
    const stageEl = b.querySelector('.ff-stage');
    const overlayEl = b.querySelector('.ff-overlay');
    const msgEl = b.querySelector('.ff-msg');
    const subEl = b.querySelector('.ff-sub');
    const actEl = b.querySelector('.ff-actions');
    const frameEl = b.querySelector('.ff-frame');
    const btnDiag = b.querySelector('.ff-btn-diag');
    const btnReconn = b.querySelector('.ff-btn-reconn');
    const btnFs = b.querySelector('.ff-btn-fs');
    const btnStop = b.querySelector('.ff-btn-stop');
    const btnDl = b.querySelector('.ff-btn-dl');

    let isRunning = false;
    let isClosing = false;
    let currentUrl = '';
    let currentWsPath = '';
    let resizeTimer = null;
    let hbTimer = null;
    let lastUserInputAt = Date.now();
    let warnedFiveMin = false;

    const markActivity = () => { lastUserInputAt = Date.now(); };
    stageEl.addEventListener('pointerdown', markActivity, true);
    stageEl.addEventListener('pointermove', markActivity, true);
    stageEl.addEventListener('wheel', markActivity, { passive: true, capture: true });
    window.addEventListener('keydown', markActivity, true);

    function applyLimitsBadge(lim) {
      if (!lim || typeof lim !== 'object') {
        limitPill.style.display = 'none';
        return;
      }
      if (lim.downloads_disabled) {
        btnDl.style.display = 'none';
      } else {
        btnDl.style.display = '';
      }
      const parts = [];
      let warn = false;
      if (lim.remaining_sec !== null && lim.remaining_sec !== undefined) {
        parts.push(`⏱️ ${ffFmtRem(lim.remaining_sec)} ${ffT('left', 'rest.', 'rest.')}`);
        if (lim.remaining_sec <= 300) {
          warn = true;
          if (!warnedFiveMin && isRunning && lim.remaining_sec > 0) {
            warnedFiveMin = true;
            showToast(`🦊 ${ffT('Less than 5 minutes left in your Firefox session.', 'Moins de 5 minutes restantes sur votre session Firefox.', 'Menos de 5 minutos restantes en tu sesión de Firefox.')}`, 'warn');
          }
        }
      }
      if (lim.max_ram_mb > 0) {
        parts.push(`🧠 ${lim.max_ram_mb} MB`);
      }
      if (parts.length) {
        limitPill.textContent = parts.join(' • ');
        limitPill.style.display = 'inline-flex';
        limitPill.style.color = warn ? 'var(--danger)' : 'var(--win-muted)';
        limitPill.style.borderColor = warn ? 'var(--danger)' : 'var(--win-border)';
      } else {
        limitPill.style.display = 'none';
      }
    }

    function stopHeartbeat() {
      if (hbTimer) {
        clearInterval(hbTimer);
        hbTimer = null;
      }
    }

    function startHeartbeat() {
      stopHeartbeat();
      warnedFiveMin = false;
      hbTimer = setInterval(async () => {
        if (!isRunning || isClosing) return;
        const iframeFocused = document.activeElement === frameEl;
        const recentlyActive = (Date.now() - lastUserInputAt) < 45000;
        const isActive = !document.hidden && (iframeFocused || recentlyActive);
        try {
          const res = await ffApi('heartbeat', { active: isActive ? '1' : '0' });
          if (isClosing) return;
          if (res.limits) applyLimitsBadge(res.limits);
          if (!res.running) {
            isRunning = false;
            stopHeartbeat();
            try { frameEl.src = 'about:blank'; } catch (_) {}
            const reasonCode = res.stop_reason || 'stopped';
            const canRestart = !['admin_disabled', 'FIREFOX_DISABLED', 'FIREFOX_USER_FORBIDDEN', 'daily_quota', 'FIREFOX_DAILY_QUOTA_REACHED'].includes(reasonCode);
            setLed('idle', ffT('Session ended', 'Session terminée', 'Sesión terminada'));
            showOverlay(
              ffT('Firefox session ended', 'Session Firefox terminée', 'Sesión de Firefox finalizada'),
              ffReasonText(reasonCode),
              canRestart ? `<button type="button" class="btn-win ff-start-btn">🦊 ${escHtml(ffT('Start Firefox', 'Relancer Firefox', 'Iniciar Firefox'))}</button>` : ''
            );
            const sb = actEl.querySelector('.ff-start-btn');
            if (sb) sb.onclick = launchSession;
          }
        } catch (_) {}
      }, 30000);
    }

    function sendStopNow(useBeacon = false) {
      isRunning = false;
      stopHeartbeat();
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

    function showOverlay(msg, sub, buttonsHtml = '', subIsHtml = false) {
      frameEl.style.display = 'none';
      overlayEl.style.display = 'flex';
      msgEl.textContent = msg;
      if (subIsHtml) subEl.innerHTML = sub || '';
      else subEl.textContent = sub || '';
      actEl.innerHTML = buttonsHtml;
      btnReconn.style.display = isRunning ? 'inline-flex' : 'none';
      btnFs.style.display = 'none';
      btnStop.style.display = isRunning ? 'inline-flex' : 'none';
    }

    function buildFullNovncUrl(url) {
      try {
        ['host', 'port', 'encrypt', 'path'].forEach(k => localStorage.removeItem(k));
      } catch (_) {}
      const isHttps = window.location.protocol === 'https:';
      const effPort = window.location.port || (isHttps ? '443' : '80');
      const sep = url.includes('?') ? '&' : '?';
      return `${url}${sep}host=${encodeURIComponent(window.location.hostname)}&port=${encodeURIComponent(effPort)}&encrypt=${isHttps ? '1' : '0'}`;
    }

    function buildBrowserWsUrl(wsPath) {
      const isHttps = window.location.protocol === 'https:';
      const proto = isHttps ? 'wss:' : 'ws:';
      const cleanPath = String(wsPath || '').replace(/^\/+/, '');
      return `${proto}//${window.location.host}/${cleanPath}`;
    }

    function probeBrowserWebSocket(wsUrl) {
      return new Promise((resolve) => {
        let done = false;
        let ws = null;
        const finish = (res) => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try { if (ws && ws.readyState < 2) ws.close(); } catch (_) {}
          resolve(res);
        };
        const timer = setTimeout(() => finish({ ok: false, code: 0, reason: 'Timeout (3.5s)', url: wsUrl }), 3500);
        try {
          ws = new WebSocket(wsUrl, ['binary']);
          ws.onopen = () => finish({ ok: true, protocol: ws.protocol || 'none', url: wsUrl });
          ws.onclose = (ev) => finish({ ok: false, code: ev.code, reason: ev.reason || 'Closed before open', url: wsUrl });
          ws.onerror = () => {};
        } catch (e) {
          finish({ ok: false, code: -1, reason: String(e && e.message ? e.message : e), url: wsUrl });
        }
      });
    }

    async function showDiagnosticPanel(browserProbe = null) {
      if (isClosing) return;
      setLed('busy', ffT('Diagnosing...', 'Diagnostic...', 'Diagnosticando...'));
      showOverlay(
        ffT('Running Firefox WebSocket diagnostic...', 'Diagnostic de la connexion Firefox / noVNC...', 'Ejecutando diagnóstico Firefox / noVNC...'),
        ffT('Testing x11vnc, websockify, Apache proxy and browser WebSocket...', 'Vérification de x11vnc, websockify, proxy Apache et WebSocket navigateur...', 'Comprobando x11vnc, websockify, proxy Apache y WebSocket...')
      );
      try {
        let bProbe = browserProbe;
        if (!bProbe && currentWsPath) {
          bProbe = await probeBrowserWebSocket(buildBrowserWsUrl(currentWsPath));
        }
        const diag = await ffApi('diagnose');
        if (isClosing) return;
        const okTag = (v) => v ? '✅' : '❌';
        const lines = [
          `${okTag(diag.session_alive)} Session Xvfb/Firefox/x11vnc : ${diag.session_alive ? `Active (:${diag.display}, VNC 127.0.0.1:${diag.vnc_port})` : `Arrêtée (Xvfb=${diag.xvfb_alive ? 'OK' : 'NON'}, x11vnc=${diag.vnc_alive ? 'OK' : 'NON'}, Firefox=${diag.firefox_alive ? 'OK' : 'NON'})`}`,
          `${okTag(diag.vnc_rfb_ok)} x11vnc RFB : ${diag.vnc_rfb_banner || '—'}`,
          `${okTag(diag.token_in_file)} Token dans tokens.cfg : ${diag.token_in_file ? 'OK' : 'ABSENT'}`,
          `${okTag(diag.websockify_ws?.ok)} websockify (127.0.0.1:6080) : ${diag.websockify_ws?.status || '—'} (RFB: ${diag.websockify_ws?.rfb_ok ? 'OK' : 'NON'})`,
          `${okTag(diag.apache_wstunnel_loaded)} Apache mod_proxy_wstunnel : ${diag.apache_wstunnel_loaded ? 'Chargé' : 'NON CHARGÉ'} (vhosts: ${(diag.apache_confs || []).join(', ') || 'aucun'})`,
          `${okTag(diag.apache_ws?.ok)} Apache Loopback (127.0.0.1:${diag.apache_web_port}) : ${diag.apache_ws?.status || '—'} (RFB: ${diag.apache_ws?.rfb_ok ? 'OK' : 'NON'})`,
        ];
        if (bProbe) {
          lines.push(`${okTag(bProbe.ok)} Navigateur WebSocket (${bProbe.url}) : ${bProbe.ok ? '101 OK' : `ÉCHEC (code=${bProbe.code} ${bProbe.reason})`}`);
        }
        const rawReport = [
          '=== ISRBOX FIREFOX DIAGNOSTIC ===',
          ...lines,
          `websockify cmd: ${diag.websockify_cmdline || '—'}`,
          diag.firefox_log ? `\n--- firefox.log ---\n${diag.firefox_log}` : '',
          diag.websockify_log ? `\n--- websockify.log ---\n${diag.websockify_log}` : '',
          diag.apache_error_log ? `\n--- apache error.log ---\n${diag.apache_error_log}` : '',
          diag.x11vnc_log ? `\n--- x11vnc.log ---\n${diag.x11vnc_log}` : '',
        ].filter(Boolean).join('\n');

        const allOk = Boolean(diag.session_alive && diag.vnc_rfb_ok && diag.websockify_ws?.ok && diag.apache_ws?.ok && (!bProbe || bProbe.ok));
        setLed(allOk ? 'ok' : 'is-err', allOk ? ffT('Diagnostic OK', 'Diagnostic OK', 'Diagnóstico OK') : ffT('WebSocket error', 'Erreur WebSocket', 'Error WebSocket'));
        const htmlBox = `
          <div style="text-align:left;background:var(--win-layer);border:1px solid var(--win-border);border-radius:10px;padding:12px;font-family:'Cascadia Code',Consolas,monospace;font-size:.75rem;line-height:1.55;max-height:300px;overflow:auto;white-space:pre-wrap;user-select:text;color:var(--win-text)">${escHtml(rawReport)}</div>
        `;
        showOverlay(
          allOk
            ? ffT('All Firefox WebSocket checks passed', 'Tous les tests WebSocket Firefox sont OK', 'Todas las pruebas WebSocket pasaron')
            : ffT('Firefox WebSocket connection failed — Diagnostic', 'Échec connexion WebSocket Firefox — Diagnostic', 'Fallo de conexión WebSocket Firefox — Diagnóstico'),
          htmlBox,
          `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>
           <button type="button" class="btn-win sec ff-copy-diag">📋 ${escHtml(ffT('Copy diagnostic', 'Copier le diagnostic', 'Copiar diagnóstico'))}</button>
           ${currentUrl ? `<button type="button" class="btn-win sec ff-force-open">🦊 ${escHtml(ffT('Open noVNC anyway', 'Ouvrir noVNC quand même', 'Abrir noVNC igual'))}</button>` : ''}`,
          true
        );
        const rb = actEl.querySelector('.ff-retry-btn');
        if (rb) rb.onclick = () => checkAndBoot();
        const cb = actEl.querySelector('.ff-copy-diag');
        if (cb) cb.onclick = () => {
          navigator.clipboard?.writeText(rawReport).then(() => showToast(ffT('Diagnostic copied!', 'Diagnostic copié !', '¡Diagnóstico copiado!'), 'ok')).catch(() => {});
        };
        const fb = actEl.querySelector('.ff-force-open');
        if (fb) fb.onclick = () => mountFrameNow(currentUrl);
      } catch (e) {
        showOverlay(ffT('Diagnostic error', 'Erreur diagnostic', 'Error de diagnóstico'), String(e));
      }
    }

    function mountFrameNow(fullUrl) {
      if (isClosing) return;
      overlayEl.style.display = 'none';
      frameEl.style.display = 'block';
      frameEl.src = fullUrl;
      btnReconn.style.display = 'inline-flex';
      btnFs.style.display = 'inline-flex';
      btnStop.style.display = 'inline-flex';
    }

    async function showFrame(url, wsPath = '') {
      if (isClosing) return;
      const fullUrl = buildFullNovncUrl(url);
      currentUrl = fullUrl;
      currentWsPath = wsPath || '';
      if (wsPath) {
        const probe = await probeBrowserWebSocket(buildBrowserWsUrl(wsPath));
        if (isClosing) return;
        if (!probe.ok) {
          await showDiagnosticPanel(probe);
          return;
        }
      }
      mountFrameNow(fullUrl);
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
        if (res.limits) applyLimitsBadge(res.limits);
        if (!res.ok) {
          if (res.installed === false) {
            await autoInstallAndLaunch();
            return;
          }
          const code = res.code || '';
          const blockedHard = ['FIREFOX_DISABLED', 'FIREFOX_USER_FORBIDDEN', 'FIREFOX_DAILY_QUOTA_REACHED'].includes(code);
          setLed('is-err', blockedHard ? ffT('Restricted', 'Accès limité', 'Restringido') : ffT('Error', 'Erreur', 'Error'));
          showOverlay(
            blockedHard
              ? ffT('Firefox access restricted', 'Accès Firefox restreint', 'Acceso a Firefox restringido')
              : ffT('Failed to start Firefox', 'Impossible de démarrer Firefox', 'No se pudo iniciar Firefox'),
            ffReasonText(code, res.error || 'Error'),
            blockedHard ? '' : `<button type="button" class="btn-win ff-retry-btn">🔄 ${escHtml(ffT('Retry', 'Réessayer', 'Reintentar'))}</button>`
          );
          const retryBtn = actEl.querySelector('.ff-retry-btn');
          if (retryBtn) retryBtn.onclick = launchSession;
          return;
        }
        isRunning = true;
        lastUserInputAt = Date.now();
        setLed('ok', ffT('Active (1 session)', 'Actif (1 session)', 'Activo (1 sesión)'));
        await showFrame(res.url, res.ws_path || '');
        startHeartbeat();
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
        if (st.limits) applyLimitsBadge(st.limits);
        if (!st.ok) {
          setLed('is-err', ffT('Error', 'Erreur', 'Error'));
          showOverlay(ffT('Firefox unavailable', 'Firefox indisponible', 'Firefox no disponible'), st.error || 'Error');
          return;
        }
        if (st.limits && st.limits.allowed === false) {
          setLed('is-err', ffT('Restricted', 'Accès limité', 'Restringido'));
          showOverlay(
            ffT('Firefox access restricted', 'Accès Firefox restreint', 'Acceso a Firefox restringido'),
            ffReasonText('FIREFOX_USER_FORBIDDEN')
          );
          return;
        }
        if (!st.installed) {
          await autoInstallAndLaunch();
          return;
        }
        if (st.running && st.url) {
          isRunning = true;
          lastUserInputAt = Date.now();
          setLed('ok', ffT('Active (1 session)', 'Actif (1 session)', 'Activo (1 sesión)'));
          await showFrame(st.url, st.ws_path || '');
          startHeartbeat();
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
      stopHeartbeat();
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
    if (btnDiag) btnDiag.onclick = () => showDiagnosticPanel(null);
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

    // Stop server-side Firefox automatically whenever user closes the Firefox window -> 0 RAM
    // (Page refreshes keep the live session intact; idle watchdog reaps abandoned browser tabs)
    meta.cleanups.push(() => {
      isClosing = true;
      stopHeartbeat();
      clearTimeout(resizeTimer);
      if (ro) ro.disconnect();
      window.removeEventListener('keydown', markActivity, true);
      sendStopNow(false);
    });

    checkAndBoot();
    return meta;
  }

  window.openFirefoxWindow = openFirefoxWindow;
})();
