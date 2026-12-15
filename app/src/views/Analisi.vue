<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { stato, righe, cliente, passaFiltroFonte, fonteDi } from '../lib/dati.js'
import { ricorrenzeVisibili, chiaveRicorrenza } from '../lib/ricorrenze.js'
import { euro } from '../lib/costanti.js'

const soglia = ref(50000)
const escludi = ref(true)
const annoTop = ref(String(new Date().getFullYear()))

const fatture = computed(() => righe('fatture').filter((f) => {
  const c = cliente(f.cliente_id)
  return c && f.data && passaFiltroFonte(f.fonte, f.cliente_id) && !(escludi.value && Number(f.imponibile) > soglia.value)
}))
const straordinarie = computed(() => righe('fatture').filter((f) => Number(f.imponibile) > soglia.value)
  .filter((f) => cliente(f.cliente_id) && passaFiltroFonte(f.fonte, f.cliente_id)))
const fatturePerId = computed(() => new Map(fatture.value.map((f) => [f.id, f])))
const chiaviRicorrenti = computed(() => new Set(ricorrenzeVisibili.value.map((r) => r.chiave)))

// data dell'ultimo dato, per il confronto "da inizio anno" con lo stesso periodo dell'anno prima
// vista "Tutti": le due aziende affiancate
const affiancate = computed(() => stato.provenienza === 'Tutti')
const AZIENDE = ['Open Informatica', 'Man Evotech']
const ultimaData = computed(() => fatture.value.reduce((m, f) => (f.data > m ? f.data : m), ''))
const anni = computed(() => {
  const m = {}
  const primoAnno = {}
  for (const f of fatture.value) {
    const a = f.data.slice(0, 4)
    primoAnno[f.cliente_id] = primoAnno[f.cliente_id] && primoAnno[f.cliente_id] < a ? primoAnno[f.cliente_id] : a
  }
  const mmgg = ultimaData.value.slice(5)
  for (const f of fatture.value) {
    const a = f.data.slice(0, 4)
    const r = (m[a] ||= { anno: a, totale: 0, periodo: 0, fatture: 0, clienti: new Set(), nuovi: new Set(), insoluto: 0, ricorrente: 0, perFonte: {} })
    const imp = Number(f.imponibile) || 0
    r.totale += imp
    const az = fonteDi(f.fonte) || 'Altro'
    r.perFonte[az] = (r.perFonte[az] || 0) + imp
    if (f.data.slice(5) <= mmgg) r.periodo += imp
    r.fatture++
    r.clienti.add(f.cliente_id)
    if (primoAnno[f.cliente_id] === a) r.nuovi.add(f.cliente_id)
    r.insoluto += Number(f.da_pagare) || 0
  }
  for (const l of righe('fatture_linee')) {
    const f = fatturePerId.value.get(l.fattura_id)
    if (!f) continue
    const k = chiaveRicorrenza(f, l)
    if (chiaviRicorrenti.value.has(k)) m[f.data.slice(0, 4)].ricorrente += Number(l.imponibile) || 0
  }
  return Object.values(m).sort((a, b) => a.anno.localeCompare(b.anno))
})
const maxAnno = computed(() => Math.max(1, ...anni.value.map((a) => a.totale)))
const variazione = (a, i) => {
  const prec = anni.value[i - 1]
  if (!prec || !prec.totale) return null
  return Math.round(((a.totale - prec.totale) / prec.totale) * 100)
}
const ytd = computed(() => {
  const l = anni.value
  if (l.length < 2) return null
  const ult = l[l.length - 1]
  const prec = l[l.length - 2]
  return { anno: ult.anno, att: ult.periodo, prec: prec.periodo, annoPrec: prec.anno,
    var: prec.periodo ? Math.round(((ult.periodo - prec.periodo) / prec.periodo) * 100) : null }
})

// categorie per anno (dalle righe delle fatture)
const categorie = computed(() => {
  const m = {}
  const annoSet = new Set()
  for (const l of righe('fatture_linee')) {
    const f = fatturePerId.value.get(l.fattura_id)
    if (!f) continue
    const a = f.data.slice(0, 4)
    annoSet.add(a)
    const c = l.categoria || 'Non classificato'
    ;(m[c] ||= { categoria: c, perAnno: {}, totale: 0 })
    m[c].perAnno[a] = (m[c].perAnno[a] || 0) + (Number(l.imponibile) || 0)
    m[c].totale += Number(l.imponibile) || 0
  }
  return { anni: [...annoSet].sort().slice(-5), righe: Object.values(m).sort((a, b) => b.totale - a.totale) }
})

const top = computed(() => {
  const m = {}
  for (const f of fatture.value) {
    if (!f.data.startsWith(annoTop.value)) continue
    m[f.cliente_id] = (m[f.cliente_id] || 0) + (Number(f.imponibile) || 0)
  }
  const tot = Object.values(m).reduce((s, x) => s + x, 0) || 1
  return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 15).map(([id, v]) => ({ id, v, pct: (v / tot) * 100 }))
})
const insoluti = computed(() => fatture.value.filter((f) => Number(f.da_pagare) > 0).sort((a, b) => a.data.localeCompare(b.data)))
// bilancio IT (ricavi, acquisti, costo ore) dall'export Man Evotech
function calcolaBilancio(b) {
  const ricavi = (Number(b.ricavi) || 0) - (escludi.value ? Number(b.straordinario) || 0 : 0)
  const acquisti = (Number(b.acquisti) || 0) - (Number(b.personale_in_acquisti) || 0)
  const costo = Number(b.costo_ore) || 0
  const margine = ricavi - acquisti - costo
  return { ...b, ricaviNetti: ricavi, acquistiNetti: acquisti, margine, perc: ricavi ? Math.round((margine / ricavi) * 100) : null,
    orario: b.ore ? ricavi / b.ore : null }
}
const bilancioPer = (az) => righe('bilancio').filter((b) => fonteDi(b.fonte) === az).sort((a, b) => a.anno - b.anno).map(calcolaBilancio)
// Open Informatica: ricavi e acquisti da Easyfatt (niente costo ore: il lavoro è di Andrea e dei collaboratori pagati come fornitori)
const bilancioOpen = computed(() => (['Tutti', 'Open Informatica'].includes(stato.provenienza) ? bilancioPer('Open Informatica') : []))
const bilancioMan = computed(() => (['Tutti', 'Man Evotech'].includes(stato.provenienza) ? bilancioPer('Man Evotech') : []))
const bilancioInsieme = computed(() => {
  const m = {}
  for (const [az, l] of [['Open Informatica', bilancioOpen.value], ['Man Evotech', bilancioMan.value]]) {
    for (const b of l) (m[b.anno] ||= { anno: b.anno })[az] = b
  }
  return Object.values(m).sort((a, b) => a.anno - b.anno).map((r) => {
    const o = r['Open Informatica']
    const x = r['Man Evotech']
    return { ...r, ricavi: (o?.ricaviNetti || 0) + (x?.ricaviNetti || 0), margine: (o?.margine || 0) + (x?.margine || 0) }
  })
})
const annoFornitori = ref(String(new Date().getFullYear()))
const acquistiVisibili = computed(() => righe('acquisti').filter((a) => passaFiltroFonte(a.fonte)))
const fornitori = computed(() => acquistiVisibili.value.filter((a) => String(a.anno) === annoFornitori.value)
  .sort((a, b) => (Number(b.importo) || 0) - (Number(a.importo) || 0)).slice(0, 15))
const pct = (x) => (x === null ? '' : (x > 0 ? '+' : '') + x + '%')
const fogliExcel = () => {
  const az = affiancate.value ? AZIENDE : []
  const perCliente = {}
  for (const f of fatture.value) {
    const r = (perCliente[f.cliente_id] ||= { Cliente: cliente(f.cliente_id)?.ragione_sociale, Provenienza: cliente(f.cliente_id)?.provenienza })
    const a = f.data.slice(0, 4)
    r[a] = Math.round(((r[a] || 0) + (Number(f.imponibile) || 0)) * 100) / 100
  }
  const anniTutti = anni.value.map((a) => a.anno)
  return [
    { nome: 'Andamento per anno', righe: anni.value.map((a) => ({ Anno: Number(a.anno), ...Object.fromEntries(az.map((x) => [x, Math.round(a.perFonte[x] || 0)])),
      Ricavi: Math.round(a.totale), 'Di cui ricorrenti': Math.round(a.ricorrente), Fatture: a.fatture, Clienti: a.clienti.size,
      'Nuovi clienti': a.nuovi.size, 'Medio per cliente': Math.round(a.totale / (a.clienti.size || 1)), 'Da incassare': Math.round(a.insoluto) })) },
    ...(bilancioOpen.value.length && bilancioMan.value.length ? [{ nome: 'Due aziende insieme', righe: bilancioInsieme.value.map((r) => ({ Anno: r.anno,
      'Ricavi Open Informatica': r['Open Informatica']?.ricaviNetti ?? null, 'Ricavi Man Evotech IT': r['Man Evotech']?.ricaviNetti ?? null, 'Ricavi totali': r.ricavi,
      'Margine Open Informatica': r['Open Informatica']?.margine ?? null, 'Margine Man Evotech IT': r['Man Evotech']?.margine ?? null, 'Margine totale': r.margine })) }] : []),
    ...(bilancioOpen.value.length ? [{ nome: 'Bilancio Open Informatica', righe: bilancioOpen.value.map((b) => ({ Anno: b.anno, Ricavi: b.ricaviNetti,
      'Acquisti da fornitori': b.acquistiNetti, 'Margine sugli acquisti': b.margine, 'Margine %': b.perc, 'Non pagato (IVA incl.)': b.non_pagato })) }] : []),
    ...(bilancioMan.value.length ? [{ nome: 'Bilancio Man Evotech IT', righe: bilancioMan.value.map((b) => ({ Anno: b.anno, Ricavi: b.ricaviNetti,
      'Straordinari esclusi': escludi.value ? Number(b.straordinario) || 0 : 0, 'Acquisti da fornitori': b.acquistiNetti, 'Personale in acquisti': Number(b.personale_in_acquisti) || 0,
      'Costo ore interne': Number(b.costo_ore) || 0, Ore: Number(b.ore) || 0, 'Ricavo per ora': b.orario ? Math.round(b.orario) : null,
      Margine: b.margine, 'Margine %': b.perc, 'Non pagato (IVA incl.)': b.non_pagato })) }] : []),
    { nome: 'Ricavi per categoria', righe: categorie.value.righe.map((c) => ({ Categoria: c.categoria,
      ...Object.fromEntries(anniTutti.map((a) => [a, Math.round(c.perAnno[a] || 0)])), Totale: Math.round(c.totale) })) },
    { nome: 'Ricavi per cliente', righe: Object.values(perCliente).sort((a, b) => (b[anniTutti.at(-1)] || 0) - (a[anniTutti.at(-1)] || 0))
      .map((r) => ({ Cliente: r.Cliente, Provenienza: r.Provenienza, ...Object.fromEntries(anniTutti.map((a) => [a, r[a] || 0])) })) },
    { nome: 'Fornitori', righe: acquistiVisibili.value.slice().sort((a, b) => b.anno - a.anno || (Number(b.importo) || 0) - (Number(a.importo) || 0))
      .map((f) => ({ Anno: f.anno, Azienda: fonteDi(f.fonte), Fornitore: f.fornitore, Importo: Number(f.importo) || 0, Fatture: f.n_fatture })) },
    { nome: 'Fatture', righe: fatture.value.slice().sort((a, b) => b.data.localeCompare(a.data)).map((f) => ({ Data: f.data, Numero: f.numero,
      Cliente: cliente(f.cliente_id)?.ragione_sociale, Azienda: fonteDi(f.fonte), Imponibile: Number(f.imponibile) || 0, Totale: Number(f.totale) || 0,
      Pagata: f.pagata ? 'Sì' : 'No', 'Da pagare': Number(f.da_pagare) || 0 })) },
  ]
}
</script>

<template>
  <div class="intestazione">
    <h1>Analisi ricavi IT</h1>
    <span class="muto">{{ stato.provenienza === 'Tutti' ? 'Open Informatica e Man Evotech affiancate' : stato.provenienza === 'Entrambi' ? 'clienti in comune' : stato.provenienza }}</span>
    <span class="muto">dalle fatture importate · dati fino al {{ ultimaData.split('-').reverse().join('/') }}</span>
    <div class="destra">
      <BottoneExcel nome="Analisi ricavi" :fogli="fogliExcel" />
      <label class="muto"><input v-model="escludi" type="checkbox" /> escludi fatture straordinarie sopra</label>
      <input v-model.number="soglia" type="number" step="5000" style="width:100px" />
    </div>
  </div>
  <p v-if="escludi && straordinarie.length" class="muto">Escluse {{ straordinarie.length }} fatture straordinarie per {{ euro(straordinarie.reduce((s, f) => s + Number(f.imponibile), 0)) }}
    ({{ straordinarie.map((f) => cliente(f.cliente_id)?.ragione_sociale + ' ' + f.data.slice(0, 4)).join(', ') }}).</p>

  <div v-if="ytd" class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-bottom:16px">
    <div class="kpi"><div class="etichetta">Ricavi {{ ytd.anno }} a oggi</div><div class="valore">{{ euro(ytd.att) }}</div></div>
    <div class="kpi"><div class="etichetta">Stesso periodo {{ ytd.annoPrec }}</div><div class="valore">{{ euro(ytd.prec) }}</div></div>
    <div class="kpi"><div class="etichetta">Variazione</div><div class="valore" :style="{ color: ytd.var >= 0 ? 'var(--verde)' : 'var(--rosso)' }">{{ pct(ytd.var) }}</div></div>
    <div class="kpi"><div class="etichetta">Da incassare</div><div class="valore">{{ euro(insoluti.reduce((s, f) => s + Number(f.da_pagare), 0)) }}</div><div class="muto">{{ insoluti.length }} fatture</div></div>
  </div>

  <div class="riquadro">
    <h2>Andamento per anno</h2>
    <table>
      <thead><tr><th>Anno</th><th style="width:30%"></th><th v-for="az in affiancate ? AZIENDE : []" :key="az">{{ az }}</th><th>{{ affiancate ? 'Totale' : 'Ricavi' }}</th><th>vs anno prima</th><th>di cui ricorrenti</th><th>Fatture</th><th>Clienti</th><th>Nuovi clienti</th><th>Medio per cliente</th></tr></thead>
      <tr v-for="(a, i) in anni" :key="a.anno">
        <td><strong>{{ a.anno }}</strong></td>
        <td><div style="display:flex;height:12px"><div :style="{ width: (a.ricorrente / maxAnno) * 100 + '%', background: 'var(--verde)' }"></div><div :style="{ width: ((a.totale - a.ricorrente) / maxAnno) * 100 + '%', background: 'var(--blu)' }"></div></div></td>
        <td v-for="az in affiancate ? AZIENDE : []" :key="az">{{ euro(a.perFonte[az] || 0) }}</td>
        <td><strong v-if="affiancate">{{ euro(a.totale) }}</strong><template v-else>{{ euro(a.totale) }}</template></td>
        <td :style="{ color: variazione(a, i) >= 0 ? 'var(--verde)' : 'var(--rosso)' }">{{ pct(variazione(a, i)) }}</td>
        <td>{{ euro(a.ricorrente) }} <span class="muto">{{ a.totale ? Math.round((a.ricorrente / a.totale) * 100) + '%' : '' }}</span></td>
        <td>{{ a.fatture }}</td><td>{{ a.clienti.size }}</td><td>{{ a.nuovi.size }}</td><td>{{ euro(a.totale / (a.clienti.size || 1)) }}</td>
      </tr>
    </table>
    <p class="muto">Verde: voci ricorrenti (canoni, abbonamenti, servizi periodici). Blu: lavori una tantum.</p>
  </div>

  <div v-if="bilancioOpen.length && bilancioMan.length" class="riquadro">
    <h2>Open Informatica e Man Evotech insieme</h2>
    <div style="overflow-x:auto"><table>
      <thead><tr><th>Anno</th><th>Ricavi Open Informatica</th><th>Ricavi Man Evotech IT</th><th>Ricavi totali</th><th>Margine Open Informatica</th><th>Margine Man Evotech IT</th><th>Margine totale</th></tr></thead>
      <tr v-for="r in bilancioInsieme" :key="r.anno">
        <td><strong>{{ r.anno }}</strong></td>
        <td>{{ euro(r['Open Informatica']?.ricaviNetti) }}</td><td>{{ euro(r['Man Evotech']?.ricaviNetti) }}</td><td><strong>{{ euro(r.ricavi) }}</strong></td>
        <td>{{ euro(r['Open Informatica']?.margine) }}</td><td>{{ euro(r['Man Evotech']?.margine) }}</td>
        <td :style="{ color: r.margine >= 0 ? 'var(--verde)' : 'var(--rosso)', fontWeight: 600 }">{{ euro(r.margine) }}</td>
      </tr>
    </table></div>
    <p class="muto">Le due aziende restano separate: qui sono solo affiancate. Il margine si calcola in modo diverso per ciascuna (vedi le tabelle sotto).</p>
  </div>

  <div v-if="bilancioOpen.length" class="riquadro">
    <h2>Bilancio Open Informatica (indicativo)</h2>
    <table>
      <thead><tr><th>Anno</th><th>Ricavi</th><th>Acquisti da fornitori</th><th>Margine sugli acquisti</th><th>Margine %</th><th>Non pagato (IVA incl.)</th></tr></thead>
      <tr v-for="b in bilancioOpen" :key="b.id">
        <td><strong>{{ b.anno }}</strong></td><td>{{ euro(b.ricaviNetti) }}</td><td>{{ euro(b.acquistiNetti) }}</td>
        <td :style="{ color: b.margine >= 0 ? 'var(--verde)' : 'var(--rosso)', fontWeight: 600 }">{{ euro(b.margine) }}</td>
        <td>{{ b.perc === null ? '' : b.perc + '%' }}</td><td>{{ euro(b.non_pagato) }}</td>
      </tr>
    </table>
    <p class="muto">Dati da Danea Easyfatt: ricavi = fatture meno note di credito (imponibile); acquisti = fatture dei fornitori meno le loro note di credito. Non comprende tasse, contributi e il tuo tempo.</p>
  </div>

  <div v-if="bilancioMan.length" class="riquadro">
    <h2>Bilancio Man Evotech, divisione IT (indicativo)</h2>
    <table>
      <thead><tr><th>Anno</th><th>Ricavi</th><th>Acquisti da fornitori</th><th>Costo ore interne</th><th>Ore</th><th>Ricavo per ora</th><th>Margine</th><th>Margine %</th><th>Non pagato (IVA incl.)</th></tr></thead>
      <tr v-for="b in bilancioMan" :key="b.id">
        <td><strong>{{ b.anno }}</strong></td>
        <td>{{ euro(b.ricaviNetti) }}<br v-if="escludi && b.straordinario" /><span v-if="escludi && b.straordinario" class="muto">esclusi {{ euro(b.straordinario) }} straordinari</span></td>
        <td>{{ euro(b.acquistiNetti) }}<br v-if="b.personale_in_acquisti" /><span v-if="b.personale_in_acquisti" class="muto">senza {{ euro(b.personale_in_acquisti) }} personale</span></td>
        <td>{{ euro(b.costo_ore) }}</td><td>{{ b.ore ? Math.round(b.ore).toLocaleString('it-IT') : '' }}</td>
        <td>{{ b.orario ? euro(b.orario) : '' }}</td>
        <td :style="{ color: b.margine >= 0 ? 'var(--verde)' : 'var(--rosso)', fontWeight: 600 }">{{ euro(b.margine) }}</td>
        <td>{{ b.perc === null ? '' : b.perc + '%' }}</td>
        <td>{{ euro(b.non_pagato) }}</td>
      </tr>
    </table>
    <p class="muto">Margine = ricavi − acquisti da fornitori (senza la voce personale, già nel costo ore) − costo ore interne. Dati dal gestionale Man Evotech, divisione IT.</p>
  </div>

  <div class="griglia">
    <div class="riquadro">
      <h2>Ricavi per categoria</h2>
      <div style="overflow-x:auto"><table>
        <thead><tr><th>Categoria</th><th v-for="a in categorie.anni" :key="a">{{ a }}</th></tr></thead>
        <tr v-for="c in categorie.righe" :key="c.categoria">
          <td>{{ c.categoria }}</td><td v-for="a in categorie.anni" :key="a" style="white-space:nowrap">{{ euro(c.perAnno[a]) }}</td>
        </tr>
      </table></div>
    </div>
    <div class="riquadro barre">
      <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Primi clienti</h2>
        <div class="destra"><select v-model="annoTop"><option v-for="a in anni.map((x) => x.anno).reverse()" :key="a">{{ a }}</option></select></div></div>
      <div v-for="t in top" :key="t.id" class="riga" style="grid-template-columns:200px 1fr 90px">
        <router-link :to="'/clienti/' + t.id" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">{{ cliente(t.id)?.ragione_sociale }}</router-link>
        <div class="barra-dato" :style="{ width: t.pct * 2 + '%' }"></div><span>{{ euro(t.v) }}</span>
      </div>
    </div>
    <div v-if="acquistiVisibili.length" class="riquadro">
      <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Principali fornitori</h2>
        <div class="destra"><select v-model="annoFornitori"><option v-for="a in [...new Set(acquistiVisibili.map((x) => String(x.anno)))].sort().reverse()" :key="a">{{ a }}</option></select></div></div>
      <table><tr v-for="f in fornitori" :key="f.id"><td>{{ f.fornitore }}<span v-if="affiancate" class="muto"> · {{ fonteDi(f.fonte) }}</span></td><td style="white-space:nowrap">{{ euro(f.importo) }}</td><td class="muto">{{ f.n_fatture }} fatt.</td></tr></table>
    </div>
  </div>
</template>
