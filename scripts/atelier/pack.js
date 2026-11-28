// Atelier — mise en paquet des planches (boîte englobante + RLE) et aperçu PNG (Node, sans dépendance).
import { deflateSync } from 'node:zlib';
import { W, H } from '../../src/engine/landmarks.js';
import { encodeRLE } from '../../src/engine/pixelArtEngine.js';

/** Planche finie { idx, mat } → patron compressé { x, y, w, h, idx, mat } (mat omis s'il est vide). */
export function toSprite({ idx, mat }) {
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (idx[y * W + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return { x: 0, y: 0, w: 1, h: 1, idx: 'a', mat: '' };
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const ci = new Uint8Array(w * h), cm = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { ci[y * w + x] = idx[(y + y0) * W + x + x0]; cm[y * w + x] = mat[(y + y0) * W + x + x0]; }
  return { x: x0, y: y0, w, h, idx: encodeRLE(ci), mat: cm.some(Boolean) ? encodeRLE(cm) : '' };
}

// ------------------------------------------------------------------ PNG
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
/** RGBA (w × h) → PNG agrandi `scale` fois au plus proche voisin. */
export function pngFromRGBA(data, w, h, scale = 1) {
  const W2 = w * scale, H2 = h * scale;
  const raw = Buffer.alloc((W2 * 4 + 1) * H2);
  for (let y = 0; y < H2; y++) {
    raw[y * (W2 * 4 + 1)] = 0;
    for (let x = 0; x < W2; x++) {
      const s = ((Math.floor(y / scale) * w) + Math.floor(x / scale)) * 4, o = y * (W2 * 4 + 1) + 1 + x * 4;
      raw[o] = data[s]; raw[o + 1] = data[s + 1]; raw[o + 2] = data[s + 2]; raw[o + 3] = 255;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W2, 0); ihdr.writeUInt32BE(H2, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Juxtapose plusieurs images RGBA 160 × 240 (planche de contrôle). */
export function sideBySide(imgs, gap = 8, bg = [250, 249, 246]) {
  const w = imgs.length * W + (imgs.length - 1) * gap;
  const out = new Uint8ClampedArray(w * H * 4);
  for (let i = 0; i < w * H; i++) { out[i * 4] = bg[0]; out[i * 4 + 1] = bg[1]; out[i * 4 + 2] = bg[2]; out[i * 4 + 3] = 255; }
  imgs.forEach((img, k) => {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const s = (y * W + x) * 4, o = (y * w + k * (W + gap) + x) * 4;
      out[o] = img.data[s]; out[o + 1] = img.data[s + 1]; out[o + 2] = img.data[s + 2];
    }
  });
  return { data: out, w, h: H };
}
