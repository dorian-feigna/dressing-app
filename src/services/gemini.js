// Client Gemini (Google AI Studio, palier gratuit) appelé directement depuis le navigateur.
// Bas niveau uniquement : un appel = un modèle. La résilience (nouvelles tentatives, modèles de secours,
// fournisseur secondaire) est gérée par services/ai.js.

const BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** Erreur d'API portant le code HTTP (0 = réseau / CORS) pour décider d'une nouvelle tentative. */
export class AIError extends Error {
  constructor(message, status = 0, provider = 'gemini') {
    super(message);
    this.status = status;
    this.provider = provider;
  }
}

function explain(status, message) {
  if (status === 400 && /API key/i.test(message || '')) return 'Clé API Gemini invalide.';
  if (status === 403) return 'Clé API Gemini refusée (projet ou restrictions).';
  if (status === 404) return 'Modèle Gemini introuvable.';
  if (status === 429) return 'Quota gratuit Gemini atteint.';
  if (status === 503) return 'Serveurs Gemini surchargés (503).';
  if (status >= 500) return `Erreur serveur Gemini (${status}).`;
  return `Erreur Gemini ${status}${message ? ` : ${message}` : ''}`;
}

/** Extrait un objet JSON d'une réponse texte (tolère les balises ```json et le texte autour). */
export function parseJsonLoose(text) {
  const cleaned = String(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{'), end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
    throw new AIError('Réponse illisible (JSON attendu).', 422);
  }
}

/**
 * Un appel generateContent.
 * @param images [{ mime, base64 }]
 */
export async function geminiGenerate({ apiKey, model, system, text, images = [], json = true, temperature = 0.6, signal, tools = null, fast = false }) {
  if (!apiKey) throw new AIError('Aucune clé Gemini configurée.', 401);
  const parts = [{ text }, ...images.map((i) => ({ inline_data: { mime_type: i.mime, data: i.base64 } }))];
  const thinking = fast ? thinkingFor(model) : null;
  const body = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature,
      ...(json ? { responseMimeType: 'application/json' } : {}),
      ...(thinking ? { thinkingConfig: thinking } : {}),
    },
    ...(system ? { systemInstruction: { parts: [{ text: system }] } } : {}),
    ...(tools ? { tools } : {}), // ex. [{ url_context: {} }] : Gemini lit lui-même une page web
  };
  try {
    return await send(apiKey, model, body, json, signal);
  } catch (e) {
    // Réglage de réflexion refusé par ce modèle (400) : un seul nouvel essai, sans réglage
    if (thinking && e.status === 400 && /think/i.test(e.raw || '')) {
      delete body.generationConfig.thinkingConfig;
      return send(apiKey, model, body, json, signal);
    }
    throw e;
  }
}

/**
 * Réflexion minimale pour une réponse quasi instantanée (analyse photo).
 *  • Gemini 3 et suivants : thinkingLevel (« minimal » sur Flash-Lite et 3.6 Flash ; « low » ailleurs,
 *    dont 3.8 Flash dont le niveau le plus bas est « low ») ;
 *  • Gemini 2.x : thinkingBudget 0 (réflexion désactivée).
 */
export function thinkingFor(model = '') {
  const m = String(model).toLowerCase();
  const v = Number((m.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1]);
  if (Number.isFinite(v) && v < 3) return /pro/.test(m) ? null : { thinkingBudget: 0 }; // 2.5 Pro ne peut pas couper sa réflexion
  if (/flash-lite|3\.6-flash/.test(m)) return { thinkingLevel: 'minimal' };
  return { thinkingLevel: 'low' };
}

async function send(apiKey, model, body, json, signal) {
  let res;
  try {
    res = await fetch(`${BASE}/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify(body),
      signal,
    });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new AIError('Gemini injoignable (réseau).', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new AIError(explain(res.status, data?.error?.message), res.status);
    err.raw = data?.error?.message || '';
    err.retryAfter = Number(res.headers.get('retry-after')) || null;
    throw err;
  }
  const cand = data.candidates?.[0];
  if (!cand?.content?.parts) throw new AIError(`Réponse vide de Gemini${cand?.finishReason ? ` (${cand.finishReason})` : ''}.`, 502);
  const out = cand.content.parts.map((p) => p.text || '').join('');
  return json ? parseJsonLoose(out) : out;
}

/** Modèles disponibles pour la clé (ceux qui acceptent generateContent), Flash en premier. */
export async function listModels(apiKey) {
  const res = await fetch(`${BASE}/models?pageSize=200`, { headers: { 'x-goog-api-key': apiKey } });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIError(explain(res.status, data?.error?.message), res.status);
  return (data.models || [])
    .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
    .map((m) => ({ id: m.name.replace(/^models\//, ''), label: m.displayName || m.name }))
    .sort((a, b) => Number(b.id.includes('flash')) - Number(a.id.includes('flash')) || a.id.localeCompare(b.id));
}

/**
 * Choisit des modèles de secours : variantes Flash / Flash-Lite textuelles et multimodales,
 * hors modèles spécialisés (image, audio, TTS, live, embedding).
 */
export function pickFallbacks(models, primary) {
  const excluded = /(image|tts|audio|live|embed|native|thinking-exp|robotics|computer-use)/i;
  return models
    .map((m) => m.id)
    .filter((id) => id !== primary && /flash/i.test(id) && !excluded.test(id))
    .sort((a, b) => Number(/latest/.test(b)) - Number(/latest/.test(a)) || b.localeCompare(a))
    .slice(0, 4);
}
