// « Recentrer les visuels existants » : applique trimAndCenterCutout (carré, marge 10 %, pièce centrée)
// aux découpes déjà enregistrées (face et dos), puis les renvoie au dépôt sous le même nom de fichier.
// Les fiches (dressing.json) ne changent pas. Les anciennes versions restent dans l'historique Git.
// Ne touche pas aux photos d'origine ni aux masques (originals/) : la retouche repart toujours de la source.

import { blobToCanvas, canvasToBlob, isCenteredCutout, mimeFromPath, trimAndCenterCutout } from '../lib/image.js';

/** Chemins de découpes à traiter : face + dos de chaque pièce (archivées comprises). */
export function cutoutPaths(garments) {
  return garments.flatMap((g) => [g.image_path, g.image_dos_path]).filter((p) => p && /\.(webp|png)$/i.test(p));
}

/**
 * @param garments pièces du dressing
 * @param getImageUrl(path) → URL d'objet (store)
 * @param replaceImage(path, blob) → remplace l'image (store)
 * @param size côté du carré (Réglages → Images, 800 par défaut)
 * @param quality qualité WebP
 * @param onProgress({ done, total, path })
 * @returns {{ total, recentered, skipped, failed: string[] }}
 */
export async function recenterAll({ garments, getImageUrl, replaceImage, size = 800, quality = 0.9, onProgress }) {
  const paths = cutoutPaths(garments);
  const report = { total: paths.length, recentered: 0, skipped: 0, failed: [] };
  for (let i = 0; i < paths.length; i++) {
    const path = paths[i];
    onProgress?.({ done: i, total: paths.length, path });
    try {
      const url = await getImageUrl(path);
      if (!url) throw new Error('image introuvable');
      const canvas = await blobToCanvas(await (await fetch(url)).blob());
      if (isCenteredCutout(canvas, { size })) { report.skipped++; continue; }
      const type = mimeFromPath(path);
      const blob = await canvasToBlob(trimAndCenterCutout(canvas, { size }), type, quality);
      // Navigateur sans encodeur WebP : on n'écrit pas du PNG sous une extension .webp
      if (blob.type !== type) throw new Error(`encodage ${type} indisponible dans ce navigateur`);
      await replaceImage(path, blob);
      report.recentered++;
    } catch (e) {
      report.failed.push(`${path} (${e.message})`);
    }
  }
  onProgress?.({ done: paths.length, total: paths.length, path: null });
  return report;
}
