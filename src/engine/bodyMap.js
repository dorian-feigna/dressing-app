// Carte du corps du mannequin de référence, mesurée sur ses pixels (aucune coordonnée codée en dur) :
//  1. Grille native : l'illustration est du pixel art agrandi d'un facteur non entier (≈ 5,87 × 5,74 px par pixel
//     natif). Période et phase sont mesurées par analyse spectrale des variations de luminance, colonne par colonne
//     puis ligne par ligne. Tous les vêtements sont dessinés dans CETTE grille : un pixel de vêtement recouvre
//     exactement un pixel du mannequin.
//  2. Masque en cellules : corps (opaque, hors ombre au sol) et ombre (gris clair désaturé sous les pieds).
//  3. Repères verticaux (cellules) : sommet du crâne, cou (ligne la plus étroite sous la tête), épaules (largeur
//     maximale du haut du corps), entrejambe (première ligne où les jambes se séparent au centre), semelles ; puis
//     repères dérivés par proportions : taille, hanches, coudes, poignets, genoux, chevilles, front, yeux.
//  4. Repères horizontaux : axe médian, buste (segment central de chaque ligne), bras (segments latéraux),
//     jambes (deux segments sous l'entrejambe).
// Les vues Face et Dos sont mesurées séparément : chaque vêtement suit exactement la silhouette de sa vue.

const lumAt = (s, x, y) => {
  const o = (y * s.width + x) * 4;
  const a = s.data[o + 3] / 255;
  // Pixel transparent = fond albâtre (luminance ≈ 249) : les bords de la silhouette comptent comme des transitions
  return (s.data[o] * 0.299 + s.data[o + 1] * 0.587 + s.data[o + 2] * 0.114) * a + 249 * (1 - a);
};

function component(g, p) {
  let re = 0, im = 0;
  const w = (2 * Math.PI) / p;
  for (let n = 0; n < g.length; n++) { re += g[n] * Math.cos(w * n); im -= g[n] * Math.sin(w * n); }
  return { mag: Math.hypot(re, im), period: p, phase: ((Math.atan2(im, re) / w) % p + p) % p };
}

/** Période et phase dominantes ; une sous-harmonique forte (p/2, p/3) est la vraie grille. */
function dominantPeriod(g, min = 4, max = 12, step = 0.005) {
  let best = component(g, min);
  for (let p = min + step; p <= max; p += step) { const c = component(g, p); if (c.mag > best.mag) best = c; }
  for (const k of [3, 2]) {
    const base = best.period / k;
    if (base < min) continue;
    let sub = component(g, base);
    for (let p = base * 0.98; p <= base * 1.02; p += step) { const c = component(g, p); if (c.mag > sub.mag) sub = c; }
    if (sub.mag >= best.mag * 0.6) return sub;
  }
  return best;
}

/** Grille native d'un sprite : px, py (pixels source par cellule) et ox, oy (bord gauche / haut d'une cellule). */
export function estimateGrid(s) {
  const gx = new Float64Array(s.width - 1), gy = new Float64Array(s.height - 1);
  for (let y = 0; y < s.height - 1; y++) {
    for (let x = 0; x < s.width - 1; x++) {
      const l = lumAt(s, x, y);
      gx[x] += Math.abs(lumAt(s, x + 1, y) - l);
      gy[y] += Math.abs(lumAt(s, x, y + 1) - l);
    }
  }
  const X = dominantPeriod(gx), Y = dominantPeriod(gy);
  // La phase repère un pic de transition (entre deux cellules) : premier bord de cellule à gauche / en haut
  const ox = ((X.phase + 0.5) % X.period) - X.period, oy = ((Y.phase + 0.5) % Y.period) - Y.period;
  return { px: X.period, py: Y.period, ox, oy };
}

/** Rectangle source (pixels entiers, bornes exclues) d'une cellule : les cellules voisines se touchent sans recouvrement. */
export function cellRect(grid, i, j) {
  const x0 = Math.round(grid.ox + i * grid.px), x1 = Math.round(grid.ox + (i + 1) * grid.px);
  const y0 = Math.round(grid.oy + j * grid.py), y1 = Math.round(grid.oy + (j + 1) * grid.py);
  return { x0, y0, x1, y1 };
}

/** Runs [x0, x1] (bornes incluses) d'une ligne de masque. */
function runsOf(row) {
  const out = [];
  let s = -1;
  for (let x = 0; x <= row.length; x++) {
    const on = x < row.length && row[x] === 1;
    if (on && s < 0) s = x;
    if (!on && s >= 0) { out.push([s, x - 1]); s = -1; }
  }
  return out;
}

/**
 * Carte du corps d'une vue.
 * @returns {{ grid, W, H, mask: Uint8Array (0 vide · 1 corps · 2 ombre), rows: [[x0,x1],…][], y: {…}, cx, torso(y), arms(y), legs(y) }}
 */
export function buildBodyMap(sprite) {
  const grid = estimateGrid(sprite);
  const W = Math.ceil((sprite.width - grid.ox) / grid.px), H = Math.ceil((sprite.height - grid.oy) / grid.py);
  const mask = new Uint8Array(W * H);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      // Échantillon au centre de la cellule
      const x = Math.min(sprite.width - 1, Math.max(0, Math.round(grid.ox + (i + 0.5) * grid.px)));
      const y = Math.min(sprite.height - 1, Math.max(0, Math.round(grid.oy + (j + 0.5) * grid.py)));
      const o = (y * sprite.width + x) * 4;
      if (sprite.data[o + 3] < 128) continue;
      const r = sprite.data[o], g = sprite.data[o + 1], b = sprite.data[o + 2];
      const chroma = Math.max(r, g, b) - Math.min(r, g, b);
      mask[j * W + i] = chroma < 14 && r > 200 ? 2 : 1; // ombre au sol : gris clair sans teinte
    }
  }
  // L'ombre n'existe que sous les pieds : un gris clair plus haut (reflet) reste du corps
  const rowsAll = [];
  for (let j = 0; j < H; j++) rowsAll.push(runsOf(Array.from({ length: W }, (_, i) => mask[j * W + i])));
  const bodyRows = rowsAll.map((r, j) => (r.length ? j : -1)).filter((j) => j >= 0);
  const top = bodyRows[0], sole = bodyRows[bodyRows.length - 1];
  for (let j = 0; j < Math.round(top + (sole - top) * 0.9); j++) for (let i = 0; i < W; i++) if (mask[j * W + i] === 2) mask[j * W + i] = 1;
  const rows = [];
  for (let j = 0; j < H; j++) rows.push(runsOf(Array.from({ length: W }, (_, i) => mask[j * W + i])));
  const width = (j) => (rows[j].length ? rows[j][rows[j].length - 1][1] - rows[j][0][0] + 1 : 0);
  const span = sole - top;

  // Cou : ligne la plus étroite entre 8 % et 20 % de la hauteur ; base du cou : première ligne nettement plus large
  let neck = top + Math.round(span * 0.08);
  for (let j = neck; j <= top + span * 0.2; j++) if (width(j) < width(neck)) neck = j;
  let neckBase = neck;
  while (neckBase < sole && width(neckBase) < width(neck) * 1.6) neckBase++;
  // Épaules : première ligne atteignant 90 % de la largeur maximale du haut du corps (bras compris)
  let maxUpper = 0;
  for (let j = neckBase; j <= neckBase + span * 0.15; j++) maxUpper = Math.max(maxUpper, width(j));
  let shoulder = neckBase;
  while (width(shoulder) < maxUpper * 0.9) shoulder++;
  const cx = (rows[neck][0][0] + rows[neck][rows[neck].length - 1][1]) / 2; // axe médian : milieu du cou

  // Buste : segment contenant l'axe ; largeur mesurée sous les aisselles (bras détachés), reportée vers le haut
  const central = (j) => rows[j].find(([a, b]) => a <= cx + 1 && b >= cx - 1) || null;
  const half = [];
  for (let j = 0; j < H; j++) {
    const c = central(j);
    half[j] = c && rows[j].length >= 3 ? Math.max(cx - c[0], c[1] - cx) : null;
  }
  const torso = (j) => {
    if (j < shoulder) { const c = central(j); return c ? [c[0], c[1]] : null; }
    let h = half[j];
    for (let d = 1; d < H && h == null; d++) h = half[j + d] ?? half[j - d] ?? null;
    return h == null ? null : [Math.round(cx - h), Math.round(cx + h)];
  };
  // Entrejambe : première ligne, sous la base du buste, où le segment central se scinde en deux jambes
  let crotch = shoulder + Math.round(span * 0.25);
  const inTorso = (j) => { const t = torso(crotch - 1) || [0, W]; return rows[j].filter(([a, b]) => b >= t[0] - 1 && a <= t[1] + 1); };
  while (crotch < sole && inTorso(crotch).length < 2) crotch++;
  const hipT = torso(crotch - 1);
  const legs = (j) => (j < crotch ? [] : rows[j].filter(([a, b]) => b >= hipT[0] - 1 && a <= hipT[1] + 1));
  const arms = (j) => {
    if (j < shoulder) return [];
    const t = torso(Math.min(j, crotch - 1));
    // Une ligne d'épaules jointe donne un seul segment : ses deux extrémités hors du buste sont les deux bras
    return rows[j].flatMap(([a, b]) => [a < t[0] ? [a, Math.min(b, t[0] - 1)] : null, b > t[1] ? [Math.max(a, t[1] + 1), b] : null])
      .filter((r) => r && r[1] >= r[0] && (j < crotch || !legs(j).some(([a, b]) => a <= r[0] && b >= r[1])));
  };
  // Mains : dernière ligne contenant un bras ; poignet : ligne la plus étroite du bas du bras
  let handEnd = shoulder;
  for (let j = shoulder; j < sole; j++) if (arms(j).length) handEnd = j;
  const armW = (j) => Math.max(0, ...arms(j).map(([a, b]) => b - a + 1));
  const A = handEnd - shoulder;
  let wrist = Math.round(shoulder + A * 0.55);
  for (let j = wrist; j <= handEnd - Math.round(A * 0.15); j++) if (armW(j) > 0 && armW(j) < armW(wrist)) wrist = j;
  // Genoux et chevilles : ligne la plus étroite d'une jambe dans chaque tronçon
  const legW = (j) => Math.min(...legs(j).map(([a, b]) => b - a + 1));
  const narrowest = (from, to) => { let best = from; for (let j = from; j <= to; j++) if (legW(j) < legW(best)) best = j; return best; };
  const L = sole - crotch;
  const knee = narrowest(crotch + Math.round(L * 0.3), crotch + Math.round(L * 0.55));
  const ankle = narrowest(crotch + Math.round(L * 0.75), crotch + Math.round(L * 0.95));
  // Dessus du pied : première ligne sous la cheville où la jambe s'élargit nettement
  let foot = ankle;
  while (foot < sole && legW(foot) <= legW(ankle) + 1) foot++;
  // Aisselle : première ligne sous les épaules où les bras se détachent du buste (3 segments)
  let armpit = shoulder + 1;
  while (armpit < crotch && rows[armpit].length < 3) armpit++;
  const y = {
    top, neck, neckBase, shoulder, armpit, crotch, sole, knee, ankle, foot, wrist, handEnd,
    forehead: top + Math.round((neck - top) * 0.32),
    eyes: top + Math.round((neck - top) * 0.6),
    chest: shoulder + Math.round((crotch - shoulder) * 0.25),
    waist: shoulder + Math.round((crotch - shoulder) * 0.62),
    hip: shoulder + Math.round((crotch - shoulder) * 0.85),
    elbow: shoulder + Math.round((wrist - shoulder) * 0.5),
  };
  return { grid, W, H, mask, rows, y, cx, torso, arms, legs };
}
