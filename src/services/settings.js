// Réglages de l'appareil — stockés UNIQUEMENT dans le localStorage du navigateur (jamais synchronisés :
// le token GitHub et la clé Gemini ne quittent pas l'appareil, hormis vers leur API respective).

const KEY = 'dressing:settings';

export const DEFAULT_SETTINGS = {
  storage: 'local', // 'local' (démo) | 'github'
  github: { owner: '', repo: 'dressing-data', branch: 'main', token: '' },
  // Palier gratuit Google AI Studio : 3.8 Flash (le plus précis), bascule immédiate sur 3.5 Flash-Lite (le plus rapide)
  gemini: { apiKey: '', model: 'gemini-3.8-flash', fallbacks: ['gemini-3.5-flash-lite'], autoAnalyze: true },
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

/** Anciens modèles par défaut (alias « latest ») : remplacés par les nouveaux défauts, les choix personnels sont conservés. */
const OLD_DEFAULT_MODELS = ['gemini-flash-latest', 'gemini-flash-lite-latest'];
function migrate(s) {
  const g = s.gemini || {};
  if (!g.model || OLD_DEFAULT_MODELS.includes(g.model)) {
    const custom = (g.fallbacks || []).filter((m) => !OLD_DEFAULT_MODELS.includes(m) && m !== DEFAULT_SETTINGS.gemini.model);
    s.gemini = { ...g, model: DEFAULT_SETTINGS.gemini.model, fallbacks: [...new Set([...DEFAULT_SETTINGS.gemini.fallbacks, ...custom])] };
  }
  return s;
}

export function loadSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY));
    // Ancien réglage du mannequin paramétrable (sexe, morphologie) : supprimé du localStorage
    if (raw && 'mannequin' in raw) { delete raw.mannequin; localStorage.setItem(KEY, JSON.stringify(raw)); }
    return migrate(merge(DEFAULT_SETTINGS, raw));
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
