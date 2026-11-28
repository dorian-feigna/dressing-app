// Atelier — corps homme (Face et Dos) : anatomie, boxer neutre, tête, visage, coupes de cheveux, pilosité.
//
// Tout est construit en formes organiques (SDF) à partir des repères de src/engine/landmarks.js :
// membres = splines à rayon variable (galbe du deltoïde, du biceps, de l'avant-bras, de la cuisse, du mollet),
// tronc = contour lissé (trapèzes inclinés, taille marquée, hanches), tête ovale + mâchoire, oreilles.
// Le modelé (pectoraux, clavicules, omoplates, colonne, genoux…) est posé en retouches de ton 2, 3 et 5.

import { CX, Y } from '../../src/engine/landmarks.js';
import { Sheet, MAT } from './sheet.js';
import {
  smooth, blob, both, capsule, circle, ellipse, intersect, limb, mirror, mirrored, polygon, stroke, subtract, union, inflate, band, below, above,
} from './sdf.js';

const R = (dx, y) => [CX + dx, y];
const RR = (dx, y, r) => [CX + dx, y, r];

// ------------------------------------------------------------------ formes de base (partagées avec les vêtements)
/** Jambe côté droit de l'image (sgn = +1) ou gauche (−1). */
export function legShape(sgn = 1) {
  const p = (dx, y, r) => [CX + sgn * dx, y, r];
  return limb([
    p(11.2, 121, 11.2), p(11.2, 134, 11.0), p(11, 146, 10.0), p(10.6, 158, 8.4), p(10.2, 167, 6.7), p(10.1, 173, 6.2),
    p(10.3, 179, 6.7), p(10.2, 186, 7.5), p(10, 193, 7.0), p(9.8, 201, 5.4), p(9.6, 208, 4.0), p(9.5, 215, 3.5),
  ]);
}
export const legsShape = () => union(legShape(1), legShape(-1));

/** Tronc (cou exclu) : trapèzes, carrure, aisselles, taille, hanches, bassin. */
export function torsoShape() {
  const trunk = blob(mirrored(CX, [
    [0, 46], [7, 46.6], [10.5, 49], [15.5, 52.6], [20.5, 56], [23.6, 59.5], [24, 63], [23.6, 68], [23.2, 75], [22, 84], [20, 93],
    [19, 99], [19.3, 104], [20.6, 110], [21.8, 117], [21.6, 124], [19.6, 130], [11, 133.5], [2.5, 134.5],
  ]), 6);
  // Deltoïdes fondus dans la ligne des trapèzes (épaule arrondie, sans cassure)
  return smooth(5, trunk, ellipse(CX + 25.2, 64, 6, 7.6), ellipse(CX - 25.2, 64, 6, 7.6));
}

/** Bras droit (sgn = +1) : du deltoïde au poignet. */
export function armShape(sgn = 1) {
  const p = (dx, y, r) => [CX + sgn * dx, y, r];
  return limb([
    p(23.8, 61, 6.4), p(26.6, 67, 6.4), p(28.2, 75.5, 5.6), p(29.5, 85, 5.0), p(30.6, 95, 4.3),
    p(31.4, 103, 4.9), p(32.1, 113, 4.3), p(32.7, 122.5, 3.3),
  ]);
}

/** Main (pendante, paume tournée vers la cuisse), pouce vers l'avant. */
export function handShape(sgn = 1, view = 'face') {
  const p = (dx, y) => [CX + sgn * dx, y];
  const palm = blob([p(30, 122.4), p(35.4, 122.4), p(37.1, 127.5), p(37.7, 133.5), p(37.1, 139.2), p(35.3, 142.4), p(32.5, 142.6), p(30.5, 139.6), p(29.5, 132)], 6);
  if (view === 'dos') return palm;
  const thumb = limb([[CX + sgn * 30.2, 125.5, 2], [CX + sgn * 28.8, 130.5, 1.8], [CX + sgn * 28.8, 134.6, 1.4]]);
  return union(palm, thumb);
}

/** Pied vu de face (orteils) ou de dos (talon). */
export function footShape(sgn = 1, view = 'face') {
  const p = (dx, y) => [CX + sgn * dx, y];
  if (view === 'face') {
    return blob([p(5.8, 212.5), p(13, 212.5), p(14.4, 217), p(16.8, 221.6), p(18.2, 225.6), p(17, 228.7), p(10.6, 228.9), p(5, 228.7), p(4.2, 226), p(5, 219.5)], 6);
  }
  return blob([p(6.3, 212.5), p(12.7, 212.5), p(13.9, 219), p(14.9, 225.5), p(13.8, 228.6), p(9.6, 228.9), p(5.4, 228.6), p(4.8, 225.5), p(5.8, 219)], 6);
}

export const neckShape = () => limb([RR(0, 38, 6.2), RR(0, 44, 6.5), RR(0, 49, 7.4)]);

/** Tête : crâne ovale + mâchoire (≈ 1/7,4 de la hauteur). */
export function headShape() {
  return blob(mirrored(CX, [
    [0, 13.4], [6, 14.1], [9.8, 16.8], [11.6, 21.4], [12, 26.6], [11.6, 31.6], [10.4, 35.8], [7.8, 40.2], [4.2, 43.2], [0, 43.9],
  ]), 8);
}
export const earShape = (sgn = 1) => ellipse(CX + sgn * 11.9, 30.2, 2.2, 3.9);

// ------------------------------------------------------------------ corps complet
const SKIN = { mat: MAT.main, relief: 6, thr: [0.86, 0.5, 0.3] };

/**
 * Planche du corps nu avec boxer neutre.
 * @param view 'face' | 'dos'
 */
export function bodySheet(view = 'face') {
  const S = new Sheet(`corps-${view}`);
  const face = view === 'face';

  // 1. Jambes et pieds
  const legs = [];
  for (const sgn of [-1, 1]) legs.push(S.part(legShape(sgn), { ...SKIN, relief: 7 }));
  const feet = [];
  for (const sgn of [-1, 1]) feet.push(S.part(footShape(sgn, view), { ...SKIN, relief: 3.5, edge: 'dark' }));

  // 2. Tronc et cou
  const torso = S.part(torsoShape(), { ...SKIN, relief: 9 });
  const neck = S.part(neckShape(), { ...SKIN, relief: 5, edge: 'none' });

  // 3. Boxer (neutre, rôle secondaire) : ceinture + corps du boxer jusqu'à mi-cuisse
  // Ourlets remontant vers l'extérieur de la cuisse, petite échancrure à l'entrejambe
  const cutBox = polygon([R(-32, 104.6), R(32, 104.6), R(32, 134.2), R(12, 136.6), R(2, 137.6), R(-2, 137.6), R(-12, 136.6), R(-32, 134.2)]);
  const brief = subtract(intersect(inflate(union(torsoShape(), legsShape()), 0.7), cutBox), polygon([R(-1.6, 138.2), R(1.6, 138.2), R(0, 134.6)]));
  const boxer = S.part(brief, { mat: MAT.alt, relief: 5, thr: [0.86, 0.48, 0.3] });
  const belt = S.part(intersect(inflate(torsoShape(), 1.1), band(104.2, 108.8)), { mat: MAT.alt, relief: 2.5, edge: 'dark', thr: [0.8, 0.44, 0.25] });

  // 4. Bras et mains (contour contre le tronc ; pas de ligne entre bras et deltoïde)
  const arms = [], hands = [];
  for (const sgn of [-1, 1]) {
    arms.push(S.part(armShape(sgn), { ...SKIN, relief: 5, edgeWith: [torso, boxer, belt, ...legs], edgeBelow: 67, reliefShape: smooth(4, armShape(sgn), torsoShape()) }));
    hands.push(S.part(handShape(sgn, view), { ...SKIN, relief: 3, edge: 'dark' }));
  }

  // 5. Oreilles puis tête (la mâchoire se détache du cou par un contour)
  for (const sgn of [-1, 1]) S.part(earShape(sgn), { ...SKIN, relief: 2 });
  const head = S.part(headShape(), { ...SKIN, relief: 8, edgeWith: [neck, torso] });

  // ---------------------------------------------------------------- modelé commun
  const skinParts = [torso, neck, ...legs, ...arms, ...hands, ...feet, head];
  const sk = { only: skinParts };
  for (const sgn of [-1, 1]) {
    const s = (pts, r = 0.45) => stroke(pts.map(([dx, y]) => [CX + sgn * dx, y]), r);
    const area = (pts) => blob(pts.map(([dx, y]) => [CX + sgn * dx, y]), 6);
    // Deltoïde : sillon avant (deltoïde / biceps) et reflet sur l'arrondi de l'épaule
    S.line(s([[24.5, 64], [26.2, 70], [27.6, 74]]), 3, sk);
    S.tone(area([[21.5, 56.5], [25.5, 56.5], [28.4, 60], [27, 61.6], [23.5, 59.5]]), sgn < 0 ? 5 : 4, { ...sk, mode: 'lighten' });
    // Coude et avant-bras
    S.line(s([[30.6, 94.5], [32.2, 96.2]]), 3, sk);
    S.line(s([[33.4, 101], [34.5, 108], [34, 114]]), 3, sk);
    // Genou : rotule et vaste interne
    S.line(s([[8.2, 167.5], [7.6, 171], [8.6, 174.6], [11, 175.6], [12.8, 174]]), 3, sk);
    S.line(s([[5.4, 158], [5.6, 163], [7.2, 166.6]]), 3, sk);
    // Malléoles
    S.line(s([[6.8, 212.2], [7.4, 213.6]]), 3, sk);
    S.line(s([[12.1, 211.6], [12.6, 213]]), 3, sk);
    // Mains : doigts légèrement repliés (sillons), articulation du pouce
    const fx = face ? [32.2, 34, 35.7] : [31.8, 33.6, 35.4];
    for (const x of fx) S.line(s([[x, 135.5], [x + 0.2, 139], [x - 0.1, 142]], 0.38), 3, { only: hands });
    S.line(s([[30.6, 133], [33.6, 134.2], [36.8, 133.4]], 0.38), 3, { only: hands });
  }

  if (face) {
    for (const sgn of [-1, 1]) {
      const s = (pts, r = 0.45) => stroke(pts.map(([dx, y]) => [CX + sgn * dx, y]), r);
      const area = (pts) => blob(pts.map(([dx, y]) => [CX + sgn * dx, y]), 6);
      // Clavicules (sillon dessous + reflet dessus)
      S.line(s([[2.6, 53.4], [8, 54.6], [13.5, 54.8], [18.5, 56.4]]), 3, sk);
      S.line(s([[3.6, 52.3], [9, 53.4], [14, 53.6]], 0.35), 5, { ...sk, mode: 'lighten' });
      // Sterno-cléido-mastoïdien
      S.line(s([[4.6, 41.5], [3.6, 46], [1.8, 50.6]]), 3, sk);
      // Pectoraux : ligne inférieure galbée, ombre sous le muscle près de l'aisselle
      S.line(s([[2.2, 75.5], [8, 77.4], [14.2, 76.4], [18.8, 72.6], [20.6, 68.5]]), 3, sk);
      S.tone(area([[15.5, 76.2], [19, 72.5], [21.4, 68.6], [21.8, 74], [19.6, 78.6]]), 2, sk);
      // Abdominaux (très discrets) et nombril
      S.line(s([[0.2, 80], [0.2, 98]], 0.3), 3, sk);
      // Ligne oblique vers l'aine
      S.line(s([[16.4, 97], [16, 101], [14, 104.6]]), 3, sk);
      // Pli de l'aine sous le boxer (cuisse)
      S.line(s([[13.6, 139], [18.6, 140.5]], 0.4), 3, { only: legs });
      // Tibia : reflet du devant de la jambe (lumière à gauche de l'image)
      S.line(s([[sgn < 0 ? 11.2 : 9.6, 178], [sgn < 0 ? 10.6 : 9.4, 196], [sgn < 0 ? 10 : 9.2, 206]], 0.5), 5, { only: legs, mode: 'lighten' });
      // Orteils
      for (const [x, y0] of [[8.6, 224.4], [11, 224.8], [13.2, 224.5], [15.2, 223.6]]) S.line(s([[x, y0], [x + 0.3, 227.4]], 0.32), 3, { only: feet });
      // Cou-de-pied
      S.line(s([[8, 216.5], [10.4, 219.8], [12.2, 221.6]], 0.35), 5, { only: feet, mode: 'lighten' });
    }
    // Creux sus-sternal et ombre portée du menton sur le cou
    S.line(stroke([R(-1.2, 51.6), R(0, 53), R(1.2, 51.6)], 0.4), 3, sk);
    S.tone(ellipse(CX, 44.2, 6.2, 2.3), 3, { only: [neck] });
    S.tone(ellipse(CX + 0.5, 44.7, 4.4, 1.3), 2, { only: [neck] });
    S.tone(ellipse(CX, 102.4, 0.9, 0.9), 2, sk); // nombril
    S.line(stroke([R(-0.6, 100.5), R(0.6, 100.5)], 0.35), 3, sk);
    faceFeatures(S, head);
    // Boxer : ceinture, poche frontale (deux coutures qui se rejoignent), ourlets des jambes
    S.line(stroke([R(-3.8, 108.6), R(-3.4, 120), R(-1.6, 128), R(0, 130.4), R(1.6, 128), R(3.4, 120), R(3.8, 108.6)], 0.45), 3, { only: [boxer] });
    S.line(stroke([R(0, 109), R(0, 127)], 0.35), 3, { only: [boxer] });
  } else {
    // Dos : colonne, omoplates, trapèzes, lombaires, fessiers, creux poplités, mollets, talons
    S.line(stroke([R(0, 50), R(0, 60), R(-0.2, 80), R(0, 100)], 0.5), 3, sk);
    S.tone(stroke([R(0, 84), R(0, 100)], 0.9), 3, sk);
    for (const sgn of [-1, 1]) {
      const s = (pts, r = 0.45) => stroke(pts.map(([dx, y]) => [CX + sgn * dx, y]), r);
      const area = (pts) => blob(pts.map(([dx, y]) => [CX + sgn * dx, y]), 6);
      S.line(s([[5.6, 63], [13, 61], [17.6, 64], [16.8, 72], [12.6, 79.5]]), 3, sk); // omoplate
      S.line(s([[4.6, 41], [5.2, 47.5]]), 3, sk); // nuque
      S.tone(area([[2.2, 98], [5.5, 97], [6.2, 103], [3, 104.2]]), 3, sk); // lombaires
      // Creux poplité (arrière du genou) et jumeaux du mollet
      S.line(s([[7.4, 170.5], [10.4, 171.6], [13.4, 170.5]], 0.4), 3, { only: legs });
      S.line(s([[10.6, 178], [10.4, 186], [10.6, 194]], 0.4), 3, { only: legs });
      S.tone(area([[6.6, 182], [10, 178.6], [10.4, 190], [7.6, 196]]), 3, { only: legs });
      S.line(s([[9.6, 200], [9.6, 210]], 0.4), 3, { only: legs }); // tendon d'Achille
      S.line(s([[13, 139.5], [18, 139.8]], 0.4), 3, { only: legs }); // pli fessier sous le boxer
      S.tone(area([[7.6, 222], [12, 222], [12.4, 227.8], [7.2, 227.8]]), 3, { only: feet }); // talon
      // Fessiers dans le boxer
      S.line(s([[0.5, 110], [0.5, 132]], 0.45), 3, { only: [boxer] });
      S.line(s([[3, 130.5], [9, 133.2], [15, 131.4], [18.4, 127]], 0.45), 3, { only: [boxer] });
      // Coude (olécrane)
      S.line(s([[30.4, 92.8], [31.8, 94.8]], 0.4), 2, { only: arms });
      S.line(s([[9.4, 18], [10.6, 26]], 0.5), 5, { only: [head], mode: 'lighten' });
    }
    S.tone(ellipse(CX, 44, 5.2, 2.1), 3, { only: [neck] }); // ombre sous l'occiput
    S.line(stroke([R(-9, 38.5), R(-5, 41.5), R(0, 42.2), R(5, 41.5), R(9, 38.5)], 0.45), 3, { only: [head] });
  }
  // Ourlets du boxer et ceinture (commun)
  for (const sgn of [-1, 1]) S.line(stroke([R(sgn * 2.5, 135.7), R(sgn * 12, 134.8), R(sgn * 21, 132.6)], 0.4), 3, { only: [boxer] });
  // Oreilles : creux
  for (const sgn of [-1, 1]) S.line(stroke([R(sgn * 11.6, 28), R(sgn * 11.3, 31.5)], 0.4), 3);
  return S.finish();
}

/** Traits du visage : sobres et éditoriaux (orbites ombrées, nez, bouche, arcades). */
function faceFeatures(S, head) {
  const only = { only: [head] };
  for (const sgn of [-1, 1]) {
    const s = (pts, r = 0.45) => stroke(pts.map(([dx, y]) => [CX + sgn * dx, y]), r);
    // Orbites : ombre douce allongée
    S.tone(ellipse(CX + sgn * 4.7, Y.eyeY + 0.3, 3.3, 1.35), 3, only);
    // Iris (rôle yeux)
    S.material(stroke([[CX + sgn * 4.4, Y.eyeY + 0.3], [CX + sgn * 5.2, Y.eyeY + 0.3]], 0.42), MAT.eyes, { only: [head], t: 2 });
    // Pommettes (reflet) et sillon de la joue
    S.line(s([[8.4, 35.8], [6.6, 39.6], [4, 41.6]]), 3, only);
  }
  // Nez : arête (lumière à gauche, ombre à droite), base et narines
  S.line(stroke([R(1, 30.5), R(1.2, 33)], 0.42), 3, only);
  S.line(stroke([R(-0.6, 30), R(-0.8, 32.6)], 0.4), 5, { ...only, mode: 'lighten' });
  S.tone(ellipse(CX + 0.3, Y.noseY + 0.4, 1.9, 0.9), 3, only);
  S.dot(CX + 1, Y.noseY, 2);
  S.dot(CX - 1, Y.noseY, 3);
  // Bouche : fente + ombre sous la lèvre inférieure
  S.line(stroke([R(-2.3, Y.mouthY + 0.3), R(0, Y.mouthY + 0.6), R(2.3, Y.mouthY + 0.3)], 0.4), 3, only);
  S.dot(CX, Y.mouthY + 0.5, 2);
  S.line(stroke([R(-1.2, Y.mouthY + 2.2), R(1.2, Y.mouthY + 2.2)], 0.35), 3, only);
  S.tone(ellipse(CX, Y.mouthY - 1.2, 1.4, 0.7), 4, { ...only, mode: 'set' });
}

// ------------------------------------------------------------------ cheveux et pilosité
/** Front et volume d'une coupe ; renvoie { back, front } (planches finies). */
export function hairSheets(coupe = 'court', view = 'face') {
  const front = new Sheet(`cheveux-${coupe}-${view}`);
  const back = new Sheet(`cheveux-arriere-${coupe}-${view}`);
  const H = { mat: MAT.main, relief: 4, thr: [0.84, 0.5, 0.28] };
  const skull = headShape();
  const face = view === 'face';
  const long = coupe === 'mi-long' || coupe === 'long';
  const endY = coupe === 'long' ? 74 : 52;

  if (long) {
    const fall = blob(mirrored(CX, [[0, 15], [8, 15.5], [12.6, 22], [13.4, 32], [coupe === 'long' ? 15.6 : 13.6, endY - 6], [coupe === 'long' ? 14 : 12.4, endY], [0, endY + 0.5]]), 6);
    back.part(fall, { ...H, relief: 5 });
    for (const x of [-9, -5, 5, 9]) back.line(stroke([[CX + x, 34], [CX + x * 1.08, endY - 2]], 0.4), 3);
  }

  let cap;
  if (coupe === 'rase') {
    cap = intersect(inflate(skull, 0.4), face ? hairline(18.6, 25.6) : above(36.5));
  } else if (coupe === 'boucle') {
    const curls = [];
    for (let a = -Math.PI; a <= 0.01; a += Math.PI / 9) curls.push(circle(CX + Math.cos(a) * 10.6, 26 + Math.sin(a) * 11.8, 3.1));
    if (!face) for (let a = 0.2; a < Math.PI - 0.1; a += Math.PI / 7) curls.push(circle(CX + Math.cos(a) * 9.8, 30 + Math.sin(a) * 6.2, 3));
    cap = union(intersect(inflate(skull, 1.6), face ? hairline(19.6, 27) : above(40)), ...curls.map((c) => intersect(c, face ? above(28) : above(40))));
  } else if (coupe === 'chignon') {
    cap = union(intersect(inflate(skull, 0.9), face ? hairline(18.8, 26) : above(40)), face ? ellipse(CX, 13.4, 5.2, 3.6) : ellipse(CX, 26, 6.2, 5.4));
  } else if (long) {
    cap = intersect(inflate(skull, 1.4), face ? hairlineLong() : above(endY));
    if (face) cap = union(cap, ...[-1, 1].map((sgn) => blob([[CX + sgn * 9.2, 22], [CX + sgn * 12.8, 25], [CX + sgn * (coupe === 'long' ? 13.8 : 12.8), endY - 10], [CX + sgn * 11.2, endY - 9], [CX + sgn * 10.4, 30]], 6)));
  } else { // court
    cap = intersect(union(inflate(skull, 1.5), ellipse(CX - 0.5, 16.6, 10.6, 4.2)), face ? hairline(19.2, 27.4) : above(39));
  }
  const capId = front.part(cap, H);
  // Mèches : sillons et reflets
  if (coupe !== 'rase') {
    for (const [x0, y0, x1, y1] of face ? [[-6, 14.5, -8.5, 19], [-2, 13.4, -4, 18.6], [3, 13.6, 2, 18.8], [7, 15, 8.4, 19.6]] : [[-7, 18, -8.5, 32], [-2, 16, -2.6, 34], [3, 16, 3.4, 34], [8, 18, 9, 32]]) {
      front.line(stroke([[CX + x0, y0], [CX + x1, y1]], 0.38), 3, { only: [capId] });
    }
    front.line(stroke([[CX - 7.5, 16.6], [CX - 3, 14.8]], 0.45), 5, { only: [capId], mode: 'lighten' });
  } else {
    front.tone(stroke([[CX - 6.5, 16.6], [CX - 2, 14.8]], 0.5), 5, { only: [capId], mode: 'lighten' });
  }
  return { front: front.finish(), back: long ? back.finish() : null };
}

/** Limite frontale des cheveux (front dégagé) : demi-plan courbe au-dessus du front, plus bas aux tempes. */
function hairline(yFront, yTemple) {
  return blob([[CX - 14, 8], [CX + 14, 8], [CX + 14, yTemple + 4], [CX + 11.2, yTemple], [CX + 8.6, yFront + 1.2], [CX + 3.5, yFront], [CX, yFront - 0.3], [CX - 3.5, yFront], [CX - 8.6, yFront + 1.2], [CX - 11.2, yTemple], [CX - 14, yTemple + 4]], 6);
}
/** Raie de côté des cheveux mi-longs / longs. */
function hairlineLong() {
  return blob([[CX - 15, 8], [CX + 15, 8], [CX + 15, 40], [CX + 11.6, 40], [CX + 9.4, 22], [CX + 4, 19.4], [CX - 2.5, 17.6], [CX - 8.6, 20.4], [CX - 11.6, 40], [CX - 15, 40]], 6);
}

/** Pilosité faciale (vue de face). */
export function beardSheet(kind) {
  if (!kind || kind === 'aucune') return null;
  const S = new Sheet(`pilosite-${kind}`);
  const H = { mat: MAT.main, relief: 2.5, thr: [0.86, 0.5, 0.28] };
  const mouth = ellipse(CX, Y.mouthY + 0.4, 2.6, 0.9);
  if (kind === 'moustache') {
    const id = S.part(blob([R(-3.6, 36.4), R(0, 35.7), R(3.6, 36.4), R(4, 37.8), R(0, 37.2), R(-4, 37.8)], 6), { ...H, relief: 1.5 });
    S.line(stroke([R(0, 35.8), R(0, 37)], 0.3), 3, { only: [id] });
  } else {
    const jaw = subtract(intersect(inflate(headShape(), kind === 'barbe' ? 1.1 : 0.2), blob([R(-12, 31.5), R(-9.6, 33), R(-4.4, 35.4), R(0, 35.2), R(4.4, 35.4), R(9.6, 33), R(12, 31.5), R(12, 48), R(-12, 48)], 6)), mouth);
    const id = S.part(jaw, { ...H, edge: 'none', relief: kind === 'barbe' ? 3 : 2 });
    S.part(blob([R(-3.6, 36.2), R(0, 35.5), R(3.6, 36.2), R(4, 37.6), R(0, 37), R(-4, 37.6)], 6), { ...H, relief: 1.5, edge: 'none' });
    if (kind === 'barbe-courte') S.tone(jaw, 3, { only: [id], mode: 'set' });
  }
  const out = S.finish();
  if (kind === 'barbe-courte') {
    // Barbe de quelques jours : grain clairsemé, sans contour (peau visible entre les poils)
    for (let i = 0; i < out.idx.length; i++) {
      if (!out.idx[i]) continue;
      const x = i % 160, y = Math.floor(i / 160);
      if (out.idx[i] === 1) out.idx[i] = 3;
      if ((x * 3 + y * 5) % 4 !== 0 && y < 41) out.idx[i] = 0;
    }
  }
  return out;
}

export { mirror, capsule, below };
