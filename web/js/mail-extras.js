/* IsrMail Extended Utilities: Attachment Preview, Smart Event Extraction, Undo Send, Context Menu, Signatures & Desktop Unread Watcher */
(function () {
  const U = () => window.EditorUtils;
  const mT = (en, fr, es) => (window.EditorUtils ? window.EditorUtils.t(en, fr, es) : fr || en);

  function pad2(n) { return String(n).padStart(2, '0'); }
  function toIsoDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }

  /* ==================== SUBTLE NOTIFICATION SOUND (WEB AUDIO) ==================== */
  function playMailChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.08, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.30);
      setTimeout(() => { try { ctx.close(); } catch (_) {} }, 500);
    } catch (_) {}
  }

  /* ==================== DESKTOP ICON BADGE & BACKGROUND WATCHER ==================== */
  function updateDesktopMailBadge(unseenCount) {
    const n = Math.max(0, parseInt(unseenCount, 10) || 0);
    const label = n > 99 ? '99+' : String(n);
    document.querySelectorAll('[data-desk-id="app:mail"], .start-app-tile[data-app-id="mail"]').forEach(el => {
      let badge = el.querySelector('.ml-desk-badge');
      if (n > 0) {
        if (!badge) {
          badge = document.createElement('span');
          badge.className = 'ml-desk-badge';
          el.appendChild(badge);
        }
        badge.textContent = label;
      } else if (badge) {
        badge.remove();
      }
    });
    if (typeof window.setTaskbarPinBadge === 'function') window.setTaskbarPinBadge('mail', n);
  }

  let _watcherStarted = false;
  let _lastGlobalUnseen = null;
  const _notifiedSnoozes = new Set();

  function initMailDesktopWatcher() {
    if (_watcherStarted) return;
    _watcherStarted = true;
    let _lastPollAt = 0;
    const poll = async (force = false) => {
      if (typeof CSRF_TOKEN === 'undefined' || !CSRF_TOKEN) return;
      if (!force && document.visibilityState === 'hidden') return;
      _lastPollAt = Date.now();
      try {
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', 'unread_summary');
        const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
        if (!r.ok) return;
        const res = await r.json();
        if (!res || !res.ok || !res.has_accounts) return;

        const total = parseInt(res.total_unseen, 10) || 0;
        updateDesktopMailBadge(total);

        const userKey = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
        let prefs = { soundNotif: true, desktopNotif: false };
        try {
          const rawP = localStorage.getItem('isrmail_prefs_' + userKey);
          if (rawP) prefs = Object.assign(prefs, JSON.parse(rawP));
        } catch (_) {}
        const dnd = typeof window.isIsrDndEnabled === 'function' && window.isIsrDndEnabled();

        if (_lastGlobalUnseen !== null && total > _lastGlobalUnseen) {
          const diff = total - _lastGlobalUnseen;
          const msgTxt = mT(`${diff} new email(s) received`, `${diff} nouveau(x) mail(s) reçu(s)`, `${diff} nuevo(s) correo(s)`);
          if (typeof window.pushIsrNotification === 'function') {
            window.pushIsrNotification({
              app: 'mail',
              title: mT('IsrBox Mail', 'Messagerie IsrBox', 'Correo IsrBox'),
              body: msgTxt,
              level: 'ok',
              onClick: () => typeof openMailWindow === 'function' && openMailWindow(),
            });
          } else if (typeof showToast === 'function') {
            showToast('📧 ' + msgTxt, 'ok');
          }
          if (!dnd && prefs.soundNotif !== false) playMailChime();
          if (!dnd && prefs.desktopNotif && 'Notification' in window && Notification.permission === 'granted') {
            try { new Notification('IsrBox Mail', { body: msgTxt }); } catch (_) {}
          }
        }
        _lastGlobalUnseen = total;

        (res.due_snoozes || []).forEach(sn => {
          if (_notifiedSnoozes.has(sn.id)) return;
          _notifiedSnoozes.add(sn.id);
          const subj = sn.subject || '(Sans objet)';
          if (typeof window.pushIsrNotification === 'function') {
            window.pushIsrNotification({
              app: 'mail',
              title: mT('Mail reminder', 'Rappel mail', 'Recordatorio correo'),
              body: subj,
              level: 'info',
              onClick: () => typeof openMailWindow === 'function' && openMailWindow(),
            });
          } else if (typeof showToast === 'function') {
            showToast(`🔔 ${mT('Mail reminder', 'Rappel mail')}: ${subj}`, 'ok');
          }
          if (!dnd && prefs.soundNotif !== false) playMailChime();
        });
      } catch (_) {}
    };
    setTimeout(() => poll(false), 4500);
    setInterval(() => poll(false), 90000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (Date.now() - _lastPollAt) >= 20000) {
        poll(true);
      }
    });
  }

  /* ==================== CONTEXT MENU HELPER ==================== */
  let _activeCtxMenu = null;
  function closeMailContextMenu() {
    if (_activeCtxMenu) { _activeCtxMenu.remove(); _activeCtxMenu = null; }
  }
  document.addEventListener('click', closeMailContextMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMailContextMenu(); });

  function showMailContextMenu(x, y, items) {
    closeMailContextMenu();
    const menu = document.createElement('div');
    menu.className = 'ml-ctx-menu';
    items.forEach(it => {
      if (it === 'sep') {
        const hr = document.createElement('div');
        hr.className = 'ml-ctx-sep';
        menu.appendChild(hr);
        return;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ml-ctx-item' + (it.danger ? ' danger' : '');
      btn.innerHTML = `<span class="ml-ctx-ico">${it.ico || ''}</span><span>${escHtml(it.label)}</span>`;
      btn.onclick = (e) => {
        e.stopPropagation();
        closeMailContextMenu();
        if (typeof it.onClick === 'function') it.onClick();
      };
      menu.appendChild(btn);
    });
    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    const lx = Math.min(x, window.innerWidth - rect.width - 10);
    const ly = Math.min(y, window.innerHeight - rect.height - 10);
    menu.style.left = Math.max(6, lx) + 'px';
    menu.style.top = Math.max(6, ly) + 'px';
    _activeCtxMenu = menu;
  }

  /* ==================== FORGOTTEN ATTACHMENT DETECTOR ==================== */
  function detectForgottenAttachment(subject, plainBody) {
    const hay = `${subject || ''}\n${plainBody || ''}`.toLowerCase();
    const patterns = [
      /\bci[- ]?joint(?:e|es|s)?\b/i,
      /\bpi[eè]ces?\s+jointes?\b/i,
      /\ben\s+pj\b/i,
      /\bveuillez\s+trouver\s+joint/i,
      /\bfichier\s+joint\b/i,
      /\battached\b/i,
      /\battachment(?:s)?\b/i,
      /\bplease\s+find\s+attached\b/i,
      /\badjunt[oa]s?\b/i,
      /\barchivo\s+adjunto\b/i
    ];
    return patterns.some(rx => rx.test(hay));
  }

  /* ==================== RICH HTML & PER-ALIAS SIGNATURE HELPER ==================== */
  function getSignatureHtmlForIdentity(acc, emailAddr) {
    if (!acc) return '';
    const key = String(emailAddr || acc.email_address || '').trim().toLowerCase();
    if (acc.alias_signatures) {
      try {
        const map = typeof acc.alias_signatures === 'string' ? JSON.parse(acc.alias_signatures) : acc.alias_signatures;
        if (map && typeof map === 'object') {
          for (const [k, v] of Object.entries(map)) {
            if (k.trim().toLowerCase() === key && String(v || '').trim()) {
              return U().sanitizeHtml(String(v));
            }
          }
        }
      } catch (_) {}
    }
    if (acc.signature_html && acc.signature_html.trim()) {
      return U().sanitizeHtml(acc.signature_html);
    }
    if (acc.signature && acc.signature.trim()) {
      return `<p style="color:#64748b">--<br>${escHtml(acc.signature).replace(/\n/g, '<br>')}</p>`;
    }
    return '';
  }

  /* ==================== UNDO SEND BANNER ==================== */
  function scheduleUndoSend({ delaySec, label, onCommit, onUndo }) {
    const secs = Math.max(0, parseInt(delaySec, 10) || 0);
    if (secs <= 0) {
      onCommit();
      return;
    }
    let remaining = secs;
    const bar = document.createElement('div');
    bar.className = 'ml-undo-banner';
    bar.innerHTML = `
      <span>📤 ${escHtml(label || mT('Sending email...', 'Envoi du mail...'))} <strong class="ml-undo-cd">${remaining}s</strong></span>
      <button type="button" class="cmd-btn primary ml-undo-now">📤 ${mT('Send now', 'Envoyer')}</button>
      <button type="button" class="cmd-btn ml-undo-cancel">↩️ ${mT('Undo', 'Annuler')}</button>`;
    document.body.appendChild(bar);

    let done = false;
    const cdEl = bar.querySelector('.ml-undo-cd');
    const finish = (commit) => {
      if (done) return;
      done = true;
      clearInterval(iv);
      bar.remove();
      if (commit) onCommit();
      else if (typeof onUndo === 'function') onUndo();
    };
    const iv = setInterval(() => {
      remaining--;
      if (remaining <= 0) finish(true);
      else cdEl.textContent = `${remaining}s`;
    }, 1000);
    bar.querySelector('.ml-undo-now').onclick = () => finish(true);
    bar.querySelector('.ml-undo-cancel').onclick = () => finish(false);
  }

  /* ==================== SMART DATE / LOCATION EXTRACTION FOR CALENDAR ==================== */
  function extractEventHeuristic(subject, bodyText) {
    const txt = String(bodyText || '');
    const now = new Date();
    let dateStr = toIsoDate(now);
    let hour = 10, min = 0;

    const monthsFr = {
      janvier: 1, janv: 1, jan: 1, fevrier: 2, février: 2, fev: 2, fév: 2, feb: 2,
      mars: 3, mar: 3, avril: 4, avr: 4, apr: 4, mai: 5, may: 5, juin: 6, jun: 6,
      juillet: 7, juil: 7, jul: 7, aout: 8, août: 8, aug: 8, septembre: 9, sept: 9, sep: 9,
      octobre: 10, oct: 10, novembre: 11, nov: 11, decembre: 12, décembre: 12, dec: 12, déc: 12
    };

    const mIso = txt.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
    const mSlash = txt.match(/\b(\d{1,2})[\/.](\d{1,2})[\/.](20\d{2})\b/);
    const mWord = txt.match(/\b(\d{1,2})\s+(janvier|janv\.?|f[eé]vrier|f[eé]v\.?|mars|avril|avr\.?|mai|juin|juillet|juil\.?|ao[uû]t|septembre|sept?\.?|octobre|oct\.?|novembre|nov\.?|d[eé]cembre|d[eé]c\.?|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)(?:\s+(20\d{2}))?\b/i);

    if (mIso) {
      dateStr = `${mIso[1]}-${mIso[2]}-${mIso[3]}`;
    } else if (mSlash) {
      dateStr = `${mSlash[3]}-${pad2(mSlash[2])}-${pad2(mSlash[1])}`;
    } else if (mWord) {
      const moKey = mWord[2].replace('.', '').toLowerCase();
      const moNum = monthsFr[moKey] || (now.getMonth() + 1);
      const yr = mWord[3] ? parseInt(mWord[3], 10) : now.getFullYear();
      dateStr = `${yr}-${pad2(moNum)}-${pad2(mWord[1])}`;
    } else if (/\bdemain\b|\btomorrow\b/i.test(txt)) {
      const tm = new Date(now.getTime() + 86400000);
      dateStr = toIsoDate(tm);
    }

    const mTime = txt.match(/\b([01]?\d|2[0-3])\s*(?:h|:)\s*([0-5]\d)?\b/i);
    if (mTime) {
      hour = parseInt(mTime[1], 10);
      min = mTime[2] ? parseInt(mTime[2], 10) : 0;
    }

    let loc = '';
    const mLoc = txt.match(/(?:lieu|adresse|salle|location|where|place|zoom|meet)\s*[:\-]\s*([^\n]{3,90})/i);
    if (mLoc) loc = mLoc[1].trim();
    else {
      const mUrl = txt.match(/https?:\/\/(?:[\w.-]*zoom\.us|meet\.google\.com|teams\.microsoft\.com)[^\s<"]+/i);
      if (mUrl) loc = mUrl[0];
    }

    const endHour = (hour + 1) % 24;
    return {
      title: String(subject || '').replace(/^(?:re|fwd|tr):\s*/i, '').trim() || mT('Event', 'Événement'),
      start_dt: `${dateStr}T${pad2(hour)}:${pad2(min)}`,
      end_dt: `${dateStr}T${pad2(endHour)}:${pad2(min)}`,
      location: loc
    };
  }

  /* ==================== ATTACHMENT PREVIEW & OPEN IN ISRBOX APPS ==================== */
  function openAttachmentPreviewModal({ accountId, folder, uid, att, mailApi, onImportIcs }) {
    const old = document.getElementById('ml-att-preview-modal');
    if (old) old.remove();

    const fname = att.filename || 'file';
    const ext = (fname.split('.').pop() || '').toLowerCase();
    const mime = String(att.content_type || '').toLowerCase();
    const baseUrl = `/api/mail.php?download_att=1&account_id=${encodeURIComponent(accountId)}&folder=${encodeURIComponent(folder)}&uid=${encodeURIComponent(uid)}&part_id=${encodeURIComponent(att.part_id)}`;
    const inlineUrl = baseUrl + '&inline=1';

    const isImg = mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext);
    const isPdf = mime === 'application/pdf' || ext === 'pdf';
    const isTxt = mime === 'text/plain' || ['txt', 'log', 'csv', 'json', 'md', 'xml'].includes(ext);
    const isAudio = mime.startsWith('audio/') || ['mp3', 'ogg', 'wav', 'm4a'].includes(ext);
    const isVideo = mime.startsWith('video/') || ['mp4', 'webm'].includes(ext);
    const isIcs = mime === 'text/calendar' || ext === 'ics';
    const isOffice = ['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp', 'doc', 'xls', 'ppt'].includes(ext);

    let previewHtml = '';
    if (isImg) {
      previewHtml = `<div style="flex:1;display:flex;align-items:center;justify-content:center;background:#09090b;border-radius:8px;overflow:auto;padding:12px"><img src="${inlineUrl}" style="max-width:100%;max-height:66vh;object-fit:contain;border-radius:4px"></div>`;
    } else if (isPdf) {
      previewHtml = `<iframe src="${inlineUrl}" style="flex:1;width:100%;min-height:64vh;border:1px solid var(--win-border);border-radius:8px;background:#fff"></iframe>`;
    } else if (isAudio) {
      previewHtml = `<div style="padding:32px;text-align:center"><audio controls src="${inlineUrl}" style="width:100%;max-width:520px"></audio></div>`;
    } else if (isVideo) {
      previewHtml = `<div style="display:flex;justify-content:center;background:#09090b;border-radius:8px;padding:8px"><video controls src="${inlineUrl}" style="max-width:100%;max-height:64vh"></video></div>`;
    } else if (isTxt || isIcs) {
      previewHtml = `<pre class="ml-att-txt-prev" style="flex:1;min-height:280px;max-height:62vh;overflow:auto;margin:0;padding:12px;border-radius:8px;background:var(--win-bg);border:1px solid var(--win-border);font-family:Consolas,monospace;font-size:.8rem;white-space:pre-wrap;user-select:text">${mT('Loading preview...', 'Chargement de l\'aperçu...')}</pre>`;
    } else {
      previewHtml = `<div style="padding:36px;text-align:center;color:var(--win-muted)"><div style="font-size:3rem;margin-bottom:8px">📎</div><div><strong>${escHtml(fname)}</strong></div><div style="font-size:.8rem;margin-top:4px">${escHtml(mime || 'application/octet-stream')} · ${typeof formatBytes === 'function' ? formatBytes(att.size) : (att.size + ' B')}</div></div>`;
    }

    let appOpenBtn = '';
    if (isPdf && typeof window.openPdfEditorWindow === 'function') {
      appOpenBtn = `<button type="button" class="btn-win ml-att-open-app" data-app="pdf">📄 ${mT('Open in PDF Studio', 'Ouvrir dans Éditeur PDF')}</button>`;
    } else if (isImg && typeof window.openViewerWindow === 'function') {
      appOpenBtn = `<button type="button" class="btn-win ml-att-open-app" data-app="img">🖼️ ${mT('Save & Open in Viewer', 'Enregistrer & Ouvrir')}</button>`;
    } else if (isOffice && typeof window.openOfficeWindow === 'function') {
      appOpenBtn = `<button type="button" class="btn-win ml-att-open-app" data-app="office">📊 ${mT('Open in Office', 'Ouvrir dans Office')}</button>`;
    } else if (isIcs && typeof onImportIcs === 'function') {
      appOpenBtn = `<button type="button" class="btn-win ml-att-imp-ics">📅 ${mT('Import into Calendar', 'Importer dans le Calendrier')}</button>`;
    }

    const modal = document.createElement('div');
    modal.id = 'ml-att-preview-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:920px;width:94vw;max-height:88vh;display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <h3 style="margin:0;font-size:.96rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📎 ${escHtml(fname)}</h3>
          <div class="win-cmd-group">
            ${appOpenBtn}
            <a class="btn-win sec" href="${baseUrl}">⬇️ ${mT('Download', 'Télécharger')}</a>
            <button type="button" class="btn-win sec" id="ml-ap-close">✖</button>
          </div>
        </div>
        ${previewHtml}
      </div>`;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#ml-ap-close').onclick = () => modal.remove();
    document.body.appendChild(modal);

    if (isTxt || isIcs) {
      fetch(inlineUrl).then(r => r.text()).then(t => {
        const pre = modal.querySelector('.ml-att-txt-prev');
        if (pre) pre.textContent = t.slice(0, 120000);
        const impBtn = modal.querySelector('.ml-att-imp-ics');
        if (impBtn) {
          impBtn.onclick = () => { modal.remove(); onImportIcs(t); };
        }
      }).catch(() => {
        const pre = modal.querySelector('.ml-att-txt-prev');
        if (pre) pre.textContent = mT('Unable to load preview.', 'Impossible de charger l\'aperçu.');
      });
    }

    const appBtn = modal.querySelector('.ml-att-open-app');
    if (appBtn) {
      appBtn.onclick = async () => {
        appBtn.disabled = true;
        const res = await mailApi('attachment_save_share', {
          account_id: accountId, folder, uid, part_id: att.part_id, share: 'home', rel_dir: 'Downloads'
        });
        if (!res.ok) {
          appBtn.disabled = false;
          if (typeof showToast === 'function') showToast(res.error || 'Error', 'err');
          return;
        }
        modal.remove();
        if (typeof showToast === 'function') showToast(mT(`Saved to home/${res.rel}`, `Enregistré dans home/${res.rel}`), 'ok');
        const kind = appBtn.dataset.app;
        if (kind === 'pdf' && typeof window.openPdfEditorWindow === 'function') window.openPdfEditorWindow('home', res.rel, res.name);
        else if (kind === 'office' && typeof window.openOfficeWindow === 'function') window.openOfficeWindow('home', res.rel, res.name);
        else if (typeof window.openViewerWindow === 'function') window.openViewerWindow('home', res.rel, res.name);
      };
    }
  }

  window.IsrMailExtras = {
    playMailChime,
    updateDesktopMailBadge,
    initMailDesktopWatcher,
    showMailContextMenu,
    closeMailContextMenu,
    detectForgottenAttachment,
    getSignatureHtmlForIdentity,
    scheduleUndoSend,
    extractEventHeuristic,
    openAttachmentPreviewModal
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initMailDesktopWatcher);
  } else {
    initMailDesktopWatcher();
  }
})();
