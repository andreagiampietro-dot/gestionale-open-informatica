<script setup>
import { ETICHETTA_PROVENIENZA } from '../lib/costanti.js'
defineProps({ valore: String })
const classe = { 'Open Informatica': 'open', 'Man Evotech': 'man', Entrambi: 'entrambi' }
</script>
<template>
  <span class="etichetta-prov" :class="classe[valore]">{{ ETICHETTA_PROVENIENZA[valore] || valore }}</span>
</template>
