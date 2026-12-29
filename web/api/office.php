<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

api_require_post();
$auth = api_require_auth(false);
$curUser = $auth['user'];

$action = trim((string)($_POST['action'] ?? ''));

switch ($action) {
    case 'status':
        [$rc, $out] = call_mgr(['--api-office-status'], 15);
        break;

    case 'open':
        $share = sanitize_share((string)($_POST['share'] ?? 'home'));
        $rel = sanitize_rel_path((string)($_POST['rel'] ?? ''));
        $lang = strtolower(trim((string)($_POST['lang'] ?? 'fr')));
        if (!in_array($lang, ['fr', 'en', 'es'], true)) {
            $lang = 'fr';
        }
        if ($rel === '') {
            api_json(['ok' => false, 'error' => 'File path is required.'], 400);
        }
        [$rc, $out] = call_mgr(['--api-office-open', $curUser, $share, $rel, $lang], 20);
        break;

    case 'create':
        $share = sanitize_share((string)($_POST['share'] ?? 'home'));
        $parent = sanitize_rel_path((string)($_POST['parent'] ?? ''));
        $docType = strtolower(trim((string)($_POST['doc_type'] ?? 'docx')));
        $name = trim((string)($_POST['name'] ?? ''));
        if (!in_array($docType, ['docx', 'xlsx', 'pptx'], true)) {
            api_json(['ok' => false, 'error' => 'Unsupported document type.'], 400);
        }
        [$rc, $out] = call_mgr(['--api-office-create', $curUser, $share, $parent, $docType, $name], 25);
        break;

    default:
        api_json(['ok' => false, 'error' => 'Unknown office action.'], 400);
}

$decoded = json_decode($out, true);
if ($rc !== 0) {
    $errMsg = (is_array($decoded) && !empty($decoded['error'])) ? (string)$decoded['error'] : ($out ?: 'Office backend error.');
    api_json(['ok' => false, 'error' => $errMsg], 200);
}
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid response from Office backend.'], 500);
}
if (!array_key_exists('ok', $decoded)) {
    $decoded['ok'] = true;
}
api_json($decoded);
