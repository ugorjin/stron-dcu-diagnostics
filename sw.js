const CACHE_NAME = 'stron-dcu-diag-v16';
const ASSETS = [
  './',
  './index.html',
  './dashboard.html',
  './betse-starlink-guide.html',
  './udeni-starlink-guide.html',
  './starlink-fleet-plan.html',
  './css/styles.css',
  './js/dcu-catalog.js',
  './js/starlink-fleet-data.js',
  './js/diagnostics-engine.js',
  './js/sheets-sync.js',
  './js/app.js',
  './js/dashboard.js',
  './manifest.webmanifest'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  // Never intercept Apps Script API calls
  if (url.hostname.includes('script.google.com') || url.hostname.includes('googleusercontent.com')) {
    return;
  }
  if (event.request.method !== 'GET') return;

  // Network-first when online (always picks up fresh catalog/code), instant cache fallback offline
  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.ok && url.origin === self.location.origin) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request, { ignoreSearch: true }))
  );
});
