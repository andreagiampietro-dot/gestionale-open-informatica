// Archivio locale per l'app Windows: database SQLite nella cartella dati dell'utente.
// Ogni riga è salvata cifrata (AES-GCM) con una chiave derivata dalla password dell'utente:
// chi copia il file dal disco non può leggerne il contenuto.
import Database from '@tauri-apps/plugin-sql'
import { COLONNE } from './schema.js'
import { cifra, decifra } from './cifratura.js'

export function creaLocaleSqlite() {
  let db = null
  let chiave = null

  async function meta(k) {
    const r = await db.select('SELECT valore FROM meta WHERE chiave = $1', [k])
    return r.length ? r[0].valore : null
  }
  async function scriviMeta(k, v) {
    if (v === null) await db.execute('DELETE FROM meta WHERE chiave = $1', [k])
    else await db.execute('INSERT INTO meta (chiave, valore) VALUES ($1, $2) ON CONFLICT(chiave) DO UPDATE SET valore = excluded.valore', [k, v])
  }

  const locale = {
    cifrato: true,
    async apri() {
      db = await Database.load('sqlite:gestionale.db')
      await db.execute('PRAGMA journal_mode = WAL')
      for (const t of Object.keys(COLONNE)) {
        await db.execute(`CREATE TABLE IF NOT EXISTS ${t} (id TEXT PRIMARY KEY, dati TEXT NOT NULL, updated_at INTEGER NOT NULL)`)
      }
      await db.execute('CREATE TABLE IF NOT EXISTS in_uscita (tabella TEXT NOT NULL, id TEXT NOT NULL, PRIMARY KEY (tabella, id))')
      await db.execute('CREATE TABLE IF NOT EXISTS meta (chiave TEXT PRIMARY KEY, valore TEXT)')
    },
    meta,
    scriviMeta,
    impostaChiave(k) {
      chiave = k
    },
    async metaCifrato(k) {
      const v = await meta(k)
      return v === null ? null : decifra(chiave, v)
    },
    async scriviMetaCifrato(k, v) {
      await scriviMeta(k, v === null ? null : await cifra(chiave, v))
    },
    async leggiTutto() {
      const tabelle = {}
      for (const t of Object.keys(COLONNE)) {
        const righe = await db.select(`SELECT dati FROM ${t}`)
        tabelle[t] = await Promise.all(righe.map(async (r) => JSON.parse(await decifra(chiave, r.dati))))
      }
      const rev = await meta('rev')
      const inUscita = await db.select('SELECT tabella, id FROM in_uscita')
      return { tabelle, rev: rev ? Number(rev) : 0, inUscita }
    },
    async salva(tabella, righe) {
      // Il plugin SQL usa un pool di connessioni: niente BEGIN/COMMIT separati,
      // si scrive a blocchi con un solo INSERT multiplo (atomico per blocco).
      for (let i = 0; i < righe.length; i += 200) {
        const blocco = righe.slice(i, i + 200)
        const valori = []
        const segnaposto = []
        for (const [j, r] of blocco.entries()) {
          valori.push(r.id, await cifra(chiave, JSON.stringify(r)), r.updated_at)
          segnaposto.push(`($${j * 3 + 1}, $${j * 3 + 2}, $${j * 3 + 3})`)
        }
        await db.execute(
          `INSERT INTO ${tabella} (id, dati, updated_at) VALUES ${segnaposto.join(', ')}
           ON CONFLICT(id) DO UPDATE SET dati = excluded.dati, updated_at = excluded.updated_at`,
          valori,
        )
      }
    },
    async segnaInUscita(tabella, id) {
      await db.execute('INSERT OR IGNORE INTO in_uscita (tabella, id) VALUES ($1, $2)', [tabella, id])
    },
    async togliInUscita(elenco) {
      for (const { tabella, id } of elenco) {
        await db.execute('DELETE FROM in_uscita WHERE tabella = $1 AND id = $2', [tabella, id])
      }
    },
    async impostaRev(rev) {
      await scriviMeta('rev', String(rev))
    },
    /** Copia coerente dell'archivio (già cifrato) per il backup: funziona anche con l'app bloccata. */
    async copia(percorso) {
      await db.execute(`VACUUM INTO '${String(percorso).replaceAll("'", "''")}'`)
    },
    /** Legge un archivio estratto da un backup (nome relativo alla cartella dati) con la sua password. */
    async leggiArchivioEsterno(nome, password, segreti, chiari) {
      const { derivaChiave, controllaVerifica } = await import('./cifratura.js')
      const est = await Database.load('sqlite:' + nome)
      try {
        const m = async (k) => { const r = await est.select('SELECT valore FROM meta WHERE chiave = $1', [k]); return r.length ? r[0].valore : null }
        const sale = await m('sale')
        if (!sale) throw new Error('Nel backup manca il profilo.')
        const k = await derivaChiave(password, sale)
        if (!(await controllaVerifica(k, await m('verifica')))) throw new Error('Password errata per questo backup.')
        const mc = async (x) => { const v = await m(x); return v === null ? null : decifra(k, v) }
        const tabelle = {}
        for (const t of Object.keys(COLONNE)) {
          let righe = []
          try { righe = await est.select(`SELECT dati FROM ${t}`) } catch { /* tabella non ancora presente in quella versione */ }
          tabelle[t] = await Promise.all(righe.map(async (r) => JSON.parse(await decifra(k, r.dati))))
        }
        const out = await est.select('SELECT tabella, id FROM in_uscita').catch(() => [])
        return {
          formato: 1, utente: JSON.parse((await mc('utente')) || 'null'), account: JSON.parse((await mc('account')) || 'null'),
          token: await mc('token'), segreti: Object.fromEntries(await Promise.all(segreti.map(async (x) => [x, await mc(x)]))),
          meta_chiaro: Object.fromEntries(await Promise.all(chiari.map(async (x) => [x, await m(x)]))),
          rev: Number(await m('rev')) || 0, in_uscita: out.map((x) => `${x.tabella}|${x.id}`), tabelle,
        }
      } finally {
        await est.close(est.path).catch(() => {}) // senza percorso il plugin chiude anche l'archivio principale
      }
    },
    async svuota() {
      for (const t of Object.keys(COLONNE)) await db.execute(`DELETE FROM ${t}`)
      await db.execute('DELETE FROM in_uscita')
      await db.execute('DELETE FROM meta')
      chiave = null
    },
  }
  return locale
}
