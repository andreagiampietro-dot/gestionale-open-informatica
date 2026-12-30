//! File dei preventivi: scrittura del Word nella cartella scelta e conversione in PDF.
//! Il PDF lo fa Microsoft Word (automazione COM via PowerShell, come per Outlook); se Word non c'è, LibreOffice.
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Percorso dentro la cartella dei preventivi: solo nomi semplici, niente ".." o percorsi assoluti.
fn dentro(radice: &str, relativo: &str) -> Result<PathBuf, String> {
    let r = Path::new(radice);
    if radice.trim().is_empty() || !r.is_dir() {
        return Err(format!("La cartella dei preventivi non è raggiungibile: {radice}"));
    }
    let rel = Path::new(relativo);
    if relativo.is_empty() || !rel.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err("Percorso non consentito.".into());
    }
    Ok(r.join(rel))
}

fn errore_scrittura(p: &Path, e: std::io::Error) -> String {
    let nome = p.file_name().unwrap_or_default().to_string_lossy();
    // 32/33: file aperto da un altro programma
    if matches!(e.raw_os_error(), Some(32) | Some(33)) || e.kind() == std::io::ErrorKind::PermissionDenied {
        format!("Il file \"{nome}\" è aperto in un altro programma (Word o lettore PDF): chiudilo e riprova.")
    } else {
        format!("Impossibile salvare \"{nome}\": {e}")
    }
}

/// Scrive un file nuovo. Uno già esistente si sostituisce solo se `sostituisci` (file creato dal gestionale per la stessa revisione).
pub fn scrivi(radice: &str, relativo: &str, dati: &[u8], sostituisci: bool) -> Result<String, String> {
    let p = dentro(radice, relativo)?;
    if p.exists() && !sostituisci {
        return Err(format!("Esiste già un file \"{}\" che non è stato creato da questo preventivo: non lo sovrascrivo. Spostalo o cambia l'oggetto.", p.file_name().unwrap_or_default().to_string_lossy()));
    }
    let dir = p.parent().ok_or("Percorso non valido.")?;
    std::fs::create_dir_all(dir).map_err(|e| format!("Impossibile creare la cartella {}: {e}", dir.display()))?;
    std::fs::write(&p, dati).map_err(|e| errore_scrittura(&p, e))?;
    if std::fs::read(&p).map_err(|e| e.to_string())? != dati {
        return Err("Il file salvato non corrisponde a quello creato: riprova.".into());
    }
    Ok(p.to_string_lossy().to_string())
}

#[derive(serde::Serialize, Clone)]
pub struct Pdf {
    pub motore: String,
    pub pagine: usize,
}

/// Esegue un programma con un limite di tempo e restituisce quello che ha scritto.
fn esegui(mut c: Command, secondi: u64) -> Result<String, String> {
    use std::io::Read;
    #[cfg(windows)]
    { use std::os::windows::process::CommandExt; c.creation_flags(0x0800_0000); }
    let mut f = c.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let mut uscita = f.stdout.take().ok_or("nessuna uscita")?;
    let lettore = std::thread::spawn(move || { let mut b = Vec::new(); let _ = uscita.read_to_end(&mut b); String::from_utf8_lossy(&b).to_string() });
    let inizio = Instant::now();
    loop {
        if f.try_wait().map_err(|e| e.to_string())?.is_some() { break; }
        if inizio.elapsed() > Duration::from_secs(secondi) {
            let _ = f.kill();
            let _ = f.wait();
            return Err("Tempo scaduto: il programma non ha risposto. Se Word mostra una finestra, chiudila e riprova.".into());
        }
        std::thread::sleep(Duration::from_millis(150));
    }
    lettore.join().map_err(|_| "Lettura non riuscita.".to_string())
}

#[cfg(windows)]
fn con_word(docx: &Path, pdf: &Path) -> Result<Pdf, String> {
    // I percorsi passano come variabili d'ambiente, mai dentro lo script. Si apre un Word separato e si chiude solo quello.
    const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { $w = New-Object -ComObject Word.Application } catch { Write-Output 'NO_WORD'; exit 3 }
try {
  $w.Visible = $false
  $w.DisplayAlerts = 0
  $w.AutomationSecurity = 3
  $d = $w.Documents.Open($env:GOI_DOCX, $false, $false, $false)
  $d.Repaginate()
  [void]$d.Fields.Update()
  $d.Repaginate()
  [void]$d.Fields.Update()
  $n = $d.ComputeStatistics(2)
  $d.Save()
  $d.ExportAsFixedFormat($env:GOI_PDF, 17)
  $d.Close(0)
  Write-Output ("OK|" + $n)
} catch { Write-Output ("ERRORE|" + $_.Exception.Message) } finally { try { $w.Quit(0) } catch {}; [void][Runtime.InteropServices.Marshal]::ReleaseComObject($w) }
"#;
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT]).env("GOI_DOCX", docx).env("GOI_PDF", pdf);
    let out = esegui(c, 120)?;
    if out.contains("NO_WORD") { return Err("NO_WORD".into()); }
    if let Some(n) = out.lines().find_map(|l| l.trim().strip_prefix("OK|").map(|x| x.trim().to_string())) {
        if pdf.is_file() { return Ok(Pdf { motore: "word".into(), pagine: n.parse().unwrap_or(0) }); }
    }
    let m = out.lines().find_map(|l| l.trim().strip_prefix("ERRORE|").map(|x| x.to_string())).unwrap_or_else(|| "nessuna risposta".into());
    Err(format!("Word non ha creato il PDF: {m}"))
}
#[cfg(not(windows))]
fn con_word(_: &Path, _: &Path) -> Result<Pdf, String> { Err("NO_WORD".into()) }

fn libreoffice() -> Option<PathBuf> {
    let mut l: Vec<PathBuf> = ["ProgramFiles", "ProgramFiles(x86)"].iter().filter_map(|v| std::env::var(v).ok()).map(|p| Path::new(&p).join("LibreOffice").join("program").join("soffice.exe")).collect();
    if cfg!(not(windows)) { l.push("/usr/bin/soffice".into()); }
    l.into_iter().find(|p| p.is_file())
}
fn con_libreoffice(docx: &Path, pdf: &Path) -> Result<Pdf, String> {
    let so = libreoffice().ok_or("NO_CONVERTITORE")?;
    let tmp = std::env::temp_dir().join(format!("goi-pdf-{}-{}", std::process::id(), chrono::Utc::now().timestamp_nanos_opt().unwrap_or(0)));
    std::fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let esito = (|| {
        let mut c = Command::new(so);
        let profilo = tmp.join("profilo").to_string_lossy().replace('\\', "/");
        c.arg(format!("-env:UserInstallation=file://{}{profilo}", if profilo.starts_with('/') { "" } else { "/" }))
            .args(["--headless", "--convert-to", "pdf", "--outdir"]).arg(&tmp).arg(docx);
        esegui(c, 120)?;
        let fatto = tmp.join(docx.file_stem().unwrap_or_default()).with_file_name(format!("{}.pdf", docx.file_stem().unwrap_or_default().to_string_lossy()));
        let b = std::fs::read(&fatto).map_err(|_| "LibreOffice non ha creato il PDF.".to_string())?;
        std::fs::write(pdf, &b).map_err(|e| errore_scrittura(pdf, e))?;
        Ok(Pdf { motore: "libreoffice".into(), pagine: pagine(&b) })
    })();
    let _ = std::fs::remove_dir_all(&tmp);
    esito
}
/// Pagine di un PDF di LibreOffice (oggetti "/Type/Page" non compressi).
fn pagine(b: &[u8]) -> usize {
    let t = b"/Type/Page";
    b.windows(t.len() + 1).filter(|w| w.starts_with(t) && w[t.len()] != b's').count()
}

fn converti(docx: &Path, pdf: &Path) -> Result<Pdf, String> {
    match con_word(docx, pdf) {
        Ok(r) => Ok(r),
        Err(e) if e == "NO_WORD" => con_libreoffice(docx, pdf),
        // Word c'è ma non ce la fa: si prova LibreOffice, se manca resta l'errore di Word
        Err(e) => con_libreoffice(docx, pdf).map_err(|_| e),
    }
}

pub fn pdf(radice: &str, relativo: &str, relativo_pdf: &str, sostituisci: bool) -> Result<Pdf, String> {
    let (d, p) = (dentro(radice, relativo)?, dentro(radice, relativo_pdf)?);
    if p.exists() {
        if !sostituisci { return Err(format!("Esiste già un file \"{}\" che non è stato creato da questo preventivo: non lo sovrascrivo.", p.file_name().unwrap_or_default().to_string_lossy())); }
        // se è aperto lo si scopre subito, con un messaggio chiaro
        std::fs::OpenOptions::new().write(true).open(&p).map_err(|e| errore_scrittura(&p, e))?;
    }
    converti(&d, &p)
}

/// PDF di prova in una cartella temporanea: non resta niente sul disco.
pub fn anteprima(dir: &Path, dati: &[u8]) -> Result<Vec<u8>, String> {
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let (d, p) = (dir.join("anteprima.docx"), dir.join("anteprima.pdf"));
    let _ = std::fs::remove_file(&p);
    std::fs::write(&d, dati).map_err(|e| errore_scrittura(&d, e))?;
    let esito = converti(&d, &p).and_then(|_| std::fs::read(&p).map_err(|e| e.to_string()));
    let _ = std::fs::remove_file(&d);
    let _ = std::fs::remove_file(&p);
    esito
}

/// Indirizzi degli account configurati in Outlook classico.
pub fn conti_outlook() -> Result<Vec<String>, String> {
    #[cfg(not(windows))]
    { Err("NO_OUTLOOK".into()) }
    #[cfg(windows)]
    {
        const SCRIPT: &str = r#"
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
try { $o = New-Object -ComObject Outlook.Application } catch { Write-Output 'NO_OUTLOOK'; exit 3 }
foreach ($c in @($o.Session.Accounts)) { Write-Output ("CONTO|" + $c.SmtpAddress) }
Write-Output 'FINE'
"#;
        let mut c = Command::new("powershell.exe");
        c.args(["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", SCRIPT]);
        let out = esegui(c, 60)?;
        if !out.contains("FINE") { return Err("NO_OUTLOOK".into()); }
        Ok(out.lines().filter_map(|l| l.trim().strip_prefix("CONTO|")).map(|x| x.trim().to_string()).filter(|x| x.contains('@')).collect())
    }
}

#[cfg(test)]
mod prove {
    #[test]
    fn scrive_senza_sovrascrivere_e_crea_pdf() {
        let t = std::env::temp_dir().join("prova_preventivi");
        let _ = std::fs::remove_dir_all(&t);
        std::fs::create_dir_all(&t).unwrap();
        let r = t.to_string_lossy().to_string();
        let rel = "Cliente/Man Evotech/107-2026 Prova/Preventivo 107-2026 - Prova.docx";
        let docx = include_bytes!("../../src/assets/modelli/man.docx");
        super::scrivi(&r, rel, docx, false).unwrap();
        assert!(super::scrivi(&r, rel, docx, false).unwrap_err().contains("non lo sovrascrivo"));
        super::scrivi(&r, rel, docx, true).unwrap();
        for brutto in ["../fuori.docx", "/etc/x", "a/../../b"] { assert!(super::scrivi(&r, brutto, b"x", true).is_err(), "{brutto}"); }
        assert!(super::scrivi("/non/esiste", rel, b"x", true).unwrap_err().contains("raggiungibile"));
        if super::libreoffice().is_some() && cfg!(not(windows)) {
            let e = super::pdf(&r, rel, "Cliente/Man Evotech/107-2026 Prova/p.pdf", false).unwrap();
            assert_eq!((e.motore.as_str(), e.pagine), ("libreoffice", 1));
            assert!(super::pdf(&r, rel, "Cliente/Man Evotech/107-2026 Prova/p.pdf", false).is_err());
            assert!(super::anteprima(&t.join("tmp"), docx).unwrap().starts_with(b"%PDF"));
        }
        let _ = std::fs::remove_dir_all(&t);
    }
}
