<script setup>
import { ref, onMounted } from 'vue'
import { conn, impostaAttivo, impostaScrittura, rigeneraCodice, leggiCodice, PORTA_PREDEFINITA, NOMI_STRUMENTI, STRUMENTI_SCRITTURA } from '../lib/connettore.js'

const codice = ref('')
const visibile = ref(false)
const porta = ref(conn.porta || PORTA_PREDEFINITA)
const msg = ref('')
onMounted(async () => { codice.value = (await leggiCodice()) || '' })
async function cambia(e) {
  msg.value = ''
  await impostaAttivo(e.target.checked, porta.value)
  codice.value = (await leggiCodice()) || ''
}
async function nuovo() {
  if (codice.value && !confirm('Generare un nuovo codice? Quello vecchio smette di funzionare: andrà incollato di nuovo nell\'estensione di Claude Desktop.')) return
  codice.value = await rigeneraCodice()
  visibile.value = true
  msg.value = 'Nuovo codice generato: copialo nelle impostazioni dell\'estensione in Claude Desktop.'
}
async function copia() {
  try { await navigator.clipboard.writeText(codice.value); msg.value = 'Codice copiato. Incollalo in Claude Desktop → Impostazioni → Estensioni → Gestionale Open Informatica.' } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
}
async function salvaPorta() { await impostaAttivo(conn.attivo, porta.value); msg.value = 'Porta salvata.' }
</script>

<template>
  <div class="riquadro">
    <h2>Claude Desktop</h2>
    <p class="muto">Con l'estensione "Gestionale Open Informatica" installata in Claude Desktop puoi chiedere a Claude, per esempio, quali canoni scadono a gennaio o la scheda di un cliente. Claude legge i dati; con i permessi qui sotto può anche preparare i documenti per la commercialista e le bozze dei preventivi, chiedendoti ogni volta la conferma. Non cancella mai niente.</p>
    <p class="banner arancio">I dati che Claude legge per risponderti (clienti, fatture, canoni…) passano dai server di Anthropic. Il gestionale manda solo quello che serve alla domanda, mai l'intero archivio. Cassaforte, password, accesso alla posta e credenziali del backup non sono mai raggiungibili.</p>
    <label class="spunta"><input type="checkbox" :checked="conn.attivo" @change="cambia" /> Attiva il collegamento con Claude Desktop</label>
    <p class="muto">Funziona solo con il gestionale aperto e sbloccato: quando si blocca, il collegamento si spegne da solo.
      Stato: <b :class="conn.acceso ? 'verde' : ''">{{ conn.acceso ? 'acceso' : 'spento' }}</b><span v-if="conn.errore" class="errore"> · {{ conn.errore }}</span></p>
    <template v-if="conn.attivo">
      <div class="filtri">
        <span>Codice di collegamento</span>
        <input :type="visibile ? 'text' : 'password'" :value="codice" readonly style="flex:1;min-width:220px;font-family:monospace" />
        <button @click="visibile = !visibile">{{ visibile ? 'Nascondi' : 'Mostra' }}</button>
        <button @click="copia">Copia</button>
        <button @click="nuovo">Nuovo codice</button>
      </div>
      <label class="spunta"><input type="checkbox" :checked="conn.scrittura" @change="impostaScrittura($event.target.checked)" /> Consenti a Claude di preparare i documenti per la commercialista</label>
      <p class="muto">Cercare e salvare le bollette, creare lo ZIP e aprire l'email in Outlook classico. Ogni passo compare qui nel gestionale con <b>Consenti / Rifiuta</b>: senza il tuo clic non succede niente, e l'email la invii sempre tu.</p>
      <label class="spunta"><input type="checkbox" :checked="conn.preventivi" @change="impostaScrittura($event.target.checked, 'preventivi')" /> Consenti a Claude di preparare i preventivi</label>
      <p class="muto">Prepara e corregge le bozze e crea i file Word e PDF, sia Open Informatica sia Man Evotech, ogni volta dopo il tuo <b>Consenti</b>. L'email al cliente la apri e la invii sempre tu. Costi, ricarichi e link di acquisto non vengono mostrati a Claude.</p>
      <p class="muto">Il codice serve a far sì che solo l'estensione di Claude possa leggere il gestionale, e nessun altro programma del PC. Tienilo per te, come una password.</p>
      <div class="filtri"><span>Porta</span><input v-model.number="porta" type="number" min="1024" max="65535" style="width:100px" /><button @click="salvaPorta">Salva</button>
        <span class="muto">Lasciala a {{ PORTA_PREDEFINITA }}, salvo conflitti con altri programmi (va cambiata uguale anche nell'estensione).</span></div>
      <details>
        <summary>Cosa può leggere Claude ({{ NOMI_STRUMENTI.length }} funzioni) e ultime richieste</summary>
        <p class="muto">Lettura: {{ NOMI_STRUMENTI.filter((n) => !STRUMENTI_SCRITTURA.includes(n)).join(', ').replaceAll('_', ' ') }}.<br>Con conferma: {{ STRUMENTI_SCRITTURA.join(', ').replaceAll('_', ' ') }}.</p>
        <table v-if="conn.registro.length"><tbody><tr v-for="(r, i) in conn.registro" :key="i"><td>{{ r.ora }}</td><td>{{ r.strumento }}</td><td class="muto">{{ r.esito }}</td></tr></tbody></table>
        <p v-else class="muto">Nessuna richiesta da quando hai aperto il gestionale.</p>
      </details>
    </template>
    <p v-if="msg" :class="msg.startsWith('Errore') ? 'errore' : 'muto'">{{ msg }}</p>
  </div>
</template>
