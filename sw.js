// Furano Snow service worker.
// App shell: network-first, cached copy used offline.
// Weather data (JMA, Open-Meteo): network-first, falling back to the last saved copy when offline.
const VERSION = 'v2';
const SHELL = `shell-${VERSION}`;
const DATA = 'data-v1';
const SHELL_FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'jma-codes.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== DATA) await caches.delete(k);
    await self.clients.claim();
  })());
});

// AMeDAS files are named by 3-hour block, so new URLs keep arriving: keep the newest ~300.
async function trim(cache, max = 300) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

const isData = (url) =>
  url.hostname === 'api.open-meteo.com' ||
  (url.hostname === 'www.jma.go.jp' && url.pathname.startsWith('/bosai/'));

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (isData(url)) {
    // JMA weather icons rarely change: cache-first.
    if (url.pathname.startsWith('/bosai/forecast/img/')) {
      e.respondWith(caches.open(DATA).then(async (c) => (await c.match(req)) || fetch(req).then((r) => { if (r.ok) c.put(req, r.clone()); return r; })));
      return;
    }
    e.respondWith((async () => {
      const cache = await caches.open(DATA);
      try {
        const res = await fetch(req);
        if (res.ok) { await cache.put(req, res.clone()); trim(cache); }
        return res;
      } catch (err) {
        const hit = await cache.match(req, { ignoreSearch: false });
        if (!hit) throw err;
        const headers = new Headers(hit.headers);
        headers.set('x-sw-cache', '1');
        return new Response(await hit.blob(), { status: hit.status, statusText: hit.statusText, headers });
      }
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      // Network-first so a new deploy shows up straight away; the cached copy is the offline fallback.
      try {
        const r = await fetch(req);
        if (r.ok) cache.put(req, r.clone());
        return r;
      } catch {
        return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
      }
    })());
  }
});
