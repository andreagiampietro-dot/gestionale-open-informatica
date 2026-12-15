// Copia la build dell'interfaccia in server/public (lascia intatta la cartella api).
import { cpSync, rmSync, existsSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const qui = dirname(fileURLToPath(import.meta.url))
const dist = join(qui, '..', 'dist')
const pub = join(qui, '..', '..', 'server', 'public')
for (const vecchio of ['assets', 'index.html']) {
  const p = join(pub, vecchio)
  if (existsSync(p)) rmSync(p, { recursive: true, force: true })
}
cpSync(dist, pub, { recursive: true })
console.log('Interfaccia copiata in', pub)
