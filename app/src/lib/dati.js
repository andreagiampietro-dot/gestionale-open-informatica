// Archivio dati condiviso da web e app Windows.
// Tutte le tabelle sono tenute in memoria (reattive); le modifiche vengono salvate
// nell'archivio locale, messe "in uscita" e inviate al server dalla sincronizzazione.
import { reactive, computed } from 'vue'
import { chiama, ErroreApi, token, impostaToken } from './api.js'
import { COLONNE } from './schema.js'
import { desktop } from './piattaforma.js'
import { creaLocaleMemoria } from './locale-memoria.js'
import { derivaChiave, nuovoSale, creaVerifica, controllaVerifica } from './cifratura.js'

export const stato = reactive({
  pronto: false,
  utente: null,
  bloccato: false, // app Windows: dati locali presenti ma serve la password per aprirli
  emailBloccata: '',
  tabelle: Object.fromEntries(Object.keys(COLONNE).map((t) => [t, {}])), // tabella -> { id -> riga }
  rev: 0,
  inUscita: new Set(), // "tabella|id"
  sincronizzando: false,
  ultimaSync: null,
  erroreSync: null,
  online: true,
  // filtro globale per tenere separate le strategie
  provenienza: localStorage.getItem('gestionale.provenienza') || 'Tutti',
})

let locale = null
let timerSync = null
let timerRitardato = null

async function creaLocale() {
  if (desktop) {
    const { creaLocaleSqlite } = await import('./locale-sqlite.js')
    return creaLocaleSqlite()
  }
  return creaLocaleMemoria()
}

export function uuid() {
  if (crypto.randomUUID) return crypto.randomUUID()
  const b = crypto.getRandomValues(new Uint8Array(16))
  b[6] = (b[6] & 0x0f) | 0x40
  b[8] = (b[8] & 0x3f) | 0x80
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`
}

export function impostaProvenienza(p) {
  stato.provenienza = p
  localStorage.setItem('gestionale.provenienza', p)
}

/** Avvio: apre l'archivio locale; sul web riprende la sessione, nell'app Windows chiede lo sblocco. */
export async function avvia() {
  locale = await creaLocale()
  await locale.apri()
  if (locale.cifrato) {
    if (await locale.meta('verifica')) {
      stato.bloccato = true
      stato.emailBloccata = (await locale.meta('email')) || ''
    }
    stato.pronto = true
    return
  }
  if (token()) {
    try {
      stato.utente = await chiama('io')
    } catch (e) {
      if (e instanceof ErroreApi && e.stato === 401) impostaToken(null)
    }
  }
  stato.pronto = true
  if (stato.utente) {
    sincronizza().catch(() => {})
    avviaSyncPeriodica()
  }
}

async function caricaDaLocale() {
  const { tabelle, rev, inUscita } = await locale.leggiTutto()
  for (const t of Object.keys(COLONNE)) stato.tabelle[t] = {}
  for (const [t, righe] of Object.entries(tabelle)) {
    for (const r of righe) stato.tabelle[t][r.id] = r
  }
  stato.rev = rev
  stato.inUscita = new Set(inUscita.map((x) => `${x.tabella}|${x.id}`))
}

/** App Windows: sblocco dei dati locali con la password (funziona anche senza internet). */
export async function sblocca(password) {
  const chiave = await derivaChiave(password, await locale.meta('sale'))
  if (!(await controllaVerifica(chiave, await locale.meta('verifica')))) {
    throw new Error('Password errata.')
  }
  locale.impostaChiave(chiave)
  await caricaDaLocale()
  impostaToken(await locale.metaCifrato('token'))
  stato.utente = JSON.parse((await locale.metaCifrato('utente')) || 'null')
  stato.bloccato = false
  avviaControlloInattivita()
  sincronizza().catch(() => {})
  avviaSyncPeriodica()
}

/** App Windows: richiude i dati (dopo inattività o a richiesta). */
export function blocca() {
  if (!locale?.cifrato || !stato.utente) return
  clearInterval(timerSync)
  locale.impostaChiave(null)
  impostaToken(null)
  for (const t of Object.keys(COLONNE)) stato.tabelle[t] = {}
  stato.utente = null
  stato.bloccato = true
}

let ultimaAttivita = Date.now()
let timerInattivita = null
function avviaControlloInattivita() {
  if (timerInattivita) return
  for (const ev of ['mousedown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(ev, () => { ultimaAttivita = Date.now() }, { passive: true })
  }
  timerInattivita = setInterval(() => {
    if (stato.utente && Date.now() - ultimaAttivita > 15 * 60000 && !stato.inUscita.size) blocca()
  }, 30000)
}

/** Imposta (o reimposta) la chiave locale a partire dalla password e cifra tutti i dati locali. */
async function preparaChiaveLocale(password, email) {
  const sale = nuovoSale()
  const chiave = await derivaChiave(password, sale)
  locale.impostaChiave(chiave)
  await locale.scriviMeta('sale', sale)
  await locale.scriviMeta('verifica', await creaVerifica(chiave))
  await locale.scriviMeta('email', email)
  for (const t of Object.keys(COLONNE)) await locale.salva(t, Object.values(stato.tabelle[t]))
}

export async function accedi(utente, nuovoToken, password) {
  impostaToken(nuovoToken)
  stato.utente = utente
  if (locale.cifrato) {
    // nuovo accesso: se i dati locali appartengono a un altro utente si ripulisce l'archivio
    const emailPrecedente = await locale.meta('email')
    if (emailPrecedente && emailPrecedente !== utente.email) {
      await locale.svuota()
      for (const t of Object.keys(COLONNE)) stato.tabelle[t] = {}
      stato.rev = 0
      stato.inUscita = new Set()
    }
    await preparaChiaveLocale(password, utente.email)
    await locale.scriviMetaCifrato('token', nuovoToken)
    await locale.scriviMetaCifrato('utente', JSON.stringify(utente))
    avviaControlloInattivita()
  }
  stato.bloccato = false
  await sincronizza().catch(() => {})
  avviaSyncPeriodica()
}

/** Dopo il cambio password: nell'app Windows la chiave locale segue la nuova password. */
export async function passwordCambiata(nuova) {
  if (!locale.cifrato) return
  await preparaChiaveLocale(nuova, stato.utente.email)
  await locale.scriviMetaCifrato('token', token())
  await locale.scriviMetaCifrato('utente', JSON.stringify(stato.utente))
}

export async function esci() {
  if (stato.inUscita.size && !confirm('Ci sono modifiche non ancora inviate al server. Uscendo andranno perse. Continuare?')) {
    return false
  }
  try {
    await chiama('logout', { corpo: {} })
  } catch {
    /* ignora */
  }
  impostaToken(null)
  clearInterval(timerSync)
  await locale.svuota()
  for (const t of Object.keys(COLONNE)) stato.tabelle[t] = {}
  stato.rev = 0
  stato.inUscita = new Set()
  stato.utente = null
  stato.bloccato = false
  return true
}

const syncSilenziosa = () => sincronizza().catch(() => {})
function avviaSyncPeriodica() {
  clearInterval(timerSync)
  timerSync = setInterval(syncSilenziosa, desktop ? 60000 : 30000)
  window.addEventListener('online', syncSilenziosa)
}

/** Crea o aggiorna una riga. Restituisce la riga salvata. */
export async function salva(tabella, dati) {
  const precedente = dati.id ? stato.tabelle[tabella][dati.id] : null
  const riga = { ...(precedente || {}), ...dati }
  if (!riga.id) riga.id = uuid()
  for (const c of COLONNE[tabella]) if (riga[c] === undefined) riga[c] = null
  riga.deleted = riga.deleted ? 1 : 0
  riga.updated_at = Math.max(Date.now(), (precedente?.updated_at || 0) + 1)
  stato.tabelle[tabella][riga.id] = riga
  await locale.salva(tabella, [riga])
  await locale.segnaInUscita(tabella, riga.id)
  stato.inUscita.add(`${tabella}|${riga.id}`)
  syncRitardata()
  return riga
}

export async function elimina(tabella, id) {
  await salva(tabella, { id, deleted: 1 })
  if (tabella === 'fatture') {
    for (const r of righe('fatture_linee')) if (r.fattura_id === id) await salva('fatture_linee', { id: r.id, deleted: 1 })
  }
  if (tabella === 'preventivi') {
    for (const r of righe('preventivi_linee')) if (r.preventivo_id === id) await salva('preventivi_linee', { id: r.id, deleted: 1 })
  }
  // eliminare un cliente elimina anche ciò che gli è collegato
  if (tabella === 'clienti') {
    for (const t of ['proposte', 'trattative', 'scadenze', 'attivita', 'fatturato', 'credenziali', 'commesse', 'preventivi', 'fatture']) {
      for (const r of righe(t)) if (r.cliente_id === id) await elimina(t, r.id)
    }
  }
}

/** Salvataggio di molte righe insieme (importazione). */
export async function salvaMolte(tabella, elenco) {
  const ora = Date.now()
  const salvate = elenco.map((dati, i) => {
    const riga = { ...dati, id: dati.id || uuid(), deleted: dati.deleted ? 1 : 0, updated_at: Math.max(ora + i, (dati.updated_at || 0) + 1) }
    for (const c of COLONNE[tabella]) if (riga[c] === undefined) riga[c] = null
    stato.tabelle[tabella][riga.id] = riga
    return riga
  })
  await locale.salva(tabella, salvate)
  for (const r of salvate) {
    await locale.segnaInUscita(tabella, r.id)
    stato.inUscita.add(`${tabella}|${r.id}`)
  }
  return salvate
}

function syncRitardata() {
  clearTimeout(timerRitardato)
  timerRitardato = setTimeout(() => sincronizza().catch(() => {}), 1500)
}

let syncInCorso = null
export function sincronizza() {
  if (!stato.utente) return Promise.resolve()
  if (syncInCorso) return syncInCorso.then(() => (stato.inUscita.size ? sincronizza() : undefined))
  syncInCorso = eseguiSync().finally(() => {
    syncInCorso = null
  })
  return syncInCorso
}

async function eseguiSync() {
  stato.sincronizzando = true
  try {
    // 1. invio delle modifiche locali, a blocchi
    const elenco = [...stato.inUscita].map((k) => {
      const [tabella, id] = k.split('|')
      return { tabella, id }
    })
    for (let i = 0; i < elenco.length; i += 1000) {
      const blocco = elenco.slice(i, i + 1000)
      const modifiche = {}
      const inviate = []
      for (const { tabella, id } of blocco) {
        const r = stato.tabelle[tabella][id]
        if (!r) continue
        ;(modifiche[tabella] ||= []).push(r)
        inviate.push({ tabella, id, updated_at: r.updated_at })
      }
      await chiama('sync', { corpo: { modifiche } })
      // tolgo dall'uscita solo le righe non modificate nel frattempo
      const fatte = inviate.filter((x) => stato.tabelle[x.tabella][x.id]?.updated_at === x.updated_at)
      await locale.togliInUscita(fatte)
      for (const x of fatte) stato.inUscita.delete(`${x.tabella}|${x.id}`)
    }
    // 2. ricezione delle modifiche dal server
    let altro = true
    while (altro) {
      const r = await chiama('sync', { query: { dopo: stato.rev } })
      for (const [tabella, righe] of Object.entries(r.modifiche)) {
        const daSalvare = []
        for (const riga of righe) {
          const mia = stato.tabelle[tabella][riga.id]
          if (mia && stato.inUscita.has(`${tabella}|${riga.id}`) && mia.updated_at > riga.updated_at) continue
          stato.tabelle[tabella][riga.id] = riga
          daSalvare.push(riga)
        }
        await locale.salva(tabella, daSalvare)
      }
      stato.rev = r.rev
      await locale.impostaRev(r.rev)
      altro = r.altro
    }
    stato.erroreSync = null
    stato.online = true
    stato.ultimaSync = new Date()
  } catch (e) {
    if (e instanceof ErroreApi && e.stato === 401) {
      stato.erroreSync = 'Sessione scaduta: esci e accedi di nuovo.'
    } else {
      stato.erroreSync = e.message
      stato.online = !(e instanceof ErroreApi && e.stato === 0)
    }
    throw e
  } finally {
    stato.sincronizzando = false
  }
}

// ---- letture comode ----
export function righe(tabella) {
  return Object.values(stato.tabelle[tabella]).filter((r) => !r.deleted)
}

export function passaFiltroProvenienza(provenienza) {
  const f = stato.provenienza
  return f === 'Tutti' || provenienza === f
}

export const clientiVisibili = computed(() =>
  righe('clienti').filter((c) => passaFiltroProvenienza(c.provenienza)),
)

export const clientiPerId = computed(() => stato.tabelle.clienti)

export function cliente(id) {
  const c = stato.tabelle.clienti[id]
  return c && !c.deleted ? c : null
}

export function perCliente(tabella, clienteId) {
  return righe(tabella).filter((r) => r.cliente_id === clienteId)
}

// Impostazioni condivise (tabella impostazioni, id fisso per chiave)
const ID_IMPOSTAZIONI = { link_man: '00000000-0000-4000-8000-0000000011a1' }
export function impostazione(chiave) {
  const r = stato.tabelle.impostazioni[ID_IMPOSTAZIONI[chiave]]
  return r && !r.deleted ? r.valore : null
}
export function salvaImpostazione(chiave, valore) {
  return salva('impostazioni', { id: ID_IMPOSTAZIONI[chiave], chiave, valore })
}

export function catalogoAttivo() {
  return righe('catalogo')
    .filter((s) => s.attivo !== 0)
    .sort((a, b) => (a.ordine ?? 999) - (b.ordine ?? 999) || a.servizio.localeCompare(b.servizio))
}
