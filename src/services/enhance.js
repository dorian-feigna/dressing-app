// « Embellir avec Gemini » : pont entre Garde-robe et l'app Gemini du téléphone (gratuite avec un compte Google),
// SANS appel à l'API Gemini (la retouche d'image n'a pas de niveau gratuit dans l'API).
//
// Parcours :
//  1. La fiche envoie la photo brute + le prompt ci-dessous vers l'app Gemini (menu de partage Android) ;
//     le prompt est aussi copié dans le presse-papiers.
//  2. L'image retouchée revient par le menu de partage (share_target du manifeste → service worker → #/embellir),
//     ou par import depuis la galerie.
//  3. Garde-robe la détoure, la centre et compare sa couleur à celle de la pièce (CIEDE2000) : si l'écart est
//     visible, l'utilisateur choisit (retouche telle quelle, retouche recolorée à la couleur d'origine, ou photo actuelle).

import { categorieLabel, familleDe, sousCategorieLabel } from '../data/taxonomie.js';
import { deltaE2000, hexToLab } from './colorimetry.js';

export const STYLES = {
  plat: { label: 'À plat', court: 'mise à plat vue de dessus' },
  fantome: { label: 'Mannequin invisible', court: 'porté sur mannequin invisible' },
};

/** Consignes de mise en forme propres à chaque catégorie. */
const MISE_EN_FORME = {
  plat: {
    Hauts: 'Corps bien droit et symétrique ; manches posées le long du corps, légèrement écartées, sans être repliées sur le devant ; col fermé et bien formé ; ourlet du bas droit.',
    'Vestes & Manteaux': 'Vêtement fermé comme sur la photo d\'origine ; corps droit et symétrique ; manches posées le long du corps, légèrement écartées ; col et revers bien formés.',
    Bas: 'Jambes droites, parallèles et de même longueur ; taille (ceinture) bien horizontale et à plat ; braguette fermée ; ourlets nets.',
    Chaussures: 'Paire vue de trois quarts avant, posée sur le sol, lacets propres et serrés comme sur la photo.',
    Accessoires: 'Objet posé à plat, bien centré, dans sa forme naturelle.',
    Ensembles: 'Chaque pièce bien à plat, alignée, sans se chevaucher.',
  },
  fantome: {
    Hauts: 'Forme portée en 3D, vue de face, épaules et poitrine remplies naturellement, manches tombant le long du corps ; intérieur du col visible à l\'arrière.',
    'Vestes & Manteaux': 'Forme portée en 3D, vue de face, fermée comme sur la photo d\'origine, épaules remplies naturellement, manches tombant le long du corps.',
    Bas: 'Forme portée en 3D, vue de face, jambes droites, taille ouverte vue légèrement de dessus.',
    Chaussures: 'Paire vue de trois quarts avant, posée sur le sol.',
    Accessoires: 'Objet présenté dans sa forme naturelle, vue de face.',
    Ensembles: 'Ensemble porté en 3D, vue de face, pièces superposées comme portées.',
  },
};

/**
 * Prompt « photo de boutique en ligne », fidèle au vêtement. Rédigé pour l'app Gemini (retouche d'image).
 * @param {object} garment fiche (nom, categorie, sous_categorie)
 * @param {{ style?: 'plat'|'fantome' }} options
 */
export function buildEnhancePrompt(garment = {}, { style = 'plat' } = {}) {
  const st = STYLES[style] ? style : 'plat';
  const piece = [sousCategorieLabel(garment) || categorieLabel(garment.categorie), garment.nom && `« ${garment.nom} »`].filter(Boolean).join(' ') || 'le vêtement';
  const forme = MISE_EN_FORME[st][familleDe(garment)] || MISE_EN_FORME[st].Hauts;
  const presentation = st === 'plat'
    ? 'Mise à plat (flat lay) vue exactement de dessus, appareil parallèle au vêtement, sans perspective.'
    : 'Mannequin invisible (« ghost mannequin ») : le vêtement garde le volume d\'un corps, mais aucune personne, aucun mannequin, aucune main n\'est visible.';

  return `Retouche cette photo de mon vêtement (${piece}) pour obtenir une photo de produit de boutique en ligne, en restant strictement fidèle au vêtement réel.

OBJECTIF
${presentation}
${forme}
Le vêtement est entier (rien n'est coupé), centré, et occupe environ 80 % de la hauteur ou de la largeur de l'image.

RENDU
1. Repassage : supprime tous les faux plis, froissements et marques de manipulation. Conserve les plis voulus par la coupe (pli marqué du pantalon, plis creux, fronces, pinces) ainsi que le tombé et l'épaisseur naturels du tissu. N'étire pas le vêtement.
2. Fond : uni, mat, sans texture ni dégradé, qui contraste avec le vêtement : gris clair neutre (#EEEEEE) en général ; gris moyen neutre (#A0A0A0) si le vêtement est blanc, écru, crème ou gris très clair.
3. Éclairage : lumière de studio douce et diffuse, neutre (lumière du jour, 5 500 K), venant du dessus, sans reflet brillant ni zone brûlée ou bouchée. Au plus une ombre très légère sous le vêtement.
4. Image carrée (1:1), nette, à la meilleure résolution possible.

FIDÉLITÉ (prioritaire sur l'esthétique)
- Couleur : même teinte, même saturation, même clarté que le tissu réel ; ne l'embellis pas et ne la rends pas plus vive.
- Coupe et proportions : longueur, largeur, forme des manches, du col, des épaules, de la taille et des ourlets identiques.
- Détails, au même nombre et au même endroit : boutons (couleur, taille, espacement), boutonnières, braguette (fermeture éclair ou boutons, côté de la patte), poches et rabats, passants de ceinture, rivets, cordons, fermetures éclair (couleur du métal), coutures et surpiqûres (couleur du fil), côtes et bords-côtes.
- Matière et motif : même texture (maille, côtes, chiné, grain du denim, lin), même motif à la même échelle et au même alignement.
- Logos, étiquettes, broderies, imprimés : reproduits à l'identique, sans en inventer, en retirer ni modifier le texte. S'ils sont illisibles, laisse-les tels quels.
- N'ajoute rien : aucun accessoire, cintre, personne, main, objet, texte ou filigrane. Ne change pas le design.
- Si la photo montre plusieurs objets, ne garde que ${piece}.

CORRECTION DE L'APPAREIL PHOTO
La photo a été prise avec un Google Pixel 8 Pro. Son traitement automatique (HDR+, balance des blancs réglée sur l'éclairage de la pièce) peut décaler les couleurs : dominante chaude sous lampe, dominante froide à l'ombre, saturation et contraste accentués, zones sombres éclaircies.
Corrige uniquement ces dérives liées à la lumière et à l'appareil, en te servant des zones neutres (fond, étiquettes blanches, surpiqûres blanches) pour équilibrer les blancs, afin de rendre la couleur du tissu telle qu'on la voit à la lumière du jour. En cas de doute, conserve la couleur de la photo.

Réponds uniquement avec l'image retouchée.`;
}

/** Écart de couleur entre la pièce (mesure d'origine) et la retouche : ΔE CIEDE2000 + verdict. */
export function colorVerdict(refHex, newHex) {
  if (!refHex || !newHex) return { delta: null, niveau: 'inconnu', label: 'Couleur non comparable' };
  const delta = deltaE2000(hexToLab(refHex), hexToLab(newHex));
  if (delta < 3) return { delta, niveau: 'fidele', label: 'Couleur fidèle' };
  if (delta < 6) return { delta, niveau: 'ecart', label: 'Écart de couleur visible' };
  return { delta, niveau: 'fort', label: 'Écart de couleur important' };
}

// ---------------------------------------------------------------- pièce en attente de retour de Gemini
const PENDING_KEY = 'dressing:embellir';
const PENDING_TTL = 2 * 24 * 3600 * 1000; // 48 h

export function setPendingEnhance(garmentId, style) {
  localStorage.setItem(PENDING_KEY, JSON.stringify({ id: garmentId, style, at: Date.now() }));
}
export function getPendingEnhance() {
  try {
    const p = JSON.parse(localStorage.getItem(PENDING_KEY));
    return p && Date.now() - p.at < PENDING_TTL ? p : null;
  } catch { return null; }
}
export const clearPendingEnhance = () => localStorage.removeItem(PENDING_KEY);

// ---------------------------------------------------------------- image reçue par le menu de partage
export const SHARE_CACHE = 'dressing-share';
export const SHARE_KEY = '__partage__/image'; // relatif à la racine de l'app (même clé côté service worker)
const shareUrl = () => new URL(SHARE_KEY, `${window.location.origin}${window.location.pathname}`).href;

/** Image déposée par le service worker (partage Android vers Garde-robe), ou null. */
export async function takeSharedImage() {
  if (!('caches' in window)) return null;
  const cache = await caches.open(SHARE_CACHE);
  const res = await cache.match(shareUrl());
  if (!res) return null;
  const blob = await res.blob();
  await cache.delete(shareUrl());
  return blob.size ? blob : null;
}
