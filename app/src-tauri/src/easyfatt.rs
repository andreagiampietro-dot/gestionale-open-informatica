//! Lettura di un archivio Danea Easyfatt (.eft) o di un suo backup (.bef, archivio 7-zip).
//! L'archivio è un database Firebird 2.5: lo apre il motore Firebird "embedded" incluso nell'app,
//! in sola lettura su una copia temporanea. Restituisce le tabelle utili come JSON.
use rsfbclient::{prelude::*, charset, Row, SqlType};
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

const QUERY: &[(&str, &str)] = &[
    ("anagrafiche", r#"SELECT "IDAnagr", "CodAnagr", "Nome", "Indirizzo", "Cap", "Citta", "Prov", "Nazione", "Referente",
        "Tel", "Cell", "Email", "Pec", "CodiceFiscale", "PartitaIva", "Cliente", "Fornitore" FROM "TAnagrafica""#),
    ("documenti", r#"SELECT "IDDoc", "TipoDoc", "IDAnagr", "Data", "NumDoc", "Numeraz", "TotNetto", "TotDoc",
        "Pagam_Saldato", "Pagam_ImportoDaSaldare", "StatoOrdine", "Anagr_Nome", "Anagr_PartitaIva", "Anagr_CodiceFiscale"
        FROM "TDocTestate" WHERE "TipoDoc" IN ('I','N','Q','C','U','V')"#),
    ("righe", r#"SELECT r."IDDocRiga", r."IDDoc", r."CodArticolo", r."Desc", r."Qta", r."ImportoNettoRiga"
        FROM "TDocRighe" r JOIN "TDocTestate" t ON t."IDDoc" = r."IDDoc" WHERE t."TipoDoc" IN ('I','N','Q','C')"#),
    // elenco delle fatture elettroniche inviate e ricevute (Danea non tiene gli XML nell'archivio, solo questi dati)
    ("fatture_elettroniche", r#"SELECT "IDAgyo", "Acq", "Inviata", "TipoDocFE", "NumDoc", "DataDoc", "CodiceFiscale",
        "Nome", "TotDovuto", "Stato", "NomeFile", "IDSdi", "DataRicezione" FROM "TAgyo""#),
];

fn valore(v: &SqlType) -> Value {
    match v {
        SqlType::Null => Value::Null,
        SqlType::Text(s) | SqlType::TextBlob(s) => Value::String(s.trim().to_string()),
        SqlType::Integer(i) => json!(i),
        SqlType::Int128(i) => json!(*i as f64),
        SqlType::Floating(f) => json!(f),
        SqlType::Decimal(d) => json!(d.to_string().parse::<f64>().unwrap_or(0.0)),
        SqlType::Timestamp(t) => Value::String(t.format("%Y-%m-%d").to_string()),
        SqlType::Boolean(b) => json!(if *b { 1 } else { 0 }),
        _ => Value::Null,
    }
}

/// Prepara un file .eft leggibile: se è un .bef lo estrae in una cartella temporanea.
fn prepara(percorso: &Path, tmp: &Path) -> Result<PathBuf, String> {
    std::fs::create_dir_all(tmp).map_err(|e| e.to_string())?;
    let est = percorso.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    if est == "eft" {
        let dest = tmp.join("archivio.eft");
        std::fs::copy(percorso, &dest).map_err(|e| format!("Impossibile copiare l'archivio: {e}"))?;
        return Ok(dest);
    }
    sevenz_rust2::decompress_file(percorso, tmp)
        .map_err(|e| format!("Il file non è un backup Easyfatt valido: {e}"))?;
    for voce in std::fs::read_dir(tmp).map_err(|e| e.to_string())? {
        let p = voce.map_err(|e| e.to_string())?.path();
        if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("eft")) == Some(true) {
            return Ok(p);
        }
    }
    Err("Nel backup non c'è nessun archivio .eft.".into())
}

/// Legge l'archivio. `lib_firebird`: percorso di fbembed (dll/so) incluso nell'app.
pub fn leggi(percorso: &Path, lib_firebird: &Path, tmp: &Path) -> Result<Value, String> {
    let _ = std::fs::remove_dir_all(tmp);
    let eft = prepara(percorso, tmp)?;
    if let Some(dir) = lib_firebird.parent() {
        // il motore cerca firebird.msg e security2.fdb nella sua radice (su Windows è la cartella della dll,
        // su Linux la cartella sopra lib/); il file di lock va nella cartella temporanea
        let radice = if dir.join("firebird.msg").exists() {
            dir.to_path_buf()
        } else {
            dir.parent().unwrap_or(dir).to_path_buf()
        };
        std::env::set_var("FIREBIRD", radice);
        std::env::set_var("FIREBIRD_LOCK", tmp);
    }
    let mut con = rsfbclient::builder_native()
        .with_dyn_load(lib_firebird.to_string_lossy().to_string())
        .with_embedded()
        .db_name(eft.to_string_lossy().to_string())
        .user("SYSDBA")
        .charset(charset::WIN_1252)
        .connect()
        .map_err(|e| format!("Impossibile aprire l'archivio Easyfatt: {e}"))?;

    let mut out = Map::new();
    for (nome, sql) in QUERY {
        let righe: Vec<Row> = con.query(sql, ()).map_err(|e| format!("Errore leggendo {nome}: {e}"))?;
        let elenco: Vec<Value> = righe
            .iter()
            .map(|r| {
                let mut o = Map::new();
                for c in &r.cols {
                    o.insert(c.name.to_string(), valore(&c.value));
                }
                Value::Object(o)
            })
            .collect();
        out.insert((*nome).to_string(), Value::Array(elenco));
    }
    drop(con);
    let _ = std::fs::remove_dir_all(tmp);
    Ok(Value::Object(out))
}
