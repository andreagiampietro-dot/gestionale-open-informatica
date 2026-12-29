//! Fatture elettroniche per la commercialista: legge gli XML originali scaricati da Danea in una cartella
//! (anche firmati .p7m o dentro uno .zip) e prepara lo ZIP da inviare. Gli XML non vengono mai modificati.
use base64::Engine;
use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};

#[derive(Serialize)]
pub struct FileXml {
    /// percorso sul disco; per i file dentro uno zip: "archivio.zip|nome interno"
    pub percorso: String,
    pub nome: String,
    pub numero: Option<String>,
    pub data: Option<String>,
    pub tipo: Option<String>,
    pub cedente: Option<String>,
    pub cessionario: Option<String>,
}

#[derive(Deserialize)]
pub struct VoceZip {
    pub percorso: String,
    pub nome: String,
}

fn e_fattura(nome: &str) -> bool {
    let n = nome.to_lowercase();
    (n.ends_with(".xml") || n.ends_with(".p7m")) && !n.contains("_mt_") && !n.contains("_rc_") && !n.contains("_ns_")
}

/// Il testo XML della fattura: per un .p7m lo cerca dentro la busta firmata (anche se in base64).
fn testo_xml(dati: &[u8]) -> String {
    let mut byte = dati.to_vec();
    if !byte.windows(5).any(|w| w == b"<?xml" || w == b"Fattu") {
        let pulito: Vec<u8> = dati.iter().copied().filter(|c| !c.is_ascii_whitespace()).collect();
        if let Ok(d) = base64::engine::general_purpose::STANDARD.decode(&pulito) {
            byte = d;
        }
    }
    String::from_utf8_lossy(&byte).into_owned()
}

fn tag<'a>(testo: &'a str, nome: &str) -> Option<&'a str> {
    // accetta anche i prefissi di namespace: <p:Numero>
    let mut da = 0;
    while let Some(i) = testo[da..].find(nome) {
        let i = da + i;
        let prima = testo[..i].rfind('<').map(|p| &testo[p..i]);
        if let Some(p) = prima {
            if !p.contains('>') && !p.starts_with("</") && testo[i + nome.len()..].starts_with('>') {
                let inizio = i + nome.len() + 1;
                if let Some(fine) = testo[inizio..].find('<') {
                    return Some(testo[inizio..inizio + fine].trim());
                }
            }
        }
        da = i + nome.len();
    }
    None
}

fn sezione<'a>(testo: &'a str, nome: &str) -> &'a str {
    match (testo.find(nome), testo.rfind(nome)) {
        (Some(a), Some(b)) if b > a => &testo[a..b],
        _ => "",
    }
}

fn analizza(percorso: String, nome: String, dati: &[u8]) -> FileXml {
    let t = testo_xml(dati);
    let gen = sezione(&t, "DatiGeneraliDocumento");
    let id = |s: &str| {
        let s = sezione(&t, s);
        tag(s, "IdCodice").or_else(|| tag(s, "CodiceFiscale")).map(str::to_string)
    };
    FileXml {
        percorso,
        nome,
        numero: tag(gen, "Numero").map(str::to_string),
        data: tag(gen, "Data").map(str::to_string),
        tipo: tag(gen, "TipoDocumento").map(str::to_string),
        cedente: id("CedentePrestatore"),
        cessionario: id("CessionarioCommittente"),
    }
}

fn cammina(dir: &Path, out: &mut Vec<PathBuf>) -> std::io::Result<()> {
    for voce in std::fs::read_dir(dir)? {
        let p = voce?.path();
        if p.is_dir() {
            cammina(&p, out)?;
        } else {
            out.push(p);
        }
    }
    Ok(())
}

/// Elenca e legge tutte le fatture elettroniche di una cartella (sottocartelle e .zip compresi).
pub fn leggi_cartella(cartella: &Path) -> Result<Vec<FileXml>, String> {
    let mut file = Vec::new();
    cammina(cartella, &mut file).map_err(|e| format!("Impossibile leggere la cartella: {e}"))?;
    let mut out = Vec::new();
    for p in file {
        let nome = p.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        if nome.to_lowercase().ends_with(".zip") {
            let f = std::fs::File::open(&p).map_err(|e| e.to_string())?;
            let Ok(mut z) = zip::ZipArchive::new(f) else { continue };
            for i in 0..z.len() {
                let Ok(mut voce) = z.by_index(i) else { continue };
                let interno = voce.name().to_string();
                let breve = interno.rsplit('/').next().unwrap_or(&interno).to_string();
                if voce.is_dir() || !e_fattura(&breve) {
                    continue;
                }
                let mut dati = Vec::new();
                if voce.read_to_end(&mut dati).is_ok() {
                    out.push(analizza(format!("{}|{}", p.display(), interno), breve, &dati));
                }
            }
        } else if e_fattura(&nome) {
            let dati = std::fs::read(&p).map_err(|e| format!("Impossibile leggere {nome}: {e}"))?;
            out.push(analizza(p.display().to_string(), nome, &dati));
        }
    }
    Ok(out)
}

fn leggi_voce(percorso: &str) -> Result<Vec<u8>, String> {
    if let Some((archivio, interno)) = percorso.split_once('|') {
        let f = std::fs::File::open(archivio).map_err(|e| e.to_string())?;
        let mut z = zip::ZipArchive::new(f).map_err(|e| e.to_string())?;
        let mut v = z.by_name(interno).map_err(|e| e.to_string())?;
        let mut dati = Vec::new();
        v.read_to_end(&mut dati).map_err(|e| e.to_string())?;
        Ok(dati)
    } else {
        std::fs::read(percorso).map_err(|e| format!("Impossibile leggere {percorso}: {e}"))
    }
}

/// Crea lo ZIP per la commercialista: i file originali (copiati byte per byte) più eventuali allegati
/// generati dall'app (riepilogo Excel).
pub fn crea_zip(destinazione: &Path, voci: &[VoceZip], extra: &[(String, Vec<u8>)]) -> Result<usize, String> {
    let f = std::fs::File::create(destinazione).map_err(|e| format!("Impossibile creare lo ZIP: {e}"))?;
    let mut z = zip::ZipWriter::new(f);
    let opz = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for v in voci {
        let dati = leggi_voce(&v.percorso)?;
        z.start_file(v.nome.as_str(), opz).map_err(|e| e.to_string())?;
        z.write_all(&dati).map_err(|e| e.to_string())?;
    }
    for (nome, dati) in extra {
        z.start_file(nome.as_str(), opz).map_err(|e| e.to_string())?;
        z.write_all(dati).map_err(|e| e.to_string())?;
    }
    z.finish().map_err(|e| e.to_string())?;
    Ok(voci.len())
}
