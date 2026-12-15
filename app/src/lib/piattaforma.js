// true quando l'interfaccia gira dentro l'app Windows (Tauri)
export const desktop = typeof window !== 'undefined' && !!window.__TAURI_INTERNALS__

/** Apre un indirizzo nel browser predefinito (anche dall'app Windows). */
export async function apriLink(url) {
  if (!/^https?:\/\//i.test(url)) return
  if (desktop) {
    const { openUrl } = await import('@tauri-apps/plugin-opener')
    await openUrl(url)
  } else {
    window.open(url, '_blank', 'noopener')
  }
}

/** App Windows: fa scegliere un backup Easyfatt e lo legge. Restituisce { percorso, dati } o null se annullato. */
export async function leggiEasyfatt() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const percorso = await open({ multiple: false, directory: false, title: 'Scegli il backup di Easyfatt',
    filters: [{ name: 'Backup o archivio Easyfatt', extensions: ['bef', 'eft'] }] })
  if (!percorso) return null
  const { invoke } = await import('@tauri-apps/api/core')
  return { percorso, dati: await invoke('leggi_easyfatt', { percorso }) }
}
