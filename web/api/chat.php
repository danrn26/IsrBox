<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

$ctx = api_require_auth();
$cur_user = $ctx['user'];
if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

// GET attachment download / inline image preview
if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['att_msg_id'])) {
    $mid = (int)$_GET['att_msg_id'];
    if ($mid <= 0) {
        http_response_code(400);
        exit('Invalid message ID.');
    }
    [$rc, $out] = call_mgr(['--api-chat-att-download', $cur_user, (string)$mid], 20);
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
    case 'directory': {
        [$rc, $out] = call_mgr(['--api-chat-directory', $cur_user], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'rooms': {
        [$rc, $out] = call_mgr(['--api-chat-rooms', $cur_user], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'unread': {
        [$rc, $out] = call_mgr(['--api-chat-unread', $cur_user], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true, 'total_unread' => 0]);
    }
    case 'create_dm': {
        $target = trim((string)($_POST['target'] ?? ''));
        $peerId = (int)($_POST['peer_id'] ?? 0);
        [$rc, $out] = call_mgr(['--api-chat-create-dm', $cur_user, $target, (string)$peerId], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'create_group': {
        $name = trim((string)($_POST['name'] ?? ''));
        $desc = trim((string)($_POST['description'] ?? ''));
        $sg = trim((string)($_POST['samba_group'] ?? ''));
        $rawMems = $_POST['members'] ?? '[]';
        if (is_array($rawMems)) {
            $memsJson = json_encode(array_values($rawMems), JSON_UNESCAPED_UNICODE);
        } else {
            $memsJson = (string)$rawMems;
        }
        $payload = json_encode([
            'name' => $name,
            'description' => $desc,
            'samba_group' => $sg,
            'members' => json_decode($memsJson, true) ?: [],
        ], JSON_UNESCAPED_UNICODE);
        [$rc, $out] = call_mgr(['--api-chat-create-group', $cur_user, $payload], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'messages': {
        $roomId = (int)($_POST['room_id'] ?? 0);
        $afterId = (int)($_POST['after_id'] ?? 0);
        $limit = max(10, min(200, (int)($_POST['limit'] ?? 80)));
        $query = trim((string)($_POST['query'] ?? ''));
        [$rc, $out] = call_mgr(['--api-chat-messages', $cur_user, (string)$roomId, (string)$afterId, (string)$limit, $query], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'send': {
        $roomId = (int)($_POST['room_id'] ?? 0);
        $body = (string)($_POST['body'] ?? '');
        $replyTo = (int)($_POST['reply_to_id'] ?? 0);
        $shareKey = trim((string)($_POST['share_key'] ?? ''));
        $shareRel = trim((string)($_POST['share_rel'] ?? ''));
        $stagedPath = '';
        $attName = '';
        $attMime = '';
        if (!empty($_FILES['file']) && is_uploaded_file($_FILES['file']['tmp_name'])) {
            $sz = (int)($_FILES['file']['size'] ?? 0);
            if ($sz > 25 * 1024 * 1024) {
                api_json(['ok' => false, 'error' => 'Fichier trop volumineux (max 25 Mo).']);
            }
            $stagedPath = TMP_UPLOAD_DIR . '/chatup_' . bin2hex(random_bytes(10));
            if (!@move_uploaded_file($_FILES['file']['tmp_name'], $stagedPath)) {
                api_json(['ok' => false, 'error' => 'Échec réception du fichier.']);
            }
            @chmod($stagedPath, 0640);
            $attName = (string)($_FILES['file']['name'] ?? 'file');
            $attMime = (string)($_FILES['file']['type'] ?? '');
        }
        try {
            $payload = json_encode([
                'room_id' => $roomId,
                'body' => $body,
                'reply_to_id' => $replyTo,
                'staged_path' => $stagedPath,
                'att_name' => $attName,
                'att_mime' => $attMime,
                'share_key' => $shareKey,
                'share_rel' => $shareRel,
            ], JSON_UNESCAPED_UNICODE);
            [$rc, $out] = call_mgr(['--api-chat-send', $cur_user, $payload], 30);
            if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
            api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
        } finally {
            if ($stagedPath !== '' && is_file($stagedPath)) @unlink($stagedPath);
        }
    }
    case 'react': {
        $msgId = (int)($_POST['msg_id'] ?? 0);
        $emoji = trim((string)($_POST['emoji'] ?? ''));
        [$rc, $out] = call_mgr(['--api-chat-react', $cur_user, (string)$msgId, $emoji], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'delete_msg': {
        $msgId = (int)($_POST['msg_id'] ?? 0);
        [$rc, $out] = call_mgr(['--api-chat-del-msg', $cur_user, (string)$msgId], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => false, 'error' => 'Invalid response']);
    }
    case 'mute_room': {
        $roomId = (int)($_POST['room_id'] ?? 0);
        $muted = in_array(strtolower(trim((string)($_POST['muted'] ?? '1'))), ['1', 'true', 'yes', 'on'], true) ? '1' : '0';
        [$rc, $out] = call_mgr(['--api-chat-mute', $cur_user, (string)$roomId, $muted], 10);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }
    case 'leave_room': {
        $roomId = (int)($_POST['room_id'] ?? 0);
        [$rc, $out] = call_mgr(['--api-chat-leave', $cur_user, (string)$roomId], 15);
        if ($rc !== 0) api_json(['ok' => false, 'error' => $out]);
        api_json(json_decode($out, true) ?: ['ok' => true]);
    }
    default:
        api_json(['ok' => false, 'error' => 'Unknown chat action.']);
}
