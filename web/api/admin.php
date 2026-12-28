<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

$ctx = api_require_admin();
if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

function sanitize_username(string $u): string {
    $u = trim($u);
    return preg_match('/^[a-zA-Z0-9._-]{1,64}$/', $u) ? $u : '';
}

function validate_fw_proto(string $proto): ?string {
    $p = strtolower(trim($proto));
    return in_array($p, ['tcp', 'udp', 'all'], true) ? $p : null;
}

function validate_fw_port(string $port, string $proto): ?string {
    $port = trim($port);
    if ($port === '' && $proto === 'all') {
        return '';
    }
    if (!preg_match('/^(\d{1,5})(?::(\d{1,5}))?$/', $port, $m)) {
        return null;
    }
    $start = (int)$m[1];
    if ($start < 1 || $start > 65535) {
        return null;
    }
    if (isset($m[2]) && $m[2] !== '') {
        $end = (int)$m[2];
        if ($end < 1 || $end > 65535 || $end < $start) {
            return null;
        }
        return $start . ':' . $end;
    }
    return (string)$start;
}

function validate_fw_source(string $src): ?string {
    $src = trim($src);
    if ($src === '' || strtolower($src) === 'any' || $src === '0.0.0.0/0') {
        return '';
    }
    if (filter_var($src, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false) {
        return $src;
    }
    if (preg_match('/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/', $src, $m)) {
        $prefix = (int)$m[2];
        if (filter_var($m[1], FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false && $prefix >= 1 && $prefix <= 32) {
            return $m[1] . '/' . $prefix;
        }
    }
    return null;
}

function validate_rule_num(mixed $val): ?string {
    $s = trim((string)$val);
    if (!preg_match('/^[1-9]\d{0,4}$/', $s)) {
        return null;
    }
    return (string)(int)$s;
}

function validate_bool_flag(mixed $val): ?string {
    $s = trim((string)$val);
    if (in_array($s, ['1', 'true', 'on', 'yes'], true)) return '1';
    if (in_array($s, ['0', 'false', 'off', 'no', ''], true)) return '0';
    return null;
}

function validate_fw_iface(string $iface): ?string {
    $iface = trim($iface);
    if ($iface === '' || $iface === '*') {
        return '';
    }
    return preg_match('/^[a-zA-Z0-9_.-]{1,32}$/', $iface) ? $iface : null;
}

function validate_restore_scope(string $raw): ?string {
    $raw = trim($raw);
    if ($raw === '' || $raw === 'all' || $raw === 'public' || $raw === 'commun') {
        return $raw === '' ? 'all' : $raw;
    }
    if (str_starts_with($raw, 'user:')) {
        $u = sanitize_username(substr($raw, 5));
        return $u !== '' ? ('user:' . $u) : null;
    }
    if (str_starts_with($raw, 'group:')) {
        $g = sanitize_username(substr($raw, 6));
        return $g !== '' ? ('group:' . $g) : null;
    }
    return null;
}

function validate_ipv4_or_cidr(string $val, bool $allowCommaList = false): ?string {
    $val = trim($val);
    if ($val === '') return null;
    $items = $allowCommaList ? array_map('trim', explode(',', $val)) : [$val];
    foreach ($items as $item) {
        if ($item === '') return null;
        $okIp = filter_var($item, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false;
        $okCidr = false;
        if (preg_match('/^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/', $item, $m)) {
            $pfx = (int)$m[2];
            $validIp = filter_var($m[1], FILTER_VALIDATE_IP, FILTER_FLAG_IPV4) !== false;
            $okCidr = $validIp && (($pfx >= 1 && $pfx <= 32) || ($pfx === 0 && $m[1] === '0.0.0.0'));
        }
        if (!$okIp && !$okCidr) {
            return null;
        }
    }
    return implode(',', $items);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ajax_admin_monitoring'])) {
    [$mRc, $mJson] = call_mgr(['--api-monitoring']);
    if ($mRc !== 0) {
        api_json(['ok' => false, 'error' => $mJson]);
    }
    $decoded = json_decode($mJson, true) ?: [];
    api_json([
        'ok' => true,
        'monitoring' => $decoded['monitoring'] ?? [],
        'logs' => $decoded['logs'] ?? [],
    ]);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ajax_admin_status'])) {
    [$stRc, $rawJson] = call_mgr(['--api-status']);
    if ($stRc !== 0) {
        api_json(['ok' => false, 'error' => $rawJson]);
    }
    api_json(['ok' => true, 'status' => json_decode($rawJson, true) ?: []]);
}

api_require_post();

$sub = trim((string)($_POST['sub_action'] ?? ''));
$rc = 1;
$msg = 'Unknown admin action.';
$okMsg = 'OK';
$refreshStatus = true;

if ($sub === 'add_user') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $p = (string)($_POST['pass'] ?? '');
    $q = max(0, (int)($_POST['quota'] ?? 0));
    if ($u === '' || $p === '') {
        $msg = 'Invalid username or password.';
    } else {
        [$rc, $msg] = call_mgr(['--api-add-user', $u, $p, (string)$q]);
        $okMsg = 'User created / Utilisateur créé.';
    }
} elseif ($sub === 'passwd') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $p = (string)($_POST['pass'] ?? '');
    if ($u === '' || $p === '') {
        $msg = 'Invalid username or password.';
    } else {
        [$rc, $msg] = call_mgr(['--api-passwd', $u, $p]);
        $okMsg = 'Password updated / Mot de passe mis à jour.';
    }
} elseif ($sub === 'user_quota') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $q = max(0, (int)($_POST['quota'] ?? 0));
    if ($u === '') {
        $msg = 'Invalid username.';
    } else {
        [$rc, $msg] = call_mgr(['--api-user-quota', $u, (string)$q]);
        $okMsg = 'User quota updated / Quota utilisateur mis à jour.';
    }
} elseif ($sub === 'del_user') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $delDir = !empty($_POST['del_dir']) ? '1' : '0';
    if ($u === '') {
        $msg = 'Invalid username.';
    } else {
        [$rc, $msg] = call_mgr(['--api-del-user', $u, $delDir]);
        $okMsg = 'User deleted / Utilisateur supprimé.';
    }
} elseif ($sub === 'add_group') {
    $g = sanitize_username((string)($_POST['group'] ?? ''));
    $q = max(0, (int)($_POST['quota'] ?? 0));
    if ($g === '') {
        $msg = 'Invalid group name.';
    } else {
        [$rc, $msg] = call_mgr(['--api-add-group', $g, (string)$q]);
        $okMsg = 'Group created / Groupe créé.';
    }
} elseif ($sub === 'group_member') {
    $mode = in_array(($_POST['mode'] ?? 'add'), ['add', 'del', 'remove'], true) ? ($_POST['mode'] === 'remove' ? 'del' : $_POST['mode']) : '';
    $g = sanitize_username((string)($_POST['group'] ?? ''));
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    if ($mode === '' || $g === '' || $u === '') {
        $msg = 'Invalid group membership parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-group-member', $mode, $g, $u]);
        $okMsg = 'Members updated / Membres mis à jour.';
    }
} elseif ($sub === 'group_quota') {
    $g = sanitize_username((string)($_POST['group'] ?? ''));
    $q = max(0, (int)($_POST['quota'] ?? 0));
    if ($g === '') {
        $msg = 'Invalid group name.';
    } else {
        [$rc, $msg] = call_mgr(['--api-group-quota', $g, (string)$q]);
        $okMsg = 'Group quota updated / Quota groupe mis à jour.';
    }
} elseif ($sub === 'del_group') {
    $g = sanitize_username((string)($_POST['group'] ?? ''));
    $delDir = !empty($_POST['del_dir']) ? '1' : '0';
    if ($g === '') {
        $msg = 'Invalid group name.';
    } else {
        [$rc, $msg] = call_mgr(['--api-del-group', $g, $delDir]);
        $okMsg = 'Group deleted / Groupe supprimé.';
    }
} elseif ($sub === 'backup_manual') {
    [$rc, $msg] = call_mgr(['--api-backup-manual']);
    $okMsg = 'Backup completed / Sauvegarde effectuée.';
} elseif ($sub === 'restore') {
    $id = (int)($_POST['backup_id'] ?? 0);
    $scope = validate_restore_scope((string)($_POST['restore_scope'] ?? 'all'));
    if ($id <= 0) {
        $msg = 'Invalid backup ID.';
    } elseif ($scope === null) {
        $msg = 'Invalid restore scope.';
    } else {
        [$rc, $msg] = call_mgr(['--api-restore', (string)$id, $scope]);
        $okMsg = 'Restore completed / Restauration effectuée.';
    }
} elseif ($sub === 'del_backup') {
    $id = (int)($_POST['backup_id'] ?? 0);
    if ($id <= 0) {
        $msg = 'Invalid backup ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-del-backup', (string)$id]);
        $okMsg = 'Backup deleted / Sauvegarde supprimée.';
    }
} elseif ($sub === 'set_retention') {
    $cnt = max(1, min(365, (int)($_POST['count'] ?? 10)));
    [$rc, $msg] = call_mgr(['--api-set-retention', (string)$cnt]);
    $okMsg = 'Retention saved / Rétention enregistrée.';
} elseif ($sub === 'set_backup_dir') {
    $dir = trim((string)($_POST['backup_dir'] ?? ''));
    $move = !empty($_POST['move_backups']) ? '1' : '0';
    if ($dir === '' || str_contains($dir, "\0") || !str_starts_with($dir, '/')) {
        $msg = 'Invalid backup directory path.';
    } else {
        [$rc, $msg] = call_mgr(['--api-set-backup-dir', $dir, $move]);
        $okMsg = $move === '1'
            ? 'Backup path updated & data moved / Chemin mis à jour et sauvegardes déplacées.'
            : 'Backup path updated / Chemin de sauvegarde mis à jour.';
    }
} elseif ($sub === 'set_data_dir') {
    $dir = trim((string)($_POST['data_dir'] ?? ''));
    $move = !empty($_POST['move_data']) ? '1' : '0';
    if ($dir === '' || str_contains($dir, "\0") || !str_starts_with($dir, '/')) {
        $msg = 'Invalid data directory path.';
    } else {
        [$rc, $msg] = call_mgr(['--api-set-data-dir', $dir, $move]);
        $okMsg = $move === '1'
            ? 'Data path updated & files moved / Chemin des données mis à jour et fichiers déplacés.'
            : 'Data path updated / Chemin des données mis à jour.';
    }
} elseif ($sub === 'wg_settings') {
    $endpoint = trim((string)($_POST['wg_endpoint'] ?? ''));
    $port = (int)($_POST['wg_port'] ?? 51820);
    $allowed = validate_ipv4_or_cidr((string)($_POST['wg_allowed_ips'] ?? '10.66.66.0/24'), true);
    $dns = validate_ipv4_or_cidr((string)($_POST['wg_dns'] ?? '1.1.1.1'), true);
    if ($port < 1 || $port > 65535) {
        $msg = 'Invalid WireGuard listen port (1-65535).';
    } elseif ($endpoint !== '' && !preg_match('/^[a-zA-Z0-9.-]+(?::\d{1,5})?$/', $endpoint)) {
        $msg = 'Invalid WireGuard endpoint.';
    } elseif ($allowed === null) {
        $msg = 'Invalid WireGuard AllowedIPs.';
    } elseif ($dns === null) {
        $msg = 'Invalid WireGuard DNS.';
    } else {
        [$rc, $msg] = call_mgr(['--api-wg-settings', $endpoint, (string)$port, $allowed, $dns]);
        $okMsg = 'WireGuard settings saved / Configuration WireGuard enregistrée.';
    }
} elseif ($sub === 'wg_regen') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    if ($u === '') {
        $msg = 'Invalid WireGuard peer user.';
    } else {
        [$rc, $msg] = call_mgr(['--api-wg-regen', $u]);
        $okMsg = 'WireGuard keys regenerated / Clés WireGuard régénérées.';
    }
} elseif ($sub === 'wg_toggle') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $en = validate_bool_flag($_POST['enabled'] ?? '1');
    if ($u === '' || $en === null) {
        $msg = 'Invalid WireGuard peer toggle parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-wg-toggle', $u, $en]);
        $okMsg = 'WireGuard peer updated / Accès VPN mis à jour.';
    }
} elseif ($sub === 'wg_internet') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $inet = validate_bool_flag($_POST['internet'] ?? '0');
    if ($u === '' || $inet === null) {
        $msg = 'Invalid WireGuard internet option parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-wg-internet', $u, $inet]);
        $okMsg = 'WireGuard internet option updated / Option Internet VPN mise à jour.';
    }
} elseif ($sub === 'wg_peer_config') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    if ($u === '') {
        api_json(['ok' => false, 'error' => 'Invalid WireGuard peer user.']);
    }
    [$rc, $out] = call_mgr(['--api-wg-user-config', $u]);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = json_decode($out, true) ?: [];
    $decoded['ok'] = true;
    api_json($decoded);
} elseif ($sub === 'fw_add') {
    $proto = validate_fw_proto((string)($_POST['fw_proto'] ?? 'tcp'));
    $port = validate_fw_port((string)($_POST['fw_port'] ?? ''), $proto ?? 'tcp');
    $src = validate_fw_source((string)($_POST['fw_source'] ?? ''));
    $iface = validate_fw_iface((string)($_POST['fw_iface'] ?? ''));
    if ($proto === null || $port === null || $src === null || $iface === null) {
        $msg = 'Invalid firewall rule parameters (protocol, port/range, interface, or IPv4/CIDR source).';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-add', $proto, $port, $src, $iface]);
        $okMsg = 'Firewall rule added / Règle pare-feu ajoutée.';
    }
} elseif ($sub === 'fw_del') {
    $ruleNum = validate_rule_num($_POST['fw_rule_num'] ?? '');
    if ($ruleNum === null) {
        $msg = 'Invalid firewall rule number.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-del', $ruleNum]);
        $okMsg = 'Firewall rule deleted / Règle pare-feu supprimée.';
    }
} elseif ($sub === 'fw_edit') {
    $ruleNum = validate_rule_num($_POST['fw_rule_num'] ?? '');
    $proto = validate_fw_proto((string)($_POST['fw_proto'] ?? 'tcp'));
    $port = validate_fw_port((string)($_POST['fw_port'] ?? ''), $proto ?? 'tcp');
    $src = validate_fw_source((string)($_POST['fw_source'] ?? ''));
    $iface = validate_fw_iface((string)($_POST['fw_iface'] ?? ''));
    if ($ruleNum === null || $proto === null || $port === null || $src === null || $iface === null) {
        $msg = 'Invalid firewall rule edit parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-edit', $ruleNum, $proto, $port, $src, $iface]);
        $okMsg = 'Firewall rule updated / Règle pare-feu mise à jour.';
    }
} elseif ($sub === 'check_update') {
    [$rc, $out] = call_mgr(['--api-check-update']);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $decoded = json_decode($out, true) ?: [];
    $decoded['ok'] = true;
    api_json($decoded);
} elseif ($sub === 'do_update') {
    [$rc, $out] = call_mgr(['--api-do-update']);
    $decoded = json_decode($out, true) ?: [];
    api_json([
        'ok' => $rc === 0,
        'new_version' => $decoded['new_version'] ?? '',
        'message' => $rc === 0 ? ('Mise à jour v' . ($decoded['new_version'] ?? '') . ' installée. Rechargement...') : $out,
        'error' => $rc === 0 ? '' : $out
    ]);
} elseif ($sub === 'set_admins') {
    $rawAdmins = trim((string)($_POST['admin_users'] ?? ''));
    $parts = array_filter(array_map('trim', preg_split('/[\s,]+/', $rawAdmins) ?: []));
    $cleanAdmins = [];
    foreach ($parts as $pItem) {
        $sItem = sanitize_username($pItem);
        if ($sItem === '') {
            $msg = 'Invalid admin username in list.';
            $parts = null;
            break;
        }
        $cleanAdmins[] = $sItem;
    }
    if ($parts !== null) {
        [$rc, $msg] = call_mgr(['--api-set-admins', implode(',', array_unique($cleanAdmins))]);
        $okMsg = 'Admins updated / Administrateurs mis à jour.';
    }
} elseif ($sub === 'set_schedule') {
    $allowedDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    $daysArr = !empty($_POST['sched_days']) ? (is_array($_POST['sched_days']) ? $_POST['sched_days'] : explode(',', (string)$_POST['sched_days'])) : [];
    $daysArr = array_values(array_unique(array_filter(array_map('trim', $daysArr), fn($d) => in_array($d, $allowedDays, true))));
    $days = (count($daysArr) === 0 || count($daysArr) === 7) ? '*' : implode(',', $daysArr);
    $schedTime = trim((string)($_POST['sched_time'] ?? '02:30'));
    if (!preg_match('/^(?:[01]\d|2[0-3]):[0-5]\d$/', $schedTime)) {
        $msg = 'Invalid schedule time (expected HH:MM).';
    } else {
        [$rc, $msg] = call_mgr(['--api-set-schedule', $days, $schedTime]);
        $okMsg = 'Schedule saved / Planification enregistrée.';
    }
}

$statusObj = null;
if ($rc === 0 && $refreshStatus) {
    [$stRc, $stJson] = call_mgr(['--api-status']);
    if ($stRc === 0) {
        $statusObj = json_decode($stJson, true) ?: [];
    }
}

api_json([
    'ok' => $rc === 0,
    'message' => $rc === 0 ? $okMsg : $msg,
    'error' => $rc === 0 ? '' : $msg,
    'status' => $statusObj
]);
