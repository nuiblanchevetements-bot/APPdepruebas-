/* Service worker de nuiblanche: guarda la app para que abra sin conexión.
   Primero intenta la red (así siempre carga la última versión) y, si no hay conexión, usa la copia guardada. */
var CACHE = 'nuiblanche-v7';
var ARCHIVOS = ['./', './index.html', './manifest.json', './icon.png', './icon-192.png', './icon-512.png',
                './icon-192-maskable.png', './icon-512-maskable.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(ARCHIVOS); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req).then(function (r) {
      if (r && r.ok) { var copia = r.clone(); caches.open(CACHE).then(function (c) { c.put(req, copia); }); }
      return r;
    })['catch'](function () {
      return caches.match(req).then(function (m) { return m || caches.match('./index.html'); });
    })
  );
});
