import { describe, expect, it } from 'vitest';
import { SAISONS_COULEUR, analyzeColorimetry, colorMatch, deltaE2000, hexToLab, nearFace } from './colorimetry.js';
import { evaluateOutfit } from './stylingRules.js';

describe('colorimétrie', () => {
  it('CIEDE2000 : valeurs de référence de Sharma et al. (2005)', () => {
    // Paires 1 et 7 du jeu de test officiel
    expect(deltaE2000([50, 2.6772, -79.7751], [50, 0, -82.7485])).toBeCloseTo(2.0425, 3);
    expect(deltaE2000([50, 0, 0], [50, -1, 2])).toBeCloseTo(2.3669, 3);
    expect(deltaE2000(hexToLab('#3E5C7E'), hexToLab('#3E5C7E'))).toBe(0);
  });

  it('12 saisons complètes', () => {
    expect(Object.keys(SAISONS_COULEUR)).toHaveLength(12);
    for (const s of Object.values(SAISONS_COULEUR)) {
      expect(s.palette.length).toBeGreaterThanOrEqual(10);
      expect(s.neutres.length).toBeGreaterThanOrEqual(5);
      [...s.palette, ...s.neutres, ...s.eviter].forEach((c) => expect(c.hex).toMatch(/^#[0-9A-F]{6}$/));
    }
  });

  it('classe des profils typés', () => {
    // Peau claire rosée, cheveux très foncés, yeux bleus vifs, veines bleues, argent → Hiver
    const hiver = analyzeColorimetry({ peau: '#EBCDC4', cheveux: '#1C1714', yeux: '#2F6FB5', veines: 'bleues', bijoux: 'argent' });
    expect(SAISONS_COULEUR[hiver.saison].famille).toBe('Hiver');
    // Peau dorée, cheveux blond doré, yeux verts clairs, veines vertes, or → Printemps
    const printemps = analyzeColorimetry({ peau: '#F0CBA4', cheveux: '#C9A062', yeux: '#7FA66A', veines: 'vertes', bijoux: 'or' });
    expect(SAISONS_COULEUR[printemps.saison].famille).toBe('Printemps');
    // Peau dorée mate, cheveux châtain cuivré, yeux noisette, veines vertes, or → Automne
    const automne = analyzeColorimetry({ peau: '#C99A73', cheveux: '#5A3520', yeux: '#6B4A2A', veines: 'vertes', bijoux: 'or' });
    expect(SAISONS_COULEUR[automne.saison].famille).toBe('Automne');
    // Peau claire rosée, cheveux blond cendré, yeux gris-bleu, veines bleues, argent → Été
    const ete = analyzeColorimetry({ peau: '#EDCFC6', cheveux: '#A8957F', yeux: '#7D8C99', veines: 'bleues', bijoux: 'argent' });
    expect(SAISONS_COULEUR[ete.saison].famille).toBe('Été');
  });

  it('compatibilité des couleurs', () => {
    expect(colorMatch('#F2725A', 'printemps-chaud').statut).toBe('ideale');
    expect(colorMatch('#111111', 'printemps-chaud').statut).toBe('eviter');
    expect(colorMatch('#111111', 'hiver-froid').statut).toBe('ideale');
    expect(colorMatch('pas-une-couleur', 'hiver-froid')).toBeNull();
  });

  it('R7 : avertit sans bloquer, ignore bas et chaussures', () => {
    const haut = { id: 'h', nom: 'Pull orange', categorie: 'Hauts', code_hex: '#F28C38', couleur_principale: 'Orange', saisons: [] };
    const bas = { id: 'b', nom: 'Chino', categorie: 'Bas', code_hex: '#F28C38', couleur_principale: 'Orange', saisons: [] };
    const chaussures = { id: 'c', nom: 'Derbies', categorie: 'Chaussures', code_hex: '#3E2A1E', couleur_principale: 'Brun', saisons: [] };
    expect(nearFace(haut)).toBe(true);
    expect(nearFace(bas)).toBe(false);
    const ev = evaluateOutfit([haut, { ...bas, code_hex: '#1A2440', couleur_principale: 'Bleu marine' }, chaussures], { colorimetrie: { saison: 'hiver-froid' } });
    const r7 = ev.resultats.find((x) => x.id === 'R7');
    expect(r7.statut).toBe('avertissement');
    expect(ev.bloquant).toBe(false);
    const sans = evaluateOutfit([haut, bas, chaussures], {});
    expect(sans.resultats.find((x) => x.id === 'R7')).toBeUndefined();
  });
});
