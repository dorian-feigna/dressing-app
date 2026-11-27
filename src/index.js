// API publique du module (à importer depuis l'application centrale).
// Couche présentation
export { DressingModule } from './DressingModule.jsx';
// Couche données (utilisable sans interface : widgets, tableaux de bord de l'app centrale…)
export { createGithubAdapter } from './data/adapters/githubSync.js';
export { createLocalAdapter } from './data/adapters/localAdapter.js';
export { applyOp } from './data/operations.js';
export * as schema from './data/schema.js';
// Services métier purs
export { evaluateOutfit } from './services/stylingRules.js';
export { generateOutfits } from './services/outfitEngine.js';
export { computeStats } from './services/stats.js';
export { fetchWeather } from './services/weather.js';
