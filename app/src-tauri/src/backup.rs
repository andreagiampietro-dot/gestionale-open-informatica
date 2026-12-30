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
    Ok(EsitoBackup { documenti: n, byte: std::fs::metadata(destinazione).map(|m| m.len()).unwrap_or(0) })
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
