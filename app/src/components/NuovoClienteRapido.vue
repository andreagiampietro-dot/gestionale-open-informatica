<script setup>
// Nuovo cliente mentre si prepara un preventivo: prima si controlla che non ci sia già.
import { ref, computed } from 'vue'
import { righe, salva } from '../lib/dati.js'
import { creaRicerca, normPiva } from '../lib/clienti-unione.js'
const props = defineProps({ fonte: String })
const emit = defineEmits(['scelto', 'annulla'])
const c = ref({ ragione_sociale: '', piva: '', indirizzo: '', cap: '', citta: '', prov: '', email: '', telefono: '', referente: '' })
const altro = ref(false)
const ricerca = creaRicerca(righe('clienti'))
const esito = computed(() => (c.value.ragione_sociale.trim().length > 2 || normPiva(c.value.piva).length >= 8 ? ricerca.trova({ piva: c.value.piva, nome: c.value.ragione_sociale }) : {}))
const simili = computed(() => (esito.value.sicuro ? [esito.value.sicuro] : esito.value.dubbi || []))
const stessaPiva = computed(() => esito.value.sicuro && normPiva(c.value.piva) && normPiva(esito.value.sicuro.piva) === normPiva(c.value.piva))
async function crea() {
  if (simili.value.length && !altro.value) return
  const n = Object.fromEntries(Object.entries(c.value).map(([k, v]) => [k, String(v).trim() || null]))
  const r = await salva('clienti', { ...n, provenienza: props.fonte, tipo: 'Azienda', stato: 'Prospect' })
  emit('scelto', r.id)
}
</script>
<template>
  <form class="modulo" @submit.prevent="crea">
    <label class="largo">Ragione sociale <input v-model="c.ragione_sociale" required maxlength="250" /></label>
    <label>Partita IVA o codice fiscale <input v-model="c.piva" maxlength="30" /></label>
    <label>Referente (alla c.a.) <input v-model="c.referente" /></label>
    <label class="largo">Indirizzo <input v-model="c.indirizzo" /></label>
    <label>CAP <input v-model="c.cap" maxlength="10" /></label><label>Città <input v-model="c.citta" /></label><label>Prov. <input v-model="c.prov" maxlength="5" /></label>
    <label>Email <input v-model="c.email" type="email" /></label><label>Telefono <input v-model="c.telefono" /></label>
    <div v-if="simili.length" class="banner arancio" style="grid-column:1/-1">
      <p style="margin-top:0">{{ stessaPiva ? 'Questa partita IVA c’è già:' : 'C’è già un cliente uguale o simile:' }}</p>
      <div v-for="s in simili" :key="s.id" class="riga-pdf"><b>{{ s.ragione_sociale }}</b> <span>{{ [s.piva, s.citta, s.provenienza].filter(Boolean).join(' · ') }}</span>
        <button type="button" class="piccolo" @click="emit('scelto', s.id)">Usa questo</button></div>
      <label v-if="!stessaPiva" class="spunta" style="flex-direction:row;margin:8px 0 0"><input v-model="altro" type="checkbox" style="width:auto" /> È un altro cliente: crealo lo stesso</label>
    </div>
    <p class="muto" style="grid-column:1/-1;margin:0">Quando questo cliente arriverà da Danea o dal gestionale Man Evotech verrà riconosciuto e completato, senza doppioni.</p>
    <div class="azioni" style="grid-column:1/-1"><button type="button" @click="emit('annulla')">Annulla</button>
      <button class="primario" :disabled="stessaPiva || (simili.length > 0 && !altro)">Crea il cliente</button></div>
  </form>
</template>
