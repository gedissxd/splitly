// Offline shell: network first for the app, cache as a fallback. Firestore keeps its own offline data.
const CACHE = 'splitly-mx5jr992';
const SHELL = ['./', './index.html', './styles.css?v=mx5jr992', './app.js?v=mx5jr992', './manifest.webmanifest', './icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const ocr = u.pathname.includes('/ocr/');
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    if (ocr) { const hit = await c.match(e.request); if (hit) return hit; }
    try {
      const r = await fetch(e.request);
      if (r.ok && (ocr || !u.pathname.endsWith('sw.js'))) c.put(e.request, r.clone());
      return r;
    } catch (err) {
      return (await c.match(e.request)) || (e.request.mode === 'navigate' ? c.match('./index.html') : Response.error());
    }
  })());
});
