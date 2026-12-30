mod backup;
mod remoto;
mod easyfatt;
mod posta;

use tauri::Manager;

/// Legge un backup di Danea Easyfatt (.bef) o un archivio (.eft) e restituisce anagrafiche, documenti e righe.
/// Il motore Firebird incorporato è installato insieme all'app (vedi tauri.windows.conf.json).
#[tauri::command]
async fn leggi_easyfatt(app: tauri::AppHandle, percorso: String) -> Result<serde_json::Value, String> {
    let lib = libreria_firebird(&app)?;
    let tmp = app
        .path()
        .app_cache_dir()
        .map_err(|e| e.to_string())?
        .join("easyfatt");
    tauri::async_runtime::spawn_blocking(move || {
        let esito = easyfatt::leggi(percorso.as_ref(), &lib, &tmp);
        // la copia estratta del backup non serve più
        let _ = std::fs::remove_dir_all(&tmp);
        esito
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Salva un file scelto dall'utente con la finestra "Salva con nome" (esportazioni in Excel).
#[tauri::command]
fn salva_file(percorso: String, dati: Vec<u8>) -> Result<(), String> {
    std::fs::write(&percorso, dati).map_err(|e| format!("Impossibile salvare il file: {e}"))
}

/// Collega la casella Gmail in sola lettura (consenso nel browser). Restituisce il refresh token e l'indirizzo.
#[tauri::command]
async fn gmail_collega(app: tauri::AppHandle, credenziali: posta::Credenziali) -> Result<posta::Collegamento, String> {
    use tauri_plugin_opener::OpenerExt;
    tauri::async_runtime::spawn_blocking(move || {
        posta::collega(&credenziali, |url| app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Ricerca Gmail: elenco dei messaggi con i loro allegati.
#[tauri::command]
async fn gmail_cerca(credenziali: posta::Credenziali, query: String, massimo: Option<usize>) -> Result<Vec<posta::Messaggio>, String> {
    tauri::async_runtime::spawn_blocking(move || posta::cerca(&credenziali, &query, massimo.unwrap_or(200)))
        .await
        .map_err(|e| e.to_string())?
}

/// Scarica gli allegati scelti nelle cartelle indicate.
#[tauri::command]
async fn gmail_salva(credenziali: posta::Credenziali, voci: Vec<posta::DaSalvare>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || posta::salva(&credenziali, &voci))
        .await
        .map_err(|e| e.to_string())?
}

/// Scarica un PDF allegato in una cartella temporanea e lo apre con il programma predefinito.
#[tauri::command]
async fn gmail_apri_pdf(
    app: tauri::AppHandle,
    credenziali: posta::Credenziali,
    message_id: String,
    attachment_id: String,
    nome: String,
) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("bollette");
    let pulito: String = nome.chars().map(|c| if "\\/:*?\"<>|".contains(c) { ' ' } else { c }).collect();
    let percorso = dir.join(if pulito.to_lowercase().ends_with(".pdf") { pulito } else { pulito + ".pdf" });
    let p = percorso.to_string_lossy().to_string();
    tauri::async_runtime::spawn_blocking(move || {
        posta::salva(&credenziali, &[posta::DaSalvare { message_id, attachment_id, percorso: p }])
    })
    .await
    .map_err(|e| e.to_string())??;
    app.opener().open_path(percorso.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Copia i file scelti dall'utente in una cartella (creata se manca). Non sovrascrive: aggiunge (2), (3)…
#[tauri::command]
fn copia_file(sorgenti: Vec<String>, cartella: String) -> Result<Vec<String>, String> {
    let dir = std::path::Path::new(&cartella);
    std::fs::create_dir_all(dir).map_err(|e| format!("Impossibile creare la cartella: {e}"))?;
    let mut out = Vec::new();
    for s in sorgenti {
        let src = std::path::Path::new(&s);
        let nome = src.file_name().ok_or("Nome file non valido")?.to_string_lossy().to_string();
        let (base, est) = match nome.rsplit_once('.') {
            Some((b, e)) => (b.to_string(), format!(".{e}")),
            None => (nome.clone(), String::new()),
        };
        let mut dest = dir.join(&nome);
        let mut k = 2;
        while dest.exists() {
            dest = dir.join(format!("{base} ({k}){est}"));
            k += 1;
        }
        std::fs::copy(src, &dest).map_err(|e| format!("Impossibile copiare {nome}: {e}"))?;
        out.push(dest.to_string_lossy().to_string());
    }
    Ok(out)
}

#[derive(serde::Serialize)]
struct FileInCartella {
    voce: String,
    nome: String,
    percorso: String,
    dimensione: u64,
}

/// Elenca i file della cartella del trimestre, divisi per sottocartella (fornitore o voce).
#[tauri::command]
fn elenca_cartella(cartella: String) -> Result<Vec<FileInCartella>, String> {
    let dir = std::path::Path::new(&cartella);
    let mut out = Vec::new();
    if !dir.exists() {
        return Ok(out);
    }
    for voce in std::fs::read_dir(dir).map_err(|e| e.to_string())? {
        let p = voce.map_err(|e| e.to_string())?.path();
        let nome_voce = p.file_name().unwrap_or_default().to_string_lossy().to_string();
        let file: Vec<std::path::PathBuf> = if p.is_dir() {
            std::fs::read_dir(&p).map_err(|e| e.to_string())?.filter_map(|x| x.ok().map(|x| x.path())).filter(|x| x.is_file()).collect()
        } else {
            vec![p.clone()]
        };
        for f in file {
            out.push(FileInCartella {
                voce: if p.is_dir() { nome_voce.clone() } else { String::new() },
                nome: f.file_name().unwrap_or_default().to_string_lossy().to_string(),
                dimensione: f.metadata().map(|m| m.len()).unwrap_or(0),
                percorso: f.to_string_lossy().to_string(),
            });
        }
    }
    out.sort_by(|a, b| (a.voce.to_lowercase(), a.nome.to_lowercase()).cmp(&(b.voce.to_lowercase(), b.nome.to_lowercase())));
    Ok(out)
}

/// Apre un file o una cartella con il programma predefinito di Windows (solo dentro la cartella delle bollette).
#[tauri::command]
fn apri_percorso(app: tauri::AppHandle, percorso: String, radice: String) -> Result<(), String> {
    use tauri_plugin_opener::OpenerExt;
    let p = std::fs::canonicalize(&percorso).map_err(|e| e.to_string())?;
    let r = std::fs::canonicalize(&radice).map_err(|e| e.to_string())?;
    if !p.starts_with(&r) {
        return Err("Percorso non consentito.".into());
    }
    app.opener().open_path(p.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
}

/// Crea lo ZIP della cartella del trimestre (sottocartelle comprese) per la commercialista.
#[tauri::command]
async fn zip_cartella(cartella: String, destinazione: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        use std::io::Write;
        let radice = std::path::PathBuf::from(&cartella);
        let mut file = Vec::new();
        let mut da_fare = vec![radice.clone()];
        while let Some(d) = da_fare.pop() {
            for v in std::fs::read_dir(&d).map_err(|e| format!("Impossibile leggere la cartella: {e}"))? {
                let p = v.map_err(|e| e.to_string())?.path();
                if p.is_dir() { da_fare.push(p) } else { file.push(p) }
            }
        }
        file.sort();
        let f = std::fs::File::create(&destinazione).map_err(|e| format!("Impossibile creare lo ZIP: {e}"))?;
        let mut z = zip::ZipWriter::new(f);
        let opz = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
        for p in &file {
            let rel = p.strip_prefix(&radice).map_err(|e| e.to_string())?.to_string_lossy().replace('\\', "/");
            z.start_file(rel, opz).map_err(|e| e.to_string())?;
            z.write_all(&std::fs::read(p).map_err(|e| e.to_string())?).map_err(|e| e.to_string())?;
        }
        z.finish().map_err(|e| e.to_string())?;
        Ok(file.len())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Crea il backup completo cifrato (dati + cartella documenti).
#[tauri::command]
async fn crea_backup(destinazione: String, password: String, dati: String, documenti: Option<String>) -> Result<backup::EsitoBackup, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let doc = documenti.filter(|d| !d.is_empty()).map(std::path::PathBuf::from);
        backup::crea(destinazione.as_ref(), &password, &dati, doc.as_deref())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Apre un backup con la password e restituisce i dati (i documenti si estraggono a parte).
#[tauri::command]
async fn leggi_backup(percorso: String, password: String) -> Result<backup::Letto, String> {
    tauri::async_runtime::spawn_blocking(move || backup::leggi(percorso.as_ref(), &password))
        .await
        .map_err(|e| e.to_string())?
}

/// Estrae i documenti del backup nella cartella scelta (senza sovrascrivere file esistenti).
#[tauri::command]
async fn estrai_documenti_backup(percorso: String, password: String, cartella: String) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || backup::estrai_documenti(percorso.as_ref(), &password, cartella.as_ref()))
        .await
        .map_err(|e| e.to_string())?
}

fn cartella_temporanea(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let d = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("backup");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// Crea il backup in una cartella temporanea e lo invia al server FTP/SFTP; poi cancella la copia locale.
#[tauri::command]
async fn backup_remoto(app: tauri::AppHandle, conf: remoto::Conf, nome: String, password: String, dati: String, documenti: Option<String>)
    -> Result<serde_json::Value, String> {
    let tmp = cartella_temporanea(&app)?.join(&nome);
    let t = tmp.clone();
    let esito = tauri::async_runtime::spawn_blocking(move || {
        let doc = documenti.filter(|d| !d.is_empty()).map(std::path::PathBuf::from);
        backup::crea(&t, &password, &dati, doc.as_deref())
    }).await.map_err(|e| e.to_string())??;
    let invio = remoto::carica(conf, tmp.to_string_lossy().to_string(), nome).await;
    let _ = std::fs::remove_file(&tmp);
    let invio = invio?;
    Ok(serde_json::json!({ "documenti": esito.documenti, "byte": esito.byte, "impronta": invio.impronta }))
}

/// Elenca i backup (.oibak) presenti sul server.
#[tauri::command]
async fn elenca_remoto(conf: remoto::Conf) -> Result<remoto::Esito, String> {
    remoto::elenca(conf).await
}

/// Scarica un backup dal server in una cartella temporanea e restituisce il percorso locale.
#[tauri::command]
async fn scarica_remoto(app: tauri::AppHandle, conf: remoto::Conf, nome: String) -> Result<String, String> {
    let pulito: String = nome.chars().filter(|c| !"\\/:*?\"<>|".contains(*c)).collect();
    let p = cartella_temporanea(&app)?.join(pulito).to_string_lossy().to_string();
    remoto::scarica(conf, nome, p.clone()).await?;
    Ok(p)
}

fn libreria_firebird(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    if let Ok(p) = std::env::var("GESTIONALE_FBEMBED") {
        return Ok(p.into());
    }
    let dir = app.path().resource_dir().map_err(|e| e.to_string())?;
    let p = dir.join(if cfg!(windows) { "fbembed.dll" } else { "libfbembed.so" });
    if p.exists() {
        Ok(p)
    } else {
        Err("Il motore per leggere i backup Easyfatt non è installato con questa versione dell'app.".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![leggi_easyfatt, salva_file, gmail_collega, gmail_cerca, gmail_salva, gmail_apri_pdf, copia_file, elenca_cartella, apri_percorso, zip_cartella, crea_backup, leggi_backup, estrai_documenti_backup, backup_remoto, elenca_remoto, scarica_remoto])
        .run(tauri::generate_context!())
        .expect("errore all'avvio del gestionale");
}
