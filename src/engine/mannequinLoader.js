// Mannequin de base (vues Face et Dos en sous-vêtement) extrait de l'illustration de référence
// public/assets/mannequin_reference.png — aucun dessin procédural du corps ni du visage.
//
// Chaîne de traitement (exécutée une seule fois, résultat mis en cache) :
//  1. Fond      : couleur médiane des quatre coins (≈ #FAF9F6, légèrement altérée par la compression).
//  2. Découpe   : bandes horizontales de pixels « non fond » ; la première bande, basse, contient les titres
//                 « Face » / « Dos » et est exclue ; dans la bande principale, les deux blocs de colonnes les plus
//                 larges donnent la vue Face (gauche) et la vue Dos (droite), ombre au sol comprise.
//  3. Grille    : l'illustration est du pixel art agrandi d'un facteur non entier (≈ 5,87 × 5,74 px). La période et
//                 la phase de la grille native sont mesurées par analyse spectrale des gradients (somme des
//                 variations de couleur par colonne, puis par ligne).
//  4. Rééchant. : nearest-neighbor sur la grille native — chaque cellule prend la couleur médiane de son cœur
//                 (60 % central), ce qui élimine le bruit et le flou JPEG des bords de cellule.
//  5. Palette   : les couleurs quasi identiques (écart RGB ≤ 10) sont fusionnées → aplats parfaitement unis.
//  6. Fond      : remplissage depuis les bords (flood-fill 4-connexe) avec tolérance douce : alpha 0 près du fond,
//                 alpha progressif dans la zone de transition ; le contour sombre stoppe le remplissage, donc le
//                 caleçon beige et l'ombre grise au sol restent intacts. Le liseré clair d'anticrénelage qui borde
//                 le contour côté fond est ensuite retiré (removeHalo).
//  7. Zones     : peau (barbe comprise), cheveux et iris sont repérés pour le recoloriage ciblé du profil.
//
// Les fonctions de traitement travaillent sur des images { width, height, data: Uint8ClampedArray RGBA } :
// testables sans navigateur. Seule loadMannequin() utilise le DOM (Image + canvas hors écran).

export const REFERENCE_PATH = 'assets/mannequin_reference.png';
// À incrémenter si l'illustration change : le service worker sert /assets/ en « cache d'abord ».
export const REFERENCE_VERSION = 1;

const BG_THRESHOLD = 14;    // écart max (RGB) au fond pour qu'un pixel source soit considéré comme fond
const MERGE_TOLERANCE = 10; // fusion des couleurs de palette
const FILL_HARD = 9;        // flood-fill : alpha 0 jusqu'à cet écart au fond…
const FILL_SOFT = 16;       // …puis alpha progressif jusqu'à celui-ci (au-delà, le remplissage s'arrête)

const dist = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
const px = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; };

/** Couleur de fond : médiane des quatre zones de coin (8 × 8 px). */
export function estimateBackground(img) {
  const s = [[], [], []];
  const k = 8;
  for (const [cx, cy] of [[0, 0], [img.width - k, 0], [0, img.height - k], [img.width - k, img.height - k]]) {
    for (let y = cy; y < cy + k; y++) for (let x = cx; x < cx + k; x++) { const p = px(img, x, y); s[0].push(p[0]); s[1].push(p[1]); s[2].push(p[2]); }
  }
  return s.map((a) => a.sort((u, v) => u - v)[a.length >> 1]);
}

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
 * Rectangles des vues Face (gauche) et Dos (droite), titres exclus.
 * @returns {{ face: {x0,y0,x1,y1}, dos: {x0,y0,x1,y1}, titles: [y0,y1] | null }}
 */
export function findFigures(img, bg = estimateBackground(img)) {
  const { width: W, height: H } = img;
  const fg = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (dist(px(img, x, y), bg) > BG_THRESHOLD) fg[y * W + x] = 1;
  const rowHas = Array.from({ length: H }, (_, y) => { for (let x = 0; x < W; x++) if (fg[y * W + x]) return true; return false; });
  const bands = runs(rowHas);
  if (!bands.length) throw new Error('Illustration de référence vide');
  // Bande principale = la plus haute ; tout ce qui est au-dessus (titres « Face » / « Dos ») est exclu.
  const main = bands.reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
  const titles = bands.filter((b) => b[1] < main[0]).pop() || null;
  // L'ombre au sol, détachée des pieds de quelques lignes, est rattachée à la bande principale.
  let [y0, y1] = main;
  for (const b of bands) if (b[0] > y1 && b[0] - y1 <= H * 0.03) y1 = b[1];
  const colHas = Array.from({ length: W }, (_, x) => { for (let y = y0; y <= y1; y++) if (fg[y * W + x]) return true; return false; });
  const blocks = runs(colHas, Math.round(W * 0.02)).sort((a, b) => (b[1] - b[0]) - (a[1] - a[0])).slice(0, 2).sort((a, b) => a[0] - b[0]);
  if (blocks.length < 2) throw new Error('Vues Face et Dos introuvables dans l’illustration de référence');
  const rect = ([x0, x1]) => {
    // Hauteur propre à chaque vue (lignes contenant au moins un pixel dans ses colonnes)
    let top = y1, bottom = y0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (fg[y * W + x]) { if (y < top) top = y; if (y > bottom) bottom = y; break; }
    return { x0, y0: top, x1, y1: bottom };
  };
  return { face: rect(blocks[0]), dos: rect(blocks[1]), titles };
}

/** Amplitude et phase de la composante de période p d'un profil de gradients. */
function component(g, p) {
  let re = 0, im = 0;
  const w = (2 * Math.PI) / p;
  for (let n = 0; n < g.length; n++) { re += g[n] * Math.cos(w * n); im -= g[n] * Math.sin(w * n); }
  return { mag: Math.hypot(re, im), period: p, phase: ((Math.atan2(im, re) / w) % p + p) % p };
}

/**
 * Période et phase dominantes d'un profil de gradients (recherche spectrale fine). Si une sous-harmonique
 * (p/2, p/3) reste forte, c'est elle la vraie grille : une zone d'aplats larges peut favoriser un multiple.
 */
function dominantPeriod(g, min = 4, max = 12, step = 0.005) {
  let best = component(g, min);
  for (let p = min + step; p <= max; p += step) { const c = component(g, p); if (c.mag > best.mag) best = c; }
  for (const k of [3, 2]) {
    const base = best.period / k;
    if (base < min) continue;
    let sub = component(g, base);
    for (let p = base * 0.98; p <= base * 1.02; p += step) { const c = component(g, p); if (c.mag > sub.mag) sub = c; }
    if (sub.mag >= best.mag * 0.6) return sub;
  }
  return best;
}

/**
 * Grille native du pixel art dans un rectangle : période (px source par pixel natif) et origine d'une
 * frontière de cellule, en x et en y.
 */
export function estimateGrid(img, r) {
  const lum = (x, y) => { const p = px(img, x, y); return p[0] * 0.299 + p[1] * 0.587 + p[2] * 0.114; };
  const gx = new Float64Array(r.x1 - r.x0);
  const gy = new Float64Array(r.y1 - r.y0);
  for (let y = r.y0; y < r.y1; y++) {
    for (let x = r.x0; x < r.x1; x++) {
      const l = lum(x, y);
      gx[x - r.x0] += Math.abs(lum(x + 1, y) - l);
      gy[y - r.y0] += Math.abs(lum(x, y + 1) - l);
    }
  }
  const X = dominantPeriod(gx), Yp = dominantPeriod(gy);
  // La phase repère un maximum de gradient, c.-à-d. une frontière entre deux cellules (entre n et n+1).
  return { px: X.period, py: Yp.period, ox: r.x0 + X.phase + 0.5, oy: r.y0 + Yp.phase + 0.5 };
}

const median = (a) => { a.sort((u, v) => u - v); return a[a.length >> 1]; };

/**
 * Rééchantillonnage nearest-neighbor sur la grille native : une valeur par cellule (médiane du cœur de cellule).
 * Les cellules qui débordent du rectangle sont complétées par la couleur de fond.
 */
export function resampleToGrid(img, r, grid, bg) {
  const { px: P, py: Q } = grid;
  const startX = grid.ox - Math.ceil((grid.ox - r.x0) / P + 1) * P;
  const startY = grid.oy - Math.ceil((grid.oy - r.y0) / Q + 1) * Q;
  const w = Math.ceil((r.x1 + 1 - startX) / P) + 1;
  const h = Math.ceil((r.y1 + 1 - startY) / Q) + 1;
  const data = new Uint8ClampedArray(w * h * 4);
  const cx0 = P * 0.2, cx1 = P * 0.8, cy0 = Q * 0.2, cy1 = Q * 0.8; // cœur de cellule (60 %)
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const ax = startX + i * P, ay = startY + j * Q;
      const s = [[], [], []];
      for (let y = Math.ceil(ay + cy0); y <= Math.floor(ay + cy1); y++) {
        for (let x = Math.ceil(ax + cx0); x <= Math.floor(ax + cx1); x++) {
          if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
          const p = px(img, x, y);
          s[0].push(p[0]); s[1].push(p[1]); s[2].push(p[2]);
        }
      }
      const o = (j * w + i) * 4;
      const c = s[0].length ? s.map(median) : bg;
      data[o] = c[0]; data[o + 1] = c[1]; data[o + 2] = c[2]; data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

/**
 * Fusion des couleurs quasi identiques (bruit JPEG résiduel) : regroupement glouton par fréquence décroissante,
 * chaque groupe prend la couleur moyenne pondérée de ses membres. Retourne la palette finale.
 */
export function mergePalette(sprite, tol = MERGE_TOLERANCE) {
  const d = sprite.data;
  const counts = new Map();
  for (let i = 0; i < d.length; i += 4) { const k = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; counts.set(k, (counts.get(k) || 0) + 1); }
  const colors = [...counts].map(([k, n]) => ({ c: [k >> 16, (k >> 8) & 255, k & 255], n })).sort((a, b) => b.n - a.n);
  const groups = [];
  const mapTo = new Map();
  for (const col of colors) {
    let g = groups.find((gr) => dist(gr.seed, col.c) <= tol);
    if (!g) { g = { seed: col.c, sum: [0, 0, 0], n: 0 }; groups.push(g); }
    g.sum[0] += col.c[0] * col.n; g.sum[1] += col.c[1] * col.n; g.sum[2] += col.c[2] * col.n; g.n += col.n;
    mapTo.set((col.c[0] << 16) | (col.c[1] << 8) | col.c[2], g);
  }
  for (const g of groups) g.color = g.sum.map((v) => Math.round(v / g.n));
  for (let i = 0; i < d.length; i += 4) {
    const g = mapTo.get((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]);
    d[i] = g.color[0]; d[i + 1] = g.color[1]; d[i + 2] = g.color[2];
  }
  return groups.map((g) => g.color);
}

/**
 * Fond → transparent par remplissage depuis les bords (4-connexe), tolérance douce :
 * écart au fond ≤ hard : alpha 0 ; entre hard et soft : alpha progressif ; au-delà : pixel conservé, arrêt.
 * Second passage : les poches de fond enfermées par la silhouette (entre les jambes, fermées en bas par l'ombre
 * au sol ; entre le bras et le torse) sont retirées si elles dépassent minPocket pixels — les petits reflets
 * clairs du corps, plus petits et plus éloignés de la couleur du fond, sont conservés.
 */
export function removeBackground(sprite, bg, { hard = FILL_HARD, soft = FILL_SOFT, minPocket = 6 } = {}) {
  const { width: W, height: H, data } = sprite;
  const e = (i) => dist([data[i * 4], data[i * 4 + 1], data[i * 4 + 2]], bg);
  const seen = new Uint8Array(W * H);
  const flood = (seeds, limit, apply) => {
    const stack = [...seeds];
    const region = [];
    seeds.forEach((i) => { seen[i] = 1; });
    while (stack.length) {
      const i = stack.pop();
      const d = e(i);
      if (d > limit) continue;
      region.push(i);
      if (apply) data[i * 4 + 3] = d <= hard ? 0 : Math.round(255 * (d - hard) / (soft - hard));
      const x = i % W, y = (i - x) / W;
      for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (!seen[j]) { seen[j] = 1; stack.push(j); }
      }
    }
    return region;
  };
  const border = [];
  for (let x = 0; x < W; x++) border.push(x, (H - 1) * W + x);
  for (let y = 1; y < H - 1; y++) border.push(y * W, y * W + W - 1);
  flood([...new Set(border)], soft, true);
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || e(i) > hard) continue;
    const region = flood([i], hard, false);
    if (region.length >= minPocket) for (const k of region) data[k * 4 + 3] = 0;
  }
}

/**
 * Liseré d'anticrénelage : dans la référence, le contour sombre est bordé côté fond par une rangée de pixels
 * clairs et grisâtres (mélange fond + contour). Trop éloignés du fond pour le flood-fill, ils dessinent un halo
 * blanchâtre une fois le fond retiré. Un pixel est retiré s'il touche le vide (4-voisins), reste assez proche du
 * fond (écart ≤ maxDist), est peu saturé (max − min ≤ maxChroma) et jouxte (4-voisins) un pixel nettement plus
 * sombre (le contour). L'ombre au sol, uniforme, n'a pas de voisin plus sombre à son bord extérieur : conservée.
 */
export function removeHalo(sprite, bg, { maxDist = 115, maxChroma = 36, darker = 40, passes = 2 } = {}) {
  const { width: W, height: H, data } = sprite;
  const lum = (i) => data[i * 4] * 0.299 + data[i * 4 + 1] * 0.587 + data[i * 4 + 2] * 0.114;
  for (let pass = 0; pass < passes; pass++) {
    const drop = [];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, o = i * 4;
        if (data[o + 3] === 0) continue;
        const c = [data[o], data[o + 1], data[o + 2]];
        if (dist(c, bg) > maxDist || Math.max(...c) - Math.min(...c) > maxChroma) continue;
        let touchesVoid = false, nextToOutline = false;
        for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) { touchesVoid = true; continue; }
          const j = ny * W + nx;
          if (data[j * 4 + 3] === 0) touchesVoid = true;
          else if (lum(i) - lum(j) > darker) nextToOutline = true;
        }
        if (touchesVoid && nextToOutline) drop.push(o);
      }
    }
    if (!drop.length) break;
    for (const o of drop) data[o + 3] = 0;
  }
}

/** Recadrage serré sur les pixels visibles + marge d'un pixel natif. */
export function trimSprite(sprite, margin = 1) {
  const { width: W, height: H, data } = sprite;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (data[(y * W + x) * 4 + 3]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  x0 = Math.max(0, x0 - margin); y0 = Math.max(0, y0 - margin); x1 = Math.min(W - 1, x1 + margin); y1 = Math.min(H - 1, y1 + margin);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(data.subarray(((y + y0) * W + x0) * 4, ((y + y0) * W + x1 + 1) * 4), y * w * 4);
  return { width: w, height: h, data: out };
}

/** Place deux sprites sur une toile commune (même taille, centrés en x, alignés sur le bas) pour l'affichage côte à côte. */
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

/**
 * Zones de recoloriage (une étiquette par pixel natif) : 1 peau · 2 cheveux · 3 iris.
 * Plages mesurées sur la palette de la référence :
 *  • peau    : teinte 8–24°, saturation ≥ 0,24, luminosité 0,2–0,9 (aplats, ombres et modelé chauds) ;
 *  • cheveux : tête uniquement, teinte 28–48°, saturation ≥ 0,3, luminosité < 0,6 (blond olive) ;
 *  • iris    : tête uniquement, teinte 180–250°, saturation ≥ 0,12.
 * La barbe de 3 jours de la référence est dessinée en bruns de peau : elle suit la carnation.
 * Exclus d'office : caleçon (beige désaturé, teinte ≥ 25° ou saturation < 0,24), contours sombres, ombre au sol,
 * blanc des yeux et reflets (luminosité > 0,9).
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
      else if (inHead && h >= 28 && h <= 48 && s >= 0.3 && l < 0.6) zones[i] = 2;
      else if (h >= 8 && h <= 24 && s >= 0.24 && l > 0.2 && l < 0.9) zones[i] = 1;
    }
  }
  return zones;
}

/** Couleur moyenne (HSL) d'une zone, pondérée par le nombre de pixels : référence du décalage. */
function zoneMean(sprite, zones, z) {
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < zones.length; i++) if (zones[i] === z) { r += sprite.data[i * 4]; g += sprite.data[i * 4 + 1]; b += sprite.data[i * 4 + 2]; n++; }
  return n ? rgbToHsl(r / n, g / n, b / n) : null;
}

/**
 * Recoloriage HSL doux et ciblé : chaque pixel d'une zone garde son écart à la moyenne de la zone (relief,
 * ombres, contours), seule la moyenne est déplacée vers la couleur cible. Transformation déterministe par
 * couleur : la palette ne grossit pas, aucun tramage.
 * @param targets { 1?: '#RRGGBB', 2?: '#RRGGBB', 3?: '#RRGGBB' } — zones absentes : pixels inchangés
 */
export function recolorZones(sprite, zones, refs, targets) {
  const out = new Uint8ClampedArray(sprite.data);
  const shifts = {};
  for (const z of [1, 2, 3]) {
    if (!targets[z] || !refs[z]) continue;
    const [th, ts, tl] = rgbToHsl(...hexToRgb(targets[z]));
    const [rh, rs, rl] = refs[z];
    shifts[z] = { dh: th - rh, ks: rs ? ts / rs : 1, dl: tl - rl };
  }
  if (!Object.keys(shifts).length) return { ...sprite, data: out };
  const cache = new Map();
  for (let i = 0; i < zones.length; i++) {
    const sh = shifts[zones[i]];
    if (!sh) continue;
    const o = i * 4;
    const key = (zones[i] << 24) | (out[o] << 16) | (out[o + 1] << 8) | out[o + 2];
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

/** Image source RGBA → { face, dos } : sprites natifs nets, fond transparent, zones de recoloriage. */
export function extractMannequin(img) {
  const bg = estimateBackground(img);
  const rects = findFigures(img, bg);
  const build = (r) => {
    const grid = estimateGrid(img, r);
    const sprite = resampleToGrid(img, r, grid, bg);
    mergePalette(sprite);
    removeBackground(sprite, bg);
    removeHalo(sprite, bg);
    return { sprite: trimSprite(sprite), grid };
  };
  const f = build(rects.face), d = build(rects.dos);
  const [face, dos] = alignSprites(f.sprite, d.sprite);
  const pack = (sprite) => {
    const zones = classifyZones(sprite);
    return { ...sprite, zones, refs: { 1: zoneMean(sprite, zones, 1), 2: zoneMean(sprite, zones, 2), 3: zoneMean(sprite, zones, 3) } };
  };
  return { face: pack(face), dos: pack(dos), meta: { background: bg, rects, grid: { face: f.grid, dos: d.grid } } };
}

/**
 * Sprite d'une vue, recoloré seulement pour les couleurs choisies manuellement dans le Profil
 * (avatar.source.* === 'avatar') ; sinon pixels de la référence à l'identique.
 * Les références de couleur sont celles de la vue Face (les deux vues reçoivent le même décalage).
 */
export function mannequinView(m, view, avatar) {
  const v = m[view];
  const src = avatar?.source || {};
  const targets = {};
  if (src.carnation === 'avatar') targets[1] = avatar.carnation;
  if (src.cheveux === 'avatar') targets[2] = avatar.cheveux;
  if (src.yeux === 'avatar' && view === 'face') targets[3] = avatar.yeux;
  if (!Object.keys(targets).length) return v;
  return recolorZones(v, v.zones, m.face.refs, targets);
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
          ctx.imageSmoothingEnabled = false;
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
