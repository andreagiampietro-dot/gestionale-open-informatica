<script setup>
import { ref } from 'vue'
import { creaProfiloLocale } from '../lib/dati.js'
import RipristinoBackup from '../components/RipristinoBackup.vue'
const daBackup = ref(false)

const nome = ref('')
const pw = ref('')
const pw2 = ref('')
const errore = ref('')
const attesa = ref(false)
async function crea() {
  errore.value = ''
  if (pw.value !== pw2.value) { errore.value = 'Le due password non coincidono.'; return }
  attesa.value = true
  try {
    await creaProfiloLocale(nome.value.trim(), pw.value)
  } catch (e) {
    errore.value = e.message
  } finally {
    attesa.value = false
  }
}
</script>
<template>
  <div class="accesso">
    <div v-if="daBackup" class="riquadro" style="width:min(560px,94vw)">
      <h1 style="margin-top:0">Ripristina da un backup</h1>
      <p class="muto">Scegli il file .oibak creato sull'altro PC (Impostazioni → Backup completo). Vengono ripristinati dati, impostazioni, cassaforte e documenti.</p>
      <RipristinoBackup />
      <p><a href="#" @click.prevent="daBackup = false">← Inizia invece con un gestionale vuoto</a></p>
    </div>
    <form v-else @submit.prevent="crea">
      <h1 style="margin:0">Benvenuto nel gestionale</h1>
      <p class="muto" style="margin:0">Scegli la password per aprire il gestionale su questo PC. Serve anche a cifrare i dati salvati sul disco: se la dimentichi non si possono recuperare.</p>
      <label>Il tuo nome <input v-model="nome" required autofocus /></label>
      <label>Password locale (almeno 8 caratteri) <input v-model="pw" type="password" minlength="8" autocomplete="new-password" required /></label>
      <label>Ripeti la password <input v-model="pw2" type="password" autocomplete="new-password" required /></label>
      <p v-if="errore" class="errore">{{ errore }}</p>
      <button class="primario" :disabled="attesa">{{ attesa ? 'Preparazione…' : 'Inizia' }}</button>
      <p class="muto" style="margin:0">Il collegamento al server è facoltativo: puoi farlo in seguito da Impostazioni.</p>
      <p style="margin:0"><a href="#" @click.prevent="daBackup = true">Hai già il gestionale su un altro PC? Ripristina da un backup</a></p>
    </form>
  </div>
</template>
