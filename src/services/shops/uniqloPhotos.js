// Photos candidates d'un article UNIQLO pour un coloris donné, de la plus probable « à plat » à la moins probable.
//
// Constat (uniqlo.com/fr, novembre 2026) : pour chaque coloris il existe deux photos « item » :
//   …/WesternCommon/imagesgoods/{code}/item/goods_{coloris}_{code}_3x4.jpg  → souvent à plat (fond uni)…
//   …/eu/imagesgoods/{code}/item/eugoods_{coloris}_{code}_3x4.jpg           → souvent portée (mannequin)
// …mais pas toujours : pour certains articles (Pantalon Relax, Bermuda Baggy, Chemise lin, Pull polo, Pull Soufflé),
// les DEUX sont portées. La photo à plat existe alors parmi les photos « sub », parfois dans un autre coloris :
// elle est recolorisée à la couleur de la pastille du coloris acheté (cutoutRecolor).
// La détection de personne (personDetect) trie les candidates ; l'utilisateur choisit.

import { relayFetch } from '../productImport.js';
import { detectPersonInBlob } from '../../lib/personDetect.js';
import { blobToCanvas, dominantColor } from '../../lib/image.js';

const IMG = 'https://image.uniqlo.com/UQ/ST3';
export const flatItemImage = (code, cc) => `${IMG}/WesternCommon/imagesgoods/${code}/item/goods_${cc}_${code}_3x4.jpg`;
export const euItemImage = (code, cc) => `${IMG}/eu/imagesgoods/${code}/item/eugoods_${cc}_${code}_3x4.jpg`;
export const chipUrl = (code, cc) => `${IMG}/WesternCommon/imagesgoods/${code}/chip/goods_${cc}_${code}_chip.jpg`;

/** Photos « sub » et coloris trouvés dans le HTML d'une fiche (une photo par nom de fichier). */
export function parseCandidates(html, code) {
  const subs = [...html.matchAll(new RegExp(`https://image\\.uniqlo\\.com/[^"'\\s?\\\\]*imagesgoods/${code}/sub/[^"'\\s?\\\\]+\\.jpg`, 'g'))].map((m) => m[0]);
  const seen = new Set();
  const sub = subs.filter((u) => { const f = u.split('/').pop().replace(/^(eu)?goods_/, ''); if (seen.has(f)) return false; seen.add(f); return true; });
  const colors = [...new Set([...html.matchAll(new RegExp(`goods_(\\d{2})_${code}`, 'g'))].map((m) => m[1]))];
  return { sub, colors };
}

/**
 * Liste ordonnée des candidates : { url, kind: 'item-plat'|'sub'|'item-porte'|'autre-coloris', color, needsRecolor }.
 * Coloris acheté d'abord (photo à plat présumée, puis « sub », puis photo portée), puis les photos à plat des
 * autres coloris (à recoloriser).
 */
export function orderCandidates(code, cc, { sub, colors }) {
  // Coloris inconnu (lien sans colorDisplayCode) : photos produit puis photos à plat de chaque coloris, sans recolorisation
  if (!cc) {
    return [
      ...sub.map((url) => ({ url, kind: 'sub', color: null, needsRecolor: false })),
      ...colors.map((c) => ({ url: flatItemImage(code, c), kind: 'coloris', color: c, needsRecolor: false })),
    ];
  }
  return [
    { url: flatItemImage(code, cc), kind: 'item-plat', color: cc, needsRecolor: false },
    ...sub.map((url) => ({ url, kind: 'sub', color: null, needsRecolor: true })),
    { url: euItemImage(code, cc), kind: 'item-porte', color: cc, needsRecolor: false },
    ...colors.filter((c) => c !== cc).map((c) => ({ url: flatItemImage(code, c), kind: 'autre-coloris', color: c, needsRecolor: true })),
  ];
}

/** Couleur de la pastille du coloris (centre de l'image, hors bord). */
async function chipHex(relay, code, cc) {
  try {
    const c = await blobToCanvas(await (await relayFetch(relay, chipUrl(code, cc))).blob());
    const k = Math.floor(Math.min(c.width, c.height) * 0.3);
    const crop = document.createElement('canvas');
    crop.width = c.width - 2 * k; crop.height = c.height - 2 * k;
    crop.getContext('2d').drawImage(c, k, k, crop.width, crop.height, 0, 0, crop.width, crop.height);
    return dominantColor(crop);
  } catch {
    return null;
  }
}

/**
 * Charge les candidates : lecture de la fiche via le relais, téléchargement et analyse (personne ?) des photos du
 * coloris acheté et des « sub » ; les autres coloris restent en vignettes (téléchargés seulement s'ils sont choisis).
 * @returns { candidates: [{ url, kind, color, needsRecolor, blob?, person? }], targetHex }
 */
export async function loadUniqloCandidates(relay, code, cc, { onStatus } = {}) {
  onStatus?.('Lecture de la fiche produit…');
  const html = await (await relayFetch(relay, `https://www.uniqlo.com/fr/fr/products/E${code}-000/00`)).text();
  const list = orderCandidates(code, cc, parseCandidates(html, code));
  onStatus?.('Analyse des photos…');
  const [targetHex] = await Promise.all([
    cc ? chipHex(relay, code, cc) : null,
    ...list.filter((c) => c.kind !== 'autre-coloris' && c.kind !== 'coloris').map(async (c) => {
      try {
        c.blob = await (await relayFetch(relay, c.url)).blob();
        c.person = (await detectPersonInBlob(c.blob)).person;
      } catch {
        c.missing = true; // photo inexistante pour ce coloris
      }
    }),
  ]);
  const candidates = list.filter((c) => !c.missing);
  return { candidates, targetHex };
}

/**
 * Index de la candidate proposée par défaut : la première photo analysée sans personne ; à défaut, la première
 * photo à plat d'un autre coloris (recolorisée) ; à défaut, la première.
 */
export function defaultCandidate(candidates) {
  const i = candidates.findIndex((c) => c.person === false);
  if (i >= 0) return i;
  const j = candidates.findIndex((c) => c.kind === 'autre-coloris');
  return j >= 0 ? j : 0;
}
