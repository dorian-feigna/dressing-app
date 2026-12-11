// Rangées d'affichage du dressing (onglets Dressing et Profil) : une rangée par catégorie de la taxonomie
// (data/taxonomie.js), dans l'ordre fixe de haut en bas : Vestes, Pulls & Sweats, T-shirts & chemises, Pantalons,
// Chaussures, Accessoires.

import { CATEGORIES_TAXO } from './taxonomie.js';

export const RANGEES = CATEGORIES_TAXO.map((c) => ({ id: c.value, label: c.label }));

/** Rangée d'une pièce : sa catégorie. */
export const rangeeDe = (g) => g.categorie;

/** Pièces regroupées par rangée, dans l'ordre fixe ; rangées vides omises, ordre interne conservé. */
export function parRangee(items) {
  return RANGEES.map((r) => ({ ...r, items: items.filter((g) => rangeeDe(g) === r.id) })).filter((r) => r.items.length);
}
