// Fournisseur IA secondaire au format « OpenAI compatible » (chat/completions), utilisé en secours de Gemini.
// Préréglages gratuits : OpenRouter (modèles « :free » et routeur openrouter/free) et Groq (palier gratuit).
// Ces services doivent accepter les appels directs depuis un navigateur (CORS) : le bouton « Tester »
// des réglages le vérifie ; un refus CORS apparaît comme une erreur réseau (code 0).

import { AIError, parseJsonLoose } from './gemini.js';

export const PRESETS = {
  openrouter: { label: 'OpenRouter (gratuit)', baseUrl: 'https://openrouter.ai/api/v1', model: 'openrouter/free', keyUrl: 'https://openrouter.ai/keys' },
  groq: { label: 'Groq (gratuit)', baseUrl: 'https://api.groq.com/openai/v1', model: '', keyUrl: 'https://console.groq.com/keys' },
  custom: { label: 'Autre (compatible OpenAI)', baseUrl: '', model: '', keyUrl: '' },
};

function explain(status, message) {
  if (status === 401) return 'Clé API du fournisseur secondaire invalide.';
  if (status === 402) return 'Crédit requis par le fournisseur secondaire pour ce modèle.';
  if (status === 404) return 'Modèle introuvable chez le fournisseur secondaire.';
  if (status === 429) return 'Quota gratuit du fournisseur secondaire atteint.';
  if (status >= 500) return `Fournisseur secondaire indisponible (${status}).`;
  return `Erreur du fournisseur secondaire ${status}${message ? ` : ${message}` : ''}`;
}

const headersFor = (cfg) => ({
  'Content-Type': 'application/json',
  Authorization: `Bearer ${cfg.apiKey}`,
  ...(cfg.baseUrl.includes('openrouter.ai') ? { 'X-Title': 'Garde-robe' } : {}),
});

export async function compatGenerate(cfg, { system, text, images = [], json = true, temperature = 0.6, signal }) {
  if (!cfg?.apiKey || !cfg.baseUrl || !cfg.model) throw new AIError('Fournisseur secondaire incomplet.', 401, 'secondaire');
  const content = [{ type: 'text', text }, ...images.map((i) => ({ type: 'image_url', image_url: { url: `data:${i.mime};base64,${i.base64}` } }))];
  const body = {
    model: cfg.model,
    temperature,
    messages: [...(system ? [{ role: 'system', content: system }] : []), { role: 'user', content }],
  };
  let res;
  try {
    res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/chat/completions`, { method: 'POST', headers: headersFor(cfg), body: JSON.stringify(body), signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new AIError('Fournisseur secondaire injoignable (réseau ou appel bloqué par le navigateur).', 0, 'secondaire');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIError(explain(res.status, data?.error?.message), res.status, 'secondaire');
  const out = data.choices?.[0]?.message?.content;
  if (!out) throw new AIError('Réponse vide du fournisseur secondaire.', 502, 'secondaire');
  return json ? parseJsonLoose(Array.isArray(out) ? out.map((p) => p.text || '').join('') : out) : out;
}

export async function compatListModels(cfg) {
  let res;
  try {
    res = await fetch(`${cfg.baseUrl.replace(/\/$/, '')}/models`, { headers: headersFor(cfg) });
  } catch {
    throw new AIError('Appel bloqué par le navigateur (CORS) ou réseau indisponible.', 0, 'secondaire');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new AIError(explain(res.status, data?.error?.message), res.status, 'secondaire');
  const ids = (data.data || []).map((m) => ({
    id: m.id,
    vision: (m.architecture?.input_modalities || []).includes('image') || /vision|vl|scout|maverick|qwen.*(vl|3\.\d)|gemma-3/i.test(m.id),
    free: m.id.endsWith(':free') || m.id === 'openrouter/free' || (m.pricing && Number(m.pricing.prompt) === 0),
  }));
  return ids.sort((a, b) => Number(b.vision) - Number(a.vision) || Number(b.free) - Number(a.free) || a.id.localeCompare(b.id));
}
