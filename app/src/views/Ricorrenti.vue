<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { cliente, righe, passaFiltroFonte, stato as statoApp } from '../lib/dati.js'
import { ricorrenzeVisibili, ricorrenzeEscluse, previsione, CADENZE, salvaCorrezione, togliCorrezione } from '../lib/ricorrenze.js'
import { dataIt, euro, giorniDa } from '../lib/costanti.js'
import { creaCanoniOpen } from '../lib/importa-easyfatt.js'
import Provenienza from '../components/Provenienza.vue'

const vista = ref('scadenziario')
const stato = ref('aperte')
const cerca = ref('')
const aperta = ref(null)

const elenco = computed(() => {
  const q = cerca.value.trim().toLowerCase()
  if (stato.value === 'escluse') return ricorrenzeEscluse.value
    .filter((r) => !q || [cliente(r.cliente_id)?.ragione_sociale, r.voce, r.categoria].some((v) => v && v.toLowerCase().includes(q)))
  return ricorrenzeVisibili.value
    .filter((r) => stato.value === 'tutte' || (stato.value === 'aperte' ? r.stato !== 'Interrotta' : r.stato === stato.value))
    .filter((r) => !q || [cliente(r.cliente_id)?.ragione_sociale, r.voce, r.categoria].some((v) => v && v.toLowerCase().includes(q)))
    .sort((a, b) => a.prossima.localeCompare(b.prossima))
})
const somma = (l) => l.reduce((s, r) => s + r.annuo, 0)
// vista "Tutti": sotto ogni totale la parte di ciascuna azienda
const affiancate = computed(() => statoApp.provenienza === 'Tutti')
const perAzienda = (l) => ['Open Informatica', 'Man Evotech'].map((az) => (az === 'Open Informatica' ? 'Open ' : 'Man ') + euro(somma(l.filter((r) => r.fonte === az)))).join(' · ')
const attive = computed(() => ricorrenzeVisibili.value.filter((r) => r.stato === 'Attiva'))
const ritardo = computed(() => ricorrenzeVisibili.value.filter((r) => r.stato === 'In ritardo'))
const interrotte = computed(() => ricorrenzeVisibili.value.filter((r) => r.stato === 'Interrotta'))
const mesi = computed(() => previsione(elenco.value.filter((r) => r.stato !== 'Interrotta'), 12))
const maxMese = computed(() => Math.max(1, ...mesi.value.map((m) => m.totale)))
const nomeMese = (m) => new Date(m + '-01T00:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })

// canoni inseriti a mano nelle commesse (con data di rinnovo), per lo scadenziario unico
const canoniCommesse = computed(() => righe('commesse')
  .filter((c) => c.tipo === 'Canone' && c.stato === 'Attiva' && c.data_rinnovo)
  .filter((c) => cliente(c.cliente_id) && passaFiltroFonte(c.fonte, c.cliente_id)))
// correzione a mano di una voce (resta anche dopo nuove importazioni)
const mod = ref(null)
const msgMod = ref('')
function apri(r) {
  if (aperta.value === r.chiave) { aperta.value = null; return }
  aperta.value = r.chiave
  msgMod.value = ''
  const o = r.correzione || {}
  mod.value = { canone: !r.escluso, cessata: !!r.cessata, importo: o.importo ?? null, cadenza: o.cadenza || '', prossima: o.prossima || '', nota: o.nota || '' }
}
async function salvaMod(r) {
  const m = mod.value
  await salvaCorrezione(r, { escluso: !m.canone, cessata: m.cessata, importo: m.importo === '' ? null : m.importo,
    cadenza: m.cadenza || null, prossima: m.prossima || null, nota: m.nota.trim() || null })
  await creaCanoniOpen() // aggiorna anche i canoni di Open Informatica in Commesse e canoni
  msgMod.value = 'Salvato.'
}
async function automatico(r) {
  await togliCorrezione(r)
  await creaCanoniOpen()
  aperta.value = null
}
// totali (sui filtri attivi), con la parte di ciascuna azienda
const AZ = ['Open Informatica', 'Man Evotech']
const sommaDi = (l, f) => l.reduce((t, x) => t + (Number(f(x)) || 0), 0)
const totaleMesi = computed(() => sommaDi(mesi.value, (m) => m.totale))
const perAz = (l, f) => AZ.map((az) => (az === 'Open Informatica' ? 'Open ' : 'Man ') + euro(sommaDi(l.filter((x) => x.fonte === az), f))).join(' · ')
const classeStato = { Attiva: 'verde', 'In ritardo': 'arancio', Interrotta: 'rosso' }
const classeGiorni = (d) => { const g = giorniDa(d); return g < 0 ? 'rosso' : g <= 30 ? 'arancio' : '' }
const fogliExcel = () => [
  { nome: 'Scadenziario', righe: elenco.value.map((r) => ({ 'Prossima fattura': r.prossima, Cliente: cliente(r.cliente_id)?.ragione_sociale,
    'Fatturato da': r.fonte, Voce: r.voce, Categoria: r.categoria, Cadenza: r.cadenza, 'Numero fatture': r.volte, 'Riconosciuta da': r.daTesto ? 'Periodo di 12 mesi nel testo' : 'Fatture ripetute', 'Ultimo importo': r.importo,
    'Importo medio': Math.round(r.medio * 100) / 100, "All'anno": Math.round(r.annuo), Prima: r.prima, Ultima: r.ultima, Stato: r.escluso ? 'Non canone' : r.cessata ? 'Cessata' : r.stato, 'Corretta a mano': r.manuale ? 'Sì' : '', Nota: r.nota })) },
  { nome: 'Previsione per mese', righe: mesi.value.flatMap((m) => m.voci.map((v) => ({ Mese: m.mese, 'Data attesa': v.data,
    Cliente: cliente(v.cliente_id)?.ragione_sociale, 'Fatturato da': v.fonte, Voce: v.voce, Cadenza: v.cadenza, Importo: Math.round(v.medio * 100) / 100 }))) },
  { nome: 'Storico fatture', righe: elenco.value.flatMap((r) => r.storico.map((s) => ({ Cliente: cliente(r.cliente_id)?.ragione_sociale,
    'Fatturato da': r.fonte, Voce: r.voce, Data: s.data, Importo: s.importo }))) },
  { nome: 'Canoni da commesse', righe: canoniCommesse.value.map((c) => ({ Cliente: cliente(c.cliente_id)?.ragione_sociale, Azienda: c.fonte,
    Titolo: c.titolo, 'Importo annuo': Number(c.importo_annuo) || null, 'Prossimo rinnovo': c.data_rinnovo, 'Ultima fattura': c.ultima_fattura })) },
]
</script>

<template>
  <div class="intestazione"><h1>Ricorrenti e scadenziario</h1>
    <span class="muto">rilevate dalle fatture dal 2023: stessa voce allo stesso cliente a intervalli regolari</span>
    <div class="destra"><BottoneExcel nome="Ricorrenti e scadenziario" :fogli="fogliExcel" /></div></div>
  <div class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-bottom:16px">
    <div class="kpi"><div class="etichetta">Ricorrenti attive</div><div class="valore">{{ euro(somma(attive)) }}</div><div class="muto">{{ attive.length }} voci · all'anno</div><div v-if="affiancate" class="muto">{{ perAzienda(attive) }}</div></div>
    <div class="kpi"><div class="etichetta">Da fatturare o verificare</div><div class="valore">{{ euro(somma(ritardo)) }}</div><div class="muto">{{ ritardo.length }} voci in ritardo · all'anno</div><div v-if="affiancate" class="muto">{{ perAzienda(ritardo) }}</div></div>
    <div class="kpi"><div class="etichetta">Interrotte</div><div class="valore">{{ euro(somma(interrotte)) }}</div><div class="muto">{{ interrotte.length }} voci · valore perso all'anno</div><div v-if="affiancate" class="muto">{{ perAzienda(interrotte) }}</div></div>
    <div class="kpi"><div class="etichetta">Prossimi 12 mesi</div><div class="valore">{{ euro(mesi.reduce((s, m) => s + m.totale, 0)) }}</div><div class="muto">previsione</div></div>
  </div>
  <div class="filtri">
    <div class="segmenti">
      <button v-for="[v, t] in [['scadenziario', 'Scadenziario'], ['mesi', 'Previsione per mese'], ['canoni', 'Canoni da commesse']]" :key="v" :class="{ attivo: vista === v }" @click="vista = v">{{ t }}</button>
    </div>
    <select v-if="vista !== 'canoni'" v-model="stato"><option value="aperte">Attive e in ritardo</option><option>Attiva</option><option>In ritardo</option><option>Interrotta</option><option value="tutte">Tutte</option><option value="escluse">Non canoni (tolte a mano)</option></select>
    <input v-if="vista !== 'canoni'" v-model="cerca" placeholder="Cerca cliente, voce, categoria…" style="min-width:240px" />
  </div>

  <div v-if="vista === 'scadenziario'" class="tabella-box">
    <table>
      <thead><tr><th>Prossima fattura</th><th>Cliente</th><th>Voce</th><th>Cadenza</th><th>Importo</th><th>All'anno</th><th>Ultima</th><th>Stato</th></tr></thead>
      <tbody>
        <template v-for="r in elenco" :key="r.chiave">
          <tr class="cliccabile" title="Clic per vedere le fatture e correggere la voce" @click="apri(r)">
            <td><span class="badge" :class="classeGiorni(r.prossima)">{{ dataIt(r.prossima) }}</span></td>
            <td><router-link :to="'/clienti/' + r.cliente_id" @click.stop>{{ cliente(r.cliente_id)?.ragione_sociale }}</router-link><br /><span class="muto">fatturato da </span><Provenienza :valore="r.fonte" /></td>
            <td>{{ r.voce }}<br /><span class="muto">{{ r.categoria }}</span></td>
            <td>{{ r.cadenza }}<br /><span class="muto">{{ r.daTesto ? '1 fattura, periodo di 12 mesi nel testo' : r.volte + ' fatture' }}</span></td>
            <td>{{ euro(r.importo) }}</td>
            <td>{{ euro(r.annuo) }}</td>
            <td>{{ dataIt(r.ultima) }}</td>
            <td><span class="badge" :class="classeStato[r.stato]">{{ r.escluso ? 'Non canone' : r.cessata ? 'Cessata' : r.stato }}</span>
              <br v-if="r.manuale" /><span v-if="r.manuale" class="muto" :title="r.nota || ''">corretta a mano</span></td>
          </tr>
          <tr v-if="aperta === r.chiave"><td></td><td colspan="7">
            <div><span v-for="s in r.storico" :key="s.data" class="badge" style="margin:2px;display:inline-block">{{ dataIt(s.data) }} · {{ euro(s.importo) }}</span></div>
            <form v-if="mod" class="modulo" style="margin-top:10px" @submit.prevent="salvaMod(r)">
              <label><span><input v-model="mod.canone" type="checkbox" /> È un canone</span></label>
              <label><span><input v-model="mod.cessata" type="checkbox" :disabled="!mod.canone" /> Cessata (il cliente non lo rinnova)</span></label>
              <label>Importo per fattura <input v-model.number="mod.importo" type="number" step="0.01" :placeholder="'calcolato: ' + Math.round(r.medio)" :disabled="!mod.canone" /></label>
              <label>Cadenza <select v-model="mod.cadenza" :disabled="!mod.canone"><option value="">Calcolata ({{ r.cadenza }})</option><option v-for="c in CADENZE" :key="c.nome">{{ c.nome }}</option></select></label>
              <label>Prossima fattura <input v-model="mod.prossima" type="date" :disabled="!mod.canone" /></label>
              <label class="largo">Nota <input v-model="mod.nota" placeholder="Es. da marzo budget AdWords 150 €/mese" /></label>
              <p class="muto largo" style="margin:0">Le correzioni restano anche dopo una nuova importazione. Data della prossima fattura e "cessata" valgono finché non arriva una fattura più recente di quella del {{ dataIt(r.ultima) }}.</p>
              <div class="azioni" style="grid-column:1/-1">
                <span v-if="msgMod" class="muto" style="margin-right:auto">{{ msgMod }}</span>
                <button v-if="r.manuale" type="button" @click="automatico(r)">Torna al calcolo automatico</button>
                <button class="primario">Salva correzione</button>
              </div>
            </form>
          </td></tr>
        </template>
        <tr v-if="!elenco.length"><td colspan="8" class="muto">Nessuna ricorrenza. Importa le fatture da Impostazioni.</td></tr>
      </tbody>
      <tfoot v-if="elenco.length"><tr style="font-weight:600;border-top:2px solid var(--bordo)">
        <td colspan="4">Totale {{ elenco.length }} voci<span v-if="affiancate" class="muto" style="font-weight:400"><br />all'anno: {{ perAz(elenco, (r) => r.annuo) }}</span></td>
        <td>{{ euro(sommaDi(elenco, (r) => r.importo)) }}</td><td>{{ euro(sommaDi(elenco, (r) => r.annuo)) }}</td><td colspan="2"></td>
      </tr></tfoot>
    </table>
  </div>

  <div v-else-if="vista === 'mesi'">
    <div class="riquadro">
      <h2>Totale prossimi 12 mesi: {{ euro(totaleMesi) }}</h2>
      <table>
        <thead><tr><th>Mese</th><th>Fatture attese</th><th v-for="az in affiancate ? AZ : []" :key="az">{{ az }}</th><th>Totale</th><th>Progressivo</th></tr></thead>
        <tr v-for="(m, i) in mesi" :key="m.mese">
          <td style="text-transform:capitalize">{{ nomeMese(m.mese) }}</td><td>{{ m.voci.length }}</td>
          <td v-for="az in affiancate ? AZ : []" :key="az">{{ euro(sommaDi(m.voci.filter((v) => v.fonte === az), (v) => v.medio)) }}</td>
          <td><strong>{{ euro(m.totale) }}</strong></td><td class="muto">{{ euro(sommaDi(mesi.slice(0, i + 1), (x) => x.totale)) }}</td>
        </tr>
        <tfoot><tr style="font-weight:600;border-top:2px solid var(--bordo)"><td>Totale</td><td>{{ sommaDi(mesi, (m) => m.voci.length) }}</td>
          <td v-for="az in affiancate ? AZ : []" :key="az">{{ euro(sommaDi(mesi.flatMap((m) => m.voci).filter((v) => v.fonte === az), (v) => v.medio)) }}</td>
          <td>{{ euro(totaleMesi) }}</td><td></td></tr></tfoot>
      </table>
    </div>
    <div v-for="m in mesi" :key="m.mese" class="riquadro">
      <div class="intestazione" style="margin-bottom:8px">
        <h2 style="margin:0;text-transform:capitalize">{{ nomeMese(m.mese) }}</h2>
        <div style="flex:1;max-width:400px"><div class="barra-dato" style="height:10px;background:var(--blu);border-radius:3px" :style="{ width: (m.totale / maxMese) * 100 + '%' }"></div></div>
        <strong>{{ euro(m.totale) }}</strong><span class="muto">{{ m.voci.length }} fatture attese</span>
      </div>
      <table>
        <tr v-for="(v, i) in m.voci.sort((a, b) => a.data.localeCompare(b.data))" :key="i">
          <td style="width:110px">{{ dataIt(v.data) }}</td>
          <td><router-link :to="'/clienti/' + v.cliente_id">{{ cliente(v.cliente_id)?.ragione_sociale }}</router-link></td>
          <td>{{ v.voce }}</td><td>{{ v.cadenza }}</td><td style="text-align:right">{{ euro(v.medio) }}</td>
        </tr>
        <tfoot><tr style="font-weight:600;border-top:2px solid var(--bordo)"><td colspan="4">Totale {{ nomeMese(m.mese) }}<span v-if="affiancate" class="muto" style="font-weight:400"> · {{ perAz(m.voci, (v) => v.medio) }}</span></td>
          <td style="text-align:right">{{ euro(m.totale) }}</td></tr></tfoot>
      </table>
    </div>
  </div>

  <div v-else class="tabella-box">
    <table>
      <thead><tr><th>Rinnovo</th><th>Cliente</th><th>Commessa</th><th>Importo annuo</th></tr></thead>
      <tbody>
        <tr v-for="c in canoniCommesse.slice().sort((a, b) => a.data_rinnovo.localeCompare(b.data_rinnovo))" :key="c.id">
          <td><span class="badge" :class="classeGiorni(c.data_rinnovo)">{{ dataIt(c.data_rinnovo) }}</span></td>
          <td><router-link :to="'/clienti/' + c.cliente_id">{{ cliente(c.cliente_id)?.ragione_sociale }}</router-link></td>
          <td>{{ c.titolo }}<br /><span class="muto">{{ c.numero }}</span></td><td>{{ euro(c.importo_annuo) }}</td>
        </tr>
      </tbody>
      <tfoot v-if="canoniCommesse.length"><tr style="font-weight:600;border-top:2px solid var(--bordo)">
        <td colspan="3">Totale {{ canoniCommesse.length }} canoni<span v-if="affiancate" class="muto" style="font-weight:400"> · {{ perAz(canoniCommesse, (c) => c.importo_annuo) }}</span></td>
        <td>{{ euro(sommaDi(canoniCommesse, (c) => c.importo_annuo)) }}</td></tr></tfoot>
    </table>
  </div>
</template>
