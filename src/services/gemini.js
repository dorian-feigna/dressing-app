// Client Gemini (Google AI Studio, palier gratuit) appelé directement depuis le navigateur.
// La clé est lue dans les réglages locaux de l'appareil. Le palier gratuit est soumis à des quotas
// par minute / par jour fixés par Google : en cas d'erreur 429, l'interface bascule sur les règles locales.

import { CATEGORIES, COUPES, MOTIFS, SAISONS, SOUS_CATEGORIES, sanitizeGarment } from '../data/schema.js';
import { blobToBase64 } from '../lib/image.js';

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

function explain(status, message) {
  if (status === 400 && /API key/i.test(message)) return 'Clé API Gemini invalide.';
  if (status === 403) return 'Clé API Gemini refusée (projet ou restrictions).';
  if (status === 404) return 'Modèle Gemini introuvable : recharge la liste des modèles dans les réglages.';
  if (status === 429) return 'Quota gratuit Gemini atteint pour le moment : réessaie plus tard ou utilise les règles locales.';
  return `Erreur Gemini ${status}${message ? ` : ${message}` : ''}`;
}

/** Extrait un objet JSON d'une réponse texte (tolère les balises ```json). */
export function parseJsonLoose(text) {
  const cleaned = String(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new Error("Réponse de Gemini illisible (JSON attendu).");
  }
}

export async function generate({ apiKey, model, parts, system, json = true, temperature = 0.6 }) {
  if (!apiKey) throw new Error('Aucune clé Gemini configurée (Réglages → IA).');
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: { temperature, ...(json ? { responseMimeType: 'application/json' } : {}) },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
  };
  const res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(explain(res.status, data?.error?.message));
  const cand = data.candidates?.[0];
  if (!cand?.content?.parts) throw new Error(`Réponse vide de Gemini${cand?.finishReason ? ` (${cand.finishReason})` : ''}.`);
  const text = cand.content.parts.map((p) => p.text || '').join('');
  return json ? parseJsonLoose(text) : text;
}

/** Liste les modèles disponibles pour la clé (ceux qui acceptent generateContent). */
export async function listModels(apiKey) {
  const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(explain(res.status, data?.error?.message));
  return (data.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name }))
    .sort((a, b) => Number(b.id.includes('flash')) - Number(a.id.includes('flash')) || a.id.localeCompare(b.id));
}

async function imagePart(blob) {
  return { inline_data: { mime_type: blob.type || 'image/png', data: await blobToBase64(blob) } };
}

/** Vision : fiche technique d'un vêtement détouré. Renvoie un patch à fusionner dans la fiche. */
export async function analyzeGarment({ apiKey, model, blob }) {
  const sousCats = Object.entries(SOUS_CATEGORIES).map(([c, l]) => `${c} : ${l.join(', ')}`).join(' | ');
  const prompt = `Analyse ce vêtement détouré et renvoie UNIQUEMENT un objet JSON avec ces clés :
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
  "saisons": sous-ensemble de ${JSON.stringify(SAISONS)},
  "formalite": entier de 1 (sport) à 5 (cérémonie)
}
Si un attribut est incertain, donne l'hypothèse la plus probable : ne laisse aucun champ vide.`;
  const out = await generate({ apiKey, model, parts: [{ text: prompt }, await imagePart(blob)], temperature: 0.2 });
  const allowed = ['nom', 'categorie', 'sous_categorie', 'couleur_principale', 'code_hex', 'sous_ton', 'motif', 'matiere', 'coupe', 'saisons', 'formalite'];
  const patch = Object.fromEntries(Object.entries(out).filter(([k]) => allowed.includes(k)));
  const clean = sanitizeGarment({ ...patch });
  return Object.fromEntries(allowed.filter((k) => k in patch).map((k) => [k, clean[k]]));
}

/** Styliste : renvoie { tenues: [...] } (identifiants à valider côté appelant). */
export async function suggestOutfits({ apiKey, model, system, userPrompt, inspirationBlob }) {
  const parts = [{ text: userPrompt }];
  if (inspirationBlob) parts.push(await imagePart(inspirationBlob));
  return generate({ apiKey, model, system, parts, temperature: 0.7 });
}
