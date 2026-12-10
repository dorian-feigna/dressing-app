// Couleurs du mannequin (profil.json → avatar) : carnation, cheveux, yeux. Sans dépendance graphique.
// Par défaut (null), le mannequin affiche les couleurs de l'illustration de référence à l'identique
// (public/assets/mannequin_reference.png : carnation claire, blond foncé bouclé, yeux bleus). Une couleur n'est
// appliquée que si elle a été choisie explicitement dans l'onglet Profil.

/** Couleurs moyennes mesurées sur la référence (vue Face) — affichées comme choix « Référence ». */
export const REFERENCE_COULEURS = { carnation: '#DAAB93', cheveux: '#7D6232', yeux: '#6A7C88' };

export const CARNATIONS = [
  { label: 'Porcelaine', hex: '#F2D8C6' },
  { label: 'Claire', hex: '#E7C1A4' },
  { label: 'Beige', hex: '#D7A784' },
  { label: 'Mate', hex: '#BE8A62' },
  { label: 'Hâlée', hex: '#9C6A47' },
  { label: 'Ébène', hex: '#6A4431' },
  { label: 'Profonde', hex: '#4A2F23' },
];

export const CHEVEUX_COULEURS = [
  { label: 'Noir', hex: '#211C19' },
  { label: 'Brun foncé', hex: '#3B2A20' },
  { label: 'Châtain', hex: '#6A4A33' },
  { label: 'Blond', hex: '#D2B47A' },
  { label: 'Roux', hex: '#9A4A28' },
  { label: 'Gris', hex: '#9A9894' },
  { label: 'Blanc', hex: '#E4E1DA' },
];

export const YEUX_COULEURS = [
  { label: 'Marron foncé', hex: '#3E2A1E' },
  { label: 'Marron', hex: '#6B4423' },
  { label: 'Noisette', hex: '#8A6A3A' },
  { label: 'Vert', hex: '#5E7A4E' },
  { label: 'Gris', hex: '#7D8790' },
];

export const DEFAULT_AVATAR = { carnation: null, cheveux: null, yeux: null };

const HEX = /^#[0-9a-f]{6}$/i;
const hexOrNull = (v) => (HEX.test(v || '') ? v.toUpperCase() : null);

/** Avatar conforme : trois couleurs explicites ou null (référence). Tout autre champ est abandonné. */
export function normalizeAvatar(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  return { carnation: hexOrNull(a.carnation), cheveux: hexOrNull(a.cheveux), yeux: hexOrNull(a.yeux) };
}

/**
 * Couleurs effectives du mannequin.
 * @returns {{ carnation: string|null, cheveux: string|null, yeux: string|null,
 *             source: { carnation, cheveux, yeux } }} — null / 'reference' : pixels de la référence intacts
 */
export function avatarEffectif(profil) {
  const a = normalizeAvatar(profil?.avatar);
  const src = (v) => (v ? 'avatar' : 'reference');
  return { ...a, source: { carnation: src(a.carnation), cheveux: src(a.cheveux), yeux: src(a.yeux) } };
}
