// Moteur de rendu Pixel Art haute définition — 100 % local (tableaux de pixels + Canvas 2D), sans dépendance.
//
// Grille logique : 160 × 240 pixels par vue, affichée à un facteur d'échelle entier sans lissage
// (image-rendering: pixelated ; ctx.imageSmoothingEnabled = false).
//
// Un patron (corps, coupe de cheveux, vêtement) est une matrice INDEXÉE compressée en RLE (voir decodeRLE),
// produite par l'atelier (scripts/atelier). Deux canaux par pixel :
//  • idx (ton) : 0 transparent · 1 contour fin · 2 ombre profonde · 3 ombre moyenne · 4 teinte de base · 5 lumière
//  • mat (rôle de couleur) : 0 principal · 1 neutre secondaire · 2 métal · 3 bouton · 4 cheveux · 5 yeux ·
//    6 intérieur (doublure) · 7 semelle sombre
// La couleur n'est appliquée qu'à la composition : chaque rôle reçoit une RAMPE de 4 nuances calculée à partir
// d'un seul code hexadécimal (carnation de la Colorimétrie, code_hex du vêtement…). Changer de carnation ou de
// couleur conserve donc 100 % des ombres et du volume dessinés.
// Les motifs (rayures, carreaux, maille…) ne s'appliquent qu'aux pixels de rôle principal d'indices 2 à 5 :
// le contour (indice 1) n'est jamais altéré.

import { W, H, CX, Y, HALF } from './landmarks.js';

export { W, H };
export const OUTLINE = '#2A2927';
export const OUTLINE_SOFT = '#3B3632';
export const BACKGROUND = '#FAF9F6';

// ------------------------------------------------------------------ couleurs de base
export const hexToRgb = (hex) => {
  const n = parseInt(String(hex || '#808080').replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgbToHex = (c) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const luminance = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

// OKLab (Björn Ottosson) : espace perceptif — un même écart de luminosité donne le même relief visuel
// sur un écru comme sur un bleu marine.
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => 255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
export function rgbToOklch([r, g, b]) {
  r = lin(r); g = lin(g); b = lin(b);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180) / Math.PI];
}
export function oklchToRgb([L, C, h]) {
  const A = C * Math.cos((h * Math.PI) / 180), B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    gam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ].map((v) => Math.round(Math.min(255, Math.max(0, v))));
}
/** Rapproche une teinte h (°) d'une teinte cible d'au plus `deg` degrés. */
const towards = (h, target, deg) => {
  const d = ((target - h + 540) % 360) - 180;
  return h + Math.sign(d) * Math.min(Math.abs(d), deg);
};

/**
 * Rampe de 4 nuances + contour à partir d'UN code hexadécimal (indices 1 à 5).
 *  5 lumière douce : L + 0,035, chroma × 0,92, teinte attirée vers le jaune chaud (lumière du jour)
 *  4 teinte de base : la couleur exacte de la fiche / de la Colorimétrie
 *  3 ombre de volume : L − 0,055, chroma × 1,08, teinte attirée vers le bleu-violet (ombre froide)
 *  2 ombre profonde : L − 0,115 (plancher 0,1 pour les couleurs sombres), chroma × 1,12
 *  1 contour : #2A2927 teinté par l'ombre profonde (plus teinté sur les couleurs claires, comme la référence)
 * kind 'skin' : ombres attirées vers le rouge-orangé (sous-ton : warmth −1 froid/rosé … +1 chaud/cuivré).
 */
export function rampFrom(hex, { kind = 'cloth', warmth = 0 } = {}) {
  const base = hexToRgb(hex);
  const [L, C, h] = rgbToOklch(base);
  const neutral = C < 0.02; // gris, noir, blanc : pas de rotation de teinte parasite
  const shadowHue = kind === 'skin' ? 35 + 12 * warmth : 268;
  const sh = (deg) => (neutral ? h : towards(h, shadowHue, deg));
  const light = neutral ? h : towards(h, 85, kind === 'skin' ? 3 : 5);
  const dark = L < 0.32 ? 0.75 : 1; // couleurs sombres : écarts resserrés, ombre profonde toujours lisible
  const t5 = oklchToRgb([Math.min(0.985, L + (L > 0.9 ? 0.025 : 0.035) + (L < 0.3 ? 0.03 : 0)), C * 0.92, light]);
  const t3 = oklchToRgb([Math.max(0.08, L - 0.055 * dark), C * 1.08 + (neutral ? 0 : 0.004), sh(kind === 'skin' ? 4 : 6)]);
  const t2 = oklchToRgb([Math.max(0.06, L - 0.115 * dark), C * 1.12 + (neutral ? 0 : 0.008), sh(kind === 'skin' ? 7 : 11)]);
  const outlineMix = Math.min(0.5, 0.12 + 0.45 * Math.max(0, L - 0.35));
  let t1 = mix(hexToRgb(OUTLINE), t2, outlineMix).map(Math.round);
  // Couleurs très sombres (bleu marine, noir) : le contour reste plus foncé que l'ombre profonde
  const [L2, C2, h2] = rgbToOklch(t2);
  if (rgbToOklch(t1)[0] > L2 - 0.035) t1 = oklchToRgb([Math.max(0.02, L2 - 0.06), C2 * 0.9, h2]);
  return [null, t1, t2, t3, base, t5];
}

// ------------------------------------------------------------------ RLE
// Format texte lisible : chaque plage = une lettre (valeur : a = 0, b = 1, … p = 15) suivie de sa longueur en
// décimal (omise si 1). La matrice est parcourue ligne par ligne sur sa boîte englobante.
// Exemple : « a12bc3d2a » = 12 × 0, 1 × 1, 3 × 2, 2 × 3, 1 × 0.
export function encodeRLE(arr) {
  let out = '';
  for (let i = 0; i < arr.length;) {
    const v = arr[i];
    let j = i + 1;
    while (j < arr.length && arr[j] === v) j++;
    out += String.fromCharCode(97 + v) + (j - i > 1 ? j - i : '');
    i = j;
  }
  return out;
}
export function decodeRLE(str, n) {
  const out = new Uint8Array(n);
  let p = 0;
  const re = /([a-p])(\d*)/g;
  let m;
  while ((m = re.exec(str))) {
    const v = m[1].charCodeAt(0) - 97, k = m[2] ? Number(m[2]) : 1;
    if (v) out.fill(v, p, p + k);
    p += k;
  }
  if (p !== n) throw new Error(`RLE : ${p} pixels décodés au lieu de ${n}`);
  return out;
}

/** Patron compressé { x, y, w, h, idx, mat } → matrices décodées (mémorisées). */
const decoded = new WeakMap();
export function decodeSprite(sp) {
  if (sp.idx instanceof Uint8Array) return sp; // déjà décodé (patron retouché à l'exécution)
  let d = decoded.get(sp);
  if (!d) {
    const n = sp.w * sp.h;
    d = { x: sp.x, y: sp.y, w: sp.w, h: sp.h, idx: decodeRLE(sp.idx, n), mat: sp.mat ? decodeRLE(sp.mat, n) : new Uint8Array(n) };
    decoded.set(sp, d);
  }
  return d;
}

// ------------------------------------------------------------------ motifs (indices 2 à 5 uniquement)
const hash = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
const shiftL = (rgb, dl) => { const [L, C, h] = rgbToOklch(rgb); return oklchToRgb([Math.min(0.99, Math.max(0.03, L + dl)), C, h]); };
/** Couleur d'accent contrastée (rayure, carreau, impression). */
const accentOf = (c) => (luminance(c) > 0.55 ? shiftL(c, -0.3) : mix(c, [244, 240, 230], 0.55).map(Math.round));
const PIED_DE_POULE = ['1100', '1110', '0011', '0110'];

/**
 * Couleur de base d'un pixel selon le motif de la fiche (dressing.json → motif), avant ombrage.
 * @param motif Uni | Rayé | Carreaux | Chiné | Côtelé | Torsadé | Imprimé | Pied-de-poule | Fleuri | maille
 */
export function patternColor(base, motif, x, y, { wide = false } = {}) {
  switch (motif) {
    case 'Rayé':
      return (wide ? y % 10 < 4 : y % 5 === 0) ? accentOf(base) : base;
    case 'Carreaux': {
      if (x % 10 === 0 || y % 10 === 0) return shiftL(base, -0.12);
      return (Math.floor(x / 10) + Math.floor(y / 10)) % 2 ? shiftL(base, -0.045) : base;
    }
    case 'Pied-de-poule':
      return PIED_DE_POULE[y % 4][x % 4] === '1' ? accentOf(base) : base;
    case 'Chiné':
      return shiftL(base, (hash(x, y) - 0.5) * 0.07);
    case 'Côtelé':
      return x % 2 === 0 ? shiftL(base, -0.035) : base;
    case 'Torsadé':
      return (y + Math.abs((x % 6) - 3)) % 6 < 2 ? shiftL(base, -0.05) : base;
    case 'Imprimé':
    case 'Fleuri': {
      const cx = Math.floor(x / 6), cy = Math.floor(y / 6), cell = hash(cx, cy);
      const ox = 1 + Math.floor(hash(cx + 7, cy) * 4), oy = 1 + Math.floor(cell * 4);
      return cell < 0.55 && x % 6 === ox && (y % 6 === oy || (motif === 'Fleuri' && y % 6 === oy + 1)) ? accentOf(base) : base;
    }
    case 'maille': // texture de maille discrète (pièce tricotée unie) : petites mailles en chevron
      return (x + (y % 2)) % 2 === 0 && y % 3 === 0 ? shiftL(base, -0.025) : base;
    default:
      return base;
  }
}

// ------------------------------------------------------------------ composition
/** Image RGBA 160 × 240 au fond albâtre. */
export function createImage(bg = BACKGROUND) {
  const data = new Uint8ClampedArray(W * H * 4);
  const c = hexToRgb(bg);
  for (let i = 0; i < W * H; i++) { data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255; }
  return { width: W, height: H, data };
}

const rampCache = new Map();
/** Rampe mémorisée (une couleur de motif ne recalcule sa rampe qu'une fois). */
function cachedRamp(rgb, kind, warmth) {
  const key = `${rgb.join(',')}|${kind}|${warmth}`;
  let r = rampCache.get(key);
  if (!r) {
    if (rampCache.size > 4096) rampCache.clear();
    r = rampFrom(rgbToHex(rgb), { kind, warmth });
    rampCache.set(key, r);
  }
  return r;
}

/**
 * Pose un patron indexé sur l'image.
 * @param paint { main: '#hex', kind: 'cloth'|'skin'|'hair', warmth, motif, wide,
 *                roles: { [mat]: '#hex' } (couleurs des rôles secondaires), clip: (x, y) => bool }
 * Sel-out : un contour situé du côté éclairé (vide en haut ou à gauche) est adouci vers l'ombre profonde de la
 * pièce (40 %) ; ailleurs le contour garde #2A2927 teinté (indice 1 de la rampe). Les deux restent dans la teinte
 * de la pièce : jamais de liseré brun sur un bleu marine.
 */
export function paintSprite(img, sprite, paint = {}) {
  const sp = decodeSprite(sprite);
  const d = img.data;
  const kind = paint.kind || 'cloth';
  const warmth = paint.warmth || 0;
  const mainRgb = hexToRgb(paint.main || '#808080');
  const mainRamp = cachedRamp(mainRgb, kind, warmth);
  const roleRamps = {};
  const rampOfRole = (m) => {
    if (m === 0) return mainRamp;
    if (!roleRamps[m]) roleRamps[m] = rampFrom(roleColor(m, paint), { kind: m === 4 ? 'hair' : m === 0 ? kind : 'cloth', warmth });
    return roleRamps[m];
  };
  for (let yy = 0; yy < sp.h; yy++) {
    const y = sp.y + yy;
    if (y < 0 || y >= H) continue;
    for (let xx = 0; xx < sp.w; xx++) {
      const x = sp.x + xx;
      if (x < 0 || x >= W) continue;
      const k = yy * sp.w + xx;
      const t = sp.idx[k];
      if (!t) continue;
      if (paint.clip && !paint.clip(x, y)) continue;
      const m = sp.mat[k];
      let rgb;
      if (t === 1) {
        const r = rampOfRole(m);
        const litSide = (xx === 0 || !sp.idx[k - 1]) || (yy === 0 || !sp.idx[k - sp.w]);
        rgb = litSide ? mix(r[1], r[2], 0.4) : r[1];
      } else if (m === 0 && paint.motif) {
        rgb = cachedRamp(patternColor(mainRgb, paint.motif, x, y, paint), kind, warmth)[t];
      } else {
        rgb = rampOfRole(m)[t];
      }
      const i = (y * W + x) * 4;
      d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255;
    }
  }
  return img;
}

/** Couleur d'un rôle secondaire (MAT de l'atelier) pour une peinture donnée. */
function roleColor(m, paint) {
  if (paint.roles?.[m]) return paint.roles[m];
  const main = hexToRgb(paint.main || '#808080');
  switch (m) {
    case 1: return '#DAD6CF'; // neutre secondaire (boxer, semelle claire, cordons)
    case 2: return '#C4C2BC'; // métal
    case 3: return rgbToHex(luminance(main) > 0.5 ? shiftL(main, -0.22) : shiftL(main, 0.2)); // bouton ton sur ton
    case 6: return rgbToHex(shiftL(main, -0.1)); // intérieur
    case 7: return '#2C2A28'; // semelle sombre
    default: return paint.main || '#808080';
  }
}

/** Ombre portée ovale douce sous les pieds (deux ellipses concentriques, sans flou). */
export function groundShadow(img, cx = CX, y = Y.ground + 1, rx = 30) {
  const d = img.data;
  for (const [k, ry, a] of [[1, 3.6, 0.05], [0.72, 2.6, 0.06], [0.45, 1.8, 0.05]]) {
    for (let yy = Math.floor(y - ry); yy <= Math.ceil(y + ry); yy++) {
      for (let x = Math.floor(cx - rx * k); x <= Math.ceil(cx + rx * k); x++) {
        const dx = (x + 0.5 - cx) / (rx * k), dy = (yy + 0.5 - y) / ry;
        if (dx * dx + dy * dy > 1 || x < 0 || yy < 0 || x >= W || yy >= H) continue;
        const i = (yy * W + x) * 4;
        for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.round(d[i + ch] * (1 - a) + 42 * a);
      }
    }
  }
  return img;
}

// ------------------------------------------------------------------ morphologie (après composition)
/**
 * Adapte la figure composée à la morphologie du profil, sans redessiner :
 *  • largeurs : colonnes dupliquées (ou retirées) à ±12 px de l'axe, avec un nombre de colonnes qui varie en
 *    douceur selon la hauteur (épaules, taille, hanches) → le contour reste continu ;
 *  • hauteur : lignes dupliquées (ou retirées) dans le buste et les tibias, le sol reste fixe.
 * @param morpho { taille (cm), epaules, tour_taille, hanches } (1 = référence)
 */
export function applyMorpho(img, morpho = {}) {
  const m = { taille: 178, epaules: 1, tour_taille: 1, hanches: 1, ...morpho };
  const extra = (f, half) => Math.round((f - 1) * half); // colonnes ajoutées de chaque côté
  const ks = [
    [Y.neckBase, 0], [Y.shoulderY + 4, extra(m.epaules, HALF.shoulder)], [Y.chestY, extra((m.epaules + m.tour_taille) / 2, HALF.chest)],
    [Y.waistY, extra(m.tour_taille, HALF.waist)], [Y.hipY, extra(m.hanches, HALF.hip)], [Y.crotchY + 6, Math.round(extra(m.hanches, HALF.hip) * 0.6)], [Y.kneeY, 0],
  ];
  const kAt = (y) => {
    if (y <= ks[0][0] || y >= ks[ks.length - 1][0]) return 0;
    for (let i = 0; i + 1 < ks.length; i++) {
      const [y0, k0] = ks[i], [y1, k1] = ks[i + 1];
      if (y <= y1) return Math.round(k0 + (k1 - k0) * ((y - y0) / (y1 - y0)));
    }
    return 0;
  };
  const src = new Uint8ClampedArray(img.data);
  const d = img.data;
  const pivot = 12;
  if (ks.some(([, k]) => k)) {
    for (let y = 0; y < H; y++) {
      const k = kAt(y);
      if (!k) continue;
      for (let x = 0; x < W; x++) {
        const dx = x - CX + 0.5, ax = Math.abs(dx), sgn = dx < 0 ? -1 : 1;
        let sx = x;
        if (ax > pivot) {
          if (k > 0) sx = ax - pivot <= k ? CX + Math.floor(sgn * pivot - (sgn < 0 ? 1 : 0)) : x - sgn * k;
          else sx = x - sgn * k; // k < 0 : on va chercher plus loin → colonnes retirées
        }
        sx = Math.max(0, Math.min(W - 1, sx));
        const i = (y * W + x) * 4, j = (y * W + sx) * 4;
        d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
      }
    }
  }
  // Hauteur : ±1 ligne pour ~1,25 cm, répartie buste (40 %) / tibias (60 %), bornée par la marge du crâne
  const rows = Math.max(-18, Math.min(Y.headTop - 3, Math.round((m.taille - 178) / 1.25)));
  if (rows) {
    const src2 = new Uint8ClampedArray(d);
    const zones = [[Y.chestY, Y.waistY, Math.round(rows * 0.4)], [Y.kneeY + 8, Y.ankleY - 8, rows - Math.round(rows * 0.4)]];
    // Table des lignes sources de haut en bas, zones étirées ou resserrées
    let src3 = [];
    for (let y = 0; y < H; y++) src3.push(y);
    for (const [y0, y1, n] of zones) {
      const len = y1 - y0;
      const seg = [];
      for (let k = 0; k < len + n; k++) seg.push(y0 + Math.min(len - 1, Math.floor((k * len) / (len + n))));
      const at0 = src3.indexOf(y0), at1 = src3.indexOf(y1);
      src3 = [...src3.slice(0, at0), ...seg, ...src3.slice(at1)];
    }
    // src3 : lignes sources de haut en bas ; on aligne le bas (sol) sur la dernière ligne
    const off = src3.length - H;
    for (let y = 0; y < H; y++) {
      const sy = src3[y + off];
      const i = y * W * 4;
      if (sy == null) { d.set(src2.subarray(0, W * 4), i); continue; } // au-dessus de la figure : fond (ligne 0)
      d.set(src2.subarray(sy * W * 4, sy * W * 4 + W * 4), i);
    }
  }
  return img;
}

/** Copie l'image dans un canvas 160 × 240 (navigateur), sans lissage. */
export function toCanvas(img, canvas) {
  canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return canvas;
}
