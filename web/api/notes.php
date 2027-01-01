<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

$ctx = api_require_auth();
$cur_user = $ctx['user'];
if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

// GET attachment inline image preview or download
if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['att_note_id'], $_GET['att_id'])) {
    $nid = (int)$_GET['att_note_id'];
    $aid = preg_replace('/[^a-fA-F0-9]/', '', (string)$_GET['att_id']);
    if ($nid <= 0 || $aid === '') {
        http_response_code(400);
        exit('Invalid attachment request.');
    }
    [$rc, $out] = call_mgr(['--api-notes-att-download', $cur_user, (string)$nid, $aid], 20);
    $meta = json_decode($out, true);
    $staged = ($rc === 0 && is_array($meta)) ? api_assert_staged_in_tmp((string)($meta['path'] ?? '')) : null;
    if ($staged === null) {
        http_response_code(404);
        exit('Attachment not found.');
    }
    register_shutdown_function(function () use ($staged) {
        if (is_file($staged)) @unlink($staged);
    });
    while (ob_get_level() > 0) { @ob_end_clean(); }
    $mime = (string)($meta['mime'] ?? 'application/octet-stream');
    $isImg = !empty($meta['is_image']) && !isset($_GET['download']);
    $fname = str_replace(['"', "\r", "\n"], '', (string)($meta['name'] ?? 'file'));
    header('X-Content-Type-Options: nosniff');
    header('Content-Type: ' . ($isImg ? $mime : 'application/octet-stream'));
    header('Cache-Control: private, max-age=300');
    header('Content-Disposition: ' . ($isImg ? 'inline' : 'attachment') . '; filename="' . $fname . '"');
    header('Content-Length: ' . (int)($meta['size'] ?? filesize($staged)));
    readfile($staged);
    exit;
}

api_require_post();
$action = trim((string)($_POST['action'] ?? ''));

switch ($action) {
    case 'workspace': {
        [$rc, $out] = call_mgr(['--api-notes-workspace', $cur_user], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'stickies': {
        [$rc, $out] = call_mgr(['--api-notes-stickies', $cur_user], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true, 'stickies' => []]);
    }
    case 'nb_save': {
        $payload = json_encode([
            'id' => (int)($_POST['id'] ?? 0),
            'name' => trim((string)($_POST['name'] ?? '')),
            'color' => trim((string)($_POST['color'] ?? '#38bdf8')),
            'icon' => trim((string)($_POST['icon'] ?? '📒')),
        ], JSON_UNESCAPED_UNICODE);
        [$rc, $out] = call_mgr(['--api-notes-nb-save', $cur_user, $payload], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'nb_del': {
        $id = (int)($_POST['id'] ?? 0);
        [$rc, $out] = call_mgr(['--api-notes-nb-del', $cur_user, (string)$id], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }
    case 'save': {
        $rawJson = (string)($_POST['payload'] ?? '');
        if ($rawJson !== '' && json_decode($rawJson, true) !== null) {
            $payload = $rawJson;
        } else {
            $chkRaw = (string)($_POST['checklist'] ?? '[]');
            $tagsRaw = (string)($_POST['tags'] ?? '[]');
            $payload = json_encode([
                'id' => (int)($_POST['id'] ?? 0),
                'notebook_id' => (int)($_POST['notebook_id'] ?? 0),
                'title' => (string)($_POST['title'] ?? ''),
                'kind' => (string)($_POST['kind'] ?? 'note'),
                'content_md' => (string)($_POST['content_md'] ?? ''),
                'checklist' => json_decode($chkRaw, true) ?: [],
                'color' => (string)($_POST['color'] ?? 'default'),
                'tags' => json_decode($tagsRaw, true) ?: [],
                'pinned' => !empty($_POST['pinned']) && $_POST['pinned'] !== '0',
                'desktop_sticky' => !empty($_POST['desktop_sticky']) && $_POST['desktop_sticky'] !== '0',
                'remind_at' => trim((string)($_POST['remind_at'] ?? '')),
            ], JSON_UNESCAPED_UNICODE);
        }
        [$rc, $out] = call_mgr(['--api-notes-save', $cur_user, $payload], 20);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'check_toggle': {
        $nid = (int)($_POST['note_id'] ?? 0);
        $idx = (int)($_POST['idx'] ?? -1);
        [$rc, $out] = call_mgr(['--api-notes-check-toggle', $cur_user, (string)$nid, (string)$idx], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'sticky_pos': {
        $nid = (int)($_POST['note_id'] ?? 0);
        $x = (int)($_POST['x'] ?? 0);
        $y = (int)($_POST['y'] ?? 0);
        $w = (int)($_POST['w'] ?? 270);
        $h = (int)($_POST['h'] ?? 250);
        [$rc, $out] = call_mgr(['--api-notes-sticky-pos', $cur_user, (string)$nid, (string)$x, (string)$y, (string)$w, (string)$h], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }
    case 'note_action': {
        $nid = (int)($_POST['note_id'] ?? 0);
        $op = trim((string)($_POST['op'] ?? ''));
        [$rc, $out] = call_mgr(['--api-notes-action', $cur_user, (string)$nid, $op], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }
    case 'share': {
        $nid = (int)($_POST['note_id'] ?? 0);
        $sharesJson = (string)($_POST['shares'] ?? '[]');
        [$rc, $out] = call_mgr(['--api-notes-share', $cur_user, (string)$nid, $sharesJson], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'att_add': {
        $nid = (int)($_POST['note_id'] ?? 0);
        if ($nid <= 0 || empty($_FILES['file']) || !is_uploaded_file($_FILES['file']['tmp_name'])) {
            api_json(['ok' => false, 'error' => 'Fichier ou note invalide.']);
        }
        $sz = (int)($_FILES['file']['size'] ?? 0);
        if ($sz <= 0 || $sz > 15 * 1024 * 1024) {
            api_json(['ok' => false, 'error' => 'Fichier trop volumineux (max 15 Mo).']);
        }
        $stagedPath = TMP_UPLOAD_DIR . '/noteup_' . bin2hex(random_bytes(10));
        if (!@move_uploaded_file($_FILES['file']['tmp_name'], $stagedPath)) {
            api_json(['ok' => false, 'error' => 'Échec réception du fichier.']);
        }
        @chmod($stagedPath, 0640);
        $attName = (string)($_FILES['file']['name'] ?? 'file');
        $attMime = (string)($_FILES['file']['type'] ?? '');
        try {
            [$rc, $out] = call_mgr(['--api-notes-att-add', $cur_user, (string)$nid, $stagedPath, $attName, $attMime], 25);
            if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
            api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
        } finally {
            if (is_file($stagedPath)) @unlink($stagedPath);
        }
    }
    case 'att_del': {
        $nid = (int)($_POST['note_id'] ?? 0);
        $aid = preg_replace('/[^a-fA-F0-9]/', '', (string)($_POST['att_id'] ?? ''));
        [$rc, $out] = call_mgr(['--api-notes-att-del', $cur_user, (string)$nid, $aid], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }
    case 'reminders': {
        [$rc, $out] = call_mgr(['--api-notes-reminders', $cur_user], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true, 'reminders' => []]);
    }
    case 'export_md': {
        $nid = (int)($_POST['note_id'] ?? 0);
        $share = trim((string)($_POST['share'] ?? 'home')) ?: 'home';
        $dir = trim((string)($_POST['dir'] ?? 'Notes'));
        [$rc, $out] = call_mgr(['--api-notes-export-md', $cur_user, (string)$nid, $share, $dir], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    default:
        api_json(['ok' => false, 'error' => 'Action inconnue']);
}
