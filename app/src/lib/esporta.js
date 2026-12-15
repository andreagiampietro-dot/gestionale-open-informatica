// Esportazione in Excel (.xlsx) degli elenchi del gestionale.
// fogli: [{ nome, righe: [{ Colonna: valore, ... }] }]. Numeri e date restano numeri e date veri in Excel.
import * as XLSX from 'xlsx'
import { stato } from './dati.js'
import { desktop } from './piattaforma.js'

const DATA = /^\d{4}-\d{2}-\d{2}$/
function cella(v) {
  if (typeof v === 'string' && DATA.test(v)) return new Date(v + 'T00:00:00Z')
  return v === undefined ? null : v
}

/** Nome file con l'azienda scelta in alto e la data, es. "Ricorrenti - Open Informatica - 2026-12-15.xlsx". */
export function nomeFile(base) {
  const az = stato.provenienza === 'Tutti' ? '' : ' - ' + stato.provenienza
  return `${base}${az} - ${new Date().toISOString().slice(0, 10)}.xlsx`.replace(/[\\/:*?"<>|]+/g, " ")
}

export async function esportaExcel(base, fogli) {
  const wb = XLSX.utils.book_new()
  const usati = new Set()
  for (const f of fogli) {
    const righe = f.righe.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, cella(v)])))
    const ws = XLSX.utils.json_to_sheet(righe.length ? righe : [{ '': 'Nessun dato' }], { cellDates: true, dateNF: 'dd/mm/yyyy' })
    // larghezza colonne in base al contenuto
    const colonne = Object.keys(righe[0] || {})
    ws['!cols'] = colonne.map((c) => ({ wch: Math.min(60, Math.max(c.length, ...righe.slice(0, 300).map((r) => String(r[c] instanceof Date ? '00/00/0000' : r[c] ?? '').length)) + 2) }))
    ws['!autofilter'] = { ref: ws['!ref'] }
    let nome = String(f.nome).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31)
    while (usati.has(nome)) nome = nome.slice(0, 28) + ' ' + usati.size
    usati.add(nome)
    XLSX.utils.book_append_sheet(wb, ws, nome)
  }
  const dati = XLSX.write(wb, { type: 'array', bookType: 'xlsx', cellDates: true })
  const file = nomeFile(base)
  if (desktop) {
    const { save } = await import('@tauri-apps/plugin-dialog')
    const percorso = await save({ defaultPath: file, filters: [{ name: 'Excel', extensions: ['xlsx'] }] })
    if (!percorso) return null
    const { invoke } = await import('@tauri-apps/api/core')
    await invoke('salva_file', { percorso, dati: Array.from(new Uint8Array(dati)) })
    return percorso
  }
  const url = URL.createObjectURL(new Blob([dati], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const a = document.createElement('a')
  a.href = url
  a.download = file
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return file
}
