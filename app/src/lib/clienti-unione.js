// Riconoscere lo stesso cliente quando arriva da fonti diverse (scritto a mano, Danea, gestionale Man Evotech, Excel).
// Funzioni pure (usate anche dalle prove). L'unione vera e propria è in unisciClienti, in preventivi/archivio.js.

export const normPiva = (v) => String(v || '').toUpperCase().replace(/\W/g, '').replace(/^IT(?=\d{11}$)/, '')
export const codici = (v) => String(v || '').split(/[;,]/).map((x) => x.trim()).filter(Boolean)
const senzaAccenti = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const FORME = /\b(s\.?\s?r\.?\s?l\.?\s?s|s\.?\s?r\.?\s?l|s\.?\s?p\.?\s?a|s\.?\s?a\.?\s?s|s\.?\s?n\.?\s?c|s\.?\s?s|s\.?\s?c\.?\s?a\.?\s?r\.?\s?l|scarl|soc\.?\s?coop|societa|cooperativa|unipersonale|a socio unico|ditta|studio|onlus|aps|asd)\b\.?/g
/** Nome senza maiuscole, accenti e punteggiatura: "SIDEXPORT S.r.l." e "Sidexport srl" sono uguali. */
export const nomeEsatto = (s) => senzaAccenti(s).replace(/\b([a-z])\.\s?(?=[a-z]\b)/g, '$1').replace(/&/g, ' e ').replace(/[^a-z0-9]+/g, ' ').trim()
/** Anche senza la forma societaria: serve solo a trovare i nomi simili. */
export const nomeBase = (s) => senzaAccenti(s).replace(FORME, ' ').replace(/&/g, ' e ').replace(/\b(di|e|del|della|dei|il|la|the)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim()

function distanza(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let r = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const n = [i]
    for (let j = 1; j <= b.length; j++) n[j] = Math.min(r[j] + 1, n[j - 1] + 1, r[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    r = n
  }
  return r[b.length]
}
export function nomiSimili(a, b) {
  const x = nomeBase(a), y = nomeBase(b)
  if (!x || !y) return false
  const xs = x.replace(/ /g, ''), ys = y.replace(/ /g, '')
  if (xs === ys) return true
  const corto = Math.min(xs.length, ys.length)
  if (corto >= 6 && distanza(xs, ys, 1) <= 1) return true
  if (corto >= 12 && distanza(xs, ys, 2) <= 2) return true
  const tx = x.split(' '), ty = y.split(' ')
  const [p, g] = tx.length <= ty.length ? [tx, ty] : [ty, tx]
  return p.join('').length >= 5 && p.every((w) => g.includes(w)) // un nome contiene tutte le parole dell'altro
}

/**
 * Cerca il cliente già presente. Restituisce { sicuro } oppure { dubbi: [clienti] }.
 * sicuro: stesso codice, stessa partita IVA, oppure stesso nome senza partite IVA diverse.
 * dubbio: nome simile, o stesso nome con partita IVA diversa. `campo` = 'cod_man' | 'cod_open' | null.
 */
export function creaRicerca(clienti, campo = null) {
  const perCod = new Map(), perPiva = new Map(), perNome = new Map()
  const metti = (m, k, c) => { if (k) { if (!m.has(k)) m.set(k, []); m.get(k).push(c) } }
  const aggiungi = (c) => {
    if (campo) for (const k of codici(c[campo])) metti(perCod, k, c)
    metti(perPiva, normPiva(c.piva), c)
    metti(perNome, nomeEsatto(c.ragione_sociale), c)
  }
  clienti.forEach(aggiungi)
  const elenco = clienti.slice()
  return {
    aggiungi: (c) => { aggiungi(c); elenco.push(c) },
    trova({ codice, piva, cf, nome }) {
      const cod = codice && perCod.get(String(codice).trim())
      if (cod?.length) return { sicuro: cod[0] }
      const pv = [normPiva(piva), normPiva(cf)].filter((x) => x.length >= 8)
      for (const p of pv) if (perPiva.has(p)) return { sicuro: perPiva.get(p)[0] }
      const conflitto = (c) => pv.length > 0 && normPiva(c.piva).length >= 8 && !pv.includes(normPiva(c.piva))
      const uguali = perNome.get(nomeEsatto(nome)) || []
      const ok = uguali.find((c) => !conflitto(c))
      if (ok) return { sicuro: ok }
      // un cliente che ha già un codice di quel gestionale è un'altra anagrafica: non è un doppione da segnalare
      const simili = elenco.filter((c) => !(campo && codici(c[campo]).length) && (uguali.includes(c) || (!conflitto(c) && nomiSimili(c.ragione_sociale, nome))))
      return simili.length ? { dubbi: simili.slice(0, 5) } : {}
    },
  }
}
export const unisciCodici = (...v) => [...new Set(v.flatMap(codici))].join('; ') || null
export function unisciProvenienza(a, b) {
  if (!a || !b) return a || b
  return a === b ? a : 'Entrambi'
}
