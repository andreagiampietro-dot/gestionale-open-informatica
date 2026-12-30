<script setup>
// Ripristino da un file di backup: al primo avvio su un PC nuovo oppure dalle Impostazioni (sostituisce i dati).
import { ref } from 'vue'
import { scegliBackup, leggiBackup, ripristina, scegliCartellaDocumenti, confRemoto, elencaRemoto, scaricaRemoto } from '../lib/backup.js'
import ServerBackup from './ServerBackup.vue'
import { dataIt } from '../lib/costanti.js'
const props = defineProps({ sostituisce: Boolean })
const emit = defineEmits(['fatto'])
const file = ref('')
const pw = ref('')
const letto = ref(null)
const cartella = ref('')
const msg = ref('')
const attesa = ref('')
// backup sul server FTP/SFTP
const remoto = ref(null)
const elencoRemoto = ref(null)
async function daServer() {
  msg.value = ''
  elencoRemoto.value = null
  let c = null
  try { c = await confRemoto() } catch { /* primo avvio: nessuna configurazione salvata */ }
  remoto.value = c || { protocollo: 'sftp', host: '', porta: null, utente: '', password: '', cartella: '', impronta: null }
}
async function cercaRemoto() {
  msg.value = ''
  attesa.value = 'Collegamento al server…'
  try { elencoRemoto.value = (await elencaRemoto(remoto.value)).file } catch (e) { msg.value = e?.message || String(e) }
  attesa.value = ''
}
async function prendi(nome) {
  msg.value = ''
  attesa.value = `Scarico ${nome}…`
  try {
    file.value = await scaricaRemoto(remoto.value, nome)
    letto.value = null
    remoto.value = null
  } catch (e) { msg.value = e?.message || String(e) }
  attesa.value = ''
}
const mb = (b) => Math.round(b / 1048576 * 10) / 10 + ' MB'
async function scegli() {
  const f = await scegliBackup()
  if (f) { file.value = f; letto.value = null; msg.value = '' }
}
async function apri() {
  msg.value = ''
  attesa.value = 'Apertura del backup…'
  try {
    letto.value = await leggiBackup(file.value, pw.value)
    cartella.value = letto.value.riepilogo.cartella
  } catch (e) { msg.value = e?.message || String(e) }
  attesa.value = ''
}
async function cambiaCartella() {
  const c = await scegliCartellaDocumenti()
  if (c) cartella.value = c
}
async function conferma() {
  if (props.sostituisce && !confirm('Tutti i dati attuali di questo PC verranno sostituiti con quelli del backup. Continuare?')) return
  msg.value = ''
  attesa.value = 'Ripristino in corso…'
  try {
    const r = await ripristina(file.value, pw.value, letto.value, letto.value.documenti ? cartella.value : '')
    emit('fatto', `Ripristino completato${r.documenti ? `, ${r.documenti} documenti in ${cartella.value}` : ''}. La password locale ora è quella del backup.`)
  } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
  attesa.value = ''
}
</script>
<template>
  <div class="ripristino">
    <div class="filtri">
      <button type="button" @click="scegli">Scegli il file di backup (.oibak)…</button>
      <button type="button" @click="daServer">Prendi dal server FTP / SFTP…</button>
      <span class="muto">{{ file || 'nessun file scelto' }}</span>
    </div>
    <div v-if="remoto" class="riquadro">
      <ServerBackup v-model="remoto" />
      <div class="azioni"><button type="button" @click="remoto = null">Annulla</button>
        <button type="button" class="primario" :disabled="!remoto.host || !!attesa" @click="cercaRemoto">Cerca i backup sul server</button></div>
      <table v-if="elencoRemoto">
        <tbody>
          <tr v-for="f in elencoRemoto" :key="f.nome"><td>{{ f.nome }}</td><td class="num muto">{{ mb(f.dimensione) }}</td>
            <td><button type="button" class="piccolo" @click="prendi(f.nome)">Usa questo</button></td></tr>
          <tr v-if="!elencoRemoto.length"><td class="muto">Nessun file .oibak in questa cartella del server.</td></tr>
        </tbody>
      </table>
    </div>
    <template v-if="file && !letto">
      <label>Password del backup (la password locale che usavi quando l'hai creato)
        <input v-model="pw" type="password" autocomplete="off" @keyup.enter="apri" /></label>
      <div class="azioni"><button type="button" class="primario" :disabled="!pw || !!attesa" @click="apri">Apri il backup</button></div>
    </template>
    <template v-if="letto">
      <p>Backup del {{ dataIt(letto.riepilogo.creato_il?.slice(0, 10)) }} di {{ letto.riepilogo.nome }}:
        {{ letto.riepilogo.clienti }} clienti, {{ letto.riepilogo.fatture }} fatture, {{ letto.riepilogo.commesse }} commesse,
        {{ letto.riepilogo.credenziali }} credenziali in cassaforte, {{ letto.documenti }} documenti.</p>
      <div v-if="letto.documenti" class="filtri">
        <span>Cartella per i documenti:</span> <b>{{ cartella || 'da scegliere' }}</b>
        <button type="button" @click="cambiaCartella">Scegli…</button>
      </div>
      <p class="muto">La cassaforte si apre con la sua frase segreta, come prima.
        {{ letto.riepilogo.gmail ? 'Il collegamento a Gmail viene ripristinato; se non funziona basta premere "Ricollega".' : '' }}
        {{ letto.riepilogo.server ? 'Il collegamento al server viene ripristinato.' : '' }}</p>
      <div class="azioni">
        <button type="button" @click="letto = null; pw = ''">Annulla</button>
        <button type="button" class="primario" :disabled="!!attesa || (letto.documenti && !cartella)" @click="conferma">
          {{ sostituisce ? 'Sostituisci i dati con il backup' : 'Ripristina' }}</button>
      </div>
    </template>
    <p v-if="attesa" class="muto">{{ attesa }}</p>
    <p v-if="msg" class="errore">{{ msg }}</p>
  </div>
</template>
