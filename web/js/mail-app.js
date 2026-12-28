/* Dedicated IsrMail IMAP/SMTP Webmail Client */
(function () {
  const U = () => window.EditorUtils;
  const mT = (en, fr) => U().t(en, fr);

  const MAIL_PRESETS = {
    gmail: { label: 'Gmail', imap_host: 'imap.gmail.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.gmail.com', smtp_port: 465, smtp_security: 'ssl', hint: mT('Requires a Google App Password (2FA enabled).', 'Nécessite un mot de passe d\'application Google (2FA activé).') },
    outlook: { label: 'Outlook / Office 365', imap_host: 'outlook.office365.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.office365.com', smtp_port: 587, smtp_security: 'starttls', hint: mT('Enable IMAP and use an App Password if 2FA is active.', 'Activez IMAP et utilisez un mot de passe d\'application si la 2FA est active.') },
    icloud: { label: 'iCloud Mail', imap_host: 'imap.mail.me.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.mail.me.com', smtp_port: 587, smtp_security: 'starttls', hint: mT('Requires an Apple app-specific password.', 'Nécessite un mot de passe spécifique pour app Apple.') },
    ovh: { label: 'OVH Mail', imap_host: 'ssl0.ovh.net', imap_port: 993, imap_security: 'ssl', smtp_host: 'ssl0.ovh.net', smtp_port: 465, smtp_security: 'ssl', hint: '' },
    infomaniak: { label: 'Infomaniak', imap_host: 'mail.infomaniak.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'mail.infomaniak.com', smtp_port: 465, smtp_security: 'ssl', hint: '' },
    yahoo: { label: 'Yahoo Mail', imap_host: 'imap.mail.yahoo.com', imap_port: 993, imap_security: 'ssl', smtp_host: 'smtp.mail.yahoo.com', smtp_port: 465, smtp_security: 'ssl', hint: mT('Requires a Yahoo App Password.', 'Nécessite un mot de passe d\'application Yahoo.') },
    custom: { label: 'Custom IMAP/SMTP', imap_host: '', imap_port: 993, imap_security: 'ssl', smtp_host: '', smtp_port: 465, smtp_security: 'ssl', hint: '' }
  };

  async function mailApi(action, fields = {}) {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', action);
    for (const [k, v] of Object.entries(fields)) {
      if (v !== undefined && v !== null) fd.append(k, v);
    }
    const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
    return await r.json();
  }

  function folderIcon(role) {
    return ({ inbox: '📥', sent: '📤', drafts: '📝', trash: '🗑️', junk: '🚫', archive: '📦' }[role]) || '📁';
  }

  function senderNameOnly(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/^"?([^"<]+)"?\s*</);
    if (m && m[1].trim()) return m[1].trim();
    return s.replace(/[<>]/g, '') || '?';
  }

  function extractEmailOnly(raw) {
    const m = String(raw || '').match(/[\w.+-]+@[\w.-]+\.[a-zA-Z]{2,}/);
    return m ? m[0] : String(raw || '').trim();
  }

  function sanitizeMailHtml(rawHtml, allowRemoteImages) {
    let blockedRemote = 0;
    try {
      const clean = U().sanitizeHtml(rawHtml);
      const doc = new DOMParser().parseFromString(clean, 'text/html');
      doc.querySelectorAll('a[href]').forEach(a => {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      });
      if (!allowRemoteImages) {
        doc.querySelectorAll('img[src]').forEach(img => {
          const src = (img.getAttribute('src') || '').trim();
          if (/^https?:\/\//i.test(src)) {
            blockedRemote++;
            img.removeAttribute('src');
            img.setAttribute('alt', (img.getAttribute('alt') || 'Image') + ' [blocked]');
            img.style.border = '1px dashed #9ca3af';
            img.style.padding = '4px 8px';
            img.style.display = 'inline-block';
          }
        });
      }
      return { html: doc.body.innerHTML, blockedRemote };
    } catch (e) {
      return { html: escHtml(rawHtml || ''), blockedRemote: 0 };
    }
  }

  function openMailWindow() {
    const meta = createOSWindow({
      title: mT('Mail', 'Messagerie'),
      icon: '📧',
      width: 1220,
      height: 740,
      type: 'mail',
      singletonKey: 'isrmail_main'
    });
    if (meta.bodyEl.hasChildNodes()) return meta;

    const state = {
      accounts: [],
      accountId: null,
      folders: [],
      folder: 'INBOX',
      page: 1,
      limit: 30,
      total: 0,
      query: '',
      filter: 'all', // 'all' | 'unread' | 'starred'
      messages: [],
      selectedUids: new Set(),
      currentMsg: null,
      allowRemoteImgs: false,
      showPlainText: false,
      busy: false
    };

    meta.bodyEl.innerHTML = `
      <div class="ml-wrap">
        <!-- Top Mail Bar -->
        <div class="np-toolbar ml-topbar">
          <div class="win-cmd-group">
            <button type="button" class="cmd-btn primary ml-compose-btn">✉️ ${mT('New Message', 'Nouveau message')}</button>
            <select class="ml-acc-sel" style="width:auto;min-width:190px;max-width:260px;padding:4px 8px;font-size:.8rem"></select>
            <button type="button" class="cmd-btn ml-acc-mgr" title="${mT('Manage mail accounts', 'Gérer les comptes mail')}">⚙️ ${mT('Accounts', 'Comptes')}</button>
            <button type="button" class="cmd-btn ml-refresh" title="${mT('Refresh', 'Actualiser')}">🔄</button>
          </div>
          <div class="win-cmd-group" style="margin-left:auto">
            <input type="text" class="ml-search-in" placeholder="🔍 ${mT('Search messages...', 'Rechercher...')}" style="width:220px;padding:4px 8px;font-size:.8rem">
            <button type="button" class="cmd-btn ml-search-go">${mT('Search', 'Chercher')}</button>
          </div>
        </div>

        <div class="ml-busy-bar" style="display:none">⏳ ${mT('Syncing with mail server...', 'Synchronisation avec le serveur mail...')}</div>

        <!-- 3-Pane Workspace -->
        <div class="ml-workspace">
          <!-- Left: Folders -->
          <div class="ml-folders-col">
            <div class="ml-folders-list"></div>
            <div class="ml-folders-foot">
              <button type="button" class="btn-win sec ml-new-folder" style="width:100%;font-size:.75rem">➕ ${mT('New Folder', 'Nouveau dossier')}</button>
            </div>
          </div>

          <!-- Middle: Message List -->
          <div class="ml-list-col">
            <div class="ml-list-bar">
              <div class="win-cmd-group">
                <input type="checkbox" class="ml-sel-all" title="${mT('Select all', 'Tout sélectionner')}">
                <button type="button" class="cmd-btn ml-flt primary" data-f="all">${mT('All', 'Tous')}</button>
                <button type="button" class="cmd-btn ml-flt" data-f="unread">${mT('Unread', 'Non lus')}</button>
                <button type="button" class="cmd-btn ml-flt" data-f="starred">⭐</button>
              </div>
              <div class="win-cmd-group ml-bulk-bar" style="display:none;margin-left:auto">
                <button type="button" class="cmd-btn ml-bulk" data-op="mark_read" title="${mT('Mark read', 'Marquer lu')}">✓</button>
                <button type="button" class="cmd-btn ml-bulk" data-op="mark_unread" title="${mT('Mark unread', 'Marquer non lu')}">✉️</button>
                <button type="button" class="cmd-btn ml-bulk" data-op="move" title="${mT('Move to folder', 'Déplacer')}">📁</button>
                <button type="button" class="cmd-btn ml-bulk" data-op="delete" title="${mT('Delete', 'Supprimer')}">🗑️</button>
              </div>
            </div>
            <div class="ml-msg-list"></div>
            <div class="ml-pager">
              <button type="button" class="cmd-btn ml-prev-p">◀</button>
              <span class="ml-page-lbl">0</span>
              <button type="button" class="cmd-btn ml-next-p">▶</button>
            </div>
          </div>

          <!-- Right: Reader Pane -->
          <div class="ml-reader-col">
            <div class="ml-empty-reader">
              <div style="font-size:2.6rem;margin-bottom:8px">📧</div>
              <div style="font-weight:600">${mT('Select a message to read', 'Sélectionnez un message à lire')}</div>
              <small style="color:var(--win-muted)">${mT('Or configure an IMAP/SMTP account in ⚙️ Accounts', 'Ou configurez un compte IMAP/SMTP dans ⚙️ Comptes')}</small>
            </div>
          </div>
        </div>
      </div>
    `;

    const b = meta.bodyEl;
    const accSel = b.querySelector('.ml-acc-sel');
    const busyBar = b.querySelector('.ml-busy-bar');
    const foldersList = b.querySelector('.ml-folders-list');
    const msgListEl = b.querySelector('.ml-msg-list');
    const readerCol = b.querySelector('.ml-reader-col');
    const searchIn = b.querySelector('.ml-search-in');
    const selAllCb = b.querySelector('.ml-sel-all');
    const bulkBar = b.querySelector('.ml-bulk-bar');
    const pageLbl = b.querySelector('.ml-page-lbl');

    function setBusy(flag) {
      state.busy = flag;
      busyBar.style.display = flag ? 'block' : 'none';
    }

    function updateBulkBar() {
      bulkBar.style.display = state.selectedUids.size > 0 ? 'flex' : 'none';
      selAllCb.checked = state.messages.length > 0 && state.selectedUids.size === state.messages.length;
    }

    function renderAccountsSelect() {
      if (!state.accounts.length) {
        accSel.innerHTML = `<option value="">${mT('No account configured', 'Aucun compte configuré')}</option>`;
        return;
      }
      accSel.innerHTML = state.accounts.map(a =>
        `<option value="${a.id}" ${String(a.id) === String(state.accountId) ? 'selected' : ''}>${escHtml(a.label || a.email_address)} (${escHtml(a.email_address)})</option>`
      ).join('');
    }

    function renderFolders() {
      if (!state.folders.length) {
        foldersList.innerHTML = `<div style="padding:10px;color:var(--win-muted);font-size:.78rem">${mT('No folders', 'Aucun dossier')}</div>`;
        return;
      }
      foldersList.innerHTML = state.folders.map(f => `
        <div class="ml-folder-row ${f.name === state.folder ? 'active' : ''}" data-fn="${escHtml(f.name)}">
          <span class="ml-folder-lbl">${folderIcon(f.role)} ${escHtml(f.display)}</span>
          ${f.unseen > 0 ? `<span class="ml-badge">${f.unseen}</span>` : ''}
        </div>
      `).join('');
      foldersList.querySelectorAll('.ml-folder-row').forEach(row => {
        row.onclick = () => {
          state.folder = row.dataset.fn;
          state.page = 1;
          state.selectedUids.clear();
          renderFolders();
          loadMessages();
        };
      });
    }

    function renderMessages() {
      updateBulkBar();
      const totalPages = Math.max(1, Math.ceil(state.total / state.limit));
      pageLbl.textContent = `${state.page} / ${totalPages} (${state.total})`;
      if (!state.messages.length) {
        msgListEl.innerHTML = `<div style="padding:18px;text-align:center;color:var(--win-muted);font-size:.82rem">${mT('No messages in this folder.', 'Aucun message dans ce dossier.')}</div>`;
        return;
      }
      msgListEl.innerHTML = state.messages.map(m => {
        const isActive = state.currentMsg && state.currentMsg.uid === m.uid && state.currentMsg.folder === state.folder;
        const sender = senderNameOnly(m.from);
        const init = (sender[0] || '?').toUpperCase();
        return `
          <div class="ml-msg-row ${m.seen ? '' : 'unread'} ${isActive ? 'active' : ''}" data-uid="${escHtml(m.uid)}">
            <input type="checkbox" class="ml-msg-chk" data-uid="${escHtml(m.uid)}" ${state.selectedUids.has(m.uid) ? 'checked' : ''}>
            <button type="button" class="ml-star-btn ${m.starred ? 'on' : ''}" data-uid="${escHtml(m.uid)}" title="${mT('Star', 'Favori')}">${m.starred ? '★' : '☆'}</button>
            <div class="ml-avatar">${escHtml(init)}</div>
            <div class="ml-msg-meta">
              <div class="ml-msg-top">
                <span class="ml-msg-from">${escHtml(sender)}</span>
                <span class="ml-msg-date">${m.has_attachments ? '📎 ' : ''}${escHtml(m.date)}</span>
              </div>
              <div class="ml-msg-subj">${m.answered ? '↩ ' : ''}${escHtml(m.subject)}</div>
            </div>
          </div>`;
      }).join('');

      msgListEl.querySelectorAll('.ml-msg-chk').forEach(chk => {
        chk.onclick = (e) => {
          e.stopPropagation();
          if (chk.checked) state.selectedUids.add(chk.dataset.uid);
          else state.selectedUids.delete(chk.dataset.uid);
          updateBulkBar();
        };
      });
      msgListEl.querySelectorAll('.ml-star-btn').forEach(btn => {
        btn.onclick = async (e) => {
          e.stopPropagation();
          const uid = btn.dataset.uid;
          const m = state.messages.find(x => x.uid === uid);
          if (!m) return;
          const op = m.starred ? 'unstar' : 'star';
          const res = await mailApi('message_action', { account_id: state.accountId, folder: state.folder, uids: uid, op });
          if (res.ok) {
            m.starred = !m.starred;
            if (state.currentMsg && state.currentMsg.uid === uid) state.currentMsg.starred = m.starred;
            renderMessages();
            if (state.currentMsg && state.currentMsg.uid === uid) renderReader();
          }
        };
      });
      msgListEl.querySelectorAll('.ml-msg-row').forEach(row => {
        row.onclick = (e) => {
          if (e.target.closest('input,button')) return;
          openMessage(row.dataset.uid);
        };
      });
    }

    function renderReader() {
      const m = state.currentMsg;
      if (!m) {
        readerCol.innerHTML = `<div class="ml-empty-reader"><div style="font-size:2.4rem">📧</div><div>${mT('Select a message to read', 'Sélectionnez un message à lire')}</div></div>`;
        return;
      }

      const hasHtml = Boolean(m.body_html && m.body_html.trim());
      const usePlain = state.showPlainText || !hasHtml;
      let cleanRes = { html: '', blockedRemote: 0 };
      if (!usePlain) {
        cleanRes = sanitizeMailHtml(m.body_html, state.allowRemoteImgs);
      }

      const attHtml = (m.attachments && m.attachments.length) ? `
        <div class="ml-att-bar">
          <div style="font-size:.76rem;font-weight:600;color:var(--win-muted)">📎 ${mT('Attachments', 'Pièces jointes')} (${m.attachments.length})</div>
          <div class="ml-att-chips">
            ${m.attachments.map(a => `
              <div class="ml-att-chip">
                <span title="${escHtml(a.filename)}">${typeof getFileIcon === 'function' ? getFileIcon(a.filename, false) : '📄'} ${escHtml(a.filename)} <small>(${typeof formatBytes === 'function' ? formatBytes(a.size) : (a.size + ' B')})</small></span>
                <a class="cmd-btn" href="/api/mail.php?download_att=1&account_id=${encodeURIComponent(state.accountId)}&folder=${encodeURIComponent(m.folder)}&uid=${encodeURIComponent(m.uid)}&part_id=${encodeURIComponent(a.part_id)}" title="${mT('Download', 'Télécharger')}">⬇️</a>
                <button type="button" class="cmd-btn ml-att-save" data-pid="${escHtml(a.part_id)}" data-fn="${escHtml(a.filename)}" title="${mT('Save to IsrBox share', 'Enregistrer sur IsrBox')}">💾</button>
              </div>
            `).join('')}
          </div>
        </div>` : '';

      const folderOpts = state.folders.filter(f => f.name !== m.folder).map(f => `<option value="${escHtml(f.name)}">${escHtml(f.display)}</option>`).join('');

      readerCol.innerHTML = `
        <div class="ml-reader-head">
          <div class="ml-reader-actions">
            <button type="button" class="cmd-btn primary ml-reply">↩️ ${mT('Reply', 'Répondre')}</button>
            <button type="button" class="cmd-btn ml-replyall">↩️ ${mT('Reply All', 'Rép. à tous')}</button>
            <button type="button" class="cmd-btn ml-fwd">↪️ ${mT('Forward', 'Transférer')}</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn ml-r-star">${m.starred ? '★' : '☆'}</button>
            <button type="button" class="cmd-btn ml-r-unread" title="${mT('Mark unread', 'Marquer non lu')}">✉️</button>
            ${folderOpts ? `<select class="ml-r-move" style="width:auto;padding:3px 6px;font-size:.76rem"><option value="">📁 ${mT('Move to...', 'Déplacer...')}</option>${folderOpts}</select>` : ''}
            <button type="button" class="cmd-btn ml-r-del" title="${mT('Delete', 'Supprimer')}">🗑️</button>
            <div class="cmd-sep"></div>
            ${hasHtml ? `<button type="button" class="cmd-btn ml-r-plain">${usePlain ? '🌐 HTML' : '📄 Text'}</button>` : ''}
            <button type="button" class="cmd-btn ml-r-print" title="${mT('Print', 'Imprimer')}">🖨️</button>
          </div>
          <h3 class="ml-reader-subj">${escHtml(m.subject)}</h3>
          <div class="ml-reader-meta">
            <div><strong>${mT('From:', 'De :')}</strong> ${escHtml(m.from)}</div>
            <div><strong>${mT('To:', 'À :')}</strong> ${escHtml(m.to)}</div>
            ${m.cc ? `<div><strong>Cc :</strong> ${escHtml(m.cc)}</div>` : ''}
            <div><strong>${mT('Date:', 'Date :')}</strong> ${escHtml(m.date)}</div>
          </div>
        </div>
        ${cleanRes.blockedRemote > 0 ? `
          <div class="ml-img-shield">
            <span>🛡️ ${mT(`${cleanRes.blockedRemote} remote image(s) blocked for privacy.`, `${cleanRes.blockedRemote} image(s) distante(s) bloquée(s) par sécurité.`)}</span>
            <button type="button" class="cmd-btn ml-load-imgs">🖼️ ${mT('Load remote images', 'Afficher les images')}</button>
          </div>` : ''}
        ${attHtml}
        <div class="ml-reader-body">
          ${usePlain
            ? `<pre class="ml-plain-body">${escHtml(m.body_text || U().stripHtmlToText(m.body_html))}</pre>`
            : `<iframe class="ml-html-frame" sandbox=""></iframe>`}
        </div>
      `;

      if (!usePlain) {
        const iframe = readerCol.querySelector('.ml-html-frame');
        iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><style>body{font-family:'Segoe UI',Arial,sans-serif;font-size:14px;line-height:1.6;color:#1f2937;margin:16px;word-wrap:break-word}img{max-width:100%;height:auto}blockquote{border-left:3px solid #cbd5e1;margin:8px 0;padding-left:12px;color:#475569}a{color:#2563eb}</style></head><body>${cleanRes.html}</body></html>`;
      }

      const loadImgBtn = readerCol.querySelector('.ml-load-imgs');
      if (loadImgBtn) loadImgBtn.onclick = () => { state.allowRemoteImgs = true; renderReader(); };
      const plainBtn = readerCol.querySelector('.ml-r-plain');
      if (plainBtn) plainBtn.onclick = () => { state.showPlainText = !state.showPlainText; renderReader(); };

      readerCol.querySelector('.ml-reply').onclick = () => openComposeModal({ mode: 'reply', msg: m });
      readerCol.querySelector('.ml-replyall').onclick = () => openComposeModal({ mode: 'replyall', msg: m });
      readerCol.querySelector('.ml-fwd').onclick = () => openComposeModal({ mode: 'forward', msg: m });
      readerCol.querySelector('.ml-r-star').onclick = async () => {
        const op = m.starred ? 'unstar' : 'star';
        const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op });
        if (res.ok) {
          m.starred = !m.starred;
          const lm = state.messages.find(x => x.uid === m.uid);
          if (lm) lm.starred = m.starred;
          renderMessages(); renderReader();
        }
      };
      readerCol.querySelector('.ml-r-unread').onclick = async () => {
        const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: 'mark_unread' });
        if (res.ok) {
          const lm = state.messages.find(x => x.uid === m.uid);
          if (lm) lm.seen = false;
          renderMessages(); loadFolders();
          showToast(mT('Marked as unread', 'Marqué comme non lu'), 'ok');
        }
      };
      const moveSel = readerCol.querySelector('.ml-r-move');
      if (moveSel) {
        moveSel.onchange = async () => {
          const target = moveSel.value;
          if (!target) return;
          const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: 'move', target_folder: target });
          if (res.ok) {
            state.currentMsg = null; renderReader();
            loadFolders(); loadMessages();
            showToast(mT('Message moved!', 'Message déplacé !'), 'ok');
          } else showToast(res.error || 'Error', 'err');
        };
      }
      readerCol.querySelector('.ml-r-del').onclick = async () => {
        const res = await mailApi('message_action', { account_id: state.accountId, folder: m.folder, uids: m.uid, op: 'delete' });
        if (res.ok) {
          state.currentMsg = null; renderReader();
          loadFolders(); loadMessages();
          showToast(mT('Message deleted', 'Message supprimé'), 'ok');
        } else showToast(res.error || 'Error', 'err');
      };
      readerCol.querySelector('.ml-r-print').onclick = () => {
        const w = window.open('', '_blank', 'width=860,height=720');
        if (!w) return;
        const bodyOut = usePlain ? `<pre style="white-space:pre-wrap">${escHtml(m.body_text)}</pre>` : cleanRes.html;
        w.document.write(`<!DOCTYPE html><html><head><meta charset="UTF-8"><title>${escHtml(m.subject)}</title></head><body style="font-family:Segoe UI,Arial,sans-serif;padding:24px"><h2>${escHtml(m.subject)}</h2><p><strong>From:</strong> ${escHtml(m.from)}<br><strong>To:</strong> ${escHtml(m.to)}<br><strong>Date:</strong> ${escHtml(m.date)}</p><hr>${bodyOut}</body></html>`);
        w.document.close();
        setTimeout(() => w.print(), 200);
      };

      // Save attachment directly into IsrBox Samba share
      readerCol.querySelectorAll('.ml-att-save').forEach(btn => {
        btn.onclick = () => {
          const partId = btn.dataset.pid;
          const fname = btn.dataset.fn;
          U().openServerFileModal({
            mode: 'save',
            title: '💾 ' + mT(`Save "${fname}" to IsrBox`, `Enregistrer « ${fname} » sur IsrBox`),
            initialShare: 'home',
            initialRel: fname,
            placeholder: fname,
            onConfirm: async (sh, fullRel) => {
              const slash = fullRel.lastIndexOf('/');
              const relDir = slash >= 0 ? fullRel.slice(0, slash) : '';
              const res = await mailApi('attachment_save_share', {
                account_id: state.accountId, folder: m.folder, uid: m.uid,
                part_id: partId, share: sh, rel_dir: relDir
              });
              if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
              showToast(mT(`Saved to ${sh}/${res.rel}`, `Enregistré dans ${sh}/${res.rel}`), 'ok');
              if (typeof reloadAllExplorerWindows === 'function') reloadAllExplorerWindows();
            }
          });
        };
      });
    }

    async function loadAccounts() {
      setBusy(true);
      try {
        const res = await mailApi('accounts_list');
        if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
        state.accounts = res.accounts || [];
        if (!state.accountId || !state.accounts.some(a => String(a.id) === String(state.accountId))) {
          state.accountId = state.accounts.length ? state.accounts[0].id : null;
        }
        renderAccountsSelect();
        if (state.accountId) {
          await loadFolders();
          await loadMessages();
        } else {
          state.folders = []; state.messages = []; state.currentMsg = null;
          renderFolders(); renderMessages(); renderReader();
        }
      } finally {
        setBusy(false);
      }
    }

    async function loadFolders() {
      if (!state.accountId) return;
      const res = await mailApi('folders', { account_id: state.accountId });
      if (!res.ok) { showToast(res.error || 'IMAP error', 'err'); return; }
      state.folders = res.folders || [];
      if (!state.folders.some(f => f.name === state.folder)) {
        const inbox = state.folders.find(f => f.role === 'inbox');
        state.folder = inbox ? inbox.name : (state.folders[0]?.name || 'INBOX');
      }
      renderFolders();
    }

    async function loadMessages() {
      if (!state.accountId) return;
      setBusy(true);
      try {
        const res = await mailApi('messages', {
          account_id: state.accountId,
          folder: state.folder,
          page: state.page,
          limit: state.limit,
          query: state.query,
          filter: state.filter
        });
        if (!res.ok) { showToast(res.error || 'IMAP error', 'err'); return; }
        state.messages = res.messages || [];
        state.total = res.total || 0;
        state.selectedUids.clear();
        renderMessages();
      } finally {
        setBusy(false);
      }
    }

    async function openMessage(uid) {
      if (!state.accountId) return;
      setBusy(true);
      try {
        const res = await mailApi('message_read', { account_id: state.accountId, folder: state.folder, uid });
        if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
        state.currentMsg = res;
        state.allowRemoteImgs = false;
        state.showPlainText = false;
        const lm = state.messages.find(x => x.uid === uid);
        if (lm && !lm.seen) {
          lm.seen = true;
          const fld = state.folders.find(f => f.name === state.folder);
          if (fld && fld.unseen > 0) { fld.unseen--; renderFolders(); }
        }
        renderMessages();
        renderReader();
      } finally {
        setBusy(false);
      }
    }

    // Compose / Reply / Forward Modal
    function openComposeModal(opts = {}) {
      if (!state.accountId) {
        showToast(mT('Configure a mail account first.', 'Configurez d\'abord un compte mail.'), 'err');
        openAccountModal();
        return;
      }
      const acc = state.accounts.find(a => String(a.id) === String(state.accountId));
      const old = document.getElementById('ml-compose-modal');
      if (old) old.remove();

      let toVal = '', ccVal = '', subjVal = '', initHtml = '', inReplyTo = '';
      if (opts.msg) {
        const orig = opts.msg;
        const quote = `<br><br><div style="border-left:2px solid #9ca3af;padding-left:10px;color:#64748b"><small>${escHtml(orig.date)} — ${escHtml(orig.from)}:</small><br>${orig.body_html ? U().sanitizeHtml(orig.body_html) : escHtml(orig.body_text).replace(/\n/g, '<br>')}</div>`;
        if (opts.mode === 'reply' || opts.mode === 'replyall') {
          toVal = extractEmailOnly(orig.reply_to || orig.from);
          if (opts.mode === 'replyall') {
            const others = [orig.to, orig.cc].filter(Boolean).join(', ')
              .split(/[,;]/).map(extractEmailOnly)
              .filter(e => e && e.toLowerCase() !== (acc?.email_address || '').toLowerCase() && e.toLowerCase() !== toVal.toLowerCase());
            ccVal = [...new Set(others)].join(', ');
          }
          subjVal = /^re:/i.test(orig.subject) ? orig.subject : ('Re: ' + orig.subject);
          inReplyTo = orig.message_id || '';
          initHtml = `<p></p>${quote}`;
        } else if (opts.mode === 'forward') {
          subjVal = /^(fwd|tr):/i.test(orig.subject) ? orig.subject : ('Fwd: ' + orig.subject);
          initHtml = `<p></p>${quote}`;
        }
      }
      if (acc && acc.signature && acc.signature.trim()) {
        initHtml = `<p></p><p>--<br>${escHtml(acc.signature).replace(/\n/g, '<br>')}</p>` + initHtml;
      }

      const pcFiles = [];
      const shareFiles = [];

      const modal = document.createElement('div');
      modal.id = 'ml-compose-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:780px;width:94vw;display:flex;flex-direction:column;gap:8px;max-height:88vh">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <h3 style="margin:0">✉️ ${mT('Compose Message', 'Nouveau message')}</h3>
            <small style="color:var(--win-muted)">${escHtml(acc?.email_address || '')}</small>
          </div>
          <input type="text" id="mc-to" value="${escHtml(toVal)}" placeholder="${mT('To (comma-separated)...', 'À (séparés par des virgules)...')}">
          <div style="display:flex;gap:6px">
            <input type="text" id="mc-cc" value="${escHtml(ccVal)}" placeholder="Cc" style="flex:1">
            <input type="text" id="mc-bcc" placeholder="Bcc / Cci" style="flex:1">
          </div>
          <input type="text" id="mc-subj" value="${escHtml(subjVal)}" placeholder="${mT('Subject', 'Objet')}">
          <div class="np-subbar" style="border:1px solid var(--win-border);border-radius:6px">
            <button type="button" class="cmd-btn" data-mc="bold"><b>B</b></button>
            <button type="button" class="cmd-btn" data-mc="italic"><i>I</i></button>
            <button type="button" class="cmd-btn" data-mc="underline"><u>U</u></button>
            <button type="button" class="cmd-btn" data-mc="insertUnorderedList">•</button>
            <button type="button" class="cmd-btn" data-mc="insertOrderedList">1.</button>
            <button type="button" class="cmd-btn" id="mc-link">🔗</button>
            <button type="button" class="cmd-btn" data-mc="removeFormat">🧹</button>
            <div class="cmd-sep"></div>
            <button type="button" class="cmd-btn" id="mc-att-pc">📎 ${mT('Attach PC', 'Joindre PC')}</button>
            <input type="file" id="mc-att-inp" multiple style="display:none">
            <button type="button" class="cmd-btn" id="mc-att-share">📁 ${mT('Attach from IsrBox', 'Joindre d\'IsrBox')}</button>
          </div>
          <div id="mc-att-list" style="display:flex;flex-wrap:wrap;gap:5px"></div>
          <div id="mc-body" contenteditable="true" style="min-height:240px;max-height:360px;overflow-y:auto;padding:12px;border-radius:6px;background:#fff;color:#111;border:1px solid var(--win-border);outline:none;line-height:1.55">${initHtml}</div>
          <div class="act-row" style="justify-content:space-between;margin-top:4px">
            <button type="button" class="btn-win sec" id="mc-draft">💾 ${mT('Save Draft', 'Brouillon')}</button>
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec" id="mc-cancel">${mT('Cancel', 'Annuler')}</button>
              <button type="button" class="btn-win" id="mc-send">📤 ${mT('Send', 'Envoyer')}</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);

      const attListEl = modal.querySelector('#mc-att-list');
      const bodyEl = modal.querySelector('#mc-body');

      function renderComposeAtts() {
        const chips = [];
        pcFiles.forEach((f, idx) => {
          chips.push(`<span class="tag">📎 ${escHtml(f.name)} <button type="button" class="mc-rm-pc" data-i="${idx}" style="background:none;border:none;color:inherit;cursor:pointer">×</button></span>`);
        });
        shareFiles.forEach((sf, idx) => {
          chips.push(`<span class="tag">📁 ${escHtml(sf.name)} <button type="button" class="mc-rm-sh" data-i="${idx}" style="background:none;border:none;color:inherit;cursor:pointer">×</button></span>`);
        });
        attListEl.innerHTML = chips.join('');
        attListEl.querySelectorAll('.mc-rm-pc').forEach(btn => btn.onclick = () => { pcFiles.splice(parseInt(btn.dataset.i, 10), 1); renderComposeAtts(); });
        attListEl.querySelectorAll('.mc-rm-sh').forEach(btn => btn.onclick = () => { shareFiles.splice(parseInt(btn.dataset.i, 10), 1); renderComposeAtts(); });
      }

      modal.querySelectorAll('[data-mc]').forEach(btn => btn.onclick = () => { bodyEl.focus(); document.execCommand(btn.dataset.mc, false, null); });
      modal.querySelector('#mc-link').onclick = () => {
        const u = (prompt('URL (https://...):', 'https://') || '').trim();
        if (/^(?:https?:\/\/|mailto:)/i.test(u)) { bodyEl.focus(); document.execCommand('createLink', false, u); }
      };

      const attInp = modal.querySelector('#mc-att-inp');
      modal.querySelector('#mc-att-pc').onclick = () => attInp.click();
      attInp.onchange = (e) => {
        for (const f of e.target.files) pcFiles.push(f);
        attInp.value = '';
        renderComposeAtts();
      };
      modal.querySelector('#mc-att-share').onclick = () => {
        U().openServerFileModal({
          mode: 'open',
          title: '📁 ' + mT('Attach file from IsrBox', 'Joindre un fichier depuis IsrBox'),
          initialShare: 'home',
          onConfirm: (sh, rel, name) => {
            shareFiles.push({ share: sh, rel, name });
            renderComposeAtts();
          }
        });
      };

      async function submitCompose(isDraft) {
        const sendBtn = modal.querySelector('#mc-send');
        const draftBtn = modal.querySelector('#mc-draft');
        sendBtn.disabled = draftBtn.disabled = true;
        const payload = {
          to: modal.querySelector('#mc-to').value.trim(),
          cc: modal.querySelector('#mc-cc').value.trim(),
          bcc: modal.querySelector('#mc-bcc').value.trim(),
          subject: modal.querySelector('#mc-subj').value.trim(),
          body_html: U().sanitizeHtml(bodyEl.innerHTML),
          body_text: bodyEl.innerText || '',
          in_reply_to: inReplyTo,
          share_attachments: shareFiles
        };
        const fd = new FormData();
        fd.append('csrf', CSRF_TOKEN);
        fd.append('action', isDraft ? 'save_draft' : 'send');
        fd.append('account_id', String(state.accountId));
        fd.append('payload', JSON.stringify(payload));
        pcFiles.forEach(f => fd.append('attachments[]', f));
        try {
          const r = await fetch('/api/mail.php', { method: 'POST', body: fd });
          const res = await r.json();
          if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
          modal.remove();
          showToast(isDraft ? mT('Draft saved!', 'Brouillon enregistré !') : mT('Message sent!', 'Message envoyé !'), 'ok');
          loadFolders();
        } catch (err) {
          showToast(mT('Network error', 'Erreur réseau'), 'err');
        } finally {
          sendBtn.disabled = draftBtn.disabled = false;
        }
      }

      modal.querySelector('#mc-send').onclick = () => submitCompose(false);
      modal.querySelector('#mc-draft').onclick = () => submitCompose(true);
      modal.querySelector('#mc-cancel').onclick = () => modal.remove();
    }

    // Account Manager Modal (Presets + Add/Edit/Delete + Connection Test)
    function openAccountModal(editAcc = null) {
      const old = document.getElementById('ml-acc-modal');
      if (old) old.remove();

      const a = editAcc || { label: '', email_address: '', imap_host: '', imap_port: 993, imap_security: 'ssl', smtp_host: '', smtp_port: 465, smtp_security: 'ssl', login_user: '', signature: '', allow_self_signed: 0 };

      const modal = document.createElement('div');
      modal.id = 'ml-acc-modal';
      modal.className = 'win-modal-bg open';
      modal.innerHTML = `
        <div class="win-modal" style="max-width:640px;width:94vw;max-height:88vh;overflow-y:auto">
          <h3>⚙️ ${mT('Mail Accounts (IMAP / SMTP)', 'Comptes Mail (IMAP / SMTP)')}</h3>
          ${state.accounts.length ? `
            <div style="display:flex;flex-direction:column;gap:4px;margin-bottom:12px">
              ${state.accounts.map(x => `
                <div style="display:flex;align-items:center;justify-content:space-between;padding:6px 10px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.82rem">
                  <span><strong>${escHtml(x.label)}</strong> — ${escHtml(x.email_address)}</span>
                  <div class="win-cmd-group">
                    <button type="button" class="cmd-btn ma-edit" data-id="${x.id}">✏️</button>
                    <button type="button" class="cmd-btn ma-del" data-id="${x.id}">🗑️</button>
                  </div>
                </div>`).join('')}
            </div>` : ''}
          <div style="font-weight:700;font-size:.84rem;margin-bottom:6px">${a.id ? mT('Edit account', 'Modifier le compte') : mT('Add new account', 'Ajouter un compte')}</div>
          <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">
            ${Object.entries(MAIL_PRESETS).map(([k, p]) => `<button type="button" class="preset-btn ma-pre" data-pk="${k}">${escHtml(p.label)}</button>`).join('')}
          </div>
          <div id="ma-hint" style="display:none;font-size:.76rem;color:#fcd34d;margin-bottom:8px;padding:6px 8px;border-radius:5px;background:rgba(245,158,11,0.16);border:1px solid #f59e0b"></div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
            <label class="ep-fld">${mT('Display Name / Label', 'Nom affiché')}<input type="text" id="ma-lbl" value="${escHtml(a.label)}"></label>
            <label class="ep-fld">${mT('Email Address', 'Adresse email')}<input type="email" id="ma-email" value="${escHtml(a.email_address)}" required></label>
            <label class="ep-fld">${mT('Login Username', 'Identifiant (souvent l\'email)')}<input type="text" id="ma-user" value="${escHtml(a.login_user)}"></label>
            <label class="ep-fld">${mT('Password / App Password', 'Mot de passe / App Password')}<input type="password" id="ma-pass" placeholder="${a.id ? mT('(unchanged)', '(inchangé)') : ''}"></label>
            <label class="ep-fld">IMAP Host<input type="text" id="ma-ihost" value="${escHtml(a.imap_host)}" placeholder="imap.example.com"></label>
            <div style="display:flex;gap:4px">
              <label class="ep-fld" style="flex:1">IMAP Port<input type="number" id="ma-iport" value="${a.imap_port || 993}"></label>
              <label class="ep-fld" style="flex:1">IMAP TLS<select id="ma-isec"><option value="ssl" ${a.imap_security === 'ssl' ? 'selected' : ''}>SSL/TLS</option><option value="starttls" ${a.imap_security === 'starttls' ? 'selected' : ''}>STARTTLS</option><option value="none" ${a.imap_security === 'none' ? 'selected' : ''}>None</option></select></label>
            </div>
            <label class="ep-fld">SMTP Host<input type="text" id="ma-shost" value="${escHtml(a.smtp_host)}" placeholder="smtp.example.com"></label>
            <div style="display:flex;gap:4px">
              <label class="ep-fld" style="flex:1">SMTP Port<input type="number" id="ma-sport" value="${a.smtp_port || 465}"></label>
              <label class="ep-fld" style="flex:1">SMTP TLS<select id="ma-ssec"><option value="ssl" ${a.smtp_security === 'ssl' ? 'selected' : ''}>SSL/TLS</option><option value="starttls" ${a.smtp_security === 'starttls' ? 'selected' : ''}>STARTTLS</option><option value="none" ${a.smtp_security === 'none' ? 'selected' : ''}>None</option></select></label>
            </div>
          </div>
          <label class="ep-fld" style="margin-bottom:8px">${mT('Signature', 'Signature')}<textarea id="ma-sig" rows="2">${escHtml(a.signature || '')}</textarea></label>
          <label style="display:flex;align-items:center;gap:6px;font-size:.78rem;margin-bottom:10px"><input type="checkbox" id="ma-ss" ${a.allow_self_signed ? 'checked' : ''}> ${mT('Allow self-signed SSL certificate (local / self-hosted mail servers)', 'Autoriser les certificats SSL auto-signés (serveurs auto-hébergés)')}</label>
          <div class="act-row" style="justify-content:space-between">
            <button type="button" class="btn-win sec" id="ma-test">🔌 ${mT('Test connection', 'Tester la connexion')}</button>
            <div class="win-cmd-group">
              <button type="button" class="btn-win sec" id="ma-close">${mT('Close', 'Fermer')}</button>
              <button type="button" class="btn-win" id="ma-save">💾 ${mT('Save account', 'Enregistrer')}</button>
            </div>
          </div>
        </div>
      `;
      modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
      document.body.appendChild(modal);

      function collectPayload() {
        return {
          id: a.id || null,
          label: modal.querySelector('#ma-lbl').value.trim(),
          email_address: modal.querySelector('#ma-email').value.trim(),
          login_user: modal.querySelector('#ma-user').value.trim() || modal.querySelector('#ma-email').value.trim(),
          password: modal.querySelector('#ma-pass').value,
          imap_host: modal.querySelector('#ma-ihost').value.trim(),
          imap_port: parseInt(modal.querySelector('#ma-iport').value, 10) || 993,
          imap_security: modal.querySelector('#ma-isec').value,
          smtp_host: modal.querySelector('#ma-shost').value.trim(),
          smtp_port: parseInt(modal.querySelector('#ma-sport').value, 10) || 465,
          smtp_security: modal.querySelector('#ma-ssec').value,
          signature: modal.querySelector('#ma-sig').value,
          allow_self_signed: modal.querySelector('#ma-ss').checked
        };
      }

      modal.querySelectorAll('.ma-pre').forEach(btn => btn.onclick = () => {
        const p = MAIL_PRESETS[btn.dataset.pk];
        if (!p) return;
        modal.querySelector('#ma-ihost').value = p.imap_host;
        modal.querySelector('#ma-iport').value = p.imap_port;
        modal.querySelector('#ma-isec').value = p.imap_security;
        modal.querySelector('#ma-shost').value = p.smtp_host;
        modal.querySelector('#ma-sport').value = p.smtp_port;
        modal.querySelector('#ma-ssec').value = p.smtp_security;
        const hintEl = modal.querySelector('#ma-hint');
        if (p.hint) { hintEl.textContent = '💡 ' + p.hint; hintEl.style.display = 'block'; }
        else hintEl.style.display = 'none';
      });
      modal.querySelectorAll('.ma-edit').forEach(btn => btn.onclick = () => {
        const found = state.accounts.find(x => String(x.id) === btn.dataset.id);
        if (found) openAccountModal(found);
      });
      modal.querySelectorAll('.ma-del').forEach(btn => btn.onclick = async () => {
        if (!confirm(mT('Remove this mail account from IsrBox?', 'Supprimer ce compte mail d\'IsrBox ?'))) return;
        const res = await mailApi('account_delete', { account_id: btn.dataset.id });
        if (res.ok) { modal.remove(); showToast(mT('Account removed', 'Compte supprimé'), 'ok'); loadAccounts(); }
        else showToast(res.error || 'Error', 'err');
      });
      modal.querySelector('#ma-test').onclick = async () => {
        const btn = modal.querySelector('#ma-test');
        btn.disabled = true; btn.textContent = '⏳...';
        const res = await mailApi('account_test', { payload: JSON.stringify(collectPayload()) });
        btn.disabled = false; btn.textContent = '🔌 ' + mT('Test connection', 'Tester la connexion');
        if (res.ok) showToast(mT('IMAP & SMTP connection OK!', 'Connexion IMAP & SMTP réussie !'), 'ok');
        else showToast(res.error || 'Connection failed', 'err');
      };
      modal.querySelector('#ma-save').onclick = async () => {
        const res = await mailApi('account_save', { payload: JSON.stringify(collectPayload()) });
        if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
        state.accountId = res.id;
        modal.remove();
        showToast(mT('Account saved!', 'Compte enregistré !'), 'ok');
        loadAccounts();
      };
      modal.querySelector('#ma-close').onclick = () => modal.remove();
    }

    // Bind main toolbar & list actions
    b.querySelector('.ml-compose-btn').onclick = () => openComposeModal();
    b.querySelector('.ml-acc-mgr').onclick = () => openAccountModal();
    b.querySelector('.ml-refresh').onclick = async () => { await loadFolders(); await loadMessages(); };
    accSel.onchange = async () => {
      state.accountId = accSel.value || null;
      state.folder = 'INBOX'; state.page = 1; state.currentMsg = null;
      renderReader();
      if (state.accountId) { await loadFolders(); await loadMessages(); }
    };
    b.querySelector('.ml-search-go').onclick = () => { state.query = searchIn.value.trim(); state.page = 1; loadMessages(); };
    searchIn.onkeydown = (e) => { if (e.key === 'Enter') { state.query = searchIn.value.trim(); state.page = 1; loadMessages(); } };
    b.querySelectorAll('.ml-flt').forEach(btn => btn.onclick = () => {
      state.filter = btn.dataset.f; state.page = 1;
      b.querySelectorAll('.ml-flt').forEach(x => x.classList.toggle('primary', x === btn));
      loadMessages();
    });
    selAllCb.onchange = () => {
      state.selectedUids.clear();
      if (selAllCb.checked) state.messages.forEach(m => state.selectedUids.add(m.uid));
      renderMessages();
    };
    b.querySelectorAll('.ml-bulk').forEach(btn => btn.onclick = async () => {
      const uids = Array.from(state.selectedUids).join(',');
      if (!uids) return;
      const op = btn.dataset.op;
      let target = '';
      if (op === 'move') {
        const names = state.folders.map(f => f.name).join(', ');
        target = (prompt(mT(`Destination folder (${names}):`, `Dossier de destination (${names}) :`), '') || '').trim();
        if (!target) return;
      }
      const res = await mailApi('message_action', { account_id: state.accountId, folder: state.folder, uids, op, target_folder: target });
      if (res.ok) {
        if (op === 'delete' || op === 'move') { state.currentMsg = null; renderReader(); }
        await loadFolders(); await loadMessages();
      } else showToast(res.error || 'Error', 'err');
    });
    b.querySelector('.ml-prev-p').onclick = () => { if (state.page > 1) { state.page--; loadMessages(); } };
    b.querySelector('.ml-next-p').onclick = () => { if (state.page * state.limit < state.total) { state.page++; loadMessages(); } };
    b.querySelector('.ml-new-folder').onclick = async () => {
      if (!state.accountId) return;
      const fname = (prompt(mT('New folder name:', 'Nom du nouveau dossier :')) || '').trim();
      if (!fname) return;
      const res = await mailApi('folder_create', { account_id: state.accountId, folder_name: fname });
      if (res.ok) { state.folders = res.folders || state.folders; renderFolders(); showToast(mT('Folder created!', 'Dossier créé !'), 'ok'); }
      else showToast(res.error || 'Error', 'err');
    };

    // Background refresh every 60s when window is open
    const pollTimer = setInterval(() => {
      if (!meta.el || !meta.el.isConnected || !state.accountId || state.busy) return;
      loadFolders();
    }, 60000);
    meta.cleanups.push(() => clearInterval(pollTimer));

    loadAccounts();
    return meta;
  }

  window.openMailWindow = openMailWindow;
})();
