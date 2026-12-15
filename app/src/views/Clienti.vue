<script setup>
import BottoneExcel from '../components/BottoneExcel.vue'
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { clientiVisibili, righe, salva, stato, passaFiltroFonte } from '../lib/dati.js'
import { PRIORITA, STATI_CLIENTE, dataIt, giorniDa, euro } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import Finestra from '../components/Finestra.vue'
import { PROVENIENZE, ETICHETTA_PROVENIENZA } from '../lib/costanti.js'

const router = useRouter()
const salvati = JSON.parse(sessionStorage.getItem('gestionale.filtriClienti') || '{}')
const f = ref({ cerca: '', settore: '', priorita: '', stato: '', prov: '', proposta: '', ...salvati })
const ordine = ref({ campo: 'ragione_sociale', verso: 1 })

const valori = (campo) => computed(() => [...new Set(clientiVisibili.value.map((c) => c[campo]).filter(Boolean))].sort())
const settori = valori('settore')
const province = valori('prov')

const propostePerCliente = computed(() => {
  const m = {}
  for (const p of righe('proposte')) {
    if (p.stato === 'Rifiutata' || p.stato === 'Accettata') continue
    ;(m[p.cliente_id] ||= []).push(p)
  }
  for (const l of Object.values(m)) l.sort((a, b) => (a.ordine ?? 99) - (b.ordine ?? 99))
  return m
})
const annoCorrente = new Date().getFullYear()
const fattPerCliente = computed(() => {
  const m = {}
  for (const f of righe('fatturato')) if (f.anno >= annoCorrente - 2 && passaFiltroFonte(f.fonte, f.cliente_id)) m[f.cliente_id] = (m[f.cliente_id] || 0) + (Number(f.importo) || 0)
  return m
})
const serviziProposti = computed(() => [...new Set(righe('proposte').map((p) => p.servizio))].sort())

const filtrati = computed(() => {
  sessionStorage.setItem('gestionale.filtriClienti', JSON.stringify(f.value))
  const q = f.value.cerca.trim().toLowerCase()
  const l = clientiVisibili.value.filter((c) => {
    if (q && ![c.ragione_sociale, c.citta, c.piva, c.email, c.codice, c.cod_open, c.referente]
      .some((v) => v && String(v).toLowerCase().includes(q))) return false
    if (f.value.settore && c.settore !== f.value.settore) return false
    if (f.value.priorita && c.priorita !== f.value.priorita) return false
    if (f.value.stato && c.stato !== f.value.stato) return false
    if (f.value.prov && c.prov !== f.value.prov) return false
    if (f.value.proposta && !(propostePerCliente.value[c.id] || []).some((p) => p.servizio === f.value.proposta)) return false
    return true
  })
  const { campo, verso } = ordine.value
  if (campo === 'fatturato') {
    return l.sort((a, b) => ((fattPerCliente.value[a.id] || 0) - (fattPerCliente.value[b.id] || 0)) * verso)
  }
  return l.sort((a, b) => String(a[campo] ?? '').localeCompare(String(b[campo] ?? ''), 'it', { numeric: true }) * verso)
})

function ordina(campo) {
  const iniziale = campo === 'fatturato' ? -1 : 1
  ordine.value = { campo, verso: ordine.value.campo === campo ? -ordine.value.verso : iniziale }
}
function azzera() {
  f.value = { cerca: '', settore: '', priorita: '', stato: '', prov: '', proposta: '' }
}

const nuovoNome = ref(null)
const nuovaProv = ref('Open Informatica')
function apriNuovo() {
  nuovoNome.value = ''
  nuovaProv.value = stato.provenienza === 'Tutti' ? 'Open Informatica' : stato.provenienza
}
async function creaNuovo() {
  if (!nuovoNome.value?.trim()) return
  const c = await salva('clienti', { ragione_sociale: nuovoNome.value.trim(), provenienza: nuovaProv.value,
    stato: 'Prospect', priorita: 'Media', tipo: 'Azienda' })
  nuovoNome.value = null
  router.push('/clienti/' + c.id)
}

// esportazione: i clienti mostrati, con i filtri attivi
const fogliExcel = () => [{ nome: 'Clienti', righe: filtrati.value.map((c) => ({ Codice: c.codice, 'Ragione sociale': c.ragione_sociale,
  Provenienza: c.provenienza, 'Cod. Open': c.cod_open, 'Cod. Man': c.cod_man, Tipo: c.tipo, Settore: c.settore, Priorità: c.priorita, Stato: c.stato,
  Città: c.citta, Prov: c.prov, Indirizzo: c.indirizzo, CAP: c.cap, 'P.IVA / C.F.': c.piva, Email: c.email, Telefono: c.telefono,
  Referente: c.referente, 'Servizi attuali': c.servizi_attuali, 'Ultima fattura': c.ultima_fattura,
  ['Fatturato ' + (annoCorrente - 2) + '-' + annoCorrente]: Math.round(fattPerCliente.value[c.id] || 0),
  'Prossima azione': c.prossima_azione, 'Data prossima azione': c.data_prossima_azione,
  Proposte: (propostePerCliente.value[c.id] || []).map((p) => p.servizio + (p.stato && p.stato !== 'Da proporre' ? ' (' + p.stato + ')' : '')).join(', '),
  Note: c.note })) }]
const classeGiorni = (d) => { const g = giorniDa(d); return g === null ? '' : g < 0 ? 'rosso' : g <= 7 ? 'arancio' : '' }
</script>

<template>
  <div class="intestazione">
    <h1>Clienti</h1>
    <span class="muto">{{ filtrati.length }} di {{ clientiVisibili.length }}</span>
    <div class="destra">
      <BottoneExcel nome="Clienti" :fogli="fogliExcel" />
      <button class="primario" @click="apriNuovo">Nuovo cliente</button>
    </div>
  </div>
  <div class="filtri">
    <input v-model="f.cerca" placeholder="Cerca nome, città, P.IVA, email…" style="min-width:260px" />
    <select v-model="f.settore"><option value="">Tutti i settori</option><option v-for="s in settori" :key="s">{{ s }}</option></select>
    <select v-model="f.priorita"><option value="">Ogni priorità</option><option v-for="p in PRIORITA" :key="p">{{ p }}</option></select>
    <select v-model="f.stato"><option value="">Ogni stato</option><option v-for="s in STATI_CLIENTE" :key="s">{{ s }}</option></select>
    <select v-model="f.prov"><option value="">Ogni provincia</option><option v-for="p in province" :key="p">{{ p }}</option></select>
    <select v-model="f.proposta" style="max-width:260px"><option value="">Qualsiasi proposta</option><option v-for="s in serviziProposti" :key="s">{{ s }}</option></select>
    <button class="piccolo" @click="azzera">Azzera filtri</button>
  </div>
  <div class="tabella-box">
    <table>
      <thead>
        <tr>
          <th class="ordina" @click="ordina('ragione_sociale')">Ragione sociale</th>
          <th class="ordina" @click="ordina('provenienza')">Provenienza</th>
          <th class="ordina" @click="ordina('settore')">Settore</th>
          <th class="ordina" @click="ordina('priorita')">Priorità</th>
          <th class="ordina" @click="ordina('stato')">Stato</th>
          <th class="ordina" @click="ordina('citta')">Città</th>
          <th class="ordina" @click="ordina('fatturato')" :title="'Fatturato ' + (annoCorrente - 2) + '-' + annoCorrente">Fatturato 3 anni</th>
          <th>Cosa proporgli</th>
          <th class="ordina" @click="ordina('data_prossima_azione')">Prossima azione</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="c in filtrati" :key="c.id" class="cliccabile" @click="router.push('/clienti/' + c.id)">
          <td><strong>{{ c.ragione_sociale }}</strong><br /><span class="muto">{{ c.codice }}</span></td>
          <td><Provenienza :valore="c.provenienza" /></td>
          <td>{{ c.settore }}</td>
          <td>{{ c.priorita }}</td>
          <td>{{ c.stato }}</td>
          <td>{{ c.citta }}<span v-if="c.prov" class="muto"> ({{ c.prov }})</span></td>
          <td style="white-space:nowrap">{{ euro(fattPerCliente[c.id]) }}</td>
          <td><span v-for="p in (propostePerCliente[c.id] || []).slice(0, 3)" :key="p.id" class="badge" style="margin:1px;display:inline-block">{{ p.servizio }}</span></td>
          <td><span v-if="c.data_prossima_azione" class="badge" :class="classeGiorni(c.data_prossima_azione)">{{ dataIt(c.data_prossima_azione) }}</span> {{ c.prossima_azione }}</td>
        </tr>
      </tbody>
    </table>
  </div>
  <Finestra v-if="nuovoNome !== null" titolo="Nuovo cliente" @chiudi="nuovoNome = null">
    <form class="modulo" @submit.prevent="creaNuovo">
      <label class="largo">Ragione sociale <input v-model="nuovoNome" required autofocus /></label>
      <label>Provenienza <select v-model="nuovaProv"><option v-for="p in PROVENIENZE" :key="p" :value="p">{{ ETICHETTA_PROVENIENZA[p] }}</option></select></label>
      <div class="azioni largo" style="grid-column:1/-1"><button type="button" @click="nuovoNome = null">Annulla</button><button class="primario">Crea e apri scheda</button></div>
    </form>
  </Finestra>
</template>
