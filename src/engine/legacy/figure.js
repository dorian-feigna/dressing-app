// Ancien moteur 128 × 192 — conservé pour la silhouette femme en attendant ses patrons haute définition.
// Gestionnaire de calques (Layer Manager) : compose la figure Face ou Dos de l'arrière vers l'avant.
//
//  1. Fond albâtre + ombre portée au sol       6. Chaussures
//  2. Cheveux arrière (mi-longs, longs)         7. Haut de première couche (t-shirt, chemise) — rentré ou non
//  3. Base anatomique (Face ou Dos)             8. Haut de deuxième couche (pull, maille)
//  4. Visage, pilosité et cheveux avant         9. Vêtement d'extérieur (veste, blouson, manteau)
//  5. Bas (pantalon, jean, short, jupe)        10. Accessoires (écharpe, ceinture, sac, bonnet…)
// Une capuche portée sous une veste est reportée au-dessus de la couche 9 (vue de dos).
// L'aisance de chaque couche est au moins celle de la couche inférieure + 1 px : jamais de chevauchement.

import { blit, createImage, groundShadow, hexToRgb, rampFrom } from './pixelArtEngine.js';
import {
  EASE_PX, bodyLayer, drawAccessory, drawBottom, drawDress, drawHoodBack, drawShoes, drawTop, hairLayers, isTucked, makeFrame, topSpec,
} from './pixelPatterns.js';
import { formeDe } from '../../data/formes.js';
import { fabricLike } from '../fabric.js';

/** Couche de rendu d'une pièce (5 à 10). */
export function slotOf(g) {
  switch (g.categorie) {
    case 'Bas': return 5;
    case 'Chaussures': return 6;
    case 'Hauts': return /^(pull|sweat|hoodie|cardigan)/.test(formeDe(g) || '') ? 8 : 7;
    case 'Vestes & Manteaux': return 9;
    case 'Accessoires': return 10;
    case 'Ensembles': return /costume/i.test(g.sous_categorie || '') ? 9 : 7;
    default: return null;
  }
}

/**
 * Rendu d'une figure.
 * @param opts { view: 'face'|'dos', sexe, morpho, avatar (avatarEffectif), pieces: garment[], adjustments: { [id]: { ampleur, longueur } } (px) }
 * @returns { width, height, data: Uint8ClampedArray } (RGBA 128 × 192)
 */
export function renderFigure({ view = 'face', sexe = 'homme', morpho = {}, avatar, pieces = [], adjustments = {} }) {
  const F = makeFrame(sexe, morpho);
  const img = createImage();
  groundShadow(img, F.cx, F.ground, 30);
  const ramps = {
    skin: rampFrom(avatar.carnation, { kind: 'skin', warmth: avatar.warmth }),
    hair: rampFrom(avatar.cheveux, { kind: 'hair' }),
    eyes: rampFrom(avatar.yeux, { kind: 'hair' }),
  };
  const anat = { ramps, hex: avatar.carnation };
  const hair = avatar.coupe === 'nu' ? null : hairLayers(F, view, avatar); // crâne nu : aucun calque de cheveux
  if (hair) blit(img, hair.back, anat);
  blit(img, bodyLayer(F, view), anat);
  if (hair) blit(img, hair.front, anat);

  // Pièces triées par couche ; un costume se dessine en deux temps (pantalon couche 5, veste couche 9)
  const items = [];
  for (const g of pieces) {
    const slot = slotOf(g);
    if (!slot) continue;
    if (g.categorie === 'Ensembles' && /costume/i.test(g.sous_categorie || '')) {
      items.push({ g: { ...g, categorie: 'Bas', forme: 'droit' }, slot: 5 });
      items.push({ g: { ...g, categorie: 'Vestes & Manteaux', sous_categorie: 'Blazer' }, slot: 9 });
    } else items.push({ g, slot });
  }
  items.sort((a, b) => a.slot - b.slot);

  let underEase = 0; // aisance maximale des couches du haut déjà posées
  let bottomEase = 0;
  const lateHoods = [];
  const hasOuterAbove = (slot) => items.some((it) => it.slot > slot && (it.slot === 8 || it.slot === 9));
  for (const { g, slot } of items) {
    const adj = adjustments[g.id] || {};
    const own = (EASE_PX[g.coupe] ?? 1) + (adj.ampleur || 0);
    const paint = { hex: g.code_hex || '#808080', motif: motifOf(g), wide: /larg/i.test(`${g.nom} ${g.motif}`) };
    let out = null;
    if (slot === 5) {
      out = drawBottom(g, F, { view, ease: own, longueur: adj.longueur });
      bottomEase = own;
    } else if (slot === 6) {
      out = drawShoes(g, F, { view });
    } else if (slot === 7 || slot === 8 || slot === 9) {
      const base = own + (slot === 7 ? 0.5 : slot === 8 ? 1.5 : 2.5);
      const ease = underEase ? Math.max(base, underEase + 1.2) : base;
      underEase = Math.max(underEase, ease);
      if (g.categorie === 'Ensembles' && !/costume/i.test(g.sous_categorie || '')) {
        out = drawDress(g, F, { view, ease, longueur: adj.longueur });
      } else {
        const tucked = slot === 7 && isTucked(g) && items.some((it) => it.slot === 5);
        out = drawTop(g, F, { view, ease, tucked, longueur: adj.longueur });
        const sp = out.spec || topSpec(g, F);
        // Capuche d'une pièce portée sous une autre : visible par-dessus, au dos
        if (sp.hood && view === 'dos') {
          const hood = drawHoodBack(F);
          if (hasOuterAbove(slot)) lateHoods.push({ layer: hood, paint }); else out.extra = { layer: hood, paint };
        }
      }
    } else if (slot === 10) {
      out = drawAccessory(g, F, { view, bottomEase });
    }
    if (!out) continue;
    blit(img, out.layer, paint);
    if (out.extra) blit(img, out.extra.layer, out.extra.paint);
    if (slot === 9 || (slot === 8 && !items.some((it) => it.slot === 9))) {
      while (lateHoods.length) { const h = lateHoods.shift(); blit(img, h.layer, h.paint); }
    }
  }
  for (const h of lateHoods) blit(img, h.layer, h.paint);
  return img;
}

/** Motif effectif : motif de la fiche, ou texture de maille discrète pour une pièce tricotée unie. */
function motifOf(g) {
  const m = g.motif || 'Uni';
  if (m !== 'Uni') return m;
  return fabricLike(g) === 'maille' ? 'maille' : null;
}

/** Couleur moyenne d'une zone (tests et contrôle). */
export function pixelAt(img, x, y) {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2]];
}
export { hexToRgb };
