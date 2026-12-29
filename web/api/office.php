<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

api_require_post();
$auth = api_require_auth(false);
$curUser = $auth['user'];

$action = trim((string)($_POST['action'] ?? ''));

function office_clean_share(string $s): string {
    $s = trim(str_replace("\0", '', $s));
    if ($s === '' || !preg_match('/^[a-zA-Z0-9:._-]+$/', $s)) {
        return 'home';
    }
    return $s;
}

function office_clean_rel(string $p): string {
    $p = str_replace(["\0", '\\'], ['', '/'], trim($p));
    $p = ltrim($p, '/');
    $parts = array_filter(explode('/', $p), static fn($seg) => $seg !== '' && $seg !== '.');
    foreach ($parts as $seg) {
        if ($seg === '..') {
            api_json(['ok' => false, 'error' => 'Invalid relative path.'], 400);
        }
    }
    return implode('/', $parts);
}

switch ($action) {
    case 'status':
        [$rc, $out] = call_mgr(['--api-office-status'], 15);
        break;

    case 'open':
        $share = office_clean_share((string)($_POST['share'] ?? 'home'));
        $rel = office_clean_rel((string)($_POST['rel'] ?? ''));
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
        $share = office_clean_share((string)($_POST['share'] ?? 'home'));
        $parent = office_clean_rel((string)($_POST['parent'] ?? ''));
        $docType = strtolower(trim((string)($_POST['doc_type'] ?? 'docx')));
        $name = trim(str_replace("\0", '', (string)($_POST['name'] ?? '')));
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
