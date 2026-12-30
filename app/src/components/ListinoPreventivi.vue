<script setup>
import { ref, computed } from 'vue'
import { righe, salva, elimina } from '../lib/dati.js'
import { listino, caricaListinoIniziale } from '../lib/preventivi/archivio.js'
import { TIPI_VOCE, NOME_TIPO, num, importo, prezzoDaCosto } from '../lib/preventivi/modello.js'
import Finestra from './Finestra.vue'
const props = defineProps({ fonte: String })
const cerca = ref('')
const mod = ref(null)
const msg = ref('')
const voci = computed(() => { const q = cerca.value.toLowerCase(); return listino(props.fonte).filter((l) => !q || [l.titolo, l.descrizione, l.nota, l.modello].some((x) => String(x || '').toLowerCase().includes(q))) })
const vuoto = computed(() => !righe('listino').length)
async function carica() { const n = await caricaListinoIniziale(); msg.value = n ? `Caricate ${n} voci. Quelle segnate "da confermare" vanno controllate da te.` : 'Le voci iniziali ci sono già tutte.' }
async function conferma() {
  const l = { ...mod.value, prezzo: String(num(mod.value.prezzo) || ''), costo: num(mod.value.costo) || null, ricarico: num(mod.value.ricarico) || null, da_confermare: mod.value.da_confermare ? 1 : 0 }
  await salva('listino', l); mod.value = null
}
const calcola = () => { if (num(mod.value.costo) && num(mod.value.ricarico)) mod.value.prezzo = prezzoDaCosto(mod.value.costo, mod.value.ricarico) }
</script>
<template>
  <div class="filtri">
    <input v-model="cerca" placeholder="Cerca nel listino…" style="min-width:240px" />
    <button class="primario" @click="mod = { fonte, tipo: 'una_tantum', attivo: 1 }">Nuova voce</button>
    <button @click="carica">{{ vuoto ? 'Carica il listino iniziale' : 'Aggiungi le voci iniziali mancanti' }}</button>
    <span class="muto">Prezzi IVA esclusa. Costo, ricarico, modello e link sono solo per te.</span>
  </div>
  <p v-if="msg" class="muto">{{ msg }}</p>
  <div class="tabella-box"><table>
    <thead><tr><th>Voce</th><th>Tipo</th><th>Prezzo</th><th>Costo e ricarico (interni)</th><th>Nota interna</th></tr></thead>
    <tbody>
      <tr v-for="l in voci" :key="l.id" class="cliccabile" @click="mod = { ...l }">
        <td>{{ l.titolo }} <span v-if="l.da_confermare" class="badge arancio">da confermare</span><br /><span class="muto">{{ l.descrizione }}</span></td>
        <td>{{ NOME_TIPO[l.tipo] }}</td><td style="white-space:nowrap">€ {{ importo(num(l.prezzo)) }}</td>
        <td class="muto">{{ num(l.costo) ? `€ ${importo(num(l.costo))}${num(l.ricarico) ? ' +' + String(l.ricarico).replace('.', ',') + '%' : ''}` : '' }}</td><td class="muto">{{ l.nota }}</td>
      </tr>
      <tr v-if="!voci.length"><td colspan="5" class="muto">Il listino è vuoto. "Carica il listino iniziale" mette i prezzi del documento "Come prepariamo i preventivi", poi li modifichi qui.</td></tr>
    </tbody>
  </table></div>
  <Finestra v-if="mod" :titolo="mod.id ? 'Voce del listino' : 'Nuova voce del listino'" @chiudi="mod = null">
    <form class="modulo" @submit.prevent="conferma">
      <label class="largo">Descrizione per il cliente <input v-model="mod.titolo" required maxlength="250" /></label>
      <label class="largo">Dettaglio per il cliente (facoltativo) <input v-model="mod.descrizione" /></label>
      <label>Azienda <select v-model="mod.fonte"><option>Open Informatica</option><option>Man Evotech</option></select></label>
      <label>Tipo <select v-model="mod.tipo"><option v-for="[k, n] in TIPI_VOCE" :key="k" :value="k">{{ n }}</option></select></label>
      <label>Prezzo € (IVA esclusa) <input v-model="mod.prezzo" inputmode="decimal" /></label>
      <label class="spunta" style="flex-direction:row"><input v-model="mod.da_confermare" type="checkbox" :true-value="1" :false-value="0" style="width:auto" /> Prezzo da confermare</label>
      <h2 class="largo" style="grid-column:1/-1;margin:6px 0 0">Dati interni, mai nel documento del cliente</h2>
      <label>Costo € <input v-model="mod.costo" inputmode="decimal" @change="calcola" /></label>
      <label>Ricarico % <input v-model="mod.ricarico" inputmode="decimal" @change="calcola" /></label>
      <label>Codice per il gestionale Man <input v-model="mod.codice" maxlength="80" /></label>
      <label>Modello esatto <input v-model="mod.modello" maxlength="250" /></label>
      <label class="largo">Link di acquisto <input v-model="mod.link" placeholder="https://…" /></label>
      <label class="largo">Nota interna <textarea v-model="mod.nota"></textarea></label>
      <div class="azioni" style="grid-column:1/-1"><button v-if="mod.id" type="button" class="pericolo" style="margin-right:auto" @click="elimina('listino', mod.id).then(() => (mod = null))">Elimina</button>
        <button type="button" @click="mod = null">Annulla</button><button class="primario">Salva</button></div>
    </form>
  </Finestra>
</template>
