import { describe, expect, it } from 'vitest';
import { RANGEES, parRangee } from './rangees.js';

describe('rangées du dressing', () => {
  it('une rangée par catégorie, dans l’ordre fixe', () => {
    expect(RANGEES.map((r) => r.id)).toEqual(['vestes', 'pulls_sweats', 'tshirts', 'pantalons', 'chaussures', 'accessoires']);
  });
  it('rangées vides masquées, ordre interne conservé', () => {
    const items = [
      { id: 'a', categorie: 'chaussures' }, { id: 'b', categorie: 'tshirts' },
      { id: 'c', categorie: 'vestes' }, { id: 'd', categorie: 'tshirts' },
    ];
    const r = parRangee(items);
    expect(r.map((x) => x.id)).toEqual(['vestes', 'tshirts', 'chaussures']);
    expect(r[1].items.map((g) => g.id)).toEqual(['b', 'd']);
  });
});
