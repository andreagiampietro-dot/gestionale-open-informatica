// Importazione dal gestionale Excel (Gestionale_Open_Informatica.xlsx, versione 1).
import * as XLSX from 'xlsx'
import { righe, salvaMolte, sincronizza, idStabile } from './dati.js'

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
  if (!wb.Sheets.Clienti) throw new Error('Nel file manca il foglio "Clienti".')

  const esistentiCodice = new Map()
  const esistentiPiva = new Map()
  const esistentiNome = new Map()
  for (const c of righe('clienti')) {
    if (c.codice) esistentiCodice.set(c.codice, c)
    if (c.piva) esistentiPiva.set(c.piva.toUpperCase(), c)
    esistentiNome.set(c.ragione_sociale.toLowerCase(), c)
  }

  const clienti = []
  const proposte = []
  const fatturato = []
  const idPerNome = new Map([...esistentiNome].map(([n, c]) => [n, c.id]))
  let saltati = 0
  for (const r of foglio(wb, 'Clienti')) {
    const nome = testo(r['Ragione sociale'])
    if (!nome) continue
    const codice = testo(r.ID)
    const piva = testo(r['Partita IVA'])
    if ((codice && esistentiCodice.has(codice)) || (piva && esistentiPiva.has(piva.toUpperCase())) ||
        esistentiNome.has(nome.toLowerCase())) {
      saltati++
      continue
    }
    // id stabile: lo stesso Excel importato sul PC e sul web produce gli stessi clienti
    const id = await idStabile('excel', 'clienti', codice || (piva ? piva.toUpperCase() : nome.toLowerCase()))
    idPerNome.set(nome.toLowerCase(), id)
    const prov = testo(r['Provenienza'])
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
  return { clienti, proposte, catalogo, trattative, scadenze, fatturato, saltati }
}

export async function importa(anteprima) {
  for (const t of ['catalogo', 'clienti', 'proposte', 'trattative', 'scadenze', 'fatturato']) {
    if (anteprima[t].length) await salvaMolte(t, anteprima[t])
  }
}
