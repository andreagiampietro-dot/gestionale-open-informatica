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
  .catch((e) => {
    console.error(e)
    stato.pronto = true
    stato.erroreSync = 'Avvio non riuscito: ' + e.message
  })
createApp(App).use(router).mount('#app')
