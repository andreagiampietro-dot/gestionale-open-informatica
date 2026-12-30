// Contenuto di un preventivo (salvato in preventivi.dati come JSON), totali, numerazione e controlli.
// Funzioni pure, senza archivio: le usano l'interfaccia, il generatore Word e le prove.
//
// IMPORTANTE: tutto ciò che è interno (costo, ricarico, modello esatto, link, codice) sta in voce.int e in dati.interno.
// Il documento per il cliente si genera SOLO da perCliente(dati), che copia i campi uno per uno e non contiene mai quelli interni.

export const TIPI_VOCE = [
  ['una_tantum', 'Una tantum'], ['annuale', 'Canone annuale'], ['mensile', 'Canone mensile'],
  ['opz_una', 'Opzione, una tantum'], ['opz_annuale', 'Opzione, annuale'],
]
export const NOME_TIPO = Object.fromEntries(TIPI_VOCE)
export const eOpzione = (t) => String(t).startsWith('opz_')
export const MAX_DATI = 60000 // il server tronca i testi a 65.000 caratteri

export const num = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  const s = String(v ?? '').replace(/[€\s]/g, '')
  const x = Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s)
  return Number.isFinite(x) ? x : 0
}
export const tondo = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100
export const importo = (v) => tondo(v).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')
export const dataIta = (d) => String(d || '').slice(0, 10).split('-').reverse().join('/')
export const piuGiorni = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
export const totaleVoce = (v) => (v.compreso ? 0 : tondo(tondo(num(v.prezzo)) * (num(v.qta) || 0)))
export const DA_PREVENTIVARE = 'da preventivare'
/** Tariffa oraria come va scritta nel documento; '' se Andrea non l'ha indicata (nessun valore predefinito). */
export const tariffaOraria = (d) => (num(d.tariffa_oraria) > 0 ? `€${importo(num(d.tariffa_oraria))}/ora` : '')
/** Il preventivo cita la tariffa oraria? (riga "Attività aggiuntive" delle opzioni o segnaposto [tariffa oraria] nei testi) */
export const usaTariffa = (d, fonte) => /\[tariffa oraria\]/i.test(JSON.stringify(d.sezioni || []) + d.proposta + d.condizioni + d.escluse)
  || (fonte === 'Man Evotech' && (d.sezioni || []).some((s) => (s.voci || []).some((v) => eOpzione(v.tipo))))
/** Prezzo al cliente dal costo e dal ricarico in percentuale. */
export const prezzoDaCosto = (costo, ricarico) => tondo(num(costo) * (1 + num(ricarico) / 100))

export function totali(dati) {
  const t = { una_tantum: 0, annuale: 0, mensile: 0, opz_una: 0, opz_annuale: 0 }
  for (const s of dati.sezioni || []) for (const v of s.voci || []) t[v.tipo in t ? v.tipo : 'una_tantum'] += totaleVoce(v)
  for (const k of Object.keys(t)) t[k] = tondo(t[k])
  return { ...t, primo_anno: tondo(t.una_tantum + t.annuale + t.mensile * 12) }
}
/** Costo e margine (solo uso interno). Le voci senza costo restano fuori dal margine. */
export function margini(dati) {
  let costo = 0, ricavo = 0
  for (const s of dati.sezioni || []) for (const v of s.voci || []) {
    if (eOpzione(v.tipo) || !num(v.int?.costo)) continue
    costo += num(v.int.costo) * (num(v.qta) || 0)
    ricavo += totaleVoce(v)
  }
  return { costo: tondo(costo), margine: tondo(ricavo - costo) }
}

// --- testi standard delle due aziende, presi dai modelli in uso
export const STANDARD = {
  'Open Informatica': {
    saluto: 'Spett.le Azienda,',
    lettera: 'a seguito di Vs gentile richiesta, siamo con la presente a formulare la nostra migliore offerta relativa a **[oggetto]**, secondo quanto meglio specificato nella proposta di fornitura alle pagine successive.\n\nRimanendo a disposizione per ogni eventuale chiarimento e ringraziando per l’opportunità, porgiamo i nostri più cordiali saluti.',
    premessa: 'Costituisce oggetto del presente accordo la regolamentazione per la fornitura, da parte di Open Informatica, dei servizi specificamente indicati nel presente documento. Il carattere della fornitura è da intendersi a **“corpo”**.\n\nI dati ricevuti da Open Informatica rimarranno di proprietà del Committente e non potrà essere fatto uso di tali dati al di fuori delle attività descritte nella presente offerta.',
    pagamento: '30 giorni d.f.f.m.',
    condizioni: 'Open Informatica non è in alcun modo responsabile dell’eventuale perdita di dati o disservizi dovuti a danneggiamenti di strutture, rotture hardware non prevedibili, eventi naturali, non curanza da parte del personale interno che non si attiene alle procedure indicate.\nOpen Informatica si impegna a non divulgare nessun dato del Committente.\nUlteriori funzionalità o attività non comprese nella presente offerta vanno preventivate separatamente, previa valutazione della fattibilità.',
    disdetta: 'Disdetta del servizio: il canone annuale si intende a tacito rinnovo. È possibile disdire il servizio inviando una e-mail a **openinformatica@pec.openinformatica.it** con almeno 30 giorni di preavviso rispetto alla scadenza.',
    email: 'Buongiorno,\n\nin allegato la nostra offerta n. {numero} relativa a {oggetto}.\n\nL’offerta è valida {validita} giorni. Per accettazione è sufficiente restituirla firmata.\n\nResto a disposizione per ogni chiarimento.\n\nCordiali saluti\nAndrea Giampietro\nOpen Informatica',
  },
  'Man Evotech': {
    saluto: 'Spett.le Azienda,',
    lettera: 'come da accordi intercorsi, siamo a formulare la nostra migliore offerta relativa alla fornitura in oggetto, dettagliata nella proposta di fornitura alle pagine seguenti.\n\nRimanendo a disposizione per ogni eventuale chiarimento e ringraziando per l’opportunità, porgiamo cordiali saluti.',
    premessa: 'Costituisce oggetto del presente accordo la regolamentazione per la fornitura, da parte di Man Evotech, dei prodotti e servizi specificamente indicati nel presente, il carattere della fornitura è da intendersi a “**corpo**”\n\nI dati ricevuti da MAN Evotech rimarranno di proprietà del Committente e non potrà essere fatto uso di tali dati al di fuori delle attività descritte dal contratto.',
    proposta: '[Descrizione generale dell’oggetto dell’offerta: cosa viene fornito, perimetro dell’intervento e obiettivi per il Committente.]\n\nIl Committente fornirà tutte le informazioni necessarie allo svolgimento delle attività. Tutti i dati di input saranno concordati ed accettati durante la riunione di avvio attività.',
    pagamento: '30 giorni d.f.f.m.',
    condizioni: 'Eventuali modifiche o richieste aggiuntive non comprese/esplicate nel presente preventivo verranno quotate separatamente.\nMAN Evotech S.r.l. non potrà essere ritenuta responsabile per eventuali malfunzionamenti, interruzioni o problematiche derivanti da servizi o prodotti di terze parti;\nIn caso di mancato pagamento entro le scadenze concordate, ci riserviamo la possibilità di sospendere temporaneamente i servizi collegati alla fornitura fino alla regolarizzazione della posizione amministrativa.',
    disdetta: 'Disdetta servizio: il canone annuale viene inteso a tacito rinnovo, è possibile disdire il servizio inviando una e-mail a amministrazione@manevotech.com con almeno 30gg di preavviso rispetto alla data di scadenza (fa fede data ordine);',
    email: 'Buongiorno,\n\nin allegato la nostra offerta n. {numero} relativa a {oggetto}.\n\nL’offerta è valida {validita} giorni. Per accettazione è sufficiente restituirla firmata.\n\nResto a disposizione per ogni chiarimento.\n\nCordiali saluti\nAndrea Giampietro\nMAN Evotech S.r.l. – Direttore Divisione Informatica',
  },
}

export function destinatarioDa(c) {
  if (!c) return { nome: '', righe: '', piva: '', email: '', ca: '' }
  const luogo = [c.cap, c.citta].filter(Boolean).join(' ') + (c.prov ? ` (${c.prov})` : '')
  const email = String(c.email || '').split(/[\s;,]+/).find((x) => x.includes('@')) || ''
  return { nome: c.ragione_sociale || '', righe: [c.indirizzo, luogo.trim()].filter(Boolean).join('\n'), piva: c.piva || '', email, ca: c.referente || '' }
}
export function voceVuota(id, x = {}) {
  return { id, descrizione: '', dettaglio: '', tipo: 'una_tantum', qta: 1, prezzo: '', compreso: false, da_confermare: false, ...x,
    int: { codice: '', oggetto: '', modello: '', costo: '', ricarico: '', link: '', mostra_modello: false, ...(x.int || {}) } }
}
export function datiVuoti(fonte, cliente) {
  const s = STANDARD[fonte]
  return { v: 1, dest: destinatarioDa(cliente), saluto: s.saluto, oggetto: '', lettera: s.lettera, premessa: s.premessa, proposta: s.proposta || '', sezioni: [],
    escluse: '', pagamento: s.pagamento, acconto: '', consegna: '', garanzia: '', validita: 30, condizioni: s.condizioni, disdetta: s.disdetta, tariffa_oraria: '',
    interno: { cond_pagamento: 'B.B. 30 GG F.M.', riferimento: cliente?.referente || '', note: '' } }
}
export function leggiDati(p) {
  if (!p?.dati) return null
  try { const d = JSON.parse(p.dati); return d && d.v === 1 ? d : null } catch { return null }
}

/** Solo ciò che il cliente può vedere. Elenco chiuso di campi: un nuovo campo interno non può finirci per sbaglio. */
export function perCliente(d) {
  const tariffa = tariffaOraria(d)
  const t = (x) => String(x ?? '').replace(/\[tariffa oraria\]/gi, tariffa || DA_PREVENTIVARE)
  return {
    tariffa,
    dest: { nome: t(d.dest?.nome), righe: t(d.dest?.righe), piva: t(d.dest?.piva), email: t(d.dest?.email), ca: t(d.dest?.ca) },
    saluto: t(d.saluto), oggetto: t(d.oggetto), lettera: t(d.lettera).replaceAll('[oggetto]', t(d.oggetto)), premessa: t(d.premessa), proposta: t(d.proposta),
    sezioni: (d.sezioni || []).map((s) => ({ titolo: t(s.titolo), testo: t(s.testo), nota: t(s.nota),
      voci: (s.voci || []).map((v) => ({ descrizione: t(v.descrizione),
        dettaglio: [t(v.dettaglio), v.int?.mostra_modello ? t(v.int.modello) : ''].filter(Boolean).join(' – '),
        tipo: v.tipo in NOME_TIPO ? v.tipo : 'una_tantum', qta: num(v.qta), prezzo: tondo(num(v.prezzo)), compreso: !!v.compreso })) })),
    escluse: t(d.escluse), pagamento: t(d.pagamento), acconto: num(d.acconto), consegna: t(d.consegna), garanzia: t(d.garanzia),
    validita: num(d.validita) || 30, condizioni: t(d.condizioni), disdetta: t(d.disdetta),
  }
}

/** Sezioni già pronte dal modulo M10a, da aggiungere con un clic. */
export const SEZIONI_PRONTE = {
  'Man Evotech': [
    { titolo: 'Servizio ricorrente / canone (obbligatorio)', testo: '- [Servizio incluso nel canone];', nota: '', voci: [{ descrizione: 'Canone di servizio', tipo: 'mensile' }] },
    { titolo: 'Assistenza base (opzionale)', testo: '- Assistenza telefonica/e-mail/remota per problematiche comuni (massimo [N] ore/mese);', nota: 'in caso di mancata sottoscrizione dell’assistenza base verranno applicate le tariffe standard ([tariffa oraria])', voci: [{ descrizione: 'Assistenza base', tipo: 'mensile' }] },
  ],
  'Open Informatica': [],
}

// --- numerazione
/** "095/2026 Rev.1", "95-2026 Rev.01" → { n: 95, anno: 2026, rev: 1 }; null se non è un numero di preventivo (per esempio "7/A"). */
export function leggiNumero(s, annoSeManca) {
  const m = /^\s*0*(\d{1,4})\s*(?:[-/]\s*(\d{4}))?\s*(?:rev\.?\s*0*(\d+))?\s*$/i.exec(String(s ?? ''))
  if (!m || (!m[2] && !annoSeManca)) return null
  return { n: Number(m[1]), anno: Number(m[2] || annoSeManca), rev: Number(m[3] || 0) }
}
// ultimo numero Open usato fuori dal gestionale (115-2026, 30/12/2026)
const PARTENZA_OPEN = { 2026: 115 }
export function prossimoNumero(preventivi, anno) {
  let max = PARTENZA_OPEN[anno] || 0
  for (const p of preventivi) {
    if (p.fonte !== 'Open Informatica' || !p.dati) continue
    const x = leggiNumero(p.numero)
    if (x && x.anno === Number(anno) && x.n > max) max = x.n
  }
  return `${String(max + 1).padStart(3, '0')}-${anno}`
}
export const conRevisione = (numero, rev) => (rev ? `${numero} Rev.${String(rev).padStart(2, '0')}` : numero)

// --- nomi di file e cartelle
export const pulisciNome = (s, max = 70) => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max).replace(/[. ]+$/, '') || 'Senza nome'
export function percorsiFile(p, d, fonte) {
  const cli = pulisciNome(d.dest.nome, 50), ogg = pulisciNome(d.oggetto, 50)
  const n = conRevisione(p.numero, p.revisione)
  const base = `${n} - ${ogg} - ${cli}`
  return { cartella: [cli, pulisciNome(fonte), pulisciNome(`${p.numero} ${ogg}`)], preventivo: `Preventivo ${base}`, righe: `Righe gestionale ${base}`, link: `Link acquisto ${base}` }
}

/** Controlli prima di creare il documento. blocchi = non si può creare; avvisi = si può, ma Andrea li vede. */
export function controlla(p, d, fonte) {
  const blocchi = [], avvisi = []
  const pub = perCliente(d)
  const voci = (d.sezioni || []).flatMap((s) => s.voci || [])
  if (!pub.dest.nome.trim()) blocchi.push('Manca il destinatario.')
  if (!pub.oggetto.trim()) blocchi.push('Manca l’oggetto.')
  if (!voci.length) blocchi.push('Non c’è nessuna voce con importo.')
  if (!leggiNumero(p.numero)) blocchi.push(fonte === 'Man Evotech' ? 'Manca il numero: scrivi quello dato dal gestionale Man Evotech (es. 107-2026).' : 'Manca il numero del preventivo.')
  for (const v of voci) {
    const n = v.descrizione || 'voce senza descrizione'
    if (!String(v.descrizione).trim()) blocchi.push('C’è una voce senza descrizione.')
    if (!v.compreso && !num(v.prezzo)) blocchi.push(`"${n}": manca il prezzo (oppure spunta "compreso").`)
    if (!v.compreso && !(num(v.qta) > 0)) blocchi.push(`"${n}": quantità non valida.`)
    if (v.da_confermare) avvisi.push(`"${n}": prezzo da confermare.`)
    if (num(v.int?.costo) && !v.compreso && num(v.prezzo) < num(v.int.costo)) avvisi.push(`"${n}": il prezzo è più basso del costo.`)
  }
  // il testo visibile al cliente non deve contenere dati interni scritti a mano
  const visibile = JSON.stringify(pub)
  const basso = visibile.toLowerCase()
  if (/ricaric|margin[ei]\b|costo\s+(amazon|d.acquisto|interno)/i.test(visibile)) blocchi.push('Nei testi per il cliente compaiono parole come "ricarico", "margine" o "costo d’acquisto": toglile.')
  if (/amzn\.|amazon\./i.test(visibile)) blocchi.push('Nei testi per il cliente c’è un link Amazon: toglilo.')
  for (const v of voci) {
    const m = String(v.int?.modello || '').trim().toLowerCase()
    if (m.length > 4 && !v.int.mostra_modello && basso.includes(m)) avvisi.push(`Il modello esatto "${v.int.modello}" compare nei testi per il cliente.`)
  }
  if (usaTariffa(d, fonte) && !tariffaOraria(d)) avvisi.push('Manca la tariffa oraria: nel documento comparirà "da preventivare".')
  const testi = [pub.oggetto, pub.saluto, pub.lettera, pub.premessa, pub.proposta, pub.escluse, pub.pagamento, pub.consegna, pub.garanzia, pub.condizioni,
    ...pub.sezioni.flatMap((x) => [x.titolo, x.testo, x.nota, ...x.voci.flatMap((v) => [v.descrizione, v.dettaglio])])].join('\n')
  const quadre = [...new Set(testi.match(/\[[^\]\n]{3,}\]/g) || [])]
  if (quadre.length) avvisi.push(`Ci sono ancora parti tra parentesi quadre da completare: ${quadre.slice(0, 3).map((x) => (x.length > 60 ? x.slice(0, 58) + '…]' : x)).join(', ')}.`)
  if (!pub.dest.righe.trim()) avvisi.push('Manca l’indirizzo del cliente.')
  return { blocchi: [...new Set(blocchi)], avvisi: [...new Set(avvisi)] }
}

/** Righe da riportare nel gestionale Man Evotech (uso interno). */
export function righeGestionale(d) {
  return (d.sezioni || []).flatMap((s) => (s.voci || []).filter((v) => !eOpzione(v.tipo) && !v.compreso).map((v) => ({
    codice: v.int?.codice || v.descrizione.slice(0, 25), oggetto: (v.int?.oggetto || v.descrizione).toUpperCase()
      + (v.int?.oggetto ? '' : v.tipo === 'annuale' ? ' - CANONE ANNUALE' : v.tipo === 'mensile' ? ' - CANONE 12 MESI' : ''),
    interno: [v.int?.modello ? `Modello: ${v.int.modello}` : '', num(v.int?.costo) ? `costo €${importo(num(v.int.costo))} + IVA cad.` : '', num(v.int?.ricarico) ? `(ricarico ${num(v.int.ricarico)}%)` : ''].filter(Boolean).join(' – '),
    qta: num(v.qta) * (v.tipo === 'mensile' ? 12 : 1), prezzo: tondo(num(v.prezzo)), totale: tondo(totaleVoce(v) * (v.tipo === 'mensile' ? 12 : 1)) })))
}
export const conLink = (d) => (d.sezioni || []).flatMap((s) => (s.voci || []).filter((v) => /^https?:\/\//i.test(v.int?.link || '')))
