// Atelier pixel art — formes en champs de distance signés (SDF 2D).
//
// Toute forme du corps ou d'un vêtement est une fonction d(x, y) : négative à l'intérieur, positive à
// l'extérieur, |d| = distance (en pixels logiques) au bord. Avantages pour le dessin pixel par pixel :
//  • contours courbes et organiques (aucun rectangle ni trait droit) : membres = chaînes de capsules à rayon
//    variable le long d'une spline, masses musculaires = unions lissées (smin) ;
//  • aisance d'un vêtement = simple gonflement du corps (d − aisance) : le tissu suit l'anatomie ;
//  • la profondeur −d sert à l'ombrage (relief) et la frontière d = 0 au contour de 1 px.
// Chaque forme porte une boîte englobante (bb) pour limiter le calcul aux pixels utiles.

const INF = 1e9;
export const shape = (f, bb) => ({ f, bb });

const bbUnion = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
const bbInter = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
const pad = (bb, p) => [bb[0] - p, bb[1] - p, bb[2] + p, bb[3] + p];

// ------------------------------------------------------------------ primitives
export function circle(cx, cy, r) {
  return shape((x, y) => Math.hypot(x - cx, y - cy) - r, [cx - r, cy - r, cx + r, cy + r]);
}

/** Ellipse (distance approchée, exacte sur les axes — suffisante à l'échelle du pixel). */
export function ellipse(cx, cy, rx, ry) {
  const m = Math.min(rx, ry);
  return shape((x, y) => {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    const k = Math.hypot(u, v);
    if (k < 1e-6) return -m;
    // distance ≈ (k − 1) / |∇k|, avec |∇k| = |(u/rx, v/ry)| / k
    const g = Math.hypot(u / rx, v / ry) / k;
    return (k - 1) / g;
  }, [cx - rx, cy - ry, cx + rx, cy + ry]);
}

/** Capsule à rayons inégaux entre A (rayon ra) et B (rayon rb) — formule exacte (cône arrondi). */
export function capsule(ax, ay, ra, bx, by, rb) {
  const dx = bx - ax, dy = by - ay, h = Math.hypot(dx, dy) || 1e-6;
  const ux = dx / h, uy = dy / h;
  const b = (ra - rb) / h, a = Math.sqrt(Math.max(0, 1 - b * b));
  return shape((x, y) => {
    // repère local : q.y le long de l'axe, q.x perpendiculaire (valeur absolue)
    const px = x - ax, py = y - ay;
    const qy = px * ux + py * uy, qx = Math.abs(px * -uy + py * ux);
    const k = -qx * b + qy * a; // (q · (−b, a)) avec q = (qx, qy)
    if (k < 0) return Math.hypot(qx, qy) - ra;
    if (k > a * h) return Math.hypot(qx, qy - h) - rb;
    return qx * a + qy * b - ra;
  }, [Math.min(ax - ra, bx - rb), Math.min(ay - ra, by - rb), Math.max(ax + ra, bx + rb), Math.max(ay + ra, by + rb)]);
}

/** Polygone quelconque (distance exacte, règle pair-impair). pts : [[x, y], …] */
export function polygon(pts) {
  const n = pts.length;
  let bb = [INF, INF, -INF, -INF];
  for (const [x, y] of pts) bb = bbUnion(bb, [x, y, x, y]);
  return shape((x, y) => {
    let d = INF, s = 1;
    for (let i = 0, j = n - 1; i < n; j = i, i++) {
      const [vix, viy] = pts[i], [vjx, vjy] = pts[j];
      const ex = vjx - vix, ey = vjy - viy, wx = x - vix, wy = y - viy;
      const t = Math.max(0, Math.min(1, (wx * ex + wy * ey) / (ex * ex + ey * ey || 1e-9)));
      const bx = wx - ex * t, by = wy - ey * t;
      d = Math.min(d, bx * bx + by * by);
      const c1 = y >= viy, c2 = y < vjy, c3 = ex * wy > ey * wx;
      if ((c1 && c2 && c3) || (!c1 && !c2 && !c3)) s = -s;
    }
    return s * Math.sqrt(d);
  }, bb);
}

/** Courbe de Catmull-Rom passant par les points (fermée ou ouverte), échantillonnée finement. */
export function spline(pts, { closed = true, steps = 8 } = {}) {
  const out = [];
  const n = pts.length;
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const c = (k) => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3);
      out.push(pts[0].length > 2 ? [c(0), c(1), c(2)] : [c(0), c(1)]);
    }
  }
  if (!closed) out.push(pts[n - 1]);
  return out;
}

/** Forme fermée lisse passant par les points de contrôle. */
export const blob = (pts, steps = 8) => polygon(spline(pts, { closed: true, steps }));

/** Contour symétrique : demi-contour droit [[dx, y], …] du haut vers le bas, autour de l'axe cx. */
export function mirrored(cx, right) {
  return [...right.map(([dx, y]) => [cx + dx, y]), ...right.slice().reverse().map(([dx, y]) => [cx - dx, y])];
}

/**
 * Membre organique : centre le long d'une spline passant par les points [x, y, rayon],
 * rayons interpolés en douceur (galbe du mollet, du biceps…). Union de capsules courtes.
 */
export function limb(points, { steps = 6 } = {}) {
  const pts = spline(points, { closed: false, steps });
  const parts = [];
  for (let i = 0; i + 1 < pts.length; i++) parts.push(capsule(pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2]));
  return union(...parts);
}

// ------------------------------------------------------------------ opérations
export function union(...s) {
  const list = s.filter(Boolean);
  const bb = list.reduce((acc, x) => bbUnion(acc, x.bb), [INF, INF, -INF, -INF]);
  return shape((x, y) => {
    let d = INF;
    for (const t of list) {
      const b = t.bb;
      // court-circuit : point loin de la boîte → borne inférieure de la distance
      const ox = Math.max(b[0] - x, 0, x - b[2]), oy = Math.max(b[1] - y, 0, y - b[3]);
      if (ox + oy > 0 && Math.hypot(ox, oy) >= d) continue;
      d = Math.min(d, t.f(x, y));
    }
    return d;
  }, bb);
}

/** Union lissée (raccord musculaire, emmanchure souple). k = largeur du congé en px. */
export function smooth(k, ...s) {
  const list = s.filter(Boolean);
  const bb = pad(list.reduce((acc, x) => bbUnion(acc, x.bb), [INF, INF, -INF, -INF]), k);
  return shape((x, y) => {
    let d = list[0].f(x, y);
    for (let i = 1; i < list.length; i++) {
      const e = list[i].f(x, y);
      const h = Math.max(k - Math.abs(d - e), 0) / k;
      d = Math.min(d, e) - h * h * k * 0.25;
    }
    return d;
  }, bb);
}

export function subtract(a, ...cut) {
  const c = union(...cut);
  return shape((x, y) => Math.max(a.f(x, y), -c.f(x, y)), a.bb);
}

export function intersect(a, b) {
  return shape((x, y) => Math.max(a.f(x, y), b.f(x, y)), bbInter(a.bb, b.bb));
}

/** Gonflement (d > 0) ou amincissement (d < 0) : aisance d'un vêtement autour du corps. */
export function inflate(s, d) {
  return shape((x, y) => s.f(x, y) - d, pad(s.bb, Math.max(0, d)));
}

/** Demi-plans de découpe (longueur d'une manche, ourlet, encolure). */
export const below = (y0) => shape((x, y) => y0 - y, [-INF, y0, INF, INF]);
export const above = (y0) => shape((x, y) => y - y0, [-INF, -INF, INF, y0]);
export const leftOf = (x0) => shape((x, y) => x - x0, [-INF, -INF, x0, INF]);
export const rightOf = (x0) => shape((x, y) => x0 - x, [x0, -INF, INF, INF]);
/** Bande horizontale entre y0 et y1. */
export const band = (y0, y1) => intersect(below(y0), above(y1));

/** Demi-plan au-dessus de la droite (x0,y0)→(x1,y1) (côté gauche du vecteur). */
export function sideOf(x0, y0, x1, y1) {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (y1 - y0) / len, ny = -(x1 - x0) / len;
  return shape((x, y) => (x - x0) * nx + (y - y0) * ny, [-INF, -INF, INF, INF]);
}

/** Miroir horizontal autour de cx (forme côté droit → côté gauche). */
export function mirror(s, cx) {
  return shape((x, y) => s.f(2 * cx - x, y), [2 * cx - s.bb[2], s.bb[1], 2 * cx - s.bb[0], s.bb[3]]);
}
/** Forme + son miroir. */
export const both = (s, cx) => union(s, mirror(s, cx));

/** Translation. */
export function move(s, dx, dy) {
  return shape((x, y) => s.f(x - dx, y - dy), [s.bb[0] + dx, s.bb[1] + dy, s.bb[2] + dx, s.bb[3] + dy]);
}

/** Trait de largeur constante le long d'une polyligne lissée (pli, couture, passepoil). */
export function stroke(points, r = 0.5, { smooth: sm = true } = {}) {
  const pts = sm && points.length > 2 ? spline(points, { closed: false, steps: 6 }) : points;
  return union(...pts.slice(1).map((p, i) => capsule(pts[i][0], pts[i][1], r, p[0], p[1], r)));
}
