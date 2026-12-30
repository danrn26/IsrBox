<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

// Download a freshly exported temporary PDF (when user clicks "Download to PC")
if ($method === 'GET' && !empty($_GET['download_temp'])) {
    $auth = api_require_auth();
    $curUser = $auth['user'];
    @session_write_close();

    $uClean = preg_replace('/[^a-zA-Z0-9._-]/', '_', $curUser);
    $tok = (string)$_GET['download_temp'];
    if (!preg_match('/^pdf_out_' . preg_quote($uClean, '/') . '_[a-f0-9]{16}\.pdf$/', $tok)) {
        api_json(['ok' => false, 'error' => 'Invalid download token.'], 400);
    }
    $baseReal = realpath(TMP_UPLOAD_DIR);
    $full = $baseReal ? realpath($baseReal . DIRECTORY_SEPARATOR . $tok) : false;
    if (!$baseReal || !$full || strpos($full, $baseReal . DIRECTORY_SEPARATOR) !== 0 || !is_file($full)) {
        api_json(['ok' => false, 'error' => 'Exported PDF not found or expired.'], 404);
    }
    $dlName = preg_replace('/[^a-zA-Z0-9._ -]/', '_', basename((string)($_GET['name'] ?? 'document.pdf')));
    if ($dlName === '' || !preg_match('/\.pdf$/i', $dlName)) {
        $dlName = ($dlName !== '' ? $dlName : 'document') . '.pdf';
    }
    ignore_user_abort(true);
    register_shutdown_function(function() use ($full) {
        if (is_file($full)) {
            @unlink($full);
        }
    });
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: application/pdf');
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

// Probabilistic cleanup (1 in 20 requests) of stale temp PDFs (> 6 hours old)
if (is_dir(TMP_UPLOAD_DIR) && mt_rand(1, 20) === 1) {
    $now = time();
    foreach (@glob(TMP_UPLOAD_DIR . '/pdf_*') ?: [] as $f) {
        if (is_file($f) && ($now - (int)@filemtime($f)) > 21600) {
            @unlink($f);
        }
    }
}

if ($action === 'upload_temp') {
    if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        api_json(['ok' => false, 'error' => 'No PDF file uploaded.'], 400);
    }
    $fsize = (int)($_FILES['file']['size'] ?? 0);
    if ($fsize <= 0 || $fsize > 100 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'PDF upload exceeds maximum size limit (100 MB).'], 413);
    }
    $origName = basename((string)($_FILES['file']['name'] ?? 'document.pdf'));
    $tmpPath = (string)$_FILES['file']['tmp_name'];
    $head = @file_get_contents($tmpPath, false, null, 0, 5);
    if ($head !== '%PDF-') {
        api_json(['ok' => false, 'error' => 'Invalid PDF file (missing %PDF header).'], 400);
    }
    if (!is_dir(TMP_UPLOAD_DIR)) {
        @mkdir(TMP_UPLOAD_DIR, 0770, true);
    }
    // Limit active temporary PDF files per user to prevent disk exhaustion
    $userTemps = @glob(TMP_UPLOAD_DIR . '/pdf_work_' . $uClean . '_*.pdf') ?: [];
    if (count($userTemps) >= 15) {
        usort($userTemps, fn($a, $b) => (@filemtime($a) ?: 0) <=> (@filemtime($b) ?: 0));
        while (count($userTemps) >= 15) {
            $old = array_shift($userTemps);
            if (is_string($old) && is_file($old)) {
                @unlink($old);
            }
        }
    }
    $tok = 'pdf_work_' . $uClean . '_' . bin2hex(random_bytes(8)) . '.pdf';
    $dst = TMP_UPLOAD_DIR . DIRECTORY_SEPARATOR . $tok;
    if (!move_uploaded_file($tmpPath, $dst)) {
        api_json(['ok' => false, 'error' => 'Failed to stage uploaded PDF.'], 500);
    }
    @chmod($dst, 0640);
    api_json(['ok' => true, 'share' => '__temp__', 'rel' => $tok, 'name' => $origName]);
}

switch ($action) {
    case 'status':
        [$rc, $out] = call_mgr(['--api-pdf-status'], 30);
        break;

    case 'install':
        if (!$isAdmin) {
            api_json(['ok' => false, 'error' => 'Admin access required to install PDF engine.'], 403);
        }
        set_time_limit(600);
        [$rc, $out] = call_mgr(['--api-pdf-install'], 600);
        break;

    case 'info':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $pw = (string)($_POST['password'] ?? '');
        [$rc, $out] = call_mgr(['--api-pdf-info', $curUser, $share, $rel, $pw], 120);
        break;

    case 'render_page':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $pageIdx = (string)max(0, (int)($_POST['page'] ?? 0));
        $dpi = (string)max(72, min(300, (int)($_POST['dpi'] ?? 150)));
        $pw = (string)($_POST['password'] ?? '');
        $extraRot = (string)((int)($_POST['extra_rot'] ?? 0));
        [$rc, $out] = call_mgr(['--api-pdf-render', $curUser, $share, $rel, $pageIdx, $dpi, $pw, $extraRot], 90);
        break;

    case 'extract_text':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $pageRaw = isset($_POST['page']) ? (string)$_POST['page'] : '';
        $pw = (string)($_POST['password'] ?? '');
        [$rc, $out] = call_mgr(['--api-pdf-text', $curUser, $share, $rel, $pageRaw, $pw], 90);
        break;

    case 'search':
        $share = (string)($_POST['share'] ?? '');
        $rel = (string)($_POST['rel'] ?? '');
        $query = (string)($_POST['query'] ?? '');
        $pw = (string)($_POST['password'] ?? '');
        [$rc, $out] = call_mgr(['--api-pdf-search', $curUser, $share, $rel, $query, $pw], 90);
        break;

    case 'save':
        $srcShare = (string)($_POST['src_share'] ?? '');
        $srcRel = (string)($_POST['src_rel'] ?? '');
        $dstShare = (string)($_POST['dst_share'] ?? '');
        $dstRel = (string)($_POST['dst_rel'] ?? '');
        $opsJson = (string)($_POST['ops_json'] ?? '{}');
        if (strlen($opsJson) > 10 * 1024 * 1024) {
            api_json(['ok' => false, 'error' => 'PDF operations payload exceeds 10 MB limit.'], 413);
        }
        $pw = (string)($_POST['password'] ?? '');
        if (!is_dir(TMP_UPLOAD_DIR)) {
            @mkdir(TMP_UPLOAD_DIR, 0770, true);
        }
        $opsTok = 'pdf_ops_' . $uClean . '_' . bin2hex(random_bytes(8)) . '.json';
        $opsPath = TMP_UPLOAD_DIR . DIRECTORY_SEPARATOR . $opsTok;
        if (file_put_contents($opsPath, $opsJson) === false) {
            api_json(['ok' => false, 'error' => 'Failed to stage PDF operations payload.'], 500);
        }
        @chmod($opsPath, 0640);
        set_time_limit(300);
        [$rc, $out] = call_mgr(['--api-pdf-save', $curUser, $srcShare, $srcRel, $dstShare, $dstRel, $opsTok, $pw], 300);
        if (is_file($opsPath)) {
            @unlink($opsPath);
        }
        break;

    case 'create':
        $dstShare = (string)($_POST['dst_share'] ?? 'home');
        $dstRel = (string)($_POST['dst_rel'] ?? 'Documents/document.pdf');
        $size = (string)($_POST['size'] ?? 'A4');
        $orient = (string)($_POST['orientation'] ?? 'portrait');
        $pages = (string)max(1, min(100, (int)($_POST['pages'] ?? 1)));
        [$rc, $out] = call_mgr(['--api-pdf-create', $curUser, $dstShare, $dstRel, $size, $orient, $pages], 60);
        break;

    case 'merge':
        $sourcesJson = (string)($_POST['sources_json'] ?? '[]');
        $dstShare = (string)($_POST['dst_share'] ?? 'home');
        $dstRel = (string)($_POST['dst_rel'] ?? 'Documents/merged.pdf');
        set_time_limit(240);
        [$rc, $out] = call_mgr(['--api-pdf-merge', $curUser, $sourcesJson, $dstShare, $dstRel], 240);
        break;

    case 'split':
        $srcShare = (string)($_POST['src_share'] ?? '');
        $srcRel = (string)($_POST['src_rel'] ?? '');
        $dstShare = (string)($_POST['dst_share'] ?? 'home');
        $dstDir = (string)($_POST['dst_dir'] ?? 'Documents');
        $baseName = (string)($_POST['base_name'] ?? 'split');
        $ranges = (string)($_POST['ranges'] ?? 'all');
        $pw = (string)($_POST['password'] ?? '');
        set_time_limit(240);
        [$rc, $out] = call_mgr(['--api-pdf-split', $curUser, $srcShare, $srcRel, $dstShare, $dstDir, $baseName, $ranges, $pw], 240);
        break;

    case 'images_to_pdf':
        $sourcesJson = (string)($_POST['sources_json'] ?? '[]');
        $dstShare = (string)($_POST['dst_share'] ?? 'home');
        $dstRel = (string)($_POST['dst_rel'] ?? 'Documents/images.pdf');
        $pageMode = (string)($_POST['page_mode'] ?? 'fit');
        set_time_limit(240);
        [$rc, $out] = call_mgr(['--api-pdf-images-to-pdf', $curUser, $sourcesJson, $dstShare, $dstRel, $pageMode], 240);
        break;

    case 'to_images':
        $srcShare = (string)($_POST['src_share'] ?? '');
        $srcRel = (string)($_POST['src_rel'] ?? '');
        $dstShare = (string)($_POST['dst_share'] ?? 'home');
        $dstDir = (string)($_POST['dst_dir'] ?? 'Pictures');
        $baseName = (string)($_POST['base_name'] ?? 'page');
        $fmt = (string)($_POST['fmt'] ?? 'png');
        $dpi = (string)max(72, min(300, (int)($_POST['dpi'] ?? 150)));
        $pagesSpec = (string)($_POST['pages'] ?? 'all');
        $pw = (string)($_POST['password'] ?? '');
        set_time_limit(240);
        [$rc, $out] = call_mgr(['--api-pdf-to-images', $curUser, $srcShare, $srcRel, $dstShare, $dstDir, $baseName, $fmt, $dpi, $pagesSpec, $pw], 240);
        break;

    case 'compress':
        $srcShare = (string)($_POST['src_share'] ?? '');
        $srcRel = (string)($_POST['src_rel'] ?? '');
        $dstShare = (string)($_POST['dst_share'] ?? 'home');
        $dstRel = (string)($_POST['dst_rel'] ?? '');
        $preset = (string)($_POST['preset'] ?? 'ebook');
        $pw = (string)($_POST['password'] ?? '');
        set_time_limit(240);
        [$rc, $out] = call_mgr(['--api-pdf-compress', $curUser, $srcShare, $srcRel, $dstShare, $dstRel, $preset, $pw], 240);
        break;

    default:
        api_json(['ok' => false, 'error' => 'Unknown PDF action.'], 400);
}

$decoded = json_decode($out, true);
if ($rc !== 0) {
    $errMsg = (is_array($decoded) && !empty($decoded['error'])) ? (string)$decoded['error'] : ($out ?: 'PDF backend error.');
    api_json(['ok' => false, 'error' => $errMsg], 200);
}
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid response from PDF engine.'], 500);
}
if (!array_key_exists('ok', $decoded)) {
    $decoded['ok'] = true;
}
api_json($decoded);
