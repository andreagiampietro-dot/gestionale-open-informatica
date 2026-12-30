//! Canale locale tra il gestionale e l'estensione di Claude Desktop.
//!
//! - Ascolta solo su 127.0.0.1, ed è acceso solo se Andrea lo attiva e il gestionale è sbloccato
//!   (l'interfaccia lo avvia allo sblocco e lo ferma al blocco).
//! - Ogni richiesta deve avere il codice di collegamento (Authorization: Bearer ...), confrontato in tempo costante.
//!   Il codice lo genera il gestionale e Andrea lo incolla nelle impostazioni dell'estensione.
//! - Le richieste da browser (con Origin) vengono rifiutate, come quelle con un Host diverso da 127.0.0.1/localhost.
//! - Il Rust non legge i dati: inoltra la richiesta all'interfaccia (dati decifrati solo lì) e restituisce la risposta.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::Emitter;

#[derive(Default)]
pub struct Stato {
    token: Mutex<Option<[u8; 32]>>,
    attesa: Mutex<HashMap<u64, mpsc::Sender<String>>>,
    prossimo: AtomicU64,
    server: Mutex<Option<(u16, Arc<tiny_http::Server>, Arc<AtomicBool>)>>,
}

fn impronta(t: &str) -> [u8; 32] {
    use sha2::Digest;
    sha2::Sha256::digest(t.as_bytes()).into()
}
fn uguali(a: &[u8; 32], b: &[u8; 32]) -> bool {
    a.iter().zip(b.iter()).fold(0u8, |d, (x, y)| d | (x ^ y)) == 0
}

#[derive(Clone, serde::Serialize)]
struct Richiesta {
    id: u64,
    strumento: String,
    argomenti: serde_json::Value,
}

fn rispondi(req: tiny_http::Request, codice: u16, corpo: &str) {
    let h = tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"application/json; charset=utf-8"[..]).unwrap();
    let _ = req.respond(tiny_http::Response::from_string(corpo).with_status_code(codice).with_header(h));
}

fn gestisci<R: tauri::Runtime>(app: tauri::AppHandle<R>, st: Arc<Stato>, mut req: tiny_http::Request) {
    let intestazioni: Vec<(String, String)> = req.headers().iter().map(|h| (h.field.as_str().as_str().to_ascii_lowercase(), h.value.as_str().to_string())).collect();
    let intest = |n: &str| intestazioni.iter().find(|(k, _)| k == &n.to_ascii_lowercase()).map(|(_, v)| v.clone());
    if intest("Origin").is_some() { return rispondi(req, 403, r#"{"errore":"Richiesta non consentita."}"#); }
    let host = intest("Host").unwrap_or_default();
    let nome_host = host.rsplit_once(':').map(|(h, _)| h.to_string()).unwrap_or(host.clone());
    if nome_host != "127.0.0.1" && nome_host != "localhost" { return rispondi(req, 403, r#"{"errore":"Host non consentito."}"#); }
    if req.method() != &tiny_http::Method::Post || req.url() != "/strumento" { return rispondi(req, 404, r#"{"errore":"Non trovato."}"#); }
    let dato = intest("Authorization").unwrap_or_default();
    let ok = match (*st.token.lock().unwrap(), dato.strip_prefix("Bearer ")) {
        (Some(t), Some(d)) => uguali(&t, &impronta(d.trim())),
        _ => false,
    };
    if !ok {
        std::thread::sleep(Duration::from_millis(400)); // rallenta i tentativi
        return rispondi(req, 401, r#"{"errore":"Codice di collegamento non valido: copialo di nuovo dal gestionale (Impostazioni → Claude Desktop)."}"#);
    }
    let mut corpo = String::new();
    use std::io::Read;
    if req.as_reader().take(64 * 1024).read_to_string(&mut corpo).is_err() { return rispondi(req, 400, r#"{"errore":"Richiesta non valida."}"#); }
    let v: serde_json::Value = match serde_json::from_str(&corpo) { Ok(v) => v, Err(_) => return rispondi(req, 400, r#"{"errore":"Richiesta non valida."}"#) };
    let strumento = v["strumento"].as_str().unwrap_or("").to_string();
    if strumento.is_empty() || strumento.len() > 64 { return rispondi(req, 400, r#"{"errore":"Strumento mancante."}"#); }
    let id = st.prossimo.fetch_add(1, Ordering::SeqCst) + 1;
    let (tx, rx) = mpsc::channel();
    st.attesa.lock().unwrap().insert(id, tx);
    let _ = app.emit("mcp-richiesta", Richiesta { id, strumento, argomenti: v["argomenti"].clone() });
    let r = rx.recv_timeout(Duration::from_secs(185));
    st.attesa.lock().unwrap().remove(&id);
    match r {
        Ok(json) => rispondi(req, 200, &json),
        Err(_) => rispondi(req, 504, r#"{"errore":"Il gestionale non ha risposto in tempo (forse è bloccato)."}"#),
    }
}

pub fn avvia<R: tauri::Runtime>(app: tauri::AppHandle<R>, st: Arc<Stato>, porta: u16, token: String) -> Result<(), String> {
    if token.len() < 32 { return Err("Codice di collegamento troppo corto.".into()); }
    *st.token.lock().unwrap() = Some(impronta(&token));
    let mut s = st.server.lock().unwrap();
    if let Some((p, _, _)) = s.as_ref() { if *p == porta { return Ok(()); } }
    if let Some((_, srv, stop)) = s.take() { stop.store(true, Ordering::SeqCst); srv.unblock(); }
    let srv = Arc::new(tiny_http::Server::http(("127.0.0.1", porta)).map_err(|e| format!("Porta {porta} non disponibile: {e}"))?);
    let stop = Arc::new(AtomicBool::new(false));
    *s = Some((porta, srv.clone(), stop.clone()));
    let st2 = st.clone();
    std::thread::spawn(move || {
        while !stop.load(Ordering::SeqCst) {
            match srv.recv() {
                Ok(req) => { let (a, s) = (app.clone(), st2.clone()); std::thread::spawn(move || gestisci(a, s, req)); }
                Err(_) => break,
            }
        }
    });
    Ok(())
}

pub fn ferma(st: &Stato) {
    *st.token.lock().unwrap() = None;
    if let Some((_, srv, stop)) = st.server.lock().unwrap().take() { stop.store(true, Ordering::SeqCst); srv.unblock(); }
    st.attesa.lock().unwrap().clear();
}

pub fn risposta(st: &Stato, id: u64, corpo: String) {
    if let Some(tx) = st.attesa.lock().unwrap().remove(&id) { let _ = tx.send(corpo); }
}

#[cfg(test)]
mod prove {
    use super::*;
    use tauri::Listener;

    fn chiama(porta: u16, intest: &[(&str, &str)], corpo: &str) -> (u16, String) {
        let mut r = ureq::post(&format!("http://127.0.0.1:{porta}/strumento"));
        for (k, v) in intest { r = r.set(k, v); }
        match r.send_string(corpo) {
            Ok(x) => (x.status(), x.into_string().unwrap()),
            Err(ureq::Error::Status(c, x)) => (c, x.into_string().unwrap()),
            Err(e) => panic!("{e}"),
        }
    }

    #[test]
    fn canale_protetto() {
        let app = tauri::test::mock_app();
        let st = Arc::new(Stato::default());
        let st2 = st.clone();
        app.listen("mcp-richiesta", move |ev| {
            let v: serde_json::Value = serde_json::from_str(ev.payload()).unwrap();
            risposta(&st2, v["id"].as_u64().unwrap(), format!("{{\"ok\":\"{}\"}}", v["strumento"].as_str().unwrap()));
        });
        let tok = "goi_0123456789abcdef0123456789abcdef0123456789abcdef";
        avvia(app.handle().clone(), st.clone(), 47999, tok.into()).unwrap();
        let auth = format!("Bearer {tok}");
        let (c, b) = chiama(47999, &[("Authorization", &auth)], r#"{"strumento":"riepilogo","argomenti":{}}"#);
        assert_eq!((c, b.as_str()), (200, r#"{"ok":"riepilogo"}"#));
        assert_eq!(chiama(47999, &[("Authorization", "Bearer sbagliato")], r#"{"strumento":"riepilogo"}"#).0, 401);
        assert_eq!(chiama(47999, &[], r#"{"strumento":"riepilogo"}"#).0, 401);
        assert_eq!(chiama(47999, &[("Authorization", &auth), ("Origin", "https://sito.example")], r#"{"strumento":"x"}"#).0, 403);
        assert_eq!(chiama(47999, &[("Authorization", &auth), ("Host", "evil.example:47999")], r#"{"strumento":"x"}"#).0, 403);
        ferma(&st);
        std::thread::sleep(Duration::from_millis(300));
        let r = ureq::AgentBuilder::new().timeout(Duration::from_secs(3)).build().post("http://127.0.0.1:47999/strumento").set("Authorization", &auth).send_string("{}");
        assert!(r.is_err(), "dopo ferma non deve rispondere");
    }
}
