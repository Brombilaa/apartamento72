/* Apartamento 72 — service worker: abre o app mesmo sem internet (dados precisam de conexão). */
const CACHE = 'ap72-v2';
const BASE = ['/', '/config.js', '/supabase-db.js', '/vendor/supabase.js', '/manifest.webmanifest', '/icons/icon-192.png', '/fonts/jakarta-latin.woff2'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return; // Supabase e fontes: direto na rede
  e.respondWith(fetch(r).then(res => {
    if (res.ok) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(r, cp)); }
    return res;
  }).catch(() => caches.match(r).then(m => m || caches.match('/'))));
});
