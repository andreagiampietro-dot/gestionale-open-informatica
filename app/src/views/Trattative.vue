<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { righe, cliente, passaFiltroProvenienza } from '../lib/dati.js'
import { FASI, FASI_APERTE, dataIt, euro, giorniDa } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import ModuloTrattativa from '../components/ModuloTrattativa.vue'

const fase = ref('aperte')
const cerca = ref('')
const mod = ref(null)
const elenco = computed(() => {
  const q = cerca.value.trim().toLowerCase()
  return righe('trattative')
    .map((t) => ({ ...t, c: cliente(t.cliente_id) }))
    .filter((t) => t.c && passaFiltroProvenienza(t.c.provenienza))
    .filter((t) => fase.value === 'tutte' || (fase.value === 'aperte' ? FASI_APERTE.includes(t.fase) : t.fase === fase.value))
    .filter((t) => !q || [t.c.ragione_sociale, t.servizio, t.note].some((v) => v && v.toLowerCase().includes(q)))
    .sort((a, b) => String(a.data_prossima_azione || '9999').localeCompare(String(b.data_prossima_azione || '9999')))
})
const somma = (k) => elenco.value.reduce((s, t) => s + (Number(t[k]) || 0), 0)
const classeGiorni = (d) => { const g = giorniDa(d); return g === null ? '' : g < 0 ? 'rosso' : g <= 7 ? 'arancio' : '' }
const fogliExcel = () => [{ nome: 'Trattative', righe: elenco.value.map((t) => ({ Cliente: t.c.ragione_sociale, Provenienza: t.c.provenienza,
  Servizio: t.servizio, Fase: t.fase, 'Una tantum': Number(t.valore_una_tantum) || 0, 'Canone mensile': Number(t.canone_mensile) || 0,
  Apertura: t.data_apertura, 'Prossima azione': t.prossima_azione, 'Data prossima azione': t.data_prossima_azione, Note: t.note })) }]
</script>

<template>
  <div class="intestazione">
    <h1>Trattative</h1>
    <span class="muto">{{ elenco.length }} · una tantum {{ euro(somma('valore_una_tantum')) }} · canoni {{ euro(somma('canone_mensile')) }}/mese</span>
    <div class="destra"><BottoneExcel nome="Trattative" :fogli="fogliExcel" /> <button class="primario" @click="mod = {}">Nuova trattativa</button></div>
  </div>
  <div class="filtri">
    <select v-model="fase"><option value="aperte">Aperte</option><option value="tutte">Tutte</option><option v-for="f in FASI" :key="f">{{ f }}</option></select>
    <input v-model="cerca" placeholder="Cerca cliente, servizio, note…" style="min-width:260px" />
  </div>
  <div class="tabella-box">
    <table>
      <thead><tr><th>Cliente</th><th>Servizio</th><th>Fase</th><th>Una tantum</th><th>Canone/mese</th><th>Prossima azione</th></tr></thead>
      <tbody>
        <tr v-for="t in elenco" :key="t.id" class="cliccabile" @click="mod = t">
          <td><router-link :to="'/clienti/' + t.cliente_id" @click.stop>{{ t.c.ragione_sociale }}</router-link><br /><Provenienza :valore="t.c.provenienza" /></td>
          <td>{{ t.servizio }}<br /><span class="muto">aperta {{ dataIt(t.data_apertura) }}</span></td>
          <td><span class="badge" :class="{ verde: t.fase === 'Vinto', rosso: t.fase === 'Perso' }">{{ t.fase }}</span></td>
          <td>{{ euro(t.valore_una_tantum) }}</td>
          <td>{{ euro(t.canone_mensile) }}</td>
          <td><span v-if="t.data_prossima_azione" class="badge" :class="classeGiorni(t.data_prossima_azione)">{{ dataIt(t.data_prossima_azione) }}</span> {{ t.prossima_azione }}</td>
        </tr>
        <tr v-if="!elenco.length"><td colspan="6" class="muto">Nessuna trattativa.</td></tr>
      </tbody>
    </table>
  </div>
  <ModuloTrattativa v-if="mod" :riga="mod.c ? (({ c, ...r }) => r)(mod) : mod" @chiudi="mod = null" />
</template>
