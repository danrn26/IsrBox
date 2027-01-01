<?php
declare(strict_types=1);
/**
 * IsrBox Built-in CalDAV Server (RFC 4791)
 * Allows iOS, Android (DAVx5), macOS Calendar, Thunderbird & Evolution to sync IsrBox Calendar natively.
 * Endpoint URL: https://<host>/api/caldav.php/
 */
require_once __DIR__ . '/_common.php';

if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

// Parse HTTP Basic Auth credentials (supports both Apache PHP_AUTH and CGI/FastCGI HTTP_AUTHORIZATION)
$authUser = (string)($_SERVER['PHP_AUTH_USER'] ?? '');
$authPass = (string)($_SERVER['PHP_AUTH_PW'] ?? '');
if ($authUser === '' && !empty($_SERVER['HTTP_AUTHORIZATION'])) {
    if (preg_match('/^Basic\s+(.+)$/i', trim((string)$_SERVER['HTTP_AUTHORIZATION']), $m)) {
        $dec = base64_decode($m[1], true);
        if (is_string($dec) && str_contains($dec, ':')) {
            [$authUser, $authPass] = explode(':', $dec, 2);
        }
    }
}

function caldav_unauth(): never {
    header('WWW-Authenticate: Basic realm="IsrBox CalDAV"');
    http_response_code(401);
    exit('Authentication required');
}

function caldav_xml_esc(string $s): string {
    return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

if ($method === 'OPTIONS') {
    header('Allow: OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT');
    header('DAV: 1, 3, calendar-access');
    http_response_code(200);
    exit;
}

$authUser = trim($authUser);
if ($authUser === '' || $authPass === '' || !preg_match('/^[a-zA-Z0-9._-]{1,64}$/', $authUser)) {
    caldav_unauth();
}

[$arc, $aout] = call_mgr(['--api-auth', $authUser, $authPass]);
if ($arc !== 0) {
    caldav_unauth();
}

$base = '/api/caldav.php';
$pathInfo = '/' . ltrim((string)($_SERVER['PATH_INFO'] ?? ''), '/');
$principalHref = $base . '/principals/' . rawurlencode($authUser) . '/';
$homeHref = $base . '/calendars/' . rawurlencode($authUser) . '/';
$calHref = $homeHref . 'default/';
$depth = strtolower(trim((string)($_SERVER['HTTP_DEPTH'] ?? '1')));

function caldav_load_items(string $user): array {
    [$rc, $out] = call_mgr(['--api-mail-caldav-srv-list', $user]);
    if ($rc !== 0) return [];
    $d = json_decode($out, true);
    return is_array($d['items'] ?? null) ? $d['items'] : [];
}

// Individual event resource: /calendars/<user>/default/<uid>.ics
if (preg_match('#^/calendars/[^/]+/default/([^/]+)$#', $pathInfo, $cm)) {
    $slug = rawurldecode($cm[1]);
    $uidNorm = preg_replace('/\.ics$/i', '', $slug);

    if ($method === 'GET' || $method === 'HEAD') {
        $items = caldav_load_items($authUser);
        foreach ($items as $it) {
            if ($it['uid'] === $uidNorm || ($it['uid'] . '.ics') === $slug) {
                header('Content-Type: text/calendar; charset=utf-8');
                header('ETag: "' . $it['etag'] . '"');
                http_response_code(200);
                if ($method === 'GET') echo $it['ics'];
                exit;
            }
        }
        http_response_code(404);
        exit('Event not found');
    } elseif ($method === 'PUT') {
        $rawBody = (string)file_get_contents('php://input');
        if (strlen($rawBody) > 512 * 1024) {
            http_response_code(413);
            exit('iCalendar too large');
        }
        [$rc, $out] = call_mgr(['--api-mail-caldav-srv-put', $authUser, $uidNorm, $rawBody]);
        if ($rc !== 0) {
            http_response_code(400);
            exit($out ?: 'Invalid iCalendar');
        }
        $res = json_decode($out, true) ?: [];
        if (!empty($res['etag'])) {
            header('ETag: "' . $res['etag'] . '"');
        }
        http_response_code(201);
        exit;
    } elseif ($method === 'DELETE') {
        call_mgr(['--api-mail-caldav-srv-del', $authUser, $uidNorm]);
        http_response_code(204);
        exit;
    }
    http_response_code(405);
    exit;
}

header('Content-Type: application/xml; charset=utf-8');
header('DAV: 1, 3, calendar-access');

// REPORT (calendar-multiget / calendar-query)
if ($method === 'REPORT') {
    $rawBody = (string)file_get_contents('php://input');
    $items = caldav_load_items($authUser);
    $wanted = [];
    if (preg_match_all('#<[^:>]*:?href[^>]*>([^<]+)</[^:>]*:?href>#i', $rawBody, $hm)) {
        foreach ($hm[1] as $h) {
            $wanted[basename(rawurldecode(trim($h)))] = true;
        }
    }
    http_response_code(207);
    echo '<?xml version="1.0" encoding="utf-8"?>' . "\n";
    echo '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">';
    foreach ($items as $it) {
        $fname = $it['uid'] . '.ics';
        if (!empty($wanted) && !isset($wanted[$fname]) && !isset($wanted[$it['uid']])) {
            continue;
        }
        $href = $calHref . rawurlencode($fname);
        echo '<d:response><d:href>' . caldav_xml_esc($href) . '</d:href><d:propstat><d:prop>';
        echo '<d:getetag>"' . caldav_xml_esc((string)$it['etag']) . '"</d:getetag>';
        echo '<d:getcontenttype>text/calendar; charset=utf-8</d:getcontenttype>';
        echo '<c:calendar-data>' . caldav_xml_esc((string)$it['ics']) . '</c:calendar-data>';
        echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
    }
    echo '</d:multistatus>';
    exit;
}

// PROPFIND discovery & collection listing
if ($method === 'PROPFIND') {
    http_response_code(207);
    echo '<?xml version="1.0" encoding="utf-8"?>' . "\n";
    echo '<d:multistatus xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:cs="http://calendarserver.org/ns/">';

    if ($pathInfo === '/' || $pathInfo === '') {
        echo '<d:response><d:href>' . caldav_xml_esc($base . '/') . '</d:href><d:propstat><d:prop>';
        echo '<d:resourcetype><d:collection/></d:resourcetype>';
        echo '<d:current-user-principal><d:href>' . caldav_xml_esc($principalHref) . '</d:href></d:current-user-principal>';
        echo '<c:calendar-home-set><d:href>' . caldav_xml_esc($homeHref) . '</d:href></c:calendar-home-set>';
        echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
    } elseif (str_starts_with($pathInfo, '/principals/')) {
        echo '<d:response><d:href>' . caldav_xml_esc($principalHref) . '</d:href><d:propstat><d:prop>';
        echo '<d:resourcetype><d:principal/></d:resourcetype>';
        echo '<d:displayname>' . caldav_xml_esc($authUser) . '</d:displayname>';
        echo '<d:current-user-principal><d:href>' . caldav_xml_esc($principalHref) . '</d:href></d:current-user-principal>';
        echo '<c:calendar-home-set><d:href>' . caldav_xml_esc($homeHref) . '</d:href></c:calendar-home-set>';
        echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
    } elseif (rtrim($pathInfo, '/') === '/calendars/' . rawurlencode($authUser) || rtrim($pathInfo, '/') === '/calendars/' . $authUser) {
        echo '<d:response><d:href>' . caldav_xml_esc($homeHref) . '</d:href><d:propstat><d:prop>';
        echo '<d:resourcetype><d:collection/></d:resourcetype>';
        echo '<d:displayname>IsrBox Calendars</d:displayname>';
        echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
        if ($depth !== '0') {
            $items = caldav_load_items($authUser);
            $ctag = md5(json_encode(array_column($items, 'etag')));
            echo '<d:response><d:href>' . caldav_xml_esc($calHref) . '</d:href><d:propstat><d:prop>';
            echo '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>';
            echo '<d:displayname>IsrBox Calendrier</d:displayname>';
            echo '<cs:getctag>"' . caldav_xml_esc($ctag) . '"</cs:getctag>';
            echo '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>';
            echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
        }
    } else {
        // Calendar collection: /calendars/<user>/default/
        $items = caldav_load_items($authUser);
        $ctag = md5(json_encode(array_column($items, 'etag')));
        echo '<d:response><d:href>' . caldav_xml_esc($calHref) . '</d:href><d:propstat><d:prop>';
        echo '<d:resourcetype><d:collection/><c:calendar/></d:resourcetype>';
        echo '<d:displayname>IsrBox Calendrier</d:displayname>';
        echo '<cs:getctag>"' . caldav_xml_esc($ctag) . '"</cs:getctag>';
        echo '<c:supported-calendar-component-set><c:comp name="VEVENT"/></c:supported-calendar-component-set>';
        echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
        if ($depth !== '0') {
            foreach ($items as $it) {
                $href = $calHref . rawurlencode($it['uid'] . '.ics');
                echo '<d:response><d:href>' . caldav_xml_esc($href) . '</d:href><d:propstat><d:prop>';
                echo '<d:getetag>"' . caldav_xml_esc((string)$it['etag']) . '"</d:getetag>';
                echo '<d:getcontenttype>text/calendar; charset=utf-8</d:getcontenttype>';
                echo '</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>';
            }
        }
    }
    echo '</d:multistatus>';
    exit;
}

http_response_code(405);
echo 'Method not allowed';
