<script setup>
// Dove salvare i backup. v-model: { tipo, percorso, host, porta, utente, password, cartella, impronta }
import { scegliCartella } from '../lib/backup.js'
const d = defineModel({ type: Object, required: true })
async function sfoglia() {
  const c = await scegliCartella('Cartella dei backup (anche NAS o Google Drive)')
  if (c) d.value.percorso = c
}
</script>
<template>
  <div class="campi">
    <label>Tipo
      <select v-model="d.tipo">
        <option value="cartella">Cartella del PC, NAS o Google Drive</option>
        <option value="sftp">Server SFTP (cifrato, consigliato)</option>
        <option value="ftp">Server FTP</option>
      </select>
    </label>
    <template v-if="d.tipo === 'cartella'">
      <label>Percorso
        <span class="riga-campo"><input v-model="d.percorso" placeholder="es. \\NAS\backup\gestionale oppure G:\Il mio Drive\Backup" /><button type="button" @click="sfoglia">Sfoglia…</button></span>
      </label>
      <div class="due">
        <label>Utente del NAS (facoltativo)<input v-model="d.utente" autocomplete="off" placeholder="solo se il NAS lo chiede" /></label>
        <label>Password del NAS<input v-model="d.password" type="password" autocomplete="new-password" /></label>
      </div>
      <p class="muto">Per un NAS scrivi il percorso di rete (\\nome-nas\cartella). Utente e password servono solo se Windows non è già collegato al NAS.
        Per Google Drive usa la cartella di Drive per desktop.</p>
    </template>
    <template v-else>
      <div class="due">
        <label>Server<input v-model="d.host" placeholder="es. backup.miodominio.it" autocomplete="off" /></label>
        <label>Porta<input v-model.number="d.porta" type="number" :placeholder="d.tipo === 'ftp' ? '21' : '22'" /></label>
      </div>
      <div class="due">
        <label>Utente<input v-model="d.utente" autocomplete="off" /></label>
        <label>Password<input v-model="d.password" type="password" autocomplete="new-password" /></label>
      </div>
      <label>Cartella sul server<input v-model="d.cartella" placeholder="es. backup/gestionale (vuoto: cartella iniziale)" /></label>
      <p v-if="d.tipo === 'ftp'" class="errore">Con l'FTP semplice utente e password viaggiano in chiaro sulla rete: usalo solo nella rete dell'ufficio o se il server non offre SFTP. Il file di backup resta comunque cifrato.</p>
      <p v-if="d.tipo === 'sftp' && d.impronta" class="muto">Impronta del server: {{ d.impronta }} <a href="#" @click.prevent="d.impronta = null">Dimentica impronta</a></p>
      <p v-else-if="d.tipo === 'sftp'" class="muto">Al primo collegamento il gestionale memorizza l'impronta del server: se un giorno cambia, il collegamento si blocca.</p>
    </template>
  </div>
</template>
