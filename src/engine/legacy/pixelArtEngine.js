// Ancien moteur 128 × 192 — conservé pour la silhouette femme en attendant ses patrons haute définition.
// Moteur de rendu Pixel Art 2D — 100 % local (tableaux de pixels + Canvas 2D), sans dépendance.
//
// Grille logique : 128 × 192 pixels (affichée en `image-rendering: pixelated`, jamais lissée).
// Une figure = pile de calques (Layer) composés de l'arrière vers l'avant. Chaque calque contient :
//  • parts   : identifiant de pièce par pixel (0 = vide) — une pièce = une zone de patron (buste, manche…) ;
//  • tone    : gabarit en niveaux de gris éclairés (0–1), calculé par pièce (ombrage éditorial 3–4 valeurs) ;
//  • detail  : tracés superposés (contour, couture, fermeture éclair, poches, boutons, reflets).
// La couleur n'est appliquée qu'à la composition :
//  • vêtements : code_hex fusionné au gabarit (multiplication calibrée sous le ton moyen, écran au-dessus :
//    ombres et plis conservés), motif procédural (rayures, carreaux, maille…) appliqué dans le masque ;
//  • peau et cheveux : remplacement de palette (palette shifting) — le ton choisit l'une des 4 nuances
//    dérivées de la carnation / couleur de cheveux de l'avatar.
// Contours : 1 pixel brun-anthracite #2A2927 (jamais de noir pur).

export const W = 128;
export const H = 192;
export const OUTLINE = '#2A2927';
export const BACKGROUND = '#FAF9F6';

/** Tons du gabarit : lumière, ton moyen (= couleur exacte de la pièce), ombre douce, ombre portée. */
export const TONE = { light: 0.95, base: 0.86, mid: 0.76, shadow: 0.64 };

// ------------------------------------------------------------------ couleurs
export const hexToRgb = (hex) => {
  const n = parseInt(String(hex || '#808080').replace('#', '').padEnd(6, '0').slice(0, 6), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgbToHex = (c) => `#${c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const WHITE = [255, 255, 255];
const luminance = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;

function rgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function hslToRgb([h, s, l]) {
  h = ((h % 360) + 360) % 360 / 360;
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}
/** Décale teinte (°), saturation et luminosité (valeurs absolues, −1…1). */
export function shiftHsl(rgb, dh = 0, ds = 0, dl = 0) {
  const [h, s, l] = rgbToHsl(rgb);
  return hslToRgb([h + dh, Math.min(1, Math.max(0, s + ds)), Math.min(1, Math.max(0, l + dl))]);
}

/**
 * Palette de 4 nuances (lumière → ombre profonde) pour le remplacement de palette de la peau et des cheveux.
 * warmth : −1 (sous-ton froid : ombres rosées) … +1 (chaud : ombres cuivrées).
 */
export function rampFrom(hex, { warmth = 0, kind = 'skin' } = {}) {
  const c = hexToRgb(hex);
  const hueShadow = kind === 'skin' ? -4 - 6 * warmth : -3;
  return kind === 'skin'
    ? [shiftHsl(c, 2, -0.02, 0.07), c, shiftHsl(c, hueShadow, 0.04, -0.09), shiftHsl(c, hueShadow * 1.5, 0.06, -0.2)]
    : [shiftHsl(c, 0, -0.03, 0.1), c, shiftHsl(c, -2, 0, -0.1), shiftHsl(c, -4, 0, -0.18)];
}

/**
 * Fusion lumineuse calibrée : le ton moyen du gabarit (TONE.base) restitue exactement la couleur ;
 * en dessous, multiplication (ombres) ; au-dessus, écran atténué (reflets), sans perdre la teinte.
 */
export function shade(rgb, tone) {
  if (tone <= TONE.base) {
    const k = tone / TONE.base;
    // Couleurs très foncées : ombre plancher pour garder 3 valeurs lisibles
    const lift = luminance(rgb) < 0.12 ? 10 * (1 - k) : 0;
    return rgb.map((v) => v * k + lift * 0.3);
  }
  const u = (tone - TONE.base) / (1 - TONE.base);
  return rgb.map((v) => v + (255 - v) * u * 0.45);
}

/** Choix de nuance d'une palette selon le ton du gabarit. */
export function paletteTone(ramp, tone) {
  if (tone >= 0.92) return ramp[0];
  if (tone >= 0.82) return ramp[1];
  if (tone >= 0.7) return ramp[2];
  return ramp[3];
}

// ------------------------------------------------------------------ motifs procéduraux
const hash = (x, y) => {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
/** Couleur d'accent contrastée pour un motif (rayure, carreau, impression). */
const accentOf = (c) => (luminance(c) > 0.55 ? shiftHsl(c, 0, 0.05, -0.32) : mix(c, [244, 240, 230], 0.55));
const PIED_DE_POULE = ['1100', '1110', '0011', '0110'];

/**
 * Couleur de base d'un pixel selon le motif de la fiche (dressing.json → motif).
 * @param motif Uni | Rayé | Carreaux | Chiné | Côtelé | Torsadé | Imprimé | Pied-de-poule | Fleuri | maille
 */
export function patternColor(base, motif, x, y, { wide = false } = {}) {
  switch (motif) {
    case 'Rayé':
      return (wide ? y % 8 < 3 : y % 4 === 0) ? accentOf(base) : base;
    case 'Carreaux': {
      if (x % 8 === 0 || y % 8 === 0) return shiftHsl(base, 0, 0, -0.14);
      return (Math.floor(x / 8) + Math.floor(y / 8)) % 2 ? shiftHsl(base, 0, 0, -0.05) : base;
    }
    case 'Pied-de-poule':
      return PIED_DE_POULE[y % 4][x % 4] === '1' ? accentOf(base) : base;
    case 'Chiné':
      return shiftHsl(base, 0, -0.03, (hash(x, y) - 0.5) * 0.12);
    case 'Côtelé':
      return x % 2 === 0 ? shiftHsl(base, 0, 0, -0.05) : base;
    case 'Torsadé':
      return (y + Math.abs((x % 6) - 3)) % 6 < 2 ? shiftHsl(base, 0, 0, -0.07) : base;
    case 'Imprimé':
    case 'Fleuri': {
      const cell = hash(Math.floor(x / 5), Math.floor(y / 5));
      const cx = 1 + Math.floor(hash(Math.floor(x / 5) + 7, Math.floor(y / 5)) * 3), cy = 1 + Math.floor(cell * 3);
      return cell < 0.55 && x % 5 === cx && (y % 5 === cy || (motif === 'Fleuri' && y % 5 === cy + 1)) ? accentOf(base) : base;
    }
    case 'maille': // texture de maille discrète (pièce tricotée unie)
      return (x + (y % 2)) % 2 === 0 && y % 3 === 0 ? shiftHsl(base, 0, 0, -0.035) : base;
    default:
      return base;
  }
}

// ------------------------------------------------------------------ calque et primitives
/**
 * Un calque de la pile. Les patrons (pixelPatterns.js) y dessinent des pièces avec les primitives
 * de Part, puis des tracés de détail ; finish() calcule l'ombrage et les contours.
 */
export class Layer {
  constructor(name = '') {
    this.name = name;
    this.parts = [];
    this.part = new Uint8Array(W * H); // index de pièce + 1
    this.tone = new Float32Array(W * H);
    this.detail = new Uint8Array(W * H); // 0 aucun, voir DETAIL
    this.folds = [];
    this.lines = [];
  }

  /**
   * Nouvelle pièce.
   * @param opts { color: null (couleur du vêtement) | '#RRGGBB' | 'skin' | 'hair' | 'eyes',
   *               pattern = true, rib = false (côtes verticales), shading = 'volume' | 'flat', seam = true,
   *               outline = true }
   */
  add(opts = {}) {
    const p = new Part(this.parts.length + 1, { pattern: true, shading: 'volume', seam: true, outline: true, ...opts });
    this.parts.push(p);
    return p;
  }

  /** Pli ou ombre interne : ligne au ton « mid » à l'intérieur des pièces. */
  fold(points, tone = TONE.mid) { this.folds.push({ points, tone }); return this; }
  /** Tracé de détail : kind = 'dark' | 'light' | 'outline' | 'button' | 'metal'. */
  line(points, kind = 'dark', { anywhere = false } = {}) { this.lines.push({ points, kind, anywhere }); return this; }
  dot(x, y, kind = 'dark', opts) { return this.line([[x, y], [x, y]], kind, opts); }

  finish() {
    // 1. Pièces dans l'ordre : chacune recouvre les précédentes, ombrée dans son propre masque
    for (const p of this.parts) {
      shadePart(p);
      for (let i = 0; i < W * H; i++) {
        if (!p.mask[i]) continue;
        this.part[i] = p.id;
        this.tone[i] = p.tone[i];
      }
    }
    // 2. Plis (ton plus sombre, sans changer de couleur)
    for (const f of this.folds) {
      plot(f.points, (x, y) => { const i = y * W + x; if (this.part[i]) this.tone[i] = Math.min(this.tone[i], f.tone); });
    }
    // 3. Contour de silhouette (1 px intérieur) et coutures entre pièces
    const P = this.part;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = y * W + x, id = P[i];
        if (!id) continue;
        const part = this.parts[id - 1];
        const out = (xx, yy) => xx < 0 || yy < 0 || xx >= W || yy >= H || !P[yy * W + xx];
        if (part.opts.outline && (out(x - 1, y) || out(x + 1, y) || out(x, y - 1) || out(x, y + 1))) { this.detail[i] = DETAIL.outline; continue; }
        const r = x + 1 < W ? P[i + 1] : 0, b = y + 1 < H ? P[i + W] : 0;
        if (part.opts.seam && ((r && r !== id && this.parts[r - 1].opts.seam) || (b && b !== id && this.parts[b - 1].opts.seam))) this.detail[i] = DETAIL.dark;
      }
    }
    // 4. Tracés de détail (au-dessus, limités aux pixels du calque sauf mention contraire)
    for (const l of this.lines) {
      plot(l.points, (x, y) => {
        const i = y * W + x;
        if (l.anywhere || this.part[i]) {
          if (!this.part[i]) { this.part[i] = this.parts.length ? this.parts[0].id : 0; }
          if (this.part[i]) this.detail[i] = DETAIL[l.kind] ?? DETAIL.dark;
        }
      });
    }
    return this;
  }
}

export const DETAIL = { outline: 1, dark: 2, light: 3, button: 4, metal: 5, deep: 6 };

class Part {
  constructor(id, opts) {
    this.id = id;
    this.opts = opts;
    this.mask = new Uint8Array(W * H);
    this.tone = new Float32Array(W * H);
  }
  set(x, y, v = 1) { if (x >= 0 && y >= 0 && x < W && y < H) this.mask[y * W + x] = v; }

  /** Polygone (règle pair-impair, centres de pixels). points : [[x, y], …] */
  poly(points, v = 1) {
    let y0 = Infinity, y1 = -Infinity;
    for (const [, y] of points) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) {
      const cy = y + 0.5, xs = [];
      for (let k = 0; k < points.length; k++) {
        const [ax, ay] = points[k], [bx, by] = points[(k + 1) % points.length];
        if ((ay <= cy && by > cy) || (by <= cy && ay > cy)) xs.push(ax + ((cy - ay) / (by - ay)) * (bx - ax));
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        for (let x = Math.ceil(xs[k] - 0.5); x <= Math.floor(xs[k + 1] - 0.5); x++) this.set(x, y, v);
      }
    }
    return this;
  }
  /** Ellipse pleine. */
  ellipse(cx, cy, rx, ry, v = 1) {
    for (let y = Math.floor(cy - ry - 1); y <= Math.ceil(cy + ry + 1); y++) {
      for (let x = Math.floor(cx - rx - 1); x <= Math.ceil(cx + rx + 1); x++) {
        const dx = (x + 0.5 - cx) / rx, dy = (y + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.set(x, y, v);
      }
    }
    return this;
  }
  rect(x0, y0, x1, y1, v = 1) { return this.poly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], v); }
  /**
   * Trait épais le long d'une ligne brisée (bras, jambe, manche, jambe de pantalon) :
   * quadrilatère par segment + disque à chaque articulation. widths = demi-largeurs par point.
   */
  stroke(points, widths, { caps = true, v = 1 } = {}) {
    for (let k = 0; k + 1 < points.length; k++) {
      const [ax, ay] = points[k], [bx, by] = points[k + 1];
      const len = Math.hypot(bx - ax, by - ay) || 1;
      const nx = -(by - ay) / len, ny = (bx - ax) / len;
      const wa = widths[k], wb = widths[k + 1];
      this.poly([[ax + nx * wa, ay + ny * wa], [bx + nx * wb, by + ny * wb], [bx - nx * wb, by - ny * wb], [ax - nx * wa, ay - ny * wa]], v);
      if (caps || (k > 0)) this.ellipse(ax, ay, wa, wa, v);
    }
    if (caps) this.ellipse(points[points.length - 1][0], points[points.length - 1][1], widths[widths.length - 1], widths[widths.length - 1], v);
    return this;
  }
  /** Efface (encolure, ouverture) : mêmes primitives avec v = 0. */
  erasePoly(points) { return this.poly(points, 0); }
  eraseEllipse(cx, cy, rx, ry) { return this.ellipse(cx, cy, rx, ry, 0); }
  /** Ne conserve que les pixels pour lesquels keep(x, y) est vrai (rentré dans le pantalon, longueur). */
  clip(keep) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (this.mask[y * W + x] && !keep(x, y)) this.mask[y * W + x] = 0;
    return this;
  }
  /** Retire les pixels couverts par une autre pièce (pour superposer proprement). */
  minus(other) { for (let i = 0; i < W * H; i++) if (other.mask[i]) this.mask[i] = 0; return this; }
}

/**
 * Ombrage éditorial d'une pièce : lumière venant de la gauche de l'image et du haut.
 * Par ligne, chaque segment de la pièce reçoit : reflet le long du bord gauche, ton de base au centre,
 * ombre douce sur les 3 px de droite, ombre plus marquée sur le dernier pixel ; bas de pièce légèrement assombri.
 */
function shadePart(p) {
  const { mask, tone } = p;
  if (p.opts.shading === 'flat') { for (let i = 0; i < W * H; i++) if (mask[i]) tone[i] = TONE.base; return; }
  let yTop = H, yBot = -1;
  for (let i = 0; i < W * H; i++) if (mask[i]) { const y = Math.floor(i / W); yTop = Math.min(yTop, y); yBot = Math.max(yBot, y); }
  for (let y = yTop; y <= yBot; y++) {
    let x = 0;
    while (x < W) {
      if (!mask[y * W + x]) { x++; continue; }
      const x0 = x;
      while (x < W && mask[y * W + x]) x++;
      const x1 = x - 1, span = x1 - x0 + 1;
      for (let xx = x0; xx <= x1; xx++) {
        const dl = xx - x0, dr = x1 - xx;
        let t = TONE.base;
        if (span >= 4 && dl === 1) t = TONE.light;
        if (dr <= Math.min(3, Math.floor(span / 3))) t = TONE.mid;
        if (dr === 0 && span >= 3) t = TONE.shadow;
        // Dessous des volumes (bas de manche, bas de pièce) : 1 px plus sombre
        if (y === yBot || !mask[(y + 1) * W + xx]) t = Math.min(t, TONE.mid);
        if (p.opts.rib && span >= 3 && xx % 2 === 1) t = Math.min(t, TONE.mid);
        tone[y * W + xx] = t;
      }
    }
  }
}

/** Trace une ligne brisée pixel par pixel (Bresenham). */
function plot(points, fn) {
  for (let k = 0; k < points.length; k++) {
    let [x0, y0] = points[k].map(Math.round);
    const [x1, y1] = (points[k + 1] || points[k]).map(Math.round);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    for (;;) {
      if (x0 >= 0 && y0 >= 0 && x0 < W && y0 < H) fn(x0, y0);
      if (x0 === x1 && y0 === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
    if (!points[k + 1]) break;
  }
}

// ------------------------------------------------------------------ composition
/**
 * Image RGBA vierge (fond albâtre).
 * @returns { width, height, data: Uint8ClampedArray }
 */
export function createImage(bg = BACKGROUND) {
  const data = new Uint8ClampedArray(W * H * 4);
  const c = hexToRgb(bg);
  for (let i = 0; i < W * H; i++) { data[i * 4] = c[0]; data[i * 4 + 1] = c[1]; data[i * 4 + 2] = c[2]; data[i * 4 + 3] = 255; }
  return { width: W, height: H, data };
}

/**
 * Colorise et pose un calque sur l'image.
 * @param paint { hex, motif, wide, ramps: { skin, hair, eyes }, outline }
 */
export function blit(img, layer, paint = {}) {
  const base = hexToRgb(paint.hex || '#808080');
  const outline = hexToRgb(paint.outline || OUTLINE);
  const d = img.data;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x, id = layer.part[i];
      if (!id) continue;
      const part = layer.parts[id - 1];
      const tone = layer.tone[i] || TONE.base;
      const c = part.opts.color;
      let rgb;
      let ramp = null;
      if (c === 'skin' || c === 'hair' || c === 'eyes' || c === 'lips') ramp = paint.ramps?.[c];
      if (ramp) {
        rgb = paletteTone(ramp, tone);
      } else {
        const own = c && c.startsWith?.('#') ? hexToRgb(c) : base;
        const motif = part.opts.pattern ? paint.motif : null;
        rgb = shade(patternColor(own, motif, x, y, paint), tone);
      }
      switch (layer.detail[i]) {
        case DETAIL.outline: rgb = ramp ? mix(outline, ramp[3], 0.45) : outline; break;
        case DETAIL.dark: rgb = ramp ? ramp[3] : shade(c && c.startsWith?.('#') ? hexToRgb(c) : base, 0.5); break;
        case DETAIL.deep: rgb = mix(outline, ramp ? ramp[3] : base, 0.25); break;
        case DETAIL.light: rgb = mix(ramp ? ramp[1] : base, WHITE, 0.45); break;
        case DETAIL.button: rgb = mix(base, luminance(base) > 0.5 ? outline : WHITE, 0.4); break;
        case DETAIL.metal: rgb = [196, 194, 188]; break;
        default:
      }
      d[i * 4] = rgb[0]; d[i * 4 + 1] = rgb[1]; d[i * 4 + 2] = rgb[2]; d[i * 4 + 3] = 255;
    }
  }
  return img;
}

/** Ombre portée douce au sol (deux ellipses, sans flou). */
export function groundShadow(img, cx, y, rx) {
  const d = img.data;
  for (const [k, ry, t] of [[1, 3.2, 0.06], [0.68, 2.2, 0.11]]) {
    for (let yy = Math.floor(y - ry); yy <= Math.ceil(y + ry); yy++) {
      for (let x = Math.floor(cx - rx * k); x <= Math.ceil(cx + rx * k); x++) {
        const dx = (x + 0.5 - cx) / (rx * k), dy = (yy + 0.5 - y) / ry;
        if (dx * dx + dy * dy > 1 || x < 0 || yy < 0 || x >= W || yy >= H) continue;
        const i = (yy * W + x) * 4;
        for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.round(d[i + ch] * (1 - t) + 42 * t);
      }
    }
  }
  return img;
}

/** Copie l'image dans un canvas 128 × 192 (navigateur). */
export function toCanvas(img, canvas) {
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.putImageData(new ImageData(img.data, W, H), 0, 0);
  return canvas;
}
