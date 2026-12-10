// Rangées d'affichage du dressing (onglets Dressing et Profil) : ordre vertical fixe, de haut en bas.
// Chaque pièce appartient à une seule rangée, déduite de sa catégorie et de sa sous-catégorie :
// chemises, polos, débardeurs et hauts sans sous-catégorie rejoignent « T-shirts & hauts » ; jeans, shorts et
// joggings rejoignent « Pantalons » ; les ensembles (costume, robe, combinaison) rejoignent « Vestes ».

export const RANGEES = [
  { id: 'vestes', label: 'Vestes' },
  { id: 'pulls', label: 'Pulls & Sweats' },
  { id: 'hauts', label: 'T-shirts & hauts' },
  { id: 'bas', label: 'Pantalons' },
  { id: 'chaussures', label: 'Chaussures' },
  { id: 'accessoires', label: 'Accessoires' },
];

const PULLS = ['Pull', 'Sweat', 'Cardigan'];

/** Rangée d'une pièce. */
export function rangeeDe(g) {
  switch (g.categorie) {
    case 'Hauts': return PULLS.includes(g.sous_categorie) ? 'pulls' : 'hauts';
    case 'Bas': return 'bas';
    case 'Chaussures': return 'chaussures';
    case 'Accessoires': return 'accessoires';
    default: return 'vestes'; // Vestes & Manteaux, Ensembles
  }
}

/** Pièces regroupées par rangée, dans l'ordre fixe ; rangées vides omises, ordre interne conservé. */
export function parRangee(items) {
  return RANGEES.map((r) => ({ ...r, items: items.filter((g) => rangeeDe(g) === r.id) })).filter((r) => r.items.length);
}
