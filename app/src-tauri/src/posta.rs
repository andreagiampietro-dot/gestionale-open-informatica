//! Ricerca delle bollette nella casella Gmail (Google Workspace) in SOLA LETTURA.
//! Accesso con OAuth "app desktop" (scope gmail.readonly): l'utente approva nel browser,
//! il gestionale riceve un refresh token che resta cifrato sul PC. Nessuna password passa dall'app.
use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};

const SCOPE: &str = "https://www.googleapis.com/auth/gmail.readonly";
const AUTH: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN: &str = "https://oauth2.googleapis.com/token";
const API: &str = "https://gmail.googleapis.com/gmail/v1/users/me";

#[derive(Deserialize, Clone)]
pub struct Credenziali {
    pub client_id: String,
    pub client_secret: String,
    #[serde(default)]
    pub refresh_token: String,
}

#[derive(Serialize)]
pub struct Collegamento {
    pub refresh_token: String,
    pub email: String,
}

#[derive(Serialize)]
pub struct Allegato {
    pub nome: String,
    pub mime: String,
    pub dimensione: u64,
    pub attachment_id: String,
    pub pdf: bool,
}

#[derive(Serialize)]
pub struct Messaggio {
    pub id: String,
    pub data: String,
    pub mittente: String,
    pub destinatario: String,
    pub oggetto: String,
    pub anteprima: String,
    pub allegati: Vec<Allegato>,
}

#[derive(Deserialize)]
pub struct DaSalvare {
    pub message_id: String,
    pub attachment_id: String,
    pub percorso: String,
}

fn b64url(b: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(b)
}

fn agente() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout(Duration::from_secs(60)).build()
}

fn errore(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(c, r) => {
            let corpo = r.into_string().unwrap_or_default();
            if corpo.contains("invalid_grant") {
                "Il collegamento a Gmail è scaduto o è stato revocato: ricollega la casella dalle Impostazioni.".into()
            } else if corpo.contains("invalid_client") {
                "ID client o secret di Google non corretti.".into()
            } else if c == 403 && corpo.contains("has not been used") {
                "Nel progetto Google Cloud non è attiva la Gmail API: attivala e riprova.".into()
            } else {
                format!("Google ha risposto {c}: {}", corpo.chars().take(300).collect::<String>())
            }
        }
        ureq::Error::Transport(t) => format!("Connessione a Google non riuscita: {t}"),
    }
}

fn codifica(s: &str) -> String {
    let mut o = String::new();
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            o.push(b as char);
        } else {
            o.push_str(&format!("%{b:02X}"));
        }
    }
    o
}

fn decodifica(s: &str) -> String {
    let b = s.as_bytes();
    let mut o = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                o.push(v);
                i += 3;
                continue;
            }
        }
        o.push(if b[i] == b'+' { b' ' } else { b[i] });
        i += 1;
    }
    String::from_utf8_lossy(&o).into_owned()
}

/// Primo collegamento: apre il browser sulla pagina di consenso Google e aspetta la risposta su 127.0.0.1.
pub fn collega(c: &Credenziali, apri: impl Fn(&str) -> Result<(), String>) -> Result<Collegamento, String> {
    let mut casuale = [0u8; 32];
    getrandom::getrandom(&mut casuale).map_err(|e| e.to_string())?;
    let verifier = b64url(&casuale);
    let challenge = b64url(&Sha256::digest(verifier.as_bytes()));
    let mut st = [0u8; 16];
    getrandom::getrandom(&mut st).map_err(|e| e.to_string())?;
    let stato = b64url(&st);

    let ascolto = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    let redirect = format!("http://127.0.0.1:{}", ascolto.local_addr().map_err(|e| e.to_string())?.port());
    let url = format!(
        "{AUTH}?client_id={}&redirect_uri={}&response_type=code&scope={}&code_challenge={challenge}&code_challenge_method=S256&access_type=offline&prompt=consent&state={stato}",
        codifica(&c.client_id), codifica(&redirect), codifica(SCOPE)
    );
    apri(&url)?;

    ascolto.set_nonblocking(true).map_err(|e| e.to_string())?;
    let inizio = Instant::now();
    let codice = loop {
        if inizio.elapsed() > Duration::from_secs(300) {
            return Err("Tempo scaduto: il consenso nel browser non è arrivato entro 5 minuti.".into());
        }
        match ascolto.accept() {
            Ok((mut s, _)) => {
                s.set_nonblocking(false).ok();
                let mut riga = String::new();
                BufReader::new(&s).read_line(&mut riga).ok();
                let query = riga.split_whitespace().nth(1).unwrap_or("").split_once('?').map(|x| x.1).unwrap_or("").to_string();
                let par = |k: &str| {
                    query.split('&').find_map(|p| p.split_once('=').filter(|(a, _)| *a == k).map(|(_, v)| decodifica(v)))
                };
                if query.is_empty() {
                    let _ = s.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n");
                    continue;
                }
                let ok = par("code").is_some() && par("state").as_deref() == Some(stato.as_str());
                let testo = if ok {
                    "Casella collegata al gestionale. Puoi chiudere questa pagina e tornare all'app."
                } else {
                    "Collegamento non riuscito. Torna al gestionale e riprova."
                };
                let html = format!("<!doctype html><meta charset=utf-8><title>Gestionale</title><body style=\"font-family:sans-serif;padding:3em\"><h2>{testo}</h2></body>");
                let _ = s.write_all(format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{html}", html.len()).as_bytes());
                if let Some(e) = par("error") {
                    return Err(if e == "access_denied" { "Accesso negato nella pagina di Google.".into() } else { format!("Google: {e}") });
                }
                if !ok {
                    return Err("Risposta di Google non valida.".into());
                }
                break par("code").unwrap();
            }
            Err(ref e) if e.kind() == std::io::ErrorKind::WouldBlock => std::thread::sleep(Duration::from_millis(200)),
            Err(e) => return Err(e.to_string()),
        }
    };

    let r: Value = agente()
        .post(TOKEN)
        .send_form(&[
            ("code", codice.as_str()),
            ("client_id", c.client_id.as_str()),
            ("client_secret", c.client_secret.as_str()),
            ("redirect_uri", redirect.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier.as_str()),
        ])
        .map_err(errore)?
        .into_json()
        .map_err(|e| e.to_string())?;
    let refresh = r["refresh_token"].as_str().ok_or("Google non ha restituito il permesso permanente: riprova.")?.to_string();
    let accesso = r["access_token"].as_str().unwrap_or("").to_string();
    let profilo: Value = agente()
        .get(&format!("{API}/profile"))
        .set("Authorization", &format!("Bearer {accesso}"))
        .call()
        .map_err(errore)?
        .into_json()
        .map_err(|e| e.to_string())?;
    Ok(Collegamento { refresh_token: refresh, email: profilo["emailAddress"].as_str().unwrap_or("").to_string() })
}

fn token_accesso(c: &Credenziali) -> Result<String, String> {
    if c.refresh_token.is_empty() {
        return Err("La casella non è collegata: collegala dalle Impostazioni.".into());
    }
    let r: Value = agente()
        .post(TOKEN)
        .send_form(&[
            ("client_id", c.client_id.as_str()),
            ("client_secret", c.client_secret.as_str()),
            ("refresh_token", c.refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .map_err(errore)?
        .into_json()
        .map_err(|e| e.to_string())?;
    r["access_token"].as_str().map(str::to_string).ok_or_else(|| "Token di Google non valido.".into())
}

fn get(a: &ureq::Agent, tok: &str, url: &str) -> Result<Value, String> {
    a.get(url).set("Authorization", &format!("Bearer {tok}")).call().map_err(errore)?.into_json().map_err(|e| e.to_string())
}

fn intestazione(m: &Value, nome: &str) -> String {
    m["payload"]["headers"]
        .as_array()
        .and_then(|h| h.iter().find(|x| x["name"].as_str().map(|n| n.eq_ignore_ascii_case(nome)) == Some(true)))
        .and_then(|x| x["value"].as_str())
        .unwrap_or("")
        .to_string()
}

fn raccogli_allegati(p: &Value, out: &mut Vec<Allegato>) {
    let nome = p["filename"].as_str().unwrap_or("");
    if let Some(id) = p["body"]["attachmentId"].as_str() {
        if !nome.is_empty() {
            let mime = p["mimeType"].as_str().unwrap_or("").to_string();
            // Edison, TIM e altri mandano il PDF come application/octet-stream: conta anche il nome del file
            let pdf = mime == "application/pdf" || nome.to_lowercase().ends_with(".pdf");
            out.push(Allegato { nome: nome.to_string(), mime, dimensione: p["body"]["size"].as_u64().unwrap_or(0), attachment_id: id.to_string(), pdf });
        }
    }
    if let Some(parti) = p["parts"].as_array() {
        for x in parti {
            raccogli_allegati(x, out);
        }
    }
}

/// Cerca i messaggi con una ricerca Gmail e restituisce mittente, oggetto, data e allegati (senza scaricarli).
pub fn cerca(c: &Credenziali, query: &str, massimo: usize) -> Result<Vec<Messaggio>, String> {
    let tok = token_accesso(c)?;
    let a = agente();
    let mut ids = Vec::new();
    let mut pagina = String::new();
    loop {
        let mut url = format!("{API}/messages?maxResults=100&q={}", codifica(query));
        if !pagina.is_empty() {
            url += &format!("&pageToken={}", codifica(&pagina));
        }
        let r = get(&a, &tok, &url)?;
        for m in r["messages"].as_array().into_iter().flatten() {
            if let Some(id) = m["id"].as_str() {
                ids.push(id.to_string());
            }
        }
        match r["nextPageToken"].as_str() {
            Some(t) if ids.len() < massimo => pagina = t.to_string(),
            _ => break,
        }
    }
    ids.truncate(massimo);
    let mut out = Vec::new();
    for id in ids {
        let m = get(&a, &tok, &format!("{API}/messages/{id}?format=full"))?;
        let ms: i64 = m["internalDate"].as_str().and_then(|s| s.parse().ok()).unwrap_or(0);
        let data = chrono::DateTime::from_timestamp_millis(ms)
            .map(|d| d.with_timezone(&chrono::Local).format("%Y-%m-%d").to_string())
            .unwrap_or_default();
        let mut allegati = Vec::new();
        raccogli_allegati(&m["payload"], &mut allegati);
        out.push(Messaggio {
            id,
            data,
            mittente: intestazione(&m, "From"),
            destinatario: intestazione(&m, "To"),
            oggetto: intestazione(&m, "Subject"),
            anteprima: m["snippet"].as_str().unwrap_or("").to_string(),
            allegati,
        });
    }
    Ok(out)
}

/// Contenuto di un allegato (per l'anteprima).
pub fn leggi_allegato(c: &Credenziali, message_id: &str, attachment_id: &str) -> Result<Vec<u8>, String> {
    let tok = token_accesso(c)?;
    let r = get(&agente(), &tok, &format!("{API}/messages/{message_id}/attachments/{attachment_id}"))?;
    let dati = r["data"].as_str().unwrap_or("");
    base64::engine::general_purpose::URL_SAFE.decode(dati)
        .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(dati))
        .map_err(|e| format!("Allegato non leggibile: {e}"))
}

/// Scarica gli allegati scelti e li salva nei percorsi indicati (le cartelle vengono create).
pub fn salva(c: &Credenziali, voci: &[DaSalvare]) -> Result<usize, String> {
    let tok = token_accesso(c)?;
    let a = agente();
    let mut n = 0;
    for v in voci {
        let r = get(&a, &tok, &format!("{API}/messages/{}/attachments/{}", v.message_id, v.attachment_id))?;
        let dati = r["data"].as_str().unwrap_or("");
        let byte = base64::engine::general_purpose::URL_SAFE
            .decode(dati)
            .or_else(|_| base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(dati))
            .map_err(|e| format!("Allegato non leggibile: {e}"))?;
        let p = std::path::Path::new(&v.percorso);
        if let Some(d) = p.parent() {
            std::fs::create_dir_all(d).map_err(|e| format!("Impossibile creare la cartella: {e}"))?;
        }
        std::fs::write(p, byte).map_err(|e| format!("Impossibile salvare {}: {e}", v.percorso))?;
        n += 1;
    }
    Ok(n)
}

#[cfg(test)]
mod prove {
    use super::*;
    #[test]
    fn allegati_e_url() {
        assert_eq!(decodifica("4%2F0Ab-x%3D%3D"), "4/0Ab-x==");
        assert_eq!(codifica("a b@c"), "a%20b%40c");
        let m: Value = serde_json::from_str(r#"{"payload":{"mimeType":"multipart/mixed","headers":[{"name":"Subject","value":"Bolletta"}],
          "parts":[{"mimeType":"text/html","filename":"","body":{"size":10}},
                   {"mimeType":"application/octet-stream","filename":"Fattura_123.PDF","body":{"attachmentId":"A1","size":52000}},
                   {"mimeType":"multipart/related","filename":"","parts":[{"mimeType":"image/png","filename":"logo.png","body":{"attachmentId":"A2","size":100}}]}]}}"#).unwrap();
        let mut a = Vec::new();
        raccogli_allegati(&m["payload"], &mut a);
        assert_eq!(a.len(), 2);
        assert!(a[0].pdf && !a[1].pdf);
        assert_eq!(intestazione(&m, "subject"), "Bolletta");
    }
}
