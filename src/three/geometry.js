// Primitives géométriques des patrons de vêtements.
// Un « loft » est une surface passant par des sections elliptiques horizontales interpolées (Catmull-Rom),
// exprimées en fractions de la hauteur du corps (repère : pieds à y = 0, sommet du crâne à y = 1).

import * as THREE from 'three';

export const BASE_H = 1.78; // hauteur de référence (m) : taille 178 cm = échelle 1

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

/** Ellipsoïde (sphère mise à l'échelle) : chaussures, bonnet. */
export function ellipsoid(rx, ry, rz) {
  const g = new THREE.SphereGeometry(1, 48, 32);
  g.scale(rx, ry, rz);
  return g;
}
