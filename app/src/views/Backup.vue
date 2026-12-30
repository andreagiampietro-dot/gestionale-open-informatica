<script setup>
import { ref, computed, onMounted } from 'vue'
import { desktop } from '../lib/piattaforma.js'
import { segretoLocale } from '../lib/dati.js'
import {
  bk, caricaBackup, attivaBackup, salvaPiano, provaDestinazione, salvaDestinazione, nuovaDestinazione, descriviDestinazione,
  eseguiBackup, backupSalvaConNome, prossimoBackup, avvisoBackup,
} from '../lib/backup.js'
import DestinazioneBackup from '../components/DestinazioneBackup.vue'
import RipristinoBackup from '../components/RipristinoBackup.vue'

const msg = ref('')
const errore = (m) => typeof m === 'string' && m.startsWith('Errore')
onMounted(async () => {
  if (!desktop) return
  await caricaBackup()
  // 0.3.0: il server FTP/SFTP era configurato nelle Impostazioni -> diventa la destinazione
  if (!bk.destinazione) {
    const vecchio = JSON.parse((await segretoLocale('backup_remoto')) || 'null')
    if (vecchio?.host) await salvaDestinazione({ ...nuovaDestinazione(vecchio.protocollo), ...vecchio, tipo: vecchio.protocollo })
  }
  piano.value = { ...bk.piano }
})

// --- attivazione
const pwAttiva = ref('')
async function attiva() {
  msg.value = ''
  try { await attivaBackup(pwAttiva.value); pwAttiva.value = ''; msg.value = 'Backup attivato.' } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
}

// --- destinazione
const dest = ref(null)
const occupato = ref('')
function modifica() { dest.value = bk.destinazione ? { ...bk.destinazione } : nuovaDestinazione() }
async function prova() {
  msg.value = ''
  occupato.value = 'Collegamento…'
  try {
    const r = await provaDestinazione(dest.value)
    msg.value = `Collegamento riuscito: ${r.file.length} backup già presenti.`
    return true
  } catch (e) { msg.value = 'Errore: ' + (e?.message || e); return false } finally { occupato.value = '' }
}
async function salvaDest() {
  if (!(await prova())) return
  await salvaDestinazione(dest.value)
  dest.value = null
  msg.value += ' Destinazione salvata.'
}
async function togliDest() {
  if (!confirm('Togliere la destinazione dei backup? I backup già fatti restano dove sono.')) return
  await salvaDestinazione(null)
}

// --- programmazione
const piano = ref({ ...bk.piano })
const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato']
async function salvaP() {
  await salvaPiano(piano.value)
  msg.value = piano.value.attivo ? `Programmazione salvata. Prossimo backup: ${quando.value}.` : 'Backup programmato disattivato.'
}
const quando = computed(() => {
  if (!bk.piano.attivo) return 'non programmato'
  const d = prossimoBackup()
  return d <= new Date() ? 'appena possibile (quello previsto è saltato)' : d.toLocaleString('it-IT', { weekday: 'long', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
})

// --- backup adesso
async function adesso(verso) {
  msg.value = ''
  try {
    const v = verso ? await backupSalvaConNome() : await eseguiBackup()
    if (!v) return
    msg.value = v.esito === 'ok' ? `Backup riuscito e ricontrollato: ${v.dove} (${mb(v.byte)}, ${v.documenti} documenti${v.preventivi ? `, ${v.preventivi} file dei preventivi` : ''}${v.tolte ? `, tolte ${v.tolte} copie vecchie` : ''}).` : 'Errore: ' + v.errore
  } catch (e) { msg.value = 'Errore: ' + (e?.message || e) }
}

const mostraRipristino = ref(false)
function ripristinato(m) { mostraRipristino.value = false; msg.value = m }
const mb = (b) => (b ? Math.round(b / 1048576 * 10) / 10 + ' MB' : '')
const quandoIl = (s) => new Date(s).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const totaleRighe = (c) => (c ? Object.values(c).reduce((s, x) => s + x, 0) : '')
</script>

<template>
  <div class="intestazione">
    <h1>Backup</h1>
    <span class="muto">Copia completa e cifrata del gestionale, per non perdere nulla e per spostarlo su un altro PC</span>
  </div>

  <div v-if="!desktop" class="riquadro"><p>Il backup si gestisce dall'app Windows.</p></div>

  <template v-else>
    <p v-if="avvisoBackup" class="banner" :class="avvisoBackup.livello">{{ avvisoBackup.testo }}</p>
    <p v-if="msg" class="banner" :class="errore(msg) ? 'rosso' : 'verde'">{{ msg }}</p>
    <p v-if="bk.inCorso" class="banner">{{ bk.inCorso }}</p>

    <div v-if="!bk.chiavi" class="riquadro">
      <h2>Attiva il backup</h2>
      <p>Serve una volta sola. Scrivi la password locale: da quel momento i backup, anche quelli programmati, si fanno senza chiederla,
        perché ogni file viene chiuso con una chiave che solo la tua password locale può riaprire. La password non viene salvata da nessuna parte.</p>
      <div class="filtri">
        <input v-model="pwAttiva" type="password" placeholder="Password locale" autocomplete="off" @keyup.enter="attiva" />
        <button class="primario" :disabled="!pwAttiva" @click="attiva">Attiva</button>
      </div>
    </div>

    <div class="griglia-backup">
      <div class="riquadro">
        <h2>Fai un backup adesso</h2>
        <p class="muto">Contiene tutti i dati (le 16 tabelle), le impostazioni e le correzioni, la cassaforte, i collegamenti (Gmail, server, destinazione e programmazione dei backup)
          la cartella delle bollette con i documenti dei trimestri e la cartella dei preventivi (Word, PDF e modelli). Dopo il salvataggio il file viene riletto e controllato.</p>
        <div class="filtri">
          <button class="primario" :disabled="!bk.chiavi || !bk.destinazione || !!bk.inCorso" @click="adesso(false)">Backup nella destinazione</button>
          <button :disabled="!bk.chiavi || !!bk.inCorso" @click="adesso(true)">Backup scegliendo dove salvarlo…</button>
        </div>
        <p class="muto">Destinazione: <b>{{ descriviDestinazione(bk.destinazione) }}</b></p>
        <p class="muto">⚠️ Per aprire un backup serve la password locale valida quando è stato fatto: senza quella non si recupera.</p>
      </div>

      <div class="riquadro">
        <h2>Destinazione</h2>
        <template v-if="!dest">
          <p>{{ descriviDestinazione(bk.destinazione) }}</p>
          <p class="muto">Credenziali del NAS e del server salvate nel Gestore credenziali di Windows (protette dal tuo account) e, cifrate, dentro i backup.</p>
          <div class="azioni">
            <button v-if="bk.destinazione" @click="togliDest">Togli</button>
            <button class="primario" @click="modifica">{{ bk.destinazione ? 'Modifica' : 'Imposta destinazione' }}</button>
          </div>
        </template>
        <template v-else>
          <DestinazioneBackup v-model="dest" />
          <div class="azioni">
            <button @click="dest = null">Annulla</button>
            <button :disabled="!!occupato" @click="prova">{{ occupato || 'Prova collegamento' }}</button>
            <button class="primario" :disabled="!!occupato" @click="salvaDest">Salva</button>
          </div>
        </template>
      </div>

      <div class="riquadro">
        <h2>Backup programmato</h2>
        <label class="spunta"><input v-model="piano.attivo" type="checkbox" :disabled="!bk.chiavi || !bk.destinazione" /> Attivo</label>
        <div class="due">
          <label>Frequenza
            <select v-model="piano.frequenza"><option value="giornaliero">Ogni giorno</option><option value="settimanale">Ogni settimana</option></select>
          </label>
          <label v-if="piano.frequenza === 'settimanale'">Giorno
            <select v-model.number="piano.giorno"><option v-for="(g, i) in GIORNI" :key="i" :value="i">{{ g }}</option></select>
          </label>
          <label>Ora<input v-model="piano.ora" type="time" /></label>
          <label>Copie da tenere<input v-model.number="piano.copie" type="number" min="1" max="365" /></label>
        </div>
        <p class="muto">Prossimo: <b>{{ quando }}</b></p>
        <p class="muto">Parte all'ora scelta se il gestionale è aperto, anche bloccato. Se il PC è spento o l'app è chiusa, il backup saltato parte
          un paio di minuti dopo la riapertura. Se non riesce riprova ogni ora e lo segnala qui e nel cruscotto.
          Oltre le copie da tenere vengono tolte le più vecchie, solo dopo che il nuovo backup è arrivato intero: l'ultima copia buona non si cancella mai.</p>
        <div class="azioni"><button class="primario" @click="salvaP">Salva programmazione</button></div>
      </div>
    </div>

    <div class="riquadro">
      <h2>Ultimi backup</h2>
      <table v-if="bk.storico.length">
        <thead><tr><th>Quando</th><th>Tipo</th><th>Esito</th><th>Dove</th><th class="num">Dimensione</th><th class="num">Documenti</th><th class="num">Righe di dati</th></tr></thead>
        <tbody>
          <tr v-for="v in bk.storico" :key="v.il">
            <td>{{ quandoIl(v.il) }}</td><td>{{ v.motivo }}</td>
            <td><span class="badge" :class="v.esito === 'ok' ? 'verde' : 'rosso'">{{ v.esito === 'ok' ? 'riuscito' : 'non riuscito' }}</span>
              <div v-if="v.errore" class="errore">{{ v.errore }}</div></td>
            <td class="spezza">{{ v.dove }}</td><td class="num">{{ mb(v.byte) }}</td><td class="num">{{ v.documenti === undefined ? '' : v.documenti + (v.preventivi || 0) }}<span v-if="v.avviso" class="errore" :title="v.avviso"> ⚠</span></td>
            <td class="num" :title="v.conteggi ? Object.entries(v.conteggi).map(([t, n]) => t + ': ' + n).join('\n') : 'gestionale bloccato: righe non contate'">{{ totaleRighe(v.conteggi) }}</td>
          </tr>
        </tbody>
      </table>
      <p v-else class="muto">Nessun backup ancora.</p>
    </div>

    <div class="riquadro">
      <h2>Ripristina da un backup</h2>
      <p class="muto">Su un PC nuovo si fa al primo avvio. Qui sostituisce tutti i dati di questo PC con quelli del backup, dopo conferma.</p>
      <button v-if="!mostraRipristino" @click="mostraRipristino = true">Ripristina da un backup…</button>
      <RipristinoBackup v-else sostituisce @fatto="ripristinato" />
    </div>
  </template>
</template>
