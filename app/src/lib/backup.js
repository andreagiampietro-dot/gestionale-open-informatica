// Backup completo dell'app Windows (dati + cartella documenti) e ripristino su un altro PC.
import { datiPerBackup, ripristinaBackup, impostazione, salvaImpostazione, controllaPasswordLocale, segretoLocale, salvaSegretoLocale, stato } from './dati.js'

async function invoke(cmd, args) {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke(cmd, args)
}

/** Crea il file .oibak cifrato con la password locale. Restituisce { percorso, documenti, byte } o null se annullato. */
export async function creaBackup(password) {
  if (!(await controllaPasswordLocale(password))) throw new Error('La password locale non è corretta.')
  const { save } = await import('@tauri-apps/plugin-dialog')
  const percorso = await save({ title: 'Salva il backup del gestionale',
    defaultPath: `Backup gestionale ${new Date().toISOString().slice(0, 10)}.oibak`,
    filters: [{ name: 'Backup del gestionale', extensions: ['oibak'] }] })
  if (!percorso) return null
  const documenti = impostazione('bollette_cartella') || null
  const r = await invoke('crea_backup', { destinazione: percorso, password, dati: await datiPerBackup(), documenti })
  await salvaImpostazione('ultimo_backup', JSON.stringify({ il: new Date().toISOString().slice(0, 10), file: percorso, documenti: r.documenti }))
  return { percorso, ...r }
}

export async function scegliBackup() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ multiple: false, directory: false, title: 'Scegli il backup del gestionale',
    filters: [{ name: 'Backup del gestionale', extensions: ['oibak'] }] })
}

/** Apre il backup con la password: { dati (testo), documenti (n), riepilogo }. Non modifica nulla. */
export async function leggiBackup(percorso, password) {
  const r = await invoke('leggi_backup', { percorso, password })
  const b = JSON.parse(r.dati)
  const conta = (t) => (b.tabelle?.[t] || []).filter((x) => !x.deleted).length
  return { ...r, riepilogo: { creato_il: b.creato_il, nome: b.utente?.nome, clienti: conta('clienti'), fatture: conta('fatture'),
    commesse: conta('commesse'), credenziali: conta('credenziali'), server: !!b.account, gmail: !!b.segreti?.gmail,
    cartella: (b.tabelle?.impostazioni || []).find((x) => x.chiave === 'bollette_cartella' && !x.deleted)?.valore || '' } }
}

/** Sostituisce i dati del PC con il backup ed estrae i documenti nella cartella scelta. */
export async function ripristina(percorso, password, letto, cartellaDocumenti) {
  await ripristinaBackup(letto.dati, password)
  let documenti = 0
  if (letto.documenti && cartellaDocumenti) {
    documenti = await invoke('estrai_documenti_backup', { percorso, password, cartella: cartellaDocumenti })
    await salvaImpostazione('bollette_cartella', cartellaDocumenti)
  }
  return { documenti }
}

export async function scegliCartellaDocumenti() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  return open({ directory: true, multiple: false, title: 'Cartella dove mettere i documenti (bollette dei trimestri)' })
}

// --- server FTP / SFTP per i backup (credenziali cifrate solo su questo PC)
export async function confRemoto() {
  const v = await segretoLocale('backup_remoto')
  return v ? JSON.parse(v) : null
}
export async function salvaConfRemoto(c) {
  await salvaSegretoLocale('backup_remoto', c ? JSON.stringify(c) : null)
}
export function normalizzaConf(c) {
  return { protocollo: c.protocollo === 'ftp' ? 'ftp' : 'sftp', host: (c.host || '').trim(), porta: Number(c.porta) || null,
    utente: (c.utente || '').trim(), password: c.password || '', cartella: (c.cartella || '').trim(), impronta: c.impronta || null }
}

/** Prova il collegamento e restituisce i backup presenti. Con salva=true memorizza l'impronta SFTP vista la prima volta. */
export async function elencaRemoto(c, salva = false) {
  const conf = normalizzaConf(c)
  const r = await invoke('elenca_remoto', { conf })
  if (r.impronta && !conf.impronta) {
    c.impronta = r.impronta
    if (salva) await salvaConfRemoto(normalizzaConf(c))
  }
  return r
}

export async function creaBackupRemoto(password) {
  if (!(await controllaPasswordLocale(password))) throw new Error('La password locale non è corretta.')
  const c = await confRemoto()
  if (!c?.host) throw new Error('Configura prima il server per i backup.')
  const nome = `Backup gestionale ${new Date().toISOString().slice(0, 16).replace('T', ' ').replace(':', '.')}.oibak`
  const documenti = impostazione('bollette_cartella') || null
  const r = await invoke('backup_remoto', { conf: normalizzaConf(c), nome, password, dati: await datiPerBackup(), documenti })
  if (r.impronta && !c.impronta) await salvaConfRemoto({ ...c, impronta: r.impronta })
  const dove = `${c.protocollo.toUpperCase()} ${c.host}${c.cartella ? '/' + c.cartella : ''}/${nome}`
  await salvaImpostazione('ultimo_backup', JSON.stringify({ il: new Date().toISOString().slice(0, 10), file: dove, documenti: r.documenti }))
  return { percorso: dove, ...r }
}

/** Scarica un backup dal server in una cartella temporanea: restituisce il percorso locale. */
export async function scaricaRemoto(c, nome) {
  return invoke('scarica_remoto', { conf: normalizzaConf(c), nome })
}
export const haProfilo = () => !!stato.utente
