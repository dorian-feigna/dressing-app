import { describe, expect, it } from 'vitest';
import { parRangee, rangeeDe } from './rangees.js';

describe('rangées du dressing', () => {
  it('range chaque pièce dans une seule rangée', () => {
    expect(rangeeDe({ categorie: 'Vestes & Manteaux', sous_categorie: 'Parka' })).toBe('vestes');
    expect(rangeeDe({ categorie: 'Hauts', sous_categorie: 'Sweat' })).toBe('pulls');
    expect(rangeeDe({ categorie: 'Hauts', sous_categorie: 'Cardigan' })).toBe('pulls');
    expect(rangeeDe({ categorie: 'Hauts', sous_categorie: 'Chemise' })).toBe('hauts');
    expect(rangeeDe({ categorie: 'Hauts', sous_categorie: '' })).toBe('hauts');
    expect(rangeeDe({ categorie: 'Bas', sous_categorie: 'Short' })).toBe('bas');
    expect(rangeeDe({ categorie: 'Ensembles', sous_categorie: 'Costume' })).toBe('vestes');
  });
  it('ordre vertical fixe, rangées vides masquées, ordre interne conservé', () => {
    const items = [
      { id: 'a', categorie: 'Chaussures' }, { id: 'b', categorie: 'Hauts', sous_categorie: 'T-shirt' },
      { id: 'c', categorie: 'Vestes & Manteaux' }, { id: 'd', categorie: 'Hauts', sous_categorie: 'Polo' },
    ];
    const r = parRangee(items);
    expect(r.map((x) => x.id)).toEqual(['vestes', 'hauts', 'chaussures']);
    expect(r[1].items.map((g) => g.id)).toEqual(['b', 'd']);
  });
});
