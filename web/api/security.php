<?php
declare(strict_types=1);

require_once __DIR__ . '/_common.php';

if (($_SERVER['REQUEST_METHOD'] ?? '') === 'GET' && !empty($_GET['download_win_drive'])) {
    $auth = api_require_auth(false);
    $curUser = $auth['user'];
    $lang = strtolower(trim((string)($_GET['lang'] ?? 'fr')));
    if (!in_array($lang, ['fr', 'en', 'es'], true)) {
        $lang = 'fr';
    }

    $clientDir = dirname(__DIR__, 2) . '/clients/windows-drive';
    $csPath = $clientDir . '/IsrBoxDrive.cs';
    $cmdPath = $clientDir . '/Install-IsrBox-Drive.cmd';
    $readmePath = $clientDir . '/README.txt';
    if (!is_file($csPath) || !is_file($cmdPath)) {
        http_response_code(404);
        header('Content-Type: text/plain; charset=utf-8');
        exit('IsrBox Drive Windows client files not found on server.');
    }

    $scheme = api_is_https() ? 'https' : 'http';
    $host = preg_replace('/[^a-zA-Z0-9.\-:\[\]]/', '', (string)($_SERVER['HTTP_HOST'] ?? 'localhost:8088'));
    $serverUrl = $scheme . '://' . $host . '/webdav/';

    $readOnly = false;
    [$wRc, $wOut] = call_mgr(['--api-webdav-status', $curUser], 15);
    if ($wRc === 0) {
        $wDec = json_decode($wOut, true);
        if (is_array($wDec) && !empty($wDec['read_only'])) {
            $readOnly = true;
        }
    }

    $cfgJson = json_encode([
        'server_url' => $serverUrl,
        'share_path' => '/',
        'username' => $curUser,
        'password_dpapi' => '',
        'drive_letter' => 'Z',
        'read_only' => $readOnly,
        'auto_mount' => true,
        'start_with_windows' => false,
        'lang' => $lang,
    ], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES);

    $toCrlf = static function (string $s): string {
        return str_replace("\n", "\r\n", str_replace("\r\n", "\n", $s));
    };

    $entries = [
        'IsrBox-Drive/IsrBoxDrive.cs' => (string)file_get_contents($csPath),
        'IsrBox-Drive/Install-IsrBox-Drive.cmd' => $toCrlf((string)file_get_contents($cmdPath)),
        'IsrBox-Drive/config.json' => $toCrlf((string)$cfgJson . "\n"),
    ];
    if (is_file($readmePath)) {
        $entries['IsrBox-Drive/README.txt'] = $toCrlf((string)file_get_contents($readmePath));
    }

    // Pure-PHP ZIP builder (works even without php-zip extension)
    $useDeflate = function_exists('gzdeflate');
    $localData = '';
    $centralDir = '';
    $offset = 0;
    $count = 0;
    $dosTime = 0;
    $dosDate = ((2026 - 1980) << 9) | (12 << 5) | 29;
    foreach ($entries as $name => $raw) {
        $crc = crc32($raw);
        $uLen = strlen($raw);
        if ($useDeflate) {
            $comp = gzdeflate($raw, 6);
            $method = 8;
        } else {
            $comp = $raw;
            $method = 0;
        }
        $cLen = strlen($comp);
        $nLen = strlen($name);

        $localHdr = pack('VvvvvvVVVvv', 0x04034b50, 20, 0x0800, $method, $dosTime, $dosDate, $crc, $cLen, $uLen, $nLen, 0) . $name;
        $localData .= $localHdr . $comp;

        $centralDir .= pack('VvvvvvvVVVvvvvvVV', 0x02014b50, 20, 20, 0x0800, $method, $dosTime, $dosDate, $crc, $cLen, $uLen, $nLen, 0, 0, 0, 0, 32, $offset) . $name;
        $offset += strlen($localHdr) + $cLen;
        $count++;
    }
    $eocd = pack('VvvvvVVv', 0x06054b50, 0, 0, $count, $count, strlen($centralDir), $offset, 0);
    $zipBytes = $localData . $centralDir . $eocd;

    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    header('Content-Type: application/zip');
    header('Content-Disposition: attachment; filename="IsrBox-Drive-Windows.zip"');
    header('Content-Length: ' . strlen($zipBytes));
    header('Cache-Control: no-store, private');
    echo $zipBytes;
    exit;
}

api_require_post();
$action = trim((string)($_POST['action'] ?? ''));
$allowSetup = in_array($action, ['2fa_status', '2fa_begin', '2fa_confirm'], true);
$auth = api_require_auth($allowSetup);
$curUser = $auth['user'];
$isAdmin = $auth['is_admin'];

$isSensitive2fa = in_array($action, ['2fa_confirm', '2fa_disable', '2fa_regen_codes'], true);
if ($isSensitive2fa && api_rate_limit('sec2fa', $curUser, 6, 900, 'check')) {
    api_json(['ok' => false, 'error' => 'Too many 2FA verification attempts. Please wait 15 minutes.'], 429);
}

switch ($action) {
    case '2fa_status':
        [$rc, $out] = call_mgr(['--api-sec-2fa-status', $curUser, $isAdmin ? '1' : '0'], 20);
        break;

    case '2fa_begin':
        [$rc, $out] = call_mgr(['--api-sec-2fa-begin', $curUser], 20);
        break;

    case '2fa_confirm':
        $code = trim((string)($_POST['code'] ?? ''));
        [$rc, $out] = call_mgr(['--api-sec-2fa-confirm', $curUser, $code], 20);
        break;

    case '2fa_disable':
        $code = trim((string)($_POST['code'] ?? ''));
        [$rc, $out] = call_mgr(['--api-sec-2fa-disable', $curUser, $code], 20);
        break;

    case '2fa_regen_codes':
        $code = trim((string)($_POST['code'] ?? ''));
        [$rc, $out] = call_mgr(['--api-sec-2fa-regen-codes', $curUser, $code], 20);
        break;

    case 'webdav_status':
        [$rc, $out] = call_mgr(['--api-webdav-status', $curUser], 20);
        break;

    case 'webdav_app_pass_create':
        $label = trim((string)($_POST['label'] ?? 'WebDAV Device'));
        [$rc, $out] = call_mgr(['--api-webdav-app-pass-create', $curUser, $label], 20);
        break;

    case 'webdav_app_pass_revoke':
        $pid = (string)max(0, (int)($_POST['id'] ?? 0));
        [$rc, $out] = call_mgr(['--api-webdav-app-pass-revoke', $curUser, $pid], 20);
        break;

    default:
        api_json(['ok' => false, 'error' => 'Unknown security action.'], 400);
}

$decoded = json_decode($out, true);
if ($rc !== 0) {
    if ($isSensitive2fa) {
        api_rate_limit('sec2fa', $curUser, 6, 900, 'fail');
        usleep(350000);
    }
    $errMsg = (is_array($decoded) && !empty($decoded['error'])) ? (string)$decoded['error'] : ($out ?: 'Security backend error.');
    api_json(['ok' => false, 'error' => $errMsg], 200);
}
if (!is_array($decoded)) {
    api_json(['ok' => false, 'error' => 'Invalid response from security engine.'], 500);
}
if (!array_key_exists('ok', $decoded)) {
    $decoded['ok'] = true;
}
if ($isSensitive2fa) {
    if (!empty($decoded['ok'])) {
        api_rate_limit('sec2fa', $curUser, 6, 900, 'clear');
    } else {
        api_rate_limit('sec2fa', $curUser, 6, 900, 'fail');
        usleep(350000);
    }
}
if ($action === '2fa_confirm' && !empty($decoded['ok']) && !empty($decoded['enabled'])) {
    api_clear_force_2fa_setup();
}
api_json($decoded);
