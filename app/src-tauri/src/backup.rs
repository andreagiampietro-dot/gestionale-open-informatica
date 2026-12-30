#![allow(dead_code)] // le funzioni del formato 1 servono ad aprire i backup della 0.3.0 e alle prove
//! Backup completo dell'app Windows in un unico file cifrato (.oibak), per ripristinare tutto su un altro PC.
//! Contenuto: dati.json (tutte le tabelle, impostazioni, cassaforte già cifrata, collegamenti) e documenti/
//! (la cartella delle bollette con i trimestri). L'intero archivio è cifrato con AES-256-GCM,
//! chiave PBKDF2-SHA256 (600.000 iterazioni) dalla password locale. Senza password non si apre.
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Nonce};
use serde::Serialize;
use std::io::{Cursor, Read, Write};
use std::path::{Path, PathBuf};

const MAGIA: &[u8; 8] = b"OIBAK01\n";
const ITERAZIONI: u32 = 600_000;

fn chiave(password: &str, sale: &[u8]) -> Aes256Gcm {
    let mut k = [0u8; 32];
    pbkdf2::pbkdf2_hmac::<sha2::Sha256>(password.as_bytes(), sale, ITERAZIONI, &mut k);
    Aes256Gcm::new_from_slice(&k).expect("chiave di 32 byte")
}

fn file_di(radice: &Path) -> Result<Vec<PathBuf>, String> {
    let mut out = Vec::new();
    if !radice.is_dir() {
        return Ok(out);
    }
    let mut da_fare = vec![radice.to_path_buf()];
    while let Some(d) = da_fare.pop() {
        for v in std::fs::read_dir(&d).map_err(|e| format!("Impossibile leggere {}: {e}", d.display()))? {
            let p = v.map_err(|e| e.to_string())?.path();
            if p.is_dir() { da_fare.push(p) } else { out.push(p) }
        }
    }
    out.sort();
    Ok(out)
}

#[derive(Serialize)]
pub struct EsitoBackup {
    pub documenti: usize,
    pub preventivi: usize,
    pub byte: u64,
}

pub fn crea(destinazione: &Path, password: &str, dati: &str, documenti: Option<&Path>) -> Result<EsitoBackup, String> {
    let mut zip_buf = Cursor::new(Vec::new());
    let mut n = 0;
    {
        let mut z = zip::ZipWriter::new(&mut zip_buf);
        let opz = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .large_file(true);
        z.start_file("dati.json", opz).map_err(|e| e.to_string())?;
        z.write_all(dati.as_bytes()).map_err(|e| e.to_string())?;
        if let Some(radice) = documenti {
            for p in file_di(radice)? {
                // i pacchetti ZIP per la commercialista stanno accanto alle cartelle dei trimestri: si rifanno
                let rel = p.strip_prefix(radice).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
                z.start_file(format!("documenti/{rel}"), opz).map_err(|e| e.to_string())?;
                z.write_all(&std::fs::read(&p).map_err(|e| format!("Impossibile leggere {}: {e}", p.display()))?)
                    .map_err(|e| e.to_string())?;
                n += 1;
            }
        }
        z.finish().map_err(|e| e.to_string())?;
    }
    let mut sale = [0u8; 16];
    let mut iv = [0u8; 12];
    getrandom::getrandom(&mut sale).map_err(|e| e.to_string())?;
    getrandom::getrandom(&mut iv).map_err(|e| e.to_string())?;
    let cifrato = chiave(password, &sale)
        .encrypt(Nonce::from_slice(&iv), zip_buf.get_ref().as_slice())
        .map_err(|_| "Cifratura non riuscita.".to_string())?;
    let tmp = destinazione.with_extension("oibak.tmp");
    {
        let mut f = std::fs::File::create(&tmp).map_err(|e| format!("Impossibile creare il backup: {e}"))?;
        f.write_all(MAGIA).and_then(|_| f.write_all(&sale)).and_then(|_| f.write_all(&iv)).and_then(|_| f.write_all(&cifrato))
            .map_err(|e| format!("Impossibile scrivere il backup: {e}"))?;
        f.sync_all().ok();
    }
    std::fs::rename(&tmp, destinazione).map_err(|e| format!("Impossibile salvare il backup: {e}"))?;
    Ok(EsitoBackup { documenti: n, preventivi: 0, byte: std::fs::metadata(destinazione).map(|m| m.len()).unwrap_or(0) })
}

fn apri(percorso: &Path, password: &str) -> Result<zip::ZipArchive<Cursor<Vec<u8>>>, String> {
    let b = std::fs::read(percorso).map_err(|e| format!("Impossibile leggere il backup: {e}"))?;
    if b.len() < 36 || &b[..8] != MAGIA {
        return Err("Il file non è un backup del gestionale.".into());
    }
    let chiaro = chiave(password, &b[8..24])
        .decrypt(Nonce::from_slice(&b[24..36]), &b[36..])
        .map_err(|_| "Password errata, oppure il file di backup è danneggiato.".to_string())?;
    zip::ZipArchive::new(Cursor::new(chiaro)).map_err(|e| format!("Backup danneggiato: {e}"))
}

#[derive(Serialize)]
pub struct Letto {
    pub dati: String,
    pub documenti: usize,
}

pub fn leggi(percorso: &Path, password: &str) -> Result<Letto, String> {
    let mut z = apri(percorso, password)?;
    let mut dati = String::new();
    z.by_name("dati.json").map_err(|_| "Nel backup mancano i dati.".to_string())?
        .read_to_string(&mut dati).map_err(|e| e.to_string())?;
    let documenti = (0..z.len()).filter(|&i| z.by_index(i).map(|f| f.name().starts_with("documenti/") && !f.is_dir()).unwrap_or(false)).count();
    Ok(Letto { dati, documenti })
}

/// Estrae i documenti nella cartella scelta. I file già presenti con lo stesso nome non vengono sovrascritti.
pub fn estrai_documenti(percorso: &Path, password: &str, cartella: &Path) -> Result<usize, String> {
    let mut z = apri(percorso, password)?;
    let mut n = 0;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = f.enclosed_name() else { continue };
        let Ok(rel) = rel.strip_prefix("documenti") else { continue };
        if f.is_dir() || rel.as_os_str().is_empty() {
            continue;
        }
        let dest = cartella.join(rel);
        if dest.exists() {
            continue;
        }
        if let Some(d) = dest.parent() {
            std::fs::create_dir_all(d).map_err(|e| format!("Impossibile creare {}: {e}", d.display()))?;
        }
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        std::fs::write(&dest, buf).map_err(|e| format!("Impossibile scrivere {}: {e}", dest.display()))?;
        n += 1;
    }
    Ok(n)
}

#[cfg(test)]
mod prove {
    #[test]
    fn giro_completo() {
        let t = std::env::temp_dir().join("prova_backup_gestionale");
        let _ = std::fs::remove_dir_all(&t);
        let doc = t.join("Bollette").join("2026-T4").join("Edison");
        std::fs::create_dir_all(&doc).unwrap();
        std::fs::write(doc.join("2026-11-12 - fattura.pdf"), b"%PDF-1.4 prova").unwrap();
        let file = t.join("backup.oibak");
        let e = super::crea(&file, "password-prova", r#"{"formato":1}"#, Some(&t.join("Bollette"))).unwrap();
        assert_eq!(e.documenti, 1);
        assert!(super::leggi(&file, "sbagliata").is_err());
        let l = super::leggi(&file, "password-prova").unwrap();
        assert_eq!(l.dati, r#"{"formato":1}"#);
        assert_eq!(l.documenti, 1);
        let dest = t.join("NuovoPC");
        assert_eq!(super::estrai_documenti(&file, "password-prova", &dest).unwrap(), 1);
        assert_eq!(std::fs::read(dest.join("2026-T4/Edison/2026-11-12 - fattura.pdf")).unwrap(), b"%PDF-1.4 prova");
        assert_eq!(super::estrai_documenti(&file, "password-prova", &dest).unwrap(), 0);
        let _ = std::fs::remove_dir_all(&t);
    }
}

// =====================================================================================
// Formato 2 (dalla 0.3.1): cifratura a chiave pubblica, così il backup programmato funziona anche
// con l'app bloccata senza tenere la password da nessuna parte.
//  - Coppia di chiavi X25519 creata una volta; la chiave privata è salvata protetta dalla password locale
//    (PBKDF2 + AES-GCM) e viene copiata, sempre protetta, in testa a ogni backup.
//  - Ogni backup: chiave effimera + ECDH con la pubblica -> HKDF-SHA256 -> AES-256-GCM sull'archivio.
//  - Archivio: gestionale.db (copia dell'archivio locale, già cifrato riga per riga con la password locale),
//    documenti/ (cartella bollette), preventivi/ (Word e PDF dei preventivi, con i modelli e i loghi in _Modelli, dalla 0.6.0) e info.json (riepilogo).
// Per aprirlo serve la password locale valida quando il backup è stato fatto.
// =====================================================================================
use base64::Engine as _;
use serde::Deserialize;

/// Modelli Word (con loghi, intestazioni e firma) usati per i preventivi: stanno anche dentro l'app, qui per avere tutto nel backup.
const MODELLI: [(&str, &[u8]); 3] = [
    ("Modello Open Informatica.docx", include_bytes!("../../src/assets/modelli/open.docx")),
    ("Modello Man Evotech M10a.docx", include_bytes!("../../src/assets/modelli/man.docx")),
    ("Modello documenti interni.docx", include_bytes!("../../src/assets/modelli/interno.docx")),
];

const MAGIA2: &[u8; 8] = b"OIBAK02\n";
fn b64e(b: &[u8]) -> String { base64::engine::general_purpose::STANDARD.encode(b) }
fn b64d(s: &str) -> Result<Vec<u8>, String> { base64::engine::general_purpose::STANDARD.decode(s).map_err(|e| e.to_string()) }

#[derive(Serialize, Deserialize, Clone)]
pub struct Chiavi {
    pub pubblica: String,
    /// sale(16) | iv(12) | chiave privata cifrata, in base64
    pub privata_protetta: String,
}

fn proteggi(privata: &[u8; 32], password: &str) -> Result<String, String> {
    let mut sale = [0u8; 16];
    let mut iv = [0u8; 12];
    getrandom::getrandom(&mut sale).map_err(|e| e.to_string())?;
    getrandom::getrandom(&mut iv).map_err(|e| e.to_string())?;
    let ct = chiave(password, &sale).encrypt(Nonce::from_slice(&iv), privata.as_slice()).map_err(|_| "cifratura".to_string())?;
    Ok(b64e(&[&sale[..], &iv[..], &ct[..]].concat()))
}

fn sblocca_privata(protetta: &str, password: &str) -> Result<[u8; 32], String> {
    let b = b64d(protetta)?;
    if b.len() < 28 { return Err("Chiave del backup non valida.".into()); }
    let p = chiave(password, &b[..16]).decrypt(Nonce::from_slice(&b[16..28]), &b[28..])
        .map_err(|_| "Password errata: non è la password locale valida quando è stato fatto questo backup.".to_string())?;
    p.try_into().map_err(|_| "Chiave del backup non valida.".to_string())
}

pub fn genera_chiavi(password: &str) -> Result<Chiavi, String> {
    let mut seme = [0u8; 32];
    getrandom::getrandom(&mut seme).map_err(|e| e.to_string())?;
    let segreta = x25519_dalek::StaticSecret::from(seme);
    let pubblica = x25519_dalek::PublicKey::from(&segreta);
    Ok(Chiavi { pubblica: b64e(pubblica.as_bytes()), privata_protetta: proteggi(&segreta.to_bytes(), password)? })
}

pub fn riproteggi(protetta: &str, vecchia: &str, nuova: &str) -> Result<String, String> {
    proteggi(&sblocca_privata(protetta, vecchia)?, nuova)
}

fn chiave_sessione(condiviso: &[u8; 32], effimera: &[u8], pubblica: &[u8]) -> Aes256Gcm {
    let hk = hkdf::Hkdf::<sha2::Sha256>::new(Some(&[effimera, pubblica].concat()), condiviso);
    let mut k = [0u8; 32];
    hk.expand(b"gestionale-backup-v2", &mut k).expect("lunghezza valida");
    Aes256Gcm::new_from_slice(&k).expect("32 byte")
}

#[derive(Serialize, Deserialize)]
struct Testata {
    pubblica: String,
    privata_protetta: String,
    effimera: String,
    iv: String,
}

/// Crea un backup formato 2. `db`: copia dell'archivio locale (VACUUM INTO). `info`: JSON di riepilogo.
pub fn crea_v2(destinazione: &Path, chiavi: &Chiavi, db: &Path, documenti: Option<&Path>, preventivi: Option<&Path>, info: &str) -> Result<EsitoBackup, String> {
    let mut zip_buf = Cursor::new(Vec::new());
    let (mut n, mut n_prev) = (0, 0);
    {
        let mut z = zip::ZipWriter::new(&mut zip_buf);
        let opz = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
        z.start_file("info.json", opz).map_err(|e| e.to_string())?;
        z.write_all(info.as_bytes()).map_err(|e| e.to_string())?;
        z.start_file("gestionale.db", opz).map_err(|e| e.to_string())?;
        z.write_all(&std::fs::read(db).map_err(|e| format!("Impossibile leggere l'archivio locale: {e}"))?).map_err(|e| e.to_string())?;
        for (nome, dati) in MODELLI {
            z.start_file(format!("preventivi/_Modelli/{nome}"), opz).map_err(|e| e.to_string())?;
            z.write_all(dati).map_err(|e| e.to_string())?;
        }
        for (prefisso, radice) in [("documenti", documenti), ("preventivi", preventivi)] {
            let Some(radice) = radice else { continue };
            for p in file_di(radice)? {
                // i modelli rimessi da un ripristino precedente e i file aperti in Word (~$nome.docx) non servono
                if prefisso == "preventivi" && (p.starts_with(radice.join("_Modelli")) || p.file_name().is_some_and(|f| f.to_string_lossy().starts_with("~$"))) { continue; }
                let rel = p.strip_prefix(radice).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
                z.start_file(format!("{prefisso}/{rel}"), opz).map_err(|e| e.to_string())?;
                z.write_all(&std::fs::read(&p).map_err(|e| format!("Impossibile leggere {}: {e}", p.display()))?).map_err(|e| e.to_string())?;
                if prefisso == "documenti" { n += 1 } else { n_prev += 1 }
            }
        }
        z.finish().map_err(|e| e.to_string())?;
    }
    let pubblica: [u8; 32] = b64d(&chiavi.pubblica)?.try_into().map_err(|_| "Chiave pubblica non valida.".to_string())?;
    let mut seme = [0u8; 32];
    let mut iv = [0u8; 12];
    getrandom::getrandom(&mut seme).map_err(|e| e.to_string())?;
    getrandom::getrandom(&mut iv).map_err(|e| e.to_string())?;
    let eff = x25519_dalek::StaticSecret::from(seme);
    let eff_pub = x25519_dalek::PublicKey::from(&eff);
    let condiviso = eff.diffie_hellman(&x25519_dalek::PublicKey::from(pubblica));
    let ct = chiave_sessione(condiviso.as_bytes(), eff_pub.as_bytes(), &pubblica)
        .encrypt(Nonce::from_slice(&iv), zip_buf.get_ref().as_slice()).map_err(|_| "Cifratura non riuscita.".to_string())?;
    let testata = serde_json::to_vec(&Testata { pubblica: chiavi.pubblica.clone(), privata_protetta: chiavi.privata_protetta.clone(),
        effimera: b64e(eff_pub.as_bytes()), iv: b64e(&iv) }).map_err(|e| e.to_string())?;
    let tmp = destinazione.with_extension("oibak.tmp");
    {
        let mut f = std::fs::File::create(&tmp).map_err(|e| format!("Impossibile creare il backup: {e}"))?;
        f.write_all(MAGIA2).and_then(|_| f.write_all(&(testata.len() as u32).to_le_bytes())).and_then(|_| f.write_all(&testata))
            .and_then(|_| f.write_all(&ct)).map_err(|e| format!("Impossibile scrivere il backup: {e}"))?;
        f.sync_all().ok();
    }
    std::fs::rename(&tmp, destinazione).map_err(|e| format!("Impossibile salvare il backup: {e}"))?;
    Ok(EsitoBackup { documenti: n, preventivi: n_prev, byte: std::fs::metadata(destinazione).map(|m| m.len()).unwrap_or(0) })
}

fn testata_v2(b: &[u8]) -> Result<(Testata, usize), String> {
    let l = u32::from_le_bytes(b.get(8..12).ok_or("Backup danneggiato.")?.try_into().unwrap()) as usize;
    let t: Testata = serde_json::from_slice(b.get(12..12 + l).ok_or("Backup danneggiato.")?).map_err(|_| "Backup danneggiato.".to_string())?;
    Ok((t, 12 + l))
}

/// Apre un backup di qualunque formato con la password locale.
fn apri_qualsiasi(percorso: &Path, password: &str) -> Result<(u8, zip::ZipArchive<Cursor<Vec<u8>>>), String> {
    let b = std::fs::read(percorso).map_err(|e| format!("Impossibile leggere il backup: {e}"))?;
    if b.starts_with(MAGIA) {
        return Ok((1, apri(percorso, password)?));
    }
    if !b.starts_with(MAGIA2) {
        return Err("Il file non è un backup del gestionale.".into());
    }
    let (t, inizio) = testata_v2(&b)?;
    let privata = x25519_dalek::StaticSecret::from(sblocca_privata(&t.privata_protetta, password)?);
    let eff: [u8; 32] = b64d(&t.effimera)?.try_into().map_err(|_| "Backup danneggiato.".to_string())?;
    let condiviso = privata.diffie_hellman(&x25519_dalek::PublicKey::from(eff));
    let pubblica = b64d(&t.pubblica)?;
    let chiaro = chiave_sessione(condiviso.as_bytes(), &eff, &pubblica)
        .decrypt(Nonce::from_slice(&b64d(&t.iv)?), &b[inizio..]).map_err(|_| "Il file di backup è danneggiato.".to_string())?;
    Ok((2, zip::ZipArchive::new(Cursor::new(chiaro)).map_err(|e| format!("Backup danneggiato: {e}"))?))
}

#[derive(Serialize)]
pub struct Aperto {
    pub formato: u8,
    /// formato 1: dati JSON; formato 2: info.json
    pub dati: String,
    pub documenti: usize,
    /// file dei preventivi, modelli esclusi
    pub preventivi: usize,
    /// formato 2: percorso della copia dell'archivio estratta per il ripristino
    pub db: Option<String>,
}

/// Apre il backup: formato 1 restituisce i dati; formato 2 estrae l'archivio in `db_dest` e restituisce il riepilogo.
pub fn apri_backup(percorso: &Path, password: &str, db_dest: &Path) -> Result<Aperto, String> {
    let (formato, mut z) = apri_qualsiasi(percorso, password)?;
    let nomi: Vec<String> = z.file_names().filter(|n| !n.ends_with('/')).map(|n| n.to_string()).collect();
    let documenti = nomi.iter().filter(|n| n.starts_with("documenti/")).count();
    let preventivi = nomi.iter().filter(|n| n.starts_with("preventivi/") && !n.starts_with("preventivi/_Modelli/")).count();
    let nome = if formato == 1 { "dati.json" } else { "info.json" };
    let mut dati = String::new();
    z.by_name(nome).map_err(|_| "Nel backup mancano i dati.".to_string())?.read_to_string(&mut dati).map_err(|e| e.to_string())?;
    let mut db = None;
    if formato == 2 {
        let mut buf = Vec::new();
        z.by_name("gestionale.db").map_err(|_| "Nel backup manca l'archivio.".to_string())?.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        if let Some(d) = db_dest.parent() { std::fs::create_dir_all(d).map_err(|e| e.to_string())?; }
        std::fs::write(db_dest, buf).map_err(|e| e.to_string())?;
        db = Some(db_dest.to_string_lossy().to_string());
    }
    Ok(Aperto { formato, dati, documenti, preventivi, db })
}

/// Controllo di un backup appena creato, senza password: struttura e testata leggibili, dimensione.
pub fn controlla_v2(percorso: &Path) -> Result<u64, String> {
    let b = std::fs::read(percorso).map_err(|e| format!("Impossibile rileggere il backup: {e}"))?;
    if !b.starts_with(MAGIA2) { return Err("Il file salvato non è un backup valido.".into()); }
    let (_, inizio) = testata_v2(&b)?;
    if b.len() < inizio + 32 { return Err("Il file salvato è incompleto.".into()); }
    Ok(b.len() as u64)
}

pub fn estrai_documenti_qualsiasi(percorso: &Path, password: &str, cartella: &Path, prefisso: &str) -> Result<usize, String> {
    let (_, mut z) = apri_qualsiasi(percorso, password)?;
    let mut n = 0;
    for i in 0..z.len() {
        let mut f = z.by_index(i).map_err(|e| e.to_string())?;
        let Some(rel) = f.enclosed_name() else { continue };
        let Ok(rel) = rel.strip_prefix(prefisso) else { continue };
        if f.is_dir() || rel.as_os_str().is_empty() { continue; }
        let dest = cartella.join(rel);
        if dest.exists() { continue; }
        if let Some(d) = dest.parent() { std::fs::create_dir_all(d).map_err(|e| format!("Impossibile creare {}: {e}", d.display()))?; }
        let mut buf = Vec::new();
        f.read_to_end(&mut buf).map_err(|e| e.to_string())?;
        std::fs::write(&dest, buf).map_err(|e| format!("Impossibile scrivere {}: {e}", dest.display()))?;
        if !rel.starts_with("_Modelli") { n += 1; }
    }
    Ok(n)
}

#[cfg(test)]
mod prove_v2 {
    #[test]
    fn giro_v2() {
        let t = std::env::temp_dir().join("prova_backup_v2");
        let _ = std::fs::remove_dir_all(&t);
        std::fs::create_dir_all(t.join("Bollette/2026-T4/TIM")).unwrap();
        std::fs::write(t.join("Bollette/2026-T4/TIM/f.pdf"), b"pdf").unwrap();
        let pv = t.join("Preventivi/Rossi/Man Evotech/107-2026 PC");
        std::fs::create_dir_all(&pv).unwrap();
        for (f, d) in [("Preventivo 107-2026.docx", b"word"), ("Preventivo 107-2026.pdf", b"pdf1"), ("~$eventivo 107-2026.docx", b"lock")] { std::fs::write(pv.join(f), d).unwrap(); }
        std::fs::write(t.join("locale.db"), b"SQLITE finto").unwrap();
        let k = super::genera_chiavi("Password1").unwrap();
        let f = t.join("b.oibak");
        let e = super::crea_v2(&f, &k, &t.join("locale.db"), Some(&t.join("Bollette")), Some(&t.join("Preventivi")), r#"{"formato":2}"#).unwrap();
        assert_eq!((e.documenti, e.preventivi), (1, 2));
        assert!(super::controlla_v2(&f).is_ok());
        assert!(super::apri_backup(&f, "sbagliata", &t.join("r.db")).is_err());
        let a = super::apri_backup(&f, "Password1", &t.join("r.db")).unwrap();
        assert_eq!((a.formato, a.documenti, a.preventivi, a.dati.as_str()), (2, 1, 2, r#"{"formato":2}"#));
        assert_eq!(std::fs::read(t.join("r.db")).unwrap(), b"SQLITE finto");
        // cambio password: i nuovi backup si aprono con la nuova
        let k2 = super::Chiavi { pubblica: k.pubblica.clone(), privata_protetta: super::riproteggi(&k.privata_protetta, "Password1", "Nuova12345").unwrap() };
        let f2 = t.join("b2.oibak");
        super::crea_v2(&f2, &k2, &t.join("locale.db"), None, None, "{}").unwrap();
        assert!(super::apri_backup(&f2, "Nuova12345", &t.join("r2.db")).is_ok());
        assert!(super::apri_backup(&f, "Password1", &t.join("r3.db")).is_ok());
        assert_eq!(super::estrai_documenti_qualsiasi(&f, "Password1", &t.join("dest"), "documenti").unwrap(), 1);
        assert_eq!(super::estrai_documenti_qualsiasi(&f, "Password1", &t.join("dp"), "preventivi").unwrap(), 2);
        assert_eq!(std::fs::read(t.join("dp/Rossi/Man Evotech/107-2026 PC/Preventivo 107-2026.pdf")).unwrap(), b"pdf1");
        assert!(t.join("dp/_Modelli/Modello Man Evotech M10a.docx").is_file());
        let _ = std::fs::remove_dir_all(&t);
    }
}
