<script setup>
import { ref, reactive, computed, watch, onBeforeUnmount } from 'vue'
import { useRouter } from 'vue-router'
import { stato, cliente, salva, elimina, uuid } from '../lib/dati.js'
import { desktop } from '../lib/piattaforma.js'
import { STATI_PREVENTIVO, dataIt, oggi } from '../lib/costanti.js'
import { TIPI_VOCE, SEZIONI_PRONTE, leggiDati, totali, totaleVoce, margini, controlla, importo, num, conRevisione, voceVuota, prezzoDaCosto, destinatarioDa, righeGestionale, usaTariffa } from '../lib/preventivi/modello.js'
import { testataGestionale } from '../lib/preventivi/docx.js'
import { salvaBozza, creaFile, anteprima, scaricaWord, prossimoOpen, numeroGiaUsato, nuovaRevisione, duplica, segnaInviato, listino, voceDaListino, cartellaPreventivi, scegliCartellaPreventivi, pdfPreventivo } from '../lib/preventivi/archivio.js'
import FilePreventivo from '../components/FilePreventivo.vue'
import EmailPreventivo from '../components/EmailPreventivo.vue'

const props = defineProps({ id: String })
const router = useRouter()
const riga = computed(() => { const r = stato.tabelle.preventivi[props.id]; return r && !r.deleted ? r : null })
const d = reactive(leggiDati(riga.value) || {})
const testa = reactive({ numero: riga.value?.numero || '', data: riga.value?.data || oggi() })
const man = computed(() => riga.value?.fonte === 'Man Evotech')
const chiuso = computed(() => !!riga.value?.inviato_il)
const p = computed(() => ({ ...riga.value, numero: testa.numero.trim() || null, data: testa.data || oggi() }))
const ok = computed(() => riga.value && d.v === 1)
const c = computed(() => cliente(riga.value?.cliente_id))
const tot = computed(() => (ok.value ? totali(d) : {}))
const mar = computed(() => (ok.value ? margini(d) : {}))
const esito = computed(() => {
  const n = p.value.numero || (man.value ? '' : prossimoOpen(testa.data))
  const r = controlla({ numero: n }, d, riga.value.fonte)
  const doppio = numeroGiaUsato(p.value)
  if (doppio) (doppio.cliente_id === riga.value.cliente_id ? r.avvisi : r.blocchi).push(`Il numero ${p.value.numero} è già usato: ${cliente(doppio.cliente_id)?.ragione_sociale || ''}, ${doppio.descrizione}.`)
  return r
})
const euro = (v) => '€ ' + importo(v || 0)
const cartella = ref('')
cartellaPreventivi().then((x) => { cartella.value = x })
async function scegliCartella() { const x = await scegliCartellaPreventivi(); if (x) cartella.value = x }

// --- salvataggio automatico
const salvato = ref('')
const errore = ref('')
let timer = null
let sporco = false
async function salvaOra() {
  clearTimeout(timer)
  if (!sporco || chiuso.value || !riga.value) return
  sporco = false
  try { await salvaBozza(p.value, JSON.parse(JSON.stringify(d))); salvato.value = 'Salvato'; errore.value = '' } catch (e) { errore.value = e.message; sporco = true }
}
watch([d, testa], () => { if (chiuso.value) return; sporco = true; salvato.value = 'Modifiche in corso…'; clearTimeout(timer); timer = setTimeout(salvaOra, 800) }, { deep: true })
onBeforeUnmount(salvaOra)

// --- sezioni e voci
const nuovaSezione = (x) => d.sezioni.push({ id: uuid(), titolo: '', testo: '', nota: '', voci: [voceVuota(uuid())], ...(x ? { ...x, voci: x.voci.map((v) => voceVuota(uuid(), v)) } : {}) })
function sposta(l, i, k) { const j = i + k; if (j < 0 || j >= l.length) return; const [x] = l.splice(i, 1); l.splice(j, 0, x) }
function togliSezione(i) { const s = d.sezioni[i]; if ((!s.titolo && !s.testo) || confirm(`Togliere la sezione "${s.titolo || 'senza titolo'}"?`)) d.sezioni.splice(i, 1) }
const aperte = reactive({})
const voci = computed(() => listino(riga.value?.fonte))
function daListino(s, e) { const l = voci.value.find((x) => x.id === e.target.value); e.target.value = ''; if (!l) return; if (s.voci.length === 1 && !s.voci[0].descrizione) s.voci.pop(); s.voci.push(voceDaListino(l)); if (!s.titolo) s.titolo = l.titolo; if (l.attivita && !s.testo) s.testo = l.attivita }
function calcola(v) { if (num(v.int.costo) && num(v.int.ricarico)) v.prezzo = prezzoDaCosto(v.int.costo, v.int.ricarico) }
function daAnagrafica() { Object.assign(d.dest, destinatarioDa(c.value)) }

// --- azioni
const attesa = ref('')
const avvisi = ref([])
const msg = ref('')
const vista = ref(null)
const email = ref(false)
async function fai(testo, f) {
  attesa.value = testo; msg.value = ''; avvisi.value = []
  try { await salvaOra(); await f() } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
  attesa.value = ''
}
const dati = () => JSON.parse(JSON.stringify(d))
const vedi = () => fai('Preparo l’anteprima…', async () => { mostra({ url: await anteprima(p.value, dati()), titolo: 'Anteprima, non ancora salvata' }) })
const mostra = (x) => { chiudiVista(); vista.value = x }
const chiudiVista = () => { if (vista.value) URL.revokeObjectURL(vista.value.url); vista.value = null }
const crea = () => fai('Creo Word e PDF…', async () => {
  if (!cartella.value) { await scegliCartella(); if (!cartella.value) return }
  if (esito.value.avvisi.length && !confirm('Prima di creare i file controlla:\n\n• ' + esito.value.avvisi.join('\n• ') + '\n\nCreo i file lo stesso?')) return
  const r = await creaFile(p.value, dati())
  testa.numero = r.p.numero
  avvisi.value = r.avvisi
  msg.value = `Creati ${r.file.length} file per il preventivo ${conRevisione(r.p.numero, r.p.revisione)}.`
})
const scarica = () => fai('Preparo il Word…', () => scaricaWord(p.value, dati()))
const revisione = () => fai('', async () => { await nuovaRevisione(riga.value); testa.data = riga.value.data; msg.value = `Ora stai modificando la revisione ${riga.value.revisione}. Quella inviata resta nello storico.` })
const copiaPrev = () => fai('', async () => { const n = await duplica(riga.value); router.push('/preventivi/' + n.id) })
const inviato = () => fai('', async () => { if (confirm('Segno questa revisione come inviata oggi? Da quel momento il contenuto non si modifica più: per cambiarlo si crea una nuova revisione.')) await segnaInviato(riga.value) })
async function cambiaStato(s) { await salva('preventivi', { id: props.id, stato: s, accettato_il: s === 'Accettato' ? riga.value.accettato_il || oggi() : riga.value.accettato_il }) }
async function cancella() { if (confirm('Eliminare questo preventivo dal gestionale? I file già creati restano nella cartella.')) { sporco = false; await elimina('preventivi', props.id); router.push('/preventivi') } }

// --- copia per il gestionale Man Evotech
const righeG = computed(() => (man.value ? righeGestionale(d) : []))
const testataG = computed(() => (man.value ? testataGestionale({ ...p.value, numero: p.value.numero || '', revisione: riga.value.revisione || 0 }, d) : []))
const copiato = ref('')
async function copia(t, k) { try { await navigator.clipboard.writeText(String(t)); copiato.value = k; setTimeout(() => { if (copiato.value === k) copiato.value = '' }, 1500) } catch { copiato.value = '' } }
const n2 = (v) => importo(v)
const tutte = () => copia(righeG.value.map((r) => [r.codice, r.oggetto, String(r.qta).replace('.', ','), n2(r.prezzo), n2(r.totale)].join('\t')).join('\n'), 'tutte')
const AIUTO = 'Scrivi una riga per frase. "- " davanti = elenco puntato, "## " = sottotitolo, **parola** = grassetto, "Colonna 1 | Colonna 2" = tabella.'
</script>

<template>
  <div v-if="!riga" class="riquadro">Preventivo non trovato. <router-link to="/preventivi">Torna ai preventivi</router-link></div>
  <div v-else-if="!ok" class="riquadro">Questo preventivo non è stato preparato qui: si apre dall’elenco. <router-link to="/preventivi">Torna ai preventivi</router-link></div>
  <template v-else>
    <div class="intestazione">
      <router-link to="/preventivi">← Preventivi</router-link>
      <h1>{{ p.numero ? conRevisione(p.numero, riga.revisione) : 'Bozza' }} · {{ d.dest.nome || c?.ragione_sociale }}</h1>
      <span class="etichetta-prov" :class="man ? 'man' : 'open'">{{ riga.fonte }}</span>
      <select class="badge" :value="riga.stato" @change="cambiaStato($event.target.value)"><option v-for="s in STATI_PREVENTIVO" :key="s">{{ s }}</option></select>
      <span class="muto">{{ salvato }}</span>
      <div class="destra"><button @click="copiaPrev">Duplica</button><button class="pericolo" @click="cancella">Elimina</button></div>
    </div>
    <p v-if="errore" class="banner rosso">{{ errore }}</p>
    <p v-if="chiuso" class="banner verde">Inviato il {{ dataIt(riga.inviato_il) }}: il contenuto è bloccato. <button class="piccolo" @click="revisione">Crea una nuova revisione</button></p>
    <p v-if="riga.totale_esterno !== null && riga.totale_esterno !== undefined && Math.abs(riga.totale_esterno - riga.totale) >= 0.01" class="banner arancio">Nel gestionale {{ man ? 'Man Evotech' : 'Danea' }} questo preventivo vale {{ euro(riga.totale_esterno) }}, qui {{ euro(riga.totale) }}: controlla quale è giusto.</p>

    <div class="editor-prev">
      <fieldset :disabled="chiuso">
        <div class="riquadro">
          <h2>Cliente e intestazione</h2>
          <div class="modulo">
            <label>Numero <input v-model="testa.numero" :placeholder="man ? 'Dal gestionale Man, es. 107-2026' : `Automatico: ${prossimoOpen(testa.data)}`" /></label>
            <label>Data <input v-model="testa.data" type="date" /></label>
            <label>Validità (giorni) <input v-model="d.validita" inputmode="numeric" /></label>
            <label class="largo">Spett.le <input v-model="d.dest.nome" /></label>
            <label class="largo">Indirizzo <textarea v-model="d.dest.righe" style="min-height:48px"></textarea></label>
            <label>P.IVA / C.F. <input v-model="d.dest.piva" /></label>
            <label>Alla c.a. <input v-model="d.dest.ca" /></label>
            <label>Email <input v-model="d.dest.email" /></label>
            <label class="largo">Oggetto <input v-model="d.oggetto" maxlength="200" /></label>
          </div>
          <div class="azioni" style="justify-content:flex-start"><button type="button" class="piccolo" @click="daAnagrafica">Riprendi i dati dall’anagrafica</button>
            <router-link v-if="c" :to="'/clienti/' + c.id" class="muto">Scheda di {{ c.ragione_sociale }}</router-link></div>
        </div>
        <div class="riquadro">
          <h2>Testi</h2>
          <p class="muto">{{ AIUTO }}</p>
          <div class="campi">
            <label>Proposta di fornitura <textarea v-model="d.proposta" style="min-height:120px"></textarea></label>
            <details><summary>Lettera e premessa (testi standard {{ riga.fonte }})</summary><div class="campi" style="margin-top:8px">
              <label>Saluto <input v-model="d.saluto" /></label><label>Lettera <textarea v-model="d.lettera" style="min-height:110px"></textarea></label><label>Premessa <textarea v-model="d.premessa" style="min-height:110px"></textarea></label></div></details>
          </div>
        </div>

        <div v-for="(s, i) in d.sezioni" :key="s.id" class="riquadro">
          <div class="intestazione" style="margin-bottom:8px"><h2 style="margin:0">Sezione {{ man ? 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] : i + 1 }}</h2><div class="destra">
            <button type="button" class="piccolo" :disabled="!i" @click="sposta(d.sezioni, i, -1)">↑</button><button type="button" class="piccolo" :disabled="i === d.sezioni.length - 1" @click="sposta(d.sezioni, i, 1)">↓</button>
            <button type="button" class="piccolo pericolo" @click="togliSezione(i)">Togli</button></div></div>
          <div class="campi"><label>Titolo <input v-model="s.titolo" /></label><label>Descrizione e attività <textarea v-model="s.testo" style="min-height:120px"></textarea></label></div>
          <table class="voci"><thead><tr><th>Voce</th><th>Tipo</th><th>Q.tà</th><th>Prezzo €</th><th>Totale</th><th></th></tr></thead><tbody>
            <template v-for="(v, k) in s.voci" :key="v.id">
              <tr><td><input v-model="v.descrizione" placeholder="Descrizione per il cliente" /><input v-model="v.dettaglio" class="dett" placeholder="Dettaglio (facoltativo)" /></td>
                <td><select v-model="v.tipo"><option v-for="[t, n] in TIPI_VOCE" :key="t" :value="t">{{ n }}</option></select></td>
                <td><input v-model="v.qta" inputmode="decimal" class="cifra" style="width:56px" /></td>
                <td><input v-if="!v.compreso" v-model="v.prezzo" inputmode="decimal" class="cifra" style="width:96px" /><label class="spunta" style="margin:4px 0 0;font-size:12px"><input v-model="v.compreso" type="checkbox" /> compreso</label></td>
                <td style="white-space:nowrap">{{ v.compreso ? 'Compreso' : euro(totaleVoce(v)) }}<br /><span v-if="v.da_confermare" class="badge arancio">da confermare</span></td>
                <td style="white-space:nowrap"><button type="button" class="piccolo" title="Costo, ricarico, modello, link: solo per te" @click="aperte[v.id] = !aperte[v.id]">Interni {{ aperte[v.id] ? '▴' : '▾' }}</button>
                  <button type="button" class="piccolo" :disabled="!k" @click="sposta(s.voci, k, -1)">↑</button> <button type="button" class="piccolo pericolo" @click="s.voci.splice(k, 1)">×</button></td></tr>
              <tr v-if="aperte[v.id]" class="interni"><td colspan="6"><p class="muto" style="margin:0 0 6px">Solo uso interno: non entrano nel documento del cliente.</p><div class="modulo">
                <label>Costo € <input v-model="v.int.costo" inputmode="decimal" @change="calcola(v)" /></label><label>Ricarico % <input v-model="v.int.ricarico" inputmode="decimal" @change="calcola(v)" /></label>
                <label>Modello esatto <input v-model="v.int.modello" /></label>
                <label v-if="man">Codice per il gestionale <input v-model="v.int.codice" /></label><label v-if="man">Oggetto per il gestionale <input v-model="v.int.oggetto" placeholder="Se vuoto: la descrizione in maiuscolo" /></label>
                <label class="largo">Link di acquisto <input v-model="v.int.link" placeholder="https://…" /></label>
                <label class="spunta" style="flex-direction:row"><input v-model="v.int.mostra_modello" type="checkbox" style="width:auto" /> Mostra il modello esatto al cliente</label>
                <label class="spunta" style="flex-direction:row"><input v-model="v.da_confermare" type="checkbox" style="width:auto" /> Prezzo da confermare</label></div></td></tr>
            </template></tbody></table>
          <div class="filtri" style="margin:8px 0 0"><button type="button" class="piccolo" @click="s.voci.push(voceVuota(uuid()))">Aggiungi voce</button>
            <select class="piccolo" @change="daListino(s, $event)"><option value="">Aggiungi dal listino…</option><option v-for="l in voci" :key="l.id" :value="l.id">{{ l.titolo }} · € {{ importo(num(l.prezzo)) }}</option></select></div>
          <div class="campi" style="margin-top:8px"><label>{{ man ? 'N.B. sotto l’importo' : 'Nota in evidenza' }} (facoltativo) <input v-model="s.nota" /></label></div>
        </div>
        <div class="filtri"><button type="button" class="primario" @click="nuovaSezione()">Aggiungi sezione</button>
          <button v-for="x in SEZIONI_PRONTE[riga.fonte]" :key="x.titolo" type="button" @click="nuovaSezione(x)">+ {{ x.titolo }}</button></div>

        <div class="riquadro">
          <h2>Condizioni</h2>
          <div class="modulo">
            <label>Pagamento <input v-model="d.pagamento" /></label><label>Acconto % (facoltativo) <input v-model="d.acconto" inputmode="decimal" placeholder="es. 30" /></label>
            <label>Tariffa oraria € <span v-if="usaTariffa(d, riga.fonte)">(richiesta in questo preventivo)</span><input v-model="d.tariffa_oraria" inputmode="decimal" placeholder="La scrivi tu ogni volta" /></label>
            <label>Consegna <input v-model="d.consegna" placeholder="es. 7–10 giorni lavorativi dall’ordine" /></label><label>Garanzia <input v-model="d.garanzia" /></label>
            <label class="largo">Attività escluse (una per riga) <textarea v-model="d.escluse"></textarea></label>
            <label class="largo">Condizioni generali (una per riga) <textarea v-model="d.condizioni" style="min-height:120px"></textarea></label>
            <label v-if="tot.annuale || tot.mensile" class="largo">Disdetta dei canoni <textarea v-model="d.disdetta" style="min-height:54px"></textarea></label>
          </div>
          <p class="muto">La tariffa oraria compare dove il modulo la prevede (attività aggiuntive) e dove scrivi [tariffa oraria] nei testi. Se la lasci vuota esce "da preventivare".</p>
        </div>
        <div v-if="man" class="riquadro"><h2>Dati per il gestionale Man Evotech (interni)</h2><div class="modulo"><label>Cond. pagamento <input v-model="d.interno.cond_pagamento" /></label><label>Riferimento <input v-model="d.interno.riferimento" /></label></div></div>
      </fieldset>

      <aside>
        <div class="riquadro">
          <h2>Totali (IVA esclusa)</h2>
          <table class="stretta"><tbody>
            <tr v-if="tot.una_tantum"><td>Una tantum</td><td>{{ euro(tot.una_tantum) }}</td></tr><tr v-if="tot.annuale"><td>Canoni annuali</td><td>{{ euro(tot.annuale) }}</td></tr><tr v-if="tot.mensile"><td>Canoni mensili</td><td>{{ euro(tot.mensile) }}</td></tr>
            <tr><td><b>Primo anno</b></td><td><b>{{ euro(tot.primo_anno) }}</b></td></tr><tr v-if="tot.opz_una || tot.opz_annuale"><td class="muto">Opzioni, a parte</td><td class="muto">{{ euro(tot.opz_una + tot.opz_annuale) }}</td></tr></tbody></table>
          <p v-if="mar.costo" class="muto">Interno: costo {{ euro(mar.costo) }}, margine sulle voci con costo {{ euro(mar.margine) }}.</p>
        </div>
        <div class="riquadro">
          <h2>File e invio</h2>
          <template v-if="!chiuso">
            <p v-for="b in esito.blocchi" :key="b" class="errore" style="margin:4px 0">• {{ b }}</p>
            <p v-for="b in esito.avvisi" :key="b" style="margin:4px 0;color:var(--arancio);font-size:13px">• {{ b }}</p>
          </template>
          <div class="pila">
            <template v-if="desktop"><button :disabled="!!attesa" @click="vedi">Anteprima</button>
              <button v-if="!chiuso" class="primario" :disabled="!!attesa || !!esito.blocchi.length" @click="crea">{{ pdfPreventivo(riga) ? 'Ricrea' : 'Crea' }} Word e PDF</button>
              <button :disabled="!!attesa || !pdfPreventivo(riga)" @click="fai('', async () => { email = true })">Invia per email…</button></template>
            <button v-else @click="scarica">Scarica il Word</button>
            <button v-if="!chiuso" :disabled="!!attesa" @click="inviato">Segna come inviato</button>
          </div>
          <p v-if="attesa" class="muto">{{ attesa }}</p>
          <p v-if="msg" :class="msg.startsWith('Errore') ? 'errore' : 'muto'" style="white-space:pre-line">{{ msg }}</p>
          <p v-for="a in avvisi" :key="a" class="banner arancio">{{ a }}</p>
          <p v-if="desktop" class="muto spezza">Cartella: {{ cartella || 'da scegliere' }} <button class="piccolo" @click="scegliCartella">Cartella…</button></p>
        </div>
        <div v-if="man" class="riquadro">
          <h2>Copia nel gestionale Man</h2>
          <p class="muto">Clicca un dato per copiarlo.</p>
          <div v-for="[k, v] in testataG" :key="k" class="copia" :class="{ fatto: copiato === k }" @click="copia(v, k)"><span class="muto">{{ k }}</span> {{ v || '—' }}</div>
          <div class="filtri" style="margin:10px 0 4px"><button class="piccolo" @click="tutte">{{ copiato === 'tutte' ? 'Copiate' : 'Copia tutte le righe' }}</button></div>
          <div v-for="(r, i) in righeG" :key="i" class="riga-copia">
            <span class="copia" :class="{ fatto: copiato === 'c' + i }" @click="copia(r.codice, 'c' + i)">{{ r.codice }}</span>
            <span class="copia" :class="{ fatto: copiato === 'o' + i }" @click="copia(r.oggetto, 'o' + i)">{{ r.oggetto }}</span>
            <span class="copia" :class="{ fatto: copiato === 'q' + i }" @click="copia(String(r.qta).replace('.', ','), 'q' + i)">Q.tà {{ r.qta }}</span>
            <span class="copia" :class="{ fatto: copiato === 'p' + i }" @click="copia(n2(r.prezzo), 'p' + i)">Imponibile {{ n2(r.prezzo) }}</span>
            <span class="copia" :class="{ fatto: copiato === 't' + i }" @click="copia(n2(r.totale), 't' + i)">Totale {{ n2(r.totale) }}</span>
          </div>
        </div>
        <div class="riquadro"><h2>Storico e file</h2><FilePreventivo :p="riga" @anteprima="mostra" /></div>
      </aside>
    </div>
    <EmailPreventivo v-if="email" :p="riga" :d="d" @chiudi="email = false" @inviato="email = false" />
    <div v-if="vista" class="velo" style="padding-top:4vh" @mousedown.self="chiudiVista"><div class="finestra anteprima"><div class="intestazione"><h2 style="margin:0">{{ vista.titolo }}</h2><div class="destra"><button @click="chiudiVista">Chiudi</button></div></div><iframe :src="vista.url"></iframe></div></div>
  </template>
</template>
