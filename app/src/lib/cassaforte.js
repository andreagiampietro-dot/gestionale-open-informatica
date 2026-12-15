// Cassaforte delle credenziali dei servizi dei clienti.
// Ogni voce è cifrata qui (browser o app) con una chiave derivata dalla frase segreta:
// il server e il database locale vedono solo testo cifrato.
import { reactive, watch } from 'vue'
import { stato, righe, salva, elimina, cliente } from './dati.js'
import { derivaChiave, nuovoSale, cifra, decifra, creaVerifica, controllaVerifica } from './cifratura.js'

const ID_IMPOSTAZIONE = '00000000-0000-4000-8000-00000000cafe'
const MINUTI_BLOCCO = 5

export const cassaforte = reactive({
  aperta: false,
  voci: {}, // id -> { id, cliente_id, servizio, url, utente, password, note, updated_at }
  errori: 0,
})
let chiave = null
let cache = {} // id -> updated_at già decifrato
let timer = null

function impostazione() {
  const r = stato.tabelle.impostazioni[ID_IMPOSTAZIONE]
  return r && !r.deleted && r.valore ? JSON.parse(r.valore) : null
}
export function configurata() {
  return !!impostazione()
}

export async function crea(frase) {
  if (configurata()) throw new Error('La cassaforte esiste già.')
  if (frase.length < 12) throw new Error('La frase segreta deve avere almeno 12 caratteri.')
  const sale = nuovoSale()
  const k = await derivaChiave(frase, sale)
  await salva('impostazioni', { id: ID_IMPOSTAZIONE, chiave: 'cassaforte',
    valore: JSON.stringify({ sale, verifica: await creaVerifica(k), versione: 1 }) })
  chiave = k
  cassaforte.aperta = true
  riattiva()
}

export async function apri(frase) {
  const imp = impostazione()
  const k = await derivaChiave(frase, imp.sale)
  if (!(await controllaVerifica(k, imp.verifica))) throw new Error('Frase segreta errata.')
  chiave = k
  cassaforte.aperta = true
  await aggiorna()
  riattiva()
}

export function chiudi() {
  chiave = null
  cassaforte.aperta = false
  cassaforte.voci = {}
  cache = {}
  clearTimeout(timer)
}

/** Ogni attività nella cassaforte sposta in avanti la chiusura automatica. */
export function riattiva() {
  clearTimeout(timer)
  timer = setTimeout(chiudi, MINUTI_BLOCCO * 60000)
}

async function aggiorna() {
  if (!chiave) return
  const presenti = new Set()
  let errori = 0
  for (const r of righe('credenziali')) {
    presenti.add(r.id)
    if (cache[r.id] === r.updated_at) continue
    try {
      cassaforte.voci[r.id] = { ...JSON.parse(await decifra(chiave, r.dati)), id: r.id, cliente_id: r.cliente_id, updated_at: r.updated_at }
      cache[r.id] = r.updated_at
    } catch {
      errori++
    }
  }
  for (const id of Object.keys(cassaforte.voci)) {
    if (!presenti.has(id)) {
      delete cassaforte.voci[id]
      delete cache[id]
    }
  }
  cassaforte.errori = errori
}
// nuove voci arrivate dalla sincronizzazione
watch(() => stato.tabelle.credenziali, () => aggiorna(), { deep: true })
// se l'app si blocca o l'utente esce, la cassaforte si chiude
watch(() => stato.utente, (u) => { if (!u) chiudi() })

export async function salvaVoce(v) {
  if (!chiave) throw new Error('Cassaforte chiusa.')
  const { id, cliente_id, updated_at, ...contenuto } = v
  void updated_at
  const r = await salva('credenziali', { id, cliente_id: cliente_id || null, dati: await cifra(chiave, JSON.stringify(contenuto)) })
  riattiva()
  await aggiorna()
  return r
}

export async function eliminaVoce(id) {
  await elimina('credenziali', id)
  riattiva()
  await aggiorna()
}

export function contaPerCliente(id) {
  return righe('credenziali').filter((r) => r.cliente_id === id).length
}

// ---- importazione da CSV (colonne: cliente o partita iva, servizio, url, utente, password, note)
function leggiCsv(testo) {
  const sep = (testo.split('\n')[0].match(/;/g) || []).length >= (testo.split('\n')[0].match(/,/g) || []).length ? ';' : ','
  const righeCsv = []
  let campo = ''
  let riga = []
  let virgolette = false
  for (let i = 0; i < testo.length; i++) {
    const c = testo[i]
    if (virgolette) {
      if (c === '"' && testo[i + 1] === '"') { campo += '"'; i++ } else if (c === '"') virgolette = false
      else campo += c
    } else if (c === '"') virgolette = true
    else if (c === sep) { riga.push(campo); campo = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && testo[i + 1] === '\n') i++
      riga.push(campo); campo = ''
      if (riga.some((x) => x.trim())) righeCsv.push(riga)
      riga = []
    } else campo += c
  }
  riga.push(campo)
  if (riga.some((x) => x.trim())) righeCsv.push(riga)
  return righeCsv
}

export async function importaCsv(file) {
  const righeCsv = leggiCsv((await file.text()).replace(/^﻿/, ''))
  const intest = righeCsv.shift().map((h) => h.trim().toLowerCase())
  const col = (...nomi) => intest.findIndex((h) => nomi.includes(h))
  const ic = col('cliente', 'ragione sociale', 'ragione_sociale')
  const ip = col('partita iva', 'piva', 'p.iva', 'partitaiva')
  const campi = { servizio: col('servizio', 'sito', 'descrizione'), url: col('url', 'indirizzo', 'link'),
    utente: col('utente', 'username', 'user', 'login'), password: col('password', 'pw', 'pass'), note: col('note') }
  if (campi.password < 0) throw new Error('Nel file manca la colonna "password".')
  const perPiva = new Map()
  const perNome = new Map()
  for (const c of righe('clienti')) {
    if (c.piva) perPiva.set(c.piva.replace(/^IT/i, '').replace(/\s/g, ''), c.id)
    perNome.set(c.ragione_sociale.trim().toLowerCase(), c.id)
  }
  let n = 0
  let senzaCliente = 0
  for (const r of righeCsv) {
    const piva = ip >= 0 ? (r[ip] || '').replace(/^IT/i, '').replace(/\s/g, '') : ''
    const nome = ic >= 0 ? (r[ic] || '').trim().toLowerCase() : ''
    const cid = (piva && perPiva.get(piva)) || (nome && perNome.get(nome)) || null
    if (!cid) senzaCliente++
    const v = { cliente_id: cid }
    for (const [k, i] of Object.entries(campi)) v[k] = i >= 0 ? (r[i] || '').trim() : ''
    if (!cid && nome) v.note = [v.note, 'Cliente nel file: ' + r[ic]].filter(Boolean).join(' · ')
    await salvaVoce(v)
    n++
  }
  return { n, senzaCliente }
}

export function nomeCliente(id) {
  return cliente(id)?.ragione_sociale || ''
}
