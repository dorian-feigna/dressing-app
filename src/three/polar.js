// Sections polaires du corps déformé : le « moule » des vêtements.
//
// Le corps est découpé en tranches horizontales (pas de 0,8 % de la hauteur) : intersection exacte du plan
// avec les triangles du maillage. Pour chaque direction (BINS secteurs angulaires autour du centre de la
// tranche), on retient la distance maximale : c'est le contour extérieur réel du corps, poitrine, fessiers,
// mollets compris.
// Un vêtement = ces sections + une aisance (geometry dans molded.js).
//
// Repère : angle θ = atan2(z − cz, x − cx) ; devant = +π/2 (z > 0), dos = −π/2.

import * as THREE from 'three';
import { PART } from './bodyPrepare.js';

export const STEP = 0.008;
export const BINS = 48;
const TAU = Math.PI * 2;

/**
 * Pile de sections pour un ensemble de parties : chaque tranche est l'intersection EXACTE du plan
 * horizontal avec les triangles du maillage (indépendante de la densité de sommets).
 * @param centerX  'zero' (buste, centré) ou 'bbox' (membres)
 */
function stack(pos, parts, index, partSet, centerX) {
  // Triangles retenus : au moins 2 sommets sur 3 dans les parties demandées
  const tris = [];
  let yMin = Infinity, yMax = -Infinity;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t], b = index[t + 1], c = index[t + 2];
    if (partSet.has(parts[a]) + partSet.has(parts[b]) + partSet.has(parts[c]) < 2) continue;
    tris.push(a, b, c);
    for (const v of [a, b, c]) { const y = pos[v * 3 + 1]; if (y < yMin) yMin = y; if (y > yMax) yMax = y; }
  }
  if (!tris.length) return null;
  const n = Math.max(2, Math.floor((yMax - yMin) / STEP) + 1);
  const pts = Array.from({ length: n }, () => []);
  const P = (v) => [pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]];
  for (let t = 0; t < tris.length; t += 3) {
    const v = [P(tris[t]), P(tris[t + 1]), P(tris[t + 2])];
    const lo = Math.min(v[0][1], v[1][1], v[2][1]), hi = Math.max(v[0][1], v[1][1], v[2][1]);
    for (let r = Math.max(0, Math.ceil((lo - yMin) / STEP)); r <= Math.min(n - 1, Math.floor((hi - yMin) / STEP)); r++) {
      const y = yMin + r * STEP;
      const cut = [];
      for (let e = 0; e < 3; e++) {
        const p = v[e], q = v[(e + 1) % 3];
        if ((p[1] - y) * (q[1] - y) > 0 || p[1] === q[1]) continue;
        const k = (y - p[1]) / (q[1] - p[1]);
        cut.push([p[0] + (q[0] - p[0]) * k, p[2] + (q[2] - p[2]) * k]);
      }
      if (cut.length < 2) continue;
      // Segment d'intersection échantillonné (remplit les secteurs angulaires)
      for (let s = 0; s <= 3; s++) {
        const u = s / 3;
        pts[r].push(cut[0][0] + (cut[1][0] - cut[0][0]) * u, cut[0][1] + (cut[1][1] - cut[0][1]) * u);
      }
    }
  }
  let rows = pts.map((list, r) => {
    if (!list.length) return null;
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (let i = 0; i < list.length; i += 2) {
      x0 = Math.min(x0, list[i]); x1 = Math.max(x1, list[i]); z0 = Math.min(z0, list[i + 1]); z1 = Math.max(z1, list[i + 1]);
    }
    const row = { y: yMin + r * STEP, cx: centerX === 'zero' ? 0 : (x0 + x1) / 2, cz: (z0 + z1) / 2, r: new Float32Array(BINS) };
    for (let i = 0; i < list.length; i += 2) {
      const dx = list[i] - row.cx, dz = list[i + 1] - row.cz;
      const bin = Math.floor(((Math.atan2(dz, dx) + Math.PI) / TAU) * BINS) % BINS;
      const d = Math.hypot(dx, dz);
      if (d > row.r[bin]) row.r[bin] = d;
    }
    fillGaps(row.r);
    return row;
  });
  // Tranches vides (rares) : copie de la plus proche
  rows = rows.map((row, r) => {
    if (row) return row;
    for (let d = 1; d < n; d++) {
      const near = rows[r - d] || rows[r + d];
      if (near) return { ...near, y: yMin + r * STEP, r: near.r.slice() };
    }
    return null;
  });
  // Lissage vertical léger (bruit d'échantillonnage) sans jamais rentrer dans le corps
  const out = rows.map((row, k) => {
    if (k === 0 || k === rows.length - 1) return row;
    const r = new Float32Array(BINS);
    for (let j = 0; j < BINS; j++) r[j] = Math.max(row.r[j] * 0.985, (rows[k - 1].r[j] + 2 * row.r[j] + rows[k + 1].r[j]) / 4);
    const cz = (rows[k - 1].cz + 2 * row.cz + rows[k + 1].cz) / 4;
    const cx = (rows[k - 1].cx + 2 * row.cx + rows[k + 1].cx) / 4;
    // recentrage : rayons recalculés approximativement inchangés (décalage de centre < 1 mm)
    return { ...row, cx, cz, r };
  });
  return { yMin, yMax: yMin + (n - 1) * STEP, rows: out };
}

/** Secteurs vides (peu de sommets) : interpolation circulaire entre voisins renseignés. */
function fillGaps(r) {
  const known = [];
  for (let j = 0; j < BINS; j++) if (r[j] > 0) known.push(j);
  if (!known.length) { r.fill(0.01); return; }
  for (let j = 0; j < BINS; j++) {
    if (r[j] > 0) continue;
    let a = known[known.length - 1], b = known[0];
    for (const k of known) { if (k < j) a = k; else { b = k; break; } }
    const da = (j - a + BINS) % BINS, db = (b - j + BINS) % BINS;
    r[j] = (r[a] * db + r[b] * da) / Math.max(1, da + db);
  }
}

/**
 * Sections polaires du corps : buste + jambes (« tronc », qui inclut le cou jusqu'au menton), buste seul,
 * tête (« cou » : mâchoire et crâne, pour l'écharpe), chaque jambe, chaque bras.
 */
export function buildPolar(pos, parts, index) {
  const S = (list, c) => stack(pos, parts, index, new Set(list), c);
  return {
    tronc: S([PART.torse, PART.jambeG, PART.jambeD], 'zero'),
    buste: S([PART.torse], 'zero'),
    cou: despike(S([PART.tete], 'zero')),
    jambe: { 1: S([PART.jambeG], 'bbox'), [-1]: S([PART.jambeD], 'bbox') },
    bras: { 1: S([PART.brasG], 'bbox'), [-1]: S([PART.brasD], 'bbox') },
  };
}

/** Cou : écrête les pointes isolées (triangles de transition cou / épaules) à 1,35 × la médiane. */
function despike(st) {
  if (!st) return st;
  for (const row of st.rows) {
    const med = Array.from(row.r).sort((a, b) => a - b)[BINS >> 1];
    for (let j = 0; j < BINS; j++) row.r[j] = Math.min(row.r[j], med * 1.35);
  }
  return st;
}

// ------------------------------------------------------------------ accès
/** Section interpolée à la hauteur y (bornée à la pile). Renvoie une copie modifiable. */
export function sectionAt(st, y) {
  const f = THREE.MathUtils.clamp((y - st.yMin) / STEP, 0, st.rows.length - 1);
  const i = Math.min(st.rows.length - 2, Math.floor(f)), t = f - i;
  const a = st.rows[i], b = st.rows[i + 1];
  const r = new Float32Array(BINS);
  for (let j = 0; j < BINS; j++) r[j] = a.r[j] + (b.r[j] - a.r[j]) * t;
  return { y, cx: a.cx + (b.cx - a.cx) * t, cz: a.cz + (b.cz - a.cz) * t, r };
}

/** Rayon à l'angle θ (interpolation circulaire de Catmull-Rom entre secteurs). */
export function radiusAt(r, theta) {
  const u = (((theta + Math.PI) / TAU) * BINS - 0.5 + BINS) % BINS;
  const i = Math.floor(u), t = u - i;
  const p = (k) => r[(i + k + BINS) % BINS];
  const p0 = p(-1), p1 = p(0), p2 = p(1), p3 = p(2);
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

export const meanRadius = (r) => r.reduce((s, v) => s + v, 0) / r.length;

/** Enveloppe convexe de la section (le tissu fait « pont » au-dessus des creux : entre les seins, le dos…). */
export function convexify(sec) {
  const pts = [];
  for (let j = 0; j < BINS; j++) {
    const a = -Math.PI + ((j + 0.5) / BINS) * TAU;
    pts.push([sec.r[j] * Math.cos(a), sec.r[j] * Math.sin(a)]);
  }
  pts.sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const p of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
  for (let k = pts.length - 1; k >= 0; k--) { const p = pts[k]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  for (let j = 0; j < BINS; j++) {
    const a = -Math.PI + ((j + 0.5) / BINS) * TAU, dx = Math.cos(a), dz = Math.sin(a);
    let best = sec.r[j];
    // Intersection du rayon issu du centre avec chaque arête de l'enveloppe
    for (let k = 0; k < hull.length; k++) {
      const p = hull[k], q = hull[(k + 1) % hull.length];
      const ex = q[0] - p[0], ez = q[1] - p[1];
      const den = dx * ez - dz * ex;
      if (Math.abs(den) < 1e-9) continue;
      const t = (p[0] * ez - p[1] * ex) / den, s = (p[0] * dz - p[1] * dx) / den;
      if (t > 0 && s >= -1e-6 && s <= 1 + 1e-6) best = Math.max(best, t);
    }
    sec.r[j] = best;
  }
  return sec;
}
