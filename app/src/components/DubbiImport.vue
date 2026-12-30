<script setup>
// Clienti in arrivo che assomigliano a uno già presente: decide Andrea, uno per uno.
defineProps({ dubbi: Array, scelte: Object })
</script>
<template>
  <div v-if="dubbi.length" class="banner arancio">
    <p style="margin-top:0"><b>{{ dubbi.length === 1 ? 'Un cliente assomiglia' : `${dubbi.length} clienti assomigliano` }} a uno che hai già.</b> Scegli tu prima di importare.</p>
    <div v-for="x in dubbi" :key="x.chiave" style="margin-bottom:8px">
      In arrivo: <b>{{ x.nome }}</b> {{ [x.piva, x.citta].filter(Boolean).join(' · ') }}<br />
      <select v-model="scelte[x.chiave]"><option :value="undefined" disabled>Scegli…</option>
        <option v-for="c in x.candidati" :key="c.id" :value="c.id">È lo stesso di: {{ [c.ragione_sociale, c.piva, c.citta].filter(Boolean).join(' · ') }}</option><option value="altro">È un altro cliente: creane uno nuovo</option></select>
    </div>
  </div>
</template>
