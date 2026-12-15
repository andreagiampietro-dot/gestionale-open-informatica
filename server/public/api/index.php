<?php
declare(strict_types=1);

// API del gestionale. Chiamate: /api/?a=<azione>
require dirname(__DIR__, 2) . '/src/bootstrap.php';

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
header('X-Content-Type-Options: nosniff');

$origine = $_SERVER['HTTP_ORIGIN'] ?? '';
try {
    if ($origine !== '' && in_array($origine, config()['cors_origini'] ?? [], true)) {
        header('Access-Control-Allow-Origin: ' . $origine);
        header('Vary: Origin');
        header('Access-Control-Allow-Headers: Authorization, Content-Type');
        header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
        header('Access-Control-Max-Age: 86400');
    }
    if (($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }

    $azione = (string)($_GET['a'] ?? '');
    $metodo = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    $corpo = [];
    if ($metodo === 'POST') {
        $raw = file_get_contents('php://input') ?: '';
        $corpo = $raw === '' ? [] : json_decode($raw, true, 64, JSON_THROW_ON_ERROR);
        if (!is_array($corpo)) {
            throw new HttpErrore(400, 'Richiesta non valida.');
        }
    }

    $risposta = match ("$metodo $azione") {
        'GET ping' => ['ok' => true, 'versione' => 1],
        'POST login' => Auth::login($corpo),
        'POST logout' => (function () { Auth::logout(Auth::richiedi()); return ['ok' => true]; })(),
        'GET io' => Auth::pubblico(Auth::richiedi()),
        'GET sync' => (function () {
            Auth::richiedi();
            return Sync::pull(max(0, (int)($_GET['dopo'] ?? 0)));
        })(),
        'POST sync' => (function () use ($corpo) {
            Auth::richiedi();
            return Sync::push($corpo['modifiche'] ?? []);
        })(),
        'POST totp-prepara' => Auth::totpPrepara(Auth::richiedi()),
        'POST totp-attiva' => Auth::totpAttiva(Auth::richiedi(), $corpo),
        'POST totp-disattiva' => Auth::totpDisattiva(Auth::richiedi(), $corpo),
        'POST password' => Auth::cambiaPassword(Auth::richiedi(), $corpo),
        default => throw new HttpErrore(404, 'Azione sconosciuta.'),
    };
    echo json_encode($risposta, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (HttpErrore $e) {
    http_response_code($e->stato);
    echo json_encode(['errore' => $e->getMessage()], JSON_UNESCAPED_UNICODE);
} catch (JsonException) {
    http_response_code(400);
    echo json_encode(['errore' => 'JSON non valido.']);
} catch (Throwable $e) {
    error_log('[gestionale] ' . $e);
    http_response_code(500);
    echo json_encode(['errore' => 'Errore interno del server.']);
}
