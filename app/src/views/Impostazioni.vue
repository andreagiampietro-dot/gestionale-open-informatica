<script setup>
import { ref } from 'vue'
import QRCode from 'qrcode'
import { stato, esci, sincronizza, passwordCambiata, impostazione, salvaImpostazione } from '../lib/dati.js'
import { chiama, indirizzoServer } from '../lib/api.js'
import { desktop } from '../lib/piattaforma.js'
import { analizza, importa } from '../lib/importa.js'
import { analizzaMan, importaMan } from '../lib/importa-man.js'

// --- collegamento rapido
const linkMan = ref(impostazione('link_man') || '')
const msgLink = ref('')
async function salvaLink() {
  const v = linkMan.value.trim()
  if (v && !/^https?:\/\//i.test(v)) { msgLink.value = 'L\'indirizzo deve iniziare con https://'; return }
  await salvaImpostazione('link_man', v || null)
  msgLink.value = v ? 'Collegamento salvato: lo trovi nel menu a sinistra.' : 'Collegamento rimosso.'
}

// --- importazione
const anteprima = ref(null)
const msgImport = ref('')
async function sceltoFile(e) {
  msgImport.value = ''
  anteprima.value = null
  const f = e.target.files[0]
  if (!f) return
  try {
    anteprima.value = await analizza(f)
  } catch (err) {
    msgImport.value = 'Errore: ' + err.message
  }
  e.target.value = ''
}
async function confermaImport() {
  const a = anteprima.value
  anteprima.value = null
  msgImport.value = 'Importazione in corso…'
  await importa(a)
  msgImport.value = `Importati ${a.clienti.length} clienti, ${a.proposte.length} proposte, ${a.catalogo.length} servizi, ${a.trattative.length} trattative, ${a.scadenze.length} scadenze. Invio al server…`
  try {
    await sincronizza()
    msgImport.value += ' fatto.'
  } catch (err) {
    msgImport.value += ' non riuscito (' + err.message + '): riproverò in automatico.'
  }
}

// --- importazione Man Evotech
const anteprimaMan = ref(null)
const msgMan = ref('')
async function sceltoMan(e) {
  msgMan.value = ''
  anteprimaMan.value = null
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  try { anteprimaMan.value = await analizzaMan(f) } catch (err) { msgMan.value = 'Errore: ' + err.message }
}
async function confermaMan() {
  const a = anteprimaMan.value
  anteprimaMan.value = null
  msgMan.value = 'Importazione in corso…'
  await importaMan(a)
  msgMan.value = 'Importazione completata. Invio al server…'
  try { await sincronizza(); msgMan.value += ' fatto.' } catch (err) { msgMan.value += ' non riuscito (' + err.message + '): riproverò in automatico.' }
}

// --- verifica in due passaggi
const totp = ref(null)
const qr = ref('')
const codice = ref('')
const msgTotp = ref('')
async function preparaTotp() {
  msgTotp.value = ''
  totp.value = await chiama('totp-prepara', { corpo: {} })
  qr.value = await QRCode.toDataURL(totp.value.uri, { margin: 1, width: 200 })
}
async function attivaTotp() {
  try {
    await chiama('totp-attiva', { corpo: { segreto: totp.value.segreto, codice: codice.value } })
    stato.utente = { ...stato.utente, totp: true }
    totp.value = null
    codice.value = ''
    msgTotp.value = 'Verifica in due passaggi attivata.'
  } catch (e) { msgTotp.value = e.message }
}
async function disattivaTotp() {
  try {
    await chiama('totp-disattiva', { corpo: { codice: codice.value } })
    stato.utente = { ...stato.utente, totp: false }
    codice.value = ''
    msgTotp.value = 'Verifica in due passaggi disattivata.'
  } catch (e) { msgTotp.value = e.message }
}

// --- password
const pw = ref({ attuale: '', nuova: '', ripeti: '' })
const msgPw = ref('')
async function cambiaPw() {
  if (pw.value.nuova !== pw.value.ripeti) { msgPw.value = 'Le due password non coincidono.'; return }
  try {
    await chiama('password', { corpo: { attuale: pw.value.attuale, nuova: pw.value.nuova } })
    await passwordCambiata(pw.value.nuova)
    pw.value = { attuale: '', nuova: '', ripeti: '' }
    msgPw.value = 'Password cambiata. Le altre sessioni sono state chiuse.'
  } catch (e) { msgPw.value = e.message }
}
</script>

<template>
  <h1>Impostazioni</h1>
  <div class="griglia">
    <div class="riquadro">
      <h2>Account</h2>
      <p>{{ stato.utente.nome }} · {{ stato.utente.email }}</p>
      <p class="muto">{{ desktop ? 'App Windows collegata a ' + indirizzoServer() : 'Versione web' }}<br />
        Revisione dati: {{ stato.rev }} · modifiche da inviare: {{ stato.inUscita.size }}</p>
      <button @click="esci">Esci</button>
    </div>

    <div class="riquadro">
      <h2>Collegamento al gestionale Man Evotech</h2>
      <p class="muto">Indirizzo della pagina di accesso: comparirà nel menu per aprirlo al volo.</p>
      <div class="filtri"><input v-model="linkMan" placeholder="https://…" style="flex:1" /><button class="primario" @click="salvaLink">Salva</button></div>
      <p v-if="msgLink">{{ msgLink }}</p>
    </div>

    <div class="riquadro">
      <h2>Importa dal gestionale Excel</h2>
      <p class="muto">Carica Gestionale_Open_Informatica.xlsx. I clienti già presenti (stesso codice, partita IVA o nome) vengono saltati, quindi puoi ripetere l'importazione senza creare doppioni.</p>
      <input type="file" accept=".xlsx,.xls" @change="sceltoFile" />
      <div v-if="anteprima" style="margin-top:12px">
        <p>Da importare: <strong>{{ anteprima.clienti.length }}</strong> clienti ({{ anteprima.saltati }} già presenti), {{ anteprima.proposte.length }} proposte,
          {{ anteprima.catalogo.length }} servizi del catalogo, {{ anteprima.trattative.length }} trattative, {{ anteprima.scadenze.length }} scadenze, {{ anteprima.fatturato.length }} righe di fatturato.</p>
        <button class="primario" @click="confermaImport">Importa</button>
        <button @click="anteprima = null">Annulla</button>
      </div>
      <p v-if="msgImport">{{ msgImport }}</p>
    </div>

    <div class="riquadro">
      <h2>Importa dati IT dal gestionale Man Evotech</h2>
      <p class="muto">Carica l'export IT (commesse, preventivi, fatture). Si può ripetere per aggiornare i dati: importo annuo, rinnovo e note scritti qui non vengono toccati.</p>
      <input type="file" accept=".xlsx" @change="sceltoMan" />
      <div v-if="anteprimaMan" style="margin-top:12px">
        <p>{{ anteprimaMan.commesse.length }} commesse ({{ anteprimaMan.canoni }} canoni), {{ anteprimaMan.preventivi.length }} preventivi con {{ anteprimaMan.lineePrev.length }} righe,
          {{ anteprimaMan.fatture.length }} fatture con {{ anteprimaMan.lineeFatt.length }} righe, bilancio di {{ anteprimaMan.bilancio.length }} anni, {{ anteprimaMan.acquisti.length }} righe di acquisti.
          Clienti nuovi: {{ anteprimaMan.nuoviClienti.length }}<span v-if="anteprimaMan.senzaCliente">, righe senza cliente: {{ anteprimaMan.senzaCliente }}</span>.</p>
        <button class="primario" @click="confermaMan">Importa</button> <button @click="anteprimaMan = null">Annulla</button>
      </div>
      <p v-if="msgMan">{{ msgMan }}</p>
    </div>

    <div class="riquadro">
      <h2>Verifica in due passaggi</h2>
      <template v-if="stato.utente.totp">
        <p>Attiva. Per disattivarla inserisci un codice dell'app.</p>
        <div class="filtri"><input v-model="codice" inputmode="numeric" maxlength="6" placeholder="123456" /><button class="pericolo" @click="disattivaTotp">Disattiva</button></div>
      </template>
      <template v-else-if="totp">
        <p>Inquadra il codice con Google Authenticator o Microsoft Authenticator, poi scrivi il codice a 6 cifre.</p>
        <img :src="qr" alt="Codice QR" width="200" height="200" />
        <p class="muto">Codice manuale: {{ totp.segreto }}</p>
        <div class="filtri"><input v-model="codice" inputmode="numeric" maxlength="6" placeholder="123456" /><button class="primario" @click="attivaTotp">Attiva</button></div>
      </template>
      <template v-else>
        <p class="muto">Consigliata: oltre alla password serve un codice dal telefono.</p>
        <button class="primario" @click="preparaTotp">Configura</button>
      </template>
      <p v-if="msgTotp">{{ msgTotp }}</p>
    </div>

    <div class="riquadro">
      <h2>Cambia password</h2>
      <form class="modulo" @submit.prevent="cambiaPw">
        <label class="largo">Password attuale <input v-model="pw.attuale" type="password" autocomplete="current-password" required /></label>
        <label>Nuova (min. 12 caratteri) <input v-model="pw.nuova" type="password" minlength="12" autocomplete="new-password" required /></label>
        <label>Ripeti <input v-model="pw.ripeti" type="password" autocomplete="new-password" required /></label>
        <div class="azioni" style="grid-column:1/-1"><button class="primario">Cambia password</button></div>
      </form>
      <p v-if="msgPw">{{ msgPw }}</p>
    </div>
  </div>
</template>
