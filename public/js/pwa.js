// Register the installable web-app shell on every Lumen page.
let requested = false;

export function initPwa() {
  if (requested || typeof navigator === 'undefined') return;
  requested = true;
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const register = () => {
  navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' }).catch((error) => {
      console.warn('[pwa] service worker registration failed', error);
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

initPwa();
