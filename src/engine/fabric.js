// Famille de tissu d'une pièce (pour la texture de maille et les réglages par défaut).
export function fabricLike(g) {
  const t = `${g?.matiere || ''} ${g?.sous_categorie || ''} ${g?.nom || ''}`.toLowerCase();
  if (/maille|pull|cardigan|gilet|tricot|torsadé|cachemire|mérinos|laine/.test(t) && g?.categorie !== 'Vestes & Manteaux') return 'maille';
  if (/denim|jean/.test(t)) return 'denim';
  return 'tissu';
}
