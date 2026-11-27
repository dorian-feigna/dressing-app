// Colorimétrie personnelle — méthode des 12 saisons, calculée localement (aucune IA, aucun envoi).
//
// Entrées : couleurs de peau, cheveux et yeux prélevées sur une photo du visage (la photo reste sur
// l'appareil) + deux questions de contrôle (veines du poignet, bijoux qui flattent).
// Trois axes normalisés dans [-1 ; 1] :
//   • température  (+ chaud / − froid)  : teinte de la peau (angle h* CIELAB), veines, bijoux, reflets des cheveux ;
//   • valeur       (+ clair / − foncé)  : clarté L* moyenne pondérée peau / cheveux / yeux ;
//   • intensité    (+ vif / − doux)     : contraste de clarté peau ↔ cheveux et saturation (C*) des yeux.
// La saison retenue est le prototype le plus proche (distance euclidienne) parmi 12 profils de référence.
// Compatibilité d'une couleur : écart perceptif CIEDE2000 avec la palette de la saison.
// Tous les seuils sont dans SEUILS_COLORIMETRIE (traçables, modifiables).

import { hexToRgb } from '../lib/color.js';

// ------------------------------------------------------------------ conversions
/** sRGB (hex) → CIELAB D65 [L, a, b]. */
export function hexToLab(hex) {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const x = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047;
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x), fy = f(y), fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** Chroma C* et angle de teinte h* (degrés, 0–360) d'une couleur Lab. */
export function lch([L, a, b]) {
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return [L, Math.hypot(a, b), h < 0 ? h + 360 : h];
}

/** Écart de couleur CIEDE2000 (Sharma, Wu & Dalal, 2005). ~2 : à peine visible ; > 20 : couleurs différentes. */
export function deltaE2000(lab1, lab2) {
  const [L1, a1, b1] = lab1, [L2, a2, b2] = lab2;
  const rad = Math.PI / 180;
  const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2);
  const Cm = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cm ** 7 / (Cm ** 7 + 25 ** 7)));
  const a1p = a1 * (1 + G), a2p = a2 * (1 + G);
  const C1p = Math.hypot(a1p, b1), C2p = Math.hypot(a2p, b2);
  const hp = (a, b) => { if (a === 0 && b === 0) return 0; const h = Math.atan2(b, a) / rad; return h < 0 ? h + 360 : h; };
  const h1p = hp(a1p, b1), h2p = hp(a2p, b2);
  const dLp = L2 - L1, dCp = C2p - C1p;
  let dhp = 0;
  if (C1p * C2p !== 0) {
    dhp = h2p - h1p;
    if (dhp > 180) dhp -= 360; else if (dhp < -180) dhp += 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin((dhp / 2) * rad);
  const Lpm = (L1 + L2) / 2, Cpm = (C1p + C2p) / 2;
  let hpm = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) > 180) hpm = h1p + h2p < 360 ? (h1p + h2p + 360) / 2 : (h1p + h2p - 360) / 2;
    else hpm = (h1p + h2p) / 2;
  }
  const T = 1 - 0.17 * Math.cos((hpm - 30) * rad) + 0.24 * Math.cos(2 * hpm * rad)
    + 0.32 * Math.cos((3 * hpm + 6) * rad) - 0.2 * Math.cos((4 * hpm - 63) * rad);
  const dTheta = 30 * Math.exp(-(((hpm - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cpm ** 7 / (Cpm ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lpm - 50) ** 2) / Math.sqrt(20 + (Lpm - 50) ** 2);
  const Sc = 1 + 0.045 * Cpm, Sh = 1 + 0.015 * Cpm * T;
  const Rt = -Math.sin(2 * dTheta * rad) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}

export const deltaE = (hex1, hex2) => deltaE2000(hexToLab(hex1), hexToLab(hex2));

// ------------------------------------------------------------------ seuils
export const SEUILS_COLORIMETRIE = {
  teintePeauNeutre: 55,   // h* de la peau (°) : au-dessus → plus jaune (chaud), en dessous → plus rosé (froid)
  teintePeauEchelle: 12,  // ° d'écart pour atteindre ±1
  poids: { peau: 0.45, veines: 0.3, bijoux: 0.15, cheveux: 0.1 },
  valeurPivot: 45,        // L* moyen pondéré correspondant à une valeur « moyenne »
  valeurEchelle: 20,
  poidsValeur: { peau: 0.4, cheveux: 0.45, yeux: 0.15 },
  contrastePivot: 45,     // |L* peau − L* cheveux| : ≈ 45 = contraste moyen
  contrasteEchelle: 20,
  chromaYeuxPivot: 25,    // C* des yeux (yeux marron ≈ 20–30, bleu vif ≥ 40)
  chromaYeuxEchelle: 15,
  ideal: 12,              // ΔE2000 ≤ 12 avec une couleur de la palette : idéale
  compatible: 20,         // ≤ 20 : compatible
  aEviter: 10,            // ≤ 10 d'une couleur à éviter (et plus proche d'elle que de la palette) : à éviter
};

const clamp = (x) => Math.max(-1, Math.min(1, x));

// ------------------------------------------------------------------ 12 saisons
// t = température, v = valeur, c = intensité (prototypes de référence de la méthode des 12 saisons)
const C = (nom, hex) => ({ nom, hex });
export const SAISONS_COULEUR = {
  'printemps-clair': {
    nom: 'Printemps clair', famille: 'Printemps', axes: { t: 0.4, v: 1, c: 0.3 },
    description: 'Couleurs claires, légères et lumineuses, à dominante chaude.',
    metaux: 'Or clair, or rose',
    palette: [C('Pêche', '#F6B99A'), C('Corail clair', '#F4907C'), C('Saumon', '#F2A48A'), C('Jaune beurre', '#F6E3A1'), C('Vert pomme clair', '#A9D58B'), C('Menthe', '#9ED8C0'), C('Turquoise clair', '#7FD1CF'), C('Bleu pervenche', '#8FA6E0'), C('Bleu ciel chaud', '#9CC7E8'), C('Lilas chaud', '#C3A6D8'), C('Rose tendre', '#F5A9B8'), C('Aqua', '#7EC8C4')],
    neutres: [C('Ivoire', '#FBF5E6'), C('Crème', '#F3E6C9'), C('Beige clair', '#E3CFAE'), C('Camel clair', '#CDA474'), C('Gris chaud clair', '#BDB6AA'), C('Marine clair', '#3E5A84')],
    eviter: [C('Noir', '#111111'), C('Bordeaux', '#5E1A25'), C('Gris anthracite', '#3A3A3C'), C('Brun foncé', '#3E2A1E')],
  },
  'printemps-chaud': {
    nom: 'Printemps chaud', famille: 'Printemps', axes: { t: 1, v: 0.4, c: 0.4 },
    description: 'Couleurs dorées, ensoleillées et franches.',
    metaux: 'Or jaune, laiton',
    palette: [C('Corail', '#F2725A'), C('Orange mandarine', '#F28C38'), C('Abricot', '#F5A962'), C('Jaune soleil', '#F5C842'), C('Vert herbe', '#6DB33F'), C('Vert olive clair', '#9AA84A'), C('Turquoise chaud', '#2FB5A8'), C('Bleu canard clair', '#3A9DA6'), C('Rouge tomate', '#E2492F'), C('Saumon', '#F49A7A'), C('Caramel', '#C17F3E'), C('Vert jade', '#3FA77A')],
    neutres: [C('Ivoire', '#FBF3DE'), C('Camel', '#C08F55'), C('Beige doré', '#D9BC8C'), C('Brun doré', '#8A5A2B'), C('Kaki chaud', '#9C8A5A'), C('Marine chaude', '#2F4464')],
    eviter: [C('Noir', '#111111'), C('Blanc pur', '#FFFFFF'), C('Rose froid', '#D86FA0'), C('Gris bleuté', '#8A96A8')],
  },
  'printemps-vif': {
    nom: 'Printemps vif', famille: 'Printemps', axes: { t: 0.4, v: 0.2, c: 1 },
    description: 'Couleurs vives, claires et contrastées, plutôt chaudes.',
    metaux: 'Or brillant',
    palette: [C('Rouge coquelicot', '#E8342F'), C('Corail vif', '#FF6F59'), C('Orange vif', '#FF8C1A'), C('Jaune citron chaud', '#FFD83D'), C('Vert vif', '#2DBE60'), C('Turquoise vif', '#00B5AD'), C('Bleu roi chaud', '#2F6FD6'), C('Fuchsia chaud', '#F0428C'), C('Violet vif', '#8D4FD1'), C('Vert émeraude clair', '#18A874'), C('Aqua vif', '#20C4CF'), C('Rose pivoine', '#F0607E')],
    neutres: [C('Blanc cassé', '#FAF6EE'), C('Camel', '#C29560'), C('Gris chaud', '#8E877C'), C('Marine', '#1F3157'), C('Chocolat au lait', '#6B4A33')],
    eviter: [C('Vieux rose', '#B98A8E'), C('Gris poussiéreux', '#A39E98'), C('Kaki terne', '#7D7A5E'), C('Taupe', '#8B7F75')],
  },
  'ete-clair': {
    nom: 'Été clair', famille: 'Été', axes: { t: -0.4, v: 1, c: -0.3 },
    description: 'Couleurs claires, fraîches et poudrées.',
    metaux: 'Argent, or blanc',
    palette: [C('Rose poudré', '#F1B6C6'), C('Lavande', '#C4B5E0'), C('Bleu poudre', '#A9C4E4'), C('Bleu ciel', '#9CC3E6'), C('Menthe froide', '#A7DCCB'), C('Vert d\'eau', '#B4D8C8'), C('Pervenche', '#9AA7DE'), C('Lilas', '#C7A8D6'), C('Framboise claire', '#E38AA6'), C('Jaune pâle froid', '#F4ECA8'), C('Aqua doux', '#93CFD2'), C('Rose dragée', '#F3C2D0')],
    neutres: [C('Blanc doux', '#F7F6F2'), C('Gris perle', '#D3D3D6'), C('Gris tourterelle', '#B4AFAB'), C('Taupe rosé', '#A3938F'), C('Marine douce', '#44587A')],
    eviter: [C('Noir', '#111111'), C('Orange', '#F28C38'), C('Moutarde', '#C99A2E'), C('Brun chaud', '#7A4B26')],
  },
  'ete-froid': {
    nom: 'Été froid', famille: 'Été', axes: { t: -1, v: 0.3, c: -0.3 },
    description: 'Couleurs fraîches, bleutées et modérément intenses.',
    metaux: 'Argent, platine',
    palette: [C('Rose framboise', '#C8507A'), C('Rose froid', '#E28AAE'), C('Bleu ardoise', '#5A7BA8'), C('Bleu glacier', '#8FB8DE'), C('Bleu moyen', '#4A78B8'), C('Vert sapin doux', '#3F7E6E'), C('Menthe', '#8ACFB7'), C('Prune', '#7A4A78'), C('Lavande', '#A99AD6'), C('Rouge framboise', '#B53A5C'), C('Turquoise froid', '#3EA6B4'), C('Bleu lavande', '#8C9DD6')],
    neutres: [C('Blanc doux', '#F5F5F3'), C('Gris clair', '#C8C9CC'), C('Gris ardoise', '#6E7480'), C('Marine', '#24304D'), C('Taupe froid', '#8E8580')],
    eviter: [C('Orange', '#F28C38'), C('Camel', '#C08F55'), C('Jaune d\'or', '#E8B93A'), C('Kaki', '#7D7550')],
  },
  'ete-doux': {
    nom: 'Été doux', famille: 'Été', axes: { t: -0.3, v: 0.1, c: -1 },
    description: 'Couleurs douces, grisées et fumées, légèrement froides.',
    metaux: 'Argent mat, étain',
    palette: [C('Vieux rose', '#C1949A'), C('Mauve', '#A88AA6'), C('Bleu gris', '#7F97AE'), C('Bleu jean délavé', '#7C98B8'), C('Vert sauge', '#93A89A'), C('Vert de gris', '#7FA09A'), C('Rose cendré', '#D3A9AF'), C('Prune douce', '#86677E'), C('Lavande grisée', '#A6A0C2'), C('Framboise douce', '#A8667C'), C('Canard doux', '#5F8A8C'), C('Ciel brumeux', '#A8BCCB')],
    neutres: [C('Blanc cassé', '#F1EFEA'), C('Gris tourterelle', '#AFA9A3'), C('Taupe', '#8B7F78'), C('Gris anthracite doux', '#55585E'), C('Marine grisée', '#3B4A62')],
    eviter: [C('Noir', '#111111'), C('Blanc pur', '#FFFFFF'), C('Orange vif', '#FF8C1A'), C('Fuchsia', '#E3247A')],
  },
  'automne-doux': {
    nom: 'Automne doux', famille: 'Automne', axes: { t: 0.3, v: -0.1, c: -1 },
    description: 'Couleurs feutrées et naturelles, légèrement chaudes.',
    metaux: 'Or mat, bronze',
    palette: [C('Sauge', '#9CA88A'), C('Olive doux', '#8A8A5E'), C('Kaki', '#8E8660'), C('Terracotta doux', '#B9826A'), C('Saumon grisé', '#D39C88'), C('Moutarde douce', '#C2A35E'), C('Canard doux', '#4F8080'), C('Bleu gris chaud', '#6F8794'), C('Rose terre', '#B88780'), C('Vert mousse', '#6F7D56'), C('Prune brune', '#7A5A5E'), C('Pêche grisée', '#D7AE94')],
    neutres: [C('Crème', '#EFE6D2'), C('Beige grège', '#C8B8A0'), C('Taupe chaud', '#8F7E6C'), C('Brun doux', '#6E5644'), C('Gris chaud', '#8A857C')],
    eviter: [C('Noir', '#111111'), C('Blanc pur', '#FFFFFF'), C('Fuchsia', '#E3247A'), C('Bleu électrique', '#1F5BFF')],
  },
  'automne-chaud': {
    nom: 'Automne chaud', famille: 'Automne', axes: { t: 1, v: -0.4, c: -0.4 },
    description: 'Couleurs riches et épicées, très chaudes.',
    metaux: 'Or jaune, cuivre, bronze',
    palette: [C('Rouille', '#B0502A'), C('Terracotta', '#C0643F'), C('Moutarde', '#C99A2E'), C('Ocre', '#C58B2F'), C('Orange brûlé', '#D2692A'), C('Vert olive', '#6B6B2F'), C('Vert mousse', '#5E6B34'), C('Canard', '#1F6F6F'), C('Cuivre', '#B36A3B'), C('Tomate brûlée', '#B5402B'), C('Kaki doré', '#8C7A3E'), C('Bleu pétrole', '#2E5E6B')],
    neutres: [C('Crème', '#F2E6C8'), C('Camel', '#B8864E'), C('Cognac', '#965A32'), C('Chocolat', '#4E3424'), C('Kaki', '#77704A')],
    eviter: [C('Noir', '#111111'), C('Rose froid', '#E28AAE'), C('Gris bleuté', '#8A96A8'), C('Bleu glacier', '#8FB8DE')],
  },
  'automne-profond': {
    nom: 'Automne profond', famille: 'Automne', axes: { t: 0.4, v: -1, c: -0.3 },
    description: 'Couleurs denses et profondes, plutôt chaudes.',
    metaux: 'Or vieilli, bronze, cuivre',
    palette: [C('Bordeaux chaud', '#7A2A2A'), C('Brique', '#9C3B28'), C('Vert forêt', '#2F4F35'), C('Vert olive foncé', '#4F5326'), C('Canard profond', '#1D4E55'), C('Aubergine chaude', '#5A2E3E'), C('Moutarde foncée', '#A87E22'), C('Rouille', '#A3492A'), C('Bleu pétrole', '#24485A'), C('Cuivre', '#A4592E'), C('Tomate brûlée', '#A6392A'), C('Prune', '#5E3A4A')],
    neutres: [C('Crème', '#EFE2C6'), C('Cognac', '#8A5230'), C('Chocolat', '#3F2A1E'), C('Kaki foncé', '#5C5636'), C('Anthracite chaud', '#3E3A36')],
    eviter: [C('Rose poudré', '#F1B6C6'), C('Bleu ciel', '#9CC3E6'), C('Lavande', '#C4B5E0'), C('Gris perle', '#D3D3D6')],
  },
  'hiver-profond': {
    nom: 'Hiver profond', famille: 'Hiver', axes: { t: -0.4, v: -1, c: 0.3 },
    description: 'Couleurs intenses et sombres, plutôt froides, fort contraste.',
    metaux: 'Argent, or blanc, platine',
    palette: [C('Rouge cerise', '#B0182E'), C('Bordeaux froid', '#6E1630'), C('Vert émeraude', '#0F6B4F'), C('Vert sapin', '#1E4D3E'), C('Bleu saphir', '#1D3F8F'), C('Bleu roi', '#2346A0'), C('Aubergine', '#4A1F45'), C('Fuchsia profond', '#B0206A'), C('Pétrole froid', '#14506A'), C('Violet profond', '#4E2A84'), C('Rouge vrai', '#C21E2E'), C('Turquoise profond', '#007C80')],
    neutres: [C('Noir', '#111111'), C('Blanc pur', '#FAFAFA'), C('Anthracite', '#33353A'), C('Marine profonde', '#141E38'), C('Gris acier', '#6C7079')],
    eviter: [C('Pêche', '#F6B99A'), C('Beige doré', '#D9BC8C'), C('Orange', '#F28C38'), C('Kaki doré', '#8C7A3E')],
  },
  'hiver-froid': {
    nom: 'Hiver froid', famille: 'Hiver', axes: { t: -1, v: -0.3, c: 0.4 },
    description: 'Couleurs glacées et nettes, très froides.',
    metaux: 'Argent, platine',
    palette: [C('Rouge framboise', '#C2185B'), C('Fuchsia', '#D81B7A'), C('Bleu roi', '#1F4FBF'), C('Bleu glacier', '#B8D8F0'), C('Rose glacé', '#F3C6DC'), C('Vert émeraude froid', '#00876A'), C('Violet', '#5B2C9A'), C('Bleu marine vif', '#1A2A6C'), C('Turquoise glacé', '#5FC8D0'), C('Prune froide', '#6A1E5A'), C('Lilas glacé', '#D6C8EE'), C('Rouge bleuté', '#B01E44')],
    neutres: [C('Blanc pur', '#FFFFFF'), C('Noir', '#111111'), C('Gris acier', '#6D727C'), C('Gris clair froid', '#C9CDD3'), C('Marine', '#1A2440')],
    eviter: [C('Orange', '#F28C38'), C('Camel', '#C08F55'), C('Moutarde', '#C99A2E'), C('Brun chaud', '#7A4B26')],
  },
  'hiver-vif': {
    nom: 'Hiver vif', famille: 'Hiver', axes: { t: -0.4, v: -0.2, c: 1 },
    description: 'Couleurs pures, saturées et très contrastées, plutôt froides.',
    metaux: 'Argent brillant, or blanc',
    palette: [C('Rouge vif', '#D6122F'), C('Fuchsia vif', '#E3247A'), C('Bleu électrique', '#1F5BFF'), C('Bleu roi', '#1F45C8'), C('Vert émeraude vif', '#00A36C'), C('Turquoise vif', '#00B3C4'), C('Violet électrique', '#7B2FD6'), C('Jaune citron', '#FFF05A'), C('Rose shocking', '#FF3E9E'), C('Vert menthe vif', '#3DDC97'), C('Cobalt', '#0047AB'), C('Magenta', '#C2007A')],
    neutres: [C('Blanc pur', '#FFFFFF'), C('Noir', '#111111'), C('Anthracite', '#2E3036'), C('Gris acier', '#70757F'), C('Marine', '#16224A')],
    eviter: [C('Beige', '#D7C4A4'), C('Vieux rose', '#B98A8E'), C('Kaki', '#7D7550'), C('Taupe', '#8B7F75')],
  },
};

// ------------------------------------------------------------------ analyse
/**
 * @param {{ peau:string, cheveux:string, yeux:string, veines?:'bleues'|'vertes'|'mixtes', bijoux?:'argent'|'or'|'les deux' }} input
 * @returns {{ saison, axes:{t,v,c}, classement:[{id, distance}], confiance:'forte'|'moyenne'|'faible', details }}
 */
export function analyzeColorimetry({ peau, cheveux, yeux, veines = 'mixtes', bijoux = 'les deux' }) {
  const S = SEUILS_COLORIMETRIE;
  const [Lp, Cp, hpk] = lch(hexToLab(peau));
  const [Lc, Cc, hc] = lch(hexToLab(cheveux));
  const [Ly, Cy] = lch(hexToLab(yeux));

  const tPeau = clamp((hpk - S.teintePeauNeutre) / S.teintePeauEchelle);
  const tVeines = veines === 'vertes' ? 1 : veines === 'bleues' ? -1 : 0;
  const tBijoux = bijoux === 'or' ? 1 : bijoux === 'argent' ? -1 : 0;
  // Reflets des cheveux : comptés seulement si les cheveux sont assez colorés (C* ≥ 10)
  const tCheveux = Cc >= 10 ? clamp((hc - 60) / 20) : 0;
  const t = clamp(S.poids.peau * tPeau + S.poids.veines * tVeines + S.poids.bijoux * tBijoux + S.poids.cheveux * tCheveux);

  const Lmoy = S.poidsValeur.peau * Lp + S.poidsValeur.cheveux * Lc + S.poidsValeur.yeux * Ly;
  const v = clamp((Lmoy - S.valeurPivot) / S.valeurEchelle);

  const contraste = Math.abs(Lp - Lc);
  const c = clamp(0.6 * ((contraste - S.contrastePivot) / S.contrasteEchelle) + 0.4 * ((Cy - S.chromaYeuxPivot) / S.chromaYeuxEchelle));

  const classement = Object.entries(SAISONS_COULEUR)
    .map(([id, s]) => ({ id, distance: Math.hypot(t - s.axes.t, v - s.axes.v, c - s.axes.c) }))
    .sort((a, b) => a.distance - b.distance);
  const marge = classement[1].distance - classement[0].distance;
  const confiance = marge >= 0.25 ? 'forte' : marge >= 0.1 ? 'moyenne' : 'faible';
  const r = (x) => Math.round(x * 100) / 100;
  return {
    saison: classement[0].id,
    axes: { t: r(t), v: r(v), c: r(c) },
    classement: classement.slice(0, 3).map((x) => ({ id: x.id, distance: r(x.distance) })),
    confiance,
    details: {
      teinte_peau: Math.round(hpk), clarte_peau: Math.round(Lp), chroma_peau: Math.round(Cp),
      clarte_cheveux: Math.round(Lc), clarte_moyenne: Math.round(Lmoy), contraste: Math.round(contraste), chroma_yeux: Math.round(Cy),
    },
  };
}

// ------------------------------------------------------------------ compatibilité des couleurs
/**
 * Statut d'une couleur pour une saison.
 * @returns {{ statut:'ideale'|'compatible'|'eviter'|'eloignee', proche:{nom,hex}, ecart:number }}
 */
export function colorMatch(hex, saisonId) {
  const s = SAISONS_COULEUR[saisonId];
  if (!s || !/^#[0-9a-f]{6}$/i.test(hex || '')) return null;
  const S = SEUILS_COLORIMETRIE;
  const lab = hexToLab(hex);
  const nearest = (list) => list.reduce((best, col) => {
    const d = deltaE2000(lab, hexToLab(col.hex));
    return !best || d < best.ecart ? { ...col, ecart: d } : best;
  }, null);
  const ok = nearest([...s.palette, ...s.neutres]);
  const bad = nearest(s.eviter);
  const round = (x) => Math.round(x * 10) / 10;
  if (bad.ecart <= S.aEviter && bad.ecart < ok.ecart) return { statut: 'eviter', proche: { nom: bad.nom, hex: bad.hex }, ecart: round(bad.ecart) };
  if (ok.ecart <= S.ideal) return { statut: 'ideale', proche: { nom: ok.nom, hex: ok.hex }, ecart: round(ok.ecart) };
  if (ok.ecart <= S.compatible) return { statut: 'compatible', proche: { nom: ok.nom, hex: ok.hex }, ecart: round(ok.ecart) };
  return { statut: 'eloignee', proche: { nom: ok.nom, hex: ok.hex }, ecart: round(ok.ecart) };
}

export const STATUT_LABEL = { ideale: 'Idéale', compatible: 'Compatible', eloignee: 'Éloignée', eviter: 'À éviter' };

/** Catégories portées près du visage : c'est là que la colorimétrie compte le plus. */
export function nearFace(g) {
  if (!g) return false;
  if (['Hauts', 'Vestes & Manteaux', 'Ensembles'].includes(g.categorie)) return true;
  return g.categorie === 'Accessoires' && /echarpe|écharpe|bonnet|foulard|casquette/i.test(`${g.sous_categorie} ${g.nom}`);
}

/** Résumé texte de la palette, pour les prompts IA (Gemini, Claude Desktop). */
export function colorimetryPromptText(colorimetrie) {
  const s = colorimetrie && SAISONS_COULEUR[colorimetrie.saison];
  if (!s) return '';
  const fmt = (l) => l.map((c) => `${c.nom} ${c.hex}`).join(', ');
  return `Colorimétrie de l'utilisateur : ${s.nom} (${s.description}). Près du visage (hauts, vestes, écharpes), privilégier : ${fmt(s.palette)} ; neutres : ${fmt(s.neutres)} ; éviter : ${fmt(s.eviter)}. Métaux : ${s.metaux}. Une couleur hors palette reste possible en bas ou en chaussures.`;
}
