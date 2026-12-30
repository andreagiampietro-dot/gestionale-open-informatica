<script setup>
import { ref, computed, onMounted } from 'vue'
import BottoneExcel from '../components/BottoneExcel.vue'
import { desktop, apriLink } from '../lib/piattaforma.js'
import { dataIt } from '../lib/costanti.js'
import {
  fornitori, salvaFornitori, FORNITORI_PREDEFINITI, periodo, cercaBollette, salvaPdf, credenzialiGmail,
  salvaCredenzialiGmail, collegaGmail, apriPdf, scegliCartella, cartellaBollette, salvaCartellaBollette,
} from '../lib/bollette.js'

// trimestre proposto: quello in corso
const oggi = new Date()
const anno = ref(oggi.getFullYear())
const q = ref(Math.floor(oggi.getMonth() / 3) + 1)
const anni = Array.from({ length: 6 }, (_, i) => oggi.getFullYear() - i)
const per = computed(() => periodo(anno.value, q.value))

const risultato = ref(null)
const occupato = ref('')
const errore = ref('')
const scelti = ref(new Set())

async function cerca() {
  errore.value = ''
  risultato.value = null
  occupato.value = 'Ricerca in corso…'
  try {
    const r = await cercaBollette(anno.value, q.value, (t) => { occupato.value = 'Ricerca: ' + t })
    risultato.value = r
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

async function apri(r, a) {
  try { await apriPdf(r, a) } catch (e) { msgSalva.value = 'Errore: ' + (e?.message || e) }
}

// --- salvataggio PDF
const cartella = ref(cartellaBollette())
const msgSalva = ref('')
async function cambiaCartella() {
  const c = await scegliCartella(cartella.value)
  if (c) { cartella.value = c; await salvaCartellaBollette(c) }
}
async function salva() {
  msgSalva.value = ''
  if (!cartella.value) await cambiaCartella()
  if (!cartella.value) return
  occupato.value = 'Scarico dei PDF…'
  try {
    const r = await salvaPdf(risultato.value, risultato.value.righe.filter((x) => scelti.value.has(x.id)), cartella.value)
    msgSalva.value = r.n ? `Salvati ${r.n} PDF in ${r.cartella}, una cartella per fornitore.` : 'Nessun PDF da salvare.'
  } catch (e) {
    msgSalva.value = 'Errore: ' + (e?.message || e)
  }
  occupato.value = ''
}

const fogliExcel = () => [
  { nome: 'Riepilogo', righe: riepilogo.value.map((x) => ({ Fornitore: x.fornitore, Email: x.email, 'Email con PDF': x.conPdf, PDF: x.pdf, Nota: x.nota })) },
  { nome: 'Bollette', righe: (risultato.value?.righe || []).map((r) => ({ Fornitore: r.fornitore, Data: r.data, Mittente: r.mittente,
    Oggetto: r.oggetto, PDF: r.pdf.map((a) => a.nome).join(', '), 'Altri allegati': r.altri.map((a) => a.nome).join(', ') })) },
]

// --- fornitori
const elenco = ref(fornitori())
const modFornitori = ref(false)
const msgF = ref('')
async function salvaF() {
  await salvaFornitori(elenco.value)
  elenco.value = fornitori()
  msgF.value = 'Elenco salvato.'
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
    <div v-if="risultato" class="destra"><BottoneExcel :nome="`Bollette ${anno}-T${q}`" :fogli="fogliExcel" /></div>
  </div>

  <div v-if="!desktop" class="riquadro">
    <p>La ricerca nella posta si fa dall'app Windows: lì la casella è collegata in sola lettura e i PDF si salvano direttamente nelle cartelle del PC.</p>
  </div>

  <template v-else>
    <div class="filtri">
      <select v-model.number="anno"><option v-for="a in anni" :key="a" :value="a">{{ a }}</option></select>
      <select v-model.number="q">
        <option :value="1">1° trimestre (gen–mar)</option><option :value="2">2° trimestre (apr–giu)</option>
        <option :value="3">3° trimestre (lug–set)</option><option :value="4">4° trimestre (ott–dic)</option>
      </select>
      <span class="muto">dal {{ dataIt(per.dal) }} al {{ dataIt(per.al) }}</span>
      <button class="primario" :disabled="!!occupato || !gm" @click="cerca">Cerca nella posta</button>
      <span v-if="occupato" class="muto">{{ occupato }}</span>
    </div>
    <p v-if="errore" class="errore">{{ errore }}</p>

    <template v-if="risultato">
      <p v-for="e in risultato.errori" :key="e" class="errore">{{ e }}</p>
      <div class="riquadro">
        <h2>Riepilogo {{ anno }} – {{ q }}° trimestre</h2>
        <table>
          <thead><tr><th>Fornitore</th><th class="num">Email trovate</th><th class="num">Con PDF</th><th class="num">PDF</th><th>Nota</th></tr></thead>
          <tbody>
            <tr v-for="x in riepilogo" :key="x.fornitore" :class="{ arancio: !x.email }">
              <td>{{ x.fornitore }}</td><td class="num">{{ x.email }}</td><td class="num">{{ x.conPdf }}</td><td class="num">{{ x.pdf }}</td>
              <td class="muto">{{ !x.email ? 'Nessuna email nel trimestre: controlla l\'indirizzo del fornitore. ' : '' }}{{ x.nota }}</td>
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
                  <div v-for="a in r.pdf" :key="a.attachment_id">
                    <a href="#" title="Apri il PDF" @click.prevent="apri(r, a)">📄 {{ a.nome }}</a> <span class="muto">{{ kb(a.dimensione) }}</span>
                  </div>
                  <span v-if="!r.pdf.length" class="badge">nessun PDF</span>
                  <div v-if="r.altri.length" class="muto">altri allegati: {{ r.altri.map((a) => a.nome).join(', ') }}</div>
                </td>
              </tr>
              <tr v-if="!risultato.righe.length"><td colspan="6" class="muto">Nessuna email dei fornitori attivi in questo trimestre.</td></tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>

    <div class="griglia">
      <div class="riquadro">
        <h2>Fornitori</h2>
        <p class="muto">Per ogni fornitore basta l'indirizzo da cui arrivano le bollette: vengono trovate anche le email inoltrate da altri. Si può scrivere anche una ricerca Gmail completa (per esempio <code>from:edison.it subject:fattura</code>).</p>
        <template v-if="!modFornitori">
          <table>
            <tbody>
              <tr v-for="f in elenco" :key="f.nome" :class="{ muto: !f.attivo }">
                <td>{{ f.attivo ? '✓' : '–' }}</td><td>{{ f.nome }}</td><td>{{ f.cerca }}</td>
              </tr>
            </tbody>
          </table>
          <div class="azioni"><span class="muto">{{ msgF }}</span><button @click="modFornitori = true; msgF = ''">Modifica elenco</button></div>
        </template>
        <template v-else>
          <table>
            <thead><tr><th>Attivo</th><th>Nome</th><th>Indirizzo o ricerca</th><th>Nota</th><th></th></tr></thead>
            <tbody>
              <tr v-for="(f, i) in elenco" :key="i">
                <td><input type="checkbox" v-model="f.attivo" /></td>
                <td><input v-model="f.nome" style="width:120px" /></td>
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
</template>
