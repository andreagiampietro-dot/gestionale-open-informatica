// Rilevamento delle fatture ricorrenti: stesse voci fatturate allo stesso cliente a intervalli regolari.
import { computed } from 'vue'
import { righe, cliente, passaFiltroFonte, fonteDi, salva, elimina, idStabile } from './dati.js'
import { oggi } from './costanti.js'

const MESI = /\b(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre|gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic|trimestre|semestre|bimestre|anno|mese|i|ii|iii|iv|1°|2°|3°|4°|prima|primo|seconda|secondo|terza|terzo|quarta|quarto|quinta|quinto|sesta|sesto|settima|settimo|ottava|ottavo|nona|nono|decima|decimo|undicesima|undicesimo|dodicesima|dodicesimo|rata|rate)\b/g
export function normalizza(titolo) {
  return String(titolo || '').toLowerCase()
    .replace(/\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}/g, ' ')
    .replace(MESI, ' ')
    .replace(/\d+/g, ' ')
    .replace(/[^a-zà-ù ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// regole condivise con l'analisi del database Man Evotech
const DAL = '2023-01-01'
const ESCLUDI = /\b(saldo|acconto|rata|anticipo)\b/i
// "rata" va bene quando è la rata di un servizio continuativo (es. "Dodicesima rata mantenimento sito")
const RATA_DI_SERVIZIO = /\brata\b.*\b(mantenimento|manutenzione|canone|assistenza|abbonamento|noleggio|hosting|annual[ei])\b|\b(mantenimento|manutenzione|canone|assistenza|abbonamento|noleggio|hosting|annual[ei])\b.*\brata\b/i
// voci fatturate una volta sola ma con un periodo di 12 mesi scritto nel testo (es. "Viglietti da Gennaio a Dicembre 2026")
const PERIODO_ANNUO = /gennaio\s*(-|a|al|\/)\s*dicembre|\b(12|dodici)\s*mesi\b|\b1\s*anno\b|\b(canone|abbonamento|assistenza|hosting|manutenzione)\s+annual[ei]\b|\bannual[ei]\b.*\b(canone|abbonamento|assistenza|hosting|manutenzione)\b|\b(dal\s+)?1\s*[a-z]+\s+(20\d\d\s+)?al\s+3[01]\s*[a-z]+/i
// periodi che non sono canoni: garanzie, estensioni, noleggi una tantum
const NON_CANONE = /garanzi|estension|saldo|acconto|anticipo|sviluppo|realizzazione|progett|storno|inclus/i

// voci che bastano due volte per dire che è un canone: servizi annuali o periodi dichiarati nel titolo
// (es. "Viglietti da Gennaio a Dicembre 2026", "Frenello 1 Anno", "Hosting 12 mesi")
const BASTANO_DUE = /\b(canone|rinnovo|annual[ei]|annuo|abbonamento|assistenza|manutenzione|mantenimento|hosting|licenz[ae])\b|gennaio\s*(-|a|al)\s*dicembre|\b(dal\s+)?1\s*[a-z]+\s+al\s+3[01]\s*[a-z]+|\b(12|dodici)\s*mesi\b|\b1\s*anno\b/i

export const CADENZE = [
  { nome: 'Mensile', giorni: 30, max: 45 },
  { nome: 'Bimestrale', giorni: 61, max: 75 },
  { nome: 'Trimestrale', giorni: 91, max: 120 },
  { nome: 'Quadrimestrale', giorni: 122, max: 150 },
  { nome: 'Semestrale', giorni: 182, max: 240 },
  { nome: 'Annuale', giorni: 365, max: 450 },
]
const giorniTra = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 86400000)
export function aggiungiGiorni(data, g) {
  const x = new Date(data + 'T00:00:00')
  x.setDate(x.getDate() + g)
  return x.toISOString().slice(0, 10)
}
function aggiungiMesi(data, m) {
  const x = new Date(data + 'T00:00:00')
  const giorno = x.getDate()
  x.setDate(1)
  x.setMonth(x.getMonth() + m)
  x.setDate(Math.min(giorno, new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate()))
  return x.toISOString().slice(0, 10)
}
const MESI_PER = { Mensile: 1, Bimestrale: 2, Trimestrale: 3, Quadrimestrale: 4, Semestrale: 6, Annuale: 12 }
export function prossima(data, cadenza) {
  return aggiungiMesi(data, MESI_PER[cadenza] || 12)
}

const PAROLE_DI_CONTORNO = new Set(['adwords', 'google', 'ads'])

/** Chiave che raggruppa una voce ricorrente: cliente + azienda che fattura + voce normalizzata. */
export function chiaveRicorrenza(f, l) {
  const testo = normalizza(l.titolo) || normalizza(l.descrizione).slice(0, 60)
  // stessa voce scritta in modi diversi: "Acchiappatalpe Adwords", "Adwords Acchiappatalpe", "Acchiappa Talpe"
  const voce = testo.split(' ').filter((p) => p && !PAROLE_DI_CONTORNO.has(p)).sort().join('') || testo.replace(/ /g, '')
  if (!voce) return null
  return f.cliente_id + '|' + (fonteDi(f.fonte) || '') + '|' + voce
}

/** Elenco delle ricorrenze rilevate dalle fatture (tutte le provenienze). */
const ricorrenzeCalcolate = computed(() => {
  const fatture = new Map(righe('fatture').map((f) => [f.id, f]))
  const gruppi = new Map()
  for (const l of righe('fatture_linee')) {
    const f = fatture.get(l.fattura_id)
    if (!f || !f.data || f.data < DAL) continue
    if (ESCLUDI.test(l.titolo || '') && !RATA_DI_SERVIZIO.test(l.titolo || '')) continue
    const k = chiaveRicorrenza(f, l)
    if (!k) continue
    const fonte = fonteDi(f.fonte) || cliente(f.cliente_id)?.provenienza
    let g = gruppi.get(k)
    if (!g) gruppi.set(k, (g = { cliente_id: f.cliente_id, fonte, voce: l.titolo, categoria: l.categoria, perData: new Map() }))
    g.perData.set(f.data, (g.perData.get(f.data) || 0) + (Number(l.imponibile) || 0))
    g.voce = l.titolo || g.voce
    g.testo = (l.titolo || '') + ' ' + (l.descrizione || '')
    g.categoria = l.categoria || g.categoria
  }
  const out = []
  // data di riferimento: oggi, oppure l'ultima fattura importata se i dati si fermano prima
  // (es. export aggiornato a fine mese), così non risultano in ritardo canoni ancora da fatturare
  let ultimaGlobale = ''
  for (const f of fatture.values()) if (f.data && f.data > ultimaGlobale) ultimaGlobale = f.data
  const oggiS = ultimaGlobale && ultimaGlobale < oggi() ? ultimaGlobale : oggi()
  for (const [chiave, g] of gruppi) {
    const date = [...g.perData.keys()].sort()
    // fatturata una volta sola: vale come canone annuale se il testo dichiara un periodo di 12 mesi
    if (date.length === 1) {
      if (!PERIODO_ANNUO.test(g.testo) || NON_CANONE.test(g.testo)) continue
      const ultima = date[0]
      const importo = g.perData.get(ultima)
      const attesa = prossima(ultima, 'Annuale')
      const ritardo = giorniTra(attesa, oggiS)
      out.push({ chiave, cliente_id: g.cliente_id, fonte: g.fonte, voce: g.voce, categoria: g.categoria, cadenza: 'Annuale', giorni: 365,
        volte: 1, daTesto: true, prima: ultima, ultima, importo, medio: importo, annuo: importo, prossima: attesa,
        stato: ritardo <= 15 ? 'Attiva' : ritardo <= 200 ? 'In ritardo' : 'Interrotta', storico: [{ data: ultima, importo }] })
      // una fattura sola e periodo già finito da tempo: non si mostra (sarebbe solo rumore tra le interrotte)
      if (out[out.length - 1].stato === 'Interrotta') out.pop()
      continue
    }
    const intervalli = date.slice(1).map((d, i) => giorniTra(date[i], d)).filter((x) => x > 10)
    if (!intervalli.length) continue
    const ord = [...intervalli].sort((a, b) => a - b)
    const mediana = ord[Math.floor(ord.length / 2)]
    const cad = CADENZE.find((c) => mediana <= c.max)
    if (!cad) continue
    const regolari = intervalli.filter((x) => Math.abs(x - cad.giorni) <= cad.giorni * 0.35).length
    // servono almeno 3 fatture con cadenza regolare, oppure 2 annuali
    if (date.length < 3 && !BASTANO_DUE.test(g.voce || '')) continue
    if (regolari / intervalli.length < 0.6) continue
    const ultima = date[date.length - 1]
    const importi = date.slice(-3).map((d) => g.perData.get(d))
    const importo = g.perData.get(ultima)
    const medio = importi.reduce((s, x) => s + x, 0) / importi.length
    const attesa = prossima(ultima, cad.nome)
    const ritardo = giorniTra(attesa, oggiS)
    const stato = ritardo <= 15 ? 'Attiva' : ritardo <= 200 ? 'In ritardo' : 'Interrotta'
    out.push({ chiave, cliente_id: g.cliente_id, fonte: g.fonte, voce: g.voce, categoria: g.categoria, cadenza: cad.nome, giorni: cad.giorni,
      volte: date.length, prima: date[0], ultima, importo, medio, annuo: medio * (365 / cad.giorni), prossima: attesa, stato,
      storico: date.map((d) => ({ data: d, importo: g.perData.get(d) })) })
  }
  return out
})

// --- correzioni a mano (restano anche dopo nuove importazioni): tabella impostazioni, chiave "ricorrenza:<chiave>"
export const PREFISSO_CORREZIONE = 'ricorrenza:'
export const correzioni = computed(() => {
  const m = new Map()
  for (const r of righe('impostazioni')) {
    if (!String(r.chiave || '').startsWith(PREFISSO_CORREZIONE)) continue
    try { m.set(r.chiave.slice(PREFISSO_CORREZIONE.length), { ...JSON.parse(r.valore || '{}'), id: r.id }) } catch { /* valore non valido */ }
  }
  return m
})
function applicaCorrezione(r, o) {
  if (!o) return r
  const x = { ...r, manuale: true, correzione: o, nota: o.nota || null }
  // le correzioni su date e stato valgono finché non arriva una fattura più recente di quando sono state fatte
  const ancoraValida = !o.ultima_al || r.ultima <= o.ultima_al
  if (o.escluso) x.escluso = true
  if (o.cadenza) {
    const c = CADENZE.find((k) => k.nome === o.cadenza)
    if (c) { x.cadenza = c.nome; x.giorni = c.giorni; x.prossima = prossima(r.ultima, c.nome) }
  }
  if (o.importo !== null && o.importo !== undefined && o.importo !== '') { x.medio = Number(o.importo); x.importo = Number(o.importo) }
  x.annuo = x.medio * (365 / x.giorni)
  if (o.prossima && ancoraValida) x.prossima = o.prossima
  const ritardo = giorniTra(x.prossima, oggi())
  x.stato = ritardo <= 15 ? 'Attiva' : ritardo <= 200 ? 'In ritardo' : 'Interrotta'
  if (o.cessata && ancoraValida) { x.stato = 'Interrotta'; x.cessata = true }
  return x
}
const ricorrenzeCorrette = computed(() => ricorrenzeCalcolate.value.map((r) => applicaCorrezione(r, correzioni.value.get(r.chiave))))
/** Ricorrenze considerate canoni (tutte le provenienze), con le correzioni a mano. */
export const ricorrenze = computed(() => ricorrenzeCorrette.value.filter((r) => !r.escluso))
/** Voci segnate a mano come "non è un canone": si possono ripristinare. */
export const ricorrenzeEscluse = computed(() => ricorrenzeCorrette.value.filter((r) => r.escluso
  && cliente(r.cliente_id) && passaFiltroFonte(r.fonte, r.cliente_id)))

export const ricorrenzeVisibili = computed(() => ricorrenze.value.filter((r) => {
  return cliente(r.cliente_id) && passaFiltroFonte(r.fonte, r.cliente_id)
}))

/** Previsione mese per mese delle prossime fatture ricorrenti (solo ricorrenze attive o in ritardo). */
export function previsione(elenco, mesi = 12) {
  const inizio = oggi().slice(0, 7)
  const fine = aggiungiMesi(oggi().slice(0, 8) + '01', mesi).slice(0, 7)
  const perMese = {}
  for (const r of elenco) {
    if (r.stato === 'Interrotta') continue
    let d = r.prossima
    let guardia = 0
    while (d.slice(0, 7) < fine && guardia++ < 400) {
      const m = d.slice(0, 7) < inizio ? inizio : d.slice(0, 7)
      ;(perMese[m] ||= { mese: m, totale: 0, voci: [] })
      perMese[m].totale += r.medio
      perMese[m].voci.push({ ...r, data: d })
      d = prossima(d, r.cadenza)
    }
  }
  return Object.values(perMese).sort((a, b) => a.mese.localeCompare(b.mese))
}

/** Salva la correzione a mano di una voce (dati: escluso, cessata, importo, cadenza, prossima, nota). */
export async function salvaCorrezione(r, dati) {
  const prima = correzioni.value.get(r.chiave)
  const valore = JSON.stringify({ ...dati, ultima_al: r.ultima, il: oggi() })
  await salva('impostazioni', { id: prima?.id || await idStabile('ricorrenza', r.chiave), chiave: PREFISSO_CORREZIONE + r.chiave, valore })
}
/** Torna al calcolo automatico. */
export async function togliCorrezione(r) {
  const prima = correzioni.value.get(r.chiave)
  if (prima) await elimina('impostazioni', prima.id)
}
