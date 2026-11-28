// Moteur pixel art : grille, couleurs, palette de l'avatar, pile de calques (sans navigateur).
import { describe, expect, it } from 'vitest';
import { BACKGROUND, H, OUTLINE, W, hexToRgb, patternColor, rampFrom, shade, TONE } from './pixelArtEngine.js';
import { renderFigure, slotOf } from './figure.js';
import { makeFrame } from './pixelPatterns.js';
import { avatarEffectif } from '../data/avatar.js';
import { normalizeProfil } from '../data/profile.js';

const navy = '#243150';
const pieces = [
  { id: 'b', categorie: 'Bas', sous_categorie: 'Chino', nom: 'Chino', forme: 'chino', coupe: 'Droite', code_hex: '#E8DFD0' },
  { id: 's', categorie: 'Chaussures', sous_categorie: 'Derbies', nom: 'Derbies', code_hex: '#2B2F3A' },
  { id: 'v', categorie: 'Vestes & Manteaux', sous_categorie: 'Blouson', nom: 'Blouson court', coupe: 'Droite', code_hex: navy },
];
const profil = normalizeProfil({ sexe: 'homme', colorimetrie: { peau: '#E2BC9E', cheveux: '#3B2A20', yeux: '#4A3A2E', axes: { t: 0.4 } } });
const px = (img, x, y) => { const i = (y * W + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const all = (img) => { const out = new Set(); for (let i = 0; i < W * H; i++) out.add(`${img.data[i * 4]},${img.data[i * 4 + 1]},${img.data[i * 4 + 2]}`); return out; };

describe('couleurs', () => {
  it('le ton moyen du gabarit restitue exactement la couleur de la fiche', () => {
    expect(shade(hexToRgb(navy), TONE.base).map(Math.round)).toEqual(hexToRgb(navy));
    expect(shade(hexToRgb(navy), TONE.shadow)[2]).toBeLessThan(hexToRgb(navy)[2]);
  });
  it('palette de peau : 4 nuances, de la plus claire à la plus sombre', () => {
    const r = rampFrom('#D7A784', { kind: 'skin' });
    const lum = r.map(([a, b, c]) => a + b + c);
    expect(lum).toEqual([...lum].sort((a, b) => b - a));
  });
  it('motifs : rayures et carreaux modifient la couleur dans le masque', () => {
    const c = hexToRgb('#DCE6F2');
    expect(patternColor(c, 'Rayé', 3, 4)).not.toEqual(c);
    expect(patternColor(c, 'Rayé', 3, 5)).toEqual(c);
    expect(patternColor(c, 'Carreaux', 8, 3)).not.toEqual(c);
  });
});

describe('figure', () => {
  const avatar = avatarEffectif(profil);
  it('grille 128 × 192, fond albâtre, contours #2A2927 et jamais de noir pur', () => {
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces });
    expect(img.data.length).toBe(128 * 192 * 4);
    expect(px(img, 2, 2)).toEqual(hexToRgb(BACKGROUND));
    const colors = all(img);
    expect(colors.has(hexToRgb(OUTLINE).join(','))).toBe(true);
    expect(colors.has('0,0,0')).toBe(false);
  });
  it('le blouson recouvre le buste (couleur de la fiche) et le chino les jambes', () => {
    const F = makeFrame('homme');
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces });
    const [r, g, b] = px(img, F.cx - 8, F.chestY + 4);
    expect(b).toBeGreaterThan(r); // bleu marine
    const [lr, lg, lb] = px(img, F.cx - 7, F.kneeY + 6);
    expect(lr).toBeGreaterThan(lb); // écru
  });
  it('vue de dos : pas de visage, cheveux sur la tête', () => {
    const F = makeFrame('homme');
    const img = renderFigure({ view: 'dos', sexe: 'homme', avatar, pieces: [] });
    const hair = hexToRgb(avatar.cheveux);
    const [r, g, b] = px(img, F.cx - 3, Math.round(F.headCy));
    expect(Math.abs(r - hair[0]) + Math.abs(g - hair[1]) + Math.abs(b - hair[2])).toBeLessThan(80);
  });
  it('ordre des couches : bas < chaussures < haut < maille < veste < accessoires', () => {
    expect([pieces[0], pieces[1], { categorie: 'Hauts', forme: 'tshirt' }, { categorie: 'Hauts', forme: 'pull-rond' }, pieces[2], { categorie: 'Accessoires' }].map(slotOf)).toEqual([5, 6, 7, 8, 9, 10]);
  });
  it('la morphologie élargit les épaules et la taille agrandit la figure', () => {
    expect(makeFrame('homme', { epaules: 1.15 }).shoulderHalf).toBeGreaterThan(makeFrame('homme').shoulderHalf);
    expect(makeFrame('homme', { taille: 190 }).headTop).toBeLessThan(makeFrame('homme', { taille: 165 }).headTop);
  });
});

describe('avatar relié à la colorimétrie', () => {
  it('reprend peau, cheveux et yeux de l’analyse tant qu’ils ne sont pas réglés', () => {
    const a = avatarEffectif(profil);
    expect(a.carnation).toBe('#E2BC9E');
    expect(a.source.carnation).toBe('colorimetrie');
    const b = avatarEffectif({ ...profil, avatar: { ...profil.avatar, carnation: '#6A4431' } });
    expect(b.carnation).toBe('#6A4431');
    expect(b.source.carnation).toBe('avatar');
  });
  it('l’ancienne finition du mannequin 3D disparaît du profil', () => {
    expect(normalizeProfil({ finition: '#ECEAE6' })).not.toHaveProperty('finition');
  });
});
