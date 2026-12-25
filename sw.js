'use strict';
// Si cambias algún archivo de la app, sube este número para que el móvil se actualice.
const VERSION = 2;
const PREFIJO = 'donde-lo-guarde-v';
const CACHE = PREFIJO + VERSION;
const ARCHIVOS = ['./', 'estilos.css', 'app.js', 'manifest.webmanifest',
  'icono-192.png', 'icono-512.png', 'icono-adaptable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(ARCHIVOS.map((a) => new Request(a, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith(PREFIJO) && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  const clave = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(clave)).then((r) => r || fetch(e.request)));
});
