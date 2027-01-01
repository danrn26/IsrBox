<?php
declare(strict_types=1);
/**
 * IsrBox Peer-to-Peer Chat Federation Inbound Endpoint.
 *
 * Authenticated strictly via HMAC-SHA256 signatures (X-IsrBox-Peer, X-IsrBox-Timestamp,
 * X-IsrBox-Signature) verified inside chat_manager.handle_inbound_federation().
 * No user session cookie or CSRF token is used because requests originate server-to-server.
 */
require_once __DIR__ . '/_common.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
    http_response_code(405);
    echo json_encode(['ok' => false, 'error' => 'POST required.']);
    exit;
}

$raw = file_get_contents('php://input');
if (!is_string($raw) || $raw === '' || strlen($raw) > 14 * 1024 * 1024) {
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => 'Empty or oversized federation payload.']);
    exit;
}

$peerHdr = trim((string)($_SERVER['HTTP_X_ISRBOX_PEER'] ?? ''));
$tsHdr = trim((string)($_SERVER['HTTP_X_ISRBOX_TIMESTAMP'] ?? ''));
$sigHdr = trim((string)($_SERVER['HTTP_X_ISRBOX_SIGNATURE'] ?? ''));

if ($tsHdr === '' || $sigHdr === '') {
    http_response_code(401);
    echo json_encode(['ok' => false, 'error' => 'Missing federation authentication headers.']);
    exit;
}

[$rc, $out] = call_mgr(['--api-chat-fed-inbound', $peerHdr, $tsHdr, $sigHdr, $raw], 30);
if ($rc !== 0) {
    http_response_code(403);
    echo json_encode(['ok' => false, 'error' => $out ?: 'Federation rejected.']);
    exit;
}

$dec = json_decode($out, true);
if (!is_array($dec)) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'Invalid backend response.']);
    exit;
}
if (empty($dec['ok'])) {
    http_response_code(403);
}
echo json_encode($dec, JSON_UNESCAPED_UNICODE);
