<script setup>
import { ref, computed } from 'vue'
import { salva, elimina, righe, uuid } from '../lib/dati.js'
import { STATI_PREVENTIVO, FONTI, oggi, euro } from '../lib/costanti.js'
import Finestra from './Finestra.vue'
import SceltaCliente from './SceltaCliente.vue'
import FilePreventivo from './FilePreventivo.vue'
import { apriFile } from '../lib/preventivi/archivio.js'

const props = defineProps({ riga: Object, clienteFisso: Boolean })
const emit = defineEmits(['chiudi'])
const r = ref({ stato: 'Bozza', fonte: 'Open Informatica', data: oggi(), ...props.riga })
const linee = ref(r.value.id ? righe('preventivi_linee').filter((l) => l.preventivo_id === r.value.id)
  .sort((a, b) => (a.ordine ?? 0) - (b.ordine ?? 0)).map((l) => ({ ...l })) : [])
const tolte = []
const errore = ref('')
const totaleLinee = computed(() => linee.value.reduce((s, l) => s + (Number(l.totale) || 0), 0))

function aggiungi() { linee.value.push({ id: uuid(), titolo: '', quantita: 1, totale: null, _nuova: true }) }
function togli(i) { const [l] = linee.value.splice(i, 1); if (!l._nuova) tolte.push(l.id) }

async function conferma() {
  if (!r.value.cliente_id) { errore.value = 'Scegli un cliente dall\'elenco.'; return }
  if (linee.value.length) r.value.totale = totaleLinee.value
  const p = await salva('preventivi', r.value)
  for (const [i, l] of linee.value.entries()) {
    const { _nuova, ...dati } = l
    void _nuova
    await salva('preventivi_linee', { ...dati, preventivo_id: p.id, ordine: i + 1 })
  }
  for (const id of tolte) await elimina('preventivi_linee', id)
  emit('chiudi')
}
// qui il PDF si guarda col programma predefinito: la finestra è già occupata dal modulo
function apriAnteprima({ url, rel }) { URL.revokeObjectURL(url); apriFile(rel).catch((e) => { errore.value = String(e?.message || e) }) }
async function cancella() {
  if (confirm('Eliminare questo preventivo?')) { await elimina('preventivi', r.value.id); emit('chiudi') }
}
</script>
<template>
  <Finestra :titolo="r.id ? 'Preventivo ' + (r.numero || '') : 'Nuovo preventivo'" @chiudi="emit('chiudi')">
    <form class="modulo" @submit.prevent="conferma">
      <label v-if="!clienteFisso" class="largo">Cliente <SceltaCliente v-model="r.cliente_id" /></label>
      <label class="largo">Descrizione <textarea v-model="r.descrizione" required style="min-height:50px"></textarea></label>
      <label>Numero <input v-model="r.numero" /></label>
      <label>Fonte <select v-model="r.fonte"><option v-for="f in FONTI" :key="f">{{ f }}</option></select></label>
      <label>Data <input v-model="r.data" type="date" /></label>
      <label>Scadenza <input v-model="r.data_scadenza" type="date" /></label>
      <label>Stato <select v-model="r.stato"><option v-for="s in STATI_PREVENTIVO" :key="s">{{ s }}</option></select></label>
      <label>Accettato il <input v-model="r.accettato_il" type="date" /></label>
      <label v-if="!linee.length">Totale imponibile (€) <input v-model="r.totale" type="number" step="0.01" /></label>
      <div class="largo" style="grid-column:1/-1">
        <h2 style="margin:8px 0">Righe <span class="muto">{{ linee.length ? 'totale ' + euro(totaleLinee) : '' }}</span></h2>
        <table v-if="linee.length">
          <tr><th>Voce</th><th style="width:90px">Q.tà</th><th style="width:130px">Totale €</th><th style="width:40px"></th></tr>
          <tr v-for="(l, i) in linee" :key="l.id">
            <td><input v-model="l.titolo" style="width:100%" /></td>
            <td><input v-model="l.quantita" type="number" step="0.01" style="width:80px" /></td>
            <td><input v-model="l.totale" type="number" step="0.01" style="width:120px" /></td>
            <td><button type="button" class="piccolo pericolo" @click="togli(i)">×</button></td>
          </tr>
        </table>
        <button type="button" class="piccolo" style="margin-top:6px" @click="aggiungi">Aggiungi riga</button>
      </div>
      <label class="largo">Note <textarea v-model="r.note"></textarea></label>
      <div v-if="r.id" style="grid-column:1/-1"><h2 style="margin:8px 0">File</h2><FilePreventivo :p="r" @anteprima="apriAnteprima" /></div>
      <p v-if="errore" class="errore largo">{{ errore }}</p>
      <div class="azioni" style="grid-column:1/-1">
        <button v-if="r.id" type="button" class="pericolo" style="margin-right:auto" @click="cancella">Elimina</button>
        <button type="button" @click="emit('chiudi')">Annulla</button><button class="primario">Salva</button>
      </div>
    </form>
  </Finestra>
</template>
