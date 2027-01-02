<?php
declare(strict_types=1);

if (!defined('TMP_UPLOAD_DIR')) {
    define('TMP_UPLOAD_DIR', '/opt/samba-manager/tmp');
}

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: same-origin');
    header('Permissions-Policy: geolocation=(), microphone=(), camera=(), payment=(), usb=()');
    header("Content-Security-Policy: object-src 'none'; base-uri 'self'; frame-ancestors 'self'");
}

if (!function_exists('call_mgr')) {
    function call_mgr(array $args, int $timeout = 120): array {
        $sockPath = '/run/samba-manager.sock';
        $sock = @stream_socket_client('unix://' . $sockPath, $errno, $errstr, $timeout);
        if (!$sock) {
            return [1, "Socket API unavailable: $errstr ($errno)"];
        }
        stream_set_timeout($sock, $timeout);
        $payload = json_encode(array_values($args), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
        if ($payload === false || @fwrite($sock, $payload) === false) {
            @fclose($sock);
            return [1, 'Failed to send request to Samba Manager daemon.'];
        }
        $resp = stream_get_contents($sock);
        $meta = stream_get_meta_data($sock);
        fclose($sock);
        if (!empty($meta['timed_out'])) {
            return [1, "Délai dépassé ({$timeout}s) : l'opération est peut-être encore en cours sur le serveur. Actualisez dans quelques secondes."];
        }
        if (is_string($resp) && $resp !== '') {
            $data = json_decode($resp, true);
            if (is_array($data)) {
                return [(int)($data['rc'] ?? 1), (string)($data['out'] ?? '')];
            }
        }
        return [1, 'Invalid response from Samba Manager daemon.'];
    }
}

function api_json(array $payload, int $status = 200): void {
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, private');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function api_require_post(): void {
    if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
        api_json(['ok' => false, 'error' => 'Method not allowed (POST required).'], 405);
    }
}

function api_read_web_policy(): array {
    static $cached = null;
    if ($cached !== null) {
        return $cached;
    }
    $fp = '/var/lib/isrbox-security/web_policy.json';
    if (is_file($fp)) {
        $raw = @file_get_contents($fp);
        $j = is_string($raw) ? json_decode($raw, true) : null;
        if (is_array($j)) {
            $cached = $j;
            return $cached;
        }
    }
    $cached = ['session_idle_timeout_min' => 60, 'trust_proxy_headers' => false];
    return $cached;
}

function api_is_https(?array $pol = null): bool {
    if ((!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') == 443)) {
        return true;
    }
    $p = $pol ?? api_read_web_policy();
    if (!empty($p['trust_proxy_headers'])) {
        $remote = (string)($_SERVER['REMOTE_ADDR'] ?? '');
        $isPriv = ($remote === '127.0.0.1' || $remote === '::1')
            || (filter_var($remote, FILTER_VALIDATE_IP) !== false
                && filter_var($remote, FILTER_VALIDATE_IP, FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE) === false);
        if ($isPriv && strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '')) === 'https') {
            return true;
        }
    }
    return false;
}

function api_session_cookie_opts(): array {
    return [
        'lifetime' => 0,
        'path' => '/',
        'secure' => api_is_https(),
        'httponly' => true,
        'samesite' => 'Lax',
    ];
}

function api_rate_limit(string $scope, string $key, int $maxFails = 6, int $windowSec = 900, string $op = 'check'): bool {
    if (!is_dir(TMP_UPLOAD_DIR)) {
        @mkdir(TMP_UPLOAD_DIR, 0770, true);
    }
    $path = TMP_UPLOAD_DIR . '/rl_' . preg_replace('/[^a-z0-9_]/', '', $scope) . '_' . hash('sha256', $key) . '.json';
    if ($op === 'clear') {
        @unlink($path);
        return false;
    }
    $now = time();
    $fh = @fopen($path, 'c+');
    if (!$fh) {
        return false;
    }
    $blocked = false;
    if (@flock($fh, LOCK_EX)) {
        rewind($fh);
        $raw = stream_get_contents($fh);
        $arr = is_string($raw) ? json_decode($raw, true) : [];
        if (!is_array($arr)) {
            $arr = [];
        }
        $arr = array_values(array_filter($arr, static fn($t) => is_int($t) && ($now - $t) < $windowSec));
        if ($op === 'fail') {
            $arr[] = $now;
            rewind($fh);
            ftruncate($fh, 0);
            fwrite($fh, json_encode($arr));
            fflush($fh);
            @chmod($path, 0600);
        }
        $blocked = count($arr) >= $maxFails;
        @flock($fh, LOCK_UN);
    }
    fclose($fh);
    return $blocked;
}

function api_start_session(bool $readOnly = false): void {
    @ini_set('session.use_strict_mode', '1');
    @ini_set('session.use_only_cookies', '1');
    if (session_status() !== PHP_SESSION_ACTIVE) {
        @session_set_cookie_params(api_session_cookie_opts());
        if ($readOnly) {
            @session_start(['read_and_close' => true]);
        } else {
            @session_start();
        }
    }
}

function api_clear_force_2fa_setup(): void {
    api_start_session(false);
    unset($_SESSION['force_2fa_setup']);
    @session_write_close();
}

function api_assert_staged_in_tmp(string $path): ?string {
    if ($path === '') {
        return null;
    }
    $baseReal = realpath(TMP_UPLOAD_DIR);
    $real = realpath($path);
    if (!$baseReal || !$real || !str_starts_with($real, $baseReal . DIRECTORY_SEPARATOR) || !is_file($real)) {
        return null;
    }
    return $real;
}

function api_require_auth(bool $allowDuring2faSetup = false): array {
    // Open read-only first to avoid exclusive PHP session file lock contention across parallel AJAX requests
    $alreadyActive = (session_status() === PHP_SESSION_ACTIVE);
    if (!$alreadyActive) {
        api_start_session(true);
    }
    if (empty($_SESSION['smb_user'])) {
        api_json(['ok' => false, 'error' => 'Authentication required.'], 401);
    }
    $pol = api_read_web_policy();
    $idleMin = max(0, (int)($pol['session_idle_timeout_min'] ?? 60));
    $now = time();
    $lastAct = (int)($_SESSION['last_activity'] ?? 0);
    if ($idleMin > 0 && $lastAct > 0 && ($now - $lastAct) > ($idleMin * 60)) {
        if (!$alreadyActive) {
            api_start_session(false);
        }
        $_SESSION = [];
        @session_destroy();
        api_json(['ok' => false, 'code' => 'SESSION_IDLE_EXPIRED', 'error' => 'Session expired due to inactivity.'], 401);
    }
    // Background polling and thumbnail requests shouldn't prevent idle logout or serialize session writes
    $isBgPoll = isset($_GET['ajax_admin_monitoring']) || isset($_GET['ajax_admin_firefox']) || isset($_GET['thumb'])
        || (($_POST['action'] ?? '') === 'heartbeat' && ($_POST['active'] ?? '1') === '0');
    if (!$isBgPoll && ($now - $lastAct) >= 30) {
        if (!$alreadyActive) {
            api_start_session(false);
        }
        if (($now - (int)($_SESSION['last_activity'] ?? 0)) >= 30) {
            $_SESSION['last_activity'] = $now;
        }
        if (!$alreadyActive) {
            @session_write_close();
        }
    }
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    if (!in_array($method, ['GET', 'HEAD'], true)) {
        $token = $_POST['csrf'] ?? ($_POST['csrf_token'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''));
        if (empty($_SESSION['csrf']) || !is_string($token) || !hash_equals((string)$_SESSION['csrf'], $token)) {
            api_json(['ok' => false, 'error' => 'Invalid CSRF token.'], 403);
        }
    }
    if (!$allowDuring2faSetup && !empty($_SESSION['force_2fa_setup'])) {
        api_json(['ok' => false, 'code' => 'FORCE_2FA_SETUP', 'error' => 'Two-factor authentication setup is required before continuing.'], 403);
    }
    return [
        'user' => (string)$_SESSION['smb_user'],
        'is_admin' => !empty($_SESSION['is_admin']),
    ];
}

function api_require_admin(): array {
    $ctx = api_require_auth();
    if (!$ctx['is_admin']) {
        api_json(['ok' => false, 'error' => 'Admin access required.'], 403);
    }
    return $ctx;
}

function api_clear_session_cookie(): void {
    if (ini_get('session.use_cookies') && !headers_sent()) {
        $params = session_get_cookie_params();
        setcookie(session_name(), '', [
            'expires' => time() - 42000,
            'path' => $params['path'] ?: '/',
            'domain' => $params['domain'] ?: '',
            'secure' => (bool)$params['secure'],
            'httponly' => (bool)$params['httponly'],
            'samesite' => $params['samesite'] ?: 'Lax',
        ]);
    }
}

function api_login_csrf_token(bool $rotate = false): string {
    $existing = (string)($_COOKIE['isr_lcsrf'] ?? '');
    if (!$rotate && preg_match('/^[a-f0-9]{32}$/', $existing)) {
        return $existing;
    }
    $tok = bin2hex(random_bytes(16));
    $_COOKIE['isr_lcsrf'] = $tok;
    if (!headers_sent()) {
        setcookie('isr_lcsrf', $tok, [
            'expires' => time() + (7 * 86400),
            'path' => '/',
            'secure' => api_is_https(),
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }
    return $tok;
}

function api_is_same_origin_post(?array $pol = null): bool {
    $sfs = strtolower(trim((string)($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '')));
    if ($sfs !== '' && $sfs !== 'same-origin') {
        return false;
    }
    $normHost = static function (string $h): string {
        $h = strtolower(trim($h));
        if (str_ends_with($h, ':80')) return substr($h, 0, -3);
        if (str_ends_with($h, ':443')) return substr($h, 0, -4);
        return $h;
    };
    $allowed = [];
    if (!empty($_SERVER['HTTP_HOST'])) {
        $allowed[] = $normHost((string)$_SERVER['HTTP_HOST']);
    }
    $p = $pol ?? api_read_web_policy();
    if (!empty($p['trust_proxy_headers']) && !empty($_SERVER['HTTP_X_FORWARDED_HOST'])) {
        foreach (explode(',', (string)$_SERVER['HTTP_X_FORWARDED_HOST']) as $fh) {
            $nh = $normHost($fh);
            if ($nh !== '') $allowed[] = $nh;
        }
    }
    $allowed = array_values(array_unique(array_filter($allowed)));
    $checkUrl = static function (string $url) use ($allowed, $normHost): bool {
        $parts = @parse_url($url);
        if (!is_array($parts) || empty($parts['host'])) return false;
        $hp = strtolower((string)$parts['host']);
        if (!empty($parts['port'])) $hp .= ':' . (int)$parts['port'];
        return in_array($normHost($hp), $allowed, true);
    };
    $origin = trim((string)($_SERVER['HTTP_ORIGIN'] ?? ''));
    if ($origin !== '' && strtolower($origin) !== 'null') {
        return $checkUrl($origin);
    }
    $referer = trim((string)($_SERVER['HTTP_REFERER'] ?? ''));
    if ($referer !== '') {
        return $checkUrl($referer);
    }
    return $sfs === 'same-origin';
}

function api_verify_login_csrf(string $sessionCsrf, string $postedCsrf, string $postedLcsrf, ?array $pol = null): bool {
    if ($sessionCsrf !== '' && $postedCsrf !== '' && hash_equals($sessionCsrf, $postedCsrf)) {
        return true;
    }
    $cookieTok = (string)($_COOKIE['isr_lcsrf'] ?? '');
    if ($cookieTok !== '' && $postedLcsrf !== '' && hash_equals($cookieTok, $postedLcsrf) && api_is_same_origin_post($pol)) {
        return true;
    }
    return false;
}
