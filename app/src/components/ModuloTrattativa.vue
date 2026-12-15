<script setup>
import { ref } from 'vue'
import { salva, elimina, catalogoAttivo } from '../lib/dati.js'
import { FASI, oggi } from '../lib/costanti.js'
import Finestra from './Finestra.vue'
import SceltaCliente from './SceltaCliente.vue'

const props = defineProps({ riga: Object, clienteFisso: Boolean })
const emit = defineEmits(['chiudi'])
const r = ref({ fase: 'Da contattare', data_apertura: oggi(), ...props.riga })
const errore = ref('')

async function conferma() {
  if (!r.value.cliente_id) { errore.value = 'Scegli un cliente dall\'elenco.'; return }
  await salva('trattative', r.value)
  emit('chiudi')
}
async function cancella() {
  if (confirm('Eliminare questa trattativa?')) { await elimina('trattative', r.value.id); emit('chiudi') }
}
</script>
<template>
  <Finestra :titolo="r.id ? 'Trattativa' : 'Nuova trattativa'" @chiudi="emit('chiudi')">
    <form class="modulo" @submit.prevent="conferma">
      <label v-if="!clienteFisso" class="largo">Cliente <SceltaCliente v-model="r.cliente_id" /></label>
      <label class="largo">Servizio
        <input v-model="r.servizio" list="catalogo-servizi" />
        <datalist id="catalogo-servizi"><option v-for="s in catalogoAttivo()" :key="s.id" :value="s.servizio" /></datalist>
      </label>
      <label>Fase <select v-model="r.fase"><option v-for="f in FASI" :key="f">{{ f }}</option></select></label>
      <label>Data apertura <input v-model="r.data_apertura" type="date" /></label>
      <label>Valore una tantum (€) <input v-model="r.valore_una_tantum" type="number" step="0.01" min="0" /></label>
      <label>Canone mensile (€) <input v-model="r.canone_mensile" type="number" step="0.01" min="0" /></label>
      <label>Prossima azione <input v-model="r.prossima_azione" /></label>
      <label>Data prossima azione <input v-model="r.data_prossima_azione" type="date" /></label>
      <label class="largo">Note <textarea v-model="r.note"></textarea></label>
      <p v-if="errore" class="errore largo">{{ errore }}</p>
      <div class="azioni largo" style="grid-column:1/-1">
        <button v-if="r.id" type="button" class="pericolo" style="margin-right:auto" @click="cancella">Elimina</button>
        <button type="button" @click="emit('chiudi')">Annulla</button>
        <button class="primario">Salva</button>
      </div>
    </form>
  </Finestra>
</template>
