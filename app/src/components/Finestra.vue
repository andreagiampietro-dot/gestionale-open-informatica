<script setup>
defineProps({ titolo: String })
const emit = defineEmits(['chiudi'])
</script>
<template>
  <div class="velo" @mousedown.self="emit('chiudi')" @keydown.esc="emit('chiudi')">
    <div class="finestra" role="dialog" :aria-label="titolo">
      <h2>{{ titolo }}</h2>
      <slot />
    </div>
  </div>
</template>
