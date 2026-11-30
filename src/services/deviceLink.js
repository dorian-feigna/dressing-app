// Lien de connexion d'un autre appareil : transfère la configuration de CET appareil (dépôt GitHub + token,
// et en option clés IA et relais d'import) vers un téléphone, par QR code ou lien copié.
//
// Sécurité :
//  • La configuration voyage dans le fragment d'adresse (#/connexion?c=…), qui n'est jamais envoyé au serveur
//    (GitHub Pages ne le reçoit pas) ; l'app l'efface de l'adresse dès l'ouverture.
//  • Le lien contient le token : il ne doit pas être partagé (capture d'écran, messagerie publique…).

import { DEFAULT_SETTINGS } from './settings.js';

const VERSION = 1;

const b64url = (str) => {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach((b) => { bin += String.fromCharCode(b); });
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const unb64url = (s) => {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

/** Charge utile du lien (uniquement les réglages utiles à un autre appareil). */
export function devicePayload(settings, { includeAI = true } = {}) {
  const g = settings.github;
  const p = { v: VERSION, gh: { o: g.owner, r: g.repo, b: g.branch, t: g.token } };
  if (includeAI) {
    if (settings.gemini?.apiKey) p.gm = { k: settings.gemini.apiKey, m: settings.gemini.model, f: settings.gemini.fallbacks };
    if (settings.secondaire?.enabled && settings.secondaire.apiKey) p.sc = settings.secondaire;
    if (settings.importRelay?.url && settings.importRelay?.key) p.ir = { u: settings.importRelay.url, k: settings.importRelay.key };
  }
  return p;
}

export const encodeDeviceLink = (payload) => b64url(JSON.stringify(payload));

/** Décode et valide ; lève une erreur lisible si le lien est incomplet ou abîmé. */
export function decodeDeviceLink(code) {
  let p;
  try { p = JSON.parse(unb64url(String(code || ''))); } catch { throw new Error('Lien de connexion illisible (copie incomplète ?).'); }
  if (!p || p.v !== VERSION || !p.gh?.o || !p.gh?.r || !p.gh?.t) throw new Error('Lien de connexion incomplet : régénère-le depuis l’appareil déjà configuré.');
  return p;
}

/** Réglages de cet appareil après application du lien (météo, images et préférences locales conservées). */
export function applyDevicePayload(settings, p) {
  const next = {
    ...settings,
    storage: 'github',
    github: { owner: p.gh.o, repo: p.gh.r, branch: p.gh.b || 'main', token: p.gh.t },
  };
  if (p.gm) next.gemini = { ...(settings.gemini || DEFAULT_SETTINGS.gemini), apiKey: p.gm.k, model: p.gm.m || DEFAULT_SETTINGS.gemini.model, fallbacks: p.gm.f || DEFAULT_SETTINGS.gemini.fallbacks };
  if (p.sc) next.secondaire = { ...DEFAULT_SETTINGS.secondaire, ...p.sc };
  if (p.ir) next.importRelay = { url: p.ir.u, key: p.ir.k };
  return next;
}

/** Adresse complète à ouvrir sur l'autre appareil. */
export function deviceLinkUrl(payload, base = `${window.location.origin}${window.location.pathname}`) {
  return `${base}#/connexion?c=${encodeDeviceLink(payload)}`;
}
