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
    return in_array($p, ['tcp', 'udp', 'tcp+udp', 'icmp', 'all'], true) ? $p : null;
}

function validate_fw_chain(string $chain): ?string {
    $c = strtoupper(trim($chain ?: 'INPUT'));
    return in_array($c, ['INPUT', 'OUTPUT', 'FORWARD'], true) ? $c : null;
}

function validate_fw_action(string $act): ?string {
    $a = strtoupper(trim($act ?: 'ACCEPT'));
    return in_array($a, ['ACCEPT', 'DROP', 'REJECT'], true) ? $a : null;
}

function validate_fw_comment(string $cmt): string {
    $clean = preg_replace('/[^a-zA-Z0-9 _.:\/()+-]/', '', trim($cmt)) ?? '';
    return substr($clean, 0, 64);
}

function validate_fw_port(string $port, string $proto): ?string {
    $port = trim($port);
    if ($port === '' && in_array($proto, ['all', 'icmp'], true)) {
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
    if ($raw === '' || in_array($raw, ['all', 'all_with_sys', 'db_only', 'sys_only', 'public', 'commun'], true)) {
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

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ajax_admin_firefox'])) {
    [$fRc, $fJson] = call_mgr(['--api-firefox-admin-status'], 20);
    if ($fRc !== 0) {
        api_json(['ok' => false, 'error' => $fJson]);
    }
    $decoded = json_decode($fJson, true) ?: [];
    api_json(['ok' => true, 'firefox' => $decoded]);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ajax_admin_webdav_diag'])) {
    [$wRc, $wJson] = call_mgr(['--api-webdav-diag'], 25);
    if ($wRc !== 0) {
        api_json(['ok' => false, 'error' => $wJson]);
    }
    $decoded = json_decode($wJson, true) ?: [];
    api_json(['ok' => true, 'diag' => $decoded['diag'] ?? $decoded]);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ajax_admin_office_diag'])) {
    [$oRc, $oJson] = call_mgr(['--api-office-diag'], 25);
    if ($oRc !== 0) {
        api_json(['ok' => false, 'error' => $oJson]);
    }
    $decoded = json_decode($oJson, true) ?: [];
    api_json(['ok' => true, 'diag' => $decoded['diag'] ?? $decoded]);
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['download_local_ca'])) {
    [$caRc, $caPem] = call_mgr(['--api-net-local-ca-pem'], 30);
    if ($caRc !== 0 || strpos($caPem, 'BEGIN CERTIFICATE') === false) {
        http_response_code(500);
        header('Content-Type: text/plain; charset=utf-8');
        echo $caPem !== '' ? $caPem : 'Failed to generate Local Root CA certificate.';
        exit;
    }
    header('Content-Type: application/x-x509-ca-cert');
    header('Content-Disposition: attachment; filename="IsrBox-Local-CA.crt"');
    header('Cache-Control: no-store');
    echo $caPem;
    exit;
}

if ($_SERVER['REQUEST_METHOD'] === 'GET' && isset($_GET['ajax_admin_backup_progress'])) {
    [$pRc, $pJson] = call_mgr(['--api-backup-progress'], 10);
    if ($pRc !== 0) {
        api_json(['ok' => false, 'error' => $pJson]);
    }
    $dec = json_decode($pJson, true) ?: [];
    api_json(['ok' => true, 'job' => $dec['job'] ?? ['running' => false]]);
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
    [$rc, $msg] = call_mgr(['--api-backup-manual'], 180);
    $okMsg = 'Sauvegarde complète effectuée (fichiers, base MariaDB & configs système).';
} elseif ($sub === 'restore') {
    $id = (int)($_POST['backup_id'] ?? 0);
    $scope = validate_restore_scope((string)($_POST['restore_scope'] ?? 'all'));
    if ($id <= 0) {
        $msg = 'Invalid backup ID.';
    } elseif ($scope === null) {
        $msg = 'Invalid restore scope.';
    } else {
        [$rc, $msg] = call_mgr(['--api-restore', (string)$id, $scope], 180);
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
    if ($dir === '' || str_contains($dir, "\0") || !str_starts_with($dir, '/') || preg_match('#(^|/)\.\.(/|$)#', $dir)) {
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
    if ($dir === '' || str_contains($dir, "\0") || !str_starts_with($dir, '/') || preg_match('#(^|/)\.\.(/|$)#', $dir)) {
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
    $dst = validate_fw_source((string)($_POST['fw_dest'] ?? ''));
    $iface = validate_fw_iface((string)($_POST['fw_iface'] ?? ''));
    $action = validate_fw_action((string)($_POST['fw_action'] ?? 'ACCEPT'));
    $chain = validate_fw_chain((string)($_POST['fw_chain'] ?? 'INPUT'));
    $comment = validate_fw_comment((string)($_POST['fw_comment'] ?? ''));
    if ($proto === null || $port === null || $src === null || $dst === null || $iface === null || $action === null || $chain === null) {
        $msg = 'Invalid firewall rule parameters (chain, action, protocol, port/range, interface, or IPv4/CIDR).';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-add', $proto, $port, $src, $iface, $action, $chain, $dst, $comment]);
        $okMsg = 'Firewall rule added / Règle pare-feu ajoutée.';
    }
} elseif ($sub === 'fw_del') {
    $ruleNum = validate_rule_num($_POST['fw_rule_num'] ?? '');
    $chain = validate_fw_chain((string)($_POST['fw_chain'] ?? 'INPUT'));
    if ($ruleNum === null || $chain === null) {
        $msg = 'Invalid firewall rule number or chain.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-del', $ruleNum, $chain]);
        $okMsg = 'Firewall rule deleted / Règle pare-feu supprimée.';
    }
} elseif ($sub === 'fw_edit') {
    $ruleNum = validate_rule_num($_POST['fw_rule_num'] ?? '');
    $proto = validate_fw_proto((string)($_POST['fw_proto'] ?? 'tcp'));
    $port = validate_fw_port((string)($_POST['fw_port'] ?? ''), $proto ?? 'tcp');
    $src = validate_fw_source((string)($_POST['fw_source'] ?? ''));
    $dst = validate_fw_source((string)($_POST['fw_dest'] ?? ''));
    $iface = validate_fw_iface((string)($_POST['fw_iface'] ?? ''));
    $action = validate_fw_action((string)($_POST['fw_action'] ?? 'ACCEPT'));
    $chain = validate_fw_chain((string)($_POST['fw_chain'] ?? 'INPUT'));
    $comment = validate_fw_comment((string)($_POST['fw_comment'] ?? ''));
    if ($ruleNum === null || $proto === null || $port === null || $src === null || $dst === null || $iface === null || $action === null || $chain === null) {
        $msg = 'Invalid firewall rule edit parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-edit', $ruleNum, $proto, $port, $src, $iface, $action, $chain, $dst, $comment]);
        $okMsg = 'Firewall rule updated / Règle pare-feu mise à jour.';
    }
} elseif ($sub === 'fw_policy') {
    $chain = validate_fw_chain((string)($_POST['fw_chain'] ?? 'INPUT'));
    $pol = strtoupper(trim((string)($_POST['fw_policy'] ?? 'ACCEPT')));
    if ($chain === null || !in_array($pol, ['ACCEPT', 'DROP'], true)) {
        $msg = 'Invalid chain or policy.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-policy', $chain, $pol]);
        $okMsg = "Policy $chain → $pol";
    }
} elseif ($sub === 'fw_move') {
    $chain = validate_fw_chain((string)($_POST['fw_chain'] ?? 'INPUT'));
    $ruleNum = validate_rule_num($_POST['fw_rule_num'] ?? '');
    $dir = strtolower(trim((string)($_POST['fw_dir'] ?? 'up')));
    if ($chain === null || $ruleNum === null || !in_array($dir, ['up', 'down'], true)) {
        $msg = 'Invalid move rule parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-move', $chain, $ruleNum, $dir]);
        $okMsg = 'Rule order updated / Ordre mis à jour.';
    }
} elseif ($sub === 'fw_defaults') {
    $prof = strtolower(trim((string)($_POST['fw_profile'] ?? 'standard')));
    if (!in_array($prof, ['standard', 'strict', 'open'], true)) {
        $msg = 'Invalid firewall default profile.';
    } else {
        [$rc, $msg] = call_mgr(['--api-fw-defaults', $prof]);
        $okMsg = 'IsrBox default firewall rules applied / Règles par défaut IsrBox appliquées.';
    }
} elseif ($sub === 'fw_zero') {
    $chainRaw = trim((string)($_POST['fw_chain'] ?? ''));
    $chain = $chainRaw === '' ? '' : validate_fw_chain($chainRaw);
    if ($chain === null) {
        $msg = 'Invalid chain.';
    } else {
        [$rc, $msg] = call_mgr($chain === '' ? ['--api-fw-zero'] : ['--api-fw-zero', $chain]);
        $okMsg = 'Counters reset / Compteurs remis à zéro.';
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
    [$rc, $out] = call_mgr(['--api-do-update'], 120);
    $decoded = json_decode($out, true) ?: [];
    $parts = [];
    if (!empty($decoded['core_updated']) && !empty($decoded['new_version'])) {
        $parts[] = 'IsrBox v' . $decoded['new_version'];
    }
    if (!empty($decoded['pro_updated']) && !empty($decoded['pro_version'])) {
        $parts[] = 'Pack Pro v' . $decoded['pro_version'];
    }
    if (empty($parts) && !empty($decoded['new_version'])) {
        $parts[] = 'v' . $decoded['new_version'];
    }
    $okSummary = 'Mise à jour ' . implode(' + ', $parts) . ' installée. Rechargement...';
    if (!empty($decoded['pro_error'])) {
        $okSummary .= ' (Note Pro : ' . $decoded['pro_error'] . ')';
    }
    api_json([
        'ok' => $rc === 0,
        'new_version' => $decoded['new_version'] ?? '',
        'core_updated' => !empty($decoded['core_updated']),
        'pro_updated' => !empty($decoded['pro_updated']),
        'pro_version' => $decoded['pro_version'] ?? '',
        'pro_error' => $decoded['pro_error'] ?? '',
        'message' => $rc === 0 ? $okSummary : $out,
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
} elseif ($sub === 'firefox_set_limits') {
    $payload = [
        'enabled' => !empty($_POST['ff_enabled']),
        'max_concurrent' => max(0, min(50, (int)($_POST['ff_max_concurrent'] ?? 5))),
        'max_ram_mb' => max(0, min(32768, (int)($_POST['ff_max_ram_mb'] ?? 1536))),
        'max_cpu_pct' => max(0, min(1600, (int)($_POST['ff_max_cpu_pct'] ?? 100))),
        'max_tasks' => max(0, min(8192, (int)($_POST['ff_max_tasks'] ?? 1024))),
        'max_content_procs' => max(1, min(8, (int)($_POST['ff_max_content_procs'] ?? 4))),
        'idle_timeout_min' => max(0, min(1440, (int)($_POST['ff_idle_timeout_min'] ?? 20))),
        'max_session_min' => max(0, min(1440, (int)($_POST['ff_max_session_min'] ?? 120))),
        'daily_quota_min' => max(0, min(1440, (int)($_POST['ff_daily_quota_min'] ?? 0))),
        'filter_mode' => (string)($_POST['ff_filter_mode'] ?? 'off'),
        'blocked_domains' => (string)($_POST['ff_blocked_domains'] ?? ''),
        'allowed_domains' => (string)($_POST['ff_allowed_domains'] ?? ''),
        'disable_addons' => !empty($_POST['ff_disable_addons']),
        'disable_private' => !empty($_POST['ff_disable_private']),
        'disable_downloads' => !empty($_POST['ff_disable_downloads']),
        'disable_about_config' => !empty($_POST['ff_disable_about_config']),
    ];
    [$rc, $msg] = call_mgr(['--api-firefox-set-limits', json_encode($payload, JSON_UNESCAPED_UNICODE)]);
    $okMsg = 'Firefox limits & policies saved / Limites et règles Firefox enregistrées.';
} elseif ($sub === 'firefox_kill') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    if ($u === '') {
        $msg = 'Invalid username.';
    } else {
        [$rc, $msg] = call_mgr(['--api-firefox-kill', $u]);
        $okMsg = 'Firefox session stopped / Session Firefox coupée.';
    }
} elseif ($sub === 'firefox_kill_all') {
    [$rc, $msg] = call_mgr(['--api-firefox-kill-all']);
    $okMsg = 'All Firefox sessions stopped / Toutes les sessions Firefox coupées.';
} elseif ($sub === 'firefox_toggle_user') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $allow = validate_bool_flag($_POST['allow'] ?? '1');
    if ($u === '' || $allow === null) {
        $msg = 'Invalid parameters.';
    } else {
        [$rc, $msg] = call_mgr(['--api-firefox-toggle-user', $u, $allow]);
        $okMsg = 'Firefox access updated / Accès Firefox mis à jour.';
    }
} elseif ($sub === 'firefox_user_quota') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    $rawQ = trim((string)($_POST['quota_min'] ?? ''));
    if ($u === '') {
        $msg = 'Invalid username.';
    } else {
        $val = ($rawQ === '') ? '' : (string)max(0, min(1440, (int)$rawQ));
        [$rc, $msg] = call_mgr(['--api-firefox-user-quota', $u, $val]);
        $okMsg = 'User Firefox quota updated / Quota Firefox utilisateur mis à jour.';
    }
} elseif ($sub === 'firefox_reset_usage') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    if ($u === '') {
        $msg = 'Invalid username.';
    } else {
        [$rc, $msg] = call_mgr(['--api-firefox-reset-usage', $u]);
        $okMsg = 'Daily Firefox usage reset / Compteur journalier Firefox réinitialisé.';
    }
} elseif ($sub === 'sec_set_settings') {
    $payload = [
        'require_2fa_admins' => !empty($_POST['sec_require_2fa_admins']),
        'require_2fa_all' => !empty($_POST['sec_require_2fa_all']),
        'session_idle_timeout_min' => max(0, min(1440, (int)($_POST['sec_idle_min'] ?? 60))),
        'hsts_enabled' => !empty($_POST['sec_hsts']),
        'fail2ban_enabled' => !empty($_POST['sec_f2b_enabled']),
        'fail2ban_maxretry' => max(2, min(20, (int)($_POST['sec_f2b_maxretry'] ?? 5))),
        'fail2ban_findtime_min' => max(1, min(1440, (int)($_POST['sec_f2b_findtime'] ?? 15))),
        'fail2ban_bantime_min' => max(5, min(43200, (int)($_POST['sec_f2b_bantime'] ?? 60))),
        'fail2ban_protect_ssh' => !empty($_POST['sec_f2b_ssh']),
        'trust_proxy_headers' => !empty($_POST['sec_trust_proxy']),
    ];
    set_time_limit(240);
    [$rc, $msg] = call_mgr(['--api-sec-set-settings', json_encode($payload, JSON_UNESCAPED_UNICODE)], 240);
    $okMsg = 'Security settings saved & applied / Paramètres de sécurité enregistrés et appliqués.';
} elseif ($sub === 'sec_apply_hardening') {
    $hsts = !empty($_POST['sec_hsts']) ? '1' : '0';
    [$rc, $msg] = call_mgr(['--api-sec-apply-hardening', $hsts], 60);
    $okMsg = 'Apache TLS & headers hardened / Durcissement Apache TLS appliqué.';
} elseif ($sub === 'sec_letsencrypt') {
    $dom = trim((string)($_POST['le_domain'] ?? ''));
    $em = trim((string)($_POST['le_email'] ?? ''));
    $mode = in_array(($_POST['le_mode'] ?? 'standalone'), ['standalone', 'webroot'], true) ? (string)$_POST['le_mode'] : 'standalone';
    if ($dom === '' || $em === '') {
        $msg = 'Domain and email are required.';
    } else {
        set_time_limit(300);
        [$rc, $msg] = call_mgr(['--api-sec-letsencrypt', $dom, $em, $mode], 300);
        $okMsg = "Let's Encrypt SSL certificate active for {$dom} / Certificat SSL Let's Encrypt activé.";
    }
} elseif ($sub === 'sec_f2b_unban') {
    $jail = trim((string)($_POST['jail'] ?? ''));
    $ip = trim((string)($_POST['ip'] ?? ''));
    if (!in_array($jail, ['isrbox-auth', 'sshd'], true) || filter_var($ip, FILTER_VALIDATE_IP) === false) {
        $msg = 'Invalid jail or IP address.';
    } else {
        [$rc, $msg] = call_mgr(['--api-sec-f2b-unban', $jail, $ip], 20);
        $okMsg = "IP {$ip} unbanned / IP {$ip} débannie.";
    }
} elseif ($sub === 'sec_2fa_reset_user') {
    $u = sanitize_username((string)($_POST['user'] ?? ''));
    if ($u === '') {
        $msg = 'Invalid username.';
    } else {
        [$rc, $msg] = call_mgr(['--api-sec-2fa-admin-reset', $u], 20);
        $okMsg = "2FA reset for {$u} / 2FA réinitialisée pour {$u}.";
    }
} elseif ($sub === 'webdav_set') {
    $en = !empty($_POST['webdav_enabled']) ? '1' : '0';
    $ro = !empty($_POST['webdav_read_only']) ? '1' : '0';
    [$rc, $msg] = call_mgr(['--api-webdav-set', $en, $ro], 45);
    $okMsg = $en === '1'
        ? 'WebDAV enabled & Apache proxy configured / WebDAV activé et proxy Apache configuré.'
        : 'WebDAV disabled / WebDAV désactivé.';
} elseif ($sub === 'office_install') {
    set_time_limit(660);
    [$rc, $msg] = call_mgr(['--api-office-install'], 660);
    $okMsg = 'Collabora Online (CODE) installed & started / Collabora Online installé et activé.';
} elseif ($sub === 'office_set') {
    $en = !empty($_POST['office_enabled']) ? '1' : '0';
    $ro = !empty($_POST['office_read_only']) ? '1' : '0';
    $mb = (string)max(5, min(1024, (int)($_POST['office_max_mb'] ?? 100)));
    set_time_limit(90);
    [$rc, $msg] = call_mgr(['--api-office-set', $en, $ro, $mb], 90);
    $okMsg = $en === '1'
        ? 'Collabora Office enabled & configured / Collabora Office activé et configuré.'
        : 'Collabora Office disabled / Collabora Office désactivé.';
} elseif ($sub === 'sec_switch_mode') {
    $mode = strtolower(trim((string)($_POST['net_mode'] ?? 'lan')));
    $port = trim((string)($_POST['net_port'] ?? ''));
    $dom = trim((string)($_POST['net_domain'] ?? ''));
    $domType = strtolower(trim((string)($_POST['net_domain_type'] ?? ($mode === 'lan' ? 'local' : 'internet'))));
    if (!in_array($domType, ['local', 'internet'], true)) {
        $domType = ($mode === 'lan') ? 'local' : 'internet';
    }
    if (!in_array($mode, ['lan', 'internet', 'gateway'], true)) {
        $msg = 'Invalid network mode (lan, internet, or gateway).';
    } elseif ($port !== '' && (!preg_match('/^\d{1,5}$/', $port) || (int)$port < 1 || (int)$port > 65535)) {
        $msg = 'Invalid HTTPS port (1-65535).';
    } else {
        $payload = [
            'mode' => $mode,
            'web_port' => $port,
            'domain_type' => $domType,
            'domain' => $dom,
            'wan_iface' => trim((string)($_POST['net_wan_iface'] ?? '')),
            'lan_iface' => trim((string)($_POST['net_lan_iface'] ?? '')),
            'lan_cidr' => trim((string)($_POST['net_lan_cidr'] ?? '')),
            'dhcp_enabled' => !empty($_POST['net_dhcp_enabled']),
            'dns_enabled' => !empty($_POST['net_dns_enabled']) || !empty($_POST['net_dhcp_enabled']),
            'dhcp_start' => trim((string)($_POST['net_dhcp_start'] ?? '')),
            'dhcp_end' => trim((string)($_POST['net_dhcp_end'] ?? '')),
            'dhcp_lease' => trim((string)($_POST['net_dhcp_lease'] ?? '24h')),
            'dns_upstream' => trim((string)($_POST['net_dns_upstream'] ?? '1.1.1.1,9.9.9.9')),
            'local_dns_records' => (string)($_POST['net_local_dns_records'] ?? ''),
            'issue_local_ca' => !empty($_POST['net_issue_local_ca']),
        ];
        if (isset($_POST['net_require_2fa_admins_present'])) {
            $payload['require_2fa_admins'] = !empty($_POST['net_require_2fa_admins']);
        } elseif (isset($_POST['net_require_2fa_admins'])) {
            $payload['require_2fa_admins'] = !empty($_POST['net_require_2fa_admins']);
        }
        set_time_limit(240);
        [$rc, $msg] = call_mgr(['--api-net-apply', json_encode($payload, JSON_UNESCAPED_UNICODE)], 240);
        if ($rc === 0) {
            $sw = json_decode($msg, true) ?: [];
            $newPort = (int)($sw['new_port'] ?? ($mode === 'lan' ? 8088 : 443));
            $portChanged = !empty($sw['port_changed']);
            $reqHost = preg_replace('/:\d+$/', '', (string)($_SERVER['HTTP_HOST'] ?? ''));
            $targetHost = $reqHost !== '' ? $reqHost : ($dom !== '' ? $dom : (string)($sw['lan_ip'] ?? ''));
            $portSuffix = ($newPort === 443) ? '' : (':' . $newPort);
            $newUrl = $targetHost !== '' ? ("https://{$targetHost}{$portSuffix}/") : '';
            $extraOut = [
                'port_changed' => $portChanged,
                'new_port' => $newPort,
                'new_url' => $newUrl,
                'network_mode' => $mode,
            ];
            if ($portChanged) {
                $refreshStatus = false;
            }
            if ($mode === 'gateway') {
                $okMsg = "Mode GATEWAY activé (HTTPS :{$newPort}, Firewall WAN + NAT LAN" . (!empty($payload['dhcp_enabled']) ? ' + DHCP/DNS' : '') . ").";
            } elseif ($mode === 'internet') {
                $okMsg = "Mode INTERNET activé (HTTPS :{$newPort}, Pare-feu strict, WebDAV ON).";
            } else {
                $okMsg = "Mode LAN activé (HTTPS :{$newPort}, sans pare-feu).";
            }
        }
    }
} elseif ($sub === 'sec_dns_check') {
    $dom = trim((string)($_POST['domain'] ?? ''));
    [$rc, $msg] = call_mgr(['--api-net-dns-check', $dom], 20);
    if ($rc === 0) {
        $res = json_decode($msg, true) ?: [];
        api_json(['ok' => true, 'dns' => $res]);
    }
    api_json(['ok' => false, 'error' => $msg]);
} elseif ($sub === 'sec_local_ca_issue') {
    $dom = trim((string)($_POST['domain'] ?? ''));
    set_time_limit(60);
    [$rc, $msg] = call_mgr(['--api-net-local-ca-issue', $dom], 60);
    $okMsg = 'Certificat HTTPS signé par la CA Locale IsrBox — téléchargez IsrBox-Local-CA.crt pour supprimer l\'avertissement.';
} elseif ($sub === 'install_module') {
    $mod = strtolower(trim((string)($_POST['module'] ?? '')));
    if (!in_array($mod, ['firefox', 'calibre', 'office', 'ai'], true)) {
        $msg = 'Invalid optional module name.';
    } else {
        set_time_limit(660);
        [$rc, $msg] = call_mgr(['--api-module-install', $mod], 660);
        $labels = [
            'firefox' => 'Firefox + TigerVNC/noVNC installed / installé.',
            'calibre' => 'Calibre (EPUB ↔ DOCX/MOBI) installed / installé.',
            'office' => 'IsrBox Office (Collabora Online) installed / installé.',
            'ai' => 'IsrBox AI (Ollama local) installed / installé.',
        ];
        $okMsg = $labels[$mod] ?? 'Module installed.';
    }
} elseif ($sub === 'qc_hub_setup') {
    $bdom = trim((string)($_POST['qc_base_domain'] ?? ''));
    $hhost = trim((string)($_POST['qc_hub_host'] ?? ''));
    $hport = trim((string)($_POST['qc_https_port'] ?? '443'));
    $wport = trim((string)($_POST['qc_wg_port'] ?? '51821'));
    $rl = trim((string)($_POST['qc_rate_limit'] ?? '0'));
    if ($bdom === '' || $hhost === '') {
        $msg = 'Base domain and public hub host are required.';
    } else {
        set_time_limit(120);
        [$rc, $msg] = call_mgr(['--api-qc-hub-setup', $bdom, $hhost, $hport, $wport, $rl], 120);
        $okMsg = "QuickConnect Hub active (*.{$bdom}) / Hub QuickConnect activé !";
    }
} elseif ($sub === 'qc_hub_add') {
    $slug = strtolower(trim((string)($_POST['qc_slug'] ?? '')));
    $lport = trim((string)($_POST['qc_local_port'] ?? '8088'));
    $note = trim((string)($_POST['qc_note'] ?? ''));
    if ($slug === '' || !preg_match('/^[a-z0-9][a-z0-9-]{0,31}$/', $slug)) {
        $msg = 'Invalid box name (lowercase letters, digits, -).';
    } else {
        set_time_limit(60);
        [$rc, $msg] = call_mgr(['--api-qc-hub-add', $slug, $lport, $note], 60);
        if ($rc === 0) {
            $j = json_decode($msg, true) ?: [];
            if (!empty($j['client'])) {
                $extraOut = ['qc_created_box' => $j['client']];
            }
            $okMsg = "QuickConnect box '{$slug}' created / Box '{$slug}' créée !";
        }
    }
} elseif ($sub === 'qc_hub_toggle') {
    $slug = strtolower(trim((string)($_POST['qc_slug'] ?? '')));
    $en = !empty($_POST['qc_enable']) ? '1' : '0';
    if ($slug === '' || !preg_match('/^[a-z0-9][a-z0-9-]{0,31}$/', $slug)) {
        $msg = 'Invalid box slug.';
    } else {
        [$rc, $msg] = call_mgr(['--api-qc-hub-toggle', $slug, $en], 45);
        $okMsg = $en === '1' ? "Box '{$slug}' enabled / activée." : "Box '{$slug}' paused / en pause.";
    }
} elseif ($sub === 'qc_hub_del') {
    $slug = strtolower(trim((string)($_POST['qc_slug'] ?? '')));
    if ($slug === '' || !preg_match('/^[a-z0-9][a-z0-9-]{0,31}$/', $slug)) {
        $msg = 'Invalid box slug.';
    } else {
        [$rc, $msg] = call_mgr(['--api-qc-hub-del', $slug], 45);
        $okMsg = "Box '{$slug}' deleted / supprimée.";
    }
} elseif ($sub === 'qc_hub_ssl') {
    $slug = strtolower(trim((string)($_POST['qc_slug'] ?? '')));
    $em = trim((string)($_POST['qc_le_email'] ?? ''));
    if ($slug === '' || !preg_match('/^[a-z0-9][a-z0-9-]{0,31}$/', $slug) || !filter_var($em, FILTER_VALIDATE_EMAIL)) {
        $msg = 'Valid box name and email are required for Let\'s Encrypt.';
    } else {
        set_time_limit(300);
        [$rc, $msg] = call_mgr(['--api-qc-hub-ssl', $slug, $em], 300);
        $okMsg = "Let's Encrypt SSL active for '{$slug}' / Certificat SSL activé !";
    }
} elseif ($sub === 'qc_client_activate') {
    $code = trim((string)($_POST['qc_code'] ?? ''));
    if ($code === '') {
        $msg = 'Activation code is required.';
    } else {
        set_time_limit(60);
        [$rc, $msg] = call_mgr(['--api-qc-client-activate', $code], 60);
        $okMsg = 'QuickConnect active! Scan the QR code from your phone / QuickConnect activé !';
    }
} elseif ($sub === 'qc_client_deactivate') {
    [$rc, $msg] = call_mgr(['--api-qc-client-deactivate'], 30);
    $okMsg = 'QuickConnect disconnected / Déconnecté.';
} elseif ($sub === 'store_admin_save') {
    $appId = strtolower(trim((string)($_POST['app_id'] ?? '')));
    if ($appId === '' || !preg_match('/^[a-z0-9_-]{1,32}$/', $appId)) {
        $msg = 'Invalid application ID.';
    } else {
        $patch = [];
        if (array_key_exists('enabled', $_POST)) {
            $patch['enabled'] = in_array(strtolower(trim((string)$_POST['enabled'])), ['1', 'true', 'yes', 'on'], true);
        }
        if (array_key_exists('default_pinned', $_POST)) {
            $patch['default_pinned'] = in_array(strtolower(trim((string)$_POST['default_pinned'])), ['1', 'true', 'yes', 'on'], true);
        }
        if (array_key_exists('access_mode', $_POST)) {
            $am = strtolower(trim((string)$_POST['access_mode']));
            if (in_array($am, ['all', 'allow', 'deny'], true)) {
                $patch['access_mode'] = $am;
            }
        }
        foreach (['allowed_users', 'allowed_groups', 'denied_users', 'denied_groups'] as $k) {
            if (array_key_exists($k, $_POST)) {
                $rawList = $_POST[$k];
                if (is_string($rawList)) {
                    $dec = json_decode($rawList, true);
                    $rawList = is_array($dec) ? $dec : array_filter(array_map('trim', explode(',', $rawList)));
                }
                $patch[$k] = is_array($rawList) ? array_values(array_filter(array_map('strval', $rawList))) : [];
            }
        }
        [$rc, $msg] = call_mgr(['--api-store-admin-save', $appId, json_encode($patch, JSON_UNESCAPED_UNICODE)]);
        $okMsg = "App Store updated ({$appId}) / App Store mis à jour.";
    }
} elseif ($sub === 'store_admin_bulk') {
    $preset = strtolower(trim((string)($_POST['preset'] ?? '')));
    $allowedPresets = ['enable_all', 'pin_all_default', 'minimal_default', 'disable_games', 'enable_games'];
    if (!in_array($preset, $allowedPresets, true)) {
        $msg = 'Invalid App Store bulk preset.';
    } else {
        [$rc, $msg] = call_mgr(['--api-store-admin-bulk', $preset]);
        $okMsg = 'App Store preset applied / Préréglage App Store appliqué.';
    }
} elseif ($sub === 'store_admin_install') {
    $mod = strtolower(trim((string)($_POST['module'] ?? '')));
    $appId = strtolower(trim((string)($_POST['app_id'] ?? '')));
    if (!in_array($mod, ['firefox', 'calibre', 'office', 'ai'], true)) {
        $msg = 'Invalid optional module name.';
    } else {
        set_time_limit(660);
        [$rc, $msg] = call_mgr(['--api-module-install', $mod], 660);
        if ($rc === 0 && $appId !== '' && preg_match('/^[a-z0-9_-]{1,32}$/', $appId)) {
            call_mgr(['--api-store-admin-save', $appId, json_encode(['enabled' => true])]);
        }
        $labels = [
            'firefox' => 'Firefox installé et activé dans l\'App Store.',
            'calibre' => 'Calibre (EPUB) installé et activé dans l\'App Store.',
            'office' => 'IsrBox Office installé et activé dans l\'App Store.',
            'ai' => 'IsrBox AI (Ollama local) installé et activé ! Téléchargement du modèle recommandé lancé en arrière-plan.',
        ];
        $okMsg = $labels[$mod] ?? 'Module installed.';
    }
} elseif ($sub === 'ai_install') {
    set_time_limit(660);
    [$rc, $msg] = call_mgr(['--api-ai-admin-install'], 660);
    $okMsg = 'Ollama installé et démarré sur 127.0.0.1:11434 ! Téléchargement du modèle recommandé en cours…';
} elseif ($sub === 'ai_start') {
    [$rc, $msg] = call_mgr(['--api-ai-admin-start'], 45);
    $okMsg = 'Service IA Locale (Ollama) démarré.';
} elseif ($sub === 'ai_stop') {
    [$rc, $msg] = call_mgr(['--api-ai-admin-stop'], 30);
    $okMsg = 'Service IA Locale (Ollama) arrêté.';
} elseif ($sub === 'ai_save') {
    $patch = [];
    if (array_key_exists('enabled', $_POST)) {
        $patch['enabled'] = in_array(strtolower(trim((string)$_POST['enabled'])), ['1', 'true', 'yes', 'on'], true);
    }
    if (array_key_exists('mode', $_POST)) {
        $patch['mode'] = strtolower(trim((string)$_POST['mode'])) === 'remote' ? 'remote' : 'local';
    }
    if (array_key_exists('remote_url', $_POST)) {
        $patch['remote_url'] = trim((string)$_POST['remote_url']);
    }
    if (array_key_exists('default_model', $_POST)) {
        $patch['default_model'] = trim((string)$_POST['default_model']);
    }
    if (array_key_exists('cpu_threads', $_POST)) {
        $patch['cpu_threads'] = (int)$_POST['cpu_threads'];
    }
    if (array_key_exists('max_tokens', $_POST)) {
        $patch['max_tokens'] = (int)$_POST['max_tokens'];
    }
    if (array_key_exists('context_chars', $_POST)) {
        $patch['context_chars'] = (int)$_POST['context_chars'];
    }
    if (array_key_exists('temperature', $_POST)) {
        $patch['temperature'] = (float)$_POST['temperature'];
    }
    if (array_key_exists('system_prompt', $_POST)) {
        $patch['system_prompt'] = trim((string)$_POST['system_prompt']);
    }
    [$rc, $msg] = call_mgr(['--api-ai-admin-save', json_encode($patch, JSON_UNESCAPED_UNICODE)], 20);
    $okMsg = 'Configuration IA Locale enregistrée.';
} elseif ($sub === 'ai_pull') {
    $model = trim((string)($_POST['model'] ?? ''));
    if ($model === '' || !preg_match('/^[a-zA-Z0-9][a-zA-Z0-9._:\/-]{1,79}$/', $model)) {
        $msg = 'Invalid model name.';
    } else {
        [$rc, $msg] = call_mgr(['--api-ai-admin-pull', $model], 30);
        $okMsg = "Téléchargement du modèle « {$model} » lancé en arrière-plan.";
    }
} elseif ($sub === 'ai_pull_status') {
    $refreshStatus = false;
    [$rc, $out] = call_mgr(['--api-ai-admin-pull-status'], 15);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $dec = json_decode($out, true) ?: [];
    $dec['ok'] = true;
    api_json($dec);
} elseif ($sub === 'ai_delete_model') {
    $model = trim((string)($_POST['model'] ?? ''));
    if ($model === '' || !preg_match('/^[a-zA-Z0-9][a-zA-Z0-9._:\/-]{1,79}$/', $model)) {
        $msg = 'Invalid model name.';
    } else {
        [$rc, $msg] = call_mgr(['--api-ai-admin-delete-model', $model], 30);
        $okMsg = "Modèle « {$model} » supprimé.";
    }
} elseif ($sub === 'ai_task_save') {
    $payload = [
        'id' => trim((string)($_POST['task_id'] ?? '')),
        'name' => trim((string)($_POST['name'] ?? '')),
        'task_type' => trim((string)($_POST['task_type'] ?? 'server_briefing')),
        'enabled' => in_array(strtolower(trim((string)($_POST['enabled'] ?? '1'))), ['1', 'true', 'yes', 'on'], true),
        'schedule_kind' => trim((string)($_POST['schedule_kind'] ?? 'daily')),
        'schedule_time' => trim((string)($_POST['schedule_time'] ?? '07:30')),
        'schedule_dow' => (int)($_POST['schedule_dow'] ?? 0),
        'model' => trim((string)($_POST['model'] ?? '')),
        'custom_prompt' => trim((string)($_POST['custom_prompt'] ?? '')),
        'threshold_disk_pct' => (int)($_POST['threshold_disk_pct'] ?? 85),
        'save_to_home' => in_array(strtolower(trim((string)($_POST['save_to_home'] ?? '1'))), ['1', 'true', 'yes', 'on'], true),
        'save_owner' => trim((string)($_POST['save_owner'] ?? $cur_user)),
    ];
    [$rc, $msg] = call_mgr(['--api-ai-task-save', $cur_user, json_encode($payload, JSON_UNESCAPED_UNICODE)], 25);
    $okMsg = 'Tâche automatique IA enregistrée.';
} elseif ($sub === 'ai_task_toggle') {
    $tid = trim((string)($_POST['task_id'] ?? ''));
    $en = in_array(strtolower(trim((string)($_POST['enabled'] ?? '1'))), ['1', 'true', 'yes', 'on'], true) ? '1' : '0';
    if ($tid === '' || !preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $tid)) {
        $msg = 'Invalid task ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-ai-task-toggle', $tid, $en], 15);
        $okMsg = $en === '1' ? 'Tâche automatique activée.' : 'Tâche automatique mise en pause.';
    }
} elseif ($sub === 'ai_task_del') {
    $tid = trim((string)($_POST['task_id'] ?? ''));
    if ($tid === '' || !preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $tid)) {
        $msg = 'Invalid task ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-ai-task-del', $tid], 15);
        $okMsg = 'Tâche automatique supprimée.';
    }
} elseif ($sub === 'ai_task_run') {
    $tid = trim((string)($_POST['task_id'] ?? ''));
    if ($tid === '' || !preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $tid)) {
        $msg = 'Invalid task ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-ai-task-run', $tid], 20);
        $okMsg = 'Tâche IA lancée en arrière-plan… Le rapport apparaîtra automatiquement dès la fin.';
    }
} elseif ($sub === 'ai_run_get') {
    $refreshStatus = false;
    $rid = trim((string)($_POST['run_id'] ?? ''));
    if ($rid === '' || !preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $rid)) {
        api_json(['ok' => false, 'error' => 'Invalid report ID.']);
    }
    [$rc, $out] = call_mgr(['--api-ai-run-get', $rid], 15);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $dec = json_decode($out, true) ?: [];
    $dec['ok'] = true;
    api_json($dec);
} elseif ($sub === 'ai_run_del') {
    $rid = trim((string)($_POST['run_id'] ?? ''));
    if ($rid === '' || !preg_match('/^[a-zA-Z0-9_-]{4,40}$/', $rid)) {
        $msg = 'Invalid report ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-ai-run-del', $rid], 15);
        $okMsg = 'Rapport supprimé.';
    }
} elseif ($sub === 'perf_clear_cache') {
    $refreshStatus = false;
    [$rc, $out] = call_mgr(['--api-perf-clear-cache'], 15);
    if ($rc === 0) {
        $dec = json_decode($out, true) ?: [];
        $cleared = (int)($dec['cleared_entries'] ?? 0);
        $okMsg = "Cache RAM vidé ({$cleared} entrée(s)).";
        $extraOut = ['perf_clear' => $dec];
    } else {
        $msg = $out;
    }
} elseif ($sub === 'perf_apply') {
    $refreshStatus = false;
    [$rc, $out] = call_mgr(['--api-perf-apply'], 90);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec)) {
        $parts = [];
        foreach (['mariadb' => 'MariaDB', 'php_opcache' => 'PHP OPcache', 'apache' => 'Apache'] as $k => $lbl) {
            if (!empty($dec[$k]['ok'])) {
                $parts[] = "{$lbl} ✓";
            } elseif (!empty($dec[$k]['detail'])) {
                $parts[] = "{$lbl} ⚠ ({$dec[$k]['detail']})";
            }
        }
        $okMsg = 'Optimisation serveur appliquée : ' . implode(' · ', $parts);
        $extraOut = ['perf_apply' => $dec];
    } else {
        $msg = $out ?: 'Échec optimisation serveur.';
    }
} elseif ($sub === 'backup_start') {
    $refreshStatus = false;
    $note = mb_substr(trim((string)($_POST['note'] ?? '')), 0, 240);
    [$rc, $out] = call_mgr(['--api-backup-start', $note], 15);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec)) {
        $okMsg = !empty($dec['already_running'])
            ? 'Une sauvegarde est déjà en cours…'
            : 'Sauvegarde lancée en arrière-plan…';
        $extraOut = ['job' => $dec['job'] ?? [], 'already_running' => !empty($dec['already_running'])];
    } else {
        $msg = $out ?: 'Impossible de démarrer la sauvegarde.';
    }
} elseif ($sub === 'backup_verify') {
    $id = (int)($_POST['backup_id'] ?? 0);
    if ($id <= 0) {
        $msg = 'Invalid backup ID.';
    } else {
        [$rc, $out] = call_mgr(['--api-backup-verify', (string)$id], 120);
        $dec = json_decode($out, true);
        if ($rc === 0 && is_array($dec)) {
            $okMsg = !empty($dec['ok'])
                ? 'Intégrité vérifiée : archive, SHA-256 et dump SQL 100 % valides.'
                : ('Intégrité compromise : ' . implode(' · ', $dec['errors'] ?? ['Erreur inconnue']));
            $extraOut = ['verify' => $dec];
            if (empty($dec['ok'])) {
                $rc = 1;
                $msg = $okMsg;
            }
        } else {
            $msg = $out ?: 'Échec vérification.';
        }
    }
} elseif ($sub === 'backup_lock') {
    $id = (int)($_POST['backup_id'] ?? 0);
    $lk = in_array(strtolower(trim((string)($_POST['locked'] ?? '1'))), ['1', 'true', 'yes', 'on'], true) ? '1' : '0';
    if ($id <= 0) {
        $msg = 'Invalid backup ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-backup-lock', (string)$id, $lk], 15);
        $okMsg = $lk === '1' ? 'Sauvegarde verrouillée (protégée).' : 'Sauvegarde déverrouillée.';
    }
} elseif ($sub === 'backup_note') {
    $id = (int)($_POST['backup_id'] ?? 0);
    $note = mb_substr(trim((string)($_POST['note'] ?? '')), 0, 240);
    if ($id <= 0) {
        $msg = 'Invalid backup ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-backup-note', (string)$id, $note], 15);
        $okMsg = 'Note enregistrée.';
    }
} elseif ($sub === 'backup_download_enc') {
    $id = (int)($_POST['backup_id'] ?? 0);
    $encPw = (string)($_POST['enc_password'] ?? '');
    if ($id <= 0) {
        http_response_code(400);
        exit('Invalid backup ID.');
    }
    if ($encPw !== '' && strlen($encPw) < 4) {
        http_response_code(400);
        exit('Password must be at least 4 characters.');
    }
    ignore_user_abort(true);
    [$dlRc, $dlOut] = call_mgr(['--api-backup-download', (string)$id, $encPw], 120);
    $meta = json_decode($dlOut, true);
    $stagedPath = ($dlRc === 0 && is_array($meta)) ? api_assert_staged_in_tmp((string)($meta['path'] ?? '')) : null;
    if ($stagedPath !== null) {
        register_shutdown_function(function () use ($stagedPath) {
            if (is_file($stagedPath)) @unlink($stagedPath);
        });
        while (ob_get_level() > 0) { @ob_end_clean(); }
        header('Content-Type: application/octet-stream');
        header('Cache-Control: no-store, private');
        header('Content-Disposition: attachment; filename="' . str_replace(['"', "\r", "\n"], '', (string)$meta['name']) . '"');
        header('Content-Length: ' . (int)$meta['size']);
        readfile($stagedPath);
        exit;
    }
    http_response_code(404);
    exit($dlOut !== '' ? $dlOut : 'Archive not found.');
} elseif ($sub === 'backup_import') {
    $mode = trim((string)($_POST['import_mode'] ?? 'inspect'));
    if (!in_array($mode, ['inspect', 'db_only', 'sys_only', 'db_and_sys'], true)) {
        $mode = 'inspect';
    }
    $encPw = (string)($_POST['enc_password'] ?? '');
    if ($mode === 'inspect') {
        $refreshStatus = false;
    }
    if (empty($_FILES['bundle_file']) || !is_uploaded_file($_FILES['bundle_file']['tmp_name'])) {
        $msg = 'Veuillez sélectionner un fichier archive (.tar.gz ou .tar.gz.enc).';
    } else {
        $tmpDest = TMP_UPLOAD_DIR . '/imp_' . bin2hex(random_bytes(10)) . '.bin';
        if (!@move_uploaded_file($_FILES['bundle_file']['tmp_name'], $tmpDest)) {
            $msg = 'Impossible de réceptionner le fichier importé.';
        } else {
            @chmod($tmpDest, 0640);
            try {
                [$rc, $out] = call_mgr(['--api-backup-import', $tmpDest, $mode, $encPw], 180);
                $dec = json_decode($out, true);
                if ($rc === 0 && is_array($dec)) {
                    $extraOut = ['import_result' => $dec];
                    $okMsg = $mode === 'inspect'
                        ? 'Archive analysée avec succès.'
                        : ('Import restauré : ' . implode(', ', $dec['restored'] ?? ['OK']));
                } else {
                    $msg = $out ?: 'Erreur lors de l’import de l’archive.';
                }
            } finally {
                if (is_file($tmpDest)) @unlink($tmpDest);
            }
        }
    }
} elseif ($sub === 'backup_offsite_save') {
    $payload = [
        'enabled' => in_array(strtolower(trim((string)($_POST['enabled'] ?? '0'))), ['1', 'true', 'yes', 'on'], true),
        'host' => trim((string)($_POST['host'] ?? '')),
        'port' => (int)($_POST['port'] ?? 22),
        'user' => trim((string)($_POST['user'] ?? '')),
        'remote_path' => trim((string)($_POST['remote_path'] ?? '/backups/isrbox')),
        'sync_mode' => trim((string)($_POST['sync_mode'] ?? 'system_only')),
        'auto_after_backup' => in_array(strtolower(trim((string)($_POST['auto_after_backup'] ?? '0'))), ['1', 'true', 'yes', 'on'], true),
    ];
    [$rc, $out] = call_mgr(['--api-backup-offsite-set', json_encode($payload, JSON_UNESCAPED_UNICODE)], 20);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec)) {
        $okMsg = 'Configuration de synchronisation hors-site enregistrée.';
        $extraOut = ['offsite' => $dec['offsite'] ?? []];
    } else {
        $msg = $out ?: 'Erreur sauvegarde configuration hors-site.';
    }
} elseif ($sub === 'backup_offsite_test') {
    $refreshStatus = false;
    [$rc, $out] = call_mgr(['--api-backup-offsite-test'], 25);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec) && !empty($dec['ok'])) {
        $okMsg = (string)($dec['detail'] ?? 'Connexion SSH réussie.');
    } else {
        $rc = 1;
        $msg = (is_array($dec) ? (string)($dec['detail'] ?? '') : '') ?: ($out ?: 'Échec du test SSH.');
    }
} elseif ($sub === 'backup_offsite_run') {
    [$rc, $out] = call_mgr(['--api-backup-offsite-run'], 180);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec) && !empty($dec['ok'])) {
        $okMsg = (string)($dec['detail'] ?? 'Synchronisation hors-site terminée.');
    } else {
        $rc = 1;
        $msg = (is_array($dec) ? (string)($dec['detail'] ?? '') : '') ?: ($out ?: 'Échec synchronisation hors-site.');
    }
} elseif ($sub === 'chat_admin_save') {
    $payload = [
        'display_name' => trim((string)($_POST['display_name'] ?? '')),
        'public_url' => trim((string)($_POST['public_url'] ?? '')),
        'federation_enabled' => in_array(strtolower(trim((string)($_POST['federation_enabled'] ?? '0'))), ['1', 'true', 'yes', 'on'], true),
        'share_directory' => in_array(strtolower(trim((string)($_POST['share_directory'] ?? '0'))), ['1', 'true', 'yes', 'on'], true),
        'allow_self_signed' => in_array(strtolower(trim((string)($_POST['allow_self_signed'] ?? '0'))), ['1', 'true', 'yes', 'on'], true),
    ];
    [$rc, $out] = call_mgr(['--api-chat-admin-save', json_encode($payload, JSON_UNESCAPED_UNICODE)], 15);
    $okMsg = 'Configuration Chat & Fédération enregistrée.';
    if ($rc !== 0) $msg = $out;
} elseif ($sub === 'chat_pair_gen') {
    $refreshStatus = false;
    $cur_user = (string)($ctx['user'] ?? 'admin');
    [$rc, $out] = call_mgr(['--api-chat-admin-pair-gen', $cur_user], 15);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec) && !empty($dec['code'])) {
        $okMsg = 'Code d’appairage généré (valable 30 min).';
        $extraOut = ['pairing' => $dec];
    } else {
        $rc = 1;
        $msg = $out ?: 'Impossible de générer le code d’appairage.';
    }
} elseif ($sub === 'chat_pair_accept') {
    $code = trim((string)($_POST['pairing_code'] ?? ''));
    $ovUrl = trim((string)($_POST['override_url'] ?? ''));
    if ($code === '') {
        $msg = 'Veuillez coller un code ISRBOX-PEER-...';
    } else {
        $mgrArgs = ['--api-chat-admin-pair-accept', $code];
        if ($ovUrl !== '') $mgrArgs[] = $ovUrl;
        [$rc, $out] = call_mgr($mgrArgs, 25);
        $dec = json_decode($out, true);
        if ($rc === 0 && is_array($dec) && !empty($dec['ok'])) {
            $pName = (string)($dec['peer_name'] ?? 'Serveur distant');
            $uCnt = (int)($dec['remote_users'] ?? 0);
            $okMsg = "Serveur « {$pName} » appairé avec succès ({$uCnt} utilisateur(s) découvert(s)).";
        } else {
            $rc = 1;
            $msg = (is_array($dec) ? (string)($dec['error'] ?? '') : '') ?: ($out ?: 'Échec de l’appairage.');
        }
    }
} elseif ($sub === 'chat_peer_ping') {
    $pid = (int)($_POST['peer_id'] ?? 0);
    if ($pid <= 0) {
        $msg = 'Invalid peer ID.';
    } else {
        [$rc, $out] = call_mgr(['--api-chat-admin-peer-ping', (string)$pid], 20);
        $dec = json_decode($out, true);
        if ($rc === 0 && is_array($dec) && !empty($dec['ok'])) {
            $okMsg = (string)($dec['detail'] ?? 'Serveur joignable.');
        } else {
            $rc = 1;
            $msg = (is_array($dec) ? (string)($dec['error'] ?? '') : '') ?: ($out ?: 'Serveur injoignable.');
        }
    }
} elseif ($sub === 'chat_peer_toggle') {
    $pid = (int)($_POST['peer_id'] ?? 0);
    $en = in_array(strtolower(trim((string)($_POST['enabled'] ?? '1'))), ['1', 'true', 'yes', 'on'], true) ? '1' : '0';
    if ($pid <= 0) {
        $msg = 'Invalid peer ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-chat-admin-peer-toggle', (string)$pid, $en], 15);
        $okMsg = $en === '1' ? 'Serveur pair activé.' : 'Serveur pair mis en pause.';
    }
} elseif ($sub === 'chat_peer_del') {
    $pid = (int)($_POST['peer_id'] ?? 0);
    if ($pid <= 0) {
        $msg = 'Invalid peer ID.';
    } else {
        [$rc, $msg] = call_mgr(['--api-chat-admin-peer-del', (string)$pid], 15);
        $okMsg = 'Serveur pair supprimé.';
    }
} elseif ($sub === 'chat_flush_outbox') {
    [$rc, $out] = call_mgr(['--api-chat-admin-flush'], 30);
    $dec = json_decode($out, true);
    if ($rc === 0 && is_array($dec)) {
        $okMsg = 'Synchronisation terminée : ' . (int)($dec['sent'] ?? 0) . ' envoyé(s), ' . (int)($dec['pulled'] ?? 0) . ' récupéré(s), ' . (int)($dec['failed'] ?? 0) . ' en échec.';
    } else {
        $msg = $out ?: 'Erreur envoi file d’attente.';
    }
}

$statusObj = null;
if ($rc === 0 && $refreshStatus) {
    [$stRc, $stJson] = call_mgr(['--api-status']);
    if ($stRc === 0) {
        $statusObj = json_decode($stJson, true) ?: [];
    }
}

$out = [
    'ok' => $rc === 0,
    'message' => $rc === 0 ? $okMsg : $msg,
    'error' => $rc === 0 ? '' : $msg,
    'status' => $statusObj
];
if (!empty($extraOut) && is_array($extraOut)) {
    $out = array_merge($out, $extraOut);
}
api_json($out);
