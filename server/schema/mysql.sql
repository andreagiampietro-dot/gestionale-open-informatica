-- Gestionale Open Informatica - schema MariaDB/MySQL
-- Tutte le tabelle sincronizzabili hanno:
--   id          UUID generato dal client (web o app Windows)
--   updated_at  istante dell'ultima modifica in millisecondi (UTC), scelto dal client
--   deleted     1 = eliminato (cancellazione logica, serve alla sincronizzazione)
--   rev         numero di revisione assegnato dal server a ogni scrittura
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS utenti (
  id            INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  email         VARCHAR(190) NOT NULL UNIQUE,
  nome          VARCHAR(190) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  totp_secret   VARCHAR(64)  NULL,
  ruolo         VARCHAR(20)  NOT NULL DEFAULT 'admin',
  attivo        TINYINT(1)   NOT NULL DEFAULT 1,
  creato_il     DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS sessioni (
  token_hash    CHAR(64) PRIMARY KEY,
  utente_id     INT UNSIGNED NOT NULL,
  dispositivo   VARCHAR(190) NULL,
  creata_il     DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  scade_il      DATETIME NOT NULL,
  ultimo_uso    DATETIME NULL,
  FOREIGN KEY (utente_id) REFERENCES utenti(id) ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS tentativi_login (
  ip        VARCHAR(45) NOT NULL,
  istante   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  INDEX (ip, istante)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS contatore_rev (
  id  TINYINT PRIMARY KEY,
  rev BIGINT UNSIGNED NOT NULL
) ENGINE=InnoDB;
INSERT IGNORE INTO contatore_rev (id, rev) VALUES (1, 0);

CREATE TABLE IF NOT EXISTS clienti (
  id                   CHAR(36) PRIMARY KEY,
  codice               VARCHAR(20)  NULL,
  ragione_sociale      VARCHAR(255) NOT NULL,
  provenienza          VARCHAR(30)  NOT NULL DEFAULT 'Open Informatica', -- Open Informatica | Man Evotech | Entrambi
  cod_open             VARCHAR(30)  NULL,
  cod_man              VARCHAR(30)  NULL,
  tipo                 VARCHAR(60)  NULL,
  settore              VARCHAR(100) NULL,
  priorita             VARCHAR(20)  NULL,
  stato                VARCHAR(40)  NULL,
  citta                VARCHAR(100) NULL,
  prov                 VARCHAR(5)   NULL,
  cap                  VARCHAR(10)  NULL,
  indirizzo            VARCHAR(255) NULL,
  piva                 VARCHAR(30)  NULL,
  email                VARCHAR(255) NULL,
  telefono             VARCHAR(100) NULL,
  referente            VARCHAR(190) NULL,
  postazioni           INT NULL,
  servizi_attuali      TEXT NULL,
  prossima_azione      VARCHAR(255) NULL,
  data_prossima_azione DATE NULL,
  ultima_fattura       DATE NULL,
  note                 TEXT NULL,
  updated_at           BIGINT NOT NULL,
  deleted              TINYINT(1) NOT NULL DEFAULT 0,
  rev                  BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (provenienza), INDEX (piva)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS catalogo (
  id           CHAR(36) PRIMARY KEY,
  servizio     VARCHAR(255) NOT NULL,
  linea        VARCHAR(100) NULL,
  tipo         VARCHAR(100) NULL,
  prezzo       VARCHAR(190) NULL,
  descrizione  TEXT NULL,
  ordine       INT NULL,
  attivo       TINYINT(1) NOT NULL DEFAULT 1,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- "Cosa proporgli": proposte per cliente, quante se ne vuole
CREATE TABLE IF NOT EXISTS proposte (
  id           CHAR(36) PRIMARY KEY,
  cliente_id   CHAR(36) NOT NULL,
  servizio     VARCHAR(255) NOT NULL,
  ordine       INT NULL,
  stato        VARCHAR(30) NULL,  -- Da proporre | Proposta | Accettata | Rifiutata
  motivo       TEXT NULL,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS trattative (
  id                   CHAR(36) PRIMARY KEY,
  cliente_id           CHAR(36) NOT NULL,
  servizio             VARCHAR(255) NULL,
  fase                 VARCHAR(40) NULL, -- Da contattare | Contattato | Preventivo inviato | Negoziazione | Vinto | Perso
  valore_una_tantum    DECIMAL(12,2) NULL,
  canone_mensile       DECIMAL(12,2) NULL,
  data_apertura        DATE NULL,
  prossima_azione      VARCHAR(255) NULL,
  data_prossima_azione DATE NULL,
  note                 TEXT NULL,
  updated_at           BIGINT NOT NULL,
  deleted              TINYINT(1) NOT NULL DEFAULT 0,
  rev                  BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS scadenze (
  id             CHAR(36) PRIMARY KEY,
  cliente_id     CHAR(36) NOT NULL,
  tipo           VARCHAR(100) NULL,
  descrizione    VARCHAR(255) NULL,
  data_scadenza  DATE NULL,
  stato          VARCHAR(30) NULL, -- Da gestire | Proposto rinnovo | Rinnovato | Chiuso
  note           TEXT NULL,
  updated_at     BIGINT NOT NULL,
  deleted        TINYINT(1) NOT NULL DEFAULT 0,
  rev            BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Diario: telefonate, visite, email, interventi
CREATE TABLE IF NOT EXISTS attivita (
  id           CHAR(36) PRIMARY KEY,
  cliente_id   CHAR(36) NOT NULL,
  data         DATE NULL,
  tipo         VARCHAR(40) NULL, -- Telefonata | Email | Visita | Intervento | Nota
  testo        TEXT NULL,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Fatturato per cliente, anno e fonte (es. "Man Evotech IT", "Open Informatica")
CREATE TABLE IF NOT EXISTS fatturato (
  id           CHAR(36) PRIMARY KEY,
  cliente_id   CHAR(36) NOT NULL,
  anno         INT NOT NULL,
  fonte        VARCHAR(60) NOT NULL,
  importo      DECIMAL(12,2) NULL,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Cassaforte: credenziali dei servizi dei clienti, cifrate nel browser/app (AES-GCM).
-- Il server conserva solo il testo cifrato: senza la frase segreta non è leggibile.
CREATE TABLE IF NOT EXISTS credenziali (
  id           CHAR(36) PRIMARY KEY,
  cliente_id   CHAR(36) NULL,
  dati         TEXT NOT NULL,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Impostazioni condivise tra web e app (es. sale e verifica della cassaforte)
CREATE TABLE IF NOT EXISTS impostazioni (
  id           CHAR(36) PRIMARY KEY,
  chiave       VARCHAR(100) NOT NULL,
  valore       TEXT NULL,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Commesse (progetti) e canoni ricorrenti
CREATE TABLE IF NOT EXISTS commesse (
  id              CHAR(36) PRIMARY KEY,
  cliente_id      CHAR(36) NOT NULL,
  fonte           VARCHAR(40) NULL,   -- Open Informatica | Man Evotech
  id_esterno      VARCHAR(40) NULL,   -- es. CommessaID del gestionale Man Evotech
  numero          VARCHAR(40) NULL,
  data            DATE NULL,
  titolo          VARCHAR(255) NULL,
  descrizione     TEXT NULL,
  tipo            VARCHAR(30) NULL,   -- Canone | Progetto
  stato           VARCHAR(30) NULL,   -- Attiva | Chiusa
  importo_annuo   DECIMAL(12,2) NULL, -- per i canoni: quanto entra in un anno
  data_rinnovo    DATE NULL,          -- prossimo rinnovo / aggiornamento canone
  data_consegna   DATE NULL,
  data_chiusura   DATE NULL,
  ultima_fattura  DATE NULL,
  note            TEXT NULL,
  updated_at      BIGINT NOT NULL,
  deleted         TINYINT(1) NOT NULL DEFAULT 0,
  rev             BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id), INDEX (id_esterno)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS preventivi (
  id              CHAR(36) PRIMARY KEY,
  cliente_id      CHAR(36) NOT NULL,
  fonte           VARCHAR(40) NULL,
  id_esterno      VARCHAR(40) NULL,
  numero          VARCHAR(40) NULL,
  data            DATE NULL,
  data_scadenza   DATE NULL,
  descrizione     TEXT NULL,
  stato           VARCHAR(40) NULL,
  accettato_il    DATE NULL,
  fatturato       TINYINT(1) NULL,
  totale          DECIMAL(12,2) NULL,
  note            TEXT NULL,
  updated_at      BIGINT NOT NULL,
  deleted         TINYINT(1) NOT NULL DEFAULT 0,
  rev             BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id), INDEX (id_esterno)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS preventivi_linee (
  id              CHAR(36) PRIMARY KEY,
  preventivo_id   CHAR(36) NOT NULL,
  ordine          INT NULL,
  titolo          VARCHAR(255) NULL,
  descrizione     TEXT NULL,
  quantita        DECIMAL(12,2) NULL,
  totale          DECIMAL(12,2) NULL,
  updated_at      BIGINT NOT NULL,
  deleted         TINYINT(1) NOT NULL DEFAULT 0,
  rev             BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (preventivo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Fatture (per analisi ricavi e ricorrenze)
CREATE TABLE IF NOT EXISTS fatture (
  id              CHAR(36) PRIMARY KEY,
  cliente_id      CHAR(36) NOT NULL,
  fonte           VARCHAR(40) NULL,
  id_esterno      VARCHAR(40) NULL,
  numero          VARCHAR(40) NULL,
  data            DATE NULL,
  imponibile      DECIMAL(12,2) NULL,
  totale          DECIMAL(12,2) NULL,
  pagata          TINYINT(1) NULL,
  da_pagare       DECIMAL(12,2) NULL,
  commessa_id     CHAR(36) NULL,
  preventivo_id   CHAR(36) NULL,
  updated_at      BIGINT NOT NULL,
  deleted         TINYINT(1) NOT NULL DEFAULT 0,
  rev             BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (cliente_id), INDEX (id_esterno)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS fatture_linee (
  id              CHAR(36) PRIMARY KEY,
  fattura_id      CHAR(36) NOT NULL,
  id_esterno      VARCHAR(40) NULL,
  titolo          VARCHAR(255) NULL,
  descrizione     TEXT NULL,
  quantita        DECIMAL(12,2) NULL,
  imponibile      DECIMAL(12,2) NULL,
  categoria       VARCHAR(100) NULL,
  updated_at      BIGINT NOT NULL,
  deleted         TINYINT(1) NOT NULL DEFAULT 0,
  rev             BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (fattura_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Bilancio annuale per divisione/fonte (ricavi, acquisti, costo interno) e acquisti per fornitore
CREATE TABLE IF NOT EXISTS bilancio (
  id                     CHAR(36) PRIMARY KEY,
  anno                   INT NOT NULL,
  fonte                  VARCHAR(40) NOT NULL,
  ricavi                 DECIMAL(12,2) NULL,
  straordinario          DECIMAL(12,2) NULL,
  acquisti               DECIMAL(12,2) NULL,
  personale_in_acquisti  DECIMAL(12,2) NULL,
  costo_ore              DECIMAL(12,2) NULL,
  ore                    DECIMAL(12,2) NULL,
  non_pagato             DECIMAL(12,2) NULL,
  note                   TEXT NULL,
  updated_at             BIGINT NOT NULL,
  deleted                TINYINT(1) NOT NULL DEFAULT 0,
  rev                    BIGINT UNSIGNED NOT NULL,
  INDEX (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS acquisti (
  id           CHAR(36) PRIMARY KEY,
  anno         INT NOT NULL,
  fonte        VARCHAR(40) NOT NULL,
  fornitore    VARCHAR(255) NOT NULL,
  importo      DECIMAL(12,2) NULL,
  n_fatture    INT NULL,
  updated_at   BIGINT NOT NULL,
  deleted      TINYINT(1) NOT NULL DEFAULT 0,
  rev          BIGINT UNSIGNED NOT NULL,
  INDEX (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Preventivi preparati nel gestionale (dalla 0.6.0): contenuto modificabile, storico delle revisioni, listino
ALTER TABLE preventivi ADD COLUMN IF NOT EXISTS revisione INT NULL;
ALTER TABLE preventivi ADD COLUMN IF NOT EXISTS inviato_il DATE NULL;
ALTER TABLE preventivi ADD COLUMN IF NOT EXISTS dati MEDIUMTEXT NULL;
ALTER TABLE preventivi ADD COLUMN IF NOT EXISTS totale_esterno DECIMAL(12,2) NULL;

CREATE TABLE IF NOT EXISTS preventivi_revisioni (
  id             CHAR(36) PRIMARY KEY,
  preventivo_id  CHAR(36) NOT NULL,
  revisione      INT NULL,
  creato_il      DATE NULL,
  inviato_il     DATE NULL,
  totale         DECIMAL(12,2) NULL,
  dati           MEDIUMTEXT NULL,
  file           TEXT NULL,
  updated_at     BIGINT NOT NULL,
  deleted        TINYINT(1) NOT NULL DEFAULT 0,
  rev            BIGINT UNSIGNED NOT NULL,
  INDEX (rev), INDEX (preventivo_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS listino (
  id             CHAR(36) PRIMARY KEY,
  fonte          VARCHAR(40) NULL,
  codice         VARCHAR(80) NULL,
  titolo         VARCHAR(255) NOT NULL,
  descrizione    TEXT NULL,
  attivita       TEXT NULL,
  tipo           VARCHAR(40) NULL,
  prezzo         VARCHAR(40) NULL,
  costo          DECIMAL(12,2) NULL,
  ricarico       DECIMAL(12,2) NULL,
  modello        VARCHAR(255) NULL,
  link           TEXT NULL,
  nota           TEXT NULL,
  da_confermare  TINYINT(1) NULL,
  attivo         TINYINT(1) NULL,
  ordine         INT NULL,
  updated_at     BIGINT NOT NULL,
  deleted        TINYINT(1) NOT NULL DEFAULT 0,
  rev            BIGINT UNSIGNED NOT NULL,
  INDEX (rev)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
