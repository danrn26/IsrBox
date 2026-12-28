<?php
declare(strict_types=1);

if (!defined('TMP_UPLOAD_DIR')) {
    define('TMP_UPLOAD_DIR', '/opt/samba-manager/tmp');
}

if (!headers_sent()) {
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: same-origin');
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
        fclose($sock);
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
    if (ob_get_level() > 0) {
        @ob_clean();
    }
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    exit;
}

function api_require_post(): void {
    if (strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET')) !== 'POST') {
        api_json(['ok' => false, 'error' => 'Method not allowed (POST required).'], 405);
    }
}

function api_require_auth(): array {
    if (session_status() !== PHP_SESSION_ACTIVE) {
        $isHttps = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (($_SERVER['SERVER_PORT'] ?? '') == 443);
        @session_set_cookie_params([
            'lifetime' => 0,
            'path' => '/',
            'secure' => $isHttps,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
        @session_start();
    }
    if (empty($_SESSION['smb_user'])) {
        api_json(['ok' => false, 'error' => 'Authentication required.'], 401);
    }
    $method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
    if (!in_array($method, ['GET', 'HEAD'], true)) {
        $token = $_POST['csrf'] ?? ($_POST['csrf_token'] ?? ($_SERVER['HTTP_X_CSRF_TOKEN'] ?? ''));
        if (empty($_SESSION['csrf']) || !is_string($token) || !hash_equals((string)$_SESSION['csrf'], $token)) {
            api_json(['ok' => false, 'error' => 'Invalid CSRF token.'], 403);
        }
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
