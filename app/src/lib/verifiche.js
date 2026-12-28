// Controllo con le fatture importate (Danea Easyfatt, Man Evotech): una scadenza, un rinnovo o un'azione
// risulta già fatturata se, nel periodo vicino alla sua data, c'è una fattura dello stesso cliente con una voce
// che parla della stessa cosa. Se c'è solo una fattura del cliente, ma con voci diverse, si segnala da verificare.
import { righe } from './dati.js'
import { oggi } from './costanti.js'
import { aggiungiGiorni } from './ricorrenze.js'

// parole che non dicono "di cosa si tratta" (verbi, parole di servizio, nomi generici)
const GENERICHE = new Set(('inviare invia inviato subito offerta offerte proporre proposta passaggio canone canoni rinnovo rinnovi rinnovare ' +
  'cliente clienti insieme stessa stesso entrambe entrambi chiedere parlarne durante licenze licenza servizio servizi annuale annuali ' +
  'mensile gestito gestita gestione sedi sede richiamare sentire chiamare contattare verificare preventivo fattura fatturare ' +
  'nuovo nuova anno mesi mese prima dopo della delle degli dello nella nelle sulla sulle sono come anche quando ' +
  'trimestrale semestrale aggiornamento aggiornamenti attivita azione').split(' '))

export function paroleChiave(testo) {
  return [...new Set(String(testo || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .split(/[^a-z0-9]+/).filter((p) => p.length >= 4 && !GENERICHE.has(p) && !/^\d+$/.test(p)))]
}

/**
 * clienteId, testo (cosa doveva succedere), data (scadenza o data dell'azione).
 * Restituisce null, oppure { esito: 'fatturata' | 'da-verificare', fattura, voce }.
 * Si guardano le fatture da 60 giorni prima della data fino a oggi.
 */
export function controllaFatture(clienteId, testo, data) {
  if (!clienteId || !data) return null
  const dal = aggiungiGiorni(String(data).slice(0, 10), -60)
  const finoA = oggi()
  const fatture = righe('fatture').filter((f) => f.cliente_id === clienteId && f.data && f.data >= dal && f.data <= finoA && Number(f.imponibile) > 0)
  if (!fatture.length) return null
  fatture.sort((a, b) => b.data.localeCompare(a.data))
  const chiavi = paroleChiave(testo)
  const ids = new Set(fatture.map((f) => f.id))
  const linee = righe('fatture_linee').filter((l) => ids.has(l.fattura_id))
  if (chiavi.length) {
    for (const f of fatture) {
      for (const l of linee.filter((x) => x.fattura_id === f.id)) {
        const voce = ((l.titolo || '') + ' ' + (l.descrizione || '')).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        if (chiavi.some((k) => voce.includes(k))) return { esito: 'fatturata', fattura: f, voce: l.titolo || l.descrizione }
      }
    }
  }
  return { esito: 'da-verificare', fattura: fatture[0], voce: linee.find((l) => l.fattura_id === fatture[0].id)?.titolo || null }
}
