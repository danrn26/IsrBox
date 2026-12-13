<?php
declare(strict_types=1);

if (!defined('TMP_UPLOAD_DIR')) {
    define('TMP_UPLOAD_DIR', '/tmp/samba-manager-uploads');
}

if (!function_exists('call_mgr')) {
    function call_mgr(array $args, int $timeout = 120): array {
        $sockPath = '/run/samba-manager.sock';
        $sock = @stream_socket_client('unix://' . $sockPath, $errno, $errstr, $timeout);
        if ($sock) {
            stream_set_timeout($sock, $timeout);
            $payload = json_encode(array_values($args), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n";
            if ($payload !== false && @fwrite($sock, $payload) !== false) {
                $resp = stream_get_contents($sock);
                fclose($sock);
                if (is_string($resp) && $resp !== '') {
                    $data = json_decode($resp, true);
                    if (is_array($data)) {
                        return [(int)($data['rc'] ?? 1), (string)($data['out'] ?? '')];
                    }
                }
            } else {
                @fclose($sock);
            }
        }
        $cmd = '/opt/samba-manager/bin/samba-manager-db.py ' . implode(' ', array_map('escapeshellarg', $args)) . ' 2>&1';
        exec($cmd, $lines, $rc);
        return [$rc, implode("\n", $lines)];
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

function api_require_auth(): array {
    if (session_status() !== PHP_SESSION_ACTIVE) {
        @session_start();
    }
    if (empty($_SESSION['smb_user'])) {
        api_json(['ok' => false, 'error' => 'Authentication required.'], 401);
    }
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'POST') {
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
