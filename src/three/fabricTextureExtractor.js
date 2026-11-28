// Extraction de la matière d'un vêtement à partir de sa photo détourée — 100 % local (canvas), sans IA.
//
// Pipeline :
//  1. Échantillonnage : une fenêtre carrée HOMOGÈNE du tissu est cherchée dans la photo de face (et de dos
//     si disponible), loin des bords (transformée de distance), hors zone du col (haut de la pièce), hors
//     axe central (fermeture éclair, patte de boutonnage) et hors ourlet. Parmi les fenêtres valides, on
//     retient celle dont l'énergie de contours est la plus faible et la plus régulière (une poche, un logo,
//     une couture ou un bouton créent des contours forts) et dont la luminosité est proche de la médiane
//     du vêtement (pas de reflet, pas d'ombre).
//  2. Couleur dominante : médiane par canal des pixels de la fenêtre (moyenne face / dos si les deux).
//  3. Texture sans couture (seamless patch, 256 px) : fenêtre agrandie, éclairage aplani (division par sa
//     luminance floutée), raccord par décalage d'une demi-tuile et fondu croisé, couleur recalée sur la
//     dominante, micro-relief du tissage ajouté.
//  4. Relief : carte de hauteur = motif procédural périodique propre à la matière (maille, côtes, toile,
//     sergé, denim, laine, cuir, ripstop, lin, satin, velours) + détail de la photo ; carte normale par Sobel
//     (lecture circulaire : la carte reste sans couture).
// Seule la tuile de tissu sert à habiller le maillage (manches, buste, cols) : jamais la photo entière.

export const PATCH = 256;

/**
 * Familles de matières : rigidité (0 souple → 1 rigide), rendu PBR (MeshPhysicalMaterial) et échelle réelle
 * d'une tuile de texture (m). La rigidité pilote le tombé et l'amplitude des plis (garmentGeometryBuilder).
 */
export const FABRICS = {
  maille: { label: 'Maille tricotée', stiffness: 0.25, roughness: 0.95, sheen: 0.55, sheenRoughness: 0.8, tileM: 0.045, normal: 0.6, pattern: 'knit' },
  cotes: { label: 'Maille côtelée', stiffness: 0.25, roughness: 0.95, sheen: 0.5, sheenRoughness: 0.8, tileM: 0.035, normal: 1, pattern: 'rib' },
  jersey: { label: 'Jersey de coton', stiffness: 0.3, roughness: 0.9, sheen: 0.35, sheenRoughness: 0.7, tileM: 0.025, normal: 0.35, pattern: 'jersey' },
  molleton: { label: 'Molleton', stiffness: 0.38, roughness: 0.95, sheen: 0.5, sheenRoughness: 0.85, tileM: 0.035, normal: 0.3, pattern: 'jersey' },
  toile: { label: 'Toile de coton', stiffness: 0.45, roughness: 0.85, sheen: 0.3, sheenRoughness: 0.6, tileM: 0.02, normal: 0.3, pattern: 'plain' },
  serge: { label: 'Sergé de coton', stiffness: 0.6, roughness: 0.82, sheen: 0.3, sheenRoughness: 0.6, tileM: 0.025, normal: 0.45, pattern: 'twill' },
  denim: { label: 'Denim', stiffness: 0.75, roughness: 0.88, sheen: 0.2, sheenRoughness: 0.75, tileM: 0.03, normal: 0.6, pattern: 'denim' },
  laine: { label: 'Drap de laine', stiffness: 0.5, roughness: 0.96, sheen: 0.75, sheenRoughness: 0.9, tileM: 0.05, normal: 0.5, pattern: 'wool' },
  cuir: { label: 'Cuir', stiffness: 0.85, roughness: 0.5, sheen: 0.08, sheenRoughness: 0.4, tileM: 0.07, normal: 0.5, pattern: 'leather', clearcoat: 0.25 },
  synthetique: { label: 'Synthétique (nylon, polyester)', stiffness: 0.55, roughness: 0.55, sheen: 0.25, sheenRoughness: 0.4, tileM: 0.04, normal: 0.2, pattern: 'ripstop' },
  lin: { label: 'Lin', stiffness: 0.4, roughness: 0.9, sheen: 0.25, sheenRoughness: 0.8, tileM: 0.03, normal: 0.45, pattern: 'slub' },
  soie: { label: 'Soie, satin', stiffness: 0.2, roughness: 0.35, sheen: 0.9, sheenRoughness: 0.3, tileM: 0.04, normal: 0.1, pattern: 'satin' },
  velours: { label: 'Velours', stiffness: 0.55, roughness: 0.95, sheen: 1, sheenRoughness: 0.45, tileM: 0.03, normal: 0.25, pattern: 'corduroy' },
};

/** Famille de matière d'une pièce (matière, sous-catégorie, nom, motif de la fiche). */
export function fabricKind(g) {
  const t = `${g?.matiere || ''} ${g?.sous_categorie || ''} ${g?.nom || ''} ${g?.motif || ''}`.toLowerCase();
  const has = (re) => re.test(t);
  if (has(/cuir|daim|suède|suede|perfecto/)) return 'cuir';
  if (has(/denim|\bjeans?\b/)) return 'denim';
  if (has(/velours|corduroy/)) return 'velours';
  if (has(/soie|satin/)) return 'soie';
  if (has(/\blin\b/)) return 'lin';
  if (has(/doudoune|nylon|polyamide|ripstop|parka|coupe-vent/) || (has(/polyester/) && !has(/coton|laine/))) return 'synthetique';
  if (has(/côtelé|cotele|côtes/) && has(/pull|maille|gilet|cardigan|débardeur/)) return 'cotes';
  if (has(/manteau|caban|blazer|tweed|flanelle|drap/) && has(/laine|cachemire|mérinos|tweed|flanelle|drap/)) return 'laine';
  if (has(/maille|pull|cardigan|gilet|tricot|torsadé|cachemire|mérinos|laine/)) return 'maille';
  if (has(/sweat|hoodie|capuche|molleton|jogging/)) return 'molleton';
  if (has(/t-shirt|tee|polo|débardeur|jersey/)) return 'jersey';
  if (has(/chino|sergé|serge|twill|gabardine|trench|blouson|surchemise|cargo|pantalon/)) return 'serge';
  if (has(/chemise|blouse|popeline|oxford/)) return 'toile';
  if (g?.categorie === 'Hauts') return 'jersey';
  return 'serge';
}

// ------------------------------------------------------------------ lecture
function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

/** Pixels de l'image réduite (plus grand côté maxSide). */
function readPixels(img, maxSide = 256) {
  const W = img.naturalWidth || img.width, H = img.naturalHeight || img.height;
  const k = Math.min(1, maxSide / Math.max(W, H));
  const w = Math.max(1, Math.round(W * k)), h = Math.max(1, Math.round(H * k));
  const c = canvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, w, h);
  return { w, h, d: ctx.getImageData(0, 0, w, h).data, scale: W / w };
}

const luma = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

/** Transformée de distance au bord du masque (chanfrein 3-4, résultat en pixels). */
export function distanceToEdge(mask, w, h) {
  const INF = 1e9;
  const D = new Float32Array(w * h);
  for (let i = 0; i < D.length; i++) D[i] = mask[i] ? INF : 0;
  const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : D[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    if (!D[i]) continue;
    D[i] = Math.min(D[i], at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4);
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x;
    if (!D[i]) continue;
    D[i] = Math.min(D[i], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x + 1, y + 1) + 4, at(x - 1, y + 1) + 4);
  }
  for (let i = 0; i < D.length; i++) D[i] /= 3;
  return D;
}

/**
 * Fenêtre de tissu homogène (coordonnées de l'image réduite) ou null.
 * Score = moyenne + 2 × écart-type du gradient (contours) + 0,5 × écart de luminosité à la médiane.
 */
export function pickFabricWindow(px) {
  const { w, h, d } = px;
  const mask = new Uint8Array(w * h);
  let x0 = w, x1 = -1, y0 = h, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 200) {
      mask[y * w + x] = 1;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1, cx = (x0 + x1) / 2;
  const dist = distanceToEdge(mask, w, h);
  // Gradient (Sobel) de la luminance
  const L = new Float32Array(w * h), G = new Float32Array(w * h);
  for (let i = 0; i < L.length; i++) L[i] = luma(d, i * 4);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = L[i - w + 1] + 2 * L[i + 1] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - 1] - L[i + w - 1];
    const gy = L[i + w - 1] + 2 * L[i + w] + L[i + w + 1] - L[i - w - 1] - 2 * L[i - w] - L[i - w + 1];
    G[i] = Math.hypot(gx, gy);
  }
  // Médiane de luminosité du corps de la pièce
  const ls = [];
  for (let i = 0; i < mask.length; i += 3) if (mask[i] && dist[i] > 3) ls.push(L[i]);
  ls.sort((a, b) => a - b);
  const medL = ls.length ? ls[ls.length >> 1] : 128;

  // Taille de fenêtre : d'après le rayon inscrit du vêtement (≈ demi-largeur du buste, manches exclues)
  let maxDist = 0;
  for (let i = 0; i < dist.length; i++) if (dist[i] > maxDist) maxDist = dist[i];
  const s = Math.max(8, Math.min(72, Math.round(maxDist * 0.55)));
  const stride = Math.max(2, Math.round(s / 4));
  const strip = bw * 0.03; // demi-largeur de la zone centrale (fermeture éclair, patte de boutonnage)
  const excluded = (x, y) => y < y0 + bh * 0.22 // col
    || y + s > y1 - bh * 0.08 // ourlet, bord-côte bas
    || Math.abs(x + s / 2 - cx) < s / 2 + strip; // la fenêtre ne touche pas l'axe central
  let best = null;
  for (let y = y0; y + s <= y1; y += stride) for (let x = x0; x + s <= x1; x += stride) {
    if (excluded(x, y)) continue;
    const c = Math.round(y + s / 2) * w + Math.round(x + s / 2);
    if (dist[c] < s * 0.6 + 2) continue; // la fenêtre entière est dans le tissu, avec une marge
    let sg = 0, sg2 = 0, sl = 0, n = 0;
    for (let yy = y; yy < y + s; yy += 2) for (let xx = x; xx < x + s; xx += 2) {
      const i = yy * w + xx;
      sg += G[i]; sg2 += G[i] * G[i]; sl += L[i]; n++;
    }
    const mg = sg / n, sdg = Math.sqrt(Math.max(0, sg2 / n - mg * mg));
    const score = mg + 2 * sdg + 0.5 * Math.abs(sl / n - medL);
    if (!best || score < best.score) best = { x, y, s, score };
  }
  if (best) return best;
  // Pièce très étroite (accessoire) : plus grand carré inscrit autour du point le plus intérieur,
  // hors axe central et hors col
  let bi = -1;
  for (let i = 0; i < dist.length; i++) {
    const x = i % w, y = Math.floor(i / w);
    if (Math.abs(x - cx) < strip * 2 || y < y0 + bh * 0.22) continue;
    if (bi < 0 || dist[i] > dist[bi]) bi = i;
  }
  if (bi < 0) return null;
  const r = Math.max(2, Math.floor(dist[bi] * 0.7));
  return { x: (bi % w) - r, y: Math.floor(bi / w) - r, s: 2 * r, score: Infinity };
}

/** Couleur médiane (par canal) d'une fenêtre. */
export function medianColor(px, win) {
  const R = [], G = [], B = [];
  for (let y = win.y; y < win.y + win.s; y++) for (let x = win.x; x < win.x + win.s; x++) {
    const i = (y * px.w + x) * 4;
    if (px.d[i + 3] < 200) continue;
    R.push(px.d[i]); G.push(px.d[i + 1]); B.push(px.d[i + 2]);
  }
  const med = (a) => { a.sort((p, q) => p - q); return a.length ? a[a.length >> 1] : 128; };
  return [med(R), med(G), med(B)];
}

// ------------------------------------------------------------------ bruit et motifs périodiques
/** Hachage entier → [0, 1). */
function hash(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 982451653) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bruit de valeur PÉRIODIQUE (période P cellules) en (u, v) ∈ [0, P). */
function vnoise(u, v, P, seed) {
  const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const g = (x, y) => hash(((x % P) + P) % P, ((y % P) + P) % P, seed);
  const a = g(x0, y0), b = g(x0 + 1, y0), c = g(x0, y0 + 1), e = g(x0 + 1, y0 + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + e) * sx * sy;
}

/** Bruit fractal périodique sur la tuile N × N (octaves de période doublée). */
function fbm(x, y, N, base, octaves, seed) {
  let s = 0, amp = 0.5, tot = 0;
  for (let o = 0; o < octaves; o++) {
    const P = base << o;
    s += amp * vnoise((x / N) * P, (y / N) * P, P, seed + o);
    tot += amp; amp *= 0.5;
  }
  return s / tot;
}

/** Distance au point le plus proche d'une grille de cellules périodique (grain du cuir). */
function worley(x, y, N, P, seed) {
  const u = (x / N) * P, v = (y / N) * P, cx = Math.floor(u), cy = Math.floor(v);
  let best = 9;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const gx = cx + i, gy = cy + j;
    const wx = ((gx % P) + P) % P, wy = ((gy % P) + P) % P;
    const dx = gx + hash(wx, wy, seed) - u, dy = gy + hash(wx, wy, seed + 7) - v;
    best = Math.min(best, Math.hypot(dx, dy));
  }
  return best;
}

const TAU = Math.PI * 2;
const fract = (v) => v - Math.floor(v);

/**
 * Carte de hauteur procédurale périodique (0–1) du tissage, N × N.
 * Les fréquences sont des entiers (nombre de fils / mailles par tuile) : la tuile se raccorde parfaitement.
 * Elles restent modérées (≥ 8 px par période) : un relief plus fin crénèle (moiré) à l'écran.
 */
export function proceduralHeight(pattern, N = PATCH) {
  const h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N;
    let val;
    switch (pattern) {
      case 'knit': { // jersey tricoté main : colonnes de mailles en V
        const cols = 10, rows = 14;
        const cu = fract(u * cols), ry = v * rows + Math.abs(cu - 0.5) * 0.9;
        val = (0.5 + 0.5 * Math.cos(TAU * ry)) * (0.55 + 0.45 * Math.sin(Math.PI * cu)) + 0.12 * fbm(x, y, N, 8, 2, 3);
        break;
      }
      case 'rib': // côtes verticales
        val = 0.5 + 0.45 * Math.cos(TAU * u * 8) + 0.05 * Math.cos(TAU * v * 20);
        break;
      case 'jersey': { // petite maille régulière, quasi lisse
        const cu = fract(u * 12);
        val = 0.5 + 0.3 * Math.cos(TAU * (v * 16 + Math.abs(cu - 0.5) * 0.8)) * Math.sin(Math.PI * cu) + 0.1 * fbm(x, y, N, 16, 2, 5);
        break;
      }
      case 'plain': // toile : fils pris / laissés en damier
        val = 0.5 + 0.25 * Math.sin(TAU * u * 16) * Math.sin(TAU * v * 16) + 0.15 * Math.sin(TAU * u * 16) ** 2 + 0.06 * fbm(x, y, N, 32, 1, 9);
        break;
      case 'twill': // sergé : côtes diagonales à 45°
        val = 0.5 + 0.38 * Math.sin(TAU * (u + v) * 10) + 0.08 * Math.sin(TAU * u * 30) + 0.06 * fbm(x, y, N, 16, 2, 11);
        break;
      case 'denim': { // sergé serré + irrégularités de fil (flammé) le long de la chaîne
        const slub = fbm(x * 0.25, y * 4, N, 4, 3, 13);
        val = 0.5 + 0.35 * Math.sin(TAU * (u * 2 + v) * 9) + 0.25 * (slub - 0.5) + 0.06 * Math.sin(TAU * v * 36);
        break;
      }
      case 'wool': // drap feutré : bruit fractal doux
        val = fbm(x, y, N, 8, 5, 17);
        break;
      case 'leather': { // grain : cellules irrégulières
        const c = worley(x, y, N, 24, 19);
        val = Math.min(1, c * 1.4) * 0.8 + 0.2 * fbm(x, y, N, 16, 3, 23);
        break;
      }
      case 'ripstop': // nylon : quadrillage renforcé fin
        val = 0.55 - 0.35 * Math.max(fract(u * 8) < 0.06 ? 1 : 0, fract(v * 8) < 0.06 ? 1 : 0) + 0.05 * fbm(x, y, N, 32, 1, 29);
        break;
      case 'slub': // lin : fils irréguliers dans les deux sens
        val = 0.5 + 0.2 * Math.sin(TAU * u * 14) * Math.sin(TAU * v * 14) + 0.3 * (fbm(x * 0.2, y * 3, N, 4, 3, 31) - 0.5) + 0.2 * (fbm(x * 3, y * 0.2, N, 4, 3, 37) - 0.5);
        break;
      case 'corduroy': // velours côtelé : cannelures arrondies
        val = Math.abs(Math.sin(Math.PI * u * 8)) ** 0.6 * 0.85 + 0.15 * fbm(x, y, N, 32, 2, 41);
        break;
      case 'satin':
      default:
        val = 0.5 + 0.08 * fbm(x, y, N, 8, 3, 43);
    }
    h[y * N + x] = Math.min(1, Math.max(0, val));
  }
  return h;
}

// ------------------------------------------------------------------ tuile sans couture
/** Flou boîte séparable CIRCULAIRE (la tuile reste raccordable). */
function blurWrap(src, N, r) {
  const tmp = new Float32Array(N * N), out = new Float32Array(N * N);
  const k = 2 * r + 1;
  for (let y = 0; y < N; y++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[y * N + ((i + N) % N)];
    for (let x = 0; x < N; x++) {
      tmp[y * N + x] = s / k;
      s += src[y * N + ((x + r + 1) % N)] - src[y * N + ((x - r + N) % N)];
    }
  }
  for (let x = 0; x < N; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[((i + N) % N) * N + x];
    for (let y = 0; y < N; y++) {
      out[y * N + x] = s / k;
      s += tmp[((y + r + 1) % N) * N + x] - tmp[((y - r + N) % N) * N + x];
    }
  }
  return out;
}

/**
 * Tuile de tissu sans couture.
 * @param img   photo détourée (pleine résolution)
 * @param win   fenêtre dans l'image réduite px (px.scale = facteur vers la pleine résolution)
 * @param color couleur dominante [r, g, b] (0–255)
 * @param height carte de hauteur procédurale (micro-relief ajouté à l'albédo)
 * @returns {{ canvas, detail: Float32Array }} detail = luminance haute fréquence de la photo (0–1)
 */
export function seamlessPatch(img, px, win, color, height, N = PATCH) {
  const c = canvas(N, N);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = `rgb(${color[0]},${color[1]},${color[2]})`;
  ctx.fillRect(0, 0, N, N);
  if (win) {
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, win.x * px.scale, win.y * px.scale, win.s * px.scale, win.s * px.scale, 0, 0, N, N);
  }
  const im = ctx.getImageData(0, 0, N, N);
  const d = im.data;
  // 1. Éclairage aplani : chaque pixel divisé par sa luminance locale floutée
  const Lm = new Float32Array(N * N);
  for (let i = 0; i < Lm.length; i++) Lm[i] = luma(d, i * 4) + 1;
  const blur = blurWrap(blurWrap(Lm, N, N >> 3), N, N >> 3);
  let mean = 0;
  for (let i = 0; i < Lm.length; i++) mean += Lm[i];
  mean /= Lm.length;
  const flat = new Float32Array(N * N * 3);
  for (let i = 0; i < Lm.length; i++) {
    const f = Math.min(1.4, Math.max(0.7, mean / blur[i]));
    flat[i * 3] = d[i * 4] * f; flat[i * 3 + 1] = d[i * 4 + 1] * f; flat[i * 3 + 2] = d[i * 4 + 2] * f;
  }
  // 2. Raccord : fondu croisé avec la tuile décalée d'une demi-période (continue aux bords)
  const out = new Float32Array(N * N * 3);
  const half = N >> 1;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const wx = 1 - Math.abs((2 * x) / (N - 1) - 1), wy = 1 - Math.abs((2 * y) / (N - 1) - 1);
    const wgt = Math.sqrt(wx * wy);
    const i = y * N + x, j = ((y + half) % N) * N + ((x + half) % N);
    for (let ch = 0; ch < 3; ch++) out[i * 3 + ch] = flat[i * 3 + ch] * wgt + flat[j * 3 + ch] * (1 - wgt);
  }
  // 3. Couleur recalée sur la dominante, micro-relief du tissage, détail photo extrait
  const avg = [0, 0, 0];
  for (let i = 0; i < N * N; i++) for (let ch = 0; ch < 3; ch++) avg[ch] += out[i * 3 + ch];
  for (let ch = 0; ch < 3; ch++) avg[ch] = avg[ch] / (N * N) || 1;
  const detail = new Float32Array(N * N);
  const outL = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) outL[i] = 0.2126 * out[i * 3] + 0.7152 * out[i * 3 + 1] + 0.0722 * out[i * 3 + 2];
  const outBlur = blurWrap(outL, N, 6);
  for (let i = 0; i < N * N; i++) {
    detail[i] = Math.min(1, Math.max(0, 0.5 + (outL[i] - outBlur[i]) / 80));
    const shade = 1 + (height[i] - 0.5) * 0.06;
    for (let ch = 0; ch < 3; ch++) d[i * 4 + ch] = Math.min(255, Math.max(0, (out[i * 3 + ch] * color[ch]) / avg[ch] * shade));
    d[i * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return { canvas: c, detail };
}

/** Carte normale (espace tangent, convention OpenGL) d'une carte de hauteur périodique. */
export function normalMapFrom(height, N = PATCH, strength = 1) {
  const c = canvas(N, N);
  const ctx = c.getContext('2d');
  const im = ctx.createImageData(N, N);
  const H = (x, y) => height[((y + N) % N) * N + ((x + N) % N)];
  const s = 2.2 * strength;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
    let nx = -dx * s, ny = dy * s, nz = 1;
    const len = Math.hypot(nx, ny, nz);
    nx /= len; ny /= len; nz /= len;
    const i = (y * N + x) * 4;
    im.data[i] = (nx * 0.5 + 0.5) * 255; im.data[i + 1] = (ny * 0.5 + 0.5) * 255; im.data[i + 2] = (nz * 0.5 + 0.5) * 255; im.data[i + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

/** Tuile unie de la couleur donnée, ombrée par un motif (bord-côtes, poignets) : sans photo. */
function shadedPatch(color, height, N = PATCH, depth = 0.22) {
  const c = canvas(N, N);
  const ctx = c.getContext('2d');
  const im = ctx.createImageData(N, N);
  for (let i = 0; i < N * N; i++) {
    const f = 1 + (height[i] - 0.5) * depth;
    for (let ch = 0; ch < 3; ch++) im.data[i * 4 + ch] = Math.min(255, color[ch] * f);
    im.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(im, 0, 0);
  return c;
}

const toHex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
const hexToRgb = (hex) => { const n = parseInt(String(hex || '#808080').slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

/**
 * Matière complète d'une pièce.
 * @param front photo détourée de face (HTMLImageElement) — obligatoire
 * @param back  photo de dos ou null
 * @param kind  famille FABRICS
 * @param fallbackHex couleur de la fiche si l'échantillonnage échoue
 * @returns {{ kind, params, color: hex, albedo: canvas, normal: canvas, ribAlbedo: canvas, ribNormal: canvas, window }}
 */
export function extractFabric(front, back, kind, fallbackHex = '#808080') {
  const params = FABRICS[kind] || FABRICS.serge;
  const fp = readPixels(front);
  const fw = pickFabricWindow(fp);
  let color = fw ? medianColor(fp, fw) : hexToRgb(fallbackHex);
  if (back) {
    const bp = readPixels(back);
    const bw = pickFabricWindow(bp);
    if (bw) { const bc = medianColor(bp, bw); color = color.map((v, i) => (v + bc[i]) / 2); }
  }
  const proc = proceduralHeight(params.pattern);
  const { canvas: albedo, detail } = seamlessPatch(front, fp, fw, color, proc);
  // Relief : motif de la matière + détail réel de la photo (40 %)
  const height = new Float32Array(proc.length);
  for (let i = 0; i < height.length; i++) height[i] = proc[i] * 0.6 + detail[i] * 0.4;
  const ribH = proceduralHeight('rib');
  return {
    kind,
    params,
    color: toHex(color),
    albedo,
    normal: normalMapFrom(height, PATCH, params.normal),
    ribAlbedo: shadedPatch(color.map((v) => v * 0.94), ribH),
    ribNormal: normalMapFrom(ribH, PATCH, 1),
    window: fw,
  };
}
