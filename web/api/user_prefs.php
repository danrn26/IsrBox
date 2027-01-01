<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

$ctx = api_require_auth();
$cur_user = $ctx['user'];

if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';

if ($method === 'GET') {
    [$rc, $out] = call_mgr(['--api-user-prefs-get', $cur_user]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out ?: 'Failed to load preferences'], 500);
    }
    $decoded = json_decode($out, true);
    api_json(['ok' => true, 'prefs' => is_array($decoded) ? $decoded : []]);
}

api_require_post();
$raw = (string)($_POST['prefs'] ?? '{}');
if (strlen($raw) > 32768) {
    api_json(['ok' => false, 'error' => 'Preferences payload too large.'], 413);
}
$parsed = json_decode($raw, true);
if (!is_array($parsed)) {
    api_json(['ok' => false, 'error' => 'Invalid JSON preferences.'], 400);
}
[$rc, $out] = call_mgr(['--api-user-prefs-set', $cur_user, json_encode($parsed, JSON_UNESCAPED_UNICODE)]);
if ($rc !== 0) {
    api_json(['ok' => false, 'error' => $out ?: 'Failed to save preferences'], 500);
}
$saved = json_decode($out, true);
api_json(['ok' => true, 'prefs' => is_array($saved) ? $saved : $parsed]);
