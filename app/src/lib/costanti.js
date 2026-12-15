export const PROVENIENZE = ['Open Informatica', 'Man Evotech', 'Entrambi']
export const ETICHETTA_PROVENIENZA = {
  'Open Informatica': 'Open Informatica',
  'Man Evotech': 'Man Evotech / Man Informatica',
  Entrambi: 'Entrambi',
}
export const TIPI_CLIENTE = ['Azienda', 'Professionista', 'Ente', 'Privato', 'Partner IT']
export const PRIORITA = ['Alta', 'Media', 'Bassa']
export const STATI_CLIENTE = ['Da verificare', 'Attivo', 'Dormiente', 'Prospect', 'Inattivo', 'Non utilizzare']
export const STATI_PROPOSTA = ['Da proporre', 'Proposta', 'Accettata', 'Rifiutata']
export const FASI = ['Da contattare', 'Contattato', 'Preventivo inviato', 'Negoziazione', 'Vinto', 'Perso']
export const FASI_APERTE = FASI.filter((f) => f !== 'Vinto' && f !== 'Perso')
export const TIPI_SCADENZA = ['Licenza', 'Antivirus', 'Dominio', 'Certificato SSL', 'Garanzia hardware',
  'Fine supporto sistema', 'Contratto assistenza', 'Backup', 'Altro']
export const STATI_SCADENZA = ['Da gestire', 'Proposto rinnovo', 'Rinnovato', 'Chiuso']
export const TIPI_COMMESSA = ['Canone', 'Progetto']
export const STATI_COMMESSA = ['Attiva', 'Chiusa']
export const STATI_PREVENTIVO = ['Bozza', 'In lavorazione', 'Trasmesso', 'In sospeso', 'Accettato', 'Da fatturare', 'Fatturato',
  'Non accettato', 'Annullato']
export const PREVENTIVI_APERTI = ['Bozza', 'In lavorazione', 'Trasmesso', 'In sospeso']
export const FONTI = ['Open Informatica', 'Man Evotech']
export const TIPI_ATTIVITA = ['Telefonata', 'Email', 'Visita', 'Intervento', 'Nota']

export function oggi() {
  const d = new Date()
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
export function giorniDa(data) {
  if (!data) return null
  const a = new Date(oggi() + 'T00:00:00')
  const b = new Date(String(data).slice(0, 10) + 'T00:00:00')
  return Math.round((b - a) / 86400000)
}
export function dataIt(data) {
  if (!data) return ''
  const [y, m, g] = String(data).slice(0, 10).split('-')
  return `${g}/${m}/${y}`
}
export function euro(v) {
  if (v === null || v === undefined || v === '') return ''
  return Number(v).toLocaleString('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 })
}
