// Mannequin de base (vues Face et Dos en sous-vêtement) extrait de l'illustration de référence
// public/assets/mannequin_reference.png, À SA RÉSOLUTION NATIVE — aucun dessin procédural, aucun
// sous-échantillonnage : chaque pixel affiché provient de l'image source.
//
// Chaîne de traitement (exécutée une seule fois, résultat mis en cache) :
//  1. Découpe   : bandes horizontales de pixels « non fond » ; la bande des titres « Face » / « Dos » (au-dessus de
//                 la bande principale) est exclue. L'image est coupée en deux moitiés verticales au milieu de l'espace
//                 qui sépare les deux personnages, de la mi-hauteur entre titres et têtes jusqu'au bas de l'image.
//  2. Fond      : détourage doux par distance chromatique (color keying) au fond albâtre #FAF9F6, limité aux pixels
//                 reliés au bord extérieur (et aux grandes poches de fond enfermées, ex. entre les jambes) :
//                   d = √((R−250)² + (G−249)² + (B−246)²)
//                   d < 14       → alpha 0
//                   14 ≤ d < 32  → alpha = 255 × (d − 14) / 18   (transition progressive)
//                   d ≥ 32       → pixel intact (contour brun-anthracite, peau, caleçon beige, ombre au sol ≈ 40)
//  3. Recadrage : rectangle des pixels visibles + marge, puis les deux vues sont posées sur une toile commune
//                 (même taille, centrées, alignées sur le bas).
//  4. Couleurs  : pixels de la référence à l'identique par défaut. Zones peau / cheveux / iris repérées pour un
//                 décalage HSL ciblé, appliqué SEULEMENT aux couleurs choisies explicitement dans le Profil.
//
// Les fonctions de traitement travaillent sur des images { width, height, data: Uint8ClampedArray RGBA } :
// testables sans navigateur. Seule loadMannequin() utilise le DOM (Image + canvas hors écran).

export const REFERENCE_PATH = 'assets/mannequin_reference.png';
// À incrémenter si l'illustration change : le service worker sert /assets/ en « cache d'abord ».
export const REFERENCE_VERSION = 2;

export const KEY_COLOR = [250, 249, 246]; // #FAF9F6, fond albâtre de la référence et de l'application
export const KEY_HARD = 14; // distance euclidienne RGB : en dessous, fond (alpha 0)
export const KEY_SOFT = 32; // jusqu'à cette distance : transition progressive ; au-delà, pixel conservé
const MIN_POCKET = 400;     // poche de fond enfermée (pixels d < KEY_HARD) retirée à partir de cette taille
const MARGIN = 6;           // marge (px) autour de la silhouette après recadrage

const distKey = (d, o) => Math.hypot(d[o] - KEY_COLOR[0], d[o + 1] - KEY_COLOR[1], d[o + 2] - KEY_COLOR[2]);

/** Intervalles [début, fin] des indices vrais, en fusionnant les trous ≤ gap. */
function runs(flags, gap = 0) {
  const out = [];
  let start = -1, last = -2;
  flags.forEach((f, i) => {
    if (!f) return;
    if (start < 0) start = i;
    else if (i - last - 1 > gap) { out.push([start, last]); start = i; }
    last = i;
  });
  if (start >= 0) out.push([start, last]);
  return out;
}

/**
 * Rectangles de découpe des vues Face (moitié gauche) et Dos (moitié droite), titres exclus.
 * @returns {{ face: {x0,y0,x1,y1}, dos: {x0,y0,x1,y1}, split: number, top: number, titles: [y0,y1] | null }}
 */
export function findCrops(img) {
  const { width: W, height: H, data } = img;
  const fg = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) if (distKey(data, i * 4) >= KEY_HARD) fg[i] = 1;
  const rowHas = Array.from({ length: H }, (_, y) => { for (let x = 0; x < W; x++) if (fg[y * W + x]) return true; return false; });
  const bands = runs(rowHas);
  if (!bands.length) throw new Error('Illustration de référence vide');
  // Bande principale = la plus haute ; la bande juste au-dessus contient les titres « Face » / « Dos ».
  const main = bands.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  const titles = bands.filter((b) => b[1] < main[0]).pop() || null;
  const top = titles ? Math.round((titles[1] + main[0]) / 2) : 0;
  let bottom = main[1];
  for (const b of bands) if (b[0] > bottom) bottom = b[1]; // ombre au sol éventuellement détachée des pieds
  const colHas = Array.from({ length: W }, (_, x) => { for (let y = main[0]; y <= bottom; y++) if (fg[y * W + x]) return true; return false; });
  const blocks = runs(colHas, Math.round(W * 0.02)).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 2).sort((a, b) => a[0] - b[0]);
  if (blocks.length < 2) throw new Error('Vues Face et Dos introuvables dans l’illustration de référence');
  const split = Math.round((blocks[0][1] + blocks[1][0]) / 2);
  return {
    face: { x0: 0, y0: top, x1: split - 1, y1: H - 1 },
    dos: { x0: split, y0: top, x1: W - 1, y1: H - 1 },
    split, top, titles,
  };
}

/** Copie d'un rectangle (bornes incluses). */
export function crop(img, r) {
  const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(img.data.subarray(((r.y0 + y) * img.width + r.x0) * 4, ((r.y0 + y) * img.width + r.x1 + 1) * 4), y * w * 4);
  return { width: w, height: h, data: out };
}

/**
 * Détourage doux (color keying) sur #FAF9F6. Seuls les pixels reliés (4-connexité) au bord extérieur par des
 * pixels de distance < KEY_SOFT sont traités, ainsi que les poches enfermées assez grandes pour être du fond
 * (≥ MIN_POCKET pixels de distance < KEY_HARD) : les reflets clairs à l'intérieur du corps (blanc des yeux…) restent.
 * Le contour sombre (distance ≫ 32) arrête la propagation : il n'est jamais rogné.
 */
export function keyBackground(sprite, { hard = KEY_HARD, soft = KEY_SOFT, minPocket = MIN_POCKET } = {}) {
  const { width: W, height: H, data } = sprite;
  const n = W * H;
  const d = new Float32Array(n);
  for (let i = 0; i < n; i++) d[i] = distKey(data, i * 4);
  const seen = new Uint8Array(n);
  const stack = new Int32Array(n);
  const region = (seed) => {
    const out = [];
    let sp = 0;
    stack[sp++] = seed; seen[seed] = 1;
    while (sp) {
      const i = stack[--sp];
      out.push(i);
      const x = i % W;
      if (x > 0 && !seen[i - 1] && d[i - 1] < soft) { seen[i - 1] = 1; stack[sp++] = i - 1; }
      if (x < W - 1 && !seen[i + 1] && d[i + 1] < soft) { seen[i + 1] = 1; stack[sp++] = i + 1; }
      if (i >= W && !seen[i - W] && d[i - W] < soft) { seen[i - W] = 1; stack[sp++] = i - W; }
      if (i < n - W && !seen[i + W] && d[i + W] < soft) { seen[i + W] = 1; stack[sp++] = i + W; }
    }
    return out;
  };
  const key = (idx) => {
    for (const i of idx) data[i * 4 + 3] = d[i] < hard ? 0 : Math.round((255 * (d[i] - hard)) / (soft - hard));
  };
  const onBorder = (i) => { const x = i % W; return x === 0 || x === W - 1 || i < W || i >= n - W; };
  for (let i = 0; i < n; i++) {
    if (seen[i] || d[i] >= soft) continue;
    const r = region(i);
    if (r.some(onBorder) || r.filter((k) => d[k] < hard).length >= minPocket) key(r);
  }
  return sprite;
}

/** Rectangle des pixels visibles (alpha > 0). */
function opaqueBox(s) {
  let x0 = s.width, y0 = s.height, x1 = -1, y1 = -1;
  for (let y = 0; y < s.height; y++) for (let x = 0; x < s.width; x++) {
    if (s.data[(y * s.width + x) * 4 + 3]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return { x0, y0, x1, y1 };
}

/** Recadrage serré sur les pixels visibles + marge (pixels transparents). */
export function trimSprite(sprite, margin = MARGIN) {
  const b = opaqueBox(sprite);
  const w = b.x1 - b.x0 + 1 + 2 * margin, h = b.y1 - b.y0 + 1 + 2 * margin;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = b.y0; y <= b.y1; y++) {
    out.set(sprite.data.subarray((y * sprite.width + b.x0) * 4, (y * sprite.width + b.x1 + 1) * 4), ((y - b.y0 + margin) * w + margin) * 4);
  }
  return { width: w, height: h, data: out, box: b };
}

/** Place deux sprites sur une toile commune (même taille, centrés en x, alignés sur le bas). */
export function alignSprites(a, b) {
  const W = Math.max(a.width, b.width), H = Math.max(a.height, b.height);
  const place = (s) => {
    const out = new Uint8ClampedArray(W * H * 4);
    const ox = (W - s.width) >> 1, oy = H - s.height;
    for (let y = 0; y < s.height; y++) out.set(s.data.subarray(y * s.width * 4, (y + 1) * s.width * 4), ((y + oy) * W + ox) * 4);
    return { width: W, height: H, data: out };
  };
  return [place(a), place(b)];
}

// ------------------------------------------------------------------ couleurs (HSL)

export function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

export function hslToRgb(h, s, l) {
  h = ((h % 360) + 360) % 360 / 360;
  if (!s) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255));
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase()}`;

/**
 * Zones de recoloriage (une étiquette par pixel) : 1 peau · 2 cheveux · 3 iris.
 *  • peau    : teinte 8–24°, saturation ≥ 0,24, luminosité 0,2–0,9 (aplats, ombres, modelé ; barbe comprise,
 *              dessinée en bruns chauds dans la référence) ;
 *  • cheveux : tête uniquement, teinte 28–52°, saturation ≥ 0,25, luminosité < 0,62 (blond foncé olive) ;
 *  • iris    : tête uniquement, teinte 180–250°, saturation ≥ 0,12.
 * Exclus : caleçon beige désaturé, contours sombres, ombre au sol, blanc des yeux, pixels semi-transparents.
 */
export function classifyZones(sprite) {
  const { width: W, height: H, data } = sprite;
  const zones = new Uint8Array(W * H);
  let top = H;
  for (let i = 0; i < W * H; i++) if (data[i * 4 + 3] === 255) { top = Math.floor(i / W); break; }
  const headEnd = top + (H - top) / 7.5;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, o = i * 4;
      if (data[o + 3] < 255) continue;
      const [h, s, l] = rgbToHsl(data[o], data[o + 1], data[o + 2]);
      const inHead = y < headEnd;
      if (inHead && h >= 180 && h <= 250 && s >= 0.12) zones[i] = 3;
      else if (inHead && h >= 28 && h <= 52 && s >= 0.25 && l < 0.62) zones[i] = 2;
      else if (h >= 8 && h <= 24 && s >= 0.24 && l > 0.2 && l < 0.9) zones[i] = 1;
    }
  }
  return zones;
}

/** Couleur moyenne d'une zone : [h, s, l] (référence du décalage) et hex (affichage dans le Profil). */
function zoneMean(sprite, zones, z) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < zones.length; i++) if (zones[i] === z) { r += sprite.data[i * 4]; g += sprite.data[i * 4 + 1]; b += sprite.data[i * 4 + 2]; n++; }
  return n ? { hsl: rgbToHsl(r / n, g / n, b / n), hex: toHex([r / n, g / n, b / n]) } : null;
}

/**
 * Recoloriage HSL doux et ciblé : chaque pixel d'une zone garde son écart à la moyenne de la zone (relief,
 * ombres, contours) ; seule la moyenne est déplacée vers la couleur cible. Transformation déterministe par
 * couleur source : aucun bruit ni tramage.
 * @param targets { 1?: '#RRGGBB', 2?: '#RRGGBB', 3?: '#RRGGBB' } — zones absentes : pixels inchangés
 */
export function recolorZones(sprite, zones, refs, targets) {
  const out = new Uint8ClampedArray(sprite.data);
  const shifts = {};
  for (const z of [1, 2, 3]) {
    if (!targets[z] || !refs[z]) continue;
    const [th, ts, tl] = rgbToHsl(...hexToRgb(targets[z]));
    const [rh, rs, rl] = refs[z].hsl;
    shifts[z] = { dh: th - rh, ks: rs ? ts / rs : 1, dl: tl - rl };
  }
  if (!Object.keys(shifts).length) return { ...sprite, data: out };
  const cache = new Map();
  for (let i = 0; i < zones.length; i++) {
    const sh = shifts[zones[i]];
    if (!sh) continue;
    const o = i * 4;
    const key = zones[i] * 16777216 + (out[o] << 16) + (out[o + 1] << 8) + out[o + 2];
    let c = cache.get(key);
    if (!c) {
      const [h, s, l] = rgbToHsl(out[o], out[o + 1], out[o + 2]);
      // Luminosité : décalage atténué aux extrêmes pour préserver contours sombres et reflets
      const nl = l + sh.dl * (1 - Math.abs(2 * l - 1) * 0.6);
      c = hslToRgb(h + sh.dh, Math.min(1, Math.max(0, s * sh.ks)), Math.min(0.98, Math.max(0.02, nl)));
      cache.set(key, c);
    }
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2];
  }
  return { ...sprite, data: out };
}

// ------------------------------------------------------------------ chaîne complète

/** Image source RGBA → { face, dos, refs, meta } : vues natives détourées, zones de recoloriage. */
export function extractMannequin(img) {
  const crops = findCrops(img);
  const build = (r) => trimSprite(keyBackground(crop(img, r)));
  const f = build(crops.face), d = build(crops.dos);
  const [face, dos] = alignSprites(f, d);
  const zFace = classifyZones(face), zDos = classifyZones(dos);
  const refs = { 1: zoneMean(face, zFace, 1), 2: zoneMean(face, zFace, 2), 3: zoneMean(face, zFace, 3) };
  return {
    face: { ...face, zones: zFace },
    dos: { ...dos, zones: zDos },
    refs, // couleurs moyennes de la référence (vue Face) : carnation, cheveux, yeux
    meta: {
      crops,
      // Silhouettes dans l'image source (coordonnées absolues)
      silhouettes: {
        face: { x0: crops.face.x0 + f.box.x0, y0: crops.face.y0 + f.box.y0, x1: crops.face.x0 + f.box.x1, y1: crops.face.y0 + f.box.y1 },
        dos: { x0: crops.dos.x0 + d.box.x0, y0: crops.dos.y0 + d.box.y0, x1: crops.dos.x0 + d.box.x1, y1: crops.dos.y0 + d.box.y1 },
      },
    },
  };
}

/**
 * Vue du mannequin : pixels de la référence à l'identique, sauf pour les couleurs choisies explicitement dans le
 * Profil (avatar.carnation / cheveux / yeux non nuls). Les deux vues reçoivent le même décalage (références Face).
 */
export function mannequinView(m, view, avatar) {
  const v = m[view];
  const targets = {};
  if (avatar?.carnation) targets[1] = avatar.carnation;
  if (avatar?.cheveux) targets[2] = avatar.cheveux;
  if (avatar?.yeux && view === 'face') targets[3] = avatar.yeux;
  if (!Object.keys(targets).length) return v;
  return recolorZones(v, v.zones, m.refs, targets);
}

let cache = null;

/** Charge et traite l'illustration de référence (une seule fois par session). */
export function loadMannequin(url = `${import.meta.env?.BASE_URL || '/'}${REFERENCE_PATH}?v=${REFERENCE_VERSION}`) {
  if (!cache) {
    cache = new Promise((resolve, reject) => {
      const im = new Image();
      im.decoding = 'async';
      im.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = im.naturalWidth; c.height = im.naturalHeight;
          const ctx = c.getContext('2d', { willReadFrequently: true });
          ctx.drawImage(im, 0, 0);
          const { data } = ctx.getImageData(0, 0, c.width, c.height);
          resolve(extractMannequin({ width: c.width, height: c.height, data }));
        } catch (e) { reject(e); }
      };
      im.onerror = () => reject(new Error(`Illustration de référence introuvable (${url})`));
      im.src = url;
    });
    cache.catch(() => { cache = null; }); // nouvel essai possible après une erreur réseau
  }
  return cache;
}
