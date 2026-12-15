<script setup>
// Pulsante "Esporta in Excel": fogli è una funzione che restituisce [{ nome, righe }] con i dati filtrati della pagina.
import { ref } from 'vue'
import { esportaExcel } from '../lib/esporta.js'
const props = defineProps({ nome: String, fogli: Function })
const stato = ref('')
async function esporta() {
  stato.value = '…'
  try {
    const f = await esportaExcel(props.nome, props.fogli())
    stato.value = f ? '✓' : ''
  } catch (e) {
    stato.value = ''
    alert('Esportazione non riuscita: ' + (e?.message || e))
  }
  setTimeout(() => { stato.value = '' }, 2500)
}
</script>
<template>
  <button type="button" title="Esporta in Excel i dati mostrati, con i filtri attivi" @click="esporta">Esporta in Excel {{ stato }}</button>
</template>
