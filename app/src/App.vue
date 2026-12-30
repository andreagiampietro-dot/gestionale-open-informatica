<script setup>
import { computed } from 'vue'
import { stato, impostaProvenienza, sincronizza, blocca, impostazione } from './lib/dati.js'
import { desktop, apriLink } from './lib/piattaforma.js'
import { avvisoBackup } from './lib/backup.js'
import Accesso from './views/Accesso.vue'
import Sblocco from './views/Sblocco.vue'
import PrimoAvvio from './views/PrimoAvvio.vue'
import ConfermaClaude from './components/ConfermaClaude.vue'

const opzioni = [
  ['Tutti', 'Tutti'],
  ['Open Informatica', 'Open Informatica'],
  ['Man Evotech', 'Man Evotech'],
  ['Entrambi', 'Entrambi'],
]
const statoSync = computed(() => {
  if (desktop && !stato.account) return { classe: 'locale', testo: 'Solo su questo PC' }
  if (stato.erroreSync) return { classe: 'errore', testo: stato.online ? stato.erroreSync : 'Non in linea' }
  if (stato.sincronizzando) return { classe: 'attesa', testo: 'Sincronizzazione…' }
  if (stato.inUscita.size) return { classe: 'attesa', testo: `${stato.inUscita.size} modifiche da inviare` }
  return { classe: '', testo: stato.ultimaSync ? 'Sincronizzato ' + stato.ultimaSync.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : 'Pronto' }
})
</script>

<template>
  <div v-if="!stato.pronto" class="accesso"><p class="muto">Caricamento…</p></div>
  <PrimoAvvio v-else-if="stato.primoAvvio" />
  <Sblocco v-else-if="stato.bloccato" />
  <Accesso v-else-if="!stato.utente" />
  <div v-else class="app">
    <nav class="menu">
      <div class="marchio">Open Informatica<br /><span class="muto" style="color:#b9cde2">Gestionale clienti</span></div>
      <router-link to="/" exact-active-class="router-link-active">Cruscotto</router-link>
      <router-link to="/clienti">Clienti</router-link>
      <router-link to="/analisi">Analisi ricavi</router-link>
      <router-link to="/ricorrenti">Ricorrenti e scadenziario</router-link>
      <router-link to="/commesse">Commesse e canoni</router-link>
      <router-link to="/preventivi">Preventivi</router-link>
      <router-link to="/trattative">Trattative</router-link>
      <router-link to="/scadenze">Scadenze</router-link>
      <router-link to="/catalogo">Catalogo servizi</router-link>
      <router-link to="/bollette">Bollette e utenze</router-link>
      <router-link to="/cassaforte">Cassaforte</router-link>
      <router-link v-if="desktop" to="/backup">Backup <span v-if="avvisoBackup" class="pallino-menu" :class="avvisoBackup.livello"></span></router-link>
      <router-link to="/impostazioni">Impostazioni</router-link>
      <a v-if="impostazione('link_man')" href="#" @click.prevent="apriLink(impostazione('link_man'))">Gestionale Man Evotech ↗</a>
      <div class="piede">{{ stato.utente.nome }}<br />{{ desktop ? 'App Windows' : 'Versione web' }}<br /><a v-if="desktop" href="#" style="padding:4px 0;color:#dbe7f3" @click.prevent="blocca">Blocca</a></div>
    </nav>
    <main class="principale">
      <div class="barra">
        <span class="muto" title="Tutti: le due aziende affiancate. Open Informatica / Man Evotech: solo i clienti e i documenti di quella azienda (i clienti in comune compaiono in entrambe). Entrambi: solo i clienti in comune.">Azienda</span>
        <div class="segmenti">
          <button v-for="[v, t] in opzioni" :key="v" :class="{ attivo: stato.provenienza === v }" @click="impostaProvenienza(v)">{{ t }}</button>
        </div>
        <div class="sync" :title="stato.erroreSync || ''">
          <span class="pallino" :class="statoSync.classe"></span>{{ statoSync.testo }}
          <router-link v-if="desktop && !stato.account" to="/impostazioni" class="bottone piccolo">Collega server</router-link>
          <button v-else class="piccolo" :disabled="stato.sincronizzando" @click="sincronizza().catch(() => {})">Sincronizza</button>
        </div>
      </div>
      <div class="contenuto"><router-view :key="$route.fullPath" /></div>
    </main>
    <ConfermaClaude v-if="desktop" />
  </div>
</template>
