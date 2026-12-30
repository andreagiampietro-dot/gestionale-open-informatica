//! Invio e recupero dei backup su un server FTP o SFTP.
//! SFTP: la prima connessione memorizza l'impronta del server (SHA256); dalle volte successive
//! un'impronta diversa blocca il collegamento. FTP semplice: utente e password viaggiano in chiaro.
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[derive(Deserialize, Clone)]
pub struct Conf {
    pub protocollo: String, // "sftp" | "ftp"
    pub host: String,
    pub porta: Option<u16>,
    pub utente: String,
    pub password: String,
    #[serde(default)]
    pub cartella: String,
    #[serde(default)]
    pub impronta: Option<String>,
}

#[derive(Serialize, Default)]
pub struct Esito {
    /// impronta del server SFTP vista in questa connessione (da salvare al primo collegamento)
    pub impronta: Option<String>,
    pub file: Vec<FileRemoto>,
}

#[derive(Serialize)]
pub struct FileRemoto {
    pub nome: String,
    pub dimensione: u64,
}

fn unisci(cartella: &str, nome: &str) -> String {
    let c = cartella.trim().trim_end_matches('/');
    if c.is_empty() { nome.to_string() } else { format!("{c}/{nome}") }
}

// ---------------- SFTP ----------------
struct Verifica {
    attesa: Option<String>,
    vista: Arc<Mutex<Option<String>>>,
}

impl russh::client::Handler for Verifica {
    type Error = russh::Error;
    async fn check_server_key(&mut self, chiave: &russh::keys::PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        use russh::keys::HashAlg;
        let imp = match chiave {
            russh::keys::PublicKeyOrCertificate::PublicKey { key, .. } => key.fingerprint(HashAlg::Sha256).to_string(),
            russh::keys::PublicKeyOrCertificate::Certificate(c) => c.public_key().fingerprint(HashAlg::Sha256).to_string(),
        };
        *self.vista.lock().unwrap() = Some(imp.clone());
        Ok(self.attesa.as_deref().map(|a| a == imp).unwrap_or(true))
    }
}

async fn sftp(c: &Conf) -> Result<(russh_sftp::client::SftpSession, Option<String>), String> {
    let vista = Arc::new(Mutex::new(None));
    let mut cf = russh::client::Config::default();
    cf.inactivity_timeout = Some(Duration::from_secs(60));
    let conf = Arc::new(cf);
    let h = Verifica { attesa: c.impronta.clone().filter(|s| !s.is_empty()), vista: vista.clone() };
    let conn = tokio::time::timeout(Duration::from_secs(20), russh::client::connect(conf, (c.host.trim(), c.porta.unwrap_or(22)), h)).await;
    let mut s = match conn {
        Err(_) => return Err("Il server SFTP non risponde.".into()),
        Ok(Err(e)) => {
            let v = vista.lock().unwrap().clone();
            if v.is_some() && c.impronta.as_deref().filter(|s| !s.is_empty()).is_some() && v != c.impronta {
                return Err(format!("ATTENZIONE: l'impronta del server è cambiata ({}). Potrebbe non essere il tuo server: collegamento bloccato. Se hai reinstallato il server, premi \"Dimentica impronta\" e riprova.", v.unwrap()));
            }
            return Err(format!("Connessione SFTP non riuscita: {e}"));
        }
        Ok(Ok(s)) => s,
    };
    let ok = s.authenticate_password(c.utente.trim(), &c.password).await.map_err(|e| format!("Accesso SFTP non riuscito: {e}"))?;
    if !ok.success() {
        return Err("Utente o password SFTP non corretti.".into());
    }
    let canale = s.channel_open_session().await.map_err(|e| e.to_string())?;
    canale.request_subsystem(true, "sftp").await.map_err(|e| e.to_string())?;
    let sessione = russh_sftp::client::SftpSession::new(canale.into_stream()).await.map_err(|e| format!("Il server non offre SFTP: {e}"))?;
    let imp = vista.lock().unwrap().clone();
    Ok((sessione, imp))
}

async fn sftp_carica(c: &Conf, locale: &str, nome: &str) -> Result<Esito, String> {
    use tokio::io::AsyncWriteExt;
    let (s, imp) = sftp(c).await?;
    let dati = tokio::fs::read(locale).await.map_err(|e| e.to_string())?;
    let tmp = unisci(&c.cartella, &format!("{nome}.parziale"));
    let mut f = s.create(&tmp).await.map_err(|e| format!("Impossibile scrivere sul server ({tmp}): {e}"))?;
    f.write_all(&dati).await.map_err(|e| format!("Invio interrotto: {e}"))?;
    f.shutdown().await.map_err(|e| e.to_string())?;
    let dest = unisci(&c.cartella, nome);
    let _ = s.remove_file(&dest).await;
    s.rename(&tmp, &dest).await.map_err(|e| format!("Impossibile rinominare sul server: {e}"))?;
    let m = s.metadata(&dest).await.map_err(|e| e.to_string())?;
    if m.size.unwrap_or(0) != dati.len() as u64 {
        return Err("Il file sul server non ha la dimensione attesa: riprova.".into());
    }
    Ok(Esito { impronta: imp, file: vec![FileRemoto { nome: nome.into(), dimensione: dati.len() as u64 }] })
}

async fn sftp_elenca(c: &Conf) -> Result<Esito, String> {
    let (s, imp) = sftp(c).await?;
    let dir = if c.cartella.trim().is_empty() { ".".to_string() } else { c.cartella.trim().to_string() };
    let mut file: Vec<FileRemoto> = s.read_dir(&dir).await.map_err(|e| format!("Impossibile leggere la cartella {dir}: {e}"))?
        .filter(|e| e.file_name().to_lowercase().ends_with(".oibak"))
        .map(|e| FileRemoto { nome: e.file_name(), dimensione: e.metadata().size.unwrap_or(0) })
        .collect();
    file.sort_by(|a, b| b.nome.cmp(&a.nome));
    Ok(Esito { impronta: imp, file })
}

async fn sftp_scarica(c: &Conf, nome: &str, locale: &str) -> Result<Esito, String> {
    let (s, imp) = sftp(c).await?;
    let dati = s.read(&unisci(&c.cartella, nome)).await.map_err(|e| format!("Impossibile scaricare {nome}: {e}"))?;
    tokio::fs::write(locale, dati).await.map_err(|e| e.to_string())?;
    Ok(Esito { impronta: imp, ..Default::default() })
}

// ---------------- FTP ----------------
fn ftp(c: &Conf) -> Result<suppaftp::FtpStream, String> {
    let ind = format!("{}:{}", c.host.trim(), c.porta.unwrap_or(21));
    let mut f = suppaftp::FtpStream::connect_timeout(
        std::net::ToSocketAddrs::to_socket_addrs(&ind).map_err(|e| format!("Server FTP non trovato: {e}"))?
            .next().ok_or("Server FTP non trovato")?,
        Duration::from_secs(20),
    ).map_err(|e| format!("Il server FTP non risponde: {e}"))?;
    f.login(c.utente.trim(), &c.password).map_err(|e| format!("Accesso FTP non riuscito: {e}"))?;
    f.transfer_type(suppaftp::types::FileType::Binary).map_err(|e| e.to_string())?;
    if !c.cartella.trim().is_empty() {
        f.cwd(c.cartella.trim()).map_err(|e| format!("Cartella {} non trovata sul server: {e}", c.cartella))?;
    }
    Ok(f)
}

fn ftp_carica(c: &Conf, locale: &str, nome: &str) -> Result<Esito, String> {
    let mut f = ftp(c)?;
    let mut r = std::fs::File::open(locale).map_err(|e| e.to_string())?;
    let tmp = format!("{nome}.parziale");
    let n = f.put_file(&tmp, &mut r).map_err(|e| format!("Invio interrotto: {e}"))?;
    let _ = f.rm(nome);
    f.rename(&tmp, &nome.to_string()).map_err(|e| format!("Impossibile rinominare sul server: {e}"))?;
    let _ = f.quit();
    Ok(Esito { impronta: None, file: vec![FileRemoto { nome: nome.into(), dimensione: n }] })
}

fn ftp_elenca(c: &Conf) -> Result<Esito, String> {
    let mut f = ftp(c)?;
    let nomi = f.nlst(None).map_err(|e| format!("Impossibile leggere la cartella: {e}"))?;
    let mut file = Vec::new();
    for n in nomi {
        let n = n.rsplit('/').next().unwrap_or(&n).to_string();
        if n.to_lowercase().ends_with(".oibak") {
            let dimensione = f.size(&n).unwrap_or(0) as u64;
            file.push(FileRemoto { nome: n, dimensione });
        }
    }
    let _ = f.quit();
    file.sort_by(|a, b| b.nome.cmp(&a.nome));
    Ok(Esito { impronta: None, file })
}

fn ftp_scarica(c: &Conf, nome: &str, locale: &str) -> Result<Esito, String> {
    let mut f = ftp(c)?;
    let dati = f.retr_as_buffer(nome).map_err(|e| format!("Impossibile scaricare {nome}: {e}"))?;
    std::fs::write(locale, dati.into_inner()).map_err(|e| e.to_string())?;
    let _ = f.quit();
    Ok(Esito::default())
}

async fn sftp_elimina(c: &Conf, nome: &str) -> Result<(), String> {
    let (s, _) = sftp(c).await?;
    s.remove_file(&unisci(&c.cartella, nome)).await.map_err(|e| format!("Impossibile eliminare {nome}: {e}"))
}
fn ftp_elimina(c: &Conf, nome: &str) -> Result<(), String> {
    let mut f = ftp(c)?;
    f.rm(nome).map_err(|e| format!("Impossibile eliminare {nome}: {e}"))?;
    let _ = f.quit();
    Ok(())
}

// ---------------- interfaccia comune ----------------
pub async fn elimina(c: Conf, nome: String) -> Result<(), String> {
    if c.protocollo == "ftp" {
        tokio::task::spawn_blocking(move || ftp_elimina(&c, &nome)).await.map_err(|e| e.to_string())?
    } else {
        sftp_elimina(&c, &nome).await
    }
}
pub async fn carica(c: Conf, locale: String, nome: String) -> Result<Esito, String> {
    if c.protocollo == "ftp" {
        tokio::task::spawn_blocking(move || ftp_carica(&c, &locale, &nome)).await.map_err(|e| e.to_string())?
    } else {
        sftp_carica(&c, &locale, &nome).await
    }
}
pub async fn elenca(c: Conf) -> Result<Esito, String> {
    if c.protocollo == "ftp" {
        tokio::task::spawn_blocking(move || ftp_elenca(&c)).await.map_err(|e| e.to_string())?
    } else {
        sftp_elenca(&c).await
    }
}
pub async fn scarica(c: Conf, nome: String, locale: String) -> Result<Esito, String> {
    if c.protocollo == "ftp" {
        tokio::task::spawn_blocking(move || ftp_scarica(&c, &nome, &locale)).await.map_err(|e| e.to_string())?
    } else {
        sftp_scarica(&c, &nome, &locale).await
    }
}

#[cfg(test)]
mod prove {
    // Richiede i server di prova locali (SFTP 127.0.0.1:2222, FTP 127.0.0.1:2121): si lancia con
    // GESTIONALE_PROVA_REMOTO=1 cargo test --lib remoto
    use super::*;
    async fn giro(mut c: Conf) {
        let t = std::env::temp_dir().join(format!("prova_remoto_{}", c.protocollo));
        std::fs::create_dir_all(&t).unwrap();
        let src = t.join("a.oibak");
        std::fs::write(&src, vec![7u8; 300_000]).unwrap();
        let e = carica(c.clone(), src.to_string_lossy().into(), "Backup prova.oibak".into()).await.unwrap();
        if c.protocollo == "sftp" {
            assert!(e.impronta.as_deref().unwrap().starts_with("SHA256:"));
            c.impronta = e.impronta.clone();
        }
        let l = elenca(c.clone()).await.unwrap();
        assert!(l.file.iter().any(|f| f.nome == "Backup prova.oibak" && f.dimensione == 300_000), "{:?}", l.file.iter().map(|f| &f.nome).collect::<Vec<_>>());
        let dest = t.join("b.oibak");
        scarica(c.clone(), "Backup prova.oibak".into(), dest.to_string_lossy().into()).await.unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), vec![7u8; 300_000]);
        if c.protocollo == "sftp" {
            c.impronta = Some("SHA256:diversa".into());
            let err = elenca(c.clone()).await.err().unwrap();
            assert!(err.contains("impronta"), "{err}");
        }
        let mut sbagliata = c.clone();
        sbagliata.password = "no".into();
        sbagliata.impronta = None;
        assert!(elenca(sbagliata).await.is_err());
    }
    #[tokio::test]
    async fn sftp_e_ftp() {
        if std::env::var("GESTIONALE_PROVA_REMOTO").is_err() { return; }
        giro(Conf { protocollo: "sftp".into(), host: "127.0.0.1".into(), porta: Some(2222), utente: "prova".into(),
            password: "ProvaSftp123".into(), cartella: "backup".into(), impronta: None }).await;
        giro(Conf { protocollo: "ftp".into(), host: "127.0.0.1".into(), porta: Some(2121), utente: "prova".into(),
            password: "ProvaFtp123".into(), cartella: "backup".into(), impronta: None }).await;
    }
}
