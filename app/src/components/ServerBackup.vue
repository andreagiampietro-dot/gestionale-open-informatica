<script setup>
// Dati del server FTP/SFTP per i backup. v-model: oggetto { protocollo, host, porta, utente, password, cartella, impronta }
const c = defineModel({ type: Object, required: true })
</script>
<template>
  <div class="modulo">
    <label>Protocollo
      <select v-model="c.protocollo"><option value="sftp">SFTP (cifrato, consigliato)</option><option value="ftp">FTP</option></select>
    </label>
    <label>Server<input v-model="c.host" placeholder="es. backup.miodominio.it o 192.168.1.10" autocomplete="off" /></label>
    <label>Porta<input v-model.number="c.porta" type="number" :placeholder="c.protocollo === 'ftp' ? '21' : '22'" /></label>
    <label>Utente<input v-model="c.utente" autocomplete="off" /></label>
    <label>Password<input v-model="c.password" type="password" autocomplete="new-password" /></label>
    <label>Cartella sul server<input v-model="c.cartella" placeholder="es. backup/gestionale (vuoto = cartella iniziale)" /></label>
  </div>
  <p v-if="c.protocollo === 'ftp'" class="errore">Con l'FTP semplice utente e password viaggiano in chiaro sulla rete: usalo solo nella rete dell'ufficio o se il server non offre SFTP.
    Il file di backup resta comunque cifrato.</p>
  <p v-if="c.protocollo === 'sftp' && c.impronta" class="muto">Impronta del server memorizzata: {{ c.impronta }}
    <a href="#" @click.prevent="c.impronta = null">Dimentica impronta</a></p>
  <p v-else-if="c.protocollo === 'sftp'" class="muto">Al primo collegamento il gestionale memorizza l'impronta del server: se un giorno cambia, il collegamento si blocca.</p>
</template>
