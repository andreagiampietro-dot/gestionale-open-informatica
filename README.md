# Gestionale clienti Open Informatica

Gestionale per i clienti di Open Informatica e Man Evotech (divisione IT, "Man Informatica"): anagrafica, scheda cliente con
**cosa proporgli**, trattative, scadenze, fatturato, diario attività, cruscotto e cassaforte cifrata delle credenziali.
Per la parte IT di Man Evotech: commesse e canoni, preventivi, fatture con **rilevamento automatico delle ricorrenze**
(scadenziario e previsione mese per mese) e **analisi ricavi e bilancio** per anno, categoria, cliente e fornitore.
Il filtro **Provenienza** in alto tiene separate le strategie Open Informatica e Man Evotech.

Due versioni con lo stesso codice dell'interfaccia:

| | Web | App Windows |
|---|---|---|
| Interfaccia | Vue 3 (cartella `app/`) | la stessa, dentro Tauri 2 |
| Dati | server PHP 8 + MariaDB/MySQL (cartella `server/`) | copia locale SQLite cifrata, sincronizzata con il server |
| Senza internet | no | sì, le modifiche partono quando torna la rete |
| Accesso | email + password del server (+ codice TOTP) | password locale; il server si collega dopo, se e quando serve |

## Struttura

```
server/            API PHP (nessun framework), schema MariaDB, comando per creare utenti
  public/          unica cartella da esporre sul web (interfaccia compilata + api/)
  src/             Auth (login, sessioni, TOTP), Sync (sincronizzazione), Totp
  schema/mysql.sql
app/               interfaccia Vue + app Windows (src-tauri/)
docs/              guida di installazione
```

## Sicurezza

- Password con `password_hash`, sessioni con token casuale salvato solo come hash, blocco dopo 10 tentativi falliti in 15 minuti.
- Verifica in due passaggi (TOTP, compatibile con Google/Microsoft Authenticator).
- Cassaforte: le credenziali sono cifrate nel browser o nell'app (AES-GCM 256, chiave da PBKDF2 600.000 iterazioni);
  il server riceve solo testo cifrato.
- App Windows: profilo locale con password propria, dati locali cifrati con chiave derivata da quella password,
  blocco automatico dopo 15 minuti; il token del server è salvato cifrato.
- Le password personali degli utenti del gestionale Man Evotech non vengono importate.

## Importazioni

- **Impostazioni → Importa dal gestionale Excel**: `Gestionale_Open_Informatica.xlsx` (clienti, proposte, catalogo, fatturato).
- **Impostazioni → Importa dati IT dal gestionale Man Evotech**: export con i fogli Clienti, Commesse, Preventivi,
  PreventiviLinee, Fatture, FattureLinee, BilancioAnnuale, AcquistiFornitore. Ripetibile: aggiorna senza duplicare
  e non tocca i campi compilati a mano (importo annuo, rinnovo, note).

## Sincronizzazione

Ogni riga ha un `id` UUID scelto dal client, `updated_at` (ms) e `deleted` (cancellazione logica).
Il server assegna a ogni scrittura un numero di revisione crescente (`rev`):
- `GET /api/?a=sync&dopo=N` restituisce le righe con `rev > N`;
- `POST /api/?a=sync` riceve le righe modificate; in caso di conflitto vince la modifica più recente.

Le tabelle sincronizzate sono elencate in `server/src/Sync.php` e `app/src/lib/schema.js` (vanno tenute allineate).

## Sviluppo

```bash
# database e server
mariadb -e "CREATE DATABASE gestionale" && mariadb gestionale < server/schema/mysql.sql
cp server/config.example.php server/config.php   # e aggiungi http://localhost:5173 a cors_origini
php -S 127.0.0.1:8080 -t server/public

# interfaccia web
cd app && npm install && npm run dev               # http://localhost:5173
npm run build:web                                   # compila e copia in server/public

# app Windows (serve Rust)
npm run tauri dev
npm run tauri build                                 # installer in src-tauri/target/release/bundle
```

Le build ufficiali le fa GitHub Actions: *Pacchetto web* (zip da caricare sul server) e *App Windows* (installer `.exe` e `.msi`).
