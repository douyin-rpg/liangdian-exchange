/* Lumen Exchange service worker — installability, offline notice and a fast
 * cache for the app shell. API requests and cross-origin traffic are never
 * cached. Navigations remain network-first (with a hard timeout) so an online
 * visitor always receives the newest build. Static assets use
 * stale-while-revalidate: repeat launches paint immediately, then refresh. */
const CACHE_VERSION = 'lumen-shell-v2';
const OFFLINE_URL = '/offline.html';
const NAVIGATION_TIMEOUT_MS = 6500;
const PRECACHE = [
  '/',
  OFFLINE_URL,
  '/manifest.webmanifest',
  '/assets/app/icon-192.png',
  '/assets/app/icon-512.png',
  '/assets/app/icon-maskable-512.png',
  '/assets/app/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key.startsWith('lumen-shell-') && key !== CACHE_VERSION)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

function cacheable(response) {
  return response && response.ok && response.type === 'basic';
}

async function fetchWithTimeout(request, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(request, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function networkFirst(request) {
  const cache = await caches.open(CACHE_VERSION);
  const url = new URL(request.url);
  const navigationKey = new Request(`${url.origin}${url.pathname}`);
  try {
    const response = await fetchWithTimeout(request, NAVIGATION_TIMEOUT_MS);
    if (cacheable(response)) await cache.put(navigationKey, response.clone());
    if (response.ok) return response;
  } catch {
    // The cache below is the offline / slow-network fallback.
  }
  const cached = await cache.match(request, { ignoreSearch: true });
  if (cached) return cached;
  if (request.mode === 'navigate') return (await cache.match(OFFLINE_URL)) || Response.error();
  throw new Error('offline');
}

async function staleWhileRevalidate(event) {
  const request = event.request;
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request, { ignoreSearch: true });
  const refresh = fetch(request).then(async (response) => {
    if (cacheable(response)) await cache.put(request, response.clone());
    return response;
  });
  if (cached) {
    event.waitUntil(refresh.catch(() => {}));
    return cached;
  }
  return refresh;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request).catch(async () => {
      const cached = await caches.match(OFFLINE_URL);
      if (cached) return cached;
      return Response.error();
    }));
    return;
  }

  event.respondWith(staleWhileRevalidate(event).catch(async () => {
    if (request.mode === 'navigate') {
      const cached = await caches.match(OFFLINE_URL);
      if (cached) return cached;
    }
    return Response.error();
  }));
});
