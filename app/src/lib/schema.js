// Deve corrispondere a Sync::TABELLE in server/src/Sync.php
export const COLONNE = {
  clienti: ['codice', 'ragione_sociale', 'provenienza', 'cod_open', 'cod_man', 'tipo', 'settore', 'priorita',
    'stato', 'citta', 'prov', 'cap', 'indirizzo', 'piva', 'email', 'telefono', 'referente', 'postazioni',
    'servizi_attuali', 'prossima_azione', 'data_prossima_azione', 'ultima_fattura', 'note'],
  catalogo: ['servizio', 'linea', 'tipo', 'prezzo', 'descrizione', 'ordine', 'attivo'],
  proposte: ['cliente_id', 'servizio', 'ordine', 'stato', 'motivo'],
  trattative: ['cliente_id', 'servizio', 'fase', 'valore_una_tantum', 'canone_mensile', 'data_apertura',
    'prossima_azione', 'data_prossima_azione', 'note'],
  scadenze: ['cliente_id', 'tipo', 'descrizione', 'data_scadenza', 'stato', 'note'],
  attivita: ['cliente_id', 'data', 'tipo', 'testo'],
  fatturato: ['cliente_id', 'anno', 'fonte', 'importo'],
  credenziali: ['cliente_id', 'dati'],
  impostazioni: ['chiave', 'valore'],
}
