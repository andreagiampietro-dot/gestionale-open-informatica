<script setup>
import { ref, computed } from 'vue'
import { righe, salva, elimina } from '../lib/dati.js'
import Finestra from '../components/Finestra.vue'

const mod = ref(null)
const elenco = computed(() => righe('catalogo').sort((a, b) =>
  String(a.linea).localeCompare(String(b.linea)) || (a.ordine ?? 999) - (b.ordine ?? 999)))
const usi = computed(() => {
  const m = {}
  for (const p of righe('proposte')) m[p.servizio] = (m[p.servizio] || 0) + 1
  return m
})
async function conferma() {
  await salva('catalogo', { attivo: 1, ...mod.value })
  mod.value = null
}
async function cancella() {
  if (confirm('Eliminare questo servizio dal catalogo? Le proposte già fatte restano.')) {
    await elimina('catalogo', mod.value.id)
    mod.value = null
  }
}
</script>

<template>
  <div class="intestazione">
    <h1>Catalogo servizi</h1>
    <div class="destra"><button class="primario" @click="mod = { attivo: 1 }">Nuovo servizio</button></div>
  </div>
  <div class="tabella-box">
    <table>
      <thead><tr><th>Linea</th><th>Servizio</th><th>Tipo</th><th>Prezzo indicativo</th><th>Descrizione</th><th>Proposto a</th></tr></thead>
      <tbody>
        <tr v-for="s in elenco" :key="s.id" class="cliccabile" :style="{ opacity: s.attivo === 0 ? 0.5 : 1 }" @click="mod = { ...s }">
          <td>{{ s.linea }}</td><td><strong>{{ s.servizio }}</strong></td><td>{{ s.tipo }}</td><td>{{ s.prezzo }}</td>
          <td>{{ s.descrizione }}</td><td>{{ usi[s.servizio] || 0 }} clienti</td>
        </tr>
      </tbody>
    </table>
  </div>
  <Finestra v-if="mod" :titolo="mod.id ? 'Servizio' : 'Nuovo servizio'" @chiudi="mod = null">
    <form class="modulo" @submit.prevent="conferma">
      <label class="largo">Servizio <input v-model="mod.servizio" required /></label>
      <label>Linea <input v-model="mod.linea" placeholder="Es. Cyber security" /></label>
      <label>Tipo <input v-model="mod.tipo" placeholder="Canone, Una tantum…" /></label>
      <label>Prezzo indicativo <input v-model="mod.prezzo" /></label>
      <label>Ordine <input v-model="mod.ordine" type="number" /></label>
      <label class="largo">Descrizione <textarea v-model="mod.descrizione"></textarea></label>
      <label><span><input type="checkbox" :checked="mod.attivo !== 0" @change="mod.attivo = $event.target.checked ? 1 : 0" /> Attivo (proponibile)</span></label>
      <div class="azioni" style="grid-column:1/-1">
        <button v-if="mod.id" type="button" class="pericolo" style="margin-right:auto" @click="cancella">Elimina</button>
        <button type="button" @click="mod = null">Annulla</button><button class="primario">Salva</button>
      </div>
    </form>
  </Finestra>
</template>
