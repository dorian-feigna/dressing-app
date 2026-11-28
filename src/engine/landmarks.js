// Repères anatomiques de la figurine homme (grille haute définition 160 × 240 pixels logiques).
//
// Source unique partagée par l'atelier (scripts/atelier : dessin des patrons) et le moteur d'exécution
// (src/engine : rentré de chemise, morphologie, masquages). Mesurés sur le mannequin de référence (« Mannequin
// par défaut, 183 cm, élancé & sportif ») : figure de 214 px du crâne au sol, tête ≈ 1/7,4 de la hauteur,
// 1 px ≈ 0,85 cm. Silhouette identique à ±1 px à l'ancienne référence, sauf la ligne des trapèzes (plus tombante).
// Repère : x = 80 au milieu du corps, y vers le bas, sol à y = 228. Côté +1 = droite de l'image.

export const W = 160;
export const H = 240;
export const CX = 80;

export const Y = {
  headTop: 14,    // sommet du crâne
  browY: 28,      // sourcils
  eyeY: 31,       // ligne des yeux (iris)
  noseY: 34,      // base du nez
  mouthY: 38,     // bouche
  chin: 43,       // menton (tête = 29 px)
  neckBase: 50,   // base du cou, naissance des trapèzes
  shoulderY: 56,  // ligne des acromions
  deltY: 62,      // galbe extérieur des deltoïdes
  armpitY: 68,    // aisselles
  chestY: 75,     // ligne inférieure des pectoraux
  elbowY: 95,     // coudes
  waistY: 98,     // taille (la plus fine)
  navelY: 102,    // nombril
  beltY: 107,     // ceinture du boxer / du pantalon
  hipY: 117,      // hanches (trochanters)
  wristY: 124,    // poignets
  crotchY: 132,   // entrejambe
  boxerHem: 137,  // bas du boxer
  fingerY: 140,   // bout des doigts
  kneeY: 172,     // genoux
  calfY: 188,     // galbe des mollets
  ankleY: 215,    // chevilles
  ground: 228,    // sol (dessous des pieds)
};

/** Demi-largeurs du tronc (px depuis l'axe) aux repères. */
export const HALF = {
  head: 11, neck: 5.5, trap: 21, shoulder: 30.5, chest: 22.5, waist: 18.5, belt: 20.5, hip: 22, crotch: 21,
};

/** Axe des jambes (distance à l'axe du corps) et demi-largeurs. */
export const LEG = {
  x: { top: 11, knee: 10.5, calf: 10.5, ankle: 9.5 },
  half: { top: 10.8, mid: 8.4, knee: 6.2, calf: 6.9, ankle: 3.4 },
};

/** Bras pendant le long du corps (centre de l'articulation, distance à l'axe). */
export const ARM = {
  shoulder: [25, 61], elbow: [31.5, 95], wrist: [33, 124], hand: [33.5, 132],
  half: { delt: 6.6, bicep: 5.2, elbow: 4.1, forearm: 4.7, wrist: 3.1 },
};

/** Ligne du rentré (chemise rentrée dans le pantalon) : bord supérieur de la ceinture. */
export const TUCK_Y = Y.beltY + 1;
