// Furano Snow service worker.
// App shell: network-first, cached copy used offline.
// Weather data (JMA, Open-Meteo): network-first, falling back to the last saved copy when offline or
// when the service refuses (Open-Meteo has hourly and daily request limits). Open-Meteo copies under
// an hour old are reused without a request, which keeps reloads from using up that limit. AMeDAS files
// hold 3 hours each and never change once those hours are over, so finished ones are fetched only once.
const VERSION = 'v7';
const SHELL = `shell-${VERSION}`;
const DATA = 'data-v1';
const SHELL_FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'jma-codes.js', 'met.js', 'manifest.webmanifest',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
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

const FRESH_MS = 60 * 60 * 1000;
// When a 3-hour AMeDAS file is complete, with 15 minutes to spare for late readings.
function finishedAt(url) {
  const m = url.pathname.match(/\/amedas\/data\/point\/\d+\/(\d{4})(\d\d)(\d\d)_(\d\d)\.json$/);
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], m[4] - 9 + 3, 15) : Infinity; // file names are in Japan time
}
async function withHeaders(res, extra) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  return new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers });
}

const isData = (url) =>
  url.hostname === 'api.open-meteo.com' ||
  url.hostname === 'api.met.no' ||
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
      const hit = await cache.match(req);
      const savedAt = Number(hit?.headers.get('x-saved-at'));
      if (hit && url.hostname === 'api.open-meteo.com' && Date.now() - savedAt < FRESH_MS) return hit;
      if (hit && savedAt > finishedAt(url)) return hit;
      try {
        const res = await fetch(req);
        if (res.ok) {
          await cache.put(req, await withHeaders(res.clone(), { 'x-saved-at': String(Date.now()) }));
          trim(cache);
        } else if (hit && (res.status === 429 || res.status >= 500)) {
          return withHeaders(hit, { 'x-sw-cache': res.status === 429 ? 'limited' : 'error', 'x-retry-after': res.headers.get('retry-after') || '' });
        }
        return res;
      } catch (err) {
        if (!hit) throw err;
        return withHeaders(hit, { 'x-sw-cache': 'offline' });
      }
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    e.respondWith((async () => {
      const cache = await caches.open(SHELL);
      // Network-first so a new deploy shows up straight away; the cached copy is the offline fallback.
      try {
        const r = await fetch(req, { cache: 'no-cache' }); // skip the browser's own cache, or updates lag
        if (r.ok) cache.put(req, r.clone());
        return r;
      } catch {
        return (await cache.match(req, { ignoreSearch: true })) || (req.mode === 'navigate' ? cache.match('index.html') : Response.error());
      }
    })());
  }
});
