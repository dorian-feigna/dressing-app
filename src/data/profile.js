// Profil de l'utilisateur (profil.json) : constantes et normalisation, sans dépendance graphique.
// Le mannequin est unique et fixe (illustration de référence) : le profil ne contient que la colorimétrie
// (saison, sous-ton, couleurs prélevées sur la photo) et les couleurs du mannequin (data/avatar.js).
// La ville météo par défaut est un réglage de l'appareil (services/settings.js → meteo).

import { DEFAULT_AVATAR, normalizeAvatar } from './avatar.js';

export const DEFAULT_PROFIL = {
  avatar: { ...DEFAULT_AVATAR },
  colorimetrie: null,
};

/** Profil conforme : seuls avatar (carnation, cheveux, yeux) et colorimetrie sont conservés. */
export function normalizeProfil(raw) {
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const colo = p.colorimetrie && typeof p.colorimetrie === 'object' && !Array.isArray(p.colorimetrie) ? p.colorimetrie : null;
  return { avatar: normalizeAvatar(p.avatar), colorimetrie: colo };
}
