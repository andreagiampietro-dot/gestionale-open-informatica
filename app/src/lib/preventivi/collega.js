// Un preventivo preparato qui e poi registrato in Danea o nel gestionale Man Evotech è lo stesso documento: si collega, non si duplica.
import { righe } from '../dati.js'
import { leggiNumero } from './modello.js'
import { numeroEsterno } from './archivio.js'

/** Preventivi scritti qui e non ancora collegati, per "azienda|cliente|numero|anno". */
export function indiceLocali(fonte) {
  const m = new Map()
  for (const p of righe('preventivi')) {
    if (p.fonte !== fonte || !p.dati || p.id_esterno) continue
    const n = leggiNumero(p.numero)
    if (n) m.set(`${p.cliente_id}|${n.n}|${n.anno}`, p)
  }
  return m
}
/** Riga in arrivo → preventivo scritto qui, se è lo stesso (stesso cliente, numero e anno). */
export function trovaLocale(indice, cliente_id, numero, data) {
  const n = numeroEsterno(numero, data)
  return n ? indice.get(`${cliente_id}|${n.n}|${n.anno}`) || null : null
}
/** Dati in arrivo su un preventivo scritto qui: si aggiornano solo stato e collegamento, mai testi, voci, numero o data. */
export function aggiornaLocale(p, r) {
  const avanti = ['Accettato', 'Da fatturare', 'Fatturato', 'Non accettato', 'Annullato', 'In sospeso'].includes(r.stato)
  return { ...p, id_esterno: r.id_esterno, stato: avanti || ['Bozza', 'In lavorazione'].includes(p.stato) && r.stato === 'Trasmesso' ? r.stato : p.stato,
    accettato_il: r.accettato_il || p.accettato_il, fatturato: r.fatturato || p.fatturato, totale_esterno: r.totale }
}
