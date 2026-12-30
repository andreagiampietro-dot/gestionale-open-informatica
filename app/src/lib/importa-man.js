// Importazione dell'export IT del gestionale Man Evotech (man-evotech-it-export.xlsx).
// Fogli riconosciuti: Clienti, Commesse, Preventivi, PreventiviLinee, Fatture, FattureLinee.
// Si può ripetere: le righe già importate (stesso id esterno) vengono aggiornate, non duplicate.
// I campi che si compilano a mano nel gestionale (importo annuo, rinnovo, note) non vengono sovrascritti.
import * as XLSX from 'xlsx'
import { righe, salvaMolte, uuid, sincronizza, idStabile as idStabileBase } from './dati.js'
import { creaRicerca, codici, unisciCodici } from './clienti-unione.js'
import { indiceLocali, trovaLocale, aggiornaLocale } from './preventivi/collega.js'
import { numeroEsterno } from './preventivi/archivio.js'

const FONTE = 'Man Evotech'
const t = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())
const n = (v) => (v === null || v === undefined || v === '' ? null : Number.isFinite(Number(v)) ? Number(v) : null)
const d = (v) => {
  if (!v) return null
  if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null
}
const si = (v) => ['1', 'sì', 'si', 'true', 'vero', 'x'].includes(String(v ?? '').trim().toLowerCase())

const STATI_PREVENTIVO = {
  'IN LAVORAZIONE': 'In lavorazione', ANNULLATO: 'Annullato', BOZZA: 'Bozza', TRASMESSO: 'Trasmesso', ACCETTATO: 'Accettato',
  FATTURATO: 'Fatturato', 'NON ACCETTATO': 'Non accettato', 'IN SOSPESO': 'In sospeso', 'DA FATTURARE': 'Da fatturare',
}

function foglio(wb, nome) {
  const ws = wb.Sheets[nome]
  return ws ? XLSX.utils.sheet_to_json(ws, { defval: null, raw: true }) : []
}
function indice(tabella) {
  const m = new Map()
  for (const r of righe(tabella)) if (r.fonte === FONTE && r.id_esterno) m.set(String(r.id_esterno), r)
  return m
}
const idStabile = (tabella, idm) => idStabileBase('man-evotech', tabella, idm)

function annoDopo(data) {
  if (!data) return null
  const x = new Date(data + 'T00:00:00')
  x.setFullYear(x.getFullYear() + 1)
  return x.toISOString().slice(0, 10)
}

/** scelte: { idMan: 'altro' | id del cliente } per i casi dubbi (vedi `dubbi` nel risultato). */
export async function analizzaMan(file, scelte = {}) {
  // prima si scaricano i dati già presenti sul server, per aggiornarli invece di duplicarli
  await sincronizza().catch(() => {})
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true })
  if (!wb.Sheets.Clienti) throw new Error('Nel file manca il foglio "Clienti" dell\'export Man Evotech.')

  // clienti: collegamento per codice, partita IVA o nome; i casi dubbi li decide Andrea; i mancanti vengono creati
  const ricerca = creaRicerca(righe('clienti'), 'cod_man')
  const dubbi = []
  const aggiornati = new Map()
  const clienteDa = new Map() // ClienteID Man -> id gestionale
  const nuoviClienti = []
  for (const r of foglio(wb, 'Clienti')) {
    const idm = t(r.ClienteID)
    if (!idm) continue
    const nome = t(r.RagioneSociale) || `Cliente Man Evotech ${idm}`
    const esito = ricerca.trova({ codice: idm, piva: r.PartitaIva, nome })
    let c = esito.sicuro
    if (!c && esito.dubbi) {
      dubbi.push({ chiave: idm, nome, piva: t(r.PartitaIva), candidati: esito.dubbi })
      c = esito.dubbi.find((x) => x.id === scelte[idm])
    }
    if (c) {
      clienteDa.set(idm, c.id)
      // cliente di Open Informatica (es. arrivato da Easyfatt) che è anche cliente IT di Man Evotech
      const entrambi = c.provenienza === 'Open Informatica'
      const agg = aggiornati.get(c.id) || { ...c }
      const manca = !codici(agg.cod_man).includes(idm)
      const nuovaPiva = !agg.piva && t(r.PartitaIva)
      if (manca || entrambi || nuovaPiva) aggiornati.set(c.id, { ...agg, cod_man: unisciCodici(agg.cod_man, idm), piva: agg.piva || t(r.PartitaIva), provenienza: entrambi ? 'Entrambi' : agg.provenienza || FONTE })
    } else {
      const id = await idStabile('clienti', idm)
      clienteDa.set(idm, id)
      nuoviClienti.push({ id, ragione_sociale: nome, piva: t(r.PartitaIva), provenienza: FONTE, cod_man: idm,
        stato: 'Da verificare', tipo: 'Azienda' })
    }
  }
  const clientiAggiornati = [...aggiornati.values()]
  let senzaCliente = 0
  const cid = (v) => {
    const id = clienteDa.get(String(v ?? ''))
    if (!id) senzaCliente++
    return id
  }

  // commesse
  const comEsist = indice('commesse')
  const commessaDa = new Map([...comEsist].map(([k, r]) => [k, r.id]))
  const commesse = []
  for (const r of foglio(wb, 'Commesse')) {
    const idm = t(r.CommessaID)
    const cliente_id = cid(r.ClienteID)
    if (!idm || !cliente_id) continue
    const prima = comEsist.get(idm)
    const canone = si(r.Canone)
    const ultima = d(r.UltimaFattura)
    const riga = {
      ...(prima || {}), id: prima?.id || await idStabile('commesse', idm), cliente_id, fonte: FONTE, id_esterno: idm, numero: t(r.Numero), data: d(r.Data),
      titolo: t(r.Titolo), descrizione: t(r.Descrizione), stato: t(r.Stato) === 'Attiva' ? 'Attiva' : 'Chiusa',
      data_chiusura: d(r.DataChiusura), data_consegna: d(r.DataConsegna), ultima_fattura: ultima,
      tipo: prima?.tipo || (canone ? 'Canone' : 'Progetto'),
      importo_annuo: prima?.importo_annuo ?? (canone ? n(r.ImportoUltimi12Mesi) || null : null),
      data_rinnovo: prima?.data_rinnovo ?? (canone ? annoDopo(ultima) : null),
    }
    commessaDa.set(idm, riga.id)
    commesse.push(riga)
  }

  // preventivi + righe
  const prevEsist = indice('preventivi')
  const preventivoDa = new Map([...prevEsist].map(([k, r]) => [k, r.id]))
  const preventivi = []
  const locali = indiceLocali(FONTE)
  const scrittiQui = new Set() // il contenuto preparato nel gestionale non si tocca
  const fogliPrev = foglio(wb, 'Preventivi')
  // più revisioni dello stesso preventivo in arrivo: si collega la più alta
  const revDi = (r) => numeroEsterno(t(r.Numero), d(r.Data))?.rev || 0
  const collegato = new Map()
  for (const r of fogliPrev) {
    const l = trovaLocale(locali, clienteDa.get(String(r.ClienteID ?? '')), t(r.Numero), d(r.Data))
    if (l && (!collegato.has(l.id) || revDi(r) > revDi(collegato.get(l.id)))) collegato.set(l.id, r)
  }
  const localeDi = new Map([...collegato].map(([id, r]) => [r, id]))
  for (const r of fogliPrev) {
    const idm = t(r.PreventivoID)
    const cliente_id = cid(r.ClienteID)
    if (!idm || !cliente_id) continue
    const prima = prevEsist.get(idm)
    const stato = STATI_PREVENTIVO[String(r.Stato || '').trim().toUpperCase()] || t(r.Stato)
    const riga = { ...(prima || {}), id: prima?.id || await idStabile('preventivi', idm), cliente_id, fonte: FONTE, id_esterno: idm, numero: t(r.Numero),
      data: d(r.Data), data_scadenza: d(r.DataScadenza), descrizione: t(r.Descrizione), stato, accettato_il: d(r.AccettatoIl),
      fatturato: si(r.Fatturato) ? 1 : 0, totale: n(r.TotaleImponibile) }
    const mio = prima?.dati ? prima : localeDi.has(r) ? [...locali.values()].find((x) => x.id === localeDi.get(r)) : null
    if (mio) {
      scrittiQui.add(mio.id)
      preventivoDa.set(idm, mio.id)
      preventivi.push(aggiornaLocale(mio, riga))
      // la copia importata in precedenza come documento separato si toglie
      if (prima && prima.id !== mio.id) preventivi.push({ ...prima, deleted: 1 })
      continue
    }
    preventivoDa.set(idm, riga.id)
    preventivi.push(riga)
  }
  // le righe dei preventivi Man Evotech si rimpiazzano ogni volta
  const idPrev = new Set(preventivi.map((p) => p.id))
  const lineePrevVecchie = righe('preventivi_linee').filter((l) => idPrev.has(l.preventivo_id) && !scrittiQui.has(l.preventivo_id))
  const lineePrev = []
  const ordine = {}
  for (const r of foglio(wb, 'PreventiviLinee')) {
    const pid = preventivoDa.get(String(r.PreventivoID ?? ''))
    if (!pid || scrittiQui.has(pid)) continue
    ordine[pid] = (ordine[pid] || 0) + 1
    lineePrev.push({ preventivo_id: pid, ordine: ordine[pid], titolo: t(r.Titolo), descrizione: t(r.Descrizione),
      quantita: n(r.Quantita), totale: n(r.TotaleImponibile) })
  }

  // fatture + righe
  const fattEsist = indice('fatture')
  const fatturaDa = new Map([...fattEsist].map(([k, r]) => [k, r.id]))
  const fatture = []
  for (const r of foglio(wb, 'Fatture')) {
    const idm = t(r.FatturaID)
    const cliente_id = cid(r.ClienteID)
    if (!idm || !cliente_id) continue
    const prima = fattEsist.get(idm)
    const riga = { ...(prima || {}), id: prima?.id || await idStabile('fatture', idm), cliente_id, fonte: FONTE, id_esterno: idm, numero: t(r.Numero),
      data: d(r.Data), imponibile: n(r.Imponibile), totale: n(r.Totale), pagata: si(r.Pagata) ? 1 : 0, da_pagare: n(r.EuroDaPagare),
      commessa_id: commessaDa.get(String(r.CommessaID ?? '')) || null, preventivo_id: preventivoDa.get(String(r.PreventivoID ?? '')) || null }
    fatturaDa.set(idm, riga.id)
    fatture.push(riga)
  }
  const lineeFattEsist = new Map(righe('fatture_linee').filter((l) => l.id_esterno).map((l) => [String(l.id_esterno), l]))
  const lineeFatt = []
  for (const r of foglio(wb, 'FattureLinee')) {
    const fid = fatturaDa.get(String(r.FatturaID ?? ''))
    const idm = t(r.FatturaLineaID)
    if (!fid) continue
    const prima = idm ? lineeFattEsist.get(idm) : null
    lineeFatt.push({ ...(prima || {}), id: prima?.id || (idm ? await idStabile('fatture_linee', idm) : uuid()), fattura_id: fid, id_esterno: idm, titolo: t(r.Titolo),
      descrizione: t(r.Descrizione), quantita: n(r.Quantita), imponibile: n(r.TotaleImponibile), categoria: t(r.Categoria) })
  }

  // bilancio annuale e acquisti per fornitore: una riga per anno (o anno+fornitore), aggiornata a ogni import
  const bilEsist = new Map(righe('bilancio').filter((b) => b.fonte === FONTE).map((b) => [String(b.anno), b]))
  const bilancio = await Promise.all(foglio(wb, 'BilancioAnnuale').filter((r) => n(r.Anno)).map(async (r) => {
    const prima = bilEsist.get(String(n(r.Anno)))
    return { ...(prima || {}), id: prima?.id || await idStabile('bilancio', n(r.Anno)), anno: n(r.Anno), fonte: FONTE, ricavi: n(r.Ricavi),
      straordinario: n(r.di_cui_SviluppoGestionaleStraordinario), acquisti: n(r.AcquistiFornitori),
      personale_in_acquisti: n(r.di_cui_Personale_in_Acquisti), costo_ore: n(r.CostoOreInterne), ore: n(r.OreInterne),
      non_pagato: n(r.FattureNonPagateIvato) }
  }))
  const acqEsist = new Map(righe('acquisti').filter((a) => a.fonte === FONTE).map((a) => [a.anno + '|' + a.fornitore, a]))
  const acquisti = await Promise.all(foglio(wb, 'AcquistiFornitore').filter((r) => n(r.Anno) && t(r.Fornitore)).map(async (r) => {
    const prima = acqEsist.get(n(r.Anno) + '|' + t(r.Fornitore))
    return { ...(prima || {}), id: prima?.id || await idStabile('acquisti', n(r.Anno) + '|' + t(r.Fornitore)), anno: n(r.Anno), fonte: FONTE, fornitore: t(r.Fornitore),
      importo: n(r.Importo), n_fatture: n(r.NumeroFatture) }
  }))

  return { file, scelte, dubbi, preventiviCollegati: scrittiQui.size, bilancio, acquisti, nuoviClienti, clientiAggiornati, commesse, preventivi, lineePrev, lineePrevVecchie, fatture, lineeFatt, senzaCliente,
    canoni: commesse.filter((c) => c.tipo === 'Canone').length }
}

export async function importaMan(a) {
  await salvaMolte('clienti', [...a.nuoviClienti, ...a.clientiAggiornati])
  await salvaMolte('commesse', a.commesse)
  await salvaMolte('preventivi', a.preventivi)
  if (a.lineePrev.length) {
    await salvaMolte('preventivi_linee', a.lineePrevVecchie.map((l) => ({ ...l, deleted: 1 })))
    await salvaMolte('preventivi_linee', a.lineePrev)
  }
  await salvaMolte('fatture', a.fatture)
  await salvaMolte('fatture_linee', a.lineeFatt)
  await salvaMolte('bilancio', a.bilancio)
  await salvaMolte('acquisti', a.acquisti)
}
