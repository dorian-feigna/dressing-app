// Catalogue des formes de base 3D (hauts et bas) — source unique, sans dépendance 3D.
//
// Chaque vêtement scanné reçoit une forme (champ `forme` de dressing.json), proposée par l'IA à l'analyse
// ou choisie dans la fiche ; à défaut, elle est déduite localement (inferForme). Le vêtement 3D est alors
// MOULÉ sur le corps du mannequin (three/molded.js) : sections réelles du corps + aisances ci-dessous.
// Il suit donc exactement la silhouette du mannequin de référence.
//
// Unités : fractions de la hauteur du corps (0,01 ≈ 1,8 cm pour 1,78 m).
// Repères (L) mesurés sur le corps : neck, shoulder, waist, hip, crotch, knee, ankle, wrist.

import { familleDe } from './taxonomie.js';

// ------------------------------------------------------------------ longueurs
export const LONGUEURS = {
  cheville: (L) => L.ankle - 0.008,        // pantalon cassant légèrement sur la chaussure
  'cheville-haute': (L) => L.ankle + 0.012, // jean revers / coupe courte
  'mi-cuisse': (L) => (L.crotch + L.knee) / 2 + 0.004,
  genou: (L) => L.knee + 0.02,
  'sous-genou': (L) => L.knee - 0.04,
  bassin: (L) => L.crotch + 0.032,         // t-shirt, pull
  'bassin-bas': (L) => L.crotch + 0.012,   // chemise, cardigan
  hanche: (L) => L.hip + 0.01,             // pull court, débardeur
};

// ------------------------------------------------------------------ bas
// aisance : { hanche, cuisse, genou, ourlet } — interpolée linéairement entre ces hauteurs.
// chute   : le tissu tombe en tube sous un point (au lieu de suivre le mollet) :
//           { depuis: 'entrejambe' | 'cuisse' | 'genou', debut, fin } = rayon du tube en multiple du rayon moyen
//           de la CUISSE (+ aisance), au point de départ puis à l'ourlet. Le tube ne passe jamais sous la jambe.
// jupe    : { evase (élargissement par unité de hauteur sous la hanche), plis (amplitude) }
const BAS = [
  { id: 'slim', label: 'Slim', famille: 'pantalon', description: 'Ajusté de la hanche à la cheville',
    longueur: 'cheville', aisance: { hanche: 0.007, cuisse: 0.006, genou: 0.004, ourlet: 0.003 } },
  { id: 'droit', label: 'Droit', famille: 'pantalon', description: 'Jambe tombant droit sous le genou',
    longueur: 'cheville', aisance: { hanche: 0.009, cuisse: 0.01, genou: 0.008, ourlet: 0.006 }, chute: { depuis: 'genou', debut: 0.8, fin: 0.8 } },
  { id: 'chino', label: 'Chino / fuselé', famille: 'pantalon', description: 'Droit à la cuisse, légèrement resserré vers la cheville',
    longueur: 'cheville', aisance: { hanche: 0.01, cuisse: 0.011, genou: 0.008, ourlet: 0.005 }, chute: { depuis: 'genou', debut: 0.76, fin: 0.66 } },
  { id: 'large', label: 'Large', famille: 'pantalon', description: 'Ample dès la hanche, tombe droit jusqu’au sol',
    longueur: 'cheville', aisance: { hanche: 0.014, cuisse: 0.02, genou: 0.02, ourlet: 0.02 }, chute: { depuis: 'entrejambe', debut: 1.08, fin: 1.12 } },
  { id: 'evase', label: 'Évasé / bootcut', famille: 'pantalon', description: 'Ajusté jusqu’au genou, s’évase vers la cheville',
    longueur: 'cheville', aisance: { hanche: 0.007, cuisse: 0.007, genou: 0.005, ourlet: 0.006 }, chute: { depuis: 'genou', debut: 0.6, fin: 1.02 } },
  { id: 'carotte', label: 'Carotte', famille: 'pantalon', description: 'Ample aux hanches, très resserré à la cheville',
    longueur: 'cheville-haute', aisance: { hanche: 0.02, cuisse: 0.022, genou: 0.012, ourlet: 0.004 } },
  { id: 'cargo', label: 'Cargo', famille: 'pantalon', description: 'Coupe décontractée avec poches latérales',
    longueur: 'cheville', aisance: { hanche: 0.012, cuisse: 0.015, genou: 0.013, ourlet: 0.01 }, chute: { depuis: 'genou', debut: 0.88, fin: 0.86 }, poches: 'cargo' },
  { id: 'jogging', label: 'Jogging', famille: 'pantalon', description: 'Souple, ceinture et chevilles élastiques',
    longueur: 'cheville', aisance: { hanche: 0.014, cuisse: 0.017, genou: 0.015, ourlet: 0.004 }, chute: { depuis: 'genou', debut: 0.84, fin: 0.84 }, poignet: 0.045, ceinture: 'cotes' },
  { id: 'short', label: 'Short', famille: 'pantalon', description: 'Arrêté à mi-cuisse',
    longueur: 'mi-cuisse', aisance: { hanche: 0.011, cuisse: 0.013, genou: 0.013, ourlet: 0.013 } },
  { id: 'jupe-crayon', label: 'Jupe crayon', famille: 'jupe', description: 'Moulante, s’arrête au genou',
    longueur: 'genou', aisance: { hanche: 0.006, cuisse: 0.006, genou: 0.005, ourlet: 0.004 }, jupe: { evase: 0 } },
  { id: 'jupe-trapeze', label: 'Jupe trapèze', famille: 'jupe', description: 'S’évase légèrement depuis la hanche',
    longueur: 'genou', aisance: { hanche: 0.01, cuisse: 0.01, genou: 0.01, ourlet: 0.01 }, jupe: { evase: 0.22 } },
  { id: 'jupe-plissee', label: 'Jupe plissée', famille: 'jupe', description: 'Évasée, plis réguliers, mi-longue',
    longueur: 'sous-genou', aisance: { hanche: 0.012, cuisse: 0.012, genou: 0.012, ourlet: 0.012 }, jupe: { evase: 0.3, plis: 0.006 } },
];

// ------------------------------------------------------------------ hauts
// aisance : écart buste / tissu ; manches : null | 'courtes' | 'longues' ; aisanceManche : écart bras / manche
// col : 'cotes' (bord-côte fin) | 'v' | 'roule' | 'montant' | 'chemise' | 'polo' | 'capuche' | null
// poignets / bandeBas : bord-côte aux poignets / à l'ourlet ; bretelles : débardeur (emmanchures dégagées)
// poche : 'kangourou'. La coupe de la fiche module l'aisance (COUPE_FACTEUR).
const HAUTS = [
  { id: 'tshirt', label: 'T-shirt col rond', famille: 'haut', description: 'Manches courtes, encolure ronde',
    longueur: 'bassin', aisance: 0.01, manches: 'courtes', aisanceManche: 0.008, col: 'cotes' },
  { id: 'tshirt-v', label: 'T-shirt col V', famille: 'haut', description: 'Manches courtes, encolure en V',
    longueur: 'bassin', aisance: 0.01, manches: 'courtes', aisanceManche: 0.008, col: 'v' },
  { id: 'polo', label: 'Polo', famille: 'haut', description: 'Manches courtes, petit col',
    longueur: 'bassin', aisance: 0.011, manches: 'courtes', aisanceManche: 0.008, col: 'polo' },
  { id: 'debardeur', label: 'Débardeur', famille: 'haut', description: 'Sans manches, emmanchures dégagées',
    longueur: 'bassin', aisance: 0.007, manches: null, col: null, bretelles: true },
  { id: 'chemise-ajustee', label: 'Chemise ajustée', famille: 'haut', description: 'Cintrée, col et poignets',
    longueur: 'bassin-bas', aisance: 0.008, manches: 'longues', aisanceManche: 0.006, col: 'chemise', poignets: 'chemise' },
  { id: 'chemise-droite', label: 'Chemise droite', famille: 'haut', description: 'Coupe classique, col et poignets',
    longueur: 'bassin-bas', aisance: 0.013, manches: 'longues', aisanceManche: 0.009, col: 'chemise', poignets: 'chemise' },
  { id: 'chemise-oversize', label: 'Chemise oversize', famille: 'haut', description: 'Ample, épaules tombantes',
    longueur: 'bassin-bas', aisance: 0.022, manches: 'longues', aisanceManche: 0.016, col: 'chemise', poignets: 'chemise' },
  { id: 'pull-rond', label: 'Pull col rond', famille: 'haut', description: 'Maille, bord-côtes au col, poignets et ourlet',
    longueur: 'bassin', aisance: 0.012, manches: 'longues', aisanceManche: 0.009, col: 'cotes', poignets: 'cotes', bandeBas: true },
  { id: 'pull-v', label: 'Pull col V', famille: 'haut', description: 'Maille, encolure en V',
    longueur: 'bassin', aisance: 0.012, manches: 'longues', aisanceManche: 0.009, col: 'v', poignets: 'cotes', bandeBas: true },
  { id: 'pull-roule', label: 'Pull col roulé', famille: 'haut', description: 'Col haut replié sur le cou',
    longueur: 'bassin', aisance: 0.011, manches: 'longues', aisanceManche: 0.008, col: 'roule', poignets: 'cotes', bandeBas: true },
  { id: 'pull-camionneur', label: 'Pull camionneur', famille: 'haut', description: 'Col montant zippé',
    longueur: 'bassin', aisance: 0.014, manches: 'longues', aisanceManche: 0.01, col: 'montant', poignets: 'cotes', bandeBas: true },
  { id: 'cardigan', label: 'Cardigan', famille: 'haut', description: 'Gilet boutonné, encolure en V',
    longueur: 'bassin-bas', aisance: 0.015, manches: 'longues', aisanceManche: 0.01, col: 'v', poignets: 'cotes', bandeBas: true },
  { id: 'sweat', label: 'Sweat', famille: 'haut', description: 'Molleton, bord-côtes',
    longueur: 'bassin', aisance: 0.017, manches: 'longues', aisanceManche: 0.013, col: 'cotes', poignets: 'cotes', bandeBas: true },
  { id: 'hoodie', label: 'Sweat à capuche', famille: 'haut', description: 'Capuche, poche kangourou',
    longueur: 'bassin', aisance: 0.019, manches: 'longues', aisanceManche: 0.014, col: 'capuche', poignets: 'cotes', bandeBas: true, poche: 'kangourou' },
];

export const FORMES = [...BAS.map((f) => ({ ...f, categorie: 'Bas' })), ...HAUTS.map((f) => ({ ...f, categorie: 'Hauts' }))];
export const FORMES_PAR_ID = Object.fromEntries(FORMES.map((f) => [f.id, f]));
export const formesDe = (categorie) => FORMES.filter((f) => f.categorie === categorie);

/** Aisance des hauts selon la coupe de la fiche (les bas ont leur coupe intégrée à la forme). */
export const COUPE_FACTEUR = { 'Ajustée': 0.75, 'Droite': 1, 'Ample': 1.35, 'Oversize': 1.75 };

/** Forme valide pour la catégorie, sinon null. */
export function validForme(id, categorie) {
  const f = FORMES_PAR_ID[id];
  return f && f.categorie === categorie ? id : null;
}

/** Coupe de la taxonomie → libellé historique utilisé par les règles de forme. */
const COUPE_FORMES = { ajustee: 'Ajustée', droite: 'Droite', ample_oversize: 'Ample', fuselee: 'Ajustée', large: 'Ample', barrel: 'Ample' };

/**
 * Forme déduite localement (sans IA) de la sous-catégorie, du nom, de la matière et de la coupe.
 * Sert aux pièces sans forme enregistrée ; l'IA ou l'utilisateur peuvent la remplacer.
 */
export function inferForme(g) {
  if (!g) return null;
  const t = `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();
  const coupe = COUPE_FORMES[g.coupe] || g.coupe || 'Droite';
  const famille = familleDe(g);
  const has = (re) => re.test(t);
  if (famille === 'Bas') {
    if (has(/jupe/)) return has(/pliss/) ? 'jupe-plissee' : has(/crayon|droite|fourreau/) ? 'jupe-crayon' : 'jupe-trapeze';
    if (has(/short|bermuda/)) return 'short';
    if (has(/jogging|jogger|survêt|survet/)) return 'jogging';
    if (has(/cargo/)) return 'cargo';
    if (has(/carotte|pinces/)) return coupe === 'Ajustée' ? 'chino' : 'carotte';
    if (has(/flare|évas|evas|bootcut|patte/)) return 'evase';
    if (has(/slim|skinny/)) return 'slim';
    if (has(/large|wide|palazzo/)) return 'large';
    if (has(/chino/)) return 'chino';
    if (coupe === 'Ajustée') return 'slim';
    if (coupe === 'Ample' || coupe === 'Oversize') return 'large';
    return 'droit';
  }
  if (famille === 'Hauts') {
    if (has(/débardeur|debardeur|marcel|tank/)) return 'debardeur';
    if (has(/capuche|hoodie/)) return 'hoodie';
    if (has(/sweat/)) return 'sweat';
    if (has(/cardigan|gilet/)) return 'cardigan';
    if (has(/polo/)) return 'polo';
    if (has(/chemise|blouse/)) return coupe === 'Ajustée' ? 'chemise-ajustee' : coupe === 'Ample' || coupe === 'Oversize' ? 'chemise-oversize' : 'chemise-droite';
    if (has(/t-shirt|tee|tshirt/)) return has(/col v/) ? 'tshirt-v' : 'tshirt';
    if (has(/roulé|roule|turtle/)) return 'pull-roule';
    if (has(/camionneur|zipp|demi-zip|quart/)) return 'pull-camionneur';
    if (has(/col v/)) return 'pull-v';
    if (has(/pull|maille|tricot/)) return 'pull-rond';
    return 'tshirt';
  }
  return null;
}

/** Forme effective d'une pièce : enregistrée si valide, sinon déduite. */
export function formeDe(g) {
  return validForme(g?.forme, familleDe(g)) || inferForme(g);
}
