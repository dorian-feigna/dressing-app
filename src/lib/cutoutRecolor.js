// Recolorisation d'une découpe détourée (duplication dans un autre coloris), 100 % locale. Distinct de recolor.js
// (recoloration des photos produit à fond uni lors de l'import depuis un lien).
//
// Principe : chaque pixel est converti en OKLab (L = clarté, a/b = teinte et saturation).
//  • Clarté : courbe monotone qui envoie la clarté de la couleur d'origine (Ls) sur celle de la cible (Lt)
//    en gardant 0 → 0 et 1 → 1 : les plis, ombres et reflets restent dans le même ordre et à la même place.
//  • Teinte : a/b de la cible + écart propre du pixel (texture du tissu), atténué si la cible est peu saturée ;
//    la saturation baisse dans les ombres profondes et les hautes lumières, comme sur un vrai tissu.
//  • Masque de teinte dominante : seuls les pixels proches de la couleur d'origine changent (distance OKLab
//    pondérée : teinte stricte, clarté tolérante pour garder les ombres). Logos, coutures contrastées et
//    rayures d'une autre couleur restent intacts ; la transition est progressive (pas de contour dur).
//  • Transparence (alpha) inchangée.

import { blobToCanvas, canvasToBlob, dominantColor } from './image.js';
import { hexToRgb } from './color.js';

const TOL_AB = 0.09; // tolérance de teinte (distance a/b en OKLab)
const TOL_L = 0.35;  // tolérance de clarté (ombres et reflets du même tissu)

// ------------------------------------------------------------------ sRGB ↔ OKLab
const toLin = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const LIN = Float32Array.from({ length: 256 }, (_, i) => toLin(i));
const toSrgb = (v) => {
  if (!(v > 0)) return 0; // hors gamut (négatif) ou NaN
  const c = v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(c * 255)));
};

export function rgbToOklab(r, g, b) {
  const lr = LIN[r], lg = LIN[g], lb = LIN[b];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToRgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const smoothstep = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };

/** Nouvelle clarté : Ls → Lt, 0 → 0, 1 → 1 (monotone, ombres et reflets conservés). */
export function mapLightness(L, Ls, Lt) {
  if (L <= Ls) return Ls > 1e-4 ? (L / Ls) * Lt : Lt;
  return 1 - Ls > 1e-4 ? Lt + ((L - Ls) * (1 - Lt)) / (1 - Ls) : Lt;
}

/** Poids 0–1 d'un pixel dans la teinte dominante (1 = même tissu, 0 = autre couleur : logo, couture…). */
export function dominantWeight([L, a, b], [Ls, as, bs]) {
  const d = Math.hypot(Math.hypot(a - as, b - bs) / TOL_AB, (L - Ls) / TOL_L);
  return 1 - smoothstep(0.6, 1.2, d);
}

/**
 * Recolorise un tableau RGBA en place.
 * @param data Uint8ClampedArray RGBA
 * @param sourceHex couleur dominante actuelle de la pièce
 * @param targetHex nouveau coloris
 * @returns nombre de pixels modifiés
 */
export function recolorPixels(data, sourceHex, targetHex) {
  const src = rgbToOklab(...hexToRgb(sourceHex));
  const [Lt, at, bt] = rgbToOklab(...hexToRgb(targetHex));
  const [Ls, as, bs] = src;
  const Cs = Math.hypot(as, bs), Ct = Math.hypot(at, bt);
  const keep = Math.min(1, (Ct + 0.02) / (Cs + 0.02)); // texture colorée atténuée vers une cible grise
  let changed = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const lab = rgbToOklab(data[i], data[i + 1], data[i + 2]);
    const w = dominantWeight(lab, src);
    if (w <= 0) continue;
    const L2 = mapLightness(lab[0], Ls, Lt);
    // Saturation réduite dans les ombres profondes et les hautes lumières
    const sat = L2 < Lt ? Math.sqrt(L2 / Math.max(Lt, 1e-4)) : Math.sqrt((1 - L2) / Math.max(1 - Lt, 1e-4));
    const a2 = at * sat + (lab[1] - as) * keep;
    const b2 = bt * sat + (lab[2] - bs) * keep;
    const [r, g, b] = oklabToRgb(
      lab[0] + (L2 - lab[0]) * w, lab[1] + (a2 - lab[1]) * w, lab[2] + (b2 - lab[2]) * w,
    );
    data[i] = r; data[i + 1] = g; data[i + 2] = b;
    changed++;
  }
  return changed;
}

/** Recolorise un canvas (copie) ; la couleur d'origine est mesurée sur l'image si non fournie. */
export function recolorCanvas(canvas, targetHex, sourceHex = dominantColor(canvas)) {
  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(canvas, 0, 0);
  const im = ctx.getImageData(0, 0, out.width, out.height);
  recolorPixels(im.data, sourceHex, targetHex);
  ctx.putImageData(im, 0, 0);
  return out;
}

/**
 * Image détourée → variante recolorisée encodée (même format que la source quand le navigateur sait l'encoder).
 * @returns {{ blob, ext, canvas }}
 */
export async function recolorCutout(blob, targetHex, { format = 'image/webp', quality = 0.9 } = {}) {
  const canvas = recolorCanvas(await blobToCanvas(blob), targetHex);
  let out = await canvasToBlob(canvas, format, quality);
  if (format === 'image/webp' && out.type !== 'image/webp') out = await canvasToBlob(canvas, 'image/png');
  return { blob: out, ext: out.type === 'image/webp' ? 'webp' : 'png', canvas };
}
