// Mannequin de base : découpe, grille native, fond transparent et recoloriage ciblé, vérifiés sur une
// illustration synthétique (pixel art agrandi d'un facteur non entier, fond albâtre, titres en haut).
import { describe, expect, it } from 'vitest';
import { extractMannequin, findFigures, mannequinView, recolorZones, removeBackground, removeHalo } from './mannequinLoader.js';

const BG = [250, 249, 246];
const SKIN = [236, 190, 165], OUTLINE = [99, 74, 63], BOXER = [219, 205, 194], HAIR = [134, 106, 55], SHADOW = [225, 224, 220];

/** Figure native 20 × 60 : contour, peau, caleçon beige, cheveux ; ombre au sol séparée. */
function nativeFigure() {
  const w = 20, h = 60, px = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let c = BG;
      if (y >= 2 && y < 55 && x >= 4 && x < 16) {
        const edge = x === 4 || x === 15 || y === 2 || y === 54;
        c = edge ? OUTLINE : y < 6 ? HAIR : y >= 25 && y < 32 ? BOXER : SKIN;
      }
      if (y >= 56 && y < 58 && x >= 2 && x < 18) c = SHADOW;
      px.push(c);
    }
  }
  return { w, h, px };
}

/** Planche source : titres en haut, deux figures agrandies ×5,8, bruit léger façon JPEG. */
function sheet() {
  const f = nativeFigure();
  const S = 5.8, W = 300, H = 420;
  const data = new Uint8ClampedArray(W * H * 4);
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return (seed / 2147483648 - 0.5) * 4; };
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = BG;
      if (y >= 10 && y < 22 && ((x >= 40 && x < 90) || (x >= 190 && x < 230))) c = [30, 30, 30]; // « Face », « Dos »
      for (const ox of [20, 170]) {
        const nx = Math.floor((x - ox) / S), ny = Math.floor((y - 40) / S);
        if (nx >= 0 && ny >= 0 && nx < f.w && ny < f.h) c = f.px[ny * f.w + nx];
      }
      const o = (y * W + x) * 4;
      data[o] = c[0] + noise(); data[o + 1] = c[1] + noise(); data[o + 2] = c[2] + noise(); data[o + 3] = 255;
    }
  }
  return { width: W, height: H, data };
}

describe('mannequinLoader', () => {
  const img = sheet();

  it('découpe les vues Face et Dos sous les titres', () => {
    const r = findFigures(img);
    expect(r.titles).not.toBeNull();
    expect(r.face.y0).toBeGreaterThan(r.titles[1]);
    expect(r.face.x1).toBeLessThan(r.dos.x0);
  });

  it('retrouve la grille native, rend le fond transparent et garde caleçon et ombre', () => {
    const m = extractMannequin(img);
    expect(m.meta.grid.face.px).toBeCloseTo(5.8, 1);
    const { width: W, height: H, data } = m.face;
    expect(W).toBeGreaterThanOrEqual(16); expect(W).toBeLessThanOrEqual(20); // ombre (16 px natifs) + marge
    expect(H).toBeGreaterThanOrEqual(56); expect(H).toBeLessThanOrEqual(60);
    expect(data[3]).toBe(0); // coin : fond retiré
    const colors = new Set();
    let boxer = 0, shadow = 0;
    for (let i = 0; i < W * H; i++) {
      const o = i * 4;
      if (data[o + 3] !== 255) continue;
      colors.add(`${data[o]},${data[o + 1]},${data[o + 2]}`);
      const near = (c) => Math.max(...c.map((v, k) => Math.abs(v - data[o + k]))) <= 4;
      if (near(BOXER)) boxer++;
      if (near(SHADOW)) shadow++;
    }
    expect(boxer).toBeGreaterThan(50);
    expect(shadow).toBeGreaterThan(10);
    expect(colors.size).toBeLessThanOrEqual(6); // aplats nets : aucun bruit résiduel
  });

  it('ne recolore que les couleurs choisies manuellement', () => {
    const m = extractMannequin(img);
    const auto = mannequinView(m, 'face', { carnation: '#4A2F23', source: { carnation: 'colorimetrie' } });
    expect(auto).toBe(m.face);
    const manual = mannequinView(m, 'face', { carnation: '#4A2F23', source: { carnation: 'avatar' } });
    let changedSkin = 0, changedOther = 0;
    for (let i = 0; i < m.face.zones.length; i++) {
      const o = i * 4;
      const diff = [0, 1, 2].some((k) => manual.data[o + k] !== m.face.data[o + k]);
      if (diff && m.face.zones[i] === 1) changedSkin++;
      if (diff && m.face.zones[i] !== 1) changedOther++;
    }
    expect(changedSkin).toBeGreaterThan(100);
    expect(changedOther).toBe(0);
  });

  it('recoloriage sans tramage : une couleur source donne toujours la même couleur', () => {
    const s = { width: 4, height: 1, data: new Uint8ClampedArray([236, 190, 165, 255, 236, 190, 165, 255, 236, 190, 165, 255, 200, 150, 120, 255]) };
    const out = recolorZones(s, new Uint8Array([1, 1, 1, 1]), { 1: [21, 0.6, 0.75] }, { 1: '#9C6A47' });
    expect([...out.data.slice(0, 3)]).toEqual([...out.data.slice(4, 7)]);
    expect([...out.data.slice(0, 3)]).toEqual([...out.data.slice(8, 11)]);
  });

  it('flood-fill : une poche de fond enfermée est retirée, un reflet isolé est conservé', () => {
    const W = 7, H = 5, d = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) { const o = i * 4; d.set([...OUTLINE, 255], o); }
    for (const [x, y] of [[1, 1], [2, 1], [3, 1], [1, 2], [2, 2], [3, 2], [1, 3]]) d.set([...BG, 255], (y * W + x) * 4); // poche de 7 px
    d.set([...BG, 255], (2 * W + 5) * 4); // reflet de 1 px
    removeBackground({ width: W, height: H, data: d }, BG);
    expect(d[(1 * W + 1) * 4 + 3]).toBe(0);
    expect(d[(2 * W + 5) * 4 + 3]).toBe(255);
  });
});

describe('removeHalo', () => {
  it('retire le liseré clair qui borde le contour côté fond, garde l’ombre au sol et la peau', () => {
    // Ligne 1 : vide · liseré gris clair · contour · peau. Ligne 2 : vide · ombre · ombre · ombre.
    const HALO = [201, 187, 177];
    const rows = [[null, HALO, OUTLINE, SKIN], [null, SHADOW, SHADOW, SHADOW]];
    const W = 4, H = 2, data = new Uint8ClampedArray(W * H * 4);
    rows.flat().forEach((c, i) => { if (c) { data.set(c, i * 4); data[i * 4 + 3] = 255; } });
    const sprite = { width: W, height: H, data };
    removeHalo(sprite, BG);
    const alpha = (x, y) => data[(y * W + x) * 4 + 3];
    expect(alpha(1, 0)).toBe(0);   // liseré retiré
    expect(alpha(2, 0)).toBe(255); // contour conservé
    expect(alpha(3, 0)).toBe(255); // peau conservée
    expect(alpha(1, 1)).toBe(255); // ombre au sol conservée (aucun voisin direct nettement plus sombre)
  });
});
