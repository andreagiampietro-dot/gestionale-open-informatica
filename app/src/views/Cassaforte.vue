<script setup>
import { ref, computed } from 'vue'
import { useRoute } from 'vue-router'
import { cassaforte, configurata, crea, apri, chiudi, riattiva, salvaVoce, eliminaVoce, importaCsv, nomeCliente } from '../lib/cassaforte.js'
import Finestra from '../components/Finestra.vue'
import SceltaCliente from '../components/SceltaCliente.vue'

const route = useRoute()
const frase = ref('')
const frase2 = ref('')
const errore = ref('')
const attesa = ref(false)
const cerca = ref('')
const filtroCliente = ref(route.query.cliente || '')
const mod = ref(null)
const visibili = ref(new Set())
const msg = ref('')

async function sbloccaOCrea() {
  errore.value = ''
  attesa.value = true
  try {
    if (configurata()) await apri(frase.value)
    else {
      if (frase.value !== frase2.value) throw new Error('Le due frasi non coincidono.')
      await crea(frase.value)
    }
    frase.value = frase2.value = ''
  } catch (e) {
    errore.value = e.message
  } finally {
    attesa.value = false
  }
}

const elenco = computed(() => {
  const q = cerca.value.trim().toLowerCase()
  return Object.values(cassaforte.voci)
    .filter((v) => !filtroCliente.value || v.cliente_id === filtroCliente.value)
    .filter((v) => !q || [v.servizio, v.url, v.utente, v.note, nomeCliente(v.cliente_id)].some((x) => x && x.toLowerCase().includes(q)))
    .sort((a, b) => nomeCliente(a.cliente_id).localeCompare(nomeCliente(b.cliente_id)) || String(a.servizio).localeCompare(String(b.servizio)))
})

function mostra(id) {
  riattiva()
  const s = new Set(visibili.value)
  s.has(id) ? s.delete(id) : s.add(id)
  visibili.value = s
}
async function copia(testo) {
  riattiva()
  try {
    await navigator.clipboard.writeText(testo || '')
    msg.value = 'Copiata. Gli appunti verranno svuotati tra 30 secondi.'
    setTimeout(() => navigator.clipboard.writeText('').catch(() => {}), 30000)
  } catch {
    msg.value = 'Copia non riuscita: usa Mostra e seleziona il testo.'
  }
}
async function conferma() {
  await salvaVoce(mod.value)
  mod.value = null
}
async function cancella() {
  if (confirm('Eliminare questa credenziale?')) { await eliminaVoce(mod.value.id); mod.value = null }
}
async function sceltoCsv(e) {
  const f = e.target.files[0]
  e.target.value = ''
  if (!f) return
  try {
    const r = await importaCsv(f)
    msg.value = `Importate ${r.n} credenziali${r.senzaCliente ? `, ${r.senzaCliente} senza cliente collegato` : ''}. Cancella il file CSV dal PC: contiene le password in chiaro.`
  } catch (err) {
    msg.value = 'Errore: ' + err.message
  }
}
</script>

<template>
  <div v-if="!cassaforte.aperta" class="riquadro" style="max-width:460px">
    <h1>Cassaforte</h1>
    <template v-if="configurata()">
      <p>Le credenziali dei clienti sono cifrate. Inserisci la frase segreta per aprirle.</p>
    </template>
    <template v-else>
      <p>Crea la cassaforte scegliendo una <strong>frase segreta</strong> (almeno 12 caratteri), diversa dalla password di accesso.</p>
      <p class="muto">Le credenziali vengono cifrate su questo dispositivo: il server conserva solo dati illeggibili. Se perdi la frase segreta le credenziali non si possono recuperare: salvala in un gestore di password.</p>
    </template>
    <form class="modulo" style="grid-template-columns:1fr" @submit.prevent="sbloccaOCrea">
      <label>Frase segreta <input v-model="frase" type="password" autocomplete="off" required autofocus /></label>
      <label v-if="!configurata()">Ripeti la frase segreta <input v-model="frase2" type="password" autocomplete="off" required /></label>
      <p v-if="errore" class="errore">{{ errore }}</p>
      <div class="azioni"><button class="primario" :disabled="attesa">{{ attesa ? 'Attendere…' : configurata() ? 'Apri' : 'Crea cassaforte' }}</button></div>
    </form>
  </div>

  <template v-else>
    <div class="intestazione">
      <h1>Cassaforte</h1>
      <span class="muto">{{ elenco.length }} credenziali · si chiude da sola dopo 5 minuti</span>
      <div class="destra">
        <label class="bottone">Importa CSV<input type="file" accept=".csv,.txt" hidden @change="sceltoCsv" /></label>
        <button @click="chiudi">Chiudi cassaforte</button>
        <button class="primario" @click="mod = { cliente_id: filtroCliente || null }">Nuova credenziale</button>
      </div>
    </div>
    <p v-if="cassaforte.errori" class="errore">{{ cassaforte.errori }} voci non si possono leggere con questa frase segreta.</p>
    <p v-if="msg">{{ msg }}</p>
    <div class="filtri" @input="riattiva">
      <input v-model="cerca" placeholder="Cerca servizio, utente, cliente…" style="min-width:260px" />
      <span v-if="filtroCliente" class="badge">{{ nomeCliente(filtroCliente) }} <a href="#" @click.prevent="filtroCliente = ''">×</a></span>
    </div>
    <div class="tabella-box">
      <table>
        <thead><tr><th>Cliente</th><th>Servizio</th><th>Indirizzo</th><th>Utente</th><th>Password</th><th></th></tr></thead>
        <tbody>
          <tr v-for="v in elenco" :key="v.id">
            <td>{{ nomeCliente(v.cliente_id) || '—' }}</td>
            <td>{{ v.servizio }}<br v-if="v.note" /><span class="muto">{{ v.note }}</span></td>
            <td style="word-break:break-all">{{ v.url }}</td>
            <td>{{ v.utente }} <button v-if="v.utente" class="piccolo" @click="copia(v.utente)">Copia</button></td>
            <td style="font-family:monospace">{{ visibili.has(v.id) ? v.password : '••••••••' }}
              <button class="piccolo" @click="mostra(v.id)">{{ visibili.has(v.id) ? 'Nascondi' : 'Mostra' }}</button>
              <button class="piccolo" @click="copia(v.password)">Copia</button></td>
            <td><button class="piccolo" @click="mod = { ...v }">Modifica</button></td>
          </tr>
          <tr v-if="!elenco.length"><td colspan="6" class="muto">Nessuna credenziale.</td></tr>
        </tbody>
      </table>
    </div>
    <p class="muto" style="margin-top:12px">CSV: una riga di intestazione con le colonne cliente (o partita iva), servizio, url, utente, password, note. Separatore ; oppure ,</p>
  </template>

  <Finestra v-if="mod" :titolo="mod.id ? 'Credenziale' : 'Nuova credenziale'" @chiudi="mod = null">
    <form class="modulo" @submit.prevent="conferma" @input="riattiva">
      <label class="largo">Cliente <SceltaCliente v-model="mod.cliente_id" :obbligatorio="false" /></label>
      <label>Servizio <input v-model="mod.servizio" placeholder="Es. Pannello hosting, router, Microsoft 365" required /></label>
      <label>Indirizzo / URL <input v-model="mod.url" /></label>
      <label>Utente <input v-model="mod.utente" autocomplete="off" /></label>
      <label>Password <input v-model="mod.password" autocomplete="off" /></label>
      <label class="largo">Note <textarea v-model="mod.note"></textarea></label>
      <div class="azioni" style="grid-column:1/-1">
        <button v-if="mod.id" type="button" class="pericolo" style="margin-right:auto" @click="cancella">Elimina</button>
        <button type="button" @click="mod = null">Annulla</button><button class="primario">Salva</button>
      </div>
    </form>
  </Finestra>
</template>
