/* Trip Companion service worker: keeps the app and the locked trip on the phone for offline use. */
const CACHE = 'tc-v0.9.0-1';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'manifest.webmanifest', 'privacy.html',
 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon.png', 'trips/spain.enc.json'];

self.addEventListener('install', e => {
 e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, {cache: 'reload'})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
 e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('tc-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
 const req = e.request;
 if (req.method !== 'GET') return;
 const url = new URL(req.url);
 if (url.origin !== self.location.origin) return;
 // the trip file: network first, so updates arrive; the cached copy when offline
 if (url.pathname.includes('/trips/')) {
  e.respondWith(fetch(req).then(res => {
   if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(url.pathname.endsWith('.json') ? new Request(url.pathname) : req, copy)); }
   return res;
  }).catch(() => caches.match(req, {ignoreSearch: true}).then(r => r || caches.match(url.pathname))));
  return;
 }
 // app files: cache first, refreshed in the background
 e.respondWith(caches.open(CACHE).then(async c => {
  const hit = await c.match(req, {ignoreSearch: true});
  const net = fetch(req).then(res => { if (res.ok && res.type === 'basic') c.put(req, res.clone()); return res; }).catch(() => null);
  if (hit) { e.waitUntil(net); return hit; }
  const res = await net;
  if (res) return res;
  if (req.mode === 'navigate') { const shell = await c.match('index.html'); if (shell) return shell; }
  return new Response('Offline', {status: 503, headers: {'Content-Type': 'text/plain'}});
 }));
});
self.addEventListener('notificationclick', e => {
 e.notification.close();
 e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(ws => {
  for (const w of ws) if ('focus' in w) return w.focus();
  return self.clients.openWindow('./');
 }));
});
