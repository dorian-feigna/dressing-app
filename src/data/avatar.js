// Avatar du mannequin pixel art (profil.json → avatar) : carnation, cheveux, pilosité, yeux.
// Sans dépendance graphique. Les couleurs vides (null) reprennent celles prélevées par la section
// Colorimétrie (profil.colorimetrie.peau / cheveux / yeux), sinon une valeur neutre.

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
  { label: 'Blond foncé', hex: '#9C7A4E' },
  { label: 'Blond', hex: '#D2B47A' },
  { label: 'Roux', hex: '#9A4A28' },
  { label: 'Gris', hex: '#9A9894' },
  { label: 'Blanc', hex: '#E4E1DA' },
];

export const COUPES_CHEVEUX = [
  { value: 'reference', label: 'Bouclés (mannequin de référence)' },
  { value: 'nu', label: 'Crâne nu' },
  { value: 'rase', label: 'Rasés' },
  { value: 'court', label: 'Courts' },
  { value: 'boucle', label: 'Bouclés courts' },
  { value: 'mi-long', label: 'Mi-longs' },
  { value: 'long', label: 'Longs' },
  { value: 'chignon', label: 'Chignon' },
];

export const PILOSITES = [
  { value: 'aucune', label: 'Aucune' },
  { value: 'moustache', label: 'Moustache' },
  { value: 'barbe-courte', label: 'Barbe de quelques jours' },
  { value: 'barbe', label: 'Barbe' },
];

export const DEFAULT_AVATAR = { carnation: null, cheveux: null, coupe: null, pilosite: 'aucune', yeux: null };

const HEX = /^#[0-9a-f]{6}$/i;
const hexOrNull = (v) => (HEX.test(v || '') ? v.toUpperCase() : null);

/** Avatar conforme (valeurs inconnues → automatique). */
export function normalizeAvatar(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  return {
    carnation: hexOrNull(a.carnation),
    cheveux: hexOrNull(a.cheveux),
    yeux: hexOrNull(a.yeux),
    coupe: COUPES_CHEVEUX.some((c) => c.value === a.coupe) ? a.coupe : null,
    pilosite: PILOSITES.some((c) => c.value === a.pilosite) ? a.pilosite : 'aucune',
  };
}

/**
 * Sous-ton de la colorimétrie : axe température de l'analyse (−1 froid … +1 chaud), 0 si inconnu.
 * Il teinte les ombres de la peau (rosées si froid, cuivrées si chaud).
 */
export const warmthOf = (colorimetrie) => {
  const t = Number(colorimetrie?.axes?.t);
  return Number.isFinite(t) ? Math.max(-1, Math.min(1, t)) : 0;
};

/**
 * Valeurs effectives de l'avatar pour le rendu.
 * @returns {{ carnation, cheveux, yeux, coupe, pilosite, warmth, source: { carnation, cheveux, yeux } }}
 */
export function avatarEffectif(profil) {
  const a = normalizeAvatar(profil?.avatar);
  const c = profil?.colorimetrie || {};
  const pick = (own, colo, def) => (own ? [own, 'avatar'] : HEX.test(colo || '') ? [colo.toUpperCase(), 'colorimetrie'] : [def, 'defaut']);
  const [carnation, sCarn] = pick(a.carnation, c.peau, CARNATIONS[2].hex);
  const [cheveux, sChev] = pick(a.cheveux, c.cheveux, CHEVEUX_COULEURS[1].hex);
  const [yeux, sYeux] = pick(a.yeux, c.yeux, '#4A3A2E');
  return {
    carnation, cheveux, yeux,
    coupe: a.coupe || (profil?.sexe === 'femme' ? 'long' : 'reference'),
    pilosite: a.pilosite,
    warmth: warmthOf(c),
    source: { carnation: sCarn, cheveux: sChev, yeux: sYeux },
  };
}
