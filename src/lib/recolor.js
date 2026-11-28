// Recoloration d'une photo produit à plat (fond uni) vers un autre coloris, en gardant la forme,
// les plis et les ombres : seuls la teinte et la saturation sont remplacées ; la luminosité est
// décalée pour que la moyenne du vêtement atteigne celle du coloris cible. Le fond (couleur des
// coins de l'image) n'est pas touché, pour que le détourage reste net.

import { blobToCanvas, canvasToBlob } from './image.js';
import { hexToRgb, rgbToHex } from './color.js';

function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min, s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}
function hslToRgb(h, s, l) {
  if (!s) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

/** Pixels du vêtement : ceux qui s'écartent nettement de la couleur moyenne des 4 coins. */
export function garmentMask(data, w, h, tol = 28) {
  const corners = [0, w - 1, (h - 1) * w, h * w - 1];
  const bg = [0, 1, 2].map((c) => corners.reduce((s, i) => s + data[i * 4 + c], 0) / 4);
  const m = new Uint8Array(w * h);
  for (let i = 0; i < m.length; i++) {
    const d = Math.abs(data[i * 4] - bg[0]) + Math.abs(data[i * 4 + 1] - bg[1]) + Math.abs(data[i * 4 + 2] - bg[2]);
    m[i] = d > tol && data[i * 4 + 3] > 20 ? 1 : 0;
  }
  return m;
}

/** Recolore les pixels d'ImageData (en place) vers targetHex. Pur, testable. */
export function recolorData(data, w, h, targetHex) {
  const mask = garmentMask(data, w, h);
  const [th, ts, tl] = rgbToHsl(...hexToRgb(targetHex));
  let sum = 0, n = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { sum += rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])[2]; n++; }
  if (!n) return 0;
  const shift = tl - sum / n;
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    const l = rgbToHsl(data[i * 4], data[i * 4 + 1], data[i * 4 + 2])[2];
    const [r, g, b] = hslToRgb(th, ts, Math.min(1, Math.max(0, l + shift)));
    data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b;
  }
  return n;
}

/** Blob image → Blob recoloré (JPEG). */
export async function recolorBlob(blob, targetHex) {
  const canvas = await blobToCanvas(blob);
  const ctx = canvas.getContext('2d');
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  recolorData(img.data, canvas.width, canvas.height, targetHex);
  ctx.putImageData(img, 0, 0);
  return canvasToBlob(canvas, 'image/jpeg', 0.92);
}

/** Couleur d'une pastille de coloris : moyenne du centre (évite le bord éventuel). */
export async function chipColor(blob) {
  const c = await blobToCanvas(blob);
  const { data } = c.getContext('2d').getImageData(Math.floor(c.width / 4), Math.floor(c.height / 4), Math.max(1, Math.floor(c.width / 2)), Math.max(1, Math.floor(c.height / 2)));
  const s = [0, 0, 0];
  for (let i = 0; i < data.length; i += 4) { s[0] += data[i]; s[1] += data[i + 1]; s[2] += data[i + 2]; }
  const n = data.length / 4;
  return rgbToHex(s.map((v) => Math.round(v / n)));
}

/**
 * Photo « à plat » (référence de coupe) ou photo portée ? Indices, sans IA :
 *  • un mannequin est coupé par le cadre : le vêtement + corps touche le bord haut ou bas ;
 *  • une partie seulement des pixels a une teinte de peau (visage, mains) — un vêtement
 *    entièrement marron ou camel n'est donc pas pris pour de la peau.
 * @returns {{ flat: boolean, edge: number, skin: number }}
 */
export function photoKind(data, w, h) {
  const m = garmentMask(data, w, h);
  let n = 0, skin = 0, top = 0, bottom = 0;
  for (let i = 0; i < m.length; i++) {
    if (!m[i]) continue;
    n++;
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    if (r > 95 && g > 40 && b > 20 && r > g && r > b && r - Math.min(g, b) > 15 && Math.abs(r - g) > 15) skin++;
  }
  for (let x = 0; x < w; x++) { top += m[x]; bottom += m[(h - 1) * w + x]; }
  const edge = Math.max(top, bottom) / w;
  const skinRatio = n ? skin / n : 0;
  return { flat: n > 0 && edge < 0.08 && !(skinRatio > 0.03 && skinRatio < 0.5), edge, skin: skinRatio };
}

/** Analyse rapide d'une photo (réduite à 160 px). */
export async function classifyBlob(blob) {
  const src = await blobToCanvas(blob);
  const k = Math.min(1, 160 / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  const ctx = c.getContext('2d');
  ctx.drawImage(src, 0, 0, c.width, c.height);
  return photoKind(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
}
