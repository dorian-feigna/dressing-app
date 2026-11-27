// Corps réalistes homme / femme à partir des modèles GLB (rig Mixamo, pose en T).
//
// Pipeline (calculé une fois par modèle, puis à chaque changement de morphologie) :
//  1. « Cuisson » des sommets du maillage skinné dans sa pose de repos ;
//  2. Segmentation des sommets par os dominant (poids de skinning) : buste, tête, bras G/D, jambes G/D ;
//  3. Pose naturelle : rotation des bras autour de l'épaule (pondérée par les poids du bras, donc
//     l'aisselle se déforme en douceur) pour passer de la pose en T aux bras le long du corps ;
//  4. Normalisation : pieds à y = 0, hauteur = 1 (même repère que le mannequin procédural) ;
//  5. Morphologie : déformation radiale du buste par bandes (carrure, tour de taille, hanches),
//     écartement des bras et des jambes en conséquence ;
//  6. Mesure du corps déformé : sections du buste, des jambes et des bras, repères (cou, épaules, taille,
//     hanches, entrejambe, genou, cheville, poignet), pieds et tête → les patrons de vêtements
//     (garments3d.js) s'ajustent exactement à ce corps.
//
// Modèles : « Basic Human Male / Female » par DNC44 (Sketchfab), licence CC-BY-4.0 — crédit affiché dans l'app.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const PART = { torse: 0, tete: 1, brasG: 2, brasD: 3, jambeG: 4, jambeD: 5 };
const ARM_ANGLE = (76 * Math.PI) / 180; // bras abaissés : ~14° d'écart avec le corps

function partOf(name) {
  if (/Head|Neck/.test(name)) return PART.tete;
  if (/Left(UpLeg|Leg|Foot|Toe)/.test(name)) return PART.jambeG;
  if (/Right(UpLeg|Leg|Foot|Toe)/.test(name)) return PART.jambeD;
  if (/Left(Arm|ForeArm|Hand)/.test(name)) return PART.brasG;
  if (/Right(Arm|ForeArm|Hand)/.test(name)) return PART.brasD;
  return PART.torse;
}

const cache = new Map();

/** Charge, cuit, segmente, pose et normalise un modèle (résultat mis en cache par URL). */
export function loadBodyModel(url) {
  if (!cache.has(url)) cache.set(url, prepare(url));
  return cache.get(url);
}

async function prepare(url) {
  const gltf = await new GLTFLoader().loadAsync(url);
  gltf.scene.updateMatrixWorld(true);
  let sk = null;
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh && !sk) sk = o; });
  if (!sk) throw new Error('Modèle 3D sans maillage articulé.');

  const geo = sk.geometry;
  const n = geo.attributes.position.count;
  const pos = new Float32Array(n * 3);
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    sk.getVertexPosition(i, v);
    v.applyMatrix4(sk.matrixWorld);
    pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
  }

  // Segmentation par os dominant + poids cumulés des chaînes bras / jambe (transitions douces)
  const J = geo.attributes.skinIndex, W = geo.attributes.skinWeight;
  const bonePart = sk.skeleton.bones.map((b) => partOf(b.name));
  const parts = new Uint8Array(n), armW = new Float32Array(n), legW = new Float32Array(n);
  const legSide = { [PART.jambeG]: new Float32Array(n), [PART.jambeD]: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    let best = 0, bw = -1, arm = 0, leg = 0;
    for (let k = 0; k < 4; k++) {
      const w = W.getComponent(i, k), p = bonePart[J.getComponent(i, k)];
      if (w > bw) { bw = w; best = p; }
      if (p === PART.brasG || p === PART.brasD) arm += w;
      if (p === PART.jambeG || p === PART.jambeD) { leg += w; legSide[p][i] += w; }
    }
    parts[i] = best; armW[i] = arm; legW[i] = leg;
  }

  // Correction des proportions : l'export du modèle applique une échelle non uniforme (x, y, z) à
  // l'armature. On la neutralise en recalant la tête sur des proportions humaines moyennes :
  // largeur ≈ 8,7 % et profondeur ≈ 11,5 % de la hauteur totale (y sert de référence).
  {
    let minY = Infinity, maxY = -Infinity;
    const hb = new THREE.Box3();
    for (let i = 0; i < n; i++) {
      minY = Math.min(minY, pos[i * 3 + 1]); maxY = Math.max(maxY, pos[i * 3 + 1]);
      if (parts[i] === PART.tete) hb.expandByPoint(v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    }
    const H = maxY - minY;
    const fx = (0.087 * H) / (hb.max.x - hb.min.x), fz = (0.115 * H) / (hb.max.z - hb.min.z);
    const cx = (hb.max.x + hb.min.x) / 2, cz = (hb.max.z + hb.min.z) / 2;
    for (let i = 0; i < n; i++) { pos[i * 3] = (pos[i * 3] - cx) * fx; pos[i * 3 + 2] = (pos[i * 3 + 2] - cz) * fz; }
  }

  // Pose : rotation des bras autour d'un pivot placé à la racine du bras (sommets « bras » les plus internes)
  for (const [part, side] of [[PART.brasG, 1], [PART.brasD, -1]]) {
    let px = side > 0 ? Infinity : -Infinity, sumY = 0, cnt = 0;
    for (let i = 0; i < n; i++) if (parts[i] === part && armW[i] > 0.9 && (side > 0 ? pos[i * 3] < px : pos[i * 3] > px)) px = pos[i * 3];
    for (let i = 0; i < n; i++) {
      if (parts[i] === part && armW[i] > 0.9 && Math.abs(pos[i * 3] - px) < Math.abs(px) * 0.08) { sumY += pos[i * 3 + 1]; cnt++; }
    }
    const py = sumY / Math.max(1, cnt);
    const a = -side * ARM_ANGLE, c = Math.cos(a), s = Math.sin(a);
    for (let i = 0; i < n; i++) {
      const w = armW[i];
      // Seuls les sommets du bras concerné (ou de son côté) suivent la rotation, au prorata de leur poids
      if (w <= 0 || (Math.sign(pos[i * 3]) !== side && parts[i] !== part)) continue;
      const x = pos[i * 3] - px, y = pos[i * 3 + 1] - py;
      const rx = x * c - y * s + px, ry = x * s + y * c + py;
      pos[i * 3] = pos[i * 3] * (1 - w) + rx * w;
      pos[i * 3 + 1] = pos[i * 3 + 1] * (1 - w) + ry * w;
    }
  }

  // Pose des jambes : le modèle est en appui écarté ; rotation de chaque jambe autour de la hanche
  // (pondérée par ses poids de skinning) pour ramener le centre du pied à ~6 % de la hauteur de l'axe.
  {
    let minY = Infinity, maxY = -Infinity, cx = 0, cc = 0;
    for (let i = 0; i < n; i++) {
      minY = Math.min(minY, pos[i * 3 + 1]); maxY = Math.max(maxY, pos[i * 3 + 1]);
      if (parts[i] === PART.torse) { cx += pos[i * 3]; cc++; }
    }
    const H = maxY - minY; cx /= cc;
    for (const part of [PART.jambeG, PART.jambeD]) {
      const lw = legSide[part];
      let top = -Infinity;
      for (let i = 0; i < n; i++) if (parts[i] === part && lw[i] > 0.9) top = Math.max(top, pos[i * 3 + 1]);
      let px = 0, pc = 0, fx = 0, fy = 0, fc = 0;
      for (let i = 0; i < n; i++) {
        if (parts[i] !== part) continue;
        const y = pos[i * 3 + 1];
        if (y > top - 0.03 * H) { px += pos[i * 3]; pc++; }
        if (y < minY + 0.03 * H) { fx += pos[i * 3]; fy += y; fc++; }
      }
      if (!pc || !fc) continue;
      px /= pc; fx /= fc; fy /= fc;
      const py = top - 0.02 * H;
      const side = Math.sign(fx - cx) || 1;
      const target = cx + side * 0.06 * H;
      const a0 = Math.atan2(fx - px, py - fy), a1 = Math.atan2(target - px, py - fy);
      // Rotation (plan frontal) qui fait passer le pied de l'angle a0 à a1 autour de la hanche
      const th = a1 - a0, c = Math.cos(th), sn = Math.sin(th);
      for (let i = 0; i < n; i++) {
        const w = lw[i];
        if (w <= 0) continue;
        const x = pos[i * 3] - px, y = pos[i * 3 + 1] - py;
        pos[i * 3] = pos[i * 3] * (1 - w) + (x * c - y * sn + px) * w;
        pos[i * 3 + 1] = pos[i * 3 + 1] * (1 - w) + (x * sn + y * c + py) * w;
      }
    }
  }

  // Normalisation : pieds à 0, hauteur 1, centré sur le buste
  let minY = Infinity, maxY = -Infinity, tx = 0, tz = 0, tc = 0;
  for (let i = 0; i < n; i++) {
    minY = Math.min(minY, pos[i * 3 + 1]); maxY = Math.max(maxY, pos[i * 3 + 1]);
    if (parts[i] === PART.torse) { tx += pos[i * 3]; tz += pos[i * 3 + 2]; tc++; }
  }
  const H = maxY - minY; tx /= tc; tz /= tc;
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (pos[i * 3] - tx) / H;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - minY) / H;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - tz) / H;
  }
  const index = geo.index ? geo.index.array.slice() : null;
  const L = landmarks(pos, parts);
  return { pos, parts, legW, armW, index, L };
}

// ------------------------------------------------------------------ mesures
function band(pos, parts, part, y, h = 0.012) {
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, c = 0;
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== part) continue;
    const vy = pos[i * 3 + 1];
    if (vy < y - h || vy > y + h) continue;
    const x = pos[i * 3], z = pos[i * 3 + 2];
    if (x < minX) minX = x; if (x > maxX) maxX = x; if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    c++;
  }
  return c >= 6 ? { minX, maxX, minZ, maxZ } : null;
}

function rangeY(pos, parts, part) {
  let a = Infinity, b = -Infinity;
  for (let i = 0; i < parts.length; i++) if (parts[i] === part) { a = Math.min(a, pos[i * 3 + 1]); b = Math.max(b, pos[i * 3 + 1]); }
  return [a, b];
}

/** Repères anatomiques (fractions de la hauteur) mesurés sur le corps. */
function landmarks(pos, parts) {
  const [headMin] = rangeY(pos, parts, PART.tete);
  const [torsoMin] = rangeY(pos, parts, PART.torse);
  const [legMin] = rangeY(pos, parts, PART.jambeG);
  const [armMin, armMax] = rangeY(pos, parts, PART.brasG);
  const neck = headMin + 0.012;
  const crotch = torsoMin + 0.015;
  const width = (y) => { const b = band(pos, parts, PART.torse, y); return b ? b.maxX - b.minX : 0; };
  let waist = crotch + 0.15, wMin = Infinity;
  for (let y = crotch + 0.08; y < neck - 0.15; y += 0.005) { const w = width(y); if (w && w < wMin) { wMin = w; waist = y; } }
  let hip = crotch + 0.05, hMax = 0;
  for (let y = crotch + 0.01; y < waist; y += 0.005) { const w = width(y); if (w > hMax) { hMax = w; hip = y; } }
  const ankle = legMin + 0.05;
  // Genou : proportion anatomique moyenne de la jambe (cheville → entrejambe)
  const knee = ankle + (crotch - ankle) * 0.47;
  return {
    neck, shoulder: neck - 0.043, waist, hip, crotch, knee,
    ankle, wrist: armMin + 0.095, armTop: armMax,
  };
}

function smooth(keys, fields = ['rx', 'zf', 'zb']) {
  return keys.map((k, i) => {
    if (i === 0 || i === keys.length - 1) return k;
    const o = { ...k };
    for (const f of fields) o[f] = (keys[i - 1][f] + k[f] * 2 + keys[i + 1][f]) / 4;
    return o;
  });
}

/** Sections compatibles avec bodyKeys() (three/body.js) mesurées sur un corps déformé. */
function measure(pos, parts, L) {
  // Buste : centre z commun (tz) pour garder une coque continue
  let tz = 0, tc = 0;
  for (let i = 0; i < parts.length; i++) if (parts[i] === PART.torse) { tz += pos[i * 3 + 2]; tc++; }
  tz /= tc;
  const torso = [];
  for (let y = L.crotch - 0.002; y <= L.neck + 0.004; y += 0.018) {
    const b = band(pos, parts, PART.torse, y);
    if (!b) continue;
    torso.push({ y, rx: Math.max(0.03, (b.maxX - b.minX) / 2), cz: tz, zf: Math.max(0.02, b.maxZ - tz), zb: Math.max(0.02, tz - b.minZ) });
  }
  const limb = (part, yTop, yBot, step = 0.025) => {
    const out = [];
    for (let y = yTop; y >= yBot; y -= step) {
      const b = band(pos, parts, part, y, 0.012);
      if (!b) continue;
      const cz = (b.maxZ + b.minZ) / 2;
      out.push({ y, cx: (b.maxX + b.minX) / 2, cz, rx: Math.max(0.012, (b.maxX - b.minX) / 2), zf: Math.max(0.012, (b.maxZ - b.minZ) / 2), zb: Math.max(0.012, (b.maxZ - b.minZ) / 2) });
    }
    return smooth(out);
  };
  const legs = { [-1]: limb(PART.jambeD, L.crotch + 0.035, L.ankle - 0.01), [1]: limb(PART.jambeG, L.crotch + 0.035, L.ankle - 0.01) };
  const arms = { [-1]: limb(PART.brasD, L.armTop - 0.01, L.wrist - 0.01, 0.02), [1]: limb(PART.brasG, L.armTop - 0.01, L.wrist - 0.01, 0.02) };
  // Pieds : boîte des sommets de jambe sous la cheville ; tête : boîte des sommets de tête
  const foot = (part) => {
    let a = [Infinity, Infinity, Infinity], b = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] !== part || pos[i * 3 + 1] > L.ankle) continue;
      for (let k = 0; k < 3; k++) { a[k] = Math.min(a[k], pos[i * 3 + k]); b[k] = Math.max(b[k], pos[i * 3 + k]); }
    }
    return { cx: (a[0] + b[0]) / 2, cz: (a[2] + b[2]) / 2, rx: (b[0] - a[0]) / 2, h: b[1], rz: (b[2] - a[2]) / 2 };
  };
  let ha = [Infinity, Infinity, Infinity], hb = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < parts.length; i++) {
    if (parts[i] !== PART.tete || pos[i * 3 + 1] < L.neck + 0.02) continue;
    for (let k = 0; k < 3; k++) { ha[k] = Math.min(ha[k], pos[i * 3 + k]); hb[k] = Math.max(hb[k], pos[i * 3 + k]); }
  }
  const nb = band(pos, parts, PART.tete, L.neck + 0.01) || { minX: -0.035, maxX: 0.035, minZ: -0.035, maxZ: 0.035 };
  const shoulderSec = torso.reduce((best, s) => (Math.abs(s.y - L.shoulder) < Math.abs(best.y - L.shoulder) ? s : best), torso[0]);
  return {
    torso: smooth(torso),
    leg: (s) => legs[s],
    arm: (s) => arms[s],
    sx: shoulderSec.rx,
    neckR: (nb.maxX - nb.minX) / 2, neckCz: (nb.maxZ + nb.minZ) / 2,
    feet: { [-1]: foot(PART.jambeD), [1]: foot(PART.jambeG) },
    head: { cx: 0, cy: (ha[1] + hb[1]) / 2, cz: (ha[2] + hb[2]) / 2, rx: (hb[0] - ha[0]) / 2, ry: (hb[1] - ha[1]) / 2, rz: (hb[2] - ha[2]) / 2 },
    L,
  };
}

// ------------------------------------------------------------------ morphologie
const gauss = (y, c, s) => Math.exp(-(((y - c) / s) ** 2));

/**
 * Applique la morphologie au modèle préparé et renvoie { geometry, keys }.
 * morpho : { epaules, tour_taille, hanches } (1 = morphologie d'origine du modèle)
 */
export function morphBody(model, morpho) {
  const { parts, legW, armW, L } = model;
  const pos = model.pos.slice();
  const e = (morpho.epaules ?? 1) - 1, w = (morpho.tour_taille ?? 1) - 1, h = (morpho.hanches ?? 1) - 1;
  const n = parts.length;
  const shoulderHalf = 0.12, legOffset = 0.06;
  for (let i = 0; i < n; i++) {
    const x = pos[i * 3], y = pos[i * 3 + 1];
    const p = parts[i];
    if (p === PART.tete) continue;
    // Mélange pondéré par les poids de skinning : buste (1 - bras - jambe), bras, jambe
    const aw = armW[i], lw = legW[i], tw = Math.max(0, 1 - aw - lw);
    const side = Math.sign(x) || 1;
    const fT = e * gauss(y, L.shoulder - 0.03, 0.07) + w * gauss(y, L.waist, 0.05) + h * gauss(y, L.hip, 0.06);
    const g = gauss(y, L.crotch - 0.02, 0.09);
    const dxT = x * fT;
    const dxA = side * e * shoulderHalf;
    const dxL = side * h * legOffset * (0.4 + 0.6 * g) + x * h * g * 0.5;
    pos[i * 3] = x + tw * dxT + aw * dxA + lw * dxL;
    pos[i * 3 + 2] *= 1 + tw * fT * 0.6 + lw * h * g * 0.5;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (model.index) geometry.setIndex(new THREE.BufferAttribute(model.index, 1));
  geometry.computeVertexNormals();
  return { geometry, keys: measure(pos, parts, L) };
}
