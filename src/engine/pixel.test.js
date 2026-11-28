// Moteur pixel art haute définition : RLE, palettes 4 tons, motifs, pile de calques (sans navigateur).
import { beforeAll, describe, expect, it } from 'vitest';
import { BACKGROUND, H, W, decodeRLE, encodeRLE, hexToRgb, patternColor, rampFrom, rgbToOklch } from './pixelArtEngine.js';
import { FOOT_Y, prepareFigure, renderFigure, slotOf } from './figure.js';
import { planOf, spritesOf } from './pixelPatterns.js';
import { CX, Y } from './landmarks.js';
import { avatarEffectif } from '../data/avatar.js';
import { normalizeProfil } from '../data/profile.js';

const navy = '#283048';
const pieces = [
  { id: 'b', categorie: 'Bas', sous_categorie: 'Pantalon à pinces', nom: 'Pantalon à pinces', forme: 'large', coupe: 'Droite', code_hex: '#E8E0D0' },
  { id: 's', categorie: 'Chaussures', sous_categorie: 'Derbies', nom: 'Derbies', code_hex: '#22252E' },
  { id: 'v', categorie: 'Vestes & Manteaux', sous_categorie: 'Veste zippée à capuche', nom: 'Veste zippée', coupe: 'Ample', code_hex: navy },
];
const profil = normalizeProfil({ sexe: 'homme', colorimetrie: { peau: '#E2BC9E', cheveux: '#3B2A20', yeux: '#4A3A2E', axes: { t: 0.4 } } });
const px = (img, x, y) => { const i = (y * img.width + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2]]; };
const L = (rgb) => rgbToOklch(rgb)[0];

describe('RLE', () => {
  it('encode puis décode à l’identique (lettre = valeur, nombre = longueur)', () => {
    const a = Uint8Array.from([0, 0, 0, 1, 2, 2, 5, 5, 5, 5, 0]);
    expect(encodeRLE(a)).toBe('a3bc2f4a');
    expect([...decodeRLE('a3bc2f4a', 11)]).toEqual([...a]);
  });
  it('signale une matrice tronquée', () => {
    expect(() => decodeRLE('a3', 5)).toThrow();
  });
});

describe('palette 4 tons', () => {
  it('l’indice 4 restitue exactement la couleur de la fiche', () => {
    expect(rampFrom(navy)[4]).toEqual(hexToRgb(navy));
  });
  it('lumière > base > ombre moyenne > ombre profonde > contour (clair et foncé)', () => {
    for (const hex of [navy, '#E8E0D0', '#E2BC9E', '#111111']) {
      const r = rampFrom(hex, { kind: hex === '#E2BC9E' ? 'skin' : 'cloth' });
      const l = [5, 4, 3, 2, 1].map((i) => L(r[i]));
      for (let k = 0; k + 1 < l.length; k++) expect(l[k]).toBeGreaterThan(l[k + 1] - 1e-6);
    }
  });
  it('motifs : rayures et carreaux modifient la couleur de base', () => {
    const c = hexToRgb('#DCE6F2');
    expect(patternColor(c, 'Rayé', 3, 5)).not.toEqual(c);
    expect(patternColor(c, 'Rayé', 3, 6)).toEqual(c);
    expect(patternColor(c, 'Carreaux', 10, 3)).not.toEqual(c);
  });
});

describe('figure haute définition', () => {
  const avatar = avatarEffectif(profil);
  beforeAll(() => prepareFigure({ sexe: 'homme', pieces }));

  it('grille 160 × 240, fond albâtre, jamais de noir pur', () => {
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces });
    expect([img.width, img.height]).toEqual([W, H]);
    expect([W, H]).toEqual([160, 240]);
    expect(px(img, 2, 2)).toEqual(hexToRgb(BACKGROUND));
    let black = false;
    for (let i = 0; i < W * H; i++) if (!img.data[i * 4] && !img.data[i * 4 + 1] && !img.data[i * 4 + 2]) black = true;
    expect(black).toBe(false);
  });
  it('la veste recouvre le buste (bleu marine) et le pantalon les jambes (écru)', () => {
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces });
    const [r, , b] = px(img, CX - 10, Y.chestY);
    expect(b).toBeGreaterThan(r);
    const [lr, , lb] = px(img, CX - 10, Y.kneeY + 10);
    expect(lr).toBeGreaterThan(lb);
    expect(lr).toBeGreaterThan(180);
  });
  it('changer la carnation conserve les ombres (mêmes indices, autres couleurs)', () => {
    const a = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [] });
    const b = renderFigure({ view: 'face', sexe: 'homme', avatar: { ...avatar, carnation: '#6A4431' }, pieces: [] });
    const pa = px(a, CX, Y.chestY + 10), pb = px(b, CX, Y.chestY + 10);
    expect(pa).not.toEqual(pb);
    expect(L(pb)).toBeLessThan(L(pa));
  });
  it('vue de dos : la capuche de la veste est visible entre les omoplates', () => {
    const img = renderFigure({ view: 'dos', sexe: 'homme', avatar, pieces });
    const [r, , b] = px(img, CX, 60);
    expect(b).toBeGreaterThan(r);
  });
  it('ordre des couches : chaussures < bas < haut < maille < veste < accessoires', () => {
    expect([pieces[1], pieces[0], { categorie: 'Hauts', forme: 'tshirt' }, { categorie: 'Hauts', forme: 'pull-rond' }, pieces[2], { categorie: 'Accessoires' }].map(slotOf)).toEqual([4, 5, 7, 8, 9, 10]);
  });
  it('catalogue : la fiche choisit le bon patron', () => {
    expect(planOf(pieces[2]).file).toBe('haut-veste-capuche');
    expect(planOf({ categorie: 'Vestes & Manteaux', sous_categorie: 'Blazer' }).file).toBe('haut-blazer');
    expect(planOf({ categorie: 'Bas', sous_categorie: 'Jean', forme: 'slim' }).file).toBe('bas-jean-slim');
    expect(planOf({ categorie: 'Hauts', sous_categorie: 'Chemise', forme: 'chemise-droite', formalite: 4 }).slot).toBe(4.5);
    expect(planOf({ categorie: 'Vestes & Manteaux', sous_categorie: 'Veste zippée à capuche' }).hood).toBe(true);
    expect(spritesOf('haut-veste-capuche')['face|Ample'].w).toBeGreaterThan(40);
  });
  it('la morphologie élargit les épaules et la taille agrandit la figure', () => {
    const base = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [] });
    const wide = renderFigure({ view: 'face', sexe: 'homme', morpho: { epaules: 1.15 }, avatar, pieces: [] });
    const tall = renderFigure({ view: 'face', sexe: 'homme', morpho: { taille: 190 }, avatar, pieces: [] });
    const extent = (img, y) => { let n = 0; for (let x = 0; x < W; x++) if (px(img, x, y).join() !== hexToRgb(BACKGROUND).join()) n++; return n; };
    const top = (img) => { for (let y = 0; y < H; y++) if (extent(img, y)) return y; return H; };
    expect(extent(wide, Y.shoulderY + 6)).toBeGreaterThan(extent(base, Y.shoulderY + 6));
    expect(top(tall)).toBeLessThan(top(base));
  });
  it('silhouette femme : ancien moteur 128 × 192', () => {
    const img = renderFigure({ view: 'face', sexe: 'femme', avatar, pieces: [] });
    expect([img.width, img.height]).toEqual([128, 192]);
  });
});

describe('règles anti-chevauchement', () => {
  const avatar = avatarEffectif(profil);
  const tenue = [
    { id: 'j', categorie: 'Bas', sous_categorie: 'Jogging', forme: 'jogging', ourlet: 'droit', code_hex: '#5B5F66' },
    { id: 'c', categorie: 'Hauts', sous_categorie: 'Chemise', type_col: 'col_chemise', ourlet: 'droit', formalite: 2, code_hex: '#DCE6F2' },
    { id: 'r', categorie: 'Hauts', sous_categorie: 'Pull col roulé', forme: 'pull-roule', code_hex: '#7A2E35' },
    { id: 'k', categorie: 'Chaussures', sous_categorie: 'Baskets', code_hex: '#F4F4F4' },
  ];
  beforeAll(() => prepareFigure({ sexe: 'homme', pieces: tenue }));
  // Couleurs de peau possibles (rampe complète de la carnation, contour compris)
  const skinSet = () => {
    const nu = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [] });
    const set = new Set();
    for (let y = 150; y < 200; y++) for (let x = 0; x < W; x++) set.add(px(nu, x, y).join());
    set.delete(hexToRgb(BACKGROUND).join());
    return set;
  };

  it('pieds : aucun pixel de peau sous la cheville avec des chaussures fermées', () => {
    const skin = skinSet();
    for (const view of ['face', 'dos']) {
      const img = renderFigure({ view, sexe: 'homme', avatar, pieces: [tenue[0], tenue[3]] });
      let n = 0;
      for (let y = FOOT_Y; y < H; y++) for (let x = 0; x < W; x++) if (skin.has(px(img, x, y).join())) n++;
      expect(n, view).toBe(0);
    }
  });
  it('peau sous le tissu : rien ne dépasse du buste, des manches ni des jambes', () => {
    const skin = skinSet();
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [tenue[0], tenue[1], tenue[3]] });
    let n = 0;
    for (let y = Y.shoulderY + 4; y < Y.ankleY - 6; y++) {
      for (let x = 0; x < W; x++) {
        const hand = Math.abs(x - CX) > 26 && y > Y.wristY - 4 && y < Y.fingerY + 4; // mains nues : autorisées
        if (!hand && skin.has(px(img, x, y).join())) n++;
      }
    }
    expect(n).toBe(0);
  });
  it('tête et col : le menton passe devant un col roulé, aucun col ne le traverse', () => {
    const nu = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [] });
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [tenue[2]] });
    for (let x = CX - 3; x <= CX + 3; x++) expect(px(img, x, Y.chin - 1)).toEqual(px(nu, x, Y.chin - 1));
  });
  it('orientation : chaque pièce utilise le patron de la vue active', () => {
    for (const g of tenue) {
      const p = planOf(g);
      expect(p.key('face')).toMatch(/face/);
      expect(p.key('dos')).toMatch(/dos/);
    }
  });
  it('attributs structurels : chemise ourlet droit, jogging à jambe droite, veste ouverte', () => {
    expect(planOf(tenue[1]).file).toBe('haut-chemise-droite');
    expect(planOf({ categorie: 'Hauts', sous_categorie: 'Chemise', type_col: 'col_chemise' }).file).toBe('haut-chemise');
    expect(planOf(tenue[0]).file).toBe('bas-jogging-droit');
    expect(planOf({ categorie: 'Bas', sous_categorie: 'Jogging', forme: 'jogging' }).file).toBe('bas-jogging');
    expect(planOf({ categorie: 'Vestes & Manteaux', sous_categorie: 'Blazer', fermeture: 'ouverte' }).file).toBe('haut-blazer-ouvert');
    expect(planOf({ categorie: 'Vestes & Manteaux', sous_categorie: 'Veste', type_col: 'col_montant', ourlet: 'bord_cote' }).file).toBe('haut-blouson');
  });
  it('jogging à jambe droite : jambe de 15 à 16 px, parallèle du genou à l’ourlet', () => {
    const img = renderFigure({ view: 'face', sexe: 'homme', avatar, pieces: [tenue[0]] });
    const bg = hexToRgb(BACKGROUND).join();
    const legWidth = (y) => { let n = 0; for (let x = CX + 1; x < W; x++) if (px(img, x, y).join() !== bg) n++; return n; };
    const knee = legWidth(Y.kneeY), low = legWidth(212);
    expect(knee).toBeGreaterThanOrEqual(15);
    expect(knee).toBeLessThanOrEqual(17);
    expect(Math.abs(knee - low)).toBeLessThanOrEqual(1);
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
