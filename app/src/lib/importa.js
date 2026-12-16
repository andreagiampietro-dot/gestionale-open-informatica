// Importazione dal gestionale Excel (Gestionale_Open_Informatica.xlsx, versione 1).
import * as XLSX from 'xlsx'
import { righe, salvaMolte, sincronizza, idStabile, stato } from './dati.js'

function testo(v) {
  if (v === null || v === undefined) return null
  const s = String(v).trim()
  return s === '' || s === '—' ? null : s
}
function data(v) {
  if (!v) return null
  if (v instanceof Date) {
    return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
  }
  const s = String(v).trim()
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (m) return `${m[1]}-${m[2]}-${m[3]}`
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
  return null
}
function numero(v) {
  if (v === null || v === undefined || v === '') return null
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
function foglio(wb, nome) {
  const ws = wb.Sheets[nome]
  return ws ? XLSX.utils.sheet_to_json(ws, { defval: null, raw: true }) : []
}
const esempio = (r) => String(r.Note || '').startsWith('RIGA DI ESEMPIO')

/** Legge il file e restituisce un'anteprima con le righe da importare. */
export async function analizza(file) {
  await sincronizza().catch(() => {}) // dati aggiornati dal server, per non creare doppioni
  const wb = XLSX.read(await file.arrayBuffer(), { cellDates: true })
  if (!wb.Sheets.Clienti && wb.Sheets[FOGLIO_PIANO]) return analizzaPiano(wb)
  if (!wb.Sheets.Clienti) throw new Error('Nel file manca il foglio "Clienti" (o "Piano commerciale").')

  const esistentiCodice = new Map()
  const esistentiPiva = new Map()
  const esistentiNome = new Map()
  for (const c of righe('clienti')) {
    if (c.codice) esistentiCodice.set(c.codice, c)
    if (c.piva) esistentiPiva.set(c.piva.toUpperCase(), c)
    esistentiNome.set(c.ragione_sociale.toLowerCase(), c)
  }

  const clienti = []
  const aggiornati = new Map() // clienti già presenti (es. creati da Easyfatt) completati con i dati dell'Excel
  const proposte = []
  const fatturato = []
  const idPerNome = new Map([...esistentiNome].map(([n, c]) => [n, c.id]))
  let saltati = 0
  for (const r of foglio(wb, 'Clienti')) {
    const nome = testo(r['Ragione sociale'])
    if (!nome) continue
    const codice = testo(r.ID)
    const piva = testo(r['Partita IVA'])
    const prov = testo(r['Provenienza'])
    const esistente = (codice && esistentiCodice.get(codice)) || (piva && esistentiPiva.get(piva.toUpperCase())) ||
        esistentiNome.get(nome.toLowerCase())
    let id
    if (esistente) {
      // cliente già presente: non si sovrascrive nulla, si riempiono solo i campi vuoti
      saltati++
      id = esistente.id
      idPerNome.set(nome.toLowerCase(), id)
      const agg = aggiornati.get(id) || { ...esistente }
      let cambiato = false
      const metti = (campo, valore) => {
        if (valore && (!agg[campo] || (campo === 'settore' && agg[campo] === 'Da classificare'))) { agg[campo] = valore; cambiato = true }
      }
      metti('codice', codice)
      metti('cod_open', testo(r['Cod. Open']))
      metti('tipo', testo(r.Tipo))
      metti('settore', testo(r.Settore))
      metti('priorita', testo(r['Priorità']))
      metti('servizi_attuali', testo(r['Servizi attuali']))
      metti('prossima_azione', testo(r['Prossima azione']))
      metti('note', testo(r.Note))
      if (prov === 'Entrambi' && agg.provenienza !== 'Entrambi') { agg.provenienza = 'Entrambi'; cambiato = true }
      if (cambiato) aggiornati.set(id, agg)
    } else {
    // id stabile: lo stesso Excel importato sul PC e sul web produce gli stessi clienti
    id = await idStabile('excel', 'clienti', codice || (piva ? piva.toUpperCase() : nome.toLowerCase()))
    idPerNome.set(nome.toLowerCase(), id)
    clienti.push({
      id,
      codice,
      ragione_sociale: nome,
      provenienza: ['Open Informatica', 'Man Evotech', 'Entrambi'].includes(prov) ? prov : 'Open Informatica',
      cod_open: testo(r['Cod. Open']),
      tipo: testo(r.Tipo),
      settore: testo(r.Settore),
      priorita: testo(r['Priorità']),
      stato: testo(r.Stato),
      citta: testo(r['Città']),
      prov: testo(r['Prov.']),
      cap: testo(r.CAP),
      indirizzo: testo(r.Indirizzo),
      piva,
      email: testo(r.Email),
      telefono: testo(r.Telefono),
      servizi_attuali: testo(r['Servizi attuali']),
      prossima_azione: testo(r['Prossima azione']),
      data_prossima_azione: data(r['Data prossima azione']),
      ultima_fattura: data(r['Ultima fattura IT Man Evotech']),
      note: testo(r.Note),
    })
    }
    for (const k of Object.keys(r)) {
      const m = k.match(/^Fatt\. IT Man Evotech (\d{4})/)
      const imp = m ? numero(r[k]) : null
      if (imp) fatturato.push({ cliente_id: id, anno: Number(m[1]), fonte: 'Man Evotech IT', importo: imp })
    }
    ;['Proposta 1', 'Proposta 2', 'Proposta 3'].forEach((k, i) => {
      const s = testo(r[k])
      if (s) proposte.push({ cliente_id: id, servizio: s, ordine: i + 1, stato: 'Da proporre' })
    })
  }

  const nomiCatalogo = new Set(righe('catalogo').map((s) => s.servizio.toLowerCase()))
  const catalogo = []
  foglio(wb, 'Catalogo').forEach((r, i) => {
    const s = testo(r.Servizio)
    if (!s || !testo(r.Linea) || nomiCatalogo.has(s.toLowerCase())) return
    catalogo.push({ servizio: s, linea: testo(r.Linea), tipo: testo(r.Tipo), prezzo: testo(r['Prezzo indicativo']),
      descrizione: testo(r.Descrizione), ordine: i + 1, attivo: 1 })
  })

  const trattative = []
  for (const r of foglio(wb, 'Pipeline')) {
    const cid = idPerNome.get(String(testo(r.Cliente) || '').toLowerCase())
    if (!cid || esempio(r)) continue
    trattative.push({ cliente_id: cid, servizio: testo(r.Servizio), fase: testo(r.Fase) || 'Da contattare',
      valore_una_tantum: numero(r['Valore una tantum (€)']), canone_mensile: numero(r['Canone mensile (€)']),
      data_apertura: data(r['Data apertura']), prossima_azione: testo(r['Prossima azione']),
      data_prossima_azione: data(r['Data prossima azione']), note: testo(r.Note) })
  }

  const scadenze = []
  for (const r of foglio(wb, 'Scadenze')) {
    const cid = idPerNome.get(String(testo(r.Cliente) || '').toLowerCase())
    if (!cid || esempio(r)) continue
    scadenze.push({ cliente_id: cid, tipo: testo(r.Tipo), descrizione: testo(r.Descrizione),
      data_scadenza: data(r['Data scadenza']), stato: testo(r.Stato) || 'Da gestire', note: testo(r.Note) })
  }

  // id stabili anche per le righe collegate
  for (const p of proposte) p.id = await idStabile('excel', 'proposte', p.cliente_id, p.servizio.toLowerCase())
  for (const c of catalogo) c.id = await idStabile('excel', 'catalogo', c.servizio.toLowerCase())
  for (const f of fatturato) f.id = await idStabile('excel', 'fatturato', f.cliente_id, f.anno, f.fonte)
  for (const t of trattative) t.id = await idStabile('excel', 'trattative', t.cliente_id, t.servizio, t.data_apertura)
  for (const s of scadenze) s.id = await idStabile('excel', 'scadenze', s.cliente_id, s.tipo, s.descrizione, s.data_scadenza)
  // righe collegate già presenti (stesso id) non si toccano: lo stato di una proposta cambiato a mano resta
  // anche le righe eliminate a mano (o tolte da un piano commerciale) non tornano
  const nuove = (tabella, l) => { const ids = new Set(Object.keys(stato.tabelle[tabella])); return l.filter((x) => !ids.has(x.id)) }
  clienti.push(...aggiornati.values())
  return { clienti, proposte: nuove('proposte', proposte), catalogo, trattative: nuove('trattative', trattative),
    scadenze: nuove('scadenze', scadenze), fatturato, saltati, completati: aggiornati.size }
}

// --- Piano commerciale (es. Piano_dormienti_Open_Informatica.xlsx)
// Aggiorna clienti già presenti: priorità, postazioni, prossima azione e data vengono sostituite;
// le considerazioni vanno in un blocco delle note (rimpiazzato a ogni importazione, il resto delle note resta);
// le proposte arrivano con il loro motivo. Le proposte generiche automatiche (Da proporre, senza motivo)
// non presenti nel piano vengono tolte. Lo stato del cliente non si tocca.
const FOGLIO_PIANO = 'Piano commerciale'
const INIZIO_NOTE = '--- Analisi commerciale ---'
const FINE_NOTE = '--- fine analisi ---'

export function noteConAnalisi(note, titolo, testo) {
  const blocco = `${INIZIO_NOTE}\n${titolo}\n${testo}\n${FINE_NOTE}`
  const prima = note || ''
  const i = prima.indexOf(INIZIO_NOTE)
  const j = prima.indexOf(FINE_NOTE)
  if (i >= 0 && j > i) return (prima.slice(0, i) + blocco + prima.slice(j + FINE_NOTE.length)).trim()
  return prima.trim() ? `${prima.trim()}\n\n${blocco}` : blocco
}

async function analizzaPiano(wb) {
  const perCod = new Map()
  const perPiva = new Map()
  const perNome = new Map()
  const normPiva = (v) => String(v || '').toUpperCase().replace(/^IT/, '').replace(/\s/g, '')
  for (const c of righe('clienti')) {
    if (c.cod_open) perCod.set(String(c.cod_open), c)
    if (c.piva) perPiva.set(normPiva(c.piva), c)
    perNome.set(c.ragione_sociale.trim().toLowerCase(), c)
  }
  const proposteEsistenti = righe('proposte')
  const clienti = []
  const proposte = []
  const nonTrovati = []
  let nuove = 0
  let aggiornate = 0
  let rimosse = 0
  for (const r of foglio(wb, FOGLIO_PIANO)) {
    const nome = testo(r['Ragione sociale'])
    if (!nome) continue
    const cod = testo(r['Cod. Open'])
    const piva = testo(r['Partita IVA'])
    const c = (cod && perCod.get(cod)) || (piva && perPiva.get(normPiva(piva))) || perNome.get(nome.toLowerCase())
    if (!c) { nonTrovati.push(nome); continue }
    const agg = { ...c }
    const priorita = testo(r['Priorità'])
    if (priorita) agg.priorita = priorita
    const post = numero(r.Postazioni)
    if (post) agg.postazioni = post
    agg.prossima_azione = testo(r['Prossima azione'])
    agg.data_prossima_azione = data(r['Data prossima azione'])
    const righeNote = [
      testo(r.Gruppo) && `Gruppo: ${testo(r.Gruppo)}`,
      testo(r.Considerazioni),
      testo(r['Ultimi acquisti']) && `Ultimi acquisti: ${testo(r['Ultimi acquisti'])}`,
      numero(r['Potenziale canone annuo stimato (€)']) && `Potenziale canone stimato: ${numero(r['Potenziale canone annuo stimato (€)'])} €/anno`,
    ].filter(Boolean)
    const titolo = testo(r.Titolo) || `Piano clienti dormienti (${new Date().toLocaleDateString('it-IT')})`
    agg.note = noteConAnalisi(c.note, titolo, righeNote.join('\n'))
    clienti.push(agg)

    const delCliente = proposteEsistenti.filter((p) => p.cliente_id === c.id)
    const nelPiano = new Set()
    for (let i = 1; i <= 5; i++) {
      const servizio = testo(r[`Proposta ${i}`])
      if (!servizio) continue
      const motivo = testo(r[`Motivo ${i}`])
      nelPiano.add(servizio.toLowerCase())
      const gia = delCliente.find((p) => p.servizio.toLowerCase() === servizio.toLowerCase())
      if (gia) {
        // stato scelto a mano resta; si aggiornano motivo e ordine
        proposte.push({ ...gia, motivo: motivo || gia.motivo, ordine: i })
        aggiornate++
      } else {
        proposte.push({ id: await idStabile('piano', 'proposte', c.id, servizio.toLowerCase()), cliente_id: c.id, servizio, ordine: i,
          stato: 'Da proporre', motivo })
        nuove++
      }
    }
    for (const p of delCliente) {
      if (nelPiano.has(p.servizio.toLowerCase())) continue
      if (p.stato === 'Da proporre' && !p.motivo) { proposte.push({ ...p, deleted: 1 }); rimosse++ }
    }
  }
  return { clienti, proposte, catalogo: [], trattative: [], scadenze: [], fatturato: [], saltati: 0, completati: clienti.length,
    piano: { clienti: clienti.length, nuove, aggiornate, rimosse, nonTrovati } }
}

export async function importa(anteprima) {
  for (const t of ['catalogo', 'clienti', 'proposte', 'trattative', 'scadenze', 'fatturato']) {
    if (anteprima[t].length) await salvaMolte(t, anteprima[t])
  }
}
