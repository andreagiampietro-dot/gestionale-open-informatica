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
