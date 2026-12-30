// Generatore dei documenti Word: preventivo Open Informatica, preventivo Man Evotech (M10a), righe gestionale e link acquisto.
// I modelli (intestazione, piè di pagina, stili, firma) sono in assets/modelli: qui si scrive solo il corpo.
// Porta in JavaScript la grafica di gen_open.py e del modello M10a usati finora.
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import M from './man-blocchi.js'
import { DA_PREVENTIVARE, perCliente, righeGestionale, conLink, totaleVoce, totali, tondo, importo, dataIta, conRevisione, num, eOpzione } from './modello.js'

const x = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const euroOpen = (v) => `€ ${importo(v)}`
const euroMan = (v) => `€${importo(v)}`

// --- mattoni WordprocessingML
function rpr(o) {
  return '<w:rPr>' + (o.font ? `<w:rFonts w:ascii="${o.font}" w:hAnsi="${o.font}" w:eastAsia="${o.font}" w:cs="${o.font}"/>` : '')
    + (o.b === undefined ? '' : `<w:b w:val="${o.b ? 1 : 0}"/><w:bCs w:val="${o.b ? 1 : 0}"/>`) + (o.i ? '<w:i/><w:iCs/>' : '')
    + (o.color ? `<w:color w:val="${o.color}"/>` : '') + (o.sz ? `<w:sz w:val="${Math.round(o.sz * 2)}"/><w:szCs w:val="${Math.round(o.sz * 2)}"/>` : '') + (o.u ? '<w:u w:val="single"/>' : '') + '</w:rPr>'
}
const run = (testo, o = {}) => (testo === '' ? '' : `<w:r>${rpr(o)}<w:t xml:space="preserve">${x(testo)}</w:t></w:r>`)
/** Testo con **grassetto** e con il campo {pagine}, che Word calcola da solo. */
function ricco(testo, o = {}) {
  return String(testo).split('**').map((pezzo, i) => {
    const oo = i % 2 ? { ...o, b: true } : o
    return pezzo.split('{pagine}').map((t) => run(t, oo)).join(campo('NUMPAGES', oo))
  }).join('')
}
let pagineNote = 1 // valore scritto nel campo NUMPAGES, che Word comunque ricalcola
const campo = (nome, o) => `<w:r>${rpr(o)}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rpr(o)}<w:instrText xml:space="preserve"> ${nome} </w:instrText></w:r><w:r>${rpr(o)}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rpr(o)}<w:t>${pagineNote}</w:t></w:r><w:r>${rpr(o)}<w:fldChar w:fldCharType="end"/></w:r>`
function par(contenuto, p = {}) {
  return '<w:p><w:pPr>' + (p.stile ? `<w:pStyle w:val="${p.stile}"/>` : '') + (p.resta ? '<w:keepNext/>' : '') + (p.unito ? '<w:keepLines/>' : '') + (p.nuovaPagina ? '<w:pageBreakBefore/>' : '')
    + (p.elenco ? `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${p.elenco}"/></w:numPr>` : '')
    + (p.linea ? `<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="${p.spazioLinea || 3}" w:color="${p.linea}"/></w:pBdr>` : '')
    + (p.tab ? `<w:tabs><w:tab w:val="left" w:pos="${p.tab}"/></w:tabs>` : '')
    + `<w:spacing w:before="${Math.round((p.prima || 0) * 20)}" w:after="${Math.round((p.dopo ?? 4) * 20)}" w:line="${p.interlinea || 269}" w:lineRule="auto"/>`
    + (p.rientro ? `<w:ind w:left="${p.rientro[0]}" w:hanging="${p.rientro[1]}"/>` : '') + (p.al ? `<w:jc w:val="${p.al}"/>` : '') + `</w:pPr>${contenuto}</w:p>`
}

function cella(contenuto, larghezza, o = {}) {
  return `<w:tc><w:tcPr><w:tcW w:w="${larghezza}" w:type="dxa"/>${o.span ? `<w:gridSpan w:val="${o.span}"/>` : ''}${o.sfondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.sfondo}"/>` : ''}<w:vAlign w:val="${o.va || 'center'}"/></w:tcPr>${contenuto}</w:tc>`
}
const riga = (celle, o = {}) => `<w:tr><w:trPr><w:cantSplit/>${o.alt ? `<w:trHeight w:val="${o.alt}"/>` : ''}${o.testata ? '<w:tblHeader/>' : ''}</w:trPr>${celle.join('')}</w:tr>`
function tabella(righe, larghezze, o = {}) {
  const b = (lato, si) => `<w:${lato} w:val="${si ? 'single' : 'nil'}" w:sz="4" w:space="0" w:color="${o.bordo || 'C9D6E3'}"/>`
  const fuori = o.fuori !== false
  return `<w:tbl><w:tblPr><w:tblW w:w="${larghezze.reduce((s, l) => s + l, 0)}" w:type="dxa"/>${o.centro ? '<w:jc w:val="center"/>' : ''}<w:tblBorders>${b('top', fuori)}${b('left', fuori)}${b('bottom', fuori)}${b('right', fuori)}${b('insideH', o.interne !== false)}${b('insideV', !!o.verticali)}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="${o.margine || 60}" w:type="dxa"/><w:left w:w="100" w:type="dxa"/><w:bottom w:w="${o.margine || 60}" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${larghezze.map((l) => `<w:gridCol w:w="${l}"/>`).join('')}</w:tblGrid>${righe.join('')}</w:tbl>`
}

/** Testo scritto nel gestionale → blocchi: paragrafi, "- " elenco, "## " sottotitolo, "a | b" tabella a colonne. */
export function blocchi(testo) {
  const out = []
  let par_ = []
  const chiudi = () => { if (par_.length) out.push({ t: 'p', v: par_.join(' ') }); par_ = [] }
  for (const r of String(testo || '').replace(/\r/g, '').split('\n')) {
    const s = r.trim()
    const ult = out[out.length - 1]
    if (!s) { chiudi(); if (ult) out.push({ t: 'fine' }); continue }
    if (/^##\s+/.test(s)) { chiudi(); out.push({ t: 'h', v: s.replace(/^##\s+/, '') }) }
    else if (/^[-•]\s+/.test(s)) { chiudi(); const v = s.replace(/^[-•]\s+/, ''); const u = out[out.length - 1]; if (u?.t === 'ul') u.v.push(v); else out.push({ t: 'ul', v: [v] }) }
    else if (/\S\s*\|\s*\S/.test(s)) { chiudi(); const v = s.split('|').map((c) => c.trim()); const u = out[out.length - 1]; if (u?.t === 'tab' && u.v[0].length === v.length) u.v.push(v); else out.push({ t: 'tab', v: [v] }) }
    else par_.push(s)
  }
  chiudi()
  return out.filter((b) => b.t !== 'fine')
}
const righeTesto = (t) => String(t || '').split(/\n+/).map((s) => s.trim().replace(/^[-•]\s+/, '')).filter(Boolean)
const paragrafi = (t) => String(t || '').split(/\n\s*\n/).map((s) => s.trim().replace(/\s*\n\s*/g, ' ')).filter(Boolean)
const quanto = (v, e) => (v.compreso ? 'Compreso' : e(totaleVoce(v)))
const cad = (v, e) => (num(v.qta) !== 1 && !v.compreso ? `${String(v.qta).replace('.', ',')} x ${e(v.prezzo)}` : '')

// =============================== OPEN INFORMATICA ===============================
const F = 'Calibri', NAVY = '0B0A3A', BLU = '2E8FE6', GRIGIO = '555566', CHIARO = 'EAF4FD', LINEA = '4BAAFC', ZEBRA = 'F6F9FC'
const LARGO = 9638

function corpoOpen(d, p) {
  const o = { font: F, sz: 10.5 }
  const r = (t, z = {}) => ricco(t, { ...o, ...z })
  const spazio = (dopo = 4) => par('', { dopo })
  let n = 0
  const titolo = (t, pagina) => par(run(`${++n}. `, { font: F, b: true, sz: 12.5, color: BLU }) + run(t.toUpperCase(), { font: F, b: true, sz: 12.5, color: NAVY }), { prima: 14, dopo: 6, resta: true, linea: LINEA, nuovaPagina: pagina })
  const cel = (testo, l, z = {}) => cella([].concat(testo).filter((t, i) => i === 0 || t).map((t, i) => par(r(t, { b: z.b, color: z.color, sz: i ? 9 : z.sz || 10.5 }), { dopo: 1, al: z.al })).join(''), l, { sfondo: z.sfondo })
  function tab(teste, righe, larghezze, { totali = 0, destra = true, prima = false } = {}) {
    const ult = teste.length - 1
    return tabella([
      riga(teste.map((t, j) => cel(t, larghezze[j], { b: true, color: 'FFFFFF', sfondo: NAVY, sz: 10, al: destra && j === ult && j ? 'right' : undefined })), { testata: true }),
      ...righe.map((c, i) => { const tot = i >= righe.length - totali
        return riga(c.map((t, j) => cel(t, larghezze[j], { sfondo: tot ? CHIARO : i % 2 ? ZEBRA : undefined, b: tot || (prima && j === 0) || undefined, color: tot || (prima && j === 0) ? NAVY : undefined, al: destra && j === ult && j ? 'right' : undefined }))) }),
    ], larghezze, { centro: true }) + spazio(2)
  }
  const nota = (t) => tabella([riga([cella(par(r(t, { sz: 9.5 }), { dopo: 1 }), LARGO, { sfondo: CHIARO })])], [LARGO], { bordo: LINEA, margine: 100, centro: true }) + spazio(2)
  const punti = (v) => v.map((t) => par(run('•\u00a0\u00a0', { ...o, color: BLU, b: true }) + r(t), { dopo: 2, rientro: [510, 255] })).join('')
  const testo = (t) => blocchi(t).map((b) => {
    if (b.t === 'h') return par(run(b.v, { ...o, b: true, color: NAVY }), { prima: 6, dopo: 3, resta: true })
    if (b.t === 'ul') return punti(b.v)
    if (b.t === 'tab') { const c = b.v[0].length; const l = c === 2 ? [2900, LARGO - 2900] : Array(c).fill(Math.floor(LARGO / c)); return tab(b.v[0], b.v.slice(1), l, { destra: false, prima: true }) }
    return par(r(b.v), { dopo: 6, al: 'both' })
  }).join('')

  let s = spazio(6)
  // copertina
  const sin = par(run('Spett.le', { font: F, sz: 9, color: GRIGIO }), { dopo: 1 }) + par(run(d.dest.nome, { font: F, b: true, sz: 12, color: NAVY }), { dopo: 4 })
    + righeTesto(d.dest.righe).concat(d.dest.piva ? [`P.IVA/C.F. ${d.dest.piva}`] : []).map((t) => par(run(t, o), { dopo: 1 })).join('')
    + (d.dest.ca ? par(run('Alla c.a. ', { ...o, color: GRIGIO }) + run(d.dest.ca, { ...o, b: true }), { prima: 4 }) : '')
  const des = par(run('OFFERTA COMMERCIALE', { font: F, b: true, sz: 13, color: NAVY }), { dopo: 1 })
    + [['Nr. Documento', conRevisione(p.numero, p.revisione)], ['Data', dataIta(p.data)], ['Nr. Pagine', '{pagine}'], ['Validità offerta', `${d.validita} giorni`]]
      .map(([k, v]) => par(run(k + ':  ', { ...o, color: GRIGIO }) + r(v, { b: true }), { dopo: 1 })).join('')
  s += tabella([riga([cella(sin, 4600, { va: 'top' }), cella(des, 5038, { sfondo: CHIARO, va: 'top' })])], [4600, 5038], { fuori: false, interne: false }) + spazio(10)
  s += par(run('OGGETTO', { font: F, b: true, sz: 9, color: BLU }), { prima: 6, dopo: 2 })
  s += par(run(d.oggetto, { font: F, b: true, sz: 14, color: NAVY }), { dopo: 16, linea: LINEA, spazioLinea: 6 })
  s += par(run(d.saluto, { ...o, b: true }), { prima: 8, dopo: 8 })
  s += paragrafi(d.lettera).map((t) => par(r(t), { dopo: 8, al: 'both' })).join('') + spazio(24)
  s += ['Distinti Saluti', '', 'Open Informatica', 'Il Titolare'].map((t) => par(run(t, o), { dopo: 1, al: 'right' })).join('') + par(run('Andrea Giampietro', { ...o, b: true, color: NAVY }), { dopo: 1, al: 'right' })
  // corpo
  let prima = true
  const tit = (t) => { const q = titolo(t, prima); prima = false; return q }
  if (d.premessa.trim()) s += tit('Premessa') + testo(d.premessa)
  if (d.proposta.trim()) s += tit('Proposta di fornitura') + testo(d.proposta)
  for (const z of d.sezioni) if (z.testo.trim() || z.nota.trim()) s += tit(z.titolo || 'Dettaglio') + testo(z.testo) + (z.nota.trim() ? nota(z.nota) : '')
  if (d.escluse.trim()) s += tit('Attività escluse') + punti(righeTesto(d.escluse))
  // economiche
  const voci = d.sezioni.flatMap((z) => z.voci)
  const t = totali(d)
  const gruppo = (tipi, etichettaTot, tot) => { const v = voci.filter((y) => tipi.includes(y.tipo)); if (!v.length) return ''
    return tab(['Voce', 'Quantità e prezzo', 'Importo (IVA escl.)'], [...v.map((y) => [[y.descrizione, y.dettaglio], cad(y, euroOpen) || (y.tipo === 'opz_annuale' ? 'Annuale' : y.tipo === 'opz_una' ? 'Una tantum' : ''), quanto(y, euroOpen)]),
      ...(etichettaTot ? [[etichettaTot, '', euroOpen(tot)]] : [])], [5238, 2200, 2200], { totali: etichettaTot ? 1 : 0 }) }
  const sotto = (q) => par(run(q, { ...o, b: true, color: NAVY }), { prima: 6, dopo: 3, resta: true })
  s += tit('Condizioni economiche')
  const una = gruppo(['una_tantum'], 'Totale fornitura', t.una_tantum), ann = gruppo(['annuale'], 'Totale canone annuale', t.annuale), men = gruppo(['mensile'], 'Totale canone mensile', t.mensile), opz = gruppo(['opz_una', 'opz_annuale'])
  s += una + (ann ? (una ? sotto('Canoni annuali') : '') + ann : '') + (men ? sotto('Canoni mensili') + men : '') + (opz ? sotto('Opzioni facoltative, non comprese nei totali') + opz : '')
  if (d.acconto > 0 && d.acconto < 100 && t.una_tantum) {
    const ac = tondo(t.una_tantum * d.acconto / 100)
    s += sotto('Termini di pagamento') + tab(['Fase', 'Quota', 'Importo (IVA escl.)'], [['Acconto all’accettazione del preventivo', `${d.acconto}%`, euroOpen(ac)], ['Saldo alla consegna', `${100 - d.acconto}%`, euroOpen(tondo(t.una_tantum - ac))], ['Totale', '100%', euroOpen(t.una_tantum)]], [5238, 2200, 2200], { totali: 1 })
  }
  const righeNota = [`Pagamento: **${d.pagamento.replace(/[.;]\s*$/, '')}**.`, d.consegna ? `Consegna: ${d.consegna.replace(/[.;]\s*$/, '')}.` : '', d.garanzia ? `Garanzia: ${d.garanzia.replace(/[.;]\s*$/, '')}.` : '', 'Tutti gli importi si intendono IVA esclusa.'].filter(Boolean)
  s += nota(righeNota.join(' '))
  s += tit('Condizioni generali') + [...((t.annuale || t.mensile) && d.disdetta.trim() ? [d.disdetta] : []), ...righeTesto(d.condizioni)].map((q, i) => par(run(`${i + 1}.`, { ...o, b: true, color: BLU }) + `<w:r><w:tab/></w:r>` + r(q), { rientro: [397, 397], tab: 397, al: 'both' })).join('')
  s += tit('Accettazione') + par(r(`Per accettazione integrale dell’offerta commerciale **n. ${conRevisione(p.numero, p.revisione)}** (composta da nr. {pagine} pagine) e delle condizioni sopra riportate.`), { dopo: 6, al: 'both', resta: true })
  s += tabella(['Azienda', 'Legale rappresentante', 'Luogo e data', 'Timbro e firma'].map((k, i) => riga([cel(k, 3200, { sfondo: CHIARO, b: true, color: NAVY }), cel('', 6438)], { alt: i === 3 ? 1247 : 0 })), [3200, 6438], { centro: true }) + spazio(2)
  return s
}

// =============================== MAN EVOTECH (modulo M10a) ===============================
// Standard interno di Man Evotech: ogni paragrafo e ogni tabella è un blocco copiato dal modulo originale (man-blocchi.js),
// dove cambia solo il testo. Non aggiungere qui colori, caratteri o blocchi nuovi.
const LETTERE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const RUN = /<w:r>(?:<w:rPr>[\s\S]*?<\/w:rPr>)?[\s\S]*?<\/w:r>/g
/** Stesso paragrafo del modulo, con un altro testo (**grassetto** e {pagine} ammessi). */
export function scrivi(p, testo, z = {}) {
  const ppr = /<w:pPr>[\s\S]*?<\/w:pPr>/.exec(p)?.[0] || ''
  const run0 = (p.match(RUN) || []).find((r) => r.includes('<w:t')) || ''
  const base = z.rpr ?? (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(run0)?.[1] || '')
  const forte = base.includes('<w:b/>') ? base : base.replace(/(<w:rFonts [^>]*\/>)?/, '$1<w:b/><w:bCs/>')
  const r = (rp, dentro) => `<w:r>${rp ? `<w:rPr>${rp}</w:rPr>` : ''}${dentro}</w:r>`
  const semplice = (t, rp) => t.split('\n').map((q, i) => (i ? r(rp, '<w:br/>') : '') + q.split('\t').map((w, j) => (j ? r(rp, '<w:tab/>') : '') + (w ? r(rp, `<w:t xml:space="preserve">${x(w)}</w:t>`) : '')).join('')).join('')
  const runs = String(testo).split('**').map((pezzo, i) => {
    const rp = i % 2 ? forte : base
    return pezzo.split('{pagine}').map((t) => semplice(t, rp)).join(r(rp, '<w:fldChar w:fldCharType="begin"/>') + r(rp, '<w:instrText xml:space="preserve"> NUMPAGES </w:instrText>') + r(rp, '<w:fldChar w:fldCharType="separate"/>') + r(rp, `<w:t>${pagineNote}</w:t>`) + r(rp, '<w:fldChar w:fldCharType="end"/>'))
  }).join('')
  const q = `<w:p>${ppr}${runs}</w:p>`
  return z.unito ? unito(q) : q
}
// tiene insieme titolo e contenuto a cavallo di pagina: non cambia l'aspetto
const unito = (p) => p.replace(/<w:pPr>(<w:pStyle [^>]*\/>)?/g, '<w:pPr>$1<w:keepNext/>')
const ultimoUnito = (xml) => { const i = xml.lastIndexOf('<w:p>'); return i < 0 ? xml : xml.slice(0, i) + unito(xml.slice(i)) }
const elenca = (xml, tag) => xml.match(new RegExp(`<w:${tag}>[\\s\\S]*?</w:${tag}>`, 'g')) || []
/** Riga di tabella del modulo con nuovi testi: per ogni cella un testo o [testo, dettaglio]. */
function rigaDa(tr, celle, forte) {
  let i = 0
  const q = tr.replace(/<w:tc>[\s\S]*?<\/w:tc>/g, (tc) => {
    const testi = [].concat(celle[i++]).filter((t, j) => j === 0 || t)
    const pp = elenca(tc, 'p')
    const nuovi = testi.map((t, j) => scrivi(pp[Math.min(j, pp.length - 1)], t)).join('')
    return tc.slice(0, tc.indexOf('<w:p>')) + nuovi + '</w:tc>'
  }).replace('<w:trPr>', '<w:trPr>' + '').replace('<w:trHeight', '<w:cantSplit/><w:trHeight')
  return forte ? unito(q) : q
}
function tabellaDa(tbl, righe) { return tbl.slice(0, tbl.indexOf('<w:tr>')) + righe.join('') + '</w:tbl>' }

function corpoMan(d, p) {
  const n = conRevisione(p.numero, p.revisione)
  const testo = (t) => blocchi(t).map((b) => {
    if (b.t === 'h') return scrivi(M.testo, `**${b.v}**`, { unito: true })
    if (b.t === 'ul') return b.v.map((v) => scrivi(M.punto, v)).join('')
    if (b.t === 'tab') return b.v.map((c) => scrivi(M.punto, `**${c[0]}**: ${c.slice(1).join(' – ')}`)).join('') // il modulo non prevede tabelle di testo
    return scrivi(M.testo, b.v)
  }).join('')
  const titolo = (t) => scrivi(M.titolo, t, { unito: true }) + unito(M.vTitolo)
  const trImp = elenca(M.importi, 'tr'), trTar = elenca(M.tariffe, 'tr'), trOpz = elenca(M.opzioniTab, 'tr')
  const importi = (righe, nota) => tabellaDa(M.importi, [unito(trImp[0]), ...righe.map((t, i) => rigaDa(trImp[1], [t], !!nota || i < righe.length - 1)), ...(nota ? [rigaDa(trImp[2], [`N.B.: ${nota.replace(/^N\.?\s?B\.?:?\s*/i, '')}`])] : [])])
  const tariffe = (nome, righe, tot) => tabellaDa(M.tariffe, [rigaDa(trTar[0], [nome, 'Importo (IVA escl.)'], true), ...righe.map((c) => rigaDa(trTar[1], c, true)), ...(tot ? [rigaDa(trTar[3], tot)] : [])]) + M.vTariffe

  // copertina
  const dest = [d.dest.nome, ...righeTesto(d.dest.righe)].join('\n')
  let s = M.destinatario.replace(/<w:txbxContent>([\s\S]*?)<\/w:txbxContent>/g, (_, dentro) => {
    const q = elenca(dentro, 'p')
    return '<w:txbxContent>' + scrivi(q[0], 'Spett.le ') + scrivi(q[1], dest) + (d.dest.piva ? scrivi(q[2], `P.IVA/CF: ${d.dest.piva}`) : '')
      + (d.dest.ca ? scrivi(q[2], `Alla c.a.: ${d.dest.ca}`) : d.dest.email ? scrivi(q[2], `E-mail: ${d.dest.email}`) : '') + '</w:txbxContent>'
  }) + '<w:p/>'.repeat(5)
  s += scrivi(M.numero, `Nr. Documento: \t${n}`) + scrivi(M.pagine, 'Nr. Pagine:\t\t{pagine}') + scrivi(M.data, `Data:\t\t\t${dataIta(p.data)}`) + M.v11 + scrivi(M.oggetto, `Oggetto: \tOfferta per “${d.oggetto}”`) + M.v12.repeat(4)
  s += scrivi(M.saluto, d.saluto) + M.v11 + paragrafi(d.lettera).map((t) => scrivi(M.lettera, t) + M.vLettera).join('') + M.vLettera.repeat(4)
  s += M.firma1 + M.firma2 + M.firma3 + M.firmaImg + M.vFirma.repeat(2) + M.salto + M.vCorpo
  // corpo
  s += M.premessa + M.vPremessa + paragrafi(d.premessa).map((t, i) => scrivi(i === 1 ? M.premessa2 : M.premessa1, t)).join('') + M.vProposta
  s += M.proposta + M.vPremessa + testo(d.proposta)
  const nome = (i, t) => (d.sezioni.length > 1 ? `${LETTERE[i] || i + 1}) ` : '') + t
  d.sezioni.forEach((z, i) => {
    s += titolo(nome(i, z.titolo.split(/(\([^)]*\))/).map((q, j) => (j % 2 ? q : q.toUpperCase())).join(''))) + ultimoUnito(testo(z.testo))
    const t = totali({ sezioni: [z] })
    const righe = [t.una_tantum && `${euroMan(t.una_tantum)}/una tantum`, t.annuale && `${euroMan(t.annuale)}/anno (fatturazione annua anticipata)`, t.mensile && `${euroMan(t.mensile)}/mese (fatturazione annua)`].filter(Boolean)
    if (!righe.length && z.voci.some((v) => !eOpzione(v.tipo))) righe.push('Compreso')
    if (righe.length) s += importi(righe, z.nota) + M.vImporti
    else if (z.nota.trim()) s += scrivi(M.testo, `N.B.: ${z.nota}`)
  })
  if (d.escluse.trim()) s += titolo('ATTIVITÀ ESCLUSE') + righeTesto(d.escluse).map((t) => scrivi(M.punto, t)).join('') + M.vTitolo
  // riassuntivo tariffe
  s += M.saltoCond + scrivi(M.riassuntivo, 'RIASSUNTIVO TARIFFE', { unito: true })
  const det = (v) => { const q = [v.compreso || v.qta === 1 ? '' : `${euroMan(v.prezzo)} cad.`, v.dettaglio].filter(Boolean).join(' – '); return q ? `(${q})` : '' }
  const nomeVoce = (v) => v.descrizione + (v.qta === 1 || v.compreso ? '' : ` – n. ${String(v.qta).replace('.', ',')}`)
  const suff = { una_tantum: '/(una tantum)', annuale: '/anno', mensile: '/mese' }
  const una = [], canoni = []
  d.sezioni.forEach((z, i) => {
    for (const tipo of Object.keys(suff)) {
      const v = z.voci.filter((y) => y.tipo === tipo)
      if (!v.length) continue
      const tot = totali({ sezioni: [{ voci: v }] })[tipo]
      ;(tipo === 'una_tantum' ? una : canoni).push([LETTERE[i], tot, tipo])
      s += tariffe(nome(i, z.titolo), v.map((y) => [[nomeVoce(y), det(y)], quanto(y, euroMan)]), ['Totale', euroMan(tot) + suff[tipo]])
    }
  })
  const t = totali(d)
  if (una.length && canoni.length) { // come nel 101-2026: solo quando ci sono sia una tantum sia canoni
    const canone = [t.annuale && `${euroMan(t.annuale)}/anno`, t.mensile && `${euroMan(t.mensile)}/mese`].filter(Boolean)
    s += tariffe('Riepilogo', [[[`Totale una tantum (${una.map((q) => q[0]).join(' + ')})`, `(${una.map((q) => `${q[0]} ${euroMan(q[1])}`).join(' + ')}) – più canone ${canoni.map((q) => q[0]).join(' + ')} ${canone.join(' + ')}`], euroMan(t.una_tantum)]], ['Totale', [euroMan(t.una_tantum), ...canone].join(' + ')])
  }
  const opz = d.sezioni.flatMap((z) => z.voci).filter((v) => eOpzione(v.tipo))
  if (opz.length || d.tariffa) {
    // le intestazioni restano quelle del modulo: se un'opzione è annuale lo dice il testo della voce
    const nomeOpz = (v) => nomeVoce(v) + (v.dettaglio ? ` (${v.dettaglio})` : '') + (v.tipo === 'opz_annuale' && !/annual[ei]/i.test(`${nomeVoce(v)} ${v.dettaglio || ''}`) ? ' – canone annuale' : '')
    const imp = (v, tipo) => (v.tipo !== tipo ? '-' : v.compreso ? 'Compreso' : (tipo === 'opz_annuale' ? `${euroMan(totaleVoce(v))}/anno` : `+ ${euroMan(totaleVoce(v))}`))
    s += M.vOpzioni + unito(M.opzioni) + unito(M.vOpz) + unito(M.opzioniTesto) + unito(M.vTariffe)
    s += tabellaDa(M.opzioniTab, [rigaDa(trOpz[0], ['Attività/Funzionalità facoltative', 'Importo una tantum (IVA escl.)', 'Costo licenze/terze parti (IVA escl.)'], true),
      ...opz.map((v) => rigaDa(trOpz[1], [nomeOpz(v), imp(v, 'opz_una'), imp(v, 'opz_annuale')])),
      rigaDa(trOpz[3], ['Attività aggiuntive (formazione, interventi extra, ecc.)', d.tariffa || DA_PREVENTIVARE, '-'])]) + M.vTariffe
  }
  // condizioni
  const pv = (q) => q.trim().replace(/[.;]\s*$/, '') + ';'
  const acconto = d.acconto > 0 && d.acconto < 100
  s += M.saltoCond + M.condizioni + M.vCond
  s += ['Tariffe IVA esclusa;', acconto ? `Pagamento: ${d.acconto}% acconto all’ordine;` : `Pagamento: ${pv(d.pagamento)}`, acconto && `Saldo: ${d.pagamento.trim().replace(/[.;]$/, '')} a completamento attività;`,
    d.consegna.trim() && `Consegna: ${pv(d.consegna)}`, d.garanzia.trim() && `Garanzia: ${pv(d.garanzia)}`, (t.annuale || t.mensile) && d.disdetta.trim(), `Validità dell’offerta: ${d.validita} giorni dalla data del presente documento;`]
    .filter(Boolean).map((q) => scrivi(M.cond, q)).join('')
  s += righeTesto(d.condizioni).map((q) => scrivi(M.cond2, q)).join('') + M.vAcc
  // accettazione
  s += [M.accettazione, M.vAcc1, scrivi(M.acc1, `Per accettazione integrale dell’offerta commerciale ${n} `), scrivi(M.acc2, '(composta da nr. {pagine} pagine):'), M.vAcc2, M.azienda, M.vAcc2, M.nome, M.vAcc2, M.luogo, M.vAcc2, M.timbro, M.vAcc2, M.vAcc2].map(unito).join('') + M.linea
  return s
}

/** Preventivo per il cliente. `modello` = byte del .docx vuoto dell'azienda. Restituisce i byte del .docx. */
export function docxPreventivo(p, dati, fonte, modello) {
  const d = perCliente(dati) // da qui in poi i dati interni non esistono
  pagineNote = p.pagine || 1
  const z = unzipSync(modello)
  let doc = strFromU8(z['word/document.xml'])
  const m = /<!--CORPO-->(?:<!--FIRMA-->[\s\S]*?<!--\/FIRMA-->)?/.exec(doc)
  if (!m) throw new Error('Il modello Word non è quello previsto.')
  // il file pronto parte dalla posizione del segnaposto: replace con funzione, così "$" nei testi non fa danni
  const corpo = fonte === 'Man Evotech' ? corpoMan(d, p) : corpoOpen(d, p)
  doc = doc.replace(m[0], () => corpo)
  z['word/document.xml'] = strToU8(doc)
  if (z['docProps/core.xml']) z['docProps/core.xml'] = strToU8(strFromU8(z['docProps/core.xml']).replace(/<dc:title>[^<]*<\/dc:title>/, () => `<dc:title>${x(d.oggetto)}</dc:title>`))
  return zipSync(z)
}

// =============================== DOCUMENTI INTERNI ===============================
// Stessa struttura dei file "Righe gestionale" e "Link acquisto" usati finora (modello interno.docx).
function docxInterno(modello, corpo, collegamenti = []) {
  const z = unzipSync(modello)
  z['word/document.xml'] = strToU8(strFromU8(z['word/document.xml']).replace('<!--CORPO-->', () => corpo))
  const f = 'word/_rels/document.xml.rels'
  z[f] = strToU8(strFromU8(z[f]).replace('</Relationships>', () => collegamenti.map((l, i) => `<Relationship Id="rL${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${x(l)}" TargetMode="External"/>`).join('') + '</Relationships>'))
  return zipSync(z)
}
const SCURO = '1F2A5A', TENUE = 'E8ECF5'
const ri = (t, rp = '') => `<w:r>${rp ? `<w:rPr>${rp}</w:rPr>` : ''}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`
const pi = (dentro, al) => `<w:p>${al ? `<w:pPr><w:jc w:val="${al}"/></w:pPr>` : ''}${dentro}</w:p>`
const titoloInterno = (t, sotto) => pi(ri(t, `<w:b/><w:color w:val="${SCURO}"/><w:sz w:val="28"/>`)) + pi(ri(sotto, '<w:i/><w:sz w:val="18"/>'))
function ci(t, l, z = {}) {
  const [a, b] = [].concat(t)
  return `<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="${l}"/>${z.span ? `<w:gridSpan w:val="${z.span}"/>` : ''}${z.sfondo ? `<w:shd w:val="clear" w:color="auto" w:fill="${z.sfondo}"/>` : ''}</w:tcPr>`
    + (z.xml || pi(ri(a, `<w:b w:val="${z.b ? 1 : 0}"/>${z.color ? `<w:color w:val="${z.color}"/>` : ''}<w:sz w:val="${z.sz || 20}"/>`), z.al) + (b ? pi(ri(b, '<w:i/><w:sz w:val="17"/>')) : '')) + '</w:tc>'
}
const tabInterna = (l, righe) => `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:type="auto" w:w="0"/><w:tblLayout w:type="fixed"/><w:tblLook w:firstColumn="1" w:firstRow="1" w:lastColumn="0" w:lastRow="0" w:noHBand="0" w:noVBand="1" w:val="04A0"/></w:tblPr><w:tblGrid>${l.map((q) => `<w:gridCol w:w="${q}"/>`).join('')}</w:tblGrid>${righe.map((c) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${c.join('')}</w:tr>`).join('')}</w:tbl>`

/** Intestazione del riepilogo per il gestionale Man Evotech: le stesse righe si vedono e si copiano anche nell'app. */
export function testataGestionale(p, d) {
  return [['Preventivo N°', p.numero.replace('-', '/') + (p.revisione ? ` Rev.${p.revisione}` : '')], ['Data', dataIta(p.data)], ['Cliente', d.dest.nome], ['Riferimento', d.interno?.riferimento || d.dest.ca || ''],
    ['Sede Legale', righeTesto(d.dest.righe).join(' - ')], ['Partita Iva / C.F.', d.dest.piva], ['Cond. Pagamento', d.interno?.cond_pagamento || ''], ['Responsabile', 'Andrea Giampietro']]
}
export function docxRighe(p, d, modello) {
  const rr = righeGestionale(d)
  const l = [2041, 4535, 680, 1304, 1474]
  return docxInterno(modello, titoloInterno('RIGHE DA INSERIRE NEL GESTIONALE', 'Uso interno – non inviare al cliente')
    + tabInterna([2551, 7313], testataGestionale(p, d).map(([k, v]) => [ci(k, 2551, { b: true, sfondo: TENUE }), ci(v, 7313)])) + '<w:p/>'
    + tabInterna(l, [
      ['Codice', 'Oggetto', 'Qta', 'Imponibile', 'Tot. Imponibile'].map((t, j) => ci(t, l[j], { b: true, color: 'FFFFFF', sfondo: SCURO })),
      ...rr.map((q) => [ci(q.codice, l[0]), ci([q.oggetto, q.interno], l[1]), ci(String(q.qta).replace('.', ','), l[2], { al: 'center' }), ci(`${importo(q.prezzo)} €`, l[3], { al: 'right' }), ci(`${importo(q.totale)} €`, l[4], { al: 'right' })]),
      [ci('TOTALE IMPONIBILE', l[0] + l[1] + l[2] + l[3], { span: 4, b: true, sfondo: TENUE, al: 'right' }), ci(`${importo(rr.reduce((a, q) => a + q.totale, 0))} €`, l[4], { b: true, sfondo: TENUE, al: 'right' })],
    ]) + '<w:p/>')
}
export function docxLink(p, d, modello) {
  const v = conLink(d), sz = 19
  const l = [3515, 1701, 1134, 1134, 2380]
  const costo = tondo(v.reduce((a, q) => a + tondo(num(q.int.costo) * num(q.qta)), 0)), ricavo = tondo(v.reduce((a, q) => a + totaleVoce(q), 0))
  const ric = [...new Set(v.map((q) => num(q.int.ricarico)).filter(Boolean))]
  return docxInterno(modello, titoloInterno(`LINK DI ACQUISTO AMAZON – ${d.oggetto.toUpperCase()}`, `Preventivo ${conRevisione(p.numero, p.revisione)} – ${d.oggetto} – ${d.dest.nome} – Uso interno`)
    + pi(ri(`Prezzi IVA esclusa comunicati il ${dataIta(p.data)}: verificarli al momento dell’ordine.`))
    + tabInterna(l, [
      ['Articolo', 'Quantità da ordinare', 'Prezzo unit. IVA escl.', 'Totale IVA escl.', 'Link'].map((t, j) => ci(t, l[j], { b: true, color: 'FFFFFF', sfondo: SCURO, sz })),
      ...v.map((q, i) => [ci(q.int.modello || q.descrizione, l[0], { sz }), ci(`${String(q.qta).replace('.', ',')} pezzi`.replace(/^1 pezzi/, '1 pezzo'), l[1], { sz }), ci(`€${importo(num(q.int.costo))}`, l[2], { sz, al: 'right' }), ci(`€${importo(num(q.int.costo) * num(q.qta))}`, l[3], { sz, al: 'right' }),
        ci('', l[4], { xml: pi(`<w:hyperlink r:id="rL${i}">${ri(q.int.link, '<w:color w:val="0563C1"/><w:sz w:val="18"/><w:u w:val="single"/>')}</w:hyperlink>`) })]),
      [ci('TOTALE COSTO', l[0] + l[1] + l[2], { span: 3, b: true, sfondo: TENUE, al: 'right', sz }), ci(`€${importo(costo)}`, l[3], { b: true, sfondo: TENUE, al: 'right', sz }), ci('', l[4], { sfondo: TENUE, sz })],
    ]) + '<w:p/>'
    + pi(ri(`Nel preventivo al cliente${ric.length === 1 ? ` (ricarico ${String(ric[0]).replace('.', ',')}%)` : ''}: `, '<w:b/>') + ri(v.map((q) => `${q.descrizione} €${importo(q.prezzo ? num(q.prezzo) : 0)}${num(q.qta) === 1 ? '' : ` x ${String(q.qta).replace('.', ',')}`}`).join(' + ') + ` = €${importo(ricavo)}.`))
    + pi(ri('Margine hardware: ', '<w:b/>') + ri(`€${importo(ricavo)} – €${importo(costo)} = €${importo(ricavo - costo)}.`)), v.map((q) => q.int.link))
}
