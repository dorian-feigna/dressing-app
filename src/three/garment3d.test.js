// Moteur 3D des vêtements : règles de patronage et extraction de matière (parties pures, sans WebGL).
import { describe, expect, it } from 'vitest';
import { EASE_MM, LAYER_MM, MM, garmentSpec, layerOf, outfitUnderEases } from './garmentGeometryBuilder.js';
import { PATCH, distanceToEdge, fabricKind, proceduralHeight } from './fabricTextureExtractor.js';
import { detailsDe } from '../data/details3d.js';
import { sanitizeGarment } from '../data/schema.js';

const blouson = { id: 'v', categorie: 'Vestes & Manteaux', sous_categorie: 'Blouson', nom: 'Blouson court', matiere: 'Coton', coupe: 'Droite' };
const tshirt = { id: 't', categorie: 'Hauts', sous_categorie: 'T-shirt', nom: 'T-shirt', coupe: 'Droite' };
const hoodie = { id: 'h', categorie: 'Hauts', sous_categorie: 'Sweat', nom: 'Hoodie', coupe: 'Oversize' };
const manteau = { id: 'm', categorie: 'Vestes & Manteaux', sous_categorie: 'Manteau', nom: 'Manteau', matiere: 'Laine', coupe: 'Droite' };

describe('aisance et couches', () => {
  it('aisance radiale selon la coupe (+ couche)', () => {
    const base = (coupe) => garmentSpec({ ...tshirt, coupe }).easeU / MM - layerOf(tshirt) * LAYER_MM;
    expect(base('Ajustée')).toBeCloseTo(EASE_MM['Ajustée'], 0);
    expect(base('Oversize')).toBeCloseTo(EASE_MM.Oversize, 0);
    expect(base('Ample')).toBeGreaterThan(base('Droite'));
  });
  it('ordre des couches : t-shirt < sweat < veste < manteau', () => {
    expect([tshirt, hoodie, blouson, manteau].map(layerOf)).toEqual([1, 2, 3, 4]);
  });
  it('une couche extérieure reste au-dessus d’un sweat oversize', () => {
    const under = outfitUnderEases([manteau, hoodie, tshirt]);
    expect(under.t).toBe(0);
    expect(under.h).toBeCloseTo(garmentSpec(tshirt).easeU, 6);
    expect(under.m).toBeGreaterThanOrEqual(garmentSpec(hoodie).easeU);
  });
});

describe('détails de construction', () => {
  it('blouson : court, col montant, zip, poignets côtelés', () => {
    const d = detailsDe(blouson);
    expect([d.longueur, d.col, d.fermeture, d.poignets]).toEqual(['courte', 'montant', 'zip', 'cotes']);
  });
  it('la saisie de la fiche prime sur la déduction', () => {
    expect(detailsDe({ ...blouson, col: 'chemise', fermeture: 'boutons' }).col).toBe('chemise');
    expect(sanitizeGarment({ ...blouson, col: 'n-importe', poignets: 'droits' })).toMatchObject({ col: '', poignets: 'droits' });
  });
});

describe('matière', () => {
  it('famille de tissu', () => {
    expect(fabricKind({ matiere: 'Laine mérinos', sous_categorie: 'Pull' })).toBe('maille');
    expect(fabricKind({ matiere: 'Denim brut', sous_categorie: 'Jean' })).toBe('denim');
    expect(fabricKind({ sous_categorie: 'Doudoune' })).toBe('synthetique');
    expect(fabricKind(blouson)).toBe('serge');
  });
  it('motifs procéduraux sans couture (bords opposés raccordés)', () => {
    for (const p of ['knit', 'rib', 'twill', 'denim', 'wool', 'leather', 'plain']) {
      const h = proceduralHeight(p, PATCH);
      let jump = 0, inner = 0;
      for (let y = 0; y < PATCH; y++) {
        jump += Math.abs(h[y * PATCH] - h[y * PATCH + PATCH - 1]);
        inner += Math.abs(h[y * PATCH + 100] - h[y * PATCH + 101]);
      }
      expect(jump).toBeLessThan(inner * 3 + 1);
    }
  });
  it('distance au bord du masque', () => {
    const w = 9, m = new Uint8Array(w * w).fill(1);
    for (let i = 0; i < w; i++) { m[i] = 0; m[(w - 1) * w + i] = 0; m[i * w] = 0; m[i * w + w - 1] = 0; }
    const d = distanceToEdge(m, w, w);
    expect(d[4 * w + 4]).toBeGreaterThan(d[1 * w + 4]);
    expect(d[0]).toBe(0);
  });
});
