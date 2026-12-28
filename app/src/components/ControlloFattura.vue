<script setup>
// Etichetta che dice se la cosa in scadenza risulta già fatturata (dalle fatture importate).
import { computed } from 'vue'
import { controllaFatture } from '../lib/verifiche.js'
import { dataIt, euro } from '../lib/costanti.js'
const props = defineProps({ clienteId: String, testo: String, data: String })
const esito = computed(() => controllaFatture(props.clienteId, props.testo, props.data))
const titolo = computed(() => {
  const e = esito.value
  if (!e) return ''
  const f = `fattura ${e.fattura.numero || ''} del ${dataIt(e.fattura.data)} (${euro(e.fattura.imponibile)})`
  return e.esito === 'fatturata' ? `Risulta già fatturata: ${f}${e.voce ? ' · ' + e.voce : ''}`
    : `C'è una ${f}${e.voce ? ' · ' + e.voce : ''}, ma non sembra riguardare questa voce: verifica`
})
</script>
<template>
  <span v-if="esito" class="badge" :class="esito.esito === 'fatturata' ? 'verde' : 'arancio'" :title="titolo" style="cursor:help">
    {{ esito.esito === 'fatturata' ? 'Già fatturata ' + dataIt(esito.fattura.data) : 'Fattura del ' + dataIt(esito.fattura.data) + ': verifica' }}
  </span>
</template>
