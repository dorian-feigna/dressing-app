// Traitement d'image côté client : rognage de la transparence, normalisation douce du contraste,
// redimensionnement, encodage WebP/PNG, couleur dominante. Logique identique à process_wardrobe.py.

import { rgbToHex } from './color.js';

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Impossible de charger l'image"));
    img.src = src;
  });
}

export async function blobToCanvas(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Réduit une photo brute avant détourage (accélère fortement le modèle sur mobile). */
export async function downscaleBlob(blob, maxSide = 1600) {
  const c = await blobToCanvas(blob);
  if (Math.max(c.width, c.height) <= maxSide) return blob;
  return canvasToBlob(resizeCanvas(c, maxSide), 'image/jpeg', 0.92);
}

export function hasTransparency(canvas) {
  const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 3; i < data.length; i += 16) if (data[i] < 250) return true;
  return false;
}

/** Supprime les halos quasi transparents puis rogne au cadre utile + marge (ratio du plus grand côté). */
export function trimTransparent(canvas, paddingRatio = 0.03, alphaThreshold = 12) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const im = ctx.getImageData(0, 0, w, h);
  const d = im.data;
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4 + 3;
      if (d[i] < alphaThreshold) { d[i] = 0; continue; }
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) throw new Error('Image entièrement transparente : le détourage a échoué.');
  ctx.putImageData(im, 0, 0);
  const cw = maxX - minX + 1, ch = maxY - minY + 1;
  const pad = Math.round(Math.max(cw, ch) * paddingRatio);
  const out = document.createElement('canvas');
  out.width = cw + pad * 2; out.height = ch + pad * 2;
  out.getContext('2d').drawImage(canvas, minX, minY, cw, ch, pad, pad, cw, ch);
  return out;
}

/**
 * Recalage doux du contraste (pixels opaques uniquement) :
 * pivot = luminance médiane conservée, pente = 200 / (P99 − P1) bornée [1 ; 1,35],
 * appliquée en ratio sur R, G, B pour préserver teinte et saturation.
 */
export function normalizeExposure(canvas, force = 0.5) {
  if (force <= 0) return canvas;
  const ctx = canvas.getContext('2d');
  const im = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = im.data;
  const lums = [];
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] > 128) lums.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]);
  }
  if (lums.length < 100) return canvas;
  lums.sort((a, b) => a - b);
  const pct = (p) => lums[Math.min(lums.length - 1, Math.floor((p / 100) * lums.length))];
  const low = pct(1), med = pct(50), high = pct(99);
  if (high - low < 10) return canvas;
  const slope = Math.min(1.35, Math.max(1, 200 / (high - low)));
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] === 0) continue;
    const l = 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];
    if (l <= 1) continue;
    const target = Math.min(255, Math.max(0, med + (l - med) * slope));
    const ratio = (l * (1 - force) + target * force) / l;
    d[i] = Math.min(255, d[i] * ratio);
    d[i + 1] = Math.min(255, d[i + 1] * ratio);
    d[i + 2] = Math.min(255, d[i + 2] * ratio);
  }
  ctx.putImageData(im, 0, 0);
  return canvas;
}

/** Redimensionnement par paliers (qualité proche de Lanczos sans dépendance). */
export function resizeCanvas(canvas, maxSide = 800) {
  let src = canvas;
  const scale = Math.min(1, maxSide / Math.max(canvas.width, canvas.height));
  if (scale === 1) return canvas;
  const tw = Math.round(canvas.width * scale), th = Math.round(canvas.height * scale);
  while (src.width / 2 > tw) {
    const half = document.createElement('canvas');
    half.width = Math.round(src.width / 2); half.height = Math.round(src.height / 2);
    const hctx = half.getContext('2d');
    hctx.imageSmoothingQuality = 'high';
    hctx.drawImage(src, 0, 0, half.width, half.height);
    src = half;
  }
  const out = document.createElement('canvas');
  out.width = tw; out.height = th;
  const octx = out.getContext('2d');
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(src, 0, 0, tw, th);
  return out;
}

export function canvasToBlob(canvas, type = 'image/webp', quality = 0.9) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => {
      if (!b) return reject(new Error('Encodage image impossible'));
      // Safari < 17 ne sait pas encoder le WebP : il renvoie du PNG, on le signale via b.type
      resolve(b);
    }, type, quality);
  });
}

/** Couleur dominante des pixels opaques (quantification grossière, classe la plus peuplée). */
export function dominantColor(canvas) {
  const small = resizeCanvas(canvas, 160);
  const { data } = small.getContext('2d').getImageData(0, 0, small.width, small.height);
  const buckets = new Map();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] <= 200) continue;
    const key = ((data[i] / 24) | 0) * 10000 + ((data[i + 1] / 24) | 0) * 100 + ((data[i + 2] / 24) | 0);
    const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
    b.n++; b.r += data[i]; b.g += data[i + 1]; b.b += data[i + 2];
    buckets.set(key, b);
  }
  let best = null;
  for (const b of buckets.values()) if (!best || b.n > best.n) best = b;
  if (!best) return '#808080';
  return rgbToHex([best.r / best.n, best.g / best.n, best.b / best.n]);
}

/**
 * Image allégée pour l'analyse IA : plus grand côté ≤ maxSide, JPEG qualité 0,8 sur fond blanc (la transparence
 * d'une photo détourée deviendrait noire en JPEG). Rendu sur un canevas hors écran (OffscreenCanvas) quand le
 * navigateur le permet : le fil principal reste libre pendant l'encodage.
 * Une photo de smartphone (≈ 4 000 px, 3 à 6 Mo) devient ≈ 30 à 60 Ko : ~100 fois moins de données à encoder
 * en Base64, à téléverser et à décoder côté Gemini.
 */
export async function imageForAI(blob, { maxSide = 512, quality = 0.8, type = 'image/jpeg' } = {}) {
  const bitmap = typeof createImageBitmap === 'function' ? await createImageBitmap(blob).catch(() => null) : null;
  const src = bitmap || await blobToCanvas(blob);
  const w0 = src.width, h0 = src.height;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale)), h = Math.max(1, Math.round(h0 * scale));
  const offscreen = typeof OffscreenCanvas === 'function';
  const canvas = offscreen ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h });
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, 0, 0, w, h);
  bitmap?.close?.();
  const out = offscreen ? await canvas.convertToBlob({ type, quality }) : await canvasToBlob(canvas, type, quality);
  return out;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function mimeFromPath(path = '') {
  const ext = path.split('.').pop().toLowerCase();
  return { png: 'image/png', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[ext] || 'application/octet-stream';
}
