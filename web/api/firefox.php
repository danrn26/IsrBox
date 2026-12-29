<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

api_require_post();
$auth = api_require_auth();
$curUser = $auth['user'];
$isAdmin = $auth['is_admin'];
@session_write_close();

$action = trim((string)($_POST['action'] ?? ''));

switch ($action) {
    case 'status':
        [$rc, $out] = call_mgr(['--api-firefox-status', $curUser], 30);
        break;

    case 'start':
        $w = max(640, min(2560, (int)($_POST['width'] ?? 1280)));
        $h = max(480, min(1600, (int)($_POST['height'] ?? 800)));
        $lang = preg_replace('/[^a-z]/', '', strtolower((string)($_POST['lang'] ?? 'en')));
        if (!in_array($lang, ['fr', 'en', 'es'], true)) {
            $lang = 'en';
        }
        set_time_limit(600);
        [$rc, $out] = call_mgr(['--api-firefox-start', $curUser, (string)$w, (string)$h, $lang], 600);
        break;

    case 'stop':
        [$rc, $out] = call_mgr(['--api-firefox-stop', $curUser], 30);
        break;

    case 'resize':
        $w = max(640, min(2560, (int)($_POST['width'] ?? 1280)));
        $h = max(480, min(1600, (int)($_POST['height'] ?? 800)));
        [$rc, $out] = call_mgr(['--api-firefox-resize', $curUser, (string)$w, (string)$h], 15);
        break;

    case 'install':
        if (!$isAdmin) {
            api_json(['ok' => false, 'error' => 'Admin access required to install Firefox stack.'], 403);
        }
        set_time_limit(600);
        [$rc, $out] = call_mgr(['--api-firefox-install'], 600);
        break;

    case 'heartbeat':
        $active = (!isset($_POST['active']) || $_POST['active'] !== '0') ? '1' : '0';
        [$rc, $out] = call_mgr(['--api-firefox-heartbeat', $curUser, $active], 15);
        break;

    case 'diagnose':
        if (!$isAdmin) {
            api_json(['ok' => false, 'error' => 'Admin access required to run diagnostics.'], 403);
        }
        [$rc, $out] = call_mgr(['--api-firefox-diagnose', $curUser], 20);
        break;

    default:
        api_json(['ok' => false, 'error' => 'Unknown Firefox action.'], 400);
}

$decoded = json_decode($out, true);
if ($rc !== 0) {
    $errMsg = (is_array($decoded) && !empty($decoded['error'])) ? (string)$decoded['error'] : ($out ?: 'Firefox backend error.');
    api_json(['ok' => false, 'error' => $errMsg], 200);
}
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid response from Firefox manager.'], 500);
}
if (!array_key_exists('ok', $decoded)) {
    $decoded['ok'] = true;
}
api_json($decoded);
