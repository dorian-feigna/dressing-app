// Mannequin de base : découpe Face / Dos à la résolution native, détourage doux sur #FAF9F6 et fidélité des
// couleurs, vérifiés sur une illustration synthétique (fond albâtre, titres en haut, contour sombre, ombre au sol).
import { describe, expect, it } from 'vitest';
import { extractMannequin, findCrops, keyBackground, mannequinView } from './mannequinLoader.js';

const BG = [250, 249, 246];
const SKIN = [236, 190, 165], OUTLINE = [99, 74, 63], BOXER = [219, 205, 194], HAIR = [125, 98, 50], SHADOW = [226, 223, 218];

/** Planche 300 × 420 : titres, deux figures 70 × 300 (contour 3 px, cheveux, peau, caleçon), ombre au sol. */
function sheet() {
  const W = 300, H = 420, data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let c = BG;
      if (y >= 10 && y < 22 && ((x >= 40 && x < 90) || (x >= 190 && x < 230))) c = [30, 30, 30]; // « Face », « Dos »
      for (const ox of [40, 190]) {
        const fx = x - ox, fy = y - 50;
        if (fx >= 0 && fx < 70 && fy >= 0 && fy < 300) {
          const edge = fx < 3 || fx >= 67 || fy < 3 || fy >= 297;
          c = edge ? OUTLINE : fy < 30 ? HAIR : fy >= 120 && fy < 160 ? BOXER : SKIN;
        }
        if (y >= 352 && y < 362 && x >= ox - 10 && x < ox + 80) c = SHADOW;
      }
      data.set([...c, 255], (y * W + x) * 4);
    }
  }
  return { width: W, height: H, data };
}

describe('mannequinLoader', () => {
  it('coupe les deux moitiés sous les titres, entre les deux personnages', () => {
    const c = findCrops(sheet());
    expect(c.titles).toEqual([10, 21]);
    expect(c.top).toBeGreaterThan(21);
    expect(c.top).toBeLessThan(50);
    expect(c.split).toBeGreaterThan(110 + 10); // après la face (et son ombre)
    expect(c.split).toBeLessThan(190 - 10);    // avant le dos
  });

  it('conserve la résolution native (aucun sous-échantillonnage)', () => {
    const m = extractMannequin(sheet());
    // Ombre 90 px de large + marge 2 × 6 ; figure 300 px + ombre jusqu'à y 361 + marge
    expect(m.face.width).toBe(90 + 12);
    expect(m.face.height).toBe(361 - 50 + 1 + 12);
    expect(m.dos.width).toBe(m.face.width);
  });

  it('détourage : fond transparent, contour, caleçon et ombre au sol intacts', () => {
    const { face } = extractMannequin(sheet());
    const a = (x, y) => face.data[(y * face.width + x) * 4 + 3];
    expect(a(0, 0)).toBe(0);              // fond
    expect(a(16, 6)).toBe(255);           // contour (haut gauche de la figure, après marge 6 + décalage ombre 10)
    expect(a(40, 6 + 140)).toBe(255);     // caleçon
    expect(a(3 + 6, 6 + 305)).toBe(255);  // ombre au sol (bord gauche)
  });

  it('transition alpha progressive entre les distances 14 et 32', () => {
    const W = 5, data = new Uint8ClampedArray(W * 4);
    // d ≈ 0, ≈ 23 (milieu), ≈ 40 (hors bande), puis contour, puis fond
    [BG, [237, 236, 233], [227, 226, 223], OUTLINE, BG].forEach((c, i) => data.set([...c, 255], i * 4));
    keyBackground({ width: W, height: 1, data });
    expect(data[3]).toBe(0);
    expect(data[7]).toBeGreaterThan(100); expect(data[7]).toBeLessThan(160);
    expect(data[11]).toBe(255);
    expect(data[15]).toBe(255);
  });

  it('un reflet clair enfermé dans le corps est conservé', () => {
    const W = 9, H = 9, data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) data.set([...OUTLINE, 255], i * 4);
    data.set([...BG, 255], (4 * W + 4) * 4); // reflet de 1 px au centre
    keyBackground({ width: W, height: H, data });
    expect(data[(4 * W + 4) * 4 + 3]).toBe(255);
  });

  it('couleurs d’origine à l’identique par défaut ; seule la zone choisie est décalée', () => {
    const m = extractMannequin(sheet());
    expect(mannequinView(m, 'face', { carnation: null, cheveux: null, yeux: null })).toBe(m.face);
    const out = mannequinView(m, 'face', { carnation: '#6A4431', cheveux: null, yeux: null });
    let skin = 0, other = 0;
    for (let i = 0; i < m.face.zones.length; i++) {
      const o = i * 4;
      const diff = [0, 1, 2].some((k) => out.data[o + k] !== m.face.data[o + k]);
      if (diff && m.face.zones[i] === 1) skin++;
      if (diff && m.face.zones[i] !== 1) other++;
    }
    expect(skin).toBeGreaterThan(1000);
    expect(other).toBe(0);
  });
});
