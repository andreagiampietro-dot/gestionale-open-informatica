<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { righe, salva, elimina, cliente, passaFiltroProvenienza } from '../lib/dati.js'
import { STATI_PROPOSTA } from '../lib/costanti.js'
import Finestra from '../components/Finestra.vue'
import Provenienza from '../components/Provenienza.vue'

const mod = ref(null)
const elenco = computed(() => righe('catalogo').sort((a, b) =>
  String(a.linea).localeCompare(String(b.linea)) || (a.ordine ?? 999) - (b.ordine ?? 999)))
// proposte per servizio, solo dei clienti visibili con il filtro Azienda in alto
const proposte = computed(() => {
  const m = {}
  for (const p of righe('proposte')) {
    const c = cliente(p.cliente_id)
    if (!c || !passaFiltroProvenienza(c.provenienza)) continue
    ;(m[p.servizio] ||= []).push({ ...p, c })
  }
  return m
})
const usi = (servizio) => (proposte.value[servizio] || []).length
// finestra con l'elenco dei clienti a cui il servizio è stato (o va) proposto
const aperto = ref(null)
const filtroStato = ref('')
const ordineStato = Object.fromEntries(STATI_PROPOSTA.map((s, i) => [s, i]))
const clientiServizio = computed(() => (proposte.value[aperto.value] || [])
  .filter((p) => !filtroStato.value || p.stato === filtroStato.value)
  .sort((a, b) => (ordineStato[a.stato] ?? 9) - (ordineStato[b.stato] ?? 9) || a.c.ragione_sociale.localeCompare(b.c.ragione_sociale)))
const contaStato = (st) => (proposte.value[aperto.value] || []).filter((p) => p.stato === st).length
function apri(servizio) {
  aperto.value = servizio
  filtroStato.value = ''
}
const classeStato = { 'Da proporre': '', Proposta: 'arancio', Accettata: 'verde', Rifiutata: 'rosso' }
async function conferma() {
  await salva('catalogo', { attivo: 1, ...mod.value })
  mod.value = null
}
async function cancella() {
  if (confirm('Eliminare questo servizio dal catalogo? Le proposte già fatte restano.')) {
    await elimina('catalogo', mod.value.id)
    mod.value = null
  }
}
const fogliExcel = () => [
  { nome: 'Catalogo', righe: elenco.value.map((s) => ({ Linea: s.linea, Servizio: s.servizio, Tipo: s.tipo, 'Prezzo indicativo': s.prezzo,
    Descrizione: s.descrizione, Attivo: s.attivo === 0 ? 'No' : 'Sì', 'Proposto a (clienti)': usi(s.servizio),
    'Da proporre': (proposte.value[s.servizio] || []).filter((p) => p.stato === 'Da proporre').length,
    Proposta: (proposte.value[s.servizio] || []).filter((p) => p.stato === 'Proposta').length,
    Accettata: (proposte.value[s.servizio] || []).filter((p) => p.stato === 'Accettata').length,
    Rifiutata: (proposte.value[s.servizio] || []).filter((p) => p.stato === 'Rifiutata').length })) },
  { nome: 'Clienti per servizio', righe: Object.entries(proposte.value).sort((a, b) => a[0].localeCompare(b[0])).flatMap(([serv, l]) => l
    .sort((a, b) => a.c.ragione_sociale.localeCompare(b.c.ragione_sociale))
    .map((p) => ({ Servizio: serv, Cliente: p.c.ragione_sociale, Provenienza: p.c.provenienza, Città: p.c.citta, 'Stato cliente': p.c.stato,
      Email: p.c.email, Telefono: p.c.telefono, Proposta: p.stato }))) },
]
</script>

<template>
  <div class="intestazione">
    <h1>Catalogo servizi</h1>
    <div class="destra"><BottoneExcel nome="Catalogo servizi" :fogli="fogliExcel" /> <button class="primario" @click="mod = { attivo: 1 }">Nuovo servizio</button></div>
  </div>
  <div class="tabella-box">
    <table>
      <thead><tr><th>Linea</th><th>Servizio</th><th>Tipo</th><th>Prezzo indicativo</th><th>Descrizione</th><th>Proposto a</th></tr></thead>
      <tbody>
        <tr v-for="s in elenco" :key="s.id" class="cliccabile" :style="{ opacity: s.attivo === 0 ? 0.5 : 1 }" @click="mod = { ...s }">
          <td>{{ s.linea }}</td><td><strong>{{ s.servizio }}</strong></td><td>{{ s.tipo }}</td><td>{{ s.prezzo }}</td>
          <td>{{ s.descrizione }}</td><td><button class="piccolo" :disabled="!usi(s.servizio)" title="Vedi i clienti" @click.stop="apri(s.servizio)">{{ usi(s.servizio) }} clienti</button></td>
        </tr>
      </tbody>
    </table>
  </div>
  <Finestra v-if="aperto" :titolo="aperto" @chiudi="aperto = null">
    <div class="filtri" style="margin-bottom:8px">
      <div class="segmenti">
        <button :class="{ attivo: !filtroStato }" @click="filtroStato = ''">Tutti ({{ usi(aperto) }})</button>
        <button v-for="st in STATI_PROPOSTA" :key="st" :class="{ attivo: filtroStato === st }" @click="filtroStato = st">{{ st }} ({{ contaStato(st) }})</button>
      </div>
    </div>
    <div style="max-height:60vh;overflow:auto">
      <table>
        <thead><tr><th>Cliente</th><th>Città</th><th>Stato cliente</th><th>Proposta</th></tr></thead>
        <tr v-for="p in clientiServizio" :key="p.id">
          <td><router-link :to="'/clienti/' + p.cliente_id" @click="aperto = null">{{ p.c.ragione_sociale }}</router-link><br /><Provenienza :valore="p.c.provenienza" /></td>
          <td>{{ p.c.citta }}</td><td>{{ p.c.stato }}</td>
          <td><select :value="p.stato" :class="'badge ' + (classeStato[p.stato] || '')" @change="salva('proposte', { id: p.id, stato: $event.target.value })">
            <option v-for="st in STATI_PROPOSTA" :key="st">{{ st }}</option></select></td>
        </tr>
      </table>
    </div>
  </Finestra>
  <Finestra v-if="mod" :titolo="mod.id ? 'Servizio' : 'Nuovo servizio'" @chiudi="mod = null">
    <form class="modulo" @submit.prevent="conferma">
      <label class="largo">Servizio <input v-model="mod.servizio" required /></label>
      <label>Linea <input v-model="mod.linea" placeholder="Es. Cyber security" /></label>
      <label>Tipo <input v-model="mod.tipo" placeholder="Canone, Una tantum…" /></label>
      <label>Prezzo indicativo <input v-model="mod.prezzo" /></label>
      <label>Ordine <input v-model="mod.ordine" type="number" /></label>
      <label class="largo">Descrizione <textarea v-model="mod.descrizione"></textarea></label>
      <label><span><input type="checkbox" :checked="mod.attivo !== 0" @change="mod.attivo = $event.target.checked ? 1 : 0" /> Attivo (proponibile)</span></label>
      <div class="azioni" style="grid-column:1/-1">
        <button v-if="mod.id" type="button" class="pericolo" style="margin-right:auto" @click="cancella">Elimina</button>
        <button type="button" @click="mod = null">Annulla</button><button class="primario">Salva</button>
      </div>
    </form>
  </Finestra>
</template>
