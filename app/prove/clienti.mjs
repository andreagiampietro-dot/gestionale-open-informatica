// Prove del riconoscimento dei clienti: node prove/clienti.mjs [export-man.xlsx gestionale.xlsx]
import assert from 'node:assert/strict'
import { creaRicerca, nomiSimili, nomeEsatto, unisciCodici, unisciProvenienza, normPiva } from '../src/lib/clienti-unione.js'
assert.equal(nomeEsatto('SIDEXPORT S.r.l.'), nomeEsatto('Sidexport srl'))
assert.ok(nomiSimili('Rossi Mario S.r.l.', 'ROSSI MARIO SAS') && nomiSimili('Sid Export', 'SIDEXPORT S.r.l.') && nomiSimili('Studio Bianchi', 'Bianchi') && nomiSimili('Falegnameria Torinese', 'Falegnamera Torinese'))
assert.ok(!nomiSimili('Rossi Mario', 'Verdi Luca') && !nomiSimili('ABC srl', 'ABD srl') && !nomiSimili('Studio Rossi Marco', 'Studio Rossi Paolo'))
assert.equal(normPiva('IT 01234567890'), '01234567890')
const base = [{ id: 'a', ragione_sociale: 'Sidexport S.r.l.', piva: '06717610015' }, { id: 'b', ragione_sociale: 'Nuovo Magazzino', piva: null }, { id: 'c', ragione_sociale: 'Alfa srl', piva: '11111111111', cod_man: '7; 9' }]
const r = creaRicerca(base, 'cod_man')
assert.equal(r.trova({ codice: '9', nome: 'altro' }).sicuro.id, 'c')
assert.equal(r.trova({ codice: '50', piva: 'IT06717610015', nome: 'SID EXPORT' }).sicuro.id, 'a')
assert.equal(r.trova({ codice: '51', piva: '22222222222', nome: 'NUOVO MAGAZZINO' }).sicuro.id, 'b') // scritto a mano senza P.IVA
assert.equal(r.trova({ codice: '52', piva: '99999999999', nome: 'Sidexport srl' }).dubbi[0].id, 'a') // stesso nome, P.IVA diversa: decide Andrea
assert.equal(r.trova({ codice: '53', nome: 'Nuovo Magazzino Torino' }).dubbi[0].id, 'b')
assert.deepEqual(r.trova({ codice: '54', piva: '33333333333', nome: 'Beta' }), {})
assert.equal(unisciCodici('7', '7; 9', null), '7; 9'); assert.equal(unisciProvenienza('Man Evotech', 'Open Informatica'), 'Entrambi')
if (process.argv[2]) {
  const XLSX = (await import('xlsx')).default || await import('xlsx')
  const { readFileSync } = await import('node:fs')
  const f = (p) => XLSX.utils.sheet_to_json(XLSX.read(readFileSync(p)).Sheets.Clienti, { defval: null })
  const miei = f(process.argv[3]).map((c) => ({ id: c.ID, ragione_sociale: c['Ragione sociale'], piva: c['Partita IVA'] })).filter((c) => c.ragione_sociale)
  const q = creaRicerca(miei, 'cod_man'); const n = { sicuri: 0, dubbi: 0, nuovi: 0 }
  for (const c of f(process.argv[2])) { const e = q.trova({ codice: String(c.ClienteID), piva: c.PartitaIva, nome: c.RagioneSociale }); if (e.sicuro) n.sicuri++; else if (e.dubbi) { n.dubbi++; console.log('?', c.RagioneSociale, c.PartitaIva, '~', e.dubbi.map((d) => d.ragione_sociale + ' ' + d.piva).join(' | ')) } else n.nuovi++ }
  console.log(n)
}
console.log('Clienti: prove superate')
