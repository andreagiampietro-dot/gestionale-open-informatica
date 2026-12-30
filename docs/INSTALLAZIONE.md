# Installazione del gestionale sul VPS OVH

Guida per un VPS con Debian 12 o Ubuntu 24.04. Va bene anche un NAS QNAP con Web Station + MariaDB (cambiano solo i percorsi).

## 1. Pacchetti

```bash
sudo apt update
sudo apt install -y nginx mariadb-server php8.2-fpm php8.2-mysql php8.2-mbstring php8.2-cli certbot python3-certbot-nginx unzip
```
(Su Ubuntu 24.04 la versione è `php8.3-*`.) Serve PHP 8.1 o successivo.

## 2. Database

```bash
sudo mariadb
```
```sql
CREATE DATABASE gestionale CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'gestionale'@'localhost' IDENTIFIED BY 'UNA-PASSWORD-LUNGA-E-CASUALE';
GRANT ALL ON gestionale.* TO 'gestionale'@'localhost';
FLUSH PRIVILEGES;
```

## 3. File

Scarica il pacchetto **gestionale-web** dall'ultima esecuzione di *Actions → Pacchetto web* su GitHub, poi:

```bash
sudo mkdir -p /var/www/gestionale
sudo unzip gestionale-web.zip -d /tmp/gest && sudo cp -r /tmp/gest/gestionale/* /var/www/gestionale/
sudo mariadb gestionale < /var/www/gestionale/schema/mysql.sql
sudo cp /var/www/gestionale/config.example.php /var/www/gestionale/config.php
sudo nano /var/www/gestionale/config.php     # inserisci la password del database
sudo chown -R root:www-data /var/www/gestionale && sudo chmod 640 /var/www/gestionale/config.php
```

Solo la cartella `public/` deve essere visibile dal web: `config.php`, `src/` e `schema/` restano fuori.

## 4. Nginx

`/etc/nginx/sites-available/gestionale`:

```nginx
server {
    listen 80;
    server_name gestionale.openinformatica.eu;
    root /var/www/gestionale/public;
    index index.html;

    add_header X-Frame-Options DENY always;
    add_header X-Content-Type-Options nosniff always;
    add_header Referrer-Policy no-referrer always;
    add_header Strict-Transport-Security "max-age=31536000" always;
    add_header Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'" always;

    client_max_body_size 20m;

    location /api/ {
        try_files $uri /api/index.php$is_args$args;
        location ~ \.php$ {
            include snippets/fastcgi-php.conf;
            fastcgi_pass unix:/run/php/php8.2-fpm.sock;
            fastcgi_param HTTP_AUTHORIZATION $http_authorization;
        }
    }
    location ~ \.php$ { return 404; }
    location / { try_files $uri $uri/ /index.html; }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/gestionale /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d gestionale.openinformatica.eu     # HTTPS obbligatorio
```

Con Apache: DocumentRoot su `public/` e `SetEnvIf Authorization "(.*)" HTTP_AUTHORIZATION=$1` per far arrivare il token.

## 5. Primo utente

```bash
cd /var/www/gestionale && sudo -u www-data php bin/crea-utente.php tua@email.it "Andrea Giampietro"
```
Il comando chiede la password da tastiera (almeno 12 caratteri): non la scrive da nessuna parte.
Poi entra dal browser, vai in **Impostazioni → Verifica in due passaggi** e attivala con il telefono.

## 6. Importare i dati

**Impostazioni → Importa dal gestionale Excel** e scegli `Gestionale_Open_Informatica.xlsx`.
I clienti già presenti vengono saltati, quindi l'importazione si può ripetere.

## 7. Backup giornaliero cifrato

`/etc/cron.daily/backup-gestionale`:

```bash
#!/bin/sh
set -e
D=/var/backups/gestionale; mkdir -p $D
mysqldump --single-transaction gestionale | gzip | \
  openssl enc -aes-256-cbc -pbkdf2 -salt -pass file:/root/.backup-gestionale-pass > $D/gestionale-$(date +%F).sql.gz.enc
find $D -name '*.enc' -mtime +30 -delete
```
```bash
sudo sh -c 'openssl rand -base64 32 > /root/.backup-gestionale-pass && chmod 600 /root/.backup-gestionale-pass'
sudo chmod +x /etc/cron.daily/backup-gestionale
```
Conserva una copia di `/root/.backup-gestionale-pass` fuori dal server e copia i backup su un altro sistema (es. il QNAP).
Ripristino: `openssl enc -d -aes-256-cbc -pbkdf2 -pass file:... -in FILE | gunzip | mariadb gestionale`.

## 8. App Windows

L'app funziona anche **senza server**: si può installare subito, prima di tutto il resto.

1. Scarica l'installer da *Actions → App Windows* (artefatto **gestionale-windows**) o dalle Release e installalo.
2. Al primo avvio scegli il tuo nome e una **password locale**: serve ad aprire l'app e cifra i dati sul disco.
   Se la dimentichi i dati locali non si recuperano (si ricomincia da zero, e se il server era collegato li si riscarica).
3. Lavora e importa gli Excel direttamente nell'app (Impostazioni). Prima il gestionale Excel, poi l'export Man Evotech.
4. Quando il server è pronto: **Impostazioni → Server → Collega e sincronizza** con indirizzo, email e password del server
   (più il codice a 6 cifre se hai attivato la verifica in due passaggi). Tutto ciò che hai fatto sul PC viene inviato.

- A ogni apertura, e dopo 15 minuti di inattività, l'app chiede la password locale: funziona anche senza internet.
- La password locale e quella del server sono indipendenti; si cambiano da Impostazioni.
- Le importazioni usano codici fissi ricavati dal file d'origine: importare lo stesso file sul PC e sul web non crea doppioni.
  Importa però sempre prima il gestionale Excel e poi l'export Man Evotech.
- **Danea Easyfatt (Open Informatica)**: *Impostazioni → Importa da Danea Easyfatt* e scegli il backup `.bef`
  (o l'archivio `.eft`). L'app lo legge su una copia temporanea con il motore Firebird 2.5 incorporato
  (installato con l'app), quindi Easyfatt non viene toccato. Entrano clienti, fatture, note di credito, preventivi,
  ordini e acquisti da fornitori, tutti come *Open Informatica*. Si può ripetere quando si vuole, senza doppioni.
  Dalla versione web non si importa: i dati arrivano con la sincronizzazione dall'app collegata al server.
- **Aggiornare l'app**: scarica il nuovo installer e avvialo sopra la versione installata; i dati restano.

### Le due aziende

Il selettore *Azienda* in alto separa i dati: *Open Informatica* e *Man Evotech* mostrano solo documenti, canoni,
preventivi e bilancio di quell'azienda (i clienti in comune compaiono in tutte e due, con i soli documenti
di quella azienda); *Entrambi* mostra solo i clienti in comune; *Tutti* mette le due aziende affiancate con il totale.
"Man Informatica" è il nome della divisione IT di Man Evotech: nel gestionale è sempre *Man Evotech*.

## 9. Aggiornamenti

Sostituisci i file tranne `config.php`. Se nella nuova versione `schema/mysql.sql` è cambiato,
rilancia `sudo mariadb gestionale < schema/mysql.sql` (le tabelle esistenti non vengono toccate;
le modifiche alle colonne sono descritte nelle note di rilascio).

Dalla 0.6.0 la tabella `preventivi` ha quattro colonne in più. Su un server installato prima, oltre a rilanciare lo schema, aggiungile con `ALTER TABLE preventivi ADD COLUMN …` copiando la definizione di `revisione`, `inviato_il`, `dati` e `totale_esterno` da `schema/mysql.sql`.

## 10. Bollette dalla posta (app Windows)

La pagina **Bollette e utenze** cerca nella casella Gmail di openinformatica.it le email dei fornitori
(Edison, TIM, Plenitude… elenco modificabile), trimestre per trimestre, e ne estrae i PDF allegati:
un clic sul PDF lo apre, "Salva PDF" li copia in `<cartella>\<anno>-T<trimestre>\<fornitore>\`.
L'accesso è in **sola lettura** (permesso `gmail.readonly`): il gestionale non può inviare, spostare o cancellare email.

Collegamento, da fare una volta sola (serve un account amministratore del dominio o il proprio account Workspace):

1. Apri https://console.cloud.google.com/ con l'account openinformatica.it e crea un progetto, ad esempio "Gestionale".
2. *API e servizi → Libreria*: cerca **Gmail API** e premi **Abilita**.
3. *API e servizi → Schermata consenso OAuth*: tipo utente **Interno** (solo utenti del dominio, non serve la verifica di Google),
   nome app "Gestionale Open Informatica", email di assistenza la tua. Salva.
4. *API e servizi → Credenziali → Crea credenziali → ID client OAuth*: tipo applicazione **App desktop**, nome "Gestionale PC". Crea.
5. Copia **ID client** e **Client secret** nel riquadro "Casella di posta" della pagina Bollette e premi **Collega la casella**.
   Si apre il browser: accedi con la casella openinformatica.it e consenti la lettura.

Nella stessa pagina, **Cartella del trimestre** raccoglie anche i documenti che non arrivano per email (TARI, SMAT,
assicurazioni, bollo…): "+ aggiungi" copia i file scelti in `<cartella>\<anno>-T<trimestre>\<voce>\`. Le voci sono libere. "Crea pacchetto per la commercialista" fa lo ZIP di tutta la cartella del trimestre e segnala prima le voci ancora vuote.

Il permesso resta cifrato con la password locale, solo su quel PC (non va sul server). Per revocarlo: pulsante "Scollega"
oppure https://myaccount.google.com/permissions.

## 11. Backup completo e passaggio a un altro PC (app Windows)

Voce di menu **Backup**. Un backup è un unico file cifrato `.oibak` con: copia dell'archivio locale (tutte le tabelle, impostazioni, preventivi con revisioni e listino, cartella dei preventivi,
correzioni, cassaforte, collegamenti Gmail/server, destinazione e programmazione dei backup) e la cartella delle bollette con i documenti.

- **Attivazione** (una volta): si scrive la password locale e il gestionale crea una coppia di chiavi. La chiave privata è protetta dalla
  password locale (PBKDF2 600.000 + AES-GCM) e viaggia, protetta, in ogni file; la pubblica serve a cifrare (X25519 + HKDF + AES-256-GCM).
  Così i backup programmati partono anche con l'app bloccata senza tenere la password. Per aprire un backup serve la password locale
  valida quando è stato fatto. Cambiando la password locale la chiave privata viene riprotetta con la nuova.
- **Destinazione**: cartella del PC, NAS (`\\nas\cartella`, con utente e password facoltativi), Google Drive per desktop, server SFTP
  (impronta memorizzata al primo uso) o FTP (password in chiaro sulla rete). Credenziali nel Gestore credenziali di Windows.
- **Backup adesso**: nella destinazione, oppure "scegliendo dove salvarlo". Ogni file viene riletto e controllato dopo il salvataggio.
- **Programmato**: ogni giorno o settimana a un'ora scelta, mentre l'app è aperta (anche bloccata). Se il PC era spento parte poco dopo
  la riapertura; se fallisce riprova ogni ora, avvisa nella pagina, nel menu e nel cruscotto. Si tengono le ultime N copie: le più vecchie
  si tolgono solo dopo che la nuova è arrivata intera, e solo i file "Backup gestionale …".
- **Ripristino**: al primo avvio su un PC nuovo ("Ripristina da un backup") o dalla pagina Backup (sostituisce i dati, con conferma), da file
  o direttamente da NAS/FTP/SFTP. Apre anche i backup della 0.3.0.

## 12. Claude Desktop (estensione)

1. Nel gestionale: **Impostazioni → Claude Desktop → Attiva il collegamento**, poi **Copia** il codice di collegamento.
2. Doppio clic su `gestionale-open-informatica.mcpb` (oppure Claude Desktop → Impostazioni → Estensioni → Impostazioni avanzate → Installa estensione…).
3. Nella finestra di installazione incolla il codice nel campo **Codice di collegamento** e conferma.
4. In Claude Desktop chiedi per esempio: "Quali canoni di Open Informatica scadono a gennaio?".

Come funziona e cosa protegge:
- l'estensione parla solo con `127.0.0.1` (porta 47615) e ogni richiesta deve avere il codice; senza codice il gestionale risponde 401;
- il collegamento è spento all'inizio, si accende solo con il gestionale aperto e sbloccato e si spegne al blocco;
- lettura con risposte limitate (al massimo 50 elementi); con il permesso "Consenti a Claude di preparare i documenti per la commercialista" anche bollette_salva, pacchetto_crea ed email_commercialista, ognuna con la finestra Consenti/Rifiuta nel gestionale (componente ConfermaClaude, funzione chiediConferma in lib/connettore.js: le future azioni con conferma, per esempio i preventivi, si aggiungono lì); cassaforte, password, accesso alla posta e credenziali del backup non sono raggiungibili;
- i dati letti da Claude per rispondere passano dai server di Anthropic.

Ricostruire l'estensione: `cd connettore-claude && npm install && npm run pack`.
