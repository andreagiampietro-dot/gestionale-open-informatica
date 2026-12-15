<script setup>
import { ref } from 'vue'
import { chiama, indirizzoServer, impostaServer } from '../lib/api.js'
import { accedi } from '../lib/dati.js'
import { desktop } from '../lib/piattaforma.js'

const server = ref(indirizzoServer() || 'https://')
const email = ref('')
const password = ref('')
const codice = ref('')
const serveCodice = ref(false)
const errore = ref('')
const attesa = ref(false)

async function invia() {
  errore.value = ''
  attesa.value = true
  try {
    if (desktop) {
      if (!/^https?:\/\/.+/.test(server.value)) throw new Error('Indirizzo del server non valido.')
      impostaServer(server.value)
    }
    const r = await chiama('login', {
      corpo: { email: email.value, password: password.value, codice: codice.value,
        dispositivo: desktop ? 'App Windows' : navigator.userAgent.slice(0, 150) },
    })
    if (r.serve_codice) {
      serveCodice.value = true
      return
    }
    await accedi(r.utente, r.token, password.value)
  } catch (e) {
    errore.value = e.message
  } finally {
    attesa.value = false
  }
}
</script>

<template>
  <div class="accesso">
    <form @submit.prevent="invia">
      <h1 style="margin:0">Gestionale Open Informatica</h1>
      <label v-if="desktop">Indirizzo del server
        <input v-model="server" placeholder="https://gestionale.openinformatica.eu" required />
      </label>
      <label>Email <input v-model="email" type="email" autocomplete="username" required /></label>
      <label>Password <input v-model="password" type="password" autocomplete="current-password" required /></label>
      <label v-if="serveCodice">Codice dell'app di autenticazione
        <input v-model="codice" inputmode="numeric" autocomplete="one-time-code" maxlength="6" required autofocus />
      </label>
      <p v-if="errore" class="errore">{{ errore }}</p>
      <button class="primario" :disabled="attesa">{{ attesa ? 'Accesso…' : 'Accedi' }}</button>
    </form>
  </div>
</template>
