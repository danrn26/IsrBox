<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

// Direct download for freshly created archive OR single extracted entry
if ($method === 'GET' && !empty($_GET['download_temp'])) {
    $auth = api_require_auth();
    $curUser = $auth['user'];
    @session_write_close();

    $uClean = preg_replace('/[^a-zA-Z0-9._-]/', '_', $curUser);
    $tok = (string)$_GET['download_temp'];
    if (!preg_match('/^arc_(?:out|one)_' . preg_quote($uClean, '/') . '_[a-f0-9]{16}(?:\.[a-z0-9]{1,8}){1,2}$/', $tok)) {
        api_json(['ok' => false, 'error' => 'Invalid download token.'], 400);
    }
    $baseReal = realpath(TMP_UPLOAD_DIR);
    $full = $baseReal ? realpath($baseReal . DIRECTORY_SEPARATOR . $tok) : false;
    if (!$baseReal || !$full || strpos($full, $baseReal . DIRECTORY_SEPARATOR) !== 0 || !is_file($full)) {
        api_json(['ok' => false, 'error' => 'Temporary file not found or expired.'], 404);
    }
    $dlName = preg_replace('/[^a-zA-Z0-9._ -]/', '_', basename((string)($_GET['name'] ?? 'archive.zip')));
    if ($dlName === '') {
        $dlName = 'archive.zip';
    }
    ignore_user_abort(true);
    register_shutdown_function(function () use ($full) {
        if (is_file($full)) {
            @unlink($full);
        }
    });
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: application/octet-stream');
    header('Content-Disposition: attachment; filename="' . str_replace('"', '', $dlName) . '"');
    header('Content-Length: ' . (string)filesize($full));
    header('Cache-Control: no-store, private');
    readfile($full);
    exit;
}

api_require_post();
$auth = api_require_auth();
$curUser = $auth['user'];
$isAdmin = $auth['is_admin'];
if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

$uClean = preg_replace('/[^a-zA-Z0-9._-]/', '_', $curUser);
$action = trim((string)($_POST['action'] ?? ''));

// Probabilistic cleanup (1 in 20 requests) of stale temp archive files (> 6 hours old)
if (is_dir(TMP_UPLOAD_DIR) && mt_rand(1, 20) === 1) {
    $now = time();
    foreach (@glob(TMP_UPLOAD_DIR . '/arc_*') ?: [] as $f) {
        if (is_file($f) && ($now - (int)@filemtime($f)) > 21600) {
            @unlink($f);
        }
    }
}

function _stage_archive_req_json(string $uClean, array $payload): string {
    if (!is_dir(TMP_UPLOAD_DIR)) {
        @mkdir(TMP_UPLOAD_DIR, 0770, true);
    }
    $tok = 'arc_req_' . $uClean . '_' . bin2hex(random_bytes(8)) . '.json';
    $dst = TMP_UPLOAD_DIR . DIRECTORY_SEPARATOR . $tok;
    $raw = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($raw === false || @file_put_contents($dst, $raw) === false) {
        api_json(['ok' => false, 'error' => 'Failed to stage archive request payload.'], 500);
    }
    @chmod($dst, 0640);
    return $tok;
}

if ($action === 'upload_temp') {
    if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        api_json(['ok' => false, 'error' => 'No file uploaded.'], 400);
    }
    $fsize = (int)($_FILES['file']['size'] ?? 0);
    if ($fsize <= 0 || $fsize > 250 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'Upload exceeds maximum temporary size limit (250 MB).'], 413);
    }
    $origName = basename((string)($_FILES['file']['name'] ?? 'upload.bin'));
    $low = strtolower($origName);
    $ext = 'bin';
    foreach (['tar.gz', 'tar.bz2', 'tar.xz', 'tar.zst', 'tgz', 'tbz2', 'txz', 'tzst', 'zip', '7z', 'rar', 'tar', 'gz', 'bz2', 'xz', 'zst'] as $cand) {
        if (str_ends_with($low, '.' . $cand)) {
            $ext = $cand;
            break;
        }
    }
    if ($ext === 'bin' && str_contains($low, '.')) {
        $rawExt = preg_replace('/[^a-z0-9]/', '', pathinfo($low, PATHINFO_EXTENSION));
        if ($rawExt !== '' && strlen($rawExt) <= 8) {
            $ext = $rawExt;
        }
    }
    if (!is_dir(TMP_UPLOAD_DIR)) {
        @mkdir(TMP_UPLOAD_DIR, 0770, true);
    }
    $userTemps = @glob(TMP_UPLOAD_DIR . '/arc_work_' . $uClean . '_*') ?: [];
    if (count($userTemps) >= 25) {
        usort($userTemps, fn($a, $b) => (@filemtime($a) ?: 0) <=> (@filemtime($b) ?: 0));
        while (count($userTemps) >= 25) {
            $old = array_shift($userTemps);
            if (is_string($old) && is_file($old)) {
                @unlink($old);
            }
        }
    }
    $tok = 'arc_work_' . $uClean . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $dst = TMP_UPLOAD_DIR . DIRECTORY_SEPARATOR . $tok;
    if (!move_uploaded_file((string)$_FILES['file']['tmp_name'], $dst)) {
        api_json(['ok' => false, 'error' => 'Failed to stage uploaded file.'], 500);
    }
    @chmod($dst, 0640);
    api_json(['ok' => true, 'share' => '__temp__', 'rel' => $tok, 'name' => $origName, 'size' => $fsize]);
}

switch ($action) {
    case 'status':
        [$rc, $out] = call_mgr(['--api-archive-status'], 30);
        break;

    case 'install':
        if (!$isAdmin) {
            api_json(['ok' => false, 'error' => 'Admin access required to install extra archive codecs.'], 403);
        }
        set_time_limit(600);
        [$rc, $out] = call_mgr(['--api-archive-install'], 600);
        break;

    case 'list':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $pw = (string)($_POST['password'] ?? '');
        $hint = (string)($_POST['name'] ?? '');
        [$rc, $out] = call_mgr(['--api-archive-list', $curUser, $share, $rel, $pw, $hint], 180);
        break;

    case 'preview':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $entry = (string)($_POST['entry'] ?? '');
        $pw = (string)($_POST['password'] ?? '');
        $hint = (string)($_POST['name'] ?? '');
        [$rc, $out] = call_mgr(['--api-archive-preview', $curUser, $share, $rel, $entry, $pw, $hint], 120);
        break;

    case 'extract_one':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $entry = (string)($_POST['entry'] ?? '');
        $pw = (string)($_POST['password'] ?? '');
        $hint = (string)($_POST['name'] ?? '');
        [$rc, $out] = call_mgr(['--api-archive-extract-one', $curUser, $share, $rel, $entry, $pw, $hint], 180);
        break;

    case 'extract':
        set_time_limit(600);
        $rawJson = (string)($_POST['payload'] ?? '{}');
        if (strlen($rawJson) > 2 * 1024 * 1024) { api_json(['ok' => false, 'error' => 'Payload exceeds 2 MB limit.'], 413); }
        $payload = json_decode($rawJson, true);
        if (!is_array($payload)) {
            api_json(['ok' => false, 'error' => 'Invalid JSON payload.'], 400);
        }
        $tok = _stage_archive_req_json($uClean, $payload);
        [$rc, $out] = call_mgr(['--api-archive-extract', $curUser, $tok], 600);
        break;

    case 'create':
        set_time_limit(600);
        $rawJson = (string)($_POST['payload'] ?? '{}');
        if (strlen($rawJson) > 2 * 1024 * 1024) { api_json(['ok' => false, 'error' => 'Payload exceeds 2 MB limit.'], 413); }
        $payload = json_decode($rawJson, true);
        if (!is_array($payload)) {
            api_json(['ok' => false, 'error' => 'Invalid JSON payload.'], 400);
        }
        $tok = _stage_archive_req_json($uClean, $payload);
        [$rc, $out] = call_mgr(['--api-archive-create', $curUser, $tok], 600);
        break;

    case 'add':
        set_time_limit(600);
        $rawJson = (string)($_POST['payload'] ?? '{}');
        if (strlen($rawJson) > 2 * 1024 * 1024) { api_json(['ok' => false, 'error' => 'Payload exceeds 2 MB limit.'], 413); }
        $payload = json_decode($rawJson, true);
        if (!is_array($payload)) {
            api_json(['ok' => false, 'error' => 'Invalid JSON payload.'], 400);
        }
        $tok = _stage_archive_req_json($uClean, $payload);
        [$rc, $out] = call_mgr(['--api-archive-add', $curUser, $tok], 600);
        break;

    case 'delete':
        set_time_limit(300);
        $rawJson = (string)($_POST['payload'] ?? '{}');
        if (strlen($rawJson) > 2 * 1024 * 1024) { api_json(['ok' => false, 'error' => 'Payload exceeds 2 MB limit.'], 413); }
        $payload = json_decode($rawJson, true);
        if (!is_array($payload)) {
            api_json(['ok' => false, 'error' => 'Invalid JSON payload.'], 400);
        }
        $tok = _stage_archive_req_json($uClean, $payload);
        [$rc, $out] = call_mgr(['--api-archive-delete', $curUser, $tok], 300);
        break;

    case 'test':
        set_time_limit(300);
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $pw = (string)($_POST['password'] ?? '');
        $hint = (string)($_POST['name'] ?? '');
        [$rc, $out] = call_mgr(['--api-archive-test', $curUser, $share, $rel, $pw, $hint], 300);
        break;

    case 'convert':
        set_time_limit(600);
        $rawJson = (string)($_POST['payload'] ?? '{}');
        if (strlen($rawJson) > 2 * 1024 * 1024) { api_json(['ok' => false, 'error' => 'Payload exceeds 2 MB limit.'], 413); }
        $payload = json_decode($rawJson, true);
        if (!is_array($payload)) {
            api_json(['ok' => false, 'error' => 'Invalid JSON payload.'], 400);
        }
        $tok = _stage_archive_req_json($uClean, $payload);
        [$rc, $out] = call_mgr(['--api-archive-convert', $curUser, $tok], 600);
        break;

    default:
        api_json(['ok' => false, 'error' => 'Unknown archive action.'], 400);
}

if ($rc !== 0) {
    api_json(['ok' => false, 'error' => trim($out) ?: 'Archive operation failed.'], 400);
}

$decoded = json_decode($out, true);
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid JSON returned by archive engine.'], 500);
}
api_json($decoded);
