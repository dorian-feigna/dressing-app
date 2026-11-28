// Atelier — formes du corps homme (SDF) recalées sur la silhouette de la référence, coupes de cheveux, pilosité.
//
// Membres = splines à rayon variable (deltoïde, biceps, avant-bras, cuisse, mollet), tronc = contour lissé
// (trapèzes, taille, hanches), tête ovale + mâchoire. Les points de contrôle ont été ajustés ligne par ligne sur
// le décalque du corps de référence (écart ≤ 1 px) : les vêtements gonflés à partir de ces formes l'habillent
// sans laisser dépasser la peau.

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
    p(11.2, 121, 11.4), p(12, 134, 11.0), p(12.4, 146, 9.8), p(13, 158, 8.2), p(13.6, 167, 7.0), p(14, 173, 6.7),
    p(14.2, 180, 7.2), p(14.2, 186, 7.6), p(14.4, 193, 6.8), p(14.6, 201, 5.6), p(14.2, 208, 5.0), p(14, 215, 4.6),
  ]);
}
export const legsShape = () => union(legShape(1), legShape(-1));

/** Tronc (cou exclu) : trapèzes, carrure, aisselles, taille, hanches, bassin. */
export function torsoShape() {
  const trunk = blob(mirrored(CX, [
    [0, 46], [8, 46.4], [12.5, 48.6], [18, 50.6], [22.5, 53.4], [24, 57], [23.5, 64], [22, 72], [19.5, 80], [17.6, 88],
    [16.8, 95], [17.6, 101], [19, 108], [20.6, 115], [21.6, 122], [21.8, 128], [19.5, 133], [11, 135], [2.5, 136],
  ]), 6);
  // Deltoïdes fondus dans la ligne des trapèzes (épaule arrondie, sans cassure)
  return smooth(5, trunk, ellipse(CX + 25.8, 63, 5.8, 8.2), ellipse(CX - 25.8, 63, 5.8, 8.2));
}

/** Bras droit (sgn = +1) : du deltoïde au poignet. */
export function armShape(sgn = 1) {
  const p = (dx, y, r) => [CX + sgn * dx, y, r];
  return limb([
    p(25, 60, 6.2), p(27, 68, 6.0), p(28.2, 77, 5.8), p(29.4, 86, 5.8), p(30.2, 95, 6.3),
    p(32, 105, 5.6), p(33.6, 114, 4.4), p(33.8, 121.5, 3.8),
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
    return blob([p(10.3, 212.5), p(17.5, 212.5), p(18.9, 217), p(21.3, 221.6), p(22.7, 225.6), p(21.5, 228.7), p(15.1, 228.9), p(9.5, 228.7), p(8.7, 226), p(9.5, 219.5)], 6);
  }
  return blob([p(10.8, 212.5), p(17.2, 212.5), p(18.4, 219), p(19.4, 225.5), p(18.3, 228.6), p(14.1, 228.9), p(9.9, 228.6), p(9.3, 225.5), p(10.3, 219)], 6);
}

export const neckShape = () => limb([RR(0, 38, 6.2), RR(0, 44, 6.5), RR(0, 49, 7.4)]);

/** Tête : crâne ovale + mâchoire (≈ 1/7,4 de la hauteur). */
export function headShape() {
  return blob(mirrored(CX, [
    [0, 13.4], [6, 14.1], [9.8, 16.8], [11.6, 21.4], [12, 26.6], [11.6, 31.6], [10.4, 35.8], [7.8, 40.2], [4.2, 43.2], [0, 43.9],
  ]), 8);
}
export const earShape = (sgn = 1) => ellipse(CX + sgn * 11.9, 30.2, 2.2, 3.9);

// Le corps affiché (Face et Dos) est le DÉCALQUE du mannequin de référence (decal.py → decals.js) ; les formes
// ci-dessus, recalées sur sa silhouette, servent à tailler les vêtements dessinés par l'atelier.

/**
 * Crâne nu (sous les cheveux retirés du décalque) : ovale de la tête ombré par l'atelier, contour fin.
 * Le décalque du corps est posé par-dessus (build.mjs → overlay) : seul le haut du crâne reste visible.
 */
export function skullSheet(view = 'face') {
  const S = new Sheet(`crane-${view}`);
  S.part(intersect(headShape(), above(view === 'face' ? 31 : 42)), { mat: MAT.main, relief: 7, thr: [0.8, 0.45, 0.22] });
  return S.finish();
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
