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
import { MOTIFS, SAISONS, sanitizeGarment } from '../data/schema.js';
import { formesDe } from '../data/formes.js';
import { taxonomieTexte } from '../data/taxonomie.js';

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

/** Consigne commune : arborescence et règles de lecture de la structure d'un vêtement. */
const CONSIGNE_STRUCTURE = `Structure du vêtement, en identifiants EXACTS de cette arborescence (aucun autre terme) :
${taxonomieTexte()}
Règles : épaule_tombante = couture d'épaule descendue sur le bras ; raglan = couture oblique du col à l'aisselle ;
bord_cote = bande côtelée élastique ; poignet_droit = manche coupée nette sans bord ; bord_simple = ourlet replié cousu.
Pantalons : ajustee = slim près du corps ; fuselee = large en haut, resserré à la cheville ; droite = même largeur du genou à l'ourlet ;
large = jambe ample et droite jusqu'au sol (wide leg) ; barrel = jambe arrondie, la plus large au genou, resserrée à l'ourlet.
Un T-shirt sans manches ou un débardeur : categorie "tshirts", sous_categorie "tshirt", manches.longueur "sans_manches".
Ne lis aucun prix ni étiquette de prix.`;

const CHAMPS_STRUCTURE = ['categorie', 'sous_categorie', 'type_col', 'manches', 'fermeture', 'coupe', 'longueur_buste', 'ourlet'];

/** Réponse IA → patch validé limité aux champs autorisés. */
function patchValide(data, allowed) {
  const raw = Object.fromEntries(Object.entries(data || {}).filter(([k]) => allowed.includes(k)));
  const clean = sanitizeGarment({ ...raw });
  return Object.fromEntries(allowed.filter((k) => k in raw || (raw.categorie && CHAMPS_STRUCTURE.includes(k))).map((k) => [k, clean[k]]));
}

/**
 * Vision : fiche technique d'un vêtement → patch validé à fusionner dans la fiche.
 * La photo est d'abord réduite à 512 px en JPEG 0,75 (imageForAI, canevas hors écran) : c'était le principal
 * goulot (photo brute de plusieurs Mo encodée en Base64 puis téléversée). Réponse JSON stricte
 * (responseMimeType), réflexion coupée (thinkingBudget 0, ou niveau minimal si le modèle le refuse).
 * Aucun prix n'est demandé ni accepté (prix_achat absent du schéma de réponse et de la liste autorisée).
 * @param blob photo brute (appareil photo, galerie) ou détourée : le fond est ignoré par la consigne
 */
export async function analyzeGarment(settings, blob, { onStatus, signal } = {}) {
  const text = `Analyse le vêtement principal de cette photo (ignore le fond, le cintre, les mains et le porteur éventuel) et renvoie UNIQUEMENT un objet JSON avec ces clés :
{
  "nom": "nom simple en français, 2 à 3 mots maximum (ex. « Blouson court », « Pull col rond »), sans couleur, marque ni public visé",
  "categorie", "sous_categorie", "type_col", "manches", "fermeture", "coupe", "longueur_buste", "ourlet" : voir la structure ci-dessous,
  "couleur_principale": "nom de couleur en français (ex. Bleu marine, Écru, Camel)",
  "code_hex": "#RRGGBB de la couleur dominante du tissu, hors ombres et reflets",
  "sous_ton": "chaud" | "froid" | "neutre",
  "motif": un parmi ${JSON.stringify(MOTIFS)} ou autre terme précis,
  "matiere": "matière la plus probable (ex. Laine mérinos, Denim brut, Coton oxford)",
  "forme": forme de base la plus proche — si pulls_sweats ou tshirts, un parmi ${JSON.stringify(formesDe('Hauts').map((f) => f.id))} ; si pantalons, un parmi ${JSON.stringify(formesDe('Bas').map((f) => f.id))} ; sinon null,
  "saisons": sous-ensemble de ${JSON.stringify(SAISONS)},
  "formalite": entier de 1 (sport) à 5 (cérémonie)
}
${CONSIGNE_STRUCTURE}
Si un attribut applicable est incertain, donne l'hypothèse la plus probable : ne laisse aucun champ applicable vide.`;
  const small = await imageForAI(blob, { maxSide: 512, quality: 0.75, type: 'image/jpeg' });
  const { data, provider, model } = await callAI(settings, { text, images: [await imageInput(small)], temperature: 0.2, onStatus, signal, fast: true });
  const allowed = ['nom', 'couleur_principale', 'code_hex', 'sous_ton', 'motif', 'matiere', 'forme', 'saisons', 'formalite', ...CHAMPS_STRUCTURE];
  return { patch: patchValide(data, allowed), provider, model };
}

/**
 * Classification d'une pièce existante : seulement la catégorie, la sous-catégorie et la structure.
 * Couleur, nom, matière, historique de port et image ne sont jamais modifiés.
 * @param meta { nom, categorie, matiere, motif } — métadonnées de la fiche, transmises comme indices
 */
export async function classifyGarment(settings, blob, meta, { onStatus, signal } = {}) {
  const text = `Classe la structure du vêtement de cette photo (ignore le fond). Indices de la fiche : ${JSON.stringify(meta)}.
Renvoie UNIQUEMENT un objet JSON avec les clés "categorie", "sous_categorie", "type_col", "manches", "fermeture", "coupe", "longueur_buste", "ourlet".
${CONSIGNE_STRUCTURE}
Les champs non applicables à la catégorie valent null ; les champs applicables ne sont jamais vides (hypothèse la plus probable).`;
  const small = await imageForAI(blob, { maxSide: 512, quality: 0.75, type: 'image/jpeg' });
  const { data, provider, model } = await callAI(settings, { text, images: [await imageInput(small)], temperature: 0.1, onStatus, signal, fast: true });
  return { patch: patchValide(data, CHAMPS_STRUCTURE), provider, model };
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
