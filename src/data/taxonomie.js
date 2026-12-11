// Taxonomie des pièces : catégories, sous-catégories et caractéristiques géométriques de modélisation.
// Source unique des identifiants stockés dans dressing.json (formulaire, filtres, schéma de réponse Gemini).
//
// Champs structurels d'une pièce :
//   type_col, manches { longueur, emmanchure, poignet }, fermeture, coupe, longueur_buste, ourlet
// Applicabilité : hauts et vestes → tous ; pantalons → fermeture, coupe, ourlet ; chaussures et accessoires → aucun.
// Un champ non applicable vaut null ; un champ applicable vide ('') est « à classer ».
//
// Migration : les fiches de l'ancien schéma (« Hauts », « Bas », « Vestes & Manteaux »…) sont converties sans IA
// quand la correspondance est évidente (Jean → jean, Doudoune → doudoune) ; sinon la sous-catégorie reste vide et
// l'outil « Analyser et classifier le dressing » laisse Gemini trancher sur l'image. Les anciens détails de
// construction (type_col, ourlet, fermeture, longueur, col, poignets) sont conservés tels quels dans
// details_historiques : rien n'est perdu.

const opts = (pairs) => pairs.map(([value, label]) => ({ value, label }));

export const CATEGORIES_TAXO = opts([
  ['vestes', 'Vestes'],
  ['pulls_sweats', 'Pulls & Sweats'],
  ['tshirts', 'T-shirts & chemises'],
  ['pantalons', 'Pantalons'],
  ['chaussures', 'Chaussures'],
  ['accessoires', 'Accessoires'],
]);

export const SOUS_CATEGORIES_TAXO = {
  vestes: opts([['blouson_bomber', 'Blouson / bomber'], ['blazer_costume', 'Blazer / veste de costume'], ['surchemise', 'Surchemise'],
    ['veste_jean_cuir', 'Veste en jean / cuir'], ['doudoune', 'Doudoune'], ['manteau_trench_parka', 'Manteau / trench / parka']]),
  pulls_sweats: opts([['pull_maille_fine', 'Pull maille fine'], ['pull_grosse_maille', 'Pull grosse maille'], ['sweatshirt', 'Sweat-shirt'],
    ['hoodie', 'Hoodie'], ['cardigan', 'Cardigan'], ['pull_sans_manches', 'Pull sans manches']]),
  tshirts: opts([['tshirt', 'T-shirt'], ['polo', 'Polo'], ['chemise', 'Chemise']]),
  pantalons: opts([['chino_habille', 'Chino / pantalon habillé'], ['jean', 'Jean'], ['cargo', 'Cargo'], ['jogging', 'Jogging'], ['short_bermuda', 'Short / bermuda']]),
  chaussures: opts([['baskets_basses', 'Baskets basses'], ['baskets_montantes', 'Baskets montantes'], ['chaussures_ville', 'Chaussures de ville'],
    ['mocassins', 'Mocassins'], ['bottines', 'Bottines'], ['sandales_espadrilles', 'Sandales / espadrilles']]),
  accessoires: opts([['ceinture', 'Ceinture'], ['cravate_noeud', 'Cravate / nœud papillon'], ['echarpe_foulard', 'Écharpe / foulard'],
    ['couvre_chef', 'Couvre-chef'], ['lunettes', 'Lunettes'], ['sac', 'Sac']]),
};

export const TYPES_COL = opts([
  ['rond', 'Col rond'], ['v', 'Col V'], ['polo', 'Col polo'], ['chemise_francais', 'Col chemise français'], ['chemise_italien', 'Col chemise italien'],
  ['chemise_boutonne', 'Col chemise boutonné'], ['mao', 'Col mao'], ['montant', 'Col montant'], ['roule', 'Col roulé'],
  ['revers_crante', 'Revers cranté'], ['revers_pointe', 'Revers pointe'], ['chale', 'Col châle'], ['capuche', 'Capuche'], ['sans_col', 'Sans col'],
]);
export const MANCHES_LONGUEURS = opts([['sans_manches', 'Sans manches'], ['courtes', 'Courtes'], ['trois_quarts', 'Trois-quarts'], ['longues', 'Longues']]);
export const EMMANCHURES = opts([['droite', 'Droite (montée)'], ['raglan', 'Raglan'], ['epaule_tombante', 'Épaule tombante']]);
export const POIGNETS = opts([['bord_simple', 'Bord simple'], ['bord_cote', 'Bord-côte'], ['poignet_boutonne', 'Poignet boutonné'], ['poignet_droit', 'Poignet droit']]);
export const FERMETURES = opts([
  ['ferme_enfilable', 'Fermé (à enfiler)'], ['patte_boutons', 'Patte de boutonnage'], ['demi_zip', 'Demi-zip'], ['zip_integral', 'Zip intégral'],
  ['zip_sous_patte', 'Zip sous patte'], ['boutonnage_simple', 'Boutonnage simple'], ['boutons_pression', 'Boutons pression'],
  ['boutonnage_croise', 'Boutonnage croisé'], ['zip_asymetrique', 'Zip asymétrique'],
]);
export const COUPES = opts([['ajustee', 'Ajustée / slim'], ['droite', 'Droite'], ['ample_oversize', 'Ample / oversize'], ['fuselee', 'Fuselée'],
  ['large', 'Large (wide leg)'], ['barrel', 'Barrel (jambe arrondie)']]);
/** Coupes propres aux pantalons : sur un haut ou une veste, elles valent « ample_oversize ». */
const COUPES_PANTALON = ['large', 'barrel'];
export const LONGUEURS_BUSTE = opts([['courte', 'Courte'], ['standard', 'Standard'], ['mi_longue_longue', 'Mi-longue / longue']]);
export const OURLETS = opts([['droit', 'Droit'], ['bord_cote', 'Bord-côte'], ['revers', 'Revers'], ['fente_dos', 'Fente dos']]);

export const CATEGORIES = CATEGORIES_TAXO.map((o) => o.value);
const label = (list, v) => list.find((o) => o.value === v)?.label || '';
export const categorieLabel = (v) => label(CATEGORIES_TAXO, v) || v || '';
export const sousCategorieLabel = (g) => label(SOUS_CATEGORIES_TAXO[g?.categorie] || [], g?.sous_categorie) || g?.sous_categorie || '';

/** Champs structurels applicables à une catégorie (les autres valent null). */
export function champsApplicables(categorie) {
  if (['vestes', 'pulls_sweats', 'tshirts'].includes(categorie)) return ['type_col', 'manches', 'fermeture', 'coupe', 'longueur_buste', 'ourlet'];
  if (categorie === 'pantalons') return ['fermeture', 'coupe', 'ourlet'];
  return [];
}

const LISTES = { type_col: TYPES_COL, fermeture: FERMETURES, coupe: COUPES, longueur_buste: LONGUEURS_BUSTE, ourlet: OURLETS };
const valide = (list, v) => (list.some((o) => o.value === v) ? v : '');

/**
 * Contraint catégorie, sous-catégorie et champs structurels aux identifiants autorisés (valeurs IA ou saisies).
 * Champ non applicable → null ; valeur inconnue → '' (à classer).
 */
export function sanitizeStructure(g) {
  const out = { ...g };
  if (!CATEGORIES.includes(out.categorie)) out.categorie = 'tshirts';
  out.sous_categorie = valide(SOUS_CATEGORIES_TAXO[out.categorie], out.sous_categorie);
  const app = champsApplicables(out.categorie);
  for (const [k, list] of Object.entries(LISTES)) out[k] = app.includes(k) ? valide(list, out[k]) : null;
  if (out.categorie !== 'pantalons' && COUPES_PANTALON.includes(out.coupe)) out.coupe = 'ample_oversize';
  const m = out.manches && typeof out.manches === 'object' ? out.manches : {};
  out.manches = app.includes('manches')
    ? { longueur: valide(MANCHES_LONGUEURS, m.longueur), emmanchure: valide(EMMANCHURES, m.emmanchure), poignet: valide(POIGNETS, m.poignet) }
    : null;
  return out;
}

/** Vrai si la sous-catégorie ou un champ structurel applicable est vide : la pièce est à analyser. */
export function structureIncomplete(g) {
  if (!g?.sous_categorie) return true;
  // Sans manches : ni emmanchure ni poignet à renseigner
  const mancheVide = (m) => !m?.longueur || (m.longueur !== 'sans_manches' && (!m.emmanchure || !m.poignet));
  return champsApplicables(g.categorie).some((k) => (k === 'manches' ? mancheVide(g.manches) : !g[k]));
}

/** Famille de l'ancien schéma (« Hauts », « Bas »…) : vocabulaire du moteur Pixel Art, des formes 3D et du styliste. */
const FAMILLE = { vestes: 'Vestes & Manteaux', pulls_sweats: 'Hauts', tshirts: 'Hauts', pantalons: 'Bas', chaussures: 'Chaussures', accessoires: 'Accessoires' };
export const familleDe = (g) => FAMILLE[g?.categorie] || g?.categorie || '';

// ------------------------------------------------------------------ migration de l'ancien schéma
const ANCIENNES = ['Hauts', 'Bas', 'Vestes & Manteaux', 'Chaussures', 'Accessoires', 'Ensembles'];
/** Ancienne (catégorie, sous-catégorie) → [catégorie, sous-catégorie] ; '' = ambigu, Gemini tranchera. */
const CORRESPONDANCES = {
  'Hauts': { 'T-shirt': ['tshirts', 'tshirt'], 'Chemise': ['tshirts', 'chemise'], 'Blouse': ['tshirts', 'chemise'], 'Polo': ['tshirts', 'polo'],
    'Débardeur': ['tshirts', ''], 'Pull': ['pulls_sweats', ''], 'Cardigan': ['pulls_sweats', 'cardigan'], 'Sweat': ['pulls_sweats', ''], '': ['tshirts', ''] },
  'Bas': { 'Jean': ['pantalons', 'jean'], 'Chino': ['pantalons', 'chino_habille'], 'Cargo': ['pantalons', 'cargo'], 'Jogging': ['pantalons', 'jogging'],
    'Short': ['pantalons', 'short_bermuda'], '': ['pantalons', ''] },
  'Vestes & Manteaux': { 'Manteau': ['vestes', 'manteau_trench_parka'], 'Trench': ['vestes', 'manteau_trench_parka'], 'Parka': ['vestes', 'manteau_trench_parka'],
    'Blazer': ['vestes', 'blazer_costume'], 'Surchemise': ['vestes', 'surchemise'], 'Blouson': ['vestes', 'blouson_bomber'], 'Doudoune': ['vestes', 'doudoune'], '': ['vestes', ''] },
  'Chaussures': { 'Derbies': ['chaussures', 'chaussures_ville'], 'Escarpins': ['chaussures', 'chaussures_ville'], 'Mocassins': ['chaussures', 'mocassins'],
    'Bottines': ['chaussures', 'bottines'], 'Sandales': ['chaussures', 'sandales_espadrilles'], '': ['chaussures', ''] },
  'Accessoires': { 'Écharpe': ['accessoires', 'echarpe_foulard'], 'Bonnet': ['accessoires', 'couvre_chef'], 'Casquette': ['accessoires', 'couvre_chef'],
    'Ceinture': ['accessoires', 'ceinture'], 'Sac': ['accessoires', 'sac'], 'Lunettes': ['accessoires', 'lunettes'], '': ['accessoires', ''] },
  'Ensembles': { 'Costume': ['vestes', 'blazer_costume'], '': ['tshirts', ''] },
};
const COUPE_ANCIENNE = { 'Ajustée': 'ajustee', 'Droite': 'droite', 'Ample': 'ample_oversize', 'Oversize': 'ample_oversize' };
const DETAILS_ANCIENS = ['type_col', 'ourlet', 'fermeture', 'longueur', 'col', 'poignets'];

/** Fiche de l'ancien schéma → nouvelle taxonomie (idempotent : une fiche déjà migrée est renvoyée telle quelle). */
export function migrerTaxonomie(g) {
  if (!g || !ANCIENNES.includes(g.categorie)) return g;
  const table = CORRESPONDANCES[g.categorie];
  const [categorie, sous_categorie] = table[g.sous_categorie] || table[''];
  const anciens = Object.fromEntries(DETAILS_ANCIENS.filter((k) => g[k]).map((k) => [k, g[k]]));
  const reste = { ...g };
  for (const k of ['longueur', 'col', 'poignets']) delete reste[k]; // remplacés par longueur_buste et manches.poignet
  return sanitizeStructure({
    ...reste,
    categorie, sous_categorie,
    coupe: COUPE_ANCIENNE[g.coupe] || '',
    type_col: '', fermeture: '', ourlet: '', longueur_buste: '', manches: null,
    ...(Object.keys(anciens).length ? { details_historiques: { ...g.details_historiques, ...anciens } } : {}),
  });
}

const ids = (list) => list.map((o) => o.value).join(' | ');
/**
 * Arborescence en texte, pour les consignes IA (Gemini Vision, Claude Desktop) : identifiants exacts uniquement.
 */
export function taxonomieTexte() {
  return [
    `"categorie" : ${ids(CATEGORIES_TAXO)}`,
    `"sous_categorie" selon la catégorie : ${Object.entries(SOUS_CATEGORIES_TAXO).map(([c, l]) => `${c} → ${ids(l)}`).join(' ; ')}`,
    `"type_col" (vestes, pulls_sweats, tshirts ; sinon null) : ${ids(TYPES_COL)}`,
    `"manches" (vestes, pulls_sweats, tshirts ; sinon null) : objet { "longueur": ${ids(MANCHES_LONGUEURS)}, "emmanchure": ${ids(EMMANCHURES)}, "poignet": ${ids(POIGNETS)} }`,
    `"fermeture" (vestes, pulls_sweats, tshirts, pantalons ; sinon null) : ${ids(FERMETURES)}`,
    `"coupe" (vestes, pulls_sweats, tshirts, pantalons ; sinon null) : ${ids(COUPES)} — ${COUPES_PANTALON.join(' et ')} : pantalons uniquement`,
    `"longueur_buste" (vestes, pulls_sweats, tshirts ; sinon null) : ${ids(LONGUEURS_BUSTE)}`,
    `"ourlet" (vestes, pulls_sweats, tshirts, pantalons ; sinon null) : ${ids(OURLETS)}`,
  ].join('\n');
}

/**
 * Fusion du résultat de classification dans une fiche : seuls les champs vides sont complétés (une valeur déjà
 * présente, saisie à la main ou migrée, est conservée). Exception : si la sous-catégorie était vide, la catégorie
 * proposée par l'IA remplace celle de la migration (déduite sans voir l'image) et tous les champs suivent.
 */
export function completerStructure(g, patch) {
  const reclasse = !g.sous_categorie && patch.categorie && patch.categorie !== g.categorie;
  const base = reclasse ? { ...g, categorie: patch.categorie } : g;
  const vide = (v) => v === '' || v == null;
  const out = { categorie: base.categorie };
  out.sous_categorie = vide(base.sous_categorie) ? patch.sous_categorie : base.sous_categorie;
  for (const k of ['type_col', 'fermeture', 'coupe', 'longueur_buste', 'ourlet']) out[k] = reclasse || vide(base[k]) ? patch[k] : base[k];
  // « ample_oversize » sur un pantalon date d'avant les coupes large / barrel : l'IA peut la préciser
  if (out.categorie === 'pantalons' && base.coupe === 'ample_oversize' && COUPES_PANTALON.includes(patch.coupe)) out.coupe = patch.coupe;
  const m = base.manches || {}, pm = patch.manches || {};
  out.manches = { longueur: !reclasse && m.longueur ? m.longueur : pm.longueur, emmanchure: !reclasse && m.emmanchure ? m.emmanchure : pm.emmanchure, poignet: !reclasse && m.poignet ? m.poignet : pm.poignet };
  const s = sanitizeStructure({ ...base, ...out });
  return Object.fromEntries(['categorie', 'sous_categorie', 'type_col', 'manches', 'fermeture', 'coupe', 'longueur_buste', 'ourlet'].map((k) => [k, s[k]]));
}
