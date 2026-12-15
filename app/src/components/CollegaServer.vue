<script setup>
// App Windows: collegamento facoltativo al server per sincronizzare i dati
import { ref } from 'vue'
import { chiama, indirizzoServer, impostaServer } from '../lib/api.js'
import { collegaServer } from '../lib/dati.js'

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
    if (!/^https:\/\/.+/.test(server.value)) throw new Error('L\'indirizzo deve iniziare con https://')
    impostaServer(server.value)
    const r = await chiama('login', { corpo: { email: email.value, password: password.value, codice: codice.value, dispositivo: 'App Windows' } })
    if (r.serve_codice) { serveCodice.value = true; return }
    await collegaServer(r.utente, r.token)
    password.value = codice.value = ''
  } catch (e) {
    errore.value = e.message
  } finally {
    attesa.value = false
  }
}
</script>
<template>
  <form class="modulo" @submit.prevent="invia">
    <label class="largo">Indirizzo del server <input v-model="server" placeholder="https://gestionale.openinformatica.eu" required /></label>
    <label>Email <input v-model="email" type="email" autocomplete="username" required /></label>
    <label>Password del server <input v-model="password" type="password" autocomplete="current-password" required /></label>
    <label v-if="serveCodice">Codice dell'app di autenticazione <input v-model="codice" inputmode="numeric" maxlength="6" required /></label>
    <p v-if="errore" class="errore largo">{{ errore }}</p>
    <div class="azioni" style="grid-column:1/-1"><button class="primario" :disabled="attesa">{{ attesa ? 'Collegamento…' : 'Collega e sincronizza' }}</button></div>
  </form>
</template>
