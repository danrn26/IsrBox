<?php
$is_https = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') == 443);
session_set_cookie_params([
    'lifetime' => 0,
    'path' => '/',
    'secure' => $is_https,
    'httponly' => true,
    'samesite' => 'Lax',
]);
session_start();
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: SAMEORIGIN');
header('Referrer-Policy: same-origin');
set_time_limit(300);
if (empty($_SESSION['csrf'])) { $_SESSION['csrf'] = bin2hex(random_bytes(16)); }

const APP_BASE = '/opt/samba-manager';
const CFG_FILE = APP_BASE . '/config/mariadb.cnf';
const TMP_UPLOAD_DIR = APP_BASE . '/tmp';
const DEFAULT_UI_LANG = 'en';
$app_version = is_file(APP_BASE . '/VERSION') ? trim(file_get_contents(APP_BASE . '/VERSION')) : '3.0.0';

function call_mgr(array $args): array {
    $sock = @stream_socket_client('unix:///run/samba-manager.sock', $errno, $errstr, 300);
    if (!$sock) return [1, "Socket API unavailable: $errstr ($errno)"];
    stream_set_timeout($sock, 300);
    fwrite($sock, json_encode(array_values($args)) . "\n");
    $raw = stream_get_contents($sock);
    fclose($sock);
    $res = json_decode($raw, true);
    if (!is_array($res)) return [1, "Invalid response from Samba Manager daemon."];
    return [(int)($res['rc'] ?? 1), (string)($res['out'] ?? '')];
}

$hostname = trim(gethostname() ?: 'srv1');
$ip_addr = trim(shell_exec("hostname -I | awk '{print \$1}'") ?: '');

if (isset($_GET['logout'])) {
    session_destroy();
    header('Location: /');
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'login') {
    $client_ip = $_SERVER['REMOTE_ADDR'] ?? '0.0.0.0';
    $rl_file = TMP_UPLOAD_DIR . '/rl_' . hash('sha256', $client_ip) . '.json';
    $now = time();
    $rl = is_file($rl_file) ? (json_decode(@file_get_contents($rl_file), true) ?: []) : [];
    $rl = array_values(array_filter($rl, fn($ts) => ($now - (int)$ts) < 900));

    if (count($rl) >= 5) {
        $login_err = 'Too many failed attempts. Please wait 15 minutes. / Trop de tentatives, patientez 15 min.';
    } elseif (!hash_equals($_SESSION['csrf'], $_POST['csrf'] ?? '')) {
        $login_err = 'Session expired / Session expirée.';
    } else {
        $u = trim($_POST['username'] ?? '');
        $p = $_POST['password'] ?? '';
        [$rc, $out] = call_mgr(['--api-auth', $u, $p]);
        $auth = json_decode($out, true);
        if ($rc === 0 && !empty($auth['ok'])) {
            if (is_file($rl_file)) @unlink($rl_file);
            session_regenerate_id(true);
            $_SESSION['smb_user'] = $auth['user'];
            $_SESSION['is_admin'] = !empty($auth['is_admin']);
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            header('Location: /');
            exit;
        }
        $rl[] = $now;
        if (!is_dir(TMP_UPLOAD_DIR)) @mkdir(TMP_UPLOAD_DIR, 0775, true);
        @file_put_contents($rl_file, json_encode($rl));
        error_log("SambaManager auth failure user=" . preg_replace('/[^a-zA-Z0-9._-]/', '_', $u) . " rhost={$client_ip}");
        usleep(400000);
        $login_err = $auth['error'] ?? ($out ?: 'Invalid credentials.');
    }
}

if (empty($_SESSION['smb_user'])) {
?>
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Login / Connexion — <?= htmlspecialchars($hostname) ?></title>
<link rel="stylesheet" href="/css/desktop.css?v=<?= htmlspecialchars($app_version) ?>">
</head>
<body>
  <div class="win-login">
    <div class="lang-switch-top">
      <button type="button" id="btn-lang-fr" class="lang-pill" onclick="setLoginLang('fr')">FR</button>
      <button type="button" id="btn-lang-en" class="lang-pill" onclick="setLoginLang('en')">EN</button>
    </div>
    <div class="avatar">📁</div>
    <h1><?= htmlspecialchars($hostname) ?></h1>
    <p id="lbl-sub">Bureau &amp; Explorateur réseau &bull; Compte Samba</p>
    <?php if (!empty($login_err)): ?><div class="err"><?= htmlspecialchars($login_err) ?></div><?php endif; ?>
    <form method="post">
      <input type="hidden" name="csrf" value="<?= $_SESSION['csrf'] ?>">
      <input type="hidden" name="action" value="login">
      <input id="inp-u" type="text" name="username" placeholder="Nom d'utilisateur Samba" required autofocus autocomplete="username">
      <input id="inp-p" type="password" name="password" placeholder="Mot de passe" required autocomplete="current-password">
      <button id="btn-sub" class="submit-btn" type="submit">Se connecter</button>
    </form>
  </div>
<script>
const DEF_LANG = <?= json_encode(DEFAULT_UI_LANG) ?>;
function setLoginLang(l) {
  localStorage.setItem('win_ui_lang', l);
  document.getElementById('btn-lang-fr').classList.toggle('active', l === 'fr');
  document.getElementById('btn-lang-en').classList.toggle('active', l === 'en');
  if (l === 'en') {
    document.getElementById('lbl-sub').textContent = 'Desktop & Network File Explorer • Samba Account';
    document.getElementById('inp-u').placeholder = 'Samba username';
    document.getElementById('inp-p').placeholder = 'Password';
    document.getElementById('btn-sub').textContent = 'Sign in';
  } else {
    document.getElementById('lbl-sub').textContent = 'Bureau & Explorateur réseau • Compte Samba';
    document.getElementById('inp-u').placeholder = "Nom d'utilisateur Samba";
    document.getElementById('inp-p').placeholder = 'Mot de passe';
    document.getElementById('btn-sub').textContent = 'Se connecter';
  }
}
setLoginLang(localStorage.getItem('win_ui_lang') || DEF_LANG || 'en');
</script>

</body>
</html>
<?php
    exit;
}

$cur_user = $_SESSION['smb_user'];
$is_admin = !empty($_SESSION['is_admin']);

if (isset($_GET['ajax_admin_status'])) {
    require_once __DIR__ . '/api/admin.php';
}

if (isset($_GET['ajax_list'])) {
    header('Content-Type: application/json; charset=utf-8');
    $sh = $_GET['share'] ?? 'home';
    $pt = $_GET['path'] ?? '';
    [$rc, $out] = call_mgr(['--api-files-list', $cur_user, $sh, $pt]);
    if ($rc !== 0) {
        echo json_encode(['ok' => false, 'error' => $out]);
    } else {
        $decoded = json_decode($out, true) ?: [];
        $decoded['ok'] = true;
        echo json_encode($decoded);
    }
    exit;
}

if (isset($_GET['download_file'])) {
    ignore_user_abort(true);
    $f_share = $_GET['share'] ?? 'home';
    $f_rel = $_GET['download_file'];
    [$rc, $out] = call_mgr(['--api-files-download', $cur_user, $f_share, $f_rel]);
    $meta = json_decode($out, true);
    if ($rc === 0 && !empty($meta['path']) && is_file($meta['path'])) {
        register_shutdown_function(function() use ($meta) {
            if (is_file($meta['path'])) @unlink($meta['path']);
        });
        $inline = !empty($_GET['inline']);
        $mime = 'application/octet-stream';
        if ($inline) {
            $ext = strtolower(pathinfo($meta['name'], PATHINFO_EXTENSION));
            $mimeMap = [
                'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png',
                'gif' => 'image/gif', 'webp' => 'image/webp', 'svg' => 'image/svg+xml',
                'bmp' => 'image/bmp', 'pdf' => 'application/pdf'
            ];
            $mime = $mimeMap[$ext] ?? 'application/octet-stream';
        }
        $disp = $inline ? 'inline' : 'attachment';
        header('Content-Type: ' . $mime);
        header('Content-Disposition: ' . $disp . '; filename="' . str_replace(['"', "\r", "\n"], '', $meta['name']) . '"');
        header('Content-Length: ' . (int)$meta['size']);
        readfile($meta['path']);
        exit;
    }
    http_response_code(404);
    exit('File not found or access denied.');
}

if (isset($_GET['download_wg'])) {
    $reqUser = trim($_GET['download_wg']);
    $targetUser = ($is_admin && $reqUser !== '' && $reqUser !== '1') ? $reqUser : $cur_user;
    [$rc, $out] = call_mgr(['--api-wg-user-config', $targetUser]);
    $wg = json_decode($out, true);
    if ($rc === 0 && !empty($wg['config_text'])) {
        $fname = preg_replace('/[^a-zA-Z0-9._-]/', '_', $targetUser) . '-wg0.conf';
        header('Content-Type: text/plain; charset=utf-8');
        header('Content-Disposition: attachment; filename="' . $fname . '"');
        header('Content-Length: ' . strlen($wg['config_text']));
        echo $wg['config_text'];
        exit;
    }
    http_response_code(404);
    exit('WireGuard config unavailable.');
}

if (isset($_GET['download_id'])) {
    if (!$is_admin) { http_response_code(403); exit('Admin access required.'); }
    $id = (int)$_GET['download_id'];
    $cfg = parse_ini_file(CFG_FILE);
    $pdo = new PDO("mysql:host={$cfg['DB_HOST']};port={$cfg['DB_PORT']};dbname={$cfg['DB_NAME']};charset=utf8mb4", $cfg['DB_USER'], $cfg['DB_PASS']);
    $stmt = $pdo->prepare("SELECT name, archive_blob, conf_bytes FROM backups WHERE id = ?");
    $stmt->execute([$id]);
    $row = $stmt->fetch(PDO::FETCH_ASSOC);
    if ($row && !empty($row['archive_blob'])) {
        $base = basename($row['name']);
        if (preg_match('/(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})/', $base, $m)) {
            $fname = "backup_{$m[3]}-{$m[2]}-{$m[1]}_{$m[4]}-{$m[5]}.tar.gz";
        } else {
            $fname = preg_replace('/\.tar\.gz$/', '', $base) . '.tar.gz';
        }
        header('Content-Type: application/gzip');
        header('Content-Disposition: attachment; filename="' . $fname . '"');
        header('Content-Length: ' . (int)$row['conf_bytes']);
        echo $row['archive_blob'];
        exit;
    }
    http_response_code(404);
    exit('Archive not found.');
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && str_starts_with($_POST['action'] ?? '', 'ajax_')) {
    if (($_POST['action'] ?? '') === 'ajax_admin') {
        require_once __DIR__ . '/api/admin.php';
    }
    require_once __DIR__ . '/api/desktop.php';
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && $is_admin) {
    if (!hash_equals($_SESSION['csrf'], $_POST['csrf'] ?? '')) {
        $_SESSION['flash'] = ['err', 'Session expired.'];
        header('Location: /');
        exit;
    }
    $act = $_POST['action'] ?? '';
    if ($act === 'add_user') { [$rc, $msg] = call_mgr(['--api-add-user', $_POST['user'] ?? '', $_POST['pass'] ?? '', (string)(int)($_POST['quota'] ?? 0)]); $_SESSION['flash'] = $rc === 0 ? ['ok', "User created / Utilisateur créé."] : ['err', $msg]; }
    elseif ($act === 'passwd') { [$rc, $msg] = call_mgr(['--api-passwd', $_POST['user'] ?? '', $_POST['pass'] ?? '']); $_SESSION['flash'] = $rc === 0 ? ['ok', "Password updated / Mot de passe mis à jour."] : ['err', $msg]; }
    elseif ($act === 'user_quota') { [$rc, $msg] = call_mgr(['--api-user-quota', $_POST['user'] ?? '', (string)(int)($_POST['quota'] ?? 0)]); $_SESSION['flash'] = $rc === 0 ? ['ok', "User quota updated / Quota utilisateur mis à jour."] : ['err', $msg]; }
    elseif ($act === 'del_user') { [$rc, $msg] = call_mgr(['--api-del-user', $_POST['user'] ?? '', isset($_POST['del_dir']) ? '1' : '0']); $_SESSION['flash'] = $rc === 0 ? ['ok', "User deleted / Utilisateur supprimé."] : ['err', $msg]; }
    elseif ($act === 'add_group') { [$rc, $msg] = call_mgr(['--api-add-group', $_POST['group'] ?? '', (string)(int)($_POST['quota'] ?? 0)]); $_SESSION['flash'] = $rc === 0 ? ['ok', "Group created / Groupe créé."] : ['err', $msg]; }
    elseif ($act === 'group_member') { [$rc, $msg] = call_mgr(['--api-group-member', $_POST['mode'] ?? 'add', $_POST['group'] ?? '', $_POST['user'] ?? '']); $_SESSION['flash'] = $rc === 0 ? ['ok', "Members updated / Membres mis à jour."] : ['err', $msg]; }
    elseif ($act === 'group_quota') { [$rc, $msg] = call_mgr(['--api-group-quota', $_POST['group'] ?? '', (string)(int)($_POST['quota'] ?? 0)]); $_SESSION['flash'] = $rc === 0 ? ['ok', "Group quota updated / Quota groupe mis à jour."] : ['err', $msg]; }
    elseif ($act === 'del_group') { [$rc, $msg] = call_mgr(['--api-del-group', $_POST['group'] ?? '', isset($_POST['del_dir']) ? '1' : '0']); $_SESSION['flash'] = $rc === 0 ? ['ok', "Group deleted / Groupe supprimé."] : ['err', $msg]; }
    elseif ($act === 'backup_manual') { [$rc, $msg] = call_mgr(['--api-backup-manual']); $_SESSION['flash'] = $rc === 0 ? ['ok', "Backup completed / Sauvegarde effectuée."] : ['err', $msg]; }
    elseif ($act === 'restore') {
        $scope = $_POST['restore_scope'] ?? 'all';
        [$rc, $msg] = call_mgr(['--api-restore', (string)(int)($_POST['backup_id'] ?? 0), $scope]);
        $_SESSION['flash'] = $rc === 0 ? ['ok', "Restore completed / Restauration effectuée."] : ['err', $msg];
    }
    elseif ($act === 'del_backup') { [$rc, $msg] = call_mgr(['--api-del-backup', (string)(int)($_POST['backup_id'] ?? 0)]); $_SESSION['flash'] = $rc === 0 ? ['ok', "Backup deleted / Sauvegarde supprimée."] : ['err', $msg]; }
    elseif ($act === 'set_retention') { [$rc, $msg] = call_mgr(['--api-set-retention', (string)(int)($_POST['count'] ?? 10)]); $_SESSION['flash'] = $rc === 0 ? ['ok', "Retention saved / Rétention enregistrée."] : ['err', $msg]; }
    elseif ($act === 'set_backup_dir') { [$rc, $msg] = call_mgr(['--api-set-backup-dir', $_POST['backup_dir'] ?? '']); $_SESSION['flash'] = $rc === 0 ? ['ok', "Backup path updated / Chemin de sauvegarde mis à jour."] : ['err', $msg]; }
    elseif ($act === 'set_admins') { [$rc, $msg] = call_mgr(['--api-set-admins', $_POST['admin_users'] ?? '']); $_SESSION['flash'] = $rc === 0 ? ['ok', "Admins updated / Administrateurs mis à jour."] : ['err', $msg]; }
    elseif ($act === 'set_schedule') {
        $days = !empty($_POST['sched_days']) && is_array($_POST['sched_days']) ? implode(',', $_POST['sched_days']) : '*';
        if (count($_POST['sched_days'] ?? []) === 7) $days = '*';
        [$rc, $msg] = call_mgr(['--api-set-schedule', $days, $_POST['sched_time'] ?? '02:30']);
        $_SESSION['flash'] = $rc === 0 ? ['ok', "Schedule saved / Planification enregistrée."] : ['err', $msg];
    }
    header('Location: /');
    exit;
}

$flash = $_SESSION['flash'] ?? null;
unset($_SESSION['flash']);

$init_share = $_GET['share'] ?? 'home';
$init_path = $_GET['path'] ?? '';
[$fRc, $fJson] = call_mgr(['--api-files-list', $cur_user, $init_share, $init_path]);
$fdata = json_decode($fJson, true) ?: [];
if ($fRc !== 0 && !$flash) $flash = ['err', $fJson];

$data = [];
if ($is_admin) {
    [$stRc, $rawJson] = call_mgr(['--api-status']);
    if ($stRc !== 0 && !$flash) $flash = ['err', $rawJson];
    $data = json_decode($rawJson, true) ?: [];
}

$week_days = ['Mon'=>'Lun / Mon', 'Tue'=>'Mar / Tue', 'Wed'=>'Mer / Wed', 'Thu'=>'Jeu / Thu', 'Fri'=>'Ven / Fri', 'Sat'=>'Sam / Sat', 'Sun'=>'Dim / Sun'];
$cur_days = ($data['schedule']['days'] ?? '*') === '*' ? array_keys($week_days) : explode(',', $data['schedule']['days']);
$disk_pct = (int)($data['disk']['used_pct'] ?? 0);
$bdisk_pct = (int)($data['backup_disk']['used_pct'] ?? 0);
$quota_presets = [0 => '∞', 5 => '5 GB', 10 => '10 GB', 25 => '25 GB', 50 => '50 GB', 100 => '100 GB', 250 => '250 GB', 500 => '500 GB'];
?>
<!DOCTYPE html>
<html lang="fr" data-theme="dark">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Samba Desktop — <?= htmlspecialchars($hostname) ?></title>
<script>
(function() {
  const savedTheme = localStorage.getItem('win_explorer_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
})();
</script>
<link rel="stylesheet" href="/css/desktop.css?v=<?= htmlspecialchars($app_version) ?>">
</head>
<body>

<?php if ($flash): ?>
  <div id="desktop-flash" class="desktop-toast <?= $flash[0] ?>"><?= htmlspecialchars($flash[1]) ?></div>
<?php endif; ?>
<div id="ajax-flash" class="desktop-toast err" style="display:none"></div>

<div id="desktop-area" class="desktop-area">
  <div class="desktop-drop-banner" data-i18n="desk_drop_hint">🔗 Relâcher sur le Bureau pour créer un raccourci</div>

  <div class="desktop-icon" onclick="openExplorerWindow('home', '', null)">
    <span class="d-ico">📁</span>
    <span class="d-lbl" data-i18n="desk_explorer">Explorateur</span>
  </div>

  <div class="desktop-icon" onclick="openExplorerWindow('public', '', 'Public')">
    <span class="d-ico">🌐</span>
    <span class="d-lbl">Public</span>
  </div>

  <div class="desktop-icon" onclick="openNotepadWindow()">
    <span class="d-ico">📝</span>
    <span class="d-lbl" data-i18n="desk_notepad">Bloc-notes</span>
  </div>

  <div class="desktop-icon" onclick="openCalculatorWindow()">
    <span class="d-ico">🧮</span>
    <span class="d-lbl" data-i18n="desk_calc">Calculatrice</span>
  </div>

  <div class="desktop-icon" onclick="openSettingsWindow()">
    <span class="d-ico">⚙️</span>
    <span class="d-lbl" data-i18n="desk_settings">Paramètres</span>
  </div>

  <?php if ($is_admin): ?>
  <div class="desktop-icon" onclick="openAdminWindow('users')">
    <span class="d-ico">🛡️</span>
    <span class="d-lbl" data-i18n="desk_admin">Administration</span>
  </div>
  <?php endif; ?>

  <div id="desktop-shortcuts-container" style="display:contents"></div>
</div>

<input id="picker-files" type="file" multiple style="display:none" onchange="handlePickerFiles(this.files)">
<input id="picker-folder" type="file" webkitdirectory directory multiple style="display:none" onchange="handlePickerFiles(this.files)">
<div id="lasso-box" class="lasso-box"></div>

<div id="start-menu" class="start-menu">
  <div class="start-menu-header">
    <div>
      <strong>👤 <?= htmlspecialchars($cur_user) ?></strong><br>
      <small style="color:var(--win-muted)">\\<?= htmlspecialchars($hostname) ?> (<?= htmlspecialchars($ip_addr) ?>)</small><br><small style="color:var(--win-accent)">Samba Manager v<?= htmlspecialchars($app_version) ?></small>
    </div>
    <a class="btn-win danger" href="?logout=1" data-i18n="logout">Déconnexion</a>
  </div>
  <button type="button" class="start-app-item" onclick="toggleStartMenu(false); openExplorerWindow('home', '', null)">📁 <span data-i18n="sm_new_exp">Nouvelle fenêtre Explorateur</span></button>
  <button type="button" class="start-app-item" onclick="toggleStartMenu(false); openExplorerWindow('public', '', 'Public')">🌐 <span data-i18n="sm_public">Partage Public</span></button>
  <button type="button" class="start-app-item" onclick="toggleStartMenu(false); openNotepadWindow()">📝 <span data-i18n="desk_notepad">Bloc-notes</span></button>
  <button type="button" class="start-app-item" onclick="toggleStartMenu(false); openCalculatorWindow()">🧮 <span data-i18n="desk_calc">Calculatrice</span></button>
  <button type="button" class="start-app-item" onclick="toggleStartMenu(false); openSettingsWindow()">⚙️ <span data-i18n="sm_settings">Paramètres, Langue &amp; Quotas</span></button>
  <?php if ($is_admin): ?>
    <div class="ctx-sep"></div>
    <button type="button" class="start-app-item" onclick="toggleStartMenu(false); openAdminWindow('users')">🛡️ <span data-i18n="desk_admin">Administration</span></button>
  <?php endif; ?>
</div>

<div class="taskbar">
  <button type="button" class="start-btn" onclick="toggleStartMenu()">⊞ <span data-i18n="start">Démarrer</span></button>
  <button type="button" class="taskbar-app-btn" style="border-bottom-color:transparent" onclick="openExplorerWindow('home', '', null)">+ 📁 <span data-i18n="tb_win">Fenêtre</span></button>
  <div id="taskbar-apps" class="taskbar-apps"></div>
  <div class="taskbar-tray">
    <?php if ($is_admin): ?>
      <span class="tray-pill <?= !empty($data['services']['smbd']) ? 'on' : 'off' ?>">SMB : <?= !empty($data['services']['smbd']) ? 'OK' : 'OFF' ?></span>
      <span class="tray-pill <?= !empty($data['services']['wg']) ? 'on' : 'off' ?>" style="cursor:pointer" onclick="openAdminWindow('vpn')">VPN : <?= !empty($data['services']['wg']) ? 'OK' : 'OFF' ?></span>
    <?php endif; ?>
    <button type="button" id="tray-lang-toggle" class="tray-lang-btn" onclick="toggleLanguage()" title="Switch language / Changer de langue">FR</button>
    <span class="tray-pill" style="cursor:pointer" onclick="openSettingsWindow()">👤 <?= htmlspecialchars($cur_user) ?></span>
    <a class="btn-win danger" style="padding:4px 9px;font-size:.78rem" href="?logout=1" data-i18n="quit">Quitter</a>
    <div id="taskbar-clock" class="taskbar-clock"></div>
  </div>
</div>

<template id="tpl-explorer-body">
  <div class="exp-tabs-bar">
    <div class="exp-tabs-strip"></div>
    <button type="button" class="new-tab-btn" title="+">+</button>
  </div>

  <div class="win-commandbar">
    <div class="win-cmd-group">
      <button type="button" class="cmd-btn primary act-mkdir">➕ <span data-i18n="cmd_new_folder">Nouveau dossier</span></button>
      <div class="cmd-sep"></div>
      <button type="button" class="cmd-btn act-up-files">📄 <span data-i18n="cmd_up_files">Importer fichiers</span></button>
      <button type="button" class="cmd-btn act-up-folder">📂 <span data-i18n="cmd_up_folder">Importer dossier</span></button>
      <div class="cmd-sep"></div>
      <button type="button" class="cmd-btn act-cut" disabled>✂️ <span data-i18n="cmd_cut">Couper</span></button>
      <button type="button" class="cmd-btn act-copy" disabled>📋 <span data-i18n="cmd_copy">Copier</span></button>
      <button type="button" class="cmd-btn act-paste" disabled>📥 <span data-i18n="cmd_paste">Coller</span></button>
      <div class="cmd-sep"></div>
      <button type="button" class="cmd-btn act-rename" disabled>✏️ <span data-i18n="cmd_rename">Renommer</span></button>
      <button type="button" class="cmd-btn act-pin" disabled>📌 <span data-i18n="cmd_pin">Épingler</span></button>
      <button type="button" class="cmd-btn act-download" disabled>⬇️ <span data-i18n="cmd_dl">Télécharger</span></button>
      <button type="button" class="cmd-btn danger-txt act-delete" disabled>🗑️ <span data-i18n="cmd_del">Supprimer</span></button>
    </div>
    <div class="win-cmd-group">
      <button type="button" class="cmd-btn act-sel-all">☑️ <span data-i18n="cmd_all">Tout</span></button>
      <button type="button" class="cmd-btn act-view-list">☰ <span data-i18n="cmd_details">Détails</span></button>
      <button type="button" class="cmd-btn act-view-grid">⊞ <span data-i18n="cmd_icons">Icônes</span></button>
      <button type="button" class="cmd-btn act-reload">🔄</button>
    </div>
  </div>

  <div class="upload-progress">
    <strong class="upload-status-text">...</strong>
    <div class="bar"><div class="upload-bar-fill" style="width:0%"></div></div>
  </div>

  <div class="win-navbar">
    <div class="nav-arrows">
      <button type="button" class="cmd-btn act-nav-up" disabled>⬆️</button>
    </div>
    <div class="address-box"></div>
    <div class="search-box">
      <input type="text" class="filter-input" data-i18n-ph="filter_ph" placeholder="🔍 Filtrer dans ce dossier...">
    </div>
  </div>

  <div class="win-body">
    <aside class="win-sidebar">
      <div>
        <div class="side-title" data-i18n="side_shares">Partages réseau</div>
        <div class="shares-sidebar-list"></div>

        <div class="quick-access-section" style="display:none;margin-top:10px">
          <div class="side-title">📌 <span data-i18n="side_qa">Accès rapide</span></div>
          <div class="quick-access-list"></div>
        </div>
      </div>

      <div class="side-quota" onclick="openSettingsWindow()">
        <div style="display:flex;justify-content:space-between;align-items:center;color:var(--win-muted);margin-bottom:4px">
          <span data-i18n="side_quota">Mon espace personnel</span>
          <span>⚙️</span>
        </div>
        <strong class="sidebar-quota-text">...</strong>
        <div class="bar sidebar-quota-bar" style="display:none"><div class="sidebar-quota-fill" style="width:0%"></div></div>
      </div>
    </aside>

    <main class="win-main explorer-dropzone">
      <div class="drop-overlay">
        <div style="font-size:2.4rem;margin-bottom:8px">📥</div>
        <strong style="font-size:1.05rem;color:#60cdff" data-i18n="drop_title">Déposez vos fichiers ou dossiers ici</strong>
        <span class="drop-target-label" style="font-size:.84rem;color:#e2e8f0;margin-top:4px"></span>
      </div>

      <div class="files-scroll-area">
        <div class="view-list">
          <table class="win-table">
            <colgroup>
              <col style="width:4%">
              <col style="width:36%">
              <col style="width:14%">
              <col style="width:18%">
              <col style="width:15%">
              <col style="width:13%">
            </colgroup>
            <thead>
              <tr>
                <th style="text-align:center"><input type="checkbox" class="chk-select-all"></th>
                <th class="sortable" data-sort="name"><span data-i18n="col_name">Nom</span> <span class="sort-arrow sort-ind-name"></span></th>
                <th class="sortable" data-sort="owner"><span data-i18n="col_owner">Propriétaire</span> <span class="sort-arrow sort-ind-owner"></span></th>
                <th class="sortable" data-sort="mtime"><span data-i18n="col_mtime">Modifié le</span> <span class="sort-arrow sort-ind-mtime"></span></th>
                <th class="sortable" data-sort="type"><span data-i18n="col_type">Type</span> <span class="sort-arrow sort-ind-type"></span></th>
                <th class="sortable" data-sort="size"><span data-i18n="col_size">Taille</span> <span class="sort-arrow sort-ind-size"></span></th>
              </tr>
            </thead>
            <tbody class="explorer-tbody"></tbody>
          </table>
        </div>

        <div class="view-grid win-grid"></div>
      </div>

      <div class="win-statusbar">
        <span class="status-count">0</span>
        <span class="clipboard-status"></span>
      </div>
    </main>
  </div>
</template>

<template id="tpl-calculator-body">
  <div class="calc-wrap">
    <div class="calc-display">
      <div class="calc-expr"></div>
      <div class="calc-val">0</div>
    </div>
    <div class="calc-keys">
      <button type="button" class="calc-btn op" data-k="pct">%</button>
      <button type="button" class="calc-btn clr" data-k="ce">CE</button>
      <button type="button" class="calc-btn clr" data-k="c">C</button>
      <button type="button" class="calc-btn op" data-k="bs">⌫</button>

      <button type="button" class="calc-btn op" data-k="inv">1/x</button>
      <button type="button" class="calc-btn op" data-k="sqr">x²</button>
      <button type="button" class="calc-btn op" data-k="sqrt">√x</button>
      <button type="button" class="calc-btn op" data-k="/">÷</button>

      <button type="button" class="calc-btn" data-k="7">7</button>
      <button type="button" class="calc-btn" data-k="8">8</button>
      <button type="button" class="calc-btn" data-k="9">9</button>
      <button type="button" class="calc-btn op" data-k="*">×</button>

      <button type="button" class="calc-btn" data-k="4">4</button>
      <button type="button" class="calc-btn" data-k="5">5</button>
      <button type="button" class="calc-btn" data-k="6">6</button>
      <button type="button" class="calc-btn op" data-k="-">−</button>

      <button type="button" class="calc-btn" data-k="1">1</button>
      <button type="button" class="calc-btn" data-k="2">2</button>
      <button type="button" class="calc-btn" data-k="3">3</button>
      <button type="button" class="calc-btn op" data-k="+">+</button>

      <button type="button" class="calc-btn op" data-k="neg">±</button>
      <button type="button" class="calc-btn" data-k="0">0</button>
      <button type="button" class="calc-btn" data-k=".">,</button>
      <button type="button" class="calc-btn eq" data-k="=">=</button>
    </div>
  </div>
</template>

<template id="tpl-settings-body">
  <div class="admin-pad">
    <div class="settings-grid">
      <div class="settings-section">
        <h4>🌐 <span data-i18n="set_lang_title">Langue de l'interface / Language</span></h4>
        <div class="theme-cards" style="grid-template-columns:1fr 1fr; margin-bottom:14px">
          <button type="button" class="theme-card-btn" data-set-lang="fr" onclick="setUILanguage('fr')">
            <span>🇫🇷 Français</span>
          </button>
          <button type="button" class="theme-card-btn" data-set-lang="en" onclick="setUILanguage('en')">
            <span>🇬🇧 English</span>
          </button>
        </div>

        <h4>🎨 <span data-i18n="set_theme_title">Thème d'affichage</span></h4>
        <div class="theme-cards">
          <button type="button" class="theme-card-btn" data-set-theme="light" onclick="setExplorerTheme('light')">
            <div class="theme-swatch" style="background:#ffffff"></div>
            <span data-i18n="theme_light">☀️ Clair</span>
          </button>
          <button type="button" class="theme-card-btn" data-set-theme="mid" onclick="setExplorerTheme('mid')">
            <div class="theme-swatch" style="background:#2c323d"></div>
            <span data-i18n="theme_mid">🌗 Gris</span>
          </button>
          <button type="button" class="theme-card-btn" data-set-theme="dark" onclick="setExplorerTheme('dark')">
            <div class="theme-swatch" style="background:#191919"></div>
            <span data-i18n="theme_dark">🌙 Sombre</span>
          </button>
        </div>

        <h4 style="margin-top:14px">🪟 <span data-i18n="set_win_title">Fenêtres</span></h4>
        <div class="preset-grid">
          <button type="button" class="preset-btn" onclick="tileOpenWindows()" data-i18n="btn_tile">Mosaïque automatique</button>
          <button type="button" class="preset-btn" onclick="openExplorerWindow('home', '', null)" data-i18n="btn_new_exp">+ Nouvelle fenêtre Explorateur</button>
        </div>
      </div>

      <div class="settings-section">
        <h4>🔑 <span data-i18n="set_pass_title">Changer mon mot de passe Samba</span></h4>
        <form onsubmit="submitOwnPasswordChange(event, this)" class="act-stack">
          <div>
            <small style="color:var(--win-muted)" data-i18n="lbl_old_pass">Mot de passe actuel</small>
            <input type="password" class="inp-own-old-pass" required autocomplete="current-password">
          </div>
          <div>
            <small style="color:var(--win-muted)" data-i18n="lbl_new_pass">Nouveau mot de passe</small>
            <input type="password" class="inp-own-new-pass" required minlength="4" autocomplete="new-password">
          </div>
          <div>
            <small style="color:var(--win-muted)" data-i18n="lbl_cnf_pass">Confirmer le nouveau mot de passe</small>
            <input type="password" class="inp-own-cnf-pass" required minlength="4" autocomplete="new-password">
          </div>
          <div class="own-pass-msg" style="font-size:.82rem;display:none"></div>
          <div style="margin-top:4px">
            <button type="submit" class="btn-win" data-i18n="btn_upd_pass">Mettre à jour le mot de passe</button>
          </div>
        </form>
      </div>
    </div>

    <div class="settings-section" style="margin-top:14px">
      <h4>🔒 <span data-i18n="set_wg_title">Mon VPN WireGuard (Accès distant sécurisé)</span></h4>
      <div class="settings-wg-box"><small style="color:var(--win-muted)">...</small></div>
    </div>

    <div class="settings-section" style="margin-top:14px">
      <h4>📊 <span data-i18n="set_quota_title">Détail de mes quotas &amp; espaces réseau</span></h4>
      <div class="settings-quota-details"></div>
    </div>
  </div>
</template>

<template id="tpl-notepad-body">
  <div class="np-wrap">
    <div class="np-toolbar">
      <div class="win-cmd-group">
        <button type="button" class="cmd-btn np-new" title="New (Ctrl+Alt+N)">📄 <span data-i18n="np_new">Nouveau</span></button>
        <button type="button" class="cmd-btn np-open" title="Open from Server">📂 <span data-i18n="np_open">Ouvrir</span></button>
        <button type="button" class="cmd-btn primary np-save" title="Save (Ctrl+S)">💾 <span data-i18n="np_save">Enregistrer</span></button>
        <button type="button" class="cmd-btn np-saveas" title="Save As">📁 <span data-i18n="np_saveas">Sous...</span></button>
        <div class="cmd-sep"></div>
        <button type="button" class="cmd-btn np-undo" title="Undo">↩️</button>
        <button type="button" class="cmd-btn np-redo" title="Redo">↪️</button>
        <div class="cmd-sep"></div>
        <button type="button" class="cmd-btn np-find-toggle" title="Find & Replace (Ctrl+F)">🔍 <span data-i18n="np_find">Rechercher</span></button>
        <button type="button" class="cmd-btn np-goto" title="Go to line (Ctrl+G)">⤵️ <span data-i18n="np_goto">Ligne</span></button>
      </div>
      <div class="win-cmd-group">
        <button type="button" class="cmd-btn np-print" title="Print">🖨️</button>
        <button type="button" class="cmd-btn np-dl-local" title="Download">⬇️</button>
      </div>
    </div>
    <div class="np-subbar">
      <button type="button" class="preset-btn np-nums-toggle active-toggle" title="Line numbers">#</button>
      <button type="button" class="preset-btn np-wrap-toggle active-toggle" title="Word Wrap">↩ Wrap</button>
      <select class="np-font-sel" style="width:auto;padding:2px 6px;font-size:.78rem">
        <option value="mono">Monospace</option>
        <option value="sans">Sans-serif</option>
        <option value="serif">Serif</option>
      </select>
      <button type="button" class="preset-btn np-font-dec">A-</button>
      <button type="button" class="preset-btn np-font-inc">A+</button>
      <div class="cmd-sep"></div>
      <button type="button" class="preset-btn np-date" title="F5">🕒 Date</button>
      <button type="button" class="preset-btn np-upper" title="UPPERCASE">AA</button>
      <button type="button" class="preset-btn np-lower" title="lowercase">aa</button>
      <button type="button" class="preset-btn np-sort" title="Sort lines">↕ A-Z</button>
      <button type="button" class="preset-btn np-trim" title="Trim spaces">✂ Trim</button>
      <button type="button" class="preset-btn np-dup" title="Duplicate line (Ctrl+D)">⧉ Dup</button>
    </div>
    <div class="np-findbar">
      <input type="text" class="np-find-inp" data-i18n-ph="np_find_ph" placeholder="Rechercher...">
      <input type="text" class="np-repl-inp" data-i18n-ph="np_repl_ph" placeholder="Remplacer par...">
      <label style="font-size:.78rem;display:flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" class="np-find-case"> Aa</label>
      <label style="font-size:.78rem;display:flex;align-items:center;gap:3px;cursor:pointer"><input type="checkbox" class="np-find-regex"> .*</label>
      <span class="np-match-cnt"></span>
      <button type="button" class="btn-win sec np-find-prev" title="Previous">◀</button>
      <button type="button" class="btn-win sec np-find-next" title="Next">▶</button>
      <button type="button" class="btn-win sec np-repl-one" data-i18n="np_replace">Remplacer</button>
      <button type="button" class="btn-win sec np-repl-all" data-i18n="np_replace_all">Tout</button>
      <button type="button" class="cmd-btn np-find-close">✕</button>
    </div>
    <div class="np-body-split">
      <div class="np-gutter">1</div>
      <textarea class="np-editor" spellcheck="false"></textarea>
    </div>
    <div class="np-statusbar">
      <span class="np-path-lbl">Sans titre</span>
      <span class="np-stats-lbl">Ln 1, Col 1 | 0 mots | 0 car. | UTF-8</span>
    </div>
  </div>
</template>

<?php if ($is_admin): ?>
<template id="tpl-admin-hub">
  <div class="admin-tabs-bar">
    <button type="button" class="admin-tab-btn" data-atab="users">👤 <span data-i18n="tab_users">Users</span></button>
    <button type="button" class="admin-tab-btn" data-atab="groups">👥 <span data-i18n="tab_groups">Groups</span></button>
    <button type="button" class="admin-tab-btn" data-atab="backups">💾 <span data-i18n="tab_backups">Backups</span></button>
<button type="button" class="admin-tab-btn" data-atab="disk">💿 <span data-i18n="tab_disk">Disk</span></button>
    <button type="button" class="admin-tab-btn" data-atab="vpn">🔒 <span data-i18n="tab_vpn">VPN</span></button>
    <button type="button" class="admin-tab-btn" data-atab="monitoring">📊 <span data-i18n="tab_monitoring">Monitoring</span></button>
    <button type="button" class="admin-tab-btn" data-atab="firewall">🔥 <span data-i18n="tab_firewall">Firewall</span></button>
    <div style="margin-left:auto;display:flex;align-items:center;gap:6px">
      <span class="tag admin-ver-badge" style="margin:0">v<?= htmlspecialchars($app_version) ?></span>
      <button type="button" class="cmd-btn admin-chk-upd-btn" title="Vérifier les mises à jour">☁️ MAJ</button>
      <button type="button" class="cmd-btn admin-refresh-btn" title="Refresh">🔄</button>
    </div>
  </div>
  <div class="admin-update-bar" style="display:none;padding:8px 14px;background:rgba(22,163,74,0.18);border-bottom:1px solid var(--ok);align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;font-size:.84rem">
    <span class="admin-update-msg"></span>
    <button type="button" class="btn-win admin-do-upd-btn">⬆️ Installer la mise à jour</button>
  </div>
  <div class="admin-busy-bar">⏳ <span data-i18n="adm_busy">Traitement en cours...</span></div>
  <div class="admin-pad admin-tab-content"></div>
</template>
<?php endif; ?>

<div id="win-ctx-menu" class="ctx-menu">
  <button type="button" id="ctx-open" class="ctx-item" onclick="triggerOpenSelected()">📂 <span data-i18n="ctx_open">Ouvrir / Télécharger</span></button>
  <button type="button" id="ctx-notepad" class="ctx-item" onclick="triggerOpenNotepadSelected()" style="display:none">📝 <span data-i18n="ctx_notepad">Ouvrir dans le Bloc-notes</span></button>
  <button type="button" id="ctx-newtab" class="ctx-item" onclick="triggerOpenNewTabSelected()">🗂️ <span data-i18n="ctx_newtab">Ouvrir dans un nouvel onglet</span></button>
  <button type="button" id="ctx-newwin" class="ctx-item" onclick="triggerOpenNewWindowSelected()">🪟 <span data-i18n="ctx_newwin">Ouvrir dans une nouvelle fenêtre</span></button>
  <button type="button" id="ctx-desktop-sc" class="ctx-item" onclick="triggerCreateDesktopShortcutSelected()">🔗 <span data-i18n="ctx_shortcut">Envoyer sur le Bureau (raccourci)</span></button>
  <button type="button" id="ctx-pin" class="ctx-item" onclick="triggerPinSelected()">📌 <span data-i18n="ctx_pin">Épingler accès rapide</span></button>
  <div class="ctx-sep"></div>
  <button type="button" class="ctx-item" onclick="triggerClipboard('cut')">✂️ <span data-i18n="cmd_cut">Couper</span></button>
  <button type="button" class="ctx-item" onclick="triggerClipboard('copy')">📋 <span data-i18n="cmd_copy">Copier</span></button>
  <button type="button" id="ctx-paste" class="ctx-item" onclick="triggerPaste()" style="display:none">📥 <span data-i18n="cmd_paste">Coller</span></button>
  <div class="ctx-sep"></div>
  <button type="button" id="ctx-rename" class="ctx-item" onclick="triggerRenameSelected()">✏️ <span data-i18n="cmd_rename">Renommer</span></button>
  <button type="button" class="ctx-item danger" onclick="triggerDeleteSelected()">🗑️ <span data-i18n="cmd_del">Supprimer</span></button>
</div>

<div id="win-bg-ctx-menu" class="ctx-menu">
  <button type="button" class="ctx-item" onclick="openModal('modal-mkdir')">➕ <span data-i18n="cmd_new_folder">Nouveau dossier</span></button>
  <button type="button" id="bg-ctx-paste" class="ctx-item" onclick="triggerPaste()">📥 <span data-i18n="cmd_paste">Coller</span></button>
  <div class="ctx-sep"></div>
  <button type="button" class="ctx-item" onclick="selectAllItems()">☑️ <span data-i18n="cmd_all">Tout</span></button>
  <button type="button" class="ctx-item" onclick="reloadActiveExplorer()">🔄 <span data-i18n="ctx_refresh">Actualiser</span></button>
</div>

<div id="modal-mkdir" class="win-modal-bg" onclick="if(event.target===this) closeModal('modal-mkdir')">
  <div class="win-modal">
    <h3 data-i18n="modal_mkdir_title">Nouveau dossier</h3>
    <form onsubmit="submitMkdir(event)">
      <input id="inp-mkdir-name" type="text" required style="margin-bottom:14px">
      <div class="act-row" style="justify-content:flex-end">
        <button type="button" class="btn-win sec" onclick="closeModal('modal-mkdir')" data-i18n="btn_cancel">Annuler</button>
        <button type="submit" class="btn-win" data-i18n="btn_create_plain">Créer</button>
      </div>
    </form>
  </div>
</div>

<div id="modal-rename" class="win-modal-bg" onclick="if(event.target===this) closeModal('modal-rename')">
  <div class="win-modal">
    <h3 data-i18n="modal_rename_title">Renommer</h3>
    <form onsubmit="submitRename(event)">
      <input id="rename-item-rel" type="hidden" value="">
      <input id="inp-rename-name" type="text" required style="margin-bottom:14px">
      <div class="act-row" style="justify-content:flex-end">
        <button type="button" class="btn-win sec" onclick="closeModal('modal-rename')" data-i18n="btn_cancel">Annuler</button>
        <button type="submit" class="btn-win" data-i18n="cmd_rename">Renommer</button>
      </div>
    </form>
  </div>
</div>

<div id="modal-saveas" class="win-modal-bg" onclick="if(event.target===this) closeModal('modal-saveas')">
  <div class="win-modal">
    <h3 data-i18n="np_saveas">Enregistrer sous</h3>
    <form onsubmit="submitNotepadSaveAs(event)" class="act-stack">
      <input id="saveas-win-id" type="hidden" value="">
      <div>
        <small style="color:var(--win-muted)" data-i18n="side_shares">Partages réseau</small>
        <select id="saveas-share"></select>
      </div>
      <div>
        <small style="color:var(--win-muted)" data-i18n="np_rel_path">Chemin / nom du fichier (ex: notes.txt ou dossier/note.txt)</small>
        <input id="saveas-path" type="text" required placeholder="notes.txt">
      </div>
      <div class="act-row" style="justify-content:flex-end;margin-top:8px">
        <button type="button" class="btn-win sec" onclick="closeModal('modal-saveas')" data-i18n="btn_cancel">Annuler</button>
        <button type="submit" class="btn-win" data-i18n="btn_save">Enregistrer</button>
      </div>
    </form>
  </div>
</div>

<div id="modal-np-open" class="win-modal-bg" onclick="if(event.target===this) closeModal('modal-np-open')">
  <div class="win-modal" style="max-width:520px">
    <h3 data-i18n="np_open_title">Ouvrir un fichier serveur</h3>
    <input id="np-open-win-id" type="hidden" value="">
    <div class="act-row" style="margin-bottom:6px">
      <select id="np-open-share" style="width:auto;flex:1" onchange="loadNpOpenBrowser(this.value, '')"></select>
      <button type="button" class="btn-win sec" id="np-open-up-btn">⬆️</button>
    </div>
    <small id="np-open-curpath" style="color:var(--win-muted)">/</small>
    <div id="np-open-list" class="np-open-list"></div>
    <div class="act-row" style="justify-content:flex-end">
      <button type="button" class="btn-win sec" onclick="closeModal('modal-np-open')" data-i18n="btn_cancel">Annuler</button>
    </div>
  </div>
</div>

<div id="modal-wg-qr" class="win-modal-bg" onclick="if(event.target===this) closeModal('modal-wg-qr')">
  <div class="win-modal" style="max-width:460px;text-align:center">
    <h3 id="wg-qr-title">WireGuard VPN</h3>
    <div id="wg-qr-svg" class="wg-qr-box"></div>
    <pre id="wg-qr-conf" class="wg-conf-pre"></pre>
    <div class="act-row" style="justify-content:center;margin-top:10px">
      <button type="button" class="btn-win sec" onclick="copyWgModalConf()" data-i18n="cmd_copy">Copier</button>
      <a id="wg-qr-dl" class="btn-win" href="?download_wg=1">⬇️ .conf</a>
      <button type="button" class="btn-win sec" onclick="closeModal('modal-wg-qr')" data-i18n="btn_close">Fermer</button>
    </div>
  </div>
</div>
<script>
const CSRF_TOKEN = <?= json_encode($_SESSION['csrf']) ?>;
const CUR_USER = <?= json_encode($cur_user) ?>;
const HOSTNAME = <?= json_encode($hostname) ?>;
const DEFAULT_LANG = <?= json_encode(DEFAULT_UI_LANG) ?>;
const IS_ADMIN = <?= json_encode($is_admin) ?>;
const INITIAL_FDATA = <?= json_encode($fdata) ?>;
let adminStatusData = <?= json_encode($data) ?>;
const QUOTA_PRESETS = [[0,'∞'],[5,'5 GB'],[10,'10 GB'],[25,'25 GB'],[50,'50 GB'],[100,'100 GB'],[250,'250 GB'],[500,'500 GB']];
const WEEK_DAYS = [['Mon','Lun / Mon'],['Tue','Mar / Tue'],['Wed','Mer / Wed'],['Thu','Jeu / Thu'],['Fri','Ven / Fri'],['Sat','Sam / Sat'],['Sun','Dim / Sun']];
const TEXT_EXTS = new Set(['txt','md','log','csv','json','conf','ini','cfg','sh','py','php','html','htm','css','js','xml','yml','yaml','sql']);
const QA_STORAGE_KEY = 'win11_quick_access_' + CUR_USER;
const CB_STORAGE_KEY = 'win11_clipboard_' + CUR_USER;
const DESK_SC_KEY = 'win11_desktop_shortcuts_' + CUR_USER;

let topZIndex = 200;
let windowCounter = 0;
let focusedWindowId = null;
function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
}

function updateClock() {
  const d = new Date();
  const locale = currentLang === 'en' ? 'en-GB' : 'fr-FR';
  const tStr = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dStr = d.toLocaleDateString(locale);
  document.getElementById('taskbar-clock').innerHTML = `${tStr}<br>${dStr}`;
}
updateClock();
setInterval(updateClock, 15000);
</script>
<script src="/js/i18n.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/desktop-core.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/notepad-pro.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/admin-panel.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script>
applyTranslations(document);
renderDesktopShortcuts();
openExplorerWindow(<?= json_encode($init_share) ?>, <?= json_encode($init_path) ?>, null, true);

const initFlash = document.getElementById('desktop-flash');
if (initFlash) setTimeout(() => { initFlash.style.display = 'none'; }, 5000);
</script>

<?php if ($is_admin): ?>
<?php endif; ?>
</body>
</html>
