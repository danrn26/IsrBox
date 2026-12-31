<?php
declare(strict_types=1);
/**
 * IsrBox Built-in CardDAV Server (RFC 6352)
 * Allows iOS, Android (DAVx5), macOS Contacts, Thunderbird & Evolution to sync IsrBox Contacts directly.
 * Endpoint URL: https://<host>/api/carddav.php/
 */
require_once __DIR__ . '/_common.php';

if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));

// Parse HTTP Basic Auth credentials (also handles CGI/FastCGI HTTP_AUTHORIZATION header)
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

function carddav_unauth(): never {
    header('WWW-Authenticate: Basic realm="IsrBox CardDAV"');
    http_response_code(401);
    exit('Authentication required');
}

function carddav_xml_esc(string $s): string {
    return htmlspecialchars($s, ENT_XML1 | ENT_QUOTES, 'UTF-8');
}

if ($method === 'OPTIONS') {
    header('Allow: OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT');
    header('DAV: 1, 3, addressbook');
    http_response_code(200);
    exit;
}

$authUser = trim($authUser);
if ($authUser === '' || $authPass === '' || !preg_match('/^[a-zA-Z0-9._-]{1,64}$/', $authUser)) {
    carddav_unauth();
}

[$arc, $aout] = call_mgr(['--api-auth', $authUser, $authPass]);
if ($arc !== 0) {
    carddav_unauth();
}

$base = '/api/carddav.php';
$pathInfo = '/' . ltrim((string)($_SERVER['PATH_INFO'] ?? ''), '/');
$principalHref = $base . '/principals/' . rawurlencode($authUser) . '/';
$homeHref = $base . '/addressbooks/' . rawurlencode($authUser) . '/';
$bookHref = $homeHref . 'contacts/';
$depth = strtolower(trim((string)($_SERVER['HTTP_DEPTH'] ?? '1')));

// Helper to fetch current user's vCard list
function carddav_load_items(string $user): array {
    [$rc, $out] = call_mgr(['--api-mail-carddav-srv-list', $user]);
    if ($rc !== 0) return [];
    $d = json_decode($out, true);
    return is_array($d['items'] ?? null) ? $d['items'] : [];
}

// Match individual card path: /addressbooks/<user>/contacts/<uid>.vcf
if (preg_match('#^/addressbooks/[^/]+/contacts/([^/]+)$#', $pathInfo, $cm)) {
    $slug = rawurldecode($cm[1]);
    $uidNorm = preg_replace('/\.vcf$/i', '', $slug);

    if ($method === 'GET' || $method === 'HEAD') {
        $items = carddav_load_items($authUser);
        foreach ($items as $it) {
            if ($it['uid'] === $uidNorm || ($it['uid'] . '.vcf') === $slug) {
                header('Content-Type: text/vcard; charset=utf-8');
                header('ETag: "' . $it['etag'] . '"');
                http_response_code(200);
                if ($method === 'GET') echo $it['vcard'];
                exit;
            }
        }
        http_response_code(404);
        exit('Contact not found');
    } elseif ($method === 'PUT') {
        $rawBody = (string)file_get_contents('php://input');
        if (strlen($rawBody) > 512 * 1024) {
            http_response_code(413);
            exit('vCard too large');
        }
        [$rc, $out] = call_mgr(['--api-mail-carddav-srv-put', $authUser, $uidNorm, $rawBody]);
        if ($rc !== 0) {
            http_response_code(400);
            exit($out ?: 'Failed to store vCard');
        }
        $res = json_decode($out, true) ?: [];
        if (!empty($res['etag'])) {
            header('ETag: "' . $res['etag'] . '"');
        }
        http_response_code(201);
        exit;
    } elseif ($method === 'DELETE') {
        [$rc, $out] = call_mgr(['--api-mail-carddav-srv-del', $authUser, $uidNorm]);
        http_response_code($rc === 0 ? 204 : 500);
        exit;
    }
}

// PROPFIND discovery & listing
if ($method === 'PROPFIND') {
    header('Content-Type: application/xml; charset=utf-8');
    http_response_code(207);
    $responses = [];

    if ($pathInfo === '/' || $pathInfo === '') {
        $responses[] = '<D:response><D:href>' . carddav_xml_esc($base . '/') . '</D:href><D:propstat><D:prop>'
            . '<D:resourcetype><D:collection/></D:resourcetype>'
            . '<D:current-user-principal><D:href>' . carddav_xml_esc($principalHref) . '</D:href></D:current-user-principal>'
            . '<C:addressbook-home-set><D:href>' . carddav_xml_esc($homeHref) . '</D:href></C:addressbook-home-set>'
            . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
    } elseif (str_starts_with($pathInfo, '/principals/')) {
        $responses[] = '<D:response><D:href>' . carddav_xml_esc($principalHref) . '</D:href><D:propstat><D:prop>'
            . '<D:resourcetype><D:principal/></D:resourcetype>'
            . '<D:displayname>' . carddav_xml_esc($authUser) . '</D:displayname>'
            . '<D:current-user-principal><D:href>' . carddav_xml_esc($principalHref) . '</D:href></D:current-user-principal>'
            . '<C:addressbook-home-set><D:href>' . carddav_xml_esc($homeHref) . '</D:href></C:addressbook-home-set>'
            . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
    } elseif (rtrim($pathInfo, '/') === '/addressbooks/' . $authUser) {
        $responses[] = '<D:response><D:href>' . carddav_xml_esc($homeHref) . '</D:href><D:propstat><D:prop>'
            . '<D:resourcetype><D:collection/></D:resourcetype>'
            . '<D:displayname>IsrBox Addressbooks</D:displayname>'
            . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
        if ($depth !== '0') {
            $responses[] = '<D:response><D:href>' . carddav_xml_esc($bookHref) . '</D:href><D:propstat><D:prop>'
                . '<D:resourcetype><D:collection/><C:addressbook/></D:resourcetype>'
                . '<D:displayname>IsrBox Contacts</D:displayname>'
                . '<D:current-user-privilege-set><D:privilege><D:read/></D:privilege><D:privilege><D:write/></D:privilege></D:current-user-privilege-set>'
                . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
        }
    } else {
        // Addressbook collection itself: /addressbooks/<user>/contacts/
        $items = carddav_load_items($authUser);
        $ctag = substr(hash('sha256', implode('|', array_column($items, 'etag'))), 0, 20);
        $responses[] = '<D:response><D:href>' . carddav_xml_esc($bookHref) . '</D:href><D:propstat><D:prop>'
            . '<D:resourcetype><D:collection/><C:addressbook/></D:resourcetype>'
            . '<D:displayname>IsrBox Contacts</D:displayname>'
            . '<CS:getctag>' . carddav_xml_esc($ctag) . '</CS:getctag>'
            . '<D:current-user-privilege-set><D:privilege><D:read/></D:privilege><D:privilege><D:write/></D:privilege></D:current-user-privilege-set>'
            . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
        if ($depth !== '0') {
            foreach ($items as $it) {
                $href = $bookHref . rawurlencode($it['uid'] . '.vcf');
                $responses[] = '<D:response><D:href>' . carddav_xml_esc($href) . '</D:href><D:propstat><D:prop>'
                    . '<D:getetag>"' . carddav_xml_esc($it['etag']) . '"</D:getetag>'
                    . '<D:getcontenttype>text/vcard; charset=utf-8</D:getcontenttype>'
                    . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
            }
        }
    }

    echo '<?xml version="1.0" encoding="utf-8"?>'
        . '<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav" xmlns:CS="http://calendarserver.org/ns/">'
        . implode('', $responses)
        . '</D:multistatus>';
    exit;
}

// REPORT (addressbook-multiget / addressbook-query)
if ($method === 'REPORT') {
    $rawXml = (string)file_get_contents('php://input');
    $wantedHrefs = [];
    if (preg_match_all('/<(?:\w+:)?href[^>]*>([^<]+)<\/(?:\w+:)?href>/i', $rawXml, $hm)) {
        foreach ($hm[1] as $h) {
            $wantedHrefs[] = rawurldecode(trim($h));
        }
    }
    $items = carddav_load_items($authUser);
    $responses = [];
    foreach ($items as $it) {
        $href = $bookHref . rawurlencode($it['uid'] . '.vcf');
        $decodedHref = $bookHref . $it['uid'] . '.vcf';
        if (!empty($wantedHrefs)) {
            $match = false;
            foreach ($wantedHrefs as $wh) {
                if (str_ends_with($wh, '/' . $it['uid'] . '.vcf') || $wh === $decodedHref || $wh === $href) {
                    $match = true;
                    break;
                }
            }
            if (!$match) continue;
        }
        $responses[] = '<D:response><D:href>' . carddav_xml_esc($href) . '</D:href><D:propstat><D:prop>'
            . '<D:getetag>"' . carddav_xml_esc($it['etag']) . '"</D:getetag>'
            . '<C:address-data>' . carddav_xml_esc($it['vcard']) . '</C:address-data>'
            . '</D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>';
    }
    header('Content-Type: application/xml; charset=utf-8');
    http_response_code(207);
    echo '<?xml version="1.0" encoding="utf-8"?>'
        . '<D:multistatus xmlns:D="DAV:" xmlns:C="urn:ietf:params:xml:ns:carddav">'
        . implode('', $responses)
        . '</D:multistatus>';
    exit;
}

http_response_code(405);
header('Allow: OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT');
exit('Method Not Allowed');
