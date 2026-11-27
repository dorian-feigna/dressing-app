// Préparation des corps homme / femme à partir des modèles GLB (rig Mixamo, pose en T).
// Exécutée HORS LIGNE par scripts/prepare-bodies.mjs (avant chaque build) : l'application ne télécharge
// ensuite qu'un fichier compact déjà posé et mesuré (public/models/*.bin), sans chargeur GLTF.
//
// Étapes :
//  1. « Cuisson » des sommets du maillage skinné dans sa pose de repos ;
//  2. Segmentation par os dominant (buste, tête, bras G/D, jambes G/D) + poids cumulés bras / jambe ;
//  3. Correction des proportions de l'export (échelle non uniforme de l'armature) ;
//  4. Jambes rapprochées (rotation autour de la hanche, pondérée par les poids de skinning) ;
//  5. Bras le long du corps : angle calculé pour laisser un écart cible entre le bras et le buste / les hanches ;
//  6. Normalisation (pieds à y = 0, hauteur = 1), profil de demi-largeur du corps, repères anatomiques.
//
// Modèles : « Basic Human Male / Female » par DNC44 (Sketchfab), licence CC BY 4.0.

import * as THREE from 'three';

export const PART = { torse: 0, tete: 1, brasG: 2, brasD: 3, jambeG: 4, jambeD: 5 };

/** Réglages de pose (fractions de la hauteur du corps). */
export const POSE = {
  ecartBras: 0.006,     // espace visé entre le bras et le corps (≈ 1 cm pour 1,78 m)
  angleBrasMin: 60,     // ° depuis l'horizontale (pose en T = 0°, bras à la verticale = 90°)
  angleBrasMax: 89,
  aisselle: 0.085,
  rapprochementMax: 0.04, // translation maximale du bras vers le buste      // zone sous l'épaule exclue de la mesure (contact naturel bras / poitrine)
  ecartPieds: 0.06,     // demi-écart entre les centres des pieds
  profilPas: 200,       // résolution du profil de demi-largeur (tranches sur la hauteur)
};

function partOf(name) {
  if (/Head|Neck/.test(name)) return PART.tete;
  if (/Left(UpLeg|Leg|Foot|Toe)/.test(name)) return PART.jambeG;
  if (/Right(UpLeg|Leg|Foot|Toe)/.test(name)) return PART.jambeD;
  if (/Left(Arm|ForeArm|Hand)/.test(name)) return PART.brasG;
  if (/Right(Arm|ForeArm|Hand)/.test(name)) return PART.brasD;
  return PART.torse;
}

const isArm = (p) => p === PART.brasG || p === PART.brasD;
const isForearm = (name) => /(ForeArm|Hand)/.test(name);
const isLeg = (p) => p === PART.jambeG || p === PART.jambeD;

/** Demi-largeur maximale (|x|) du buste et des jambes par tranche de hauteur, entre yMin et yMax. */
function widthProfile(pos, parts, yMin, yMax, bins) {
  const prof = new Float32Array(bins);
  const span = yMax - yMin;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p !== PART.torse && !isLeg(p)) continue;
    const b = Math.min(bins - 1, Math.max(0, Math.floor(((pos[i * 3 + 1] - yMin) / span) * bins)));
    prof[b] = Math.max(prof[b], Math.abs(pos[i * 3]));
  }
  // Lissage léger et comblement des tranches vides
  const out = new Float32Array(bins);
  for (let b = 0; b < bins; b++) out[b] = Math.max(prof[b], prof[b - 1] || 0, prof[b + 1] || 0);
  return out;
}

/**
 * @param scene  scène GLTF chargée (GLTFLoader.parse)
 * @returns { pos, parts, armW, legW, index, L, profil, anglesBras }  (positions normalisées, hauteur 1)
 */
export function prepareBody(scene) {
  scene.updateMatrixWorld(true);
  let sk = null;
  scene.traverse((o) => { if (o.isSkinnedMesh && !sk) sk = o; });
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

  // 2. Segmentation
  const J = geo.attributes.skinIndex, W = geo.attributes.skinWeight;
  const bonePart = sk.skeleton.bones.map((b) => partOf(b.name));
  const parts = new Uint8Array(n), armW = new Float32Array(n), legW = new Float32Array(n), foreW = new Float32Array(n);
  const boneFore = sk.skeleton.bones.map((b) => isForearm(b.name));
  const sideW = { [PART.jambeG]: new Float32Array(n), [PART.jambeD]: new Float32Array(n), [PART.brasG]: new Float32Array(n), [PART.brasD]: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    let best = 0, bw = -1;
    for (let k = 0; k < 4; k++) {
      const w = W.getComponent(i, k), p = bonePart[J.getComponent(i, k)];
      if (w > bw) { bw = w; best = p; }
      if (isArm(p)) { armW[i] += w; sideW[p][i] += w; if (boneFore[J.getComponent(i, k)]) foreW[i] += w; }
      if (isLeg(p)) { legW[i] += w; sideW[p][i] += w; }
    }
    parts[i] = best;
  }

  const bounds = () => {
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < n; i++) { minY = Math.min(minY, pos[i * 3 + 1]); maxY = Math.max(maxY, pos[i * 3 + 1]); }
    return { minY, maxY, H: maxY - minY };
  };

  // 3. Proportions : tête recalée sur largeur ≈ 8,7 % et profondeur ≈ 11,5 % de la hauteur (y = référence)
  {
    const { H } = bounds();
    const hb = new THREE.Box3();
    for (let i = 0; i < n; i++) if (parts[i] === PART.tete) hb.expandByPoint(v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]));
    const fx = (0.087 * H) / (hb.max.x - hb.min.x), fz = (0.115 * H) / (hb.max.z - hb.min.z);
    const cx = (hb.max.x + hb.min.x) / 2, cz = (hb.max.z + hb.min.z) / 2;
    for (let i = 0; i < n; i++) { pos[i * 3] = (pos[i * 3] - cx) * fx; pos[i * 3 + 2] = (pos[i * 3 + 2] - cz) * fz; }
  }

  // Rotation pondérée (plan frontal) des sommets d'un membre autour d'un pivot
  const rotate = (src, dst, w, px, py, th) => {
    const c = Math.cos(th), s = Math.sin(th);
    for (let i = 0; i < n; i++) {
      const k = w[i];
      if (k <= 0) continue;
      const x = src[i * 3] - px, y = src[i * 3 + 1] - py;
      dst[i * 3] = src[i * 3] * (1 - k) + (x * c - y * s + px) * k;
      dst[i * 3 + 1] = src[i * 3 + 1] * (1 - k) + (x * s + y * c + py) * k;
    }
  };

  // 4. Jambes rapprochées : centre du pied à POSE.ecartPieds de l'axe
  {
    const { minY, H } = bounds();
    let cx = 0, cc = 0;
    for (let i = 0; i < n; i++) if (parts[i] === PART.torse) { cx += pos[i * 3]; cc++; }
    cx /= cc;
    for (const part of [PART.jambeG, PART.jambeD]) {
      const lw = sideW[part];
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
      const a0 = Math.atan2(fx - px, py - fy), a1 = Math.atan2(cx + side * POSE.ecartPieds * H - px, py - fy);
      rotate(pos, pos, lw, px, py, a1 - a0);
    }
  }

  // 5. Bras le long du corps, en deux temps (dichotomies) :
  //    a) bras entier autour de l'épaule : le BRAS (biceps) s'approche à POSE.ecartBras du buste ;
  //    b) si l'écart reste supérieur (épaules larges du modèle), le bras est rapproché du buste par
  //       translation pondérée (l'épaule se resserre en douceur), dans la limite de POSE.rapprochementMax ;
  //    c) avant-bras autour du coude, vers l'extérieur seulement si la main toucherait les hanches.
  //    L'écart est mesuré face au profil de demi-largeur du corps (buste + jambes) à la même hauteur.
  const angles = {};
  {
    const { minY, maxY, H } = bounds();
    const bins = 400;
    const prof = widthProfile(pos, parts, minY, maxY, bins);
    const profAt = (y) => prof[Math.min(bins - 1, Math.max(0, Math.floor(((y - minY) / H) * bins)))];
    const search = (gapAt, lo, hi) => {
      // plus grand angle dont l'écart reste ≥ cible (l'écart diminue quand l'angle augmente)
      if (gapAt(hi) >= POSE.ecartBras) return hi;
      if (gapAt(lo) < POSE.ecartBras) return lo;
      for (let it = 0; it < 30 && hi - lo > 0.05; it++) {
        const mid = (lo + hi) / 2;
        if (gapAt(mid) >= POSE.ecartBras) lo = mid; else hi = mid;
      }
      return lo;
    };
    const gapOf = (ids, px, py, th, yMax) => {
      const c = Math.cos(th), s = Math.sin(th);
      let gap = Infinity;
      for (const i of ids) {
        const x = pos[i * 3] - px, y = pos[i * 3 + 1] - py;
        const rx = x * c - y * s + px, ry = x * s + y * c + py;
        if (ry > yMax) continue;
        gap = Math.min(gap, Math.abs(rx) - profAt(ry));
      }
      return gap / H;
    };
    const res = {};
    for (const [part, side] of [[PART.brasG, 1], [PART.brasD, -1]]) {
      const aw = sideW[part];
      // Pivot de l'épaule : racine du bras (sommets du bras les plus proches de l'axe)
      let px = side > 0 ? Infinity : -Infinity;
      for (let i = 0; i < n; i++) if (parts[i] === part && aw[i] > 0.9 && (side > 0 ? pos[i * 3] < px : pos[i * 3] > px)) px = pos[i * 3];
      let sumY = 0, cnt = 0;
      for (let i = 0; i < n; i++) if (parts[i] === part && aw[i] > 0.9 && Math.abs(pos[i * 3] - px) < Math.abs(px) * 0.08) { sumY += pos[i * 3 + 1]; cnt++; }
      const py = sumY / Math.max(1, cnt);
      const upper = [];
      for (let i = 0; i < n; i++) if (parts[i] === part && aw[i] > 0.95 && foreW[i] < 0.05) upper.push(i);
      const deg = search((d) => gapOf(upper, px, py, (-side * d * Math.PI) / 180, py - POSE.aisselle * H), POSE.angleBrasMin, POSE.angleBrasMax);
      res[side] = { part, aw, px, py, deg };
    }
    // Même angle pour les deux bras (symétrie) : le plus prudent des deux
    const deg = Math.min(res[1].deg, res[-1].deg);
    for (const side of [1, -1]) {
      const { part, aw, px, py } = res[side];
      rotate(pos, pos, aw, px, py, (-side * deg * Math.PI) / 180);
      // b) rapprochement : écart restant mesuré sur le bras déjà tourné (angle nul)
      const upper = [];
      for (let i = 0; i < n; i++) if (parts[i] === part && aw[i] > 0.95 && foreW[i] < 0.05) upper.push(i);
      const reste = gapOf(upper, px, py, 0, py - POSE.aisselle * H) - POSE.ecartBras;
      const shift = Math.min(POSE.rapprochementMax, Math.max(0, reste)) * H;
      for (let i = 0; i < n; i++) if (aw[i] > 0 && (parts[i] === part || Math.sign(pos[i * 3]) === side)) pos[i * 3] -= side * shift * aw[i];
      res[side].shift = shift / H;
      // Coude : sommets à mi-poids entre bras et avant-bras
      let ex = 0, ey = 0, ec = 0;
      for (let i = 0; i < n; i++) if (parts[i] === part && foreW[i] > 0.35 && foreW[i] < 0.65) { ex += pos[i * 3]; ey += pos[i * 3 + 1]; ec++; }
      const fore = [];
      for (let i = 0; i < n; i++) if (parts[i] === part && foreW[i] > 0.95) fore.push(i);
      res[side].elbow = ec ? { ex: ex / ec, ey: ey / ec, fore } : null;
    }
    let outDeg = 0;
    for (const side of [1, -1]) {
      const el = res[side].elbow;
      if (!el) continue;
      // angle d'ouverture de l'avant-bras (vers l'extérieur) nécessaire pour dégager les hanches
      const need = 30 - search((d) => gapOf(el.fore, el.ex, el.ey, (side * (30 - d) * Math.PI) / 180, Infinity), 0, 30);
      outDeg = Math.max(outDeg, need);
    }
    for (const side of [1, -1]) {
      const el = res[side].elbow;
      if (el && outDeg > 0) rotate(pos, pos, foreW.map((w, i) => (parts[i] === res[side].part ? w : 0)), el.ex, el.ey, (side * outDeg * Math.PI) / 180);
    }
    angles.bras = Math.round(deg * 10) / 10;
    angles.avantBras = Math.round(outDeg * 10) / 10;
    angles.rapprochement = Math.round(((res[1].shift + res[-1].shift) / 2) * 1000) / 10;
  }

  // 6. Normalisation : pieds à 0, hauteur 1, centré sur le buste
  const { minY, H } = bounds();
  let tx = 0, tz = 0, tc = 0;
  for (let i = 0; i < n; i++) if (parts[i] === PART.torse) { tx += pos[i * 3]; tz += pos[i * 3 + 2]; tc++; }
  tx /= tc; tz /= tc;
  for (let i = 0; i < n; i++) {
    pos[i * 3] = (pos[i * 3] - tx) / H;
    pos[i * 3 + 1] = (pos[i * 3 + 1] - minY) / H;
    pos[i * 3 + 2] = (pos[i * 3 + 2] - tz) / H;
  }
  const index = geo.index ? Uint32Array.from(geo.index.array) : null;
  return {
    pos, parts, armW, legW, index,
    L: landmarks(pos, parts),
    profil: widthProfile(pos, parts, 0, 1, POSE.profilPas),
    anglesBras: angles,
  };
}

// ------------------------------------------------------------------ repères
export function band(pos, parts, part, y, h = 0.012) {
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

/** Repères anatomiques (fractions de la hauteur) mesurés sur le corps posé. */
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
  const r = (x) => Math.round(x * 10000) / 10000;
  return {
    neck: r(neck), shoulder: r(neck - 0.043), waist: r(waist), hip: r(hip), crotch: r(crotch), knee: r(knee),
    ankle: r(ankle), wrist: r(armMin + 0.095), armTop: r(armMax),
  };
}
