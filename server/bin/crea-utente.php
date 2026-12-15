<?php
declare(strict_types=1);

// Uso: php bin/crea-utente.php email@dominio.it "Nome Cognome"
// Chiede la password da tastiera. Se l'utente esiste, aggiorna la password.
require dirname(__DIR__) . '/src/bootstrap.php';

if (PHP_SAPI !== 'cli') {
    exit(1);
}
[$_, $email, $nome] = $argv + [null, null, null];
if (!$email || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
    fwrite(STDERR, "Uso: php bin/crea-utente.php email \"Nome\"\n");
    exit(1);
}
$pw = getenv('GESTIONALE_PASSWORD') ?: null;
if ($pw === null) {
    fwrite(STDOUT, 'Password (almeno 12 caratteri): ');
    system('stty -echo 2>/dev/null');
    $pw = trim((string)fgets(STDIN));
    system('stty echo 2>/dev/null');
    fwrite(STDOUT, "\n");
}
if (strlen($pw) < 12) {
    fwrite(STDERR, "Password troppo corta.\n");
    exit(1);
}
db()->prepare('INSERT INTO utenti (email, nome, password_hash) VALUES (?, ?, ?)
               ON DUPLICATE KEY UPDATE password_hash = VALUES(password_hash), nome = VALUES(nome), attivo = 1')
    ->execute([$email, $nome ?: $email, password_hash($pw, PASSWORD_DEFAULT)]);
echo "Utente $email pronto.\n";
