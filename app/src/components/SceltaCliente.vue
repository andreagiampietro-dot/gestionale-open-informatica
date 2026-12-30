<script setup>
// Campo per scegliere un cliente scrivendo parte del nome
import { ref, computed, watch } from 'vue'
import { clientiVisibili, cliente, righe } from '../lib/dati.js'

const props = defineProps({ modelValue: String, obbligatorio: { type: Boolean, default: true }, tutti: Boolean })
const emit = defineEmits(['update:modelValue'])
const testo = ref(cliente(props.modelValue)?.ragione_sociale || '')
const elenco = computed(() => (props.tutti ? righe('clienti') : clientiVisibili.value.slice()).sort((a, b) => a.ragione_sociale.localeCompare(b.ragione_sociale)))
watch(testo, (t) => {
  const c = elenco.value.find((x) => x.ragione_sociale === t)
  emit('update:modelValue', c ? c.id : null)
})
const id = 'clienti-' + Math.random().toString(36).slice(2)
</script>
<template>
  <input v-model="testo" :list="id" placeholder="Scrivi il nome del cliente" :required="obbligatorio" />
  <datalist :id="id"><option v-for="c in elenco" :key="c.id" :value="c.ragione_sociale" /></datalist>
</template>
