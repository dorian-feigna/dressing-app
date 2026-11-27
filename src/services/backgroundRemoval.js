// Détourage local dans le navigateur avec @imgly/background-removal (modèle ONNX exécuté en WebAssembly).
// Import dynamique : la bibliothèque (lourde) n'est chargée qu'au premier détourage.
// Les fichiers du modèle (~40 à 80 Mo selon la variante) sont téléchargés une fois depuis le CDN d'IMG.LY,
// puis servis par le cache du service worker.
// Licence de la bibliothèque : AGPL-3.0 — sans incidence pour un usage personnel.

import { blobToCanvas, canvasToBlob, dominantColor, downscaleBlob, hasTransparency, normalizeExposure, resizeCanvas, trimTransparent } from '../lib/image.js';

/**
 * Pipeline complet : détourage → rognage → exposition → redimensionnement → encodage.
 * @returns {{ blob: Blob, hex: string, width: number, height: number, ext: 'webp'|'png' }}
 */
export async function processGarmentPhoto(file, { removeBg = true, model = 'isnet_fp16', maxSize = 800, format = 'image/webp', quality = 0.9, exposure = 0.5, onProgress } = {}) {
  let source = await downscaleBlob(file, 1600);
  let canvas = await blobToCanvas(source);

  if (removeBg && !hasTransparency(canvas)) {
    onProgress?.({ step: 'detourage', ratio: 0 });
    const { removeBackground } = await import('@imgly/background-removal');
    const cutout = await removeBackground(source, {
      model,
      output: { format: 'image/png' },
      progress: (key, current, total) => onProgress?.({ step: key.startsWith('fetch') ? 'modele' : 'detourage', ratio: total ? current / total : 0 }),
    });
    canvas = await blobToCanvas(cutout);
  }

  onProgress?.({ step: 'finition', ratio: 1 });
  canvas = trimTransparent(canvas, 0.03);
  normalizeExposure(canvas, exposure);
  canvas = resizeCanvas(canvas, maxSize);
  let blob = await canvasToBlob(canvas, format, quality);
  if (format === 'image/webp' && blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/png'); // navigateur sans encodeur WebP
  return { blob, hex: dominantColor(canvas), width: canvas.width, height: canvas.height, ext: blob.type === 'image/webp' ? 'webp' : 'png' };
}
