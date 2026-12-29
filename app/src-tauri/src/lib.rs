mod easyfatt;
mod pacchetto;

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

/// Legge le fatture elettroniche (XML/P7M, anche in .zip) di una cartella scelta dall'utente.
#[tauri::command]
async fn leggi_cartella_xml(cartella: String) -> Result<Vec<pacchetto::FileXml>, String> {
    tauri::async_runtime::spawn_blocking(move || pacchetto::leggi_cartella(cartella.as_ref()))
        .await
        .map_err(|e| e.to_string())?
}

/// Crea lo ZIP per la commercialista con gli XML originali e il riepilogo.
#[tauri::command]
async fn crea_zip_fatture(
    destinazione: String,
    voci: Vec<pacchetto::VoceZip>,
    riepilogo_nome: String,
    riepilogo: Vec<u8>,
) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || {
        pacchetto::crea_zip(destinazione.as_ref(), &voci, &[(riepilogo_nome, riepilogo)])
    })
    .await
    .map_err(|e| e.to_string())?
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
        .invoke_handler(tauri::generate_handler![leggi_easyfatt, salva_file, leggi_cartella_xml, crea_zip_fatture])
        .run(tauri::generate_context!())
        .expect("errore all'avvio del gestionale");
}
