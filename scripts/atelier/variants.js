// Atelier — déclinaisons de coupe d'un patron décalqué (sans redessiner les pixels de la référence).
//
// Le décalque de la référence existe dans UNE coupe (veste ample, pantalon large). Les autres coupes sont
// obtenues en ajoutant (k > 0) ou en retirant (k < 0) k colonnes de chaque côté, à ±pivot px de l'axe :
// le tissu s'élargit ou se resserre au milieu de chaque panneau, les contours, plis et ombres restent intacts.

import { CX } from '../../src/engine/landmarks.js';
import { decodeSprite, encodeRLE } from '../../src/engine/pixelArtEngine.js';

/**
 * @param sprite patron compressé { x, y, w, h, idx, mat }
 * @param k      colonnes ajoutées (> 0) ou retirées (< 0) de chaque côté
 * @param pivot  distance à l'axe où les colonnes sont dupliquées / retirées (px)
 * @param rows   [y0, y1] lignes concernées (coordonnées de la grille), toutes par défaut
 */
export function widen(sprite, k, pivot = 12, rows = [0, 240]) {
  if (!k) return sprite;
  const sp = decodeSprite(sprite);
  const x0 = sp.x - Math.max(0, k), w = sp.w + 2 * Math.max(0, k);
  const idx = new Uint8Array(w * sp.h), mat = new Uint8Array(w * sp.h);
  for (let r = 0; r < sp.h; r++) {
    const y = sp.y + r;
    const active = y >= rows[0] && y < rows[1];
    for (let c = 0; c < w; c++) {
      const x = x0 + c;
      const dx = x - CX + 0.5, ax = Math.abs(dx), sgn = dx < 0 ? -1 : 1;
      let sx = x;
      if (active && ax > pivot) {
        if (k > 0) sx = ax - pivot <= k ? CX + Math.floor(sgn * pivot - (sgn < 0 ? 1 : 0)) : x - sgn * k;
        else sx = x - sgn * k;
      }
      const sc = sx - sp.x;
      if (sc < 0 || sc >= sp.w) continue;
      idx[r * w + c] = sp.idx[r * sp.w + sc];
      mat[r * w + c] = sp.mat[r * sp.w + sc];
    }
  }
  return { x: x0, y: sp.y, w, h: sp.h, idx: encodeRLE(idx), mat: mat.some(Boolean) ? encodeRLE(mat) : '' };
}

/**
 * Raccord vêtement / corps : quelques pixels du bord du corps peuvent dépasser d'un vêtement (épaule sous un col,
 * talon derrière une chaussure). Tout pixel du BORD de la silhouette du corps, voisin du vêtement et non couvert,
 * devient un pixel de contour du vêtement (1 passage = 1 px). Le cœur des mains, du cou et du visage n'est
 * jamais touché : seuls les pixels de bord (adjacents au fond) sont concernés.
 * @param sprite patron du vêtement · body patron du corps (même vue) · rows [y0, y1] lignes concernées
 */
export function cover(sprite, body, rows = [0, 240], passes = 1) {
  const g = decodeSprite(sprite), b = decodeSprite(body);
  const W = 160, H = 240;
  const gi = new Uint8Array(W * H), gm = new Uint8Array(W * H), bi = new Uint8Array(W * H);
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { gi[(g.y + y) * W + g.x + x] = g.idx[y * g.w + x]; gm[(g.y + y) * W + g.x + x] = g.mat[y * g.w + x]; }
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) bi[(b.y + y) * W + b.x + x] = b.idx[y * b.w + x];
  const edge = (i) => { const x = i % W, y = (i / W) | 0; return [[-1, 0], [1, 0], [0, -1], [0, 1]].some(([dx, dy]) => { const xx = x + dx, yy = y + dy; return xx < 0 || yy < 0 || xx >= W || yy >= H || !bi[yy * W + xx]; }); };
  for (let p = 0; p < passes; p++) {
    const add = [];
    for (let y = Math.max(1, rows[0]); y < Math.min(H - 1, rows[1]); y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (gi[i] || !bi[i] || !edge(i)) continue;
        if (gi[i - 1] || gi[i + 1] || gi[i - W] || gi[i + W]) add.push(i);
      }
    }
    for (const i of add) gi[i] = 1;
  }
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0; i < W * H; i++) if (gi[i]) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, ci = new Uint8Array(w * h), cm = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { ci[y * w + x] = gi[(y + y0) * W + x + x0]; cm[y * w + x] = gm[(y + y0) * W + x + x0]; }
  return { x: x0, y: y0, w, h, idx: encodeRLE(ci), mat: cm.some(Boolean) ? encodeRLE(cm) : '' };
}

/**
 * Prolonge un décalque vers le haut jusqu'à toY en répétant sa première ligne (ceinture du pantalon de la
 * référence, cachée par la veste sur l'image) ; la nouvelle ligne du haut devient un contour.
 */
export function extendTop(sprite, toY) {
  const sp = decodeSprite(sprite);
  const n = sp.y - toY;
  if (n <= 0) return sprite;
  const h = sp.h + n, idx = new Uint8Array(sp.w * h), mat = new Uint8Array(sp.w * h);
  for (let r = 0; r < n; r++) {
    idx.set(sp.idx.subarray(0, sp.w), r * sp.w);
    mat.set(sp.mat.subarray(0, sp.w), r * sp.w);
  }
  idx.set(sp.idx, n * sp.w);
  mat.set(sp.mat, n * sp.w);
  for (let x = 0; x < sp.w; x++) if (idx[x]) idx[x] = 1;
  return { x: sp.x, y: toY, w: sp.w, h, idx: encodeRLE(idx), mat: mat.some(Boolean) ? encodeRLE(mat) : '' };
}

/**
 * Superpose deux patrons : `top` (prioritaire) par-dessus `base`. Sert à poser le décalque du corps sur le crâne
 * redessiné par l'atelier (là où les cheveux de la référence ont été retirés).
 */
export function overlay(base, top) {
  const a = decodeSprite(base), b = decodeSprite(top);
  const W = 160, H = 240;
  const gi = new Uint8Array(W * H), gm = new Uint8Array(W * H);
  for (const s of [a, b]) {
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const v = s.idx[y * s.w + x];
      if (!v) continue;
      gi[(s.y + y) * W + s.x + x] = v;
      gm[(s.y + y) * W + s.x + x] = s.mat[y * s.w + x];
    }
  }
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let i = 0; i < W * H; i++) if (gi[i]) { const x = i % W, y = (i / W) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, ci = new Uint8Array(w * h), cm = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { ci[y * w + x] = gi[(y + y0) * W + x + x0]; cm[y * w + x] = gm[(y + y0) * W + x + x0]; }
  return { x: x0, y: y0, w, h, idx: encodeRLE(ci), mat: cm.some(Boolean) ? encodeRLE(cm) : '' };
}

/**
 * Garde les pixels d'un patron qui vérifient pred(x, y) (coordonnées de la grille). Sert à extraire la tête du
 * corps (calque reposé devant les cols : la mâchoire et la nuque passent devant l'arrière d'un col).
 */
export function keep(sprite, pred) {
  const s = decodeSprite(sprite);
  const idx = new Uint8Array(s.idx), mat = new Uint8Array(s.mat);
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (!pred(s.x + x, s.y + y)) { idx[y * s.w + x] = 0; mat[y * s.w + x] = 0; }
  return overlay({ x: s.x, y: s.y, w: s.w, h: s.h, idx, mat }, { x: 0, y: 0, w: 1, h: 1, idx: new Uint8Array(1), mat: new Uint8Array(1) });
}
