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
  primoAvvio: false, // app Windows: nessun profilo locale ancora creato
  emailBloccata: '',
  account: null, // app Windows: account del server collegato (null = solo su questo PC)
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

/** Id stabile ricavato da un testo (es. origine + codice): la stessa riga importata su dispositivi diversi ha lo stesso id. */
export async function idStabile(...parti) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(parti.join('|'))))
  h[6] = (h[6] & 0x0f) | 0x50
  h[8] = (h[8] & 0x3f) | 0x80
  const x = [...h.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`
}

export function impostaProvenienza(p) {
  stato.provenienza = p
  localStorage.setItem('gestionale.provenienza', p)
}

/** Avvio: apre l'archivio locale; sul web riprende la sessione, nell'app Windows chiede la password locale. */
export async function avvia() {
  locale = await creaLocale()
  await locale.apri()
  if (locale.cifrato) {
    if (await locale.meta('verifica')) {
      stato.bloccato = true
      stato.emailBloccata = (await locale.meta('email')) || ''
    } else {
      stato.primoAvvio = true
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

// ---------------- App Windows: profilo locale ----------------

/** Primo avvio: crea il profilo locale con la sua password. Non serve il server. */
export async function creaProfiloLocale(nome, password) {
  if (password.length < 8) throw new Error('La password deve avere almeno 8 caratteri.')
  await preparaChiaveLocale(password, nome)
  stato.utente = { nome, locale: true }
  await locale.scriviMetaCifrato('utente', JSON.stringify(stato.utente))
  stato.primoAvvio = false
  avviaControlloInattivita()
}

/** Sblocco dei dati locali con la password locale (funziona senza internet). */
export async function sblocca(password) {
  const chiave = await derivaChiave(password, await locale.meta('sale'))
  if (!(await controllaVerifica(chiave, await locale.meta('verifica')))) {
    throw new Error('Password errata.')
  }
  locale.impostaChiave(chiave)
  await caricaDaLocale()
  impostaToken(await locale.metaCifrato('token'))
  stato.utente = JSON.parse((await locale.metaCifrato('utente')) || 'null') || { nome: stato.emailBloccata, locale: true }
  stato.account = JSON.parse((await locale.metaCifrato('account')) || 'null')
  stato.bloccato = false
  avviaControlloInattivita()
  if (token()) {
    sincronizza().catch(() => {})
    avviaSyncPeriodica()
  }
}

/** Richiude i dati (dopo 15 minuti di inattività o a richiesta). Le modifiche sono già salvate sul PC. */
export function blocca() {
  if (!locale?.cifrato || !stato.utente) return
  clearInterval(timerSync)
  locale.impostaChiave(null)
  impostaToken(null)
  for (const t of Object.keys(COLONNE)) stato.tabelle[t] = {}
  stato.utente = null
  stato.account = null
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
    if (stato.utente && !stato.sincronizzando && Date.now() - ultimaAttivita > 15 * 60000) blocca()
  }, 30000)
}

// Segreti che restano solo su questo PC, cifrati con la password locale (mai sincronizzati col server)
const SEGRETI_LOCALI = ['gmail', 'backup_remoto', 'backup_destinazione', 'mcp_token']
// dati del backup leggibili anche con l'app bloccata (nessun segreto: la chiave privata è protetta dalla password)
export const META_BACKUP = ['backup_chiavi', 'backup_piano', 'backup_storico']
const segretiLetti = {}
/** Legge un segreto locale (app Windows). */
export async function segretoLocale(k) {
  if (!locale?.cifrato) return null
  segretiLetti[k] = await locale.metaCifrato(k)
  return segretiLetti[k]
}
export const metaLocale = (k) => locale?.meta(k) ?? null
export const scriviMetaLocale = (k, v) => locale.scriviMeta(k, v)
export const copiaArchivio = (percorso) => locale.copia(percorso)
export const leggiArchivioEsterno = (nome, password) => locale.leggiArchivioEsterno(nome, password, SEGRETI_LOCALI, META_BACKUP)
export const localeCifrato = () => !!locale?.cifrato
/** Salva (o cancella con null) un segreto locale (app Windows). */
export async function salvaSegretoLocale(k, v) {
  if (!locale?.cifrato) throw new Error("Disponibile solo nell'app Windows.")
  segretiLetti[k] = v
  await locale.scriviMetaCifrato(k, v)
}

/** Imposta (o reimposta) la chiave locale a partire dalla password e cifra tutti i dati locali. */
async function preparaChiaveLocale(password, nome) {
  const sale = nuovoSale()
  const chiave = await derivaChiave(password, sale)
  locale.impostaChiave(chiave)
  for (const t of Object.keys(COLONNE)) await locale.salva(t, Object.values(stato.tabelle[t]))
  // i dati riservati già salvati vanno ricifrati con la nuova chiave
  if (stato.utente) await locale.scriviMetaCifrato('utente', JSON.stringify(stato.utente))
  if (stato.account) await locale.scriviMetaCifrato('account', JSON.stringify(stato.account))
  if (token()) await locale.scriviMetaCifrato('token', token())
  for (const k of SEGRETI_LOCALI) if (segretiLetti[k]) await locale.scriviMetaCifrato(k, segretiLetti[k])
  await locale.scriviMeta('sale', sale)
  await locale.scriviMeta('verifica', await creaVerifica(chiave))
  await locale.scriviMeta('email', nome)
}

// ---------------- App Windows: backup completo e ripristino ----------------

/** Controlla che la password sia quella locale attuale (serve per cifrare il backup). */
export async function controllaPasswordLocale(password) {
  const chiave = await derivaChiave(password, await locale.meta('sale'))
  return controllaVerifica(chiave, await locale.meta('verifica'))
}

/** Tutti i dati del PC in un JSON: tabelle (anche righe cancellate), utente, server, segreti locali. */
export async function datiPerBackup() {
  for (const k of SEGRETI_LOCALI) await segretoLocale(k)
  return JSON.stringify({
    formato: 1,
    creato_il: new Date().toISOString(),
    utente: stato.utente,
    account: stato.account,
    token: token(),
    segreti: Object.fromEntries(SEGRETI_LOCALI.map((k) => [k, segretiLetti[k] || null])),
    rev: stato.rev,
    in_uscita: [...stato.inUscita],
    meta_chiaro: Object.fromEntries(await Promise.all(META_BACKUP.map(async (k) => [k, await locale.meta(k)]))),
    tabelle: Object.fromEntries(Object.keys(COLONNE).map((t) => [t, Object.values(stato.tabelle[t])])),
  })
}

/**
 * Ripristino da backup: sostituisce TUTTI i dati di questo PC con quelli del backup.
 * Da qui in poi la password locale è quella con cui era protetto il backup.
 */
export async function ripristinaBackup(testo, password) {
  const b = JSON.parse(testo)
  if (b.formato !== 1 || !b.tabelle) throw new Error('Formato del backup non riconosciuto.')
  if (password.length < 8) throw new Error('Password troppo corta.')
  if (timerSync) { clearInterval(timerSync); timerSync = null }
  await locale.svuota()
  for (const t of Object.keys(COLONNE)) {
    stato.tabelle[t] = {}
    for (const r of b.tabelle[t] || []) stato.tabelle[t][r.id] = r
  }
  stato.utente = b.utente || { nome: 'Andrea', locale: true }
  stato.account = b.account || null
  impostaToken(b.token || null)
  for (const k of SEGRETI_LOCALI) segretiLetti[k] = b.segreti?.[k] || null
  await preparaChiaveLocale(password, stato.utente.nome)
  await locale.scriviMetaCifrato('utente', JSON.stringify(stato.utente))
  stato.rev = Number(b.rev) || 0
  await locale.impostaRev(stato.rev)
  for (const [k, v] of Object.entries(b.meta_chiaro || {})) if (v !== null && v !== undefined) await locale.scriviMeta(k, v)
  stato.inUscita = new Set(b.in_uscita || [])
  for (const x of stato.inUscita) {
    const [t, id] = x.split('|')
    await locale.segnaInUscita(t, id)
  }
  stato.primoAvvio = false
  stato.bloccato = false
  avviaControlloInattivita()
  if (token()) { sincronizza().catch(() => {}); avviaSyncPeriodica() }
}

/** Cambio della password locale dell'app Windows. */
export async function cambiaPasswordLocale(attuale, nuova) {
  const chiave = await derivaChiave(attuale, await locale.meta('sale'))
  if (!(await controllaVerifica(chiave, await locale.meta('verifica')))) throw new Error('La password attuale non è corretta.')
  if (nuova.length < 8) throw new Error('La nuova password deve avere almeno 8 caratteri.')
  for (const k of SEGRETI_LOCALI) await segretoLocale(k) // letti con la chiave attuale, poi ricifrati
  // la chiave privata dei backup è protetta dalla password locale: va riprotetta con la nuova
  const ch = await locale.meta('backup_chiavi')
  if (ch) {
    const { invoke } = await import('@tauri-apps/api/core')
    const c = JSON.parse(ch)
    c.privata_protetta = await invoke('backup_riproteggi', { protetta: c.privata_protetta, vecchia: attuale, nuova })
    await locale.scriviMeta('backup_chiavi', JSON.stringify(c))
  }
  await preparaChiaveLocale(nuova, stato.utente.nome)
}

/** Collega l'app al server: da quel momento le modifiche si sincronizzano. */
export async function collegaServer(account, nuovoToken) {
  impostaToken(nuovoToken)
  stato.account = account
  await locale.scriviMetaCifrato('token', nuovoToken)
  await locale.scriviMetaCifrato('account', JSON.stringify(account))
  // tutto ciò che è stato fatto solo sul PC va inviato al server
  for (const [t, righe] of Object.entries(stato.tabelle)) {
    for (const id of Object.keys(righe)) {
      if (!stato.inUscita.has(`${t}|${id}`)) {
        await locale.segnaInUscita(t, id)
        stato.inUscita.add(`${t}|${id}`)
      }
    }
  }
  await sincronizza()
  avviaSyncPeriodica()
}

/** Scollega dal server: i dati restano sul PC. */
export async function scollegaServer() {
  try { await chiama('logout', { corpo: {} }) } catch { /* ignora */ }
  impostaToken(null)
  stato.account = null
  clearInterval(timerSync)
  await locale.scriviMeta('token', null)
  await locale.scriviMeta('account', null)
  stato.erroreSync = null
}

// ---------------- Versione web ----------------

export async function accedi(utente, nuovoToken) {
  impostaToken(nuovoToken)
  stato.utente = utente
  await sincronizza().catch(() => {})
  avviaSyncPeriodica()
}

/** Web: esce. App Windows: cancella tutti i dati da questo PC. */
export async function esci() {
  const msg = desktop
    ? 'Verranno cancellati tutti i dati da questo PC' + (stato.inUscita.size && token() ? ', comprese modifiche non ancora inviate al server' : '') + '. Continuare?'
    : 'Ci sono modifiche non ancora inviate al server. Uscendo andranno perse. Continuare?'
  if ((desktop || stato.inUscita.size) && !confirm(msg)) return false
  if (token()) {
    try { await chiama('logout', { corpo: {} }) } catch { /* ignora */ }
  }
  impostaToken(null)
  clearInterval(timerSync)
  await locale.svuota()
  for (const t of Object.keys(COLONNE)) stato.tabelle[t] = {}
  stato.rev = 0
  stato.inUscita = new Set()
  stato.utente = null
  stato.account = null
  stato.bloccato = false
  stato.primoAvvio = desktop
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
    for (const t of ['preventivi_linee', 'preventivi_revisioni']) for (const r of righe(t)) if (r.preventivo_id === id) await salva(t, { id: r.id, deleted: 1 })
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
  if (!token()) return
  clearTimeout(timerRitardato)
  timerRitardato = setTimeout(() => sincronizza().catch(() => {}), 1500)
}

let syncInCorso = null
export function sincronizza() {
  if (!stato.utente || !token()) return Promise.resolve()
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
      stato.erroreSync = desktop ? 'Accesso al server scaduto: scollega e ricollega il server in Impostazioni.' : 'Sessione scaduta: esci e accedi di nuovo.'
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

/** Clienti: "Open Informatica" e "Man Evotech" mostrano anche i clienti in comune ("Entrambi"). */
export function passaFiltroProvenienza(provenienza) {
  const f = stato.provenienza
  if (f === 'Tutti' || provenienza === f) return true
  return provenienza === 'Entrambi' && (f === 'Open Informatica' || f === 'Man Evotech')
}

/** Azienda che ha emesso un documento: "Man Evotech IT" e simili valgono come Man Evotech. */
export function fonteDi(fonte) {
  return String(fonte || '').startsWith('Man Evotech') ? 'Man Evotech' : fonte || null
}

/**
 * Documenti (fatture, commesse, preventivi, canoni, bilancio, acquisti): si filtra per azienda che li ha emessi,
 * così i numeri di Open Informatica e di Man Evotech restano separati anche per i clienti in comune.
 * "Entrambi" mostra tutti i documenti dei clienti in comune.
 */
export function passaFiltroFonte(fonte, clienteId) {
  const f = stato.provenienza
  if (f === 'Tutti') return true
  const c = clienteId ? cliente(clienteId) : null
  if (f === 'Entrambi') return clienteId ? c?.provenienza === 'Entrambi' : true
  const x = fonteDi(fonte) || c?.provenienza
  return x === f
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
const ID_IMPOSTAZIONI = { link_man: '00000000-0000-4000-8000-0000000011a1', ultimo_import_easyfatt: '00000000-0000-4000-8000-0000000011a2' }
// impostazione per chiave: le due storiche hanno un id fisso, le altre un id stabile ricavato dalla chiave
function rigaImpostazione(chiave) {
  const fissa = stato.tabelle.impostazioni[ID_IMPOSTAZIONI[chiave]]
  if (fissa) return fissa
  let r = null
  for (const x of Object.values(stato.tabelle.impostazioni)) {
    if (x.chiave === chiave && (!r || (x.updated_at || 0) > (r.updated_at || 0))) r = x
  }
  return r
}
export function impostazione(chiave) {
  const r = rigaImpostazione(chiave)
  return r && !r.deleted ? r.valore : null
}
export async function salvaImpostazione(chiave, valore) {
  const id = ID_IMPOSTAZIONI[chiave] || rigaImpostazione(chiave)?.id || await idStabile('impostazioni', chiave)
  return salva('impostazioni', { id, chiave, valore })
}

export function catalogoAttivo() {
  return righe('catalogo')
    .filter((s) => s.attivo !== 0)
    .sort((a, b) => (a.ordine ?? 999) - (b.ordine ?? 999) || a.servizio.localeCompare(b.servizio))
}
