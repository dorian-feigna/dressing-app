// Gestionnaire de calques (Layer Manager) : compose la figure Face ou Dos de l'arrière vers l'avant.
//
//  1. Fond albâtre + ombre portée ovale sous les pieds      7. Haut de deuxième couche (pull, sweat, maille)
//  2. Cheveux arrière (mi-longs, longs)                      8. Vêtement d'extérieur (veste, blouson, manteau)
//  3. Corps (anatomie Face ou Dos + boxer neutre)            9. Capuche d'un sweat porté sous une veste (dos)
//  4. Chaussures puis bas (le pantalon casse sur la         10. TÊTE reposée par-dessus les cols (visage, mâchoire,
//     chaussure) ; une chemise rentrée passe sous le bas        nuque), pilosité, cheveux avant
//  6. Haut de première couche (t-shirt, chemise)            11. Accessoires (bonnet, lunettes, écharpe…)
// Puis la morphologie du profil (épaules, taille, hanches, hauteur) est appliquée à la figure composée.
//
// Règles anti-chevauchement (pixel par pixel) :
//  • orientation : chaque pièce utilise le patron de la vue active (clé `${vue}|…`), jamais celui de l'autre ;
//  • pieds : avec des chaussures fermées, tout pixel du corps situé sous la ligne FOOT_Y et non recouvert par la
//    chaussure est masqué (aucun orteil ni talon ne dépasse) ; les sandales laissent le pied visible ;
//  • tête et col : la tête seule (corps ∩ ovale de la tête + oreilles, cou exclu) est reposée APRÈS les vêtements :
//    la mâchoire et la nuque passent devant l'arrière d'un col, une pointe de col ne traverse jamais le menton ;
//  • peau sous le tissu : les patrons sont raccordés au corps à la génération (atelier, cover) : aucun pixel de
//    bord du corps ne dépasse d'un vêtement couvrant.
//
// Silhouette homme : moteur haute définition 160 × 240 (patrons RLE de src/engine/sprites).
// Silhouette femme : ancien moteur 128 × 192 (src/engine/legacy) en attendant ses patrons haute définition.

import { applyMorpho, createImage, decodeSprite, groundShadow, paintSprite } from './pixelArtEngine.js';
import { filesFor, loadSpriteFiles, planOf, spritesOf } from './pixelPatterns.js';
import { Y } from './landmarks.js';
import { renderFigure as renderLegacy, slotOf as legacySlotOf } from './legacy/figure.js';

export { slotOf } from './pixelPatterns.js';
export { legacySlotOf };

const isFemme = (sexe) => sexe === 'femme';

/** Charge les patrons nécessaires (à appeler avant renderFigure ; instantané s'ils sont déjà en cache). */
export async function prepareFigure({ sexe = 'homme', pieces = [], adjustments = {} } = {}) {
  if (isFemme(sexe)) return;
  await loadSpriteFiles(filesFor(pieces, adjustments));
}

/** Vrai si tous les patrons nécessaires sont chargés. */
export function figureReady({ sexe = 'homme', pieces = [], adjustments = {} } = {}) {
  return isFemme(sexe) || filesFor(pieces, adjustments).every((f) => spritesOf(f));
}

/**
 * Rendu d'une figure.
 * @param opts { view: 'face'|'dos', sexe, morpho, avatar (avatarEffectif), pieces: garment[],
 *               adjustments: { [id]: { ampleur, longueur } } (px) }
 * @returns { width, height, data: Uint8ClampedArray } — 160 × 240 (homme) ou 128 × 192 (femme)
 */
export function renderFigure({ view = 'face', sexe = 'homme', morpho = {}, avatar, pieces = [], adjustments = {} }) {
  if (isFemme(sexe)) return renderLegacy({ view, sexe, morpho, avatar, pieces, adjustments });
  const need = filesFor(pieces, adjustments).filter((f) => !spritesOf(f));
  if (need.length) throw new Error(`Patrons non chargés : ${need.join(', ')} (appeler prepareFigure)`);

  const img = createImage();
  groundShadow(img);
  const hair = spritesOf('cheveux');
  const corps = spritesOf('corps');
  const coupe = avatar.coupe || 'reference'; // chevelure du mannequin de référence
  const hairPaint = { main: avatar.cheveux, kind: 'hair' };
  const bodyPaint = {
    main: avatar.carnation, kind: 'skin', warmth: avatar.warmth || 0,
    roles: { 1: '#F4F1EA', 4: avatar.cheveux, 5: avatar.yeux }, // 1 : boxer et blanc des yeux · 4 : sourcils · 5 : iris
  };

  // Pièces triées par couche (un costume = deux plans), patrons de la vue active uniquement
  const plans = [];
  for (const g of pieces) {
    const p = planOf(g, adjustments[g.id] || {});
    for (const q of [].concat(p || [])) plans.push(q);
  }
  plans.sort((a, b) => a.slot - b.slot);
  const spriteOf = (p) => spritesOf(p.file)?.[p.key(view)] || null;

  // Pieds : masque des chaussures fermées (pixels du corps sous FOOT_Y gardés seulement sous la chaussure)
  const shoes = plans.filter((p) => p.slot === 4 && !p.openShoe).map(spriteOf).filter(Boolean);
  const shoeMask = shoes.length ? maskOf(shoes) : null;
  bodyPaint.clip = shoeMask ? (x, y) => y < FOOT_Y || shoeMask[y * 160 + x] === 1 : null;

  // Cheveux arrière, corps
  const back = hair[`${coupe}|${view}|arriere`];
  if (back) paintSprite(img, back, hairPaint);
  paintSprite(img, corps[view], bodyPaint);

  const lateHoods = [];
  const accessories = [];
  for (const p of plans) {
    if (p.slot >= 10 && HEADWEAR.test(p.key(view))) { accessories.push(p); continue; }
    const sp = spriteOf(p);
    if (!sp) continue;
    const paint = { main: p.g.code_hex || '#808080', motif: p.motif, wide: /larg/i.test(`${p.g.nom} ${p.g.motif}`) };
    const sprite = p.longueur && p.zone ? stretched(sp, p.zone[0], p.longueur) : sp;
    // Haut rentré : coupé sous la ceinture (le pantalon, posé ensuite, recouvre la coupe)
    if (p.slot === 4.5) paint.clip = (x, y) => y <= Y.beltY + 2;
    paintSprite(img, sprite, paint);
    // Capuche d'un haut recouverte par une veste : reposée par-dessus, vue de dos
    if (p.hood && view === 'dos' && plans.some((q) => q.slot > p.slot && q.slot === 9)) lateHoods.push({ after: 9, p, paint });
    if (p.slot === 9) {
      for (const h of lateHoods.splice(0)) paintSprite(img, spritesOf('accessoires')[`capuche|${h.p.coupe}`], h.paint);
    }
  }

  // Tête reposée devant les cols, puis pilosité et cheveux avant
  if (plans.length) paintSprite(img, corps[`tete|${view}`], { ...bodyPaint, clip: null });
  if (view === 'face' && avatar.pilosite && avatar.pilosite !== 'aucune') {
    const b = hair[`pilosite|${avatar.pilosite}`];
    if (b) paintSprite(img, b, hairPaint);
  }
  const front = hair[`${coupe}|${view}|avant`];
  if (front) paintSprite(img, front, hairPaint);

  // Couvre-chefs et lunettes en dernier (bonnet par-dessus les cheveux, lunettes sur le visage)
  for (const p of accessories) {
    const sp = spriteOf(p);
    if (sp) paintSprite(img, sp, { main: p.g.code_hex || '#808080', motif: p.motif });
  }
  return applyMorpho(img, morpho);
}

/** Accessoires portés sur la tête (posés après la tête et les cheveux) ; les autres suivent l'ordre des couches. */
const HEADWEAR = /^(bonnet|casquette|lunettes)\|/;

/** Ligne à partir de laquelle un pied nu est masqué par une chaussure fermée (dessus du pied). */
export const FOOT_Y = Y.ankleY + 1;

/** Masque 160 × 240 (1 = couvert) de patrons. */
function maskOf(sprites) {
  const m = new Uint8Array(160 * 240);
  for (const s of sprites) {
    const d = decodeSprite(s);
    for (let y = 0; y < d.h; y++) for (let x = 0; x < d.w; x++) if (d.idx[y * d.w + x]) m[(d.y + y) * 160 + d.x + x] = 1;
  }
  return m;
}

// ------------------------------------------------------------------ longueur (réglage de l'essayage)
const stretchCache = new Map();
/**
 * Allonge (rows > 0) ou raccourcit (rows < 0) un patron en répétant / retirant des lignes réparties sur une
 * bande de 24 px à partir de y0 (sous la taille pour un haut, sous le genou pour un pantalon) :
 * l'ourlet, ses plis et son contour sont conservés intacts.
 */
function stretched(sprite, y0, rows) {
  const key = `${rows}|${y0}`;
  let per = stretchCache.get(sprite);
  if (!per) { per = new Map(); stretchCache.set(sprite, per); }
  if (per.has(key)) return per.get(key);
  const sp = decodeSprite(sprite);
  const span = 24;
  const a = Math.max(0, Math.min(sp.h - 1, y0 - sp.y));
  const b = Math.min(sp.h, a + span);
  const n = Math.max(-(b - a - 2), rows);
  const order = [];
  for (let r = 0; r < a; r++) order.push(r);
  const len = b - a;
  for (let k = 0; k < len + n; k++) order.push(a + Math.min(len - 1, Math.floor((k * len) / (len + n))));
  for (let r = b; r < sp.h; r++) order.push(r);
  const h = order.length;
  const idx = new Uint8Array(sp.w * h), mat = new Uint8Array(sp.w * h);
  order.forEach((r, y) => {
    idx.set(sp.idx.subarray(r * sp.w, (r + 1) * sp.w), y * sp.w);
    mat.set(sp.mat.subarray(r * sp.w, (r + 1) * sp.w), y * sp.w);
  });
  const out = { x: sp.x, y: sp.y, w: sp.w, h, idx, mat };
  per.set(key, out);
  return out;
}

/** Couleur d'un pixel (tests et contrôle). */
export function pixelAt(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
