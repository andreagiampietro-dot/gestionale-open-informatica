<script setup>
// Ripristino da un file di backup: al primo avvio su un PC nuovo oppure dalla pagina Backup (sostituisce i dati).
import { ref } from 'vue'
import { scegliBackup, leggiBackup, ripristina, scegliCartellaDocumenti, scegliCartella, provaDestinazione, scaricaDaDestinazione, nuovaDestinazione, bk } from '../lib/backup.js'
import { dataIt } from '../lib/costanti.js'
import DestinazioneBackup from './DestinazioneBackup.vue'
const props = defineProps({ sostituisce: Boolean })
const emit = defineEmits(['fatto'])
const file = ref('')
const pw = ref('')
const letto = ref(null)
const cartella = ref('')
const cartellaPrev = ref('')
const msg = ref('')
const attesa = ref('')
const dest = ref(null)
const elenco = ref(null)
async function scegli() {
  const f = await scegliBackup()
  if (f) { file.value = f; letto.value = null; msg.value = ''; dest.value = null }
}
function daDestinazione() {
  msg.value = ''
  elenco.value = null
  dest.value = bk.destinazione ? { ...bk.destinazione } : nuovaDestinazione('sftp')
}
async function cerca() {
  msg.value = ''
  attesa.value = 'Collegamento…'
  try { elenco.value = (await provaDestinazione(dest.value)).file } catch (e) { msg.value = e?.message || String(e) }
  attesa.value = ''
}
async function prendi(nome) {
  msg.value = ''
  attesa.value = `Scarico ${nome}…`
  try { file.value = await scaricaDaDestinazione(dest.value, nome); letto.value = null; dest.value = null } catch (e) { msg.value = e?.message || String(e) }
  attesa.value = ''
}
async function apri() {
  msg.value = ''
  attesa.value = 'Apertura e controllo del backup…'
  try {
    letto.value = await leggiBackup(file.value, pw.value)
    cartella.value = letto.value.riepilogo.cartella
    cartellaPrev.value = letto.value.riepilogo.cartella_preventivi
  } catch (e) { msg.value = e?.message || String(e) }
  attesa.value = ''
}
async function cambiaCartella() {
  const c = await scegliCartellaDocumenti()
  if (c) cartella.value = c
}
async function cambiaPrev() {
  const c = await scegliCartella('Cartella dove rimettere i file dei preventivi')
  if (c) cartellaPrev.value = c
}
async function conferma() {
  if (props.sostituisce && !confirm('Tutti i dati attuali di questo PC verranno sostituiti con quelli del backup. Continuare?')) return
  msg.value = ''
  attesa.value = 'Ripristino in corso…'
  try {
    const r = await ripristina(file.value, pw.value, letto.value, letto.value.documenti ? cartella.value : '', letto.value.preventivi ? cartellaPrev.value : '')
    emit('fatto', `Ripristino completato${r.documenti ? `, ${r.documenti} documenti in ${cartella.value}` : ''}${r.preventivi ? `, ${r.preventivi} file dei preventivi in ${cartellaPrev.value}` : ''}. La password locale ora è quella del backup.`)
  } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
  attesa.value = ''
}
const mb = (b) => Math.round(b / 1048576 * 10) / 10 + ' MB'
</script>
<template>
  <div class="ripristino">
    <div class="filtri">
      <button type="button" @click="scegli">Scegli il file di backup (.oibak)…</button>
      <button type="button" @click="daDestinazione">Prendi da NAS / server FTP / SFTP…</button>
    </div>
    <p v-if="file" class="muto">File: {{ file }}</p>
    <div v-if="dest" class="riquadro">
      <DestinazioneBackup v-model="dest" />
      <div class="azioni"><button type="button" @click="dest = null">Annulla</button>
        <button type="button" class="primario" :disabled="!!attesa" @click="cerca">Cerca i backup</button></div>
      <table v-if="elenco">
        <tbody>
          <tr v-for="f in elenco" :key="f.nome"><td>{{ f.nome }}</td><td class="num muto">{{ mb(f.dimensione) }}</td>
            <td><button type="button" class="piccolo" @click="prendi(f.nome)">Usa questo</button></td></tr>
          <tr v-if="!elenco.length"><td class="muto">Nessun backup (.oibak) in questa posizione.</td></tr>
        </tbody>
      </table>
    </div>
    <template v-if="file && !letto">
      <label>Password del backup (la password locale che usavi quando è stato fatto)
        <input v-model="pw" type="password" autocomplete="off" @keyup.enter="apri" /></label>
      <div class="azioni"><button type="button" class="primario" :disabled="!pw || !!attesa" @click="apri">Apri il backup</button></div>
    </template>
    <template v-if="letto">
      <p>Backup del {{ dataIt(letto.riepilogo.creato_il?.slice(0, 10)) }} di {{ letto.riepilogo.nome }}:
        {{ letto.riepilogo.clienti }} clienti, {{ letto.riepilogo.fatture }} fatture, {{ letto.riepilogo.commesse }} commesse,
        {{ letto.riepilogo.credenziali }} credenziali in cassaforte, {{ letto.riepilogo.n_preventivi }} preventivi, {{ letto.documenti }} documenti, {{ letto.preventivi }} file dei preventivi.</p>
      <div v-if="letto.documenti" class="filtri">
        <span>Cartella per i documenti:</span> <b>{{ cartella || 'da scegliere' }}</b>
        <button type="button" @click="cambiaCartella">Scegli…</button>
      </div>
      <div v-if="letto.preventivi" class="filtri">
        <span>Cartella per i file dei preventivi:</span> <b>{{ cartellaPrev || 'da scegliere' }}</b>
        <button type="button" @click="cambiaPrev">Scegli…</button>
      </div>
      <p class="muto">La cassaforte si apre con la sua frase segreta, come prima.
        {{ letto.riepilogo.gmail ? 'Il collegamento a Gmail viene ripristinato; se non funziona basta premere "Ricollega".' : '' }}
        {{ letto.riepilogo.destinazione ? 'Vengono ripristinate anche la destinazione e la programmazione dei backup.' : '' }}</p>
      <div class="azioni">
        <button type="button" @click="letto = null; pw = ''">Annulla</button>
        <button type="button" class="primario" :disabled="!!attesa || (letto.documenti && !cartella) || (letto.preventivi && !cartellaPrev)" @click="conferma">
          {{ sostituisce ? 'Sostituisci i dati con il backup' : 'Ripristina' }}</button>
      </div>
    </template>
    <p v-if="attesa" class="muto">{{ attesa }}</p>
    <p v-if="msg" class="errore">{{ msg }}</p>
  </div>
</template>
