// Détails de construction 3D d'une pièce : longueur, col, fermeture, poignets.
// Sans dépendance 3D : utilisé par la fiche (GarmentForm), le schéma (sanitize), l'analyse IA et le
// générateur de géométrie (three/garmentGeometryBuilder.js).
//
// Champ vide ('') = automatique : la valeur est déduite de la forme 3D et de la sous-catégorie.

import { FORMES_PAR_ID, formeDe } from './formes.js';

export const LONGUEURS_PIECE = [
  { value: 'courte', label: 'Courte (à la hanche)' },
  { value: 'standard', label: 'Standard' },
  { value: 'longue', label: 'Longue' },
];
export const COLS = [
  { value: 'rond', label: 'Col rond' },
  { value: 'v', label: 'Col V' },
  { value: 'chemise', label: 'Col chemise rabattu' },
  { value: 'polo', label: 'Col polo' },
  { value: 'montant', label: 'Col montant' },
  { value: 'roule', label: 'Col roulé' },
  { value: 'capuche', label: 'Capuche' },
  { value: 'revers', label: 'Col à revers (veste, manteau)' },
  { value: 'aucun', label: 'Sans col (encolure dégagée)' },
];
export const FERMETURES = [
  { value: 'aucune', label: 'Aucune' },
  { value: 'zip', label: 'Fermeture éclair' },
  { value: 'boutons', label: 'Patte de boutonnage' },
];
export const POIGNETS = [
  { value: 'cotes', label: 'Côtelés' },
  { value: 'boutonnes', label: 'Boutonnés' },
  { value: 'droits', label: 'Droits' },
];

const values = (list) => list.map((o) => o.value);
/** Valeur autorisée ou '' (automatique). */
export const validDetail = (list, v) => (values(list).includes(v) ? v : '');

/** Col d'une forme du catalogue → col de construction. */
const COL_FORME = { cotes: 'rond', v: 'v', chemise: 'chemise', polo: 'polo', roule: 'roule', montant: 'montant', capuche: 'capuche' };

/**
 * Détails effectifs d'une pièce du haut du corps (hauts, vestes & manteaux) : saisie de la fiche si
 * renseignée, sinon déduction de la forme 3D et de la sous-catégorie.
 * @returns {{ longueur, col, fermeture, poignets }}
 */
export function detailsDe(g) {
  const sc = `${g?.sous_categorie || ''} ${g?.nom || ''}`.toLowerCase();
  const auto = { longueur: 'standard', col: 'rond', fermeture: 'aucune', poignets: 'droits' };
  if (g?.categorie === 'Hauts') {
    const f = FORMES_PAR_ID[formeDe(g)];
    if (f) {
      auto.col = f.bretelles ? 'aucun' : COL_FORME[f.col] || 'rond';
      auto.poignets = f.poignets === 'cotes' ? 'cotes' : f.poignets === 'chemise' ? 'boutonnes' : 'droits';
      auto.fermeture = /chemise|polo|cardigan/.test(f.id) ? 'boutons' : f.id === 'pull-camionneur' ? 'zip' : 'aucune';
      if (f.longueur === 'hanche') auto.longueur = 'courte';
    }
    if (/crop|court/.test(sc)) auto.longueur = 'courte';
  } else if (g?.categorie === 'Vestes & Manteaux') {
    if (/blouson|bomber|teddy/.test(sc)) Object.assign(auto, { longueur: 'courte', col: 'montant', fermeture: 'zip', poignets: 'cotes' });
    else if (/perfecto/.test(sc)) Object.assign(auto, { longueur: 'courte', col: 'revers', fermeture: 'zip', poignets: 'droits' });
    else if (/doudoune/.test(sc)) Object.assign(auto, { col: 'montant', fermeture: 'zip', poignets: 'cotes' });
    else if (/parka/.test(sc)) Object.assign(auto, { longueur: 'longue', col: 'capuche', fermeture: 'zip', poignets: 'droits' });
    else if (/manteau|caban|trench/.test(sc)) Object.assign(auto, { longueur: 'longue', col: 'revers', fermeture: 'boutons', poignets: 'droits' });
    else if (/blazer|costume/.test(sc)) Object.assign(auto, { col: 'revers', fermeture: 'boutons', poignets: 'droits' });
    else if (/surchemise|overshirt|chemise/.test(sc)) Object.assign(auto, { col: 'chemise', fermeture: 'boutons', poignets: 'boutonnes' });
    else Object.assign(auto, { col: 'montant', fermeture: 'zip', poignets: 'droits' });
    if (/\bcourt/.test(sc)) auto.longueur = 'courte';
    if (/\blong/.test(sc)) auto.longueur = 'longue';
  }
  return {
    longueur: validDetail(LONGUEURS_PIECE, g?.longueur) || auto.longueur,
    col: validDetail(COLS, g?.col) || auto.col,
    fermeture: validDetail(FERMETURES, g?.fermeture) || auto.fermeture,
    poignets: validDetail(POIGNETS, g?.poignets) || auto.poignets,
    auto,
  };
}
