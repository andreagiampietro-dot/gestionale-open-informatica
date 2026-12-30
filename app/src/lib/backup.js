// Backup completo dell'app Windows e ripristino su un altro PC.
// Il file (.oibak) contiene la copia dell'archivio locale (già cifrato con la password locale), la cartella
// delle bollette e un riepilogo, tutto cifrato con una chiave pubblica: così il backup programmato parte anche
// con il gestionale bloccato, senza tenere la password. Per aprirlo serve la password locale.
import { reactive, computed } from 'vue'
import {
  stato, impostazione, salvaImpostazione, controllaPasswordLocale, salvaSegretoLocale, segretoLocale, ripristinaBackup,
  metaLocale, scriviMetaLocale, copiaArchivio, leggiArchivioEsterno, localeCifrato, righe,
} from './dati.js'
import { COLONNE } from './schema.js'

async function invoke(cmd, args) {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke(cmd, args)
}
const json = (v, d) => { try { return JSON.parse(v) ?? d } catch { return d } }

export const PIANO_PREDEFINITO = { attivo: false, frequenza: 'giornaliero', ora: '13:00', giorno: 5, copie: 14, documenti_cartella: '' }
export const bk = reactive({ pronto: false, chiavi: null, piano: { ...PIANO_PREDEFINITO }, storico: [], destinazione: null, inCorso: '' })

export async function caricaBackup() {
  if (!localeCifrato()) return
  bk.chiavi = json(await metaLocale('backup_chiavi'), null)
  bk.piano = { ...PIANO_PREDEFINITO, ...json(await metaLocale('backup_piano'), {}) }
  bk.storico = json(await metaLocale('backup_storico'), [])
  try { bk.destinazione = await invoke('destinazione_leggi') } catch { bk.destinazione = null }
  bk.pronto = true
}

/** Prima attivazione (serve la password locale una volta): crea la coppia di chiavi del backup. */
export async function attivaBackup(password) {
  if (!(await controllaPasswordLocale(password))) throw new Error('La password locale non è corretta.')
  const c = await invoke('backup_genera_chiavi', { password })
  await scriviMetaLocale('backup_chiavi', JSON.stringify(c))
  bk.chiavi = c
}

export async function salvaPiano(p) {
  const cartella = impostazione('bollette_cartella') || p.documenti_cartella || ''
  bk.piano = { ...bk.piano, ...p, documenti_cartella: cartella }
  await scriviMetaLocale('backup_piano', JSON.stringify(bk.piano))
}

// --- destinazione (cartella, NAS con credenziali, FTP, SFTP): nel Gestore credenziali di Windows
export function nuovaDestinazione(tipo = 'cartella') {
  return { tipo, percorso: '', host: '', porta: null, utente: '', password: '', cartella: '', impronta: null }
}
function normalizza(d) {
  return { tipo: d.tipo, percorso: (d.percorso || '').trim(), host: (d.host || '').trim(), porta: Number(d.porta) || null,
    utente: (d.utente || '').trim(), password: d.password || '', cartella: (d.cartella || '').trim(), impronta: d.impronta || null }
}
export async function provaDestinazione(d) {
  const r = await invoke('destinazione_prova', { d: normalizza(d) })
  if (r.impronta && !d.impronta) d.impronta = r.impronta
  return r
}
export async function salvaDestinazione(d) {
  const n = d ? normalizza(d) : null
  await invoke('destinazione_salva', { d: n })
  // copia cifrata anche nell'archivio, così finisce nei backup e si ritrova su un altro PC
  if (stato.utente) await salvaSegretoLocale('backup_destinazione', n ? JSON.stringify(n) : null)
  bk.destinazione = n
}
export function descriviDestinazione(d) {
  if (!d) return 'nessuna'
  if (d.tipo === 'cartella') return d.percorso + (d.utente ? ` (utente ${d.utente})` : '')
  return `${d.tipo.toUpperCase()} ${d.utente}@${d.host}${d.porta ? ':' + d.porta : ''}${d.cartella ? '/' + d.cartella : ''}`
}

// --- esecuzione
function nomeFileBackup(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `Backup gestionale ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}.${p(d.getMinutes())}.oibak`
}
async function registra(voce) {
  bk.storico = [voce, ...bk.storico].slice(0, 30)
  await scriviMetaLocale('backup_storico', JSON.stringify(bk.storico))
}

/**
 * Esegue un backup. verso: percorso scelto a mano (backup "salva con nome"); altrimenti la destinazione configurata.
 * Restituisce la voce dello storico ({ esito: 'ok' | 'errore', ... }).
 */
export async function eseguiBackup({ verso = null, motivo = 'manuale' } = {}) {
  if (bk.inCorso) throw new Error('C\'è già un backup in corso.')
  if (!bk.chiavi) throw new Error('Attiva prima il backup con la password locale.')
  bk.inCorso = motivo === 'programmato' ? 'Backup programmato in corso…' : 'Backup in corso…'
  const il = new Date()
  const nome = verso ? verso.split(/[\\/]/).pop() : nomeFileBackup(il)
  try {
    if (stato.utente) await salvaPiano({}) // aggiorna la cartella documenti attuale
    const conteggi = stato.utente ? Object.fromEntries(Object.keys(COLONNE).map((t) => [t, righe(t).length])) : null
    const preventivi = (await metaLocale('preventivi_cartella')) || '' // leggibile anche con l'app bloccata
    const info = JSON.stringify({ formato: 2, creato_il: il.toISOString(), nome: (await metaLocale('email')) || '', motivo, conteggi,
      cartella_documenti: bk.piano.documenti_cartella || '', cartella_preventivi: preventivi })
    const db = await invoke('backup_percorso_copia')
    await copiaArchivio(db)
    const r = await invoke('backup_esegui', { chiavi: bk.chiavi, dbCopia: db, documenti: bk.piano.documenti_cartella || null, preventivi: preventivi || null,
      info, nome, copie: Number(bk.piano.copie) || 14, verso })
    if (!verso) bk.destinazione = await invoke('destinazione_leggi').catch(() => bk.destinazione)
    const voce = { il: il.toISOString(), esito: 'ok', motivo, dove: r.dove, byte: r.byte, documenti: r.documenti, preventivi: r.preventivi, tolte: r.tolte, conteggi,
      ...(r.preventivi_mancanti ? { avviso: `I file dei preventivi non sono nel backup: la cartella ${r.preventivi_mancanti} non è raggiungibile.` } : {}) }
    await registra(voce)
    return voce
  } catch (e) {
    const voce = { il: il.toISOString(), esito: 'errore', motivo, dove: verso || descriviDestinazione(bk.destinazione), errore: String(e?.message || e) }
    await registra(voce)
    return voce
  } finally {
    bk.inCorso = ''
  }
}

/** Backup manuale scegliendo dove salvarlo (finestra di Windows: cartella, NAS, Google Drive…). */
export async function backupSalvaConNome() {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const verso = await save({ title: 'Dove salvo il backup?', defaultPath: nomeFileBackup(),
    filters: [{ name: 'Backup del gestionale', extensions: ['oibak'] }] })
  if (!verso) return null
  return eseguiBackup({ verso })
}

// --- programmazione: gira mentre l'app è aperta, anche bloccata. A PC spento o app chiusa non parte:
// il backup saltato si fa alla riapertura dell'app.
function ultimoSlot(p, ora = new Date()) {
  const [h, m] = String(p.ora || '13:00').split(':').map(Number)
  const s = new Date(ora)
  s.setHours(h || 0, m || 0, 0, 0)
  if (p.frequenza === 'settimanale') {
    const diff = (s.getDay() - Number(p.giorno ?? 5) + 7) % 7
    s.setDate(s.getDate() - diff)
    if (s > ora) s.setDate(s.getDate() - 7)
  } else if (s > ora) s.setDate(s.getDate() - 1)
  return s
}
export function prossimoBackup(p = bk.piano) {
  const s = ultimoSlot(p)
  s.setDate(s.getDate() + (p.frequenza === 'settimanale' ? 7 : 1))
  const fatto = bk.storico.find((x) => x.motivo === 'programmato' && x.esito === 'ok')
  if (!fatto || new Date(fatto.il) < ultimoSlot(p)) return new Date() // in ritardo: parte appena possibile
  return s
}
function dovuto() {
  const p = bk.piano
  if (!p.attivo || !bk.chiavi || !bk.destinazione || bk.inCorso) return false
  const slot = ultimoSlot(p)
  const prog = bk.storico.filter((x) => x.motivo === 'programmato')
  const ok = prog.find((x) => x.esito === 'ok')
  if (ok && new Date(ok.il) >= slot) return false
  const ultimo = prog[0]
  // dopo un errore riprova ogni ora, non ogni 5 minuti
  if (ultimo && ultimo.esito === 'errore' && Date.now() - new Date(ultimo.il) < 3600e3) return false
  return true
}
let timer = null
export function avviaPianificatore() {
  if (timer || !localeCifrato()) return
  caricaBackup().catch(() => {})
  const controlla = async () => {
    if (!bk.pronto) await caricaBackup()
    if (dovuto()) await eseguiBackup({ motivo: 'programmato' })
  }
  setTimeout(controlla, 90e3) // poco dopo l'avvio recupera un backup saltato
  timer = setInterval(controlla, 5 * 60e3)
}

/** Avviso per il cruscotto e il menu: null se va tutto bene. */
export const avvisoBackup = computed(() => {
  if (!bk.pronto) return null
  const u = bk.storico[0]
  if (u?.esito === 'errore') return { livello: 'rosso', testo: `Ultimo backup non riuscito (${new Date(u.il).toLocaleString('it-IT')}): ${u.errore}` }
  if (u?.avviso) return { livello: 'rosso', testo: u.avviso }
  if (!bk.chiavi || !bk.piano.attivo) return { livello: 'arancio', testo: 'Backup programmato non attivo.' }
  const ok = bk.storico.find((x) => x.esito === 'ok')
  const limite = (bk.piano.frequenza === 'settimanale' ? 15 : 3) * 86400e3
  if (!ok || Date.now() - new Date(ok.il) > limite) return { livello: 'arancio', testo: `Nessun backup riuscito ${ok ? 'dal ' + new Date(ok.il).toLocaleDateString('it-IT') : 'finora'}.` }
  return null
})

// --- ripristino
export async function scegliBackup() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ multiple: false, directory: false, title: 'Scegli il backup del gestionale',
    filters: [{ name: 'Backup del gestionale', extensions: ['oibak'] }] })
}
export async function scaricaDaDestinazione(d, nome) {
  return invoke('backup_scarica', { d: normalizza(d), nome })
}

/** Apre il backup con la password e prepara i dati: non modifica nulla. Funziona anche con i backup della 0.3.0. */
export async function leggiBackup(percorso, password) {
  const a = await invoke('backup_apri', { percorso, password })
  let dati
  let info = {}
  try {
    if (a.formato === 1) dati = a.dati
    else {
      info = json(a.dati, {})
      dati = JSON.stringify(await leggiArchivioEsterno('ripristino.db', password))
    }
  } finally {
    if (a.formato !== 1) await invoke('backup_pulisci').catch(() => {})
  }
  const b = JSON.parse(dati)
  const conta = (t) => (b.tabelle?.[t] || []).filter((x) => !x.deleted).length
  const tutte = Object.fromEntries(Object.keys(COLONNE).map((t) => [t, conta(t)]))
  return { dati, documenti: a.documenti, preventivi: a.preventivi || 0, formato: a.formato, riepilogo: { creato_il: info.creato_il || b.creato_il, nome: b.utente?.nome,
    clienti: tutte.clienti, fatture: tutte.fatture, commesse: tutte.commesse, credenziali: tutte.credenziali, tabelle: tutte,
    n_preventivi: tutte.preventivi, cartella_preventivi: info.cartella_preventivi || '', server: !!b.account, gmail: !!b.segreti?.gmail, destinazione: json(b.segreti?.backup_destinazione, null),
    cartella: (b.tabelle?.impostazioni || []).find((x) => x.chiave === 'bollette_cartella' && !x.deleted)?.valore || info.cartella_documenti || '' } }
}

/** Sostituisce i dati del PC con il backup ed estrae i documenti nella cartella scelta. */
export async function ripristina(percorso, password, letto, cartellaDocumenti, cartellaPreventivi = '') {
  // prima i file: se la cartella non va bene i dati di questo PC non vengono toccati
  const estrai = (cartella, preventivi) => invoke('backup_estrai_documenti', { percorso, password, cartella, preventivi })
  const conPrev = letto.preventivi && cartellaPreventivi
  const conDoc = letto.documenti && cartellaDocumenti
  const preventivi = conPrev ? await estrai(cartellaPreventivi, true) : 0
  const documenti = conDoc ? await estrai(cartellaDocumenti, false) : 0
  await ripristinaBackup(letto.dati, password)
  if (conPrev) await scriviMetaLocale('preventivi_cartella', cartellaPreventivi)
  if (conDoc) await salvaImpostazione('bollette_cartella', cartellaDocumenti)
  // destinazione dei backup: torna nel Gestore credenziali di Windows di questo PC
  const d = json(await segretoLocale('backup_destinazione'), null)
  if (d) await invoke('destinazione_salva', { d }).catch(() => {})
  await caricaBackup()
  if (cartellaDocumenti) await salvaPiano({ documenti_cartella: cartellaDocumenti })
  return { documenti, preventivi }
}

export async function scegliCartellaDocumenti() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ directory: true, multiple: false, title: 'Cartella dove mettere i documenti (bollette dei trimestri)' })
}
export async function scegliCartella(titolo) {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ directory: true, multiple: false, title: titolo })
}
