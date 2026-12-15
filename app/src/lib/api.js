import { desktop } from './piattaforma.js'

const CHIAVE_TOKEN = 'gestionale.token'
const CHIAVE_SERVER = 'gestionale.server'

export function indirizzoServer() {
  if (!desktop) return ''
  return localStorage.getItem(CHIAVE_SERVER) || ''
}
export function impostaServer(url) {
  localStorage.setItem(CHIAVE_SERVER, url.replace(/\/+$/, ''))
}
// Sul web il token resta nel browser; nell'app Windows è tenuto in memoria
// e salvato cifrato nel database locale (vedi dati.js).
let tokenCorrente = desktop ? null : localStorage.getItem(CHIAVE_TOKEN)
export function token() {
  return tokenCorrente
}
export function impostaToken(t) {
  tokenCorrente = t || null
  if (desktop) return
  if (t) localStorage.setItem(CHIAVE_TOKEN, t)
  else localStorage.removeItem(CHIAVE_TOKEN)
}

export class ErroreApi extends Error {
  constructor(stato, messaggio) {
    super(messaggio)
    this.stato = stato
  }
}

export async function chiama(azione, { corpo, query = {} } = {}) {
  const base = desktop ? indirizzoServer() + '/api/' : './api/'
  const params = new URLSearchParams({ a: azione, ...query })
  const intestazioni = { 'Content-Type': 'application/json' }
  const t = token()
  if (t) intestazioni.Authorization = 'Bearer ' + t
  let risposta
  try {
    risposta = await fetch(base + '?' + params, {
      method: corpo === undefined ? 'GET' : 'POST',
      headers: intestazioni,
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    })
  } catch {
    throw new ErroreApi(0, 'Server non raggiungibile.')
  }
  let dati = {}
  try {
    dati = await risposta.json()
  } catch {
    /* risposta non JSON */
  }
  if (!risposta.ok) throw new ErroreApi(risposta.status, dati.errore || `Errore ${risposta.status}`)
  return dati
}
