// Prova da riga di comando: cargo run --example prova_easyfatt -- <file.bef> <libfbembed> [uscita.json]
#[path = "../src/easyfatt.rs"]
mod easyfatt;
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let v = easyfatt::leggi(a[1].as_ref(), a[2].as_ref(), &std::env::temp_dir().join("prova-easyfatt")).unwrap();
    for (k, x) in v.as_object().unwrap() {
        println!("{k}: {} righe", x.as_array().unwrap().len());
    }
    if let Some(f) = a.get(3) {
        std::fs::write(f, serde_json::to_string(&v).unwrap()).unwrap();
    }
}
