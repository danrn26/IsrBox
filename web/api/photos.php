<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

// Stream cached WebP/JPEG/SVG thumbnail cleanly
if ($method === 'GET' && !empty($_GET['thumb'])) {
    $auth = api_require_auth();
    $curUser = $auth['user'];
    @session_write_close();

    $share = (string)($_GET['share'] ?? 'home');
    $rel = (string)($_GET['rel'] ?? '');
    $dim = (string)max(120, min(800, (int)($_GET['dim'] ?? 420)));
    if ($rel === '') {
        http_response_code(400);
        exit('Missing rel.');
    }

    [$rc, $out] = call_mgr(['--api-photos-thumb', $curUser, $share, $rel, $dim], 60);
    if ($rc !== 0) {
        http_response_code(404);
        exit('Thumbnail unavailable.');
    }
    $j = json_decode($out, true);
    if (!is_array($j) || empty($j['ok']) || empty($j['path'])) {
        http_response_code(404);
        exit('Thumbnail unavailable.');
    }

    $uClean = trim(preg_replace('/[^a-zA-Z0-9._-]/', '_', $curUser), '.-') ?: 'user';
    $allowedBase = realpath('/var/lib/isrbox-photos/' . $uClean . '/thumbs');
    $realPath = realpath((string)$j['path']);
    if (!$allowedBase || !$realPath || strpos($realPath, $allowedBase . DIRECTORY_SEPARATOR) !== 0 || !is_file($realPath)) {
        http_response_code(404);
        exit('Thumbnail missing.');
    }

    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    $fsize = (int)filesize($realPath);
    $fmtime = (int)filemtime($realPath);
    $etag = '"' . hash('sha1', $realPath . '|' . $fsize . '|' . $fmtime) . '"';
    header("Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox");
    header('X-Content-Type-Options: nosniff');
    header('ETag: ' . $etag);
    header('Cache-Control: private, max-age=86400');
    if (isset($_SERVER['HTTP_IF_NONE_MATCH']) && trim((string)$_SERVER['HTTP_IF_NONE_MATCH']) === $etag) {
        http_response_code(304);
        exit;
    }
    $mime = (string)($j['mime'] ?? 'image/webp');
    if ($mime === 'image/svg+xml') {
        $dest = strtolower((string)($_SERVER['HTTP_SEC_FETCH_DEST'] ?? ''));
        if ($dest !== 'image') {
            header('Content-Disposition: attachment; filename="image.svg"');
        }
    }
    header('Content-Type: ' . $mime);
    header('Content-Length: ' . (string)$fsize);
    readfile($realPath);
    exit;
}

api_require_post();
$auth = api_require_auth();
$curUser = $auth['user'];
if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

$uClean = trim(preg_replace('/[^a-zA-Z0-9._-]/', '_', $curUser), '.-') ?: 'user';
$action = trim((string)($_POST['action'] ?? ''));

function _decode_photos_payload(): array {
    $raw = (string)($_POST['payload'] ?? '{}');
    if (strlen($raw) > 2 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'Payload exceeds 2 MB limit.'], 413);
    }
    $payload = json_decode($raw, true);
    if (!is_array($payload)) {
        api_json(['ok' => false, 'error' => 'Invalid payload.'], 400);
    }
    return $payload;
}

function _stage_photos_payload(string $uClean, array $payload): array {
    if (!is_dir(TMP_UPLOAD_DIR)) {
        @mkdir(TMP_UPLOAD_DIR, 0770, true);
    }
    $tok = 'ph_req_' . $uClean . '_' . bin2hex(random_bytes(8)) . '.json';
    $dst = TMP_UPLOAD_DIR . DIRECTORY_SEPARATOR . $tok;
    $raw = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if ($raw === false || @file_put_contents($dst, $raw) === false) {
        api_json(['ok' => false, 'error' => 'Failed to stage photos request.'], 500);
    }
    @chmod($dst, 0640);
    return [$tok, $dst];
}

if ($action === 'upload') {
    if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        api_json(['ok' => false, 'error' => 'No photo uploaded.'], 400);
    }
    $fsize = (int)($_FILES['file']['size'] ?? 0);
    if ($fsize <= 0 || $fsize > 100 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'Photo exceeds 100 MB limit.'], 413);
    }
    $origName = basename((string)($_FILES['file']['name'] ?? 'photo.jpg'));
    $ext = strtolower(pathinfo($origName, PATHINFO_EXTENSION));
    $allowedExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'svg', 'avif'];
    if (!in_array($ext, $allowedExts, true)) {
        api_json(['ok' => false, 'error' => 'Unsupported image file type.'], 400);
    }
    $tmpFile = (string)$_FILES['file']['tmp_name'];
    if (function_exists('finfo_open')) {
        $fi = @finfo_open(FILEINFO_MIME_TYPE);
        $detMime = $fi ? (string)@finfo_file($fi, $tmpFile) : '';
        if ($fi) {
            @finfo_close($fi);
        }
        $allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/x-ms-bmp', 'image/tiff', 'image/avif', 'image/svg+xml', 'text/xml', 'application/xml', 'text/plain'];
        if ($detMime !== '' && !in_array($detMime, $allowedMimes, true)) {
            api_json(['ok' => false, 'error' => 'Uploaded file content is not a valid image.'], 400);
        }
    }
    if ($ext === 'svg') {
        $svgHead = (string)@file_get_contents($tmpFile, false, null, 0, 1024 * 1024);
        if (preg_match('/<\s*(?:script|foreignObject|iframe|object|embed)\b|on[a-z]+\s*=|javascript\s*:/i', $svgHead)) {
            api_json(['ok' => false, 'error' => 'Active script content inside SVG is forbidden.'], 400);
        }
    }
    if (!is_dir(TMP_UPLOAD_DIR)) {
        @mkdir(TMP_UPLOAD_DIR, 0770, true);
    }
    $tok = 'ph_up_' . $uClean . '_' . bin2hex(random_bytes(8)) . '.' . $ext;
    $dst = TMP_UPLOAD_DIR . DIRECTORY_SEPARATOR . $tok;
    if (!move_uploaded_file($tmpFile, $dst)) {
        api_json(['ok' => false, 'error' => 'Failed to stage uploaded photo.'], 500);
    }
    @chmod($dst, 0640);
    $share = (string)($_POST['share'] ?? 'home');
    $dir = (string)($_POST['dir'] ?? '');
    try {
        [$rc, $out] = call_mgr(['--api-photos-upload', $curUser, $share, $dir, $tok, $origName], 120);
    } finally {
        if (is_file($dst)) {
            @unlink($dst);
        }
    }
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => trim($out) ?: 'Failed to save uploaded photo.'], 400);
    }
    $dec = json_decode($out, true);
    api_json(is_array($dec) ? $dec : ['ok' => true]);
}

$stagedPath = '';
try {
    switch ($action) {
        case 'scan':
            $shareFilter = (string)($_POST['share'] ?? '');
            [$rc, $out] = call_mgr(['--api-photos-scan', $curUser, $shareFilter], 180);
            break;

        case 'meta':
            $op = trim((string)($_POST['op'] ?? ''));
            [$tok, $stagedPath] = _stage_photos_payload($uClean, _decode_photos_payload());
            [$rc, $out] = call_mgr(['--api-photos-meta', $curUser, $op, $tok], 60);
            break;

        case 'rotate':
            $share = (string)($_POST['share'] ?? 'home');
            $rel = (string)($_POST['rel'] ?? '');
            $deg = (string)((int)($_POST['degrees'] ?? 90));
            [$rc, $out] = call_mgr(['--api-photos-rotate', $curUser, $share, $rel, $deg], 120);
            break;

        case 'rename':
            $share = (string)($_POST['share'] ?? 'home');
            $rel = (string)($_POST['rel'] ?? '');
            $newName = (string)($_POST['new_name'] ?? '');
            [$rc, $out] = call_mgr(['--api-photos-rename', $curUser, $share, $rel, $newName], 60);
            break;

        case 'move':
            [$tok, $stagedPath] = _stage_photos_payload($uClean, _decode_photos_payload());
            [$rc, $out] = call_mgr(['--api-photos-move', $curUser, $tok], 300);
            break;

        case 'delete':
            [$tok, $stagedPath] = _stage_photos_payload($uClean, _decode_photos_payload());
            [$rc, $out] = call_mgr(['--api-photos-delete', $curUser, $tok], 180);
            break;

        case 'duplicates':
            $shareFilter = (string)($_POST['share'] ?? '');
            [$rc, $out] = call_mgr(['--api-photos-duplicates', $curUser, $shareFilter], 300);
            break;

        case 'organize':
            [$tok, $stagedPath] = _stage_photos_payload($uClean, _decode_photos_payload());
            [$rc, $out] = call_mgr(['--api-photos-organize', $curUser, $tok], 300);
            break;

        case 'geocode':
            $lat = (string)($_POST['lat'] ?? '');
            $lon = (string)($_POST['lon'] ?? '');
            $lang = (string)($_POST['lang'] ?? 'fr');
            [$rc, $out] = call_mgr(['--api-photos-geocode', $lat, $lon, $lang], 15);
            break;

        default:
            api_json(['ok' => false, 'error' => 'Unknown photos action.'], 400);
    }
} finally {
    if ($stagedPath !== '' && is_file($stagedPath)) {
        @unlink($stagedPath);
    }
}

if ($rc !== 0) {
    api_json(['ok' => false, 'error' => trim($out) ?: 'Photos operation failed.'], 400);
}
$decoded = json_decode($out, true);
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid JSON returned by photos engine.'], 500);
}
api_json($decoded);
