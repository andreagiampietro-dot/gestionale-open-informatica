// Cifratura AES-GCM 256 con chiave derivata da una password (PBKDF2-SHA256).
// Usata per i dati locali dell'app Windows e per la cassaforte delle credenziali.
const ITERAZIONI = 600000
const enc = new TextEncoder()
const dec = new TextDecoder()

export function b64(buf) {
  let s = ''
  const b = new Uint8Array(buf)
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000))
  return btoa(s)
}
export function daB64(s) {
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
}
export function nuovoSale() {
  return b64(crypto.getRandomValues(new Uint8Array(16)))
}

export async function derivaChiave(password, sale, iterazioni = ITERAZIONI) {
  const base = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: daB64(sale), iterations: iterazioni },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function cifra(chiave, testo) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chiave, enc.encode(testo))
  const out = new Uint8Array(12 + ct.byteLength)
  out.set(iv)
  out.set(new Uint8Array(ct), 12)
  return b64(out)
}

export async function decifra(chiave, dato) {
  const b = daB64(dato)
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12) }, chiave, b.subarray(12))
  return dec.decode(pt)
}

const CONTROLLO = 'gestionale-open-informatica'
export async function creaVerifica(chiave) {
  return cifra(chiave, CONTROLLO)
}
export async function controllaVerifica(chiave, verifica) {
  try {
    return (await decifra(chiave, verifica)) === CONTROLLO
  } catch {
    return false
  }
}
