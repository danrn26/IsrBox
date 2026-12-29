<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

api_require_post();
$action = trim((string)($_POST['action'] ?? ''));
$allowSetup = in_array($action, ['2fa_status', '2fa_begin', '2fa_confirm'], true);
$auth = api_require_auth($allowSetup);
$curUser = $auth['user'];
$isAdmin = $auth['is_admin'];

switch ($action) {
    case '2fa_status':
        [$rc, $out] = call_mgr(['--api-sec-2fa-status', $curUser, $isAdmin ? '1' : '0'], 20);
        break;

    case '2fa_begin':
        [$rc, $out] = call_mgr(['--api-sec-2fa-begin', $curUser], 20);
        break;

    case '2fa_confirm':
        $code = trim((string)($_POST['code'] ?? ''));
        [$rc, $out] = call_mgr(['--api-sec-2fa-confirm', $curUser, $code], 20);
        break;

    case '2fa_disable':
        $code = trim((string)($_POST['code'] ?? ''));
        [$rc, $out] = call_mgr(['--api-sec-2fa-disable', $curUser, $code], 20);
        break;

    case '2fa_regen_codes':
        $code = trim((string)($_POST['code'] ?? ''));
        [$rc, $out] = call_mgr(['--api-sec-2fa-regen-codes', $curUser, $code], 20);
        break;

    case 'webdav_status':
        [$rc, $out] = call_mgr(['--api-webdav-status', $curUser], 20);
        break;

    case 'webdav_app_pass_create':
        $label = trim((string)($_POST['label'] ?? 'WebDAV Device'));
        [$rc, $out] = call_mgr(['--api-webdav-app-pass-create', $curUser, $label], 20);
        break;

    case 'webdav_app_pass_revoke':
        $pid = (string)max(0, (int)($_POST['id'] ?? 0));
        [$rc, $out] = call_mgr(['--api-webdav-app-pass-revoke', $curUser, $pid], 20);
        break;

    default:
        api_json(['ok' => false, 'error' => 'Unknown security action.'], 400);
}

$decoded = json_decode($out, true);
if ($rc !== 0) {
    $errMsg = (is_array($decoded) && !empty($decoded['error'])) ? (string)$decoded['error'] : ($out ?: 'Security backend error.');
    api_json(['ok' => false, 'error' => $errMsg], 200);
}
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid response from security engine.'], 500);
}
if (!array_key_exists('ok', $decoded)) {
    $decoded['ok'] = true;
}
if ($action === '2fa_confirm' && !empty($decoded['ok']) && !empty($decoded['enabled'])) {
    api_clear_force_2fa_setup();
}
api_json($decoded);
