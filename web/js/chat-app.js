/* ============================================================================
   ISRBOX CHAT — Local & Federated Inter-Server Messaging App (Desktop)
   ============================================================================ */
(function () {
  const QUICK_EMOJIS = ['👍', '❤️', '😂', '🔥', '😮', '✅', '🙏', '🎉'];
  const RTL_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

  function cT(en, fr, es) {
    if (typeof window.i18nTri === 'function') return window.i18nTri(en, fr, es);
    const l = (typeof CUR_LANG !== 'undefined' ? CUR_LANG : (typeof currentLang !== 'undefined' ? currentLang : 'fr'));
    return l === 'fr' ? fr : (l === 'es' ? (es || en) : en);
  }

  function cEsc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function cFmtSize(b) {
    const n = Number(b || 0);
    if (n < 1024) return n + ' o';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' Ko';
    return (n / 1048576).toFixed(1) + ' Mo';
  }

  function cFmtTime(tsSec) {
    if (!tsSec) return '';
    const d = new Date(Number(tsSec) * 1000);
    const now = new Date();
    const sameDay = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    if (window.IsrPrefs) {
      if (sameDay && typeof window.IsrPrefs.formatTime === 'function') return window.IsrPrefs.formatTime(d);
      if (typeof window.IsrPrefs.formatDateTime === 'function') return window.IsrPrefs.formatDateTime(d);
    }
    return sameDay ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  }

  function cAvatarColor(str) {
    const colors = ['#2563eb', '#0d9488', '#7c3aed', '#db2777', '#ea580c', '#059669', '#0284c7', '#4f46e5'];
    let h = 0;
    const s = String(str || 'X');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return colors[h % colors.length];
  }

  function cInitials(str) {
    const clean = String(str || '?').replace(/^#/, '').trim();
    const parts = clean.split(/[\s._@-]+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase() || '?';
  }

  function detectDir(txt) {
    const s = String(txt || '');
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (RTL_RE.test(ch)) return 'rtl';
      if (/[A-Za-z]/.test(ch)) return 'ltr';
    }
    return 'ltr';
  }

  async function chatApi(action, params = {}, fileObj = null) {
    const fd = new FormData();
    fd.append('csrf', typeof CSRF_TOKEN !== 'undefined' ? CSRF_TOKEN : '');
    fd.append('action', action);
    Object.entries(params || {}).forEach(([k, v]) => {
      if (v !== undefined && v !== null) fd.append(k, String(v));
    });
    if (fileObj) fd.append('file', fileObj);
    const r = await fetch('/api/chat.php', { method: 'POST', body: fd });
    return await r.json();
  }

  function updateChatDesktopBadge(n) {
    const count = Math.max(0, parseInt(n, 10) || 0);
    const label = count > 99 ? '99+' : String(count);
    document.querySelectorAll('[data-desk-id="app:chat"], .start-app-tile[data-app-id="chat"]').forEach(el => {
      let badge = el.querySelector('.ml-desk-badge');
      if (count > 0) {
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
    if (typeof window.setTaskbarPinBadge === 'function') window.setTaskbarPinBadge('chat', count);
  }

  // Background unread watcher (visibility-aware)
  let _chatWatcherInit = false;
  let _lastChatUnread = null;
  function initChatDesktopWatcher() {
    if (_chatWatcherInit) return;
    _chatWatcherInit = true;
    let _lastAt = 0;
    const poll = async (force = false) => {
      if (typeof CSRF_TOKEN === 'undefined' || !CSRF_TOKEN) return;
      if (!force && document.visibilityState === 'hidden') return;
      _lastAt = Date.now();
      try {
        const res = await chatApi('unread');
        if (!res || !res.ok) return;
        const tot = parseInt(res.total_unread, 10) || 0;
        updateChatDesktopBadge(tot);
        if (_lastChatUnread !== null && tot > _lastChatUnread) {
          const diff = tot - _lastChatUnread;
          const bodyTxt = cT(`${diff} new chat message(s)`, `${diff} nouveau(x) message(s) reçu(s)`, `${diff} mensaje(s) nuevo(s)`);
          const dnd = typeof window.isIsrDndEnabled === 'function' && window.isIsrDndEnabled();
          if (typeof window.pushIsrNotification === 'function') {
            window.pushIsrNotification({
              app: 'chat',
              title: 'IsrBox Chat',
              body: bodyTxt,
              level: 'ok',
              onClick: () => typeof openChatWindow === 'function' && openChatWindow(),
            });
          } else if (typeof showToast === 'function') {
            showToast(`💬 ${bodyTxt}`, 'ok');
          }
          if (!dnd && window.IsrMailExtras && typeof window.IsrMailExtras.playMailChime === 'function') {
            window.IsrMailExtras.playMailChime();
          }
        }
        _lastChatUnread = tot;
      } catch (_) {}
    };
    setTimeout(() => poll(false), 6000);
    setInterval(() => poll(false), 25000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (Date.now() - _lastAt) >= 12000) poll(true);
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initChatDesktopWatcher);
  } else {
    initChatDesktopWatcher();
  }

  // ==================== MAIN DESKTOP WINDOW ====================
  window.openChatWindow = function (initialRoomId = 0) {
    const meta = createOSWindow({
      title: 'IsrBox Chat',
      icon: '💬',
      width: 980,
      height: 650,
      type: 'chat',
      singletonKey: 'app_chat',
    });

    if (meta._chatState && meta.bodyEl.hasChildNodes()) {
      if (initialRoomId) meta._chatState.selectRoom(initialRoomId);
      else meta._chatState.refreshRooms();
      return meta;
    }

    const st = {
      rooms: [],
      directory: null,
      activeRoomId: Number(initialRoomId || 0),
      messages: [],
      members: [],
      lastMsgId: 0,
      roomFilter: '',
      msgSearch: '',
      searchOpen: false,
      replyTo: null, // {id, sender_name, body}
      pendingFile: null, // File object
      pendingShare: null, // {share, rel, name}
      manualDir: 'auto', // 'auto' | 'rtl' | 'ltr'
      pollTimer: null,
      busyPoll: false,
    };

    meta.bodyEl.innerHTML = `
      <div class="chat-shell">
        <aside class="chat-side">
          <div class="chat-side-head">
            <div class="chat-brand">
              <strong>💬 IsrBox Chat</strong>
              <small class="chat-srv-tag" data-chat-srv></small>
            </div>
            <div class="chat-side-acts">
              <button type="button" class="btn-win" style="padding:4px 9px;font-size:.76rem" data-chat-new-dm title="${cEsc(cT('New direct message', 'Nouveau message privé', 'Nuevo mensaje'))}">+ DM</button>
              <button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.76rem" data-chat-new-grp title="${cEsc(cT('New group room', 'Nouveau salon de groupe', 'Nueva sala'))}">+ ${cEsc(cT('Room', 'Salon', 'Sala'))}</button>
            </div>
          </div>
          <div class="chat-side-search">
            <input type="search" data-chat-room-search placeholder="🔍 ${cEsc(cT('Search conversations…', 'Rechercher une conversation…', 'Buscar…'))}">
          </div>
          <div class="chat-room-list" data-chat-rooms></div>
        </aside>
        <section class="chat-main">
          <div class="chat-empty" data-chat-empty>
            <div style="font-size:3rem;margin-bottom:8px">💬</div>
            <h3>${cEsc(cT('Welcome to IsrBox Chat', 'Bienvenue sur IsrBox Chat', 'Bienvenido a IsrBox Chat'))}</h3>
            <p>${cEsc(cT('Chat instantly with users on this server or on paired IsrBox servers.', 'Discutez instantanément avec les utilisateurs de ce serveur ou des serveurs IsrBox appairés.', 'Chatea al instante con usuarios locales o de servidores IsrBox emparejados.'))}</p>
            <div style="display:flex;gap:8px;justify-content:center;margin-top:10px">
              <button type="button" class="btn-win" data-chat-empty-dm>+ ${cEsc(cT('Start a conversation', 'Nouveau message privé', 'Nuevo mensaje'))}</button>
              <button type="button" class="btn-win sec" data-chat-empty-grp>+ ${cEsc(cT('Create a room', 'Créer un salon', 'Crear sala'))}</button>
            </div>
          </div>
          <div class="chat-conv" data-chat-conv style="display:none">
            <header class="chat-conv-head">
              <div class="chat-conv-info">
                <div class="chat-conv-title" data-chat-title></div>
                <div class="chat-conv-sub" data-chat-sub></div>
              </div>
              <div class="chat-conv-acts">
                <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.78rem" data-chat-search-btn title="${cEsc(cT('Search messages', 'Rechercher dans la conversation', 'Buscar'))}">🔍</button>
                <button type="button" class="btn-win sec" style="padding:4px 8px;font-size:.78rem" data-chat-mute-btn title="${cEsc(cT('Mute / Unmute', 'Sourdine', 'Silenciar'))}">🔔</button>
                <button type="button" class="btn-win danger" style="padding:4px 8px;font-size:.78rem" data-chat-leave-btn title="${cEsc(cT('Leave conversation', 'Quitter la conversation', 'Salir'))}">🚪</button>
              </div>
            </header>
            <div class="chat-inroom-search" data-chat-inroom-search style="display:none">
              <input type="search" data-chat-msg-q placeholder="${cEsc(cT('Search in this room…', 'Rechercher un mot…', 'Buscar…'))}">
              <button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.76rem" data-chat-msg-q-clear>✕</button>
            </div>
            <div class="chat-messages" data-chat-msgs></div>
            <div class="chat-composer-wrap">
              <div class="chat-reply-bar" data-chat-reply-bar style="display:none"></div>
              <div class="chat-att-bar" data-chat-att-bar style="display:none"></div>
              <div class="chat-composer">
                <input type="file" data-chat-file-inp style="display:none">
                <button type="button" class="btn-win sec chat-tool-btn" data-chat-att-pc title="${cEsc(cT('Attach file from PC (or Ctrl+V image)', 'Joindre un fichier du PC (ou Ctrl+V image)', 'Adjuntar archivo'))}">📎</button>
                <button type="button" class="btn-win sec chat-tool-btn" data-chat-att-share title="${cEsc(cT('Share file from IsrBox Explorer', 'Partager un fichier depuis IsrBox', 'Compartir desde IsrBox'))}">📁</button>
                <button type="button" class="btn-win sec chat-tool-btn" data-chat-dir-btn title="${cEsc(cT('Toggle RTL / LTR direction', 'Basculer direction RTL / LTR (Hébreu)', 'Cambiar dirección RTL/LTR'))}">⇄</button>
                <textarea rows="1" class="chat-input" data-chat-input placeholder="${cEsc(cT('Write a message… (Enter to send)', 'Écrire un message… (Entrée pour envoyer)', 'Escribe un mensaje…'))}"></textarea>
                <button type="button" class="btn-win chat-send-btn" data-chat-send>➤</button>
              </div>
            </div>
          </div>
        </section>
      </div>`;

    const elRooms = meta.bodyEl.querySelector('[data-chat-rooms]');
    const elSrvTag = meta.bodyEl.querySelector('[data-chat-srv]');
    const elEmpty = meta.bodyEl.querySelector('[data-chat-empty]');
    const elConv = meta.bodyEl.querySelector('[data-chat-conv]');
    const elTitle = meta.bodyEl.querySelector('[data-chat-title]');
    const elSub = meta.bodyEl.querySelector('[data-chat-sub]');
    const elMsgs = meta.bodyEl.querySelector('[data-chat-msgs]');
    const elMuteBtn = meta.bodyEl.querySelector('[data-chat-mute-btn]');
    const elInput = meta.bodyEl.querySelector('[data-chat-input]');
    const elFileInp = meta.bodyEl.querySelector('[data-chat-file-inp]');
    const elReplyBar = meta.bodyEl.querySelector('[data-chat-reply-bar]');
    const elAttBar = meta.bodyEl.querySelector('[data-chat-att-bar]');
    const elInRoomSearch = meta.bodyEl.querySelector('[data-chat-inroom-search]');
    const elMsgQ = meta.bodyEl.querySelector('[data-chat-msg-q]');

    function applyComposerDir() {
      const dir = st.manualDir === 'auto' ? detectDir(elInput.value) : st.manualDir;
      elInput.dir = dir;
      elInput.style.textAlign = dir === 'rtl' ? 'right' : 'left';
    }

    function renderReplyAndAttBars() {
      if (st.replyTo) {
        elReplyBar.style.display = 'flex';
        elReplyBar.innerHTML = `<span>↩️ <strong>${cEsc(st.replyTo.sender_name)}</strong> : ${cEsc(st.replyTo.body.slice(0, 90))}</span><button type="button" class="btn-win sec" style="padding:1px 7px;font-size:.72rem" data-cancel-reply>✕</button>`;
        elReplyBar.querySelector('[data-cancel-reply]').onclick = () => { st.replyTo = null; renderReplyAndAttBars(); };
      } else {
        elReplyBar.style.display = 'none';
      }
      if (st.pendingFile) {
        elAttBar.style.display = 'flex';
        elAttBar.innerHTML = `<span>📎 <strong>${cEsc(st.pendingFile.name)}</strong> (${cFmtSize(st.pendingFile.size)})</span><button type="button" class="btn-win sec" style="padding:1px 7px;font-size:.72rem" data-cancel-att>✕</button>`;
        elAttBar.querySelector('[data-cancel-att]').onclick = () => { st.pendingFile = null; elFileInp.value = ''; renderReplyAndAttBars(); };
      } else if (st.pendingShare) {
        elAttBar.style.display = 'flex';
        elAttBar.innerHTML = `<span>📁 <strong>${cEsc(st.pendingShare.name)}</strong> (${cEsc(st.pendingShare.share)}/${cEsc(st.pendingShare.rel)})</span><button type="button" class="btn-win sec" style="padding:1px 7px;font-size:.72rem" data-cancel-att>✕</button>`;
        elAttBar.querySelector('[data-cancel-att]').onclick = () => { st.pendingShare = null; renderReplyAndAttBars(); };
      } else {
        elAttBar.style.display = 'none';
      }
    }

    function renderRooms() {
      const q = st.roomFilter.toLowerCase();
      const list = st.rooms.filter(r => !q || String(r.name || '').toLowerCase().includes(q) || String(r.last_preview || '').toLowerCase().includes(q));
      if (!list.length) {
        elRooms.innerHTML = `<div class="chat-room-empty">${cEsc(cT('No conversations yet.', 'Aucune conversation.', 'Sin conversaciones.'))}</div>`;
        return;
      }
      elRooms.innerHTML = list.map(r => {
        const active = Number(r.id) === Number(st.activeRoomId);
        const bg = cAvatarColor(r.name);
        const ini = r.kind === 'group' ? '#' : cInitials(r.name);
        return `
          <div class="chat-room-item ${active ? 'active' : ''}" data-rid="${r.id}">
            <div class="chat-avatar" style="background:${bg}">${cEsc(ini)}</div>
            <div class="chat-room-meta">
              <div class="chat-room-top">
                <span class="chat-room-name">${r.is_federated ? '🌐 ' : ''}${cEsc(r.name)}</span>
                <span class="chat-room-time">${cEsc(cFmtTime(r.last_ts))}</span>
              </div>
              <div class="chat-room-bot">
                <span class="chat-room-prev">${r.muted ? '🔕 ' : ''}${cEsc(r.last_preview || cT('New conversation', 'Nouvelle discussion', 'Nueva conversación'))}</span>
                ${r.unread > 0 ? `<span class="chat-unread-pill">${r.unread > 99 ? '99+' : r.unread}</span>` : ''}
              </div>
            </div>
          </div>`;
      }).join('');
      elRooms.querySelectorAll('.chat-room-item').forEach(el => {
        el.onclick = () => selectRoom(parseInt(el.dataset.rid, 10));
      });
    }

    function renderMessages(scrollBottom = false) {
      if (!st.messages.length) {
        elMsgs.innerHTML = `<div class="chat-msg-empty">${cEsc(cT('No messages yet. Say hello! 👋', 'Aucun message pour le moment. Dites bonjour ! 👋', '¡Aún no hay mensajes! 👋'))}</div>`;
        return;
      }
      const wasAtBottom = (elMsgs.scrollHeight - elMsgs.scrollTop - elMsgs.clientHeight) < 80;
      elMsgs.innerHTML = st.messages.map(m => {
        if (m.deleted) {
          return `<div class="chat-msg-row ${m.mine ? 'mine' : 'theirs'}"><div class="chat-bubble deleted"><em>🗑️ ${cEsc(cT('Message deleted', 'Message supprimé', 'Mensaje eliminado'))}</em></div></div>`;
        }
        const bDir = detectDir(m.body);
        const rxHtml = Object.entries(m.reactions || {}).map(([em, users]) => {
          const arr = Array.isArray(users) ? users : [];
          if (!arr.length) return '';
          const meReacted = arr.includes(typeof CUR_USER !== 'undefined' ? CUR_USER : '');
          return `<button type="button" class="chat-rx-pill ${meReacted ? 'mine' : ''}" data-rx-mid="${m.id}" data-rx-em="${cEsc(em)}" title="${cEsc(arr.join(', '))}">${cEsc(em)} ${arr.length}</button>`;
        }).join('');

        let attHtml = '';
        if (m.attachment && m.attachment.name) {
          const attUrl = `/api/chat.php?att_msg_id=${m.id}`;
          if (m.attachment.is_image) {
            attHtml = `<div class="chat-att-img-wrap"><a href="${attUrl}" target="_blank" rel="noopener"><img src="${attUrl}" alt="${cEsc(m.attachment.name)}" loading="lazy"></a><a class="chat-att-dl" href="${attUrl}&download=1">⬇️ ${cEsc(m.attachment.name)} (${cFmtSize(m.attachment.size)})</a></div>`;
          } else {
            attHtml = `<a class="chat-att-file" href="${attUrl}&download=1"><span>📎 <strong>${cEsc(m.attachment.name)}</strong><br><small>${cFmtSize(m.attachment.size)}</small></span><span>⬇️</span></a>`;
          }
        }

        const repHtml = m.reply_to
          ? `<div class="chat-quote"><strong>${cEsc(m.reply_to.sender_name)}</strong><div>${cEsc(m.reply_to.body)}</div></div>`
          : '';

        let stTick = '';
        if (m.mine) {
          if (m.delivery_state === 'delivered') stTick = ' ✓✓';
          else if (m.delivery_state === 'pending') stTick = ' ⏳';
          else if (m.delivery_state === 'failed') stTick = ' ⚠️';
          else stTick = ' ✓';
        }

        const quickBar = QUICK_EMOJIS.slice(0, 5).map(em => `<button type="button" data-rx-mid="${m.id}" data-rx-em="${em}">${em}</button>`).join('');
        return `
          <div class="chat-msg-row ${m.mine ? 'mine' : 'theirs'}" data-mid="${m.id}">
            <div class="chat-bubble">
              ${!m.mine ? `<div class="chat-sender" style="color:${cAvatarColor(m.sender_name)}">${cEsc(m.sender_name)}</div>` : ''}
              ${repHtml}
              ${m.body ? `<div class="chat-body" dir="${bDir}">${cEsc(m.body).replace(/\n/g, '<br>')}</div>` : ''}
              ${attHtml}
              <div class="chat-msg-foot">
                <span>${cEsc(cFmtTime(m.ts))}${stTick}</span>
              </div>
              ${rxHtml ? `<div class="chat-rx-row">${rxHtml}</div>` : ''}
              <div class="chat-hover-bar">
                ${quickBar}
                <button type="button" data-reply-mid="${m.id}" title="${cEsc(cT('Reply', 'Répondre', 'Responder'))}">↩️</button>
                ${m.mine ? `<button type="button" data-del-mid="${m.id}" title="${cEsc(cT('Delete', 'Supprimer', 'Eliminar'))}">🗑️</button>` : ''}
              </div>
            </div>
          </div>`;
      }).join('');

      elMsgs.querySelectorAll('[data-rx-mid]').forEach(btn => {
        btn.onclick = async () => {
          const r = await chatApi('react', { msg_id: btn.dataset.rxMid, emoji: btn.dataset.rxEm });
          if (r && r.ok) await loadMessages(false, true);
        };
      });
      elMsgs.querySelectorAll('[data-reply-mid]').forEach(btn => {
        btn.onclick = () => {
          const found = st.messages.find(x => Number(x.id) === Number(btn.dataset.replyMid));
          if (found) {
            st.replyTo = { id: found.id, sender_name: found.sender_name, body: found.body || (found.attachment ? found.attachment.name : '') };
            renderReplyAndAttBars();
            elInput.focus();
          }
        };
      });
      elMsgs.querySelectorAll('[data-del-mid]').forEach(btn => {
        btn.onclick = async () => {
          if (!confirm(cT('Delete this message?', 'Supprimer ce message ?', '¿Eliminar este mensaje?'))) return;
          const r = await chatApi('delete_msg', { msg_id: btn.dataset.delMid });
          if (r && r.ok) await loadMessages(false, true);
        };
      });

      if (scrollBottom || wasAtBottom) {
        elMsgs.scrollTop = elMsgs.scrollHeight;
      }
    }

    async function refreshDirectory() {
      const r = await chatApi('directory');
      if (r && r.ok) {
        st.directory = r;
        const peersCnt = (r.remote_peers || []).length;
        elSrvTag.textContent = (r.server && r.server.name ? r.server.name : '') + (peersCnt ? ` · 🌐 ${peersCnt}` : '');
      }
    }

    async function refreshRooms() {
      const r = await chatApi('rooms');
      if (!r || !r.ok) return;
      st.rooms = r.rooms || [];
      updateChatDesktopBadge(r.total_unread || 0);
      _lastChatUnread = Number(r.total_unread || 0);
      renderRooms();
      if (st.activeRoomId) {
        const cur = st.rooms.find(x => Number(x.id) === Number(st.activeRoomId));
        if (cur) {
          elTitle.textContent = (cur.is_federated ? '🌐 ' : (cur.kind === 'group' ? '# ' : '')) + cur.name;
          elSub.textContent = (cur.members || []).map(m => m.name).join(', ');
          elMuteBtn.textContent = cur.muted ? '🔕' : '🔔';
        }
      }
    }

    async function loadMessages(incremental = false, forceFull = false) {
      if (!st.activeRoomId) return;
      const afterId = (incremental && !forceFull && !st.msgSearch) ? st.lastMsgId : 0;
      const r = await chatApi('messages', {
        room_id: st.activeRoomId,
        after_id: afterId,
        limit: 100,
        query: st.msgSearch,
      });
      if (!r || !r.ok) return;
      if (afterId > 0) {
        if ((r.messages || []).length) {
          const existing = new Set(st.messages.map(x => x.id));
          r.messages.forEach(m => { if (!existing.has(m.id)) st.messages.push(m); });
          st.lastMsgId = Math.max(st.lastMsgId, ...st.messages.map(x => x.id));
          renderMessages(false);
          refreshRooms();
        }
      } else {
        st.messages = r.messages || [];
        st.members = r.members || [];
        st.lastMsgId = st.messages.length ? Math.max(...st.messages.map(x => x.id)) : 0;
        renderMessages(true);
      }
    }

    async function selectRoom(rid) {
      st.activeRoomId = Number(rid);
      st.messages = [];
      st.lastMsgId = 0;
      st.replyTo = null;
      st.msgSearch = '';
      elMsgQ.value = '';
      elInRoomSearch.style.display = 'none';
      elEmpty.style.display = 'none';
      elConv.style.display = 'flex';
      renderReplyAndAttBars();
      renderRooms();
      await loadMessages(false, true);
      await refreshRooms();
      elInput.focus();
    }

    async function doSend() {
      if (!st.activeRoomId) return;
      const txt = elInput.value.trim();
      if (!txt && !st.pendingFile && !st.pendingShare) return;
      const sendBtn = meta.bodyEl.querySelector('[data-chat-send]');
      if (sendBtn) sendBtn.disabled = true;
      try {
        const params = {
          room_id: st.activeRoomId,
          body: txt,
          reply_to_id: st.replyTo ? st.replyTo.id : 0,
        };
        if (st.pendingShare) {
          params.share_key = st.pendingShare.share;
          params.share_rel = st.pendingShare.rel;
        }
        const r = await chatApi('send', params, st.pendingFile);
        if (!r || !r.ok) {
          showToast((r && r.error) || 'Erreur envoi', 'err');
          return;
        }
        elInput.value = '';
        elInput.style.height = 'auto';
        st.replyTo = null;
        st.pendingFile = null;
        st.pendingShare = null;
        elFileInp.value = '';
        renderReplyAndAttBars();
        await loadMessages(true);
        await refreshRooms();
      } finally {
        if (sendBtn) sendBtn.disabled = false;
        elInput.focus();
      }
    }

    // ---- Modal helpers ----
    function openChatModal(title, bodyHtml) {
      const old = document.getElementById('isrbox-chat-modal');
      if (old) old.remove();
      const ov = document.createElement('div');
      ov.id = 'isrbox-chat-modal';
      ov.className = 'bkp-modal-overlay';
      ov.onclick = (e) => { if (e.target === ov) ov.remove(); };
      ov.innerHTML = `
        <div class="bkp-modal-box" style="max-width:520px" onclick="event.stopPropagation()">
          <div class="bkp-modal-head">
            <h3>${title}</h3>
            <button type="button" class="btn-win sec" style="padding:3px 9px" onclick="document.getElementById('isrbox-chat-modal')?.remove()">✕</button>
          </div>
          <div class="bkp-modal-body">${bodyHtml}</div>
        </div>`;
      document.body.appendChild(ov);
      return ov;
    }

    async function openNewDmModal() {
      if (!st.directory) await refreshDirectory();
      const dir = st.directory || { local_users: [], remote_peers: [] };
      const localBtns = (dir.local_users || []).map(u => `
        <button type="button" class="chat-pick-item" data-dm-u="${cEsc(u)}" data-dm-pid="0">
          <span class="chat-avatar sm" style="background:${cAvatarColor(u)}">${cEsc(cInitials(u))}</span>
          <span><strong>${cEsc(u)}</strong><br><small style="color:var(--win-muted)">${cEsc(cT('Local user', 'Utilisateur local', 'Usuario local'))}</small></span>
        </button>`).join('') || `<small style="color:var(--win-muted)">${cEsc(cT('No other local users.', 'Aucun autre utilisateur local.', 'Sin otros usuarios.'))}</small>`;

      const fedHtml = (dir.remote_peers || []).map(p => {
        const pBtns = (p.users || []).map(u => `
          <button type="button" class="chat-pick-item" data-dm-u="${cEsc(u)}" data-dm-pid="${p.peer_id}">
            <span class="chat-avatar sm" style="background:${cAvatarColor(u + p.server_id)}">${cEsc(cInitials(u))}</span>
            <span><strong>${cEsc(u)}</strong><br><small style="color:var(--win-muted)">🌐 ${cEsc(p.server_name)}</small></span>
          </button>`).join('');
        return `
          <div class="chat-pick-sec">
            <div class="chat-pick-title">🌐 ${cEsc(p.server_name)} <small style="opacity:.7">(${cEsc(p.server_id)})</small></div>
            <div class="chat-pick-grid">${pBtns || `<small style="color:var(--win-muted)">${cEsc(cT('Directory empty — enter username manually below.', 'Annuaire vide — saisissez le nom manuellement ci-dessous.', 'Directorio vacío.'))}</small>`}</div>
            <div style="display:flex;gap:6px;margin-top:6px">
              <input type="text" placeholder="${cEsc(cT('Remote username…', 'Nom utilisateur sur ' + p.server_name + '…', 'Usuario remoto…'))}" data-manual-peer="${p.peer_id}" style="flex:1">
              <button type="button" class="btn-win sec" data-manual-go="${p.peer_id}">💬</button>
            </div>
          </div>`;
      }).join('');

      const ov = openChatModal('💬 ' + cEsc(cT('New Direct Message', 'Nouveau message privé', 'Nuevo mensaje privado')), `
        <div class="chat-pick-sec">
          <div class="chat-pick-title">🏠 ${cEsc(cT('This IsrBox Server', 'Ce serveur IsrBox', 'Este servidor IsrBox'))}</div>
          <div class="chat-pick-grid">${localBtns}</div>
        </div>
        ${fedHtml}
      `);

      const startDm = async (target, pid) => {
        const r = await chatApi('create_dm', { target, peer_id: pid });
        if (r && r.ok && r.room_id) {
          ov.remove();
          await refreshRooms();
          await selectRoom(r.room_id);
        } else {
          showToast((r && r.error) || 'Erreur', 'err');
        }
      };
      ov.querySelectorAll('[data-dm-u]').forEach(b => b.onclick = () => startDm(b.dataset.dmU, parseInt(b.dataset.dmPid, 10)));
      ov.querySelectorAll('[data-manual-go]').forEach(b => {
        b.onclick = () => {
          const inp = ov.querySelector(`[data-manual-peer="${b.dataset.manualGo}"]`);
          if (inp && inp.value.trim()) startDm(inp.value.trim(), parseInt(b.dataset.manualGo, 10));
        };
      });
    }

    async function openNewGroupModal() {
      if (!st.directory) await refreshDirectory();
      const dir = st.directory || { local_users: [], my_groups: [], remote_peers: [] };
      const checksLocal = (dir.local_users || []).map(u => `<label class="day-chk"><input type="checkbox" value="${cEsc(u)}"> 👤 ${cEsc(u)}</label>`).join('');
      const checksFed = (dir.remote_peers || []).flatMap(p => (p.users || []).map(u =>
        `<label class="day-chk"><input type="checkbox" value="${cEsc(u)}@${cEsc(p.server_id)}"> 🌐 ${cEsc(u)} (${cEsc(p.server_name)})</label>`
      )).join('');
      const sambaBtns = (dir.my_groups || []).map(g =>
        `<button type="button" class="btn-win sec" style="padding:4px 9px;font-size:.78rem" data-sg-open="${cEsc(g)}"># ${cEsc(g)}</button>`
      ).join('');

      const ov = openChatModal('👥 ' + cEsc(cT('New Group Room', 'Nouveau salon de groupe', 'Nueva sala de grupo')), `
        ${sambaBtns ? `<div style="margin-bottom:12px"><div class="chat-pick-title">📁 ${cEsc(cT('Open a Samba Group Room', 'Ouvrir un salon de groupe Samba', 'Abrir sala de grupo Samba'))}</div><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${sambaBtns}</div></div><hr style="border:none;border-top:1px solid var(--win-border);margin:12px 0">` : ''}
        <label class="bkp-field" style="margin-bottom:10px">
          <span>${cEsc(cT('Room name', 'Nom du salon', 'Nombre de la sala'))}</span>
          <input type="text" id="chat-grp-name" placeholder="ex. Famille, Projet, Équipe…">
        </label>
        <div class="chat-pick-title" style="margin-bottom:6px">${cEsc(cT('Select members (local & federated)', 'Choisir les membres (locaux & fédérés)', 'Seleccionar miembros'))}</div>
        <div class="day-grid" id="chat-grp-mems" style="max-height:190px;overflow:auto">${checksLocal}${checksFed}</div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
          <button type="button" class="btn-win sec" onclick="document.getElementById('isrbox-chat-modal')?.remove()">${cEsc(cT('Cancel', 'Annuler', 'Cancelar'))}</button>
          <button type="button" class="btn-win" id="chat-grp-create">${cEsc(cT('Create Room', 'Créer le salon', 'Crear sala'))}</button>
        </div>
      `);

      ov.querySelectorAll('[data-sg-open]').forEach(b => {
        b.onclick = async () => {
          const r = await chatApi('create_group', { samba_group: b.dataset.sgOpen, name: '#' + b.dataset.sgOpen });
          if (r && r.ok && r.room_id) { ov.remove(); await refreshRooms(); await selectRoom(r.room_id); }
          else showToast((r && r.error) || 'Erreur', 'err');
        };
      });
      ov.querySelector('#chat-grp-create').onclick = async () => {
        const name = (ov.querySelector('#chat-grp-name').value || '').trim();
        const mems = Array.from(ov.querySelectorAll('#chat-grp-mems input:checked')).map(i => i.value);
        if (!name) { showToast(cT('Enter a room name.', 'Saisissez un nom de salon.', 'Introduce un nombre.'), 'err'); return; }
        const r = await chatApi('create_group', { name, members: JSON.stringify(mems) });
        if (r && r.ok && r.room_id) { ov.remove(); await refreshRooms(); await selectRoom(r.room_id); }
        else showToast((r && r.error) || 'Erreur', 'err');
      };
    }

    async function openSharePickerModal() {
      const ov = openChatModal('📁 ' + cEsc(cT('Share a file from IsrBox', 'Partager un fichier depuis IsrBox', 'Compartir archivo de IsrBox')), `
        <div style="display:flex;gap:8px;margin-bottom:10px">
          <select id="chat-sh-sel" style="width:140px"><option value="home">🏠 Home</option><option value="public">🌐 Public</option></select>
          <input type="text" id="chat-sh-path" value="" readonly style="flex:1;opacity:.8">
          <button type="button" class="btn-win sec" id="chat-sh-up">⬆️</button>
        </div>
        <div id="chat-sh-list" style="max-height:280px;overflow:auto;display:flex;flex-direction:column;gap:4px"></div>
      `);
      let curShare = 'home';
      let curPath = '';
      const sel = ov.querySelector('#chat-sh-sel');
      const pInp = ov.querySelector('#chat-sh-path');
      const lst = ov.querySelector('#chat-sh-list');
      async function loadDir() {
        pInp.value = '/' + curPath;
        lst.innerHTML = '<small style="color:var(--win-muted)">…</small>';
        try {
          const fd = new FormData();
          fd.append('csrf', CSRF_TOKEN);
          fd.append('action', 'ajax_list');
          fd.append('share', curShare);
          fd.append('path', curPath);
          const r = await fetch('/api/desktop.php', { method: 'POST', body: fd });
          const j = await r.json();
          const items = (j && j.items) || [];
          lst.innerHTML = items.map(it => `
            <button type="button" class="chat-pick-item" data-is-dir="${it.is_dir ? '1' : '0'}" data-rel="${cEsc(it.rel || it.name)}" data-nm="${cEsc(it.name)}">
              <span>${it.is_dir ? '📁' : '📄'}</span>
              <span style="flex:1;text-align:left"><strong>${cEsc(it.name)}</strong></span>
              <small style="color:var(--win-muted)">${it.is_dir ? '' : cFmtSize(it.size)}</small>
            </button>`).join('') || '<small style="color:var(--win-muted)">Dossier vide</small>';
          lst.querySelectorAll('.chat-pick-item').forEach(b => {
            b.onclick = () => {
              if (b.dataset.isDir === '1') {
                curPath = b.dataset.rel;
                loadDir();
              } else {
                st.pendingFile = null;
                st.pendingShare = { share: curShare, rel: b.dataset.rel, name: b.dataset.nm };
                renderReplyAndAttBars();
                ov.remove();
                elInput.focus();
              }
            };
          });
        } catch (_) {
          lst.innerHTML = '<small style="color:#ef4444">Erreur chargement</small>';
        }
      }
      sel.onchange = () => { curShare = sel.value; curPath = ''; loadDir(); };
      ov.querySelector('#chat-sh-up').onclick = () => {
        if (!curPath) return;
        const parts = curPath.split('/').filter(Boolean);
        parts.pop();
        curPath = parts.join('/');
        loadDir();
      };
      loadDir();
    }

    // ---- Bindings ----
    meta.bodyEl.querySelector('[data-chat-new-dm]').onclick = openNewDmModal;
    meta.bodyEl.querySelector('[data-chat-empty-dm]').onclick = openNewDmModal;
    meta.bodyEl.querySelector('[data-chat-new-grp]').onclick = openNewGroupModal;
    meta.bodyEl.querySelector('[data-chat-empty-grp]').onclick = openNewGroupModal;
    meta.bodyEl.querySelector('[data-chat-room-search]').oninput = (e) => { st.roomFilter = e.target.value || ''; renderRooms(); };
    meta.bodyEl.querySelector('[data-chat-send]').onclick = doSend;
    meta.bodyEl.querySelector('[data-chat-att-pc]').onclick = () => elFileInp.click();
    meta.bodyEl.querySelector('[data-chat-att-share]').onclick = openSharePickerModal;
    meta.bodyEl.querySelector('[data-chat-dir-btn]').onclick = () => {
      const cur = elInput.dir === 'rtl' ? 'ltr' : 'rtl';
      st.manualDir = cur;
      applyComposerDir();
      elInput.focus();
    };
    elFileInp.onchange = () => {
      if (elFileInp.files && elFileInp.files[0]) {
        st.pendingShare = null;
        st.pendingFile = elFileInp.files[0];
        renderReplyAndAttBars();
      }
    };
    elInput.oninput = () => {
      if (st.manualDir === 'auto' || !elInput.value.trim()) {
        if (!elInput.value.trim()) st.manualDir = 'auto';
        applyComposerDir();
      }
      elInput.style.height = 'auto';
      elInput.style.height = Math.min(130, elInput.scrollHeight) + 'px';
    };
    elInput.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        doSend();
      }
    };
    elInput.onpaste = (e) => {
      const items = (e.clipboardData && e.clipboardData.items) || [];
      for (const it of items) {
        if (it.kind === 'file') {
          const f = it.getAsFile();
          if (f) {
            st.pendingShare = null;
            st.pendingFile = f;
            renderReplyAndAttBars();
            break;
          }
        }
      }
    };
    meta.bodyEl.querySelector('[data-chat-search-btn]').onclick = () => {
      st.searchOpen = !st.searchOpen;
      elInRoomSearch.style.display = st.searchOpen ? 'flex' : 'none';
      if (st.searchOpen) elMsgQ.focus();
      else { st.msgSearch = ''; elMsgQ.value = ''; loadMessages(false, true); }
    };
    let _qTimer = null;
    elMsgQ.oninput = () => {
      clearTimeout(_qTimer);
      _qTimer = setTimeout(() => { st.msgSearch = elMsgQ.value.trim(); loadMessages(false, true); }, 250);
    };
    meta.bodyEl.querySelector('[data-chat-msg-q-clear]').onclick = () => {
      st.msgSearch = ''; elMsgQ.value = ''; st.searchOpen = false; elInRoomSearch.style.display = 'none'; loadMessages(false, true);
    };
    elMuteBtn.onclick = async () => {
      const cur = st.rooms.find(x => Number(x.id) === Number(st.activeRoomId));
      if (!cur) return;
      await chatApi('mute_room', { room_id: cur.id, muted: cur.muted ? '0' : '1' });
      await refreshRooms();
    };
    meta.bodyEl.querySelector('[data-chat-leave-btn]').onclick = async () => {
      if (!st.activeRoomId) return;
      if (!confirm(cT('Leave this conversation?', 'Quitter cette conversation ?', '¿Salir de esta conversación?'))) return;
      await chatApi('leave_room', { room_id: st.activeRoomId });
      st.activeRoomId = 0;
      elConv.style.display = 'none';
      elEmpty.style.display = 'flex';
      await refreshRooms();
    };

    // Smart visibility-aware live polling (every 2.5s while window open & tab visible)
    const tick = async () => {
      if (!meta.el || !meta.el.isConnected) { stopPoll(); return; }
      if (document.visibilityState === 'hidden' || st.busyPoll) return;
      st.busyPoll = true;
      try {
        if (st.activeRoomId && !st.msgSearch) await loadMessages(true);
        await refreshRooms();
      } finally {
        st.busyPoll = false;
      }
    };
    const onVis = () => { if (document.visibilityState === 'visible') tick(); };
    function stopPoll() {
      if (st.pollTimer) { clearInterval(st.pollTimer); st.pollTimer = null; }
      document.removeEventListener('visibilitychange', onVis);
    }
    st.pollTimer = setInterval(tick, 2500);
    document.addEventListener('visibilitychange', onVis);
    if (Array.isArray(meta.cleanups)) meta.cleanups.push(stopPoll);

    st.selectRoom = selectRoom;
    st.refreshRooms = refreshRooms;
    meta._chatState = st;

    // Initial load
    (async () => {
      await refreshDirectory();
      await refreshRooms();
      if (st.activeRoomId) {
        await selectRoom(st.activeRoomId);
      } else if (st.rooms.length) {
        await selectRoom(st.rooms[0].id);
      }
    })();

    return meta;
  };
})();
