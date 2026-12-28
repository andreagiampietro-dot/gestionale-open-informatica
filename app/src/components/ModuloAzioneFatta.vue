<script setup>
// "Fatto / Inviato": registra l'azione nel Diario del cliente, la toglie dalle prossime azioni
// e, se serve, fissa il prossimo richiamo.
import { ref, computed } from 'vue'
import { salva } from '../lib/dati.js'
import { TIPI_ATTIVITA, oggi, dataIt, euro } from '../lib/costanti.js'
import { aggiungiGiorni } from '../lib/ricorrenze.js'
import { controllaFatture } from '../lib/verifiche.js'
import Finestra from './Finestra.vue'

// azione: { tabella: 'clienti' | 'trattative', id, cliente_id, testo, data }
const props = defineProps({ azione: Object })
const emit = defineEmits(['chiudi'])
const fattura = computed(() => controllaFatture(props.azione.cliente_id, props.azione.testo, props.azione.data))
const giaFatturata = fattura.value?.esito === 'fatturata'
const esito = ref(giaFatturata ? 'Fatturato' : 'Inviato')
const tipo = ref(giaFatturata ? 'Nota' : 'Email')
const nota = ref(giaFatturata
  ? `Fatturato con fattura ${fattura.value.fattura.numero || ''} del ${dataIt(fattura.value.fattura.data)} (${euro(fattura.value.fattura.imponibile)})` : '')
// se risulta già fatturata di solito non serve richiamare
const richiamo = ref(giaFatturata ? 'no' : '7')
const dataRichiamo = ref(aggiungiGiorni(oggi(), 7))
const testoRichiamo = ref('Richiamare: ' + props.azione.testo)
const errore = ref('')

function cambiaRichiamo() {
  if (richiamo.value !== 'data' && richiamo.value !== 'no') dataRichiamo.value = aggiungiGiorni(oggi(), Number(richiamo.value))
}
async function conferma() {
  try {
    const testo = `${esito.value}: ${props.azione.testo}` + (nota.value.trim() ? `\n${nota.value.trim()}` : '')
    await salva('attivita', { cliente_id: props.azione.cliente_id, data: oggi(), tipo: tipo.value, testo })
    const prossima = richiamo.value === 'no' ? { prossima_azione: null, data_prossima_azione: null }
      : { prossima_azione: testoRichiamo.value.trim() || 'Richiamare', data_prossima_azione: dataRichiamo.value }
    await salva(props.azione.tabella, { id: props.azione.id, ...prossima })
    emit('chiudi')
  } catch (e) {
    errore.value = e.message
  }
}
</script>
<template>
  <Finestra titolo="Fatto / Inviato" @chiudi="emit('chiudi')">
    <form class="modulo" @submit.prevent="conferma">
      <p class="largo" style="margin:0"><strong>{{ azione.testo }}</strong><br /><span class="muto">prevista per il {{ dataIt(azione.data) }}</span></p>
      <p v-if="fattura" class="largo" style="margin:0">
        <span class="badge" :class="fattura.esito === 'fatturata' ? 'verde' : 'arancio'">
          {{ fattura.esito === 'fatturata' ? 'Risulta già fatturata' : 'C\'è una fattura recente, verifica se riguarda questa voce' }}</span>
        <span class="muto"> fattura {{ fattura.fattura.numero }} del {{ dataIt(fattura.fattura.data) }}, {{ euro(fattura.fattura.imponibile) }}<template v-if="fattura.voce"> · {{ fattura.voce }}</template></span>
      </p>
      <label>Esito <select v-model="esito"><option>Inviato</option><option>Fatto</option><option>Fatturato</option><option>Non serve più</option></select></label>
      <label>Tipo nel diario <select v-model="tipo"><option v-for="t in TIPI_ATTIVITA" :key="t">{{ t }}</option></select></label>
      <label class="largo">Nota per il diario (facoltativa) <textarea v-model="nota" placeholder="Es. offerta inviata via email a Mario, 10 licenze Bitdefender"></textarea></label>
      <label>Prossimo richiamo <select v-model="richiamo" @change="cambiaRichiamo">
        <option value="no">Nessuno</option><option value="3">Tra 3 giorni</option><option value="7">Tra 7 giorni</option>
        <option value="14">Tra 14 giorni</option><option value="30">Tra 30 giorni</option><option value="data">Scelgo la data</option></select></label>
      <label v-if="richiamo !== 'no'">Data richiamo <input v-model="dataRichiamo" type="date" required @input="richiamo = 'data'" /></label>
      <label v-if="richiamo !== 'no'" class="largo">Cosa fare al richiamo <input v-model="testoRichiamo" /></label>
      <p v-if="errore" class="errore largo">{{ errore }}</p>
      <div class="azioni" style="grid-column:1/-1">
        <button type="button" @click="emit('chiudi')">Annulla</button><button class="primario">Registra</button>
      </div>
    </form>
  </Finestra>
</template>
