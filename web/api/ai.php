<?php
declare(strict_types=1);
require_once __DIR__ . '/_common.php';

api_require_post();
$ctx = api_require_auth();
$cur_user = $ctx['user'];
$act = trim((string)($_POST['action'] ?? ''));

if (session_status() === PHP_SESSION_ACTIVE) {
    @session_write_close();
}

function ai_clean_str(mixed $v, int $maxLen = 512): string {
    $s = trim((string)$v);
    if ($s === '' || str_contains($s, "\0")) {
        return '';
    }
    return mb_substr($s, 0, $maxLen);
}

function ai_sse_emit(array $obj): void {
    echo 'data: ' . json_encode($obj, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) . "\n\n";
    if (ob_get_level() > 0) {
        @ob_flush();
    }
    @flush();
}

function ai_stream_ollama(string $endpoint, array $ollamaPayload, ?callable $onDone = null): void {
    @set_time_limit(600);
    ignore_user_abort(false);

    while (ob_get_level() > 0) {
        @ob_end_clean();
    }
    if (function_exists('apache_setenv')) {
        @apache_setenv('no-gzip', '1');
    }
    header('Content-Type: text/event-stream; charset=utf-8');
    header('Cache-Control: no-cache, no-store, must-revalidate');
    header('Pragma: no-cache');
    header('X-Accel-Buffering: no');
    @ini_set('zlib.output_compression', '0');

    // Serialize heavy CPU generations (1 active at a time) so Samba/Apache/Firefox stay fast
    $lockPath = '/tmp/isrbox-ai-infer.lock';
    $lockFp = @fopen($lockPath, 'c+');
    $notifiedQueue = false;
    if ($lockFp) {
        $waitStart = time();
        while (!@flock($lockFp, LOCK_EX | LOCK_NB)) {
            if (connection_aborted()) {
                @fclose($lockFp);
                exit;
            }
            if (!$notifiedQueue) {
                ai_sse_emit(['status' => 'queued']);
                $notifiedQueue = true;
            }
            if ((time() - $waitStart) > 180) {
                ai_sse_emit(['error' => 'AI queue timeout — please retry in a moment.']);
                @fclose($lockFp);
                exit;
            }
            usleep(350000);
        }
    }

    ai_sse_emit(['status' => 'generating', 'model' => (string)($ollamaPayload['model'] ?? '')]);

    $url = rtrim($endpoint, '/') . '/api/chat';
    $bodyJson = json_encode($ollamaPayload, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    $fullReply = '';
    $errMsg = '';
    $httpCode = 200;
    $okExec = false;
    $netErr = '';

    $processJsonLine = function (string $line) use (&$fullReply, &$errMsg): bool {
        $line = trim($line);
        if ($line === '' || $line[0] !== '{') {
            return true;
        }
        $dec = json_decode($line, true);
        if (!is_array($dec)) {
            return true;
        }
        if (!empty($dec['error'])) {
            $errMsg = (string)$dec['error'];
            ai_sse_emit(['error' => $errMsg]);
            return false;
        }
        $tok = (string)($dec['message']['content'] ?? '');
        if ($tok !== '') {
            $fullReply .= $tok;
            ai_sse_emit(['token' => $tok]);
        }
        return true;
    };

    if (function_exists('curl_init')) {
        $lineBuf = '';
        $ch = curl_init($url);
        curl_setopt_array($ch, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => $bodyJson,
            CURLOPT_HTTPHEADER => ['Content-Type: application/json'],
            CURLOPT_RETURNTRANSFER => false,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 540,
            CURLOPT_WRITEFUNCTION => function ($chHandle, string $chunk) use (&$lineBuf, $processJsonLine): int {
                if (connection_aborted()) {
                    return 0;
                }
                $lineBuf .= $chunk;
                while (($pos = strpos($lineBuf, "\n")) !== false) {
                    $line = substr($lineBuf, 0, $pos);
                    $lineBuf = substr($lineBuf, $pos + 1);
                    if (!$processJsonLine($line)) {
                        return 0;
                    }
                }
                return strlen($chunk);
            },
        ]);
        $okExec = (bool)curl_exec($ch);
        $httpCode = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        $netErr = curl_error($ch);
        curl_close($ch);
    } else {
        // Pure-PHP streaming HTTP client (works without php-curl extension)
        $parts = parse_url($url);
        $scheme = strtolower((string)($parts['scheme'] ?? 'http'));
        $host = (string)($parts['host'] ?? '127.0.0.1');
        $port = (int)($parts['port'] ?? ($scheme === 'https' ? 443 : 80));
        $path = (string)($parts['path'] ?? '/api/chat');
        $transport = ($scheme === 'https') ? "ssl://{$host}:{$port}" : "tcp://{$host}:{$port}";
        $ctxOpts = $scheme === 'https' ? ['ssl' => ['verify_peer' => false, 'verify_peer_name' => false]] : [];
        $sock = @stream_socket_client($transport, $errno, $errstr, 10, STREAM_CLIENT_CONNECT, stream_context_create($ctxOpts));
        if (!$sock) {
            $netErr = "Cannot connect to {$host}:{$port} ({$errstr})";
        } else {
            stream_set_timeout($sock, 540);
            $req = "POST {$path} HTTP/1.1\r\n"
                . "Host: {$host}:{$port}\r\n"
                . "Content-Type: application/json\r\n"
                . "Content-Length: " . strlen($bodyJson) . "\r\n"
                . "Connection: close\r\n\r\n"
                . $bodyJson;
            $written = @fwrite($sock, $req);
            if ($written === false) {
                $netErr = 'Failed to send request to Ollama.';
            } else {
                // Read HTTP response headers
                $statusLine = fgets($sock);
                if ($statusLine !== false && preg_match('/HTTP\/\S+\s+(\d{3})/', $statusLine, $sm)) {
                    $httpCode = (int)$sm[1];
                }
                $isChunked = false;
                while (!feof($sock)) {
                    $h = fgets($sock);
                    if ($h === false || $h === "\r\n" || $h === "\n") {
                        break;
                    }
                    if (stripos($h, 'Transfer-Encoding:') === 0 && stripos($h, 'chunked') !== false) {
                        $isChunked = true;
                    }
                }
                $okExec = true;
                $lineBuf = '';
                if ($isChunked) {
                    while (!feof($sock) && !connection_aborted()) {
                        $lenLine = fgets($sock);
                        if ($lenLine === false) {
                            break;
                        }
                        $hexLen = trim(explode(';', $lenLine, 2)[0]);
                        if ($hexLen === '' || !ctype_xdigit($hexLen)) {
                            continue;
                        }
                        $chunkLen = hexdec($hexLen);
                        if ($chunkLen === 0) {
                            break;
                        }
                        $remaining = $chunkLen;
                        while ($remaining > 0 && !feof($sock) && !connection_aborted()) {
                            $data = fread($sock, min(8192, $remaining));
                            if ($data === false || $data === '') {
                                break;
                            }
                            $remaining -= strlen($data);
                            $lineBuf .= $data;
                            while (($pos = strpos($lineBuf, "\n")) !== false) {
                                $line = substr($lineBuf, 0, $pos);
                                $lineBuf = substr($lineBuf, $pos + 1);
                                if (!$processJsonLine($line)) {
                                    break 3;
                                }
                            }
                        }
                        // Consume trailing CRLF after chunk
                        fgets($sock, 4);
                    }
                } else {
                    while (!feof($sock) && !connection_aborted()) {
                        $line = fgets($sock);
                        if ($line === false) {
                            break;
                        }
                        if (!$processJsonLine($line)) {
                            break;
                        }
                    }
                }
                if (trim($lineBuf) !== '' && $errMsg === '') {
                    $processJsonLine($lineBuf);
                }
            }
            @fclose($sock);
        }
    }

    if ($lockFp) {
        @flock($lockFp, LOCK_UN);
        @fclose($lockFp);
    }

    if ($errMsg !== '') {
        exit;
    }
    if (!$okExec && !connection_aborted()) {
        ai_sse_emit(['error' => $netErr !== '' ? ("Ollama connection error: $netErr") : 'AI generation interrupted.']);
        exit;
    }
    if ($httpCode >= 400) {
        ai_sse_emit(['error' => "Ollama returned HTTP {$httpCode}. Check that the selected model is downloaded."]);
        exit;
    }

    $extra = [];
    if ($onDone && trim($fullReply) !== '') {
        $res = $onDone($fullReply);
        if (is_array($res)) {
            $extra = $res;
        }
    }
    ai_sse_emit(array_merge(['done' => true], $extra));
    exit;
}

if ($act === 'ai_status') {
    [$rc, $out] = call_mgr(['--api-ai-status', $cur_user], 15);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $dec = json_decode($out, true) ?: [];
    $dec['ok'] = true;
    api_json($dec);
} elseif ($act === 'ai_conv_get') {
    $cid = ai_clean_str($_POST['conv_id'] ?? '', 48);
    if ($cid === '') {
        api_json(['ok' => false, 'error' => 'Missing conversation ID.']);
    }
    [$rc, $out] = call_mgr(['--api-ai-conv-get', $cur_user, $cid], 15);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $dec = json_decode($out, true) ?: [];
    $dec['ok'] = true;
    api_json($dec);
} elseif ($act === 'ai_conv_del') {
    $cid = ai_clean_str($_POST['conv_id'] ?? '', 48);
    if ($cid === '') {
        api_json(['ok' => false, 'error' => 'Missing conversation ID.']);
    }
    [$rc, $out] = call_mgr(['--api-ai-conv-del', $cur_user, $cid], 15);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out]);
    }
    $dec = json_decode($out, true) ?: [];
    $dec['ok'] = true;
    api_json($dec);
} elseif ($act === 'ai_chat_stream') {
    $prompt = trim((string)($_POST['prompt'] ?? ''));
    $convId = ai_clean_str($_POST['conv_id'] ?? '', 48);
    $reqModel = ai_clean_str($_POST['model'] ?? '', 80);
    $modeTag = ai_clean_str($_POST['mode_tag'] ?? 'general', 32);
    $attShare = ai_clean_str($_POST['share'] ?? '', 64);
    $attRel = ai_clean_str($_POST['rel'] ?? '', 512);
    $saveConv = ($_POST['save_conv'] ?? '1') !== '0';

    if ($prompt === '' && $attRel === '') {
        api_json(['ok' => false, 'error' => 'Empty message.'], 400);
    }
    if (mb_strlen($prompt) > 20000) {
        $prompt = mb_substr($prompt, 0, 20000);
    }

    $prepPayload = json_encode([
        'conv_id' => $convId,
        'model' => $reqModel,
        'share' => $attShare,
        'rel' => $attRel,
    ], JSON_UNESCAPED_UNICODE);

    [$rc, $out] = call_mgr(['--api-ai-prepare-chat', $cur_user, $prepPayload], 30);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out], 400);
    }
    $prep = json_decode($out, true);
    if (!is_array($prep) || empty($prep['endpoint']) || empty($prep['model'])) {
        api_json(['ok' => false, 'error' => 'Invalid AI configuration.'], 500);
    }

    $modeInstructions = [
        'general' => '',
        'summarize' => "\nConsigne prioritaire : produis un résumé clair, structuré par points clés, sans déformer les faits.",
        'write' => "\nConsigne prioritaire : rédige un texte professionnel, naturel, fluide et bien orthographié.",
        'translate' => "\nConsigne prioritaire : traduis fidèlement le contenu en conservant le ton et la mise en forme.",
        'code' => "\nConsigne prioritaire : réponds en expert logiciel avec du code propre, commenté et directement utilisable.",
    ];
    $sysPrompt = (string)($prep['system_prompt'] ?? '') . ($modeInstructions[$modeTag] ?? '');

    $messages = [['role' => 'system', 'content' => $sysPrompt]];
    foreach (($prep['history'] ?? []) as $h) {
        if (is_array($h) && !empty($h['role']) && isset($h['content'])) {
            $messages[] = ['role' => (string)$h['role'], 'content' => (string)$h['content']];
        }
    }

    $attName = (string)($prep['attached_name'] ?? '');
    $attText = (string)($prep['attached_text'] ?? '');
    $finalUserContent = $prompt !== '' ? $prompt : ("Analyse et résume clairement le fichier joint : {$attName}");
    $displayUserText = $finalUserContent;
    if ($attText !== '') {
        $finalUserContent = "[Fichier joint IsrBox : {$attName}]\n```\n{$attText}\n```\n\nDemande de l'utilisateur :\n{$finalUserContent}";
    }
    $messages[] = ['role' => 'user', 'content' => $finalUserContent];

    $ollamaPayload = [
        'model' => (string)$prep['model'],
        'messages' => $messages,
        'stream' => true,
        'options' => $prep['options'] ?? ['num_thread' => 2, 'num_predict' => 1024, 'temperature' => 0.4],
    ];

    ai_stream_ollama((string)$prep['endpoint'], $ollamaPayload, function (string $reply) use ($saveConv, $cur_user, $convId, $prep, $displayUserText, $attName): array {
        if (!$saveConv) {
            return [];
        }
        $savePayload = json_encode([
            'conv_id' => $convId,
            'model' => (string)$prep['model'],
            'user_text' => $displayUserText,
            'assistant_text' => $reply,
            'attachment_label' => $attName,
        ], JSON_UNESCAPED_UNICODE);
        [$sRc, $sOut] = call_mgr(['--api-ai-save-turn', $cur_user, $savePayload], 15);
        if ($sRc === 0) {
            $dec = json_decode($sOut, true) ?: [];
            return [
                'conv_id' => $dec['conversation']['id'] ?? $convId,
                'title' => $dec['conversation']['title'] ?? '',
                'conversations' => $dec['conversations'] ?? [],
            ];
        }
        return [];
    });
} elseif ($act === 'ai_quick_assist') {
    $task = ai_clean_str($_POST['task'] ?? 'improve', 32);
    $text = trim((string)($_POST['text'] ?? ''));
    $custom = trim((string)($_POST['custom_prompt'] ?? ''));
    $reqModel = ai_clean_str($_POST['model'] ?? '', 80);

    if ($text === '' && $custom === '') {
        api_json(['ok' => false, 'error' => 'No text provided.'], 400);
    }
    if (mb_strlen($text) > 35000) {
        $text = mb_substr($text, 0, 35000) . "\n[… tronqué …]";
    }

    $prepPayload = json_encode(['model' => $reqModel], JSON_UNESCAPED_UNICODE);
    [$rc, $out] = call_mgr(['--api-ai-prepare-chat', $cur_user, $prepPayload], 20);
    if ($rc !== 0) {
        api_json(['ok' => false, 'error' => $out], 400);
    }
    $prep = json_decode($out, true);
    if (!is_array($prep) || empty($prep['endpoint']) || empty($prep['model'])) {
        api_json(['ok' => false, 'error' => 'Invalid AI configuration.'], 500);
    }

    $taskPrompts = [
        'fix' => "Corrige l'orthographe, la grammaire et la ponctuation du texte suivant sans en changer le sens. Renvoie uniquement le texte corrigé, sans commentaire superflu.",
        'improve' => "Améliore la clarté, le style et la fluidité du texte suivant tout en gardant le même sens. Renvoie uniquement le texte amélioré.",
        'summarize' => "Résume clairement le texte suivant en points clés concis dans la même langue.",
        'translate_fr' => "Traduis le texte suivant en français naturel et fidèle. Renvoie uniquement la traduction.",
        'translate_en' => "Translate the following text into natural, accurate English. Return only the translation.",
        'translate_es' => "Traduce el siguiente texto al español natural y preciso. Devuelve solo la traducción.",
        'explain_code' => "Explique clairement ce que fait ce code ou ce texte technique et signale d'éventuelles améliorations.",
        'mail_summarize' => "Résume cet email en 3 à 5 points clés (expéditeur/sujet, demande principale, actions à faire).",
        'mail_reply' => "Rédige une proposition de réponse courtoise, claire et professionnelle à cet email (dans la même langue). N'inclus pas les en-têtes techniques, uniquement le corps du message prêt à envoyer.",
        'mail_polish' => "Reformule ce brouillon d'email pour qu'il soit plus professionnel, clair et poli, sans faute d'orthographe. Renvoie uniquement le corps du message.",
        'mail_formal' => "Réécris ce brouillon d'email sur un ton très formel et soigné (dans la même langue). Renvoie uniquement le corps du message.",
        'mail_friendly' => "Réécris ce brouillon d'email sur un ton chaleureux, amical et naturel (dans la même langue). Renvoie uniquement le corps du message.",
        'mail_short' => "Raccourcis cet email pour qu'il soit direct, clair et concis en gardant toutes les informations essentielles. Renvoie uniquement le corps du message.",
        'mail_digest' => "Voici la liste des emails non lus de l'utilisateur. Fais un résumé structuré et concis en français : 1) Messages prioritaires / urgents, 2) Autres messages regroupés par thème, 3) Actions recommandées.",
        'mail_extract_event' => "Extrais les informations de rendez-vous ou d'événement présentes dans cet email et renvoie STRICTEMENT un objet JSON valide sans aucun texte autour ni balise markdown : {\"title\":\"...\",\"start_dt\":\"YYYY-MM-DDTHH:MM\",\"end_dt\":\"YYYY-MM-DDTHH:MM\",\"location\":\"...\",\"description\":\"...\"}. Si aucune date n'est trouvée, mets la date du jour à 10:00.",
        'contact_extract' => "Extrais toutes les coordonnées de contact présentes dans ce texte ou cette signature d'email et renvoie STRICTEMENT un objet JSON valide sans aucun texte autour ni balise markdown : {\"first_name\":\"\",\"last_name\":\"\",\"name\":\"\",\"job_title\":\"\",\"company\":\"\",\"email\":\"\",\"phone\":\"\",\"address_street\":\"\",\"address_zip\":\"\",\"address_city\":\"\",\"address_country\":\"\",\"website\":\"\",\"notes\":\"\"}. Laisse vide les champs absents.",
        'calendar_nl' => "Transforme cette demande en langage naturel en événement de calendrier. Renvoie STRICTEMENT un objet JSON valide sans texte autour ni balise markdown : {\"title\":\"\",\"start_dt\":\"YYYY-MM-DDTHH:MM\",\"end_dt\":\"YYYY-MM-DDTHH:MM\",\"all_day\":false,\"location\":\"\",\"meeting_url\":\"\",\"reminder_min\":15,\"category\":\"blue\",\"rrule\":\"\",\"description\":\"\"}. Utilise la date de référence fournie dans le texte. Les catégories possibles sont : blue, green, amber, red, purple. Pour rrule utilise RFC 5545 (ex: FREQ=WEEKLY;BYDAY=TU) ou chaîne vide.",
        'calendar_briefing' => "Voici l'emploi du temps et les tâches de l'utilisateur. Rédige un briefing clair, structuré et concis en français : 1) Résumé des rendez-vous clés, 2) Détection d'éventuels conflits d'horaires ou journées surchargées, 3) Tâches prioritaires et conseils d'organisation.",
        'custom' => $custom !== '' ? $custom : "Aide l'utilisateur sur le texte suivant.",
    ];
    $instruction = $taskPrompts[$task] ?? $taskPrompts['improve'];
    if ($task !== 'custom' && $custom !== '') {
        $instruction .= "\nPrécision supplémentaire : {$custom}";
    }

    $userContent = $text !== '' ? "{$instruction}\n\n---\n{$text}" : $instruction;
    $ollamaPayload = [
        'model' => (string)$prep['model'],
        'messages' => [
            ['role' => 'system', 'content' => (string)($prep['system_prompt'] ?? '')],
            ['role' => 'user', 'content' => $userContent],
        ],
        'stream' => true,
        'options' => $prep['options'] ?? ['num_thread' => 2, 'num_predict' => 1024, 'temperature' => 0.35],
    ];

    ai_stream_ollama((string)$prep['endpoint'], $ollamaPayload);
}

api_json(['ok' => false, 'error' => 'Unknown AI action.'], 400);
