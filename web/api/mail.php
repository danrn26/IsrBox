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
    $isInline = isset($_GET['inline']) && $_GET['inline'] === '1' && isset($_GET['download_att']);
    $rawMime = strtolower(trim((string)($meta['content_type'] ?? 'application/octet-stream')));
    $safeInlineMimes = [
        'image/png', 'image/jpeg', 'image/jpg', 'image/gif', 'image/webp',
        'application/pdf', 'text/plain', 'text/calendar',
        'audio/mpeg', 'audio/ogg', 'audio/wav', 'audio/mp4',
        'video/mp4', 'video/webm',
    ];
    if ($isInline && in_array($rawMime, $safeInlineMimes, true)) {
        $outMime = $rawMime === 'image/jpg' ? 'image/jpeg' : $rawMime;
        header('Content-Type: ' . $outMime);
        header('Content-Disposition: inline; filename="' . str_replace(['"', "\r", "\n"], '', $fname) . '"');
    } else {
        header('Content-Type: application/octet-stream');
        header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n"], '', $fname) . '"');
    }
    header('X-Content-Type-Options: nosniff');
    header('Cache-Control: no-store, private');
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
    $parent = mail_clean($_POST['parent_folder'] ?? '', 255);
    [$rc, $out] = call_mgr(['--api-mail-folder-create', $cur_user, $accId, $name, $parent]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'folder_rename') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $oldF = mail_clean($_POST['old_folder'] ?? '', 255);
    $newF = mail_clean($_POST['new_folder'] ?? '', 120);
    [$rc, $out] = call_mgr(['--api-mail-folder-rename', $cur_user, $accId, $oldF, $newF]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'folder_delete') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? '', 255);
    [$rc, $out] = call_mgr(['--api-mail-folder-delete', $cur_user, $accId, $folder]);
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
    $adv = (string)($_POST['adv_json'] ?? '');
    if (strlen($adv) > 4096) $adv = '';
    [$rc, $out] = call_mgr(['--api-mail-messages', $cur_user, $accId, $folder, $page, $limit, $query, $filter, $adv]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'unified_messages') {
    $page = (string)max(1, (int)($_POST['page'] ?? 1));
    $limit = (string)max(5, min(80, (int)($_POST['limit'] ?? 30)));
    $query = mail_clean($_POST['query'] ?? '', 120);
    $filter = mail_clean($_POST['filter'] ?? 'all', 16) ?: 'all';
    $adv = (string)($_POST['adv_json'] ?? '');
    if (strlen($adv) > 4096) $adv = '';
    [$rc, $out] = call_mgr(['--api-mail-unified', $cur_user, $page, $limit, $query, $filter, $adv]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'unread_summary') {
    $incRecent = !empty($_POST['include_recent']) ? '1' : '0';
    [$rc, $out] = call_mgr(['--api-mail-unread-summary', $cur_user, $incRecent]);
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
} elseif ($act === 'export_pdf_share') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uid = preg_replace('/[^0-9]/', '', (string)($_POST['uid'] ?? ''));
    $share = mail_clean($_POST['share'] ?? 'home', 64) ?: 'home';
    $relDir = mail_clean($_POST['rel_dir'] ?? '', 512);
    [$rc, $out] = call_mgr(['--api-mail-export-pdf', $cur_user, $accId, $folder, $uid, $share, $relDir]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'unsubscribe_mailto') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $uri = mail_clean($_POST['mailto'] ?? '', 512);
    [$rc, $out] = call_mgr(['--api-mail-unsubscribe-mailto', $cur_user, $accId, $uri]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'templates_list') {
    [$rc, $out] = call_mgr(['--api-mail-templates', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'template_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-template-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'template_delete') {
    $tid = (string)(int)($_POST['template_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-template-del', $cur_user, $tid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'tags_list') {
    [$rc, $out] = call_mgr(['--api-mail-tags', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'tag_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-tag-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'tag_delete') {
    $tid = (string)(int)($_POST['tag_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-tag-del', $cur_user, $tid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'msg_tag_toggle') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    $uid = preg_replace('/[^0-9]/', '', (string)($_POST['uid'] ?? ''));
    $tid = (string)(int)($_POST['tag_id'] ?? 0);
    $mode = mail_clean($_POST['mode'] ?? 'toggle', 16) ?: 'toggle';
    [$rc, $out] = call_mgr(['--api-mail-msg-tag', $cur_user, $accId, $folder, $uid, $tid, $mode]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'rules_list') {
    [$rc, $out] = call_mgr(['--api-mail-rules', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'rule_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-rule-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'rule_delete') {
    $rid = (string)(int)($_POST['rule_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-rule-del', $cur_user, $rid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'rules_apply') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $folder = mail_clean($_POST['folder'] ?? 'INBOX', 255) ?: 'INBOX';
    [$rc, $out] = call_mgr(['--api-mail-rules-apply', $cur_user, $accId, $folder]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'scheduled_list') {
    [$rc, $out] = call_mgr(['--api-mail-scheduled', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'scheduled_cancel') {
    $sid = (string)(int)($_POST['scheduled_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-schedule-cancel', $cur_user, $sid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'snooze_list') {
    [$rc, $out] = call_mgr(['--api-mail-snoozes', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'snooze_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-snooze-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'snooze_dismiss') {
    $sid = (string)(int)($_POST['snooze_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-snooze-dismiss', $cur_user, $sid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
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
} elseif ($act === 'contacts_bulk') {
    $ids = preg_replace('/[^0-9,]/', '', (string)($_POST['ids'] ?? ''));
    $op = mail_clean($_POST['op'] ?? '', 32);
    $val = mail_clean($_POST['value'] ?? '', 255);
    [$rc, $out] = call_mgr(['--api-mail-contacts-bulk', $cur_user, $ids, $op, $val]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contacts_duplicates') {
    [$rc, $out] = call_mgr(['--api-mail-contacts-dups', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contacts_merge') {
    $ids = preg_replace('/[^0-9,]/', '', (string)($_POST['ids'] ?? ''));
    [$rc, $out] = call_mgr(['--api-mail-contacts-merge', $cur_user, $ids]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contacts_sync_birthdays') {
    [$rc, $out] = call_mgr(['--api-mail-contacts-sync-bdays', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contacts_discover') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-contacts-discover', $cur_user, $accId]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contacts_import_csv') {
    $csvText = (string)($_POST['csv'] ?? '');
    if (strlen($csvText) > 5 * 1024 * 1024) {
        api_json(['ok' => false, 'error' => 'CSV file too large (max 5 MB).'], 413);
    }
    [$rc, $out] = call_mgr(['--api-mail-contacts-import-csv', $cur_user, $csvText]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'carddav_accounts') {
    [$rc, $out] = call_mgr(['--api-mail-carddav-list', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'carddav_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-carddav-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'carddav_delete') {
    $aid = (string)(int)($_POST['account_id'] ?? 0);
    $delCts = !empty($_POST['delete_contacts']) ? '1' : '0';
    [$rc, $out] = call_mgr(['--api-mail-carddav-del', $cur_user, $aid, $delCts]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'carddav_test') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-carddav-test', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'carddav_sync') {
    $aid = (string)(int)($_POST['account_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-carddav-sync', $cur_user, $aid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'contact_qr') {
    $cid = (string)(int)($_POST['contact_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-contact-qr', $cur_user, $cid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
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
} elseif ($act === 'event_move') {
    $eid = (string)(int)($_POST['event_id'] ?? 0);
    $ns = mail_clean($_POST['start_dt'] ?? '', 32);
    $ne = mail_clean($_POST['end_dt'] ?? '', 32);
    [$rc, $out] = call_mgr(['--api-mail-event-move', $cur_user, $eid, $ns, $ne]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'event_invite') {
    $accId = (string)(int)($_POST['account_id'] ?? 0);
    $eid = (string)(int)($_POST['event_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-event-invite', $cur_user, $accId, $eid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'calendar_reminders') {
    [$rc, $out] = call_mgr(['--api-mail-calendar-reminders', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'tasks_list') {
    [$rc, $out] = call_mgr(['--api-mail-tasks', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'task_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-task-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'task_toggle') {
    $tid = (string)(int)($_POST['task_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-task-toggle', $cur_user, $tid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'task_delete') {
    $tid = (string)(int)($_POST['task_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-task-del', $cur_user, $tid]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'caldav_accounts') {
    [$rc, $out] = call_mgr(['--api-mail-caldav-list', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'caldav_save') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-caldav-save', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'caldav_delete') {
    $aid = (string)(int)($_POST['account_id'] ?? 0);
    $delEvs = !empty($_POST['delete_events']) ? '1' : '0';
    [$rc, $out] = call_mgr(['--api-mail-caldav-del', $cur_user, $aid, $delEvs]);
    api_json($rc === 0 ? ['ok' => true] : ['ok' => false, 'error' => $out]);
} elseif ($act === 'caldav_test') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-caldav-test', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'caldav_sync') {
    $aid = (string)(int)($_POST['account_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-caldav-sync', $cur_user, $aid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'cache_status') {
    [$rc, $out] = call_mgr(['--api-mail-cache-status', $cur_user]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'cache_config') {
    $payload = (string)($_POST['payload'] ?? '{}');
    [$rc, $out] = call_mgr(['--api-mail-cache-config', $cur_user, $payload]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'cache_sync') {
    $aid = (string)(int)($_POST['account_id'] ?? 0);
    $full = !empty($_POST['full']) ? '1' : '0';
    [$rc, $out] = call_mgr(['--api-mail-cache-sync', $cur_user, $aid, $full]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'cache_purge') {
    $aid = (string)(int)($_POST['account_id'] ?? 0);
    [$rc, $out] = call_mgr(['--api-mail-cache-purge', $cur_user, $aid]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'offline_queue_op') {
    $qid = (string)(int)($_POST['queue_id'] ?? 0);
    $op = mail_clean($_POST['op'] ?? '', 16);
    [$rc, $out] = call_mgr(['--api-mail-offline-queue-op', $cur_user, $qid, $op]);
    api_json($rc === 0 ? array_merge(['ok' => true], mail_decode_json($out)) : ['ok' => false, 'error' => $out]);
} elseif ($act === 'send' || $act === 'save_draft' || $act === 'scheduled_save') {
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
        if ($act === 'scheduled_save') {
            $sendAt = mail_clean($_POST['send_at'] ?? '', 32);
            [$rc, $out] = call_mgr(['--api-mail-schedule-save', $cur_user, $accId, $sendAt, $payload, json_encode($stagedFiles)]);
        } else {
            $cmd = $act === 'save_draft' ? '--api-mail-draft' : '--api-mail-send';
            [$rc, $out] = call_mgr([$cmd, $cur_user, $accId, $payload, json_encode($stagedFiles)]);
        }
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
