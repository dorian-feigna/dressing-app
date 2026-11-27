// Sélection de l'adaptateur de stockage selon les réglages.
// Contrat commun (à respecter par tout adaptateur fourni par l'application centrale) :
//   kind, label,
//   loadAll()            → { dressing, tenues, journal, skillXml|null, offline }
//   apply(op)            → Promise<{ doc? , queued? }>
//   putImage(path, blob) → Promise
//   getImageBlob(path)   → Promise<Blob|null>
//   pendingCount()       → number
//   flush()              → Promise<{ remaining, errors[] }>

import { createLocalAdapter } from './localAdapter.js';
import { createGithubAdapter } from './githubSync.js';
import { isGithubReady } from '../../services/settings.js';

export function createAdapter(settings) {
  if (isGithubReady(settings)) return createGithubAdapter(settings.github);
  return createLocalAdapter();
}
