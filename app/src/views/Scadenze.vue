<script setup>
import ControlloFattura from '../components/ControlloFattura.vue'
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { righe, cliente, passaFiltroProvenienza } from '../lib/dati.js'
import { TIPI_SCADENZA, dataIt, giorniDa } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import ModuloScadenza from '../components/ModuloScadenza.vue'

const periodo = ref('90')
const tipo = ref('')
const mod = ref(null)
const elenco = computed(() => righe('scadenze')
  .map((s) => ({ ...s, c: cliente(s.cliente_id), g: giorniDa(s.data_scadenza) }))
  .filter((s) => s.c && passaFiltroProvenienza(s.c.provenienza))
  .filter((s) => !tipo.value || s.tipo === tipo.value)
  .filter((s) => {
    if (periodo.value === 'tutte') return true
    if (['Rinnovato', 'Chiuso'].includes(s.stato)) return false
    return periodo.value === 'aperte' || (s.g !== null && s.g <= Number(periodo.value))
  })
  .sort((a, b) => String(a.data_scadenza).localeCompare(String(b.data_scadenza))))
const classe = (g) => (g === null ? '' : g < 0 ? 'rosso' : g <= 30 ? 'arancio' : '')
const senzaC = (s) => { const { c, g, ...r } = s; return r }
const fogliExcel = () => [{ nome: 'Scadenze', righe: elenco.value.map((s) => ({ Cliente: s.c.ragione_sociale, Provenienza: s.c.provenienza,
  Tipo: s.tipo, Descrizione: s.descrizione, Scadenza: s.data_scadenza, 'Giorni mancanti': s.g, Stato: s.stato, Note: s.note })) }]
</script>

<template>
  <div class="intestazione">
    <h1>Scadenze</h1>
    <span class="muto">{{ elenco.length }}</span>
    <div class="destra"><BottoneExcel nome="Scadenze" :fogli="fogliExcel" /> <button class="primario" @click="mod = {}">Nuova scadenza</button></div>
  </div>
  <div class="filtri">
    <select v-model="periodo">
      <option value="30">Entro 30 giorni (e scadute)</option><option value="90">Entro 90 giorni (e scadute)</option>
      <option value="365">Entro un anno</option><option value="aperte">Tutte da gestire</option><option value="tutte">Tutte, anche chiuse</option>
    </select>
    <select v-model="tipo"><option value="">Ogni tipo</option><option v-for="t in TIPI_SCADENZA" :key="t">{{ t }}</option></select>
  </div>
  <div class="tabella-box">
    <table>
      <thead><tr><th>Scadenza</th><th>Giorni</th><th>Cliente</th><th>Tipo</th><th>Descrizione</th><th>Stato</th></tr></thead>
      <tbody>
        <tr v-for="s in elenco" :key="s.id" class="cliccabile" @click="mod = senzaC(s)">
          <td>{{ dataIt(s.data_scadenza) }}</td>
          <td><span class="badge" :class="classe(s.g)">{{ s.g }}</span></td>
          <td><router-link :to="'/clienti/' + s.cliente_id" @click.stop>{{ s.c.ragione_sociale }}</router-link><br /><Provenienza :valore="s.c.provenienza" /></td>
          <td>{{ s.tipo }}</td>
          <td>{{ s.descrizione }} <ControlloFattura v-if="!['Rinnovato', 'Chiuso'].includes(s.stato)" :cliente-id="s.cliente_id" :testo="s.tipo + ' ' + (s.descrizione || '')" :data="s.data_scadenza" /></td>
          <td>{{ s.stato }}</td>
        </tr>
        <tr v-if="!elenco.length"><td colspan="6" class="muto">Nessuna scadenza.</td></tr>
      </tbody>
    </table>
  </div>
  <ModuloScadenza v-if="mod" :riga="mod" @chiudi="mod = null" />
</template>
