// Duplication d'une pièce dans un autre coloris : nouvelle fiche indépendante qui reprend la structure
// de la pièce source (catégorie, coupe, matière, col, ourlet, fermeture…) mais repart de zéro pour l'usage.

import { newGarment, sanitizeGarment } from './schema.js';
import { normalize } from '../lib/color.js';

/** Champs structurels copiés de la source (le reste repart des valeurs par défaut d'une nouvelle pièce). */
export const CHAMPS_STRUCTURELS = [
  'categorie', 'sous_categorie', 'coupe', 'matiere', 'type_col', 'col', 'ourlet', 'fermeture', 'motif', 'saisons',
  'formalite', 'forme', 'longueur', 'poignets', 'marque', 'seuil_lavage',
];

/** Nom de la variante : l'ancienne couleur est remplacée dans le nom, sinon ajoutée entre parenthèses. */
export function nomVariante(nom = '', ancienne = '', nouvelle = '') {
  const base = String(nom).trim();
  if (!nouvelle) return base;
  if (ancienne) {
    const idx = normalize(base).indexOf(normalize(ancienne));
    // normalize() garde la longueur des lettres accentuées précomposées : l'index vaut pour la chaîne d'origine
    if (idx >= 0 && normalize(base).length === base.length) {
      const remplacee = nouvelle.charAt(0) === nouvelle.charAt(0).toUpperCase() && idx > 0 ? nouvelle.toLowerCase() : nouvelle;
      return base.slice(0, idx) + remplacee + base.slice(idx + ancienne.length);
    }
  }
  return base ? `${base} (${nouvelle.toLowerCase()})` : nouvelle;
}

/**
 * Fiche de la variante.
 * @param source pièce d'origine
 * @param couleur { code_hex, couleur_principale, sous_ton }
 * @param id identifiant libre (nextId)
 * @param ext extension de l'image recolorisée ('webp' | 'png')
 * @param today date ISO du jour
 */
export function buildDuplicate(source, couleur, id, ext, today) {
  const structure = Object.fromEntries(CHAMPS_STRUCTURELS.filter((k) => source[k] !== undefined).map((k) => [k, structuredClone(source[k])]));
  return sanitizeGarment({
    ...newGarment(id, ext),
    ...structure,
    nom: nomVariante(source.nom, source.couleur_principale, couleur.couleur_principale),
    code_hex: couleur.code_hex,
    couleur_principale: couleur.couleur_principale,
    sous_ton: couleur.sous_ton,
    date_ajout: today,
    nb_ports: 0,
    dernier_port: null,
    duplique_de: source.id, // traçabilité : pièce d'origine
  });
}
