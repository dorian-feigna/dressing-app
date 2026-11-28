// Relais d'import Garde-robe — Cloudflare Worker (offre gratuite : 100 000 requêtes / jour).
//
// Rôle : lire une page produit ou une photo d'une boutique en ligne pour l'application, que le navigateur
// ne peut pas lire directement (protection CORS). Le relais ne fait que transmettre : aucune donnée n'est
// stockée, aucune analyse n'est faite ici (l'application analyse la page elle-même).
//
// Sécurité :
//  • RELAY_KEY (secret)       : clé partagée, envoyée par l'application dans l'en-tête X-Relay-Key ;
//  • ALLOWED_ORIGINS (texte)  : origines autorisées, séparées par des virgules (ex. https://ton-pseudo.github.io) ;
//  • seules les pages HTML et les images publiques (http/https) sont relayées, 15 Mo maximum ;
//  • adresses locales et privées refusées.

const MAX_BYTES = 15 * 1024 * 1024;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function isPrivateHost(host) {
  const h = host.toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.localhost')) return true;
  if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.)/.test(h)) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(h)) return true;
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) return true;
  return false;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
    const originOk = allowed.includes(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const cors = {
      'Access-Control-Allow-Origin': originOk ? origin : 'null',
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Access-Control-Allow-Headers': 'X-Relay-Key',
      'Access-Control-Expose-Headers': 'X-Final-Url, Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const reply = (status, text) => new Response(text, { status, headers: { ...cors, 'Content-Type': 'text/plain; charset=utf-8' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return reply(405, 'Méthode non autorisée');
    if (!originOk) return reply(403, `Origine non autorisée : ${origin || '(aucune)'}. Ajoute-la dans ALLOWED_ORIGINS.`);
    if (!env.RELAY_KEY || request.headers.get('X-Relay-Key') !== env.RELAY_KEY) return reply(401, 'Clé du relais invalide.');

    let target;
    try { target = new URL(new URL(request.url).searchParams.get('url') || ''); } catch { return reply(400, 'Paramètre url manquant ou invalide.'); }
    if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) return reply(400, 'Adresse non autorisée.');
    if (target.searchParams.get('ping') === 'garde-robe' && target.hostname === 'example.com') return reply(200, 'ok');

    let res;
    try {
      res = await fetch(target.toString(), {
        redirect: 'follow',
        headers: {
          'User-Agent': UA,
          Accept: 'text/html,application/xhtml+xml,image/avif,image/webp,image/*;q=0.9,*/*;q=0.8',
          'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.7',
        },
      });
    } catch (e) {
      return reply(502, `Site injoignable : ${e.message}`);
    }
    const type = res.headers.get('Content-Type') || '';
    if (!/^(text\/html|application\/xhtml\+xml|image\/)/i.test(type)) return reply(415, `Contenu non pris en charge (${type || 'inconnu'}).`);
    if (Number(res.headers.get('Content-Length') || 0) > MAX_BYTES) return reply(413, 'Fichier trop volumineux.');
    return new Response(res.body, {
      status: res.status,
      headers: { ...cors, 'Content-Type': type, 'X-Final-Url': res.url, 'Cache-Control': 'no-store' },
    });
  },
};
