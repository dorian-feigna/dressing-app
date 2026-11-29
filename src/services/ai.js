// Orchestrateur IA — résilience face aux surcharges (503), quotas (429) et pannes, sans attente :
//   1. Gemini, modèle principal : une tentative ;
//   2. au premier échec transitoire, bascule IMMÉDIATE sur les modèles de secours (Flash-Lite…),
//      une tentative chacun ;
//   3. fournisseur secondaire compatible OpenAI (OpenRouter / Groq), s'il est configuré.
// (withRetry reste disponible pour un appel isolé ; la chaîne ne l'utilise plus avec des délais.)
// Une erreur définitive (clé invalide, 4xx hors 429) arrête la chaîne du fournisseur concerné.
// Toutes les étapes sont journalisées via onStatus pour rester visibles dans l'interface.

import { AIError, geminiGenerate, parseJsonLoose } from './gemini.js';
import { compatGenerate } from './openaiCompat.js';
import { blobToBase64, imageForAI } from '../lib/image.js';
import { CATEGORIES, MOTIFS, SAISONS, SOUS_CATEGORIES, sanitizeGarment } from '../data/schema.js';
import { formesDe } from '../data/formes.js';
import { COUPES_STRUCT, FERMETURES, LONGUEURS_PIECE, OURLETS, POIGNETS, TYPES_COL } from '../data/details3d.js';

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
export async function callAI(settings, { system, text, images = [], json = true, temperature = 0.6, onStatus, signal, tools = null, geminiOnly = false, fast = false }) {
  const errors = [];
  const g = settings.gemini;
  if (g.apiKey) {
    const models = [g.model, ...(g.fallbacks || [])].filter((m, i, a) => m && a.indexOf(m) === i);
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      try {
        // Une seule tentative par modèle : au premier échec, on passe au suivant sans attendre
        const data = await geminiGenerate({ apiKey: g.apiKey, model, system, text, images, json, temperature, signal, tools, fast });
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
  if (!geminiOnly && s2?.enabled && s2.apiKey) {
    onStatus?.(`Bascule sur ${s2.model || 'le fournisseur secondaire'}…`);
    try {
      const data = await compatGenerate(s2, { system, text, images, json, temperature, signal });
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

const ids = (list) => JSON.stringify(list.map((o) => o.value));

/**
 * Vision : fiche technique d'un vêtement → patch validé à fusionner dans la fiche.
 * La photo est d'abord réduite à 512 px en JPEG 0,75 (imageForAI, canevas hors écran) : c'était le principal
 * goulot (photo brute de plusieurs Mo encodée en Base64 puis téléversée). Réponse JSON stricte
 * (responseMimeType), réflexion coupée (thinkingBudget 0, ou niveau minimal si le modèle le refuse).
 * Aucun prix n'est demandé ni accepté (prix_achat absent du schéma de réponse et de la liste autorisée).
 * @param blob photo brute (appareil photo, galerie) ou détourée : le fond est ignoré par la consigne
 */
export async function analyzeGarment(settings, blob, { onStatus, signal } = {}) {
  const sousCats = Object.entries(SOUS_CATEGORIES).map(([c, l]) => `${c} : ${l.join(', ')}`).join(' | ');
  const text = `Analyse le vêtement principal de cette photo (ignore le fond, le cintre, les mains et le porteur éventuel) et renvoie UNIQUEMENT un objet JSON avec ces clés :
{
  "nom": "nom simple en français, 2 à 3 mots maximum (ex. « Blouson court », « Pull col rond »), sans couleur, marque ni public visé",
  "categorie": un parmi ${JSON.stringify(CATEGORIES)},
  "sous_categorie": suggestion parmi (${sousCats}) ou autre terme précis,
  "couleur_principale": "nom de couleur en français (ex. Bleu marine, Écru, Camel)",
  "code_hex": "#RRGGBB de la couleur dominante du tissu, hors ombres et reflets",
  "sous_ton": "chaud" | "froid" | "neutre",
  "motif": un parmi ${JSON.stringify(MOTIFS)} ou autre terme précis,
  "matiere": "matière la plus probable (ex. Laine mérinos, Denim brut, Coton oxford)",
  "coupe": un parmi ${ids(COUPES_STRUCT)},
  "forme": forme de base la plus proche — si Hauts, un parmi ${JSON.stringify(formesDe('Hauts').map((f) => f.id))} ; si Bas, un parmi ${JSON.stringify(formesDe('Bas').map((f) => f.id))} ; sinon null,
  "type_col": si Hauts ou Vestes & Manteaux, un parmi ${ids(TYPES_COL)}, sinon "",
  "ourlet": si Hauts, Vestes & Manteaux ou Bas, un parmi ${ids(OURLETS)} (bord_cote = bande côtelée élastique, arrondi = pans de chemise), sinon "",
  "fermeture": si Hauts ou Vestes & Manteaux, un parmi ${ids(FERMETURES)}, sinon "",
  "longueur": si Hauts ou Vestes & Manteaux, un parmi ${ids(LONGUEURS_PIECE)}, sinon "",
  "poignets": si manches longues, un parmi ${ids(POIGNETS)}, sinon "",
  "saisons": sous-ensemble de ${JSON.stringify(SAISONS)},
  "formalite": entier de 1 (sport) à 5 (cérémonie)
}
Si un attribut est incertain, donne l'hypothèse la plus probable : ne laisse aucun champ vide.`;
  const small = await imageForAI(blob, { maxSide: 512, quality: 0.75, type: 'image/jpeg' });
  const { data, provider, model } = await callAI(settings, { text, images: [await imageInput(small)], temperature: 0.2, onStatus, signal, fast: true });
  const allowed = ['nom', 'categorie', 'sous_categorie', 'couleur_principale', 'code_hex', 'sous_ton', 'motif', 'matiere', 'coupe', 'forme', 'type_col', 'ourlet', 'fermeture', 'longueur', 'poignets', 'saisons', 'formalite'];
  const raw = Object.fromEntries(Object.entries(data || {}).filter(([k]) => allowed.includes(k)));
  const clean = sanitizeGarment({ ...raw });
  return { patch: Object.fromEntries(allowed.filter((k) => k in raw).map((k) => [k, clean[k]])), provider, model };
}

/** Styliste : renvoie { data: { tenues: [...] }, provider, model } (identifiants validés par l'appelant). */
export async function suggestOutfits(settings, { system, userPrompt, inspirationBlob, onStatus, signal }) {
  const images = inspirationBlob ? [await imageInput(inspirationBlob)] : [];
  return callAI(settings, { system, text: userPrompt, images, temperature: 0.7, onStatus, signal });
}

/**
 * Prix d'une page produit lu par Gemini (outil url_context : Gemini ouvre la page lui-même).
 * Une seule requête, utilisée seulement quand la lecture locale n'a trouvé aucun prix.
 * @returns {{ prix: number, devise: string } | null}
 */
export async function priceFromUrl(settings, url, { signal } = {}) {
  if (!settings?.gemini?.apiKey) return null;
  const { data } = await callAI(settings, {
    text: `Ouvre cette page produit et donne son prix de vente actuel : ${url}\nRéponds uniquement en JSON : {"prix": nombre ou null, "devise": "EUR"}`,
    json: false, // le mode JSON strict n'est pas compatible avec les outils
    tools: [{ url_context: {} }],
    geminiOnly: true,
    temperature: 0,
    signal,
  });
  const out = parseJsonLoose(data);
  const prix = Number(String(out?.prix ?? '').replace(',', '.'));
  return Number.isFinite(prix) && prix > 0 ? { prix, devise: out.devise || 'EUR' } : null;
}
