// Importazione dei dati Open Informatica da Danea Easyfatt (backup .bef o archivio .eft).
// La lettura del file la fa l'app Windows (comando leggi_easyfatt); qui si trasformano i dati nel formato del gestionale.
// Tutto ciò che arriva da Easyfatt ha fonte "Open Informatica". Si può ripetere: le righe già importate
// (stesso id Easyfatt) vengono aggiornate, non duplicate.
import { righe, salvaMolte, sincronizza, salvaImpostazione, idStabile as idStabileBase } from './dati.js'
import { oggi } from './costanti.js'
import { ricorrenze } from './ricorrenze.js'
import { creaRicerca, codici, unisciCodici } from './clienti-unione.js'
import { indiceLocali, trovaLocale, aggiornaLocale } from './preventivi/collega.js'

const FONTE = 'Open Informatica'
const t = (v) => (v === null || v === undefined || String(v).trim() === '' ? null : String(v).trim())
const n = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v))
const tondo = (v) => Math.round(v * 100) / 100
const idStabile = (tabella, ...idm) => idStabileBase('easyfatt', tabella, ...idm)
const primaRiga = (s) => (t(s) || '').split(/\r?\n/).map((x) => x.trim()).find(Boolean) || null

// stesse categorie usate per i dati Man Evotech
const CATEGORIE = [
  ['Sicurezza', /antivirus|bitdefender|vir\.?\s?it|eset|kaspersky|firewall|sonicwall|fortinet|sicurezza|protezione|attacchi|malware|ransomware|endpoint/i],
  ['Siti web, marketing, privacy', /sito|siti|web|seo|adwords|google ads|e-?commerce|hosting|dominio|wordpress|template|plugin|privacy|gdpr|social|marketing|whist?leblowing|e-?learning|lms|newsletter/i],
  ['Server e infrastruttura', /server|nas\b|qnap|synology|rete|dns|posta|e-?mail|cloud|virtualizz|vpn|storage|backup|microsoft 365|office 365|exchange/i],
  ['Hardware e PC', /\bpc\b|notebook|portatile|stampante|monitor|hardware|switch|ups\b|computer|tablet|toner/i],
  ['Assistenza e canoni IT', /assistenza|manutenzione|contratto|canone|controlli|mantenimento/i],
  ['Consulenza IT', /consulenza/i],
  ['Sviluppo software', /sviluppo|piattaforma|gestionale|software|applicazione|\bapp\b/i],
]
export function categoria(testo) {
  for (const [nome, re] of CATEGORIE) if (re.test(testo || '')) return nome
  return 'Altro'
}

function indice(tabella) {
  const m = new Map()
  for (const r of righe(tabella)) if (r.fonte === FONTE && r.id_esterno) m.set(String(r.id_esterno), r)
  return m
}

/** dati: { anagrafiche, documenti, righe } come li restituisce l'app Windows. scelte: { IDAnagr: 'altro' | id cliente } per i casi dubbi. */
export async function analizzaEasyfatt(dati, scelte = {}) {
  if (!dati?.anagrafiche || !dati?.documenti) throw new Error('Il file non sembra un archivio Easyfatt.')
  await sincronizza().catch(() => {})

  const documenti = dati.documenti.filter((d) => d.Data)
  const vendite = documenti.filter((d) => d.TipoDoc === 'I' || d.TipoDoc === 'N')
  const ultimaPer = new Map() // IDAnagr -> data ultima fattura
  for (const d of vendite) if (!ultimaPer.has(d.IDAnagr) || d.Data > ultimaPer.get(d.IDAnagr)) ultimaPer.set(d.IDAnagr, d.Data)
  const conVendite = new Set(documenti.filter((d) => 'INQC'.includes(d.TipoDoc)).map((d) => d.IDAnagr))

  // --- clienti: collegamento per codice Open (CodAnagr), poi partita IVA, poi nome
  const ricerca = creaRicerca(righe('clienti'), 'cod_open')
  const dubbi = []
  const clienteDa = new Map() // IDAnagr -> id gestionale
  const nuoviClienti = []
  const aggiornati = new Map() // id -> cliente aggiornato (più anagrafiche Easyfatt possono puntare allo stesso cliente)
  const unAnnoFa = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10)
  for (const a of dati.anagrafiche) {
    if (!a.Cliente && !conVendite.has(a.IDAnagr)) continue
    const nome = t(a.Nome) || `Cliente Easyfatt ${a.CodAnagr || a.IDAnagr}`
    const cod = t(a.CodAnagr)
    const esito = ricerca.trova({ codice: cod, piva: a.PartitaIva, cf: a.CodiceFiscale, nome })
    let c = esito.sicuro
    if (!c && esito.dubbi) {
      const k = String(a.IDAnagr)
      dubbi.push({ chiave: k, nome, piva: t(a.PartitaIva) || t(a.CodiceFiscale), citta: t(a.Citta), candidati: esito.dubbi })
      c = esito.dubbi.find((x) => x.id === scelte[k])
    }
    const ultima = ultimaPer.get(a.IDAnagr) || null
    const telefono = t(a.Tel) || t(a.Cell)
    if (c) {
      clienteDa.set(a.IDAnagr, c.id)
      // si completano solo i campi vuoti: quello che è stato scritto nel gestionale resta com'è
      const agg = aggiornati.get(c.id) || { ...c }
      let cambiato = false
      const metti = (campo, valore) => { if (valore && !agg[campo]) { agg[campo] = valore; cambiato = true } }
      if (cod && !codici(agg.cod_open).includes(cod)) { agg.cod_open = unisciCodici(agg.cod_open, cod); cambiato = true }
      metti('piva', t(a.PartitaIva) || t(a.CodiceFiscale))
      metti('indirizzo', t(a.Indirizzo))
      metti('cap', t(a.Cap))
      metti('citta', t(a.Citta))
      metti('prov', t(a.Prov))
      metti('email', t(a.Email) || t(a.Pec))
      metti('telefono', telefono)
      metti('referente', t(a.Referente))
      if (ultima && (!agg.ultima_fattura || ultima > agg.ultima_fattura)) { agg.ultima_fattura = ultima; cambiato = true }
      // cliente Man Evotech che compra anche da Open Informatica
      if (agg.provenienza === 'Man Evotech' && ultima) { agg.provenienza = 'Entrambi'; cambiato = true }
      if (cambiato) aggiornati.set(c.id, agg)
    } else {
      const id = await idStabile('clienti', a.IDAnagr)
      clienteDa.set(a.IDAnagr, id)
      const nuovo = { id, ragione_sociale: nome, provenienza: FONTE, cod_open: cod, piva: t(a.PartitaIva) || t(a.CodiceFiscale),
        indirizzo: t(a.Indirizzo), cap: t(a.Cap), citta: t(a.Citta), prov: t(a.Prov), email: t(a.Email) || t(a.Pec),
        telefono, referente: t(a.Referente), tipo: 'Azienda', ultima_fattura: ultima,
        stato: ultima ? (ultima >= unAnnoFa ? 'Attivo' : 'Dormiente') : 'Da verificare' }
      nuoviClienti.push(nuovo)
      ricerca.aggiungi(nuovo)
    }
  }

  const clientiAggiornati = [...aggiornati.values()]

  // --- righe dei documenti, raggruppate per documento
  const righeDi = new Map()
  for (const r of dati.righe || []) {
    if (!righeDi.has(r.IDDoc)) righeDi.set(r.IDDoc, [])
    righeDi.get(r.IDDoc).push(r)
  }
  for (const l of righeDi.values()) l.sort((a, b) => a.IDDocRiga - b.IDDocRiga)

  // --- fatture e note di credito (le note di credito hanno importi negativi)
  const fattEsist = indice('fatture')
  const lineeEsist = new Map(righe('fatture_linee').filter((l) => String(l.id_esterno || '').startsWith('easyfatt-')).map((l) => [l.id_esterno, l]))
  const fatture = []
  const lineeFatt = []
  let senzaCliente = 0
  for (const d of vendite) {
    const cliente_id = clienteDa.get(d.IDAnagr)
    if (!cliente_id) { senzaCliente++; continue }
    const idm = String(d.IDDoc)
    const prima = fattEsist.get(idm)
    const segno = d.TipoDoc === 'N' ? -1 : 1
    const f = { ...(prima || {}), id: prima?.id || await idStabile('fatture', idm), cliente_id, fonte: FONTE, id_esterno: idm,
      numero: (d.TipoDoc === 'N' ? 'NC ' : '') + (t(d.NumDoc) || ''), data: d.Data,
      imponibile: n(d.TotNetto), totale: segno * Math.abs(n(d.TotDoc) || 0),
      pagata: d.Pagam_Saldato ? 1 : 0, da_pagare: d.Pagam_Saldato ? 0 : n(d.Pagam_ImportoDaSaldare) }
    fatture.push(f)
    for (const r of righeDi.get(d.IDDoc) || []) {
      const imp = n(r.ImportoNettoRiga)
      if (!imp) continue // righe solo descrittive
      const idr = 'easyfatt-' + r.IDDocRiga
      const pr = lineeEsist.get(idr)
      const titolo = primaRiga(r.Desc)
      lineeFatt.push({ ...(pr || {}), id: pr?.id || await idStabile('fatture_linee', r.IDDocRiga), fattura_id: f.id, id_esterno: idr,
        titolo: titolo ? titolo.slice(0, 250) : null, descrizione: t(r.Desc), quantita: n(r.Qta), imponibile: segno * Math.abs(imp),
        categoria: categoria(r.Desc) })
    }
  }

  // --- preventivi (Q) e ordini cliente (C)
  const prevEsist = indice('preventivi')
  const preventivi = []
  const lineePrev = []
  const locali = indiceLocali(FONTE)
  const scrittiQui = new Set() // il contenuto preparato nel gestionale non si tocca
  for (const d of documenti.filter((x) => x.TipoDoc === 'Q' || x.TipoDoc === 'C')) {
    const cliente_id = clienteDa.get(d.IDAnagr)
    if (!cliente_id) continue
    const idm = String(d.IDDoc)
    const prima = prevEsist.get(idm)
    const ordine = d.TipoDoc === 'C'
    const linee = (righeDi.get(d.IDDoc) || []).filter((r) => t(r.Desc) || n(r.ImportoNettoRiga))
    const p = { ...(prima || {}), id: prima?.id || await idStabile('preventivi', idm), cliente_id, fonte: FONTE, id_esterno: idm,
      numero: (ordine ? 'Ordine ' : '') + (t(d.NumDoc) || ''), data: d.Data,
      descrizione: primaRiga(linee[0]?.Desc)?.slice(0, 250) || (ordine ? 'Ordine cliente' : 'Preventivo'),
      stato: ordine ? (d.StatoOrdine === 'Concl' ? 'Fatturato' : 'Accettato') : prima?.stato || 'Trasmesso',
      fatturato: ordine && d.StatoOrdine === 'Concl' ? 1 : 0, totale: n(d.TotNetto) }
    // Danea numera i preventivi per conto suo: lo stesso numero vale solo se anche l'importo è lo stesso
    const stesso = ordine ? null : trovaLocale(locali, cliente_id, d.NumDoc, d.Data)
    const mio = prima?.dati ? prima : stesso && Math.abs((Number(stesso.totale) || 0) - (p.totale || 0)) < 1 ? stesso : null
    if (mio) {
      scrittiQui.add(mio.id)
      preventivi.push(aggiornaLocale(mio, p))
      if (prima && prima.id !== mio.id) preventivi.push({ ...prima, deleted: 1 })
      continue
    }
    preventivi.push(p)
    linee.forEach((r, i) => lineePrev.push({ preventivo_id: p.id, ordine: i + 1, titolo: primaRiga(r.Desc)?.slice(0, 250) || null,
      descrizione: t(r.Desc), quantita: n(r.Qta), totale: n(r.ImportoNettoRiga) }))
  }
  const idPrev = new Set(preventivi.map((p) => p.id))
  const lineePrevVecchie = righe('preventivi_linee').filter((l) => idPrev.has(l.preventivo_id) && !scrittiQui.has(l.preventivo_id))

  // --- bilancio per anno e acquisti per fornitore
  const anni = {}
  const anno = (d) => (anni[d.Data.slice(0, 4)] ||= { ricavi: 0, acquisti: 0, non_pagato: 0 })
  const perFornitore = new Map()
  for (const d of documenti) {
    if (d.TipoDoc === 'I' || d.TipoDoc === 'N') {
      anno(d).ricavi += n(d.TotNetto) || 0
      if (d.TipoDoc === 'I' && !d.Pagam_Saldato) anno(d).non_pagato += n(d.Pagam_ImportoDaSaldare) || 0
    } else if (d.TipoDoc === 'U' || d.TipoDoc === 'V') {
      anno(d).acquisti += n(d.TotNetto) || 0
      const fornitore = t(d.Anagr_Nome) || 'Senza nome'
      const k = d.Data.slice(0, 4) + '|' + fornitore
      const x = perFornitore.get(k) || { anno: Number(d.Data.slice(0, 4)), fornitore, importo: 0, n_fatture: 0 }
      x.importo += n(d.TotNetto) || 0
      if (d.TipoDoc === 'U') x.n_fatture++
      perFornitore.set(k, x)
    }
  }
  const bilEsist = new Map(righe('bilancio').filter((b) => b.fonte === FONTE).map((b) => [String(b.anno), b]))
  const bilancio = []
  for (const [a, v] of Object.entries(anni)) {
    const prima = bilEsist.get(a)
    bilancio.push({ ...(prima || {}), id: prima?.id || await idStabile('bilancio', a), anno: Number(a), fonte: FONTE,
      ricavi: tondo(v.ricavi), acquisti: tondo(v.acquisti), non_pagato: tondo(v.non_pagato) })
  }
  const acqEsist = new Map(righe('acquisti').filter((a) => a.fonte === FONTE).map((a) => [a.anno + '|' + a.fornitore, a]))
  const acquisti = []
  for (const [k, v] of perFornitore) {
    const prima = acqEsist.get(k)
    acquisti.push({ ...(prima || {}), id: prima?.id || await idStabile('acquisti', k), ...v, importo: tondo(v.importo), fonte: FONTE })
  }

  // --- fatturato per cliente e anno (colonna "Fatturato 3 anni" e scheda cliente)
  const fattPer = new Map()
  for (const f of fatture) {
    const k = f.cliente_id + '|' + f.data.slice(0, 4)
    fattPer.set(k, (fattPer.get(k) || 0) + (f.imponibile || 0))
  }
  const fatturato = []
  for (const [k, importo] of fattPer) {
    const [cliente_id, a] = k.split('|')
    fatturato.push({ id: await idStabile('fatturato', cliente_id, a), cliente_id, anno: Number(a), fonte: FONTE, importo: tondo(importo) })
  }

  // una sola riga per cliente, anno e azienda (dopo l'unione di due schede, o con i dati delle vecchie versioni, potevano essere due)
  const nuovoFatt = new Map(fatturato.map((f) => [`${f.cliente_id}|${f.anno}`, f.id]))
  const fatturatoSuperato = righe('fatturato').filter((f) => f.fonte === FONTE && nuovoFatt.has(`${f.cliente_id}|${f.anno}`) && nuovoFatt.get(`${f.cliente_id}|${f.anno}`) !== f.id)

  const date = vendite.map((d) => d.Data).sort()
  return { dati, scelte, dubbi, fatturatoSuperato, preventiviCollegati: scrittiQui.size, nuoviClienti, clientiAggiornati, fatture, lineeFatt, preventivi, lineePrev, lineePrevVecchie, bilancio, acquisti, fatturato,
    senzaCliente, dal: date[0], al: date[date.length - 1] || oggi(),
    ricavi: tondo(vendite.reduce((s, d) => s + (n(d.TotNetto) || 0), 0)),
    fornitori: new Set([...perFornitore.values()].map((x) => x.fornitore)).size }
}

export async function importaEasyfatt(a) {
  await salvaMolte('clienti', [...a.nuoviClienti, ...a.clientiAggiornati])
  await salvaMolte('fatture', a.fatture)
  await salvaMolte('fatture_linee', a.lineeFatt)
  await salvaMolte('preventivi', a.preventivi)
  if (a.lineePrevVecchie.length) await salvaMolte('preventivi_linee', a.lineePrevVecchie.map((l) => ({ ...l, deleted: 1 })))
  await salvaMolte('preventivi_linee', a.lineePrev)
  await salvaMolte('bilancio', a.bilancio)
  await salvaMolte('acquisti', a.acquisti)
  await salvaMolte('fatturato', [...a.fatturato, ...a.fatturatoSuperato.map((f) => ({ ...f, deleted: 1 }))])
  // data dell'importazione e dell'ultimo documento: il cruscotto avvisa se è passato più di un mese
  await salvaImpostazione('ultimo_import_easyfatt', JSON.stringify({ il: oggi(), dati_al: a.al }))
  return creaCanoniOpen()
}

/**
 * Easyfatt non ha commesse: i canoni di Open Informatica sono le voci che si ripetono nelle fatture
 * (stessa voce allo stesso cliente a intervalli regolari). Ogni voce diventa una commessa "Canone"
 * con importo annuo e prossimo rinnovo; a ogni importazione si aggiorna. Importo, rinnovo e note
 * modificati a mano nel gestionale restano (il rinnovo avanza solo se arriva una fattura più recente).
 */
export async function creaCanoniOpen() {
  const esist = indice('commesse')
  const canoni = []
  for (const r of ricorrenze.value.filter((x) => x.fonte === FONTE)) {
    const idm = 'ricorrenza:' + r.chiave
    const prima = esist.get(idm)
    const attiva = r.stato !== 'Interrotta' && !r.cessata
    canoni.push({ ...(prima || {}), id: prima?.id || await idStabile('commesse', idm), cliente_id: r.cliente_id, fonte: FONTE,
      id_esterno: idm, titolo: prima?.titolo || r.voce, data: prima?.data || r.prima, tipo: 'Canone',
      descrizione: `${r.cadenza}, ${r.volte} fatture dal ${r.prima.split('-').reverse().join('/')} (rilevato dalle fatture Easyfatt)`,
      stato: attiva ? 'Attiva' : 'Chiusa', ultima_fattura: r.ultima, data_chiusura: attiva ? null : r.ultima,
      // con una correzione fatta nello scadenziario valgono i suoi importi e date
      importo_annuo: r.manuale ? Math.round(r.annuo) : prima?.importo_annuo ?? Math.round(r.annuo),
      data_rinnovo: r.manuale || !(prima?.data_rinnovo > r.prossima) ? r.prossima : prima.data_rinnovo,
      note: r.nota || prima?.note || null })
  }
  // voci che non risultano più ricorrenti (o raggruppate in modo diverso): il canone generato in automatico si toglie
  const valide = new Set(canoni.map((c) => c.id_esterno))
  const vecchi = [...esist.values()].filter((c) => String(c.id_esterno).startsWith('ricorrenza:') && !valide.has(c.id_esterno))
  await salvaMolte('commesse', [...canoni, ...vecchi.map((c) => ({ ...c, deleted: 1 }))])
  return canoni.filter((c) => c.stato === 'Attiva').length
}
