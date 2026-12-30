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
        .invoke_handler(tauri::generate_handler![leggi_easyfatt, salva_file, gmail_collega, gmail_cerca, gmail_salva, gmail_apri_pdf])
        .run(tauri::generate_context!())
        .expect("errore all'avvio del gestionale");
}
