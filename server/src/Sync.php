<?php
declare(strict_types=1);

/**
 * Sincronizzazione tra server e client (web o app Windows).
 * - pull: il client chiede le righe con rev > ultima revisione vista.
 * - push: il client invia le righe modificate; vince la modifica più recente (updated_at).
 */
final class Sync
{
    /** Tabelle sincronizzate e colonne modificabili dal client. */
    public const TABELLE = [
        'clienti' => ['codice', 'ragione_sociale', 'provenienza', 'cod_open', 'cod_man', 'tipo', 'settore', 'priorita',
            'stato', 'citta', 'prov', 'cap', 'indirizzo', 'piva', 'email', 'telefono', 'referente', 'postazioni',
            'servizi_attuali', 'prossima_azione', 'data_prossima_azione', 'ultima_fattura', 'note'],
        'catalogo' => ['servizio', 'linea', 'tipo', 'prezzo', 'descrizione', 'ordine', 'attivo'],
        'proposte' => ['cliente_id', 'servizio', 'ordine', 'stato', 'motivo'],
        'trattative' => ['cliente_id', 'servizio', 'fase', 'valore_una_tantum', 'canone_mensile', 'data_apertura',
            'prossima_azione', 'data_prossima_azione', 'note'],
        'scadenze' => ['cliente_id', 'tipo', 'descrizione', 'data_scadenza', 'stato', 'note'],
        'attivita' => ['cliente_id', 'data', 'tipo', 'testo'],
        'fatturato' => ['cliente_id', 'anno', 'fonte', 'importo'],
        'credenziali' => ['cliente_id', 'dati'],
        'impostazioni' => ['chiave', 'valore'],
        'commesse' => ['cliente_id', 'fonte', 'id_esterno', 'numero', 'data', 'titolo', 'descrizione', 'tipo', 'stato',
            'importo_annuo', 'data_rinnovo', 'data_consegna', 'data_chiusura', 'ultima_fattura', 'note'],
        'preventivi' => ['cliente_id', 'fonte', 'id_esterno', 'numero', 'data', 'data_scadenza', 'descrizione', 'stato',
            'accettato_il', 'fatturato', 'totale', 'note', 'revisione', 'inviato_il', 'dati', 'totale_esterno'],
        'preventivi_revisioni' => ['preventivo_id', 'revisione', 'creato_il', 'inviato_il', 'totale', 'dati', 'file'],
        'listino' => ['fonte', 'codice', 'titolo', 'descrizione', 'attivita', 'tipo', 'prezzo', 'costo', 'ricarico', 'modello', 'link',
            'nota', 'da_confermare', 'attivo', 'ordine'],
        'preventivi_linee' => ['preventivo_id', 'ordine', 'titolo', 'descrizione', 'quantita', 'totale'],
        'fatture' => ['cliente_id', 'fonte', 'id_esterno', 'numero', 'data', 'imponibile', 'totale', 'pagata', 'da_pagare',
            'commessa_id', 'preventivo_id'],
        'fatture_linee' => ['fattura_id', 'id_esterno', 'titolo', 'descrizione', 'quantita', 'imponibile', 'categoria'],
        'bilancio' => ['anno', 'fonte', 'ricavi', 'straordinario', 'acquisti', 'personale_in_acquisti', 'costo_ore', 'ore',
            'non_pagato', 'note'],
        'acquisti' => ['anno', 'fonte', 'fornitore', 'importo', 'n_fatture'],
    ];
    private const OBBLIGATORI = [
        'clienti' => ['ragione_sociale'], 'catalogo' => ['servizio'], 'proposte' => ['cliente_id', 'servizio'],
        'trattative' => ['cliente_id'], 'scadenze' => ['cliente_id'], 'attivita' => ['cliente_id'],
        'fatturato' => ['cliente_id', 'anno', 'fonte'],
        'credenziali' => ['dati'], 'impostazioni' => ['chiave'],
        'commesse' => ['cliente_id'], 'preventivi' => ['cliente_id'], 'preventivi_linee' => ['preventivo_id'],
        'preventivi_revisioni' => ['preventivo_id'], 'listino' => ['titolo'],
        'fatture' => ['cliente_id'], 'fatture_linee' => ['fattura_id'],
        'bilancio' => ['anno', 'fonte'], 'acquisti' => ['anno', 'fonte', 'fornitore'],
    ];
    private const NUMERICI = ['postazioni', 'ordine', 'attivo', 'valore_una_tantum', 'canone_mensile', 'anno', 'importo',
        'importo_annuo', 'fatturato', 'totale', 'quantita', 'imponibile', 'pagata', 'da_pagare',
        'ricavi', 'straordinario', 'acquisti', 'personale_in_acquisti', 'costo_ore', 'ore', 'non_pagato', 'n_fatture',
        'revisione', 'totale_esterno', 'costo', 'ricarico', 'da_confermare'];
    private const DATE = ['data_prossima_azione', 'data_apertura', 'data_scadenza', 'data', 'ultima_fattura',
        'data_rinnovo', 'data_consegna', 'data_chiusura', 'accettato_il',
        'inviato_il', 'creato_il'];
    public const LIMITE_PULL = 5000;
    public const LIMITE_PUSH = 5000;

    public static function pull(int $dopo, int $limite = self::LIMITE_PULL): array
    {
        $righe = [];
        foreach (array_keys(self::TABELLE) as $t) {
            $q = db()->prepare("SELECT * FROM `$t` WHERE rev > ? ORDER BY rev LIMIT " . ($limite + 1));
            $q->execute([$dopo]);
            foreach ($q as $r) {
                $righe[] = [$t, $r];
            }
        }
        usort($righe, fn($a, $b) => $a[1]['rev'] <=> $b[1]['rev']);
        $altro = count($righe) > $limite;
        $righe = array_slice($righe, 0, $limite);

        $out = array_fill_keys(array_keys(self::TABELLE), []);
        $rev = $dopo;
        foreach ($righe as [$t, $r]) {
            $out[$t][] = self::normalizza($r);
            $rev = (int)$r['rev'];
        }
        if (!$altro) {
            $rev = max($rev, self::revCorrente());
        }
        return ['rev' => $rev, 'altro' => $altro, 'modifiche' => $out];
    }

    public static function push(array $modifiche): array
    {
        $tot = 0;
        foreach ($modifiche as $t => $righe) {
            if (!isset(self::TABELLE[$t]) || !is_array($righe)) {
                throw new HttpErrore(400, "Tabella sconosciuta: $t");
            }
            $tot += count($righe);
        }
        if ($tot > self::LIMITE_PUSH) {
            throw new HttpErrore(413, 'Troppe modifiche in un solo invio.');
        }

        $pdo = db();
        $pdo->beginTransaction();
        try {
            $pdo->exec('UPDATE contatore_rev SET rev = rev + 1 WHERE id = 1');
            $rev = (int)$pdo->query('SELECT rev FROM contatore_rev WHERE id = 1')->fetchColumn();
            $applicate = 0;
            $ignorate = 0;
            foreach ($modifiche as $t => $righe) {
                foreach ($righe as $r) {
                    if (self::applica($t, $r, $rev)) {
                        $applicate++;
                    } else {
                        $ignorate++;
                    }
                }
            }
            $pdo->commit();
        } catch (Throwable $e) {
            $pdo->rollBack();
            throw $e;
        }
        return ['rev' => $rev, 'applicate' => $applicate, 'ignorate' => $ignorate];
    }

    private static function applica(string $t, mixed $r, int $rev): bool
    {
        if (!is_array($r)) {
            throw new HttpErrore(400, 'Riga non valida.');
        }
        $id = (string)($r['id'] ?? '');
        if (!preg_match('/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i', $id)) {
            throw new HttpErrore(400, "Id non valido in $t.");
        }
        $agg = (int)($r['updated_at'] ?? 0);
        if ($agg <= 0) {
            throw new HttpErrore(400, "updated_at mancante in $t.");
        }
        $q = db()->prepare("SELECT updated_at FROM `$t` WHERE id = ?");
        $q->execute([$id]);
        $esistente = $q->fetchColumn();
        if ($esistente !== false && (int)$esistente > $agg) {
            return false; // sul server c'è una versione più recente
        }
        $cancellato = !empty($r['deleted']) ? 1 : 0;

        $valori = ['id' => strtolower($id), 'updated_at' => $agg, 'deleted' => $cancellato, 'rev' => $rev];
        $lunghezze = self::lunghezze($t);
        foreach (self::TABELLE[$t] as $col) {
            $v = self::pulisci($col, $r[$col] ?? null);
            if (is_string($v) && isset($lunghezze[$col])) {
                $v = mb_substr($v, 0, $lunghezze[$col]);
            }
            $valori[$col] = $v;
        }
        if (!$cancellato) {
            foreach (self::OBBLIGATORI[$t] as $col) {
                if ($valori[$col] === null || $valori[$col] === '') {
                    throw new HttpErrore(400, "Campo obbligatorio mancante: $t.$col");
                }
            }
        } else {
            foreach (self::OBBLIGATORI[$t] as $col) {
                $valori[$col] ??= in_array($col, self::NUMERICI, true) ? 0 : '';
            }
        }

        $colonne = array_keys($valori);
        $sql = "INSERT INTO `$t` (`" . implode('`,`', $colonne) . '`) VALUES (' . implode(',', array_fill(0, count($colonne), '?')) . ')'
             . ' ON DUPLICATE KEY UPDATE ' . implode(',', array_map(fn($c) => "`$c` = VALUES(`$c`)", array_slice($colonne, 1)));
        db()->prepare($sql)->execute(array_values($valori));
        return true;
    }

    /** Lunghezza massima delle colonne di testo, per non far fallire testi troppo lunghi. */
    private static function lunghezze(string $t): array
    {
        static $cache = [];
        if (!isset($cache[$t])) {
            $q = db()->prepare('SELECT COLUMN_NAME, CHARACTER_MAXIMUM_LENGTH FROM INFORMATION_SCHEMA.COLUMNS
                                WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND CHARACTER_MAXIMUM_LENGTH IS NOT NULL');
            $q->execute([$t]);
            $cache[$t] = array_map('intval', $q->fetchAll(PDO::FETCH_KEY_PAIR));
        }
        return $cache[$t];
    }

    private static function pulisci(string $col, mixed $v): mixed
    {
        if ($v === null || $v === '') {
            return null;
        }
        if (in_array($col, self::NUMERICI, true)) {
            if (is_string($v)) {
                $v = str_replace(',', '.', $v);
            }
            return is_numeric($v) ? $v + 0 : null;
        }
        if (in_array($col, self::DATE, true)) {
            $s = substr((string)$v, 0, 10);
            return preg_match('/^\d{4}-\d{2}-\d{2}$/', $s) ? $s : null;
        }
        if (is_bool($v) || is_array($v)) {
            return null;
        }
        return mb_substr((string)$v, 0, 65000);
    }

    private static function normalizza(array $r): array
    {
        foreach ($r as $k => $v) {
            if (in_array($k, ['valore_una_tantum', 'canone_mensile', 'importo', 'importo_annuo', 'totale', 'quantita', 'imponibile', 'da_pagare',
                'ricavi', 'straordinario', 'acquisti', 'personale_in_acquisti', 'costo_ore', 'ore', 'non_pagato', 'totale_esterno', 'costo', 'ricarico'], true) && $v !== null) {
                $r[$k] = (float)$v;
            }
        }
        unset($r['rev']);
        return $r;
    }

    private static function revCorrente(): int
    {
        return (int)db()->query('SELECT rev FROM contatore_rev WHERE id = 1')->fetchColumn();
    }
}
