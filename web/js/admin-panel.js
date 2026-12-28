function smFmtNetBytes(b) {
  const n = Number(b || 0);
  if (!n) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(Math.floor(Math.log(n) / Math.log(1024)), u.length - 1);
  return (n / Math.pow(1024, i)).toFixed(2) + ' ' + u[i];
}

// Samba Manager — Module Administration Serveur (chargé si is_admin est actif)
window.SAMBA_ADMIN_LOADED = true;



async function openAdminPeerQr(username) {
  const fd = new FormData();
  fd.append('csrf', CSRF_TOKEN);
  fd.append('action', 'ajax_admin');
  fd.append('sub_action', 'wg_peer_config');
  fd.append('user', username);
  const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
  const j = await r.json();
  if (!j.ok) { showToast(j.error || 'Error', 'err'); return; }
  showWgConfigModal(j);
}

function openAdminWindow(initialTab = 'users') {
  if (!IS_ADMIN) return;
  const meta = createOSWindow({
    title: t('desk_admin'),
    icon: '🛡️',
    width: 1100,
    height: 690,
    type: 'admin',
    singletonKey: 'admin_hub'
  });
  if (!meta.bodyEl.hasChildNodes()) {
    const tpl = document.getElementById('tpl-admin-hub');
    if (tpl) meta.bodyEl.appendChild(tpl.content.cloneNode(true));
    meta.adminActiveTab = initialTab;
    meta._stopMonPoll = () => {
      if (meta._monPollTimer) {
        clearInterval(meta._monPollTimer);
        meta._monPollTimer = null;
      }
    };
    if (Array.isArray(meta.cleanups)) meta.cleanups.push(meta._stopMonPoll);
    meta.bodyEl.querySelectorAll('.admin-tab-btn').forEach(btn => {
      btn.onclick = () => {
        meta.adminActiveTab = btn.dataset.atab;
        renderAdminHub(meta);
      };
    });
    meta.bodyEl.querySelector('.admin-refresh-btn').onclick = () => refreshAdminStatus(meta);
    meta.bodyEl.querySelector('.admin-chk-upd-btn').onclick = () => checkAppUpdate(meta, false);
    meta.bodyEl.querySelector('.admin-do-upd-btn').onclick = () => runAppUpdate(meta);
    checkAppUpdate(meta, true);
  } else if (initialTab) {
    meta.adminActiveTab = initialTab;
  }
  applyTranslations(meta.el);
  renderAdminHub(meta);
}

function renderAdminHub(meta) {
  const b = meta.bodyEl;
  const tab = meta.adminActiveTab || 'users';
  if (typeof meta._stopMonPoll === 'function') meta._stopMonPoll();
  if (tab === 'monitoring') {
    meta._monPollTimer = setInterval(() => {
      if (!meta.el || !meta.el.isConnected || meta.adminActiveTab !== 'monitoring') {
        if (typeof meta._stopMonPoll === 'function') meta._stopMonPoll();
        return;
      }
      if (meta._monPollBusy) return;
      meta._monPollBusy = true;
      refreshAdminMonitoring(meta).finally(() => {
        meta._monPollBusy = false;
      });
    }, 3000);
  }
  meta.titleEl.textContent = `${t('desk_admin')} — ${t('tab_' + tab)}`;
  meta.taskLabelEl.textContent = t('desk_admin');

  b.querySelectorAll('.admin-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.atab === tab);
  });

  const d = adminStatusData || {};
  const box = b.querySelector('.admin-tab-content');
  const dataPath = d.disk?.path || '/data';
  const diskPct = parseInt(d.disk?.used_pct || 0, 10);
  const bdiskPct = parseInt(d.backup_disk?.used_pct || 0, 10);
  const users = d.users || [];
  const groups = d.groups || [];
  const backups = d.backups || [];
  const logs = d.logs || [];
  const mounts = d.mounts || [];
  const wg = d.wireguard || {};

  const kpiHtml = `
    <div class="kpi-grid">
      <div class="kpi"><span>${escHtml(t('kpi_users'))}</span><strong>${users.length}</strong></div>
      <div class="kpi"><span>${escHtml(t('kpi_groups'))}</span><strong>${groups.length}</strong></div>
      <div class="kpi"><span>${escHtml(t('kpi_backups'))}</span><strong>${backups.length}</strong></div>
      <div class="kpi">
        <span>${escHtml(t('kpi_disk'))} (${escHtml(dataPath)})</span>
        <strong>${escHtml((d.disk?.used_gb ?? 0) + ' / ' + (d.disk?.total_gb ?? 0) + ' GB (' + diskPct + '%)')}</strong>
        <div class="bar ${diskPct >= 95 ? 'crit' : (diskPct >= 80 ? 'warn' : '')}"><div style="width:${diskPct}%"></div></div>
      </div>
    </div>`;

  if (tab === 'users') {
    const rows = users.map(u => {
      const slug = u.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const curQ = Math.round((u.hard_kb || 0) / 1048576);
      const usedGb = ((u.used_kb || 0) / 1048576).toFixed(2);
      const pct = u.hard_kb > 0 ? Math.min(100, Math.round((u.used_kb / u.hard_kb) * 100)) : 0;
      const gTags = (u.groups || []).length ? u.groups.map(g => `<span class="tag">${escHtml(g)}</span>`).join('') : '-';
      const presetsHtml = QUOTA_PRESETS.map(([v, l]) => `<button type="button" class="preset-btn" onclick="setSiblingInputVal(this, ${v})">${l}</button>`).join('');
      return `<tr>
        <td><strong>${escHtml(u.name)}</strong></td>
        <td>
          <small>${u.hard_kb > 0 ? `${usedGb} / ${curQ} GB (${pct}%)` : `${usedGb} GB / ∞`}</small>
          ${u.hard_kb > 0 ? `<div class="bar ${pct>=95?'crit':(pct>=80?'warn':'')}"><div style="width:${pct}%"></div></div>` : ''}
          <div style="margin-top:4px">${gTags}</div>
        </td>
        <td>
          <div class="act-row">
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'u-quota-${slug}')">Quota</button>
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'u-pass-${slug}')">Password</button>
            <button type="button" class="btn-win sec" onclick="openAdminPeerQr(${escHtml(JSON.stringify(u.name))})">🔒 VPN</button>
            <button type="button" class="btn-win danger" onclick="toggleDrawer(this, 'u-del-${slug}')">${escHtml(t('cmd_del'))}</button>
          </div>
          <div class="drawer drawer-u-quota-${slug}">
            <div class="preset-grid">${presetsHtml}</div>
            <form onsubmit="handleAdminForm(event, this)" class="act-row">
              <input type="hidden" name="sub_action" value="user_quota">
              <input type="hidden" name="user" value="${escHtml(u.name)}">
              <input type="number" name="quota" min="0" value="${curQ}" class="w-num">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </form>
          </div>
          <div class="drawer drawer-u-pass-${slug}">
            <form onsubmit="handleAdminForm(event, this)" class="act-row">
              <input type="hidden" name="sub_action" value="passwd">
              <input type="hidden" name="user" value="${escHtml(u.name)}">
              <input type="password" name="pass" placeholder="${escHtml(t('lbl_new_pass'))}" required class="w-pass">
              <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
            </form>
          </div>
          <div class="drawer danger-box drawer-u-del-${slug}">
            <form onsubmit="handleAdminForm(event, this)" class="act-stack">
              <input type="hidden" name="sub_action" value="del_user">
              <input type="hidden" name="user" value="${escHtml(u.name)}">
              <label style="font-size:.82rem;color:var(--danger);display:flex;align-items:center;gap:6px;cursor:pointer">
                <input type="checkbox" name="del_dir" value="1"> ${escHtml(dataPath)}/users/${escHtml(u.name)}
              </label>
              <div class="act-row"><button type="submit" class="btn-win danger">${escHtml(t('btn_confirm'))}</button></div>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `${kpiHtml}
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('adm_users_h'))}</h2></div>
        <form onsubmit="handleAdminForm(event, this)" class="add-bar">
          <input type="hidden" name="sub_action" value="add_user">
          <input type="text" name="user" placeholder="${escHtml(t('ph_username'))}" required pattern="[a-zA-Z0-9._-]+">
          <input type="password" name="pass" placeholder="${escHtml(t('ph_password'))}" required>
          <input type="number" name="quota" placeholder="GB" min="0" value="0">
          <button type="submit" class="btn-win">${escHtml(t('btn_add'))}</button>
        </form>
        <table class="win-table">
          <colgroup><col style="width:20%"><col style="width:30%"><col style="width:50%"></colgroup>
          <thead><tr><th>${escHtml(t('th_account'))}</th><th>${escHtml(t('th_qg'))}</th><th>${escHtml(t('th_mgmt'))}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('adm_adm_h'))}</h2></div>
        <form onsubmit="handleAdminForm(event, this)" class="act-row">
          <input type="hidden" name="sub_action" value="set_admins">
          <input type="text" name="admin_users" value="${escHtml((d.admin_users || [CUR_USER]).join(', '))}" required style="flex:1">
          <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
        </form>
      </div>`;
  } else if (tab === 'groups') {
    const rows = groups.map(g => {
      const slug = g.name.replace(/[^a-zA-Z0-9_-]/g, '_');
      const curQ = Math.round((g.hard_kb || 0) / 1048576);
      const usedGb = ((g.used_kb || 0) / 1048576).toFixed(2);
      const pct = g.hard_kb > 0 ? Math.min(100, Math.round((g.used_kb / g.hard_kb) * 100)) : 0;
      const mems = g.members || [];
      const presetsHtml = QUOTA_PRESETS.map(([v, l]) => `<button type="button" class="preset-btn" onclick="setSiblingInputVal(this, ${v})">${l}</button>`).join('');
      const chipsHtml = users.map(u => {
        const isM = mems.includes(u.name);
        return `<form onsubmit="handleAdminForm(event, this)" style="display:inline">
          <input type="hidden" name="sub_action" value="group_member">
          <input type="hidden" name="mode" value="${isM ? 'del' : 'add'}">
          <input type="hidden" name="group" value="${escHtml(g.name)}">
          <input type="hidden" name="user" value="${escHtml(u.name)}">
          <button type="submit" class="member-chip ${isM ? 'in-group' : ''}"><span>${escHtml(u.name)}</span><span>${isM ? '×' : '+'}</span></button>
        </form>`;
      }).join('');
      return `<tr>
        <td>
          <strong>${escHtml(g.name)}</strong><br>
          <small style="color:var(--win-muted)">\\\\${escHtml(HOSTNAME)}\\${escHtml(g.name)}</small><br>
          <small>${g.hard_kb > 0 ? `${usedGb} / ${curQ} GB (${pct}%)` : `${usedGb} GB / ∞`}</small>
          ${g.hard_kb > 0 ? `<div class="bar ${pct>=95?'crit':(pct>=80?'warn':'')}"><div style="width:${pct}%"></div></div>` : ''}
        </td>
        <td>
          <span class="tip-badge">👥 ${mems.length}${mems.length ? `<span class="tip-box">${escHtml(mems.join(', '))}</span>` : ''}</span>
        </td>
        <td>
          <div class="act-row">
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'g-mem-${slug}')">${escHtml(t('th_members'))}</button>
            <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'g-quota-${slug}')">Quota</button>
            <button type="button" class="btn-win danger" onclick="toggleDrawer(this, 'g-del-${slug}')">${escHtml(t('cmd_del'))}</button>
          </div>
          <div class="drawer drawer-g-mem-${slug}"><div class="member-chip-list">${chipsHtml}</div></div>
          <div class="drawer drawer-g-quota-${slug}">
            <div class="preset-grid">${presetsHtml}</div>
            <form onsubmit="handleAdminForm(event, this)" class="act-row">
              <input type="hidden" name="sub_action" value="group_quota">
              <input type="hidden" name="group" value="${escHtml(g.name)}">
              <input type="number" name="quota" min="0" value="${curQ}" class="w-num">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </form>
          </div>
          <div class="drawer danger-box drawer-g-del-${slug}">
            <form onsubmit="handleAdminForm(event, this)" class="act-stack">
              <input type="hidden" name="sub_action" value="del_group">
              <input type="hidden" name="group" value="${escHtml(g.name)}">
              <label style="font-size:.82rem;color:var(--danger);display:flex;align-items:center;gap:6px;cursor:pointer">
                <input type="checkbox" name="del_dir" value="1"> ${escHtml(dataPath)}/groups/${escHtml(g.name)}
              </label>
              <div class="act-row"><button type="submit" class="btn-win danger">${escHtml(t('btn_confirm'))}</button></div>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `${kpiHtml}
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('adm_groups_h'))}</h2></div>
        <form onsubmit="handleAdminForm(event, this)" class="add-bar group-bar">
          <input type="hidden" name="sub_action" value="add_group">
          <input type="text" name="group" placeholder="${escHtml(t('ph_group_name'))}" required pattern="[a-zA-Z0-9_-]+">
          <input type="number" name="quota" placeholder="GB" min="0" value="0">
          <button type="submit" class="btn-win">${escHtml(t('btn_create'))}</button>
        </form>
        <table class="win-table">
          <colgroup><col style="width:32%"><col style="width:20%"><col style="width:48%"></colgroup>
          <thead><tr><th>${escHtml(t('th_group'))}</th><th>${escHtml(t('th_members'))}</th><th>${escHtml(t('th_mgmt'))}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  } else if (tab === 'backups') {
    const curDays = (d.schedule?.days || '*') === '*' ? WEEK_DAYS.map(x => x[0]) : String(d.schedule.days).split(',');
    const dayChecks = WEEK_DAYS.map(([en]) => `<label class="day-chk"><input type="checkbox" name="sched_days[]" value="${en}" ${curDays.includes(en) ? 'checked' : ''}> ${escHtml(t('day_' + en.toLowerCase()))}</label>`).join('');
    const rows = backups.map(bk => {
      const bId = parseInt(bk.id, 10);
      const uList = bk.saved_users || [];
      const gList = bk.saved_groups || [];
      const uBtns = uList.map(su => `<form onsubmit="handleAdminForm(event, this)" style="display:inline"><input type="hidden" name="sub_action" value="restore"><input type="hidden" name="backup_id" value="${bId}"><input type="hidden" name="restore_scope" value="user:${escHtml(su)}"><button type="submit" class="restore-item-btn">👤 ${escHtml(su)}</button></form>`).join('');
      const gBtns = gList.map(sg => `<form onsubmit="handleAdminForm(event, this)" style="display:inline"><input type="hidden" name="sub_action" value="restore"><input type="hidden" name="backup_id" value="${bId}"><input type="hidden" name="restore_scope" value="group:${escHtml(sg)}"><button type="submit" class="restore-item-btn">👥 ${escHtml(sg)}</button></form>`).join('');
      return `<tr>
        <td><strong>${escHtml(bk.name)}</strong><br><small style="color:var(--win-muted)">${escHtml(bk.snap_base || '')}</small></td>
        <td><span class="tag ${bk.is_auto ? 'plan' : ''}">${escHtml(bk.is_auto ? t('bkp_auto') : t('bkp_man'))}</span></td>
        <td>
          <span class="tip-badge">👤 ${uList.length}${uList.length ? `<span class="tip-box">${escHtml(uList.join(', '))}</span>` : ''}</span>
          <span class="tip-badge">👥 ${gList.length}${gList.length ? `<span class="tip-box">${escHtml(gList.join(', '))}</span>` : ''}</span>
        </td>
        <td><small>Conf: ${escHtml(bk.conf_kb)} KB<br>Data: ${escHtml(bk.data_size)}</small></td>
        <td>
          <div class="act-stack">
            <div class="act-row">
              <form onsubmit="handleAdminForm(event, this)" style="display:inline">
                <input type="hidden" name="sub_action" value="restore"><input type="hidden" name="backup_id" value="${bId}"><input type="hidden" name="restore_scope" value="all">
                <button type="submit" class="btn-win">${escHtml(t('btn_rest_all'))}</button>
              </form>
              <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'b-users-${bId}')">${escHtml(t('btn_user'))}</button>
              <button type="button" class="btn-win sec" onclick="toggleDrawer(this, 'b-shares-${bId}')">${escHtml(t('btn_share'))}</button>
            </div>
            <div class="drawer drawer-b-users-${bId}"><div class="restore-list">${uBtns}</div></div>
            <div class="drawer drawer-b-shares-${bId}">
              <div class="restore-list">
                <form onsubmit="handleAdminForm(event, this)" style="display:inline">
                  <input type="hidden" name="sub_action" value="restore"><input type="hidden" name="backup_id" value="${bId}"><input type="hidden" name="restore_scope" value="public">
                  <button type="submit" class="restore-item-btn">🌐 Public</button>
                </form>
                ${gBtns}
              </div>
            </div>
            <div class="act-row">
              <a class="btn-win sec" href="?download_id=${bId}">Conf (.tar.gz)</a>
              <form onsubmit="handleAdminForm(event, this)" style="display:inline">
                <input type="hidden" name="sub_action" value="del_backup"><input type="hidden" name="backup_id" value="${bId}">
                <button type="submit" class="btn-win danger">${escHtml(t('cmd_del'))}</button>
              </form>
            </div>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2>${escHtml(t('adm_bkp_h'))}</h2>
            <small style="color:var(--win-muted)">Path: <strong>${escHtml(d.backup_disk?.path || '/mnt/backup-data')}</strong></small>
          </div>
          <form onsubmit="handleAdminForm(event, this)">
            <input type="hidden" name="sub_action" value="backup_manual">
            <button type="submit" class="btn-win">${escHtml(t('btn_bkp_now'))}</button>
          </form>
        </div>
        <table class="win-table">
          <colgroup><col style="width:24%"><col style="width:11%"><col style="width:20%"><col style="width:12%"><col style="width:33%"></colgroup>
          <thead><tr><th>${escHtml(t('th_bkp'))}</th><th>Type</th><th>${escHtml(t('th_inc'))}</th><th>${escHtml(t('col_size'))}</th><th>${escHtml(t('th_rest'))}</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="two-col" style="margin-top:14px">
        <div class="card">
          <div class="card-header"><h2>${escHtml(t('adm_sch_h'))}</h2></div>
          <form onsubmit="handleAdminForm(event, this)">
            <input type="hidden" name="sub_action" value="set_schedule">
            <div class="day-grid">${dayChecks}</div>
            <div class="act-row" style="margin-top:12px">
              <input type="time" name="sched_time" value="${escHtml(d.schedule?.time || '02:30')}" required style="width:120px">
              <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
            </div>
          </form>
        </div>
        <div class="card">
          <div class="card-header"><h2>${escHtml(t('adm_ret_h'))}</h2></div>
          <form onsubmit="handleAdminForm(event, this)" class="act-row">
            <input type="hidden" name="sub_action" value="set_retention">
            <label style="font-size:.86rem">${escHtml(t('lbl_ret'))}</label>
            <input type="number" name="count" min="1" max="365" value="${parseInt(d.retention?.count || 10, 10)}" class="w-num">
            <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
          </form>
        </div>
      </div>`;
  } else if (tab === 'disk') {
    const mountRows = mounts.map(m => {
      const base = m.mount === '/' ? '/mnt' : m.mount.replace(/\/+$/, '');
      const sugData = m.mount === '/' ? '/data' : (base + '/samba-data');
      const sugBkp = base + '/samba-backups';
      return `<tr>
        <td><strong>${escHtml(m.mount)}</strong><br><small style="color:var(--win-muted)">${escHtml(m.device)}</small></td>
        <td>
          <small>${m.used_gb} / ${m.total_gb} GB (${m.used_pct}%) — Free: ${m.free_gb} GB</small>
          <div class="bar ${m.used_pct>=95?'crit':(m.used_pct>=80?'warn':'')}"><div style="width:${m.used_pct}%"></div></div>
        </td>
        <td style="text-align:right">
          <div class="act-row" style="justify-content:flex-end">
            <button type="button" class="btn-win sec" onclick="pickDataMountPath(${escHtml(JSON.stringify(sugData))})">${escHtml(t('disk_use_data'))}</button>
            <button type="button" class="btn-win sec" onclick="pickBackupMountPath(${escHtml(JSON.stringify(sugBkp))})">${escHtml(t('disk_use_bkp'))}</button>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="two-col">
        <div class="card">
          <div class="card-header"><h2>${escHtml(t('disk_data_h'))}</h2></div>
          <div style="margin-bottom:10px">
            <small style="color:var(--win-muted)">${escHtml(t('disk_data_cur'))}: <strong>${escHtml(dataPath)}</strong> (mount: ${escHtml(d.disk?.mount || '/')})</small><br>
            <small style="color:var(--win-muted)">${escHtml((d.disk?.used_gb ?? 0) + ' / ' + (d.disk?.total_gb ?? 0) + ' GB (' + diskPct + '%) — Free: ' + (d.disk?.free_gb ?? 0) + ' GB')}</small>
            <div class="bar ${diskPct >= 95 ? 'crit' : (diskPct >= 80 ? 'warn' : '')}"><div style="width:${diskPct}%"></div></div>
          </div>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack">
            <input type="hidden" name="sub_action" value="set_data_dir">
            <input type="text" id="inp-admin-data-dir" name="data_dir" value="${escHtml(dataPath)}" required>
            <label style="font-size:.82rem;display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:4px">
              <input type="checkbox" name="move_data" value="1">
              <span>${escHtml(t('disk_data_move_chk'))}</span>
            </label>
            <div class="act-row" style="margin-top:6px">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </div>
          </form>
        </div>

        <div class="card">
          <div class="card-header"><h2>${escHtml(t('adm_dsk_h'))}</h2></div>
          <div style="margin-bottom:10px">
            <small style="color:var(--win-muted)">${escHtml(t('disk_cur_path'))}: <strong>${escHtml(d.backup_disk?.path || '/mnt/backup-data')}</strong> (mount: ${escHtml(d.backup_disk?.mount || '/')})</small><br>
            <small style="color:var(--win-muted)">${escHtml((d.backup_disk?.used_gb ?? 0) + ' / ' + (d.backup_disk?.total_gb ?? 0) + ' GB (' + bdiskPct + '%)')}</small>
            <div class="bar ${bdiskPct >= 95 ? 'crit' : (bdiskPct >= 80 ? 'warn' : '')}"><div style="width:${bdiskPct}%"></div></div>
          </div>
          <form onsubmit="handleAdminForm(event, this)" class="act-stack">
            <input type="hidden" name="sub_action" value="set_backup_dir">
            <input type="text" id="inp-admin-backup-dir" name="backup_dir" value="${escHtml(d.backup_disk?.path || '/mnt/backup-data')}" required>
            <label style="font-size:.82rem;display:flex;align-items:center;gap:6px;cursor:pointer;margin-top:4px">
              <input type="checkbox" name="move_backups" value="1">
              <span>${escHtml(t('disk_move_chk'))}</span>
            </label>
            <div class="act-row" style="margin-top:6px">
              <button type="submit" class="btn-win">${escHtml(t('btn_apply'))}</button>
            </div>
          </form>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('disk_mounts_h'))}</h2></div>
        <table class="win-table">
          <colgroup><col style="width:28%"><col style="width:44%"><col style="width:28%"></colgroup>
          <thead><tr><th>Mount / Device</th><th>${escHtml(t('col_size'))}</th><th></th></tr></thead>
          <tbody>${mountRows}</tbody>
        </table>
      </div>`;
  } else if (tab === 'vpn') {
    const peers = wg.peers || [];
    const subnet = wg.subnet || '10.66.66';
    const splitVal = `${subnet}.0/24`;
    const peerRows = peers.map(p => {
      const online = p.handshake && (Math.floor(Date.now() / 1000) - p.handshake) < 180;
      const hsTxt = p.handshake ? new Date(p.handshake * 1000).toLocaleTimeString(typeof getUILocale === 'function' ? getUILocale() : 'en-GB') : '—';
      return `<tr>
        <td><strong>${escHtml(p.username)}</strong></td>
        <td><code>${escHtml(p.ip)}</code></td>
        <td>
          <span class="tag" style="border-color:${p.enabled ? (online ? 'var(--ok)' : 'var(--win-accent)') : 'var(--danger)'};color:${p.enabled ? (online ? 'var(--ok)' : 'var(--win-text)') : 'var(--danger)'}">
            ${p.enabled ? (online ? '● Online' : escHtml(t('wg_active'))) : escHtml(t('wg_disabled'))}
          </span><br>
          <small style="color:var(--win-muted)">HS: ${escHtml(hsTxt)} | ↓${smFmtNetBytes(p.rx)} ↑${smFmtNetBytes(p.tx)}</small>
        </td>
        <td>
          <div class="act-row">
            <button type="button" class="btn-win sec" onclick="openAdminPeerQr(${escHtml(JSON.stringify(p.username))})">📱 QR</button>
            <a class="btn-win sec" href="?download_wg=${encodeURIComponent(p.username)}">⬇️ .conf</a>
            <form onsubmit="handleAdminForm(event, this)" style="display:inline">
              <input type="hidden" name="sub_action" value="wg_toggle">
              <input type="hidden" name="user" value="${escHtml(p.username)}">
              <input type="hidden" name="enabled" value="${p.enabled ? '0' : '1'}">
              <button type="submit" class="btn-win sec">${p.enabled ? '⏸' : '▶'}</button>
            </form>
            <form onsubmit="handleAdminForm(event, this)" style="display:inline">
              <input type="hidden" name="sub_action" value="wg_internet">
              <input type="hidden" name="user" value="${escHtml(p.username)}">
              <input type="hidden" name="internet" value="${p.internet_access ? '0' : '1'}">
              <button type="submit" class="btn-win sec" title="${escHtml(t('btn_vpn_inet'))}">${p.internet_access ? '🌐 ON' : '🌐 OFF'}</button>
            </form>
            <form onsubmit="handleAdminForm(event, this)" style="display:inline">
              <input type="hidden" name="sub_action" value="wg_regen">
              <input type="hidden" name="user" value="${escHtml(p.username)}">
              <button type="submit" class="btn-win danger" title="${escHtml(t('wg_regen'))}">🔑</button>
            </form>
          </div>
        </td>
      </tr>`;
    }).join('');

    box.innerHTML = `
      <div class="card">
        <div class="card-header">
          <div>
            <h2>🔒 ${escHtml(t('wg_srv_h'))}</h2>
            <small style="color:var(--win-muted)">Interface: <strong>wg0</strong> (${escHtml(wg.server_ip || '10.66.66.1')}/24) — Status: <strong style="color:${wg.active ? 'var(--ok)' : 'var(--danger)'}">${wg.active ? 'ACTIVE' : 'OFF'}</strong></small>
          </div>
        </div>
        <form onsubmit="handleAdminForm(event, this)" class="act-stack">
          <input type="hidden" name="sub_action" value="wg_settings">
          <div class="two-col">
            <div>
              <small style="color:var(--win-muted)">Endpoint (Public IP / Domain)</small>
              <input type="text" name="wg_endpoint" value="${escHtml(wg.endpoint || '')}" required>
            </div>
            <div>
              <small style="color:var(--win-muted)">UDP Port</small>
              <input type="number" name="wg_port" min="1" max="65535" value="${escHtml(wg.port || '51820')}" required>
            </div>
            <div>
              <small style="color:var(--win-muted)">AllowedIPs</small>
              <input type="text" id="inp-wg-allowed" name="wg_allowed_ips" value="${escHtml(wg.allowed_ips || splitVal)}" required>
              <div class="preset-grid" style="margin-top:4px">
                <button type="button" class="preset-btn" onclick="document.getElementById('inp-wg-allowed').value=${escHtml(JSON.stringify(splitVal))}">${escHtml(t('wg_split'))}</button>
                <button type="button" class="preset-btn" onclick="document.getElementById('inp-wg-allowed').value='0.0.0.0/0'">${escHtml(t('wg_full'))}</button>
              </div>
            </div>
            <div>
              <small style="color:var(--win-muted)">DNS (Full tunnel)</small>
              <input type="text" name="wg_dns" value="${escHtml(wg.dns || '1.1.1.1')}">
            </div>
          </div>
          <div class="act-row" style="margin-top:6px">
            <button type="submit" class="btn-win">${escHtml(t('btn_save'))}</button>
          </div>
        </form>
      </div>
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('wg_peers_h'))}</h2></div>
        <table class="win-table">
          <colgroup><col style="width:18%"><col style="width:16%"><col style="width:30%"><col style="width:36%"></colgroup>
          <thead><tr><th>${escHtml(t('th_account'))}</th><th>IP VPN</th><th>Status / Traffic</th><th>${escHtml(t('th_mgmt'))}</th></tr></thead>
          <tbody>${peerRows}</tbody>
        </table>
      </div>`;
  } else if (tab === 'firewall') {
    if (!d.firewall && typeof refreshAdminStatus === 'function' && !meta._fwFetchedOnce) {
      meta._fwFetchedOnce = true;
      refreshAdminStatus(meta, { silent: true });
    }
    if (box) box.innerHTML = renderFirewallTab(d);
  } else if (tab === 'monitoring') {
    const logRows = logs.map(l => `<tr>
      <td><small style="color:var(--win-muted)">${escHtml(l.dt)}</small></td>
      <td><span class="tag">${escHtml(l.action)}</span></td>
      <td><strong>${escHtml(l.target)}</strong></td>
      <td>${escHtml(l.details)}</td>
    </tr>`).join('');
    const mon = d.monitoring || {};
    const cpuPct = parseFloat(mon.cpu_pct || 0);
    const ramPct = parseFloat(mon.ram_pct || 0);
    const swapPct = parseFloat(mon.swap_pct || 0);
    const sessRows = (mon.sessions || []).map(s => `<tr>
      <td><code>${escHtml(s.pid)}</code></td>
      <td><strong>${escHtml(s.user)}</strong> <small style="color:var(--win-muted)">(${escHtml(s.group)})</small></td>
      <td>${escHtml(s.machine)}</td>
      <td><span class="tag">${escHtml(s.protocol)}</span></td>
    </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(t('mon_no_sess'))}</td></tr>`;

    const shareRows = (mon.shares || []).map(sh => `<tr>
      <td><strong>${escHtml(sh.service)}</strong></td>
      <td><code>${escHtml(sh.pid)}</code></td>
      <td>${escHtml(sh.machine)}</td>
      <td><small style="color:var(--win-muted)">${escHtml(sh.connected)}</small></td>
    </tr>`).join('') || `<tr><td colspan="4" style="text-align:center;color:var(--win-muted)">${escHtml(t('mon_no_sess'))}</td></tr>`;

    box.innerHTML = `
      <div class="kpi-grid">
        <div class="kpi">
          <span>CPU (${escHtml(mon.cores || 1)} vCPU)</span>
          <strong>${cpuPct}%</strong>
          <small style="color:var(--win-muted)">Load: ${escHtml(mon.load || '—')}</small>
          <div class="bar ${cpuPct>=90?'crit':(cpuPct>=75?'warn':'')}"><div style="width:${Math.min(100, cpuPct)}%"></div></div>
        </div>
        <div class="kpi">
          <span>RAM</span>
          <strong>${escHtml(mon.ram_used_gb ?? 0)} / ${escHtml(mon.ram_total_gb ?? 0)} GB (${ramPct}%)</strong>
          <div class="bar ${ramPct>=90?'crit':(ramPct>=80?'warn':'')}"><div style="width:${Math.min(100, ramPct)}%"></div></div>
        </div>
        <div class="kpi">
          <span>Swap</span>
          <strong>${escHtml(mon.swap_used_gb ?? 0)} / ${escHtml(mon.swap_total_gb ?? 0)} GB (${swapPct}%)</strong>
          <div class="bar ${swapPct>=80?'warn':''}"><div style="width:${Math.min(100, swapPct)}%"></div></div>
        </div>
        <div class="kpi">
          <span>Uptime</span>
          <strong>${escHtml(mon.uptime || '—')}</strong>
          <small style="color:var(--win-muted)">SMB: ${(mon.sessions || []).length} session(s)</small>
        </div>
      </div>
      <div class="card">
        <div class="card-header"><h2>📡 ${escHtml(t('mon_smb_h'))}</h2></div>
        <table class="win-table">
          <colgroup><col style="width:14%"><col style="width:28%"><col style="width:36%"><col style="width:22%"></colgroup>
          <thead><tr><th>PID</th><th>${escHtml(t('th_account'))}</th><th>Machine / IP</th><th>Protocole</th></tr></thead>
          <tbody>${sessRows}</tbody>
        </table>
      </div>
      <div class="card">
        <div class="card-header"><h2>📂 ${escHtml(t('mon_shares_h'))}</h2></div>
        <table class="win-table">
          <colgroup><col style="width:24%"><col style="width:14%"><col style="width:30%"><col style="width:32%"></colgroup>
          <thead><tr><th>${escHtml(t('btn_share'))}</th><th>PID</th><th>Machine / IP</th><th>Date</th></tr></thead>
          <tbody>${shareRows}</tbody>
        </table>
      </div>
      <div class="card">
    <div class="card-header"><h2>🌐 ${escHtml(t('mon_net_h'))}</h2></div>
    <table class="win-table" style="table-layout:fixed;width:100%;margin-bottom:14px">
      <colgroup><col style="width:40%"><col style="width:30%"><col style="width:30%"></colgroup>
      <thead><tr><th>Interface</th><th>RX</th><th>TX</th></tr></thead>
      <tbody>${(((mon && mon.network && mon.network.interfaces) || []).length
        ? (mon.network.interfaces).map(it => `<tr><td><strong>${escHtml(it.iface || '')}</strong></td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(it.rx_bytes))}</td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(it.tx_bytes))}</td></tr>`).join('')
        : `<tr><td colspan="3" class="muted">${escHtml(t('mon_no_iface'))}</td></tr>`)}</tbody>
    </table>
    <table class="win-table" style="table-layout:fixed;width:100%">
      <colgroup><col style="width:14%"><col style="width:20%"><col style="width:15%"><col style="width:16%"><col style="width:17%"><col style="width:9%"><col style="width:9%"></colgroup>
      <thead><tr><th>${escHtml(t('mon_user'))}</th><th>Peer</th><th>AllowedIPs</th><th>Endpoint</th><th>Handshake</th><th>RX</th><th>TX</th></tr></thead>
      <tbody>${(((mon && mon.network && mon.network.peers) || []).length
        ? (mon.network.peers).map(pr => {
            const hs = pr.latest_handshake ? escHtml(new Date(Number(pr.latest_handshake) * 1000).toLocaleString()) : '—';
            const pk = escHtml(((pr.public_key || '').slice(0, 12)) + ((pr.public_key || '').length > 12 ? '…' : ''));
            return `<tr><td><strong>${escHtml(pr.username || '—')}</strong></td><td><code>${pk}</code></td><td>${escHtml(pr.allowed_ips || '')}</td><td>${escHtml(pr.endpoint || '')}</td><td>${hs}</td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(pr.rx_bytes))}</td><td style="white-space:nowrap">${escHtml(smFmtNetBytes(pr.tx_bytes))}</td></tr>`;
          }).join('')
        : `<tr><td colspan="7" class="muted">${escHtml(t('mon_no_wg'))}</td></tr>`)}</tbody>
    </table>
  </div>
      <div class="card">
        <div class="card-header"><h2>${escHtml(t('adm_log_h'))}</h2></div>
        <table class="win-table">
          <colgroup><col style="width:18%"><col style="width:18%"><col style="width:22%"><col style="width:42%"></colgroup>
          <thead><tr><th>Date</th><th>Action</th><th>${escHtml(t('th_target'))}</th><th>${escHtml(t('th_details'))}</th></tr></thead>
          <tbody>${logRows}</tbody>
        </table>
      </div>`;
  }
}

async function checkAppUpdate(meta, silent = false) {
  const bar = meta && meta.bodyEl.querySelector('.admin-update-bar');
  const msgEl = meta && meta.bodyEl.querySelector('.admin-update-msg');
  const verBadge = meta && meta.bodyEl.querySelector('.admin-ver-badge');
  try {
    const fd = new FormData();
    fd.append('csrf', CSRF_TOKEN);
    fd.append('action', 'ajax_admin');
    fd.append('sub_action', 'check_update');
    const r = await fetch('/api/admin.php', { method: 'POST', body: fd });
    const j = await r.json();
    if (!j.ok) {
      if (!silent) showToast(j.error || 'Error', 'err');
      return;
    }
    if (verBadge && j.current_version) verBadge.textContent = 'v' + j.current_version;
    if (j.update_available && bar && msgEl) {
      msgEl.innerHTML = `🚀 <strong>${escHtml(t('upd_new_avail'))} : v${escHtml(j.remote_version)}</strong> (${escHtml(t('upd_current'))} : v${escHtml(j.current_version)})`;
      bar.style.display = 'flex';
      if (!silent) showToast(`${t('upd_new_avail')} : v${j.remote_version}`, 'ok');
    } else {
      if (bar) bar.style.display = 'none';
      if (!silent) {
        if (j.error) showToast(j.error, 'err');
        else showToast(`${t('upd_uptodate')} (v${j.current_version})`, 'ok');
      }
    }
  } catch (e) {
    if (!silent) showToast(t('err_network'), 'err');
  }
}

async function refreshAdminStatus(meta, opts = {}) {
  const silent = !!(opts && opts.silent);
  const busy = !silent && meta && meta.bodyEl.querySelector('.admin-busy-bar');
  if (busy) busy.style.display = 'block';
  try {
    const r = await fetch('/api/admin.php?ajax_admin_status=1');
    const j = await r.json();
    if (j.ok && j.status) {
      adminStatusData = j.status;
      if (meta) renderAdminHub(meta);
    } else if (!silent) {
      showToast(j.error || 'Error', 'err');
    }
  } catch (e) {
    if (!silent) showToast(t('err_network'), 'err');
  } finally {
    if (busy) busy.style.display = 'none';
  }
}

async function refreshAdminMonitoring(meta) {
  try {
    const r = await fetch('/api/admin.php?ajax_admin_monitoring=1');
    const j = await r.json();
    if (j.ok && j.monitoring) {
      if (!adminStatusData || typeof adminStatusData !== 'object') adminStatusData = {};
      adminStatusData.monitoring = j.monitoring;
      if (Array.isArray(j.logs)) adminStatusData.logs = j.logs;
      if (meta && meta.adminActiveTab === 'monitoring') renderAdminHub(meta);
    }
  } catch (e) {}
}

window.openAdminWindow = openAdminWindow;


function fwStartEditRow(btn, num, proto, port, srcIp, iface, ifacesList) {
  const tr = btn.closest('tr');
  if (!tr) return;
  if (!tr.dataset.origHtml) tr.dataset.origHtml = tr.innerHTML;
  const cleanSrc = (!srcIp || srcIp === '0.0.0.0/0') ? '' : srcIp;
  const curIf = (!iface || iface === '*') ? '' : iface;
  const allIfs = Array.from(new Set(['', ...(Array.isArray(ifacesList) ? ifacesList : []), curIf].filter(Boolean)));
  const ifOpts = [`<option value="">${escHtml(t('fw_all_ifaces'))}</option>`, ...allIfs.map(n => `<option value="${escHtml(n)}" ${curIf === n ? 'selected' : ''}>${escHtml(n)}</option>`)].join('');
  tr.innerHTML = `
    <td><strong>${escHtml(String(num))}</strong></td>
    <td><span class="tag">ACCEPT</span></td>
    <td>
      <select class="fw-edit-proto" style="width:78px;padding:4px 6px">
        <option value="tcp" ${proto === 'tcp' ? 'selected' : ''}>TCP</option>
        <option value="udp" ${proto === 'udp' ? 'selected' : ''}>UDP</option>
      </select>
    </td>
    <td>
      <select class="fw-edit-iface" style="width:105px;padding:4px 6px">${ifOpts}</select>
    </td>
    <td>
      <input type="text" class="fw-edit-src" value="${escHtml(cleanSrc)}" placeholder="0.0.0.0/0 / CIDR" style="width:100%;padding:4px 6px">
    </td>
    <td>
      <input type="number" class="fw-edit-port" min="1" max="65535" value="${escHtml(String(port || '8088'))}" placeholder="Port" style="width:95px;padding:4px 6px">
    </td>
    <td style="white-space:nowrap">
      <div class="act-row" style="gap:6px;flex-wrap:nowrap">
        <button type="button" class="btn-win" onclick="fwSaveEditRow(this, ${escHtml(JSON.stringify(String(num)))})">${escHtml(t('btn_save'))}</button>
        <button type="button" class="btn-win sec" onclick="fwCancelEditRow(this)">${escHtml(t('btn_cancel'))}</button>
      </div>
    </td>`;
}

function fwCancelEditRow(btn) {
  const tr = btn.closest('tr');
  if (tr && tr.dataset.origHtml) {
    tr.innerHTML = tr.dataset.origHtml;
  }
}

function fwSaveEditRow(btn, num) {
  const tr = btn.closest('tr');
  if (!tr) return;
  const proto = (tr.querySelector('.fw-edit-proto')?.value || 'tcp').trim().toLowerCase();
  const iface = (tr.querySelector('.fw-edit-iface')?.value || '').trim();
  const port = parseInt(tr.querySelector('.fw-edit-port')?.value || '0', 10);
  const srcIp = (tr.querySelector('.fw-edit-src')?.value || '').trim();
  if (!port || port < 1 || port > 65535) {
    showToast(t('fw_invalid_port'), 'err');
    return;
  }
  const form = document.createElement('form');
  form.style.display = 'none';
  const payload = {
    sub_action: 'fw_edit',
    fw_rule_num: String(num),
    fw_proto: proto,
    fw_port: String(port),
    fw_source: srcIp,
    fw_iface: iface
  };
  for (const [k, v] of Object.entries(payload)) {
    const inp = document.createElement('input');
    inp.type = 'hidden';
    inp.name = k;
    inp.value = v;
    form.appendChild(inp);
  }
  document.body.appendChild(form);
  handleAdminForm(new Event('submit', { cancelable: true }), form);
  setTimeout(() => form.remove(), 1000);
}

function renderFirewallTab(d) {
  const fw = (d && (d.firewall || (d.data && d.data.firewall) || (d.status && d.status.firewall))) || { policy: 'DROP', rules: [], interfaces: [] };
  const rules = fw.rules || [];
  const ifaces = Array.isArray(fw.interfaces) && fw.interfaces.length ? fw.interfaces : ['eth0'];
  window.__fwInterfacesCache = ifaces;
  const ifaceOptions = [`<option value="">${escHtml(t('fw_iface_all_opt'))}</option>`, ...ifaces.map(n => `<option value="${escHtml(n)}">${escHtml(n)}</option>`)].join('');

  const rows = rules.map(r => {
    const raw = r.raw || '';
    const mPort = raw.match(/dpt:(\d+)|dports\s+([0-9,]+)/);
    const sugPort = mPort ? (mPort[1] || mPort[2].split(',')[0]) : '';
    const sugProto = (r.prot || 'tcp').toLowerCase();
    const sugSrc = r.src || '0.0.0.0/0';
    const mIn = raw.match(/\bin\s+([^\s]+)/);
    const sugIface = r.iface || (mIn ? mIn[1] : '*');
    const isSsh = /dpt:22\b|dports\s+[^\s]*\b22\b/.test(raw);
    const sshTitle = escHtml(t('fw_ssh_protected'));
    return `
    <tr>
      <td><strong>${escHtml(r.num || '')}</strong></td>
      <td><span class="tag">${escHtml(r.target || '')}</span></td>
      <td><code>${escHtml(r.prot || '')}</code></td>
      <td><code>${escHtml(sugIface)}</code></td>
      <td><code>${escHtml(sugSrc)}</code></td>
      <td><code style="font-size:.78rem">${escHtml(raw)}</code></td>
      <td style="white-space:nowrap">
        <div class="act-row" style="gap:6px;flex-wrap:nowrap">
          <button type="button" class="btn-win sec" ${isSsh ? `disabled title="${sshTitle}"` : ''} onclick="fwStartEditRow(this,${escHtml(JSON.stringify(String(r.num || '')))},${escHtml(JSON.stringify(sugProto))},${escHtml(JSON.stringify(String(sugPort)))},${escHtml(JSON.stringify(sugSrc))},${escHtml(JSON.stringify(sugIface))},window.__fwInterfacesCache)">${escHtml(t('fw_btn_edit'))}</button>
          <form onsubmit="handleAdminForm(event, this)" style="display:inline;margin:0">
            <input type="hidden" name="sub_action" value="fw_del">
            <input type="hidden" name="fw_rule_num" value="${escHtml(r.num || '')}">
            <button type="submit" class="btn-win danger" ${isSsh ? `disabled title="${sshTitle}"` : ''}>${escHtml(t('cmd_del'))}</button>
          </form>
        </div>
      </td>
    </tr>`;
  }).join('');

  return `
  <div class="card">
    <div class="card-header">
      <h2>🔥 Firewall (iptables INPUT: ${escHtml(fw.policy || 'DROP')})</h2>
      <span class="tag">${rules.length} ${escHtml(t('fw_rules_cnt'))}</span>
    </div>
    <form onsubmit="handleAdminForm(event, this)" class="act-row" style="gap:8px;flex-wrap:wrap;margin-bottom:12px">
      <input type="hidden" name="sub_action" value="fw_add">
      <select name="fw_proto" style="width:105px">
        <option value="tcp">TCP</option>
        <option value="udp">UDP</option>
      </select>
      <input type="number" name="fw_port" min="1" max="65535" placeholder="${escHtml(t('fw_port_ph'))}" required style="width:145px">
      <select name="fw_iface" style="width:175px">${ifaceOptions}</select>
      <input type="text" name="fw_source" placeholder="${escHtml(t('fw_src_ph'))}" style="flex:1;min-width:190px">
      <button type="submit" class="btn-win">${escHtml(t('fw_add_save'))}</button>
    </form>
    <table class="win-table">
      <colgroup>
        <col style="width:5%">
        <col style="width:10%">
        <col style="width:8%">
        <col style="width:10%">
        <col style="width:15%">
        <col style="width:34%">
        <col style="width:18%">
      </colgroup>
      <thead>
        <tr>
          <th>#</th>
          <th>Action</th>
          <th>Proto</th>
          <th>Interface</th>
          <th>Source</th>
          <th>${escHtml(t('fw_col_rule'))}</th>
          <th>Actions</th>
        </tr>
      </thead>
      <tbody>${rows || `<tr><td colspan="7">${escHtml(t('fw_no_rules'))}</td></tr>`}</tbody>
    </table>
  </div>`;
}
