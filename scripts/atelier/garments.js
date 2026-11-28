// Atelier — patrons de vêtements modulaires (vues Face et Dos), une planche par (patron, vue, coupe).
//
// Principe : un vêtement est le corps GONFLÉ de l'aisance de la coupe (SDF − aisance), auquel s'ajoute le tombé
// du tissu (le tissu ne rentre pas dans le creux de la taille : il tombe droit de la poitrine à l'ourlet).
// Les manches suivent le bras ; les jambes de pantalon descendent de la hanche à la cheville et cassent sur la
// chaussure. Les détails (cols, revers, capuche, poches passepoilées, fermeture, bord-côtes, plis d'aisance aux
// coudes, à la taille, à l'entrejambe) sont posés en retouches de ton : un pli = sillon d'ombre (3) + arête de
// lumière (5) décalée vers la source de lumière (en haut à gauche).
//
// Les bras et les mains du corps restent devant le tissu du buste : la silhouette du bras est retirée du buste
// (le corps, dessiné dessous, réapparaît), sauf là où la manche la recouvre.

import { CX, Y } from '../../src/engine/landmarks.js';
import { Sheet, MAT } from './sheet.js';
import {
  above, band, below, blob, capsule, circle, ellipse, inflate, intersect, limb, mirrored, polygon, smooth, stroke, subtract, union,
} from './sdf.js';
import { armShape, footShape, handShape, legShape, legsShape, torsoShape } from './body.js';

export const COUPES = ['Ajustée', 'Droite', 'Ample', 'Oversize'];
/** Aisance (px ≈ 0,83 cm) ajoutée autour du corps selon la coupe de la fiche. */
export const EASE = { 'Ajustée': 0.7, 'Droite': 1.7, 'Ample': 3.1, 'Oversize': 4.8 };

const R = (dx, y) => [CX + dx, y];
const CLOTH = { mat: MAT.main, relief: 5, thr: [0.85, 0.5, 0.28] };

// ------------------------------------------------------------------ outils de dessin
/** Zone au-dessus d'une courbe d'ourlet (centre yc, côtés ys) : ourlet légèrement arrondi. */
function hemKeep(yc, ys = yc - 1, half = 60) {
  return polygon([[CX - half, -10], [CX + half, -10], [CX + half, ys], [CX + half * 0.4, yc - (yc - ys) * 0.2], [CX, yc], [CX - half * 0.4, yc - (yc - ys) * 0.2], [CX - half, ys]]);
}
/** Zone au-dessus de la droite (xa, ya) → (xb, yb) (ourlet de manche en biais). */
function aboveLine(xa, ya, xb, yb) {
  const k = (yb - ya) / (xb - xa || 1e-6);
  const xl = Math.min(xa, xb) - 40, xr = Math.max(xa, xb) + 40;
  return polygon([[xl, -10], [xr, -10], [xr, ya + k * (xr - xa)], [xl, ya + k * (xl - xa)]]);
}

/** Pli : sillon d'ombre (ton 3, ou 2 si profond) et arête de lumière décalée vers le haut-gauche. */
function fold(S, pts, { only = null, deep = false, light = true, r = 0.42 } = {}) {
  S.line(stroke(pts, r), deep ? 2 : 3, { only });
  if (light) S.line(stroke(pts.map(([x, y]) => [x - 1, y - 0.5]), 0.34), 5, { only, mode: 'lighten' });
}
/** Couture discrète (ton 3, sans arête). */
const seam = (S, pts, only, r = 0.36) => S.line(stroke(pts, r), 3, { only });

/** Côtes verticales (bord-côte) dans une pièce. */
function ribs(S, id, x0, x1, y0, y1, step = 2) {
  for (let x = Math.ceil(x0) + 1; x < x1 - 0.5; x += step) S.line(stroke([[x + 0.5, y0], [x + 0.5, y1]], 0.3), 3, { only: [id] });
}

// ------------------------------------------------------------------ hauts : buste et manches
/**
 * Buste d'un haut ou d'une veste.
 * @param e aisance (px) · hemY ourlet au milieu · straight 0 (suit la taille) … 1 (tombe droit de la poitrine)
 * @param shoulders épaulettes (veste structurée) · flare évasement vers l'ourlet (manteau)
 */
function shellShape(e, hemY, { straight = 0.8, flare = 0, shoulders = 0, drop = 0, hemCurve = 0 } = {}) {
  let body = inflate(torsoShape(), e);
  if (shoulders) body = smooth(3, body, ...[-1, 1].map((s) => ellipse(CX + s * (25.4 + e * 0.6), 60.6, 6.6 + shoulders, 5 + shoulders * 0.4)));
  if (drop) body = smooth(4, body, ...[-1, 1].map((s) => ellipse(CX + s * (25 + e * 0.5), 64 + drop, 7 + drop * 0.4, 6.5)));
  const chest = 23.4 + e;
  const hemHalf = Math.max(21.8 + e, chest * straight + (21.8 + e) * (1 - straight)) + flare;
  const drape = polygon(mirrored(CX, [[chest - 1.5, 63], [chest, 70], [chest - 0.3 * (1 - straight) * 3, 90], [hemHalf, hemY + 2]]));
  // Ourlet droit (côtés 1,2 px plus haut) ou arrondi (pans de chemise : côtés relevés de hemCurve px)
  return intersect(union(body, drape), hemKeep(hemY, hemY - 1.2 - hemCurve));
}

/** Manche : bras gonflé (blousante vers le poignet pour les manches longues). */
function sleeveShape(sgn, e, length, { cuffY = 121.6, blouse = 0, ribCuff = false } = {}) {
  const es = e * 0.55 + 0.6;
  let s = inflate(armShape(sgn), es);
  if (length === 'longues' && blouse) s = smooth(3, s, capsule(CX + sgn * 30.8, 97, 4.8 + es + blouse * 0.5, CX + sgn * 32.4, cuffY - 4, 4.2 + es + blouse));
  if (length === 'courtes') {
    const y = 79 + e * 1.4;
    return intersect(s, aboveLine(CX + sgn * 20, y - 2.5, CX + sgn * 40, y + 1.5));
  }
  if (length === 'coude') {
    const y = 93 + e * 0.6;
    return intersect(s, aboveLine(CX + sgn * 22, y - 2, CX + sgn * 42, y + 1));
  }
  // Manche blousante sur bord-côte : le tissu s'arrête au-dessus du poignet et retombe en arrondi
  if (ribCuff) return smooth(1.5, intersect(s, above(cuffY - 4.2)), intersect(inflate(armShape(sgn), es * 0.5 + 0.8), band(cuffY - 6, cuffY - 3)));
  return intersect(s, above(cuffY));
}

/** Retire bras et mains du buste (le corps réapparaît devant le tissu), sous la manche. */
function freeArms(shape, { fromY = 70, hands = true } = {}) {
  const cutArm = (s) => intersect(inflate(armShape(s), 0.4), below(fromY));
  const parts = [cutArm(1), cutArm(-1)];
  if (hands) parts.push(inflate(handShape(1), 0.5), inflate(handShape(-1), 0.5));
  return subtract(shape, ...parts);
}

// ------------------------------------------------------------------ cols
/** Encolure ronde : ouverture + bord-côte. Renvoie l'id du bord-côte. */
function crewNeck(S, ids, view, { rib = true, e = 0 } = {}) {
  const openY = view === 'face' ? 46.2 : 44.6;
  const open = ellipse(CX, openY, 7.4, view === 'face' ? 5 : 3.6);
  S.erase(open);
  if (!rib) return null;
  const ring = intersect(subtract(ellipse(CX, openY, 9.4 + e * 0.15, view === 'face' ? 7 : 5.4), open), below(openY - 1));
  return S.part(ring, { ...CLOTH, relief: 2, edge: 'dark', thr: [0.8, 0.45, 0.25] });
}

/** Encolure en V (profondeur jusqu'à yV). */
function vNeck(S, view, yV = 62, { rib = true } = {}) {
  if (view !== 'face') return crewNeck(S, null, view, { rib });
  const open = blob([R(-7.6, 44), R(7.6, 44), R(6.6, 49), R(0.4, yV), R(-0.4, yV), R(-6.6, 49)], 6);
  S.erase(open);
  if (!rib) return null;
  const ring = subtract(blob([R(-9.6, 44.5), R(9.6, 44.5), R(8.4, 50), R(0.6, yV + 2.8), R(-0.6, yV + 2.8), R(-8.4, 50)], 6), open);
  return S.part(intersect(ring, below(45.5)), { ...CLOTH, relief: 1.6, edge: 'dark', thr: [0.8, 0.45, 0.25] });
}

/** Col chemise / polo : pied de col autour du cou + pointes rabattues. */
function shirtCollar(S, view, { polo = false } = {}) {
  if (view === 'dos') {
    const stand = intersect(subtract(ellipse(CX, 46.5, 9.4, 7.6), ellipse(CX, 41.5, 7, 5.6)), below(39.5));
    const id = S.part(stand, { ...CLOTH, relief: 2, edge: 'outline' });
    fold(S, [R(-8, 45.8), R(0, 47.2), R(8, 45.8)], { only: [id], light: false });
    return id;
  }
  S.erase(blob([R(-6.6, 44.4), R(6.6, 44.4), R(3.4, 51), R(0, 53.4), R(-3.4, 51)], 6));
  const stand = subtract(intersect(subtract(ellipse(CX, 45.2, 8.6, 6), ellipse(CX, 41.8, 6.8, 5.2)), above(48.5)), polygon([R(-5.6, 44.5), R(5.6, 44.5), R(5.6, 50), R(-5.6, 50)]));
  const sid = S.part(subtract(stand, polygon([R(-2.2, 50), R(2.2, 50), R(0, 44)])), { ...CLOTH, relief: 1.6, edge: 'outline' });
  const ids = [sid];
  for (const sgn of [-1, 1]) {
    const p = (dx, y) => R(sgn * dx, y);
    const tip = polo ? 52.6 : 54.6;
    // Pointe de col nette (polygone) : rabat qui descend en biais vers le milieu
    ids.push(S.part(polygon([p(6.2, 42.6), p(9.2, 44.6), p(10.4, 48.6), p(polo ? 6.6 : 7.4, tip), p(1, 50.4), p(3.6, 46.2)]), { ...CLOTH, relief: 2, edge: 'outline' }));
  }
  return ids;
}

/** Col montant (camionneur, blouson) ou roulé (replié en plusieurs épaisseurs). */
function standCollar(S, view, { tall = 7, roll = false, zip = false, rib = false, e = 0 } = {}) {
  const top = 46.4 - tall, bot = 50.6;
  const w = 8.6 + e * 0.18;
  const shape = blob([R(-w + 0.8, top), R(w - 0.8, top), R(w + 0.6, bot - 2), R(w + 1, bot), R(-w - 1, bot), R(-w - 0.6, bot - 2)], 6);
  const id = S.part(shape, { ...CLOTH, relief: 2.6, edge: 'outline' });
  if (roll) for (let y = top + 2.6; y < bot - 1; y += 2.8) fold(S, [R(-w, y), R(0, y + 0.7), R(w, y)], { only: [id], light: true, r: 0.36 });
  if (rib) ribs(S, id, CX - w - 1, CX + w + 1, top + 0.8, bot - 0.6);
  if (zip && view === 'face') S.material(stroke([R(0, top + 0.5), R(0, bot)], 0.45), MAT.metal, { only: [id], t: 3 });
  // Ombre intérieure du col (vue de face)
  if (view === 'face') S.tone(ellipse(CX, top + 0.8, w - 2.4, 1.2), 2, { only: [id] });
  return id;
}

/** Capuche vue de face (bourrelet autour du cou) — retourne les ids. */
function hoodFront(S, { e = 0 } = {}) {
  const ids = [];
  for (const sgn of [-1, 1]) {
    const p = (dx, y) => R(sgn * dx, y);
    ids.push(S.part(blob([p(7.2, 41.6), p(10.4, 42.6), p(12.8 + e * 0.2, 48.4), p(11.6, 53.6), p(6.4, 58.4), p(1.2, 60.4), p(0.4, 57.4), p(5.6, 52.4), p(7.6, 47.2)], 6), { ...CLOTH, relief: 3, edge: 'outline' }));
  }
  // Intérieur de la capuche (ombre portée sur le cou)
  S.tone(ellipse(CX, 46.6, 6.6, 2), 2, { only: ids });
  return ids;
}

/** Capuche vue de dos : tombe souplement entre les omoplates. */
export function hoodBackShape(e = 0) {
  return blob([R(-10.4, 41), R(0, 39.4), R(10.4, 41), R(15.6 + e * 0.25, 49), R(14.8, 62), R(10, 72.6), R(0, 77), R(-10, 72.6), R(-14.8, 62), R(-15.6 - e * 0.25, 49)], 7);
}
function hoodBack(S, e = 0) {
  const id = S.part(hoodBackShape(e), { ...CLOTH, relief: 4.5, edge: 'outline' });
  seam(S, [R(0, 41), R(0, 76)], [id]);
  fold(S, [R(-11, 48), R(-7.6, 59), R(-3, 69)], { only: [id] });
  fold(S, [R(11.6, 48.4), R(8.6, 59.6), R(3.6, 69.4)], { only: [id] });
  S.tone(ellipse(CX, 73, 8, 2.6), 3, { only: [id] });
  S.tone(ellipse(CX, 43.6, 8.2, 2.4), 2, { only: [id] });
  return id;
}

/** Revers de veste / manteau : ouverture en V jusqu'à yV, crans. Renvoie les ids des revers. */
function lapels(S, yV, { w = 11.4, notch = true, coat = false } = {}) {
  S.erase(blob([R(-7.2, 43), R(7.2, 43), R(6.4, 52), R(1.2, yV - 1), R(0, yV), R(-1.2, yV - 1), R(-6.4, 52)], 6));
  const ids = [];
  for (const sgn of [-1, 1]) {
    const p = (dx, y) => R(sgn * dx, y);
    const pts = [p(7, 43.2), p(9.6, 45.6), p(10.2, 50.6), p(w + (coat ? 1.6 : 0), 59), notch ? p(w - 2.6, 60.4) : null, notch ? p(w - 1.8, 62.4) : null, p(w - 4.2 + (coat ? 1 : 0), yV - 12), p(1.8, yV + 0.6), p(0.4, yV - 0.6), p(5.6, 52.6)].filter(Boolean);
    ids.push(S.part(polygon(pts), { ...CLOTH, relief: 2.2, edge: 'outline', thr: [0.8, 0.46, 0.26] }));
  }
  // Col (derrière le cou uniquement : jamais devant la gorge)
  const collar = subtract(intersect(subtract(ellipse(CX, 46, 9.8, 6.6), ellipse(CX, 42.6, 7.2, 5.4)), above(49.8)), polygon([R(-6.4, 44), R(6.4, 44), R(6.4, 53), R(-6.4, 53)]));
  ids.push(S.part(collar, { ...CLOTH, relief: 1.6, edge: 'outline' }));
  return ids;
}

/** Fermeture éclair centrale (vue de face). */
function zipper(S, y0, y1, only) {
  S.line(stroke([R(0.5, y0), R(0.5, y1)], 0.5), 2, { only });
  S.line(stroke([R(-0.6, y0 + 1), R(-0.6, y1 - 1)], 0.32), 5, { only, mode: 'lighten' });
  S.material(stroke([R(0.5, y0 + 0.6), R(0.5, y0 + 3.2)], 0.55), MAT.metal, { only, t: 4 });
}
/** Patte de boutonnage : couture + boutons. */
function buttons(S, y0, y1, step, only, { placket = true, x = 0 } = {}) {
  if (placket) S.line(stroke([R(x + 1.6, y0), R(x + 1.6, y1)], 0.34), 3, { only });
  for (let y = y0 + 2; y < y1 - 1; y += step) {
    S.material(circle(CX + x + 0.5, y + 0.5, 0.75), MAT.button, { only, t: 4 });
    S.dot(CX + x, y + 1, 2, MAT.button);
  }
}

/** Bord-côte d'ourlet (pull, sweat, blouson). Renvoie l'id. */
function ribHem(S, shell, hemY, h, e = 0) {
  // Bande plus étroite que le buste : le tissu blouse légèrement par-dessus
  const shape = intersect(intersect(shell, inflate(torsoShape(), e * 0.6 + 0.6)), band(hemY - h, hemY + 3));
  const id = S.part(shape, { ...CLOTH, relief: 2, edge: 'dark', thr: [0.82, 0.45, 0.25] });
  ribs(S, id, CX - 40, CX + 40, hemY - h + 0.8, hemY + 1.4);
  return id;
}

/** Poignets : bord-côte (pull), poignet de chemise boutonné ou ourlet simple. */
function cuffs(S, sgn, e, kind, cuffY = 121.6) {
  if (!kind || kind === 'droits') return null;
  const h = kind === 'cotes' ? 5 : 3.6;
  const shape = intersect(inflate(armShape(sgn), (kind === 'cotes' ? 0.9 : 0.8 + e * 0.5) + e * 0.12), band(cuffY - h, cuffY));
  const id = S.part(shape, { ...CLOTH, relief: 1.6, edge: 'dark', thr: [0.82, 0.45, 0.25] });
  if (kind === 'cotes') ribs(S, id, CX + sgn * 33 - 7, CX + sgn * 33 + 7, cuffY - h + 0.6, cuffY - 0.4);
  if (kind === 'boutonnes') S.dot(CX + sgn * 31, cuffY - 2, 4, MAT.button);
  return id;
}

/** Plis d'aisance des manches longues (creux du coude, avant-bras) et des épaules. */
function sleeveFolds(S, sgn, only, { amount = 1 } = {}) {
  const p = (dx, y) => R(sgn * dx, y);
  fold(S, [p(26.8, 90.6), p(29.6, 93.6), p(33.4, 95.4)], { only, deep: amount > 1 });
  fold(S, [p(28.2, 100.4), p(31.2, 102.2), p(34.6, 102.6)], { only, light: false });
  if (amount > 1) fold(S, [p(29, 109.6), p(32, 111.2), p(35.2, 111)], { only });
}

// ------------------------------------------------------------------ catalogue des hauts et vestes
/**
 * Spécifications graphiques. kind : 'haut' | 'veste'.
 * sleeves 'courtes' | 'longues' | null · col : rond | v | chemise | polo | roule | montant | capuche | revers | aucun
 * hem : ourlet (y au milieu) · cuffs : cotes | boutonnes | droits · hemRib : bord-côte d'ourlet (h px)
 * hemCurve : ourlet arrondi (pans de chemise, côtés relevés de n px) · open : portée ouverte (déclinaisons « -ouvert »)
 */
export const TOPS = {
  tshirt: { kind: 'haut', sleeves: 'courtes', col: 'rond', hem: 128, straight: 0.85 },
  'tshirt-v': { kind: 'haut', sleeves: 'courtes', col: 'v', hem: 128, straight: 0.85 },
  polo: { kind: 'haut', sleeves: 'courtes', col: 'polo', hem: 128, straight: 0.85, placket: [50, 64] },
  debardeur: { kind: 'haut', sleeves: null, col: 'aucun', hem: 127, straight: 0.6 },
  chemise: { kind: 'haut', sleeves: 'longues', col: 'chemise', hem: 133, hemCurve: 6, straight: 0.75, cuffs: 'boutonnes', placket: [52, 131], yoke: true, pocket: 'poitrine' },
  'chemise-droite': { kind: 'haut', sleeves: 'longues', col: 'chemise', hem: 131, straight: 0.8, cuffs: 'boutonnes', placket: [52, 129], yoke: true, pocket: 'poitrine' },
  'pull-rond': { kind: 'haut', sleeves: 'longues', col: 'rond', hem: 127, straight: 0.9, cuffs: 'cotes', hemRib: 4.6, knit: true },
  'pull-v': { kind: 'haut', sleeves: 'longues', col: 'v', hem: 127, straight: 0.9, cuffs: 'cotes', hemRib: 4.6, knit: true },
  'pull-roule': { kind: 'haut', sleeves: 'longues', col: 'roule', hem: 127, straight: 0.9, cuffs: 'cotes', hemRib: 4.6, knit: true },
  'pull-camionneur': { kind: 'haut', sleeves: 'longues', col: 'montant', zip: true, hem: 127, straight: 0.9, cuffs: 'cotes', hemRib: 4.6, knit: true },
  cardigan: { kind: 'haut', sleeves: 'longues', col: 'v', vDepth: 78, hem: 131, straight: 0.85, cuffs: 'cotes', hemRib: 4, knit: true, buttons: [78, 128] },
  sweat: { kind: 'haut', sleeves: 'longues', col: 'rond', hem: 127, straight: 0.95, cuffs: 'cotes', hemRib: 5, blouse: 1 },
  hoodie: { kind: 'haut', sleeves: 'longues', col: 'capuche', hem: 127, straight: 0.95, cuffs: 'cotes', hemRib: 5, blouse: 1, pocket: 'kangourou', cords: true },
  // Vestes et manteaux
  'veste-capuche': { kind: 'veste', sleeves: 'longues', col: 'capuche', hem: 114, cuffY: 124.4, straight: 1, cuffs: 'cotes', hemRib: 5.6, blouse: 1.6, zip: true, pocket: 'passepoil', extraEase: 1.6 },
  blouson: { kind: 'veste', sleeves: 'longues', col: 'montant', ribCollar: true, hem: 114, cuffY: 124.4, straight: 1, cuffs: 'cotes', hemRib: 5.6, blouse: 1.6, zip: true, pocket: 'passepoil', extraEase: 1.6 },
  doudoune: { kind: 'veste', sleeves: 'longues', col: 'montant', hem: 120, straight: 1, cuffs: 'droits', blouse: 1, zip: true, quilted: true, extraEase: 3 },
  blazer: { kind: 'veste', sleeves: 'longues', col: 'revers', vDepth: 86, hem: 138, straight: 0.85, cuffs: 'droits', buttons: [88, 104], shoulders: 1, pocket: 'rabat', vent: true, extraEase: 1.2 },
  manteau: { kind: 'veste', sleeves: 'longues', col: 'revers', vDepth: 82, coat: true, hem: 176, straight: 1, flare: 2.4, cuffs: 'droits', buttons: [84, 132], shoulders: 0.6, pocket: 'rabat', vent: true, extraEase: 2.2 },
  parka: { kind: 'veste', sleeves: 'longues', col: 'capuche', hem: 150, straight: 1, flare: 1.2, cuffs: 'droits', blouse: 1, zip: true, pocket: 'plaquees', extraEase: 2.6 },
  surchemise: { kind: 'veste', sleeves: 'longues', col: 'chemise', hem: 134, straight: 1, cuffs: 'boutonnes', placket: [52, 132], pocket: 'poitrine2', yoke: true, extraEase: 1.6 },
};
/** Pièces qui se portent ouvertes (fermeture « ouverte ») : déclinaison « <clé>-ouvert », devant fendu jusqu'à l'ourlet. */
export const OPENABLE = ['blazer', 'manteau', 'surchemise', 'blouson', 'veste-capuche', 'parka', 'doudoune', 'cardigan'];
for (const k of OPENABLE) TOPS[`${k}-ouvert`] = { ...TOPS[k], open: true };

/**
 * Planche d'un haut / d'une veste.
 * @param id clé de TOPS · view 'face' | 'dos' · coupe (COUPES)
 * @returns { main: planche finie, hood: planche capuche dos (si capuche) }
 */
export function topSheet(id, view, coupe = 'Droite') {
  const sp = TOPS[id];
  const S = new Sheet(`${id}-${view}-${coupe}`);
  const face = view === 'face';
  const e = EASE[coupe] + (sp.extraEase || 0) + (sp.quilted ? 0 : 0);
  const hem = sp.hem + (coupe === 'Oversize' ? 4 : coupe === 'Ample' ? 2 : 0);
  const lowShoulder = coupe === 'Oversize' && sp.kind === 'haut' ? 3 : 0;

  // 1. Buste (le tissu tombe droit ; épaules tombantes en Oversize)
  let shell = shellShape(e, hem, { straight: sp.straight, flare: sp.flare || 0, shoulders: sp.shoulders || 0, drop: lowShoulder, hemCurve: sp.hemCurve || 0 });
  if (sp.col === 'aucun' && !sp.sleeves) {
    // Débardeur : emmanchures dégagées, bretelles
    shell = subtract(shell, ...[-1, 1].map((s) => blob([R(s * 13.6, 40), R(s * 34, 40), R(s * 34, 80), R(s * 21.6 + s * e * 0.4, 75), R(s * 17.6, 64), R(s * 13.6, 50)], 6)));
  }
  if (sp.hemRib) shell = intersect(shell, hemKeep(hem - sp.hemRib + 1.6, hem - sp.hemRib + 0.4));
  const shellFree = sp.sleeves === 'longues' ? freeArms(shell, { fromY: 200 }) : freeArms(shell, { fromY: sp.sleeves === 'courtes' ? 76 + e * 1.4 : 60 });
  const body = S.part(shellFree, { ...CLOTH, relief: sp.quilted ? 4 : 6 });
  const ids = [body];

  // 2. Manches
  const sleeves = [];
  if (sp.sleeves) {
    for (const sgn of [-1, 1]) {
      const sl = sleeveShape(sgn, e, sp.sleeves, { blouse: sp.blouse || (coupe === 'Oversize' ? 1 : 0), cuffY: sp.cuffY || 121.6, ribCuff: sp.cuffs === 'cotes' });
      sleeves.push(S.part(sl, { ...CLOTH, relief: 4.5, edgeWith: [body], edgeBelow: 67 + lowShoulder, reliefShape: smooth(4, sl, shell) }));
    }
    ids.push(...sleeves);
    // Couture d'emmanchure (vêtements tissés et vestes) ; épaule tombante plus bas
    if (!sp.knit && sp.col !== 'capuche' && !sp.blouse) {
      for (const sgn of [-1, 1]) seam(S, [R(sgn * (20.4 + e * 0.6), 55.2 + lowShoulder), R(sgn * (22.4 + e * 0.7), 61 + lowShoulder), R(sgn * (23 + e * 0.8), 67 + lowShoulder)], ids);
    }
  }

  // 3. Ourlet et poignets
  if (sp.hemRib) ids.push(ribHem(S, freeArms(shellShape(e, hem + 2, { straight: 0.2 }), { fromY: 200 }), hem, sp.hemRib, e));
  if (sp.sleeves === 'longues') for (const sgn of [-1, 1]) { const c = cuffs(S, sgn, e, sp.cuffs, sp.cuffY || 121.6); if (c != null) ids.push(c); }
  if (sp.sleeves === 'longues') for (const sgn of [-1, 1]) sleeveFolds(S, sgn, ids, { amount: e > 3 || sp.blouse ? 2 : 1 });
  if (sp.sleeves === 'courtes') {
    for (const sgn of [-1, 1]) {
      const y = 79 + e * 1.4;
      seam(S, [R(sgn * (23 + e * 0.4), y - 4), R(sgn * (35 + e * 0.6), y - 1)], sleeves); // surpiqûre d'ourlet
      fold(S, [R(sgn * (24.4 + e * 0.5), 69), R(sgn * (26.6 + e * 0.5), y - 5)], { only: sleeves });
    }
  }

  // 4. Col
  let colIds = [];
  if (sp.col === 'rond') colIds = [crewNeck(S, ids, view, { e })];
  else if (sp.col === 'v') colIds = [vNeck(S, view, sp.vDepth || 62, { rib: true })];
  else if (sp.col === 'aucun') S.erase(ellipse(CX, face ? 45.4 : 44.4, 9.2, face ? 8.6 : 4.4));
  else if (sp.col === 'chemise' || sp.col === 'polo') colIds = [].concat(shirtCollar(S, view, { polo: sp.col === 'polo' }));
  else if (sp.col === 'roule') colIds = [standCollar(S, view, { tall: 10, roll: true, rib: false, e })];
  else if (sp.col === 'montant') colIds = [standCollar(S, view, { tall: sp.ribCollar ? 5.6 : 7, zip: sp.zip && face, rib: Boolean(sp.ribCollar), e })];
  else if (sp.col === 'capuche') colIds = face ? hoodFront(S, { e }) : [];
  else if (sp.col === 'revers') {
    if (face) colIds = lapels(S, sp.vDepth, { coat: sp.coat });
    else colIds = [S.part(intersect(subtract(ellipse(CX, 46.4, 9.6, 7.2), ellipse(CX, 42, 7.2, 5.6)), below(40)), { ...CLOTH, relief: 1.6, edge: 'outline' })];
  }
  ids.push(...colIds.filter((x) => x != null));

  // 5. Fermeture, poches et détails (face) / empiècement, couture milieu (dos)
  if (face && sp.open) {
    // Portée ouverte : devant fendu du col à l'ourlet (la couche du dessous apparaît), bords intérieurs ombrés
    const yTop = sp.col === 'revers' || sp.col === 'v' ? (sp.vDepth || 62) - 2 : sp.col === 'capuche' ? 57 : 46;
    const half = 2.6 + e * 0.3;
    S.erase(polygon([R(-half + 0.8, yTop), R(half - 0.8, yTop), R(half + 1.6, hem + 4), R(-half - 1.6, hem + 4)]));
    for (const sgn of [-1, 1]) S.line(stroke([R(sgn * (half + 0.2), yTop + 1.5), R(sgn * (half + 1.6), hem)], 0.42), 2, { only: ids });
  } else if (face) {
    if (sp.zip && sp.col !== 'montant') zipper(S, sp.col === 'capuche' ? 57 : 47, hem + 2, ids);
    else if (sp.zip && sp.kind === 'veste') zipper(S, 50.4, hem + 2, ids);
    else if (sp.zip) zipper(S, 50.4, 60, ids);
    if (sp.placket) buttons(S, sp.placket[0], sp.placket[1], sp.col === 'polo' ? 5 : 8, ids);
    if (sp.buttons) buttons(S, sp.buttons[0], sp.buttons[1], sp.coat ? 12 : 9, ids, { placket: false, x: sp.coat ? -3 : 0 });
    if (sp.buttons && sp.coat) buttons(S, sp.buttons[0], sp.buttons[1], 12, ids, { placket: false, x: 3 });
    if (sp.buttons || sp.col === 'revers') seam(S, [R(0.4, (sp.vDepth || 80) + 1), R(0.6, hem + 1)], ids, 0.4);
  }
  if (face) {
    if (sp.pocket === 'passepoil') {
      for (const sgn of [-1, 1]) {
        const p = (dx, y) => R(sgn * (dx + e * 0.55), y);
        S.tone(blob([p(13.4, hem - 22), p(15, hem - 21.6), p(17.6, hem - 9.6), p(16, hem - 9.8)], 4), 2, { only: [body] });
        S.line(stroke([p(12.6, hem - 22.2), p(15.4, hem - 9.2)], 0.36), 5, { only: [body], mode: 'lighten' });
      }
    } else if (sp.pocket === 'rabat') {
      for (const sgn of [-1, 1]) {
        const y = sp.coat ? 128 : 116, x0 = 6.6, x1 = 16 + e * 0.5;
        S.tone(polygon([R(sgn * x0, y), R(sgn * x1, y - 0.4), R(sgn * x1, y + 3.6), R(sgn * x0, y + 4)]), 3, { only: [body] });
        seam(S, [R(sgn * x0, y), R(sgn * x1, y - 0.4)], [body]);
        S.line(stroke([R(sgn * x0, y + 4.2), R(sgn * x1, y + 3.8)], 0.36), 2, { only: [body] });
      }
      if (!sp.coat) S.line(stroke([R(11, 80), R(17, 79.4)], 0.4), 3, { only: [body] }); // poche poitrine passepoilée
    } else if (sp.pocket === 'plaquees') {
      for (const sgn of [-1, 1]) {
        const p = (dx, y) => R(sgn * (dx + e * 0.4), y);
        const pk = S.part(polygon([p(6, 112), p(16.6, 112), p(16.2, 126), p(6.4, 126)]), { ...CLOTH, relief: 1.6, edge: 'dark' });
        S.line(stroke([p(6, 114.6), p(16.6, 114.6)], 0.36), 3, { only: [pk] });
      }
    } else if (sp.pocket === 'kangourou') {
      const pk = S.part(blob([R(-9, 108), R(9, 108), R(13, 124), R(-13, 124)], 3), { ...CLOTH, relief: 2.4, edge: 'dark' });
      for (const sgn of [-1, 1]) S.line(stroke([R(sgn * 9.4, 108.6), R(sgn * 12.8, 120.6)], 0.4), 2, { only: [pk] });
    } else if (sp.pocket === 'poitrine' || sp.pocket === 'poitrine2') {
      for (const sgn of sp.pocket === 'poitrine2' ? [-1, 1] : [1]) {
        const pk = S.part(polygon([R(sgn * 5.6, 66), R(sgn * 13, 66), R(sgn * 13, 74), R(sgn * 9.3, 75.6), R(sgn * 5.6, 74)]), { ...CLOTH, relief: 1.4, edge: 'mid' });
        if (sp.pocket === 'poitrine2') S.line(stroke([R(sgn * 5.6, 68.4), R(sgn * 13, 68.4)], 0.36), 3, { only: [pk] });
      }
    }
    if (sp.cords) for (const sgn of [-1, 1]) S.material(stroke([R(sgn * 2.4, 55), R(sgn * 2.6, 66)], 0.42), MAT.alt, { t: 4 });
  } else {
    if (sp.yoke) seam(S, [R(-21 - e * 0.6, 60), R(0, 61.4), R(21 + e * 0.6, 60)], [body]);
    if (sp.col === 'capuche') ids.push(hoodBack(S, e));
    if (sp.vent) {
      seam(S, [R(0, 76), R(0, hem + 2)], [body]); // couture milieu dos, fente jusqu'à l'ourlet
      S.line(stroke([R(1, hem - (sp.coat ? 26 : 16)), R(1, hem + 2)], 0.4), 2, { only: [body] });
    }
  }

  // 6. Drapé du buste : plis de taille et de flanc
  if (!sp.quilted) {
    for (const sgn of [-1, 1]) {
      const x = sgn * (17 + e * 0.6);
      fold(S, [R(x, 88), R(x - sgn * 1.2, 97), R(x - sgn * 0.6, 104)], { only: [body], light: false });
      if (e > 2.5) fold(S, [R(sgn * 9, 84), R(sgn * 10.6, 96), R(sgn * 9.4, Math.min(hem - 4, 112))], { only: [body] });
    }
    if (sp.kind === 'haut' && !sp.hemRib) fold(S, [R(-12, hem - 6), R(-4, hem - 4), R(3, hem - 5)], { only: [body], light: false });
  } else {
    for (let y = 66; y < hem - 2; y += 9) fold(S, [R(-30, y), R(0, y + 1.2), R(30, y)], { only: [body, ...sleeves], deep: false });
    for (const sgn of [-1, 1]) for (let y = 74; y < 118; y += 9) fold(S, [R(sgn * 24, y), R(sgn * 40, y + 2)], { only: sleeves });
  }
  if (sp.knit) {
    // Maille : côtes discrètes sur l'encolure déjà posées ; fines mailles verticales sur le buste
    for (let x = -18; x <= 18; x += 6) S.line(stroke([R(x, 70), R(x, hem - (sp.hemRib || 0) - 1)], 0.25), 4, { only: [body], mode: 'set' });
  }
  const out = { main: S.finish() };
  return out;
}

// ------------------------------------------------------------------ bas
/**
 * Coupe de jambe : demi-largeurs au haut de cuisse, au genou et à l'ourlet (px), longueur, détails.
 */
export const BOTTOMS = {
  droit: { thigh: 1.2, knee: 8.2, hem: 7.8, hemY: 220, crease: true },
  slim: { thigh: 0.4, knee: 6.9, hem: 5.2, hemY: 218.5 },
  chino: { thigh: 1.2, knee: 7.8, hem: 6.5, hemY: 219.5, crease: true },
  large: { thigh: 2.2, knee: 9.6, hem: 9.4, hemY: 220.5, pleats: true, crease: true },
  evase: { thigh: 0.6, knee: 7.0, hem: 9.6, hemY: 221 },
  carotte: { thigh: 2.6, knee: 8.6, hem: 5.4, hemY: 218, pleats: true },
  cargo: { thigh: 2, knee: 9.2, hem: 8.6, hemY: 220, cargo: true },
  jogging: { thigh: 2, knee: 8.8, hem: 5, hemY: 220, cuffRib: true, drawcord: true },
  // Jogging à jambe droite (ourlet droit) : jambes parallèles de 15–16 px du genou à l'ourlet
  'jogging-droit': { thigh: 2, knee: 8.0, hem: 7.8, hemY: 220, drawcord: true },
  short: { thigh: 2, knee: 9, hem: 9.8, hemY: 152, short: true },
  jean: { thigh: 0.9, knee: 7.6, hem: 7.0, hemY: 220, jean: true },
  'jean-slim': { thigh: 0.3, knee: 6.8, hem: 5.3, hemY: 219, jean: true },
};

/** Jambe de pantalon (côté sgn) : spline à rayon variable, toujours séparée de l'autre jambe sous l'entrejambe. */
function trouserLeg(sgn, sp, e) {
  const k = e * 0.5;
  const r0 = 11.6 + sp.thigh + k, r1 = 10.6 + sp.thigh * 0.8 + k, rk = sp.knee + k * 0.8, rh = sp.hem + k * 0.7;
  const yk = Y.kneeY, yh = sp.hemY;
  const cx = (r, base) => Math.max(base, r - 0.4); // les jambes se touchent ; un contour les sépare
  const pts = [[11.2, 120, r0], [cx(r1, 12), 140, r1], [cx((r1 + rk) / 2, 12.8), 156, (r1 + rk) / 2], [cx(rk, 13.8), yk, rk]];
  if (yh > yk + 10) pts.push([cx((rk + rh) / 2, 14.2), (yk + yh) / 2, (rk + rh) / 2], [cx(rh, 14.2), yh - 2, rh]);
  // Jamais plus étroit que la jambe nue + 0,8 px (le mollet ne traverse pas une coupe slim)
  const leg = limb(pts.map(([x, y, r]) => [CX + sgn * x, y, r]));
  return union(leg, intersect(inflate(legShape(sgn), 0.8), above(yh)));
}

export function bottomSheet(id, view, coupe = 'Droite') {
  const sp = BOTTOMS[id];
  const S = new Sheet(`${id}-${view}-${coupe}`);
  const face = view === 'face';
  const e = EASE[coupe] * 0.7;
  const top = Y.beltY - 1;
  const legs = [trouserLeg(-1, sp, e), trouserLeg(1, sp, e)];
  const hemKeepY = sp.short ? sp.hemY : sp.hemY;
  // Bassin : du haut de la ceinture à l'entrejambe
  const seat = intersect(inflate(union(torsoShape(), legsShape()), 0.9 + e * 0.6), band(top, Y.crotchY + 3));
  const hands = [inflate(handShape(1), 0.5), inflate(handShape(-1), 0.5)];
  // Ourlet : légère courbe (plus bas derrière, cassure sur la chaussure devant)
  const hemCut = (shape) => subtract(intersect(shape, sp.short ? above(hemKeepY) : polygon([[CX - 60, 0], [CX + 60, 0], [CX + 60, hemKeepY + (face ? -0.6 : 0.6)], [CX - 60, hemKeepY + (face ? -0.6 : 0.6)]])), ...hands);
  // Bassin puis chaque jambe (pièce distincte : contour entre les deux jambes sous l'entrejambe)
  const seatId = S.part(hemCut(intersect(seat, below(top))), { ...CLOTH, relief: 6 });
  const legIds = [];
  for (const [k, leg] of legs.entries()) {
    const side = k === 0 ? polygon([[0, 0], [CX, 0], [CX, 240], [0, 240]]) : polygon([[CX, 0], [160, 0], [160, 240], [CX, 240]]);
    const shape = intersect(intersect(leg, side), below(Y.crotchY - 2));
    legIds.push(S.part(hemCut(shape), { ...CLOTH, relief: 6, edgeWith: legIds.slice(), edgeBelow: Y.crotchY + 1, reliefShape: smooth(3, leg, intersect(seat, below(top))) }));
  }
  const body = seatId;
  const ids = [seatId, ...legIds];
  // Ceinture
  const wb = S.part(intersect(inflate(torsoShape(), 1.3 + e * 0.6), band(top - 0.5, top + 4)), { ...CLOTH, relief: 2, edge: 'dark', thr: [0.82, 0.46, 0.26] });
  ids.push(wb);
  if (sp.drawcord) ribs(S, wb, CX - 30, CX + 30, top + 0.4, top + 3.6, 2);
  // Passants
  if (!sp.drawcord) for (const dx of [-14, -6.5, 6.5, 14]) if (face || Math.abs(dx) > 10) S.line(stroke([R(dx, top - 0.4), R(dx, top + 4.4)], 0.38), 3, { only: [wb] });
  if (!face && !sp.drawcord) S.line(stroke([R(0, top - 0.4), R(0, top + 4.4)], 0.38), 3, { only: [wb] });

  // Bas de jambe resserré (jogging)
  if (sp.cuffRib) {
    for (const sgn of [-1, 1]) {
      const cuff = S.part(intersect(inflate(legShape(sgn), 1.2), band(sp.hemY - 5, sp.hemY + 0.6)), { ...CLOTH, relief: 1.6, edge: 'dark' });
      ribs(S, cuff, CX + sgn * 14 - 7, CX + sgn * 14 + 7, sp.hemY - 4.4, sp.hemY);
    }
  }

  for (const sgn of [-1, 1]) {
    const p = (dx, y) => R(sgn * dx, y);
    const legX = (y) => (y < 140 ? 11.6 : y < Y.kneeY ? 12.8 : 14);
    if (face) {
      // Poches : italiennes (biais) ou jean (arrondi + gousset)
      if (sp.jean) {
        S.line(stroke([p(19.4 + e * 0.5, top + 4.4), p(14, top + 7.6), p(10.2, top + 4.4)], 0.4), 2, { only: ids });
        S.line(stroke([p(19 + e * 0.5, top + 5.6), p(14.4, top + 8.6), p(10.8, top + 5.6)], 0.32), 5, { only: ids, mode: 'lighten' });
      } else if (!sp.drawcord) {
        S.line(stroke([p(15.4 + e * 0.4, top + 4.4), p(19.6 + e * 0.6, top + 15)], 0.4), 2, { only: ids });
        S.line(stroke([p(14.4 + e * 0.4, top + 5), p(18.6 + e * 0.6, top + 15.4)], 0.32), 5, { only: ids, mode: 'lighten' });
      }
      // Pinces
      if (sp.pleats) fold(S, [p(6.6, top + 4), p(7.6, top + 12), p(8.8, 134)], { only: ids, deep: true });
      // Pli de repassage / grands plis verticaux du tombé
      if (sp.crease && !sp.short) {
        fold(S, [p(legX(140) - 0.4, 144), p(10.6, 170), p(10.4, sp.hemY - 6)], { only: ids });
        fold(S, [p(legX(140) + 4.6 + e * 0.3, 142), p(14.6 + e * 0.3, 178), p(14.4 + e * 0.2, sp.hemY - 8)], { only: ids, light: false });
      }
      // Entrejambe : plis en diagonale qui partent de la braguette
      fold(S, [p(1.6, Y.crotchY + 1), p(5.2, Y.crotchY + 7), p(7.6, Y.crotchY + 13)], { only: ids });
      // Cassure sur la chaussure
      if (!sp.short && !sp.cuffRib) {
        fold(S, [p(legX(210) - 5.6, sp.hemY - 7), p(legX(210), sp.hemY - 5), p(legX(210) + 5, sp.hemY - 7.4)], { only: ids });
        fold(S, [p(legX(210) - 4.4, sp.hemY - 12.4), p(legX(210) + 1, sp.hemY - 11), p(legX(210) + 4, sp.hemY - 12.6)], { only: ids, light: false });
      }
      if (sp.cargo) {
        const pk = S.part(polygon([p(18.6 + e * 0.4, 146), p(22.6 + e * 0.5, 146), p(22.2 + e * 0.5, 162), p(18.2 + e * 0.4, 162)]), { ...CLOTH, relief: 1.4, edge: 'dark' });
        S.line(stroke([p(18.6 + e * 0.4, 149), p(22.6 + e * 0.5, 149)], 0.36), 3, { only: [pk] });
      }
      if (sp.jean) for (const y of [top + 5]) S.material(circle(CX + sgn * 10.4, y + 0.4, 0.6), MAT.metal, { only: ids, t: 4 });
    } else {
      // Dos : poches (jean plaquées, sinon passepoilées), empiècement, plis sous les fessiers et au creux du genou
      if (sp.jean) {
        const pk = S.part(polygon([p(4.4, top + 9), p(14.6, top + 8.4), p(14, top + 19), p(9.4, top + 21.4), p(4.8, top + 19.4)]), { ...CLOTH, relief: 1.6, edge: 'dark' });
        S.line(stroke([p(5, top + 13), p(9.4, top + 15.4), p(13.8, top + 12.6)], 0.32), 3, { only: [pk] });
        seam(S, [p(0.5, top + 7.4), p(10, top + 5.6), p(20 + e * 0.5, top + 4.6)], ids);
      } else if (!sp.drawcord) {
        S.line(stroke([p(5, top + 9), p(13, top + 9)], 0.42), 2, { only: ids });
      }
      fold(S, [p(3, Y.crotchY + 3), p(9, Y.crotchY + 5.6), p(15, Y.crotchY + 4)], { only: ids, light: false });
      fold(S, [p(7.4, Y.kneeY + 1), p(13.6, Y.kneeY + 1.6)], { only: ids, light: false });
    }
  }
  // Braguette (face) / couture milieu dos
  if (face && !sp.drawcord) {
    S.line(stroke([R(0.2, top + 4), R(0.2, Y.crotchY - 5), R(-1.6, Y.crotchY - 2.4)], 0.4), 3, { only: ids });
    S.line(stroke([R(-2.6, top + 4.6), R(-2.6, Y.crotchY - 5.6), R(-1, Y.crotchY - 2.6)], 0.32), 3, { only: ids });
    S.material(circle(CX + 0.5, top + 2.2, 0.75), sp.jean ? MAT.metal : MAT.button, { only: [wb], t: 4 });
  } else if (face && sp.drawcord) {
    for (const sgn of [-1, 1]) S.material(stroke([R(sgn * 1.6, top + 3), R(sgn * 2.8, top + 11)], 0.4), MAT.alt, { t: 4 });
  } else {
    seam(S, [R(0, top + 4), R(0, Y.crotchY + 1)], [body], 0.4);
  }
  return { main: S.finish() };
}

// ------------------------------------------------------------------ chaussures
export const SHOES = {
  baskets: { top: 211.6, sole: 2.6, soleMat: MAT.alt, laces: 'light', toe: 2.2 },
  derbies: { top: 212.4, sole: 1.4, soleMat: MAT.sole, laces: 'dark', toe: 2 },
  richelieu: { top: 212.4, sole: 1.4, soleMat: MAT.sole, laces: 'dark', toe: 1.8, cap: true },
  mocassins: { top: 214.4, sole: 1.4, soleMat: MAT.sole, apron: true, toe: 1.2 },
  bottines: { top: 199, sole: 1.8, soleMat: MAT.sole, laces: 'dark', toe: 1.4, boot: true },
  sandales: { sandal: true },
  escarpins: { top: 216, sole: 0.8, soleMat: MAT.main, toe: 0.6 },
};

/** Écart des pieds de la référence par rapport aux cotes d'origine des patrons de chaussures (px). */
const FOOT_DX = 4.5;

export function shoeSheet(key, view) {
  const sp = SHOES[key];
  const S = new Sheet(`${key}-${view}`);
  const face = view === 'face';
  for (const sgn of [-1, 1]) {
    const p = (dx, y) => R(sgn * (dx + FOOT_DX), y); // pieds écartés comme sur la référence
    if (sp.sandal) {
      const sole = S.part(intersect(inflate(footShape(sgn, view), 0.8), below(Y.ground - 1.2)), { ...CLOTH, mat: MAT.main, relief: 1, flat: true });
      const strap = S.part(intersect(inflate(footShape(sgn, view), 0.6), band(216.5, 219.5)), { ...CLOTH, relief: 1.2 });
      if (face) S.part(intersect(inflate(footShape(sgn, view), 0.5), band(221.5, 223.6)), { ...CLOTH, relief: 1.2 });
      void sole; void strap;
      continue;
    }
    // Chaussure : plus large et plus haute que le pied (bout arrondi, empeigne bombée)
    const t = sp.toe;
    const shoe = face
      ? blob([p(5.2 - t * 0.3, 211), p(13.4 + t * 0.2, 211), p(14.8 + t * 0.4, 216), p(17.4 + t * 0.7, 220.4), p(19 + t * 0.8, 225), p(18.2 + t * 0.7, 229.2), p(11, 229.6), p(4.4 - t * 0.4, 229.2), p(3.6 - t * 0.4, 225.6), p(4.4 - t * 0.3, 218)], 6)
      : blob([p(5.4 - t * 0.3, 211), p(13.4 + t * 0.3, 211), p(14.8 + t * 0.4, 219), p(15.8 + t * 0.5, 226), p(14.6 + t * 0.4, 229.4), p(9.6, 229.8), p(4.6 - t * 0.4, 229.4), p(3.8 - t * 0.4, 225.6), p(4.6 - t * 0.3, 219)], 6);
    const ankle = sp.boot ? limb([[CX + sgn * 14, sp.top, 5.6], [CX + sgn * 14, 214, 5.6]]) : null;
    const shape = intersect(union(shoe, ankle), intersect(below(sp.top), above(Y.ground + 1.6)));
    const id = S.part(shape, { ...CLOTH, relief: 3.4, thr: [0.84, 0.5, 0.3] });
    // Semelle
    S.material(intersect(inflate(shape, 0.2), below(Y.ground + 1.6 - sp.sole)), sp.soleMat, { only: [id] });
    S.line(stroke([p(3, Y.ground + 1.6 - sp.sole), p(19, Y.ground + 1.6 - sp.sole)], 0.3), 2, { only: [id] });
    if (face) {
      // Empeigne : laçage, reflet du bout, plateau
      if (sp.laces) for (let y = sp.top + (sp.boot ? 2 : 1.6); y < 220.5; y += 2.2) S.material(stroke([p(8.6, y), p(11.6, y + 0.4)], 0.36), sp.laces === 'light' ? MAT.alt : MAT.sole, { only: [id], t: sp.laces === 'light' ? 5 : 3 });
      if (sp.laces) S.line(stroke([p(10.2, sp.top + 1), p(10.6, 220.6)], 0.4), 2, { only: [id] });
      if (sp.cap) S.line(stroke([p(7, 223.4), p(11.4, 222), p(16.4, 223.6)], 0.36), 3, { only: [id] });
      if (sp.apron) { S.line(stroke([p(6.6, 219.6), p(11, 217.6), p(15.4, 220)], 0.4), 2, { only: [id] }); S.material(stroke([p(9, 219.2), p(12.4, 219.2)], 0.4), MAT.metal, { only: [id], t: 4 }); }
      S.line(stroke([p(9.2, 225.2), p(13.8, 224)], 0.4), 5, { only: [id], mode: 'lighten' });
      if (key === 'baskets') S.line(stroke([p(5, 222.6), p(16.6, 222.6)], 0.32), 3, { only: [id] });
    } else {
      // Contrefort du talon
      S.line(stroke([p(7.2, sp.top + (sp.boot ? 14 : 2.4)), p(9.8, sp.top + (sp.boot ? 15 : 3.4)), p(12.4, sp.top + (sp.boot ? 14 : 2.4))], 0.4), 3, { only: [id] });
      if (sp.boot) S.material(stroke([p(9.8, sp.top + 0.6), p(9.8, sp.top + 4)], 0.5), MAT.sole, { only: [id], t: 3 });
    }
  }
  return { main: S.finish() };
}

// ------------------------------------------------------------------ accessoires
export const ACCESSORIES = ['echarpe', 'ceinture', 'bonnet', 'casquette', 'lunettes', 'montre', 'sac'];

export function accessorySheet(key, view) {
  const S = new Sheet(`${key}-${view}`);
  const face = view === 'face';
  switch (key) {
    case 'echarpe': {
      const wrap = S.part(intersect(subtract(ellipse(CX, 48, 12.6, 7.6), ellipse(CX, 42.6, 7.6, 4.6)), below(40.5)), { ...CLOTH, relief: 3.4 });
      fold(S, [R(-11, 47), R(0, 49.6), R(11, 47)], { only: [wrap] });
      const tail = face
        ? S.part(blob([R(2.4, 50), R(8.4, 50.6), R(9.6, 86), R(3, 86.6)], 3), { ...CLOTH, relief: 3 })
        : S.part(blob([R(-7.6, 50), R(-1.8, 50), R(-2.4, 74), R(-8.4, 74)], 3), { ...CLOTH, relief: 3 });
      const yb = face ? 86 : 74;
      for (let x = face ? 3.6 : -7.4; x <= (face ? 8.6 : -2.6); x += 1.6) S.line(stroke([R(x, yb - 2.4), R(x, yb + 0.4)], 0.3), 3, { only: [tail] });
      break;
    }
    case 'ceinture': {
      const b = S.part(intersect(inflate(torsoShape(), 2.2), band(Y.beltY - 0.4, Y.beltY + 2.8)), { ...CLOTH, relief: 1.4, thr: [0.8, 0.45, 0.25] });
      if (face) S.material(polygon([R(-2, Y.beltY - 0.8), R(2, Y.beltY - 0.8), R(2, Y.beltY + 3.2), R(-2, Y.beltY + 3.2)]), MAT.metal, { only: [b], t: 4 });
      break;
    }
    case 'bonnet': {
      const cap = S.part(intersect(union(ellipse(CX, 22, 12.8, 10.6), ellipse(CX, 15.4, 9.6, 5)), above(face ? 23.6 : 28)), { ...CLOTH, relief: 3.4 });
      const rim = S.part(intersect(ellipse(CX, 24, 13.2, 11), band(face ? 18.6 : 22, face ? 23.8 : 28.4)), { ...CLOTH, relief: 1.6, edge: 'dark' });
      ribs(S, rim, CX - 14, CX + 14, face ? 19.2 : 22.6, face ? 23.4 : 28);
      void cap;
      break;
    }
    case 'casquette': {
      S.part(intersect(ellipse(CX, 22.4, 12.4, 10.4), above(face ? 20.6 : 26)), { ...CLOTH, relief: 3.4 });
      if (face) S.part(intersect(ellipse(CX, 20.2, 14.2, 3.4), below(19.6)), { ...CLOTH, relief: 1.4, edge: 'outline' });
      else S.material(stroke([R(-3, 25.4), R(3, 25.4)], 0.5), MAT.alt, { t: 4 });
      break;
    }
    case 'lunettes': {
      if (!face) return null;
      for (const sgn of [-1, 1]) {
        const lens = S.part(ellipse(CX + sgn * 5, Y.eyeY - 0.2, 3.4, 2.3), { ...CLOTH, relief: 1.2, edge: 'outline' });
        S.tone(ellipse(CX + sgn * 5 - 1, Y.eyeY - 1, 1, 0.6), 5, { only: [lens], mode: 'set' });
      }
      S.part(stroke([R(-1.6, Y.eyeY - 1.2), R(1.6, Y.eyeY - 1.2)], 0.45), { ...CLOTH, flat: true, edge: 'none' });
      break;
    }
    case 'montre': {
      const [dx, y] = [-32.6, 120.6];
      const strap = S.part(intersect(inflate(armShape(-1), 0.7), band(y - 1.4, y + 1.6)), { ...CLOTH, relief: 1, edge: 'outline' });
      if (face) S.material(circle(CX + dx + 0.5, y + 0.3, 1.5), MAT.metal, { only: [strap], t: 4 });
      break;
    }
    case 'sac': {
      const side = face ? 1 : -1;
      const x0 = CX + side * 34, y0 = 112;
      S.part(stroke([[CX - side * 12, 53], [CX - side * 2, 72], [x0 - side * 2, y0]], 0.7), { ...CLOTH, relief: 0.6, edge: 'none', flat: true });
      const bag = S.part(blob([[x0 - 7, y0], [x0 + 7, y0], [x0 + 8.4, y0 + 15], [x0 - 8.4, y0 + 15]], 3), { ...CLOTH, relief: 3 });
      S.line(stroke([[x0 - 7, y0 + 4.4], [x0 + 7, y0 + 4.4]], 0.4), 2, { only: [bag] });
      break;
    }
    default:
      return null;
  }
  return { main: S.finish() };
}

export { band };

/** Capuche seule, vue de dos (posée par-dessus une veste portée sur un sweat à capuche). */
export function hoodSheet(coupe = 'Droite') {
  const S = new Sheet(`capuche-${coupe}`);
  hoodBack(S, EASE[coupe]);
  return { main: S.finish() };
}
