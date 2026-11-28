// Atelier pixel art — planche indexée 160 × 240 (une vue d'un patron).
//
// Une planche reçoit des PIÈCES (formes SDF) dans l'ordre du peintre, puis des retouches de ton (modelé
// musculaire, plis, coutures, reflets). finish() produit deux matrices :
//  • idx : indice de palette 0–5 par pixel
//      0 transparent · 1 contour 1 px · 2 ombre profonde · 3 ombre moyenne · 4 teinte de base · 5 lumière douce
//  • mat : rôle de couleur (matière) du pixel — 0 couleur principale (code_hex ou carnation), puis rôles
//          secondaires propres au patron (semelle, métal, bouton, cheveux, yeux…), voir MAT.
// L'ombrage est calculé, jamais peint à la main au hasard : relief = profil circulaire de rayon `relief`
// le long du bord de la pièce (profondeur −d du SDF), normale → éclairage en haut à gauche, puis
// quantification en 4 valeurs (2 à 5).

import { W, H } from '../../src/engine/landmarks.js';

export const MAT = {
  main: 0,     // couleur de la pièce (code_hex) / carnation pour le corps / cheveux pour une coupe
  alt: 1,      // neutre secondaire : boxer, semelle claire, cordons, intérieur
  metal: 2,    // zip, boucle, rivet
  button: 3,   // boutons (teinte dérivée de la couleur principale)
  hair: 4,     // cheveux / sourcils / pilosité (palette cheveux)
  eyes: 5,     // iris (palette yeux)
  deep: 6,     // doublure / intérieur de capuche (couleur principale assombrie)
  sole: 7,     // semelle sombre de chaussure de ville
};

const LIGHT = (() => { const v = [-0.52, -0.6, 0.62]; const n = Math.hypot(...v); return v.map((c) => c / n); })();
const SS = 4; // sur-échantillonnage du taux de couverture (4 × 4 points par pixel)

export class Sheet {
  constructor(name = '') {
    this.name = name;
    this.parts = [];
    this.owner = new Int16Array(W * H).fill(-1); // index de pièce visible
    this.idx = new Uint8Array(W * H);
    this.mat = new Uint8Array(W * H);
    this.lockOutline = new Uint8Array(W * H);
  }

  /**
   * Pose une pièce (recouvre les précédentes).
   * @param s     forme SDF
   * @param opts  { mat, relief (px, rayon du profil), edge: 'outline'|'dark'|'mid'|'none' (frontière avec les
   *               pièces de dessous), light: 0..1 (décalage de lumière), flat: true (sans relief),
   *               thr: seuils [lumière, base, ombre], edgeWith: [ids] (frontière seulement avec ces pièces),
   *               edgeBelow: y (frontière seulement sous cette ligne : épaule fondue dans le trapèze),
   *               reliefShape: forme servant au calcul du relief (ex. bras fondu dans l'épaule) }
   */
  part(s, opts = {}) {
    const o = { mat: MAT.main, relief: 5, edge: 'outline', light: 0, flat: false, thr: [0.83, 0.5, 0.26], ...opts };
    const id = this.parts.length;
    const tones = new Map();
    const [x0, y0, x1, y1] = clampBB(s.bb);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (!covered(s, x, y)) continue;
        const i = y * W + x;
        this.owner[i] = id;
        this.mat[i] = o.mat;
        tones.set(i, o.flat ? 4 : shadeAt(o.reliefShape || s, x + 0.5, y + 0.5, o));
      }
    }
    for (const [i, t] of tones) this.idx[i] = t;
    this.parts.push({ id, opts: o, shape: s });
    return id;
  }

  /** Efface (encolure, ouverture entre les jambes…). */
  erase(s) {
    eachCovered(s, (i) => { this.owner[i] = -1; this.idx[i] = 0; this.mat[i] = 0; });
  }

  /**
   * Retouche de ton à l'intérieur des pièces existantes.
   * @param mode 'set' | 'darken' (min avec l'existant) | 'lighten' (max)
   * @param only liste d'index de pièces concernées (défaut : toutes)
   */
  tone(s, t, { mode = 'darken', only = null, threshold = 0.5 } = {}) {
    eachCovered(s, (i) => {
      if (this.owner[i] < 0 || (only && !only.includes(this.owner[i]))) return;
      const cur = this.idx[i];
      this.idx[i] = mode === 'set' ? t : mode === 'lighten' ? Math.max(cur, t) : Math.min(cur, t);
    }, threshold);
  }

  /** Trait fin (pli, couture, sillon) : SDF de trait, couverture abaissée pour des lignes de 1 px. */
  line(s, t, opts = {}) { this.tone(s, t, { threshold: 0.35, ...opts }); }

  /** Change le rôle de matière (métal d'une fermeture, bouton, semelle…). */
  material(s, m, { only = null, t = null } = {}) {
    eachCovered(s, (i) => {
      if (this.owner[i] < 0 || (only && !only.includes(this.owner[i]))) return;
      this.mat[i] = m;
      if (t != null) this.idx[i] = t;
    });
  }

  /** Pixel isolé (bouton, rivet, reflet ponctuel) — coordonnées entières. */
  dot(x, y, t, m = null) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = y * W + x;
    if (this.owner[i] < 0) return;
    this.idx[i] = t;
    if (m != null) this.mat[i] = m;
  }

  /**
   * Calcule les contours et renvoie les matrices finales.
   * Contour extérieur (pixel touchant le vide) = 1. Frontière avec une pièce de dessous : selon `edge` de la
   * pièce de dessus (outline 1, dark 2, mid 3). Les protubérances d'un pixel sont supprimées.
   */
  finish() {
    const { owner, idx } = this;
    // Nettoyage : pixel isolé (≤ 1 voisin plein en 4-connexité) → vide (épines, escaliers parasites)
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (owner[i] < 0) continue;
        let n = 0;
        if (x > 0 && owner[i - 1] >= 0) n++;
        if (x < W - 1 && owner[i + 1] >= 0) n++;
        if (y > 0 && owner[i - W] >= 0) n++;
        if (y < H - 1 && owner[i + W] >= 0) n++;
        if (n <= 1) { owner[i] = -1; idx[i] = 0; this.mat[i] = 0; }
      }
    }
    const out = new Uint8Array(idx);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, me = owner[i];
        if (me < 0) { out[i] = 0; continue; }
        let edge = 0;
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const xx = x + dx, yy = y + dy;
          const o = xx < 0 || yy < 0 || xx >= W || yy >= H ? -1 : owner[yy * W + xx];
          if (o < 0) { edge = 1; break; }
          if (o < me) {
            const po = this.parts[me].opts;
            if (po.edgeWith && !po.edgeWith.includes(o)) continue;
            if (po.edgeBelow != null && y < po.edgeBelow) continue;
            const e = po.edge;
            const v = e === 'outline' ? 1 : e === 'dark' ? 2 : e === 'mid' ? 3 : 0;
            if (v && (!edge || v < edge)) edge = v;
          }
        }
        if (edge === 1) out[i] = 1;
        else if (edge) out[i] = Math.min(out[i], edge);
      }
    }
    const mat = new Uint8Array(this.mat);
    for (let i = 0; i < W * H; i++) if (!out[i]) mat[i] = 0;
    return { idx: out, mat };
  }
}

// ------------------------------------------------------------------ outils
function clampBB(bb) {
  return [Math.max(0, Math.floor(bb[0]) - 1), Math.max(0, Math.floor(bb[1]) - 1), Math.min(W - 1, Math.ceil(bb[2]) + 1), Math.min(H - 1, Math.ceil(bb[3]) + 1)];
}

/** Pixel couvert à ≥ seuil (sur-échantillonnage seulement près du bord). */
function covered(s, x, y, threshold = 0.5) {
  const d = s.f(x + 0.5, y + 0.5);
  if (d < -0.75) return true;
  if (d > 0.75) return false;
  let n = 0;
  for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) if (s.f(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS) < 0) n++;
  return n / (SS * SS) >= threshold;
}

function eachCovered(s, fn, threshold = 0.5) {
  const [x0, y0, x1, y1] = clampBB(s.bb);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (covered(s, x, y, threshold)) fn(y * W + x, x, y);
}

/** Ton (2–5) d'un point : profil circulaire de rayon R le long du bord, éclairage en haut à gauche. */
function shadeAt(s, x, y, o) {
  const R = o.relief;
  const h = (px, py) => {
    const d = Math.max(0, -s.f(px, py));
    const u = Math.min(d / R, 1);
    return R * Math.sqrt(1 - (1 - u) * (1 - u));
  };
  const e = 0.6;
  const gx = (h(x + e, y) - h(x - e, y)) / (2 * e);
  const gy = (h(x, y + e) - h(x, y - e)) / (2 * e);
  const n = [-gx, -gy, 1];
  const len = Math.hypot(...n);
  let v = (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / len + o.light;
  // Plateau (face au spectateur) = 0,62 → teinte de base ; bords tournés vers la lumière → lumière douce
  const [t5, t4, t3] = o.thr;
  return v >= t5 ? 5 : v >= t4 ? 4 : v >= t3 ? 3 : 2;
}
