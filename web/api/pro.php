<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

const PRO_ROOT_DIR = '/opt/samba-manager/pro';

function pro_serve_asset(string $relPath): void {
    $rel = ltrim(trim($relPath), '/');
    if ($rel === '' || str_contains($rel, '..') || str_contains($rel, '\\') || !preg_match('/^[a-zA-Z0-9._\/-]+$/', $rel)) {
        http_response_code(400);
        exit('Invalid asset path.');
    }
    $ext = strtolower(pathinfo($rel, PATHINFO_EXTENSION));
    $mimeMap = [
        'js'   => 'application/javascript; charset=utf-8',
        'css'  => 'text/css; charset=utf-8',
        'svg'  => 'image/svg+xml',
        'png'  => 'image/png',
        'jpg'  => 'image/jpeg',
        'jpeg' => 'image/jpeg',
        'webp' => 'image/webp',
        'woff2'=> 'font/woff2',
        'json' => 'application/json; charset=utf-8',
    ];
    if (!isset($mimeMap[$ext])) {
        http_response_code(403);
        exit('Asset type not allowed.');
    }
    $baseReal = realpath(PRO_ROOT_DIR);
    $real = $baseReal ? realpath($baseReal . DIRECTORY_SEPARATOR . $rel) : false;
    if (!$baseReal || !$real || !str_starts_with($real, $baseReal . DIRECTORY_SEPARATOR) || !is_file($real)) {
        http_response_code(404);
        exit('Pro asset not found.');
    }
    while (ob_get_level() > 0) { @ob_end_clean(); }
    header('X-Content-Type-Options: nosniff');
    header('Content-Type: ' . $mimeMap[$ext]);
    header('Cache-Control: private, max-age=300');
    header('Content-Length: ' . (int)filesize($real));
    readfile($real);
    exit;
}

// GET authenticated Pro static asset (JS/CSS/image)
if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['asset'])) {
    api_require_auth();
    if (session_status() === PHP_SESSION_ACTIVE) {
        @session_write_close();
    }
    pro_serve_asset((string)$_GET['asset']);
}

// GET unauthenticated public login branding asset (strictly allowlisted via manifest.json -> login_css)
if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['public_asset'])) {
    $reqRel = ltrim(trim((string)$_GET['public_asset']), '/');
    [$rc, $out] = call_mgr(['--api-pro-status'], 6);
    $st = ($rc === 0) ? json_decode($out, true) : null;
    if (!is_array($st) || empty($st['pro_active'])) {
        http_response_code(404);
        exit;
    }
    // Only allow CSS files explicitly declared in active Pro css list
    $allowedCss = is_array($st['css'] ?? null) ? $st['css'] : [];
    if (!in_array($reqRel, $allowedCss, true) || strtolower(pathinfo($reqRel, PATHINFO_EXTENSION)) !== 'css') {
        http_response_code(403);
        exit;
    }
    pro_serve_asset($reqRel);
}

api_require_post();
$action = trim((string)($_POST['action'] ?? ''));

switch ($action) {
    case 'status': {
        api_require_auth();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        [$rc, $out] = call_mgr(['--api-pro-status'], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }

    case 'call': {
        $ctx = api_require_auth();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        $cmd = trim((string)($_POST['cmd'] ?? ''));
        if (!preg_match('/^[a-z0-9][a-z0-9_-]{0,63}$/', $cmd)) {
            api_json(['ok' => false, 'error' => 'Invalid Pro command.'], 400);
        }
        $payload = (string)($_POST['payload'] ?? '{}');
        $longCmds = [
            'cloud_provision_domain' => 240,
            'cloud_provision_custom_domain' => 240,
            'cloud_mailbox_create' => 120,
            'cloud_mailbox_quota' => 90,
            'cloud_mailbox_delete' => 90,
            'cloud_backup_setup' => 120,
            'cloud_backup_push' => 600,
            'cloud_backup_inspect' => 120,
            'cloud_backup_restore' => 600,
            'cloud_tunnel_enable' => 120,
            'cloud_ddns_save' => 60,
        ];
        $callTimeout = $longCmds[$cmd] ?? 90;
        @set_time_limit($callTimeout + 30);
        [$rc, $out] = call_mgr([
            '--api-pro-exec',
            $cmd,
            (string)$ctx['user'],
            $ctx['is_admin'] ? '1' : '0',
            $payload,
        ], $callTimeout);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        $dec = json_decode($out, true);
        api_json(is_array($dec) ? $dec : ['ok' => true, 'result' => $out]);
    }

    case 'call_upload': {
        $ctx = api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        $cmd = trim((string)($_POST['cmd'] ?? ''));
        if (!in_array($cmd, ['cloud_backup_inspect', 'cloud_backup_restore'], true)) {
            api_json(['ok' => false, 'error' => 'Upload command not allowed.'], 400);
        }
        if (empty($_FILES['file']) || !is_uploaded_file($_FILES['file']['tmp_name'])) {
            api_json(['ok' => false, 'error' => 'Fichier snapshot manquant.'], 400);
        }
        $sz = (int)($_FILES['file']['size'] ?? 0);
        if ($sz <= 0 || $sz > 2048 * 1024 * 1024) {
            api_json(['ok' => false, 'error' => 'Taille de fichier invalide (max 2 Go via navigateur).'], 400);
        }
        if (!is_dir(TMP_UPLOAD_DIR)) {
            @mkdir(TMP_UPLOAD_DIR, 0770, true);
        }
        $origName = basename((string)($_FILES['file']['name'] ?? 'snapshot.tar'));
        $ext = preg_replace('/[^a-zA-Z0-9._-]/', '_', $origName);
        $staged = TMP_UPLOAD_DIR . '/prosnap_' . bin2hex(random_bytes(8)) . '_' . substr($ext, -40);
        if (!@move_uploaded_file($_FILES['file']['tmp_name'], $staged)) {
            api_json(['ok' => false, 'error' => 'Échec réception du fichier snapshot.']);
        }
        @chmod($staged, 0640);
        $rawPayload = json_decode((string)($_POST['payload'] ?? '{}'), true);
        if (!is_array($rawPayload)) $rawPayload = [];
        $rawPayload['staged_file'] = $staged;
        $rawPayload['staged_name'] = $origName;
        $payload = json_encode($rawPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        $callTimeout = ($cmd === 'cloud_backup_restore') ? 600 : 120;
        @set_time_limit($callTimeout + 30);
        try {
            [$rc, $out] = call_mgr([
                '--api-pro-exec',
                $cmd,
                (string)$ctx['user'],
                '1',
                $payload,
            ], $callTimeout);
            if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
            $dec = json_decode($out, true);
            api_json(is_array($dec) ? $dec : ['ok' => true, 'result' => $out]);
        } finally {
            if (is_file($staged)) @unlink($staged);
        }
    }

    case 'license_save': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        $key = trim((string)($_POST['license_key'] ?? ''));
        [$rc, $out] = call_mgr(['--api-pro-license-save', $key], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }

    case 'license_clear': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        [$rc, $out] = call_mgr(['--api-pro-license-clear'], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }

    case 'pack_install': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        @set_time_limit(180);
        if (empty($_FILES['pack']) || !is_uploaded_file($_FILES['pack']['tmp_name'])) {
            api_json(['ok' => false, 'error' => 'Archive Pro (.tar.gz) manquante.']);
        }
        $sz = (int)($_FILES['pack']['size'] ?? 0);
        if ($sz <= 0 || $sz > 120 * 1024 * 1024) {
            api_json(['ok' => false, 'error' => 'Taille d’archive invalide (max 120 Mo).']);
        }
        if (!is_dir(TMP_UPLOAD_DIR)) {
            @mkdir(TMP_UPLOAD_DIR, 0770, true);
        }
        $staged = TMP_UPLOAD_DIR . '/propack_' . bin2hex(random_bytes(10)) . '.tar.gz';
        if (!@move_uploaded_file($_FILES['pack']['tmp_name'], $staged)) {
            api_json(['ok' => false, 'error' => 'Échec réception de l’archive Pro.']);
        }
        @chmod($staged, 0640);
        try {
            [$rc, $out] = call_mgr(['--api-pro-pack-install', $staged], 120);
            if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
            api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
        } finally {
            if (is_file($staged)) @unlink($staged);
        }
    }

    case 'pack_remove': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        [$rc, $out] = call_mgr(['--api-pro-pack-remove'], 20);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }

    case 'update_cfg': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        $cfgData = [
            'update_url' => trim((string)($_POST['update_url'] ?? '')),
            'channel'    => trim((string)($_POST['channel'] ?? 'stable')),
        ];
        if (isset($_POST['auto_update'])) {
            $cfgData['auto_update'] = in_array(strtolower(trim((string)$_POST['auto_update'])), ['1', 'true', 'yes', 'on'], true);
        }
        if (isset($_POST['auto_update_core'])) {
            $cfgData['auto_update_core'] = in_array(strtolower(trim((string)$_POST['auto_update_core'])), ['1', 'true', 'yes', 'on'], true);
        }
        if (isset($_POST['auto_update_interval'])) {
            $cfgData['auto_update_interval'] = trim((string)$_POST['auto_update_interval']);
        }
        $payload = json_encode($cfgData, JSON_UNESCAPED_UNICODE);
        [$rc, $out] = call_mgr(['--api-pro-update-cfg', $payload], 20);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }

    case 'check_update': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        [$rc, $out] = call_mgr(['--api-pro-check-update'], 25);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }

    case 'update_online': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        @set_time_limit(180);
        [$rc, $out] = call_mgr(['--api-pro-update-online'], 150);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }

    case 'autoupdate_run': {
        api_require_admin();
        if (session_status() === PHP_SESSION_ACTIVE) { @session_write_close(); }
        @set_time_limit(240);
        [$rc, $out] = call_mgr(['--api-pro-autoupdate-run'], 210);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }

    default:
        api_json(['ok' => false, 'error' => 'Action Pro inconnue.']);
}
