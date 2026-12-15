<?php
// Copia questo file in config.php e inserisci i tuoi dati.
// config.php NON va mai pubblicato (è escluso da git).
return [
    'db' => [
        'dsn'  => 'mysql:host=localhost;dbname=gestionale;charset=utf8mb4',
        'user' => 'gestionale',
        'pass' => 'CAMBIA-QUESTA-PASSWORD',
    ],
    // Durata della sessione di accesso (giorni). L'app Windows resta collegata per questo periodo.
    'sessione_giorni' => 30,
    // Origini autorizzate per le chiamate da altre origini (l'app Windows usa tauri://localhost
    // oppure http://tauri.localhost). Il sito stesso non ha bisogno di essere elencato.
    'cors_origini' => ['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'],
    // Tentativi di accesso falliti ammessi per IP ogni 15 minuti
    'max_tentativi_login' => 10,
    // Nome mostrato nell'app di autenticazione (Google Authenticator, Microsoft Authenticator...)
    'totp_emittente' => 'Gestionale Open Informatica',
];
