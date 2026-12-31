<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

api_require_post();
$ctx = api_require_auth();
$cur_user = $ctx['user'];
$act = trim((string)($_POST['action'] ?? ''));

if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

function clean_str(mixed $v, int $maxLen = 512): string {
    $s = trim((string)$v);
    if ($s === '' || str_contains($s, "\0")) {
        return '';
    }
    return mb_substr($s, 0, $maxLen);
}

function decode_mgr_json(string $raw): array {
    $decoded = json_decode($raw, true);
    return is_array($decoded) ? $decoded : [];
}

if ($act === 'ajax_upload') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $pt = clean_str($_POST['path'] ?? '', 512);
    $fallbackName = basename((string)($_FILES['file']['name'] ?? 'upload.bin'));
    $rel_target = clean_str($_POST['rel_file_path'] ?? $fallbackName, 512) ?: $fallbackName;

    if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        $errCode = (int)($_FILES['file']['error'] ?? -1);
        api_json(['ok' => false, 'error' => "Upload error (code $errCode)"]);
    }
    if (!is_dir(TMP_UPLOAD_DIR) && !@mkdir(TMP_UPLOAD_DIR, 0770, true)) {
        api_json(['ok' => false, 'error' => 'Cannot prepare temporary upload storage.'], 500);
    }
    @chmod(TMP_UPLOAD_DIR, 0770);
    $staged = TMP_UPLOAD_DIR . '/up_' . bin2hex(random_bytes(12));
    if (!@move_uploaded_file($_FILES['file']['tmp_name'], $staged)) {
        api_json(['ok' => false, 'error' => 'Cannot save temporary uploaded file.'], 500);
    }
    @chmod($staged, 0600);
    try {
        [$rc, $msg] = call_mgr(['--api-files-upload', $cur_user, $sh, $pt, $rel_target, $staged]);
    } finally {
        if (is_file($staged)) {
            @unlink($staged);
        }
    }
    api_json(['ok' => $rc === 0, 'error' => $rc === 0 ? '' : $msg]);
} elseif ($act === 'ajax_mkdir') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $pt = clean_str($_POST['path'] ?? '', 512);
    $folder = clean_str($_POST['folder_name'] ?? '', 255);
    if ($folder === '') {
        api_json(['ok' => false, 'error' => 'Invalid folder name.']);
    }
    [$rc, $msg] = call_mgr(['--api-files-mkdir', $cur_user, $sh, $pt, $folder]);
    api_json(['ok' => $rc === 0, 'error' => $rc === 0 ? '' : $msg]);
} elseif ($act === 'ajax_rename') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $itemRel = clean_str($_POST['item_rel'] ?? '', 512);
    $newName = clean_str($_POST['new_name'] ?? '', 255);
    if ($itemRel === '' || $newName === '') {
        api_json(['ok' => false, 'error' => 'Invalid rename parameters.']);
    }
    [$rc, $msg] = call_mgr(['--api-files-rename', $cur_user, $sh, $itemRel, $newName]);
    api_json(['ok' => $rc === 0, 'error' => $rc === 0 ? '' : $msg]);
} elseif ($act === 'ajax_paste') {
    $rawMode = strtolower(trim((string)($_POST['cb_mode'] ?? 'copy')));
    $mode = ($rawMode === 'cut' || $rawMode === 'move') ? 'cut' : 'copy';
    $srcSh = clean_str($_POST['src_share'] ?? 'home', 64) ?: 'home';
    $srcRel = clean_str($_POST['src_rel'] ?? '', 512);
    $dstSh = clean_str($_POST['dst_share'] ?? 'home', 64) ?: 'home';
    $dstPath = clean_str($_POST['dst_path'] ?? '', 512);
    if ($srcRel === '') {
        api_json(['ok' => false, 'error' => 'Missing source path.']);
    }
    [$rc, $msg] = call_mgr(['--api-files-paste', $cur_user, $mode, $srcSh, $srcRel, $dstSh, $dstPath]);
    api_json(['ok' => $rc === 0, 'error' => $rc === 0 ? '' : $msg]);
} elseif ($act === 'ajax_delete') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $itemRel = clean_str($_POST['item_rel'] ?? '', 512);
    if ($itemRel === '') {
        api_json(['ok' => false, 'error' => 'Missing item path.']);
    }
    [$rc, $msg] = call_mgr(['--api-files-delete', $cur_user, $sh, $itemRel]);
    api_json(['ok' => $rc === 0, 'error' => $rc === 0 ? '' : $msg]);
} elseif ($act === 'ajax_change_own_pass') {
    if (api_rate_limit('chgpass', $cur_user, 6, 900, 'check')) {
        api_json(['ok' => false, 'error' => 'Too many password change attempts. Please wait 15 minutes.'], 429);
    }
    $oldP = (string)($_POST['old_pass'] ?? '');
    $newP = (string)($_POST['new_pass'] ?? '');
    $cnfP = (string)($_POST['confirm_pass'] ?? '');
    if (strlen($newP) < 6 || $newP !== $cnfP) {
        api_json(['ok' => false, 'error' => 'Password must be at least 6 characters and match confirmation.']);
    }
    [$rc, $msg] = call_mgr(['--api-user-passwd', $cur_user, $oldP, $newP]);
    if ($rc === 0) {
        api_rate_limit('chgpass', $cur_user, 6, 900, 'clear');
        api_start_session(false);
        @session_regenerate_id(true);
        @session_write_close();
    } else {
        api_rate_limit('chgpass', $cur_user, 6, 900, 'fail');
        usleep(350000);
    }
    api_json(['ok' => $rc === 0, 'error' => $rc === 0 ? '' : $msg]);
} elseif ($act === 'ajax_read_file') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $itemRel = clean_str($_POST['item_rel'] ?? '', 512);
    if ($itemRel === '') {
        api_json(['ok' => false, 'error' => 'Missing file path.']);
    }
    [$rc, $out] = call_mgr(['--api-files-read', $cur_user, $sh, $itemRel]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = decode_mgr_json($out);
    $decoded['ok'] = true;
    api_json($decoded);
} elseif ($act === 'ajax_write_file') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $itemRel = clean_str($_POST['item_rel'] ?? '', 512);
    if ($itemRel === '') {
        api_json(['ok' => false, 'error' => 'Missing file path.']);
    }
    $rawContent = (string)($_POST['content'] ?? '');
    if (strlen($rawContent) > 5 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'Text file exceeds 5 MB limit.'], 413);
    }
    $b64 = base64_encode($rawContent);
    [$rc, $out] = call_mgr(['--api-files-write', $cur_user, $sh, $itemRel, $b64]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = decode_mgr_json($out);
    $decoded['ok'] = true;
    api_json($decoded);
} elseif ($act === 'ajax_epub_read') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $itemRel = clean_str($_POST['item_rel'] ?? '', 512);
    [$rc, $out] = call_mgr(['--api-epub-read', $cur_user, $sh, $itemRel]);
    api_json($rc === 0 ? array_merge(['ok' => true], decode_mgr_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'ajax_epub_save') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $itemRel = clean_str($_POST['item_rel'] ?? '', 512);
    $payload = (string)($_POST['payload'] ?? '{}');
    if (strlen($payload) > 20 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'EPUB payload exceeds 20 MB limit.'], 413);
    }
    [$rc, $out] = call_mgr(['--api-epub-save', $cur_user, $sh, $itemRel, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], decode_mgr_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'ajax_epub_convert') {
    $sh = clean_str($_POST['share'] ?? 'home', 64) ?: 'home';
    $relDir = clean_str($_POST['rel_dir'] ?? '', 512);
    $baseName = clean_str($_POST['base_name'] ?? 'book', 200) ?: 'book';
    $fmtRaw = strtolower(clean_str($_POST['out_fmt'] ?? 'docx', 16));
    $allowedFmt = ['docx', 'mobi', 'azw3', 'rtf', 'odt', 'pdf'];
    if (!in_array($fmtRaw, $allowedFmt, true)) {
        api_json(['ok' => false, 'error' => "Unsupported export format: $fmtRaw"], 400);
    }
    $outFmt = $fmtRaw;
    $payload = (string)($_POST['payload'] ?? '{}');
    if (strlen($payload) > 20 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'EPUB payload exceeds 20 MB limit.'], 413);
    }
    [$rc, $out] = call_mgr([
        '--api-epub-convert', $cur_user, $sh, $relDir, $baseName, $outFmt, $payload
    ]);
    api_json($rc === 0 ? array_merge(['ok' => true], decode_mgr_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'ajax_epub_import') {
    if (empty($_FILES['file']) || ($_FILES['file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        api_json(['ok' => false, 'error' => 'Upload error']);
    }
    if ((int)($_FILES['file']['size'] ?? 0) > 50 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'Import file exceeds 50 MB limit.'], 413);
    }
    if (!is_dir(TMP_UPLOAD_DIR) && !@mkdir(TMP_UPLOAD_DIR, 0770, true)) {
        api_json(['ok' => false, 'error' => 'Cannot create temp dir']);
    }
    @chmod(TMP_UPLOAD_DIR, 0770);
    $staged = TMP_UPLOAD_DIR . '/imp_' . bin2hex(random_bytes(10));
    if (!@move_uploaded_file($_FILES['file']['tmp_name'], $staged)) {
        api_json(['ok' => false, 'error' => 'Cannot write temp file']);
    }
    @chmod($staged, 0600);
    $origName = clean_str(basename((string)($_FILES['file']['name'] ?? 'import.bin')), 255) ?: 'import.bin';
    try {
        [$rc, $out] = call_mgr(['--api-epub-import', $cur_user, $staged, $origName]);
    } finally {
        if (is_file($staged)) {
            @unlink($staged);
        }
    }
    api_json($rc === 0 ? array_merge(['ok' => true], decode_mgr_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'ajax_wg_my_config') {
    [$rc, $out] = call_mgr(['--api-wg-user-config', $cur_user]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = decode_mgr_json($out);
    $decoded['ok'] = true;
    api_json($decoded);
} elseif ($act === 'ajax_store_get') {
    [$rc, $out] = call_mgr(['--api-store-user-get', $cur_user]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = decode_mgr_json($out);
    $decoded['ok'] = true;
    api_json($decoded);
} elseif ($act === 'ajax_store_toggle') {
    $appId = strtolower(clean_str($_POST['app_id'] ?? '', 32));
    $pin = in_array(strtolower(trim((string)($_POST['pin'] ?? '1'))), ['1', 'true', 'yes', 'on'], true) ? '1' : '0';
    if ($appId === '' || !preg_match('/^[a-z0-9_-]{1,32}$/', $appId)) {
        api_json(['ok' => false, 'error' => 'Invalid application ID.']);
    }
    [$rc, $out] = call_mgr(['--api-store-user-toggle', $cur_user, $appId, $pin]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = decode_mgr_json($out);
    $decoded['ok'] = true;
    api_json($decoded);
}

api_json(['ok' => false, 'error' => 'Unknown desktop action.'], 400);
