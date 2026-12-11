// Attributs structurels (type_col, ourlet, fermeture, coupe) et réglage de réflexion Gemini.
import { describe, expect, it } from 'vitest';
import { coupeId, coupeLabel, detailsDe, normFermeture, ourletBas } from './details3d.js';
import { sanitizeGarment } from './schema.js';
import { thinkingCandidates, thinkingFor } from '../services/gemini.js';

describe('attributs structurels', () => {
  it('coupe : identifiant et libellé historique sont équivalents', () => {
    expect(coupeLabel('ajustee')).toBe('Ajustée');
    expect(coupeLabel('Ajustée')).toBe('Ajustée');
    expect(coupeLabel('OVERSIZE')).toBe('Oversize');
    expect(coupeLabel('n/a')).toBe(null);
    expect(coupeId('Ample')).toBe('ample');
    // Fiches : coupe stockée en identifiant de la taxonomie ; l'ancien libellé est migré
    expect(sanitizeGarment({ categorie: 'tshirts', coupe: 'droite' }).coupe).toBe('droite');
    expect(sanitizeGarment({ categorie: 'Hauts', coupe: 'Oversize' }).coupe).toBe('ample_oversize');
  });

  it('fermeture : variantes d’écriture acceptées, valeur inconnue → automatique', () => {
    expect(normFermeture('demi-zip')).toBe('demi_zip');
    expect(normFermeture('Zip')).toBe('zip');
    expect(normFermeture('scratch')).toBe('');
  });

  it('chemise à ourlet droit et bomber à bord-côte restent distincts', () => {
    const chemise = detailsDe({ categorie: 'Hauts', sous_categorie: 'Chemise', type_col: 'col_chemise', ourlet: 'droit' });
    expect(chemise).toMatchObject({ type_col: 'col_chemise', col: 'chemise', ourlet: 'droit', fermeture: 'boutons' });
    const bomber = detailsDe({ categorie: 'Vestes & Manteaux', sous_categorie: 'Bomber' });
    expect(bomber).toMatchObject({ type_col: 'col_montant', ourlet: 'bord_cote', fermeture: 'zip' });
  });

  it('ancien champ col lu en repli, précisé par la pièce', () => {
    expect(detailsDe({ categorie: 'Hauts', sous_categorie: 'Polo', col: 'polo' })).toMatchObject({ type_col: 'col_chemise', col: 'polo' });
    expect(detailsDe({ categorie: 'Vestes & Manteaux', sous_categorie: 'Blazer', type_col: 'col_chemise' }).col).toBe('revers');
  });

  it('ourlet des bas : bord-côte pour un jogging, sinon droit', () => {
    expect(ourletBas({ sous_categorie: 'Jogging' })).toBe('bord_cote');
    expect(ourletBas({ sous_categorie: 'Jogging', ourlet: 'droit' })).toBe('droit');
    expect(ourletBas({ sous_categorie: 'Chino' })).toBe('droit');
  });
});

describe('réflexion minimale Gemini', () => {
  it('thinkingBudget 0 d\'abord, puis le niveau le plus bas accepté par le modèle', () => {
    expect(thinkingCandidates('gemini-3.8-flash')).toEqual([{ thinkingBudget: 0 }, { thinkingLevel: 'low' }]);
    expect(thinkingCandidates('gemini-3.5-flash-lite')).toEqual([{ thinkingBudget: 0 }, { thinkingLevel: 'minimal' }]);
    expect(thinkingFor('gemini-3.8-flash')).toEqual({ thinkingBudget: 0 });
    expect(thinkingFor('gemini-2.5-flash')).toEqual({ thinkingBudget: 0 });
    expect(thinkingFor('gemini-2.5-pro')).toBe(null);
  });
});
