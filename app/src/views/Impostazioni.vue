<script setup>
import { ref } from 'vue'
import QRCode from 'qrcode'
import { stato, esci, sincronizza, impostazione, salvaImpostazione, cambiaPasswordLocale, scollegaServer, blocca } from '../lib/dati.js'
import { token } from '../lib/api.js'
import CollegaServer from '../components/CollegaServer.vue'
import ClaudeDesktop from '../components/ClaudeDesktop.vue'
import { chiama, indirizzoServer } from '../lib/api.js'
import { desktop, leggiEasyfatt } from '../lib/piattaforma.js'
import { analizza, importa } from '../lib/importa.js'
import { analizzaMan, importaMan } from '../lib/importa-man.js'
import { analizzaEasyfatt, importaEasyfatt } from '../lib/importa-easyfatt.js'
import DubbiImport from '../components/DubbiImport.vue'
import { euro, dataIt } from '../lib/costanti.js'

// --- app Windows: password locale e server
const pl = ref({ attuale: '', nuova: '', ripeti: '' })
const msgPl = ref('')
async function cambiaPl() {
  msgPl.value = ''
  if (pl.value.nuova !== pl.value.ripeti) { msgPl.value = 'Le due password non coincidono.'; return }
  try {
    await cambiaPasswordLocale(pl.value.attuale, pl.value.nuova)
    pl.value = { attuale: '', nuova: '', ripeti: '' }
    msgPl.value = 'Password locale cambiata.'
  } catch (e) { msgPl.value = e.message }
}
async function scollega() {
  if (confirm('Scollegare il server? I dati restano su questo PC, ma le modifiche non verranno più sincronizzate.')) await scollegaServer()
}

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
  msgImport.value = a.piano
    ? `Piano commerciale: aggiornati ${a.piano.clienti} clienti, ${a.piano.nuove} proposte nuove, ${a.piano.aggiornate} aggiornate, ${a.piano.rimosse} generiche tolte. Invio al server…`
    : `Importati ${a.clienti.length} clienti, ${a.proposte.length} proposte, ${a.catalogo.length} servizi, ${a.trattative.length} trattative, ${a.scadenze.length} scadenze. Invio al server…`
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
const scelteMan = ref({})
const scelteEf = ref({})
async function sceltoMan(e) {
  msgMan.value = ''
  anteprimaMan.value = null
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  scelteMan.value = {}
  try { anteprimaMan.value = await analizzaMan(f) } catch (err) { msgMan.value = 'Errore: ' + err.message }
}
async function confermaMan() {
  let a = anteprimaMan.value
  anteprimaMan.value = null
  msgMan.value = 'Importazione in corso…'
  if (a.dubbi.length) a = await analizzaMan(a.file, scelteMan.value)
  await importaMan(a)
  msgMan.value = 'Importazione completata. Invio al server…'
  try { await sincronizza(); msgMan.value += ' fatto.' } catch (err) { msgMan.value += ' non riuscito (' + err.message + '): riproverò in automatico.' }
}

// --- importazione Easyfatt (Open Informatica)
const anteprimaEf = ref(null)
const msgEf = ref('')
const occupatoEf = ref(false)
async function scegliEasyfatt() {
  msgEf.value = ''
  anteprimaEf.value = null
  occupatoEf.value = true
  try {
    const letto = await leggiEasyfatt()
    if (letto) {
      msgEf.value = 'Analisi dei dati…'
      scelteEf.value = {}
      anteprimaEf.value = await analizzaEasyfatt(letto.dati)
      msgEf.value = ''
    }
  } catch (err) {
    msgEf.value = 'Errore: ' + (err?.message || err)
  } finally {
    occupatoEf.value = false
  }
}
async function confermaEasyfatt() {
  let a = anteprimaEf.value
  anteprimaEf.value = null
  msgEf.value = 'Importazione in corso…'
  if (a.dubbi.length) a = await analizzaEasyfatt(a.dati, scelteEf.value)
  const canoni = await importaEasyfatt(a)
  msgEf.value = `Importazione completata. Canoni Open Informatica attivi rilevati dalle fatture: ${canoni}.`
  if (!token()) return
  msgEf.value += ' Invio al server…'
  try { await sincronizza(); msgEf.value += ' fatto.' } catch (err) { msgEf.value += ' non riuscito (' + err.message + '): riproverò in automatico.' }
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
    pw.value = { attuale: '', nuova: '', ripeti: '' }
    msgPw.value = 'Password cambiata. Le altre sessioni sono state chiuse.'
  } catch (e) { msgPw.value = e.message }
}
</script>

<template>
  <h1>Impostazioni</h1>
  <div class="griglia" style="grid-template-columns:repeat(auto-fill,minmax(min(380px,100%),1fr));align-items:start">
    <div v-if="!desktop" class="riquadro">
      <h2>Account</h2>
      <p>{{ stato.utente.nome }} · {{ stato.utente.email }}</p>
      <p class="muto">Versione web · revisione dati {{ stato.rev }} · modifiche da inviare: {{ stato.inUscita.size }}</p>
      <button @click="esci">Esci</button>
    </div>

    <template v-else>
      <div class="riquadro">
        <h2>Questo PC</h2>
        <p>{{ stato.utente.nome }} · dati cifrati sul disco</p>
        <form class="modulo" @submit.prevent="cambiaPl">
          <label class="largo">Password locale attuale <input v-model="pl.attuale" type="password" autocomplete="current-password" required /></label>
          <label>Nuova password <input v-model="pl.nuova" type="password" minlength="8" autocomplete="new-password" required /></label>
          <label>Ripeti <input v-model="pl.ripeti" type="password" autocomplete="new-password" required /></label>
          <div class="azioni" style="grid-column:1/-1"><button class="primario">Cambia password locale</button></div>
        </form>
        <p v-if="msgPl">{{ msgPl }}</p>
        <div class="azioni"><button @click="blocca">Blocca ora</button><button class="pericolo" @click="esci">Cancella i dati da questo PC</button></div>
      </div>
      <div class="riquadro">
        <h2>Server (facoltativo)</h2>
        <template v-if="stato.account">
          <p>Collegato a <strong>{{ indirizzoServer() }}</strong> come {{ stato.account.email }}.</p>
          <p class="muto">Revisione dati {{ stato.rev }} · modifiche da inviare: {{ stato.inUscita.size }}</p>
          <p v-if="stato.erroreSync" class="errore">{{ stato.erroreSync }}</p>
          <button @click="scollega">Scollega</button>
        </template>
        <template v-else>
          <p class="muto">Stai lavorando solo su questo PC. Collegando il server OVH, i dati vengono inviati e da lì si sincronizzano con la versione web e gli altri PC.</p>
          <CollegaServer />
        </template>
      </div>
    </template>

    <div v-if="desktop" class="riquadro">
      <h2>Backup</h2>
      <p class="muto">Backup completo, programmazione e ripristino sono nella pagina <router-link to="/backup">Backup</router-link> del menu.</p>
    </div>

    <ClaudeDesktop v-if="desktop" />

    <div class="riquadro">
      <h2>Collegamento al gestionale Man Evotech</h2>
      <p class="muto">Indirizzo della pagina di accesso: comparirà nel menu per aprirlo al volo.</p>
      <div class="filtri"><input v-model="linkMan" placeholder="https://…" style="flex:1" /><button class="primario" @click="salvaLink">Salva</button></div>
      <p v-if="msgLink">{{ msgLink }}</p>
    </div>

    <div class="riquadro">
      <h2>Importa dal gestionale Excel</h2>
      <p class="muto">Carica Gestionale_Open_Informatica.xlsx. I clienti già presenti (stesso codice, partita IVA o nome, ad esempio arrivati da Easyfatt) non vengono duplicati: si aggiungono solo settore, priorità, proposte e gli altri campi ancora vuoti. Puoi ripetere l'importazione senza creare doppioni.
        Qui si carica anche un piano commerciale (file con il foglio "Piano commerciale", ad esempio il piano dei clienti dormienti): aggiorna priorità, prossima azione, considerazioni e proposte dei clienti già presenti.</p>
      <input type="file" accept=".xlsx,.xls" @change="sceltoFile" />
      <div v-if="anteprima && anteprima.piano" style="margin-top:12px">
        <p>Piano commerciale: <strong>{{ anteprima.piano.clienti }}</strong> clienti da aggiornare (priorità, postazioni, prossima azione e considerazioni nelle note; lo stato non cambia).
          Proposte: {{ anteprima.piano.nuove }} nuove, {{ anteprima.piano.aggiornate }} già presenti a cui si aggiunge il motivo, {{ anteprima.piano.rimosse }} proposte generiche automatiche tolte.</p>
        <p v-if="anteprima.piano.nonTrovati.length" class="muto">Non trovati nel gestionale (saltati): {{ anteprima.piano.nonTrovati.join(', ') }}</p>
        <button class="primario" @click="confermaImport">Importa</button>
        <button @click="anteprima = null">Annulla</button>
      </div>
      <div v-else-if="anteprima" style="margin-top:12px">
        <p>Clienti nuovi: <strong>{{ anteprima.clienti.length - anteprima.completati }}</strong>; già presenti: {{ anteprima.saltati }} (di questi {{ anteprima.completati }} vengono completati nei campi vuoti, senza toccare il resto), {{ anteprima.proposte.length }} proposte,
          {{ anteprima.catalogo.length }} servizi del catalogo, {{ anteprima.trattative.length }} trattative, {{ anteprima.scadenze.length }} scadenze, {{ anteprima.fatturato.length }} righe di fatturato.</p>
        <button class="primario" @click="confermaImport">Importa</button>
        <button @click="anteprima = null">Annulla</button>
      </div>
      <p v-if="msgImport">{{ msgImport }}</p>
    </div>

    <div class="riquadro">
      <h2>Importa dati IT dal gestionale Man Evotech</h2>
      <p class="muto">Importa prima il gestionale Excel, poi l'export IT (commesse, preventivi, fatture). Si può ripetere per aggiornare i dati: importo annuo, rinnovo e note scritti qui non vengono toccati.</p>
      <input type="file" accept=".xlsx" @change="sceltoMan" />
      <div v-if="anteprimaMan" style="margin-top:12px">
        <p>{{ anteprimaMan.commesse.length }} commesse ({{ anteprimaMan.canoni }} canoni), {{ anteprimaMan.preventivi.length }} preventivi con {{ anteprimaMan.lineePrev.length }} righe,
          {{ anteprimaMan.fatture.length }} fatture con {{ anteprimaMan.lineeFatt.length }} righe, bilancio di {{ anteprimaMan.bilancio.length }} anni, {{ anteprimaMan.acquisti.length }} righe di acquisti.
          Clienti nuovi: {{ anteprimaMan.nuoviClienti.length }}<span v-if="anteprimaMan.senzaCliente">, righe senza cliente: {{ anteprimaMan.senzaCliente }}</span>.</p>
        <p v-if="anteprimaMan.preventiviCollegati">{{ anteprimaMan.preventiviCollegati }} preventivi preparati qui sono stati riconosciuti: si aggiorna lo stato, il contenuto non cambia.</p>
        <DubbiImport :dubbi="anteprimaMan.dubbi" :scelte="scelteMan" />
        <button class="primario" :disabled="anteprimaMan.dubbi.some((x) => !scelteMan[x.chiave])" @click="confermaMan">Importa</button> <button @click="anteprimaMan = null">Annulla</button>
      </div>
      <p v-if="msgMan">{{ msgMan }}</p>
    </div>

    <div class="riquadro">
      <h2>Importa da Danea Easyfatt (Open Informatica)</h2>
      <template v-if="desktop">
        <p class="muto">Scegli il backup di Easyfatt (.bef) o l'archivio (.eft): il file viene letto in sola lettura su una copia, Easyfatt non viene toccato.
          Clienti, fatture, note di credito, preventivi, ordini e acquisti da fornitori entrano come <strong>Open Informatica</strong>.
          Puoi ripetere l'importazione quando vuoi: i documenti già importati vengono aggiornati, senza doppioni.</p>
        <button :disabled="occupatoEf" @click="scegliEasyfatt">{{ occupatoEf ? 'Lettura in corso…' : 'Scegli il backup Easyfatt…' }}</button>
        <div v-if="anteprimaEf" style="margin-top:12px">
          <p>{{ anteprimaEf.fatture.length }} fatture e note di credito dal {{ dataIt(anteprimaEf.dal) }} al {{ dataIt(anteprimaEf.al) }} ({{ euro(anteprimaEf.ricavi) }} imponibile)
            con {{ anteprimaEf.lineeFatt.length }} righe, {{ anteprimaEf.preventivi.length }} preventivi e ordini, bilancio di {{ anteprimaEf.bilancio.length }} anni,
            acquisti da {{ anteprimaEf.fornitori }} fornitori.
            Clienti nuovi: {{ anteprimaEf.nuoviClienti.length }}, clienti già presenti completati: {{ anteprimaEf.clientiAggiornati.length }}<span v-if="anteprimaEf.senzaCliente">, documenti senza cliente: {{ anteprimaEf.senzaCliente }}</span>.</p>
          <DubbiImport :dubbi="anteprimaEf.dubbi" :scelte="scelteEf" />
          <button class="primario" :disabled="anteprimaEf.dubbi.some((x) => !scelteEf[x.chiave])" @click="confermaEasyfatt">Importa</button> <button @click="anteprimaEf = null">Annulla</button>
        </div>
      </template>
      <p v-else class="muto">L'importazione da Easyfatt si fa dall'app Windows, sul PC dove c'è il backup. Se l'app è collegata a questo server, i dati arrivano qui con la sincronizzazione.</p>
      <p v-if="msgEf">{{ msgEf }}</p>
    </div>

    <div v-if="token()" class="riquadro">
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

    <div v-if="token()" class="riquadro">
      <h2>{{ desktop ? 'Cambia password del server' : 'Cambia password' }}</h2>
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
