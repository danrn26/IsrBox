/* IsrBox Local AI Studio (Ollama CPU-ready Streaming Chat + File Analysis + Notepad/Mail Quick Assist) */
(function () {
  function tr(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof currentLang !== 'undefined' ? currentLang : (localStorage.getItem('win_ui_lang') || 'fr'));
    if (l === 'en') return en;
    if (l === 'es') return es || en;
    return fr;
  }

  /* ── Safe Markdown-lite Renderer (Zero XSS) ─────────────────────────────── */
  function renderAiMarkdown(raw) {
    const src = String(raw || '');
    const codeBlocks = [];
    let safe = src.replace(/```([a-zA-Z0-9_+-]*)\n?([\s\S]*?)```/g, (_, lang, code) => {
      const idx = codeBlocks.length;
      const cleanCode = code.replace(/\n$/, '');
      const langLbl = lang ? `<span class="ai-code-lang">${escHtml(lang)}</span>` : '<span>code</span>';
      codeBlocks.push(
        `<div class="ai-code-wrap"><div class="ai-code-hdr">${langLbl}<button type="button" class="ai-code-copy" data-code-idx="${idx}">📋 ${escHtml(tr('Copy', 'Copier', 'Copiar'))}</button></div><pre><code>${escHtml(cleanCode)}</code></pre></div>`
      );
      return `@@AICODE_${idx}@@`;
    });

    safe = escHtml(safe);
    // Inline code
    safe = safe.replace(/`([^`\n]+)`/g, '<code class="ai-inline-code">$1</code>');
    // Bold & italic
    safe = safe.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
    safe = safe.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,!?:;]|$)/g, '$1<em>$2</em>');
    // Headings
    safe = safe.replace(/^###\s+(.+)$/gm, '<h4>$1</h4>');
    safe = safe.replace(/^##\s+(.+)$/gm, '<h3>$1</h3>');
    safe = safe.replace(/^#\s+(.+)$/gm, '<h3>$1</h3>');
    // Bullet lists
    safe = safe.replace(/^(?:[-•*])\s+(.+)$/gm, '<li>$1</li>');
    safe = safe.replace(/(<li>[\s\S]*?<\/li>)(?=\n|$)/g, '<ul>$1</ul>');
    safe = safe.replace(/<\/ul>\n<ul>/g, '');
    // Line breaks
    safe = safe.replace(/\n/g, '<br>');
    // Restore code blocks
    safe = safe.replace(/@@AICODE_(\d+)@@/g, (_, i) => codeBlocks[Number(i)] || '');
    return safe;
  }

  function wireCodeCopyButtons(container) {
    if (!container) return;
    container.querySelectorAll('.ai-code-copy').forEach(btn => {
      if (btn.dataset.wired) return;
      btn.dataset.wired = '1';
      btn.onclick = () => {
        const pre = btn.closest('.ai-code-wrap')?.querySelector('pre code');
        if (!pre) return;
        navigator.clipboard?.writeText(pre.textContent || '').then(() => {
          btn.textContent = '✓ ' + tr('Copied', 'Copié', 'Copiado');
          setTimeout(() => { btn.textContent = '📋 ' + tr('Copy', 'Copier', 'Copiar'); }, 1500);
        }).catch(() => {});
      };
    });
  }

  /* ── Shared SSE Stream Reader ───────────────────────────────────────────── */
  async function readAiSseStream(formData, { signal, onStatus, onToken, onDone, onError }) {
    const resp = await fetch('/api/ai.php', { method: 'POST', body: formData, signal });
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (!resp.ok || ct.includes('application/json')) {
      const j = await resp.json().catch(() => ({}));
      const msg = (j && j.error) ? j.error : `HTTP ${resp.status}`;
      if (onError) onError(msg);
      return;
    }
    const reader = resp.body.getReader();
    const dec = new TextDecoder('utf-8');
    let buf = '';
    let gotDone = false;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split('\n\n');
      buf = parts.pop() || '';
      for (const chunk of parts) {
        const line = chunk.split('\n').find(l => l.startsWith('data:'));
        if (!line) continue;
        let evt = null;
        try { evt = JSON.parse(line.slice(5).trim()); } catch (e) { continue; }
        if (!evt) continue;
        if (evt.error) {
          gotDone = true;
          if (onError) onError(evt.error);
          return;
        }
        if (evt.status && onStatus) onStatus(evt.status, evt);
        if (evt.token && onToken) onToken(evt.token);
        if (evt.done) {
          gotDone = true;
          if (onDone) onDone(evt);
          return;
        }
      }
    }
    if (!gotDone) {
      if (onError) onError(tr('Connection to local AI closed unexpectedly.', 'La connexion avec l\'IA locale s\'est interrompue.', 'La conexión con la IA local se cerró inesperadamente.'));
    }
  }

  async function postAiApi(payload) {
    const fd = new FormData();
    fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
    for (const [k, v] of Object.entries(payload)) {
      fd.append(k, String(v ?? ''));
    }
    const r = await fetch('/api/ai.php', { method: 'POST', body: fd });
    return r.json();
  }

  async function saveAiReplyToFiles(text) {
    const content = String(text || '').trim();
    if (!content) return;
    if (window.EditorShared && typeof window.EditorShared.openServerFileModal === 'function') {
      window.EditorShared.openServerFileModal({
        mode: 'save',
        title: '💾 ' + tr('Save AI reply to IsrBox', 'Enregistrer la réponse IA dans IsrBox', 'Guardar respuesta IA'),
        initialShare: 'home',
        defaultFilename: 'reponse-ia-' + new Date().toISOString().slice(0, 10) + '.md',
        onConfirm: async (share, rel) => {
          const fd = new FormData();
          fd.append('action', 'ajax_write_file');
          fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
          fd.append('share', share);
          fd.append('item_rel', rel);
          fd.append('content', content);
          try {
            const resp = await fetch('/api/desktop.php', { method: 'POST', body: fd });
            const res = await resp.json();
            if (res && res.ok) {
              if (typeof showToast === 'function') showToast('💾 ' + tr('Saved to your files!', 'Enregistré dans vos fichiers !', '¡Guardado en tus archivos!'), 'ok');
            } else if (typeof showToast === 'function') {
              showToast((res && res.error) || tr('Save failed.', 'Échec de la sauvegarde.'), 'err');
            }
          } catch (e) {
            if (typeof showToast === 'function') showToast(String(e.message || e), 'err');
          }
        }
      });
    }
  }

  /* ═══════════════════════════════════════════════════════════════════════════
     MAIN ISRBOX AI CHAT WINDOW
     ═══════════════════════════════════════════════════════════════════════════ */
  window.openAiWindow = function (opts = {}) {
    if (typeof window.isAppAllowedForUser === 'function' && !window.isAppAllowedForUser('ai')) {
      if (typeof showToast === 'function') {
        showToast(tr('IsrBox AI is disabled by your administrator.', 'IsrBox AI est désactivé par votre administrateur.', 'IsrBox AI está desactivado por tu administrador.'), 'err');
      }
      return null;
    }

    const meta = createOSWindow({
      title: 'IsrBox AI',
      icon: '✨',
      width: 1080,
      height: 690,
      type: 'ai',
      singletonKey: 'isrbox-ai'
    });

    if (meta._aiApi) {
      meta._aiApi.handleOpenOpts(opts);
      return meta;
    }

    const body = meta.bodyEl;
    if (!body) return meta;
    body.style.padding = '0';
    body.style.overflow = 'hidden';

    const st = {
      status: null,
      conversations: [],
      convId: '',
      messages: [],
      model: '',
      modeTag: 'general',
      attachment: null, // { share, rel, name }
      streaming: false,
      abortCtrl: null,
    };

    const MODES = [
      { id: 'general',   ico: '💬', lbl: () => tr('Assistant', 'Assistant', 'Asistente') },
      { id: 'summarize', ico: '📝', lbl: () => tr('Summarize', 'Résumer', 'Resumir') },
      { id: 'write',     ico: '✍️', lbl: () => tr('Write', 'Rédiger', 'Redactar') },
      { id: 'translate', ico: '🌍', lbl: () => tr('Translate', 'Traduire', 'Traducir') },
      { id: 'code',      ico: '💻', lbl: () => tr('Code', 'Code', 'Código') },
    ];

    body.innerHTML = `
      <div class="isr-ai-shell">
        <aside class="isr-ai-side">
          <div class="isr-ai-side-top">
            <button type="button" class="btn-win isr-ai-new-btn">➕ ${escHtml(tr('New chat', 'Nouvelle conversation', 'Nueva conversación'))}</button>
            <div class="isr-ai-status-box" id="${meta.id}-status">⏳ ${escHtml(tr('Checking local AI…', 'Connexion à l\'IA locale…', 'Conectando con la IA local…'))}</div>
            <label class="isr-ai-model-lbl">
              <span>${escHtml(tr('Model', 'Modèle actif', 'Modelo activo'))}</span>
              <select class="isr-ai-model-sel" id="${meta.id}-model"></select>
            </label>
          </div>
          <div class="isr-ai-conv-title">${escHtml(tr('Recent chats', 'Historique', 'Historial'))}</div>
          <div class="isr-ai-conv-list" id="${meta.id}-convs"></div>
          <div class="isr-ai-side-foot">
            <span>🔒 ${escHtml(tr('100% local & private', '100 % local & privé', '100 % local y privado'))}</span>
            ${(typeof IS_ADMIN !== 'undefined' && IS_ADMIN)
              ? `<button type="button" class="btn-win sec sm isr-ai-adm-btn">🛡️ Admin</button>` : ''}
          </div>
        </aside>

        <main class="isr-ai-main">
          <div class="isr-ai-topbar">
            <div class="isr-ai-modes" id="${meta.id}-modes"></div>
            <div class="isr-ai-live-state" id="${meta.id}-live"></div>
          </div>

          <div class="isr-ai-thread" id="${meta.id}-thread"></div>

          <div class="isr-ai-composer">
            <div class="isr-ai-att-row" id="${meta.id}-att" style="display:none"></div>
            <div class="isr-ai-input-row">
              <button type="button" class="btn-win sec isr-ai-attach-btn" title="${escHtml(tr('Attach a file from IsrBox (PDF, DOCX, TXT, EPUB, XLSX…)', 'Joindre un fichier IsrBox (PDF, DOCX, TXT, EPUB, XLSX…)', 'Adjuntar archivo IsrBox'))}">📎</button>
              <textarea class="isr-ai-input" rows="2" placeholder="${escHtml(tr('Ask IsrBox AI anything… (Enter to send, Shift+Enter for new line)', 'Posez une question à IsrBox AI… (Entrée pour envoyer, Maj+Entrée pour nouvelle ligne)', 'Pregunta a IsrBox AI… (Enter para enviar)'))}"></textarea>
              <button type="button" class="btn-win isr-ai-send-btn">🚀 ${escHtml(tr('Send', 'Envoyer', 'Enviar'))}</button>
            </div>
          </div>
        </main>
      </div>
    `;

    const statusEl = body.querySelector(`#${meta.id}-status`);
    const modelSel = body.querySelector(`#${meta.id}-model`);
    const convsEl = body.querySelector(`#${meta.id}-convs`);
    const modesEl = body.querySelector(`#${meta.id}-modes`);
    const liveEl = body.querySelector(`#${meta.id}-live`);
    const threadEl = body.querySelector(`#${meta.id}-thread`);
    const attRowEl = body.querySelector(`#${meta.id}-att`);
    const inputEl = body.querySelector('.isr-ai-input');
    const sendBtn = body.querySelector('.isr-ai-send-btn');
    const attachBtn = body.querySelector('.isr-ai-attach-btn');
    const newBtn = body.querySelector('.isr-ai-new-btn');
    const admBtn = body.querySelector('.isr-ai-adm-btn');

    if (admBtn) admBtn.onclick = () => { if (typeof openAdminWindow === 'function') openAdminWindow('ai'); };

    function renderModes() {
      modesEl.innerHTML = MODES.map(m => `
        <button type="button" class="isr-ai-mode-pill ${st.modeTag === m.id ? 'active' : ''}" data-mode="${m.id}">
          <span>${m.ico}</span><span>${escHtml(m.lbl())}</span>
        </button>
      `).join('');
      modesEl.querySelectorAll('.isr-ai-mode-pill').forEach(b => {
        b.onclick = () => { st.modeTag = b.dataset.mode; renderModes(); };
      });
    }

    function renderAttachment() {
      if (!st.attachment) {
        attRowEl.style.display = 'none';
        attRowEl.innerHTML = '';
        return;
      }
      attRowEl.style.display = 'flex';
      attRowEl.innerHTML = `
        <span class="isr-ai-att-chip">
          📎 <strong>${escHtml(st.attachment.name)}</strong>
          <small>(${escHtml(st.attachment.share)})</small>
          <button type="button" class="isr-ai-att-rm" title="${escHtml(tr('Remove', 'Retirer', 'Quitar'))}">✕</button>
        </span>
      `;
      attRowEl.querySelector('.isr-ai-att-rm').onclick = () => {
        st.attachment = null;
        renderAttachment();
      };
    }

    function renderConvs() {
      if (!st.conversations.length) {
        convsEl.innerHTML = `<div class="isr-ai-conv-empty">${escHtml(tr('No saved chats yet.', 'Aucune conversation enregistrée.', 'Sin conversaciones aún.'))}</div>`;
        return;
      }
      convsEl.innerHTML = st.conversations.map(c => `
        <div class="isr-ai-conv-item ${c.id === st.convId ? 'active' : ''}" data-cid="${escHtml(c.id)}">
          <div class="isr-ai-conv-txt">
            <span class="isr-ai-conv-name">${escHtml(c.title)}</span>
            <small>${escHtml(c.model || '')}</small>
          </div>
          <button type="button" class="isr-ai-conv-del" data-del="${escHtml(c.id)}" title="${escHtml(tr('Delete', 'Supprimer', 'Eliminar'))}">🗑️</button>
        </div>
      `).join('');
      convsEl.querySelectorAll('.isr-ai-conv-item').forEach(el => {
        el.onclick = (e) => {
          if (e.target.closest('.isr-ai-conv-del')) return;
          loadConversation(el.dataset.cid);
        };
      });
      convsEl.querySelectorAll('.isr-ai-conv-del').forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          const cid = btn.dataset.del;
          const res = await postAiApi({ action: 'ai_conv_del', conv_id: cid });
          if (res && res.ok) {
            st.conversations = res.conversations || [];
            if (st.convId === cid) {
              st.convId = '';
              st.messages = [];
              renderThread();
            }
            renderConvs();
          }
        };
      });
    }

    function renderStatusBox() {
      const s = st.status;
      if (!s) return;
      if (s.ready) {
        const hw = s.hardware || {};
        const hwTag = hw.has_gpu ? `GPU` : `CPU ${hw.cpu_cores || '?'}c`;
        statusEl.className = 'isr-ai-status-box is-ok';
        statusEl.innerHTML = `🟢 <strong>${escHtml(tr('Local AI ready', 'IA Locale prête', 'IA Local lista'))}</strong> · <small>${escHtml(hwTag)}</small>`;
      } else if (s.pull && s.pull.running) {
        statusEl.className = 'isr-ai-status-box is-warn';
        statusEl.innerHTML = `⬇️ ${escHtml(tr('Downloading', 'Téléchargement', 'Descargando'))} <strong>${escHtml(s.pull.model || '')}</strong> (${Number(s.pull.pct || 0)}%)`;
      } else if (!s.installed && !s.reachable) {
        statusEl.className = 'isr-ai-status-box is-err';
        statusEl.innerHTML = `⚠️ ${escHtml(tr('Ollama not installed yet.', 'Ollama non encore installé.', 'Ollama aún no instalado.'))}`;
      } else if (!s.reachable) {
        statusEl.className = 'isr-ai-status-box is-err';
        statusEl.innerHTML = `🔴 ${escHtml(tr('Ollama service stopped.', 'Service Ollama arrêté.', 'Servicio Ollama detenido.'))}`;
      } else if (!s.models || !s.models.length) {
        statusEl.className = 'isr-ai-status-box is-warn';
        statusEl.innerHTML = `📦 ${escHtml(tr('No model downloaded yet.', 'Aucun modèle téléchargé.', 'Ningún modelo descargado.'))}`;
      } else {
        statusEl.className = 'isr-ai-status-box is-warn';
        statusEl.innerHTML = `⏸️ ${escHtml(tr('Disabled by admin.', 'Désactivé par l\'admin.', 'Desactivado por admin.'))}`;
      }

      const mods = Array.isArray(s.models) ? s.models : [];
      if (!mods.length) {
        modelSel.innerHTML = `<option value="">${escHtml(tr('No model available', 'Aucun modèle disponible', 'Sin modelo'))}</option>`;
      } else {
        if (!st.model || !mods.includes(st.model)) st.model = s.active_model || mods[0];
        modelSel.innerHTML = mods.map(m => `<option value="${escHtml(m)}" ${m === st.model ? 'selected' : ''}>${escHtml(m)}</option>`).join('');
      }
    }

    function renderThread() {
      const s = st.status;
      if (s && !s.ready && !st.messages.length) {
        const pullPct = (s.pull && s.pull.running) ? ` (${Number(s.pull.pct || 0)}%)` : '';
        threadEl.innerHTML = `
          <div class="isr-ai-welcome">
            <div class="isr-ai-welcome-ico">${window.IsrIcons ? window.IsrIcons.app('ai', 'lg') : '✨'}</div>
            <h3>${escHtml(tr('Local AI is not ready yet', 'L\'IA Locale n\'est pas encore prête', 'La IA Local aún no está lista'))}${pullPct}</h3>
            <p>${escHtml(
              (s.pull && s.pull.running)
                ? tr('A model is currently downloading in the background. Please wait a moment and click Refresh.', 'Un modèle est en cours de téléchargement en arrière-plan. Patientez quelques instants puis actualisez.', 'Se está descargando un modelo en segundo plano.')
                : tr('Ask your server administrator to install Ollama and download a lightweight CPU model in Administration → Local AI.', 'Demandez à votre administrateur d\'installer Ollama et un modèle léger CPU dans Administration → IA Locale.', 'Pide al administrador que instale Ollama y un modelo CPU en Administración → IA Local.')
            )}</p>
            <div class="isr-ai-welcome-acts">
              ${(typeof IS_ADMIN !== 'undefined' && IS_ADMIN)
                ? `<button type="button" class="btn-win isr-ai-go-adm">🛡️ ${escHtml(tr('Configure in Administration → Local AI', 'Configurer dans Administration → IA Locale', 'Configurar en Administración → IA Local'))}</button>`
                : ''}
              <button type="button" class="btn-win sec isr-ai-reload-st">🔄 ${escHtml(tr('Refresh status', 'Actualiser le statut', 'Actualizar estado'))}</button>
            </div>
          </div>
        `;
        const ga = threadEl.querySelector('.isr-ai-go-adm');
        if (ga) ga.onclick = () => { if (typeof openAdminWindow === 'function') openAdminWindow('ai'); };
        const rl = threadEl.querySelector('.isr-ai-reload-st');
        if (rl) rl.onclick = () => loadStatus();
        return;
      }

      if (!st.messages.length) {
        const cards = [
          { ico: '📄', title: tr('Summarize a document', 'Résumer un fichier IsrBox', 'Resumir un archivo'), desc: tr('Attach a PDF, DOCX, EPUB or TXT and get key bullet points.', 'Joignez un PDF, DOCX, EPUB ou TXT pour obtenir une synthèse claire.'), action: 'pick_file' },
          { ico: '✉️', title: tr('Draft a professional email', 'Rédiger un email professionnel', 'Redactar un correo'), desc: tr('Write a polite reply or announcement in seconds.', 'Rédigez une réponse claire et soignée en quelques secondes.'), prompt: tr('Help me write a clear, polite professional email about: ', 'Aide-moi à rédiger un email professionnel clair et courtois au sujet de : '), mode: 'write' },
          { ico: '🌍', title: tr('Translate cleanly', 'Traduire fidèlement', 'Traducir con precisión'), desc: tr('French, English, Spanish or any language — 100% private.', 'Français, anglais, espagnol… sans rien envoyer sur Internet.'), prompt: tr('Translate the following text into English:\n', 'Traduis le texte suivant en anglais :\n'), mode: 'translate' },
          { ico: '💻', title: tr('Code & Linux help', 'Aide Code & Scripts', 'Ayuda Código y Scripts'), desc: tr('Explain a script, fix a bug or write a Bash/Python helper.', 'Expliquer un script, corriger une erreur ou écrire une commande.'), prompt: tr('Write a clean script that ', 'Écris un script propre et commenté qui '), mode: 'code' },
        ];
        threadEl.innerHTML = `
          <div class="isr-ai-welcome">
            <div class="isr-ai-welcome-ico">${window.IsrIcons ? window.IsrIcons.app('ai', 'lg') : '✨'}</div>
            <h3>${escHtml(tr('How can IsrBox AI help you today?', 'Comment IsrBox AI peut-il vous aider ?', '¿Cómo puede ayudarte IsrBox AI hoy?'))}</h3>
            <p>${escHtml(tr('Your conversations and attached files stay 100% private on your IsrBox server.', 'Vos conversations et vos fichiers joints restent 100 % privés sur votre serveur IsrBox.', 'Tus conversaciones y archivos permanecen 100 % privados en tu servidor IsrBox.'))}</p>
            <div class="isr-ai-starter-grid">
              ${cards.map((c, i) => `
                <button type="button" class="isr-ai-starter-card" data-sc="${i}">
                  <span class="sc-ico">${c.ico}</span>
                  <strong>${escHtml(c.title)}</strong>
                  <small>${escHtml(c.desc)}</small>
                </button>
              `).join('')}
            </div>
          </div>
        `;
        threadEl.querySelectorAll('.isr-ai-starter-card').forEach(btn => {
          btn.onclick = () => {
            const c = cards[Number(btn.dataset.sc)];
            if (c.action === 'pick_file') {
              attachBtn.click();
              return;
            }
            if (c.mode) { st.modeTag = c.mode; renderModes(); }
            inputEl.value = c.prompt || '';
            inputEl.focus();
          };
        });
        return;
      }

      threadEl.innerHTML = st.messages.map((m, idx) => {
        const isUser = m.role === 'user';
        const attBadge = m.attachment ? `<div class="ai-msg-att">📎 ${escHtml(m.attachment)}</div>` : '';
        const bodyHtml = isUser ? `<div class="ai-msg-plain">${escHtml(m.content || '')}</div>` : `<div class="ai-msg-md">${renderAiMarkdown(m.content || '')}</div>`;
        const tools = !isUser && m.content ? `
          <div class="ai-msg-tools">
            <button type="button" class="ai-mini-btn act-copy" data-idx="${idx}">📋 ${escHtml(tr('Copy', 'Copier', 'Copiar'))}</button>
            <button type="button" class="ai-mini-btn act-save" data-idx="${idx}">💾 ${escHtml(tr('Save to files', 'Enregistrer', 'Guardar'))}</button>
            <button type="button" class="ai-mini-btn act-np" data-idx="${idx}">📝 ${escHtml(tr('Open in Notepad', 'Bloc-notes', 'Bloc de notas'))}</button>
          </div>` : '';
        return `
          <div class="isr-ai-msg ${isUser ? 'is-user' : 'is-assistant'}" data-midx="${idx}">
            <div class="ai-msg-av">${isUser ? '👤' : '✨'}</div>
            <div class="ai-msg-bubble">
              ${attBadge}
              ${bodyHtml}
              ${tools}
            </div>
          </div>
        `;
      }).join('');

      wireCodeCopyButtons(threadEl);
      threadEl.querySelectorAll('.act-copy').forEach(b => {
        b.onclick = () => {
          const txt = st.messages[Number(b.dataset.idx)]?.content || '';
          navigator.clipboard?.writeText(txt).then(() => {
            if (typeof showToast === 'function') showToast('📋 ' + tr('Copied!', 'Copié !', '¡Copiado!'), 'ok');
          }).catch(() => {});
        };
      });
      threadEl.querySelectorAll('.act-save').forEach(b => {
        b.onclick = () => saveAiReplyToFiles(st.messages[Number(b.dataset.idx)]?.content || '');
      });
      threadEl.querySelectorAll('.act-np').forEach(b => {
        b.onclick = () => {
          const txt = st.messages[Number(b.dataset.idx)]?.content || '';
          if (typeof openNotepadWindow === 'function') {
            const npWin = openNotepadWindow();
            setTimeout(() => {
              const ta = npWin?.bodyEl?.querySelector('textarea');
              if (ta) { ta.value = txt; ta.dispatchEvent(new Event('input', { bubbles: true })); }
            }, 120);
          }
        };
      });
      threadEl.scrollTop = threadEl.scrollHeight;
    }

    function setStreamingUi(isOn, stateText = '') {
      st.streaming = isOn;
      liveEl.textContent = stateText;
      sendBtn.className = isOn ? 'btn-win danger isr-ai-send-btn' : 'btn-win isr-ai-send-btn';
      sendBtn.textContent = isOn
        ? ('⏹️ ' + tr('Stop', 'Arrêter', 'Detener'))
        : ('🚀 ' + tr('Send', 'Envoyer', 'Enviar'));
    }

    async function sendPrompt() {
      if (st.streaming) {
        if (st.abortCtrl) st.abortCtrl.abort();
        setStreamingUi(false, '');
        return;
      }
      const prompt = inputEl.value.trim();
      if (!prompt && !st.attachment) return;
      if (st.status && !st.status.ready) {
        if (typeof showToast === 'function') showToast(tr('Local AI is not ready yet.', 'L\'IA Locale n\'est pas encore prête.', 'La IA Local no está lista.'), 'err');
        return;
      }

      const att = st.attachment ? { ...st.attachment } : null;
      const displayPrompt = prompt || tr(`Analyze and summarize: ${att.name}`, `Analyse et résume clairement le fichier joint : ${att.name}`, `Analiza y resume el archivo: ${att.name}`);

      st.messages.push({ role: 'user', content: displayPrompt, attachment: att ? att.name : '' });
      const assistantIdx = st.messages.length;
      st.messages.push({ role: 'assistant', content: '' });

      inputEl.value = '';
      st.attachment = null;
      renderAttachment();
      renderThread();

      const bubbleEl = threadEl.querySelector(`.isr-ai-msg[data-midx="${assistantIdx}"] .ai-msg-md`);
      if (bubbleEl) bubbleEl.innerHTML = `<span class="ai-typing-dots"><span></span><span></span><span></span></span>`;

      const fd = new FormData();
      fd.append('action', 'ai_chat_stream');
      fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
      fd.append('prompt', displayPrompt);
      fd.append('conv_id', st.convId || '');
      fd.append('model', modelSel.value || st.model || '');
      fd.append('mode_tag', st.modeTag || 'general');
      if (att) {
        fd.append('share', att.share);
        fd.append('rel', att.rel);
      }

      st.abortCtrl = new AbortController();
      setStreamingUi(true, '✨ ' + tr('Thinking locally…', 'Réflexion locale…', 'Pensando en local…'));

      let acc = '';
      let renderScheduled = false;
      const flushBubble = () => {
        renderScheduled = false;
        st.messages[assistantIdx].content = acc;
        if (bubbleEl) {
          bubbleEl.innerHTML = renderAiMarkdown(acc);
          threadEl.scrollTop = threadEl.scrollHeight;
        }
      };

      try {
        await readAiSseStream(fd, {
          signal: st.abortCtrl.signal,
          onStatus: (sName, evt) => {
            if (sName === 'queued') {
              setStreamingUi(true, '⏳ ' + tr('Waiting for CPU slot…', 'File d\'attente CPU…', 'Esperando turno CPU…'));
            } else if (sName === 'generating') {
              setStreamingUi(true, `⚡ ${evt.model || st.model || 'Ollama'}…`);
            }
          },
          onToken: (tok) => {
            acc += tok;
            if (!renderScheduled) {
              renderScheduled = true;
              requestAnimationFrame(flushBubble);
            }
          },
          onDone: (evt) => {
            st.messages[assistantIdx].content = acc;
            if (evt.conv_id) st.convId = evt.conv_id;
            if (Array.isArray(evt.conversations)) st.conversations = evt.conversations;
            setStreamingUi(false, '');
            renderConvs();
            renderThread();
          },
          onError: (errMsg) => {
            st.messages[assistantIdx].content = acc || (`⚠️ ${errMsg}`);
            setStreamingUi(false, '');
            renderThread();
            if (typeof showToast === 'function') showToast(errMsg, 'err');
          }
        });
      } catch (e) {
        if (e && e.name === 'AbortError') {
          st.messages[assistantIdx].content = acc + (acc ? '\n\n_[Arrêté]_' : '_[Arrêté]_');
        } else {
          st.messages[assistantIdx].content = acc || (`⚠️ ${e.message || e}`);
        }
        setStreamingUi(false, '');
        renderThread();
      }
    }

    async function loadConversation(cid) {
      if (st.streaming) return;
      const res = await postAiApi({ action: 'ai_conv_get', conv_id: cid });
      if (res && res.ok && res.conversation) {
        st.convId = res.conversation.id;
        st.messages = Array.isArray(res.conversation.messages) ? res.conversation.messages : [];
        renderConvs();
        renderThread();
      }
    }

    async function loadStatus() {
      try {
        const res = await postAiApi({ action: 'ai_status' });
        if (res && res.ok) {
          st.status = res;
          if (Array.isArray(res.conversations)) st.conversations = res.conversations;
          renderStatusBox();
          renderConvs();
          renderThread();
        }
      } catch (e) {
        statusEl.className = 'isr-ai-status-box is-err';
        statusEl.textContent = '⚠️ ' + String(e.message || e);
      }
    }

    function handleOpenOpts(o = {}) {
      if (o && o.share && o.rel) {
        st.attachment = { share: o.share, rel: o.rel, name: o.name || o.rel.split('/').pop() };
        renderAttachment();
      }
      if (o && o.mode) {
        st.modeTag = o.mode;
        renderModes();
      }
      if (o && o.prompt) {
        inputEl.value = o.prompt;
      }
      if (o && o.autoSend && st.status && st.status.ready) {
        sendPrompt();
      }
    }

    newBtn.onclick = () => {
      if (st.streaming) return;
      st.convId = '';
      st.messages = [];
      st.attachment = null;
      renderAttachment();
      renderConvs();
      renderThread();
      inputEl.focus();
    };

    modelSel.onchange = () => { st.model = modelSel.value; };
    sendBtn.onclick = sendPrompt;
    inputEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        sendPrompt();
      }
    });

    attachBtn.onclick = () => {
      if (!window.EditorShared || typeof window.EditorShared.openServerFileModal !== 'function') return;
      window.EditorShared.openServerFileModal({
        mode: 'open',
        title: '📎 ' + tr('Attach a file to analyze with IsrBox AI', 'Joindre un fichier à analyser avec IsrBox AI', 'Adjuntar archivo para IsrBox AI'),
        initialShare: 'home',
        onConfirm: (sh, rel, name) => {
          st.attachment = { share: sh, rel, name: name || rel.split('/').pop() };
          renderAttachment();
          inputEl.focus();
        }
      });
    };

    meta.cleanups.push(() => {
      if (st.abortCtrl) st.abortCtrl.abort();
    });

    meta._aiApi = { handleOpenOpts, loadStatus };

    renderModes();
    renderAttachment();
    loadStatus().then(() => {
      if (opts && (opts.share || opts.prompt || opts.mode)) {
        handleOpenOpts(opts);
      }
    });
    return meta;
  };

  /* ═══════════════════════════════════════════════════════════════════════════
     REUSABLE QUICK-ASSIST MODAL (USED BY NOTEPAD PRO & MAIL)
     ═══════════════════════════════════════════════════════════════════════════ */
  window.openAiAssistModal = function ({
    title = '✨ IsrBox AI',
    sourceText = '',
    tasks = null,
    defaultTask = 'improve',
    applyLabel = null,
    onApply = null,
  } = {}) {
    if (typeof window.isAppAllowedForUser === 'function' && !window.isAppAllowedForUser('ai')) {
      if (typeof showToast === 'function') {
        showToast(tr('IsrBox AI is disabled by your administrator.', 'IsrBox AI est désactivé par votre administrateur.', 'IsrBox AI está desactivado.'), 'err');
      }
      return;
    }

    const defaultTasks = [
      { id: 'fix',          ico: '✅', lbl: tr('Fix spelling', 'Corriger', 'Corregir') },
      { id: 'improve',      ico: '✨', lbl: tr('Improve style', 'Améliorer', 'Mejorar') },
      { id: 'summarize',    ico: '📝', lbl: tr('Summarize', 'Résumer', 'Resumir') },
      { id: 'translate_fr', ico: '🇫🇷', lbl: '→ FR' },
      { id: 'translate_en', ico: '🇬🇧', lbl: '→ EN' },
      { id: 'translate_es', ico: '🇪🇸', lbl: '→ ES' },
      { id: 'explain_code', ico: '💻', lbl: tr('Explain code', 'Expliquer code', 'Explicar código') },
    ];
    const taskList = Array.isArray(tasks) && tasks.length ? tasks : defaultTasks;

    const meta = createOSWindow({
      title,
      icon: '✨',
      width: 720,
      height: 540,
      type: 'ai',
    });
    const body = meta.bodyEl;
    if (!body) return;
    body.style.padding = '0';
    body.style.overflow = 'hidden';

    let activeTask = defaultTask || taskList[0].id;
    let abortCtrl = null;
    let lastOutput = '';

    body.innerHTML = `
      <div class="isr-ai-assist-shell">
        <div class="isr-ai-assist-tasks">
          ${taskList.map(tk => `
            <button type="button" class="isr-ai-mode-pill ${tk.id === activeTask ? 'active' : ''}" data-tk="${escHtml(tk.id)}">
              <span>${tk.ico}</span><span>${escHtml(tk.lbl)}</span>
            </button>`).join('')}
        </div>
        <div class="isr-ai-assist-custom">
          <input type="text" class="isr-ai-assist-inp" placeholder="${escHtml(tr('Optional extra instruction (e.g. "shorter", "more formal")…', 'Instruction complémentaire optionnelle (ex : « plus court », « ton formel »)…', 'Instrucción adicional opcional…'))}">
          <button type="button" class="btn-win isr-ai-assist-run">✨ ${escHtml(tr('Generate', 'Générer', 'Generar'))}</button>
        </div>
        <div class="isr-ai-assist-status"></div>
        <div class="isr-ai-assist-out" tabindex="0">
          <div class="isr-ai-assist-ph">${escHtml(tr('Click Generate to process your text locally with IsrBox AI.', 'Cliquez sur Générer pour traiter votre texte localement avec IsrBox AI.', 'Pulsa Generar para procesar el texto localmente.'))}</div>
        </div>
        <div class="isr-ai-assist-foot">
          <button type="button" class="btn-win sec isr-ai-assist-copy" disabled>📋 ${escHtml(tr('Copy', 'Copier', 'Copiar'))}</button>
          <button type="button" class="btn-win sec isr-ai-assist-chat" disabled>💬 ${escHtml(tr('Open in AI Chat', 'Continuer dans AI', 'Abrir en AI'))}</button>
          ${onApply ? `<button type="button" class="btn-win isr-ai-assist-apply" disabled>✅ ${escHtml(applyLabel || tr('Apply', 'Appliquer', 'Aplicar'))}</button>` : ''}
        </div>
      </div>
    `;

    const customInp = body.querySelector('.isr-ai-assist-inp');
    const runBtn = body.querySelector('.isr-ai-assist-run');
    const statEl = body.querySelector('.isr-ai-assist-status');
    const outEl = body.querySelector('.isr-ai-assist-out');
    const copyBtn = body.querySelector('.isr-ai-assist-copy');
    const chatBtn = body.querySelector('.isr-ai-assist-chat');
    const applyBtn = body.querySelector('.isr-ai-assist-apply');

    body.querySelectorAll('.isr-ai-assist-tasks .isr-ai-mode-pill').forEach(b => {
      b.onclick = () => {
        activeTask = b.dataset.tk;
        body.querySelectorAll('.isr-ai-assist-tasks .isr-ai-mode-pill').forEach(x => x.classList.toggle('active', x.dataset.tk === activeTask));
      };
    });

    async function runAssist() {
      if (abortCtrl) {
        abortCtrl.abort();
        abortCtrl = null;
        runBtn.className = 'btn-win isr-ai-assist-run';
        runBtn.textContent = '✨ ' + tr('Generate', 'Générer', 'Generar');
        statEl.textContent = '';
        return;
      }

      lastOutput = '';
      copyBtn.disabled = true;
      chatBtn.disabled = true;
      if (applyBtn) applyBtn.disabled = true;
      outEl.innerHTML = `<span class="ai-typing-dots"><span></span><span></span><span></span></span>`;
      statEl.textContent = '✨ ' + tr('Connecting to local AI…', 'Connexion à l\'IA locale…', 'Conectando con IA local…');
      runBtn.className = 'btn-win danger isr-ai-assist-run';
      runBtn.textContent = '⏹️ ' + tr('Stop', 'Arrêter', 'Detener');

      const fd = new FormData();
      fd.append('action', 'ai_quick_assist');
      fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
      fd.append('task', activeTask);
      fd.append('text', String(sourceText || ''));
      fd.append('custom_prompt', customInp.value.trim());

      abortCtrl = new AbortController();
      let rafPending = false;
      const paint = () => {
        rafPending = false;
        outEl.innerHTML = `<div class="ai-msg-md">${renderAiMarkdown(lastOutput)}</div>`;
        outEl.scrollTop = outEl.scrollHeight;
      };

      try {
        await readAiSseStream(fd, {
          signal: abortCtrl.signal,
          onStatus: (s, evt) => {
            if (s === 'queued') statEl.textContent = '⏳ ' + tr('Waiting for CPU slot…', 'File d\'attente CPU…', 'Esperando CPU…');
            else if (s === 'generating') statEl.textContent = `⚡ ${evt.model || 'Ollama'}…`;
          },
          onToken: (tok) => {
            lastOutput += tok;
            if (!rafPending) { rafPending = true; requestAnimationFrame(paint); }
          },
          onDone: () => {
            paint();
            wireCodeCopyButtons(outEl);
            statEl.textContent = '✓ ' + tr('Done (100% local)', 'Terminé (100 % local)', 'Listo (100 % local)');
            const hasOut = lastOutput.trim().length > 0;
            copyBtn.disabled = !hasOut;
            chatBtn.disabled = !hasOut;
            if (applyBtn) applyBtn.disabled = !hasOut;
          },
          onError: (err) => {
            statEl.textContent = '⚠️ ' + err;
            outEl.innerHTML = `<div style="color:#ef4444;padding:8px">${escHtml(err)}</div>`;
          }
        });
      } catch (e) {
        if (e && e.name !== 'AbortError') {
          statEl.textContent = '⚠️ ' + String(e.message || e);
        }
      } finally {
        abortCtrl = null;
        runBtn.className = 'btn-win isr-ai-assist-run';
        runBtn.textContent = '✨ ' + tr('Generate', 'Générer', 'Generar');
      }
    }

    runBtn.onclick = runAssist;
    customInp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runAssist(); } });
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(lastOutput).then(() => {
        if (typeof showToast === 'function') showToast('📋 ' + tr('Copied!', 'Copié !', '¡Copiado!'), 'ok');
      }).catch(() => {});
    };
    chatBtn.onclick = () => {
      window.openAiWindow({ prompt: lastOutput });
    };
    if (applyBtn) {
      applyBtn.onclick = () => {
        if (onApply && lastOutput.trim()) {
          onApply(lastOutput.trim());
          meta.el.querySelector('.act-close')?.click();
        }
      };
    }

    meta.cleanups.push(() => { if (abortCtrl) abortCtrl.abort(); });
    // Auto-run immediately if sourceText is provided!
    if (String(sourceText || '').trim()) {
      runAssist();
    }
  };
})();
