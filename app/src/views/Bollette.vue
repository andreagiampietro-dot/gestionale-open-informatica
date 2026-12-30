<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import BottoneExcel from '../components/BottoneExcel.vue'
import { desktop, apriLink } from '../lib/piattaforma.js'
import { dataIt } from '../lib/costanti.js'
import {
  fornitori, salvaFornitori, FORNITORI_PREDEFINITI, periodo, cercaBollette, salvaPdf, credenzialiGmail,
  salvaCredenzialiGmail, collegaGmail, apriPdf,
  vociManuali, salvaVociManuali, aggiungiDocumenti, elencaTrimestre, apriPercorso, cartellaTrimestre, creaZipTrimestre, pulisci,
  percorsiPdf, trimestreProposto, periodoLibero, trimestriDel, preparaCartelle, rinominaCartellaFornitore, cartellaFornitore, urlAnteprimaAllegato, urlAnteprimaFile, anteprimaPossibile, scegliCartella, cartellaBollette, salvaCartellaBollette,
} from '../lib/bollette.js'

// trimestre proposto: quello in corso
const oggi = new Date()
// gli anni si calcolano dalla data di oggi: il nuovo anno compare da solo dal 1° gennaio
const proposto = trimestreProposto(oggi)
const anno = ref(proposto.anno)
const q = ref(proposto.q)
// anno libero: l'elenco propone dal 2015 all'anno prossimo, ma si può scrivere qualsiasi anno
const anni = Array.from({ length: oggi.getFullYear() + 2 - 2015 }, (_, i) => oggi.getFullYear() + 1 - i)
const annoOk = computed(() => Number.isInteger(anno.value) && anno.value >= 2000 && anno.value <= 2100)
// intervallo personalizzato (ricerca nella posta): ogni bolletta va nella cartella del trimestre della sua data
const libero = ref(false)
const pq = periodo(proposto.anno, proposto.q)
const dal = ref(pq.dal)
const al = ref(pq.al)
const intervalloOk = computed(() => !!dal.value && !!al.value && dal.value <= al.value)
const per = computed(() => (libero.value ? (intervalloOk.value ? periodoLibero(dal.value, al.value) : { dal: dal.value, al: al.value }) : periodo(anno.value, q.value)))
const trimestriIntervallo = computed(() => (libero.value && intervalloOk.value ? trimestriDel(per.value) : []))
const nomeT = (t) => `${t.anno}-T${t.q}`
const puoCercare = computed(() => (libero.value ? intervalloOk.value : annoOk.value))

const risultato = ref(null)
const occupato = ref('')
const errore = ref('')
const scelti = ref(new Set())

async function cerca() {
  errore.value = ''
  risultato.value = null
  occupato.value = 'Ricerca in corso…'
  try {
    const av = (t) => { occupato.value = 'Ricerca: ' + t }
    const r = libero.value ? await cercaBollette(per.value, null, av) : await cercaBollette(anno.value, q.value, av)
    risultato.value = r
    if (cartella.value) {
      for (const t of r.trimestri) await preparaCartelle(cartella.value, t.anno, t.q).catch(() => {})
      await aggiornaCartella()
    }
    scelti.value = new Set(r.righe.filter((x) => x.pdf.length).map((x) => x.id))
  } catch (e) {
    errore.value = e?.message || String(e)
  }
  occupato.value = ''
}

const riepilogo = computed(() => {
  if (!risultato.value) return []
  const m = new Map()
  for (const f of fornitori().filter((x) => x.attivo)) m.set(f.nome, { fornitore: f.nome, email: 0, conPdf: 0, pdf: 0, nota: f.nota })
  for (const r of risultato.value.righe) {
    const x = m.get(r.fornitore)
    x.email++
    if (r.pdf.length) x.conPdf++
    x.pdf += r.pdf.length
  }
  return [...m.values()]
})
const nScelti = computed(() => risultato.value?.righe.filter((r) => scelti.value.has(r.id)).reduce((s, r) => s + r.pdf.length, 0) || 0)
function alterna(id) {
  const s = new Set(scelti.value)
  s.has(id) ? s.delete(id) : s.add(id)
  scelti.value = s
}
const mittente = (m) => m.replace(/<.*>/, '').replace(/"/g, '').trim() || m
const kb = (b) => (b ? Math.max(1, Math.round(b / 1024)) + ' KB' : '')

// percorsi già presenti nella cartella del trimestre (per il segno "salvato")
const norm = (p) => String(p).replaceAll('/', '\\').toLowerCase()
const contenutoRisultato = ref([])
async function aggiornaRisultato() {
  const ts = risultato.value?.libero ? risultato.value.trimestri : []
  const tutti = []
  if (cartella.value) for (const t of ts) tutti.push(...(await elencaTrimestre(cartella.value, t.anno, t.q).catch(() => [])))
  contenutoRisultato.value = tutti
}
const giaSalvati = computed(() => new Set([...contenuto.value, ...contenutoRisultato.value].map((f) => norm(f.percorso))))
const percorsiRiga = (r) => (cartella.value && risultato.value ? percorsiPdf(risultato.value, r, cartella.value) : [])
const salvato = (r, i) => giaSalvati.value.has(norm(percorsiRiga(r)[i] || ''))
const relativo = (p) => p.slice(cartella.value.replace(/[\\/]+$/, '').length + 1)
async function salvaUno(r, a) {
  msgSalva.value = ''
  if (!cartella.value) await cambiaCartella()
  if (!cartella.value) return
  try {
    const x = await salvaPdf(risultato.value, [r], cartella.value, new Set([...giaSalvati.value].map(norm)), a)
    await aggiornaCartella()
    msgSalva.value = x.n ? `Salvato: ${a.nome}` : 'Era già salvato.'
  } catch (e) { msgSalva.value = 'Errore: ' + (e?.message || e) }
}
// anteprima nel gestionale
const anteprima = ref(null) // { titolo, url, errore }
async function vedi(titolo, carica) {
  anteprima.value = { titolo, url: '', errore: '' }
  try { anteprima.value.url = await carica() } catch (e) { anteprima.value.errore = e?.message || String(e) }
}
function chiudiAnteprima() {
  if (anteprima.value?.url) URL.revokeObjectURL(anteprima.value.url)
  anteprima.value = null
}
const vediAllegato = (r, a) => vedi(`${r.fornitore} · ${a.nome}`, () => urlAnteprimaAllegato(r, a))
const vediFile = (f) => vedi(`${f.voce} · ${f.nome}`, () => urlAnteprimaFile(f.percorso, cartella.value))

async function apriAllegato(r, a) {
  try { await apriPdf(r, a) } catch (e) { msgSalva.value = 'Errore: ' + (e?.message || e) }
}

// --- salvataggio PDF
const cartella = ref(cartellaBollette())
const msgSalva = ref('')
async function cambiaCartella() {
  const c = await scegliCartella(cartella.value)
  if (c) {
    cartella.value = c
    await salvaCartellaBollette(c)
    const n = await preparaCartelle(c, anno.value, q.value).catch(() => 0)
    await aggiornaCartella()
    msgCart.value = n ? `Create ${n} cartelle in ${cartellaTrimestre(c, anno.value, q.value)} (una per fornitore e per documento).` : ''
  }
}

// --- cartella del trimestre: PDF dalla posta + documenti aggiunti a mano
const contenuto = ref([])
const msgCart = ref('')
async function aggiornaCartella() {
  if (!desktop || !cartella.value) { contenuto.value = []; return }
  if (annoOk.value) try { contenuto.value = await elencaTrimestre(cartella.value, anno.value, q.value) } catch (e) { msgCart.value = 'Errore: ' + (e?.message || e) }
  await aggiornaRisultato()
}
watch([anno, q], async () => { if (!annoOk.value) return; if (cartella.value) await preparaCartelle(cartella.value, anno.value, q.value).catch(() => {}); await aggiornaCartella() })
const voci = ref(vociManuali())
const altraVoce = ref('')
const perVoce = computed(() => {
  const m = new Map()
  for (const f of contenuto.value) m.set(f.voce.toLowerCase(), (m.get(f.voce.toLowerCase()) || 0) + 1)
  return m
})
async function aggiungi(voce) {
  msgCart.value = ''
  voce = (voce || '').trim()
  if (!voce) { msgCart.value = 'Scrivi il nome del documento (per esempio "Multa", "Canone RAI").'; return }
  if (!cartella.value) await cambiaCartella()
  if (!cartella.value) return
  try {
    const copiati = await aggiungiDocumenti(cartella.value, anno.value, q.value, voce)
    if (!copiati.length) return
    if (!voci.value.some((v) => v.toLowerCase() === voce.toLowerCase())) {
      voci.value = [...voci.value, voce]
      await salvaVociManuali(voci.value)
    }
    altraVoce.value = ''
    msgCart.value = `Aggiunti ${copiati.length} file in "${voce}". Gli originali restano dove sono.`
    await aggiornaCartella()
  } catch (e) { msgCart.value = 'Errore: ' + (e?.message || e) }
}
async function togliVoce(v) {
  voci.value = voci.value.filter((x) => x !== v)
  await salvaVociManuali(voci.value)
}
async function apri(percorso) {
  try { await apriPercorso(percorso, cartella.value) } catch (e) { msgCart.value = 'Errore: ' + (e?.message || e) }
}
// voci e fornitori attivi che non hanno ancora file nella cartella del trimestre
const mancanti = computed(() => [...elenco.value.filter((f) => f.attivo).map(cartellaFornitore), ...voci.value.map(pulisci)]
  .filter((v, i, a) => a.indexOf(v) === i && !perVoce.value.get(v.toLowerCase())))
const zip = ref(null)
async function creaZip() {
  msgCart.value = ''
  if (mancanti.value.length && !confirm(`Mancano ancora: ${mancanti.value.join(', ')}.\n\nCreare lo stesso il pacchetto?`)) return
  try {
    zip.value = await creaZipTrimestre(cartella.value, anno.value, q.value)
    msgCart.value = `Pacchetto creato con ${zip.value.n} file: ${zip.value.destinazione}. Allegalo all'email per la commercialista.`
  } catch (e) { msgCart.value = 'Errore: ' + (e?.message || e) }
}
watch([anno, q], () => { zip.value = null })
const apriCartella = () => apri(cartellaTrimestre(cartella.value, anno.value, q.value))
onMounted(aggiornaCartella)
async function salva() {
  msgSalva.value = ''
  if (!cartella.value) await cambiaCartella()
  if (!cartella.value) return
  occupato.value = 'Scarico dei PDF…'
  try {
    const r = await salvaPdf(risultato.value, risultato.value.righe.filter((x) => scelti.value.has(x.id)), cartella.value, giaSalvati.value)
    await aggiornaCartella()
    msgSalva.value = r.n ? `Salvati ${r.n} PDF in ${r.cartella}, una cartella per fornitore${risultato.value.libero ? ' nel trimestre della data di ogni bolletta' : ''}.` : 'Erano già tutti salvati.'
  } catch (e) {
    msgSalva.value = 'Errore: ' + (e?.message || e)
  }
  occupato.value = ''
}

const fogliExcel = () => [
  { nome: 'Riepilogo', righe: riepilogo.value.map((x) => ({ Fornitore: x.fornitore, Email: x.email, 'Email con PDF': x.conPdf, PDF: x.pdf, Nota: x.nota })) },
  { nome: 'Bollette', righe: (risultato.value?.righe || []).map((r) => ({ Fornitore: r.fornitore, Data: r.data, Mittente: r.mittente,
    Oggetto: r.oggetto, PDF: r.pdf.map((a) => a.nome).join(', '), 'Altri allegati': r.altri.map((a) => a.nome).join(', ') })) },
  { nome: 'Cartella trimestre', righe: contenuto.value.map((f) => ({ Voce: f.voce, File: f.nome, KB: Math.round(f.dimensione / 1024) })) },
]

// --- fornitori
const elenco = ref(fornitori())
const modFornitori = ref(false)
const msgF = ref('')
async function salvaF() {
  const prima = new Map(fornitori().map((f) => [f.nome, cartellaFornitore(f)]))
  await salvaFornitori(elenco.value)
  elenco.value = fornitori()
  let spostati = 0
  for (const f of elenco.value) {
    const v = prima.get(f.nome)
    if (v && v !== cartellaFornitore(f)) spostati += await rinominaCartellaFornitore(cartella.value, v, cartellaFornitore(f)).catch(() => 0)
  }
  if (cartella.value) await preparaCartelle(cartella.value, anno.value, q.value).catch(() => {})
  await aggiornaCartella()
  msgF.value = 'Elenco salvato.' + (spostati ? ` ${spostati} file già salvati spostati nelle cartelle con il nuovo nome.` : '')
  modFornitori.value = false
}
function ripristina() { elenco.value = FORNITORI_PREDEFINITI.map((f) => ({ ...f })) }

// --- collegamento Gmail
const gm = ref(null)
const nuovo = ref({ client_id: '', client_secret: '' })
const msgG = ref('')
const collegando = ref(false)
onMounted(async () => { if (desktop) gm.value = await credenzialiGmail() })
async function collega() {
  msgG.value = ''
  const id = nuovo.value.client_id || gm.value?.client_id
  const sec = nuovo.value.client_secret || gm.value?.client_secret
  if (!id || !sec) { msgG.value = 'Inserisci ID client e client secret.'; return }
  collegando.value = true
  msgG.value = 'Si è aperto il browser: accedi con la casella openinformatica.it e consenti la lettura. Torna qui al termine.'
  try {
    gm.value = await collegaGmail(id, sec)
    nuovo.value = { client_id: '', client_secret: '' }
    msgG.value = `Casella ${gm.value.email} collegata in sola lettura.`
  } catch (e) {
    msgG.value = 'Errore: ' + (e?.message || e)
  }
  collegando.value = false
}
async function scollega() {
  if (!confirm('Scollegare la casella? Le credenziali vengono cancellate da questo PC.')) return
  await salvaCredenzialiGmail(null)
  gm.value = null
  msgG.value = 'Casella scollegata. Per revocare del tutto l\'accesso puoi farlo anche da myaccount.google.com → Sicurezza.'
}
</script>

<template>
  <div class="intestazione">
    <h1>Bollette e utenze</h1>
    <span class="muto">PDF delle bollette arrivate per email, trimestre per trimestre</span>
    <div v-if="desktop" class="destra"><BottoneExcel :nome="`Bollette ${anno}-T${q}`" :fogli="fogliExcel" /></div>
  </div>

  <div v-if="!desktop" class="riquadro">
    <p>La ricerca nella posta si fa dall'app Windows: lì la casella è collegata in sola lettura e i PDF si salvano direttamente nelle cartelle del PC.</p>
  </div>

  <template v-else>
    <div class="filtri">
      <template v-if="!libero">
        <input v-model.number="anno" type="number" min="2000" max="2100" list="anni-bollette" style="width:96px" title="Scegli dall'elenco o scrivi qualsiasi anno" />
        <datalist id="anni-bollette"><option v-for="a in anni" :key="a" :value="a" /></datalist>
        <select v-model.number="q">
          <option :value="1">1° trimestre (gen–mar)</option><option :value="2">2° trimestre (apr–giu)</option>
          <option :value="3">3° trimestre (lug–set)</option><option :value="4">4° trimestre (ott–dic)</option>
        </select>
        <span v-if="annoOk" class="muto">dal {{ dataIt(per.dal) }} al {{ dataIt(per.al) }}</span>
        <span v-else class="errore">Anno non valido</span>
      </template>
      <template v-else>
        <label>dal <input v-model="dal" type="date" /></label>
        <label>al <input v-model="al" type="date" /></label>
        <span v-if="!intervalloOk" class="errore">La data di fine deve essere dopo quella di inizio</span>
      </template>
      <label class="spunta" title="Cerca tra due date qualsiasi invece che per trimestre"><input v-model="libero" type="checkbox" /> Personalizza intervallo</label>
      <button class="primario" :disabled="!!occupato || !gm || !puoCercare" @click="cerca">Cerca nella posta</button>
      <span v-if="occupato" class="muto">{{ occupato }}</span>
    </div>
    <p v-if="errore" class="errore">{{ errore }}</p>
    <p v-if="libero && trimestriIntervallo.length" class="muto">Ogni bolletta trovata va nella cartella del trimestre della sua data<span v-if="trimestriIntervallo.length > 1">: questo intervallo tocca {{ trimestriIntervallo.map(nomeT).join(', ') }}</span>. Sotto ogni PDF vedi dove verrà salvato.</p>

    <template v-if="risultato">
      <p v-for="e in risultato.errori" :key="e" class="errore">{{ e }}</p>
      <div class="riquadro">
        <h2 v-if="risultato.libero">Riepilogo dal {{ dataIt(risultato.periodo.dal) }} al {{ dataIt(risultato.periodo.al) }}</h2>
        <h2 v-else>Riepilogo {{ risultato.anno }} – {{ risultato.q }}° trimestre</h2>
        <table>
          <thead><tr><th>Fornitore</th><th class="num">Email trovate</th><th class="num">Con PDF</th><th class="num">PDF</th><th>Nota</th></tr></thead>
          <tbody>
            <tr v-for="x in riepilogo" :key="x.fornitore" :class="{ arancio: !x.email }">
              <td>{{ x.fornitore }}</td><td class="num">{{ x.email }}</td><td class="num">{{ x.conPdf }}</td><td class="num">{{ x.pdf }}</td>
              <td class="muto">{{ !x.email ? 'Nessuna email nel periodo: controlla l\'indirizzo del fornitore. ' : '' }}{{ x.nota }}</td>
            </tr>
          </tbody>
          <tfoot><tr><th>Totale</th><th class="num">{{ risultato.righe.length }}</th>
            <th class="num">{{ riepilogo.reduce((s, x) => s + x.conPdf, 0) }}</th><th class="num">{{ riepilogo.reduce((s, x) => s + x.pdf, 0) }}</th><th></th></tr></tfoot>
        </table>
      </div>

      <div class="riquadro">
        <div class="intestazione" style="margin-bottom:8px">
          <h2 style="margin:0">Email trovate</h2>
          <div class="destra">
            <span class="muto">Cartella: {{ cartella || 'da scegliere' }}</span>
            <button @click="cambiaCartella">Cambia cartella…</button>
            <button class="primario" :disabled="!nScelti || !!occupato" @click="salva">Salva {{ nScelti }} PDF</button>
          </div>
        </div>
        <p v-if="msgSalva" :class="msgSalva.startsWith('Errore') ? 'errore' : 'muto'">{{ msgSalva }}</p>
        <div class="tabella-box">
          <table>
            <thead><tr><th></th><th>Fornitore</th><th>Data</th><th>Mittente</th><th>Oggetto</th><th>PDF</th></tr></thead>
            <tbody>
              <tr v-for="r in risultato.righe" :key="r.id">
                <td><input type="checkbox" :disabled="!r.pdf.length" :checked="scelti.has(r.id)" @change="alterna(r.id)" /></td>
                <td>{{ r.fornitore }}</td>
                <td>{{ dataIt(r.data) }}</td>
                <td :title="r.mittente">{{ mittente(r.mittente) }}</td>
                <td :title="r.anteprima">{{ r.oggetto }}</td>
                <td>
                  <div v-for="(a, i) in r.pdf" :key="a.attachment_id" class="riga-pdf">
                    <button type="button" class="icona" title="Anteprima" @click="vediAllegato(r, a)">🔍</button>
                    <a href="#" title="Apri con il programma predefinito" @click.prevent="apriAllegato(r, a)">📄 {{ a.nome }}</a>
                    <span class="muto">{{ kb(a.dimensione) }}</span>
                    <span v-if="salvato(r, i)" class="badge verde" :title="percorsiRiga(r)[i]">✓ salvato</span>
                    <button v-else type="button" class="piccolo" :title="cartella ? 'Salva in ' + percorsiRiga(r)[i] : 'Scegli prima la cartella'" @click="salvaUno(r, a)">Salva</button>
                    <div v-if="cartella" class="muto percorso">→ {{ relativo(percorsiRiga(r)[i]) }}</div>
                  </div>
                  <span v-if="!r.pdf.length" class="badge">nessun PDF</span>
                  <div v-if="r.altri.length" class="muto">altri allegati: {{ r.altri.map((a) => a.nome).join(', ') }}</div>
                </td>
              </tr>
              <tr v-if="!risultato.righe.length"><td colspan="6" class="muto">Nessuna email dei fornitori attivi in questo periodo.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <div class="riquadro">
      <div class="intestazione" style="margin-bottom:8px">
        <h2 style="margin:0">Cartella del {{ q }}° trimestre {{ anno }}</h2>
        <div class="destra">
          <span class="muto">{{ cartella ? cartellaTrimestre(cartella, anno, q) : 'Cartella da scegliere' }}</span>
          <button @click="cambiaCartella">{{ cartella ? 'Cambia cartella…' : 'Scegli cartella…' }}</button>
          <button v-if="cartella && contenuto.length" @click="apriCartella">Apri in Esplora risorse</button>
          <button v-if="cartella && contenuto.length" class="primario" @click="creaZip">Crea pacchetto per la commercialista (ZIP)</button>
        </div>
      </div>
      <p v-if="cartella" class="muto">Struttura: <b>{{ cartella }}</b> → <b>{{ anno }}-T{{ q }}</b> → una cartella per fornitore (📁 nomi modificabili nell'elenco fornitori) e per documento.</p>
      <p class="muto">Qui finiscono i PDF salvati dalla posta e i documenti che non arrivano per email (TARI, SMAT, assicurazioni, bollo…), ognuno nella sua sottocartella. Aggiungendo un documento il file viene copiato: l'originale resta dov'è.</p>
      <div class="filtri">
        <span v-for="v in voci" :key="v" class="badge" :class="perVoce.get(v.toLowerCase()) ? 'verde' : ''" style="font-size:13px;padding:4px 8px">
          {{ perVoce.get(v.toLowerCase()) ? '✓' : '○' }} {{ v }}
          <a href="#" title="Aggiungi file" @click.prevent="aggiungi(v)">+ aggiungi</a>
          <a v-if="!perVoce.get(v.toLowerCase())" href="#" class="muto" title="Togli dall'elenco" @click.prevent="togliVoce(v)">✕</a>
        </span>
      </div>
      <div class="filtri">
        <input v-model="altraVoce" placeholder="Altro documento (es. Canone RAI)" @keyup.enter="aggiungi(altraVoce)" />
        <button @click="aggiungi(altraVoce)">Aggiungi file…</button>
      </div>
      <p v-if="mancanti.length" class="muto">Ancora da raccogliere: <b>{{ mancanti.join(', ') }}</b></p>
      <p v-if="msgCart" :class="msgCart.startsWith('Errore') ? 'errore' : 'muto'">{{ msgCart }}</p>
      <table v-if="contenuto.length">
        <thead><tr><th>Voce</th><th>File</th><th class="num">Dimensione</th></tr></thead>
        <tbody>
          <tr v-for="f in contenuto" :key="f.percorso">
            <td>{{ f.voce || '—' }}</td>
            <td class="riga-pdf"><button v-if="anteprimaPossibile(f.nome)" type="button" class="icona" title="Anteprima" @click="vediFile(f)">🔍</button>
              <a href="#" title="Apri con il programma predefinito" @click.prevent="apri(f.percorso)">{{ f.nome }}</a></td>
            <td class="num muto">{{ kb(f.dimensione) }}</td>
          </tr>
        </tbody>
        <tfoot><tr><th>Totale</th><th>{{ contenuto.length }} file</th><th></th></tr></tfoot>
      </table>
      <p v-else-if="cartella" class="muto">La cartella del trimestre è ancora vuota.</p>
    </div>

    <div class="griglia">
      <div class="riquadro">
        <h2>Fornitori</h2>
        <p class="muto">Per ogni fornitore basta l'indirizzo da cui arrivano le bollette: vengono trovate anche le email inoltrate da altri. Si può scrivere anche una ricerca Gmail completa (per esempio <code>from:edison.it subject:fattura</code>).</p>
        <template v-if="!modFornitori">
          <table>
            <tbody>
              <tr v-for="f in elenco" :key="f.nome" :class="{ muto: !f.attivo }">
                <td>{{ f.attivo ? '✓' : '–' }}</td><td>{{ f.nome }}</td><td class="muto">📁 {{ cartellaFornitore(f) }}</td><td>{{ f.cerca }}</td>
              </tr>
            </tbody>
          </table>
          <div class="azioni"><span class="muto">{{ msgF }}</span><button @click="modFornitori = true; msgF = ''">Modifica elenco</button></div>
        </template>
        <template v-else>
          <table>
            <thead><tr><th>Attivo</th><th>Nome</th><th>Cartella</th><th>Indirizzo o ricerca</th><th>Nota</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(f, i) in elenco" :key="i">
                <td><input type="checkbox" v-model="f.attivo" /></td>
                <td><input v-model="f.nome" style="width:120px" /></td>
                <td><input v-model="f.cartella" style="width:120px" :placeholder="f.nome" title="Nome della sottocartella dove vanno i PDF" /></td>
                <td><input v-model="f.cerca" style="width:100%" /></td>
                <td><input v-model="f.nota" style="width:100%" /></td>
                <td><button class="piccolo" title="Togli" @click="elenco.splice(i, 1)">✕</button></td>
              </tr>
            </tbody>
          </table>
          <div class="azioni">
            <button @click="elenco.push({ nome: '', cerca: '', attivo: true, nota: '' })">Aggiungi fornitore</button>
            <button @click="ripristina">Elenco iniziale</button>
            <button @click="elenco = fornitori(); modFornitori = false">Annulla</button>
            <button class="primario" @click="salvaF">Salva</button>
          </div>
        </template>
      </div>

      <div class="riquadro">
        <h2>Casella di posta</h2>
        <template v-if="gm?.refresh_token">
          <p>Collegata: <b>{{ gm.email }}</b> <span class="badge">sola lettura</span></p>
          <p class="muto">Collegata il {{ dataIt(gm.collegata_il) }}. Il permesso è cifrato con la password locale e resta solo su questo PC. Il gestionale legge le email ma non può inviare, spostare o cancellare nulla.</p>
          <div class="azioni"><button @click="collega" :disabled="collegando">Ricollega</button><button @click="scollega">Scollega</button></div>
        </template>
        <template v-else>
          <p class="muto">Serve una sola volta: crea un "ID client OAuth" di tipo <b>App desktop</b> nella Google Cloud Console del dominio openinformatica.it, con la Gmail API attiva (istruzioni nella guida, sezione "Bollette dalla posta"). Poi incolla qui i due valori e premi Collega: si apre il browser per il consenso.</p>
          <div class="modulo">
            <label>ID client<input v-model="nuovo.client_id" autocomplete="off" placeholder="….apps.googleusercontent.com" /></label>
            <label>Client secret<input v-model="nuovo.client_secret" type="password" autocomplete="off" /></label>
          </div>
          <div class="azioni">
            <button @click="apriLink('https://console.cloud.google.com/apis/credentials')">Apri Google Cloud Console</button>
            <button class="primario" :disabled="collegando" @click="collega">{{ collegando ? 'In attesa del browser…' : 'Collega la casella' }}</button>
          </div>
        </template>
        <p v-if="msgG" :class="msgG.startsWith('Errore') ? 'errore' : 'muto'">{{ msgG }}</p>
      </div>
    </div>
  </template>
  <div v-if="anteprima" class="velo" @click.self="chiudiAnteprima">
    <div class="finestra anteprima">
      <div class="intestazione" style="margin-bottom:8px"><b>{{ anteprima.titolo }}</b><div class="destra"><button @click="chiudiAnteprima">Chiudi</button></div></div>
      <p v-if="anteprima.errore" class="errore">{{ anteprima.errore }}</p>
      <p v-else-if="!anteprima.url" class="muto">Caricamento…</p>
      <iframe v-else :src="anteprima.url" title="Anteprima"></iframe>
    </div>
  </div>
</template>
