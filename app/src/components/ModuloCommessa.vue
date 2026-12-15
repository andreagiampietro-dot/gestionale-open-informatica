<script setup>
import { ref } from 'vue'
import { salva, elimina } from '../lib/dati.js'
import { TIPI_COMMESSA, STATI_COMMESSA, FONTI, oggi } from '../lib/costanti.js'
import Finestra from './Finestra.vue'
import SceltaCliente from './SceltaCliente.vue'

const props = defineProps({ riga: Object, clienteFisso: Boolean })
const emit = defineEmits(['chiudi'])
const r = ref({ tipo: 'Canone', stato: 'Attiva', fonte: 'Open Informatica', data: oggi(), ...props.riga })
const errore = ref('')
async function conferma() {
  if (!r.value.cliente_id) { errore.value = 'Scegli un cliente dall\'elenco.'; return }
  await salva('commesse', r.value)
  emit('chiudi')
}
async function cancella() {
  if (confirm('Eliminare questa commessa?')) { await elimina('commesse', r.value.id); emit('chiudi') }
}
</script>
<template>
  <Finestra :titolo="r.id ? 'Commessa ' + (r.numero || '') : 'Nuova commessa'" @chiudi="emit('chiudi')">
    <form class="modulo" @submit.prevent="conferma">
      <label v-if="!clienteFisso" class="largo">Cliente <SceltaCliente v-model="r.cliente_id" /></label>
      <label class="largo">Titolo <input v-model="r.titolo" required /></label>
      <label>Tipo <select v-model="r.tipo"><option v-for="t in TIPI_COMMESSA" :key="t">{{ t }}</option></select></label>
      <label>Stato <select v-model="r.stato"><option v-for="s in STATI_COMMESSA" :key="s">{{ s }}</option></select></label>
      <label>Fonte <select v-model="r.fonte"><option v-for="f in FONTI" :key="f">{{ f }}</option></select></label>
      <label>Numero <input v-model="r.numero" /></label>
      <label>Data <input v-model="r.data" type="date" /></label>
      <label v-if="r.tipo === 'Canone'">Importo annuo (€) <input v-model="r.importo_annuo" type="number" step="0.01" min="0" /></label>
      <label v-if="r.tipo === 'Canone'">Prossimo rinnovo / aggiornamento <input v-model="r.data_rinnovo" type="date" /></label>
      <label v-else>Data consegna <input v-model="r.data_consegna" type="date" /></label>
      <label>Data chiusura <input v-model="r.data_chiusura" type="date" /></label>
      <label>Ultima fattura <input v-model="r.ultima_fattura" type="date" /></label>
      <label class="largo">Descrizione <textarea v-model="r.descrizione"></textarea></label>
      <label class="largo">Note <textarea v-model="r.note"></textarea></label>
      <p v-if="errore" class="errore largo">{{ errore }}</p>
      <div class="azioni" style="grid-column:1/-1">
        <button v-if="r.id" type="button" class="pericolo" style="margin-right:auto" @click="cancella">Elimina</button>
        <button type="button" @click="emit('chiudi')">Annulla</button><button class="primario">Salva</button>
      </div>
    </form>
  </Finestra>
</template>
