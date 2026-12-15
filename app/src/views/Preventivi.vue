<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { righe, cliente, passaFiltroFonte } from '../lib/dati.js'
import { STATI_PREVENTIVO, PREVENTIVI_APERTI, dataIt, euro, giorniDa } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import ModuloPreventivo from '../components/ModuloPreventivo.vue'

const filtro = ref('aperti')
const anno = ref('')
const cerca = ref('')
const mod = ref(null)
const tutti = computed(() => righe('preventivi')
  .map((p) => ({ ...p, c: cliente(p.cliente_id) }))
  .filter((p) => p.c && passaFiltroFonte(p.fonte, p.cliente_id)))
const anni = computed(() => [...new Set(tutti.value.map((p) => String(p.data || '').slice(0, 4)).filter(Boolean))].sort().reverse())
const elenco = computed(() => {
  const q = cerca.value.trim().toLowerCase()
  return tutti.value
    .filter((p) => filtro.value === 'tutti' || (filtro.value === 'aperti' ? PREVENTIVI_APERTI.includes(p.stato) : p.stato === filtro.value))
    .filter((p) => !anno.value || String(p.data || '').startsWith(anno.value))
    .filter((p) => !q || [p.c.ragione_sociale, p.descrizione, p.numero].some((v) => v && String(v).toLowerCase().includes(q)))
    .sort((a, b) => String(b.data || '').localeCompare(String(a.data || '')))
})
const somma = (l) => l.reduce((s, p) => s + (Number(p.totale) || 0), 0)
const aperti = computed(() => tutti.value.filter((p) => PREVENTIVI_APERTI.includes(p.stato)))
const annoCorr = String(new Date().getFullYear())
const accettatiAnno = computed(() => tutti.value.filter((p) => ['Accettato', 'Da fatturare', 'Fatturato'].includes(p.stato) && String(p.accettato_il || p.data || '').startsWith(annoCorr)))
const tasso = computed(() => {
  const chiusi = tutti.value.filter((p) => String(p.data || '').startsWith(annoCorr) && !PREVENTIVI_APERTI.includes(p.stato) && p.stato !== 'Annullato')
  if (!chiusi.length) return null
  return Math.round((chiusi.filter((p) => ['Accettato', 'Da fatturare', 'Fatturato'].includes(p.stato)).length / chiusi.length) * 100)
})
const classeStato = (s) => (['Accettato', 'Da fatturare', 'Fatturato'].includes(s) ? 'verde' : ['Non accettato', 'Annullato'].includes(s) ? 'rosso' : 'arancio')
const senzaC = (x) => { const { c, ...r } = x; return r }
const fogliExcel = () => {
  const ids = new Set(elenco.value.map((p) => p.id))
  const perId = new Map(elenco.value.map((p) => [p.id, p]))
  return [
    { nome: 'Preventivi', righe: elenco.value.map((p) => ({ Cliente: p.c.ragione_sociale, Azienda: p.fonte, Numero: p.numero, Data: p.data,
      Scadenza: p.data_scadenza, Descrizione: p.descrizione, Stato: p.stato, 'Accettato il': p.accettato_il, Fatturato: p.fatturato ? 'Sì' : 'No',
      Totale: Number(p.totale) || 0, Note: p.note })) },
    { nome: 'Righe', righe: righe('preventivi_linee').filter((l) => ids.has(l.preventivo_id))
      .sort((a, b) => a.preventivo_id.localeCompare(b.preventivo_id) || (a.ordine || 0) - (b.ordine || 0))
      .map((l) => ({ Cliente: perId.get(l.preventivo_id).c.ragione_sociale, Preventivo: perId.get(l.preventivo_id).numero,
        Titolo: l.titolo, Descrizione: l.descrizione, Quantità: Number(l.quantita) || null, Totale: Number(l.totale) || 0 })) },
  ]
}
</script>

<template>
  <div class="intestazione">
    <h1>Preventivi</h1>
    <div class="destra"><BottoneExcel nome="Preventivi" :fogli="fogliExcel" /> <button class="primario" @click="mod = {}">Nuovo preventivo</button></div>
  </div>
  <div class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(190px,1fr));margin-bottom:16px">
    <div class="kpi"><div class="etichetta">Preventivi aperti</div><div class="valore">{{ aperti.length }}</div></div>
    <div class="kpi"><div class="etichetta">Valore aperto</div><div class="valore">{{ euro(somma(aperti)) }}</div></div>
    <div class="kpi"><div class="etichetta">Accettati {{ annoCorr }}</div><div class="valore">{{ euro(somma(accettatiAnno)) }}</div></div>
    <div class="kpi"><div class="etichetta">Tasso di accettazione {{ annoCorr }}</div><div class="valore">{{ tasso === null ? '—' : tasso + '%' }}</div></div>
  </div>
  <div class="filtri">
    <select v-model="filtro"><option value="aperti">Aperti</option><option value="tutti">Tutti</option><option v-for="s in STATI_PREVENTIVO" :key="s">{{ s }}</option></select>
    <select v-model="anno"><option value="">Ogni anno</option><option v-for="a in anni" :key="a">{{ a }}</option></select>
    <input v-model="cerca" placeholder="Cerca cliente, descrizione, numero…" style="min-width:240px" />
    <span class="muto">{{ elenco.length }} · {{ euro(somma(elenco)) }}</span>
  </div>
  <div class="tabella-box">
    <table>
      <thead><tr><th>Data</th><th>Cliente</th><th>Preventivo</th><th>Stato</th><th>Totale</th><th>Scadenza</th></tr></thead>
      <tbody>
        <tr v-for="p in elenco" :key="p.id" class="cliccabile" @click="mod = senzaC(p)">
          <td>{{ dataIt(p.data) }}</td>
          <td><router-link :to="'/clienti/' + p.cliente_id" @click.stop>{{ p.c.ragione_sociale }}</router-link><br /><Provenienza :valore="p.c.provenienza" /></td>
          <td>{{ p.descrizione }}<br /><span class="muto">n. {{ p.numero }} · {{ p.fonte }}</span></td>
          <td><span class="badge" :class="classeStato(p.stato)">{{ p.stato }}</span></td>
          <td style="white-space:nowrap">{{ euro(p.totale) }}</td>
          <td><span v-if="p.data_scadenza" class="badge" :class="{ rosso: PREVENTIVI_APERTI.includes(p.stato) && giorniDa(p.data_scadenza) < 0 }">{{ dataIt(p.data_scadenza) }}</span></td>
        </tr>
        <tr v-if="!elenco.length"><td colspan="6" class="muto">Nessun preventivo.</td></tr>
      </tbody>
    </table>
  </div>
  <ModuloPreventivo v-if="mod" :riga="mod" @chiudi="mod = null" />
</template>
