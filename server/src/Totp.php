<?php
declare(strict_types=1);

/** Codici a 6 cifre (RFC 6238), compatibili con Google/Microsoft Authenticator. */
final class Totp
{
    private const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

    public static function nuovoSegreto(): string
    {
        $byte = random_bytes(20);
        $bit = '';
        foreach (str_split($byte) as $c) {
            $bit .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bit, 5) as $gruppo) {
            $out .= self::ALFABETO[bindec(str_pad($gruppo, 5, '0'))];
        }
        return $out;
    }

    public static function verifica(string $segreto, string $codice, int $finestra = 1): bool
    {
        $codice = preg_replace('/\D/', '', $codice) ?? '';
        if (strlen($codice) !== 6) {
            return false;
        }
        $passo = intdiv(time(), 30);
        for ($i = -$finestra; $i <= $finestra; $i++) {
            if (hash_equals(self::codice($segreto, $passo + $i), $codice)) {
                return true;
            }
        }
        return false;
    }

    public static function codice(string $segreto, int $passo): string
    {
        $chiave = self::base32($segreto);
        $hmac = hash_hmac('sha1', pack('J', $passo), $chiave, true);
        $off = ord($hmac[19]) & 0x0f;
        $num = ((ord($hmac[$off]) & 0x7f) << 24) | (ord($hmac[$off + 1]) << 16)
             | (ord($hmac[$off + 2]) << 8) | ord($hmac[$off + 3]);
        return str_pad((string)($num % 1000000), 6, '0', STR_PAD_LEFT);
    }

    public static function uri(string $segreto, string $account, string $emittente): string
    {
        return 'otpauth://totp/' . rawurlencode($emittente . ':' . $account)
            . '?secret=' . $segreto . '&issuer=' . rawurlencode($emittente) . '&digits=6&period=30';
    }

    private static function base32(string $s): string
    {
        $s = strtoupper(preg_replace('/[^A-Za-z2-7]/', '', $s) ?? '');
        $bit = '';
        foreach (str_split($s) as $c) {
            $bit .= str_pad(decbin(strpos(self::ALFABETO, $c)), 5, '0', STR_PAD_LEFT);
        }
        $out = '';
        foreach (str_split($bit, 8) as $b) {
            if (strlen($b) === 8) {
                $out .= chr(bindec($b));
            }
        }
        return $out;
    }
}
