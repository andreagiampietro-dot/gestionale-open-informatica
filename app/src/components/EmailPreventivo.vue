<script setup>
import { ref, onMounted, computed } from 'vue'
import { contiOutlook, contoDiAltraAzienda, impostazioniEmail, salvaImpostazioniEmail, testoEmail, apriEmail, segnaInviato, pdfPreventivo } from '../lib/preventivi/archivio.js'
import { conRevisione } from '../lib/preventivi/modello.js'
import Finestra from './Finestra.vue'
const props = defineProps({ p: Object, d: Object })
const emit = defineEmits(['chiudi', 'inviato'])
const a = ref(props.d.dest.email || '')
const oggetto = ref(`Offerta n. ${conRevisione(props.p.numero, props.p.revisione)} – ${props.d.oggetto}`)
const testo = ref(testoEmail(props.p, props.d))
const conti = ref([])
const conto = ref('')
const msg = ref('')
const attesa = ref('Cerco gli account di Outlook…')
const aperta = ref(false)
const pdf = computed(() => pdfPreventivo(props.p)?.rel.split('/').pop())
onMounted(async () => {
  try {
    const r = await contiOutlook(props.p.fonte)
    conti.value = r.conti; conto.value = r.giusto
    if (!r.giusto) msg.value = r.salvato ? `Errore: in Outlook non trovo più l’account ${r.salvato}. Scegline uno tu.` : `Errore: in Outlook non riconosco l’account ${props.p.fonte}. Scegli tu quello giusto: me lo ricordo.`
  } catch (e) { msg.value = String(e?.message || e).includes('NO_OUTLOOK') ? 'Errore: Outlook classico non risponde o non è installato su questo PC. Puoi copiare il testo e allegare il PDF a mano.' : 'Errore: ' + (e?.message || e) }
  attesa.value = ''
})
async function apri() {
  msg.value = ''; attesa.value = 'Apro Outlook…'
  try {
    if (contoDiAltraAzienda(props.p.fonte, conto.value) && !confirm(`${conto.value} sembra l’account dell’altra azienda, ma questo preventivo è di ${props.p.fonte}. Continuare?`)) { attesa.value = ''; return }
    const r = await apriEmail(props.p, { conto: conto.value, a: a.value, oggetto: oggetto.value, testo: testo.value })
    await salvaImpostazioniEmail(props.p.fonte, { ...impostazioniEmail(props.p.fonte), conto: conto.value })
    aperta.value = true
    msg.value = `Email aperta in Outlook con l’account ${r || conto.value} e il PDF allegato. Controllala e premi Invia.`
  } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
  attesa.value = ''
}
async function copia() { await navigator.clipboard.writeText(testo.value); msg.value = 'Testo copiato.' }
async function inviato() { try { await segnaInviato(props.p, { a: a.value }); emit('inviato') } catch (e) { msg.value = 'Errore: ' + (e?.message || e) } }
</script>
<template>
  <Finestra titolo="Invia il preventivo per email" @chiudi="emit('chiudi')">
    <form class="modulo" @submit.prevent="apri">
      <label class="largo">Account di Outlook ({{ p.fonte }}) <select v-model="conto" required><option value="" disabled>Scegli l’account…</option><option v-for="c in conti" :key="c">{{ c }}</option></select></label>
      <label class="largo">A <input v-model="a" placeholder="email del cliente" /></label>
      <label class="largo">Oggetto <input v-model="oggetto" required /></label>
      <label class="largo">Testo <textarea v-model="testo" style="min-height:220px"></textarea></label>
      <p class="largo" style="grid-column:1/-1;margin:0">Allegato: <b>{{ pdf || 'manca il PDF' }}</b>. <span class="muto">Righe gestionale e link di acquisto non vengono mai allegati.</span></p>
      <p v-if="attesa" class="muto" style="grid-column:1/-1">{{ attesa }}</p>
      <p v-if="msg" :class="msg.startsWith('Errore') ? 'errore' : 'banner verde'" style="grid-column:1/-1">{{ msg }}</p>
      <div class="azioni" style="grid-column:1/-1">
        <button type="button" @click="copia">Copia testo</button><button type="button" @click="emit('chiudi')">Chiudi</button>
        <button :class="{ primario: !aperta }" :disabled="!!attesa || !conto || !pdf">Apri in Outlook</button>
        <button v-if="aperta" type="button" class="primario" @click="inviato">L’ho inviata: segna come inviato</button>
      </div>
    </form>
  </Finestra>
</template>
