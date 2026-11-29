// Détourage local dans le navigateur avec @imgly/background-removal (modèle ONNX exécuté en WebAssembly),
// séparé en étapes pour permettre la retouche manuelle :
//   1. loadSource      : photo réduite à 1600 px max (canvas « source », conservé tel quel)
//   2. segment         : masque alpha 0–255 (une valeur par pixel de la source)
//   3. RetouchEditor   : corrections manuelles du masque (facultatif)
//   4. finalizeCutout  : source × masque → exposition → trimAndCenterCutout (carré 800 × 800, marge 10 %,
//                        pièce centrée) → WebP/PNG
// La source (JPEG) et le masque (PNG en niveaux de gris) peuvent être conservés dans le dépôt (originals/)
// pour retoucher plus tard sans re-détourer.
// Licence de la bibliothèque : AGPL-3.0 — sans incidence pour un usage personnel.

import { blobToCanvas, canvasToBlob, dominantColor, hasTransparency, normalizeExposure, resizeCanvas, trimAndCenterCutout } from '../lib/image.js';

export const SOURCE_MAX = 1600;

export async function loadSource(fileOrBlob, maxSide = SOURCE_MAX) {
  return resizeCanvas(await blobToCanvas(fileOrBlob), maxSide);
}

/** Canal alpha d'un canvas → masque Uint8ClampedArray (w × h). */
export function alphaOf(canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const m = new Uint8ClampedArray(canvas.width * canvas.height);
  for (let i = 0; i < m.length; i++) m[i] = data[i * 4 + 3];
  return m;
}

/** Redimensionne un masque (via canvas, lissage bilinéaire). */
function resizeMask(mask, w, h, tw, th) {
  if (w === tw && h === th) return mask;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const im = c.getContext('2d').createImageData(w, h);
  for (let i = 0; i < mask.length; i++) { im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = 255; im.data[i * 4 + 3] = mask[i]; }
  c.getContext('2d').putImageData(im, 0, 0);
  const t = document.createElement('canvas');
  t.width = tw; t.height = th;
  t.getContext('2d').drawImage(c, 0, 0, tw, th);
  return alphaOf(t);
}

/** Masque de détourage de la source. Image déjà transparente ou détourage désactivé : pas d'appel au modèle. */
export async function segment(source, { removeBg = true, model = 'isnet_fp16', onProgress } = {}) {
  if (hasTransparency(source)) return alphaOf(source);
  if (!removeBg) return new Uint8ClampedArray(source.width * source.height).fill(255);
  onProgress?.({ step: 'detourage', ratio: 0 });
  const { removeBackground } = await import('@imgly/background-removal');
  const input = await canvasToBlob(source, 'image/png');
  const cutout = await removeBackground(input, {
    model,
    output: { format: 'image/png' },
    progress: (key, current, total) => onProgress?.({ step: key.startsWith('fetch') ? 'modele' : 'detourage', ratio: total ? current / total : 0 }),
  });
  const c = await blobToCanvas(cutout);
  return resizeMask(alphaOf(c), c.width, c.height, source.width, source.height);
}

/** Source × masque → canvas RGBA. */
export function applyMask(source, mask) {
  const out = document.createElement('canvas');
  out.width = source.width; out.height = source.height;
  const ctx = out.getContext('2d');
  ctx.drawImage(source, 0, 0);
  const im = ctx.getImageData(0, 0, out.width, out.height);
  for (let i = 0; i < mask.length; i++) im.data[i * 4 + 3] = Math.min(im.data[i * 4 + 3], mask[i]);
  ctx.putImageData(im, 0, 0);
  return out;
}

/**
 * Découpe finale prête à stocker, exécutée à chaque sortie de @imgly/background-removal (ajout, photo du dos,
 * retouche) : exposition, puis recadrage carré centré (maxSize × maxSize, 800 par défaut, marge 10 %).
 */
export async function finalizeCutout(source, mask, { maxSize = 800, format = 'image/webp', quality = 0.9, exposure = 0.5 } = {}) {
  const masked = applyMask(source, mask);
  normalizeExposure(masked, exposure);
  const canvas = trimAndCenterCutout(masked, { size: maxSize });
  let blob = await canvasToBlob(canvas, format, quality);
  if (format === 'image/webp' && blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/png'); // navigateur sans encodeur WebP
  return { blob, hex: dominantColor(canvas), width: canvas.width, height: canvas.height, ext: blob.type === 'image/webp' ? 'webp' : 'png' };
}

/** Photo source compressée (JPEG) pour conservation. */
export function encodeSource(source) {
  return canvasToBlob(source, 'image/jpeg', 0.86);
}

/** Masque → PNG en niveaux de gris (blanc = conservé). */
export function encodeMask(mask, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const im = c.getContext('2d').createImageData(w, h);
  for (let i = 0; i < mask.length; i++) { const v = mask[i]; im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
  c.getContext('2d').putImageData(im, 0, 0);
  return canvasToBlob(c, 'image/png');
}

/** PNG de masque → Uint8ClampedArray aux dimensions de la source. */
export async function decodeMask(blob, w, h) {
  const c = await blobToCanvas(blob);
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  const m = new Uint8ClampedArray(c.width * c.height);
  for (let i = 0; i < m.length; i++) m[i] = data[i * 4];
  return resizeMask(m, c.width, c.height, w, h);
}

/** Pipeline automatique complet (sans retouche). */
export async function processGarmentPhoto(file, { removeBg = true, model, maxSize, format, quality, exposure, onProgress } = {}) {
  const source = await loadSource(file);
  const mask = await segment(source, { removeBg, model, onProgress });
  onProgress?.({ step: 'finition', ratio: 1 });
  const result = await finalizeCutout(source, mask, { maxSize, format, quality, exposure });
  return { ...result, source, mask };
}
