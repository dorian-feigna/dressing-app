// Recadrage centré des découpes, recolorisation d'une teinte dominante et duplication d'une pièce.
import { describe, expect, it } from 'vitest';
import { centerPlacement, findOpaqueBounds } from './image.js';
import { dominantWeight, mapLightness, oklabToRgb, recolorPixels, rgbToOklab } from './cutoutRecolor.js';
import { buildDuplicate, nomVariante } from '../data/duplicate.js';
import { newGarment } from '../data/schema.js';

describe('trimAndCenterCutout : calculs', () => {
  it('boîte englobante des pixels alpha > 15', () => {
    const w = 10, h = 8, d = new Uint8ClampedArray(w * h * 4);
    const set = (x, y, a) => { d[(y * w + x) * 4 + 3] = a; };
    set(2, 3, 255); set(7, 5, 200); set(9, 0, 15); // alpha 15 : ignoré (halo)
    expect(findOpaqueBounds(d, w, h)).toEqual({ minX: 2, minY: 3, maxX: 7, maxY: 5 });
    expect(findOpaqueBounds(new Uint8ClampedArray(16), 2, 2)).toBe(null);
  });
  it('carré 800, marge 10 % : zone utile 640, centrage strict', () => {
    const p = centerPlacement(300, 600); // pièce verticale
    expect(p.fh).toBe(640);
    expect(p.fw).toBe(320);
    expect(p.dx).toBe(240); // (800 − 320) / 2
    expect(p.dy).toBe(80);  // (800 − 640) / 2
    const q = centerPlacement(1000, 500); // pièce horizontale, réduite
    expect(q).toMatchObject({ fw: 640, fh: 320, dx: 80, dy: 240 });
  });
});

describe('recolorisation', () => {
  it('OKLab aller-retour sans dérive', () => {
    for (const rgb of [[0, 0, 0], [255, 255, 255], [27, 38, 59], [180, 40, 40], [200, 160, 50]]) {
      oklabToRgb(...rgbToOklab(...rgb)).forEach((v, i) => expect(Math.abs(v - rgb[i])).toBeLessThanOrEqual(1));
    }
  });
  it('clarté : couleur d’origine → cible, noir et blanc fixes, ordre conservé', () => {
    expect(mapLightness(0.3, 0.3, 0.8)).toBeCloseTo(0.8);
    expect(mapLightness(0, 0.3, 0.8)).toBe(0);
    expect(mapLightness(1, 0.3, 0.8)).toBeCloseTo(1);
    expect(mapLightness(0.2, 0.3, 0.8)).toBeLessThan(mapLightness(0.4, 0.3, 0.8));
  });
  it('seule la teinte dominante change (logo blanc conservé, ombre recolorisée)', () => {
    const marine = [27, 38, 59], ombre = [15, 22, 36], blanc = [245, 245, 242];
    const px = new Uint8ClampedArray([...marine, 255, ...ombre, 255, ...blanc, 255, 9, 9, 9, 0]);
    recolorPixels(px, '#1B263B', '#B42828'); // bleu marine → rouge
    expect(px[0]).toBeGreaterThan(px[2]); // le tissu devient rouge
    expect(px[4]).toBeGreaterThan(px[6]); // l'ombre aussi…
    expect(px[4]).toBeLessThan(px[0]);    // …en restant plus sombre que le tissu éclairé
    expect([...px.slice(8, 12)]).toEqual([...blanc, 255]); // logo blanc intact
    expect([...px.slice(12, 16)]).toEqual([9, 9, 9, 0]);   // pixel transparent intact
    expect(dominantWeight(rgbToOklab(...blanc), rgbToOklab(...marine))).toBe(0);
  });
});

describe('duplication dans un autre coloris', () => {
  const source = {
    ...newGarment('vet_004'), nom: 'Pull col rond bleu marine', categorie: 'Hauts', sous_categorie: 'Pull', coupe: 'Ajustée',
    matiere: 'Laine mérinos', type_col: 'col_rond', ourlet: 'bord_cote', fermeture: 'aucune', motif: 'Uni', saisons: ['Hiver'],
    formalite: 3, couleur_principale: 'Bleu marine', code_hex: '#1B263B', sous_ton: 'froid', nb_ports: 12,
    dernier_port: '2026-11-20', date_ajout: '2025-10-01', prix_achat: 89, lien_achat: 'https://exemple.fr/pull', image_dos_path: './images/vet_004_dos.webp',
  };
  it('nouvelle pièce indépendante : structure copiée, usage remis à zéro', () => {
    const d = buildDuplicate(source, { code_hex: '#6d1f2b', couleur_principale: 'Bordeaux', sous_ton: 'chaud' }, 'vet_016', 'webp', '2026-11-29');
    expect(d).toMatchObject({
      id: 'vet_016', image_path: './images/vet_016.webp', nom: 'Pull col rond bordeaux', code_hex: '#6D1F2B',
      couleur_principale: 'Bordeaux', sous_ton: 'chaud', date_ajout: '2026-11-29', nb_ports: 0, dernier_port: null,
      // Source à l'ancien schéma : migrée (pull → pulls_sweats, sous-catégorie à classer), anciens détails conservés
      categorie: 'pulls_sweats', sous_categorie: '', coupe: 'ajustee', matiere: 'Laine mérinos', type_col: '',
      details_historiques: { type_col: 'col_rond', ourlet: 'bord_cote', fermeture: 'aucune' }, motif: 'Uni', saisons: ['Hiver'], formalite: 3, duplique_de: 'vet_004',
    });
    expect(d.prix_achat).toBe(null);
    expect(d.lien_achat).toBe('');
    expect(d.image_dos_path).toBeUndefined(); // ajouté par addGarment si le dos est recolorisé
    expect(source.saisons).not.toBe(d.saisons); // copie, pas de référence partagée
  });
  it('nom : couleur remplacée, sinon ajoutée', () => {
    expect(nomVariante('Chino écru', 'Écru', 'Kaki')).toBe('Chino kaki');
    expect(nomVariante('Blazer laine', 'Gris', 'Bleu marine')).toBe('Blazer laine (bleu marine)');
    expect(nomVariante('', 'Gris', 'Bleu')).toBe('Bleu');
  });
});
