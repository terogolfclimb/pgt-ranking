// Sovelluksen kuori välimuistiin; config.json ja tulokset haetaan aina verkosta (varalla välimuisti).
const CACHE = 'pgt-v4';
const SHELL = ['./', 'index.html', 'app.js?v=4', 'icon.svg', 'icon-192.png', 'manifest.webmanifest', 'bg.jpg', 'bg-800.jpg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  if (u.pathname.endsWith('config.json')) { e.respondWith(fetch(e.request).catch(() => caches.match(e.request))); return; }
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
});
