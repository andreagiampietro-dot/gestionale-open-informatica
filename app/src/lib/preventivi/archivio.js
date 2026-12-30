// Archivio dei preventivi: bozze, revisioni, file, invio per email, listino, unione dei clienti.
import { righe, cliente, perCliente, salva, salvaMolte, elimina, uuid, idStabile, impostazione, salvaImpostazione, metaLocale, scriviMetaLocale, stato } from '../dati.js'
import { desktop } from '../piattaforma.js'
import { oggi } from '../costanti.js'
import { unisciCodici, unisciProvenienza } from '../clienti-unione.js'
import { datiVuoti, destinatarioDa, leggiDati, totali, controlla, prossimoNumero, leggiNumero, conRevisione, percorsiFile, righeGestionale, conLink, totaleVoce,
  eOpzione, piuGiorni, num, voceVuota, STANDARD, MAX_DATI, NOME_TIPO } from './modello.js'

const invoke = async (c, a) => (await import('@tauri-apps/api/core')).invoke(c, a)
const json = (v, d) => { try { return JSON.parse(v) ?? d } catch { return d } }
export const AZIENDE = ['Open Informatica', 'Man Evotech']

// --- bozze
export async function creaBozza({ cliente_id, fonte, oggetto = '', servizio = '' }) {
  const c = cliente(cliente_id)
  const d = datiVuoti(fonte, c)
  d.oggetto = oggetto || servizio
  if (servizio) {
    const l = listino(fonte).find((x) => x.titolo.toLowerCase() === servizio.toLowerCase())
    const s = righe('catalogo').find((x) => x.servizio === servizio)
    d.sezioni.push({ id: uuid(), titolo: servizio, testo: s?.descrizione ? s.descrizione : '', nota: '', voci: [l ? voceDaListino(l) : voceVuota(uuid(), { descrizione: servizio })] })
  }
  return salva('preventivi', { cliente_id, fonte, numero: null, data: oggi(), data_scadenza: piuGiorni(oggi(), 30), descrizione: d.oggetto || 'Nuovo preventivo', stato: 'Bozza',
    fatturato: 0, totale: 0, revisione: 0, dati: JSON.stringify(d) })
}

/** Salva il contenuto: aggiorna totale, descrizione e righe riassuntive (usate da elenchi, Excel e Claude Desktop). */
export async function salvaBozza(p, d) {
  const attuale = stato.tabelle.preventivi[p.id]
  if (attuale?.inviato_il) throw new Error('Questa revisione è già stata inviata: crea una nuova revisione per modificarla.')
  const testo = JSON.stringify(d)
  if (testo.length > MAX_DATI) throw new Error('Il preventivo è troppo lungo: accorcia i testi o dividilo in due.')
  const { c, ...riga } = p
  void c
  const r = await salva('preventivi', { ...riga, descrizione: d.oggetto || 'Nuovo preventivo', totale: totali(d).primo_anno, data_scadenza: piuGiorni(p.data, num(d.validita) || 30), dati: testo })
  const nuove = d.sezioni.flatMap((s) => s.voci.map((v) => ({ titolo: `${eOpzione(v.tipo) ? '(Opzione) ' : ''}${v.descrizione}`.slice(0, 250), descrizione: `${s.titolo} · ${NOME_TIPO[v.tipo]}`, quantita: num(v.qta),
    totale: eOpzione(v.tipo) ? 0 : totaleVoce(v) * (v.tipo === 'mensile' ? 12 : 1) })))
  const vecchie = righe('preventivi_linee').filter((l) => l.preventivo_id === p.id).sort((a, b) => (a.ordine || 0) - (b.ordine || 0))
  const daSalvare = []
  nuove.forEach((n, i) => {
    const v = vecchie[i]
    if (!v || v.titolo !== n.titolo || v.descrizione !== n.descrizione || Number(v.quantita) !== n.quantita || Number(v.totale) !== n.totale) daSalvare.push({ ...(v || { preventivo_id: p.id }), ...n, ordine: i + 1 })
  })
  for (const v of vecchie.slice(nuove.length)) daSalvare.push({ ...v, deleted: 1 })
  if (daSalvare.length) await salvaMolte('preventivi_linee', daSalvare)
  return r
}

export async function duplica(p) {
  const d = structuredClone(leggiDati(p))
  if (!d) throw new Error('Si può duplicare solo un preventivo preparato nel gestionale.')
  return salva('preventivi', { cliente_id: p.cliente_id, fonte: p.fonte, numero: null, data: oggi(), data_scadenza: piuGiorni(oggi(), num(d.validita) || 30), descrizione: p.descrizione,
    stato: 'Bozza', fatturato: 0, totale: p.totale, revisione: 0, dati: JSON.stringify(d) })
}

// --- numeri
export const prossimoOpen = (data) => prossimoNumero(righe('preventivi'), Number(String(data || oggi()).slice(0, 4)))
/** Altro preventivo della stessa azienda con lo stesso numero e anno (di un altro cliente o di un'altra offerta). */
export function numeroGiaUsato(p) {
  const n = leggiNumero(p.numero)
  if (!n) return null
  return righe('preventivi').find((x) => {
    if (x.id === p.id || x.fonte !== p.fonte || /^ordine/i.test(x.numero || '')) return false
    if (x.fonte === 'Open Informatica' && x.id_esterno && !x.dati) return false // Danea ha una numerazione sua
    const y = numeroEsterno(x.numero, x.data)
    return y && y.n === n.n && y.anno === n.anno
  }) || null
}
/** Numeri come li scrivono Danea e il gestionale Man: "106/2026", "080/2026 Rev.1", "012/2021 (001 Rev. 001)". */
export function numeroEsterno(s, data) {
  const m = /^\s*0*(\d{1,4})\s*(?:[-/]\s*(\d{4}))?(.*)$/.exec(String(s ?? ''))
  if (!m) return null
  const anno = Number(m[2] || String(data || '').slice(0, 4))
  return anno ? { n: Number(m[1]), anno, rev: Number(/rev\D{0,3}0*(\d+)/i.exec(m[3])?.[1] || 0) } : null
}

// --- cartella dei file: diversa per ogni PC, quindi resta nella configurazione locale
export const cartellaPreventivi = async () => (desktop ? (await metaLocale('preventivi_cartella')) || '' : '')
export async function scegliCartellaPreventivi() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const c = await open({ directory: true, multiple: false, title: 'Cartella dove salvare i preventivi' })
  if (c) await scriviMetaLocale('preventivi_cartella', c)
  return c
}
async function radice() {
  const c = await cartellaPreventivi()
  if (!c) throw new Error('Scegli prima la cartella dei preventivi (pulsante "Cartella…" nella pagina Preventivi).')
  return c
}

// --- revisioni e file
export const revisioni = (pid) => righe('preventivi_revisioni').filter((r) => r.preventivo_id === pid).sort((a, b) => (b.revisione || 0) - (a.revisione || 0))
  .map((r) => ({ ...r, file: json(r.file, []) }))
async function salvaRevisione(p, cambia) {
  const id = await idStabile('revisione', p.id, String(p.revisione || 0))
  const prima = stato.tabelle.preventivi_revisioni[id]
  return salva('preventivi_revisioni', { id, preventivo_id: p.id, revisione: p.revisione || 0, creato_il: prima?.creato_il || oggi(), totale: p.totale, dati: p.dati, ...cambia, deleted: 0 })
}
const fileDi = (p) => revisioni(p.id).find((r) => (r.revisione || 0) === (p.revisione || 0))?.file || []
const bytesModello = async (nome) => {
  const url = { open: new URL('../../assets/modelli/open.docx', import.meta.url), man: new URL('../../assets/modelli/man.docx', import.meta.url), interno: new URL('../../assets/modelli/interno.docx', import.meta.url) }[nome]
  const r = await fetch(url)
  if (!r.ok) throw new Error('Modello Word non trovato.')
  return new Uint8Array(await r.arrayBuffer())
}
const generatore = () => import('./docx.js')
async function docxCliente(p, d, pagine) {
  const g = await generatore()
  return g.docxPreventivo({ numero: p.numero || `XXX-${String(p.data).slice(0, 4)}`, revisione: p.revisione || 0, data: p.data, pagine }, d, p.fonte, await bytesModello(p.fonte === 'Man Evotech' ? 'man' : 'open'))
}
const SENZA_WORD = 'NO_CONVERTITORE'

/** Anteprima del PDF, senza salvare niente e senza assegnare il numero. Restituisce un indirizzo per la finestra. */
export async function anteprima(p, d) {
  const dati = await docxCliente(p, d)
  try {
    const b = await invoke('preventivo_anteprima', { dati: Array.from(dati) })
    return URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))
  } catch (e) {
    if (String(e).includes(SENZA_WORD)) throw new Error('Per l’anteprima e il PDF serve Microsoft Word (o LibreOffice) su questo PC: non l’ho trovato. Puoi comunque creare il file Word.')
    throw new Error(String(e?.message || e))
  }
}

/**
 * Crea i file della revisione attuale: preventivo Word e PDF; per Man Evotech anche righe gestionale e, se servono, link acquisto.
 * Non sovrascrive mai file che non ha creato lui. Restituisce { p, file, avvisi }.
 */
export async function creaFile(p, d) {
  if (stato.tabelle.preventivi[p.id]?.inviato_il) throw new Error('Questa revisione è già stata inviata: i suoi file non si toccano. Crea una nuova revisione.')
  if (!desktop) throw new Error('I file si creano dall’app Windows. Dal web puoi scaricare il Word.')
  const base = await radice()
  if (p.fonte === 'Open Informatica' && !p.numero) p = { ...p, numero: prossimoOpen(p.data) }
  const { blocchi } = controlla(p, d, p.fonte)
  if (blocchi.length) throw new Error(blocchi.join('\n'))
  const doppio = numeroGiaUsato(p)
  if (doppio && doppio.cliente_id !== p.cliente_id) throw new Error(`Il numero ${p.numero} è già usato per ${cliente(doppio.cliente_id)?.ragione_sociale || 'un altro cliente'} (${doppio.descrizione}).`)
  p = await salvaBozza(p, d) // il numero si registra prima dei file: due preventivi non possono prendere lo stesso
  const nomi = percorsiFile(p, d, p.fonte)
  // la cartella resta la stessa anche se poi cambiano oggetto o cliente
  const gia = revisioni(p.id).flatMap((r) => r.file).find((f) => f.tipo !== 'allegato')
  const dir = gia ? gia.rel.split('/').slice(0, -1).join('/') : nomi.cartella.join('/')
  const g = await generatore()
  const interno = await bytesModello('interno')
  const prec = fileDi(p)
  const miei = new Set(prec.map((f) => f.rel))
  const file = [], avvisi = []
  const crea = async (tipo, nome, fai) => {
    const rel = `${dir}/${nome}.docx`, pdf = `${dir}/${nome}.pdf`
    const scrivi = (b, si) => invoke('preventivo_scrivi', { radice: base, relativo: rel, dati: Array.from(b), sostituisci: si })
    await scrivi(await fai(), miei.has(rel))
    file.push({ tipo: tipo + '_word', rel })
    await salvaRevisione(p, { file: JSON.stringify([...prec.filter((f) => !file.some((x) => x.rel === f.rel)), ...file]) })
    try {
      const r = await invoke('preventivo_pdf', { radice: base, relativo: rel, relativoPdf: pdf, sostituisci: miei.has(pdf) })
      file.push({ tipo: tipo + '_pdf', rel: pdf })
      if (r.motore !== 'word' && r.pagine) await scrivi(await fai(r.pagine), true) // Word aggiorna da solo il numero di pagine, LibreOffice no
      return r.pagine
    } catch (e) {
      const t = String(e?.message || e)
      const m = t.includes(SENZA_WORD) ? 'PDF non creato: su questo PC non trovo Microsoft Word né LibreOffice. Il file Word c’è.' : `PDF non creato (${nome}): ${t}`
      if (!avvisi.includes(m)) avvisi.push(m)
      return 0
    }
  }
  await crea('preventivo', nomi.preventivo, (n) => docxCliente(p, d, n))
  if (p.fonte === 'Man Evotech') await crea('righe', nomi.righe, () => g.docxRighe({ ...p, revisione: p.revisione || 0 }, d, interno))
  if (conLink(d).length) await crea('link', nomi.link, () => g.docxLink({ ...p, revisione: p.revisione || 0 }, d, interno))
  // i file di un tentativo precedente con un altro nome restano elencati come superati: li elimina Andrea
  const vecchi = prec.filter((f) => !file.some((y) => y.rel === f.rel)).map((f) => (f.tipo === 'allegato' ? f : { ...f, tipo: 'superato' }))
  await salvaRevisione(p, { file: JSON.stringify([...file, ...vecchi]) })
  return { p, file, avvisi }
}

/** Versione web: solo il Word del preventivo, scaricato dal browser. */
export async function scaricaWord(p, d) {
  const b = await docxCliente(p, d)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([b], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }))
  a.download = percorsiFile({ ...p, numero: p.numero || 'XXX' }, d, p.fonte).preventivo + '.docx'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
export async function assoluto(rel) {
  const base = await radice()
  const sep = base.includes('\\') ? '\\' : '/'
  return { radice: base, percorso: base.replace(/[\\/]+$/, '') + sep + rel.split('/').join(sep) }
}
export async function apriFile(rel) { await invoke('apri_percorso', await assoluto(rel)) }
export async function mostraFile(rel) { await invoke('mostra_in_cartella', await assoluto(rel)) }
export async function vediPdf(rel) {
  const b = await invoke('leggi_file_bollette', await assoluto(rel))
  return URL.createObjectURL(new Blob([b], { type: 'application/pdf' }))
}
/** Aggiunge allo storico file già esistenti (una copia: gli originali non si toccano). */
export async function allegaFile(p, revisione) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const scelti = await open({ multiple: true, directory: false, title: 'File da aggiungere allo storico (vengono copiati)' })
  if (!scelti?.length) return 0
  const base = await radice()
  const d = leggiDati(p) || { dest: { nome: cliente(p.cliente_id)?.ragione_sociale || '' }, oggetto: p.descrizione || '' }
  const cart = percorsiFile({ ...p, numero: (p.numero || 'senza numero').replaceAll('/', '-') }, d, p.fonte || 'Open Informatica').cartella.join('/')
  const { percorso } = await assoluto(cart)
  const copiati = await invoke('copia_file', { sorgenti: scelti, cartella: percorso })
  const r = { ...p, revisione: revisione ?? p.revisione ?? 0 }
  const esist = revisioni(p.id).find((x) => (x.revisione || 0) === (r.revisione || 0))
  const nuovi = copiati.map((x) => ({ tipo: 'allegato', rel: x.slice(base.replace(/[\\/]+$/, '').length + 1).replaceAll('\\', '/') }))
  await salvaRevisione(r, { file: JSON.stringify([...(esist?.file || []), ...nuovi]), ...(esist ? { totale: esist.totale, dati: esist.dati } : {}) })
  return nuovi.length
}

// --- email in Outlook classico: si apre soltanto, la invia Andrea
const DOMINI = { 'Open Informatica': /@openinformatica\./i, 'Man Evotech': /@(manevotech|maninformatica|man-?evotech)\./i }
export const impostazioniEmail = (fonte) => ({ conto: '', testo: STANDARD[fonte].email, ...json(impostazione('preventivi_email'), {})[fonte] })
export async function salvaImpostazioniEmail(fonte, x) {
  await salvaImpostazione('preventivi_email', JSON.stringify({ ...json(impostazione('preventivi_email'), {}), [fonte]: x }))
}
/** Account configurati in Outlook classico su questo PC e quello giusto per l'azienda ('' se non si riconosce). */
export async function contiOutlook(fonte) {
  const conti = await invoke('outlook_conti')
  const salvato = impostazioniEmail(fonte).conto.toLowerCase()
  const giusto = conti.find((c) => c.toLowerCase() === salvato) || (salvato ? '' : conti.find((c) => DOMINI[fonte].test(c))) || ''
  return { conti, giusto, salvato }
}
export const contoDiAltraAzienda = (fonte, conto) => AZIENDE.some((a) => a !== fonte && DOMINI[a].test(conto))
export function testoEmail(p, d) {
  return impostazioniEmail(p.fonte).testo.replaceAll('{numero}', conRevisione(p.numero || '', p.revisione)).replaceAll('{oggetto}', d.oggetto).replaceAll('{validita}', String(num(d.validita) || 30)).replaceAll('{cliente}', d.dest.nome)
}
/** Allega SOLO il PDF del preventivo: mai righe gestionale o link acquisto. */
export const pdfPreventivo = (p) => fileDi(p).find((f) => f.tipo === 'preventivo_pdf') || null
export async function apriEmail(p, { conto, a, oggetto, testo }) {
  const f = pdfPreventivo(p)
  if (!f) throw new Error('Crea prima i file: per l’email serve il PDF del preventivo.')
  if (!conto) throw new Error('Scegli l’account con cui inviare.')
  const { percorso } = await assoluto(f.rel)
  try {
    return await invoke('outlook_nuova_email', { da: conto, a, oggetto, testo: testo.replace(/\r?\n/g, '\r\n'), allegato: percorso, soloDa: true })
  } catch (e) {
    const t = String(e?.message || e)
    if (t.includes('NO_CONTO')) throw new Error(`In Outlook non trovo l’account ${conto}. Non ho aperto l’email con un altro account: scegline uno dall’elenco o aggiungilo in Outlook.`)
    if (t.includes('NO_OUTLOOK')) throw new Error('Outlook classico non risponde o non è installato. Puoi copiare il testo e allegare il PDF a mano.')
    throw new Error(t)
  }
}

// --- stato
export async function segnaInviato(p, { a = '', data = oggi() } = {}) {
  const d = leggiDati(p)
  if (!p.numero) throw new Error('Manca il numero del preventivo.')
  if (!pdfPreventivo(p) && !fileDi(p).some((f) => f.tipo === 'preventivo_word' || f.tipo === 'allegato')) throw new Error('Crea prima i file del preventivo.')
  const r = await salva('preventivi', { id: p.id, stato: 'Trasmesso', inviato_il: data, data_scadenza: piuGiorni(data, num(d?.validita) || 30) })
  await salvaRevisione(r, { inviato_il: data })
  await salva('attivita', { cliente_id: p.cliente_id, data, tipo: 'Email', testo: `Inviato preventivo ${conRevisione(p.numero, p.revisione)} (${p.fonte}): ${p.descrizione}${a ? ` – a ${a}` : ''}` })
  // la proposta collegata non è più "da proporre"
  for (const q of perCliente('proposte', p.cliente_id)) if (q.stato === 'Da proporre' && d?.sezioni.some((s) => s.titolo === q.servizio)) await salva('proposte', { id: q.id, stato: 'Proposta' })
  return r
}
export async function nuovaRevisione(p) {
  if (!leggiDati(p)) throw new Error('Il contenuto di questo preventivo non è nel gestionale: si può solo duplicare o rifare.')
  await salvaRevisione(p, {}) // la revisione attuale resta nello storico com'è
  const max = Math.max(p.revisione || 0, ...revisioni(p.id).map((r) => r.revisione || 0))
  return salva('preventivi', { id: p.id, revisione: max + 1, inviato_il: null, stato: 'In lavorazione', data: oggi() })
}

// --- listino
export const listino = (fonte) => righe('listino').filter((x) => (!fonte || !x.fonte || x.fonte === fonte) && x.attivo !== 0).sort((a, b) => (a.ordine ?? 999) - (b.ordine ?? 999) || a.titolo.localeCompare(b.titolo))
export async function caricaListinoIniziale() {
  const voci = (await import('./listino-iniziale.js')).default
  const nuove = []
  for (const [i, [fonte, titolo, tipo, prezzo, x]] of voci.entries()) {
    const id = await idStabile('listino', fonte, titolo)
    if (stato.tabelle.listino[id]) continue // già caricata, anche se poi modificata o eliminata
    nuove.push({ id, fonte, titolo, tipo, prezzo: String(prezzo), descrizione: x.descrizione || null, costo: x.costo ?? null, ricarico: x.ricarico ?? null, modello: x.modello || null, nota: x.nota || null,
      da_confermare: x.dc ? 1 : 0, attivo: 1, ordine: i + 1 })
  }
  if (nuove.length) await salvaMolte('listino', nuove)
  return nuove.length
}
export function voceDaListino(l) {
  return voceVuota(uuid(), { descrizione: l.titolo, dettaglio: l.descrizione || '', tipo: l.tipo || 'una_tantum', prezzo: num(l.prezzo), da_confermare: !!l.da_confermare,
    int: { codice: l.codice || '', modello: l.modello || '', costo: l.costo ?? '', ricarico: l.ricarico ?? '', link: l.link || '' } })
}

// --- clienti
/** Unisce due schede: tutto passa a `tieni`, che completa solo i campi vuoti; l'altra viene tolta. */
export async function unisciClienti(tieniId, togliId) {
  const a = cliente(tieniId), b = cliente(togliId)
  if (!a || !b || a.id === b.id) throw new Error('Scegli due clienti diversi.')
  const n = { ...a }
  for (const [k, v] of Object.entries(b)) if (!['id', 'deleted', 'updated_at', 'rev', 'cod_open', 'cod_man', 'provenienza', 'note', 'codice'].includes(k) && (n[k] === null || n[k] === undefined || n[k] === '') && v) n[k] = v
  n.cod_open = unisciCodici(a.cod_open, b.cod_open)
  n.cod_man = unisciCodici(a.cod_man, b.cod_man)
  n.codice = a.codice || b.codice
  n.provenienza = unisciProvenienza(a.provenienza, b.provenienza)
  if (b.note && !String(a.note || '').includes(b.note)) n.note = [a.note, b.note].filter(Boolean).join('\n')
  if (b.ultima_fattura > (a.ultima_fattura || '')) n.ultima_fattura = b.ultima_fattura
  await salva('clienti', n)
  const mie = new Set(perCliente('proposte', a.id).map((p) => String(p.servizio).toLowerCase()))
  let spostati = 0
  for (const t of ['proposte', 'trattative', 'scadenze', 'attivita', 'credenziali', 'commesse', 'preventivi', 'fatture']) {
    const l = perCliente(t, b.id)
    if (!l.length) continue
    await salvaMolte(t, l.map((r) => (t === 'proposte' && mie.has(String(r.servizio).toLowerCase()) ? { ...r, deleted: 1 } : { ...r, cliente_id: a.id })))
    spostati += l.length
  }
  // fatturato: una riga per anno e fonte, quindi si sommano
  const fa = perCliente('fatturato', a.id)
  for (const r of perCliente('fatturato', b.id)) {
    const x = fa.find((y) => y.anno === r.anno && y.fonte === r.fonte)
    if (x) { await salva('fatturato', { id: x.id, importo: (Number(x.importo) || 0) + (Number(r.importo) || 0) }); await elimina('fatturato', r.id) } else await salva('fatturato', { id: r.id, cliente_id: a.id })
  }
  await salva('clienti', { id: b.id, deleted: 1 }) // non elimina(): i suoi documenti sono già passati
  await salva('attivita', { cliente_id: a.id, data: oggi(), tipo: 'Nota', testo: `Unita la scheda doppia "${b.ragione_sociale}".` })
  return spostati
}
export { destinatarioDa, righeGestionale, leggiDati }
