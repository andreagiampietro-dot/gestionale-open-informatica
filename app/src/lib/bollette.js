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
export async function salvaFornitori(elenco) {
  await ricordaNomi(fornitori().flatMap((f) => [cartellaFornitore(f), pulisci(f.nome)]))
  const pulito = elenco.filter((f) => f.nome?.trim() && f.cerca?.trim())
    .map((f) => ({ nome: f.nome.trim(), cerca: f.cerca.trim(), attivo: !!f.attivo, nota: f.nota?.trim() || '', cartella: f.cartella?.trim() || '' }))
  return salvaImpostazione('bollette_fornitori', JSON.stringify(pulito))
}

/** Primo e ultimo giorno di un trimestre (q = 1..4). */
/** Nome della sottocartella di un fornitore (personalizzabile, altrimenti il nome). */
export const cartellaFornitore = (f) => pulisci(f?.cartella || f?.nome || 'Altro')
const fornitorePerNome = (nome) => fornitori().find((f) => f.nome === nome)

/** Trimestre proposto all'apertura: nei primi 45 giorni di un trimestre quello appena chiuso (es. a gennaio il 4° dell'anno prima). */
export function trimestreProposto(oggi = new Date()) {
  let anno = oggi.getFullYear()
  let q = Math.floor(oggi.getMonth() / 3) + 1
  const inizio = new Date(anno, (q - 1) * 3, 1)
  if ((oggi - inizio) / 86400000 < 45) { q -= 1; if (q === 0) { q = 4; anno -= 1 } }
  return { anno, q }
}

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
  // limiti in secondi dalla mezzanotte italiana (con le date semplici Gmail usa il fuso del Pacifico
  // e sposterebbe di qualche ora le email arrivate a cavallo del trimestre)
  const ts = (d) => Math.floor(new Date(d + 'T00:00:00').getTime() / 1000)
  return `${base} after:${ts(p.dal) - 1} before:${ts(p.dopo)} -in:chats`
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
/** Intervallo libero (date AAAA-MM-GG comprese). */
export function periodoLibero(dal, al) {
  const d = new Date(al + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + 1)
  return { dal, al, dopo: d.toISOString().slice(0, 10) }
}

/** Trimestre di una data AAAA-MM-GG. */
export function trimestreDi(data) {
  return { anno: Number(data.slice(0, 4)), q: Math.floor((Number(data.slice(5, 7)) - 1) / 3) + 1 }
}

/** Trimestri toccati da un periodo, in ordine. */
export function trimestriDel(p) {
  const out = []
  let { anno, q } = trimestreDi(p.dal)
  const fine = trimestreDi(p.al)
  while (anno < fine.anno || (anno === fine.anno && q <= fine.q)) {
    out.push({ anno, q })
    if (++q > 4) { q = 1; anno++ }
    if (out.length > 200) break
  }
  return out
}

/** Cerca per trimestre (anno, q) oppure per periodo libero (anno = { dal, al, dopo }, q = null). */
export async function cercaBollette(anno, q, avanzamento = () => {}) {
  const c = await credenzialiGmail()
  if (!c?.refresh_token) throw new Error('Collega prima la casella di posta (riquadro qui sotto).')
  const libero = typeof anno === 'object'
  const p = libero ? anno : periodo(anno, q)
  if (libero) { anno = null; q = null }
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
  return { periodo: p, anno, q, libero, trimestri: trimestriDel(p), righe, errori }
}

export const pulisci = (s) => String(s).replace(/[\\/:*?"<>|\r\n]+/g, ' ').replace(/\s+/g, ' ').trim()

/** Salva i PDF delle righe scelte in <cartella>/<anno>-T<q>/<fornitore>/<data> - <nome>.pdf. Restituisce il numero di file. */
/** Percorso in cui va salvato ciascun PDF di una riga: <cartella>/<anno>-T<q>/<cartella fornitore>/<data> - <nome>.pdf */
export function percorsiPdf(risultato, r, cartella, destDi = null) {
  const sep = cartella.includes('\\') ? '\\' : '/'
  const usati = new Set()
  return r.pdf.map((a) => {
    // trimestre di invio: scelto da Andrea (per la singola bolletta o per tutte), altrimenti quello cercato
    const t = destDi?.(r, a) || (risultato.libero ? trimestreDi(r.data) : risultato)
    const dir = [cartella.replace(/[\\/]+$/, ''), `${t.anno}-T${t.q}`, cartellaFornitore(fornitorePerNome(r.fornitore) || { nome: r.fornitore })].join(sep)
    let nome = `${r.data} - ${pulisci(a.nome)}`
    if (!/\.pdf$/i.test(nome)) nome += '.pdf'
    let p = dir + sep + nome
    for (let k = 2; usati.has(p.toLowerCase()); k++) p = dir + sep + nome.replace(/\.pdf$/i, ` (${k}).pdf`)
    usati.add(p.toLowerCase())
    return p
  })
}

/** Salva i PDF scelti (righe intere o un solo allegato). I file già presenti con lo stesso nome non vengono riscaricati. */
export async function salvaPdf(risultato, scelte, cartella, giaSalvati = new Set(), soloAllegato = null, destDi = null, salta = () => false) {
  const c = await credenzialiGmail()
  const voci = []
  const trimestri = new Set()
  let saltati = 0
  for (const r of scelte) {
    const percorsi = percorsiPdf(risultato, r, cartella, destDi)
    r.pdf.forEach((a, i) => {
      if (soloAllegato && a !== soloAllegato) return
      if (giaSalvati.has(percorsi[i].toLowerCase())) return
      if (!soloAllegato && salta(r, a)) { saltati++; return }
      voci.push({ message_id: r.id, attachment_id: a.attachment_id, percorso: percorsi[i] })
      const sep = cartella.includes('\\') ? '\\' : '/'
      trimestri.add(percorsi[i].slice(cartella.replace(/[\\/]+$/, '').length + 1).split(sep)[0])
    })
  }
  const dir = [...trimestri].sort().join(', ')
  if (!voci.length) return { n: 0, cartella: dir, trimestri: [], saltati }
  const n = await invoke('gmail_salva', { credenziali: c, voci })
  return { n, cartella: dir, trimestri: [...trimestri], saltati }
}

/** Crea subito le sottocartelle del trimestre: una per fornitore attivo e una per ogni voce aggiunta a mano. */
export async function preparaCartelle(cartella, anno, q) {
  if (!cartella) return 0
  const nomi = [...fornitori().filter((f) => f.attivo).map(cartellaFornitore), ...vociManuali().map(pulisci)]
  return invoke('crea_cartelle', { base: cartellaTrimestre(cartella, anno, q), nomi: [...new Set(nomi)] })
}

/** Nome cartella di un fornitore cambiato: sposta i file già salvati in tutti i trimestri. */
export async function rinominaCartellaFornitore(cartella, vecchio, nuovo) {
  if (!cartella || !vecchio || vecchio === nuovo) return 0
  return invoke('rinomina_sottocartella', { base: cartella, vecchio, nuovo })
}

/** Anteprima: byte del PDF allegato (dalla posta) o di un file della cartella. Restituisce un URL blob. */
export async function urlAnteprimaAllegato(r, a) {
  const c = await credenzialiGmail()
  const b = await invoke('gmail_anteprima', { credenziali: c, messageId: r.id, attachmentId: a.attachment_id })
  return URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))
}
export async function urlAnteprimaFile(percorso, cartella) {
  const b = await invoke('leggi_file_bollette', { percorso, radice: cartella })
  const est = percorso.split('.').pop().toLowerCase()
  const tipo = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', txt: 'text/plain' }[est] || 'application/octet-stream'
  return URL.createObjectURL(new Blob([b], { type: tipo }))
}
export const anteprimaPossibile = (nome) => /\.(pdf|png|jpe?g|txt)$/i.test(nome)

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
export async function salvaVociManuali(v) {
  await ricordaNomi([...vociManuali().map(pulisci), ...v.map(pulisci)])
  return salvaImpostazione('bollette_voci', JSON.stringify([...new Set(v.map((x) => x.trim()).filter(Boolean))]))
}
/** Nomi di sottocartella usati dal gestionale (voci e fornitori, anche quelli poi tolti): servono per togliere le cartelle vuote. */
export function nomiUsati() {
  try { const v = JSON.parse(impostazione('bollette_nomi_usati') || '[]'); return Array.isArray(v) ? v : [] } catch { return [] }
}
export async function ricordaNomi(nomi) {
  const v = [...new Set([...nomiUsati(), ...nomi.filter(Boolean)])]
  if (v.length !== nomiUsati().length) await salvaImpostazione('bollette_nomi_usati', JSON.stringify(v))
}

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

/** Tutti i file salvati nelle cartelle <anno>-T<q> (per segnalare una bolletta già salvata in un altro trimestre). */
export const elencaTutti = (cartella) => (cartella ? invoke('elenca_trimestri', { radice: cartella }) : Promise.resolve([]))

/** Sposta un file salvato nella cartella <anno>-T<q>\\<voce> di un altro trimestre. */
export function spostaInTrimestre(cartella, percorso, anno, q, voce) {
  const base = cartellaTrimestre(cartella, anno, q)
  const sep = base.includes('\\') ? '\\' : '/'
  return invoke('sposta_file', { percorso, cartella: voce ? base + sep + voce : base, radice: cartella })
}

/** Nome del pacchetto ZIP di un trimestre ("2026-T4 documenti per la commercialista.zip"), accanto alla cartella. */
export const nomeZip = (t) => `${t} documenti per la commercialista.zip`

/** Trimestri il cui ZIP esiste già ma è stato creato prima di un cambiamento: va ricreato. */
export function zipDaRifare() {
  try { return JSON.parse(impostazione('bollette_zip_da_rifare') || '[]') } catch { return [] }
}
export async function segnaZipDaRifare(cartella, trimestri) {
  if (!cartella || !trimestri.length) return zipDaRifare()
  const radice = await invoke('elenca_cartella', { cartella }).catch(() => [])
  const esistenti = new Set(radice.filter((f) => !f.voce).map((f) => f.nome.toLowerCase()))
  const v = new Set(zipDaRifare())
  for (const t of trimestri) if (esistenti.has(nomeZip(t).toLowerCase())) v.add(t)
  const out = [...v].sort()
  await salvaImpostazione('bollette_zip_da_rifare', JSON.stringify(out))
  return out
}
export async function zipRifatto(t) {
  const out = zipDaRifare().filter((x) => x !== t)
  await salvaImpostazione('bollette_zip_da_rifare', JSON.stringify(out))
  return out
}

/** Toglie le sottocartelle vuote create dal gestionale: nello ZIP e sul PC restano solo quelle con dei file. */
export function togliCartelleVuote(cartella) {
  if (!cartella) return Promise.resolve(0)
  // anche i nomi tolti dall'elenco nel frattempo (le cartelle vuote create dalla 0.3.2 restavano orfane)
  const nomi = [...fornitori().map(cartellaFornitore), ...fornitori().map((f) => pulisci(f.nome)), ...vociManuali().map(pulisci),
    ...FORNITORI_PREDEFINITI.map((f) => pulisci(f.nome)), ...VOCI_PREDEFINITE.map(pulisci), ...nomiUsati()]
  return invoke('togli_cartelle_vuote', { radice: cartella, nomi: [...new Set(nomi)] })
}

// --- email per la commercialista (bozza da aprire nel programma di posta: il gestionale non spedisce niente)
export const EMAIL_PREDEFINITA = {
  a: 'd.ballesio@studioballesio.com',
  apertura: 'Buongiorno Daniela,\nin allegato trovi i documenti del {trimestre}.',
  chiusura: 'Cordiali saluti\nAndrea Giampietro\nOpen Informatica',
}
export function impostazioniEmail() {
  try { return { ...EMAIL_PREDEFINITA, ...JSON.parse(impostazione('bollette_email') || '{}') } } catch { return { ...EMAIL_PREDEFINITA } }
}
export const salvaImpostazioniEmail = (v) => salvaImpostazione('bollette_email', JSON.stringify({ a: v.a, apertura: v.apertura, chiusura: v.chiusura }))

/** Testo dell'email: apertura, elenco dei file per utenza, righe libere, chiusura. Solo quello che c'è davvero nello ZIP. */
export function testoEmail({ apertura, chiusura, righe }, contenuto, anno, q, nomeFileZip) {
  const tr = `${q}° trimestre ${anno}`
  const per = new Map()
  for (const f of contenuto) { const v = f.voce || 'Altri documenti'; if (!per.has(v)) per.set(v, []); per.get(v).push(f.nome) }
  const elenco = [...per.entries()].map(([v, nomi]) => `- ${v} (${nomi.length}): ${nomi.join('; ')}`)
  const extra = String(righe || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => (x.startsWith('-') ? x : '- ' + x))
  return [
    apertura.replaceAll('{trimestre}', tr),
    '',
    `Nel pacchetto allegato (${nomeFileZip}), ${contenuto.length} file:`,
    ...elenco,
    ...(extra.length ? ['', 'Inoltre:', ...extra] : []),
    '',
    chiusura,
  ].join('\n')
}
export async function creaBozzaEmail(cartella, anno, q, da, a, oggetto, testo, zipPercorso) {
  const sep = cartella.includes('\\') ? '\\' : '/'
  const percorso = cartella.replace(/[\\/]+$/, '') + sep + `${anno}-T${q} email per la commercialista.eml`
  await invoke('crea_eml', { percorso, da, a, oggetto, testo, allegato: zipPercorso || null })
  await invoke('apri_percorso', { percorso, radice: cartella })
  return percorso
}

/** Apre in Outlook classico un nuovo messaggio (solo mostrato, mai inviato). Se Outlook classico non c'è ripiega sul file .eml. */
export async function apriEmailOutlook(cartella, anno, q, da, a, oggetto, testo, zipPercorso) {
  try {
    const conto = await invoke('outlook_nuova_email', { da, a, oggetto, testo: testo.replace(/\r?\n/g, '\r\n'), allegato: zipPercorso || null })
    return { modo: 'outlook', conto }
  } catch (e) {
    if (!String(e).includes('NO_OUTLOOK')) throw e
    const percorso = await creaBozzaEmail(cartella, anno, q, da, a, oggetto, testo, zipPercorso)
    return { modo: 'eml', percorso }
  }
}
export const mostraInCartella = (percorso, cartella) => invoke('mostra_in_cartella', { percorso, radice: cartella })
