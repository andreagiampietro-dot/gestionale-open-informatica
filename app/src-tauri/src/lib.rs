mod connettore;
mod backup;
mod documenti;
mod destinazione;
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

#[derive(serde::Serialize)]
struct FileSalvato {
    trimestre: String,
    voce: String,
    nome: String,
    percorso: String,
}

/// Tutti i file salvati nelle cartelle <anno>-T<q> della cartella generale (per trovare i doppioni tra trimestri).
#[tauri::command]
fn elenca_trimestri(radice: String) -> Result<Vec<FileSalvato>, String> {
    let r = std::path::Path::new(&radice);
    let mut out = Vec::new();
    if !r.is_dir() { return Ok(out); }
    for t in std::fs::read_dir(r).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).map(|x| x.path()).filter(|p| p.is_dir()) {
        let nome_t = t.file_name().unwrap_or_default().to_string_lossy().to_string();
        let b = nome_t.as_bytes();
        if !(nome_t.len() == 7 && b[..4].iter().all(|c| c.is_ascii_digit()) && &nome_t[4..6] == "-T" && (b'1'..=b'4').contains(&b[6])) { continue; }
        for f in elenca_cartella(t.to_string_lossy().to_string())? {
            out.push(FileSalvato { trimestre: nome_t.clone(), voce: f.voce, nome: f.nome, percorso: f.percorso });
        }
    }
    Ok(out)
}

/// Sposta un file in un'altra cartella (tutto dentro la cartella generale), senza sovrascrivere. Restituisce il nuovo percorso.
#[tauri::command]
fn sposta_file(percorso: String, cartella: String, radice: String) -> Result<String, String> {
    let r = std::fs::canonicalize(&radice).map_err(|e| e.to_string())?;
    let src = std::fs::canonicalize(&percorso).map_err(|e| e.to_string())?;
    if !src.starts_with(&r) || !src.is_file() { return Err("Percorso non consentito.".into()); }
    let dir = std::path::Path::new(&cartella);
    if dir.components().any(|c| matches!(c, std::path::Component::ParentDir)) { return Err("Cartella non consentita.".into()); }
    std::fs::create_dir_all(dir).map_err(|e| format!("Impossibile creare la cartella: {e}"))?;
    let dir = std::fs::canonicalize(dir).map_err(|e| e.to_string())?;
    if !dir.starts_with(&r) { return Err("Cartella non consentita.".into()); }
    let nome = src.file_name().ok_or("Nome file non valido")?.to_string_lossy().to_string();
    let (base_n, est) = match nome.rsplit_once('.') { Some((x, e)) => (x.to_string(), format!(".{e}")), None => (nome.clone(), String::new()) };
    let mut dest = dir.join(&nome);
    let mut k = 2;
    while dest.exists() { dest = dir.join(format!("{base_n} ({k}){est}")); k += 1; }
    if std::fs::rename(&src, &dest).is_err() {
        std::fs::copy(&src, &dest).map_err(|e| format!("Impossibile spostare {nome}: {e}"))?;
        std::fs::remove_file(&src).map_err(|e| format!("Copiato ma non rimosso l'originale: {e}"))?;
    }
    Ok(dest.to_string_lossy().to_string())
}

/// Toglie le sottocartelle vuote create dal gestionale (solo quelle con i nomi di fornitori e voci) e le cartelle
/// di trimestre rimaste vuote. Una cartella con dentro qualcosa non viene mai toccata (remove_dir rifiuta).
#[tauri::command]
fn togli_cartelle_vuote(radice: String, nomi: Vec<String>) -> Result<usize, String> {
    let r = std::path::Path::new(&radice);
    let mut n = 0;
    if !r.is_dir() { return Ok(0); }
    for t in std::fs::read_dir(r).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).map(|x| x.path()).filter(|p| p.is_dir()) {
        let nome_t = t.file_name().unwrap_or_default().to_string_lossy().to_string();
        let b = nome_t.as_bytes();
        if !(nome_t.len() == 7 && b[..4].iter().all(|c| c.is_ascii_digit()) && &nome_t[4..6] == "-T" && (b'1'..=b'4').contains(&b[6])) { continue; }
        for v in &nomi {
            let v = v.trim();
            if v.is_empty() || v.contains(['/', '\\']) || v == ".." { continue; }
            let d = t.join(v);
            if d.is_dir() && std::fs::read_dir(&d).map(|mut x| x.next().is_none()).unwrap_or(false) && std::fs::remove_dir(&d).is_ok() { n += 1; }
        }
        if std::fs::read_dir(&t).map(|mut x| x.next().is_none()).unwrap_or(false) { let _ = std::fs::remove_dir(&t); }
    }
    Ok(n)
}

fn b64_righe(dati: &[u8]) -> String {
    use base64::Engine;
    let s = base64::engine::general_purpose::STANDARD.encode(dati);
    s.as_bytes().chunks(76).map(|c| String::from_utf8_lossy(c).to_string()).collect::<Vec<_>>().join("\r\n")
}
fn parola_mime(t: &str) -> String {
    use base64::Engine;
    if t.is_ascii() { return t.to_string(); }
    format!("=?UTF-8?B?{}?=", base64::engine::general_purpose::STANDARD.encode(t.as_bytes()))
}

/// Prepara una bozza di email (.eml, da aprire in Outlook) con destinatario, oggetto, testo e lo ZIP allegato.
/// Non spedisce niente: la bozza si apre nel programma di posta e la invia Andrea.
#[tauri::command]
fn crea_eml(percorso: String, da: String, a: String, oggetto: String, testo: String, allegato: Option<String>) -> Result<String, String> {
    let confine = format!("----=_Gestionale_{}", chrono::Utc::now().timestamp_millis());
    let mut m = String::new();
    // il mittente è quello Open Informatica: Outlook lo usa se l'account è configurato, altrimenti va scelto a mano
    if !da.trim().is_empty() { m += &format!("From: {}\r\n", da.replace(['\r', '\n'], "")); }
    m += &format!("To: {}\r\n", a.replace(['\r', '\n'], ""));
    m += &format!("Subject: {}\r\n", parola_mime(&oggetto.replace(['\r', '\n'], " ")));
    m += "X-Unsent: 1\r\nMIME-Version: 1.0\r\n";
    m += &format!("Content-Type: multipart/mixed; boundary=\"{confine}\"\r\n\r\n");
    m += &format!("--{confine}\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n");
    m += &b64_righe(testo.replace("\r\n", "\n").replace('\n', "\r\n").as_bytes());
    m += "\r\n";
    if let Some(z) = allegato.filter(|z| !z.is_empty()) {
        let dati = std::fs::read(&z).map_err(|e| format!("Impossibile leggere lo ZIP: {e}"))?;
        let nome = std::path::Path::new(&z).file_name().unwrap_or_default().to_string_lossy().to_string();
        let n = parola_mime(&nome).replace('"', "");
        m += &format!("--{confine}\r\nContent-Type: application/zip; name=\"{n}\"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename=\"{n}\"\r\n\r\n");
        m += &b64_righe(&dati);
        m += "\r\n";
    }
    m += &format!("--{confine}--\r\n");
    std::fs::write(&percorso, m).map_err(|e| format!("Impossibile salvare la bozza: {e}"))?;
    Ok(percorso)
}

/// Nuova email in Outlook classico (automazione COM via PowerShell): destinatario, oggetto, testo, ZIP allegato
/// e account mittente scelto. La mostra soltanto: l'invio lo fa Andrea. Se Outlook classico non c'è restituisce errore
/// (il nuovo Outlook non ha l'automazione COM) e l'app ripiega sul file .eml.
/// I valori passano come variabili d'ambiente, mai dentro lo script.
#[tauri::command]
async fn outlook_nuova_email(da: String, a: String, oggetto: String, testo: String, allegato: Option<String>, solo_da: Option<bool>) -> Result<String, String> {
    #[cfg(not(windows))]
    { let _ = (da, a, oggetto, testo, allegato, solo_da); Err("Outlook classico c'è solo su Windows.".into()) }
    #[cfg(windows)]
    {
        tauri::async_runtime::spawn_blocking(move || {
            use std::os::windows::process::CommandExt;
            const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
try { $o = New-Object -ComObject Outlook.Application } catch { Write-Output 'NO_OUTLOOK'; exit 3 }
if ($env:GOI_SOLO_DA -eq '1') {
  # preventivi: solo l'account scelto, mai un altro al suo posto
  $giusto = @($o.Session.Accounts) | Where-Object { "$($_.SmtpAddress)".ToLower() -eq "$env:GOI_DA".ToLower() } | Select-Object -First 1
  if (-not $giusto) { Write-Output 'NO_CONTO'; exit 4 }
}
$m = $o.CreateItem(0)
$m.To = $env:GOI_A
$m.Subject = $env:GOI_OGGETTO
$m.Body = $env:GOI_TESTO
if ($env:GOI_ALLEGATO) { [void]$m.Attachments.Add($env:GOI_ALLEGATO) }
$scelto = ''
$da = "$env:GOI_DA".ToLower()
$dominio = if ($da -match '@') { $da.Split('@')[1] } else { 'openinformatica' }
$conti = @($o.Session.Accounts)
$c = $conti | Where-Object { "$($_.SmtpAddress)".ToLower() -eq $da } | Select-Object -First 1
if (-not $c) { $c = $conti | Where-Object { "$($_.SmtpAddress)".ToLower().EndsWith('@' + $dominio) -or "$($_.DisplayName)".ToLower().Contains('openinformatica') } | Select-Object -First 1 }
if ($c) { $m.SendUsingAccount = $c; $scelto = "$($c.SmtpAddress)" }
$m.Display($false)
Write-Output ("OK|" + $scelto)
"#;
            let out = std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT])
                .env("GOI_DA", &da).env("GOI_A", &a).env("GOI_OGGETTO", &oggetto).env("GOI_TESTO", &testo)
                .env("GOI_ALLEGATO", allegato.unwrap_or_default())
                .env("GOI_SOLO_DA", if solo_da.unwrap_or(false) { "1" } else { "0" })
                .creation_flags(0x0800_0000)
                .output()
                .map_err(|e| format!("Impossibile avviare PowerShell: {e}"))?;
            let testo_out = String::from_utf8_lossy(&out.stdout).to_string();
            if let Some(r) = testo_out.lines().find_map(|l| l.trim().strip_prefix("OK|").map(|x| x.to_string())) { return Ok(r); }
            if testo_out.contains("NO_CONTO") { return Err("NO_CONTO".into()); }
            if testo_out.contains("NO_OUTLOOK") { return Err("NO_OUTLOOK".into()); }
            Err(format!("Outlook non ha aperto l'email: {}", String::from_utf8_lossy(&out.stderr).lines().take(3).collect::<Vec<_>>().join(" ")))
        }).await.map_err(|e| e.to_string())?
    }
}

/// Indirizzi degli account di Outlook classico su questo PC.
#[tauri::command]
async fn outlook_conti() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(documenti::conti_outlook).await.map_err(|e| e.to_string())?
}

/// Salva un file Word nella cartella dei preventivi (senza sovrascrivere file non suoi).
#[tauri::command]
async fn preventivo_scrivi(radice: String, relativo: String, dati: Vec<u8>, sostituisci: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || documenti::scrivi(&radice, &relativo, &dati, sostituisci)).await.map_err(|e| e.to_string())?
}

/// Crea il PDF di un file Word della cartella dei preventivi.
#[tauri::command]
async fn preventivo_pdf(radice: String, relativo: String, relativo_pdf: String, sostituisci: bool) -> Result<documenti::Pdf, String> {
    tauri::async_runtime::spawn_blocking(move || documenti::pdf(&radice, &relativo, &relativo_pdf, sostituisci)).await.map_err(|e| e.to_string())?
}

/// Anteprima in PDF di un preventivo non ancora salvato.
#[tauri::command]
async fn preventivo_anteprima(app: tauri::AppHandle, dati: Vec<u8>) -> Result<tauri::ipc::Response, String> {
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("preventivi");
    let b = tauri::async_runtime::spawn_blocking(move || documenti::anteprima(&dir, &dati)).await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(b))
}

/// Apre Esplora risorse con il file selezionato (solo dentro la cartella delle bollette).
#[tauri::command]
fn mostra_in_cartella(percorso: String, radice: String) -> Result<(), String> {
    let p = std::fs::canonicalize(&percorso).map_err(|e| format!("File non trovato: {e}"))?;
    let r = std::fs::canonicalize(&radice).map_err(|e| e.to_string())?;
    if !p.starts_with(&r) { return Err("Percorso non consentito.".into()); }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let s = p.to_string_lossy().trim_start_matches(r"\\?\").to_string();
        std::process::Command::new("explorer.exe").raw_arg(format!("/select,\"{s}\"")).spawn().map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    { Err("Solo su Windows.".into()) }
}

/// Collegamento con Claude Desktop: acceso dall'interfaccia (solo se attivato e con il gestionale sbloccato).
#[tauri::command]
fn mcp_avvia(app: tauri::AppHandle, stato: tauri::State<'_, std::sync::Arc<connettore::Stato>>, porta: u16, token: String) -> Result<(), String> {
    connettore::avvia(app, stato.inner().clone(), porta, token)
}
#[tauri::command]
fn mcp_ferma(stato: tauri::State<'_, std::sync::Arc<connettore::Stato>>) { connettore::ferma(&stato) }
#[tauri::command]
fn mcp_risposta(stato: tauri::State<'_, std::sync::Arc<connettore::Stato>>, id: u64, corpo: String) { connettore::risposta(&stato, id, corpo) }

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

/// Anteprima di un PDF allegato: restituisce i byte (senza salvarlo).
#[tauri::command]
async fn gmail_anteprima(credenziali: posta::Credenziali, message_id: String, attachment_id: String) -> Result<tauri::ipc::Response, String> {
    let b = tauri::async_runtime::spawn_blocking(move || posta::leggi_allegato(&credenziali, &message_id, &attachment_id))
        .await.map_err(|e| e.to_string())??;
    Ok(tauri::ipc::Response::new(b))
}

/// Legge un file della cartella bollette (per l'anteprima dei documenti salvati o aggiunti a mano).
#[tauri::command]
fn leggi_file_bollette(percorso: String, radice: String) -> Result<tauri::ipc::Response, String> {
    let p = std::fs::canonicalize(&percorso).map_err(|e| e.to_string())?;
    let r = std::fs::canonicalize(&radice).map_err(|e| e.to_string())?;
    if !p.starts_with(&r) { return Err("Percorso non consentito.".into()); }
    Ok(tauri::ipc::Response::new(std::fs::read(&p).map_err(|e| e.to_string())?))
}

/// Crea le sottocartelle (una per fornitore o voce) nella cartella del trimestre.
#[tauri::command]
fn crea_cartelle(base: String, nomi: Vec<String>) -> Result<usize, String> {
    let b = std::path::Path::new(&base);
    let mut n = 0;
    for x in nomi {
        let d = b.join(x.trim());
        if x.trim().is_empty() || d.exists() { continue; }
        std::fs::create_dir_all(&d).map_err(|e| format!("Impossibile creare {}: {e}", d.display()))?;
        n += 1;
    }
    Ok(n)
}

/// Nome cartella di un fornitore cambiato: in ogni trimestre sposta i file da <vecchio> a <nuovo> (senza sovrascrivere).
#[tauri::command]
fn rinomina_sottocartella(base: String, vecchio: String, nuovo: String) -> Result<usize, String> {
    let b = std::path::Path::new(&base);
    if !b.is_dir() || vecchio.trim().is_empty() || nuovo.trim().is_empty() || vecchio == nuovo { return Ok(0); }
    let mut n = 0;
    for t in std::fs::read_dir(b).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).map(|x| x.path()).filter(|p| p.is_dir()) {
        let da = t.join(vecchio.trim());
        if !da.is_dir() { continue; }
        let a = t.join(nuovo.trim());
        if !a.exists() && std::fs::rename(&da, &a).is_ok() {
            n += std::fs::read_dir(&a).map(|r| r.count()).unwrap_or(0);
            continue;
        }
        std::fs::create_dir_all(&a).map_err(|e| e.to_string())?;
        for f in std::fs::read_dir(&da).map_err(|e| e.to_string())?.filter_map(|x| x.ok()).map(|x| x.path()) {
            let nome = f.file_name().unwrap_or_default().to_string_lossy().to_string();
            let (base_n, est) = match nome.rsplit_once('.') { Some((x, e)) => (x.to_string(), format!(".{e}")), None => (nome.clone(), String::new()) };
            let mut dest = a.join(&nome);
            let mut k = 2;
            while dest.exists() { dest = a.join(format!("{base_n} ({k}){est}")); k += 1; }
            std::fs::rename(&f, &dest).map_err(|e| format!("Impossibile spostare {nome}: {e}"))?;
            n += 1;
        }
        let _ = std::fs::remove_dir(&da); // solo se vuota
    }
    Ok(n)
}

fn cartella_temporanea(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    let d = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("backup");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    Ok(d)
}

/// Prima attivazione del backup: crea la coppia di chiavi (privata protetta dalla password locale).
#[tauri::command]
async fn backup_genera_chiavi(password: String) -> Result<backup::Chiavi, String> {
    tauri::async_runtime::spawn_blocking(move || backup::genera_chiavi(&password)).await.map_err(|e| e.to_string())?
}

/// Cambio della password locale: la chiave privata del backup viene riprotetta con la nuova.
#[tauri::command]
async fn backup_riproteggi(protetta: String, vecchia: String, nuova: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || backup::riproteggi(&protetta, &vecchia, &nuova)).await.map_err(|e| e.to_string())?
}

/// Percorso dove l'app scrive la copia dell'archivio locale (VACUUM INTO) prima del backup.
#[tauri::command]
fn backup_percorso_copia(app: tauri::AppHandle) -> Result<String, String> {
    let p = cartella_temporanea(&app)?.join("copia-archivio.db");
    let _ = std::fs::remove_file(&p);
    Ok(p.to_string_lossy().to_string())
}

#[tauri::command]
fn destinazione_leggi() -> Result<Option<destinazione::Destinazione>, String> { destinazione::leggi() }

#[tauri::command]
fn destinazione_salva(d: Option<destinazione::Destinazione>) -> Result<(), String> { destinazione::salva(d.as_ref()) }

/// Prova la destinazione: restituisce i backup già presenti (e l'impronta SFTP vista).
#[tauri::command]
async fn destinazione_prova(d: destinazione::Destinazione) -> Result<destinazione::Esito, String> { destinazione::elenca(&d).await }

/// Esegue un backup: crea il file cifrato, lo ricontrolla, lo salva in `verso` (scelta manuale) oppure nella
/// destinazione configurata (con sfoltimento delle copie vecchie), poi cancella le copie temporanee.
#[tauri::command]
async fn backup_esegui(
    app: tauri::AppHandle, chiavi: backup::Chiavi, db_copia: String, documenti: Option<String>, preventivi: Option<String>, info: String,
    nome: String, copie: usize, verso: Option<String>,
) -> Result<serde_json::Value, String> {
    let tmp = cartella_temporanea(&app)?.join(&nome);
    let (t, db) = (tmp.clone(), std::path::PathBuf::from(&db_copia));
    let esito = tauri::async_runtime::spawn_blocking(move || {
        let doc = documenti.filter(|d| !d.is_empty()).map(std::path::PathBuf::from).filter(|d| d.is_dir());
        // la cartella dei preventivi è scelta ma manca (disco staccato, cartella spostata): il backup si fa, ma lo si dice
        let atteso = preventivi.filter(|d| !d.is_empty()).map(std::path::PathBuf::from);
        let prev = atteso.clone().filter(|d| d.is_dir());
        let manca = atteso.filter(|_| prev.is_none()).map(|d| d.to_string_lossy().to_string());
        let e = backup::crea_v2(&t, &chiavi, &db, doc.as_deref(), prev.as_deref(), &info)?;
        backup::controlla_v2(&t)?;
        Ok::<_, String>((e, manca))
    }).await.map_err(|e| e.to_string())?;
    let _ = std::fs::remove_file(&db_copia);
    let (esito, manca) = match esito { Ok(e) => e, Err(e) => { let _ = std::fs::remove_file(&tmp); return Err(e); } };
    let risultato = async {
        if let Some(v) = verso {
            std::fs::copy(&tmp, &v).map_err(|e| format!("Impossibile salvare il backup in {v}: {e}"))?;
            backup::controlla_v2(v.as_ref())?;
            return Ok::<_, String>(serde_json::json!({ "dove": v, "tolte": 0 }));
        }
        let mut d = destinazione::leggi()?.ok_or("Nessuna destinazione configurata per i backup.")?;
        let impronta = destinazione::carica(&d, &tmp, &nome).await?;
        if impronta.is_some() && d.impronta.is_none() {
            d.impronta = impronta;
            destinazione::salva(Some(&d))?;
        }
        let tolte = destinazione::sfoltisci(&d, copie, &nome).await.unwrap_or(0);
        let dove = if d.tipo == "cartella" { format!("{}\\{nome}", d.percorso.trim_end_matches('\\')) }
            else { format!("{} {}{}/{nome}", d.tipo.to_uppercase(), d.host, if d.cartella.is_empty() { String::new() } else { format!("/{}", d.cartella) }) };
        Ok(serde_json::json!({ "dove": dove, "tolte": tolte }))
    }.await;
    let _ = std::fs::remove_file(&tmp);
    let mut r = risultato?;
    r["documenti"] = esito.documenti.into();
    r["preventivi"] = esito.preventivi.into();
    r["preventivi_mancanti"] = manca.into();
    r["byte"] = esito.byte.into();
    Ok(r)
}

/// Apre un backup (qualsiasi formato). Formato 2: l'archivio viene estratto come "ripristino.db" nella cartella dati.
#[tauri::command]
async fn backup_apri(app: tauri::AppHandle, percorso: String, password: String) -> Result<backup::Aperto, String> {
    let dest = app.path().app_config_dir().map_err(|e| e.to_string())?.join("ripristino.db");
    let _ = std::fs::remove_file(&dest);
    tauri::async_runtime::spawn_blocking(move || backup::apri_backup(percorso.as_ref(), &password, &dest)).await.map_err(|e| e.to_string())?
}

/// Cancella la copia temporanea usata per il ripristino.
#[tauri::command]
fn backup_pulisci(app: tauri::AppHandle) -> Result<(), String> {
    let d = app.path().app_config_dir().map_err(|e| e.to_string())?;
    for n in ["ripristino.db", "ripristino.db-wal", "ripristino.db-shm"] { let _ = std::fs::remove_file(d.join(n)); }
    Ok(())
}

#[tauri::command]
async fn backup_estrai_documenti(percorso: String, password: String, cartella: String, preventivi: Option<bool>) -> Result<usize, String> {
    tauri::async_runtime::spawn_blocking(move || backup::estrai_documenti_qualsiasi(percorso.as_ref(), &password, cartella.as_ref(), if preventivi.unwrap_or(false) { "preventivi" } else { "documenti" }))
        .await.map_err(|e| e.to_string())?
}

/// Scarica un backup dalla destinazione (cartella, NAS, FTP, SFTP) in una cartella temporanea.
#[tauri::command]
async fn backup_scarica(app: tauri::AppHandle, d: destinazione::Destinazione, nome: String) -> Result<String, String> {
    let pulito: String = nome.chars().filter(|c| !"\\/:*?\"<>|".contains(*c)).collect();
    let p = cartella_temporanea(&app)?.join(pulito);
    destinazione::scarica(&d, &nome, &p).await?;
    Ok(p.to_string_lossy().to_string())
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
        .manage(std::sync::Arc::new(connettore::Stato::default()))
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![leggi_easyfatt, salva_file, gmail_collega, gmail_cerca, gmail_salva, gmail_apri_pdf, copia_file, elenca_cartella, apri_percorso, zip_cartella, backup_genera_chiavi, backup_riproteggi, backup_percorso_copia, destinazione_leggi, destinazione_salva, destinazione_prova, backup_esegui, backup_apri, backup_pulisci, backup_estrai_documenti, backup_scarica, gmail_anteprima, leggi_file_bollette, crea_cartelle, rinomina_sottocartella, elenca_trimestri, sposta_file, togli_cartelle_vuote, crea_eml, outlook_nuova_email, outlook_conti, preventivo_scrivi, preventivo_pdf, preventivo_anteprima, mostra_in_cartella, mcp_avvia, mcp_ferma, mcp_risposta])
        .run(tauri::generate_context!())
        .expect("errore all'avvio del gestionale");
}

#[cfg(test)]
mod prove_bollette {
    #[test]
    fn eml_e_cartelle_vuote() {
        let d = std::env::temp_dir().join("prova_eml");
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("2026-T4").join("TIM")).unwrap();
        std::fs::create_dir_all(d.join("2026-T4").join("Edison")).unwrap();
        std::fs::create_dir_all(d.join("2026-T3").join("TIM")).unwrap();
        std::fs::create_dir_all(d.join("2026-T4").join("Mia")).unwrap();
        std::fs::write(d.join("2026-T4").join("Edison").join("a.pdf"), b"x").unwrap();
        let n = super::togli_cartelle_vuote(d.to_string_lossy().into(), vec!["TIM".into(), "Edison".into()]).unwrap();
        assert_eq!(n, 2);
        assert!(!d.join("2026-T3").exists() && d.join("2026-T4/Edison/a.pdf").exists() && d.join("2026-T4/Mia").exists());
        let z = d.join("2026-T4 documenti per la commercialista.zip");
        std::fs::write(&z, b"PK finto").unwrap();
        let e = d.join("bozza.eml");
        super::crea_eml(e.to_string_lossy().into(), "andrea@example.it".into(), "d.ballesio@studioballesio.com".into(), "Documenti 4° trimestre 2026".into(), "Buongiorno,\nallego…".into(), Some(z.to_string_lossy().into())).unwrap();
        println!("EML {}", e.display());
    }
}
