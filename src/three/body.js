// Corps du mannequin : géométrie procédurale partagée par le mannequin et les patrons de vêtements.
// Chaque partie est un « loft » de sections elliptiques horizontales interpolées (Catmull-Rom),
// exprimées en fractions de la hauteur : les vêtements réutilisent ces sections avec une aisance.

import * as THREE from 'three';

export const BASE_H = 1.78; // hauteur de référence (m)

/** Interpolation de Catmull-Rom d'un tableau de valeurs (t ∈ [0, n-1]). */
export function catmull(vals, t) {
  const i = Math.min(vals.length - 2, Math.max(0, Math.floor(t)));
  const u = t - i;
  const p0 = vals[Math.max(0, i - 1)], p1 = vals[i], p2 = vals[i + 1], p3 = vals[Math.min(vals.length - 1, i + 2)];
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
}

/**
 * Surface lissée passant par des sections elliptiques horizontales.
 * keys : [{ y, rx, zf, zb, cx = 0, cz = 0 }] (zf / zb : profondeur avant / arrière, corps asymétrique)
 */
export function loft(keys, { seg = 56, sub = 10, capTop = true, capBottom = true } = {}) {
  // Les sections doivent être dans l'ordre des y croissants (normales tournées vers l'extérieur)
  if (keys.length > 1 && keys[0].y > keys[keys.length - 1].y) {
    keys = keys.slice().reverse();
    [capTop, capBottom] = [capBottom, capTop];
  }
  const fields = ['y', 'rx', 'zf', 'zb', 'cx', 'cz'];
  const cols = Object.fromEntries(fields.map((f) => [f, keys.map((k) => k[f] ?? 0)]));
  const rows = [];
  const n = (keys.length - 1) * sub;
  for (let s = 0; s <= n; s++) {
    const t = s / sub;
    rows.push(Object.fromEntries(fields.map((f) => [f, catmull(cols[f], t)])));
  }
  const pos = [], idx = [];
  for (const r of rows) {
    for (let j = 0; j <= seg; j++) {
      const a = -Math.PI / 2 + (j / seg) * Math.PI * 2; // couture à l'arrière
      const sz = Math.sin(a);
      pos.push(r.cx + r.rx * Math.cos(a), r.y, r.cz + (sz > 0 ? r.zf : r.zb) * sz);
    }
  }
  const W = seg + 1;
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (rowI, up) => {
    const r = rows[rowI];
    const center = pos.length / 3;
    pos.push(r.cx, r.y + (up ? 0.002 : -0.002), r.cz);
    for (let j = 0; j < seg; j++) {
      const a = rowI * W + j, b = a + 1;
      if (up) idx.push(a, b, center); else idx.push(b, a, center);
    }
  };
  if (capBottom) cap(0, false);
  if (capTop) cap(rows.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Sections du corps (fractions de la hauteur), modulées par la morphologie. */
export function bodyKeys({ epaules: e = 1, tour_taille: w = 1, hanches: h = 1 }) {
  const torso = [
    { y: 0.468, rx: 0.100 * h, zf: 0.066, zb: 0.074 },
    { y: 0.500, rx: 0.117 * h, zf: 0.072, zb: 0.084 },
    { y: 0.535, rx: 0.121 * h, zf: 0.069, zb: 0.083 },
    { y: 0.580, rx: 0.111 * (h + w) / 2, zf: 0.064, zb: 0.068 },
    { y: 0.622, rx: 0.099 * w, zf: 0.061, zb: 0.058 },
    { y: 0.668, rx: 0.106 * (w + e) / 2, zf: 0.069, zb: 0.060 },
    { y: 0.720, rx: 0.117 * e, zf: 0.077, zb: 0.066 },
    { y: 0.770, rx: 0.124 * e, zf: 0.069, zb: 0.064 },
    { y: 0.803, rx: 0.127 * e, zf: 0.054, zb: 0.055 },
    { y: 0.822, rx: 0.106 * e, zf: 0.045, zb: 0.046 },
    { y: 0.836, rx: 0.058, zf: 0.040, zb: 0.040 },
    { y: 0.846, rx: 0.036, zf: 0.035, zb: 0.035 },
  ];
  const neck = [
    { y: 0.835, rx: 0.036, zf: 0.034, zb: 0.036, cz: -0.002 },
    { y: 0.860, rx: 0.032, zf: 0.031, zb: 0.032, cz: 0.000 },
    { y: 0.886, rx: 0.030, zf: 0.029, zb: 0.030, cz: 0.004 },
  ];
  const leg = (s) => [
    { y: 0.505, cx: s * 0.058 * h, rx: 0.064 * h, zf: 0.068, zb: 0.072 },
    { y: 0.450, cx: s * 0.061 * h, rx: 0.061 * h, zf: 0.064, zb: 0.067 },
    { y: 0.380, cx: s * 0.058 * h, rx: 0.052, zf: 0.054, zb: 0.056 },
    { y: 0.300, cx: s * 0.052, rx: 0.039, zf: 0.040, zb: 0.040 },
    { y: 0.250, cx: s * 0.050, rx: 0.041, zf: 0.040, zb: 0.050 },
    { y: 0.175, cx: s * 0.048, rx: 0.034, zf: 0.033, zb: 0.040 },
    { y: 0.070, cx: s * 0.046, rx: 0.022, zf: 0.023, zb: 0.025 },
    { y: 0.035, cx: s * 0.046, rx: 0.021, zf: 0.022, zb: 0.024 },
  ];
  const sx = 0.127 * e;
  const arm = (s) => [
    { y: 0.822, cx: s * (sx - 0.006), rx: 0.036, zf: 0.040, zb: 0.040 },
    { y: 0.790, cx: s * (sx + 0.010), rx: 0.035, zf: 0.036, zb: 0.036 },
    { y: 0.700, cx: s * (sx + 0.022), rx: 0.030, zf: 0.031, zb: 0.031, cz: 0.002 },
    { y: 0.625, cx: s * (sx + 0.030), rx: 0.024, zf: 0.025, zb: 0.025, cz: 0.008 },
    { y: 0.560, cx: s * (sx + 0.036), rx: 0.026, zf: 0.026, zb: 0.026, cz: 0.016 },
    { y: 0.470, cx: s * (sx + 0.042), rx: 0.018, zf: 0.020, zb: 0.020, cz: 0.024 },
  ];

  // Repères et volumes annexes, même structure que les corps mesurés (glbBody.js)
  const L = { neck: 0.846, shoulder: 0.803, waist: 0.622, hip: 0.535, crotch: 0.468, knee: 0.3, ankle: 0.06, wrist: 0.47, armTop: 0.822 };
  return {
    torso: torso.map((t) => ({ ...t, cz: 0 })), neck, leg, arm, sx, L,
    neckR: 0.036, neckCz: 0,
    feet: { [-1]: { cx: -0.047, cz: 0.03, rx: 0.03, rz: 0.068, h: 0.044 }, [1]: { cx: 0.047, cz: 0.03, rx: 0.03, rz: 0.068, h: 0.044 } },
    head: { cx: 0, cy: 0.928, cz: 0.008, rx: 0.054, ry: 0.072, rz: 0.063 },
  };
}

export function ellipsoid(rx, ry, rz) {
  const g = new THREE.SphereGeometry(1, 48, 32);
  g.scale(rx, ry, rz);
  return g;
}

/** Construit le mannequin (groupe à l'échelle de la taille choisie). */
export function buildMannequin(morpho, color) {
  const k = bodyKeys(morpho);
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.48, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.2 });
  const group = new THREE.Group();
  const add = (geo) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };

  add(loft(k.torso));
  add(loft(k.neck, { capTop: false, capBottom: false }));
  const head = add(ellipsoid(0.054, 0.072, 0.063));
  head.position.set(0, 0.928, 0.008);
  head.rotation.x = -0.12;
  for (const s of [-1, 1]) {
    add(loft(k.leg(s)));
    add(loft(k.arm(s)));
    const hand = add(ellipsoid(0.017, 0.044, 0.027));
    hand.position.set(s * (k.sx + 0.044), 0.43, 0.026);
    hand.rotation.z = s * 0.06;
    const foot = add(ellipsoid(0.03, 0.022, 0.068));
    foot.position.set(s * 0.047, 0.022, 0.03);
  }
  // Socle discret
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.012, 64), new THREE.MeshPhysicalMaterial({ color: '#E2E0DC', roughness: 0.35, clearcoat: 0.6 }));
  base.position.y = -0.006;
  base.receiveShadow = true;
  group.add(base);

  const s = Math.min(1.08, Math.max(0.9, morpho.taille / 178));
  group.scale.setScalar(BASE_H * s);
  group.userData = { sx: k.sx, scale: BASE_H * s };
  return group;
}

