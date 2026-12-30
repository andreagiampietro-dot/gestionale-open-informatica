// Prove dei preventivi: node prove/preventivi.mjs [cartella dove salvare i .docx di esempio]
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import * as m from '../src/lib/preventivi/modello.js'
import * as g from '../src/lib/preventivi/docx.js'

const cli = { ragione_sociale: 'ROSSI & Figli S.r.l.', indirizzo: 'Via Prova 1', cap: '10100', citta: 'Torino', prov: 'TO', piva: '01234567890', referente: 'Dott. Mario Rossi', email: 'a@b.it c@d.it' }
const man = m.datiVuoti('Man Evotech', cli)
Object.assign(man, { oggetto: 'N. 2 postazioni di lavoro PC – nuovo magazzino', consegna: 'indicativamente 7–10 giorni lavorativi dall’ordine', garanzia: 'secondo le condizioni del produttore',
  proposta: 'La presente offerta riguarda 2 postazioni complete.\n\nL’offerta comprende A) hardware e B) installazione.' })
man.sezioni = [
  { id: 'a', titolo: 'Postazioni di lavoro PC (n. 2)', testo: '- N. 2 PC desktop di fascia business;\n- N. 2 monitor 24" Full HD;', nota: 'installazione quotata nella sezione B.', voci: [
    m.voceVuota('1', { descrizione: 'PC desktop compatto i5', dettaglio: 'ricondizionato', qta: 2, prezzo: 383.22, int: { codice: 'PC SFF', modello: 'OptiPlex 3070-XYZ', costo: 255.48, ricarico: 50, link: 'https://amzn.eu/d/prova?a=1&b=2' } }),
    m.voceVuota('2', { descrizione: 'Monitor 24" Full HD', qta: 2, prezzo: 78.29, int: { costo: 52.19, ricarico: 50, link: 'https://amzn.eu/d/due' } }),
    m.voceVuota('3', { descrizione: 'Kit tastiera e mouse', qta: 2, prezzo: 13.52, int: { costo: 9.01, ricarico: 50 } })] },
  { id: 'b', titolo: 'Installazione e configurazione', testo: 'Attività svolte da tecnico sistemista MAN Evotech:\n- Disimballo e montaggio;\n- Test finale.', nota: '', voci: [m.voceVuota('4', { descrizione: 'Installazione di 2 postazioni', prezzo: '220,00' })] },
  { id: 'c', titolo: 'Gestione e manutenzione', testo: '## Perché è previsto un canone annuale\nPerché serve.\n## Controlli mensili\n- Backup.', nota: '', voci: [m.voceVuota('5', { descrizione: 'Canone annuale', tipo: 'annuale', prezzo: 600 }), m.voceVuota('6', { descrizione: 'Estensione garanzia', tipo: 'opz_annuale', prezzo: 750 })] },
]
// totali come nel preventivo 106-2026 reale
const t = m.totali(man)
assert.equal(t.una_tantum, 1170.06); assert.equal(t.annuale, 600); assert.equal(t.opz_annuale, 750); assert.equal(t.primo_anno, 1770.06)
assert.equal(m.prezzoDaCosto('255,48', 50), 383.22); assert.equal(m.prezzoDaCosto(9.01, 50), 13.52); assert.equal(m.importo(1234567.5), '1.234.567,50')
assert.equal(m.num('1.391,00'), 1391); assert.equal(m.num('25.5'), 25.5)
// numeri
assert.deepEqual(m.leggiNumero('080/2026 Rev.1'), { n: 80, anno: 2026, rev: 1 }); assert.deepEqual(m.leggiNumero('95-2026 Rev.01'), { n: 95, anno: 2026, rev: 1 })
assert.equal(m.leggiNumero('7/A'), null); assert.equal(m.leggiNumero('Ordine 13', 2026), null)
assert.equal(m.prossimoNumero([], 2026), '116-2026'); assert.equal(m.prossimoNumero([], 2027), '001-2027')
assert.equal(m.prossimoNumero([{ fonte: 'Open Informatica', numero: '007-2027', dati: '{}' }, { fonte: 'Man Evotech', numero: '050-2027', dati: '{}' }], 2027), '008-2027')
// niente dati interni nel documento per il cliente, nemmeno nelle proprietà
const base = new URL('../src/assets/modelli/', import.meta.url)
const testoDi = (b) => Object.entries(unzipSync(b)).filter(([n]) => /\.(xml|rels)$/.test(n)).map(([, v]) => strFromU8(v)).join('\n')
const p = { numero: '107-2026', revisione: 1, data: '2026-12-30' }
const dm = g.docxPreventivo(p, man, 'Man Evotech', readFileSync(new URL('man.docx', base)))
for (const q of ['OptiPlex', '255,48', '255.48', 'amzn', 'ricarico', 'PC SFF', '52,19']) assert.ok(!testoDi(dm).toLowerCase().includes(q.toLowerCase()), 'trapelato: ' + q)
assert.ok(testoDi(dm).includes('107-2026 Rev.01') && testoDi(dm).includes('ROSSI &amp; Figli') && testoDi(dm).includes('€950,06'))
// controlli
const c0 = m.controlla(p, man, 'Man Evotech'); assert.deepEqual(c0.blocchi, []); assert.ok(c0.avvisi.some((a) => a.includes('tariffa oraria')))
assert.ok(testoDi(dm).includes('da preventivare') && !testoDi(dm).includes('55,00'))
const conTar = { ...structuredClone(man), tariffa_oraria: '62,50' }; conTar.sezioni[2].nota = 'tariffe standard ([tariffa oraria])'
assert.deepEqual(m.controlla(p, conTar, 'Man Evotech').avvisi, [])
const dt = testoDi(g.docxPreventivo(p, conTar, 'Man Evotech', readFileSync(new URL('man.docx', base)))); assert.equal(dt.split('€62,50/ora').length, 3); assert.ok(dt.includes('Disdetta servizio'))
const cattivo = structuredClone(man); cattivo.sezioni[0].testo += '\n- costo Amazon 255'; cattivo.sezioni[0].voci[1].da_confermare = true
const k = m.controlla(p, cattivo, 'Man Evotech'); assert.equal(k.blocchi.length, 1); assert.equal(k.avvisi.length, 2)
assert.ok(m.controlla({ numero: '' }, man, 'Man Evotech').blocchi[0].includes('numero'))
// righe gestionale
const interno = readFileSync(new URL('interno.docx', base))
const rr = m.righeGestionale(man); assert.equal(rr.length, 5); assert.equal(rr[0].totale, 766.44); assert.equal(rr[0].oggetto, 'PC DESKTOP COMPATTO I5')
const ri = g.docxRighe(p, man, interno), li = g.docxLink(p, man, interno)
assert.ok(testoDi(ri).includes('1.770,06')); assert.ok(testoDi(li).includes('a=1&amp;b=2'))
// Open
const op = m.datiVuoti('Open Informatica', cli)
Object.assign(op, { oggetto: 'Licenze Antivirus Aggiuntive – n. 3 postazioni', premessa: '', proposta: 'L’offerta comprende **n. 3 licenze** antivirus.', acconto: '' })
op.sezioni = [{ id: 'a', titolo: 'Caratteristiche dell’antivirus', nota: '', testo: 'Funzione | Descrizione\nMotore proprietario | Sviluppato in Italia\nAnti-Ransomware | Protezione $& specifica\n\n- punto uno\n- punto due', voci: [
  m.voceVuota('1', { descrizione: 'Licenza antivirus aggiuntiva – canone su base annuale', tipo: 'annuale', qta: 3, prezzo: 25 }), m.voceVuota('2', { descrizione: 'Installazione in loco sulle postazioni', qta: 3, compreso: true, tipo: 'annuale' })] }]
const dop = g.docxPreventivo({ numero: '116-2026', revisione: 0, data: '2026-12-30' }, op, 'Open Informatica', readFileSync(new URL('open.docx', base)))
assert.ok(testoDi(dop).includes('€ 75,00') && testoDi(dop).includes('Protezione $&amp; specifica'))
if (process.argv[2]) { const f = (n, b) => writeFileSync(process.argv[2] + '/' + n, b); f('man.docx', dm); f('open.docx', dop); f('righe.docx', ri); f('link.docx', li) }
// modulo Man: le intestazioni della tabella opzioni restano quelle originali anche con opzioni annuali
const tm = testoDi(dm)
assert.ok(tm.includes('Costo licenze/terze parti (IVA escl.)') && !tm.includes('Canone annuale (IVA escl.)'))
assert.ok(/canone annuale/.test(tm) && tm.includes('/anno'))
console.log('Preventivi: prove superate')
