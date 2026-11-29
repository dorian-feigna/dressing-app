// Détection de personne sur photo produit : profils mesurés et images synthétiques.
import { describe, expect, it } from 'vitest';
import { isPersonProfile, isSkin, skinProfile } from './personDetect.js';
import { orderCandidates, parseCandidates, defaultCandidate } from '../services/shops/uniqloPhotos.js';

/** Image w × h fond gris clair, avec des rectangles colorés [x0, y0, x1, y1, [r, g, b]] (ratios). */
function image(w, h, rects) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) d.set([232, 232, 234, 255], i * 4);
  for (const [x0, y0, x1, y1, rgb] of rects) {
    for (let y = Math.round(y0 * h); y < Math.round(y1 * h); y++) for (let x = Math.round(x0 * w); x < Math.round(x1 * w); x++) d.set([...rgb, 255], (y * w + x) * 4);
  }
  return d;
}
const PEAU = [224, 172, 140], PEAU_FONCEE = [141, 85, 36], BEIGE = [190, 160, 125], MARINE = [30, 38, 60];

describe('détection de personne', () => {
  it('couleur de peau, claire comme foncée ; pas le gris ni le marine', () => {
    expect(isSkin(...PEAU)).toBe(true);
    expect(isSkin(...PEAU_FONCEE)).toBe(true);
    expect(isSkin(232, 232, 234)).toBe(false);
    expect(isSkin(...MARINE)).toBe(false);
  });

  it('photo portée : visage étroit tout en haut → personne', () => {
    const d = image(120, 160, [[0.44, 0.04, 0.56, 0.14, PEAU], [0.3, 0.14, 0.7, 0.6, MARINE], [0.35, 0.6, 0.65, 0.97, MARINE]]);
    const p = skinProfile(d, 120, 160);
    expect(p.top).toBeLessThan(0.12);
    expect(isPersonProfile(p)).toBe(true);
    const dark = image(120, 160, [[0.44, 0.03, 0.56, 0.13, PEAU_FONCEE], [0.3, 0.13, 0.7, 0.6, MARINE]]);
    expect(isPersonProfile(skinProfile(dark, 120, 160))).toBe(true);
  });

  it('photo à plat beige : pièce large, plus bas → pas de personne', () => {
    const d = image(120, 160, [[0.2, 0.2, 0.8, 0.8, BEIGE]]);
    expect(isPersonProfile(skinProfile(d, 120, 160))).toBe(false);
    const haut = image(120, 160, [[0.15, 0.08, 0.85, 0.9, BEIGE]]); // pièce beige haute mais large (ceinture)
    expect(isPersonProfile(skinProfile(haut, 120, 160))).toBe(false);
    expect(isPersonProfile(skinProfile(image(120, 160, [[0.3, 0.2, 0.7, 0.8, MARINE]]), 120, 160))).toBe(false);
  });

  it('profils mesurés sur de vraies photos UNIQLO (novembre 2026)', () => {
    const portees = [[0.06, 0.09], [0.03, 0.10], [0.04, 0.17], [0.03, 0.14], [0.04, 0.12], [0, 0.20], [0.02, 0.12], [0.01, 0.13], [0.04, 0.09], [0.04, 0.14]];
    const aPlat = [[null, 0], [0.10, 0.32], [0.19, 0.12], [0.19, 0.05], [0.21, 0.32], [0.22, 0.05], [0.22, 0.34], [0.22, 0.30], [0.22, 0.29]];
    portees.forEach(([top, width]) => expect(isPersonProfile({ top, width })).toBe(true));
    aPlat.forEach(([top, width]) => expect(isPersonProfile({ top, width })).toBe(false));
  });
});

describe('photos candidates UNIQLO', () => {
  const html = `<img src="https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/482920/sub/goods_482920_sub14_3x4.jpg">
    <img src="https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/482920/sub/eugoods_482920_sub14_3x4.jpg">
    <img src="https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/482920/item/eugoods_38_482920_3x4.jpg">
    <img src="https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/482920/item/eugoods_09_482920_3x4.jpg">`;

  it('ordre : à plat du coloris acheté, photos produit, portée, autres coloris (à recoloriser)', () => {
    const list = orderCandidates('482920', '38', parseCandidates(html, '482920'));
    expect(list.map((c) => c.kind)).toEqual(['item-plat', 'sub', 'item-porte', 'autre-coloris']);
    expect(list[0].url).toContain('/WesternCommon/imagesgoods/482920/item/goods_38_482920_3x4.jpg');
    expect(list[3]).toMatchObject({ color: '09', needsRecolor: true });
  });

  it('choix par défaut : première photo sans personne, sinon une photo à plat d’un autre coloris', () => {
    expect(defaultCandidate([{ person: true }, { person: false }, { person: true }])).toBe(1);
    expect(defaultCandidate([{ person: true, kind: 'item-plat' }, { person: true, kind: 'item-porte' }, { kind: 'autre-coloris' }])).toBe(2);
  });
});
