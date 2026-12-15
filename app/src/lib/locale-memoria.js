// Archivio locale per la versione web: i dati restano in memoria e si ricaricano dal server a ogni apertura.
export function creaLocaleMemoria() {
  return {
    cifrato: false,
    async apri() {},
    async leggiTutto() {
      return { tabelle: {}, rev: 0, inUscita: [] }
    },
    async salva() {},
    async segnaInUscita() {},
    async togliInUscita() {},
    async impostaRev() {},
    async svuota() {},
  }
}
