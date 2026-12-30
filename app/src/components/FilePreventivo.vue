<script setup>
// Storico di un preventivo: revisioni, data di invio e file. Usato nell'editor e nella finestra dei preventivi importati.
import { ref, computed } from 'vue'
import { desktop } from '../lib/piattaforma.js'
import { dataIt, euro } from '../lib/costanti.js'
import { revisioni, apriFile, mostraFile, vediPdf, allegaFile } from '../lib/preventivi/archivio.js'
import { conRevisione } from '../lib/preventivi/modello.js'
const props = defineProps({ p: Object })
const emit = defineEmits(['anteprima'])
const msg = ref('')
const elenco = computed(() => revisioni(props.p.id))
const NOMI = { preventivo_word: 'Preventivo (Word)', preventivo_pdf: 'Preventivo (PDF)', righe_word: 'Righe gestionale (Word) · interno', righe_pdf: 'Righe gestionale (PDF) · interno',
  link_word: 'Link acquisto (Word) · interno', link_pdf: 'Link acquisto (PDF) · interno', allegato: 'File aggiunto', superato: 'Versione superata' }
async function fai(f) { msg.value = ''; try { await f() } catch (e) { msg.value = 'Errore: ' + (e?.message || e) } }
const allega = () => fai(async () => { const n = await allegaFile(props.p); if (n) msg.value = `${n} file copiati nello storico. Gli originali restano dove sono.` })
</script>
<template>
  <div>
    <p v-if="!elenco.length" class="muto">Ancora nessun file.</p>
    <div v-for="r in elenco" :key="r.id" style="margin-bottom:10px">
      <b>{{ conRevisione(p.numero || 'Senza numero', r.revisione) }}</b>
      <span class="badge" :class="r.inviato_il ? 'verde' : ''" style="margin-left:6px">{{ r.inviato_il ? 'inviato il ' + dataIt(r.inviato_il) : 'non inviato' }}</span>
      <span class="muto"> {{ euro(r.totale) }}</span>
      <div v-for="f in r.file" :key="f.rel" class="riga-pdf">
        <span :class="{ muto: f.tipo === 'superato' }">{{ NOMI[f.tipo] || f.tipo }}</span>
        <template v-if="desktop">
          <button v-if="f.rel.toLowerCase().endsWith('.pdf')" type="button" class="icona" title="Vedi" @click="fai(async () => emit('anteprima', { url: await vediPdf(f.rel), titolo: f.rel.split('/').pop(), rel: f.rel }))">🔍</button>
          <button type="button" class="piccolo" @click="fai(() => apriFile(f.rel))">Apri</button>
          <button type="button" class="piccolo" @click="fai(() => mostraFile(f.rel))">Cartella</button>
        </template>
        <span class="percorso muto spezza">{{ f.rel.split('/').pop() }}</span>
      </div>
    </div>
    <button v-if="desktop" type="button" class="piccolo" @click="allega">Aggiungi file esistenti…</button>
    <p v-if="msg" :class="msg.startsWith('Errore') ? 'errore' : 'muto'" style="white-space:pre-line">{{ msg }}</p>
  </div>
</template>
