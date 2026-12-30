<script setup>
import { ref, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { cliente, stato } from '../lib/dati.js'
import { AZIENDE, creaBozza } from '../lib/preventivi/archivio.js'
import SceltaCliente from '../components/SceltaCliente.vue'
import NuovoClienteRapido from '../components/NuovoClienteRapido.vue'
const q = useRoute().query
const router = useRouter()
const id = ref(q.cliente || null)
const c = computed(() => cliente(id.value))
const fonte = ref(AZIENDE.find((a) => a === q.azienda) || AZIENDE.find((a) => a === c.value?.provenienza) || AZIENDE.find((a) => a === stato.provenienza) || 'Open Informatica')
const oggetto = ref(q.servizio || '')
const nuovo = ref(false)
const errore = ref('')
async function crea() {
  if (!c.value) { errore.value = 'Scegli un cliente dall’elenco oppure creane uno nuovo.'; return }
  const p = await creaBozza({ cliente_id: id.value, fonte: fonte.value, oggetto: oggetto.value, servizio: q.servizio || '' })
  router.replace('/preventivi/' + p.id)
}
</script>
<template>
  <div class="intestazione"><router-link to="/preventivi">← Preventivi</router-link><h1>Nuovo preventivo</h1></div>
  <div class="riquadro" style="max-width:760px">
    <div class="filtri"><span>Azienda che fa il preventivo</span>
      <div class="segmenti"><button v-for="a in AZIENDE" :key="a" type="button" :class="{ attivo: fonte === a }" @click="fonte = a">{{ a }}</button></div></div>
    <template v-if="!nuovo">
      <div class="modulo">
        <label class="largo">Cliente <SceltaCliente :key="id" v-model="id" tutti :obbligatorio="false" /></label>
        <p v-if="c" class="muto" style="grid-column:1/-1;margin:0">{{ [c.piva && 'P.IVA ' + c.piva, c.indirizzo, c.cap, c.citta, c.prov, c.email].filter(Boolean).join(' · ') || 'Nell’anagrafica mancano indirizzo e P.IVA: li puoi scrivere nel preventivo.' }}</p>
        <div style="grid-column:1/-1"><button type="button" class="piccolo" @click="nuovo = true">Cliente nuovo: inseriscilo adesso</button></div>
        <label class="largo">Oggetto <input v-model="oggetto" placeholder="Es. N. 2 postazioni di lavoro PC" maxlength="200" /></label>
      </div>
      <p v-if="errore" class="errore">{{ errore }}</p>
      <div class="azioni"><button type="button" class="primario" :disabled="!c" @click="crea">Prepara il preventivo</button></div>
    </template>
    <NuovoClienteRapido v-else :fonte="fonte" @scelto="(x) => { id = x; nuovo = false }" @annulla="nuovo = false" />
  </div>
</template>
