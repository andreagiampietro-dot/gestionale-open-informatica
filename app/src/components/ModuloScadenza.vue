<script setup>
import { ref } from 'vue'
import { salva, elimina } from '../lib/dati.js'
import { TIPI_SCADENZA, STATI_SCADENZA } from '../lib/costanti.js'
import Finestra from './Finestra.vue'
import SceltaCliente from './SceltaCliente.vue'

const props = defineProps({ riga: Object, clienteFisso: Boolean })
const emit = defineEmits(['chiudi'])
const r = ref({ stato: 'Da gestire', tipo: 'Licenza', ...props.riga })
const errore = ref('')

async function conferma() {
  if (!r.value.cliente_id) { errore.value = 'Scegli un cliente dall\'elenco.'; return }
  await salva('scadenze', r.value)
  emit('chiudi')
}
async function cancella() {
  if (confirm('Eliminare questa scadenza?')) { await elimina('scadenze', r.value.id); emit('chiudi') }
}
</script>
<template>
  <Finestra :titolo="r.id ? 'Scadenza' : 'Nuova scadenza'" @chiudi="emit('chiudi')">
    <form class="modulo" @submit.prevent="conferma">
      <label v-if="!clienteFisso" class="largo">Cliente <SceltaCliente v-model="r.cliente_id" /></label>
      <label>Tipo <select v-model="r.tipo"><option v-for="t in TIPI_SCADENZA" :key="t">{{ t }}</option></select></label>
      <label>Data scadenza <input v-model="r.data_scadenza" type="date" required /></label>
      <label class="largo">Descrizione <input v-model="r.descrizione" placeholder="Es. Windows Server 2016, dominio cliente.it, licenze antivirus 10 PC" /></label>
      <label>Stato <select v-model="r.stato"><option v-for="s in STATI_SCADENZA" :key="s">{{ s }}</option></select></label>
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
