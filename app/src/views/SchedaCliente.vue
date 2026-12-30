<script setup>
import ControlloFattura from '../components/ControlloFattura.vue'
import ModuloAzioneFatta from '../components/ModuloAzioneFatta.vue'
import BottoneExcel from '../components/BottoneExcel.vue'
import { righe as righeTabella } from '../lib/dati.js'
import { ref, computed, watch } from 'vue'
import { useRouter } from 'vue-router'
import { cliente, perCliente, salva, elimina, catalogoAttivo } from '../lib/dati.js'
import { PROVENIENZE, ETICHETTA_PROVENIENZA, TIPI_CLIENTE, PRIORITA, STATI_CLIENTE, STATI_PROPOSTA, FASI_APERTE,
  TIPI_ATTIVITA, dataIt, euro, giorniDa, oggi } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import ModuloTrattativa from '../components/ModuloTrattativa.vue'
import ModuloScadenza from '../components/ModuloScadenza.vue'
import ModuloCommessa from '../components/ModuloCommessa.vue'
import ModuloPreventivo from '../components/ModuloPreventivo.vue'
import { contaPerCliente } from '../lib/cassaforte.js'
import UnisciCliente from '../components/UnisciCliente.vue'

const props = defineProps({ id: String })
const router = useRouter()
const c = computed(() => cliente(props.id))
const modulo = ref(null)
const modificato = ref(false)
watch(c, (v) => {
  if (v && !modificato.value) modulo.value = { ...v }
}, { immediate: true })
function segna() { modificato.value = true }
async function salvaAnagrafica() {
  await salva('clienti', modulo.value)
  modificato.value = false
  modulo.value = { ...c.value }
}
function annulla() {
  modificato.value = false
  modulo.value = { ...c.value }
}
async function eliminaCliente() {
  if (!confirm(`Eliminare ${c.value.ragione_sociale} con proposte, trattative, scadenze e attività?`)) return
  await elimina('clienti', props.id)
  router.push('/clienti')
}

// --- cosa proporgli
const ordinePer = (a, b) => (a.ordine ?? 99) - (b.ordine ?? 99)
const proposte = computed(() => perCliente('proposte', props.id).sort(ordinePer))
const nuovaProposta = ref('')
const catalogo = computed(() => catalogoAttivo())
const nonProposti = computed(() => catalogo.value.filter((s) => !proposte.value.some((p) => p.servizio === s.servizio)))
async function aggiungiProposta() {
  const s = nuovaProposta.value.trim()
  if (!s) return
  await salva('proposte', { cliente_id: props.id, servizio: s, stato: 'Da proporre',
    ordine: Math.max(0, ...proposte.value.map((p) => p.ordine || 0)) + 1 })
  nuovaProposta.value = ''
}
async function sposta(p, d) {
  const l = proposte.value
  const i = l.indexOf(p)
  const altro = l[i + d]
  if (!altro) return
  await salva('proposte', { id: p.id, ordine: altro.ordine ?? i + d + 1 })
  await salva('proposte', { id: altro.id, ordine: p.ordine ?? i + 1 })
}
async function apriTrattativaDa(p) {
  await salva('proposte', { id: p.id, stato: 'Proposta' })
  modTrattativa.value = { cliente_id: props.id, servizio: p.servizio, fase: 'Da contattare', data_apertura: oggi() }
}
const descrizione = (s) => catalogo.value.find((x) => x.servizio === s)

// --- trattative, scadenze, attività
const trattative = computed(() => perCliente('trattative', props.id).sort((a, b) => String(b.data_apertura).localeCompare(String(a.data_apertura))))
const scadenze = computed(() => perCliente('scadenze', props.id).sort((a, b) => String(a.data_scadenza).localeCompare(String(b.data_scadenza))))
const attivita = computed(() => perCliente('attivita', props.id).sort((a, b) => String(b.data).localeCompare(String(a.data)) || b.updated_at - a.updated_at))
const commesse = computed(() => perCliente('commesse', props.id).sort((a, b) => (a.stato === 'Attiva' ? 0 : 1) - (b.stato === 'Attiva' ? 0 : 1) || String(b.data).localeCompare(String(a.data))))
const preventivi = computed(() => perCliente('preventivi', props.id).sort((a, b) => String(b.data).localeCompare(String(a.data))))
const canoneAnnuo = computed(() => commesse.value.filter((c) => c.tipo === 'Canone' && c.stato === 'Attiva').reduce((s, c) => s + (Number(c.importo_annuo) || 0), 0))
const modCommessa = ref(null)
const azioneAperta = ref(null)
const apriAzione = (tabella, r, testo) => { azioneAperta.value = { tabella, id: r.id, cliente_id: props.id, testo, data: r.data_prossima_azione } }
const modPreventivo = ref(null)
const unisci = ref(false)
const nuovoPrev = (servizio) => router.push({ path: '/preventivi/nuovo', query: { cliente: props.id, ...(servizio ? { servizio } : {}) } })
const apriPrev = (p) => (p.dati ? router.push('/preventivi/' + p.id) : (modPreventivo.value = p))
const modTrattativa = ref(null)
const modScadenza = ref(null)
const nuovaAttivita = ref({ tipo: 'Telefonata', data: oggi(), testo: '' })
async function aggiungiAttivita() {
  if (!nuovaAttivita.value.testo.trim()) return
  await salva('attivita', { ...nuovaAttivita.value, cliente_id: props.id })
  nuovaAttivita.value = { tipo: nuovaAttivita.value.tipo, data: oggi(), testo: '' }
}
async function eliminaAttivita(a) {
  if (confirm('Eliminare questa voce del diario?')) await elimina('attivita', a.id)
}
const aperte = computed(() => trattative.value.filter((t) => FASI_APERTE.includes(t.fase)))
const canoneAttivo = computed(() => trattative.value.filter((t) => t.fase === 'Vinto').reduce((s, t) => s + (Number(t.canone_mensile) || 0), 0))
const classeGiorni = (d) => { const g = giorniDa(d); return g === null ? '' : g < 0 ? 'rosso' : g <= 30 ? 'arancio' : '' }
const fatturato = computed(() => perCliente('fatturato', props.id).sort((a, b) => b.anno - a.anno || a.fonte.localeCompare(b.fonte)))
const classeStato = { Accettata: 'verde', Rifiutata: 'rosso', Proposta: 'arancio' }
// esportazione completa della scheda
const fogliExcel = () => {
  const x = c.value
  const fatt = perCliente('fatture', props.id).sort((a, b) => String(b.data).localeCompare(String(a.data)))
  const idF = new Map(fatt.map((f) => [f.id, f]))
  const etichette = { ragione_sociale: 'Ragione sociale', provenienza: 'Provenienza', codice: 'Codice', cod_open: 'Cod. Open', cod_man: 'Cod. Man',
    tipo: 'Tipo', settore: 'Settore', priorita: 'Priorità', stato: 'Stato', citta: 'Città', prov: 'Prov', cap: 'CAP', indirizzo: 'Indirizzo',
    piva: 'P.IVA / C.F.', email: 'Email', telefono: 'Telefono', referente: 'Referente', postazioni: 'Postazioni', servizi_attuali: 'Servizi attuali',
    prossima_azione: 'Prossima azione', data_prossima_azione: 'Data prossima azione', ultima_fattura: 'Ultima fattura', note: 'Note' }
  return [
    { nome: 'Anagrafica', righe: Object.entries(etichette).map(([k, e]) => ({ Campo: e, Valore: x[k] ?? '' })) },
    { nome: 'Proposte', righe: perCliente('proposte', props.id).map((p) => ({ Servizio: p.servizio, Stato: p.stato, Ordine: p.ordine, Motivo: p.motivo })) },
    { nome: 'Fatturato per anno', righe: fatturato.value.map((f) => ({ Anno: f.anno, Fonte: f.fonte, Importo: Number(f.importo) || 0 })) },
    { nome: 'Fatture', righe: fatt.map((f) => ({ Data: f.data, Numero: f.numero, Azienda: f.fonte, Imponibile: Number(f.imponibile) || 0,
      Totale: Number(f.totale) || 0, Pagata: f.pagata ? 'Sì' : 'No', 'Da pagare': Number(f.da_pagare) || 0 })) },
    { nome: 'Righe fatture', righe: righeTabella('fatture_linee').filter((l) => idF.has(l.fattura_id))
      .sort((a, b) => String(idF.get(b.fattura_id).data).localeCompare(String(idF.get(a.fattura_id).data)))
      .map((l) => ({ Data: idF.get(l.fattura_id).data, Fattura: idF.get(l.fattura_id).numero, Voce: l.titolo, Categoria: l.categoria,
        Quantità: Number(l.quantita) || null, Imponibile: Number(l.imponibile) || 0 })) },
    { nome: 'Commesse e canoni', righe: commesse.value.map((m) => ({ Azienda: m.fonte, Tipo: m.tipo, Stato: m.stato, Numero: m.numero, Data: m.data,
      Titolo: m.titolo, 'Importo annuo': Number(m.importo_annuo) || null, 'Prossimo rinnovo': m.data_rinnovo, 'Ultima fattura': m.ultima_fattura, Note: m.note })) },
    { nome: 'Preventivi', righe: preventivi.value.map((p) => ({ Azienda: p.fonte, Numero: p.numero, Data: p.data, Descrizione: p.descrizione,
      Stato: p.stato, Totale: Number(p.totale) || 0 })) },
    { nome: 'Trattative', righe: trattative.value.map((t) => ({ Servizio: t.servizio, Fase: t.fase, 'Una tantum': Number(t.valore_una_tantum) || 0,
      'Canone mensile': Number(t.canone_mensile) || 0, Apertura: t.data_apertura, 'Prossima azione': t.prossima_azione, Note: t.note })) },
    { nome: 'Scadenze', righe: scadenze.value.map((s) => ({ Tipo: s.tipo, Descrizione: s.descrizione, Scadenza: s.data_scadenza, Stato: s.stato, Note: s.note })) },
    { nome: 'Diario', righe: attivita.value.map((a) => ({ Data: a.data, Tipo: a.tipo, Testo: a.testo })) },
  ]
}
</script>

<template>
  <div v-if="!c" class="riquadro">Cliente non trovato. <router-link to="/clienti">Torna all'elenco</router-link></div>
  <template v-else>
    <div class="intestazione">
      <router-link to="/clienti">← Clienti</router-link>
      <h1>{{ c.ragione_sociale }}</h1>
      <Provenienza :valore="c.provenienza" />
      <select :value="c.stato || ''" class="badge" title="Stato del cliente: lo decidi tu, le importazioni non lo cambiano" @change="salva('clienti', { id: c.id, stato: $event.target.value || null })">
        <option value="">Stato non indicato</option><option v-for="s in STATI_CLIENTE" :key="s">{{ s }}</option>
      </select>
      <router-link :to="{ path: '/cassaforte', query: { cliente: id } }" class="badge">Credenziali: {{ contaPerCliente(id) }}</router-link>
      <div class="destra"><BottoneExcel :nome="'Scheda ' + c.ragione_sociale" :fogli="fogliExcel" /> <button @click="nuovoPrev()">Prepara preventivo</button> <button @click="unisci = true">Unisci a un altro…</button> <button class="pericolo" @click="eliminaCliente">Elimina cliente</button></div>
    </div>

    <div class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:16px">
      <div class="kpi"><div class="etichetta">Trattative aperte</div><div class="valore">{{ aperte.length }}</div></div>
      <div class="kpi"><div class="etichetta">Valore aperto</div><div class="valore">{{ euro(aperte.reduce((s, t) => s + (Number(t.valore_una_tantum) || 0), 0)) }}</div></div>
      <div class="kpi"><div class="etichetta">Canoni attivi/anno</div><div class="valore">{{ euro(canoneAnnuo + canoneAttivo * 12) }}</div></div>
      <div v-for="f in fatturato.slice(0, 3)" :key="f.id" class="kpi"><div class="etichetta">Fatturato {{ f.fonte }} {{ f.anno }}</div><div class="valore">{{ euro(f.importo) }}</div></div>
      <div v-if="c.ultima_fattura" class="kpi"><div class="etichetta">Ultima fattura</div><div class="valore" style="font-size:20px">{{ dataIt(c.ultima_fattura) }}</div></div>
      <div class="kpi"><div class="etichetta">Scadenze entro 90 gg</div><div class="valore">{{ scadenze.filter((s) => { const g = giorniDa(s.data_scadenza); return g !== null && g >= 0 && g <= 90 }).length }}</div></div>
    </div>

    <div v-if="c.data_prossima_azione || aperte.some((t) => t.data_prossima_azione)" class="riquadro">
      <h2>Prossime azioni</h2>
      <table>
        <tr v-if="c.data_prossima_azione">
          <td style="width:110px"><span class="badge" :class="classeGiorni(c.data_prossima_azione)">{{ dataIt(c.data_prossima_azione) }}</span></td>
          <td>{{ c.prossima_azione || 'Azione' }} <ControlloFattura :cliente-id="c.id" :testo="c.prossima_azione" :data="c.data_prossima_azione" /></td>
          <td style="width:1%"><button class="piccolo" @click="apriAzione('clienti', c, c.prossima_azione || 'Azione')">Fatto / Inviato</button></td>
        </tr>
        <tr v-for="t in aperte.filter((x) => x.data_prossima_azione)" :key="t.id">
          <td><span class="badge" :class="classeGiorni(t.data_prossima_azione)">{{ dataIt(t.data_prossima_azione) }}</span></td>
          <td>{{ t.prossima_azione || 'Azione' }} <span class="muto">({{ t.servizio || 'trattativa' }})</span>
            <ControlloFattura :cliente-id="c.id" :testo="(t.prossima_azione || '') + ' ' + (t.servizio || '')" :data="t.data_prossima_azione" /></td>
          <td><button class="piccolo" @click="apriAzione('trattative', t, `${t.prossima_azione || 'Azione'} (${t.servizio || 'trattativa'})`)">Fatto / Inviato</button></td>
        </tr>
      </table>
    </div>

    <div class="griglia" style="grid-template-columns:minmax(0,1.3fr) minmax(0,1fr)">
      <div class="riquadro">
        <h2>Anagrafica</h2>
        <form v-if="modulo" class="modulo" @input="segna" @change="segna" @submit.prevent="salvaAnagrafica">
          <label class="largo">Ragione sociale <input v-model="modulo.ragione_sociale" required /></label>
          <label>Provenienza <select v-model="modulo.provenienza"><option v-for="p in PROVENIENZE" :key="p" :value="p">{{ ETICHETTA_PROVENIENZA[p] }}</option></select></label>
          <label>Tipo <select v-model="modulo.tipo"><option :value="null"></option><option v-for="t in TIPI_CLIENTE" :key="t">{{ t }}</option></select></label>
          <label>Settore <input v-model="modulo.settore" /></label>
          <label>Priorità <select v-model="modulo.priorita"><option :value="null"></option><option v-for="p in PRIORITA" :key="p">{{ p }}</option></select></label>
          <label>Stato <select v-model="modulo.stato"><option :value="null"></option><option v-for="s in STATI_CLIENTE" :key="s">{{ s }}</option></select></label>
          <label>Postazioni PC <input v-model="modulo.postazioni" type="number" min="0" /></label>
          <label>Referente <input v-model="modulo.referente" /></label>
          <label>Email <input v-model="modulo.email" type="email" /></label>
          <label>Telefono <input v-model="modulo.telefono" /></label>
          <label>Partita IVA <input v-model="modulo.piva" /></label>
          <label class="largo">Indirizzo <input v-model="modulo.indirizzo" /></label>
          <label>Città <input v-model="modulo.citta" /></label>
          <label>Prov. <input v-model="modulo.prov" maxlength="5" /></label>
          <label>CAP <input v-model="modulo.cap" maxlength="10" /></label>
          <label>Codice <input v-model="modulo.codice" /></label>
          <label>Cod. Open <input v-model="modulo.cod_open" /></label>
          <label>Cod. Man Evotech <input v-model="modulo.cod_man" /></label>
          <label class="largo">Servizi attuali (cosa ha già) <textarea v-model="modulo.servizi_attuali" placeholder="Es. 8 PC, server Windows 2016, backup su NAS, posta su Aruba"></textarea></label>
          <label>Prossima azione <input v-model="modulo.prossima_azione" /></label>
          <label>Data prossima azione <input v-model="modulo.data_prossima_azione" type="date" /></label>
          <label class="largo">Note <textarea v-model="modulo.note"></textarea></label>
          <div class="azioni" style="grid-column:1/-1">
            <span v-if="modificato" class="muto" style="margin-right:auto">Modifiche non salvate</span>
            <button type="button" :disabled="!modificato" @click="annulla">Annulla</button>
            <button class="primario" :disabled="!modificato">Salva anagrafica</button>
          </div>
        </form>
      </div>

      <div>
        <div class="riquadro">
          <h2>Cosa proporgli</h2>
          <p v-if="!proposte.length" class="muto">Nessuna proposta. Aggiungine una dal catalogo.</p>
          <ul class="lista-proposte">
            <li v-for="(p, i) in proposte" :key="p.id">
              <span class="muto">{{ i + 1 }}.</span>
              <span class="nome" :title="descrizione(p.servizio)?.descrizione">{{ p.servizio }}
                <br v-if="descrizione(p.servizio)" /><span v-if="descrizione(p.servizio)" class="muto">{{ descrizione(p.servizio).prezzo }}</span>
                <br v-if="p.motivo" /><span v-if="p.motivo" class="motivo">{{ p.motivo }}</span>
              </span>
              <select :value="p.stato" :class="'badge ' + (classeStato[p.stato] || '')" @change="salva('proposte', { id: p.id, stato: $event.target.value })">
                <option v-for="s in STATI_PROPOSTA" :key="s">{{ s }}</option>
              </select>
              <button class="piccolo" title="Su" :disabled="i === 0" @click="sposta(p, -1)">↑</button>
              <button class="piccolo" title="Giù" :disabled="i === proposte.length - 1" @click="sposta(p, 1)">↓</button>
              <button class="piccolo" title="Apri una trattativa" @click="apriTrattativaDa(p)">Trattativa</button>
              <button class="piccolo" title="Prepara un preventivo già compilato con cliente e servizio" @click="nuovoPrev(p.servizio)">Preventivo</button>
              <button class="piccolo pericolo" title="Togli" @click="elimina('proposte', p.id)">×</button>
            </li>
          </ul>
          <form class="filtri" style="margin:12px 0 0" @submit.prevent="aggiungiProposta">
            <input v-model="nuovaProposta" list="servizi-non-proposti" placeholder="Servizio dal catalogo o testo libero" style="flex:1" />
            <datalist id="servizi-non-proposti"><option v-for="s in nonProposti" :key="s.id" :value="s.servizio">{{ s.linea }}</option></datalist>
            <button class="primario">Aggiungi</button>
          </form>
        </div>

        <div class="riquadro">
          <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Trattative</h2><div class="destra"><button class="piccolo" @click="modTrattativa = { cliente_id: id }">Nuova</button></div></div>
          <p v-if="!trattative.length" class="muto">Nessuna trattativa.</p>
          <table v-else>
            <tr v-for="t in trattative" :key="t.id" class="cliccabile" @click="modTrattativa = t">
              <td>{{ t.servizio }}<br /><span class="muto">{{ dataIt(t.data_apertura) }}</span></td>
              <td><span class="badge" :class="{ verde: t.fase === 'Vinto', rosso: t.fase === 'Perso' }">{{ t.fase }}</span></td>
              <td>{{ euro(t.valore_una_tantum) }}<br /><span v-if="t.canone_mensile" class="muto">{{ euro(t.canone_mensile) }}/mese</span></td>
            </tr>
          </table>
        </div>

        <div class="riquadro">
          <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Scadenze</h2><div class="destra"><button class="piccolo" @click="modScadenza = { cliente_id: id }">Nuova</button></div></div>
          <p v-if="!scadenze.length" class="muto">Nessuna scadenza.</p>
          <table v-else>
            <tr v-for="s in scadenze" :key="s.id" class="cliccabile" @click="modScadenza = s">
              <td><span class="badge" :class="classeGiorni(s.data_scadenza)">{{ dataIt(s.data_scadenza) }}</span></td>
              <td>{{ s.tipo }}<br /><span class="muto">{{ s.descrizione }}</span></td>
              <td>{{ s.stato }}</td>
            </tr>
          </table>
        </div>
      </div>
    </div>

    <div class="griglia">
      <div class="riquadro">
        <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Commesse e canoni</h2><div class="destra"><button class="piccolo" @click="modCommessa = { cliente_id: id }">Nuova</button></div></div>
        <p v-if="!commesse.length" class="muto">Nessuna commessa.</p>
        <table v-else>
          <tr v-for="m in commesse" :key="m.id" class="cliccabile" @click="modCommessa = m">
            <td>{{ m.titolo }}<br /><span class="muto">{{ m.numero }} · {{ dataIt(m.data) }} · {{ m.fonte }}</span></td>
            <td>{{ m.tipo }}</td>
            <td><span class="badge" :class="{ verde: m.stato === 'Attiva' }">{{ m.stato }}</span></td>
            <td style="white-space:nowrap">{{ m.importo_annuo ? euro(m.importo_annuo) + '/anno' : '' }}<br /><span v-if="m.data_rinnovo" class="muto">rinnovo {{ dataIt(m.data_rinnovo) }}</span></td>
          </tr>
        </table>
      </div>
      <div class="riquadro">
        <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Preventivi</h2><div class="destra"><button class="piccolo" @click="nuovoPrev()">Nuovo</button></div></div>
        <p v-if="!preventivi.length" class="muto">Nessun preventivo.</p>
        <table v-else>
          <tr v-for="p in preventivi" :key="p.id" class="cliccabile" @click="apriPrev(p)">
            <td>{{ dataIt(p.data) }}</td>
            <td>{{ p.descrizione }}<br /><span class="muto">n. {{ p.numero }} · {{ p.fonte }}</span></td>
            <td><span class="badge">{{ p.stato }}</span></td>
            <td style="white-space:nowrap">{{ euro(p.totale) }}</td>
          </tr>
        </table>
      </div>
    </div>

    <div class="riquadro">
      <h2>Diario attività</h2>
      <form class="filtri" @submit.prevent="aggiungiAttivita">
        <select v-model="nuovaAttivita.tipo"><option v-for="t in TIPI_ATTIVITA" :key="t">{{ t }}</option></select>
        <input v-model="nuovaAttivita.data" type="date" />
        <input v-model="nuovaAttivita.testo" placeholder="Cosa è successo, cosa vi siete detti…" style="flex:1;min-width:240px" />
        <button class="primario">Aggiungi</button>
      </form>
      <table v-if="attivita.length">
        <tr v-for="a in attivita" :key="a.id">
          <td style="width:110px">{{ dataIt(a.data) }}</td>
          <td style="width:110px"><span class="badge">{{ a.tipo }}</span></td>
          <td style="white-space:pre-wrap">{{ a.testo }}</td>
          <td style="width:40px"><button class="piccolo pericolo" @click="eliminaAttivita(a)">×</button></td>
        </tr>
      </table>
    </div>

    <ModuloTrattativa v-if="modTrattativa" :riga="modTrattativa" cliente-fisso @chiudi="modTrattativa = null" />
    <ModuloCommessa v-if="modCommessa" :riga="modCommessa" cliente-fisso @chiudi="modCommessa = null" />
    <ModuloPreventivo v-if="modPreventivo" :riga="modPreventivo" cliente-fisso @chiudi="modPreventivo = null" />
    <UnisciCliente v-if="unisci" :cliente="c" @chiudi="unisci = false" />
    <ModuloAzioneFatta v-if="azioneAperta" :azione="azioneAperta" @chiudi="azioneAperta = null" />
    <ModuloScadenza v-if="modScadenza" :riga="modScadenza" cliente-fisso @chiudi="modScadenza = null" />
  </template>
</template>
