// Profil de l'utilisateur (profil.json) : constantes et normalisation, sans dépendance 3D
// (importable par l'interface sans charger Three.js).

export const SEXES = [{ value: 'homme', label: 'Homme' }, { value: 'femme', label: 'Femme' }];

export const FINITIONS = [
  { label: 'Albâtre', color: '#ECEAE6' }, { label: 'Pierre', color: '#C9C6C0' }, { label: 'Sable', color: '#D9C7AE' },
  { label: 'Noyer', color: '#8A6A50' }, { label: 'Graphite', color: '#4A4A4E' },
];

/** Bornes des curseurs de morphologie (1 = proportions d'origine du modèle 3D). */
export const MORPHO_LIMITES = {
  taille: { min: 150, max: 200, step: 1 },
  epaules: { min: 0.85, max: 1.2, step: 0.01 },
  tour_taille: { min: 0.85, max: 1.25, step: 0.01 },
  hanches: { min: 0.85, max: 1.25, step: 0.01 },
};

export const DEFAULT_PROFIL = {
  sexe: 'homme',
  morphologie: { taille: 178, epaules: 1, tour_taille: 1, hanches: 1 },
  finition: null,
  colorimetrie: null,
};

/**
 * Profil conforme : champs manquants complétés, valeurs bornées.
 * Un ancien profil « neutre » (mannequin supprimé) devient « homme ».
 */
export function normalizeProfil(raw) {
  const p = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const m = { ...DEFAULT_PROFIL.morphologie, ...(p.morphologie || {}) };
  for (const [k, { min, max }] of Object.entries(MORPHO_LIMITES)) {
    const v = Number(m[k]);
    m[k] = Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : DEFAULT_PROFIL.morphologie[k];
  }
  return {
    ...DEFAULT_PROFIL, ...p,
    sexe: SEXES.some((s) => s.value === p.sexe) ? p.sexe : DEFAULT_PROFIL.sexe,
    morphologie: m,
    finition: FINITIONS.some((f) => f.color === p.finition) ? p.finition : null,
  };
}
