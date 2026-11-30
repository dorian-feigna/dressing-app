// Service worker — stratégie de cache explicite et auditable.
//  • Navigation (HTML)            : réseau d'abord, cache en secours → l'app s'ouvre hors ligne
//                                   (y compris ouverte par un partage Android : ?url=…).
//  • /assets/ (fichiers hachés)   : cache d'abord (immuables).
//  • Modèle de détourage IMG.LY   : cache d'abord (téléchargé une seule fois, plusieurs dizaines de Mo).
//  • Partage Android vers Garde-robe (share_target POST, ./partage) : une image reçue est déposée dans le cache
//    « dressing-share » puis l'app s'ouvre sur #/embellir (retouche Gemini) ; un lien ou un texte est renvoyé
//    vers ./?url=…&text=… (import depuis un lien, comme avant).
//  • API GitHub, Gemini, Open-Meteo : JAMAIS mis en cache ici (données personnelles / authentifiées) ;
//    le hors-ligne de ces données est géré par l'application (localStorage + IndexedDB).

const VERSION = 'v14';
const APP_CACHE = `dressing-app-${VERSION}`;
const MODEL_CACHE = 'dressing-models';
const SHARE_CACHE = 'dressing-share';
const SHARE_KEY = '__partage__/image'; // même clé que src/services/enhance.js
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

/** Partage reçu (formulaire multipart) : image → cache + #/embellir ; lien ou texte → ./?url=… */
async function receiveShare(request) {
  const base = self.registration.scope;
  const form = await request.formData();
  const file = form.getAll('media').find((f) => f && typeof f !== 'string' && f.size > 0);
  if (file) {
    const cache = await caches.open(SHARE_CACHE);
    await cache.put(new URL(SHARE_KEY, base).href, new Response(file, { headers: { 'Content-Type': file.type || 'image/jpeg' } }));
    return Response.redirect(new URL('./#/embellir', base).href, 303);
  }
  const q = new URLSearchParams();
  for (const k of ['title', 'text', 'url']) { const v = form.get(k); if (typeof v === 'string' && v) q.set(k, v); }
  return Response.redirect(new URL(`./?${q}`, base).href, 303);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method === 'POST' && url.origin === self.location.origin && url.pathname.endsWith('/partage')) {
    event.respondWith(receiveShare(request));
    return;
  }
  if (request.method !== 'GET') return;

  if (url.hostname === 'staticimgly.com') {
    event.respondWith(cacheFirst(request, MODEL_CACHE));
    return;
  }
  if (url.origin !== self.location.origin) return; // API externes : comportement réseau normal

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request));
  } else if (url.pathname.includes('/assets/') || url.pathname.includes('/icons/')) {
    event.respondWith(cacheFirst(request, APP_CACHE));
  } else {
    event.respondWith(networkFirst(request));
  }
});
