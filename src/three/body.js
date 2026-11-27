// Corps homme / femme à l'exécution : chargement du fichier préparé (public/models/*.bin, voir
// bodyPrepare.js et scripts/prepare-bodies.mjs), morphologie, puis mesure du corps déformé pour que les
// vêtements (molded.js) sont moulés exactement sur ce corps.

import * as THREE from 'three';
import { PART, band } from './bodyPrepare.js';
import { decodeBody } from './bodyCodec.js';
import { buildPolar } from './polar.js';

const cache = new Map();

/** Corps préparé d'un sexe ('homme' | 'femme'), mis en cache ; un échec n'est pas mémorisé (réessai possible). */
export function loadBody(sexe, base = import.meta.env.BASE_URL) {
  const url = `${base}models/${sexe}.bin`;
  if (!cache.has(url)) {
    const p = fetch(url)
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); })
      .then(decodeBody);
    p.catch(() => cache.delete(url));
    cache.set(url, p);
  }
  return cache.get(url);
}

// ------------------------------------------------------------------ morphologie
const gauss = (y, c, s) => Math.exp(-(((y - c) / s) ** 2));

/**
 * Applique la morphologie au corps préparé et renvoie { geometry, keys }.
 * morpho : { epaules, tour_taille, hanches } (1 = proportions d'origine du modèle)
 */
export function morphBody(model, morpho) {
  const { parts, legW, armW, L, profil } = model;
  const pos = model.pos.slice();
  const e = (morpho.epaules ?? 1) - 1, w = (morpho.tour_taille ?? 1) - 1, h = (morpho.hanches ?? 1) - 1;
  const n = parts.length;
  const legOffset = 0.06;
  const bins = profil.length;
  const profAt = (y) => profil[Math.min(bins - 1, Math.max(0, Math.floor(y * bins)))];
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    if (parts[i] === PART.tete) continue;
    // Mélange pondéré par les poids de skinning : buste (1 - bras - jambe), bras, jambe
    const aw = armW[i], lw = legW[i], tw = Math.max(0, 1 - aw - lw);
    const side = Math.sign(x) || 1;
    const fT = e * gauss(y, L.shoulder - 0.03, 0.07) + w * gauss(y, L.waist, 0.05) + h * gauss(y, L.hip, 0.06);
    const g = gauss(y, L.crotch - 0.02, 0.09);
    const dxT = x * fT;
    // Hanches plus larges : les jambes s'écartent ; plus étroites : elles s'affinent sans se croiser
    const dxL = (h > 0 ? side * h * legOffset * (0.4 + 0.6 * g) : 0) + x * h * g * 0.5;
    // Le bras suit la surface du corps à sa hauteur : l'écart sous le bras reste constant
    const dxA = side * Math.max(profAt(y) * fT, Math.abs(dxL) * g * (h > 0 ? 1 : 0));
    pos[i * 3] = x + tw * dxT + aw * dxA + lw * dxL;
    pos[i * 3 + 2] *= 1 + tw * fT * 0.6 + lw * h * g * 0.5;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (model.index) geometry.setIndex(new THREE.BufferAttribute(model.index, 1));
  geometry.computeVertexNormals();
  return { geometry, keys: measure(pos, parts, L, model.index) };
}

// ------------------------------------------------------------------ mesures
/**
 * Mesures du corps déformé : repères (L), sections polaires (moule des vêtements, polar.js),
 * pieds (chaussures), tête (bonnet) et cou (écharpe).
 */
function measure(pos, parts, L, index) {
  const foot = (part) => {
    const a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] !== part || pos[i * 3 + 1] > L.ankle) continue;
      for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], pos[i * 3 + k]); b[k] = Math.max(b[k], pos[i * 3 + k]); }
    }
    return { cx: (a[0] + b[0]) / 2, cz: (a[2] + b[2]) / 2, rx: (b[0] - a[0]) / 2, h: b[1], rz: (b[2] - a[2]) / 2 };
  };
  const ha = [Infinity, Infinity, Infinity], hb = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== PART.tete || pos[i * 3 + 1] < L.neck + 0.02) continue;
    for (let k = 0; k < 3; k++) { ha[k] = Math.min(ha[k], pos[i * 3 + k]); hb[k] = Math.max(hb[k], pos[i * 3 + k]); }
  }
  const nb = band(pos, parts, PART.tete, L.neck + 0.01) || { minX: -0.035, maxX: 0.035, minZ: -0.035, maxZ: 0.035 };
  return {
    L,
    polar: buildPolar(pos, parts, index),
    neckR: (nb.maxX - nb.minX) / 2,
    feet: { [-1]: foot(PART.jambeD), [1]: foot(PART.jambeG) },
    head: { cx: 0, cy: (ha[1] + hb[1]) / 2, cz: (ha[2] + hb[2]) / 2, rx: (hb[0] - ha[0]) / 2, ry: (hb[1] - ha[1]) / 2, rz: (hb[2] - ha[2]) / 2 },
  };
}
