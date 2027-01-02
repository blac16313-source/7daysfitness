/* 7DaysFitness management PWA service worker.
   Canonical app URL: https://7daysfitness.vercel.app/app/  (scope: /app/)
   This worker only caches static shell assets. It never reads or writes
   localStorage/sessionStorage (a service worker cannot access them), so
   updating the app never signs anyone out or clears saved session data.
   Bump VERSION (and the ?v= asset refs in app/index.html) on every release
   that changes shell assets, so old caches are dropped on activate. */
const VERSION = 'v20270102-profileuser1';
const CACHE = '7daysfitness-app-' + VERSION;
const ASSET_V = '20270102profileuser1';

/* Core shell: install fails (and the previous worker keeps serving) if any
   of these cannot be fetched, rather than activating a broken shell.
   Keep these ?v= values identical to app/index.html. */
const SHELL = [
  '/app/',
  '/app/index.html',
  '/app/app.css?v=' + ASSET_V,
  '/app/app.js?v=' + ASSET_V,
  '/app/config.js?v=' + ASSET_V,
  '/pwa.js?v=' + ASSET_V,
  '/manifest.webmanifest'
];

/* Best-effort extras: a missing icon (e.g. if a binary PNG could not be
   pushed) must never block the service-worker update. */
const EXTRAS = [
  '/icons/icon.svg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(SHELL)
        .then(() => Promise.all(EXTRAS.map((url) => cache.add(url).catch(() => null)))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((key) => key.startsWith('7daysfitness-') && key !== CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

/* Page can ask a waiting worker to take over immediately (pwa.js update
   banner). skipWaiting() on install normally makes this a no-op. */
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

function isShellAsset(url) {
  return url.pathname.startsWith('/app/')
    || url.pathname === '/manifest.webmanifest'
    || url.pathname === '/pwa.js'
    || url.pathname.startsWith('/icons/');
}

function cachePut(request, response) {
  if (response && response.ok && response.type === 'basic') {
    const copy = response.clone();
    caches.open(CACHE).then((cache) => cache.put(request, copy)).catch(() => null);
  }
  return response;
}

/* HTML/JS/CSS/manifest: always try the network first so a new deploy is
   picked up on the next load; fall back to the cached shell offline. */
function networkFirst(event) {
  return fetch(event.request)
    .then((response) => cachePut(event.request, response))
    .catch(() => caches.match(event.request, { ignoreSearch: true })
      .then((hit) => hit || (event.request.mode === 'navigate'
        ? caches.match('/app/index.html').then((shell) => shell || caches.match('/app/'))
        : Response.error())));
}

/* Icons/images rarely change and are versioned by filename: cache-first,
   refreshing the cache in the background. */
function cacheFirst(event) {
  return caches.match(event.request, { ignoreSearch: true }).then((hit) => {
    const network = fetch(event.request)
      .then((response) => cachePut(event.request, response))
      .catch(() => hit || Response.error());
    return hit || network;
  });
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  /* Never intercept Supabase/API or any cross-origin traffic: auth and data
     always go straight to the network, untouched by the cache. */
  if (url.origin !== self.location.origin) return;
  if (!isShellAsset(url)) return;
  if (url.pathname === '/sw.js') return;

  const dest = request.destination;
  if (request.mode === 'navigate' || dest === 'document'
      || dest === 'script' || dest === 'style' || dest === 'manifest'
      || /\.(?:html|js|css|webmanifest)$/.test(url.pathname)) {
    event.respondWith(networkFirst(event));
  } else {
    event.respondWith(cacheFirst(event));
  }
});
