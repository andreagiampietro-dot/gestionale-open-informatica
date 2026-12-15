<?php
declare(strict_types=1);

final class Auth
{
    public static function login(array $in): array
    {
        $ip = $_SERVER['REMOTE_ADDR'] ?? 'cli';
        $pdo = db();
        $pdo->prepare('DELETE FROM tentativi_login WHERE istante < (NOW() - INTERVAL 1 DAY)')->execute();
        $q = $pdo->prepare('SELECT COUNT(*) FROM tentativi_login WHERE ip = ? AND istante > (NOW() - INTERVAL 15 MINUTE)');
        $q->execute([$ip]);
        if ((int)$q->fetchColumn() >= (int)(config()['max_tentativi_login'] ?? 10)) {
            throw new HttpErrore(429, 'Troppi tentativi. Riprova tra 15 minuti.');
        }

        $email = trim((string)($in['email'] ?? ''));
        $password = (string)($in['password'] ?? '');
        $q = $pdo->prepare('SELECT * FROM utenti WHERE email = ? AND attivo = 1');
        $q->execute([$email]);
        $u = $q->fetch();
        if (!$u || !password_verify($password, $u['password_hash'])) {
            self::fallito($ip);
            throw new HttpErrore(401, 'Email o password errate.');
        }
        if (!empty($u['totp_secret'])) {
            $codice = (string)($in['codice'] ?? '');
            if ($codice === '') {
                return ['serve_codice' => true];
            }
            if (!Totp::verifica($u['totp_secret'], $codice)) {
                self::fallito($ip);
                throw new HttpErrore(401, 'Codice di verifica errato.');
            }
        }
        if (password_needs_rehash($u['password_hash'], PASSWORD_DEFAULT)) {
            $pdo->prepare('UPDATE utenti SET password_hash = ? WHERE id = ?')
                ->execute([password_hash($password, PASSWORD_DEFAULT), $u['id']]);
        }

        $token = bin2hex(random_bytes(32));
        $giorni = (int)(config()['sessione_giorni'] ?? 30);
        $pdo->prepare('INSERT INTO sessioni (token_hash, utente_id, dispositivo, scade_il) VALUES (?, ?, ?, NOW() + INTERVAL ? DAY)')
            ->execute([hash('sha256', $token), $u['id'], substr((string)($in['dispositivo'] ?? ''), 0, 190), $giorni]);
        return ['token' => $token, 'utente' => self::pubblico($u)];
    }

    /** Restituisce l'utente collegato o lancia 401. */
    public static function richiedi(): array
    {
        $h = $_SERVER['HTTP_AUTHORIZATION'] ?? $_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '';
        if (!preg_match('/^Bearer\s+([a-f0-9]{64})$/i', $h, $m)) {
            throw new HttpErrore(401, 'Accesso richiesto.');
        }
        $q = db()->prepare('SELECT u.*, s.token_hash FROM sessioni s JOIN utenti u ON u.id = s.utente_id
                            WHERE s.token_hash = ? AND s.scade_il > NOW() AND u.attivo = 1');
        $q->execute([hash('sha256', strtolower($m[1]))]);
        $u = $q->fetch();
        if (!$u) {
            throw new HttpErrore(401, 'Sessione scaduta: accedi di nuovo.');
        }
        db()->prepare('UPDATE sessioni SET ultimo_uso = NOW() WHERE token_hash = ?')->execute([$u['token_hash']]);
        return $u;
    }

    public static function logout(array $u): void
    {
        db()->prepare('DELETE FROM sessioni WHERE token_hash = ?')->execute([$u['token_hash']]);
    }

    public static function totpPrepara(array $u): array
    {
        $segreto = Totp::nuovoSegreto();
        return [
            'segreto' => $segreto,
            'uri' => Totp::uri($segreto, $u['email'], (string)(config()['totp_emittente'] ?? 'Gestionale')),
        ];
    }

    public static function totpAttiva(array $u, array $in): array
    {
        $segreto = (string)($in['segreto'] ?? '');
        if (!preg_match('/^[A-Z2-7]{32}$/', $segreto) || !Totp::verifica($segreto, (string)($in['codice'] ?? ''))) {
            throw new HttpErrore(400, 'Codice non valido: controlla l\'ora del telefono e riprova.');
        }
        db()->prepare('UPDATE utenti SET totp_secret = ? WHERE id = ?')->execute([$segreto, $u['id']]);
        return ['ok' => true];
    }

    public static function totpDisattiva(array $u, array $in): array
    {
        if (empty($u['totp_secret']) || !Totp::verifica($u['totp_secret'], (string)($in['codice'] ?? ''))) {
            throw new HttpErrore(400, 'Codice non valido.');
        }
        db()->prepare('UPDATE utenti SET totp_secret = NULL WHERE id = ?')->execute([$u['id']]);
        return ['ok' => true];
    }

    public static function cambiaPassword(array $u, array $in): array
    {
        if (!password_verify((string)($in['attuale'] ?? ''), $u['password_hash'])) {
            throw new HttpErrore(400, 'La password attuale non è corretta.');
        }
        $nuova = (string)($in['nuova'] ?? '');
        if (strlen($nuova) < 12) {
            throw new HttpErrore(400, 'La nuova password deve avere almeno 12 caratteri.');
        }
        db()->prepare('UPDATE utenti SET password_hash = ? WHERE id = ?')
            ->execute([password_hash($nuova, PASSWORD_DEFAULT), $u['id']]);
        // chiude le altre sessioni
        db()->prepare('DELETE FROM sessioni WHERE utente_id = ? AND token_hash <> ?')->execute([$u['id'], $u['token_hash']]);
        return ['ok' => true];
    }

    public static function pubblico(array $u): array
    {
        return [
            'id' => (int)$u['id'],
            'email' => $u['email'],
            'nome' => $u['nome'],
            'ruolo' => $u['ruolo'],
            'totp' => !empty($u['totp_secret']),
        ];
    }

    private static function fallito(string $ip): void
    {
        db()->prepare('INSERT INTO tentativi_login (ip) VALUES (?)')->execute([$ip]);
    }
}
