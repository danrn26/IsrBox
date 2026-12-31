/* IsrBox Contacts Pro Suite — Rich Profiles, Photo Crop, Multi-Phone/Email, QR vCard, Dedup/Merge, CSV/VCF, Email History, AI Extract, Shared Directory & 2-Way External + Built-in CardDAV Sync */
(function () {
  const U = () => window.EditorUtils;
  const mT = (en, fr, es) => (window.EditorUtils ? window.EditorUtils.t(en, fr, es) : fr || en);

  const CARDDAV_PRESETS = {
    nextcloud: { label: 'Nextcloud / ownCloud', url: 'https://cloud.example.com/remote.php/dav', hint: mT('Use your Nextcloud URL + /remote.php/dav and an App Password.', 'URL Nextcloud + /remote.php/dav avec un mot de passe d\'application.') },
    icloud: { label: 'Apple iCloud', url: 'https://contacts.icloud.com', hint: mT('Use your Apple ID email and an Apple App-Specific Password.', 'Utilisez votre identifiant Apple et un mot de passe spécifique d\'application.') },
    infomaniak: { label: 'Infomaniak', url: 'https://sync.infomaniak.com', hint: mT('Use your Infomaniak email and app password.', 'Utilisez votre email Infomaniak et un mot de passe d\'application.') },
    fastmail: { label: 'Fastmail', url: 'https://carddav.fastmail.com', hint: mT('Requires a Fastmail App Password with CardDAV access.', 'Nécessite un mot de passe d\'application Fastmail avec accès CardDAV.') },
    baikal: { label: 'Baïkal / Radicale', url: 'https://dav.example.com/dav.php', hint: mT('Enter your Baïkal (/dav.php) or Radicale root URL.', 'Saisissez l\'URL racine Baïkal (/dav.php) ou Radicale.') },
    synology: { label: 'Synology Contacts', url: 'https://nas.example.com:5001/carddav', hint: '' },
    custom: { label: 'CardDAV Personnalisé', url: 'https://', hint: mT('Auto-discovers addressbook via PROPFIND or paste direct addressbook URL.', 'Découverte auto via PROPFIND ou collez directement l\'URL du carnet.') }
  };

  function avatarHtml(c, size = 36) {
    const bg = escHtml(c.avatar_color || '#38bdf8');
    if (c.photo_data) {
      return `<img src="${escHtml(c.photo_data)}" class="ct-avatar-img" style="width:${size}px;height:${size}px" alt="">`;
    }
    const init = (c.name || c.email || c.phone || '?')[0].toUpperCase();
    return `<div class="ml-avatar" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.42)}px;background:${bg};color:#fff;flex-shrink:0">${escHtml(init)}</div>`;
  }

  function resizeImageToDataUrl(file, maxSide = 220) {
    return new Promise((resolve, reject) => {
      const rd = new FileReader();
      rd.onerror = reject;
      rd.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = () => {
          const side = Math.min(img.width, img.height);
          const sx = (img.width - side) / 2;
          const sy = (img.height - side) / 2;
          const canvas = document.createElement('canvas');
          canvas.width = maxSide;
          canvas.height = maxSide;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, sx, sy, side, side, 0, 0, maxSide, maxSide);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = rd.result;
      };
      rd.readAsDataURL(file);
    });
  }

  function getUpcomingBirthdays(contacts) {
    const now = new Date();
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const out = [];
    (contacts || []).forEach(c => {
      const m = String(c.birthday || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return;
      const by = parseInt(m[1], 10), mo = parseInt(m[2], 10) - 1, dy = parseInt(m[3], 10);
      let next = new Date(now.getFullYear(), mo, dy);
      if (next < todayStart) next = new Date(now.getFullYear() + 1, mo, dy);
      const days = Math.round((next - todayStart) / 86400000);
      if (days <= 45) {
        const age = next.getFullYear() - by;
        out.push({ contact: c, days, age: (age > 0 && age < 130) ? age : null, dateLabel: `${String(dy).padStart(2, '0')}/${String(mo + 1).padStart(2, '0')}` });
      }
    });
    out.sort((a, b) => a.days - b.days);
    return out.slice(0, 6);
  }

  function exportContactsVcfRich(contacts) {
    const esc = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
    return (contacts || []).map(c => {
      const emails = (c.emails && c.emails.length) ? c.emails : (c.email ? [{ label: 'INTERNET', value: c.email }] : []);
      const phones = (c.phones && c.phones.length) ? c.phones : (c.phone ? [{ label: 'CELL', value: c.phone }] : []);
      const lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `UID:${c.uid || ('isrbox-' + c.id + '@local')}`,
        `FN:${esc(c.name)}`,
        `N:${esc(c.last_name || '')};${esc(c.first_name || '')};;;`,
        c.nickname ? `NICKNAME:${esc(c.nickname)}` : '',
        c.company ? `ORG:${esc(c.company)}` : '',
        c.job_title ? `TITLE:${esc(c.job_title)}` : '',
        ...emails.map(e => `EMAIL;TYPE=${(e.label || 'INTERNET').toUpperCase().replace(/[^A-Z0-9]/g, '')}:${e.value}`),
        ...phones.map(p => `TEL;TYPE=${(p.label || 'CELL').toUpperCase().replace(/[^A-Z0-9]/g, '')}:${p.value}`),
        (c.address_street || c.address_city || c.address_zip || c.address_country)
          ? `ADR;TYPE=HOME:;;${esc(c.address_street)};${esc(c.address_city)};;${esc(c.address_zip)};${esc(c.address_country)}` : '',
        c.birthday ? `BDAY:${c.birthday}` : '',
        c.website ? `URL:${c.website}` : '',
        c.category ? `CATEGORIES:${c.category}` : '',
        c.notes ? `NOTE:${esc(c.notes)}` : '',
      ];
      if (c.photo_data && /^data:image\/(jpeg|jpg|png);base64,/.test(c.photo_data)) {
        const [, fmt, b64] = c.photo_data.match(/^data:image\/(jpeg|jpg|png);base64,(.+)$/);
        lines.push(`PHOTO;ENCODING=b;TYPE=${fmt.toUpperCase() === 'PNG' ? 'PNG' : 'JPEG'}:${b64}`);
      }
      lines.push('END:VCARD');
      return lines.filter(Boolean).join('\r\n');
    }).join('\r\n');
  }

  function exportContactsCsv(contacts) {
    const q = (v) => '"' + String(v || '').replace(/"/g, '""') + '"';
    const header = ['Name', 'First Name', 'Last Name', 'Nickname', 'Job Title', 'Company', 'E-mail 1 - Value', 'E-mail 2 - Value', 'Phone 1 - Value', 'Phone 2 - Value', 'Address 1 - Street', 'Address 1 - Postal Code', 'Address 1 - City', 'Address 1 - Country', 'Website 1 - Value', 'Birthday', 'Group Membership', 'Notes'];
    const rows = (contacts || []).map(c => {
      const em = (c.emails && c.emails.length) ? c.emails : (c.email ? [{ value: c.email }] : []);
      const ph = (c.phones && c.phones.length) ? c.phones : (c.phone ? [{ value: c.phone }] : []);
      return [
        c.name, c.first_name, c.last_name, c.nickname, c.job_title, c.company,
        em[0]?.value || '', em[1]?.value || '', ph[0]?.value || '', ph[1]?.value || '',
        c.address_street, c.address_zip, c.address_city, c.address_country,
        c.website, c.birthday, c.category, c.notes
      ].map(q).join(',');
    });
    return '\uFEFF' + [header.map(q).join(','), ...rows].join('\r\n');
  }

  function parseVcfRich(text) {
    const unfolded = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '');
    const out = [];
    unfolded.split(/BEGIN:VCARD/i).slice(1).forEach(blk => {
      const ct = { name: '', first_name: '', last_name: '', nickname: '', job_title: '', company: '', emails: [], phones: [], category: '', birthday: '', address_street: '', address_zip: '', address_city: '', address_country: '', website: '', notes: '', photo_data: '' };
      blk.split('\n').forEach(line => {
        const idx = line.indexOf(':');
        if (idx < 1) return;
        const lhs = line.slice(0, idx), val = line.slice(idx + 1).trim();
        const parts = lhs.split(';');
        const prop = parts[0].split('.').pop().toUpperCase().trim();
        const params = parts.slice(1).join(';').toUpperCase();
        const unesc = (s) => s.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\');
        if (prop === 'FN') ct.name = unesc(val);
        else if (prop === 'N') { const p = val.split(';'); ct.last_name = unesc(p[0] || ''); ct.first_name = unesc(p[1] || ''); }
        else if (prop === 'NICKNAME') ct.nickname = unesc(val);
        else if (prop === 'ORG') ct.company = unesc(val.split(';')[0] || '');
        else if (prop === 'TITLE') ct.job_title = unesc(val);
        else if (prop === 'EMAIL' && val) ct.emails.push({ label: (params.match(/TYPE=([^;,]+)/)?.[1] || 'Principal'), value: val });
        else if (prop === 'TEL' && val) ct.phones.push({ label: (params.match(/TYPE=([^;,]+)/)?.[1] || 'Mobile'), value: val });
        else if (prop === 'ADR') { const p = val.split(';'); ct.address_street = unesc(p[2] || ''); ct.address_city = unesc(p[3] || ''); ct.address_zip = unesc(p[5] || ''); ct.address_country = unesc(p[6] || ''); }
        else if (prop === 'BDAY') { const m = val.match(/(\d{4})-?(\d{2})-?(\d{2})/); if (m) ct.birthday = `${m[1]}-${m[2]}-${m[3]}`; }
        else if (prop === 'URL' && !ct.website) ct.website = val;
        else if (prop === 'CATEGORIES') ct.category = unesc(val);
        else if (prop === 'NOTE') ct.notes = unesc(val);
        else if (prop === 'PHOTO' && val.length < 320000) {
          if (val.startsWith('data:image/')) ct.photo_data = val;
          else if (/ENCODING=B|BASE64/.test(params)) {
            const fmt = /PNG/.test(params) ? 'png' : 'jpeg';
            ct.photo_data = `data:image/${fmt};base64,${val.replace(/\s+/g, '')}`;
          }
        }
      });
      if (!ct.name) ct.name = `${ct.first_name} ${ct.last_name}`.trim();
      if (ct.name || ct.emails.length || ct.phones.length) out.push(ct);
    });
    return out;
  }

  /* ==================== CARDDAV SYNC MODAL (EXTERNAL + BUILT-IN SERVER) ==================== */
  async function openCardDavModal(ctx) {
    const old = document.getElementById('ml-cdav-modal');
    if (old) old.remove();

    let tab = 'external';
    let cdavAccounts = [];
    let curEdit = null;
    const loadCdav = async () => {
      const r = await ctx.mailApi('carddav_accounts');
      if (r.ok) cdavAccounts = r.accounts || [];
    };
    await loadCdav();

    const modal = document.createElement('div');
    modal.id = 'ml-cdav-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:740px;width:95vw;max-height:88vh;display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <h3 style="margin:0">🔄 ${mT('CardDAV Contact Synchronization', 'Synchronisation Contacts CardDAV')}</h3>
          <button type="button" class="btn-win sec" id="cdav-x">✖</button>
        </div>
        <div style="display:flex;gap:6px;border-bottom:1px solid var(--win-border);padding-bottom:8px">
          <button type="button" class="cmd-btn cdav-tab" data-t="external">🌐 ${mT('External CardDAV Servers', 'Serveurs CardDAV externes')}</button>
          <button type="button" class="cmd-btn cdav-tab" data-t="server">📱 ${mT('Connect Phone to IsrBox', 'Connecter mon téléphone à IsrBox')}</button>
        </div>
        <div id="cdav-body" style="flex:1;overflow-y:auto;padding-right:2px"></div>
      </div>`;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#cdav-x').onclick = () => modal.remove();
    document.body.appendChild(modal);

    const bodyEl = modal.querySelector('#cdav-body');

    function renderTab() {
      modal.querySelectorAll('.cdav-tab').forEach(b => b.classList.toggle('primary', b.dataset.t === tab));
      if (tab === 'external') {
        const a = curEdit || { label: '', color: '#38bdf8', server_url: '', addressbook_url: '', login_user: '', sync_mode: 'both', allow_self_signed: 0 };
        bodyEl.innerHTML = `
          ${cdavAccounts.length ? `
            <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:12px">
              ${cdavAccounts.map(x => `
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg);font-size:.81rem">
                  <div style="min-width:0;flex:1">
                    <div style="display:flex;align-items:center;gap:6px">
                      <span class="ml-tag-dot" style="background:${escHtml(x.color || '#38bdf8')}"></span>
                      <strong>${escHtml(x.label)}</strong>
                      <span class="ml-count-pill">${escHtml(x.sync_mode)}</span>
                      ${x.last_status === 'ok' ? '<span style="color:#4ade80;font-size:.72rem">✓ OK</span>' : (x.last_status === 'error' ? `<span style="color:#f87171;font-size:.72rem" title="${escHtml(x.last_error)}">⚠️ Erreur</span>` : '')}
                    </div>
                    <div style="font-size:.72rem;color:var(--win-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(x.addressbook_url || x.server_url)} ${x.last_sync_at ? '· ' + escHtml(x.last_sync_at) : ''}</div>
                  </div>
                  <div class="win-cmd-group">
                    <button type="button" class="cmd-btn primary cd-sync" data-id="${x.id}">🔄 ${mT('Sync', 'Sync')}</button>
                    <button type="button" class="cmd-btn cd-edit" data-id="${x.id}">✏️</button>
                    <button type="button" class="cmd-btn cd-del" data-id="${x.id}">🗑️</button>
                  </div>
                </div>`).join('')}
            </div>` : ''}
          <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
              <strong style="font-size:.84rem">${a.id ? mT('Edit CardDAV server', 'Modifier le serveur CardDAV') : mT('Connect external CardDAV server', 'Connecter un serveur CardDAV externe')}</strong>
              ${a.id ? `<button type="button" class="cmd-btn" id="cd-new">+ ${mT('New', 'Nouveau')}</button>` : ''}
            </div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:8px">
              ${Object.entries(CARDDAV_PRESETS).map(([k, p]) => `<button type="button" class="preset-btn cd-pre" data-pk="${k}">${escHtml(p.label)}</button>`).join('')}
            </div>
            <div id="cd-hint" style="display:none;font-size:.75rem;color:#fcd34d;margin-bottom:8px;padding:6px 8px;border-radius:5px;background:rgba(245,158,11,0.16);border:1px solid #f59e0b"></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px">
              <label class="ep-fld">
                <span>${mT('Label & Color', 'Libellé & Couleur')}</span>
                <div style="display:flex;gap:5px">
                  <input type="color" id="cd-col" value="${escHtml(a.color || '#38bdf8')}" style="width:36px;height:30px;padding:2px">
                  <input type="text" id="cd-lbl" value="${escHtml(a.label)}" placeholder="Ex: Nextcloud, iCloud..." style="flex:1">
                </div>
              </label>
              <label class="ep-fld">${mT('Sync direction', 'Sens de synchronisation')}
                <select id="cd-mode">
                  <option value="both" ${a.sync_mode === 'both' ? 'selected' : ''}>🔄 ${mT('2-Way (Pull & Push)', 'Bidirectionnelle (Import + Export)')}</option>
                  <option value="pull" ${a.sync_mode === 'pull' ? 'selected' : ''}>⬇️ ${mT('Pull only (Read remote)', 'Importer uniquement')}</option>
                  <option value="push" ${a.sync_mode === 'push' ? 'selected' : ''}>⬆️ ${mT('Push only (Send local)', 'Exporter uniquement')}</option>
                </select>
              </label>
              <label class="ep-fld" style="grid-column:1 / -1">${mT('CardDAV Server URL', 'URL du serveur CardDAV')}<input type="url" id="cd-url" value="${escHtml(a.server_url)}" placeholder="https://cloud.exemple.fr/remote.php/dav"></label>
              <label class="ep-fld" style="grid-column:1 / -1">${mT('Direct Addressbook URL (optional — auto-discovered)', 'URL directe du carnet (optionnel — auto-détectée)')}<input type="url" id="cd-aburl" value="${escHtml(a.addressbook_url || '')}" placeholder="Laisser vide pour découverte automatique"></label>
              <label class="ep-fld">${mT('Username', 'Identifiant')}<input type="text" id="cd-user" value="${escHtml(a.login_user || '')}"></label>
              <label class="ep-fld">${mT('Password / App Password', 'Mot de passe / App Password')}<input type="password" id="cd-pass" placeholder="${a.id ? mT('(unchanged)', '(inchangé)') : ''}"></label>
            </div>
            <label style="display:flex;align-items:center;gap:6px;font-size:.78rem;margin-bottom:10px"><input type="checkbox" id="cd-ss" ${a.allow_self_signed ? 'checked' : ''}> ${mT('Allow self-signed SSL certificate', 'Autoriser les certificats SSL auto-signés')}</label>
            <div class="act-row" style="justify-content:space-between">
              <button type="button" class="btn-win sec" id="cd-test">🔌 ${mT('Test & Discover', 'Tester & Détecter')}</button>
              <button type="button" class="btn-win" id="cd-save">💾 ${mT('Save Server', 'Enregistrer')}</button>
            </div>
          </div>`;

        const collect = () => ({
          id: a.id || null,
          label: bodyEl.querySelector('#cd-lbl').value.trim(),
          color: bodyEl.querySelector('#cd-col').value,
          server_url: bodyEl.querySelector('#cd-url').value.trim(),
          addressbook_url: bodyEl.querySelector('#cd-aburl').value.trim(),
          login_user: bodyEl.querySelector('#cd-user').value.trim(),
          password: bodyEl.querySelector('#cd-pass').value,
          sync_mode: bodyEl.querySelector('#cd-mode').value,
          allow_self_signed: bodyEl.querySelector('#cd-ss').checked
        });

        const newBtn = bodyEl.querySelector('#cd-new');
        if (newBtn) newBtn.onclick = () => { curEdit = null; renderTab(); };
        bodyEl.querySelectorAll('.cd-pre').forEach(btn => btn.onclick = () => {
          const p = CARDDAV_PRESETS[btn.dataset.pk]; if (!p) return;
          bodyEl.querySelector('#cd-url').value = p.url;
          if (!bodyEl.querySelector('#cd-lbl').value.trim()) bodyEl.querySelector('#cd-lbl').value = p.label;
          const h = bodyEl.querySelector('#cd-hint');
          if (p.hint) { h.textContent = '💡 ' + p.hint; h.style.display = 'block'; } else h.style.display = 'none';
        });
        bodyEl.querySelectorAll('.cd-edit').forEach(btn => btn.onclick = () => { curEdit = cdavAccounts.find(x => String(x.id) === btn.dataset.id) || null; renderTab(); });
        bodyEl.querySelectorAll('.cd-del').forEach(btn => btn.onclick = async () => {
          if (!confirm(mT('Disconnect this CardDAV server?', 'Supprimer ce serveur CardDAV ?'))) return;
          const delCts = confirm(mT('Also delete synced contacts from this server?\n(Cancel = keep contacts locally)', 'Supprimer aussi les contacts importés de ce serveur ?\n(Annuler = conserver les contacts en local)'));
          const r = await ctx.mailApi('carddav_delete', { account_id: btn.dataset.id, delete_contacts: delCts ? '1' : '0' });
          if (r.ok) { curEdit = null; await loadCdav(); await ctx.reloadContacts(); renderTab(); showToast(mT('CardDAV account removed', 'Serveur CardDAV supprimé'), 'ok'); }
        });
        bodyEl.querySelectorAll('.cd-sync').forEach(btn => btn.onclick = async () => {
          btn.disabled = true; btn.textContent = '⏳...';
          const r = await ctx.mailApi('carddav_sync', { account_id: btn.dataset.id });
          await loadCdav(); await ctx.reloadContacts(); renderTab();
          if (r.ok) showToast(mT(`Synced! +${r.pulled} new, ${r.updated} updated, ${r.pushed} pushed`, `Synchro OK ! +${r.pulled} nouveaux, ${r.updated} mis à jour, ${r.pushed} envoyés`), 'ok');
          else showToast(r.error || 'Sync failed', 'err');
        });
        bodyEl.querySelector('#cd-test').onclick = async () => {
          const btn = bodyEl.querySelector('#cd-test');
          btn.disabled = true; btn.textContent = '⏳...';
          const r = await ctx.mailApi('carddav_test', { payload: JSON.stringify(collect()) });
          btn.disabled = false; btn.textContent = '🔌 ' + mT('Test & Discover', 'Tester & Détecter');
          if (r.ok) {
            if (r.addressbook_url) bodyEl.querySelector('#cd-aburl').value = r.addressbook_url;
            showToast(mT('CardDAV connected! Addressbook discovered.', 'CardDAV connecté ! Carnet détecté.'), 'ok');
          } else showToast(r.error || 'Connection failed', 'err');
        };
        bodyEl.querySelector('#cd-save').onclick = async () => {
          const r = await ctx.mailApi('carddav_save', { payload: JSON.stringify(collect()) });
          if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
          curEdit = null; await loadCdav(); renderTab();
          showToast(mT('CardDAV server saved!', 'Serveur CardDAV enregistré !'), 'ok');
        };
      } else {
        const userName = (typeof CUR_USER !== 'undefined' ? CUR_USER : 'user');
        const baseUrl = `${window.location.origin}/api/carddav.php/`;
        const directBook = `${window.location.origin}/api/carddav.php/addressbooks/${encodeURIComponent(userName)}/contacts/`;
        bodyEl.innerHTML = `
          <div style="display:flex;flex-direction:column;gap:12px;font-size:.83rem">
            <div style="padding:12px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
              <strong>📱 ${mT('IsrBox Built-in CardDAV Server', 'Serveur CardDAV intégré IsrBox')}</strong>
              <p style="margin:6px 0;color:var(--win-muted)">${mT('Synchronize your IsrBox contacts directly with iOS, Android (DAVx5), macOS Contacts or Thunderbird using your IsrBox username & password.', 'Synchronisez vos contacts IsrBox directement sur iPhone, Android (DAVx5), macOS Contacts ou Thunderbird avec vos identifiants IsrBox.')}</p>
              <label class="ep-fld" style="margin-bottom:8px">${mT('Discovery URL (iOS / DAVx5 / Thunderbird)', 'URL de découverte (iOS / DAVx5 / Thunderbird)')}
                <div style="display:flex;gap:5px">
                  <input type="text" readonly value="${escHtml(baseUrl)}" style="flex:1;font-family:monospace">
                  <button type="button" class="cmd-btn primary cd-copy" data-v="${escHtml(baseUrl)}">📋 ${mT('Copy', 'Copier')}</button>
                </div>
              </label>
              <label class="ep-fld" style="margin-bottom:8px">${mT('Direct Addressbook URL', 'URL directe du carnet')}
                <div style="display:flex;gap:5px">
                  <input type="text" readonly value="${escHtml(directBook)}" style="flex:1;font-family:monospace">
                  <button type="button" class="cmd-btn cd-copy" data-v="${escHtml(directBook)}">📋 ${mT('Copy', 'Copier')}</button>
                </div>
              </label>
              <div><strong>${mT('Username:', 'Identifiant :')}</strong> <code>${escHtml(userName)}</code> · <strong>${mT('Password:', 'Mot de passe :')}</strong> ${mT('Your IsrBox login password', 'Votre mot de passe IsrBox')}</div>
            </div>
            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:.76rem">
              <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)"><strong>🍎 iPhone / iPad</strong><br>Réglages → Contacts → Comptes → Ajouter → Autre → Compte CardDAV → collez l'URL.</div>
              <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)"><strong>🤖 Android (DAVx5)</strong><br>Ouvrez DAVx5 → ➕ → « Connexion avec URL et identifiant » → collez l'URL.</div>
              <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)"><strong>🦊 Thunderbird</strong><br>Carnet d'adresses → Nouveau carnet CardDAV → collez l'URL directe.</div>
            </div>
          </div>`;
        bodyEl.querySelectorAll('.cd-copy').forEach(btn => btn.onclick = () => {
          navigator.clipboard?.writeText(btn.dataset.v).then(() => showToast(mT('Copied!', 'Copié !'), 'ok'));
        });
      }
    }

    modal.querySelectorAll('.cdav-tab').forEach(b => b.onclick = () => { tab = b.dataset.t; renderTab(); });
    renderTab();
  }

  /* ==================== DUPLICATES & MERGE MODAL ==================== */
  async function openDuplicatesModal(ctx) {
    const res = await ctx.mailApi('contacts_duplicates');
    if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
    const groups = res.groups || [];
    if (!groups.length) { showToast(mT('No duplicates found! Your addressbook is clean.', 'Aucun doublon détecté ! Votre carnet est propre.'), 'ok'); return; }

    const old = document.getElementById('ml-dup-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'ml-dup-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:680px;width:94vw;max-height:86vh;display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3 style="margin:0">🧹 ${mT('Duplicate Contacts', 'Doublons détectés')} (${groups.length})</h3>
          <div class="win-cmd-group">
            <button type="button" class="btn-win" id="dup-all">🔀 ${mT('Merge All', 'Tout fusionner')}</button>
            <button type="button" class="btn-win sec" id="dup-x">✖</button>
          </div>
        </div>
        <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:8px">
          ${groups.map((g, idx) => `
            <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-bg)">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <span style="font-size:.78rem;color:var(--win-accent);font-weight:700">${escHtml(g.reason)}</span>
                <button type="button" class="cmd-btn primary dup-merge-one" data-idx="${idx}">🔀 ${mT('Merge', 'Fusionner')} (${g.contacts.length})</button>
              </div>
              <div style="display:flex;flex-direction:column;gap:4px;font-size:.78rem">
                ${g.contacts.map(c => `<div>• <strong>${escHtml(c.name)}</strong> — ${escHtml(c.email || '')} ${c.phone ? '· ' + escHtml(c.phone) : ''} ${c.company ? '· ' + escHtml(c.company) : ''}</div>`).join('')}
              </div>
            </div>`).join('')}
        </div>
      </div>`;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#dup-x').onclick = () => modal.remove();
    modal.querySelectorAll('.dup-merge-one').forEach(btn => btn.onclick = async () => {
      const g = groups[parseInt(btn.dataset.idx, 10)];
      const r = await ctx.mailApi('contacts_merge', { ids: g.contacts.map(c => c.id).join(',') });
      if (r.ok) { await ctx.reloadContacts(); modal.remove(); showToast(mT('Contacts merged cleanly!', 'Doublons fusionnés proprement !'), 'ok'); }
    });
    modal.querySelector('#dup-all').onclick = async () => {
      for (const g of groups) {
        await ctx.mailApi('contacts_merge', { ids: g.contacts.map(c => c.id).join(',') });
      }
      await ctx.reloadContacts(); modal.remove();
      showToast(mT('All duplicates merged!', 'Tous les doublons ont été fusionnés !'), 'ok');
    };
    document.body.appendChild(modal);
  }

  /* ==================== DISCOVER CONTACTS FROM IMAP EMAILS ==================== */
  async function openDiscoverModal(ctx) {
    if (!ctx.state.accountId) { showToast(mT('Configure a mail account first.', 'Configurez d\'abord un compte mail.'), 'err'); return; }
    showToast(mT('Scanning recent emails...', 'Analyse des emails récents...'), 'ok');
    const res = await ctx.mailApi('contacts_discover', { account_id: ctx.state.accountId });
    if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
    const list = res.suggestions || [];
    if (!list.length) { showToast(mT('All recent correspondents are already in your contacts!', 'Tous vos correspondants récents sont déjà enregistrés !'), 'ok'); return; }

    const old = document.getElementById('ml-disc-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'ml-disc-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:600px;width:94vw;max-height:84vh;display:flex;flex-direction:column;gap:10px">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <h3 style="margin:0">🔎 ${mT('Import from Recent Emails', 'Correspondants trouvés dans vos mails')} (${list.length})</h3>
          <button type="button" class="btn-win sec" id="dc-x">✖</button>
        </div>
        <div style="flex:1;overflow-y:auto;display:flex;flex-direction:column;gap:4px">
          ${list.map((s, i) => `
            <label style="display:flex;align-items:center;gap:8px;padding:6px 8px;border:1px solid var(--win-border);border-radius:6px;background:var(--win-bg);font-size:.8rem;cursor:pointer">
              <input type="checkbox" class="dc-chk" data-i="${i}" checked>
              <strong style="min-width:140px">${escHtml(s.name)}</strong>
              <span style="color:var(--win-muted);flex:1;overflow:hidden;text-overflow:ellipsis">${escHtml(s.email)}</span>
              <span class="ml-count-pill">${s.count}×</span>
            </label>`).join('')}
        </div>
        <div class="act-row" style="justify-content:flex-end">
          <button type="button" class="btn-win sec" id="dc-cancel">${mT('Cancel', 'Annuler')}</button>
          <button type="button" class="btn-win" id="dc-add">➕ ${mT('Import Selected', 'Importer la sélection')}</button>
        </div>
      </div>`;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#dc-x').onclick = () => modal.remove();
    modal.querySelector('#dc-cancel').onclick = () => modal.remove();
    modal.querySelector('#dc-add').onclick = async () => {
      const chks = Array.from(modal.querySelectorAll('.dc-chk:checked'));
      let ok = 0;
      for (const c of chks) {
        const s = list[parseInt(c.dataset.i, 10)];
        const r = await ctx.mailApi('contact_save', { payload: JSON.stringify({ name: s.name, email: s.email, category: 'Import Mail' }) });
        if (r.ok) ok++;
      }
      modal.remove();
      await ctx.reloadContacts();
      showToast(mT(`Imported ${ok} contact(s)!`, `${ok} contact(s) importé(s) !`), 'ok');
    };
    document.body.appendChild(modal);
  }

  /* ==================== QR CODE VCARD MODAL ==================== */
  async function openContactQrModal(ctx, contact) {
    const res = await ctx.mailApi('contact_qr', { contact_id: contact.id });
    if (!res.ok) { showToast(res.error || 'Error', 'err'); return; }
    const old = document.getElementById('ml-ctqr-modal');
    if (old) old.remove();
    const safeQr = (typeof renderSafeQrSvg === 'function' && res.qr_svg) ? renderSafeQrSvg(res.qr_svg, 'vCard QR') : '';
    const modal = document.createElement('div');
    modal.id = 'ml-ctqr-modal';
    modal.className = 'win-modal-bg open';
    modal.innerHTML = `
      <div class="win-modal" style="max-width:380px;width:92vw;text-align:center">
        <h3 style="margin:0 0 6px">📱 ${escHtml(contact.name)}</h3>
        <div style="font-size:.76rem;color:var(--win-muted);margin-bottom:10px">${mT('Scan with any smartphone camera to add this contact', 'Scannez avec votre téléphone pour enregistrer la fiche')}</div>
        <div class="wg-qr-box" style="margin:0 auto 10px">${safeQr || '<small style="color:#111">QR indisponible</small>'}</div>
        <div class="act-row" style="justify-content:center">
          <button type="button" class="btn-win sec" id="ctqr-dl">📤 .vcf</button>
          <button type="button" class="btn-win" id="ctqr-x">${mT('Close', 'Fermer')}</button>
        </div>
      </div>`;
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.querySelector('#ctqr-x').onclick = () => modal.remove();
    modal.querySelector('#ctqr-dl').onclick = () => U().downloadBlob(exportContactsVcfRich([contact]), `${(contact.name || 'contact').replace(/[^\w.-]+/g, '_')}.vcf`, 'text/vcard;charset=utf-8');
    document.body.appendChild(modal);
  }

  let _draggedContactIds = null;

  function getAllContactGroups(state) {
    const cats = new Set(['Personnel', 'Travail', 'Famille']);
    (state.customGroups || []).forEach(g => { if (g) cats.add(g); });
    (state.contacts || []).forEach(c => (c.categories || []).forEach(g => { if (g) cats.add(g); }));
    return Array.from(cats);
  }

  function showCtxMenu(x, y, items) {
    if (window.IsrMailExtras && typeof window.IsrMailExtras.showMailContextMenu === 'function') {
      window.IsrMailExtras.showMailContextMenu(x, y, items);
    }
  }

  function openGroupPickerMenu(x, y, ids, ctx, op = 'set_category') {
    const groups = getAllContactGroups(ctx.state);
    const applyGrp = async (grpName) => {
      const name = String(grpName || '').trim();
      if (!name) return;
      const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op, value: name });
      if (r.ok) {
        ctx.state.selectedContactIds?.clear();
        await ctx.reloadContacts();
        showToast(
          op === 'add_category'
            ? mT(`Added ${ids.length} contact(s) to "${name}"`, `${ids.length} contact(s) ajouté(s) au groupe « ${name} »`)
            : mT(`Moved ${ids.length} contact(s) to "${name}"`, `${ids.length} contact(s) déplacé(s) dans « ${name} »`),
          'ok'
        );
      } else {
        showToast(r.error || 'Error', 'err');
      }
    };
    const items = groups.map(g => ({
      ico: '🏷️',
      label: g,
      onClick: () => applyGrp(g)
    }));
    items.push('sep');
    items.push({
      ico: '➕',
      label: mT('New group...', 'Nouveau groupe...'),
      onClick: () => {
        const ng = (prompt(mT('New group name:', 'Nom du nouveau groupe :')) || '').trim();
        if (!ng) return;
        if (!ctx.state.customGroups) ctx.state.customGroups = [];
        if (!ctx.state.customGroups.includes(ng)) ctx.state.customGroups.push(ng);
        applyGrp(ng);
      }
    });
    if (op === 'set_category') {
      items.push({
        ico: '🧹',
        label: mT('Remove from all groups', 'Retirer de tous les groupes'),
        onClick: async () => {
          const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op: 'set_category', value: '' });
          if (r.ok) {
            ctx.state.selectedContactIds?.clear();
            await ctx.reloadContacts();
            showToast(mT('Group cleared', 'Groupe retiré'), 'ok');
          }
        }
      });
    }
    setTimeout(() => showCtxMenu(x, y, items), 10);
  }

  /* ==================== CONTACTS PRO SIDEBAR ==================== */
  function renderSidebar(ctx) {
    const { state, sideDynamic } = ctx;
    const contacts = state.contacts || [];
    const shared = state.sharedContacts || [];
    const dir = state.directory || [];
    const favCnt = contacts.filter(c => c.favorite).length;

    const catList = getAllContactGroups(state);
    const bdays = getUpcomingBirthdays(contacts);

    sideDynamic.innerHTML = `
      <div class="ml-folders-list">
        <div class="ml-folder-row ${state.contactCat === 'all' ? 'active' : ''}" data-cc="all">
          <span class="ml-folder-lbl">📇 ${mT('All contacts', 'Tous les contacts')}</span>
          <span class="ml-count-pill">${contacts.length}</span>
        </div>
        <div class="ml-folder-row ${state.contactCat === '__fav__' ? 'active' : ''}" data-cc="__fav__" data-drop-role="fav" title="${mT('Drop contacts here to favorite', 'Glissez un contact ici pour le mettre en favori')}">
          <span class="ml-folder-lbl">⭐ ${mT('Favorites', 'Favoris')}</span>
          <span class="ml-count-pill">${favCnt}</span>
        </div>
        <div class="ml-folder-row ${state.contactCat === '__shared__' ? 'active' : ''}" data-cc="__shared__" data-drop-role="shared" title="${mT('Drop contacts here to share', 'Glissez un contact ici pour le partager')}">
          <span class="ml-folder-lbl">🤝 ${mT('Shared Book', 'Carnet partagé')}</span>
          <span class="ml-count-pill">${shared.length}</span>
        </div>
        <div class="ml-folder-row ${state.contactCat === '__dir__' ? 'active' : ''}" data-cc="__dir__">
          <span class="ml-folder-lbl">🏢 ${mT('IsrBox Directory', 'Annuaire serveur')}</span>
          <span class="ml-count-pill">${dir.length}</span>
        </div>

        <div class="ml-side-section-hdr">
          <span>🏷️ ${mT('Groups', 'Groupes')}</span>
          <button type="button" class="cmd-btn ct-add-grp-btn" title="${mT('Create a new group', 'Créer un nouveau groupe')}" style="padding:0 5px;font-size:.68rem">＋</button>
        </div>
        ${catList.map(cat => {
          const members = contacts.filter(c => (c.categories || []).some(g => g.toLowerCase() === cat.toLowerCase()));
          return `
            <div class="ml-folder-row ${state.contactCat === cat ? 'active' : ''}" data-cc="${escHtml(cat)}" data-drop-role="group" title="${mT('Drop contact here to move (Ctrl+drop to add)', 'Glissez un contact ici pour le déplacer (Ctrl+glisser pour ajouter)')}">
              <span class="ml-folder-lbl">🏷️ ${escHtml(cat)}</span>
              <span style="display:inline-flex;align-items:center;gap:3px">
                ${members.some(m => m.email) ? `<button type="button" class="cmd-btn ct-grp-mail" data-grp="${escHtml(cat)}" title="${mT('Email this group', 'Écrire à tout ce groupe')}" style="padding:0 4px;font-size:.66rem">✉️</button>` : ''}
                <span class="ml-count-pill">${members.length}</span>
              </span>
            </div>`;
        }).join('')}

        ${bdays.length ? `
          <div class="ml-side-section-hdr">
            <span>🎂 ${mT('Birthdays', 'Anniversaires')}</span>
            <button type="button" class="cmd-btn ct-sync-bdays" title="${mT('Sync birthdays to Calendar', 'Ajouter au Calendrier')}" style="padding:0 4px;font-size:.66rem">📅+</button>
          </div>
          ${bdays.map(b => `
            <div class="ml-up-item ct-bday-jump" data-cid="${b.contact.id}" style="border-left:3px solid #a855f7">
              <div style="font-weight:600;font-size:.75rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(b.contact.name)}</div>
              <small style="font-size:.68rem;color:var(--win-muted)">${b.days === 0 ? '🎉 Aujourd\'hui !' : `Dans ${b.days} j`} (${b.dateLabel}${b.age ? ` · ${b.age} ans` : ''})</small>
            </div>`).join('')}` : ''}
      </div>
      <div style="padding:6px 8px;border-top:1px solid var(--win-border);display:flex;flex-direction:column;gap:4px">
        <button type="button" class="btn-win ct-carddav-btn" style="width:100%;font-size:.73rem">🔄 CardDAV Sync</button>
        <div style="display:flex;gap:4px">
          <button type="button" class="btn-win sec ct-dups-btn" style="flex:1;font-size:.71rem" title="${mT('Find & merge duplicates', 'Détecter et fusionner les doublons')}">🧹 ${mT('Dups', 'Doublons')}</button>
          <button type="button" class="btn-win sec ct-disc-btn" style="flex:1;font-size:.71rem" title="${mT('Import from recent emails', 'Extraire depuis vos emails')}">🔎 Mails</button>
        </div>
        <div style="display:flex;gap:4px">
          <button type="button" class="btn-win sec ct-imp-btn" style="flex:1;font-size:.71rem">📥 VCF/CSV</button>
          <input type="file" class="ct-imp-inp" accept=".vcf,.vcard,.csv" style="display:none">
          <button type="button" class="btn-win sec ct-exp-btn" style="flex:1;font-size:.71rem">📤 Export</button>
        </div>
      </div>`;

    const addGrpBtn = sideDynamic.querySelector('.ct-add-grp-btn');
    if (addGrpBtn) addGrpBtn.onclick = () => {
      const ng = (prompt(mT('New group name:', 'Nom du nouveau groupe :')) || '').trim();
      if (!ng) return;
      if (!state.customGroups) state.customGroups = [];
      if (!state.customGroups.includes(ng)) state.customGroups.push(ng);
      state.contactCat = ng;
      renderSidebar(ctx);
      renderWorkspace(ctx, false);
      showToast(mT(`Group "${ng}" created — drop contacts onto it!`, `Groupe « ${ng} » créé — glissez vos contacts dessus !`), 'ok');
    };

    sideDynamic.querySelectorAll('[data-cc]').forEach(row => {
      row.onclick = (e) => {
        if (e.target.closest('.ct-grp-mail')) return;
        state.contactCat = row.dataset.cc;
        state.contactLetter = '';
        renderSidebar(ctx);
        renderWorkspace(ctx, false);
      };

      const dropRole = row.dataset.dropRole;
      if (dropRole) {
        row.addEventListener('dragover', (e) => {
          if (!_draggedContactIds || !_draggedContactIds.length) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = (e.ctrlKey || e.shiftKey) ? 'copy' : 'move';
          row.classList.add('drag-target');
        });
        row.addEventListener('dragleave', () => row.classList.remove('drag-target'));
        row.addEventListener('drop', async (e) => {
          e.preventDefault();
          row.classList.remove('drag-target');
          let ids = _draggedContactIds ? _draggedContactIds.slice() : [];
          try {
            const raw = e.dataTransfer.getData('application/x-isrcontacts-ids');
            if (raw) {
              const parsed = JSON.parse(raw);
              if (Array.isArray(parsed.ids) && parsed.ids.length) ids = parsed.ids;
            }
          } catch (_) {}
          _draggedContactIds = null;
          if (!ids.length) return;

          if (dropRole === 'fav') {
            const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op: 'favorite' });
            if (r.ok) {
              state.selectedContactIds?.clear();
              await ctx.reloadContacts();
              showToast(mT(`Added ${ids.length} contact(s) to Favorites!`, `⭐ ${ids.length} contact(s) ajouté(s) aux Favoris !`), 'ok');
            }
          } else if (dropRole === 'shared') {
            const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op: 'share' });
            if (r.ok) {
              state.selectedContactIds?.clear();
              await ctx.reloadContacts();
              showToast(mT(`Shared ${ids.length} contact(s)!`, `🤝 ${ids.length} contact(s) partagé(s) !`), 'ok');
            }
          } else if (dropRole === 'group') {
            const targetGrp = row.dataset.cc;
            const op = (e.ctrlKey || e.shiftKey) ? 'add_category' : 'set_category';
            const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op, value: targetGrp });
            if (r.ok) {
              state.selectedContactIds?.clear();
              await ctx.reloadContacts();
              showToast(
                op === 'add_category'
                  ? mT(`Added ${ids.length} contact(s) to "${targetGrp}"!`, `🏷️ ${ids.length} contact(s) ajouté(s) au groupe « ${targetGrp} » !`)
                  : mT(`Moved ${ids.length} contact(s) to "${targetGrp}"!`, `🏷️ ${ids.length} contact(s) déplacé(s) dans « ${targetGrp} » !`),
                'ok'
              );
            } else {
              showToast(r.error || 'Error', 'err');
            }
          }
        });
      }
    });
    sideDynamic.querySelectorAll('.ct-grp-mail').forEach(btn => btn.onclick = (e) => {
      e.stopPropagation();
      const cat = btn.dataset.grp;
      const emails = contacts.filter(c => (c.categories || []).some(g => g.toLowerCase() === cat.toLowerCase()) && c.email).map(c => c.email);
      if (emails.length) ctx.openComposeWindow({ bcc: emails.join(', '), subject: '' });
    });
    sideDynamic.querySelectorAll('.ct-bday-jump').forEach(el => el.onclick = () => {
      state.contactCat = 'all'; state.activeContactId = el.dataset.cid;
      renderSidebar(ctx); renderWorkspace(ctx, false);
    });
    const syncBd = sideDynamic.querySelector('.ct-sync-bdays');
    if (syncBd) syncBd.onclick = async () => {
      const r = await ctx.mailApi('contacts_sync_birthdays');
      if (r.ok) { await ctx.loadEvents(); showToast(mT(`Added ${r.created} birthday(s) to Calendar!`, `${r.created} anniversaire(s) ajouté(s) au Calendrier !`), 'ok'); }
    };
    sideDynamic.querySelector('.ct-carddav-btn').onclick = () => openCardDavModal(ctx);
    sideDynamic.querySelector('.ct-dups-btn').onclick = () => openDuplicatesModal(ctx);
    sideDynamic.querySelector('.ct-disc-btn').onclick = () => openDiscoverModal(ctx);

    const impInp = sideDynamic.querySelector('.ct-imp-inp');
    sideDynamic.querySelector('.ct-imp-btn').onclick = () => impInp.click();
    impInp.onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const text = await f.text();
      if (f.name.toLowerCase().endsWith('.csv')) {
        const r = await ctx.mailApi('contacts_import_csv', { csv: text });
        impInp.value = '';
        if (r.ok) { await ctx.reloadContacts(); showToast(mT(`Imported ${r.imported} contact(s) from CSV!`, `${r.imported} contact(s) importé(s) depuis CSV !`), 'ok'); }
        else showToast(r.error || 'CSV error', 'err');
      } else {
        const parsed = parseVcfRich(text);
        let ok = 0;
        for (const ct of parsed) {
          const r = await ctx.mailApi('contact_save', { payload: JSON.stringify(ct) });
          if (r.ok) ok++;
        }
        impInp.value = '';
        await ctx.reloadContacts();
        showToast(mT(`Imported ${ok} contact(s) from vCard!`, `${ok} contact(s) importé(s) depuis vCard !`), 'ok');
      }
    };
    sideDynamic.querySelector('.ct-exp-btn').onclick = () => {
      const fmt = prompt(mT('Export format: type "vcf" (vCard) or "csv" (Google/Excel):', 'Format d\'export : tapez « vcf » (vCard) ou « csv » (Google/Excel) :'), 'vcf');
      if (!fmt) return;
      if (fmt.trim().toLowerCase() === 'csv') {
        U().downloadBlob(exportContactsCsv(contacts), 'isrbox-contacts.csv', 'text/csv;charset=utf-8');
      } else {
        U().downloadBlob(exportContactsVcfRich(contacts), 'isrbox-contacts.vcf', 'text/vcard;charset=utf-8');
      }
    };
  }

  /* ==================== CONTACTS PRO MAIN WORKSPACE ==================== */
  function renderWorkspace(ctx, editNew = false, prefill = null) {
    const { state, secContacts } = ctx;
    if (!state.selectedContactIds) state.selectedContactIds = new Set();
    if (!state.contactSort) state.contactSort = 'name';
    if (!state.contactViewMode) state.contactViewMode = 'split'; // 'split' | 'cards'

    // Special Directory view
    if (state.contactCat === '__dir__') {
      const dir = state.directory || [];
      const q = (state.contactSearch || '').trim().toLowerCase();
      const vis = dir.filter(u => !q || `${u.name} ${u.username} ${u.email}`.toLowerCase().includes(q));
      secContacts.innerHTML = `
        <div style="flex:1;display:flex;flex-direction:column;padding:16px 20px;overflow-y:auto">
          <h3 style="margin:0 0 12px">🏢 ${mT('IsrBox Server Directory', 'Annuaire du serveur IsrBox')} (${vis.length})</h3>
          <div class="ct-cards-grid">
            ${vis.map(u => `
              <div class="ct-card-tile">
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:8px">
                  ${avatarHtml(u, 42)}
                  <div style="min-width:0;flex:1">
                    <div style="font-weight:700;font-size:.88rem;overflow:hidden;text-overflow:ellipsis">${escHtml(u.name)}</div>
                    <div style="font-size:.74rem;color:var(--win-muted)">@${escHtml(u.username)} · ${escHtml(u.role)}</div>
                  </div>
                </div>
                <div style="font-size:.78rem;color:var(--win-muted);margin-bottom:8px">${u.email ? '📧 ' + escHtml(u.email) : mT('No mail configured', 'Aucun mail configuré')}</div>
                <div class="win-cmd-group">
                  ${u.email ? `<button type="button" class="cmd-btn primary ct-dir-mail" data-em="${escHtml(u.email)}">✉️ ${mT('Email', 'Écrire')}</button>` : ''}
                  <button type="button" class="cmd-btn ct-dir-add" data-nm="${escHtml(u.name)}" data-em="${escHtml(u.email)}">➕ ${mT('Add to my contacts', 'Ajouter')}</button>
                </div>
              </div>`).join('')}
          </div>
        </div>`;
      secContacts.querySelectorAll('.ct-dir-mail').forEach(b => b.onclick = () => ctx.openComposeWindow({ to: b.dataset.em }));
      secContacts.querySelectorAll('.ct-dir-add').forEach(b => b.onclick = async () => {
        const r = await ctx.mailApi('contact_save', { payload: JSON.stringify({ name: b.dataset.nm, email: b.dataset.em, category: 'IsrBox' }) });
        if (r.ok) { await ctx.reloadContacts(); showToast(mT('Added to your contacts!', 'Ajouté à vos contacts !'), 'ok'); }
      });
      return;
    }

    const pool = state.contactCat === '__shared__' ? (state.sharedContacts || []) : (state.contacts || []);
    const q = (state.contactSearch || '').trim().toLowerCase();
    const letter = (state.contactLetter || '').toUpperCase();

    let filtered = pool.filter(c => {
      if (state.contactCat === '__fav__' && !c.favorite) return false;
      if (!['all', '__fav__', '__shared__', '__dir__'].includes(state.contactCat)) {
        if (!(c.categories || []).some(g => g.toLowerCase() === state.contactCat.toLowerCase())) return false;
      }
      if (letter) {
        const firstCh = (c.name || c.email || '').trim().toUpperCase().charAt(0);
        if (firstCh !== letter) return false;
      }
      if (!q) return true;
      const hay = `${c.name} ${c.first_name} ${c.last_name} ${c.nickname} ${c.email} ${c.phone} ${c.company} ${c.job_title} ${c.address_city} ${c.category} ${c.notes}`.toLowerCase();
      return hay.includes(q);
    });

    filtered = filtered.slice().sort((a, b) => {
      if (state.contactSort === 'company') return (a.company || 'zzz').localeCompare(b.company || 'zzz') || (a.name || '').localeCompare(b.name || '');
      if (state.contactSort === 'recent') return (b.updated_at || '').localeCompare(a.updated_at || '');
      if (state.contactSort === 'fav') return (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (a.name || '').localeCompare(b.name || '');
      return (a.name || '').localeCompare(b.name || '');
    });

    const active = editNew
      ? Object.assign({
          id: null, name: '', first_name: '', last_name: '', nickname: '', job_title: '', company: '',
          email: '', emails: [{ label: 'Principal', value: '' }], phone: '', phones: [{ label: 'Mobile', value: '' }],
          category: (!['all', '__fav__', '__shared__', '__dir__'].includes(state.contactCat)) ? state.contactCat : 'Personnel',
          birthday: '', address_street: '', address_zip: '', address_city: '', address_country: '',
          website: '', socials: {}, photo_data: '', avatar_color: '#38bdf8', favorite: false, is_shared: false, notes: ''
        }, prefill || {})
      : (filtered.find(c => String(c.id) === String(state.activeContactId)) || filtered[0] || null);
    if (active && active.id) state.activeContactId = active.id;

    const readonly = Boolean(active && active.readonly_shared);
    const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
    const selCnt = state.selectedContactIds.size;

    const listRowsHtml = filtered.length
      ? filtered.map(c => `
          <div class="ml-msg-row ${!editNew && active && String(active.id) === String(c.id) ? 'active' : ''}" data-cid="${c.id}" draggable="${c.readonly_shared ? 'false' : 'true'}">
            ${!c.readonly_shared ? `<input type="checkbox" class="ct-sel-chk" data-cid="${c.id}" ${state.selectedContactIds.has(String(c.id)) ? 'checked' : ''}>` : ''}
            ${avatarHtml(c, 34)}
            <div class="ml-msg-meta">
              <div class="ml-msg-top">
                <span class="ml-msg-from" style="font-weight:600">${c.favorite ? '⭐ ' : ''}${escHtml(c.name)}</span>
                ${c.category ? `<span class="ml-count-pill">${escHtml(c.category.split(',')[0])}</span>` : ''}
              </div>
              <div class="ml-msg-subj">${escHtml(c.email || c.phone || '')}${c.company ? ' · ' + escHtml(c.company) : ''}</div>
            </div>
          </div>`).join('')
      : `<div style="padding:20px;text-align:center;color:var(--win-muted);font-size:.82rem">${mT('No contacts found.', 'Aucun contact trouvé.')}</div>`;

    const buildDetailHtml = () => {
      if (!active) {
        return `
          <div class="ml-empty-reader">
            <div style="font-size:2.4rem">📇</div>
            <div style="margin-bottom:10px">${mT('Select a contact or create a new one', 'Sélectionnez un contact ou créez-en un')}</div>
            <div class="win-cmd-group">
              <button type="button" class="btn-win ml-ct-new-empty">➕ ${mT('New Contact', 'Nouveau contact')}</button>
              <button type="button" class="btn-win sec ml-ct-ai-empty">✨ ${mT('Paste Signature (AI)', 'Coller signature (IA)')}</button>
            </div>
          </div>`;
      }
      const emails = (active.emails && active.emails.length) ? active.emails : [{ label: 'Principal', value: active.email || '' }];
      const phones = (active.phones && active.phones.length) ? active.phones : [{ label: 'Mobile', value: active.phone || '' }];
      const socials = active.socials || {};
      const fullAddr = [active.address_street, active.address_zip, active.address_city, active.address_country].filter(Boolean).join(', ');
      const waDigits = (socials.whatsapp || active.phone || '').replace(/\D+/g, '');

      return `
        <div style="max-width:740px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:14px">
            <div style="display:flex;align-items:center;gap:12px">
              <div style="position:relative;cursor:${readonly ? 'default' : 'pointer'}" class="ct-photo-wrap" title="${mT('Click to change photo', 'Cliquer pour changer la photo')}">
                ${avatarHtml(active, 62)}
                ${!readonly ? `<span class="ct-photo-cam">📷</span><input type="file" id="ct-photo-inp" accept="image/*" style="display:none">` : ''}
              </div>
              <div>
                <h3 style="margin:0;display:flex;align-items:center;gap:6px">
                  ${active.id ? escHtml(active.name) : mT('New Contact', 'Nouveau contact')}
                  ${active.carddav_account_id ? `<span class="ml-count-pill" title="CardDAV synced">🔄 CardDAV</span>` : ''}
                  ${active.is_shared ? `<span class="ml-count-pill">🤝 Partagé</span>` : ''}
                </h3>
                <div style="font-size:.78rem;color:var(--win-muted)">
                  ${[active.job_title, active.company].filter(Boolean).map(escHtml).join(' · ') || escHtml(active.email || active.phone || mT('Fill details below', 'Remplissez la fiche contact'))}
                </div>
              </div>
            </div>
            <div class="win-cmd-group" style="flex-wrap:wrap">
              ${!readonly ? `<button type="button" class="cmd-btn" id="ct-ai-parse" title="${mT('Extract fields from pasted signature with AI', 'Remplir automatiquement depuis une signature via IA')}">✨ IA</button>` : ''}
              ${active.id && !readonly ? `<button type="button" class="cmd-btn" id="ct-fav-btn" title="${mT('Favorite', 'Favori')}">${active.favorite ? '⭐' : '☆'}</button>` : ''}
              ${active.email ? `<button type="button" class="cmd-btn primary ml-ct-send-mail">✉️ ${mT('Email', 'Écrire')}</button>` : ''}
              ${active.phone ? `<a class="cmd-btn" href="tel:${escHtml(active.phone.replace(/\s+/g, ''))}" title="${mT('Call', 'Appeler')}">📞</a>` : ''}
              ${waDigits ? `<a class="cmd-btn" href="https://wa.me/${escHtml(waDigits)}" target="_blank" rel="noopener noreferrer" title="WhatsApp">💬</a>` : ''}
              ${fullAddr ? `<a class="cmd-btn" href="https://www.openstreetmap.org/search?query=${encodeURIComponent(fullAddr)}" target="_blank" rel="noopener noreferrer" title="${mT('Open on Map', 'Voir sur la carte')}">📍</a>` : ''}
              ${active.id ? `<button type="button" class="cmd-btn" id="ct-qr-btn" title="${mT('vCard QR Code', 'QR Code vCard')}">📱 QR</button>` : ''}
              ${active.id ? `<button type="button" class="cmd-btn" id="ct-copy-btn" title="${mT('Copy contact card', 'Copier la fiche')}">📋</button>` : ''}
              ${active.id ? `<button type="button" class="cmd-btn" id="ct-vcf-one" title="${mT('Export .vcf', 'Exporter .vcf')}">📤</button>` : ''}
              ${active.id && !readonly ? `<button type="button" class="cmd-btn danger ml-ct-delete" title="${mT('Delete', 'Supprimer')}">🗑️</button>` : ''}
            </div>
          </div>

          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px">
            <label class="ep-fld">${mT('First Name', 'Prénom')}<input type="text" id="ct-f-first" value="${escHtml(active.first_name || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Last Name', 'Nom')}<input type="text" id="ct-f-last" value="${escHtml(active.last_name || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Display Name', 'Nom affiché')}<input type="text" id="ct-f-name" value="${escHtml(active.name || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Company', 'Société')}<input type="text" id="ct-f-comp" value="${escHtml(active.company || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Job Title', 'Poste / Fonction')}<input type="text" id="ct-f-job" value="${escHtml(active.job_title || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Nickname', 'Surnom')}<input type="text" id="ct-f-nick" value="${escHtml(active.nickname || '')}" ${readonly ? 'disabled' : ''}></label>
          </div>

          <!-- Dynamic Multi-Phones & Multi-Emails -->
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:10px">
            <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:.75rem;font-weight:700">
                <span>📞 ${mT('Phones', 'Téléphones')}</span>
                ${!readonly ? `<button type="button" class="cmd-btn" id="ct-add-ph" style="padding:1px 6px;font-size:.7rem">+</button>` : ''}
              </div>
              <div id="ct-ph-rows" style="display:flex;flex-direction:column;gap:5px">
                ${phones.map(p => `
                  <div class="ct-dyn-row">
                    <select class="ct-ph-lbl" style="width:86px;padding:3px;font-size:.73rem" ${readonly ? 'disabled' : ''}>
                      ${['Mobile', 'Travail', 'Domicile', 'Autre'].map(l => `<option value="${l}" ${(p.label || '').toLowerCase() === l.toLowerCase() ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                    <input type="tel" class="ct-ph-val" value="${escHtml(p.value)}" placeholder="+33 6..." style="flex:1" ${readonly ? 'disabled' : ''}>
                    ${!readonly ? `<button type="button" class="cmd-btn ct-rm-row" style="padding:2px 5px">×</button>` : ''}
                  </div>`).join('')}
              </div>
            </div>
            <div style="padding:8px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:5px;font-size:.75rem;font-weight:700">
                <span>📧 ${mT('Emails (optional)', 'Emails (optionnel)')}</span>
                ${!readonly ? `<button type="button" class="cmd-btn" id="ct-add-em" style="padding:1px 6px;font-size:.7rem">+</button>` : ''}
              </div>
              <div id="ct-em-rows" style="display:flex;flex-direction:column;gap:5px">
                ${emails.map(e => `
                  <div class="ct-dyn-row">
                    <select class="ct-em-lbl" style="width:86px;padding:3px;font-size:.73rem" ${readonly ? 'disabled' : ''}>
                      ${['Principal', 'Travail', 'Personnel', 'Autre'].map(l => `<option value="${l}" ${(e.label || '').toLowerCase() === l.toLowerCase() ? 'selected' : ''}>${l}</option>`).join('')}
                    </select>
                    <input type="email" class="ct-em-val" value="${escHtml(e.value)}" placeholder="nom@domaine.fr" style="flex:1" ${readonly ? 'disabled' : ''}>
                    ${!readonly ? `<button type="button" class="cmd-btn ct-rm-row" style="padding:2px 5px">×</button>` : ''}
                  </div>`).join('')}
              </div>
            </div>
          </div>

          <!-- Postal Address -->
          <div style="display:grid;grid-template-columns:2fr 1fr 1fr 1fr;gap:8px;margin-bottom:10px">
            <label class="ep-fld">${mT('Street Address', 'Adresse (Rue)')}<input type="text" id="ct-f-street" value="${escHtml(active.address_street || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('ZIP', 'Code postal')}<input type="text" id="ct-f-zip" value="${escHtml(active.address_zip || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('City', 'Ville')}<input type="text" id="ct-f-city" value="${escHtml(active.address_city || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Country', 'Pays')}<input type="text" id="ct-f-country" value="${escHtml(active.address_country || '')}" ${readonly ? 'disabled' : ''}></label>
          </div>

          <!-- Groups, Birthday, Website, Socials -->
          <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px">
            <label class="ep-fld">${mT('Groups (comma-separated)', 'Groupes (virgules)')}<input type="text" id="ct-f-cat" value="${escHtml(active.category || '')}" placeholder="Personnel, Travail, Famille" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Birthday', 'Anniversaire')}<input type="date" id="ct-f-bday" value="${escHtml(active.birthday || '')}" ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">${mT('Website', 'Site web')}<input type="url" id="ct-f-web" value="${escHtml(active.website || '')}" placeholder="https://..." ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">WhatsApp<input type="text" id="ct-f-wa" value="${escHtml(socials.whatsapp || '')}" placeholder="+33..." ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">LinkedIn<input type="text" id="ct-f-li" value="${escHtml(socials.linkedin || '')}" placeholder="https://linkedin.com/in/..." ${readonly ? 'disabled' : ''}></label>
            <label class="ep-fld">Telegram<input type="text" id="ct-f-tg" value="${escHtml(socials.telegram || '')}" placeholder="@pseudo" ${readonly ? 'disabled' : ''}></label>
          </div>

          <label class="ep-fld" style="margin-bottom:10px">${mT('Notes', 'Notes')}<textarea id="ct-f-notes" rows="3" ${readonly ? 'disabled' : ''}>${escHtml(active.notes || '')}</textarea></label>

          ${!readonly ? `
            <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:14px">
              <div style="display:flex;align-items:center;gap:12px;font-size:.78rem">
                <label style="display:inline-flex;align-items:center;gap:5px"><input type="checkbox" id="ct-f-shared" ${active.is_shared ? 'checked' : ''}> 🤝 ${mT('Share with IsrBox users', 'Partager avec les utilisateurs IsrBox')}</label>
                <label style="display:inline-flex;align-items:center;gap:5px">${mT('Avatar color', 'Couleur')}<input type="color" id="ct-f-acol" value="${escHtml(active.avatar_color || '#38bdf8')}" style="width:28px;height:22px;padding:1px"></label>
                ${active.photo_data ? `<button type="button" class="cmd-btn" id="ct-rm-photo" style="font-size:.72rem">🗑️ ${mT('Remove photo', 'Retirer photo')}</button>` : ''}
              </div>
              <button type="button" class="btn-win" id="ct-f-save">💾 ${mT('Save Contact', 'Enregistrer le contact')}</button>
            </div>` : ''}

          ${active.id && active.email && ctx.state.accountId ? `
            <div style="padding:10px;border:1px solid var(--win-border);border-radius:8px;background:var(--win-layer)">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <strong style="font-size:.8rem">📧 ${mT('Recent Emails with this Contact', 'Historique des emails échangés')}</strong>
                <button type="button" class="cmd-btn" id="ct-load-hist" style="font-size:.72rem">🔎 ${mT('Load history', 'Charger')}</button>
              </div>
              <div id="ct-mail-hist" style="font-size:.77rem;color:var(--win-muted)">${mT('Click "Load" to search recent messages exchanged with this email.', 'Cliquez sur « Charger » pour afficher les emails échangés avec ce contact.')}</div>
            </div>` : ''}
        </div>`;
    };

    const ctListW = (typeof ctx.getCtListWidth === 'function' ? ctx.getCtListWidth() : 345);
    secContacts.innerHTML = `
      <div class="ml-list-col ct-list-col" style="width:${state.contactViewMode === 'cards' ? '100%' : `${ctListW}px`}">
        <div class="ml-list-bar" style="flex-wrap:wrap;gap:4px">
          <strong style="font-size:.8rem">📇 (${filtered.length})</strong>
          <select class="ct-sort-sel" style="width:auto;padding:2px 5px;font-size:.73rem">
            <option value="name" ${state.contactSort === 'name' ? 'selected' : ''}>A–Z</option>
            <option value="fav" ${state.contactSort === 'fav' ? 'selected' : ''}>⭐ ${mT('Fav', 'Favoris')}</option>
            <option value="company" ${state.contactSort === 'company' ? 'selected' : ''}>🏢 ${mT('Company', 'Société')}</option>
            <option value="recent" ${state.contactSort === 'recent' ? 'selected' : ''}>🕒 ${mT('Recent', 'Récents')}</option>
          </select>
          <button type="button" class="cmd-btn ct-vmode" title="${mT('Toggle List / Cards view', 'Vue Liste / Cartes')}">${state.contactViewMode === 'cards' ? '☰' : '⊞'}</button>
          <button type="button" class="cmd-btn ct-print-all" title="${mT('Print addressbook', 'Imprimer le répertoire')}">🖨️</button>
          <button type="button" class="cmd-btn primary ml-ct-new" style="margin-left:auto">➕ ${mT('New', 'Nouveau')}</button>
        </div>
        <div class="ct-az-bar">
          <button type="button" class="ct-az-btn ${!letter ? 'active' : ''}" data-l="">*</button>
          ${letters.map(ch => `<button type="button" class="ct-az-btn ${letter === ch ? 'active' : ''}" data-l="${ch}">${ch}</button>`).join('')}
        </div>
        ${selCnt > 0 ? `
          <div class="ml-bulk-strip" style="display:flex">
            <span style="font-size:.74rem;font-weight:600">${selCnt} ${mT('sel.', 'sél.')}</span>
            <div class="win-cmd-group" style="margin-left:auto">
              <button type="button" class="cmd-btn ct-bk" data-op="mail" title="${mT('Email selected', 'Écrire à la sélection')}">✉️</button>
              <button type="button" class="cmd-btn ct-bk" data-op="add_category" title="${mT('Add to group', 'Ajouter au groupe')}">🏷️</button>
              <button type="button" class="cmd-btn ct-bk" data-op="favorite" title="${mT('Favorite', 'Favori')}">⭐</button>
              <button type="button" class="cmd-btn ct-bk" data-op="export" title="${mT('Export .vcf', 'Exporter .vcf')}">📤</button>
              <button type="button" class="cmd-btn ct-bk" data-op="delete" title="${mT('Delete', 'Supprimer')}">🗑️</button>
            </div>
          </div>` : ''}
        ${state.contactViewMode === 'cards'
          ? `<div style="flex:1;overflow-y:auto;padding:12px"><div class="ct-cards-grid">${filtered.map(c => `
              <div class="ct-card-tile" data-cid="${c.id}" draggable="${c.readonly_shared ? 'false' : 'true'}" style="cursor:pointer">
                <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
                  ${avatarHtml(c, 42)}
                  <div style="min-width:0;flex:1">
                    <div style="font-weight:700;font-size:.86rem;overflow:hidden;text-overflow:ellipsis">${c.favorite ? '⭐ ' : ''}${escHtml(c.name)}</div>
                    <div style="font-size:.73rem;color:var(--win-muted);overflow:hidden;text-overflow:ellipsis">${escHtml([c.job_title, c.company].filter(Boolean).join(' · ') || c.category || '')}</div>
                  </div>
                </div>
                ${c.email ? `<div style="font-size:.76rem;overflow:hidden;text-overflow:ellipsis">📧 ${escHtml(c.email)}</div>` : ''}
                ${c.phone ? `<div style="font-size:.76rem">📞 ${escHtml(c.phone)}</div>` : ''}
              </div>`).join('')}</div></div>`
          : `<div class="ml-msg-list">${listRowsHtml}</div>`}
      </div>
      ${state.contactViewMode === 'split'
        ? `<div class="ml-resizer ml-resizer-ct" title="${mT('Drag to resize (double-click to reset)', 'Glisser pour redimensionner (double-clic pour réinitialiser)')}"></div>
           <div class="ml-reader-col" style="padding:16px 22px;overflow-y:auto">${buildDetailHtml()}</div>`
        : ''}`;

    if (state.contactViewMode === 'split' && typeof ctx.attachResizer === 'function') {
      const ctHandle = secContacts.querySelector('.ml-resizer-ct');
      const ctListEl = secContacts.querySelector('.ct-list-col');
      if (ctHandle && ctListEl) {
        ctx.attachResizer(ctHandle, ctListEl, { min: 230, max: 620, defaultWidth: 345, prefKey: 'ctListWidth' });
      }
    }

    secContacts.querySelector('.ml-ct-new').onclick = () => { state.contactViewMode = 'split'; renderWorkspace(ctx, true); };
    secContacts.querySelector('.ct-sort-sel').onchange = (e) => { state.contactSort = e.target.value; renderWorkspace(ctx, false); };
    secContacts.querySelector('.ct-vmode').onclick = () => { state.contactViewMode = state.contactViewMode === 'cards' ? 'split' : 'cards'; renderWorkspace(ctx, false); };
    secContacts.querySelector('.ct-print-all').onclick = () => {
      const pf = document.createElement('iframe');
      pf.style.cssText = 'position:fixed;width:0;height:0;border:0;visibility:hidden';
      pf.srcdoc = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Contacts IsrBox</title><style>body{font-family:Segoe UI,Arial,sans-serif;padding:20px;font-size:12px}table{width:100%;border-collapse:collapse}th,td{border:1px solid #cbd5e1;padding:6px;text-align:left}th{background:#f1f5f9}</style></head><body><h2>Répertoire Contacts IsrBox (${filtered.length})</h2><table><thead><tr><th>Nom</th><th>Société</th><th>Email</th><th>Téléphone</th><th>Groupe</th></tr></thead><tbody>${filtered.map(c => `<tr><td>${escHtml(c.name)}</td><td>${escHtml(c.company)}</td><td>${escHtml(c.email)}</td><td>${escHtml(c.phone)}</td><td>${escHtml(c.category)}</td></tr>`).join('')}</tbody></table></body></html>`;
      document.body.appendChild(pf);
      pf.onload = () => { try { pf.contentWindow.focus(); pf.contentWindow.print(); } catch (_) {} setTimeout(() => pf.remove(), 60000); };
    };
    secContacts.querySelectorAll('.ct-az-btn').forEach(btn => btn.onclick = () => { state.contactLetter = btn.dataset.l; renderWorkspace(ctx, false); });
    secContacts.querySelectorAll('.ct-sel-chk').forEach(chk => chk.onclick = (e) => {
      e.stopPropagation();
      if (chk.checked) state.selectedContactIds.add(chk.dataset.cid);
      else state.selectedContactIds.delete(chk.dataset.cid);
      renderWorkspace(ctx, false);
    });
    secContacts.querySelectorAll('.ct-bk').forEach(btn => btn.onclick = async () => {
      const ids = Array.from(state.selectedContactIds);
      if (!ids.length) return;
      const op = btn.dataset.op;
      const picked = pool.filter(c => ids.includes(String(c.id)));
      if (op === 'mail') {
        const ems = picked.map(c => c.email).filter(Boolean);
        if (ems.length) ctx.openComposeWindow({ bcc: ems.join(', ') });
        return;
      }
      if (op === 'export') {
        U().downloadBlob(exportContactsVcfRich(picked), 'isrbox-selection.vcf', 'text/vcard;charset=utf-8');
        return;
      }
      let val = '';
      if (op === 'add_category') {
        val = (prompt(mT('Group name to add:', 'Nom du groupe à ajouter :')) || '').trim();
        if (!val) return;
      }
      if (op === 'delete' && !confirm(mT(`Delete ${ids.length} contact(s)?`, `Supprimer ${ids.length} contact(s) ?`))) return;
      const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op, value: val });
      if (r.ok) { state.selectedContactIds.clear(); await ctx.reloadContacts(); showToast(mT('Bulk action done!', 'Action groupée effectuée !'), 'ok'); }
    });
    secContacts.querySelectorAll('[data-cid]').forEach(row => {
      const cid = String(row.dataset.cid);
      const ctObj = filtered.find(x => String(x.id) === cid);

      row.onclick = (e) => {
        if (e.target.closest('input,button,a')) return;
        state.activeContactId = cid;
        if (state.contactViewMode === 'cards') state.contactViewMode = 'split';
        renderWorkspace(ctx, false);
      };

      // Drag & drop contact(s) into sidebar groups / Favorites / Shared Book
      if (ctObj && !ctObj.readonly_shared) {
        row.addEventListener('dragstart', (e) => {
          const ids = (state.selectedContactIds.has(cid) && state.selectedContactIds.size > 0)
            ? Array.from(state.selectedContactIds)
            : [cid];
          _draggedContactIds = ids;
          try {
            e.dataTransfer.setData('application/x-isrcontacts-ids', JSON.stringify({ ids }));
            e.dataTransfer.setData('text/plain', ctObj.name || ctObj.email || cid);
          } catch (_) {}
          e.dataTransfer.effectAllowed = 'copyMove';
          row.classList.add('ct-dragging');
        });
        row.addEventListener('dragend', () => {
          _draggedContactIds = null;
          row.classList.remove('ct-dragging');
          ctx.sideDynamic.querySelectorAll('.drag-target').forEach(el => el.classList.remove('drag-target'));
        });
      }

      // Right-click context menu on contact row / card
      row.addEventListener('contextmenu', (e) => {
        if (!ctObj) return;
        e.preventDefault();
        e.stopPropagation();
        const cx = e.clientX, cy = e.clientY;
        const isMulti = !ctObj.readonly_shared && state.selectedContactIds.has(cid) && state.selectedContactIds.size > 1;
        if (isMulti) {
          const ids = Array.from(state.selectedContactIds);
          const picked = pool.filter(x => ids.includes(String(x.id)));
          const ems = picked.map(x => x.email).filter(Boolean);
          const items = [];
          if (ems.length) {
            items.push({ ico: '✉️', label: mT(`Email ${ids.length} selected (BCC)`, `Écrire aux ${ids.length} sélectionnés (CCI)`), onClick: () => ctx.openComposeWindow({ bcc: ems.join(', ') }) });
            items.push('sep');
          }
          items.push({ ico: '🏷️', label: mT('Move to group...', 'Déplacer dans un groupe...'), onClick: () => openGroupPickerMenu(cx, cy, ids, ctx, 'set_category') });
          items.push({ ico: '➕', label: mT('Add to group...', 'Ajouter à un groupe...'), onClick: () => openGroupPickerMenu(cx, cy, ids, ctx, 'add_category') });
          items.push({ ico: '⭐', label: mT('Add to Favorites', 'Ajouter aux favoris'), onClick: async () => { const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op: 'favorite' }); if (r.ok) { state.selectedContactIds.clear(); await ctx.reloadContacts(); showToast(mT('Added to favorites!', 'Ajoutés aux favoris !'), 'ok'); } } });
          items.push({ ico: '🤝', label: mT('Share with IsrBox', 'Partager avec IsrBox'), onClick: async () => { const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op: 'share' }); if (r.ok) { state.selectedContactIds.clear(); await ctx.reloadContacts(); showToast(mT('Contacts shared!', 'Contacts partagés !'), 'ok'); } } });
          items.push('sep');
          items.push({ ico: '📤', label: mT('Export selection (.vcf)', 'Exporter la sélection (.vcf)'), onClick: () => U().downloadBlob(exportContactsVcfRich(picked), 'isrbox-selection.vcf', 'text/vcard;charset=utf-8') });
          items.push('sep');
          items.push({
            ico: '🗑️', danger: true,
            label: mT(`Delete ${ids.length} contacts`, `Supprimer les ${ids.length} contacts`),
            onClick: async () => {
              if (!confirm(mT(`Delete ${ids.length} contact(s)?`, `Supprimer ${ids.length} contact(s) ?`))) return;
              const r = await ctx.mailApi('contacts_bulk', { ids: ids.join(','), op: 'delete' });
              if (r.ok) { state.selectedContactIds.clear(); state.activeContactId = null; await ctx.reloadContacts(); showToast(mT('Contacts deleted', 'Contacts supprimés'), 'ok'); }
            }
          });
          showCtxMenu(cx, cy, items);
          return;
        }

        const waDigits = ((ctObj.socials && ctObj.socials.whatsapp) || ctObj.phone || '').replace(/\D+/g, '');
        const cleanTel = String(ctObj.phone || '').replace(/[^\d+]/g, '');
        const items = [];
        if (ctObj.email) items.push({ ico: '✉️', label: mT('Send Email', 'Écrire un email'), onClick: () => ctx.openComposeWindow({ to: ctObj.email }) });
        if (cleanTel) items.push({ ico: '📞', label: `${mT('Call', 'Appeler')} (${ctObj.phone})`, onClick: () => { window.location.href = `tel:${cleanTel}`; } });
        if (waDigits) items.push({ ico: '💬', label: 'WhatsApp', onClick: () => window.open(`https://wa.me/${waDigits}`, '_blank', 'noopener') });
        if (items.length) items.push('sep');

        items.push({
          ico: '✏️',
          label: ctObj.readonly_shared ? mT('Open details', 'Voir la fiche') : mT('Edit contact', 'Modifier la fiche'),
          onClick: () => {
            state.activeContactId = cid;
            state.contactViewMode = 'split';
            renderWorkspace(ctx, false);
          }
        });

        if (!ctObj.readonly_shared) {
          items.push({
            ico: ctObj.favorite ? '☆' : '⭐',
            label: ctObj.favorite ? mT('Remove from Favorites', 'Retirer des favoris') : mT('Add to Favorites', 'Ajouter aux favoris'),
            onClick: async () => {
              const r = await ctx.mailApi('contacts_bulk', { ids: cid, op: ctObj.favorite ? 'unfavorite' : 'favorite' });
              if (r.ok) { await ctx.reloadContacts(); showToast(ctObj.favorite ? mT('Removed from favorites', 'Retiré des favoris') : mT('Added to favorites!', 'Ajouté aux favoris !'), 'ok'); }
            }
          });
          items.push({ ico: '🏷️', label: mT('Move to group...', 'Déplacer vers un groupe...'), onClick: () => openGroupPickerMenu(cx, cy, [cid], ctx, 'set_category') });
          items.push({ ico: '➕', label: mT('Add to group...', 'Ajouter à un groupe...'), onClick: () => openGroupPickerMenu(cx, cy, [cid], ctx, 'add_category') });
          items.push({
            ico: ctObj.is_shared ? '🔒' : '🤝',
            label: ctObj.is_shared ? mT('Make private', 'Rendre privé') : mT('Share with IsrBox', 'Partager avec IsrBox'),
            onClick: async () => {
              const r = await ctx.mailApi('contacts_bulk', { ids: cid, op: ctObj.is_shared ? 'unshare' : 'share' });
              if (r.ok) { await ctx.reloadContacts(); showToast(ctObj.is_shared ? mT('Contact is now private', 'Contact rendu privé') : mT('Contact shared!', 'Contact partagé !'), 'ok'); }
            }
          });
        } else {
          items.push({
            ico: '📥',
            label: mT('Copy to my contacts', 'Copier dans mes contacts'),
            onClick: async () => {
              const copy = Object.assign({}, ctObj, { id: null, is_shared: false, readonly_shared: false });
              const r = await ctx.mailApi('contact_save', { payload: JSON.stringify(copy) });
              if (r.ok) { await ctx.reloadContacts(); showToast(mT('Copied to your contacts!', 'Copié dans vos contacts !'), 'ok'); }
            }
          });
        }

        items.push('sep');
        items.push({
          ico: '📋',
          label: mT('Copy contact info', 'Copier les coordonnées'),
          onClick: () => {
            const txt = [ctObj.name, [ctObj.job_title, ctObj.company].filter(Boolean).join(' — '), ctObj.email, ctObj.phone, [ctObj.address_street, ctObj.address_zip, ctObj.address_city, ctObj.address_country].filter(Boolean).join(', ')].filter(Boolean).join('\n');
            navigator.clipboard?.writeText(txt).then(() => showToast(mT('Contact copied!', 'Fiche copiée !'), 'ok'));
          }
        });
        items.push({ ico: '📱', label: mT('vCard QR Code', 'QR Code vCard'), onClick: () => openContactQrModal(ctx, ctObj) });
        items.push({ ico: '📤', label: mT('Export vCard (.vcf)', 'Exporter (.vcf)'), onClick: () => U().downloadBlob(exportContactsVcfRich([ctObj]), `${(ctObj.name || 'contact').replace(/[^\w.-]+/g, '_')}.vcf`, 'text/vcard;charset=utf-8') });

        if (!ctObj.readonly_shared) {
          items.push('sep');
          items.push({
            ico: '🗑️', danger: true,
            label: mT('Delete contact', 'Supprimer le contact'),
            onClick: async () => {
              if (!confirm(mT(`Delete "${ctObj.name}"?`, `Supprimer « ${ctObj.name} » ?`))) return;
              const r = await ctx.mailApi('contact_delete', { contact_id: ctObj.id });
              if (r.ok) {
                if (String(state.activeContactId) === cid) state.activeContactId = null;
                state.selectedContactIds.delete(cid);
                await ctx.reloadContacts();
                showToast(mT('Contact deleted', 'Contact supprimé'), 'ok');
              }
            }
          });
        }
        showCtxMenu(cx, cy, items);
      });
    });

    const emptyNew = secContacts.querySelector('.ml-ct-new-empty');
    if (emptyNew) emptyNew.onclick = () => renderWorkspace(ctx, true);
    const emptyAi = secContacts.querySelector('.ml-ct-ai-empty');
    if (emptyAi) emptyAi.onclick = () => openAiSignatureExtract(ctx);

    if (!active || state.contactViewMode !== 'split') return;

    let draftPhotoData = active.photo_data || '';
    const photoInp = secContacts.querySelector('#ct-photo-inp');
    const photoWrap = secContacts.querySelector('.ct-photo-wrap');
    if (photoWrap && photoInp) {
      photoWrap.onclick = () => photoInp.click();
      photoInp.onchange = async (e) => {
        const f = e.target.files[0]; if (!f) return;
        try {
          draftPhotoData = await resizeImageToDataUrl(f, 220);
          active.photo_data = draftPhotoData;
          photoWrap.innerHTML = `${avatarHtml({ photo_data: draftPhotoData }, 62)}<span class="ct-photo-cam">📷</span>`;
          photoWrap.appendChild(photoInp);
        } catch (_) { showToast(mT('Invalid image', 'Image invalide'), 'err'); }
      };
    }
    const rmPhoto = secContacts.querySelector('#ct-rm-photo');
    if (rmPhoto) rmPhoto.onclick = () => { draftPhotoData = ''; active.photo_data = ''; renderWorkspace(ctx, editNew, active); };

    const bindRmRows = () => secContacts.querySelectorAll('.ct-rm-row').forEach(b => b.onclick = () => b.closest('.ct-dyn-row')?.remove());
    bindRmRows();
    const addPh = secContacts.querySelector('#ct-add-ph');
    if (addPh) addPh.onclick = () => {
      secContacts.querySelector('#ct-ph-rows').insertAdjacentHTML('beforeend', `<div class="ct-dyn-row"><select class="ct-ph-lbl" style="width:86px;padding:3px;font-size:.73rem"><option>Mobile</option><option>Travail</option><option>Domicile</option><option>Autre</option></select><input type="tel" class="ct-ph-val" placeholder="+33..." style="flex:1"><button type="button" class="cmd-btn ct-rm-row" style="padding:2px 5px">×</button></div>`);
      bindRmRows();
    };
    const addEm = secContacts.querySelector('#ct-add-em');
    if (addEm) addEm.onclick = () => {
      secContacts.querySelector('#ct-em-rows').insertAdjacentHTML('beforeend', `<div class="ct-dyn-row"><select class="ct-em-lbl" style="width:86px;padding:3px;font-size:.73rem"><option>Principal</option><option>Travail</option><option>Personnel</option><option>Autre</option></select><input type="email" class="ct-em-val" placeholder="nom@domaine.fr" style="flex:1"><button type="button" class="cmd-btn ct-rm-row" style="padding:2px 5px">×</button></div>`);
      bindRmRows();
    };

    const sendBtn = secContacts.querySelector('.ml-ct-send-mail');
    if (sendBtn) sendBtn.onclick = () => ctx.openComposeWindow({ to: active.email });
    const qrBtn = secContacts.querySelector('#ct-qr-btn');
    if (qrBtn) qrBtn.onclick = () => openContactQrModal(ctx, active);
    const vcfOne = secContacts.querySelector('#ct-vcf-one');
    if (vcfOne) vcfOne.onclick = () => U().downloadBlob(exportContactsVcfRich([active]), `${(active.name || 'contact').replace(/[^\w.-]+/g, '_')}.vcf`, 'text/vcard;charset=utf-8');
    const copyBtn = secContacts.querySelector('#ct-copy-btn');
    if (copyBtn) copyBtn.onclick = () => {
      const txt = [active.name, [active.job_title, active.company].filter(Boolean).join(' — '), active.email, active.phone, [active.address_street, active.address_zip, active.address_city, active.address_country].filter(Boolean).join(', ')].filter(Boolean).join('\n');
      navigator.clipboard?.writeText(txt).then(() => showToast(mT('Contact copied!', 'Fiche copiée !'), 'ok'));
    };
    const aiBtn = secContacts.querySelector('#ct-ai-parse');
    if (aiBtn) aiBtn.onclick = () => openAiSignatureExtract(ctx);
    const favBtn = secContacts.querySelector('#ct-fav-btn');
    if (favBtn) favBtn.onclick = async () => {
      const r = await ctx.mailApi('contacts_bulk', { ids: String(active.id), op: active.favorite ? 'unfavorite' : 'favorite' });
      if (r.ok) await ctx.reloadContacts();
    };
    const delBtn = secContacts.querySelector('.ml-ct-delete');
    if (delBtn) delBtn.onclick = async () => {
      if (!confirm(mT(`Delete "${active.name}"?`, `Supprimer « ${active.name} » ?`))) return;
      const r = await ctx.mailApi('contact_delete', { contact_id: active.id });
      if (r.ok) { state.activeContactId = null; await ctx.reloadContacts(); showToast(mT('Contact deleted', 'Contact supprimé'), 'ok'); }
    };

    const histBtn = secContacts.querySelector('#ct-load-hist');
    if (histBtn) histBtn.onclick = async () => {
      const histEl = secContacts.querySelector('#ct-mail-hist');
      histEl.textContent = mT('Searching emails...', 'Recherche des emails...');
      const r = await ctx.mailApi('messages', {
        account_id: ctx.state.accountId, folder: 'INBOX', page: 1, limit: 10,
        query: active.email, filter: 'all', adv_json: JSON.stringify({ all_folders: true })
      });
      if (!r.ok || !(r.messages || []).length) {
        histEl.textContent = mT('No emails found for this contact.', 'Aucun email trouvé avec ce contact.');
        return;
      }
      histEl.innerHTML = r.messages.slice(0, 8).map(m => `
        <div class="ml-up-item ct-hist-open" data-uid="${escHtml(m.uid)}" data-fld="${escHtml(m.folder)}" style="display:flex;justify-content:space-between;gap:8px;padding:5px 8px">
          <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><strong>${escHtml(m.subject)}</strong> <small style="color:var(--win-muted)">(${escHtml(m.folder)})</small></span>
          <small style="color:var(--win-muted);white-space:nowrap">${escHtml(m.date)}</small>
        </div>`).join('');
      histEl.querySelectorAll('.ct-hist-open').forEach(el => el.onclick = () => {
        ctx.openMailFromHistory(el.dataset.uid, el.dataset.fld);
      });
    };

    const saveBtn = secContacts.querySelector('#ct-f-save');
    if (saveBtn) saveBtn.onclick = async () => {
      const phonesOut = Array.from(secContacts.querySelectorAll('#ct-ph-rows .ct-dyn-row')).map(row => ({
        label: row.querySelector('.ct-ph-lbl').value,
        value: row.querySelector('.ct-ph-val').value.trim()
      })).filter(x => x.value);
      const emailsOut = Array.from(secContacts.querySelectorAll('#ct-em-rows .ct-dyn-row')).map(row => ({
        label: row.querySelector('.ct-em-lbl').value,
        value: row.querySelector('.ct-em-val').value.trim()
      })).filter(x => x.value);
      const payload = {
        id: active.id || null,
        first_name: secContacts.querySelector('#ct-f-first').value.trim(),
        last_name: secContacts.querySelector('#ct-f-last').value.trim(),
        name: secContacts.querySelector('#ct-f-name').value.trim(),
        nickname: secContacts.querySelector('#ct-f-nick').value.trim(),
        job_title: secContacts.querySelector('#ct-f-job').value.trim(),
        company: secContacts.querySelector('#ct-f-comp').value.trim(),
        phones: phonesOut,
        emails: emailsOut,
        address_street: secContacts.querySelector('#ct-f-street').value.trim(),
        address_zip: secContacts.querySelector('#ct-f-zip').value.trim(),
        address_city: secContacts.querySelector('#ct-f-city').value.trim(),
        address_country: secContacts.querySelector('#ct-f-country').value.trim(),
        category: secContacts.querySelector('#ct-f-cat').value.trim(),
        birthday: secContacts.querySelector('#ct-f-bday').value.trim(),
        website: secContacts.querySelector('#ct-f-web').value.trim(),
        socials: {
          whatsapp: secContacts.querySelector('#ct-f-wa').value.trim(),
          linkedin: secContacts.querySelector('#ct-f-li').value.trim(),
          telegram: secContacts.querySelector('#ct-f-tg').value.trim()
        },
        notes: secContacts.querySelector('#ct-f-notes').value.trim(),
        is_shared: secContacts.querySelector('#ct-f-shared').checked,
        avatar_color: secContacts.querySelector('#ct-f-acol').value,
        favorite: Boolean(active.favorite),
        photo_data: draftPhotoData
      };
      const r = await ctx.mailApi('contact_save', { payload: JSON.stringify(payload) });
      if (!r.ok) { showToast(r.error || 'Error', 'err'); return; }
      state.activeContactId = r.id;
      if (!active.id) {
        if (['__fav__', '__shared__', '__dir__'].includes(state.contactCat) || (state.contactCat !== 'all' && !(payload.category || '').toLowerCase().includes(state.contactCat.toLowerCase()))) {
          state.contactCat = 'all';
        }
        state.contactLetter = '';
      }
      await ctx.reloadContacts();
      showToast(mT('Contact saved!', 'Contact enregistré !'), 'ok');
    };
  }

  function openAiSignatureExtract(ctx) {
    if (typeof window.openAiAssistModal !== 'function') {
      showToast(mT('Local AI is not available.', 'IA locale non disponible.'), 'err');
      return;
    }
    const raw = prompt(mT('Paste an email signature or contact info:', 'Collez une signature d\'email ou des coordonnées :'));
    if (!raw || !raw.trim()) return;
    window.openAiAssistModal({
      title: '✨ ' + mT('AI Contact Extraction', 'Extraction de contact par IA'),
      sourceText: raw.trim(),
      defaultTask: 'contact_extract',
      tasks: [{ id: 'contact_extract', ico: '📇', lbl: mT('Extract contact JSON', 'Extraire la fiche') }],
      applyLabel: mT('Fill contact form', 'Remplir la fiche'),
      onApply: (aiText) => {
        try {
          const clean = String(aiText || '').trim().replace(/^```json\s*|\s*```$/g, '');
          const obj = JSON.parse(clean);
          const pre = {
            first_name: obj.first_name || '',
            last_name: obj.last_name || '',
            name: obj.name || `${obj.first_name || ''} ${obj.last_name || ''}`.trim(),
            job_title: obj.job_title || '',
            company: obj.company || '',
            emails: obj.email ? [{ label: 'Principal', value: obj.email }] : [{ label: 'Principal', value: '' }],
            phones: obj.phone ? [{ label: 'Mobile', value: obj.phone }] : [{ label: 'Mobile', value: '' }],
            address_street: obj.address_street || '',
            address_zip: obj.address_zip || '',
            address_city: obj.address_city || '',
            address_country: obj.address_country || '',
            website: obj.website || '',
            notes: obj.notes || ''
          };
          renderWorkspace(ctx, true, pre);
          showToast(mT('Contact form pre-filled by AI!', 'Fiche pré-remplie par l\'IA !'), 'ok');
        } catch (_) {
          showToast(mT('Could not parse AI JSON output.', 'Format JSON non reconnu.'), 'err');
        }
      }
    });
  }

  window.IsrContactsPro = {
    renderSidebar,
    renderWorkspace,
    openCardDavModal,
    exportContactsVcfRich,
    exportContactsCsv,
    parseVcfRich
  };
})();
