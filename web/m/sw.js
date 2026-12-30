/* IsrBox Mobile PWA Service Worker — caches static shell only, never caches private API or file data */
const CACHE_NAME = 'isrbox-mobile-v2';
const SHELL_ASSETS = [
  '/m/manifest.json',
  '/m/icons/icon-192.png',
  '/m/icons/icon-512.png',
  '/m/icons/icon.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Never intercept API calls, downloads, WebDAV, or Collabora
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/webdav') ||
    url.pathname.startsWith('/cool') ||
    url.pathname.startsWith('/browser') ||
    url.search.includes('download_file') ||
    url.search.includes('ajax_') ||
    url.search.includes('logout')
  ) {
    return;
  }

  // Network-first for static mobile shell assets (CSS/JS/icons) with cache fallback
  if (url.pathname.startsWith('/m/css/') || url.pathname.startsWith('/m/js/') || url.pathname.startsWith('/m/icons/') || url.pathname === '/m/manifest.json') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok && res.type === 'basic') {
            const ct = (res.headers.get('content-type') || '').toLowerCase();
            if (!ct.includes('text/html')) {
              const copy = res.clone();
              caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
            }
          }
          return res;
        })
        .catch(() => caches.match(req).then((hit) => hit || new Response('Offline', { status: 503, statusText: 'Offline' })))
    );
  }
});
