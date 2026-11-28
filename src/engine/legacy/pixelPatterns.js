// Ancien moteur 128 × 192 — conservé pour la silhouette femme en attendant ses patrons haute définition.
// Bibliothèque de patrons Pixel Art modulaires (vue Face et vue Dos).
//
// Tout est dessiné sur la grille 128 × 192 à partir d'un GABARIT DE CORPS (frame) calculé selon le sexe et
// la morphologie du profil : figurine de mode d'environ 7,5 têtes, épaules structurées, jambes longues.
// Chaque patron dessine des pièces neutres (masques) et des détails (coutures, fermeture, poches, plis) dans
// un calque du moteur (pixelArtEngine.Layer) ; la couleur et le motif de la fiche sont appliqués à la
// composition. Les dimensions des vêtements suivent le corps + l'aisance de la coupe (en pixels).
//
// Repère : x = 64 au milieu du corps, y vers le bas, sol à y = 184. 1 px ≈ 1 cm pour 1,78 m.

import { Layer, TONE, H } from './pixelArtEngine.js';
import { FORMES_PAR_ID, formeDe } from '../../data/formes.js';
import { detailsDe } from '../../data/details3d.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
/** Polygone symétrique : moitié droite donnée en (dx, y) depuis l'axe, du haut vers le bas. */
const sym = (cx, right) => [...right.map(([dx, y]) => [cx + dx, y]), ...right.slice().reverse().map(([dx, y]) => [cx - dx, y])];

// ------------------------------------------------------------------ gabarit de corps
/**
 * Repères du corps (en pixels).
 * @param sexe   'homme' | 'femme'
 * @param morpho { taille (cm), epaules, tour_taille, hanches } (1 = proportions de référence)
 */
export function makeFrame(sexe = 'homme', morpho = {}) {
  const m = { taille: 178, epaules: 1, tour_taille: 1, hanches: 1, ...morpho };
  const fem = sexe === 'femme';
  const s = clamp(m.taille / 178, 0.93, 1.05);
  const G = 184;
  const Y = (v) => Math.round(G - (G - v) * s);
  const F = {
    sexe, cx: 64, ground: G,
    headTop: Y(9), chin: Y(32), neckBase: Y(38), shoulderY: Y(41), armpitY: Y(52), chestY: Y(57),
    waistY: Y(fem ? 78 : 80), hipY: Y(94), crotchY: Y(102), kneeY: Y(139), ankleY: Y(174),
    neckHalf: fem ? 3.4 : 4.4,
    shoulderHalf: (fem ? 17.5 : 20.5) * m.epaules,
    chestHalf: (fem ? 15.5 : 17) * (0.5 + 0.5 * m.epaules),
    waistHalf: (fem ? 11.5 : 14) * m.tour_taille,
    hipHalf: (fem ? 17.5 : 15.5) * m.hanches,
    headRx: fem ? 7.8 : 8.4,
  };
  F.headCy = (F.headTop + F.chin) / 2;
  F.headRy = (F.chin - F.headTop) / 2 + 0.5;
  F.eyeY = Math.round(F.headCy + 0.5);
  F.tuckY = Math.round(lerp(F.waistY, F.hipY, 0.3)); // ceinture du pantalon (taille mi-haute)
  const aw = fem ? [3.8, 3.2, 2.5] : [4.3, 3.6, 2.9];
  F.armW = aw;
  /** Bras côté sgn (+1 = droite de l'image) : épaule, coude, poignet. */
  F.arm = (sgn) => [
    [F.cx + sgn * (F.shoulderHalf - 3.6), F.shoulderY + 4],
    [F.cx + sgn * (F.waistHalf + 7.6), F.waistY - 4],
    [F.cx + sgn * (F.hipHalf + 5.8), F.crotchY - 2],
  ];
  F.handC = (sgn) => [F.cx + sgn * (F.hipHalf + 6.2), F.crotchY + 5];
  /** Jambe côté sgn : haut de cuisse, genou, cheville. */
  F.leg = (sgn) => [[F.cx + sgn * F.hipHalf * 0.52, F.hipY + 2], [F.cx + sgn * 6.8, F.kneeY], [F.cx + sgn * 6.3, F.ankleY]];
  F.legW = [F.hipHalf * 0.5 + 0.6, 5.2, 3.3];
  /** Demi-largeur du tronc à la hauteur y (interpolation entre les repères). */
  F.bodyHalf = (y) => {
    const pts = [[F.shoulderY + 2, F.shoulderHalf - 1], [F.armpitY, F.chestHalf + 1.5], [F.chestY, F.chestHalf], [F.waistY, F.waistHalf], [F.hipY, F.hipHalf], [F.crotchY, F.hipHalf - 0.5]];
    if (y <= pts[0][0]) return pts[0][1];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [y0, h0] = pts[k], [y1, h1] = pts[k + 1];
      if (y <= y1) return lerp(h0, h1, (y - y0) / (y1 - y0));
    }
    return pts[pts.length - 1][1];
  };
  return F;
}

/** Point situé à la fraction t le long d'une ligne brisée. */
function along(points, t) {
  const seg = [];
  let total = 0;
  for (let k = 0; k + 1 < points.length; k++) { const l = Math.hypot(points[k + 1][0] - points[k][0], points[k + 1][1] - points[k][1]); seg.push(l); total += l; }
  let d = t * total;
  for (let k = 0; k < seg.length; k++) {
    if (d <= seg[k]) { const u = d / seg[k]; return [lerp(points[k][0], points[k + 1][0], u), lerp(points[k][1], points[k + 1][1], u), k]; }
    d -= seg[k];
  }
  const last = points[points.length - 1];
  return [last[0], last[1], seg.length - 1];
}
/** Ligne brisée tronquée à la fraction t (manche courte, pantalon court). */
function cut(points, widths, t) {
  const [x, y, k] = along(points, t);
  const w = lerp(widths[k], widths[k + 1], Math.hypot(x - points[k][0], y - points[k][1]) / (Math.hypot(points[k + 1][0] - points[k][0], points[k + 1][1] - points[k][1]) || 1));
  return { pts: [...points.slice(0, k + 1), [x, y]], w: [...widths.slice(0, k + 1), w] };
}

// ------------------------------------------------------------------ corps et visage
/** Base anatomique (Face ou Dos), couleur de peau par remplacement de palette. */
export function bodyLayer(F, view) {
  const L = new Layer('corps');
  const skin = { color: 'skin', pattern: false, seam: false };
  const legs = L.add(skin);
  for (const sgn of [-1, 1]) {
    legs.stroke(F.leg(sgn), F.legW, { caps: false });
    const [ax] = F.leg(sgn)[2];
    const out = sgn * 0.7;
    // Pied (vu de face : cou-de-pied évasé ; de dos : talon)
    legs.poly(view === 'face'
      ? [[ax - 3.2, F.ankleY - 1], [ax + 3.2, F.ankleY - 1], [ax + 4.4 + out, F.ground - 1], [ax + 3.6 + out, F.ground], [ax - 3.6 + out, F.ground], [ax - 4.4 + out, F.ground - 1]]
      : [[ax - 3.3, F.ankleY - 1], [ax + 3.3, F.ankleY - 1], [ax + 3.6, F.ground], [ax - 3.6, F.ground]]);
  }
  const torso = L.add(skin);
  torso.poly(sym(F.cx, [
    [F.neckHalf, F.neckBase - 1], [F.shoulderHalf - 4, F.shoulderY], [F.shoulderHalf - 1, F.shoulderY + 2],
    [F.chestHalf + 1.5, F.armpitY], [F.chestHalf, F.chestY], [F.waistHalf, F.waistY], [F.hipHalf, F.hipY],
    [F.hipHalf - 0.5, F.crotchY - 2], [0.6, F.crotchY + 1],
  ]));
  const neck = L.add(skin);
  neck.rect(F.cx - F.neckHalf, F.chin - 4, F.cx + F.neckHalf, F.neckBase + 1);
  const head = L.add(skin);
  head.ellipse(F.cx, F.headCy, F.headRx, F.headRy);
  head.ellipse(F.cx - F.headRx + 0.2, F.headCy + 1.5, 1.6, 2.6);
  head.ellipse(F.cx + F.headRx - 0.2, F.headCy + 1.5, 1.6, 2.6);
  for (const sgn of [-1, 1]) {
    const arm = L.add({ ...skin, seam: true });
    arm.stroke(F.arm(sgn), F.armW, { caps: true });
    const hand = L.add({ ...skin, seam: true });
    const [hx, hy] = F.handC(sgn);
    hand.ellipse(hx, hy, 2.9, 5.4);
    hand.ellipse(hx + sgn * 1.6, hy - 1.5, 1.4, 2.6); // pouce
    L.fold([[hx - sgn * 0.5, hy + 1], [hx - sgn * 0.5, hy + 4]]);
  }
  // Sous-vêtements neutres (la figurine n'est jamais présentée nue) : boxer / culotte et brassière
  const under = L.add({ color: '#D9D5CE', pattern: false });
  const ub = F.tuckY + 2;
  under.poly(sym(F.cx, [[F.bodyHalf(ub) + 0.4, ub], [F.hipHalf + 0.4, F.hipY], [F.hipHalf, F.crotchY - 1], [0.6, F.crotchY + 2]]));
  for (const sgn of [-1, 1]) under.stroke([[F.cx + sgn * F.hipHalf * 0.5, F.crotchY - 3], [F.cx + sgn * F.hipHalf * 0.45, F.crotchY + (F.sexe === 'femme' ? 0 : 6)]], [F.hipHalf * 0.52, F.hipHalf * 0.5], { caps: false });
  if (F.sexe === 'femme') under.poly(sym(F.cx, [[F.chestHalf - 0.5, F.armpitY + 1], [F.chestHalf - 0.2, F.chestY + 4], [0.5, F.chestY + 4.5]]));
  // Modelé discret : clavicules, taille, genoux
  L.fold([[F.cx - F.neckHalf - 2, F.neckBase + 2], [F.cx - F.neckHalf - 6, F.neckBase + 3]]);
  L.fold([[F.cx + F.neckHalf + 2, F.neckBase + 2], [F.cx + F.neckHalf + 6, F.neckBase + 3]]);
  for (const sgn of [-1, 1]) L.fold([[F.cx + sgn * 6, F.kneeY - 1], [F.cx + sgn * 7.5, F.kneeY]]);
  if (view === 'face') {
    // Traits du visage : sourcils, yeux, nez, bouche (très sobres)
    const ey = F.eyeY;
    L.line([[F.cx - 5, ey - 2], [F.cx - 3, ey - 2]], 'dark');
    L.line([[F.cx + 3, ey - 2], [F.cx + 5, ey - 2]], 'dark');
    L.fold([[F.cx, ey + 1], [F.cx, ey + 3]]);
    L.fold([[F.cx - 1, ey + 4], [F.cx + 1, ey + 4]]);
    L.fold([[F.cx - 2, ey + 7], [F.cx + 2, ey + 7]], TONE.shadow);
    L.fold([[F.cx - F.headRx + 1.5, F.chin - 4], [F.cx - 3, F.chin]]);
  } else {
    L.fold([[F.cx, F.shoulderY + 6], [F.cx, F.waistY - 4]]); // colonne
  }
  L.finish();
  if (view === 'face') {
    // Yeux : 2 pixels colorés chacun
    const eyes = L.add({ color: 'eyes', pattern: false, outline: false, seam: false, shading: 'flat' });
    for (const x of [F.cx - 4, F.cx - 3, F.cx + 3, F.cx + 4]) eyes.set(x, F.eyeY);
    for (let i = 0; i < eyes.mask.length; i++) if (eyes.mask[i]) { L.part[i] = eyes.id; L.tone[i] = 0.74; L.detail[i] = 0; }
  }
  return L;
}

/** Cheveux : calque arrière (longueurs derrière le corps) et calque avant (sur la tête). */
export function hairLayers(F, view, avatar) {
  const hair = { color: 'hair', pattern: false, seam: false };
  const back = new Layer('cheveux arrière');
  const front = new Layer('cheveux avant');
  const { cx, headCy: cy, headRx: rx, headRy: ry } = F;
  const coupe = avatar.coupe;
  const long = coupe === 'mi-long' || coupe === 'long';
  const endY = coupe === 'long' ? F.armpitY + 6 : F.neckBase + 4;

  if (long) {
    const b = back.add(hair);
    b.ellipse(cx, cy - 1, rx + 2, ry + 1.5);
    b.poly(sym(cx, [[rx + 1.5, cy], [rx + (coupe === 'long' ? 4 : 2.5), endY - 2], [rx + (coupe === 'long' ? 2 : 1), endY]]));
    back.fold([[cx - rx, cy + 2], [cx - rx - 1, endY - 3]]);
    back.fold([[cx + rx, cy + 2], [cx + rx + 1, endY - 3]]);
  }
  const f = front.add(hair);
  if (view === 'face') {
    const capY = { rase: F.headTop + 3, court: F.headTop + 6, boucle: F.headTop + 7, 'mi-long': F.headTop + 7, long: F.headTop + 7, chignon: F.headTop + 5 }[coupe];
    f.ellipse(cx, cy - (coupe === 'rase' ? 0 : 0.8), rx + (coupe === 'rase' ? 0.2 : 1), ry + (coupe === 'rase' ? 0.2 : 1));
    f.clip((x, y) => y < capY || (coupe !== 'rase' && Math.abs(x + 0.5 - cx) > rx - 1.4 && y < cy - 1));
    if (coupe === 'boucle') for (let a = -2.6; a <= -0.5; a += 0.42) f.ellipse(cx + Math.cos(a) * (rx + 0.6), cy - 1 + Math.sin(a) * (ry + 0.6), 2.1, 2.1);
    if (long) {
      // Mèches encadrant le visage
      for (const sgn of [-1, 1]) f.poly([[cx + sgn * (rx - 1.6), cy - 6], [cx + sgn * (rx + 1.8), cy - 4], [cx + sgn * (rx + 2.2), endY - (coupe === 'long' ? 8 : 2)], [cx + sgn * (rx - 0.6), endY - (coupe === 'long' ? 9 : 3)]]);
      front.fold([[cx - 2, F.headTop + 1], [cx - 4, F.headTop + 5]]); // raie
    }
    if (coupe === 'chignon') f.ellipse(cx, F.headTop - 1, 4, 3);
    if (coupe === 'court' || coupe === 'boucle') front.fold([[cx + 1, F.headTop + 2], [cx + 4, F.headTop + 4]]);
  } else {
    f.ellipse(cx, cy - 0.5, rx + (coupe === 'rase' ? 0.3 : 1), ry + (coupe === 'rase' ? 0.3 : 1));
    const nape = { rase: F.chin - 7, court: F.chin - 4, boucle: F.chin - 4, chignon: F.chin - 4, 'mi-long': endY, long: endY }[coupe];
    f.clip((x, y) => y < nape);
    if (long) f.poly(sym(cx, [[rx + 1.5, cy], [rx + (coupe === 'long' ? 4 : 2.5), endY - 2], [rx + (coupe === 'long' ? 2 : 1), endY]]));
    if (coupe === 'boucle') for (let a = -3.1; a <= 0; a += 0.5) f.ellipse(cx + Math.cos(a) * (rx + 0.5), cy + Math.sin(a) * (ry + 0.5), 2.1, 2.1);
    if (coupe === 'chignon') { f.ellipse(cx, cy - 2, 4.5, 3.8); front.line([[cx - 4, cy - 2], [cx + 4, cy - 2]], 'dark'); }
    front.fold([[cx, F.headTop + 2], [cx, cy + 4]]);
  }
  // Pilosité faciale (vue de face)
  if (view === 'face' && avatar.pilosite !== 'aucune') {
    const beard = front.add({ ...hair, outline: avatar.pilosite === 'barbe' });
    const ey = F.eyeY;
    if (avatar.pilosite === 'moustache') {
      beard.rect(cx - 3, ey + 5.6, cx + 3, ey + 6.6);
    } else {
      beard.ellipse(cx, cy, rx + (avatar.pilosite === 'barbe' ? 0.8 : 0), ry + (avatar.pilosite === 'barbe' ? 1.2 : 0));
      beard.clip((x, y) => y > ey + 3 || (Math.abs(x + 0.5 - cx) > rx - 1.6 && y > ey));
      beard.erasePoly([[cx - 2.5, ey + 6.5], [cx + 2.5, ey + 6.5], [cx + 2.5, ey + 7.5], [cx - 2.5, ey + 7.5]]);
      if (avatar.pilosite === 'barbe-courte') beard.clip((x, y) => (x + y) % 2 === 0 || y >= F.chin - 1);
    }
  }
  back.finish();
  front.finish();
  return { back, front };
}

// ------------------------------------------------------------------ vêtements : outils communs
/** Aisance (px) selon la coupe de la fiche. */
export const EASE_PX = { 'Ajustée': 0, 'Droite': 1, 'Ample': 2.5, 'Oversize': 4.5 };

/** Contour du buste d'un vêtement (moitié droite symétrisée). */
function torsoPoly(F, { yTop, yHem, ease, box = 0, flare = 0, neck = F.neckHalf + 1 }) {
  const right = [[neck, yTop], [F.shoulderHalf - 3.5 + ease * 0.6, F.shoulderY + 0.5], [F.shoulderHalf + ease * 0.8, F.shoulderY + 3]];
  const half = (y) => Math.max(F.bodyHalf(y), box) + ease + (y > F.hipY ? flare * (y - F.hipY) : 0);
  right.push([F.chestHalf + 1.5 + ease, F.armpitY]);
  for (let y = F.armpitY + 4; y < yHem; y += 4) right.push([half(y), y]);
  right.push([half(yHem), yHem]);
  return { poly: sym(F.cx, right), half };
}

/** Manche (ligne brisée du bras + aisance) ; renvoie l'extrémité pour poignets. */
function sleevePath(F, sgn, { ease, length = 'longues' }) {
  const pts = F.arm(sgn).map(([x, y], k) => [x + sgn * (k === 0 ? 0.35 : 0.2) * ease, y - (k === 0 ? 1 : 0)]);
  const w = F.armW.map((v, k) => v + ease * (k === 0 ? 0.45 : k === 1 ? 0.4 : 0.3));
  pts[2] = [pts[2][0], pts[2][1] + 1.5];
  if (length === 'courtes') return cut(pts, w, 0.42);
  if (length === '3/4') return cut(pts, w, 0.8);
  return { pts, w };
}

function drawSleeves(L, F, { ease, length, cuff = null, view }) {
  for (const sgn of [-1, 1]) {
    const { pts, w } = sleevePath(F, sgn, { ease, length });
    const s = L.add();
    s.stroke(pts, w, { caps: false });
    const n = pts.length - 1;
    // Coude : pli
    if (length === 'longues') L.fold([[pts[1][0] - sgn * 1, pts[1][1] - 1], [pts[1][0] + sgn * 1, pts[1][1] + 1]]);
    if (cuff && length === 'longues') {
      const [ax, ay] = pts[n - 1], [bx, by] = pts[n];
      const len = Math.hypot(bx - ax, by - ay);
      const k = (cuff.h || 4) / len;
      const q = [bx - (bx - ax) * k, by - (by - ay) * k];
      const c = L.add({ rib: cuff.rib });
      c.stroke([q, [bx, by]], [w[n] + (cuff.rib ? -0.3 : 0.2), w[n] + (cuff.rib ? -0.5 : 0.2)], { caps: false });
      if (cuff.button && view === 'face') L.line([[bx - sgn * 1, by - 2], [bx - sgn * 1, by - 2]], 'button');
    }
  }
}

/** Encolure et col selon le type (vue Face ou Dos). Renvoie le haut réel de la pièce. */
function drawCollar(L, body, F, { col, yTop, view, fermeture, isOuter }) {
  const cx = F.cx, nh = F.neckHalf;
  if (view === 'dos') {
    if (col === 'rond' || col === 'v' || col === 'aucun') {
      const band = L.add({ rib: true });
      band.ellipse(cx, yTop + 0.5, nh + 2.6, 2.2).eraseEllipse(cx, yTop - 0.8, nh + 1.1, 1.8).clip((x, y) => y >= yTop - 1);
      return;
    }
    if (col === 'capuche') return; // capuche : calque dédié (au-dessus des couches extérieures)
    const tall = col === 'roule' ? 8 : col === 'montant' ? 6 : 4;
    const band = L.add({ rib: col === 'roule' });
    band.poly([[cx - nh - 2.5, yTop - tall], [cx + nh + 2.5, yTop - tall], [cx + nh + 3.8, yTop + 1.5], [cx - nh - 3.8, yTop + 1.5]]);
    if (col === 'chemise' || col === 'polo' || col === 'revers') L.fold([[cx - nh - 2, yTop - 1], [cx + nh + 2, yTop - 1]], TONE.shadow);
    if (col === 'roule') L.fold([[cx - nh - 2, yTop - 4], [cx + nh + 2, yTop - 4]]);
    return;
  }
  switch (col) {
    case 'rond': {
      body.eraseEllipse(cx, yTop - 0.5, nh + 1.6, 3.2);
      const band = L.add({ rib: true });
      band.ellipse(cx, yTop - 0.2, nh + 3, 3.6).eraseEllipse(cx, yTop - 1.2, nh + 1.4, 2.8).clip((x, y) => y >= yTop - 1);
      break;
    }
    case 'v': {
      const depth = isOuter ? 16 : 11;
      body.erasePoly([[cx - nh - 1.2, yTop - 2], [cx + nh + 1.2, yTop - 2], [cx, yTop + depth]]);
      const band = L.add({ rib: true });
      band.poly([[cx - nh - 3, yTop - 2], [cx + nh + 3, yTop - 2], [cx, yTop + depth + 3]]).erasePoly([[cx - nh - 1.2, yTop - 2.5], [cx + nh + 1.2, yTop - 2.5], [cx, yTop + depth]]);
      break;
    }
    case 'chemise':
    case 'polo': {
      body.erasePoly([[cx - nh - 0.5, yTop - 2], [cx + nh + 0.5, yTop - 2], [cx, yTop + 3]]);
      const stand = L.add();
      stand.ellipse(cx, yTop - 1.5, nh + 2.2, 2.6).eraseEllipse(cx, yTop - 2.5, nh + 0.6, 1.8);
      for (const sgn of [-1, 1]) {
        const flap = L.add();
        flap.poly([[cx + sgn * (nh + 0.2), yTop - 3.5], [cx + sgn * (nh + 3.6), yTop - 0.5], [cx + sgn * 3.4, yTop + (col === 'polo' ? 4 : 5.5)], [cx + sgn * 0.6, yTop + 1.5]]);
      }
      break;
    }
    case 'montant':
    case 'roule': {
      const tall = col === 'roule' ? 8 : 6;
      const band = L.add({ rib: col === 'roule' });
      band.poly([[cx - nh - 2.4, yTop - tall], [cx + nh + 2.4, yTop - tall], [cx + nh + 3.6, yTop + 1.5], [cx - nh - 3.6, yTop + 1.5]]);
      if (fermeture === 'zip') {
        band.erasePoly([[cx - 2.2, yTop - tall], [cx + 2.2, yTop - tall], [cx, yTop - 1]]);
        body.erasePoly([[cx - 1.2, yTop - 2], [cx + 1.2, yTop - 2], [cx, yTop]]);
      }
      if (col === 'roule') { L.fold([[cx - nh - 2, yTop - 5], [cx + nh + 2, yTop - 5]]); L.fold([[cx - nh - 2, yTop - 2], [cx + nh + 2, yTop - 2]]); }
      break;
    }
    case 'capuche': {
      body.eraseEllipse(cx, yTop - 0.5, nh + 1.4, 2.8);
      const rim = L.add();
      rim.ellipse(cx, yTop - 1.5, nh + 5, 3.4).eraseEllipse(cx, yTop - 2.6, nh + 1.3, 2.6).clip((x, y) => y <= yTop + 2);
      for (const sgn of [-1, 1]) rim.ellipse(cx + sgn * (nh + 3.4), yTop - 0.5, 3.2, 2.8);
      // Cordons
      L.line([[cx - 2, yTop + 1], [cx - 2, yTop + 8]], 'light');
      L.line([[cx + 2, yTop + 1], [cx + 2, yTop + 8]], 'light');
      break;
    }
    case 'revers': {
      const vY = F.chestY + 9;
      body.erasePoly([[cx - nh - 1, yTop - 2], [cx + nh + 1, yTop - 2], [cx, vY]]);
      const back = L.add();
      back.ellipse(cx, yTop - 2, nh + 3, 2.5).eraseEllipse(cx, yTop - 2.8, nh + 0.8, 1.8).clip((x, y) => y <= yTop);
      for (const sgn of [-1, 1]) {
        const lap = L.add();
        lap.poly([[cx + sgn * (nh + 1), yTop - 2.5], [cx + sgn * (nh + 4.2), yTop + 0.5], [cx + sgn * 10.5, yTop + 11], [cx + sgn * 8.2, yTop + 12.5], [cx + sgn * 0.6, vY + 0.5]]);
        L.line([[cx + sgn * 10.5, yTop + 11], [cx + sgn * 8.5, yTop + 10]], 'dark'); // cran du revers
      }
      break;
    }
    case 'aucun':
    default:
      body.eraseEllipse(cx, yTop + 0.5, nh + 2.6, 4.2);
  }
}

/** Fermeture : zip central ou patte de boutonnage (vue de face). */
function drawClosure(L, F, { fermeture, yTop, yHem, startY, view, gap = 7 }) {
  if (view !== 'face') return;
  const cx = F.cx;
  if (fermeture === 'zip') {
    L.line([[cx, startY ?? yTop - 1], [cx, yHem]], 'deep');
    L.dot(cx, (startY ?? yTop) + 1, 'metal');
    L.dot(cx, (startY ?? yTop) + 2, 'metal');
  } else if (fermeture === 'boutons') {
    const y0 = startY ?? yTop + 2;
    L.line([[cx + 1, y0], [cx + 1, yHem]], 'dark');
    for (let y = y0 + 2; y < yHem - 2; y += gap) L.dot(cx, y, 'button');
  }
}

/** Bande côtelée de bas de pièce (pull, sweat, blouson). */
function ribHem(L, F, half, yHem, h = 4) {
  const band = L.add({ rib: true });
  const r = [[half(yHem - h) - 0.4, yHem - h], [half(yHem) - 0.8, yHem]];
  band.poly(sym(F.cx, r));
  return band;
}

/** Plis gravitationnels discrets sur le buste. */
function torsoFolds(L, F, half, yHem, amount = 1) {
  for (const sgn of [-1, 1]) {
    const x = F.cx + sgn * (half(F.waistY) - 3);
    L.fold([[x, F.waistY - 6], [x - sgn * 0.5, Math.min(yHem - 2, F.waistY + 6)]]);
    if (amount > 1) L.fold([[F.cx + sgn * 5, F.chestY + 4], [F.cx + sgn * 4, Math.min(yHem - 3, F.hipY)]]);
  }
}

// ------------------------------------------------------------------ hauts, vestes, manteaux
/** Hauteurs d'ourlet (px) des longueurs du catalogue. */
export function hemOf(F, key) {
  return {
    cheville: F.ankleY + 3, 'cheville-haute': F.ankleY - 1, 'mi-cuisse': Math.round((F.crotchY + F.kneeY) / 2), genou: F.kneeY + 1,
    'sous-genou': F.kneeY + 9, bassin: F.crotchY - 2, 'bassin-bas': F.crotchY + 3, hanche: F.hipY + 1,
  }[key] ?? F.crotchY;
}

/**
 * Spécification graphique d'une pièce du haut du corps (haut ou veste) à partir de la fiche.
 * @returns { kind, sleeves, col, fermeture, poignets, cuffRib, ribHem, pockets, hemY, box, flare, hood, tuckable }
 */
export function topSpec(g, F) {
  const det = detailsDe(g);
  const sc = `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();
  if (g.categorie === 'Hauts') {
    const f = FORMES_PAR_ID[formeDe(g)] || FORMES_PAR_ID.tshirt;
    let hemY = hemOf(F, f.longueur);
    if (det.longueur === 'courte') hemY = hemOf(F, 'hanche');
    if (det.longueur === 'longue') hemY += 5;
    return {
      kind: f.id, sleeves: f.manches || null, col: det.col, fermeture: det.fermeture, poignets: det.poignets,
      cuffRib: f.poignets === 'cotes', ribHem: Boolean(f.bandeBas), pockets: f.poche === 'kangourou' ? 'kangourou' : f.id.startsWith('chemise') ? 'poitrine' : null,
      hemY, box: 0, flare: 0, hood: det.col === 'capuche', tuckable: /chemise|polo/.test(f.id), knit: /pull|cardigan/.test(f.id),
    };
  }
  // Vestes & manteaux
  const hemY = det.longueur === 'courte' ? F.hipY + 4 : det.longueur === 'longue' ? F.kneeY + 4 : F.crotchY + 7;
  const pockets = /blouson|bomber|teddy|doudoune/.test(sc) ? 'passepoil' : /surchemise|chemise|parka/.test(sc) ? 'plaquees' : 'rabat';
  return {
    kind: 'veste', sleeves: 'longues', col: det.col, fermeture: det.fermeture, poignets: det.poignets,
    cuffRib: det.poignets === 'cotes', ribHem: det.longueur === 'courte' && det.poignets === 'cotes', pockets,
    hemY, box: F.chestHalf * (det.longueur === 'longue' ? 0.95 : 0.86), flare: det.longueur === 'longue' ? 0.07 : 0.02,
    hood: det.col === 'capuche', tuckable: false, puff: /doudoune/.test(sc), knit: false,
  };
}

/**
 * Dessine un haut, une maille ou une veste.
 * @param opts { view, ease (px), tucked, longueur (px, réglage), hoodLate (capuche reportée sur un calque supérieur) }
 */
export function drawTop(g, F, opts) {
  const { view } = opts;
  const sp = topSpec(g, F);
  const L = new Layer(g.nom || 'haut');
  const ease = opts.ease + (sp.puff ? 2.5 : 0);
  const yTop = F.neckBase - 1;
  const yHem = sp.hemY + Math.round(opts.longueur || 0);
  const isOuter = g.categorie === 'Vestes & Manteaux';
  const { poly, half } = torsoPoly(F, { yTop, yHem, ease, box: sp.box, flare: sp.flare });

  if (sp.kind === 'debardeur') {
    const body = L.add();
    const right = [[F.neckHalf + 1.5, yTop], [F.neckHalf + 3.5, yTop], [F.chestHalf - 1 + ease, F.armpitY]];
    for (let y = F.armpitY + 4; y < yHem; y += 4) right.push([half(y), y]);
    right.push([half(yHem), yHem]);
    body.poly(sym(F.cx, right));
    body.eraseEllipse(F.cx, yTop + 1, F.neckHalf + 1.4, 6);
    if (opts.tucked) body.clip((x, y) => y <= F.tuckY + 1);
    L.finish();
    return { layer: L, spec: sp };
  }

  const body = L.add();
  body.poly(poly);
  if (sp.sleeves) drawSleeves(L, F, { ease: ease * 0.85, length: sp.sleeves, view, cuff: sp.cuffRib ? { rib: true, h: 4 } : sp.poignets === 'boutonnes' ? { rib: false, h: 3, button: true } : null });
  if (!(sp.hood && view === 'dos')) drawCollar(L, body, F, { col: sp.col, yTop, view, fermeture: sp.fermeture, isOuter });
  if (sp.ribHem) ribHem(L, F, half, yHem, isOuter ? 5 : 4);

  // Poches (vue de face) et empiècements (vue de dos)
  const cx = F.cx;
  if (view === 'face') {
    if (sp.pockets === 'passepoil') {
      for (const sgn of [-1, 1]) {
        const x0 = cx + sgn * (half(yHem - 6) - 5.5), y0 = yHem - (sp.ribHem ? 7 : 4);
        L.line([[x0, y0], [x0 - sgn * 2.6, y0 - 9]], 'dark');
        L.line([[x0 + sgn * 1.3, y0], [x0 - sgn * 1.3, y0 - 9]], 'dark');
        L.line([[x0, y0], [x0 + sgn * 1.3, y0]], 'dark');
      }
    } else if (sp.pockets === 'rabat') {
      for (const sgn of [-1, 1]) {
        const y0 = Math.min(F.hipY + 2, yHem - 6), x0 = cx + sgn * 5.5, x1 = cx + sgn * 12;
        L.line([[x0, y0], [x1, y0]], 'dark');
        L.line([[x0, y0 + 2], [x1, y0 + 2]], 'dark');
      }
      L.line([[cx + 6, F.chestY - 1], [cx + 11, F.chestY - 2]], 'dark'); // poche poitrine passepoilée
    } else if (sp.pockets === 'plaquees') {
      for (const sgn of [-1, 1]) {
        const xa = cx + sgn * 4, xb = cx + sgn * 10, y0 = F.chestY - 3;
        const pk = L.add({ pattern: true });
        pk.rect(Math.min(xa, xb), y0, Math.max(xa, xb), y0 + 7);
        L.line([[xa, y0 + 2], [xb, y0 + 2]], 'dark');
      }
    } else if (sp.pockets === 'kangourou') {
      const yb = yHem - (sp.ribHem ? 5 : 1), yt = yb - 13;
      const pk = L.add();
      pk.poly([[cx - 9, yt], [cx + 9, yt], [cx + 11.5, yb], [cx - 11.5, yb]]);
      L.line([[cx - 9, yt + 1], [cx - 11, yb - 1]], 'dark');
      L.line([[cx + 9, yt + 1], [cx + 11, yb - 1]], 'dark');
    } else if (sp.pockets === 'poitrine') {
      L.line([[cx + 5, F.chestY - 3], [cx + 10, F.chestY - 3]], 'dark');
      L.line([[cx + 5, F.chestY - 3], [cx + 5, F.chestY + 3]], 'dark');
      L.line([[cx + 10, F.chestY - 3], [cx + 10, F.chestY + 3]], 'dark');
      L.line([[cx + 5, F.chestY + 3], [cx + 10, F.chestY + 3]], 'dark');
    }
    const vStart = sp.col === 'revers' ? F.chestY + 9 : sp.col === 'v' ? yTop + (isOuter ? 16 : 11) : sp.col === 'polo' ? yTop + 3 : undefined;
    const closeEnd = sp.kind === 'polo' ? F.chestY - 2 : yHem;
    if (sp.kind === 'polo') drawClosure(L, F, { fermeture: 'boutons', yTop, yHem: closeEnd, startY: yTop + 2, view, gap: 5 });
    else if (sp.fermeture !== 'aucune') drawClosure(L, F, { fermeture: sp.fermeture, yTop, yHem, startY: vStart, view, gap: isOuter ? 9 : 7 });
  } else {
    // Dos : empiècement (chemises, vestes) et pli central
    if (sp.kind.startsWith('chemise') || (isOuter && sp.col !== 'montant')) L.line([[cx - half(F.shoulderY + 6) + 2, F.shoulderY + 6], [cx + half(F.shoulderY + 6) - 2, F.shoulderY + 6]], 'dark');
    if (isOuter && sp.kind === 'veste' && sp.flare > 0.05) L.line([[cx, F.waistY], [cx, yHem]], 'dark'); // fente / couture milieu dos
  }
  torsoFolds(L, F, half, yHem, g.coupe === 'Oversize' || g.coupe === 'Ample' ? 2 : 1);
  if (sp.puff) for (let y = F.chestY - 4; y < yHem - 4; y += 7) L.fold([[cx - half(y) + 1, y], [cx + half(y) - 1, y]]); // doudoune : quilting

  if (opts.tucked) for (const p of L.parts) p.clip((x, y) => y <= F.tuckY + 1);
  L.finish();
  return { layer: L, spec: sp };
}

/** Capuche vue de dos (posée sur les épaules), calque reporté au-dessus des couches extérieures. */
export function drawHoodBack(F) {
  const L = new Layer('capuche');
  const cx = F.cx, nh = F.neckHalf, y0 = F.neckBase - 4;
  const h = L.add();
  h.poly([[cx - nh - 5, y0], [cx + nh + 5, y0], [cx + nh + 8, y0 + 7], [cx - nh - 8, y0 + 7]]);
  h.ellipse(cx, y0 + 8, 10.5, 8.5);
  h.clip((x, y) => y >= y0);
  L.line([[cx, y0 + 1], [cx, y0 + 15]], 'dark'); // couture milieu
  L.fold([[cx - 7, y0 + 6], [cx - 3, y0 + 13]]);
  L.fold([[cx + 7, y0 + 6], [cx + 3, y0 + 13]]);
  L.finish();
  return L;
}

// ------------------------------------------------------------------ bas
const LEG_WIDTHS = {
  slim: [5.0, 4.0], droit: [6.0, 5.7], chino: [5.8, 5.0], large: [7.6, 7.8], evase: [5.6, 7.2], carotte: [6.8, 4.3],
  cargo: [6.6, 6.0], jogging: [6.2, 4.2], short: [7.2, 7.2],
};

/**
 * Pantalon, jean, short, jogging, cargo ou jupe.
 * @param opts { view, ease (px), longueur (px) }
 */
export function drawBottom(g, F, opts) {
  const { view } = opts;
  const f = FORMES_PAR_ID[formeDe(g)] || FORMES_PAR_ID.droit;
  const L = new Layer(g.nom || 'bas');
  const e = opts.ease;
  const cx = F.cx;
  const top = F.tuckY;
  const hem = hemOf(F, f.longueur) + Math.round(opts.longueur || 0);
  const sc = `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();
  const jean = /jean|denim/.test(sc) || /jean|denim/i.test(g.matiere || '');

  if (f.famille === 'jupe') {
    const evase = f.jupe?.evase || 0;
    const sk = L.add();
    const hw = (y) => F.bodyHalf(Math.min(y, F.crotchY)) + 1 + e + (y > F.hipY ? (y - F.hipY) * (0.05 + evase * 0.25) : 0);
    const right = [];
    for (let y = F.waistY; y < hem; y += 4) right.push([hw(y), y]);
    right.push([hw(hem), hem]);
    sk.poly(sym(cx, right));
    const band = L.add({ pattern: false });
    band.poly(sym(cx, [[hw(F.waistY) + 0.3, F.waistY], [hw(F.waistY + 3) + 0.3, F.waistY + 3]]));
    if (f.jupe?.plis) for (let x = -hw(hem) + 3; x < hw(hem) - 2; x += 4) L.fold([[cx + x * 0.6, F.hipY], [cx + x, hem - 1]]);
    if (view === 'dos') L.line([[cx, F.waistY + 3], [cx, hem - 1]], 'dark');
    L.finish();
    return { layer: L };
  }

  const [wk, wh] = LEG_WIDTHS[f.id] || LEG_WIDTHS.droit;
  const pelvis = L.add();
  const ph = (y) => F.bodyHalf(y) + 0.8 + e * 0.6;
  pelvis.poly(sym(cx, [[ph(top), top], [ph(F.hipY), F.hipY], [ph(F.crotchY) + 0.3, F.crotchY - 1], [1.2, F.crotchY + 2]]));
  for (const sgn of [-1, 1]) {
    const leg = L.add();
    const [p0, p1, p2] = F.leg(sgn);
    const pts = [[p0[0], p0[1] - 3], [p1[0] + sgn * 0.2, p1[1]], [p2[0] + sgn * 0.3, p2[1]]];
    // Largeur voulue : au moins 0,7 px au-dessus de la jambe nue (le corps ne transparaît jamais).
    // Sous le genou, les jambes restent séparées : si la coupe est très large, l'axe de la jambe est
    // déporté vers l'extérieur pour garder ≥ 0,6 px d'écart à l'entrejambe (bord extérieur inchangé).
    const w = [F.legW[0] + 1 + e * 0.5, Math.max(F.legW[1] + 0.7, wk + e * 0.4), Math.max(F.legW[2] + 0.9, wh + e * 0.35)];
    for (const k of [1, 2]) {
      const dist = Math.abs(pts[k][0] - cx), allowed = dist - 0.6;
      if (w[k] > allowed) { const shift = (w[k] - allowed) / 2; pts[k][0] += sgn * shift; w[k] -= shift; }
    }
    if (hem < F.kneeY + 4) {
      const c = cut(pts, w, clamp((hem - pts[0][1]) / (pts[2][1] - pts[0][1]), 0.2, 1));
      c.w[c.w.length - 1] = wh + e * 0.6;
      leg.stroke(c.pts, c.w, { caps: false });
    } else {
      leg.stroke([...pts.slice(0, 2), [pts[2][0], hem]], w, { caps: false });
      // Pli de repassage / tombé (ligne de lumière-ombre au centre de la jambe)
      L.fold([[p0[0] - sgn * 0.5, F.crotchY + 4], [p1[0], hem - 2]]);
    }
    if (f.id === 'jogging') {
      const cuff = L.add({ rib: true });
      cuff.rect(pts[2][0] - wh - e * 0.6, hem - 4, pts[2][0] + wh + e * 0.6, hem);
    }
    if (f.poches === 'cargo' && view === 'face') {
      const pk = L.add();
      const kx = p1[0] + sgn * (wk - 1.5), ky = Math.round((F.crotchY + F.kneeY) / 2);
      pk.rect(Math.min(kx, kx - sgn * 5), ky, Math.max(kx, kx - sgn * 5), ky + 8);
      L.line([[kx, ky + 2], [kx - sgn * 5, ky + 2]], 'dark');
    }
    // Cassure au-dessus de la chaussure
    if (hem > F.ankleY) L.fold([[pts[2][0] - wh + 1, hem - 3], [pts[2][0] + wh - 1, hem - 2]]);
  }
  // Entrejambe : couture centrale jusqu'à l'ourlet (les deux jambes se touchent sur les coupes larges)
  L.line([[cx, F.crotchY + 1], [cx, Math.min(hem, F.kneeY + 4) - 1]], 'dark');
  // Ceinture du pantalon
  const band = L.add({ pattern: jean ? false : true });
  band.poly(sym(cx, [[ph(top) + 0.3, top], [ph(top + 3) + 0.3, top + 3]]));
  if (view === 'face') {
    if (f.id !== 'jogging') {
      L.line([[cx, top + 3], [cx, F.crotchY - 3]], 'dark'); // braguette
      L.line([[cx, F.crotchY - 3], [cx - 2, F.crotchY - 5]], 'dark');
      L.dot(cx, top + 1, jean ? 'metal' : 'button');
    } else {
      L.line([[cx - 1, top + 3], [cx - 2, top + 8]], 'light'); // cordon
      L.line([[cx + 1, top + 3], [cx + 2, top + 8]], 'light');
    }
    for (const sgn of [-1, 1]) {
      const x0 = cx + sgn * (ph(top + 3) - 1);
      if (jean) {
        L.line([[x0, top + 4], [cx + sgn * (ph(top) - 6), top + 7], [cx + sgn * (ph(top) - 7), top + 4]], 'dark');
      } else {
        L.line([[x0 - sgn * 1, top + 4], [x0 - sgn * 3, top + 12]], 'dark'); // poches italiennes
      }
      if (f.id === 'large' || /pince/.test(sc)) L.fold([[cx + sgn * 4, top + 3], [cx + sgn * 4.5, top + 10]], TONE.shadow); // pinces
      L.line([[cx + sgn * (ph(top) - 3), top], [cx + sgn * (ph(top) - 3), top + 3]], 'dark'); // passant
    }
  } else {
    for (const sgn of [-1, 1]) {
      if (jean) {
        const pk = L.add();
        const x0 = cx + sgn * 3, x1 = cx + sgn * 10, y0 = top + 7;
        pk.poly([[x0, y0], [x1, y0], [x1 - sgn * 0.5, y0 + 7], [(x0 + x1) / 2, y0 + 9], [x0 + sgn * 0.5, y0 + 7]]);
        L.line([[x0, top + 4], [x1, top + 6]], 'dark'); // empiècement
      } else {
        L.line([[cx + sgn * 4, top + 7], [cx + sgn * 10, top + 7]], 'dark'); // poches passepoilées arrière
      }
    }
    L.line([[cx, top + 3], [cx, F.crotchY]], 'dark');
  }
  L.finish();
  return { layer: L };
}

// ------------------------------------------------------------------ robes et combinaisons
export function drawDress(g, F, opts) {
  const { view } = opts;
  const L = new Layer(g.nom || 'robe');
  const e = opts.ease;
  const cx = F.cx;
  const yTop = F.neckBase - 1;
  const hem = F.kneeY + 4 + Math.round(opts.longueur || 0);
  const { poly } = torsoPoly(F, { yTop, yHem: F.waistY + 2, ease: e });
  const bodice = L.add();
  bodice.poly(poly);
  const skirt = L.add();
  const hw = (y) => F.bodyHalf(Math.min(y, F.crotchY)) + 1.5 + e + (y > F.waistY ? (y - F.waistY) * 0.13 : 0);
  const right = [];
  for (let y = F.waistY; y < hem; y += 4) right.push([hw(y), y]);
  right.push([hw(hem), hem]);
  skirt.poly(sym(cx, right));
  drawSleeves(L, F, { ease: e, length: 'courtes', view });
  drawCollar(L, bodice, F, { col: 'rond', yTop, view, fermeture: 'aucune' });
  for (let x = -8; x <= 8; x += 8) L.fold([[cx + x * 0.5, F.hipY], [cx + x, hem - 1]]);
  if (view === 'dos') L.line([[cx, yTop + 1], [cx, F.waistY]], 'deep');
  L.finish();
  return { layer: L };
}

// ------------------------------------------------------------------ chaussures
export function drawShoes(g, F, opts) {
  const { view } = opts;
  const L = new Layer(g.nom || 'chaussures');
  const sc = `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();
  const boot = /bottine|boot/.test(sc);
  const sneaker = /basket|running|sneaker/.test(sc);
  const loafer = /mocassin|loafer/.test(sc);
  const pump = /escarpin/.test(sc);
  const sandal = /sandale/.test(sc);
  for (const sgn of [-1, 1]) {
    const ax = F.leg(sgn)[2][0] + sgn * 0.2;
    const out = sgn * 0.7;
    const topY = boot ? F.ankleY - 7 : pump || sandal ? F.ankleY + 4 : F.ankleY + 1;
    const shoe = L.add({ pattern: false });
    if (sandal) {
      shoe.rect(ax - 4, F.ground - 1.5, ax + 4 + out, F.ground);
      shoe.rect(ax - 3.5, F.ankleY + 5, ax + 3.5, F.ankleY + 6.5);
      continue;
    }
    shoe.poly(view === 'face'
      ? [[ax - 3.6, topY], [ax + 3.6, topY], [ax + 4.9 + out, F.ground - 2], [ax + 4.2 + out, F.ground], [ax - 4.2 + out, F.ground], [ax - 4.9 + out, F.ground - 2]]
      : [[ax - 3.6, topY], [ax + 3.6, topY], [ax + 3.9, F.ground], [ax - 3.9, F.ground]]);
    const sole = L.add({ pattern: false, color: sneaker ? '#EFEDE8' : null, shading: 'flat' });
    sole.rect(ax - 5.2 + (view === 'face' ? out : 0), F.ground - (sneaker ? 2 : 1), ax + 5.2 + (view === 'face' ? out : 0), F.ground);
    sole.clip((x, y) => shoe.mask[y * 128 + x] || y >= F.ground - 1);
    if (view === 'face') {
      if (sneaker || /derby|derbie|richelieu/.test(sc) || boot) {
        for (let y = topY + 1; y < Math.min(F.ground - 3, topY + 6); y += 2) L.line([[ax - 1 + out * 0.3, y], [ax + 1 + out * 0.3, y]], sneaker ? 'light' : 'dark');
      }
      if (loafer) L.line([[ax - 2.5, topY + 2], [ax + 2.5, topY + 2]], 'dark');
    } else if (boot) {
      L.line([[ax, topY + 1], [ax, topY + 4]], 'dark'); // tirant de botte
    }
  }
  L.finish();
  return { layer: L };
}

// ------------------------------------------------------------------ accessoires
export function drawAccessory(g, F, opts) {
  const { view } = opts;
  const sc = `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();
  const L = new Layer(g.nom || 'accessoire');
  const cx = F.cx, nh = F.neckHalf, yTop = F.neckBase - 1;
  if (/écharpe|echarpe|foulard/.test(sc)) {
    const band = L.add();
    band.poly([[cx - nh - 4, yTop - 6], [cx + nh + 4, yTop - 6], [cx + nh + 5.5, yTop + 2], [cx - nh - 5.5, yTop + 2]]);
    L.fold([[cx - nh - 3, yTop - 2], [cx + nh + 3, yTop - 2]]);
    const tail = L.add();
    if (view === 'face') tail.poly([[cx + 1.5, yTop], [cx + 7.5, yTop], [cx + 8.5, F.chestY + 13], [cx + 2.5, F.chestY + 13]]);
    else tail.poly([[cx - 6, yTop], [cx - 1, yTop], [cx - 1.5, F.chestY + 2], [cx - 6.5, F.chestY + 2]]);
    const yb = view === 'face' ? F.chestY + 13 : F.chestY + 2;
    for (let x = view === 'face' ? cx + 3 : cx - 6; x <= (view === 'face' ? cx + 8 : cx - 2); x += 2) L.line([[x, yb - 1], [x, yb]], 'dark');
  } else if (/ceinture/.test(sc)) {
    const b = L.add({ pattern: false });
    const hw = F.bodyHalf(F.tuckY) + 1.6 + (opts.bottomEase || 0) * 0.6;
    b.rect(cx - hw, F.tuckY, cx + hw, F.tuckY + 2.2);
    if (view === 'face') { L.line([[cx - 1, F.tuckY], [cx - 1, F.tuckY + 2]], 'metal'); L.line([[cx + 1, F.tuckY], [cx + 1, F.tuckY + 2]], 'metal'); L.line([[cx - 1, F.tuckY], [cx + 1, F.tuckY]], 'metal'); }
  } else if (/\bsac\b|bag|cabas|besace/.test(sc)) {
    const side = view === 'face' ? 1 : -1;
    const x0 = cx + side * (F.hipHalf + 7), y0 = F.hipY - 4;
    const bag = L.add();
    bag.poly([[x0 - 5, y0], [x0 + 5, y0], [x0 + 6, y0 + 12], [x0 - 6, y0 + 12]]);
    L.line([[x0 - 5, y0 + 3], [x0 + 5, y0 + 3]], 'dark');
    const strap = L.add({ pattern: false, shading: 'flat' });
    strap.stroke([[cx - side * (F.neckHalf + 3), F.shoulderY], [x0 - side * 2, y0]], [0.7, 0.7]);
  } else if (/bonnet/.test(sc)) {
    const cap = L.add();
    cap.ellipse(cx, F.headCy - 1.5, F.headRx + 1.3, F.headRy + 1.2).clip((x, y) => y < F.headCy - 3);
    const rim = L.add({ rib: true });
    rim.ellipse(cx, F.headCy - 1.5, F.headRx + 1.6, F.headRy + 1.4).clip((x, y) => y >= F.headCy - 6 && y < F.headCy - 2);
  } else if (/casquette|cap\b/.test(sc)) {
    const cap = L.add();
    cap.ellipse(cx, F.headCy - 1, F.headRx + 1.1, F.headRy + 1).clip((x, y) => y < F.headCy - 4);
    if (view === 'face') { const brim = L.add(); brim.ellipse(cx, F.headCy - 4, F.headRx + 3, 1.8).clip((x, y) => y >= F.headCy - 5); }
    else L.line([[cx - 3, F.headCy - 4], [cx + 3, F.headCy - 4]], 'light');
  } else if (/lunette/.test(sc)) {
    if (view !== 'face') return null;
    const fr = L.add({ pattern: false, shading: 'flat' });
    for (const sgn of [-1, 1]) { fr.rect(cx + sgn * 3.5 - 2.5, F.eyeY - 1, cx + sgn * 3.5 + 2.5, F.eyeY + 1.6); }
    L.line([[cx - 1, F.eyeY - 1], [cx + 1, F.eyeY - 1]], 'dark');
  } else if (/montre/.test(sc)) {
    const [wx, wy] = F.arm(-1)[2];
    const w = L.add({ pattern: false, shading: 'flat' });
    w.rect(wx - 3, wy - 0.5, wx + 3, wy + 1.5);
    L.dot(Math.round(wx), Math.round(wy), 'metal');
  } else {
    return null;
  }
  L.finish();
  return { layer: L };
}

/** Haut porté rentré dans le pantalon : chemises et polos habillés (formalité ≥ 3, hors Oversize). */
export function isTucked(g) {
  if (g.categorie !== 'Hauts' || g.coupe === 'Oversize') return false;
  const f = formeDe(g) || '';
  return /^(chemise|polo)/.test(f) && Number(g.formalite ?? 3) >= 3;
}

export { H };
