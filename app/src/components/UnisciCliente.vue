<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { cliente } from '../lib/dati.js'
import { unisciClienti } from '../lib/preventivi/archivio.js'
import Finestra from './Finestra.vue'
import SceltaCliente from './SceltaCliente.vue'
const props = defineProps({ cliente: Object })
const emit = defineEmits(['chiudi'])
const router = useRouter()
const id = ref(null)
const altro = computed(() => cliente(id.value))
const errore = ref('')
async function conferma() {
  if (!confirm(`Unire "${props.cliente.ragione_sociale}" dentro "${altro.value.ragione_sociale}"? L’operazione non si può annullare: se non sei sicuro fai prima un backup.`)) return
  try { await unisciClienti(altro.value.id, props.cliente.id); emit('chiudi'); router.push('/clienti/' + altro.value.id) } catch (e) { errore.value = e.message }
}
</script>
<template>
  <Finestra titolo="Unisci due schede dello stesso cliente" @chiudi="emit('chiudi')">
    <p>Tutto quello che c’è in <b>{{ cliente.ragione_sociale }}</b> (fatture, preventivi, canoni, diario, credenziali…) passa al cliente che scegli. Quel cliente resta com’è: si completano solo i campi vuoti.</p>
    <div class="modulo"><label class="largo">Cliente da tenere <SceltaCliente v-model="id" tutti /></label></div>
    <p v-if="altro && altro.id !== cliente.id" class="muto">{{ [altro.piva, altro.citta, altro.provenienza].filter(Boolean).join(' · ') }}</p>
    <p v-if="errore" class="errore">{{ errore }}</p>
    <div class="azioni"><button @click="emit('chiudi')">Annulla</button><button class="primario" :disabled="!altro || altro.id === cliente.id" @click="conferma">Unisci</button></div>
  </Finestra>
</template>
