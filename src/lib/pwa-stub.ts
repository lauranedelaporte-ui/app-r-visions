/** Remplace `virtual:pwa-register` dans le build artefact (aucun service worker possible). */
export function registerSW(_opts?: unknown) {
  return () => Promise.resolve();
}
