// Détection d'une personne (mannequin) sur une photo produit, 100 % locale et sans modèle d'IA.
//
// Principe (calé sur les photos UNIQLO, novembre 2026) : sur une photo portée, le visage forme une zone couleur
// peau ÉTROITE tout en haut de l'image (≤ 12 % de la hauteur, ≈ 10 à 20 % de la largeur). Sur une photo à plat,
// la pièce commence plus bas (marge de studio ≈ 20 %) et, si elle est beige ou marron, sa « zone peau » est LARGE
// (épaules, ceinture : ≥ 25 % de la largeur).
// Mesures sur 22 photos réelles (11 portées, 11 à plat, dont beiges et marron) : 22/22 bien classées.
// Ce n'est qu'un indice : l'utilisateur choisit toujours la photo, l'indice trie et avertit.

const W = 120; // largeur d'analyse (px)

/** Couleur de peau (espace YCbCr, toutes carnations). */
export function isSkin(r, g, b) {
  const Y = 0.299 * r + 0.587 * g + 0.114 * b;
  const Cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const Cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return Y > 40 && Cr >= 137 && Cr <= 180 && Cb >= 80 && Cb <= 130 && r > g && r > b;
}

/**
 * Mesures sur un tableau RGBA w × h :
 *  top  : première ligne (ratio de la hauteur) contenant une bande de peau ≥ 3 % de la largeur ;
 *  width: largeur moyenne de la plus longue bande de peau sur les 8 % de hauteur suivants.
 */
export function skinProfile(data, w, h) {
  const runs = new Array(h);
  for (let y = 0; y < h; y++) {
    let best = 0, cur = 0;
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      if (data[k + 3] > 0 && isSkin(data[k], data[k + 1], data[k + 2])) { cur++; if (cur > best) best = cur; } else cur = 0;
    }
    runs[y] = best / w;
  }
  const y0 = runs.findIndex((r) => r > 0.03);
  if (y0 < 0) return { top: null, width: 0 };
  const win = runs.slice(y0, y0 + Math.max(1, Math.round(h * 0.08)));
  return { top: y0 / h, width: win.reduce((a, b) => a + b, 0) / win.length };
}

/** Indice « personne présente » à partir du profil. */
export const isPersonProfile = ({ top, width }) => top !== null && top <= 0.12 && width <= 0.24;

/** Analyse d'une image (HTMLImageElement, ImageBitmap ou canvas) : { person, top, width }. */
export function detectPerson(img) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const h = Math.max(1, Math.round((ih * W) / iw));
  const c = document.createElement('canvas');
  c.width = W; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, W, h);
  const p = skinProfile(ctx.getImageData(0, 0, W, h).data, W, h);
  return { ...p, person: isPersonProfile(p) };
}

/** Même analyse depuis un Blob (photo téléchargée). */
export async function detectPersonInBlob(blob) {
  const bmp = await createImageBitmap(blob);
  try { return detectPerson(bmp); } finally { bmp.close?.(); }
}
