import { createApp } from 'vue'
import App from './App.vue'
import { router } from './router.js'
import { avvia, stato } from './lib/dati.js'
import './stile.css'

window.addEventListener('beforeunload', (e) => {
  if (stato.inUscita.size) {
    e.preventDefault()
    e.returnValue = ''
  }
})

avvia()
  .then(async () => {
    const { desktop } = await import('./lib/piattaforma.js')
    if (desktop) {
      (await import('./lib/backup.js')).avviaPianificatore()
      ;(await import('./lib/connettore.js')).avviaConnettore().catch((e) => console.error(e))
    }
  })
  .catch((e) => {
    console.error(e)
    stato.pronto = true
    stato.erroreSync = 'Avvio non riuscito: ' + e.message
  })
createApp(App).use(router).mount('#app')
