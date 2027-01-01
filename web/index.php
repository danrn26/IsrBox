<?php
$reqMethod = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
if ($reqMethod === 'OPTIONS') {
    // Do NOT advertise DAV on '/' so Linux GVfs/Nautilus/Nemo stops walking up at '/webdav/'
    header('Allow: GET, HEAD, POST, OPTIONS');
    header('Content-Length: 0');
    http_response_code(200);
    exit;
}
if (in_array($reqMethod, ['PROPFIND', 'PROPPATCH', 'MKCOL', 'COPY', 'MOVE', 'LOCK', 'UNLOCK'], true)) {
    header('Allow: GET, HEAD, POST, OPTIONS');
    header('Content-Length: 0');
    http_response_code(405);
    exit;
}
const APP_BASE = '/opt/samba-manager';
const TMP_UPLOAD_DIR = APP_BASE . '/tmp';
const DEFAULT_UI_LANG = 'en';

require_once __DIR__ . '/api/_common.php';

api_start_session(false);
set_time_limit(300);
if (empty($_SESSION['csrf'])) { $_SESSION['csrf'] = bin2hex(random_bytes(16)); }

$app_version = is_file(APP_BASE . '/VERSION') ? trim(file_get_contents(APP_BASE . '/VERSION')) : '3.0.0';
$hostname = trim(gethostname() ?: 'srv1');

$web_policy = array_merge(
    ['session_idle_timeout_min' => 60, 'trust_proxy_headers' => false, 'require_2fa_admins' => false, 'require_2fa_all' => false],
    api_read_web_policy()
);
$session_idle_min = max(0, (int)($web_policy['session_idle_timeout_min'] ?? 60));

function isr_is_private_or_loopback_ip(string $ip): bool {
    if (!filter_var($ip, FILTER_VALIDATE_IP)) {
        return false;
    }
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
}

function isr_client_ip(array $policy): string {
    $remote = (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    if (empty($policy['trust_proxy_headers']) || !isr_is_private_or_loopback_ip($remote)) {
        return $remote;
    }
    if (!empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = array_reverse(array_map('trim', explode(',', (string)$_SERVER['HTTP_X_FORWARDED_FOR'])));
        foreach ($parts as $cand) {
            if ($cand !== '10.77.0.1' && filter_var($cand, FILTER_VALIDATE_IP) && !isr_is_private_or_loopback_ip($cand)) {
                return $cand;
            }
        }
        foreach ($parts as $cand) {
            if ($cand !== '10.77.0.1' && filter_var($cand, FILTER_VALIDATE_IP)) {
                return $cand;
            }
        }
    }
    if (!empty($_SERVER['HTTP_X_REAL_IP']) && $_SERVER['HTTP_X_REAL_IP'] !== '10.77.0.1' && filter_var($_SERVER['HTTP_X_REAL_IP'], FILTER_VALIDATE_IP)) {
        return (string)$_SERVER['HTTP_X_REAL_IP'];
    }
    return $remote;
}

if (isset($_GET['logout'])) {
    $wasIdle = !empty($_GET['idle']);
    $_SESSION = [];
    api_clear_session_cookie();
    session_destroy();
    header('Location: /' . ($wasIdle ? '?idle=1' : ''));
    exit;
}

// Enforce server-side inactivity timeout on page loads
if (!empty($_SESSION['smb_user']) && $session_idle_min > 0 && !empty($_SESSION['last_activity']) && (time() - (int)$_SESSION['last_activity']) > ($session_idle_min * 60)) {
    $_SESSION = [];
    api_clear_session_cookie();
    session_destroy();
    header('Location: /?idle=1');
    exit;
}
if (!empty($_SESSION['smb_user']) && !isset($_GET['ajax_admin_monitoring']) && !isset($_GET['ajax_admin_firefox'])) {
    $nowAct = time();
    if (($nowAct - (int)($_SESSION['last_activity'] ?? 0)) >= 30) {
        $_SESSION['last_activity'] = $nowAct;
    }
}

// Expire stale pending 2FA challenges after 5 minutes
if (!empty($_SESSION['pending_2fa_user']) && (time() - (int)($_SESSION['pending_2fa_at'] ?? 0)) > 300) {
    unset($_SESSION['pending_2fa_user'], $_SESSION['pending_2fa_admin'], $_SESSION['pending_2fa_at']);
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'cancel_2fa') {
    if (hash_equals((string)($_SESSION['csrf'] ?? ''), (string)($_POST['csrf'] ?? ''))) {
        unset($_SESSION['pending_2fa_user'], $_SESSION['pending_2fa_admin'], $_SESSION['pending_2fa_at']);
    }
    header('Location: /');
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && in_array($_POST['action'] ?? '', ['login', 'login_2fa'], true)) {
    $postAct = (string)$_POST['action'];
    $client_ip = isr_client_ip($web_policy);
    $sessionCsrf = (string)($_SESSION['csrf'] ?? '');
    $pendingUser = (string)($_SESSION['pending_2fa_user'] ?? '');
    $pendingAdmin = !empty($_SESSION['pending_2fa_admin']);
    // Release session lock before slow PAM/socket calls or rate-limit sleep
    @session_write_close();

    $attemptUser = strtolower(trim((string)($postAct === 'login_2fa' ? $pendingUser : ($_POST['username'] ?? ''))));

    $recordFail = function(string $failUser, string $reason) use ($client_ip) {
        $uKey = strtolower(trim($failUser));
        api_rate_limit('login_ip', $client_ip, 5, 900, 'fail');
        if ($uKey !== '') {
            api_rate_limit('login_user', $uKey, 8, 900, 'fail');
        }
        error_log("SambaManager auth failure user=" . preg_replace('/[^a-zA-Z0-9._-]/', '_', $failUser) . " rhost={$client_ip} reason={$reason}");
        @call_mgr(['--api-sec-log-fail', $client_ip, $failUser, $reason]);
        usleep(400000);
    };

    $ipBlocked = api_rate_limit('login_ip', $client_ip, 5, 900, 'check');
    $userBlocked = ($attemptUser !== '') && api_rate_limit('login_user', $attemptUser, 8, 900, 'check');
    $csrfValid = ($postAct === 'login')
        ? api_verify_login_csrf($sessionCsrf, (string)($_POST['csrf'] ?? ''), (string)($_POST['lcsrf'] ?? ''), $web_policy)
        : ($sessionCsrf !== '' && hash_equals($sessionCsrf, (string)($_POST['csrf'] ?? '')));

    if ($ipBlocked || $userBlocked) {
        @call_mgr(['--api-sec-log-fail', $client_ip, $attemptUser, 'rate_limited']);
        $login_err = 'Too many failed attempts (15 min) / Trop de tentatives (15 min) / Demasiados intentos (15 min).';
    } elseif (!$csrfValid) {
        $login_err = 'Session expired / Session expirée / Sesión caducada.';
    } elseif ($postAct === 'login_2fa') {
        $code = trim((string)($_POST['totp_code'] ?? ''));
        if ($pendingUser === '') {
            $login_err = '2FA session expired. Please sign in again.';
        } else {
            [$vRc, $vOut] = call_mgr(['--api-sec-2fa-verify', $pendingUser, $code]);
            $vRes = json_decode($vOut, true);
            if ($vRc === 0 && !empty($vRes['ok'])) {
                api_rate_limit('login_user', strtolower($pendingUser), 8, 900, 'clear');
                api_start_session(false);
                unset($_SESSION['pending_2fa_user'], $_SESSION['pending_2fa_admin'], $_SESSION['pending_2fa_at']);
                session_regenerate_id(true);
                $_SESSION['smb_user'] = $pendingUser;
                $_SESSION['is_admin'] = $pendingAdmin;
                $_SESSION['last_activity'] = time();
                $_SESSION['csrf'] = bin2hex(random_bytes(16));
                api_login_csrf_token(true);
                if (!empty($vRes['used_recovery'])) {
                    $_SESSION['flash'] = ['ok', '🔑 Recovery code accepted (' . (int)($vRes['recovery_remaining'] ?? 0) . ' remaining).'];
                }
                header('Location: /');
                exit;
            }
            $recordFail($pendingUser, 'invalid_2fa');
            $login_err = 'Invalid 2FA code / Code 2FA invalide.';
        }
    } else {
        $u = trim((string)($_POST['username'] ?? ''));
        $p = (string)($_POST['password'] ?? '');
        [$rc, $out] = call_mgr(['--api-auth', $u, $p]);
        $auth = json_decode($out, true);
        if ($rc === 0 && !empty($auth['ok'])) {
            api_start_session(false);
            if (!empty($auth['requires_2fa'])) {
                // Keep rate-limit intact until 2FA succeeds (prevents 2FA brute-force reset)
                session_regenerate_id(true);
                $_SESSION['pending_2fa_user'] = $auth['user'];
                $_SESSION['pending_2fa_admin'] = !empty($auth['is_admin']);
                $_SESSION['pending_2fa_at'] = time();
                $_SESSION['csrf'] = bin2hex(random_bytes(16));
                header('Location: /');
                exit;
            }
            api_rate_limit('login_user', strtolower((string)$auth['user']), 8, 900, 'clear');
            session_regenerate_id(true);
            $_SESSION['smb_user'] = $auth['user'];
            $_SESSION['is_admin'] = !empty($auth['is_admin']);
            $_SESSION['force_2fa_setup'] = !empty($auth['force_2fa_setup']);
            $_SESSION['last_activity'] = time();
            $_SESSION['csrf'] = bin2hex(random_bytes(16));
            api_login_csrf_token(true);
            header('Location: /');
            exit;
        }
        $recordFail($u, 'invalid_password');
        $login_err = 'Invalid username or password / Identifiants invalides / Usuario o contraseña inválidos.';
    }
    api_start_session(false);
}

if (empty($_SESSION['smb_user'])) {
    header('Cache-Control: no-store, no-cache, must-revalidate, private');
    $is_2fa_step = !empty($_SESSION['pending_2fa_user']);
    $idle_notice = !empty($_GET['idle']);
    $login_lcsrf = api_login_csrf_token(false);
?>
<!DOCTYPE html>
<html lang="fr" data-theme="dark">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>IsrBox — <?= htmlspecialchars($hostname) ?></title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%2338bdf8'/%3E%3Cstop offset='1' stop-color='%231d4ed8'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='2' y='2' width='44' height='44' rx='12' fill='url(%23g)'/%3E%3Cpath d='M24 11L35.5 17.5V30.5L24 37L12.5 30.5V17.5Z' fill='none' stroke='%23fff' stroke-width='2.6' stroke-linejoin='round'/%3E%3Cpath d='M12.5 17.5L24 24L35.5 17.5M24 24V37' stroke='%23fff' stroke-width='2.6' stroke-linecap='round'/%3E%3C/svg%3E">
<script>
(function() {
  const map = { 'win11-light': 'light', 'win11-dark': 'dark', light: 'light', mid: 'mid', dark: 'dark' };
  const raw = localStorage.getItem('win_explorer_theme') || 'dark';
  const norm = map[raw] || 'dark';
  if (raw !== norm) localStorage.setItem('win_explorer_theme', norm);
  document.documentElement.setAttribute('data-theme', norm);
})();
</script>
<link rel="stylesheet" href="/css/desktop.css?v=<?= htmlspecialchars($app_version) ?>">
</head>
<body class="login-page">
  <div class="win-login">
    <div class="login-theme-top">
      <button type="button" class="lang-pill" data-login-theme="light" onclick="setLoginTheme('light')" title="Clair / Light / Claro">☀️</button>
      <button type="button" class="lang-pill" data-login-theme="mid" onclick="setLoginTheme('mid')" title="Gris / Gray">🌗</button>
      <button type="button" class="lang-pill" data-login-theme="dark" onclick="setLoginTheme('dark')" title="Sombre / Dark / Oscuro">🌙</button>
    </div>
    <div class="lang-switch-top">
      <button type="button" id="btn-lang-fr" class="lang-pill" onclick="setLoginLang('fr')">FR</button>
      <button type="button" id="btn-lang-en" class="lang-pill" onclick="setLoginLang('en')">EN</button>
      <button type="button" id="btn-lang-es" class="lang-pill" onclick="setLoginLang('es')">ES</button>
    </div>
    <div class="avatar isr-login-logo" data-app-icon="<?= $is_2fa_step ? 'lock' : 'isrbox' ?>" data-icon-size="xl"><?= $is_2fa_step ? '🔐' : '📁' ?></div>
    <div class="login-brand-kicker">IsrBox Cloud OS</div>
    <h1><?= htmlspecialchars($hostname) ?></h1>
    <p id="lbl-sub"><?= $is_2fa_step ? ('Double authentification (2FA) • ' . htmlspecialchars((string)$_SESSION['pending_2fa_user'])) : 'Bureau &amp; Explorateur réseau &bull; Compte Samba' ?></p>
    <?php if ($idle_notice && empty($login_err)): ?>
      <div class="err" id="lbl-idle-msg" style="background:rgba(245,158,11,0.16);border-color:#f59e0b;color:#f59e0b">⏱️ Session expirée après inactivité / Session timed out due to inactivity.</div>
    <?php endif; ?>
    <?php if (!empty($login_err)): ?><div class="err"><?= htmlspecialchars($login_err) ?></div><?php endif; ?>
    <?php if ($is_2fa_step): ?>
      <form method="post" action="/">
        <input type="hidden" name="csrf" value="<?= htmlspecialchars((string)$_SESSION['csrf']) ?>">
        <input type="hidden" name="action" value="login_2fa">
        <input id="inp-2fa" type="text" name="totp_code" placeholder="Code 2FA (6 chiffres) ou code de secours" required autofocus autocomplete="one-time-code" inputmode="text" style="text-align:center;letter-spacing:.15em;font-size:1.05rem;font-weight:700">
        <button id="btn-sub-2fa" class="submit-btn" type="submit">Vérifier le code</button>
      </form>
      <form method="post" action="/" style="margin-top:8px">
        <input type="hidden" name="csrf" value="<?= htmlspecialchars((string)$_SESSION['csrf']) ?>">
        <input type="hidden" name="action" value="cancel_2fa">
        <button type="submit" id="btn-cancel-2fa" style="width:100%;padding:8px;border-radius:10px;border:1px solid var(--win-border);background:transparent;color:var(--win-muted);cursor:pointer;font-size:.82rem">← Retour</button>
      </form>
    <?php else: ?>
      <form method="post" action="/">
        <input type="hidden" name="csrf" value="<?= htmlspecialchars((string)$_SESSION['csrf']) ?>">
        <input type="hidden" name="lcsrf" value="<?= htmlspecialchars($login_lcsrf) ?>">
        <input type="hidden" name="action" value="login">
        <input id="inp-u" type="text" name="username" placeholder="Nom d'utilisateur Samba" required autofocus autocomplete="username">
        <input id="inp-p" type="password" name="password" placeholder="Mot de passe" required autocomplete="current-password">
        <button id="btn-sub" class="submit-btn" type="submit">Se connecter</button>
      </form>
    <?php endif; ?>
    <div class="login-mobile-foot">
      <a href="/m/" onclick="localStorage.removeItem('isrbox_prefer_desktop')" class="login-mobile-link">
        <svg viewBox="0 0 20 20" fill="none" width="14" height="14" aria-hidden="true"><rect x="5" y="2.2" width="10" height="15.6" rx="2.2" stroke="currentColor" stroke-width="1.65"/><circle cx="10" cy="14.8" r="0.9" fill="currentColor"/></svg>
        <span>IsrBox Mobile (PWA)</span>
      </a>
    </div>
  </div>
<script>
(function(){
  var q = new URLSearchParams(window.location.search);
  if (q.get('desktop') === '1') { localStorage.setItem('isrbox_prefer_desktop', '1'); return; }
  var isPhone = /Android.+Mobile|iPhone|iPod|Windows Phone|Mobile/i.test(navigator.userAgent || '') && window.innerWidth <= 768;
  if (isPhone && localStorage.getItem('isrbox_prefer_desktop') !== '1' && !q.has('logout')) {
    window.location.replace('/m/' + (q.get('idle') ? '?idle=1' : ''));
  }
})();
const DEF_LANG = <?= json_encode(DEFAULT_UI_LANG) ?>;
const IS_2FA_STEP = <?= json_encode($is_2fa_step) ?>;
const PENDING_2FA_USER = <?= json_encode((string)($_SESSION['pending_2fa_user'] ?? '')) ?>;
function setLoginTheme(th) {
  const map = { 'win11-light': 'light', 'win11-dark': 'dark', light: 'light', mid: 'mid', dark: 'dark' };
  const norm = map[th] || 'dark';
  document.documentElement.setAttribute('data-theme', norm);
  localStorage.setItem('win_explorer_theme', norm);
  document.querySelectorAll('[data-login-theme]').forEach(b => b.classList.toggle('active', b.dataset.loginTheme === norm));
}
(function applyLoginWallpaper() {
  try {
    const wp = JSON.parse(localStorage.getItem('win_desktop_wallpaper') || 'null');
    if (wp && wp.id !== 'default' && typeof wp.url === 'string' && (wp.url.startsWith('/img/wallpapers/') || wp.url.startsWith('data:image/'))) {
      const safe = wp.url.replace(/["'\\\r\n]/g, '');
      document.body.style.setProperty('--wallpaper-image', `url("${safe}")`);
      document.body.style.setProperty('--wallpaper-fit', wp.fit || 'cover');
      document.body.classList.add('has-wallpaper');
    }
  } catch (e) {}
})();
function setLoginLang(l) {
  const valid = ['fr', 'en', 'es'];
  const lang = valid.includes(l) ? l : 'en';
  localStorage.setItem('win_ui_lang', lang);
  document.documentElement.setAttribute('lang', lang);
  document.getElementById('btn-lang-fr').classList.toggle('active', lang === 'fr');
  document.getElementById('btn-lang-en').classList.toggle('active', lang === 'en');
  document.getElementById('btn-lang-es').classList.toggle('active', lang === 'es');
  const idleEl = document.getElementById('lbl-idle-msg');
  if (IS_2FA_STEP) {
    const inp2 = document.getElementById('inp-2fa');
    const sub2 = document.getElementById('btn-sub-2fa');
    const can2 = document.getElementById('btn-cancel-2fa');
    if (lang === 'en') {
      document.getElementById('lbl-sub').textContent = 'Two-Factor Authentication (2FA) • ' + PENDING_2FA_USER;
      if (inp2) inp2.placeholder = '6-digit code or recovery code';
      if (sub2) sub2.textContent = 'Verify Code';
      if (can2) can2.textContent = '← Back to login';
    } else if (lang === 'es') {
      document.getElementById('lbl-sub').textContent = 'Autenticación en dos pasos (2FA) • ' + PENDING_2FA_USER;
      if (inp2) inp2.placeholder = 'Código de 6 dígitos o recuperación';
      if (sub2) sub2.textContent = 'Verificar código';
      if (can2) can2.textContent = '← Volver';
    } else {
      document.getElementById('lbl-sub').textContent = 'Double authentification (2FA) • ' + PENDING_2FA_USER;
      if (inp2) inp2.placeholder = 'Code 2FA (6 chiffres) ou code de secours';
      if (sub2) sub2.textContent = 'Vérifier le code';
      if (can2) can2.textContent = '← Retour';
    }
    return;
  }
  if (lang === 'en') {
    document.getElementById('lbl-sub').textContent = 'Desktop & Network File Explorer • Samba Account';
    document.getElementById('inp-u').placeholder = 'Samba username';
    document.getElementById('inp-p').placeholder = 'Password';
    document.getElementById('btn-sub').textContent = 'Sign in';
    if (idleEl) idleEl.textContent = '⏱️ Signed out automatically due to inactivity.';
  } else if (lang === 'es') {
    document.getElementById('lbl-sub').textContent = 'Escritorio y Explorador de red • Cuenta Samba';
    document.getElementById('inp-u').placeholder = 'Usuario Samba';
    document.getElementById('inp-p').placeholder = 'Contraseña';
    document.getElementById('btn-sub').textContent = 'Iniciar sesión';
    if (idleEl) idleEl.textContent = '⏱️ Sesión cerrada automáticamente por inactividad.';
  } else {
    document.getElementById('lbl-sub').textContent = 'Bureau & Explorateur réseau • Compte Samba';
    document.getElementById('inp-u').placeholder = "Nom d'utilisateur Samba";
    document.getElementById('inp-p').placeholder = 'Mot de passe';
    document.getElementById('btn-sub').textContent = 'Se connecter';
    if (idleEl) idleEl.textContent = '⏱️ Déconnecté automatiquement suite à une inactivité.';
  }
}
setLoginTheme(localStorage.getItem('win_explorer_theme') || 'dark');
setLoginLang(localStorage.getItem('win_ui_lang') || DEF_LANG || 'en');
</script>
<script src="/js/isrbox-icons.js?v=<?= htmlspecialchars($app_version) ?>"></script>
</body>
</html>
<?php
    exit;
}

$cur_user = $_SESSION['smb_user'];
$is_admin = !empty($_SESSION['is_admin']);
$force_2fa_setup = !empty($_SESSION['force_2fa_setup']);

if (isset($_GET['ajax_admin_status']) || isset($_GET['ajax_admin_monitoring'])) {
    require_once __DIR__ . '/api/admin.php';
}

if (isset($_GET['ajax_list'])) {
    @session_write_close();
    if ($force_2fa_setup) {
        api_json(['ok' => false, 'code' => 'FORCE_2FA_SETUP', 'error' => 'Two-factor authentication setup is required before continuing.'], 403);
    }
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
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
    @session_write_close();
    if ($force_2fa_setup) { http_response_code(403); exit('2FA setup required.'); }
    ignore_user_abort(true);
    $f_share = $_GET['share'] ?? 'home';
    $f_rel = $_GET['download_file'];
    [$rc, $out] = call_mgr(['--api-files-download', $cur_user, $f_share, $f_rel]);
    $meta = json_decode($out, true);
    $stagedPath = ($rc === 0 && is_array($meta)) ? api_assert_staged_in_tmp((string)($meta['path'] ?? '')) : null;
    if ($stagedPath !== null) {
        register_shutdown_function(function() use ($stagedPath) {
            if (is_file($stagedPath)) @unlink($stagedPath);
        });
        $inline = !empty($_GET['inline']);
        $mime = 'application/octet-stream';
        if ($inline) {
            $ext = strtolower(pathinfo((string)$meta['name'], PATHINFO_EXTENSION));
            $mimeMap = [
                'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png',
                'gif' => 'image/gif', 'webp' => 'image/webp', 'bmp' => 'image/bmp',
                'pdf' => 'application/pdf',
                'mp4' => 'video/mp4', 'm4v' => 'video/mp4', 'webm' => 'video/webm', 'mov' => 'video/quicktime',
                'mp3' => 'audio/mpeg', 'wav' => 'audio/wav', 'ogg' => 'audio/ogg', 'm4a' => 'audio/mp4', 'flac' => 'audio/flac',
            ];
            if (isset($mimeMap[$ext])) {
                $mime = $mimeMap[$ext];
            } else {
                $inline = false;
            }
        }
        while (ob_get_level() > 0) { @ob_end_clean(); }
        $disp = $inline ? 'inline' : 'attachment';
        $fileSize = (int)$meta['size'];
        header('Content-Type: ' . $mime);
        header('Cache-Control: no-store, private');
        header('Content-Disposition: ' . $disp . '; filename="' . str_replace(['"', "\r", "\n"], '', (string)$meta['name']) . '"');
        header('Accept-Ranges: bytes');
        $rangeHdr = (string)($_SERVER['HTTP_RANGE'] ?? '');
        if ($fileSize > 0 && preg_match('/^bytes=(\d*)-(\d*)$/', trim($rangeHdr), $rm) && ($rm[1] !== '' || $rm[2] !== '')) {
            if ($rm[1] === '' && $rm[2] !== '') {
                $suffix = (int)$rm[2];
                $start = max(0, $fileSize - $suffix);
                $end = $fileSize - 1;
            } else {
                $start = (int)$rm[1];
                $end = ($rm[2] !== '') ? (int)$rm[2] : ($fileSize - 1);
            }
            if ($start >= $fileSize || $end < $start) {
                http_response_code(416);
                header("Content-Range: bytes */{$fileSize}");
                exit;
            }
            if ($end >= $fileSize) $end = $fileSize - 1;
            $len = $end - $start + 1;
            http_response_code(206);
            header("Content-Range: bytes {$start}-{$end}/{$fileSize}");
            header('Content-Length: ' . $len);
            $fp = @fopen($stagedPath, 'rb');
            if ($fp) {
                fseek($fp, $start);
                $rem = $len;
                while ($rem > 0 && !feof($fp)) {
                    $chunk = fread($fp, min(65536, $rem));
                    if ($chunk === false || $chunk === '') break;
                    echo $chunk;
                    @flush();
                    $rem -= strlen($chunk);
                }
                fclose($fp);
            }
            exit;
        }
        header('Content-Length: ' . $fileSize);
        readfile($stagedPath);
        exit;
    }
    http_response_code(404);
    exit('File not found or access denied.');
}

if (isset($_GET['download_wg'])) {
    @session_write_close();
    if ($force_2fa_setup) { http_response_code(403); exit('2FA setup required.'); }
    $reqUser = trim((string)$_GET['download_wg']);
    $targetUser = ($is_admin && $reqUser !== '' && $reqUser !== '1') ? $reqUser : $cur_user;
    [$rc, $out] = call_mgr(['--api-wg-user-config', $targetUser]);
    $wg = json_decode($out, true);
    if ($rc === 0 && !empty($wg['config_text'])) {
        while (ob_get_level() > 0) { @ob_end_clean(); }
        $fname = preg_replace('/[^a-zA-Z0-9._-]/', '_', $targetUser) . '-wg0.conf';
        header('Content-Type: text/plain; charset=utf-8');
        header('Cache-Control: no-store, private');
        header('Content-Disposition: attachment; filename="' . $fname . '"');
        header('Content-Length: ' . strlen($wg['config_text']));
        echo $wg['config_text'];
        exit;
    }
    http_response_code(404);
    exit('WireGuard config unavailable.');
}

if (isset($_GET['download_id'])) {
    @session_write_close();
    if ($force_2fa_setup) { http_response_code(403); exit('2FA setup required.'); }
    if (!$is_admin) { http_response_code(403); exit('Admin access required.'); }
    ignore_user_abort(true);
    $id = (int)$_GET['download_id'];
    if ($id <= 0) { http_response_code(400); exit('Invalid archive ID.'); }
    [$rc, $out] = call_mgr(['--api-backup-download', (string)$id]);
    $meta = json_decode($out, true);
    $stagedPath = ($rc === 0 && is_array($meta)) ? api_assert_staged_in_tmp((string)($meta['path'] ?? '')) : null;
    if ($stagedPath !== null) {
        register_shutdown_function(function() use ($stagedPath) {
            if (is_file($stagedPath)) @unlink($stagedPath);
        });
        while (ob_get_level() > 0) { @ob_end_clean(); }
        header('Content-Type: application/gzip');
        header('Cache-Control: no-store, private');
        header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n"], '', (string)$meta['name']) . '"');
        header('Content-Length: ' . (int)$meta['size']);
        readfile($stagedPath);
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

$flash = $_SESSION['flash'] ?? null;
unset($_SESSION['flash']);
$csrf_token = (string)$_SESSION['csrf'];
@session_write_close();

$init_share = $_GET['share'] ?? 'home';
$init_path = $_GET['path'] ?? '';
$fdata = [];
if (!$force_2fa_setup) {
    [$fRc, $fJson] = call_mgr(['--api-files-list', $cur_user, $init_share, $init_path]);
    $fdata = json_decode($fJson, true) ?: [];
    if ($fRc !== 0 && !$flash) $flash = ['err', $fJson];
}

// Lazy-load heavy --api-status asynchronously in admin-panel.js so desktop renders immediately
$data = [];
$firefox_allowed = true;
[$ffaRc, $ffaJson] = call_mgr(['--api-firefox-allowed', $cur_user], 10);
if ($ffaRc === 0) {
    $ffa = json_decode($ffaJson, true);
    if (is_array($ffa) && array_key_exists('allowed', $ffa)) {
        $firefox_allowed = (bool)$ffa['allowed'];
    }
}
$store_state = ['allowed_ids' => [], 'pinned_ids' => [], 'apps' => []];
if (!$force_2fa_setup) {
    [$stRc, $stJson] = call_mgr(['--api-store-user-get', $cur_user], 10);
    if ($stRc === 0) {
        $stDec = json_decode($stJson, true);
        if (is_array($stDec) && isset($stDec['allowed_ids'])) {
            $store_state = $stDec;
        }
    }
}
$pro_state = ['edition' => 'community', 'pro_active' => false, 'pro_version' => '', 'apps' => [], 'admin_tabs' => [], 'js' => [], 'css' => []];
if (!$force_2fa_setup) {
    [$prRc, $prJson] = call_mgr(['--api-pro-status'], 6);
    if ($prRc === 0) {
        $prDec = json_decode($prJson, true);
        if (is_array($prDec) && !empty($prDec['ok'])) {
            $pro_state = $prDec;
        }
    }
}
$ip_addr = (string)($_SERVER['SERVER_ADDR'] ?? '');
if ($ip_addr === '' || $ip_addr === '127.0.0.1' || $ip_addr === '::1') {
    $ip_addr = (string)($_SERVER['HTTP_HOST'] ?? $hostname);
}

$week_days = ['Mon'=>'Lun / Mon', 'Tue'=>'Mar / Tue', 'Wed'=>'Mer / Wed', 'Thu'=>'Jeu / Thu', 'Fri'=>'Ven / Fri', 'Sat'=>'Sam / Sat', 'Sun'=>'Dim / Sun'];
$cur_days = array_keys($week_days);
$disk_pct = 0;
$bdisk_pct = 0;
$quota_presets = [0 => '∞', 5 => '5 GB', 10 => '10 GB', 25 => '25 GB', 50 => '50 GB', 100 => '100 GB', 250 => '250 GB', 500 => '500 GB'];
?>
<!DOCTYPE html>
<html lang="fr" data-theme="dark">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>IsrBox — <?= htmlspecialchars($hostname) ?></title>
<link rel="icon" type="image/svg+xml" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 48 48'%3E%3Cdefs%3E%3ClinearGradient id='g' x1='0' y1='0' x2='1' y2='1'%3E%3Cstop offset='0' stop-color='%2338bdf8'/%3E%3Cstop offset='1' stop-color='%231d4ed8'/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect x='2' y='2' width='44' height='44' rx='12' fill='url(%23g)'/%3E%3Cpath d='M24 11L35.5 17.5V30.5L24 37L12.5 30.5V17.5Z' fill='none' stroke='%23fff' stroke-width='2.6' stroke-linejoin='round'/%3E%3Cpath d='M12.5 17.5L24 24L35.5 17.5M24 24V37' stroke='%23fff' stroke-width='2.6' stroke-linecap='round'/%3E%3C/svg%3E">
<link rel="manifest" href="/m/manifest.json">
<link rel="apple-touch-icon" href="/m/icons/icon-192.png">
<script>
(function() {
  var q = new URLSearchParams(window.location.search);
  if (q.get('desktop') === '1') { localStorage.setItem('isrbox_prefer_desktop', '1'); }
  var isPhone = /Android.+Mobile|iPhone|iPod|Windows Phone|Mobile/i.test(navigator.userAgent || '') && window.innerWidth <= 768;
  if (isPhone && localStorage.getItem('isrbox_prefer_desktop') !== '1' && !q.has('download_file') && !q.has('download_wg')) {
    window.location.replace('/m/');
    return;
  }
  const map = { 'win11-light': 'light', 'win11-dark': 'dark', light: 'light', mid: 'mid', dark: 'dark' };
  const raw = localStorage.getItem('win_explorer_theme') || 'dark';
  const norm = map[raw] || 'dark';
  if (raw !== norm) localStorage.setItem('win_explorer_theme', norm);
  document.documentElement.setAttribute('data-theme', norm);
})();
</script>
<link rel="stylesheet" href="/css/desktop.css?v=<?= htmlspecialchars($app_version) ?>">
<link rel="stylesheet" href="/css/photo-studio.css?v=<?= htmlspecialchars($app_version) ?>">
<link rel="stylesheet" href="/css/pdf-studio.css?v=<?= htmlspecialchars($app_version) ?>">
<link rel="stylesheet" href="/css/archive-app.css?v=<?= htmlspecialchars($app_version) ?>">
<link rel="stylesheet" href="/css/solitaire-app.css?v=<?= htmlspecialchars($app_version) ?>">
<link rel="stylesheet" href="/css/mines-app.css?v=<?= htmlspecialchars($app_version) ?>">
<link rel="stylesheet" href="/css/photos-app.css?v=<?= htmlspecialchars($app_version) ?>">
<?php if (!empty($pro_state['pro_active']) && !empty($pro_state['css'])): ?>
<?php foreach ($pro_state['css'] as $proCss): ?>
<link rel="stylesheet" href="/api/pro.php?asset=<?= urlencode((string)$proCss) ?>&amp;v=<?= htmlspecialchars((string)($pro_state['pro_version'] ?? $app_version)) ?>">
<?php endforeach; ?>
<?php endif; ?>
</head>
<body>

<?php if ($flash): ?>
  <div id="desktop-flash" class="desktop-toast <?= $flash[0] ?>"><?= htmlspecialchars($flash[1]) ?></div>
<?php endif; ?>
<div id="ajax-flash" class="desktop-toast err" style="display:none"></div>

<div id="desktop-area" class="desktop-area">
  <div class="desktop-drop-banner" data-i18n="desk_drop_hint">🔗 Relâcher sur le Bureau pour créer un raccourci</div>
  <div id="desk-grid-ghost" class="desk-grid-ghost"></div>

  <div class="desktop-icon" data-desk-id="app:explorer" onclick="openExplorerWindow('home', '', null)">
    <span class="d-ico" data-app-icon="explorer" data-icon-size="lg">📁</span>
    <span class="d-lbl" data-i18n="desk_explorer">Explorateur</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:notepad" onclick="openNotepadWindow()">
    <span class="d-ico" data-app-icon="notepad" data-icon-size="lg">📝</span>
    <span class="d-lbl" data-i18n="desk_notepad">Bloc-notes Pro</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:epub" onclick="openEpubEditor()">
    <span class="d-ico" data-app-icon="epub" data-icon-size="lg">📖</span>
    <span class="d-lbl" data-i18n="desk_epub">Éditeur EPUB</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:photos" onclick="openPhotosWindow()">
    <span class="d-ico" data-app-icon="photos" data-icon-size="lg">🖼️</span>
    <span class="d-lbl" data-i18n="desk_photos">Photos</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:photo" onclick="openPhotoEditorWindow()">
    <span class="d-ico" data-app-icon="photo" data-icon-size="lg">🎨</span>
    <span class="d-lbl" data-i18n="desk_photo">Éditeur Photo</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:pdf" onclick="openPdfEditorWindow()">
    <span class="d-ico" data-app-icon="pdf" data-icon-size="lg">📕</span>
    <span class="d-lbl" data-i18n="desk_pdf">Éditeur PDF</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:archive" onclick="openArchiveWindow()">
    <span class="d-ico" data-app-icon="archive" data-icon-size="lg">📦</span>
    <span class="d-lbl" data-i18n="desk_archive">Archiveur</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:office" onclick="openOfficeWindow()">
    <span class="d-ico" data-app-icon="office" data-icon-size="lg">📊</span>
    <span class="d-lbl" data-i18n="desk_office">IsrBox Office</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:mail" onclick="openMailWindow()">
    <span class="d-ico" data-app-icon="mail" data-icon-size="lg">📧</span>
    <span class="d-lbl" data-i18n="desk_mail">Messagerie</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:chat" onclick="openChatWindow()">
    <span class="d-ico" data-app-icon="chat" data-icon-size="lg">💬</span>
    <span class="d-lbl" data-i18n="desk_chat">IsrBox Chat</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:notes" onclick="openNotesWindow()">
    <span class="d-ico" data-app-icon="notes" data-icon-size="lg">🗒️</span>
    <span class="d-lbl" data-i18n="desk_notes">Notes</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:contacts" onclick="openContactsWindow()">
    <span class="d-ico" data-app-icon="contacts" data-icon-size="lg">📇</span>
    <span class="d-lbl" data-i18n="desk_contacts">Contacts</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:calendar" onclick="openCalendarWindow()">
    <span class="d-ico" data-app-icon="calendar" data-icon-size="lg">📅</span>
    <span class="d-lbl" data-i18n="desk_calendar">Calendrier</span>
  </div>

  <?php if ($firefox_allowed): ?>
  <div class="desktop-icon" data-desk-id="app:firefox" onclick="openFirefoxWindow()">
    <span class="d-ico" data-app-icon="firefox" data-icon-size="lg">🦊</span>
    <span class="d-lbl" data-i18n="desk_firefox">Firefox</span>
  </div>
  <?php endif; ?>

  <div class="desktop-icon" data-desk-id="app:calculator" onclick="openCalculatorWindow()">
    <span class="d-ico" data-app-icon="calculator" data-icon-size="lg">🧮</span>
    <span class="d-lbl" data-i18n="desk_calc">Calculatrice</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:solitaire" onclick="openSolitaireWindow()">
    <span class="d-ico" data-app-icon="solitaire" data-icon-size="lg">🃏</span>
    <span class="d-lbl" data-i18n="desk_solitaire">Solitaire</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:mines" onclick="openMinesWindow()">
    <span class="d-ico" data-app-icon="mines" data-icon-size="lg">💣</span>
    <span class="d-lbl" data-i18n="desk_mines">Démineur</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:ai" onclick="openAiWindow()">
    <span class="d-ico" data-app-icon="ai" data-icon-size="lg">✨</span>
    <span class="d-lbl" data-i18n="desk_ai">IsrBox AI</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:store" onclick="openAppStoreWindow()">
    <span class="d-ico" data-app-icon="store" data-icon-size="lg">🏪</span>
    <span class="d-lbl" data-i18n="desk_store">App Store</span>
  </div>

  <div class="desktop-icon" data-desk-id="app:settings" onclick="openSettingsWindow()">
    <span class="d-ico" data-app-icon="settings" data-icon-size="lg">⚙️</span>
    <span class="d-lbl" data-i18n="desk_settings">Paramètres</span>
  </div>

  <?php if ($is_admin): ?>
  <div class="desktop-icon" data-desk-id="app:admin" onclick="openAdminWindow('overview')">
    <span class="d-ico" data-app-icon="admin" data-icon-size="lg">🛡️</span>
    <span class="d-lbl" data-i18n="desk_admin">Administration</span>
  </div>
  <?php endif; ?>

  <div id="desktop-shortcuts-container" style="display:contents"></div>
</div>

<input id="picker-files" type="file" multiple style="display:none" onchange="handlePickerFiles(this.files)">
<input id="picker-folder" type="file" webkitdirectory directory multiple style="display:none" onchange="handlePickerFiles(this.files)">
<input id="picker-wallpaper" type="file" accept="image/*" style="display:none" onchange="handleWallpaperFile(this.files)">
<div id="lasso-box" class="lasso-box"></div>

<?php $user_initial = strtoupper(substr((string)$cur_user, 0, 1)); ?>
<div id="start-menu" class="start-menu">
  <div class="start-menu-header">
    <div class="start-user-meta">
      <div class="start-user-av"><?= htmlspecialchars($user_initial) ?></div>
      <div class="start-user-txt">
        <strong><?= htmlspecialchars($cur_user) ?></strong>
        <small><?= htmlspecialchars($hostname) ?> · <?= htmlspecialchars($ip_addr) ?></small>
      </div>
    </div>
    <span class="start-ver-pill">IsrBox v<?= htmlspecialchars($app_version) ?></span>
  </div>

  <div class="start-search-wrap">
    <svg class="start-search-ico" viewBox="0 0 20 20" fill="none" aria-hidden="true"><circle cx="9" cy="9" r="5.75" stroke="currentColor" stroke-width="1.8"/><path d="M13.5 13.5L17 17" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
    <input type="search" id="start-app-search" class="start-search-input" data-i18n-ph="sm_search_ph" placeholder="Rechercher une application…" oninput="filterStartMenuApps(this.value)" autocomplete="off">
  </div>

  <div id="start-apps-grid" class="start-apps-grid">
    <button type="button" class="start-app-tile" data-app-id="explorer" data-kw="explorer fichiers dossiers files folders" onclick="toggleStartMenu(false); openExplorerWindow('home', '', null)">
      <span class="st-ico" data-app-icon="explorer" data-icon-size="md">📁</span>
      <span class="st-lbl" data-i18n="desk_explorer">Explorateur</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="public" data-kw="public partage share dossier commun" onclick="toggleStartMenu(false); openExplorerWindow('public', '', 'Public')">
      <span class="st-ico" data-app-icon="public" data-icon-size="md">🌐</span>
      <span class="st-lbl" data-i18n="sm_public">Partage Public</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="store" data-kw="store magasin boutique apps applications installer catalogue" onclick="toggleStartMenu(false); openAppStoreWindow()">
      <span class="st-ico" data-app-icon="store" data-icon-size="md">🏪</span>
      <span class="st-lbl" data-i18n="desk_store">App Store</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="notepad" data-kw="notepad bloc notes texte editeur code" onclick="toggleStartMenu(false); openNotepadWindow()">
      <span class="st-ico" data-app-icon="notepad" data-icon-size="md">📝</span>
      <span class="st-lbl" data-i18n="desk_notepad">Bloc-notes Pro</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="epub" data-kw="epub livre ebook book studio" onclick="toggleStartMenu(false); openEpubEditor()">
      <span class="st-ico" data-app-icon="epub" data-icon-size="md">📖</span>
      <span class="st-lbl" data-i18n="desk_epub">Éditeur EPUB</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="photos" data-kw="photos galerie albums images diaporama trier visionner gallery" onclick="toggleStartMenu(false); openPhotosWindow()">
      <span class="st-ico" data-app-icon="photos" data-icon-size="md">🖼️</span>
      <span class="st-lbl" data-i18n="desk_photos">Photos</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="photo" data-kw="photo image retouche studio dessin" onclick="toggleStartMenu(false); openPhotoEditorWindow()">
      <span class="st-ico" data-app-icon="photo" data-icon-size="md">🎨</span>
      <span class="st-lbl" data-i18n="desk_photo">Éditeur Photo</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="pdf" data-kw="pdf document signer fusionner" onclick="toggleStartMenu(false); openPdfEditorWindow()">
      <span class="st-ico" data-app-icon="pdf" data-icon-size="md">📕</span>
      <span class="st-lbl" data-i18n="desk_pdf">Éditeur PDF</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="archive" data-kw="archive zip 7z rar tar gz xz zst compresser decompresser extraire" onclick="toggleStartMenu(false); openArchiveWindow()">
      <span class="st-ico" data-app-icon="archive" data-icon-size="md">📦</span>
      <span class="st-lbl" data-i18n="desk_archive">Archiveur</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="office" data-kw="office word excel powerpoint collabora suite" onclick="toggleStartMenu(false); openOfficeWindow()">
      <span class="st-ico" data-app-icon="office" data-icon-size="md">📊</span>
      <span class="st-lbl" data-i18n="desk_office">IsrBox Office</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="mail" data-kw="mail messagerie email courrier imap smtp" onclick="toggleStartMenu(false); openMailWindow()">
      <span class="st-ico" data-app-icon="mail" data-icon-size="md">📧</span>
      <span class="st-lbl" data-i18n="desk_mail">Messagerie</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="chat" data-kw="chat messagerie instantanee discussion salon federation serveur" onclick="toggleStartMenu(false); openChatWindow()">
      <span class="st-ico" data-app-icon="chat" data-icon-size="md">💬</span>
      <span class="st-lbl" data-i18n="desk_chat">IsrBox Chat</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="notes" data-kw="notes post-it postit pense-bete checklist carnets markdown partage rappel" onclick="toggleStartMenu(false); openNotesWindow()">
      <span class="st-ico" data-app-icon="notes" data-icon-size="md">🗒️</span>
      <span class="st-lbl" data-i18n="desk_notes">Notes</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="contacts" data-kw="contacts carnet adresse annuaire telephone carddav vcard" onclick="toggleStartMenu(false); openContactsWindow()">
      <span class="st-ico" data-app-icon="contacts" data-icon-size="md">📇</span>
      <span class="st-lbl" data-i18n="desk_contacts">Contacts</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="calendar" data-kw="calendrier calendar agenda rdv evenement taches caldav ics" onclick="toggleStartMenu(false); openCalendarWindow()">
      <span class="st-ico" data-app-icon="calendar" data-icon-size="md">📅</span>
      <span class="st-lbl" data-i18n="desk_calendar">Calendrier</span>
    </button>
    <?php if ($firefox_allowed): ?>
    <button type="button" class="start-app-tile" data-app-id="firefox" data-kw="firefox navigateur web browser internet" onclick="toggleStartMenu(false); openFirefoxWindow()">
      <span class="st-ico" data-app-icon="firefox" data-icon-size="md">🦊</span>
      <span class="st-lbl" data-i18n="desk_firefox">Firefox</span>
    </button>
    <?php endif; ?>
    <button type="button" class="start-app-tile" data-app-id="calculator" data-kw="calculatrice calculator maths scientifique convertisseur" onclick="toggleStartMenu(false); openCalculatorWindow()">
      <span class="st-ico" data-app-icon="calculator" data-icon-size="md">🧮</span>
      <span class="st-lbl" data-i18n="desk_calc">Calculatrice</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="solitaire" data-kw="solitaire jeu cartes klondike game cards solitario" onclick="toggleStartMenu(false); openSolitaireWindow()">
      <span class="st-ico" data-app-icon="solitaire" data-icon-size="md">🃏</span>
      <span class="st-lbl" data-i18n="desk_solitaire">Solitaire</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="mines" data-kw="mines demineur minesweeper buscaminas jeu game bombe" onclick="toggleStartMenu(false); openMinesWindow()">
      <span class="st-ico" data-app-icon="mines" data-icon-size="md">💣</span>
      <span class="st-lbl" data-i18n="desk_mines">Démineur</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="ai" data-kw="ai ia intelligence artificielle assistant chat ollama local llm resumer" onclick="toggleStartMenu(false); openAiWindow()">
      <span class="st-ico" data-app-icon="ai" data-icon-size="md">✨</span>
      <span class="st-lbl" data-i18n="desk_ai">IsrBox AI</span>
    </button>
    <button type="button" class="start-app-tile" data-app-id="settings" data-kw="parametres settings langue theme quotas 2fa" onclick="toggleStartMenu(false); openSettingsWindow()">
      <span class="st-ico" data-app-icon="settings" data-icon-size="md">⚙️</span>
      <span class="st-lbl" data-i18n="desk_settings">Paramètres</span>
    </button>
    <?php if ($is_admin): ?>
    <button type="button" class="start-app-tile is-admin-tile" data-app-id="admin" data-kw="admin administration serveur securite firewall vpn users" onclick="toggleStartMenu(false); openAdminWindow('overview')">
      <span class="st-ico" data-app-icon="admin" data-icon-size="md">🛡️</span>
      <span class="st-lbl" data-i18n="desk_admin">Administration</span>
    </button>
    <?php endif; ?>
  </div>

  <div class="start-menu-footer">
    <a class="start-foot-link" href="/m/" onclick="localStorage.removeItem('isrbox_prefer_desktop')">
      <svg viewBox="0 0 20 20" fill="none" width="15" height="15" aria-hidden="true"><rect x="5" y="2.2" width="10" height="15.6" rx="2.2" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="14.8" r="0.9" fill="currentColor"/></svg>
      <span>IsrBox Mobile</span>
    </a>
    <a class="btn-win danger start-logout-btn" href="?logout=1">
      <svg viewBox="0 0 20 20" fill="none" width="14" height="14" aria-hidden="true"><path d="M12.5 5.5V4.2A1.7 1.7 0 0 0 10.8 2.5H5.2A1.7 1.7 0 0 0 3.5 4.2V15.8A1.7 1.7 0 0 0 5.2 17.5H10.8A1.7 1.7 0 0 0 12.5 15.8V14.5M8.5 10H17M14.2 7.2L17 10L14.2 12.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
      <span data-i18n="logout">Déconnexion</span>
    </a>
  </div>
</div>

<div id="appearance-popover" class="appearance-popover">
  <div class="ap-head">
    <strong>🎨 <span data-i18n="ap_title">Apparence &amp; Thème</span></strong>
    <button type="button" class="preset-btn" onclick="toggleAppearancePopover(false); openSettingsWindow()" data-i18n="ap_all_settings">⚙️ Tous les paramètres</button>
  </div>
  <div class="ap-section-lbl" data-i18n="set_theme_title">Thème d'affichage</div>
  <div class="ap-theme-grid">
    <button type="button" class="theme-card-btn" data-set-theme="light" onclick="setExplorerTheme('light')">
      <div class="theme-swatch light-sw"></div>
      <span data-i18n="theme_light">☀️ Clair</span>
    </button>
    <button type="button" class="theme-card-btn" data-set-theme="mid" onclick="setExplorerTheme('mid')">
      <div class="theme-swatch mid-sw"></div>
      <span data-i18n="theme_mid">🌗 Gris</span>
    </button>
    <button type="button" class="theme-card-btn" data-set-theme="dark" onclick="setExplorerTheme('dark')">
      <div class="theme-swatch dark-sw"></div>
      <span data-i18n="theme_dark">🌙 Sombre</span>
    </button>
  </div>

  <div class="ap-section-lbl" data-i18n="set_wp_title">Fond d'écran du Bureau</div>
  <div class="ap-wp-grid">
    <button type="button" class="wp-card" data-set-wp="default" onclick="setDesktopWallpaper('default')">
      <div class="wp-thumb" style="background:var(--desktop-bg)">🎨</div>
      <span data-i18n="wp_default">🎨 Thème</span>
    </button>
    <button type="button" class="wp-card" data-set-wp="prism" onclick="setDesktopWallpaper('prism')">
      <div class="wp-thumb" style="background-image:url('/img/wallpapers/prism-thumb.webp')"></div>
      <span data-i18n="wp_prism">🌈 Prisme</span>
    </button>
    <button type="button" class="wp-card" data-set-wp="aurora" onclick="setDesktopWallpaper('aurora')">
      <div class="wp-thumb" style="background-image:url('/img/wallpapers/aurora-thumb.webp')"></div>
      <span data-i18n="wp_aurora">🌌 Aurore</span>
    </button>
    <button type="button" class="wp-card" data-set-wp="spectrum" onclick="setDesktopWallpaper('spectrum')">
      <div class="wp-thumb" style="background-image:url('/img/wallpapers/spectrum-thumb.webp')"></div>
      <span data-i18n="wp_spectrum">🎨 Fluide</span>
    </button>
    <button type="button" class="wp-card wp-custom-card" data-set-wp="custom" style="display:none" onclick="syncAppearanceUI()">
      <div class="wp-thumb">🖼️</div>
      <span data-i18n="wp_custom">🖼️ Perso</span>
    </button>
  </div>
  <div class="wp-toolbar">
    <button type="button" class="preset-btn" onclick="triggerUploadWallpaper()" data-i18n="wp_upload_pc">💻 Image du PC</button>
    <button type="button" class="preset-btn" onclick="pickSambaWallpaper()" data-i18n="wp_pick_samba">📁 Depuis IsrBox</button>
  </div>
</div>

<div id="notif-center-panel" class="notif-center-panel" aria-live="polite"></div>
<div id="isr-notif-toasts" class="isr-notif-toasts" aria-live="polite"></div>

<div class="taskbar">
  <button type="button" class="start-btn" onclick="toggleStartMenu()">
    <span class="start-btn-ico" data-app-icon="isrbox" data-icon-size="xs">⊞</span>
    <span data-i18n="start">Démarrer</span>
  </button>
  <div id="taskbar-pins" class="taskbar-pins"></div>
  <div id="taskbar-pins-sep" class="taskbar-pins-sep" style="display:none"></div>
  <div id="taskbar-apps" class="taskbar-apps"></div>
  <div class="taskbar-tray">
    <?php if ($is_admin): ?>
      <span id="tray-pill-smb" class="tray-pill">SMB : …</span>
      <span id="tray-pill-vpn" class="tray-pill" style="cursor:pointer" onclick="openAdminWindow('vpn')">VPN : …</span>
    <?php endif; ?>
    <a href="/m/" onclick="localStorage.removeItem('isrbox_prefer_desktop')" class="tray-icon-btn" title="IsrBox Mobile (PWA)" aria-label="IsrBox Mobile">
      <svg viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true"><rect x="5" y="2.2" width="10" height="15.6" rx="2.2" stroke="currentColor" stroke-width="1.65"/><circle cx="10" cy="14.8" r="0.9" fill="currentColor"/></svg>
    </a>
    <button type="button" id="tray-theme-btn" class="tray-theme-btn tray-icon-btn" onclick="toggleAppearancePopover()" title="Thème &amp; Fond d'écran / Theme &amp; Wallpaper" aria-label="Apparence">
      <svg viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true"><path d="M10 2.5A7.5 7.5 0 1 0 17.5 10C17.5 8.5 16.5 7.5 15.1 7.5H13.4A1.9 1.9 0 0 1 11.5 5.6V4.2A1.7 1.7 0 0 0 10 2.5Z" stroke="currentColor" stroke-width="1.6"/><circle cx="6.8" cy="8.5" r="1.1" fill="currentColor"/><circle cx="9.2" cy="6.2" r="1.1" fill="currentColor"/><circle cx="6.5" cy="12" r="1.1" fill="currentColor"/></svg>
    </button>
    <button type="button" id="tray-lang-toggle" class="tray-lang-btn" onclick="toggleLanguage()" title="Switch language / Changer de langue">FR</button>
    <button type="button" class="tray-pill tray-user-pill" onclick="openSettingsWindow()" title="<?= htmlspecialchars($cur_user) ?>">
      <span class="tray-user-av"><?= htmlspecialchars($user_initial) ?></span>
      <span class="tray-user-name"><?= htmlspecialchars($cur_user) ?></span>
    </button>
    <a class="tray-logout-btn" href="?logout=1" title="Déconnexion / Sign out" aria-label="Déconnexion">
      <svg viewBox="0 0 20 20" fill="none" width="15" height="15" aria-hidden="true"><path d="M12.5 5.5V4.2A1.7 1.7 0 0 0 10.8 2.5H5.2A1.7 1.7 0 0 0 3.5 4.2V15.8A1.7 1.7 0 0 0 5.2 17.5H10.8A1.7 1.7 0 0 0 12.5 15.8V14.5M8.5 10H17M14.2 7.2L17 10L14.2 12.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </a>
    <button type="button" id="tray-notif-btn" class="tray-icon-btn tray-notif-btn" onclick="toggleNotificationCenter()" title="Centre de notifications / Notifications" aria-label="Notifications">
      <svg viewBox="0 0 20 20" fill="none" width="16" height="16" aria-hidden="true"><path d="M10 2.6a4.8 4.8 0 0 0-4.8 4.8v2.7c0 .9-.35 1.75-.98 2.38l-.52.52h12.6l-.52-.52a3.37 3.37 0 0 1-.98-2.38V7.4A4.8 4.8 0 0 0 10 2.6Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M8.1 15.3a2 2 0 0 0 3.8 0" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
      <span id="tray-notif-badge" class="tray-notif-badge" style="display:none">0</span>
    </button>
    <div id="taskbar-clock" class="taskbar-clock" onclick="openSettingsWindow('datetime')" title="Date &amp; Heure / Date &amp; Time"></div>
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

      <div class="side-quota" onclick="openSettingsWindow('quotas')">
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
  <div class="adm-shell set-shell">
    <aside class="adm-sidebar">
      <div class="adm-side-head">
        <div class="adm-side-brand">
          <div class="adm-side-brand-ico set-user-avatar"><?= htmlspecialchars(strtoupper(substr($cur_user, 0, 1))) ?></div>
          <div class="adm-side-brand-txt">
            <strong><?= htmlspecialchars($cur_user) ?></strong>
            <small><?= htmlspecialchars($hostname) ?> · <?= $is_admin ? 'Admin' : 'User' ?></small>
          </div>
        </div>
        <input type="search" class="adm-nav-search set-nav-search" data-i18n-ph="adm_search_ph" placeholder="Rechercher un réglage...">
      </div>

      <nav class="adm-nav-list">
        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="set_cat_personal">Personnalisation</div>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="appearance" data-kw="appearance apparence langue language theme clair gris sombre dark light accent couleur police font compact">
            <span class="adm-nav-ico">🎨</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_appearance">Apparence &amp; Langue</span>
          </button>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="datetime" data-kw="date heure time horloge clock format 24h 12h region fuseau timezone calendrier semaine week">
            <span class="adm-nav-ico">🕒</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_datetime">Date, Heure &amp; Région</span>
          </button>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="desktop" data-kw="bureau desktop comportement behavior icones icons taille explorateur session fenetres notifications sons export import">
            <span class="adm-nav-ico">🖥️</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_desktop">Bureau &amp; Comportement</span>
          </button>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="wallpaper" data-kw="wallpaper fond ecran bureau image photo prisme aurore fluide background">
            <span class="adm-nav-ico">🖼️</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_wallpaper">Fond d'écran</span>
          </button>
        </div>

        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="set_cat_security">Compte &amp; Sécurité</div>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="account" data-kw="password mot de passe compte account 2fa totp authenticator securite security">
            <span class="adm-nav-ico">🔐</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_account">Mot de passe &amp; 2FA</span>
          </button>
        </div>

        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="set_cat_access">Accès distant &amp; Stockage</div>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="webdav" data-kw="webdav lecteur reseau network drive windows raidrive app password https davs">
            <span class="adm-nav-ico">🌐</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_webdav">WebDAV &amp; Lecteur</span>
          </button>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="vpn" data-kw="vpn wireguard tunnel distant remote qr conf">
            <span class="adm-nav-ico">🔒</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_vpn">Mon VPN</span>
          </button>
          <button type="button" class="admin-tab-btn set-tab-btn" data-stab="quotas" data-kw="quotas stockage disque espace storage shares partages">
            <span class="adm-nav-ico">📊</span>
            <span class="adm-nav-lbl" data-i18n="set_tab_quotas">Quotas &amp; Espaces</span>
          </button>
        </div>
      </nav>

      <div class="adm-sidebar-foot">
        <a class="btn-win danger" href="?logout=1" style="width:100%;justify-content:center;padding:6px 10px;font-size:.78rem" data-i18n="logout">Déconnexion</a>
      </div>
    </aside>

    <section class="adm-main">
      <header class="adm-topbar">
        <div class="adm-topbar-left">
          <div class="adm-breadcrumb">
            <span data-i18n="desk_settings">Paramètres</span>
            <span>›</span>
            <span class="set-bc-cat"></span>
            <span>›</span>
            <span class="set-bc-tab"></span>
          </div>
          <h2 class="adm-page-title set-page-title"></h2>
          <div class="adm-page-sub set-page-sub"></div>
        </div>
      </header>

      <div class="admin-pad">
        <!-- Pane: Appearance & Language -->
        <div class="set-pane" data-spane="appearance">
          <div class="sec-card" style="margin-bottom:14px">
            <div class="sec-card-head">
              <h3>🌐 <span data-i18n="set_lang_title">Langue de l'interface</span></h3>
            </div>
            <div class="theme-cards" style="grid-template-columns:repeat(3, 1fr)">
              <button type="button" class="theme-card-btn" data-set-lang="fr" onclick="setUILanguage('fr')">
                <span>🇫🇷 Français</span>
              </button>
              <button type="button" class="theme-card-btn" data-set-lang="en" onclick="setUILanguage('en')">
                <span>🇬🇧 English</span>
              </button>
              <button type="button" class="theme-card-btn" data-set-lang="es" onclick="setUILanguage('es')">
                <span>🇪🇸 Español</span>
              </button>
            </div>
          </div>

          <div class="sec-card" style="margin-bottom:14px">
            <div class="sec-card-head">
              <h3>🎨 <span data-i18n="set_theme_title">Thème d'affichage</span></h3>
            </div>
            <div class="theme-cards-3">
              <button type="button" class="theme-card-btn" data-set-theme="light" onclick="setExplorerTheme('light')">
                <div class="theme-swatch light-sw"></div>
                <span data-i18n="theme_light">☀️ Clair</span>
              </button>
              <button type="button" class="theme-card-btn" data-set-theme="mid" onclick="setExplorerTheme('mid')">
                <div class="theme-swatch mid-sw"></div>
                <span data-i18n="theme_mid">🌗 Gris</span>
              </button>
              <button type="button" class="theme-card-btn" data-set-theme="dark" onclick="setExplorerTheme('dark')">
                <div class="theme-swatch dark-sw"></div>
                <span data-i18n="theme_dark">🌙 Sombre</span>
              </button>
            </div>
          </div>

          <div class="settings-display-extra"></div>

          <div class="sec-card">
            <div class="sec-card-head">
              <h3>🪟 <span data-i18n="set_win_title">Fenêtres</span></h3>
            </div>
            <div class="preset-grid">
              <button type="button" class="preset-btn" onclick="tileOpenWindows()" data-i18n="btn_tile">Mosaïque automatique</button>
              <button type="button" class="preset-btn" onclick="openExplorerWindow('home', '', null)" data-i18n="btn_new_exp">+ Nouvelle fenêtre Explorateur</button>
            </div>
          </div>
        </div>

        <!-- Pane: Date, Time & Region -->
        <div class="set-pane" data-spane="datetime">
          <div class="settings-datetime-box"></div>
        </div>

        <!-- Pane: Desktop & Behavior -->
        <div class="set-pane" data-spane="desktop">
          <div class="settings-desktop-box"></div>
        </div>

        <!-- Pane: Wallpaper -->
        <div class="set-pane" data-spane="wallpaper">
          <div class="sec-card">
            <div class="sec-card-head">
              <h3>🖼️ <span data-i18n="set_wp_title">Fond d'écran du Bureau</span></h3>
            </div>
            <div class="wallpaper-grid">
              <button type="button" class="wp-card" data-set-wp="default" onclick="setDesktopWallpaper('default')">
                <div class="wp-thumb" style="background:var(--desktop-bg)">🎨</div>
                <span data-i18n="wp_default">🎨 Thème</span>
              </button>
              <button type="button" class="wp-card" data-set-wp="prism" onclick="setDesktopWallpaper('prism')">
                <div class="wp-thumb" style="background-image:url('/img/wallpapers/prism-thumb.webp')"></div>
                <span data-i18n="wp_prism">🌈 Prisme</span>
              </button>
              <button type="button" class="wp-card" data-set-wp="aurora" onclick="setDesktopWallpaper('aurora')">
                <div class="wp-thumb" style="background-image:url('/img/wallpapers/aurora-thumb.webp')"></div>
                <span data-i18n="wp_aurora">🌌 Aurore</span>
              </button>
              <button type="button" class="wp-card" data-set-wp="spectrum" onclick="setDesktopWallpaper('spectrum')">
                <div class="wp-thumb" style="background-image:url('/img/wallpapers/spectrum-thumb.webp')"></div>
                <span data-i18n="wp_spectrum">🎨 Fluide</span>
              </button>
              <button type="button" class="wp-card wp-custom-card" data-set-wp="custom" style="display:none" onclick="syncAppearanceUI()">
                <div class="wp-thumb">🖼️</div>
                <span data-i18n="wp_custom">🖼️ Perso</span>
              </button>
            </div>
            <div class="wp-toolbar">
              <button type="button" class="btn-win sec" onclick="triggerUploadWallpaper()" data-i18n="wp_upload_pc">💻 Image du PC</button>
              <button type="button" class="btn-win sec" onclick="pickSambaWallpaper()" data-i18n="wp_pick_samba">📁 Depuis IsrBox</button>
              <select class="wp-fit-sel" onchange="setWallpaperFit(this.value)">
                <option value="cover" data-i18n="wp_fit_cover">Remplir (Couvrir)</option>
                <option value="contain" data-i18n="wp_fit_contain">Ajuster (Complet)</option>
                <option value="100% 100%" data-i18n="wp_fit_stretch">Étirer</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Pane: Account Password & 2FA -->
        <div class="set-pane" data-spane="account">
          <div class="sec-card" style="margin-bottom:14px">
            <div class="sec-card-head">
              <h3>🔐 <span data-i18n="set_2fa_title">Double authentification (2FA / Authenticator)</span></h3>
            </div>
            <div class="settings-2fa-box"><small style="color:var(--win-muted)">...</small></div>
          </div>

          <div class="sec-card">
            <div class="sec-card-head">
              <h3>🔑 <span data-i18n="set_pass_title">Changer mon mot de passe Samba</span></h3>
            </div>
            <form onsubmit="submitOwnPasswordChange(event, this)" class="act-stack" style="max-width:440px">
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

        <!-- Pane: WebDAV & Network Drive -->
        <div class="set-pane" data-spane="webdav">
          <div class="sec-card">
            <div class="sec-card-head">
              <h3>🌐 <span data-i18n="set_webdav_title">Accès WebDAV (Lecteur réseau HTTPS &amp; Mots de passe d'application)</span></h3>
            </div>
            <div class="settings-webdav-box"><small style="color:var(--win-muted)">...</small></div>
          </div>
        </div>

        <!-- Pane: Personal VPN -->
        <div class="set-pane" data-spane="vpn">
          <div class="sec-card">
            <div class="sec-card-head">
              <h3>🔒 <span data-i18n="set_wg_title">Mon VPN WireGuard (Accès distant sécurisé)</span></h3>
            </div>
            <div class="settings-wg-box"><small style="color:var(--win-muted)">...</small></div>
          </div>
        </div>

        <!-- Pane: Quotas & Storage -->
        <div class="set-pane" data-spane="quotas">
          <div class="sec-card">
            <div class="sec-card-head">
              <h3>📊 <span data-i18n="set_quota_title">Détail de mes quotas &amp; espaces réseau</span></h3>
            </div>
            <div class="settings-quota-details"></div>
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<?php if ($is_admin): ?>
<template id="tpl-admin-hub">
  <div class="adm-shell">
    <aside class="adm-sidebar">
      <div class="adm-side-head">
        <div class="adm-side-brand">
          <div class="adm-side-brand-ico isr-brand-ico" data-app-icon="admin" data-icon-size="md"></div>
          <div class="adm-side-brand-txt">
            <strong data-i18n="desk_admin">Administration</strong>
            <small><?= htmlspecialchars($hostname) ?> · <?= htmlspecialchars($ip_addr) ?></small>
          </div>
        </div>
        <input type="search" class="adm-nav-search" data-i18n-ph="adm_search_ph" placeholder="Rechercher un réglage...">
      </div>

      <nav class="adm-nav-list">
        <div class="adm-nav-group">
          <button type="button" class="admin-tab-btn" data-atab="overview" data-kw="accueil overview dashboard sante resume services status">
            <span class="adm-nav-ico">🏠</span>
            <span class="adm-nav-lbl" data-i18n="tab_overview">Vue d'ensemble</span>
          </button>
        </div>

        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="adm_cat_accounts">Comptes &amp; Accès</div>
          <button type="button" class="admin-tab-btn" data-atab="users" data-kw="users utilisateurs comptes quota password mot de passe admins">
            <span class="adm-nav-ico">👤</span>
            <span class="adm-nav-lbl" data-i18n="tab_users">Utilisateurs</span>
            <span class="adm-nav-meta adm-badge-users">—</span>
          </button>
          <button type="button" class="admin-tab-btn" data-atab="groups" data-kw="groups groupes partages shares samba membres">
            <span class="adm-nav-ico">👥</span>
            <span class="adm-nav-lbl" data-i18n="tab_groups">Groupes</span>
            <span class="adm-nav-meta adm-badge-groups">—</span>
          </button>
        </div>

        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="adm_cat_storage">Stockage &amp; Sauvegardes</div>
          <button type="button" class="admin-tab-btn" data-atab="disk" data-kw="disk disques stockage data partitions mount espace">
            <span class="adm-nav-ico">💿</span>
            <span class="adm-nav-lbl" data-i18n="tab_disk">Disques</span>
            <span class="adm-nav-meta adm-badge-disk">—</span>
          </button>
          <button type="button" class="admin-tab-btn" data-atab="backups" data-kw="backups sauvegardes snapshots restauration schedule planification retention">
            <span class="adm-nav-ico">💾</span>
            <span class="adm-nav-lbl" data-i18n="tab_backups">Sauvegardes</span>
            <span class="adm-nav-meta adm-badge-backups">—</span>
          </button>
        </div>

        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="adm_cat_network">Réseau &amp; Sécurité</div>

          <div class="adm-nav-tree" data-tree="security">
            <button type="button" class="admin-tab-btn adm-nav-parent" data-atab="security" data-kw="security securite firewall pare-feu iptables ports regles rules reseau interfaces 2fa totp fail2ban tls https hsts ssl letsencrypt">
              <span class="adm-nav-ico">🛡️</span>
              <span class="adm-nav-lbl" data-i18n="tab_security">Sécurité &amp; Firewall</span>
              <span class="adm-nav-dot adm-dot-security"></span>
              <span class="adm-nav-chev">▸</span>
            </button>
            <div class="adm-nav-sublist">
              <button type="button" class="adm-subnav-btn" data-atab="security" data-asub="network" data-kw="mode reseau lan internet wan port https domaine exposition">
                <span class="adm-subnav-ico">🌍</span>
                <span class="adm-nav-lbl" data-i18n="sub_sec_network">Mode réseau</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="security" data-asub="policy" data-kw="politique 2fa totp auth fail2ban brute force hsts apache durcir">
                <span class="adm-subnav-ico">🔐</span>
                <span class="adm-nav-lbl" data-i18n="sub_sec_policy">Politique &amp; 2FA</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="security" data-asub="ssl" data-kw="ssl tls certificat letsencrypt https domaine renouveler">
                <span class="adm-subnav-ico">🔒</span>
                <span class="adm-nav-lbl" data-i18n="sub_sec_ssl">Certificats SSL</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="security" data-asub="firewall" data-kw="firewall pare-feu iptables ports regles rules strict standard cartes reseau nic">
                <span class="adm-subnav-ico">🔥</span>
                <span class="adm-nav-lbl" data-i18n="sub_sec_firewall">Pare-feu (Firewall)</span>
              </button>
            </div>
          </div>

          <div class="adm-nav-tree" data-tree="vpn">
            <button type="button" class="admin-tab-btn adm-nav-parent" data-atab="vpn" data-kw="vpn wireguard wg0 quickconnect webdav lecteur drive https tunnel peers qr distant remote">
              <span class="adm-nav-ico">🔒</span>
              <span class="adm-nav-lbl" data-i18n="tab_vpn">VPN &amp; WebDAV</span>
              <span class="adm-nav-dot adm-dot-vpn"></span>
              <span class="adm-nav-chev">▸</span>
            </button>
            <div class="adm-nav-sublist">
              <button type="button" class="adm-subnav-btn" data-atab="vpn" data-asub="quickconnect" data-kw="quickconnect hub tunnel distant mobile qr code">
                <span class="adm-subnav-ico">⚡</span>
                <span class="adm-nav-lbl" data-i18n="sub_vpn_qc">QuickConnect</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="vpn" data-asub="wg" data-kw="wireguard wg0 vpn peers clients qr conf">
                <span class="adm-subnav-ico">🔒</span>
                <span class="adm-nav-lbl" data-i18n="sub_vpn_wg">WireGuard VPN</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="vpn" data-asub="webdav" data-kw="webdav lecteur reseau https windows drive macos linux">
                <span class="adm-subnav-ico">🌐</span>
                <span class="adm-nav-lbl" data-i18n="sub_vpn_webdav">Serveur WebDAV</span>
              </button>
            </div>
          </div>
        </div>

        <div class="adm-nav-group">
          <div class="adm-nav-cat" data-i18n="adm_cat_apps">Applications &amp; Système</div>
          <button type="button" class="admin-tab-btn" data-atab="store" data-kw="store magasin boutique apps applications permissions groupes utilisateurs catalogue installer">
            <span class="adm-nav-ico">🏪</span>
            <span class="adm-nav-lbl" data-i18n="tab_store">App Store</span>
            <span class="adm-nav-badge" data-abdg="store"></span>
          </button>
          <div class="adm-nav-tree" data-tree="ai">
            <button type="button" class="admin-tab-btn adm-nav-parent" data-atab="ai" data-kw="ai ia intelligence artificielle ollama local llm modeles cpu chat taches automatiques rapports">
              <span class="adm-nav-ico">✨</span>
              <span class="adm-nav-lbl" data-i18n="tab_ai">IA Locale</span>
              <span class="adm-nav-dot adm-dot-ai"></span>
              <span class="adm-nav-chev">▸</span>
            </button>
            <div class="adm-nav-sublist">
              <button type="button" class="adm-subnav-btn" data-atab="ai" data-asub="engine" data-kw="ollama moteur modeles cpu ram threads telecharger">
                <span class="adm-subnav-ico">⚙️</span>
                <span class="adm-nav-lbl" data-i18n="sub_ai_engine">Moteur &amp; Modèles</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="ai" data-asub="tasks" data-kw="taches automatiques planifiees cron briefing audit sentinelle alertes">
                <span class="adm-subnav-ico">🤖</span>
                <span class="adm-nav-lbl" data-i18n="sub_ai_tasks">Tâches automatiques</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="ai" data-asub="reports" data-kw="rapports ai ia historique markdown briefing audit">
                <span class="adm-subnav-ico">📋</span>
                <span class="adm-nav-lbl" data-i18n="sub_ai_reports">Rapports IA</span>
              </button>
            </div>
          </div>
          <button type="button" class="admin-tab-btn" data-atab="office" data-kw="office collabora libreoffice word excel powerpoint wopi documents">
            <span class="adm-nav-ico">📊</span>
            <span class="adm-nav-lbl" data-i18n="tab_office">IsrBox Office</span>
            <span class="adm-nav-dot adm-dot-office"></span>
          </button>
          <button type="button" class="admin-tab-btn" data-atab="firefox" data-kw="firefox navigateur browser novnc limites quota sessions">
            <span class="adm-nav-ico">🦊</span>
            <span class="adm-nav-lbl" data-i18n="tab_firefox">Firefox</span>
            <span class="adm-nav-dot adm-dot-firefox"></span>
          </button>
          <button type="button" class="admin-tab-btn" data-atab="chat" data-kw="chat messagerie federation serveurs appairage peers salons">
            <span class="adm-nav-ico">💬</span>
            <span class="adm-nav-lbl" data-i18n="tab_chat">Chat &amp; Fédération</span>
            <span class="adm-nav-badge adm-badge-chat"></span>
          </button>
          <div class="adm-nav-tree" data-tree="monitoring">
            <button type="button" class="admin-tab-btn adm-nav-parent" data-atab="monitoring" data-kw="monitoring cpu ram swap disque temperature charge load services led uptime smb sessions reseau logs journaux audit fail2ban jails ban ip auth">
              <span class="adm-nav-ico">📈</span>
              <span class="adm-nav-lbl" data-i18n="tab_monitoring">Monitoring</span>
              <span class="adm-nav-chev">▸</span>
            </button>
            <div class="adm-nav-sublist">
              <button type="button" class="adm-subnav-btn" data-atab="monitoring" data-asub="dashboard" data-kw="tableau bord compteurs jauges cpu ram disque swap charge temperature sante uptime">
                <span class="adm-subnav-ico">🎛️</span>
                <span class="adm-nav-lbl" data-i18n="sub_mon_dashboard">Compteurs &amp; Santé</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="monitoring" data-asub="services" data-kw="services led smbd apache mariadb api ssh fail2ban wireguard collabora wopi etat">
                <span class="adm-subnav-ico">🔌</span>
                <span class="adm-nav-lbl" data-i18n="sub_mon_services">Services</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="monitoring" data-asub="network" data-kw="smb sessions partages reseau interfaces rx tx wireguard peers trafic">
                <span class="adm-subnav-ico">📡</span>
                <span class="adm-nav-lbl" data-i18n="sub_mon_network">SMB &amp; Réseau</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="monitoring" data-asub="fail2ban" data-kw="fail2ban jails ip bannies ban unban brute force tentatives">
                <span class="adm-subnav-ico">🛡️</span>
                <span class="adm-nav-lbl" data-i18n="sub_mon_fail2ban">Fail2ban</span>
              </button>
              <button type="button" class="adm-subnav-btn" data-atab="monitoring" data-asub="audit" data-kw="audit logs journaux historique actions admin">
                <span class="adm-subnav-ico">📜</span>
                <span class="adm-nav-lbl" data-i18n="sub_mon_audit">Journal d'audit</span>
              </button>
            </div>
          </div>
          <button type="button" class="admin-tab-btn" data-atab="pro" data-kw="pro licence license edition modules pack ed25519 entreprise marque blanche">
            <span class="adm-nav-ico">👑</span>
            <span class="adm-nav-lbl" data-i18n="tab_pro">Édition Pro</span>
            <?php if (!empty($pro_state['pro_active'])): ?>
            <span class="adm-nav-badge" style="display:inline-flex;background:rgba(245,158,11,.22);color:#fbbf24">PRO</span>
            <?php endif; ?>
          </button>
          <?php if (!empty($pro_state['pro_active']) && !empty($pro_state['admin_tabs'])): ?>
          <?php foreach ($pro_state['admin_tabs'] as $pTab): ?>
          <button type="button" class="admin-tab-btn" data-atab="<?= htmlspecialchars((string)$pTab['id']) ?>" data-kw="<?= htmlspecialchars((string)($pTab['keywords'] ?? $pTab['id'])) ?>">
            <span class="adm-nav-ico"><?= htmlspecialchars((string)($pTab['icon'] ?? '👑')) ?></span>
            <span class="adm-nav-lbl"><?= htmlspecialchars((string)($pTab['label'] ?? $pTab['id'])) ?></span>
          </button>
          <?php endforeach; ?>
          <?php endif; ?>
        </div>
      </nav>

      <div class="adm-sidebar-foot">
        <span class="tag admin-ver-badge" style="margin:0;font-size:.74rem">v<?= htmlspecialchars($app_version) ?></span>
        <button type="button" class="cmd-btn admin-chk-upd-btn" title="Check for updates" style="padding:4px 9px;font-size:.76rem">☁️ <span data-i18n="adm_upd_btn">MAJ</span></button>
      </div>
    </aside>

    <section class="adm-main">
      <header class="adm-topbar">
        <div class="adm-topbar-left">
          <div class="adm-breadcrumb">
            <span data-i18n="desk_admin">Administration</span>
            <span>›</span>
            <span class="adm-bc-cat"></span>
            <span class="adm-bc-sep2">›</span>
            <span class="adm-bc-tab"></span>
          </div>
          <h2 class="adm-page-title"></h2>
          <div class="adm-page-sub"></div>
        </div>
        <div class="adm-topbar-actions">
          <button type="button" class="cmd-btn admin-refresh-btn" title="Refresh">🔄 <span data-i18n="cmd_refresh">Actualiser</span></button>
        </div>
      </header>
      <div class="admin-update-bar" style="display:none;padding:8px 18px;background:rgba(22,163,74,0.16);border-bottom:1px solid var(--ok);align-items:center;justify-content:space-between;gap:10px;flex-shrink:0;font-size:.83rem">
        <span class="admin-update-msg"></span>
        <button type="button" class="btn-win admin-do-upd-btn" data-i18n="adm_upd_install">⬆️ Installer la mise à jour</button>
      </div>
      <div class="admin-busy-bar">⏳ <span data-i18n="adm_busy">Traitement en cours...</span></div>
      <div class="admin-pad admin-tab-content"></div>
    </section>
  </div>
</template>
<?php endif; ?>

<div id="win-ctx-menu" class="ctx-menu">
  <button type="button" id="ctx-open" class="ctx-item" onclick="triggerOpenSelected()">📂 <span data-i18n="ctx_open">Ouvrir / Télécharger</span></button>
  <button type="button" id="ctx-office" class="ctx-item" onclick="triggerOpenOfficeSelected()" style="display:none">📊 <span data-i18n="ctx_office">Ouvrir dans IsrBox Office</span></button>
  <button type="button" id="ctx-notepad" class="ctx-item" onclick="triggerOpenNotepadSelected()" style="display:none">📝 <span data-i18n="ctx_notepad">Ouvrir dans le Bloc-notes</span></button>
  <button type="button" id="ctx-epub" class="ctx-item" onclick="triggerOpenEpubSelected()" style="display:none">📖 <span data-i18n="ctx_epub">Ouvrir dans l'Éditeur EPUB</span></button>
  <button type="button" id="ctx-photo" class="ctx-item" onclick="triggerEditPhotoSelected()" style="display:none">🎨 <span data-i18n="ctx_photo">Modifier dans l'Éditeur Photo</span></button>
  <button type="button" id="ctx-pdf" class="ctx-item" onclick="triggerEditPdfSelected()" style="display:none">📕 <span data-i18n="ctx_pdf">Modifier dans l'Éditeur PDF</span></button>
  <button type="button" id="ctx-ai" class="ctx-item" onclick="triggerAiAnalyzeSelected()" style="display:none">✨ <span data-i18n="ctx_ai">Analyser / Résumer avec IsrBox AI</span></button>
  <button type="button" id="ctx-archive-open" class="ctx-item" onclick="triggerOpenArchiveSelected()" style="display:none">📦 <span data-i18n="ctx_archive_open">Ouvrir dans l'Archiveur</span></button>
  <button type="button" id="ctx-archive-extract" class="ctx-item" onclick="triggerExtractArchiveSelected()" style="display:none">📂 <span data-i18n="ctx_archive_extract">Extraire l'archive…</span></button>
  <button type="button" id="ctx-archive-compress" class="ctx-item" onclick="triggerCompressSelected()" style="display:none">🗜️ <span data-i18n="ctx_archive_compress">Compresser en archive…</span></button>
  <button type="button" id="ctx-set-wp" class="ctx-item" onclick="triggerSetWallpaperSelected()" style="display:none">🖼️ <span data-i18n="ctx_set_wp">Définir comme fond d'écran</span></button>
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

<div id="desktop-ctx-menu" class="ctx-menu">
  <button type="button" class="ctx-item" onclick="hideContextMenus(); openSettingsWindow('wallpaper')">🎨 <span data-i18n="desk_ctx_personalize">Personnaliser (Thème &amp; Fond)</span></button>
  <button type="button" class="ctx-item" onclick="hideContextMenus(); cycleExplorerTheme()">🌗 <span data-i18n="desk_ctx_cycle_theme">Changer de thème (Clair / Gris / Sombre)</span></button>
  <button type="button" class="ctx-item" onclick="hideContextMenus(); triggerUploadWallpaper()">💻 <span data-i18n="wp_upload_pc">Image du PC</span></button>
  <button type="button" class="ctx-item" onclick="hideContextMenus(); pickSambaWallpaper()">📁 <span data-i18n="wp_pick_samba">Depuis IsrBox</span></button>
  <div class="ctx-sep"></div>
  <button type="button" class="ctx-item" onclick="hideContextMenus(); openExplorerWindow('home', '', null)">📂 <span data-i18n="sm_new_exp">Nouvelle fenêtre Explorateur</span></button>
  <button type="button" class="ctx-item" onclick="hideContextMenus(); resetDesktopIconPositions()">📐 <span data-i18n="desk_ctx_arrange">Réorganiser les icônes</span></button>
  <button type="button" class="ctx-item" onclick="hideContextMenus(); tileOpenWindows()">🪟 <span data-i18n="btn_tile">Mosaïque automatique</span></button>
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
<?php $jsonFlags = JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT; ?>
<script>
const CSRF_TOKEN = <?= json_encode($csrf_token, $jsonFlags) ?>;
const CUR_USER = <?= json_encode($cur_user, $jsonFlags) ?>;
const HOSTNAME = <?= json_encode($hostname, $jsonFlags) ?>;
const DEFAULT_LANG = <?= json_encode(DEFAULT_UI_LANG, $jsonFlags) ?>;
const IS_ADMIN = <?= json_encode($is_admin, $jsonFlags) ?>;
const SESSION_IDLE_MIN = <?= json_encode($session_idle_min, $jsonFlags) ?>;
const FORCE_2FA_SETUP = <?= json_encode($force_2fa_setup, $jsonFlags) ?>;
const INITIAL_FDATA = <?= json_encode($fdata, $jsonFlags) ?>;
let userStoreState = <?= json_encode($store_state, $jsonFlags) ?>;
let adminStatusData = <?= json_encode($data, $jsonFlags) ?>;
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

let _taskbarClockTimer = null;
function updateClock() {
  const d = new Date();
  const el = document.getElementById('taskbar-clock');
  if (!el) return;
  if (window.IsrPrefs && typeof window.IsrPrefs.formatClock === 'function') {
    const c = window.IsrPrefs.formatClock(d);
    el.innerHTML = `${c.time}<br>${c.date}`;
    return;
  }
  const lang = typeof currentLang !== 'undefined' ? currentLang : (DEFAULT_LANG || 'en');
  const locale = (typeof getUILocale === 'function') ? getUILocale() : (lang === 'fr' ? 'fr-FR' : lang === 'es' ? 'es-ES' : 'en-GB');
  const tStr = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const dStr = d.toLocaleDateString(locale);
  el.innerHTML = `${tStr}<br>${dStr}`;
}
function rescheduleTaskbarClock() {
  if (_taskbarClockTimer) { clearInterval(_taskbarClockTimer); _taskbarClockTimer = null; }
  const showSec = window.IsrPrefs ? !!window.IsrPrefs.get().clockShowSeconds : false;
  _taskbarClockTimer = setInterval(updateClock, showSec ? 1000 : 15000);
}
window.updateClock = updateClock;
window.rescheduleTaskbarClock = rescheduleTaskbarClock;
</script>
<script src="/js/i18n.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/user-prefs.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/isrbox-icons.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/desktop-core.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/desktop-shell-pro.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/editor-shared.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/notepad-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/epub-studio.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/photo-studio.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/photos-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/pdf-studio.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/archive-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/solitaire-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/mines-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/office-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/mail-extras.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/contacts-pro.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/calendar-pro.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/mail-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/chat-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/notes-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/firefox-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/ai-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<script src="/js/store-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<?php if ($is_admin): ?>
<script src="/js/admin-panel.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<?php endif; ?>
<script>
window.ISRBOX_PRO = <?= json_encode([
    'edition' => $pro_state['edition'] ?? 'community',
    'pro_active' => !empty($pro_state['pro_active']),
    'pro_version' => (string)($pro_state['pro_version'] ?? ''),
    'apps' => $pro_state['apps'] ?? [],
    'admin_tabs' => $pro_state['admin_tabs'] ?? [],
    'modules' => $pro_state['modules'] ?? [],
], $jsonFlags) ?>;
window.isrProCall = async function (cmd, payload = {}) {
  const fd = new FormData();
  if (typeof CSRF_TOKEN !== 'undefined' && CSRF_TOKEN) fd.append('csrf_token', CSRF_TOKEN);
  fd.append('action', 'call');
  fd.append('cmd', String(cmd || ''));
  fd.append('payload', typeof payload === 'string' ? payload : JSON.stringify(payload || {}));
  const r = await fetch('/api/pro.php', { method: 'POST', body: fd, credentials: 'same-origin' });
  return await r.json();
};
(function mountProApps() {
  if (!window.ISRBOX_PRO || !window.ISRBOX_PRO.pro_active || !Array.isArray(window.ISRBOX_PRO.apps)) return;
  const desk = document.getElementById('desktop-area');
  const startGrid = document.querySelector('#start-menu .start-apps-grid');
  window.ISRBOX_PRO.apps.forEach((app) => {
    if (!app || !app.id) return;
    const invoke = () => {
      if (app.launch_fn && typeof window[app.launch_fn] === 'function') window[app.launch_fn]();
    };
    if (desk && app.desktop) {
      const d = document.createElement('div');
      d.className = 'desktop-icon';
      d.dataset.deskId = 'app:pro_' + app.id;
      d.onclick = invoke;
      const ico = document.createElement('span');
      ico.className = 'd-ico';
      ico.textContent = app.emoji || '👑';
      const lbl = document.createElement('span');
      lbl.className = 'd-lbl';
      lbl.textContent = app.name || app.id;
      d.appendChild(ico); d.appendChild(lbl);
      desk.appendChild(d);
    }
    if (startGrid && app.start_menu) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'start-app-tile';
      b.dataset.appId = 'pro_' + app.id;
      b.dataset.kw = app.keywords || app.name || app.id;
      b.onclick = () => { if (typeof toggleStartMenu === 'function') toggleStartMenu(false); invoke(); };
      const ico = document.createElement('span');
      ico.className = 'st-ico';
      ico.textContent = app.emoji || '👑';
      const lbl = document.createElement('span');
      lbl.className = 'st-lbl';
      lbl.textContent = app.name || app.id;
      b.appendChild(ico); b.appendChild(lbl);
      startGrid.appendChild(b);
    }
  });
})();
</script>
<?php if (!empty($pro_state['pro_active']) && !empty($pro_state['js'])): ?>
<?php foreach ($pro_state['js'] as $proJs): ?>
<script src="/api/pro.php?asset=<?= urlencode((string)$proJs) ?>&amp;v=<?= htmlspecialchars((string)($pro_state['pro_version'] ?? $app_version)) ?>"></script>
<?php endforeach; ?>
<?php endif; ?>
<script>
applyTranslations(document);
initAppearance();
if (window.IsrPrefs) window.IsrPrefs.applyVisualPrefs();
updateClock();
rescheduleTaskbarClock();
renderDesktopShortcuts();
if (typeof applyUserAppStoreVisibility === 'function') applyUserAppStoreVisibility(userStoreState);
if (typeof initDesktopIconsGrid === 'function') initDesktopIconsGrid();
restoreOpenWindowsSession(<?= json_encode($init_share, $jsonFlags) ?>, <?= json_encode($init_path, $jsonFlags) ?>);

const initFlash = document.getElementById('desktop-flash');
if (initFlash) setTimeout(() => { initFlash.style.display = 'none'; }, 5000);
</script>
</body>
</html>
