<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { righe, cliente, passaFiltroFonte } from '../lib/dati.js'
import { dataIt, euro, giorniDa } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import ModuloCommessa from '../components/ModuloCommessa.vue'

const vista = ref('canoni')
const fonte = ref('')
const cerca = ref('')
const mod = ref(null)
const tutte = computed(() => righe('commesse')
  .map((c) => ({ ...c, c: cliente(c.cliente_id) }))
  .filter((c) => c.c && passaFiltroFonte(c.fonte, c.cliente_id))
  .filter((c) => !fonte.value || c.fonte === fonte.value))
const elenco = computed(() => {
  const q = cerca.value.trim().toLowerCase()
  return tutte.value
    .filter((c) => vista.value === 'tutte' || (vista.value === 'canoni' ? c.tipo === 'Canone' && c.stato === 'Attiva'
      : vista.value === 'attive' ? c.stato === 'Attiva' : c.stato === 'Chiusa'))
    .filter((c) => !q || [c.c.ragione_sociale, c.titolo, c.descrizione, c.numero].some((v) => v && String(v).toLowerCase().includes(q)))
    .sort((a, b) => vista.value === 'canoni'
      ? String(a.data_rinnovo || '9999').localeCompare(String(b.data_rinnovo || '9999'))
      : String(b.data || '').localeCompare(String(a.data || '')))
})
const canoniAttivi = computed(() => tutte.value.filter((c) => c.tipo === 'Canone' && c.stato === 'Attiva'))
const annuo = computed(() => canoniAttivi.value.reduce((s, c) => s + (Number(c.importo_annuo) || 0), 0))
const rinnoviVicini = computed(() => canoniAttivi.value.filter((c) => { const g = giorniDa(c.data_rinnovo); return g !== null && g <= 60 }).length)
const classe = (d) => { const g = giorniDa(d); return g === null ? '' : g < 0 ? 'rosso' : g <= 60 ? 'arancio' : '' }
const senzaC = (x) => { const { c, ...r } = x; return r }
// esportazione: le commesse mostrate, con i filtri attivi
const fogliExcel = () => [{ nome: 'Commesse', righe: elenco.value.map((c) => ({ Cliente: c.c.ragione_sociale, Azienda: c.fonte, Tipo: c.tipo,
  Stato: c.stato, Numero: c.numero, Data: c.data, Titolo: c.titolo, Descrizione: c.descrizione, 'Importo annuo': Number(c.importo_annuo) || null,
  'Prossimo rinnovo': c.data_rinnovo, 'Ultima fattura': c.ultima_fattura, Consegna: c.data_consegna, Chiusura: c.data_chiusura, Note: c.note })) }]
</script>

<template>
  <div class="intestazione">
    <h1>Commesse e canoni</h1>
    <div class="destra"><BottoneExcel nome="Commesse e canoni" :fogli="fogliExcel" /> <button class="primario" @click="mod = {}">Nuova commessa</button></div>
  </div>
  <div class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-bottom:16px">
    <div class="kpi"><div class="etichetta">Entrate ricorrenti annue</div><div class="valore">{{ euro(annuo) }}</div></div>
    <div class="kpi"><div class="etichetta">Equivalente mensile</div><div class="valore">{{ euro(annuo / 12) }}</div></div>
    <div class="kpi"><div class="etichetta">Canoni attivi</div><div class="valore">{{ canoniAttivi.length }}</div></div>
    <div class="kpi"><div class="etichetta">Rinnovi entro 60 giorni</div><div class="valore">{{ rinnoviVicini }}</div></div>
    <div class="kpi"><div class="etichetta">Commesse attive</div><div class="valore">{{ tutte.filter((c) => c.stato === 'Attiva').length }}</div></div>
  </div>
  <div class="filtri">
    <div class="segmenti">
      <button v-for="[v, t] in [['canoni', 'Canoni attivi'], ['attive', 'Tutte le attive'], ['chiuse', 'Chiuse'], ['tutte', 'Tutte']]" :key="v" :class="{ attivo: vista === v }" @click="vista = v">{{ t }}</button>
    </div>
    <select v-model="fonte"><option value="">Ogni fonte</option><option>Open Informatica</option><option>Man Evotech</option></select>
    <input v-model="cerca" placeholder="Cerca cliente, titolo, numero…" style="min-width:240px" />
    <span class="muto">{{ elenco.length }}</span>
  </div>
  <div class="tabella-box">
    <table>
      <thead><tr><th>Cliente</th><th>Commessa</th><th>Tipo</th><th>Stato</th><th>Importo annuo</th><th>Rinnovo</th><th>Ultima fattura</th></tr></thead>
      <tbody>
        <tr v-for="c in elenco" :key="c.id" class="cliccabile" @click="mod = senzaC(c)">
          <td><router-link :to="'/clienti/' + c.cliente_id" @click.stop>{{ c.c.ragione_sociale }}</router-link><br /><Provenienza :valore="c.c.provenienza" /></td>
          <td>{{ c.titolo }}<br /><span class="muto">{{ c.numero }} · {{ dataIt(c.data) }} · {{ c.fonte }}</span></td>
          <td>{{ c.tipo }}</td>
          <td><span class="badge" :class="{ verde: c.stato === 'Attiva' }">{{ c.stato }}</span></td>
          <td>{{ euro(c.importo_annuo) }}</td>
          <td><span v-if="c.data_rinnovo" class="badge" :class="classe(c.data_rinnovo)">{{ dataIt(c.data_rinnovo) }}</span></td>
          <td>{{ dataIt(c.ultima_fattura) }}</td>
        </tr>
        <tr v-if="!elenco.length"><td colspan="7" class="muto">Nessuna commessa.</td></tr>
      </tbody>
    </table>
  </div>
  <ModuloCommessa v-if="mod" :riga="mod" @chiudi="mod = null" />
</template>
