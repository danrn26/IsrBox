<?php
declare(strict_types=1);

const APP_BASE = '/opt/samba-manager';
const TMP_UPLOAD_DIR = APP_BASE . '/tmp';

// Read DEFAULT_UI_LANG configured by install.sh in web/index.php (head 512 bytes only)
$default_ui_lang = 'fr';
$rootIndex = @file_get_contents(dirname(__DIR__) . '/index.php', false, null, 0, 512);
if (is_string($rootIndex) && preg_match("/const\s+DEFAULT_UI_LANG\s*=\s*'([a-z]{2})'/", $rootIndex, $lm)) {
    $default_ui_lang = $lm[1];
}

require_once dirname(__DIR__) . '/api/_common.php';

api_start_session(false);
set_time_limit(180);
if (empty($_SESSION['csrf'])) {
    $_SESSION['csrf'] = bin2hex(random_bytes(16));
}

$app_version = is_file(APP_BASE . '/VERSION') ? trim((string)file_get_contents(APP_BASE . '/VERSION')) : '0.27.0';
$hostname = trim((string)(gethostname() ?: 'IsrBox'));

$web_policy = array_merge(
    ['session_idle_timeout_min' => 60, 'trust_proxy_headers' => false, 'require_2fa_admins' => false, 'require_2fa_all' => false],
    api_read_web_policy()
);
$session_idle_min = max(0, (int)($web_policy['session_idle_timeout_min'] ?? 60));

function m_is_private_ip(string $ip): bool {
    if (!filter_var($ip, FILTER_VALIDATE_IP)) return false;
    return filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false;
}

function m_client_ip(array $policy): string {
    $remote = (string)($_SERVER['REMOTE_ADDR'] ?? '0.0.0.0');
    if (empty($policy['trust_proxy_headers']) || !m_is_private_ip($remote)) return $remote;
    if (!empty($_SERVER['HTTP_X_FORWARDED_FOR'])) {
        $parts = array_reverse(array_map('trim', explode(',', (string)$_SERVER['HTTP_X_FORWARDED_FOR'])));
        foreach ($parts as $cand) {
            if ($cand !== '10.77.0.1' && filter_var($cand, FILTER_VALIDATE_IP) && !m_is_private_ip($cand)) return $cand;
        }
        foreach ($parts as $cand) {
            if ($cand !== '10.77.0.1' && filter_var($cand, FILTER_VALIDATE_IP)) return $cand;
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
    header('Location: /m/' . ($wasIdle ? '?idle=1' : ''));
    exit;
}

if (!empty($_SESSION['smb_user']) && $session_idle_min > 0 && !empty($_SESSION['last_activity']) && (time() - (int)$_SESSION['last_activity']) > ($session_idle_min * 60)) {
    $_SESSION = [];
    api_clear_session_cookie();
    session_destroy();
    header('Location: /m/?idle=1');
    exit;
}
if (!empty($_SESSION['smb_user'])) {
    $nowAct = time();
    if (($nowAct - (int)($_SESSION['last_activity'] ?? 0)) >= 30) {
        $_SESSION['last_activity'] = $nowAct;
    }
}
if (!empty($_SESSION['pending_2fa_user']) && (time() - (int)($_SESSION['pending_2fa_at'] ?? 0)) > 300) {
    unset($_SESSION['pending_2fa_user'], $_SESSION['pending_2fa_admin'], $_SESSION['pending_2fa_at']);
}

if ($_SERVER['REQUEST_METHOD'] === 'POST' && ($_POST['action'] ?? '') === 'cancel_2fa') {
    if (hash_equals((string)($_SESSION['csrf'] ?? ''), (string)($_POST['csrf'] ?? ''))) {
        unset($_SESSION['pending_2fa_user'], $_SESSION['pending_2fa_admin'], $_SESSION['pending_2fa_at']);
    }
    header('Location: /m/');
    exit;
}

$login_err = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST' && in_array($_POST['action'] ?? '', ['login', 'login_2fa'], true)) {
    $postAct = (string)$_POST['action'];
    $client_ip = m_client_ip($web_policy);
    $sessionCsrf = (string)($_SESSION['csrf'] ?? '');
    $pendingUser = (string)($_SESSION['pending_2fa_user'] ?? '');
    $pendingAdmin = !empty($_SESSION['pending_2fa_admin']);
    @session_write_close();

    $attemptUser = strtolower(trim((string)($postAct === 'login_2fa' ? $pendingUser : ($_POST['username'] ?? ''))));

    $recordFail = function(string $failUser, string $reason) use ($client_ip) {
        $uKey = strtolower(trim($failUser));
        api_rate_limit('login_ip', $client_ip, 5, 900, 'fail');
        if ($uKey !== '') {
            api_rate_limit('login_user', $uKey, 8, 900, 'fail');
        }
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
        $login_err = 'Too many failed attempts (15 min) / Trop de tentatives (15 min).';
    } elseif (!$csrfValid) {
        $login_err = 'Session expired / Session expirée.';
    } elseif ($postAct === 'login_2fa') {
        $code = trim((string)($_POST['totp_code'] ?? ''));
        if ($pendingUser === '') {
            $login_err = '2FA session expired.';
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
                header('Location: /m/');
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
                session_regenerate_id(true);
                $_SESSION['pending_2fa_user'] = $auth['user'];
                $_SESSION['pending_2fa_admin'] = !empty($auth['is_admin']);
                $_SESSION['pending_2fa_at'] = time();
                $_SESSION['csrf'] = bin2hex(random_bytes(16));
                header('Location: /m/');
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
            header('Location: /m/');
            exit;
        }
        $recordFail($u, 'invalid_password');
        $login_err = 'Invalid credentials / Identifiants invalides / Credenciales inválidas.';
    }
    api_start_session(false);
}

$is_logged_in = !empty($_SESSION['smb_user']);
$csrf_token = (string)$_SESSION['csrf'];

if (!$is_logged_in):
    header('Cache-Control: no-store, no-cache, must-revalidate, private');
    $is_2fa_step = !empty($_SESSION['pending_2fa_user']);
    $idle_msg = !empty($_GET['idle']);
    $login_lcsrf = api_login_csrf_token(false);
    @session_write_close();
?>
<!DOCTYPE html>
<html lang="<?= htmlspecialchars($default_ui_lang) ?>" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover">
  <title>IsrBox Mobile — <?= htmlspecialchars($hostname) ?></title>
  <link rel="manifest" href="/m/manifest.json">
  <link rel="icon" type="image/svg+xml" href="/m/icons/icon.svg">
  <link rel="apple-touch-icon" href="/m/icons/icon-192.png">
  <meta name="theme-color" content="#0078d4">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="IsrBox">
  <script>
    (function(){
      var t = localStorage.getItem('win_explorer_theme') || 'dark';
      if (!['light','mid','dark'].includes(t)) t = 'dark';
      document.documentElement.setAttribute('data-theme', t);
    })();
  </script>
  <link rel="stylesheet" href="/m/css/mobile.css?v=<?= htmlspecialchars($app_version) ?>">
</head>
<body class="m-login-body">
  <main class="m-login-wrap">
    <div class="m-login-card">
      <img src="/m/icons/icon.svg" alt="IsrBox" class="m-login-logo">
      <h1>IsrBox</h1>
      <p class="m-login-sub"><?= htmlspecialchars($hostname) ?> · Mobile</p>

      <?php if ($idle_msg && $login_err === ''): ?>
        <div class="m-alert warn">⏱️ Session expirée / Session timed out</div>
      <?php endif; ?>
      <?php if ($login_err !== ''): ?>
        <div class="m-alert err">⚠️ <?= htmlspecialchars($login_err) ?></div>
      <?php endif; ?>

      <?php if ($is_2fa_step): ?>
        <form method="post" action="/m/" class="m-form">
          <input type="hidden" name="csrf" value="<?= htmlspecialchars($csrf_token) ?>">
          <input type="hidden" name="action" value="login_2fa">
          <div class="m-alert info">🔐 Code 2FA (Authenticator) — <strong><?= htmlspecialchars((string)$_SESSION['pending_2fa_user']) ?></strong></div>
          <label class="m-field">
            <span>Code TOTP / Backup</span>
            <input type="text" name="totp_code" inputmode="numeric" autocomplete="one-time-code" placeholder="123 456" required autofocus>
          </label>
          <button type="submit" class="m-btn primary full">Vérifier / Verify</button>
        </form>
        <form method="post" action="/m/" style="margin-top:10px">
          <input type="hidden" name="csrf" value="<?= htmlspecialchars($csrf_token) ?>">
          <input type="hidden" name="action" value="cancel_2fa">
          <button type="submit" class="m-btn ghost full">← Retour / Back</button>
        </form>
      <?php else: ?>
        <form method="post" action="/m/" class="m-form">
          <input type="hidden" name="csrf" value="<?= htmlspecialchars($csrf_token) ?>">
          <input type="hidden" name="lcsrf" value="<?= htmlspecialchars($login_lcsrf) ?>">
          <input type="hidden" name="action" value="login">
          <label class="m-field">
            <span>👤 Utilisateur / Username</span>
            <input type="text" name="username" autocomplete="username" autocapitalize="none" required autofocus>
          </label>
          <label class="m-field">
            <span>🔑 Mot de passe / Password</span>
            <input type="password" name="password" autocomplete="current-password" required>
          </label>
          <button type="submit" class="m-btn primary full">Connexion / Sign in</button>
        </form>
      <?php endif; ?>

      <div class="m-login-footer">
        <a href="/?desktop=1" onclick="localStorage.setItem('isrbox_prefer_desktop','1')">🖥️ Version Bureau / Desktop</a>
        <span>v<?= htmlspecialchars($app_version) ?></span>
      </div>
    </div>
  </main>
  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/m/sw.js', { scope: '/m/' }).catch(function(){});
    }
  </script>
</body>
</html>
<?php
    exit;
endif;

$cur_user = (string)$_SESSION['smb_user'];
$is_admin = !empty($_SESSION['is_admin']);
$force_2fa_setup = !empty($_SESSION['force_2fa_setup']);
@session_write_close();

$fdata = [];
if (!$force_2fa_setup) {
    [$fRc, $fJson] = call_mgr(['--api-files-list', $cur_user, 'home', '']);
    if ($fRc === 0) {
        $fdata = json_decode($fJson, true) ?: [];
    }
}

$office_ready = false;
[$offRc, $offJson] = call_mgr(['--api-office-status'], 10);
if ($offRc === 0) {
    $offObj = json_decode($offJson, true);
    $office_ready = !empty($offObj['ready']);
}

$boot = [
    'user' => $cur_user,
    'isAdmin' => $is_admin,
    'csrf' => $csrf_token,
    'version' => $app_version,
    'hostname' => $hostname,
    'defaultLang' => $default_ui_lang,
    'force2fa' => $force_2fa_setup,
    'officeReady' => $office_ready,
    'initFiles' => $fdata,
];
$pro_state = ['edition' => 'community', 'pro_active' => false, 'pro_version' => '', 'mobile_js' => [], 'mobile_css' => []];
if (!$force_2fa_setup) {
    [$prRc, $prJson] = call_mgr(['--api-pro-status'], 6);
    if ($prRc === 0) {
        $prDec = json_decode($prJson, true);
        if (is_array($prDec) && !empty($prDec['ok'])) {
            $pro_state = $prDec;
        }
    }
}
$boot['pro'] = [
    'edition' => $pro_state['edition'] ?? 'community',
    'pro_active' => !empty($pro_state['pro_active']),
    'pro_version' => (string)($pro_state['pro_version'] ?? ''),
];
$jsonFlags = JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT;
?>
<!DOCTYPE html>
<html lang="<?= htmlspecialchars($default_ui_lang) ?>" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, viewport-fit=cover">
  <title>IsrBox — <?= htmlspecialchars($hostname) ?></title>
  <link rel="manifest" href="/m/manifest.json">
  <link rel="icon" type="image/svg+xml" href="/m/icons/icon.svg">
  <link rel="apple-touch-icon" href="/m/icons/icon-192.png">
  <meta name="theme-color" content="#0078d4">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
  <meta name="apple-mobile-web-app-title" content="IsrBox">
  <script>
    (function(){
      var t = localStorage.getItem('win_explorer_theme') || 'dark';
      if (!['light','mid','dark'].includes(t)) t = 'dark';
      document.documentElement.setAttribute('data-theme', t);
    })();
  </script>
  <link rel="stylesheet" href="/m/css/mobile.css?v=<?= htmlspecialchars($app_version) ?>">
<?php if (!empty($pro_state['pro_active']) && !empty($pro_state['mobile_css'])): ?>
<?php foreach ($pro_state['mobile_css'] as $pMobCss): ?>
  <link rel="stylesheet" href="/api/pro.php?asset=<?= urlencode((string)$pMobCss) ?>&amp;v=<?= htmlspecialchars((string)($pro_state['pro_version'] ?? $app_version)) ?>">
<?php endforeach; ?>
<?php endif; ?>
</head>
<body>
  <div id="m-app" class="m-shell">
    <!-- Top Glass Header -->
    <header class="m-header">
      <div class="m-header-left">
        <button type="button" id="m-back-btn" class="m-icon-btn" style="display:none" aria-label="Back">←</button>
        <div class="m-header-titles">
          <h1 id="m-title">IsrBox</h1>
          <small id="m-subtitle"><?= htmlspecialchars($hostname) ?></small>
        </div>
      </div>
      <div class="m-header-actions" id="m-header-actions"></div>
    </header>

    <!-- Upload Progress Bar -->
    <div id="m-upload-bar" class="m-upload-bar" style="display:none">
      <div class="m-upload-top">
        <span id="m-upload-label">Upload...</span>
        <strong id="m-upload-pct">0%</strong>
      </div>
      <div class="m-progress"><div id="m-upload-fill" style="width:0%"></div></div>
    </div>

    <!-- Main Scrollable Viewport -->
    <main id="m-content" class="m-content"></main>

    <!-- Floating Action Button (contextual per tab) -->
    <button type="button" id="m-fab" class="m-fab" aria-label="Action">＋</button>

    <!-- Bottom Tab Navigation -->
    <nav class="m-tabbar" role="tablist">
      <button type="button" class="m-tab active" data-tab="files">
        <span class="m-tab-ico">📁</span>
        <span class="m-tab-lbl" data-ml="tab_files">Fichiers</span>
      </button>
      <button type="button" class="m-tab" data-tab="photos">
        <span class="m-tab-ico">🖼️</span>
        <span class="m-tab-lbl" data-ml="tab_photos">Photos</span>
      </button>
      <button type="button" class="m-tab" data-tab="mail">
        <span class="m-tab-ico">✉️</span>
        <span class="m-tab-lbl" data-ml="tab_mail">Mail</span>
      </button>
      <button type="button" class="m-tab" data-tab="chat">
        <span class="m-tab-ico">💬</span>
        <span class="m-tab-lbl" data-ml="tab_chat">Chat</span>
      </button>
      <button type="button" class="m-tab" data-tab="docs">
        <span class="m-tab-ico">📄</span>
        <span class="m-tab-lbl" data-ml="tab_docs">Docs</span>
      </button>
      <button type="button" class="m-tab" data-tab="account">
        <span class="m-tab-ico">👤</span>
        <span class="m-tab-lbl" data-ml="tab_account">Compte</span>
      </button>
    </nav>
  </div>

  <!-- Hidden file inputs for gallery/camera uploads -->
  <input type="file" id="m-file-input" multiple style="display:none">
  <input type="file" id="m-camera-input" accept="image/*,video/*" capture="environment" style="display:none">

  <!-- Slide-Up Bottom Sheet -->
  <div id="m-sheet-backdrop" class="m-sheet-backdrop" style="display:none">
    <div id="m-sheet" class="m-sheet" role="dialog" aria-modal="true">
      <div class="m-sheet-handle"></div>
      <div id="m-sheet-body"></div>
    </div>
  </div>

  <!-- Fullscreen Viewer Overlay (Lightbox / Media / PDF / Office / Text / Mail) -->
  <div id="m-overlay" class="m-overlay" style="display:none">
    <header class="m-overlay-head">
      <button type="button" id="m-overlay-close" class="m-icon-btn">✕</button>
      <div id="m-overlay-title" class="m-overlay-title"></div>
      <div id="m-overlay-actions" class="m-header-actions"></div>
    </header>
    <div id="m-overlay-body" class="m-overlay-body"></div>
  </div>

  <!-- Toast Stack -->
  <div id="m-toast-stack" class="m-toast-stack"></div>

  <script>window.ISRBOX_MOBILE_BOOT = <?= json_encode($boot, $jsonFlags) ?>; window.CUR_USER = (window.ISRBOX_MOBILE_BOOT && window.ISRBOX_MOBILE_BOOT.user) || '';</script>
  <script src="/js/user-prefs.js?v=<?= htmlspecialchars($app_version) ?>"></script>
  <script src="/m/js/api.js?v=<?= htmlspecialchars($app_version) ?>"></script>
  <script src="/m/js/mobile-app.js?v=<?= htmlspecialchars($app_version) ?>"></script>
<?php if (!empty($pro_state['pro_active']) && !empty($pro_state['mobile_js'])): ?>
<?php foreach ($pro_state['mobile_js'] as $pMobJs): ?>
  <script src="/api/pro.php?asset=<?= urlencode((string)$pMobJs) ?>&amp;v=<?= htmlspecialchars((string)($pro_state['pro_version'] ?? $app_version)) ?>"></script>
<?php endforeach; ?>
<?php endif; ?>
  <script>
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/m/sw.js', { scope: '/m/' }).catch(function(){});
    }
  </script>
</body>
</html>
