<script setup>
import { conn } from '../lib/connettore.js'
</script>

<template>
  <div v-if="conn.conferma" class="velo" style="z-index:50">
    <div class="finestra conferma-claude" role="dialog" aria-modal="true">
      <h2 style="margin-top:0">🤖 {{ conn.conferma.titolo }}</h2>
      <p class="muto">Richiesta arrivata da Claude Desktop. Non succede niente finché non premi Consenti.</p>
      <div class="elenco-conferma"><div v-for="(r, i) in conn.conferma.righe" :key="i">{{ r || '\u00a0' }}</div></div>
      <p v-if="conn.conferma.nota" class="banner arancio">{{ conn.conferma.nota }}</p>
      <div class="azioni">
        <button @click="conn.conferma.rispondi(false)">Rifiuta</button>
        <button class="primario" @click="conn.conferma.rispondi(true)">Consenti</button>
      </div>
    </div>
  </div>
</template>
