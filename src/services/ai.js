// Orchestrateur IA — résilience face aux surcharges (503), quotas (429) et pannes :
//   1. Gemini, modèle principal : jusqu'à 3 nouvelles tentatives à délai croissant (1,5 s → 4 s → 9 s,
//      ou le délai « Retry-After » imposé par le serveur) ;
//   2. Gemini, modèles de secours (autres Flash / Flash-Lite), une tentative chacun ;
//   3. fournisseur secondaire compatible OpenAI (OpenRouter / Groq), s'il est configuré.
// Une erreur définitive (clé invalide, 4xx hors 429) arrête la chaîne du fournisseur concerné.
// Toutes les étapes sont journalisées via onStatus pour rester visibles dans l'interface.

import { AIError, geminiGenerate } from './gemini.js';
import { compatGenerate } from './openaiCompat.js';
import { blobToBase64 } from '../lib/image.js';
import { CATEGORIES, COUPES, MOTIFS, SAISONS, SOUS_CATEGORIES, sanitizeGarment } from '../data/schema.js';
import { formesDe } from '../data/formes.js';

export const RETRY_DELAYS = [1500, 4000, 9000];
const RETRYABLE = (s) => s === 0 || s === 408 || s === 429 || s >= 500;
const wait = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Annulé', 'AbortError')); });
});

/** Exécute fn avec nouvelles tentatives sur erreurs transitoires. */
export async function withRetry(fn, { delays = RETRY_DELAYS, onRetry, signal } = {}) {
  let last;
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (e.name === 'AbortError' || !RETRYABLE(e.status ?? 0) || attempt === delays.length) throw e;
      const delay = e.retryAfter ? Math.min(30000, e.retryAfter * 1000) : delays[attempt];
      onRetry?.({ attempt: attempt + 1, delay, error: e });
      await wait(delay, signal);
    }
  }
  throw last;
}

/**
 * Appel IA unifié.
 * @returns {{ data, provider, model }}
 */
export async function callAI(settings, { system, text, images = [], json = true, temperature = 0.6, onStatus, signal }) {
  const errors = [];
  const g = settings.gemini;
  if (g.apiKey) {
    const models = [g.model, ...(g.fallbacks || [])].filter((m, i, a) => m && a.indexOf(m) === i);
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      try {
        const data = await withRetry(
          () => geminiGenerate({ apiKey: g.apiKey, model, system, text, images, json, temperature, signal }),
          {
            delays: i === 0 ? RETRY_DELAYS : [], // le modèle principal a droit aux nouvelles tentatives
            signal,
            onRetry: ({ attempt, delay, error }) => onStatus?.(`${error.message} Nouvel essai ${attempt}/${RETRY_DELAYS.length} dans ${Math.round(delay / 1000)} s…`),
          },
        );
        return { data, provider: 'gemini', model };
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        errors.push(`${model} : ${e.message}`);
        if (!RETRYABLE(e.status ?? 0) && e.status !== 404) break; // clé invalide → inutile d'essayer d'autres modèles
        if (models[i + 1]) onStatus?.(`${model} indisponible, bascule sur ${models[i + 1]}…`);
      }
    }
  }
  const s2 = settings.secondaire;
  if (s2?.enabled && s2.apiKey) {
    onStatus?.(`Bascule sur ${s2.model || 'le fournisseur secondaire'}…`);
    try {
      const data = await withRetry(() => compatGenerate(s2, { system, text, images, json, temperature, signal }), { delays: [2000], signal });
      return { data, provider: 'secondaire', model: s2.model };
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      errors.push(`${s2.model} : ${e.message}`);
    }
  }
  if (!errors.length) throw new AIError('Aucune IA configurée (Réglages → Intelligence artificielle).', 401);
  const err = new AIError(`IA indisponible pour le moment. ${errors.join(' · ')}`, 503);
  err.details = errors;
  throw err;
}

export async function imageInput(blob) {
  return { mime: blob.type || 'image/png', base64: await blobToBase64(blob) };
}

/** Vision : fiche technique d'un vêtement détouré → patch validé à fusionner dans la fiche. */
export async function analyzeGarment(settings, blob, { onStatus, signal } = {}) {
  const sousCats = Object.entries(SOUS_CATEGORIES).map(([c, l]) => `${c} : ${l.join(', ')}`).join(' | ');
  const text = `Analyse ce vêtement détouré et renvoie UNIQUEMENT un objet JSON avec ces clés :
{
  "nom": "nom court et précis en français (type + détail distinctif, sans la couleur)",
  "categorie": un parmi ${JSON.stringify(CATEGORIES)},
  "sous_categorie": suggestion parmi (${sousCats}) ou autre terme précis,
  "couleur_principale": "nom de couleur en français (ex. Bleu marine, Écru, Camel)",
  "code_hex": "#RRGGBB de la couleur dominante du tissu, hors ombres et reflets",
  "sous_ton": "chaud" | "froid" | "neutre",
  "motif": un parmi ${JSON.stringify(MOTIFS)} ou autre terme précis,
  "matiere": "matière la plus probable (ex. Laine mérinos, Denim brut, Coton oxford)",
  "coupe": un parmi ${JSON.stringify(COUPES)},
  "forme": forme de base 3D la plus proche — si Hauts, un parmi ${JSON.stringify(formesDe('Hauts').map((f) => f.id))} ; si Bas, un parmi ${JSON.stringify(formesDe('Bas').map((f) => f.id))} ; sinon null,
  "saisons": sous-ensemble de ${JSON.stringify(SAISONS)},
  "formalite": entier de 1 (sport) à 5 (cérémonie)
}
Si un attribut est incertain, donne l'hypothèse la plus probable : ne laisse aucun champ vide.`;
  const { data, provider, model } = await callAI(settings, { text, images: [await imageInput(blob)], temperature: 0.2, onStatus, signal });
  const allowed = ['nom', 'categorie', 'sous_categorie', 'couleur_principale', 'code_hex', 'sous_ton', 'motif', 'matiere', 'coupe', 'forme', 'saisons', 'formalite'];
  const raw = Object.fromEntries(Object.entries(data || {}).filter(([k]) => allowed.includes(k)));
  const clean = sanitizeGarment({ ...raw });
  return { patch: Object.fromEntries(allowed.filter((k) => k in raw).map((k) => [k, clean[k]])), provider, model };
}

/** Styliste : renvoie { data: { tenues: [...] }, provider, model } (identifiants validés par l'appelant). */
export async function suggestOutfits(settings, { system, userPrompt, inspirationBlob, onStatus, signal }) {
  const images = inspirationBlob ? [await imageInput(inspirationBlob)] : [];
  return callAI(settings, { system, text: userPrompt, images, temperature: 0.7, onStatus, signal });
}
