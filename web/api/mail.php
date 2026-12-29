<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

$ctx = api_require_auth();
$cur_user = $ctx['user'];

if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

function mail_clean(mixed $v, int $maxLen = 512): string {
    $s = trim((string)$v);
    if ($s === '' || str_contains($s, "\0")) {
        return '';
    }
    $s = str_replace(["\r", "\n"], '', $s);
    return mb_substr($s, 0, $maxLen);
}

function mail_decode_json(string $raw): array {
    $d = json_decode($raw, true);
    return is_array($d) ? $d : [];
}

// GET attachment or EML download
if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'GET' && (isset($_GET['download_att']) || isset($_GET['download_eml']))) {
    $accId = (string)(int)($_GET['account_id'] ?? 0);
    $folder = mail_clean($_GET['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uid = preg_replace('/[^0-9]/', '', (string)($_GET['uid'] ?? ''));
    if (isset($_GET['download_eml'])) {
        if ($accId === '0' || $uid === '') {
            http_response_code(400);
            exit('Invalid EML request');
        }
        [$rc, $out] = call_mgr(['--api-mail-eml-download', $cur_user, $accId, $folder, $uid]);
    } else {
        $partId = preg_replace('/[^0-9]/', '', (string)($_GET['part_id'] ?? ''));
        if ($accId === '0' || $uid === '' || $partId === '') {
            http_response_code(400);
            exit('Invalid attachment request');
        }
        [$rc, $out] = call_mgr(['--api-mail-att-download', $cur_user, $accId, $folder, $uid, $partId]);
    }
    if ($rc !== 0) {
        http_response_code(404);
        exit(htmlspecialchars($out ?: 'File not found'));
    }
    $meta = mail_decode_json($out);
    $staged = api_assert_staged_in_tmp((string)($meta['path'] ?? ''));
    $fname = basename((string)($meta['name'] ?? 'attachment.bin'));
    if ($staged === null) {
        http_response_code(404);
        exit('File unavailable');
    }
    ignore_user_abort(true);
    register_shutdown_function(function() use ($staged) {
        if (is_file($staged)) {
            @unlink($staged);
        }
    });
    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: application/octet-stream');
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store, private');
    header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n"], '', $fname) . '"');
    header('Content-Length: ' . filesize($staged));
    readfile($staged);
    exit;
}

api_require_post();
$act = mail_clean($_POST['action'] ?? '', 64);

if ($act === 'accounts_list') {
    [$rc, $out] = call_mgr(['--api-mail-accounts', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'account_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-account-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'account_delete') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-account-del', $cur_user, $accId]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'account_test') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-test', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'autoconfig') {
    $email = mail_clean($_POST['email'] ?? '', 255);
    [$rc, $out] = call_mgr(['--api-mail-autoconfig', $email]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'folders') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-folders', $cur_user, $accId]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'folder_create') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $name = mail_clean($_POST['folder_name'] ?? '', 120);
    [$rc, $out] = call_mgr(['--api-mail-folder-create', $cur_user, $accId, $name]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'folder_action') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $op = mail_clean($_POST['op'] ?? '', 32);
    [$rc, $out] = call_mgr(['--api-mail-folder-action', $cur_user, $accId, $folder, $op]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'messages') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $page = (string)max(1, (int)($_POST['page'] ?? 1));
    $limit = (string)max(5, min(80, (int)($_POST['limit'] ?? 30)));
    $query = mail_clean($_POST['query'] ?? '', 120);
    $filter = mail_clean($_POST['filter'] ?? 'all', 16) ?: 'all';
    [$rc, $out] = call_mgr(['--api-mail-messages', $cur_user, $accId, $folder, $page, $limit, $query, $filter]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'message_read') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uid = preg_replace('/[^0-9]/', '', (string)($_POST['uid'] ?? ''));
    [$rc, $out] = call_mgr(['--api-mail-read', $cur_user, $accId, $folder, $uid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'message_raw') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uid = preg_replace('/[^0-9]/', '', (string)($_POST['uid'] ?? ''));
    [$rc, $out] = call_mgr(['--api-mail-raw', $cur_user, $accId, $folder, $uid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'message_action') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uids = preg_replace('/[^0-9,]/', '', (string)($_POST['uids'] ?? ''));
    $op = mail_clean($_POST['op'] ?? '', 32);
    $target = mail_clean($_POST['target_folder'] ?? '', 255);
    [$rc, $out] = call_mgr(['--api-mail-action', $cur_user, $accId, $folder, $uids, $op, $target]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'attachment_save_share') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uid = preg_replace('/[^0-9]/', '', (string)($_POST['uid'] ?? ''));
    $partId = preg_replace('/[^0-9]/', '', (string)($_POST['part_id'] ?? ''));
    $share = mail_clean($_POST['share'] ?? 'home', 64) ?: 'home';
    $relDir = mail_clean($_POST['rel_dir'] ?? '', 512);
    [$rc, $out] = call_mgr(['--api-mail-att-save', $cur_user, $accId, $folder, $uid, $partId, $share, $relDir]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contacts_list') {
    [$rc, $out] = call_mgr(['--api-mail-contacts', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contact_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-contact-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contact_delete') {
    $cid = (string)(int)($_POST['contact_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-contact-del', $cur_user, $cid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'events_list') {
    $from = mail_clean($_POST['start_from'] ?? '', 32);
    $to = mail_clean($_POST['end_to'] ?? '', 32);
    [$rc, $out] = call_mgr(['--api-mail-events', $cur_user, $from, $to]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'event_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-event-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'event_delete') {
    $eid = (string)(int)($_POST['event_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-event-del', $cur_user, $eid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'send' || $act === 'save_draft') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $payload = (string)($_POST['payload'] ?? '{}');
    if (strlen($payload) > 10 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'Message payload too large (max 10 MB).'], 413);
    }
    $stagedFiles = [];
    $totalBytes = 0;
    if (!empty($_FILES['attachments']) && is_array($_FILES['attachments']['name'])) {
        if (!is_dir(TMP_UPLOAD_DIR)) {
            @mkdir(TMP_UPLOAD_DIR, 0770, true);
        }
        $cnt = count($_FILES['attachments']['name']);
        for ($i = 0; $i < $cnt && $i < 20; $i++) {
            if (($_FILES['attachments']['error'][$i] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
                continue;
            }
            $fsize = (int)($_FILES['attachments']['size'][$i] ?? 0);
            $totalBytes += max(0, $fsize);
            if ($totalBytes > 25 * 1024 * 1024) {
                foreach ($stagedFiles as $sf) {
                    if (is_file($sf['path'])) @unlink($sf['path']);
                }
                api_json(['ok' => false, 'error' => 'Total attachments exceed 25 MB limit.'], 413);
            }
            $origName = mail_clean(basename((string)($_FILES['attachments']['name'][$i] ?? 'file.bin')), 255) ?: 'file.bin';
            $staged = TMP_UPLOAD_DIR . '/mail_' . bin2hex(random_bytes(10));
            if (@move_uploaded_file($_FILES['attachments']['tmp_name'][$i], $staged)) {
                @chmod($staged, 0600);
                $stagedFiles[] = ['path' => $staged, 'name' => $origName];
            }
        }
    }
    try {
        $cmd = $act === 'save_draft' ? '--api-mail-draft' : '--api-mail-send';
        [$rc, $out] = call_mgr([$cmd, $cur_user, $accId, $payload, json_encode($stagedFiles)]);
    } finally {
        foreach ($stagedFiles as $sf) {
            if (is_file($sf['path'])) {
                @unlink($sf['path']);
            }
        }
    }
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
}

api_json(['ok' => false, 'error' => 'Unknown mail action.'], 400);
