// Génère les icônes PNG de la PWA à partir de la géométrie du logo (public/icons/icon.svg), sans dépendance :
// pastille ou carré bleu + cintre blanc au trait arrondi, anticrénelage par sur-échantillonnage 4 × 4,
// encodage PNG avec zlib (module natif de Node).
//
//   node scripts/icons.mjs            → public/icons/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png
//
// Lancé automatiquement avant dev et build (package.json) : les PNG ne sont pas versionnés.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');
const BLUE = [0x35, 0x66, 0xd6];
const WHITE = [255, 255, 255];
const STROKE = 24; // épaisseur du trait dans la grille 512 (avant mise à l'échelle du dessin)

// ------------------------------------------------------------------ géométrie (identique à icon.svg)
/** Arc SVG (rayon r, grand arc, sens) de p0 à p1 → points intermédiaires (paramétrage par le centre). */
function arc(p0, p1, r, large, sweep, n = 48) {
  const [x0, y0] = p0, [x1, y1] = p1;
  const mx = (x0 - x1) / 2, my = (y0 - y1) / 2;
  const d2 = mx * mx + my * my;
  const k = Math.sqrt(Math.max(0, (r * r - d2) / d2)) * (large === sweep ? -1 : 1);
  const cx = (x0 + x1) / 2 + k * my, cy = (y0 + y1) / 2 - k * mx;
  const a0 = Math.atan2(y0 - cy, x0 - cx);
  let da = Math.atan2(y1 - cy, x1 - cx) - a0;
  if (sweep && da < 0) da += 2 * Math.PI;
  if (!sweep && da > 0) da -= 2 * Math.PI;
  const pts = [];
  for (let i = 1; i <= n; i++) pts.push([cx + r * Math.cos(a0 + (da * i) / n), cy + r * Math.sin(a0 + (da * i) / n)]);
  return pts;
}

// Crochet : M226 172 a30 30 0 1 1 30 30 v20
const hook = [[226, 172], ...arc([226, 172], [256, 202], 30, 1, 1), [256, 222]];
// Corps : M256 222 L138 304 a20 20 0 0 0 11.4 36.4 h213.2 a20 20 0 0 0 11.4 -36.4 L256 222 z
const body = [[256, 222], [138, 304], ...arc([138, 304], [149.4, 340.4], 20, 0, 0, 16), [362.6, 340.4], ...arc([362.6, 340.4], [374, 304], 20, 0, 0, 16), [256, 222]];
const SEGMENTS = [hook, body].flatMap((pl) => pl.slice(1).map((p, i) => [pl[i], p]));

const BOX = SEGMENTS.flat().reduce(([x0, y0, x1, y1], [x, y]) => [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)], [Infinity, Infinity, -Infinity, -Infinity]);

/** Distance d'un point au trait du cintre (grille 512, avant transformation). */
function distToGlyph(x, y) {
  const m = STROKE; // hors de la boîte englobante élargie : loin du trait, calcul inutile
  if (x < BOX[0] - m || y < BOX[1] - m || x > BOX[2] + m || y > BOX[3] + m) return Infinity;
  let best = Infinity;
  for (const [[ax, ay], [bx, by]] of SEGMENTS) {
    const dx = bx - ax, dy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

/**
 * Rendu RGBA d'une icône.
 * @param size taille en px · shape 'circle' (fond transparent autour) | 'square' (plein cadre)
 * @param scale échelle du cintre autour de (256, 262), comme le transform du SVG
 */
function render(size, shape, scale) {
  const px = new Uint8Array(size * size * 4);
  const ss = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let bg = 0, fg = 0;
      // Test au centre du pixel : loin du bord du trait, tous les sous-échantillons ont la même réponse
      const cu = ((x + 0.5) * 512) / size, cv = ((y + 0.5) * 512) / size;
      const half = (512 / size / scale) * 0.75; // demi-diagonale du pixel dans la grille du cintre
      const dc = distToGlyph(256 + (cu - 256) / scale, 262 + (cv - 262) / scale);
      const sure = dc > STROKE / 2 + half ? 0 : dc < STROKE / 2 - half ? 1 : -1;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = ((x + (sx + 0.5) / ss) * 512) / size, v = ((y + (sy + 0.5) / ss) * 512) / size;
          const inBg = shape === 'square' || Math.hypot(u - 256, v - 256) <= 256;
          if (!inBg) continue;
          bg++;
          // Transformation inverse : translate(256 262) scale(s) translate(-256 -262)
          const gu = 256 + (u - 256) / scale, gv = 262 + (v - 262) / scale;
          if (sure === 1 || (sure === -1 && distToGlyph(gu, gv) <= STROKE / 2)) fg++;
        }
      }
      const n = ss * ss, i = (y * size + x) * 4;
      const a = bg / n, f = bg ? fg / bg : 0;
      for (let c = 0; c < 3; c++) px[i + c] = Math.round(BLUE[c] + (WHITE[c] - BLUE[c]) * f);
      px[i + 3] = Math.round(a * 255);
    }
  }
  return px;
}

// ------------------------------------------------------------------ PNG (RGBA 8 bits, sans filtre)
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePNG(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, y * size * 4, size * 4).copy(raw, y * (size * 4 + 1) + 1);
  }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// ------------------------------------------------------------------ icônes
// any : pastille ronde (comme les icônes système) · maskable : plein cadre, cintre dans la zone sûre (80 %)
// apple-touch : plein cadre (iOS arrondit lui-même les angles)
export const ICONS = [
  { file: 'icon-192.png', size: 192, shape: 'circle', scale: 1.1 },
  { file: 'icon-512.png', size: 512, shape: 'circle', scale: 1.1 },
  { file: 'icon-maskable-512.png', size: 512, shape: 'square', scale: 0.88 },
  { file: 'apple-touch-icon.png', size: 180, shape: 'square', scale: 1.0 },
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  mkdirSync(OUT, { recursive: true });
  for (const ic of ICONS) {
    writeFileSync(join(OUT, ic.file), encodePNG(ic.size, render(ic.size, ic.shape, ic.scale)));
    console.log(`icône ${ic.file} (${ic.size} px)`);
  }
}
