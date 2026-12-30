// Bollette e utenze nella posta: per un trimestre cerca nella casella Gmail le email dei fornitori
// e ne elenca i PDF allegati; su richiesta li salva in cartelle per trimestre e fornitore.
// Funziona solo nell'app Windows (accesso a Gmail in sola lettura, credenziali cifrate sul PC).
import { impostazione, salvaImpostazione, segretoLocale, salvaSegretoLocale } from './dati.js'

export const FORNITORI_PREDEFINITI = [
  { nome: 'Edison', cerca: 'fatturazione@edisonenergia.it', attivo: true, nota: '' },
  { nome: 'TIM', cerca: 'servizioclienti@telecomitalia.it', attivo: true, nota: '' },
  { nome: 'Plenitude', cerca: 'fatture@app.es.eniplenitude.com', attivo: true,
    nota: 'Plenitude indica come fattura valida l\'XML ricevuto via SdI: il PDF può essere una copia.' },
  { nome: 'WindTre', cerca: 'contotelefonico@fatturazione.windtre.it', attivo: false, nota: 'Arriva già come fattura elettronica.' },
  { nome: 'Aruba', cerca: 'comunicazioni@staff.aruba.it', attivo: false, nota: '' },
  { nome: 'Google Workspace', cerca: 'payments-noreply@google.com', attivo: false, nota: '' },
]

export function fornitori() {
  try {
    const v = JSON.parse(impostazione('bollette_fornitori') || 'null')
    if (Array.isArray(v) && v.length) return v
  } catch { /* elenco non valido: si usa quello predefinito */ }
  return FORNITORI_PREDEFINITI.map((f) => ({ ...f }))
}
export function salvaFornitori(elenco) {
  const pulito = elenco.filter((f) => f.nome?.trim() && f.cerca?.trim())
    .map((f) => ({ nome: f.nome.trim(), cerca: f.cerca.trim(), attivo: !!f.attivo, nota: f.nota?.trim() || '' }))
  return salvaImpostazione('bollette_fornitori', JSON.stringify(pulito))
}

/** Primo e ultimo giorno di un trimestre (q = 1..4). */
export function periodo(anno, q) {
  const m = (q - 1) * 3
  const dal = new Date(Date.UTC(anno, m, 1))
  const dopo = new Date(Date.UTC(anno, m + 3, 1))
  const al = new Date(dopo - 86400000)
  const iso = (d) => d.toISOString().slice(0, 10)
  return { dal: iso(dal), al: iso(al), dopo: iso(dopo) }
}

/**
 * Ricerca Gmail per un fornitore. Un indirizzo semplice trova sia le email inviate da lì sia quelle
 * inoltrate da altri (l'indirizzo compare nel testo); altrimenti si usa la ricerca scritta così com'è.
 */
export function ricercaGmail(f, p) {
  const c = f.cerca.trim()
  const base = /^[^\s@]+@[^\s@]+$/.test(c) ? `{from:${c} "${c}"}` : `(${c})`
  const g = (d) => d.replaceAll('-', '/')
  return `${base} after:${g(p.dal)} before:${g(p.dopo)} -in:chats`
}

// --- collegamento alla casella
export async function credenzialiGmail() {
  const v = await segretoLocale('gmail')
  return v ? JSON.parse(v) : null
}
export async function salvaCredenzialiGmail(c) {
  await salvaSegretoLocale('gmail', c ? JSON.stringify(c) : null)
}

async function invoke(cmd, args) {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke(cmd, args)
}

/** Apre il browser sul consenso Google (sola lettura) e salva il collegamento cifrato sul PC. */
export async function collegaGmail(client_id, client_secret) {
  const credenziali = { client_id: client_id.trim(), client_secret: client_secret.trim() }
  const r = await invoke('gmail_collega', { credenziali })
  const c = { ...credenziali, refresh_token: r.refresh_token, email: r.email, collegata_il: new Date().toISOString().slice(0, 10) }
  await salvaCredenzialiGmail(c)
  return c
}

/**
 * Cerca le bollette del trimestre per tutti i fornitori attivi.
 * Restituisce { periodo, righe: [{ fornitore, nota, id, data, mittente, oggetto, anteprima, pdf: [...], altri: [...] }], errori }.
 */
export async function cercaBollette(anno, q, avanzamento = () => {}) {
  const c = await credenzialiGmail()
  if (!c?.refresh_token) throw new Error('Collega prima la casella di posta (riquadro qui sotto).')
  const p = periodo(anno, q)
  const visti = new Set()
  const righe = []
  const errori = []
  const attivi = fornitori().filter((f) => f.attivo)
  for (const [i, f] of attivi.entries()) {
    avanzamento(`${f.nome} (${i + 1}/${attivi.length})…`)
    try {
      const messaggi = await invoke('gmail_cerca', { credenziali: c, query: ricercaGmail(f, p), massimo: 200 })
      for (const m of messaggi) {
        if (visti.has(m.id)) continue
        visti.add(m.id)
        righe.push({ fornitore: f.nome, nota: f.nota, ...m,
          pdf: m.allegati.filter((a) => a.pdf), altri: m.allegati.filter((a) => !a.pdf) })
      }
    } catch (e) {
      errori.push(`${f.nome}: ${e?.message || e}`)
      if (String(e).includes('ricollega')) break
    }
  }
  righe.sort((a, b) => a.fornitore.localeCompare(b.fornitore) || a.data.localeCompare(b.data))
  return { periodo: p, anno, q, righe, errori }
}

export const pulisci = (s) => String(s).replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Salva i PDF delle righe scelte in <cartella>/<anno>-T<q>/<fornitore>/<data> - <nome>.pdf. Restituisce il numero di file. */
export async function salvaPdf(risultato, scelte, cartella) {
  const c = await credenzialiGmail()
  const sep = cartella.includes('\\') ? '\\' : '/'
  const usati = new Set()
  const voci = []
  for (const r of scelte) {
    for (const a of r.pdf) {
      let nome = `${r.data} - ${pulisci(a.nome)}`
      if (!/\.pdf$/i.test(nome)) nome += '.pdf'
      const dir = [cartella.replace(/[\\/]+$/, ''), `${risultato.anno}-T${risultato.q}`, pulisci(r.fornitore)].join(sep)
      let percorso = dir + sep + nome
      for (let k = 2; usati.has(percorso.toLowerCase()); k++) percorso = dir + sep + nome.replace(/\.pdf$/i, ` (${k}).pdf`)
      usati.add(percorso.toLowerCase())
      voci.push({ message_id: r.id, attachment_id: a.attachment_id, percorso })
    }
  }
  if (!voci.length) return { n: 0, cartella }
  const n = await invoke('gmail_salva', { credenziali: c, voci })
  return { n, cartella: [cartella.replace(/[\\/]+$/, ''), `${risultato.anno}-T${risultato.q}`].join(sep) }
}

export async function scegliCartella(attuale) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ directory: true, multiple: false, defaultPath: attuale || undefined, title: 'Cartella dove salvare le bollette' })
}
export const cartellaBollette = () => impostazione('bollette_cartella') || ''
export const salvaCartellaBollette = (v) => salvaImpostazione('bollette_cartella', v)

/** Estrae il PDF allegato e lo apre subito, senza aprire l'email. */
export async function apriPdf(r, a) {
  const c = await credenzialiGmail()
  await invoke('gmail_apri_pdf', { credenziali: c, messageId: r.id, attachmentId: a.attachment_id, nome: `${r.data} ${r.fornitore} - ${a.nome}` })
}

// --- documenti aggiunti a mano (TARI, SMAT, assicurazioni, bollo…): finiscono nella stessa cartella del trimestre
export const VOCI_PREDEFINITE = ['TARI', 'SMAT', 'Assicurazione auto', 'Assicurazione casa', 'Bollo autocarro', 'Nota spese autocarro']
export function vociManuali() {
  try {
    const v = JSON.parse(impostazione('bollette_voci') || 'null')
    if (Array.isArray(v)) return v
  } catch { /* si usa l'elenco iniziale */ }
  return [...VOCI_PREDEFINITE]
}
export const salvaVociManuali = (v) => salvaImpostazione('bollette_voci', JSON.stringify([...new Set(v.map((x) => x.trim()).filter(Boolean))]))

export function cartellaTrimestre(cartella, anno, q) {
  const sep = cartella.includes('\\') ? '\\' : '/'
  return cartella.replace(/[\\/]+$/, '') + sep + `${anno}-T${q}`
}

/** Fa scegliere uno o più file dal PC e li copia in <cartella trimestre>/<voce>/. */
export async function aggiungiDocumenti(cartella, anno, q, voce) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const scelti = await open({ multiple: true, directory: false, title: `Documenti da aggiungere: ${voce}` })
  if (!scelti || (Array.isArray(scelti) && !scelti.length)) return []
  const base = cartellaTrimestre(cartella, anno, q)
  const sep = base.includes('\\') ? '\\' : '/'
  return invoke('copia_file', { sorgenti: Array.isArray(scelti) ? scelti : [scelti], cartella: base + sep + pulisci(voce) })
}
export const elencaTrimestre = (cartella, anno, q) => invoke('elenca_cartella', { cartella: cartellaTrimestre(cartella, anno, q) })
export const apriPercorso = (percorso, cartella) => invoke('apri_percorso', { percorso, radice: cartella })

/** Crea "<anno>-T<q> documenti per la commercialista.zip" accanto alla cartella del trimestre. */
export async function creaZipTrimestre(cartella, anno, q) {
  const dir = cartellaTrimestre(cartella, anno, q)
  const destinazione = `${dir} documenti per la commercialista.zip`
  const n = await invoke('zip_cartella', { cartella: dir, destinazione })
  return { n, destinazione }
}
