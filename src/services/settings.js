// Réglages de l'appareil — stockés UNIQUEMENT dans le localStorage du navigateur (jamais synchronisés :
// le token GitHub et la clé Gemini ne quittent pas l'appareil, hormis vers leur API respective).

const KEY = 'dressing:settings';

export const DEFAULT_SETTINGS = {
  storage: 'local', // 'local' (démo) | 'github'
  github: { owner: '', repo: 'dressing-data', branch: 'main', token: '' },
  gemini: { apiKey: '', model: 'gemini-flash-latest', fallbacks: ['gemini-flash-lite-latest'], autoAnalyze: true },
  // Fournisseur IA de secours (compatible OpenAI) : OpenRouter ou Groq, palier gratuit
  secondaire: { enabled: false, preset: 'openrouter', baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: 'openrouter/free' },
  meteo: { mode: 'geo', ville: '', lat: null, lon: null }, // mode : 'geo' | 'manuel'
  // keepOriginals : conserve la photo source et le masque de détourage (dossier originals/) pour retoucher plus tard
  // Relais Cloudflare (cloudflare-relay/worker.js) pour l'import depuis le lien d'une boutique
  importRelay: { url: '', key: '' },
  images: { format: 'image/webp', maxSize: 800, quality: 0.9, model: 'isnet_fp16', exposure: 0.5, keepOriginals: true },
};

function merge(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over || {})) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && base[k] ? { ...base[k], ...v } : v;
  }
  return out;
}

export function loadSettings() {
  try {
    return merge(DEFAULT_SETTINGS, JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  localStorage.setItem(KEY, JSON.stringify(settings));
  window.dispatchEvent(new CustomEvent('dressing:settings', { detail: settings }));
}

export const isGithubReady = (s) => s.storage === 'github' && s.github.owner && s.github.repo && s.github.token;
export const isImportReady = (s) => Boolean(s.importRelay?.url && s.importRelay?.key);
export const isAIReady = (s) => Boolean(s.gemini.apiKey || (s.secondaire?.enabled && s.secondaire.apiKey));
