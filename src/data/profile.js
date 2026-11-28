// Profil de l'utilisateur (profil.json) : constantes et normalisation, sans dépendance graphique.
// Mannequin pixel art : sexe, morphologie (largeurs des épaules, de la taille, des hanches, hauteur) et
// avatar (carnation, cheveux, pilosité, yeux — data/avatar.js).

import { DEFAULT_AVATAR, normalizeAvatar } from './avatar.js';

export const SEXES = [{ value: 'homme', label: 'Homme' }, { value: 'femme', label: 'Femme' }];

/** Bornes des curseurs de morphologie (1 = proportions de référence de la figurine). */
export const MORPHO_LIMITES = {
  taille: { min: 150, max: 200, step: 1 },
  epaules: { min: 0.85, max: 1.2, step: 0.01 },
  tour_taille: { min: 0.85, max: 1.25, step: 0.01 },
  hanches: { min: 0.85, max: 1.25, step: 0.01 },
};

export const DEFAULT_PROFIL = {
  sexe: 'homme',
  morphologie: { taille: 178, epaules: 1, tour_taille: 1, hanches: 1 },
  avatar: { ...DEFAULT_AVATAR },
  colorimetrie: null,
};

/**
 * Profil conforme : champs manquants complétés, valeurs bornées.
 * Un ancien profil « neutre » (mannequin supprimé) devient « homme » ; l'ancienne « finition » du
 * mannequin 3D est abandonnée (remplacée par la carnation de l'avatar).
 */
export function normalizeProfil(raw) {
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const m = { ...DEFAULT_PROFIL.morphologie, ...(p.morphologie || {}) };
  for (const [k, { min, max }] of Object.entries(MORPHO_LIMITES)) {
    const v = Number(m[k]);
    m[k] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : DEFAULT_PROFIL.morphologie[k];
  }
  const { finition: _ancienne, ...rest } = p; // eslint-disable-line no-unused-vars
  return {
    ...DEFAULT_PROFIL, ...rest,
    sexe: SEXES.some((s) => s.value === p.sexe) ? p.sexe : DEFAULT_PROFIL.sexe,
    morphologie: m,
    avatar: normalizeAvatar(p.avatar),
  };
}
