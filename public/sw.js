// Service worker — stratégie de cache explicite et auditable.
//  • Navigation (HTML)            : réseau d'abord, cache en secours → l'app s'ouvre hors ligne
//                                   (y compris ouverte par un partage Android : ?url=…).
//  • /assets/ (fichiers hachés)   : cache d'abord (immuables).
//  • /models/ (corps 3D)         : cache d'abord, renouvelés à chaque changement de VERSION.
//  • Modèle de détourage IMG.LY   : cache d'abord (téléchargé une seule fois, plusieurs dizaines de Mo).
//  • API GitHub, Gemini, Open-Meteo : JAMAIS mis en cache ici (données personnelles / authentifiées) ;
//    le hors-ligne de ces données est géré par l'application (localStorage + IndexedDB).

const VERSION = 'v5';
const APP_CACHE = `dressing-app-${VERSION}`;
const MODEL_CACHE = 'dressing-models';
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icons/icon.svg', './icons/icon-192.png', './icons/icon-512.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('dressing-app-') && k !== APP_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

async function cacheFirst(request, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) cache.put(request, res.clone());
  return res;
}

/** Réseau d'abord ; clé de cache sans paramètres d'adresse (un lien partagé ?url=… ne crée pas d'entrée). */
async function networkFirst(request) {
  const cache = await caches.open(APP_CACHE);
  const u = new URL(request.url);
  const key = u.origin + u.pathname;
  try {
    const res = await fetch(request);
    if (res.ok) cache.put(key, res.clone());
    return res;
  } catch {
    return (await cache.match(key)) || (await cache.match('./index.html')) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  if (url.hostname === 'staticimgly.com') {
    event.respondWith(cacheFirst(request, MODEL_CACHE));
    return;
  }
  if (url.origin !== self.location.origin) return; // API externes : comportement réseau normal

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
  } else if (url.pathname.includes('/assets/') || url.pathname.includes('/icons/') || url.pathname.includes('/models/')) {
    event.respondWith(cacheFirst(request, APP_CACHE));
  } else {
    event.respondWith(networkFirst(request));
  }
});
