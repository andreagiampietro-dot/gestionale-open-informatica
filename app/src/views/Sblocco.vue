<script setup>
import { ref } from 'vue'
import { stato, sblocca, esci } from '../lib/dati.js'

const password = ref('')
const errore = ref('')
const attesa = ref(false)
async function invia() {
  errore.value = ''
  attesa.value = true
  try {
    await sblocca(password.value)
  } catch (e) {
    errore.value = e.message
  } finally {
    attesa.value = false
    password.value = ''
  }
}
async function ricomincia() {
  await esci() // chiede conferma prima di cancellare
}
</script>
<template>
  <div class="accesso">
    <form @submit.prevent="invia">
      <h1 style="margin:0">Gestionale bloccato</h1>
      <p class="muto" style="margin:0">{{ stato.emailBloccata }}</p>
      <label>Password <input v-model="password" type="password" autocomplete="current-password" required autofocus /></label>
      <p v-if="errore" class="errore">{{ errore }}</p>
      <button class="primario" :disabled="attesa">{{ attesa ? 'Apertura…' : 'Sblocca' }}</button>
      <a href="#" class="muto" @click.prevent="ricomincia">Password dimenticata? Ricomincia da zero</a>
      <p class="muto" style="margin:0">Cancella i dati da questo PC. Se avevi collegato il server, li ritrovi ricollegandolo.</p>
    </form>
  </div>
</template>
