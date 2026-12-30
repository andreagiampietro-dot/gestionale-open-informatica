//! Dove vanno i backup: una cartella (anche NAS con utente e password o Google Drive) oppure un server FTP/SFTP.
//! La configurazione, password comprese, è nel Gestore credenziali di Windows (protetta dall'account Windows),
//! così il backup programmato la legge anche con il gestionale bloccato.
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

const SERVIZIO: &str = "Gestionale Open Informatica";
const VOCE: &str = "destinazione-backup";

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Destinazione {
    pub tipo: String, // "cartella" | "sftp" | "ftp"
    #[serde(default)]
    pub percorso: String,
    #[serde(default)]
    pub host: String,
    #[serde(default)]
    pub porta: Option<u16>,
    #[serde(default)]
    pub utente: String,
    #[serde(default)]
    pub password: String,
    #[serde(default)]
    pub cartella: String,
    #[serde(default)]
    pub impronta: Option<String>,
}

pub fn leggi() -> Result<Option<Destinazione>, String> {
    let e = keyring::Entry::new(SERVIZIO, VOCE).map_err(|e| e.to_string())?;
    match e.get_password() {
        Ok(s) => Ok(serde_json::from_str(&s).ok()),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(format!("Gestore credenziali di Windows: {e}")),
    }
}
pub fn salva(d: Option<&Destinazione>) -> Result<(), String> {
    let e = keyring::Entry::new(SERVIZIO, VOCE).map_err(|e| e.to_string())?;
    match d {
        Some(d) => e.set_password(&serde_json::to_string(d).map_err(|e| e.to_string())?).map_err(|e| format!("Gestore credenziali di Windows: {e}")),
        None => match e.delete_credential() { Ok(_) | Err(keyring::Error::NoEntry) => Ok(()), Err(e) => Err(e.to_string()) },
    }
}

fn remoto(d: &Destinazione) -> crate::remoto::Conf {
    crate::remoto::Conf { protocollo: d.tipo.clone(), host: d.host.clone(), porta: d.porta, utente: d.utente.clone(),
        password: d.password.clone(), cartella: d.cartella.clone(), impronta: d.impronta.clone() }
}

/// NAS con credenziali: collega la cartella di rete (\\server\condivisione) con utente e password, senza lettera di unità.
#[cfg(windows)]
fn collega_rete(d: &Destinazione) -> Result<(), String> {
    use windows_sys::Win32::NetworkManagement::WNet::{WNetAddConnection2W, NETRESOURCEW, RESOURCETYPE_DISK};
    if d.utente.trim().is_empty() || !d.percorso.starts_with("\\\\") {
        return Ok(());
    }
    // la risorsa da collegare è \\server\condivisione (le prime due parti del percorso)
    let parti: Vec<&str> = d.percorso.trim_start_matches('\\').split('\\').filter(|x| !x.is_empty()).collect();
    if parti.len() < 2 {
        return Err("Percorso di rete non valido: usa la forma \\\\server\\cartella".into());
    }
    let risorsa = format!("\\\\{}\\{}", parti[0], parti[1]);
    let w = |s: &str| s.encode_utf16().chain(std::iter::once(0)).collect::<Vec<u16>>();
    let (mut r, u, p) = (w(&risorsa), w(d.utente.trim()), w(&d.password));
    let nr = NETRESOURCEW {
        dwScope: 0, dwType: RESOURCETYPE_DISK, dwDisplayType: 0, dwUsage: 0,
        lpLocalName: std::ptr::null_mut(), lpRemoteName: r.as_mut_ptr(), lpComment: std::ptr::null_mut(), lpProvider: std::ptr::null_mut(),
    };
    let esito = unsafe { WNetAddConnection2W(&nr, p.as_ptr(), u.as_ptr(), 0) };
    match esito {
        0 | 1219 => Ok(()), // 1219: già collegata con altre credenziali, si prova comunque ad accedere
        86 | 1326 => Err("Utente o password del NAS non corretti.".into()),
        53 | 67 => Err(format!("NAS non raggiungibile: {risorsa}")),
        c => Err(format!("Collegamento al NAS non riuscito (errore Windows {c}).")),
    }
}
#[cfg(not(windows))]
fn collega_rete(_d: &Destinazione) -> Result<(), String> { Ok(()) }

fn cartella(d: &Destinazione) -> Result<PathBuf, String> {
    if d.percorso.trim().is_empty() { return Err("Cartella di destinazione non impostata.".into()); }
    collega_rete(d)?;
    let p = PathBuf::from(d.percorso.trim());
    std::fs::create_dir_all(&p).map_err(|e| format!("Cartella {} non raggiungibile: {e}", p.display()))?;
    Ok(p)
}

#[derive(Serialize)]
pub struct Esito {
    pub impronta: Option<String>,
    pub file: Vec<crate::remoto::FileRemoto>,
}

pub async fn elenca(d: &Destinazione) -> Result<Esito, String> {
    if d.tipo == "cartella" {
        let p = cartella(d)?;
        let mut file: Vec<crate::remoto::FileRemoto> = std::fs::read_dir(&p).map_err(|e| e.to_string())?
            .filter_map(|x| x.ok())
            .filter(|x| x.file_name().to_string_lossy().to_lowercase().ends_with(".oibak"))
            .map(|x| crate::remoto::FileRemoto { nome: x.file_name().to_string_lossy().to_string(), dimensione: x.metadata().map(|m| m.len()).unwrap_or(0) })
            .collect();
        file.sort_by(|a, b| b.nome.cmp(&a.nome));
        return Ok(Esito { impronta: None, file });
    }
    let r = crate::remoto::elenca(remoto(d)).await?;
    Ok(Esito { impronta: r.impronta, file: r.file })
}

/// Copia il file locale nella destinazione con il nome dato e controlla che sia arrivato intero.
pub async fn carica(d: &Destinazione, locale: &Path, nome: &str) -> Result<Option<String>, String> {
    let atteso = std::fs::metadata(locale).map_err(|e| e.to_string())?.len();
    if d.tipo == "cartella" {
        let p = cartella(d)?;
        let tmp = p.join(format!("{nome}.parziale"));
        std::fs::copy(locale, &tmp).map_err(|e| format!("Copia nella cartella non riuscita: {e}"))?;
        let dest = p.join(nome);
        std::fs::rename(&tmp, &dest).map_err(|e| format!("Impossibile salvare {nome}: {e}"))?;
        if std::fs::metadata(&dest).map(|m| m.len()).unwrap_or(0) != atteso {
            return Err("Il file copiato non ha la dimensione attesa.".into());
        }
        return Ok(None);
    }
    let r = crate::remoto::carica(remoto(d), locale.to_string_lossy().to_string(), nome.to_string()).await?;
    if r.file.first().map(|f| f.dimensione) != Some(atteso) {
        return Err("Il file inviato non ha la dimensione attesa.".into());
    }
    Ok(r.impronta)
}

pub async fn scarica(d: &Destinazione, nome: &str, locale: &Path) -> Result<(), String> {
    if d.tipo == "cartella" {
        std::fs::copy(cartella(d)?.join(nome), locale).map_err(|e| format!("Impossibile leggere {nome}: {e}"))?;
        return Ok(());
    }
    crate::remoto::scarica(remoto(d), nome.to_string(), locale.to_string_lossy().to_string()).await.map(|_| ())
}

/// Tiene solo le ultime `copie` copie (nomi "Backup gestionale AAAA-MM-GG …", in ordine di data).
/// Non tocca mai `appena_fatto` né altri file.
pub async fn sfoltisci(d: &Destinazione, copie: usize, appena_fatto: &str) -> Result<usize, String> {
    let copie = copie.max(1);
    let mut nostri: Vec<String> = elenca(d).await?.file.into_iter().map(|f| f.nome)
        .filter(|n| n.starts_with("Backup gestionale ") && n.ends_with(".oibak")).collect();
    nostri.sort_by(|a, b| b.cmp(a));
    let mut tolti = 0;
    for n in nostri.into_iter().skip(copie) {
        if n == appena_fatto { continue; }
        if d.tipo == "cartella" {
            std::fs::remove_file(cartella(d)?.join(&n)).map_err(|e| format!("Impossibile eliminare {n}: {e}"))?;
        } else {
            crate::remoto::elimina(remoto(d), n).await?;
        }
        tolti += 1;
    }
    Ok(tolti)
}

#[cfg(test)]
mod prove {
    use super::*;
    async fn giro(d: Destinazione) {
        let t = std::env::temp_dir().join(format!("prova_dest_{}", d.tipo));
        std::fs::create_dir_all(&t).unwrap();
        let f = t.join("x.oibak");
        std::fs::write(&f, vec![1u8; 5000]).unwrap();
        for i in 1..=4 {
            carica(&d, &f, &format!("Backup gestionale 2026-12-3{i} 10.00.oibak")).await.unwrap();
        }
        carica(&d, &f, "altro file.oibak").await.unwrap();
        let tolti = sfoltisci(&d, 2, "Backup gestionale 2026-12-34 10.00.oibak").await.unwrap();
        assert_eq!(tolti, 2);
        let nomi: Vec<String> = elenca(&d).await.unwrap().file.into_iter().map(|f| f.nome).collect();
        assert!(nomi.contains(&"Backup gestionale 2026-12-34 10.00.oibak".to_string()));
        assert!(nomi.contains(&"Backup gestionale 2026-12-33 10.00.oibak".to_string()));
        assert!(nomi.contains(&"altro file.oibak".to_string()), "gli altri file non si toccano");
        assert_eq!(nomi.len(), 3);
        scarica(&d, "Backup gestionale 2026-12-33 10.00.oibak", &t.join("y")).await.unwrap();
        assert_eq!(std::fs::read(t.join("y")).unwrap().len(), 5000);
    }
    #[tokio::test]
    async fn cartella_e_server() {
        let c = std::env::temp_dir().join("prova_dest_nas");
        let _ = std::fs::remove_dir_all(&c);
        giro(Destinazione { tipo: "cartella".into(), percorso: c.to_string_lossy().into(), ..Default::default() }).await;
        if std::env::var("GESTIONALE_PROVA_REMOTO").is_err() { return; }
        giro(Destinazione { tipo: "sftp".into(), host: "127.0.0.1".into(), porta: Some(2222), utente: "prova".into(),
            password: "ProvaSftp123".into(), cartella: "backup2".into(), ..Default::default() }).await;
        giro(Destinazione { tipo: "ftp".into(), host: "127.0.0.1".into(), porta: Some(2121), utente: "prova".into(),
            password: "ProvaFtp123".into(), cartella: "backup2".into(), ..Default::default() }).await;
    }
}
