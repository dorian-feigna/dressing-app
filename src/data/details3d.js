// Détails de construction d'une pièce : attributs structurels (type de col, ourlet, fermeture, coupe),
// longueur et poignets. Sans dépendance graphique : utilisé par la fiche (GarmentForm), le schéma (sanitize),
// l'analyse IA et le moteur Pixel Art (choix et variantes de patrons).
//
// Champ vide ('') = automatique : la valeur est déduite de la forme et de la sous-catégorie.
// Attributs structurels (valeurs stockées dans dressing.json) :
//   type_col  : col_chemise | col_montant | col_rond | col_v | capuche | sans_col
//   ourlet    : droit | bord_cote | arrondi
//   fermeture : zip | demi_zip | boutons | ouverte | aucune
//   coupe     : identifiants ajustee | droite | ample | oversize, stockés sous leur libellé historique
//               (« Ajustée », « Droite », « Ample », « Oversize ») pour rester compatible avec les fiches existantes.
// L'ancien champ « col » (rond, v, chemise, polo, montant, roule, capuche, revers, aucun) reste lu : il précise
// le dessin (polo, roulé, revers) et sert de valeur de repli quand type_col est vide.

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
export const TYPES_COL = [
  { value: 'col_chemise', label: 'Col chemise rabattu' },
  { value: 'col_montant', label: 'Col montant' },
  { value: 'col_rond', label: 'Col rond' },
  { value: 'col_v', label: 'Col V' },
  { value: 'capuche', label: 'Capuche' },
  { value: 'sans_col', label: 'Sans col' },
];
export const OURLETS = [
  { value: 'droit', label: 'Droit' },
  { value: 'bord_cote', label: 'Bord-côte' },
  { value: 'arrondi', label: 'Arrondi (pans de chemise)' },
];
export const FERMETURES = [
  { value: 'zip', label: 'Zip intégral' },
  { value: 'demi_zip', label: 'Demi-zip' },
  { value: 'boutons', label: 'Boutons' },
  { value: 'ouverte', label: 'Ouverte (portée ouverte)' },
  { value: 'aucune', label: 'Aucune' },
];
/** Coupe : identifiant structurel ↔ valeur stockée (libellé historique). */
export const COUPES_STRUCT = [
  { value: 'ajustee', label: 'Ajustée' },
  { value: 'droite', label: 'Droite' },
  { value: 'ample', label: 'Ample' },
  { value: 'oversize', label: 'Oversize' },
];
/** « ajustee », « Ajustée », « AJUSTEE » → « Ajustée » ; valeur inconnue → null. */
export function coupeLabel(v) {
  const k = String(v || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  return COUPES_STRUCT.find((c) => c.value === k)?.label || null;
}
/** « Ajustée » → « ajustee ». */
export const coupeId = (v) => COUPES_STRUCT.find((c) => c.label === coupeLabel(v))?.value || 'droite';
export const POIGNETS = [
  { value: 'cotes', label: 'Côtelés' },
  { value: 'boutonnes', label: 'Boutonnés' },
  { value: 'droits', label: 'Droits' },
];

const values = (list) => list.map((o) => o.value);
/** Valeur autorisée ou '' (automatique). */
export const validDetail = (list, v) => (values(list).includes(v) ? v : '');

/** Ancien col détaillé → type de col structurel. */
const TYPE_DE_COL = { rond: 'col_rond', v: 'col_v', chemise: 'col_chemise', polo: 'col_chemise', montant: 'col_montant', roule: 'col_montant', capuche: 'capuche', revers: 'col_chemise', aucun: 'sans_col' };
/** Type de col structurel → col de dessin (avant précision par la forme / sous-catégorie). */
const COL_DE_TYPE = { col_rond: 'rond', col_v: 'v', col_chemise: 'chemise', col_montant: 'montant', capuche: 'capuche', sans_col: 'aucun' };

/** Col d'une forme du catalogue → col de construction. */
const COL_FORME = { cotes: 'rond', v: 'v', chemise: 'chemise', polo: 'polo', roule: 'roule', montant: 'montant', capuche: 'capuche' };

/**
 * Détails effectifs d'une pièce du haut du corps (hauts, vestes & manteaux) : saisie de la fiche si
 * renseignée, sinon déduction de la forme et de la sous-catégorie.
 * @returns {{ longueur, col, type_col, ourlet, fermeture, poignets, auto }}
 *   col : col de dessin (rond, v, chemise, polo, montant, roule, capuche, revers, aucun)
 */
export function detailsDe(g) {
  const sc = `${g?.sous_categorie || ''} ${g?.nom || ''}`.toLowerCase();
  const auto = { longueur: 'standard', col: 'rond', fermeture: 'aucune', poignets: 'droits', ourlet: 'droit' };
  let fid = '';
  if (g?.categorie === 'Hauts') {
    const f = FORMES_PAR_ID[formeDe(g)];
    fid = f?.id || '';
    if (f) {
      auto.col = f.bretelles ? 'aucun' : COL_FORME[f.col] || 'rond';
      auto.poignets = f.poignets === 'cotes' ? 'cotes' : f.poignets === 'chemise' ? 'boutonnes' : 'droits';
      auto.fermeture = /chemise|polo|cardigan/.test(f.id) ? 'boutons' : f.id === 'pull-camionneur' ? 'demi_zip' : 'aucune';
      auto.ourlet = f.bandeBas || /^(pull|sweat|hoodie|cardigan)/.test(f.id) ? 'bord_cote' : /^chemise/.test(f.id) ? 'arrondi' : 'droit';
      if (f.longueur === 'hanche') auto.longueur = 'courte';
    }
    if (/crop|court/.test(sc)) auto.longueur = 'courte';
    if (/demi[- ]?zip|half[- ]?zip|camionneur/.test(sc)) auto.fermeture = 'demi_zip';
  } else if (g?.categorie === 'Vestes & Manteaux') {
    if (/blouson|bomber|teddy/.test(sc)) Object.assign(auto, { longueur: 'courte', col: 'montant', fermeture: 'zip', poignets: 'cotes', ourlet: 'bord_cote' });
    else if (/perfecto/.test(sc)) Object.assign(auto, { longueur: 'courte', col: 'revers', fermeture: 'zip', poignets: 'droits' });
    else if (/doudoune/.test(sc)) Object.assign(auto, { col: 'montant', fermeture: 'zip', poignets: 'cotes' });
    else if (/parka/.test(sc)) Object.assign(auto, { longueur: 'longue', col: 'capuche', fermeture: 'zip', poignets: 'droits' });
    else if (/manteau|caban|trench/.test(sc)) Object.assign(auto, { longueur: 'longue', col: 'revers', fermeture: 'boutons', poignets: 'droits' });
    else if (/blazer|costume/.test(sc)) Object.assign(auto, { col: 'revers', fermeture: 'boutons', poignets: 'droits' });
    else if (/surchemise|overshirt|chemise/.test(sc)) Object.assign(auto, { col: 'chemise', fermeture: 'boutons', poignets: 'boutonnes' });
    else if (/capuche|hood/.test(sc)) Object.assign(auto, { longueur: 'courte', col: 'capuche', fermeture: 'zip', poignets: 'cotes', ourlet: 'bord_cote' });
    else Object.assign(auto, { col: 'montant', fermeture: 'zip', poignets: 'droits' });
    if (/\bcourt/.test(sc)) auto.longueur = 'courte';
    if (/\blong/.test(sc)) auto.longueur = 'longue';
    if (/ouvert/.test(sc)) auto.fermeture = 'ouverte';
  }
  auto.type_col = TYPE_DE_COL[auto.col] || 'col_rond';

  // Type de col : saisie structurelle, sinon ancien champ « col », sinon déduction
  const legacyCol = validDetail(COLS, g?.col);
  const type_col = validDetail(TYPES_COL, g?.type_col) || TYPE_DE_COL[legacyCol] || auto.type_col;
  // Col de dessin : le type de col choisi, précisé par l'ancien champ ou par la pièce (polo, roulé, revers)
  let col = COL_DE_TYPE[type_col];
  if (legacyCol && TYPE_DE_COL[legacyCol] === type_col) col = legacyCol;
  else if (type_col === auto.type_col) col = auto.col;
  else if (type_col === 'col_chemise' && (/polo/.test(sc) || fid === 'polo')) col = 'polo';
  else if (type_col === 'col_montant' && /roul/.test(sc)) col = 'roule';
  else if (type_col === 'col_chemise' && /blazer|costume|manteau|caban|trench|veston/.test(sc)) col = 'revers';
  return {
    longueur: validDetail(LONGUEURS_PIECE, g?.longueur) || auto.longueur,
    col,
    type_col,
    ourlet: validDetail(OURLETS, g?.ourlet) || auto.ourlet,
    fermeture: normFermeture(g?.fermeture) || auto.fermeture,
    poignets: validDetail(POIGNETS, g?.poignets) || auto.poignets,
    auto,
  };
}

/** Fermeture autorisée ou '' (accepte les variantes d'écriture : « demi-zip », « Zip »). */
export function normFermeture(v) {
  const k = String(v || '').toLowerCase().replace(/[- ]/g, '_');
  return validDetail(FERMETURES, k);
}

/** Bas : ourlet effectif (bord-côte pour un jogging, sinon droit). */
export function ourletBas(g) {
  const o = validDetail(OURLETS, g?.ourlet);
  if (o) return o;
  return /jogging|jogger|survêtement|survetement|sweatpant/.test(`${g?.sous_categorie || ''} ${g?.nom || ''} ${g?.forme || ''}`.toLowerCase()) ? 'bord_cote' : 'droit';
}
