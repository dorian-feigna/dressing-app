// Analyse de la photo détourée d'un vêtement pour savoir où « piocher » la texture :
//  • cadre utile (pixels opaques) ;
//  • zone du buste (hors manches) : sur un haut posé à plat, les manches s'écartent en diagonale ;
//    à hauteur de l'ourlet, la plage opaque qui contient le centre correspond au buste seul ;
//  • échantillon de tissu (carré pris dans le buste, hors zone centrale où se trouvent logos et boutons)
//    répété sur les manches, cols et accessoires.

const A_MIN = 40; // seuil d'opacité

function pixels(img, maxW = 240) {
  const k = Math.min(1, maxW / img.naturalWidth);
  const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return { w, h, data: ctx.getImageData(0, 0, w, h).data };
}

/** Plages opaques d'une ligne : [[x0, x1], …] */
function runs(px, y) {
  const out = [];
  let start = -1;
  for (let x = 0; x < px.w; x++) {
    const on = px.data[(y * px.w + x) * 4 + 3] > A_MIN;
    if (on && start < 0) start = x;
    if (!on && start >= 0) { out.push([start, x - 1]); start = -1; }
  }
  if (start >= 0) out.push([start, px.w - 1]);
  return out;
}

/**
 * @returns {{ box:{x0,x1,y0,y1}, torso:{x0,x1} }} en fractions de l'image (0–1, origine en haut à gauche)
 */
export function analyzeLayout(img) {
  const px = pixels(img);
  let x0 = px.w, x1 = -1, y0 = px.h, y1 = -1;
  for (let y = 0; y < px.h; y++) for (let x = 0; x < px.w; x++) {
    if (px.data[(y * px.w + x) * 4 + 3] > A_MIN) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return { box: { x0: 0, x1: 1, y0: 0, y1: 1 }, torso: { x0: 0, x1: 1 } };
  const cx = (x0 + x1) / 2;
  // Plage centrale à plusieurs hauteurs basses : on retient la plus large (évite un pli ou un trou ponctuel)
  let best = null;
  for (const f of [0.92, 0.85, 0.75]) {
    const y = Math.round(y0 + (y1 - y0) * f);
    const r = runs(px, y).sort((a, b) => Math.abs((a[0] + a[1]) / 2 - cx) - Math.abs((b[0] + b[1]) / 2 - cx))[0];
    if (r && (!best || r[1] - r[0] > best[1] - best[0])) best = r;
  }
  const torso = best && best[1] - best[0] > (x1 - x0) * 0.25 ? best : [x0, x1];
  return {
    box: { x0: x0 / px.w, x1: (x1 + 1) / px.w, y0: y0 / px.h, y1: (y1 + 1) / px.h },
    torso: { x0: torso[0] / px.w, x1: (torso[1] + 1) / px.w },
  };
}

/** Échantillon de tissu carré, prélevé dans le buste (quart gauche, aux 2/3 de la hauteur). */
export function makeSwatch(img, layout, size = 256) {
  const W = img.naturalWidth, H = img.naturalHeight;
  const tw = (layout.torso.x1 - layout.torso.x0) * W;
  const side = Math.max(16, tw * 0.22);
  const candidates = [
    [layout.torso.x0 * W + tw * 0.28, layout.box.y0 * H + (layout.box.y1 - layout.box.y0) * H * 0.62],
    [layout.torso.x0 * W + tw * 0.72, layout.box.y0 * H + (layout.box.y1 - layout.box.y0) * H * 0.62],
    [layout.torso.x0 * W + tw * 0.5, layout.box.y0 * H + (layout.box.y1 - layout.box.y0) * H * 0.5],
  ];
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  for (const [cx, cy] of candidates) {
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, cx - side / 2, cy - side / 2, side, side, 0, 0, size, size);
    const d = ctx.getImageData(0, 0, size, size).data;
    let opaque = 0;
    for (let i = 3; i < d.length; i += 16) if (d[i] > 200) opaque++;
    if (opaque / (d.length / 16) > 0.97) break; // échantillon entièrement dans le tissu
  }
  // Fond opaque de la couleur moyenne : aucun trou transparent ne peut apparaître en répétition
  const d = ctx.getImageData(0, 0, size, size).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; g += d[i + 1]; b += d[i + 2]; n++; }
  const out = document.createElement('canvas');
  out.width = size; out.height = size;
  const o = out.getContext('2d');
  o.fillStyle = n ? `rgb(${r / n | 0},${g / n | 0},${b / n | 0})` : '#888';
  o.fillRect(0, 0, size, size);
  o.drawImage(c, 0, 0);
  return out;
}
