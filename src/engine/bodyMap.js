// Carte du corps du mannequin de référence, mesurée sur ses pixels (aucune coordonnée codée en dur) :
//  1. Grille native : l'illustration est du pixel art agrandi d'un facteur non entier (≈ 5,86 × 5,73 px par pixel
//     natif). Période approchée par analyse spectrale, puis période et phase recalées au centième de pixel sur les
//     transitions nettes (estimateGrid). Tous les vêtements sont dessinés dans CETTE grille : un pixel de vêtement
//     recouvre exactement un pixel du mannequin, contours compris (même épaisseur, aucun décalage sous-pixel).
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

/**
 * Recalage fin d'un axe : période (±0,03 px autour de l'estimation spectrale) et phase (pas de 0,02 px) qui placent
 * le plus d'énergie de transition sur les bords de cellules arrondis au pixel (Math.round, comme cellRect).
 * L'estimation spectrale seule laisse une dérive de 1 à 2 px sur la largeur de l'image (la phase moyenne compense
 * l'erreur de période au centre, pas aux bords) : un vêtement serait alors décalé d'un sous-pixel sur le mannequin.
 * @returns { p, o, part } — part : fraction de l'énergie des transitions tombant sur un bord de cellule
 */
function refineAxis(G, p0) {
  let total = 0;
  for (const v of G) total += v;
  let best = { p: p0, o: 0, sc: -1 };
  for (let p = p0 - 0.03; p <= p0 + 0.03 + 1e-9; p += 0.0025) {
    for (let o = 0; o < p; o += 0.02) {
      let sc = 0;
      for (let k = 0; o + k * p < G.length; k++) { const x = Math.round(o + k * p); if (x < G.length) sc += G[x]; }
      if (sc > best.sc) best = { p, o, sc };
    }
  }
  return { p: best.p, o: best.o, part: total ? best.sc / total : 0 };
}

/**
 * Grille native d'un sprite : px, py (pixels source par cellule) et ox, oy (bord gauche / haut de la cellule 0).
 * 1. Période approchée par analyse spectrale des variations de luminance (colonnes, puis lignes).
 * 2. Recalage fin (refineAxis) sur les transitions nettes de couleur (écart RVBA > 24 : le bruit de compression de
 *    l'illustration est ignoré). G[x] = transition entre les pixels x − 1 et x, c'est-à-dire un bord de cellule en x.
 * alignX / alignY : part des transitions nettes situées exactement sur un bord de cellule (contrôle de qualité).
 */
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
  const ex = new Float64Array(s.width), ey = new Float64Array(s.height);
  const d = (o1, o2) => Math.abs(s.data[o1] - s.data[o2]) + Math.abs(s.data[o1 + 1] - s.data[o2 + 1])
    + Math.abs(s.data[o1 + 2] - s.data[o2 + 2]) + Math.abs(s.data[o1 + 3] - s.data[o2 + 3]);
  for (let y = 0; y < s.height; y++) {
    for (let x = 0; x < s.width; x++) {
      const o = (y * s.width + x) * 4;
      if (x + 1 < s.width) { const v = d(o, o + 4); if (v > 24) ex[x + 1] += v; }
      if (y + 1 < s.height) { const v = d(o, o + s.width * 4); if (v > 24) ey[y + 1] += v; }
    }
  }
  const rx = refineAxis(ex, X.period), ry = refineAxis(ey, Y.period);
  // Convention : la cellule 0 commence à gauche de (ou sur) l'origine de l'image
  return { px: rx.p, py: ry.p, ox: rx.o - rx.p, oy: ry.o - ry.p, alignX: rx.part, alignY: ry.part };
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
 * @param ref repères verticaux d'une autre vue (Face) : la vue Dos reprend sa ligne d'aisselle
 * @returns {{ grid, W, H, mask: Uint8Array (0 vide · 1 corps · 2 ombre), rows: [[x0,x1],…][], y: {…}, cx, torso(y), arms(y), legs(y),
 *   mesures: { neckLeftX(y), neckRightX(y), shoulderY, shoulderLeftX, shoulderRightX, armpitY, torsoLeftX(y), torsoRightX(y),
 *     leftArmOuterX(y), leftArmInnerX(y), rightArmInnerX(y), rightArmOuterX(y), wristY } }}
 */
export function buildBodyMap(sprite, ref = null) {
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

  // Buste : segment contenant l'axe.
  const central = (j) => rows[j].find(([a, b]) => a <= cx + 1 && b >= cx - 1) || null;
  // Repli (bras non mesurables) : demi-largeur mesurée là où les bras sont détachés, reportée vers le haut
  const half = [];
  for (let j = 0; j < H; j++) {
    const c = central(j);
    half[j] = c && rows[j].length >= 3 ? Math.max(cx - c[0], c[1] - cx) : null;
  }
  const halfTorso = (j) => {
    let h = half[j];
    for (let d = 1; d < H && h == null; d++) h = half[j + d] ?? half[j - d] ?? null;
    return h == null ? null : [Math.round(cx - h), Math.round(cx + h)];
  };
  // Aisselles. Les bras du mannequin sont plaqués contre le buste : le vide entre bras et buste n'apparaît que plus bas
  // (ligne G). Au-dessus, bras et buste sont séparés par le trait sombre dessiné du bras : on le remonte cellule par
  // cellule depuis G (bord intérieur du bras, ±1 cellule par ligne) tant qu'il reste sombre. Son point le plus haut est
  // l'aisselle ; cont[côté][j] est la colonne du trait (elle appartient au bras).
  const lumCell = (i, j) => lumAt(sprite,
    Math.min(sprite.width - 1, Math.max(0, Math.round(grid.ox + (i + 0.5) * grid.px))),
    Math.min(sprite.height - 1, Math.max(0, Math.round(grid.oy + (j + 0.5) * grid.py))));
  const SOMBRE = 150; // luminance des traits de contour (brun-anthracite et ombres foncées)
  const G = [H, H], cont = [[], []], contTop = [H, H];
  for (const side of [0, 1]) {
    let e = null;
    for (let j = shoulder + 1; j < sole && e == null; j++) {
      const c = central(j); if (!c) continue;
      const arm = side ? rows[j].find(([a]) => a > c[1]) : [...rows[j]].reverse().find(([, b]) => b < c[0]);
      if (arm) { G[side] = j; e = side ? arm[0] : arm[1]; }
    }
    if (e == null) continue;
    for (let j = G[side] - 1; j > shoulder; j--) {
      let best = null;
      for (const x of [e - 1, e, e + 1]) {
        if (mask[j * W + x] !== 1 || lumCell(x, j) >= SOMBRE) continue;
        if (best == null || lumCell(x, j) < lumCell(best, j)) best = x;
      }
      if (best == null) break;
      cont[side][j] = e = best;
      contTop[side] = j;
    }
  }
  let armpit = Math.min(...contTop);
  if (armpit >= H) { armpit = shoulder + 1; while (armpit < sole && rows[armpit].length < 3) armpit++; } // aucun trait : premier vide
  const armpitUse = ref?.armpit ?? armpit; // vue Dos : même ligne d'aisselle que la Face
  for (const side of [0, 1]) for (let j = armpitUse; j < Math.min(contTop[side], G[side]); j++) cont[side][j] = cont[side][contTop[side]];
  const torso = (j) => {
    if (j < shoulder) { const c = central(j); return c ? [c[0], c[1]] : null; }
    let jj = Math.max(j, armpitUse), c = central(jj);
    while (!c && jj > shoulder) c = central(--jj);
    const repli = halfTorso(j);
    if (!c) return repli;
    const left = jj < G[0] ? (cont[0][jj] != null ? cont[0][jj] + 1 : repli[0]) : c[0];
    const right = jj < G[1] ? (cont[1][jj] != null ? cont[1][jj] - 1 : repli[1]) : c[1];
    return [left, right];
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
  const y = {
    top, neck, neckBase, shoulder, armpit, crotch, sole, knee, ankle, foot, wrist, handEnd,
    forehead: top + Math.round((neck - top) * 0.32),
    eyes: top + Math.round((neck - top) * 0.6),
    chest: shoulder + Math.round((crotch - shoulder) * 0.25),
    waist: shoulder + Math.round((crotch - shoulder) * 0.62),
    hip: shoulder + Math.round((crotch - shoulder) * 0.85),
    elbow: shoulder + Math.round((wrist - shoulder) * 0.5),
  };
  // Mensurations nommées (cellules de la grille native ; j = ligne) : bords réels du corps, lus sur le masque
  const arm = (j, s) => { // bras d'un côté (segments du même côté fusionnés : doigts écartés)
    const r = arms(j).filter(([a, b]) => (s ? (a + b) / 2 > cx : (a + b) / 2 < cx));
    return r.length ? [Math.min(...r.map((x) => x[0])), Math.max(...r.map((x) => x[1]))] : null;
  };
  const mesures = {
    neckLeftX: (j) => central(j)?.[0], neckRightX: (j) => central(j)?.[1],
    shoulderY: shoulder, shoulderLeftX: rows[shoulder][0][0], shoulderRightX: rows[shoulder][rows[shoulder].length - 1][1],
    armpitY: armpitUse, wristY: wrist,
    torsoLeftX: (j) => torso(j)?.[0], torsoRightX: (j) => torso(j)?.[1],
    leftArmOuterX: (j) => arm(j, 0)?.[0], leftArmInnerX: (j) => arm(j, 0)?.[1],
    rightArmInnerX: (j) => arm(j, 1)?.[0], rightArmOuterX: (j) => arm(j, 1)?.[1],
  };
  return { grid, W, H, mask, rows, y, cx, torso, arms, legs, mesures };
}
