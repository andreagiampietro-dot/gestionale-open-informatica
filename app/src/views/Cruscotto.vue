<script setup>
import { avvisoBackup } from '../lib/backup.js'
import ControlloFattura from '../components/ControlloFattura.vue'
import ModuloAzioneFatta from '../components/ModuloAzioneFatta.vue'
import { ref } from 'vue'
import { impostazione } from '../lib/dati.js'
import { desktop } from '../lib/piattaforma.js'
import { computed } from 'vue'
import { stato, righe, clientiVisibili, cliente, passaFiltroProvenienza, passaFiltroFonte } from '../lib/dati.js'
import { FASI_APERTE, PREVENTIVI_APERTI, giorniDa, dataIt, euro, oggi } from '../lib/costanti.js'
import Provenienza from '../components/Provenienza.vue'
import { ricorrenzeVisibili } from '../lib/ricorrenze.js'

const visibile = (r) => {
  const c = cliente(r.cliente_id)
  return c && passaFiltroProvenienza(c.provenienza)
}
const trattative = computed(() => righe('trattative').filter(visibile))
const aperte = computed(() => trattative.value.filter((t) => FASI_APERTE.includes(t.fase)))
const vinte = computed(() => trattative.value.filter((t) => t.fase === 'Vinto'))
const scadenze = computed(() => righe('scadenze').filter(visibile)
  .filter((s) => !['Rinnovato', 'Chiuso'].includes(s.stato) && s.data_scadenza && giorniDa(s.data_scadenza) <= 90)
  .sort((a, b) => a.data_scadenza.localeCompare(b.data_scadenza)))

const documentoVisibile = (r) => cliente(r.cliente_id) && passaFiltroFonte(r.fonte, r.cliente_id)
const canoni = computed(() => righe('commesse').filter(documentoVisibile).filter((c) => c.tipo === 'Canone' && c.stato === 'Attiva'))
const preventiviAperti = computed(() => righe('preventivi').filter(documentoVisibile).filter((p) => PREVENTIVI_APERTI.includes(p.stato)))
const rinnovi = computed(() => canoni.value.filter((c) => c.data_rinnovo && giorniDa(c.data_rinnovo) <= 60)
  .sort((a, b) => a.data_rinnovo.localeCompare(b.data_rinnovo)))
const somma = (l, k) => l.reduce((t, r) => t + (Number(r[k]) || 0), 0)
// entrate ricorrenti: voci rilevate dalle fatture (stesso calcolo della pagina Ricorrenti)
const ricorrentiAttive = computed(() => ricorrenzeVisibili.value.filter((r) => r.stato === 'Attiva'))
const ricorrentiPerAzienda = computed(() => stato.provenienza !== 'Tutti' ? '' : ['Open Informatica', 'Man Evotech']
  .map((az) => (az === 'Open Informatica' ? 'Open ' : 'Man ') + euro(somma(ricorrentiAttive.value.filter((r) => r.fonte === az), 'annuo'))).join(' · '))

const perGruppo = (campo) => computed(() => {
  const m = {}
  for (const c of clientiVisibili.value) {
    const k = c[campo] || '(vuoto)'
    m[k] = (m[k] || 0) + 1
  }
  const l = Object.entries(m).sort((a, b) => b[1] - a[1])
  const max = Math.max(1, ...l.map((x) => x[1]))
  return l.slice(0, 12).map(([k, n]) => ({ k, n, pct: (n / max) * 100 }))
})
const perProvenienza = perGruppo('provenienza')
const perSettore = perGruppo('settore')
const perStato = perGruppo('stato')

const perFase = computed(() => FASI_APERTE.map((f) => {
  const l = aperte.value.filter((t) => t.fase === f)
  return { f, n: l.length, valore: somma(l, 'valore_una_tantum'), canone: somma(l, 'canone_mensile') }
}))

// prossime azioni: da clienti e trattative, scadute o entro 14 giorni
const azioni = computed(() => {
  const l = []
  for (const c of clientiVisibili.value) {
    if (c.data_prossima_azione && giorniDa(c.data_prossima_azione) <= 14) {
      l.push({ data: c.data_prossima_azione, testo: c.prossima_azione || 'Azione', cliente: c, tabella: 'clienti', id: c.id, cliente_id: c.id })
    }
  }
  for (const t of aperte.value) {
    if (t.data_prossima_azione && giorniDa(t.data_prossima_azione) <= 14) {
      l.push({ data: t.data_prossima_azione, testo: `${t.prossima_azione || 'Azione'} (${t.servizio || 'trattativa'})`, cliente: cliente(t.cliente_id), tabella: 'trattative', id: t.id, cliente_id: t.cliente_id })
    }
  }
  return l.sort((a, b) => a.data.localeCompare(b.data)).slice(0, 30)
})
const azioneAperta = ref(null)
// promemoria: importare il backup di Easyfatt almeno una volta al mese
const easyfatt = computed(() => {
  let v = null
  try { v = JSON.parse(impostazione('ultimo_import_easyfatt') || 'null') } catch { v = null }
  const giorni = v?.il ? -giorniDa(v.il) : null
  return { ...v, giorni, scaduto: giorni === null || giorni > 31 }
})
const classeGiorni = (d) => { const g = giorniDa(d); return g < 0 ? 'rosso' : g <= 7 ? 'arancio' : '' }
</script>

<template>
  <div v-if="desktop && avvisoBackup?.livello === 'rosso'" class="riquadro" style="border-left:4px solid var(--rosso);margin-bottom:16px">
    <strong>Backup:</strong> {{ avvisoBackup.testo }} <router-link to="/backup">Vai a Backup</router-link>
  </div>
  <div v-if="easyfatt.scaduto" class="riquadro" style="border-left:4px solid var(--rosso);margin-bottom:16px">
    <strong>Importa il nuovo backup di Danea Easyfatt.</strong>
    <span v-if="easyfatt.il"> L'ultima importazione è del {{ dataIt(easyfatt.il) }} ({{ easyfatt.giorni }} giorni fa), con documenti fino al {{ dataIt(easyfatt.dati_al) }}.</span>
    <span v-else> Non risulta ancora nessuna importazione registrata.</span>
    Fatture, canoni e controlli sulle scadenze di Open Informatica si aggiornano solo così.
    <router-link v-if="desktop" to="/impostazioni">Vai a Impostazioni</router-link><span v-else class="muto"> Si fa dall'app Windows.</span>
  </div>
  <h1>Cruscotto <span class="muto" style="font-size:13px;font-weight:400">{{ stato.provenienza === 'Tutti' ? 'tutti i clienti' : stato.provenienza }} · {{ dataIt(oggi()) }}</span></h1>
  <div class="griglia" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-bottom:16px">
    <div class="kpi"><div class="etichetta">Clienti</div><div class="valore">{{ clientiVisibili.length }}</div></div>
    <router-link to="/ricorrenti" class="kpi" style="color:inherit;text-decoration:none"><div class="etichetta">Entrate ricorrenti annue</div><div class="valore">{{ euro(somma(ricorrentiAttive, 'annuo')) }}</div><div class="muto">{{ ricorrentiAttive.length }} voci attive dalle fatture</div><div v-if="ricorrentiPerAzienda" class="muto">{{ ricorrentiPerAzienda }}</div></router-link>
    <router-link to="/preventivi" class="kpi" style="color:inherit;text-decoration:none"><div class="etichetta">Preventivi aperti</div><div class="valore">{{ euro(somma(preventiviAperti, 'totale')) }}</div><div class="muto">{{ preventiviAperti.length }} preventivi</div></router-link>
    <div class="kpi"><div class="etichetta">Trattative aperte</div><div class="valore">{{ aperte.length }}</div></div>
    <div class="kpi"><div class="etichetta">Valore aperto una tantum</div><div class="valore">{{ euro(somma(aperte, 'valore_una_tantum')) }}</div></div>
    <div class="kpi"><div class="etichetta">Canoni mensili acquisiti</div><div class="valore">{{ euro(somma(vinte, 'canone_mensile')) }}</div></div>
    <div class="kpi"><div class="etichetta">Scadenze entro 90 giorni</div><div class="valore">{{ scadenze.length }}</div></div>
  </div>

  <div class="griglia">
    <div class="riquadro" style="grid-column:span 2">
      <h2>Prossime azioni (entro 14 giorni)</h2>
      <p v-if="!azioni.length" class="muto">Nessuna azione in programma.</p>
      <table v-else>
        <tr v-for="(a, i) in azioni" :key="i">
          <td><span class="badge" :class="classeGiorni(a.data)">{{ dataIt(a.data) }}</span></td>
          <td><router-link :to="'/clienti/' + a.cliente.id">{{ a.cliente.ragione_sociale }}</router-link><br /><span class="muto">{{ a.testo }}</span>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:4px">
              <button class="piccolo" title="Registra nel diario e togli dalle prossime azioni" @click="azioneAperta = a">Fatto / Inviato</button>
              <ControlloFattura :cliente-id="a.cliente_id" :testo="a.testo" :data="a.data" /></div></td>
        </tr>
      </table>
    </div>
    <div class="riquadro">
      <h2>Trattative aperte per fase</h2>
      <table>
        <tr><th>Fase</th><th>N.</th><th>Una tantum</th><th>Canone/mese</th></tr>
        <tr v-for="r in perFase" :key="r.f"><td>{{ r.f }}</td><td>{{ r.n }}</td><td>{{ euro(r.valore) }}</td><td>{{ euro(r.canone) }}</td></tr>
      </table>
    </div>
    <div class="riquadro">
      <h2>Rinnovi canoni (entro 60 giorni)</h2>
      <p v-if="!rinnovi.length" class="muto">Nessun rinnovo in arrivo.</p>
      <table v-else>
        <tr v-for="c in rinnovi.slice(0, 15)" :key="c.id">
          <td><span class="badge" :class="classeGiorni(c.data_rinnovo)">{{ dataIt(c.data_rinnovo) }}</span></td>
          <td><router-link :to="'/clienti/' + c.cliente_id">{{ cliente(c.cliente_id)?.ragione_sociale }}</router-link><br /><span class="muto">{{ c.titolo }} · {{ euro(c.importo_annuo) }}/anno</span>
            <br /><ControlloFattura :cliente-id="c.cliente_id" :testo="c.titolo" :data="c.data_rinnovo" /></td>
        </tr>
      </table>
    </div>
    <div class="riquadro">
      <h2>Scadenze vicine</h2>
      <p v-if="!scadenze.length" class="muto">Nessuna scadenza nei prossimi 90 giorni.</p>
      <table v-else>
        <tr v-for="s in scadenze.slice(0, 15)" :key="s.id">
          <td><span class="badge" :class="classeGiorni(s.data_scadenza)">{{ dataIt(s.data_scadenza) }}</span></td>
          <td><router-link :to="'/clienti/' + s.cliente_id">{{ cliente(s.cliente_id)?.ragione_sociale }}</router-link><br /><span class="muto">{{ s.tipo }} · {{ s.descrizione }}</span>
            <br /><ControlloFattura :cliente-id="s.cliente_id" :testo="s.tipo + ' ' + (s.descrizione || '')" :data="s.data_scadenza" /></td>
        </tr>
      </table>
    </div>
  </div>

  <div class="griglia">
    <div class="riquadro barre">
      <h2>Clienti per provenienza</h2>
      <div v-for="r in perProvenienza" :key="r.k" class="riga"><Provenienza :valore="r.k" /><div class="barra-dato" :style="{ width: r.pct + '%' }"></div><span>{{ r.n }}</span></div>
    </div>
    <div class="riquadro barre">
      <h2>Clienti per settore</h2>
      <div v-for="r in perSettore" :key="r.k" class="riga"><span>{{ r.k }}</span><div class="barra-dato" :style="{ width: r.pct + '%' }"></div><span>{{ r.n }}</span></div>
    </div>
    <div class="riquadro barre">
      <h2>Clienti per stato</h2>
      <div v-for="r in perStato" :key="r.k" class="riga"><span>{{ r.k }}</span><div class="barra-dato" :style="{ width: r.pct + '%' }"></div><span>{{ r.n }}</span></div>
    </div>
  </div>
  <ModuloAzioneFatta v-if="azioneAperta" :azione="azioneAperta" @chiudi="azioneAperta = null" />
</template>
