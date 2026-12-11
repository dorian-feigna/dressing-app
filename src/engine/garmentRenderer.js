// Moteur de rendu des vêtements sur le mannequin de référence (vues Face et Dos), paramétrique et modulaire.
//
// Système de coordonnées : la GRILLE NATIVE du pixel art de la référence (≈ 76 × 210 cellules par vue, mesurée par
// engine/bodyMap.js). Chaque vêtement est construit cellule par cellule à partir du masque du corps et de repères
// mesurés (cou, épaules, taille, hanches, entrejambe, genoux, chevilles, poignets) : un patron « suit » donc
// exactement la silhouette, sans coordonnée codée en dur. Les repères verticaux de la vue Face sont réutilisés pour
// la vue Dos : longueurs de manches, de buste et de jambes identiques dans les deux vues.
// Rendu final : chaque cellule colorée remplit le rectangle source de sa cellule (cellRect) → pixels du vêtement
// superposés pixel pour pixel à ceux du mannequin, sans lissage.
//
// Direction artistique : contour d'1 cellule brun-anthracite (teinte du vêtement assombrie et mêlée au brun du
// mannequin), 3 niveaux de luminance (ombre, base, lumière), motifs ordonnés (aucun aléa, aucun tramage).
//
// Calques (de bas en haut) : 1 mannequin · 2 chaussures · 3 pantalon/short · 4 haut de base (tshirts) ·
// 5 pull/sweat · 6 ceinture et cravate (sous la veste : visibles dans l'ouverture des revers ou veste ouverte) ·
// 7 veste/manteau · 8 accessoires hauts (écharpe, lunettes, couvre-chef, sac).

import { buildBodyMap, cellRect } from './bodyMap.js';
import { hslToRgb, rgbToHsl } from './mannequinLoader.js';

const OUTLINE_REF = [59, 46, 40]; // brun-anthracite des contours du mannequin

// ------------------------------------------------------------------ couleurs
const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt((hex || '#808080').slice(i, i + 2), 16) || 0);
const shift = (rgb, dl, ds = 0) => { const [h, s, l] = rgbToHsl(...rgb); return hslToRgb(h, Math.min(1, Math.max(0, s + ds)), Math.min(0.97, Math.max(0.03, l + dl))); };
const mix = (a, b, t) => a.map((v, k) => Math.round(v * (1 - t) + b[k] * t));
const pack = ([r, g, b]) => (255 << 24) | (b << 16) | (g << 8) | r; // RGBA petit-boutiste pour Uint32Array

/** Palette d'une pièce : 0 contour · 1 ombre · 2 base · 3 lumière · 4 détail (coutures, boutons) · 5 accent. */
export function paletteOf(hex) {
  const base = hexRgb(hex);
  const [, , l] = rgbToHsl(...base);
  const dark = shift(base, l > 0.5 ? -0.14 : -0.1);
  const light = shift(base, l > 0.85 ? 0.04 : 0.09);
  const outline = mix(shift(base, -Math.max(0.25, l * 0.55)), OUTLINE_REF, 0.5);
  const detail = l > 0.45 ? shift(base, -0.28) : shift(base, 0.22);
  const accent = l > 0.5 ? shift(base, -0.38, -0.1) : shift(base, 0.32, -0.1);
  return [outline, dark, base, light, detail, accent].map(pack);
}

// ------------------------------------------------------------------ calque en cellules
/** Calque : niveau de palette par cellule (-1 = vide) et identifiant de partie (pour les coutures). */
function layer(map) {
  return { lv: new Int8Array(map.W * map.H).fill(-1), part: new Uint8Array(map.W * map.H) };
}
const inside = (map, i, j) => i >= 0 && j >= 0 && i < map.W && j < map.H;

/**
 * Remplit une région (prédicat cellule → partie ou 0), puis contour, lumière et ombre.
 * Parties : 1 corps, 2 / 3 manches ou jambes gauche / droite. Deux parties ne sont séparées par un contour qu'à partir
 * de la ligne seamFrom (aisselle pour un haut, entrejambe pour un pantalon) et seulement côte à côte : au-dessus,
 * manches et épaules forment une seule surface, sans couture visible. Le contour est porté par la partie de numéro le
 * plus élevé (manche, jambe), pour un trait d'une seule cellule.
 */
function paintRegion(map, L, test, { motif = 'Uni', shade = true, seamFrom = 0 } = {}) {
  const { W, H } = map;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const p = test(i, j);
    if (p) { L.part[j * W + i] = p; L.lv[j * W + i] = 2; }
  }
  const at = (i, j) => (inside(map, i, j) ? L.part[j * W + i] : 0);
  const same = (i, j, p) => { const q = at(i, j); return q !== 0 && (q === p || j < seamFrom); }; // même surface
  const wall = (i, j, p) => { const q = at(i, j); return !q || (q < p && j >= seamFrom); }; // contour côté p
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, p = L.part[k];
    if (!p) continue;
    if (wall(i - 1, j, p) || wall(i + 1, j, p) || !at(i, j - 1) || !at(i, j + 1)) { L.lv[k] = 0; continue; }
    let lv = 2;
    if (shade) {
      // Volume : 1 cellule de lumière le long du bord gauche, 2 cellules d'ombre le long du bord droit
      if (!same(i - 2, j, p)) lv = 3;
      else if (!same(i + 2, j, p) || !same(i + 3, j, p)) lv = 1;
    }
    lv += motifTone(motif, i, j);
    L.lv[k] = Math.max(1, Math.min(5, lv === 4 ? 3 : lv));
  }
}

/** Motif ordonné : décalage de niveau (−1, 0, +1, ou +3 pour l'accent) selon la position. */
function motifTone(motif, i, j) {
  const m = (motif || '').toLowerCase();
  if (m.startsWith('ray')) return j % 3 === 0 ? -1 : 0;
  if (m.startsWith('carr')) return j % 4 === 0 || i % 4 === 0 ? -1 : 0;
  if (m.startsWith('chin')) return (i * 3 + j * 5) % 7 === 0 ? 1 : 0;
  if (m.startsWith('côt') || m.startsWith('cot')) return i % 2 === 0 ? -1 : 0;
  if (m.startsWith('tors')) return (i + (j % 4 < 2 ? 0 : 1)) % 3 === 0 ? -1 : 0;
  if (m.startsWith('pied')) return (i + j) % 3 === 0 && j % 2 === 0 ? -1 : 0;
  if (m.startsWith('impr') || m.startsWith('fleur')) return i % 5 === 2 && j % 5 === 2 ? 3 : 0;
  return 0;
}

const set = (map, L, i, j, lv) => { if (inside(map, i, j) && L.part[j * map.W + i]) L.lv[j * map.W + i] = lv; };
const force = (map, L, i, j, lv, part = 9) => { if (inside(map, i, j)) { L.lv[j * map.W + i] = lv; L.part[j * map.W + i] = part; } };
const erase = (map, L, i, j) => { if (inside(map, i, j)) { L.lv[j * map.W + i] = -1; L.part[j * map.W + i] = 0; } };
const vline = (map, L, i, j0, j1, lv) => { for (let j = j0; j <= j1; j++) set(map, L, i, j, lv); };
const hline = (map, L, i0, i1, j, lv) => { for (let i = i0; i <= i1; i++) set(map, L, i, j, lv); };

// ------------------------------------------------------------------ gabarits

const low = (g) => `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();

/** Ligne du bas du buste selon la longueur (cellules). */
function hemY(map, g, opts) {
  const y = map.y;
  if (g.categorie === 'vestes') {
    if (g.sous_categorie === 'manteau_trench_parka') return g.longueur_buste === 'mi_longue_longue' || !g.longueur_buste ? y.knee + 3 : y.crotch + Math.round((y.knee - y.crotch) * 0.55);
    if (g.longueur_buste === 'mi_longue_longue') return y.crotch + Math.round((y.knee - y.crotch) * 0.55);
    if (g.longueur_buste === 'courte' || g.sous_categorie === 'blouson_bomber') return y.hip - 2;
    return y.crotch - 1;
  }
  if (opts.hautRentre && g.categorie === 'tshirts') return y.waist + 3; // rentré dans le pantalon
  if (g.longueur_buste === 'courte') return y.waist + 4;
  if (g.longueur_buste === 'mi_longue_longue') return y.crotch + 6;
  return y.hip + 4;
}

/** Fin de manche selon la longueur. */
function sleeveEnd(map, g) {
  const y = map.y;
  if (g.sous_categorie === 'pull_sans_manches') return null;
  switch (g.manches?.longueur) {
    case 'sans_manches': return null;
    case 'courtes': // mi-biceps ; un t-shirt oversize descend un peu plus bas (55 %)
      return y.shoulder + Math.round((y.elbow - y.shoulder) * (g.categorie === 'tshirts' && g.coupe === 'ample_oversize' ? 0.55 : 0.45));
    case 'trois_quarts': return y.elbow + Math.round((y.wrist - y.elbow) * 0.5); // mi-avant-bras
    default: return y.wrist; // longues : au poignet, mains visibles
  }
}

/** Profondeur de l'encolure (cellules sous la base du cou) à l'écart dx de l'axe, face ou dos. */
function neckCut(col, dx, hw, view) {
  if (Math.abs(dx) > hw) return -99;
  const r = 1 - (dx / hw) ** 2;
  if (view === 'dos') return Math.round(1 * r);
  switch (col) {
    case 'v': case 'revers_crante': case 'revers_pointe': case 'chale': return Math.round((hw - Math.abs(dx)) * 1.6);
    case 'montant': case 'roule': case 'mao': return -1;
    case 'capuche': case 'rond': case 'polo': return Math.round(2 * r);
    case 'sans_col': return Math.round(3 * r);
    default: return Math.round(1 * r); // chemises : encolure haute, le col est dessiné par-dessus
  }
}

/**
 * Marge d'un haut (cellules de la grille native) autour des épaules, du buste et de l'extérieur des bras, selon la
 * coupe ; une grosse maille ou une doudoune est au moins ample. Dans chaque fourchette, le t-shirt prend la borne
 * basse, le pull et la veste la borne haute : la couche du dessus recouvre exactement celle du dessous.
 */
const MARGES = { ajustee: [1, 1], droite: [1, 2], fuselee: [1, 2], ample_oversize: [2, 3] };
function margeHaut(g) {
  const volumineux = g.sous_categorie === 'pull_grosse_maille' || g.sous_categorie === 'doudoune';
  const [lo, hi] = MARGES[volumineux ? 'ample_oversize' : g.coupe] || MARGES.droite;
  return g.categorie === 'tshirts' ? lo : hi;
}

/** Coupes et pièces à tombé vertical droit : tout sauf « ajustee », et toujours blousons, surchemises, doudounes, manteaux. */
const TOMBE_DROIT = ['blouson_bomber', 'surchemise', 'veste_jean_cuir', 'doudoune', 'manteau_trench_parka'];
const tombeDroit = (g) => g.coupe !== 'ajustee' || TOMBE_DROIT.includes(g.sous_categorie);

/** Demi-largeur de l'encolure (cellules) : demi-cou + 1. */
const demiCou = (map) => Math.round((map.mesures.neckRightX(map.y.neck) - map.mesures.neckLeftX(map.y.neck)) / 2) + 1;

/**
 * Veste ouverte (vue Face) : colonnes des deux bords intérieurs des pans, constantes du haut du col à l'ourlet.
 * L'ouverture transparente est ]openLeftX, openRightX[ : la largeur du cou plus une cellule de chaque côté, pour
 * laisser voir le cou et le col du vêtement porté dessous ; openLeftX et openRightX portent le contour de 1 cellule.
 */
export function ouvertureVeste(map) {
  const c = Math.round(map.cx), h = demiCou(map) + 1;
  return { openLeftX: c - h, openRightX: c + h };
}

/**
 * Tracé d'un haut sous l'aisselle, ligne par ligne, à partir des mensurations du mannequin (map.mesures) :
 *  • buste, coupe ajustée : bords du torse ligne par ligne + marge (cintrage à la taille) ;
 *  • buste, tombé droit (tombeDroit) : deux verticales bustLeftX / bustRightX, du point le plus large entre la
 *    poitrine (armpitY) et le haut des hanches (hipY), marge comprise, de l'aisselle à l'ourlet. Là où le bras pend
 *    contre le buste, le flanc s'arrête à une cellule du bras (vide conservé) ; dès que le bras s'écarte, la
 *    verticale reprend. Si une main passe plus près que la verticale, toute la verticale recule d'autant : elle
 *    reste droite, sans encoche ;
 *  • manches : bords extérieur et intérieur du bras ; extérieur + marge, jamais au-delà de l'aplomb des mains ;
 *  • vide entre bras et buste (fond transparent) : conservé sur toute sa hauteur. Si le vide mesure n cellules, la
 *    manche prend au plus 1 cellule de ce côté (si n ≥ 3) et le flanc du buste le reste moins 1 : au moins une
 *    cellule reste vide. Ce partage ne dépend que de n, donc toutes les couches s'emboîtent sans dépasser.
 *  • là où le bras touche le buste (aisselle → début du vide), la manche s'arrête au trait du bras et le buste
 *    commence juste après : couture d'une cellule, comme sur le mannequin.
 * @returns { [j]: { body: [a, b], sleeves: [[a, b] | null, [a, b] | null] } }
 */
function topRows(map, m, mBras, sEnd, last, flare, droit, hem = last) {
  const y = map.y, M = map.mesures, out = {};
  const jt = (j) => Math.min(j, y.crotch - 1);
  // Lissage du bord extérieur du bras : ligne courante et suivante (le bras s'élargit vers le bas), sans dépasser la marge
  const env = (f, j, pick) => { const v = [0, 1].map((d) => f(j + d)).filter(Number.isFinite); return v.length ? pick(...v) : undefined; };
  const handRows = [];
  for (let j = y.wrist; j <= y.handEnd; j++) handRows.push(j);
  const handL = Math.min(...handRows.map(M.leftArmOuterX).filter(Number.isFinite));
  const handR = Math.max(...handRows.map(M.rightArmOuterX).filter(Number.isFinite));
  for (let j = y.armpit; j <= last; j++) {
    const tL = M.torsoLeftX(jt(j)), tR = M.torsoRightX(jt(j));
    const row = { body: null, sleeves: [null, null] };
    // Par côté : réserve de la manche dans le vide, et limite du flanc (une cellule vide au moins)
    const flanc = [0, 1].map((s) => {
      const inner = s ? M.rightArmInnerX(j) : M.leftArmInnerX(j);
      const torse = s ? M.torsoRightX(jt(j)) : M.torsoLeftX(jt(j));
      if (!Number.isFinite(inner)) return { inner: 0, limite: null }; // plus de bras sur cette ligne
      const vide = s ? inner - torse - 1 : torse - inner - 1;
      if (vide <= 0) return { inner: 0, limite: torse }; // bras contre le buste : le buste commence après le trait du bras
      const reserve = vide >= 3 ? 1 : 0;
      return { inner: reserve, limite: s ? inner - reserve - 2 : inner + reserve + 2 };
    });
    const e = m + flare(j);
    row.flanc = flanc;
    row.body = [
      flanc[0].limite == null ? tL - e : Math.max(tL - e, flanc[0].limite),
      flanc[1].limite == null ? tR + e : Math.min(tR + e, flanc[1].limite),
    ];
    if (sEnd && j <= sEnd) {
      const oL = env(M.leftArmOuterX, j, Math.min), iL = M.leftArmInnerX(j);
      const oR = env(M.rightArmOuterX, j, Math.max), iR = M.rightArmInnerX(j);
      if (Number.isFinite(oL) && Number.isFinite(iL)) row.sleeves[0] = [Math.max(handL, oL - mBras), iL + flanc[0].inner];
      if (Number.isFinite(oR) && Number.isFinite(iR)) row.sleeves[1] = [iR - flanc[1].inner, Math.min(handR, oR + mBras)];
    }
    out[j] = row;
  }
  if (droit) {
    const bustLeftX = Math.min(M.torsoLeftX(y.armpit), M.torsoLeftX(jt(y.hip))) - m;
    const bustRightX = Math.max(M.torsoRightX(y.armpit), M.torsoRightX(jt(y.hip))) + m;
    const js = Object.keys(out).map(Number).sort((a, b) => a - b);
    // Verticale de chaque côté : à partir de la première ligne où le bras laisse la place (jA), elle recule
    // au besoin jusqu'à la limite la plus contraignante (main près de la hanche) pour rester une seule droite.
    const X = [bustLeftX, bustRightX];
    for (const s of [0, 1]) {
      const libre = (j) => { const l = out[j].flanc[s].limite; return l == null || (s ? l >= X[s] : l <= X[s]); };
      const jA = js.find(libre);
      if (jA == null) continue;
      for (const j of js) {
        const l = out[j].flanc[s].limite;
        if (j >= jA && j <= hem && l != null) X[s] = s ? Math.min(X[s], l) : Math.max(X[s], l);
      }
    }
    for (const j of js) {
      const f = out[j].flanc;
      out[j].body = [f[0].limite == null ? X[0] : Math.max(X[0], f[0].limite), f[1].limite == null ? X[1] : Math.min(X[1], f[1].limite)];
    }
  }
  return out;
}

/**
 * Haut, pull ou veste : buste + manches, encolure, ourlet, poignets, puis détails de col, de fermeture et de
 * sous-catégorie. Au-dessus de l'aisselle, épaules et manches forment une seule surface qui suit la pente naturelle
 * des épaules (ligne du corps + marge, une cellule de tissu posée sur la peau). Sous l'aisselle : topRows.
 * Veste ouverte (Face) : centre dégagé.
 */
function drawTop(map, view, g, opts) {
  const L = layer(map), y = map.y, cx = map.cx, M = map.mesures;
  const m = Math.max(0, margeHaut(g) + (opts.ampleur || 0));
  const hem = hemY(map, g, opts) + (opts.longueur || 0);
  const sEnd = sleeveEnd(map, g);
  const col = g.type_col || 'rond';
  const hw = demiCou(map);
  const top0 = ['montant', 'roule', 'mao'].includes(col) && view === 'face' ? y.neck + 2 : y.neckBase;
  const open = g.categorie === 'vestes' && opts.vesteOuverte && view === 'face';
  const { openLeftX, openRightX } = ouvertureVeste(map);
  const droit = tombeDroit(g);
  // Évasement sous les hanches : seulement pour une coupe ajustée (un tombé droit reste vertical jusqu'à l'ourlet)
  const flare = (j) => (!droit && j > y.hip ? Math.round((j - y.hip) * (g.sous_categorie === 'manteau_trench_parka' ? 0.18 : 0.08)) : 0);
  const sansManches = !sEnd;
  const courte = Boolean(sEnd) && sEnd < y.elbow;
  const mBras = courte ? 1 : m; // manche courte : ajustée autour du bras, sans évasement
  const chest = [M.torsoLeftX(y.armpit), M.torsoRightX(y.armpit)];
  const chestHalf = (chest[1] - chest[0]) / 2;
  const rowsBas = topRows(map, m, mBras, sEnd, Math.max(hem, sEnd || 0), flare, droit, hem);
  const span = (j) => { const r = map.rows[j]; return r.length ? [r[0][0], r[r.length - 1][1]] : null; };

  paintRegion(map, L, (i, j) => {
    const dx = i - cx;
    const R = rowsBas[j];
    // Manches sous l'aisselle (devant le buste)
    if (R) for (const side of [0, 1]) { const r = R.sleeves[side]; if (r && i >= r[0] && i <= r[1]) return 2 + side; }
    if (j < top0 || j > hem) return 0;
    // Veste ouverte : ouverture transparente de largeur constante, du col à l'ourlet
    if (open && i > openLeftX && i < openRightX) return 0;
    if (j - y.neckBase < neckCut(col, dx, hw, view)) return 0;
    if (j >= y.armpit) return R && i >= R.body[0] && i <= R.body[1] ? 1 : 0;
    // Épaules : ligne du corps élargie de la marge, plus une cellule de tissu au-dessus de la peau (pente naturelle)
    const r = span(j), r1 = span(j + 1);
    const e = sansManches ? m : mBras;
    let dedans = (r && i >= r[0] - e && i <= r[1] + e) || (j >= y.neckBase - 1 && r1 && Math.abs(dx) > hw && i >= r1[0] - e && i <= r1[1] + e);
    if (sansManches) { // emmanchure dégagée : l'épaule se resserre vers le cou
      const lim = chestHalf + m - Math.max(0, (y.armpit - j) * 0.45);
      dedans = dedans && Math.abs(dx) <= Math.max(hw + 3, lim);
    }
    if (!dedans) return 0;
    return i < chest[0] ? 2 : i > chest[1] ? 3 : 1;
  }, { motif: g.motif, seamFrom: y.armpit });

  const P = L.part, W = map.W;
  const has = (i, j) => inside(map, i, j) && P[j * W + i];
  // Ourlet du bas
  const hemRow = (j0, lvA, lvB) => { for (let i = 0; i < W; i++) if (has(i, j0) && P[j0 * W + i] === 1) set(map, L, i, j0, (i % 2 ? lvA : lvB)); };
  if (g.ourlet === 'bord_cote' || g.sous_categorie === 'blouson_bomber') { hemRow(hem - 1, 1, 3); hemRow(hem - 2, 1, 3); }
  else hemRow(hem - 1, 1, 1);
  if (g.ourlet === 'fente_dos' && view === 'dos') for (let j = hem - 5; j <= hem; j++) { erase(map, L, Math.round(cx), j); set(map, L, Math.round(cx) - 1, j, 0); set(map, L, Math.round(cx) + 1, j, 0); }
  // Fin de manche : bord-côte, poignet boutonné, revers propre (trois-quarts) ou ourlet simple ; pli du coude
  if (sEnd && rowsBas[sEnd]) {
    const cuff = g.manches?.longueur === 'trois_quarts' ? 'revers' : g.manches?.poignet;
    for (const r of rowsBas[sEnd].sleeves) {
      if (!r) continue;
      for (let i = r[0] + 1; i < r[1]; i++) {
        if (cuff === 'bord_cote') { set(map, L, i, sEnd - 1, i % 2 ? 1 : 3); set(map, L, i, sEnd - 2, i % 2 ? 1 : 3); }
        else if (cuff === 'poignet_boutonne' || cuff === 'revers') { set(map, L, i, sEnd - 1, 3); set(map, L, i, sEnd - 2, 3); set(map, L, i, sEnd - 3, 1); }
        else set(map, L, i, sEnd - 1, 1);
      }
      if (cuff === 'poignet_boutonne' && view === 'face') set(map, L, Math.round((r[0] + r[1]) / 2), sEnd - 2, 4);
    }
    if (sEnd > y.elbow + 4) for (const r of rowsBas[y.elbow]?.sleeves || []) { // pli du coude, côté intérieur
      if (!r) continue;
      const gauche = (r[0] + r[1]) / 2 < cx, inner = gauche ? r[1] - 2 : r[0] + 2, dir = gauche ? -1 : 1;
      set(map, L, inner, y.elbow, 1); set(map, L, inner + dir, y.elbow, 1); set(map, L, inner, y.elbow + 1, 1);
    }
  }
  // Emmanchures d'un sans-manches : bord-côte
  if (sansManches) for (let j = y.neckBase; j < y.armpit + 2; j++) for (let i = 0; i < W; i++) if (has(i, j) && (!has(i - 1, j) || !has(i + 1, j)) && j > y.neckBase + 1) set(map, L, i, j, 1);

  // ---- Col (face et dos)
  const c = Math.round(cx);
  if (view === 'dos') {
    if (['chemise_francais', 'chemise_italien', 'chemise_boutonne', 'polo', 'revers_crante', 'revers_pointe', 'chale', 'mao'].includes(col)) hline(map, L, c - hw, c + hw, y.neckBase, 3);
    if (['montant', 'roule'].includes(col)) for (let j = y.neck + 2; j < y.neckBase + 1; j++) for (let i = c - hw; i <= c + hw; i++) force(map, L, i, j, col === 'roule' && i % 2 ? 1 : 2);
    if (col === 'capuche') drawHoodBack(map, L, c, hw);
  } else if (open) {
    drawCollarOpen(map, L, col, openLeftX, openRightX);
  } else {
    drawCollarFace(map, L, col, c, hw, g);
  }

  // ---- Fermeture (face) et détails de sous-catégorie
  if (view === 'face') drawClosure(map, L, g, c, hem, open, col, openLeftX, openRightX);
  drawSubDetails(map, L, view, g, c, hem, hw, open);
  if (open) bordsOuverture(map, L, openLeftX, openRightX, hem);
  return L;
}

/**
 * Bords d'une veste ouverte : rien dans l'ouverture ]openLeftX, openRightX[ (ni col, ni fermeture, ni détail), et
 * un contour vertical continu de 1 cellule sur openLeftX et openRightX, du haut du col (première ligne de tissu sur
 * l'un des bords) jusqu'à l'ourlet, bord-côte compris.
 */
function bordsOuverture(map, L, oL, oR, hem) {
  const W = map.W;
  for (let j = 0; j <= hem; j++) for (let i = oL + 1; i < oR; i++) erase(map, L, i, j);
  let haut = hem;
  for (let j = 0; j <= hem && haut === hem; j++) if (L.part[j * W + oL] || L.part[j * W + oR]) haut = j;
  for (let j = haut; j <= hem; j++) { force(map, L, oL, j, 0, L.part[j * W + oL] || 1); force(map, L, oR, j, 0, L.part[j * W + oR] || 1); }
}

/**
 * Col d'une veste ouverte (vue Face) : deux moitiés indépendantes, posées à l'extérieur de l'ouverture, jamais
 * reliées au centre (le contour vertical des bords est tracé ensuite par bordsOuverture).
 *  • montant, roulé, mao, capuche : chaque moitié du col (3 cellules) se dresse contre le cou et s'arrête net sur
 *    le bord de l'ouverture ;
 *  • revers cranté / pointe / châle : revers clairs qui s'élargissent vers le haut (inclinés vers l'extérieur),
 *    de la poitrine jusqu'à l'épaule ; cran ou pointe au tiers supérieur ;
 *  • col de chemise ou polo : pointes du col rabattues vers l'extérieur, sur 5 lignes.
 */
function drawCollarOpen(map, L, col, oL, oR) {
  const y = map.y, nb = y.neckBase;
  const cote = (sgn, d) => (sgn < 0 ? oL - d : oR + d); // d-ième cellule à l'extérieur du bord
  if (['montant', 'roule', 'mao', 'capuche'].includes(col)) {
    const haut = col === 'mao' ? y.neck + 4 : col === 'capuche' ? y.neck + 2 : y.neck + 1;
    const larg = col === 'capuche' ? 4 : 3;
    for (const sgn of [-1, 1]) {
      for (let j = haut; j <= nb; j++) {
        // La moitié du col s'évase en descendant vers l'épaule : 1 cellule en haut, « larg » à la base
        const w = 1 + Math.round((larg - 1) * (j - haut) / Math.max(1, nb - haut));
        for (let d = 1; d <= w; d++) force(map, L, cote(sgn, d), j, j === haut ? 0 : col === 'roule' && d % 2 ? 1 : 2);
        force(map, L, cote(sgn, w + 1), j, 0);
      }
    }
    return;
  }
  const revers = ['revers_crante', 'revers_pointe', 'chale'].includes(col);
  const chemise = ['chemise_francais', 'chemise_italien', 'chemise_boutonne', 'polo'].includes(col);
  if (!revers && !chemise) return;
  const wTop = revers ? 4 : 3;
  const depth = revers ? Math.max(6, Math.round((y.chest - nb) * 0.9)) : 5;
  const kCran = Math.round(depth * 0.3);
  for (const sgn of [-1, 1]) {
    for (let d = 0; d <= wTop + 1; d++) force(map, L, cote(sgn, d), nb - 2, 0); // haut du revers / du col
    for (let k = 0; k <= depth; k++) {
      const j = nb - 1 + k;
      let w = Math.max(0, Math.round(wTop * (1 - k / depth)));
      if (col === 'revers_pointe' && (k === kCran || k === kCran - 1)) w += 1; // pointe du revers
      for (let d = 1; d <= w; d++) force(map, L, cote(sgn, d), j, 3);
      if (w > 0) force(map, L, cote(sgn, w + 1), j, 0); // bord extérieur incliné
      if (col === 'revers_crante' && k === kCran && w > 1) force(map, L, cote(sgn, w), j, 0); // cran
    }
  }
}

function drawCollarFace(map, L, col, c, hw, g) {
  const y = map.y;
  const nb = y.neckBase;
  switch (col) {
    case 'polo':
    case 'chemise_francais':
    case 'chemise_italien':
    case 'chemise_boutonne': {
      const spread = col === 'chemise_italien' ? 3 : col === 'polo' ? 2 : 1;
      // Pied de col autour du cou + deux pointes rabattues
      for (let i = c - hw; i <= c + hw; i++) force(map, L, i, nb - 1, i === c - hw || i === c + hw ? 0 : 3);
      for (let k = 0; k < 3; k++) {
        for (let d = 0; d <= spread + k; d++) { force(map, L, c - 1 - d - k, nb + k, d === spread + k ? 0 : 3); force(map, L, c + 1 + d + k, nb + k, d === spread + k ? 0 : 3); }
      }
      if (col === 'chemise_boutonne') { set(map, L, c - spread - 3, nb + 2, 4); set(map, L, c + spread + 3, nb + 2, 4); }
      if (col === 'polo' && g.fermeture !== 'demi_zip') { vline(map, L, c, nb, nb + 6, 1); set(map, L, c, nb + 2, 4); set(map, L, c, nb + 5, 4); }
      break;
    }
    case 'mao':
      for (let i = c - hw; i <= c + hw; i++) { force(map, L, i, y.neck + 4, 0); force(map, L, i, y.neck + 5, 3); }
      break;
    case 'montant':
    case 'roule':
      for (let j = y.neck + 1; j <= nb; j++) for (let i = c - hw - 1; i <= c + hw + 1; i++) force(map, L, i, j, i === c - hw - 1 || i === c + hw + 1 ? 0 : col === 'roule' && i % 2 ? 1 : 2);
      hline(map, L, c - hw - 1, c + hw + 1, y.neck + 1, 0);
      if (col === 'roule') hline(map, L, c - hw - 1, c + hw + 1, nb - 2, 1);
      break;
    case 'revers_crante':
    case 'revers_pointe':
    case 'chale': {
      // Revers : bandes claires le long de l'encolure en V, jusqu'à la poitrine
      const depth = Math.round(hw * 1.6);
      for (let k = 0; k <= depth + 2; k++) {
        const off = Math.max(0, hw - Math.round(k / 1.6));
        for (const sgn of [-1, 1]) {
          const i0 = c + sgn * (off + 1);
          force(map, L, i0, nb + k, 3); force(map, L, i0 + sgn, nb + k, 3); force(map, L, i0 + 2 * sgn, nb + k, 0);
        }
      }
      if (col !== 'chale') for (const sgn of [-1, 1]) { // cran (ou pointe) du revers
        const k = Math.round(depth * 0.35), off = hw - Math.round(k / 1.6) + 3;
        force(map, L, c + sgn * off, nb + k, 0);
        if (col === 'revers_pointe') force(map, L, c + sgn * (off + 1), nb + k - 1, 3);
      }
      break;
    }
    case 'capuche':
      // Capuche rabattue autour du cou + cordons
      for (let j = y.neck + 3; j <= nb + 1; j++) { force(map, L, c - hw - 1, j, 0); force(map, L, c - hw, j, 3); force(map, L, c + hw, j, 3); force(map, L, c + hw + 1, j, 0); }
      for (let j = nb + 1; j <= nb + 7; j++) { force(map, L, c - 2, j, 4); force(map, L, c + 2, j, 4); }
      break;
    default:
      break;
  }
}

function drawHoodBack(map, L, c, hw) {
  const y = map.y;
  const w = hw + 4;
  for (let j = y.neck + 2; j <= y.shoulder + 9; j++) {
    const r = Math.round(w * Math.sin(Math.min(1, (j - y.neck) / 6) * Math.PI / 2) - Math.max(0, j - y.shoulder - 4));
    for (let i = c - r; i <= c + r; i++) force(map, L, i, j, i === c - r || i === c + r || j === y.shoulder + 9 ? 0 : i === c ? 1 : 2);
  }
}

function drawClosure(map, L, g, c, hem, open, col, oL, oR) {
  const y = map.y;
  const from = ['revers_crante', 'revers_pointe', 'chale', 'v'].includes(col) ? y.neckBase + Math.round(((map.rows[y.neck][0][1] - map.rows[y.neck][0][0]) / 2 + 1) * 1.6) + 1 : y.neckBase + 1;
  if (open) { // pans ouverts : glissière visible le long des bords (le contour des bords est posé par bordsOuverture)
    if (g.fermeture?.startsWith('zip')) for (let j = y.neckBase + 1; j < hem - 1; j++) { set(map, L, oL - 1, j, 4); set(map, L, oR + 1, j, 4); }
    return;
  }
  switch (g.fermeture) {
    case 'zip_integral': vline(map, L, c, from, hem - 1, 4); set(map, L, c + 1, from + 1, 4); break;
    case 'demi_zip': vline(map, L, c, y.neckBase - 1, y.neckBase + 9, 4); set(map, L, c + 1, y.neckBase + 1, 4); break;
    case 'zip_sous_patte': vline(map, L, c + 1, from, hem - 1, 1); vline(map, L, c - 1, from, hem - 1, 3); break;
    case 'zip_asymetrique': for (let j = from; j < hem; j++) set(map, L, c + 4 - Math.round(((j - from) / (hem - from)) * 6), j, 4); break;
    case 'patte_boutons': vline(map, L, c - 1, y.neckBase, y.neckBase + 7, 1); for (let j = y.neckBase + 2; j <= y.neckBase + 7; j += 3) set(map, L, c, j, 4); break;
    case 'boutonnage_simple':
      vline(map, L, c - 1, from, hem - 1, 1);
      if (g.sous_categorie === 'blazer_costume') { set(map, L, c, y.waist - 3, 4); set(map, L, c, y.waist + 1, 4); } // veste de costume : deux boutons
      else for (let j = from + 1; j < hem - 1; j += 4) set(map, L, c, j, 4);
      break;
    case 'boutons_pression': vline(map, L, c - 1, from, hem - 1, 1); for (let j = from + 1; j < hem - 1; j += 3) set(map, L, c, j, 3); break;
    case 'boutonnage_croise': vline(map, L, c + 3, from, hem - 1, 0); for (let j = from + 2; j < Math.min(hem - 1, from + 14); j += 5) { set(map, L, c - 3, j, 4); set(map, L, c + 1, j, 4); } break;
    default: break;
  }
}

function drawSubDetails(map, L, view, g, c, hem, hw, open) {
  const y = map.y, sc = g.sous_categorie, W = map.W;
  const t = map.torso(y.chest);
  const half = Math.round((t[1] - t[0]) / 2);
  const rect = (i0, j0, w, h, lv = 0) => { for (let i = i0; i <= i0 + w; i++) { set(map, L, i, j0, lv); set(map, L, i, j0 + h, lv); } for (let j = j0; j <= j0 + h; j++) { set(map, L, i0, j, lv); set(map, L, i0 + w, j, lv); } };
  if (sc === 'doudoune') { // matelassage horizontal
    for (let j = y.neckBase + 4; j < hem - 1; j += 4) for (let i = 0; i < W; i++) set(map, L, i, j, 1);
  }
  if (view === 'face' && !open) {
    if (sc === 'hoodie') rect(c - Math.round(half * 0.55), y.waist - 1, Math.round(half * 1.1), Math.min(9, hem - y.waist - 2), 1); // poche kangourou
    if (sc === 'surchemise' || sc === 'veste_jean_cuir' && /jean|denim/.test(low(g))) { rect(c - half + 3, y.chest - 3, 5, 5, 1); rect(c + half - 8, y.chest - 3, 5, 5, 1); }
    if (sc === 'blazer_costume' || sc === 'manteau_trench_parka') { hline(map, L, c - half + 2, c - half + 8, y.hip - 1, 1); hline(map, L, c + half - 8, c + half - 2, y.hip - 1, 1); }
    if (sc === 'chemise' && g.categorie === 'tshirts') rect(c - half + 4, y.chest - 2, 5, 5, 1); // poche poitrine
  }
  if (sc === 'veste_jean_cuir' && /cuir|perfecto/.test(low(g))) for (let j = y.shoulder; j < hem - 2; j++) { set(map, L, c - half + 3, j, 3); set(map, L, c + half - 5, j, 3); }
  if (sc === 'veste_jean_cuir' && /jean|denim/.test(low(g))) hline(map, L, c - half, c + half, y.shoulder + 4, 1); // empiècement
  if (sc === 'pull_grosse_maille') for (let j = y.shoulder; j < hem - 2; j++) for (const dx of [-half + 5, 0, half - 5]) set(map, L, c + dx + (j % 4 < 2 ? 0 : 1), j, 1);
  if (view === 'dos' && sc === 'manteau_trench_parka' && g.ourlet !== 'fente_dos') for (let j = hem - 6; j <= hem; j++) set(map, L, c, j, 0);
}

/**
 * Demi-largeur d'une jambe de pantalon (cellules) selon la coupe, t = 0 à l'entrejambe, 1 à l'ourlet.
 * hT : cuisse (aisance comprise) · hK : genou · hA : cheville (demi-largeurs du corps).
 *  ajustee : se resserre jusqu'à la cheville · fuselee : ample en haut, très resserrée en bas ·
 *  droite : tombe droit sous le genou · ample_oversize : droite et plus large ·
 *  large : largeur de la cuisse jusqu'au sol, légèrement évasée · barrel : arrondie, la plus large au genou, resserrée à l'ourlet.
 */
function legHalf(coupe, t, hT, hK, hA) {
  const lerp = (a, b, u) => a + (b - a) * Math.min(1, Math.max(0, u));
  switch (coupe) {
    case 'ajustee': return lerp(hT, hA + 1.5, t);
    case 'fuselee': return lerp(hT + 0.5, hA + 1, Math.pow(t, 0.75));
    case 'ample_oversize': return lerp(hT + 1, hK + 4.5, t / 0.45);
    case 'large': return lerp(hT + 1, hT + 2, t);
    case 'barrel': return lerp(hT, hA + 3, t) + 4 * Math.sin(Math.PI * Math.min(1, t / 0.95));
    default: return lerp(hT, hK + 2.5, t / 0.45); // droite
  }
}

/**
 * Pantalon, jean, cargo, jogging, short : bassin, deux jambes tracées en tubes selon la coupe (axe = milieu de la
 * jambe du mannequin, lissé), ceinture, braguette, poches, plis et ourlet. Les jambes ne suivent pas le galbe du
 * mollet : elles tombent comme un tissu. L'ourlet d'un pantalon long recouvre le haut de la chaussure.
 */
function drawBottom(map, view, g, opts) {
  const L = layer(map), y = map.y, cx = map.cx, sc = g.sous_categorie, txt = low(g);
  const coupe = g.coupe || (sc === 'jogging' ? 'fuselee' : 'droite');
  const wide = ['large', 'barrel', 'ample_oversize'].includes(coupe);
  const eHip = (coupe === 'ajustee' ? 0 : 1) + (wide || sc === 'jogging' || sc === 'cargo' ? 1 : 0) + (opts.ampleur || 0);
  const top = y.waist + 3;
  const court = /7\/8|cropped|court/.test(txt);
  let hem = sc === 'short_bermuda' ? (/bermuda|baggy/.test(txt) ? y.knee + 2 : y.knee - 3)
    : sc === 'jogging' && coupe !== 'large' ? y.ankle + 3
    : court ? y.ankle - 1
    : coupe === 'ajustee' || coupe === 'barrel' ? y.foot : wide ? y.foot + 3 : y.foot + 1;
  hem += opts.longueur || 0;
  const hip = map.torso(y.crotch - 1);
  const side = (j, s) => map.legs(Math.min(j, y.ankle)).find(([a, b]) => (s ? (a + b) / 2 > cx : (a + b) / 2 < cx));
  const legs = [0, 1].map((s) => {
    const thigh = side(y.crotch, s), knee = side(y.knee, s), ankle = side(y.ankle, s);
    const hT = ((s ? hip[1] + eHip - cx : cx - (hip[0] - eHip)) - 1) / 2; // de la hanche au milieu, moins la couture
    const hK = (knee[1] - knee[0] + 1) / 2, hA = (ankle[1] - ankle[0] + 1) / 2;
    const rows = {};
    for (let j = y.crotch; j <= hem; j++) {
      const near = [];
      for (let d = -4; d <= 4; d++) { const r = side(j + d, s); if (r) near.push((r[0] + r[1]) / 2); }
      const c = j === y.crotch ? (s ? cx + 1 + hT : cx - 1 - hT) : near.reduce((u, v) => u + v, 0) / near.length;
      const t = (j - y.crotch) / Math.max(1, hem - y.crotch);
      let h = sc === 'short_bermuda' ? hT + (wide ? 1 : 0) : legHalf(coupe, t, hT, hK, hA) + (opts.ampleur || 0);
      if (sc === 'jogging' && hem - j < 3 && coupe !== 'large') h = hA + 1; // revers élastique à la cheville
      const skin = side(j, s) || ankle;
      let a = Math.min(Math.round(c - h), skin[0] - (coupe === 'ajustee' ? 0 : 1));
      let b = Math.max(Math.round(c + h), skin[1] + (coupe === 'ajustee' ? 0 : 1));
      // Les jambes ne se croisent pas : une colonne libre au milieu (le contour de chaque jambe s'y pose)
      if (s) a = Math.max(a, Math.round(cx) + 1); else b = Math.min(b, Math.round(cx) - 1);
      rows[j] = [a, b];
    }
    // La jambe se poursuit jusqu'à la hanche : départ à la largeur du bassin
    rows[y.crotch] = s ? [Math.round(cx) + 1, hip[1] + eHip] : [hip[0] - eHip, Math.round(cx) - 1];
    return { rows, thigh };
  });
  paintRegion(map, L, (i, j) => {
    if (j < top || j > hem) return 0;
    if (j < y.crotch) { const t = map.torso(j); return i >= t[0] - eHip && i <= t[1] + eHip ? 1 : 0; }
    for (const s of [0, 1]) { const r = legs[s].rows[j]; if (r && i >= r[0] && i <= r[1]) return 2 + s; }
    return 0;
  }, { motif: g.motif, seamFrom: y.crotch });
  const c = Math.round(cx), W = map.W;
  // Fourche : les deux jambes se rejoignent sur quelques cellules sous l'entrejambe
  for (let j = y.crotch; j <= y.crotch + 2; j++) force(map, L, c, j, 0, 1);
  // Ceinture du pantalon (bande + passants)
  for (let i = 0; i < W; i++) if (L.part[(top + 2) * W + i] && L.lv[(top + 2) * W + i] > 0) set(map, L, i, top + 2, sc === 'jogging' ? (i % 2 ? 1 : 3) : 1);
  if (sc !== 'jogging') for (let i = 0; i < W; i++) if (L.lv[(top + 1) * W + i] > 0) set(map, L, i, top + 1, 3);
  if (sc === 'jogging') { set(map, L, c - 1, top + 3, 4); set(map, L, c + 1, top + 3, 4); set(map, L, c - 1, top + 4, 4); set(map, L, c + 1, top + 5, 4); }
  const legRow = (s, j) => legs[s].rows[j];
  if (view === 'face') {
    if (sc !== 'jogging') { vline(map, L, c - 1, top + 3, y.crotch - 2, 1); set(map, L, c, y.crotch - 2, 1); } // braguette
    for (const sgn of [-1, 1]) { // poches avant : en J (jean), en biais (chino, cargo…)
      const t = map.torso(top + 3), edge = sgn < 0 ? t[0] - eHip + 1 : t[1] + eHip - 1;
      for (let k = 0; k < 6; k++) set(map, L, edge - sgn * (sc === 'jean' ? Math.round(6 - k * k / 6) : Math.round(k * 0.6) + 2), top + 3 + k, 1);
    }
    if (/pliss|pince/.test(txt)) for (const sgn of [-1, 1]) vline(map, L, c + sgn * 6, top + 3, top + 9, 1); // plis
  } else if (sc !== 'jogging') { // poches arrière plaquées
    for (const sgn of [-1, 1]) {
      const i0 = c + sgn * 4 + (sgn < 0 ? -7 : 0);
      for (let i = i0; i <= i0 + 7; i++) { set(map, L, i, top + 5, sc === 'jean' ? 4 : 1); set(map, L, i, top + 12, 1); }
      for (let j = top + 5; j <= top + 12; j++) { set(map, L, i0, j, 1); set(map, L, i0 + 7, j, 1); }
    }
  }
  if (sc === 'cargo') for (const s of [0, 1]) { // poches latérales des cuisses
    const r = legRow(s, y.crotch + 10);
    const i0 = s ? r[1] - 6 : r[0] + 1;
    for (let j = y.crotch + 8; j <= y.crotch + 17; j++) { set(map, L, i0, j, 0); set(map, L, i0 + 5, j, 0); }
    for (let i = i0; i <= i0 + 5; i++) { set(map, L, i, y.crotch + 8, 0); set(map, L, i, y.crotch + 17, 0); set(map, L, i, y.crotch + 10, 1); }
  }
  // Pli marqué (chino habillé, pantalon à pinces) ou délavé central (jean), au milieu de chaque jambe
  for (const s of [0, 1]) for (let j = y.crotch + 4; j < hem - 2; j++) {
    const r = legRow(s, j); if (!r) continue;
    const m = Math.round((r[0] + r[1]) / 2);
    if ((sc === 'chino_habille' || /pliss|pince/.test(txt)) && view === 'face') set(map, L, m, j, 3);
    else if (sc === 'jean' && j < y.knee + 6 && L.lv[j * W + m] === 2) set(map, L, m - 1, j, 3);
  }
  // Ourlet, avec « cassure » du tissu sur la chaussure pour un pantalon long
  for (let i = 0; i < W; i++) {
    if (!L.part[hem * W + i]) continue;
    if (g.ourlet === 'bord_cote' || (sc === 'jogging' && coupe !== 'large')) { set(map, L, i, hem - 1, i % 2 ? 1 : 3); set(map, L, i, hem - 2, i % 2 ? 1 : 3); }
    else if (g.ourlet === 'revers') { set(map, L, i, hem - 1, 3); set(map, L, i, hem - 2, 3); set(map, L, i, hem - 3, 1); }
    else set(map, L, i, hem - 1, 1);
  }
  return L;
}

const SEMELLE_CLAIRE = [238, 234, 225], SEMELLE_SOMBRE = [52, 40, 34], JUTE = [214, 190, 146];

/**
 * Chaussures : volume propre, plus large que le pied. Pour chaque pied, la tige part du coup de pied (ou de la cheville
 * pour une montante), s'élargit jusqu'à l'avant-pied, puis repose sur une semelle qui déborde d'une cellule et descend
 * sous la ligne du pied (semelle épaisse des baskets). Bout arrondi (coins de la semelle coupés). Teintes de semelle
 * propres au type : gomme claire (baskets), cuir sombre (ville, mocassins, bottines), jute (espadrilles).
 * Les niveaux 6 et 7 du calque désignent la semelle et son ombre (L.extra).
 */
function drawShoes(map, view, g) {
  const L = layer(map), y = map.y, sc = g.sous_categorie, txt = low(g), cx = map.cx;
  const basket = sc === 'baskets_basses' || sc === 'baskets_montantes';
  const espadrille = sc === 'sandales_espadrilles' && /espadrille/.test(txt);
  const sandale = sc === 'sandales_espadrilles' && !espadrille;
  const from = { baskets_montantes: y.ankle - 3, bottines: y.ankle - 6, mocassins: y.foot + 2, chaussures_ville: y.foot, sandales_espadrilles: y.foot + 2 }[sc] ?? y.foot - 1;
  const soleH = basket ? 2 : espadrille ? 2 : 1; // rangées de semelle sous la ligne du pied
  const bottom = y.sole + soleH - 1;
  const marge = basket ? 2 : 1; // débord de la tige sur le pied
  const sole = espadrille ? JUTE : basket ? SEMELLE_CLAIRE : SEMELLE_SOMBRE;
  L.extra = [pack(sole), pack(shift(sole, -0.16))];
  const seg = (j, s) => map.legs(Math.min(j, y.sole)).find(([a, b]) => (s ? (a + b) / 2 > cx : (a + b) / 2 < cx));
  const feet = [0, 1].map((s) => {
    // Silhouette de face : tige autour de la cheville, puis dôme de l'empeigne qui s'arrondit jusqu'à l'avant-pied,
    // plus large que le pied de « marge » cellules ; la peau du pied reste toujours couverte.
    const ank = seg(y.ankle, s);
    let wMax = 0, fc = 0;
    for (let j = y.foot; j <= y.sole; j++) { const r = seg(j, s); if (r && r[1] - r[0] + 1 >= wMax) { wMax = r[1] - r[0] + 1; fc = (r[0] + r[1]) / 2; } }
    const hA = (ank[1] - ank[0] + 1) / 2 + 1, cA = (ank[0] + ank[1]) / 2;
    const hF = wMax / 2 + marge;
    const rows = {};
    for (let j = from; j <= y.sole; j++) {
      const t = Math.min(1, Math.max(0, (j - y.foot + 1) / Math.max(1, y.sole - y.foot - 1)));
      const k = Math.sqrt(t); // dôme : s'élargit vite puis se stabilise
      const c = cA + (fc - cA) * k, h = hA + (hF - hA) * k;
      const r = seg(j, s) || ank;
      rows[j] = [Math.min(r[0] - 1, Math.round(c - h)), Math.max(r[1] + 1, Math.round(c + h))];
    }
    const base = rows[y.sole];
    for (let j = y.sole + 1; j <= bottom; j++) rows[j] = [base[0], base[1]];
    // La semelle déborde d'une cellule de chaque côté ; bout arrondi (coins du bas coupés)
    for (let j = y.sole - (basket ? 1 : 0); j < bottom; j++) rows[j] = [rows[j][0] - 1, rows[j][1] + 1];
    rows[bottom] = [base[0], base[1]];
    return rows;
  });
  paintRegion(map, L, (i, j) => {
    if (j < from || j > bottom) return 0;
    for (const s of [0, 1]) {
      const r = feet[s][j];
      if (!r || i < r[0] || i > r[1]) continue;
      if (sandale && j < y.sole && j > from && (j - from) % 4 > 1) return 0; // brides
      return 1 + s;
    }
    return 0;
  }, { motif: 'Uni' });
  const W = map.W;
  for (const s of [0, 1]) {
    const rows = feet[s];
    const mid = (j) => Math.round((rows[j][0] + rows[j][1]) / 2);
    // Semelle : rangées du bas en teinte de semelle, liseré d'ombre au-dessus, contour conservé
    const soleTop = y.sole - (basket ? 1 : 0);
    for (let j = soleTop; j <= bottom; j++) for (let i = rows[j][0] + 1; i < rows[j][1]; i++) if (L.lv[j * W + i] > 0) set(map, L, i, j, j === soleTop && !espadrille ? 7 : 6);
    if (espadrille) for (let j = soleTop; j <= bottom; j++) for (let i = rows[j][0] + 1; i < rows[j][1]; i++) if ((i + j) % 3 === 0) set(map, L, i, j, 7);
    if (view === 'face' && !sandale) { // reflet sur le dessus de l'empeigne
      const j = Math.min(y.sole - 2, y.foot + 4);
      if (rows[j]) { set(map, L, rows[j][0] + 2, j, 3); set(map, L, rows[j][0] + 3, j, 3); set(map, L, rows[j][0] + 2, j + 1, 3); }
    }
    if (view === 'face') {
      if (basket) { // laçage sur la languette : œillets clairs alternés
        for (let j = Math.max(from + 1, y.foot - (sc === 'baskets_montantes' ? 8 : 0)); j < y.foot + 4; j += 2) { set(map, L, mid(j) - 1, j, 3); set(map, L, mid(j) + 1, j, 3); set(map, L, mid(j), j + 1, 4); }
        hline(map, L, rows[soleTop - 3][0] + 1, rows[soleTop - 3][1] - 1, soleTop - 3, 1); // bout renforcé
      }
      if (sc === 'chaussures_ville') { for (let j = y.foot + 1; j <= y.foot + 3; j++) set(map, L, mid(j), j, 1); set(map, L, mid(y.sole - 3) - 2, y.sole - 3, 3); set(map, L, mid(y.sole - 3) - 1, y.sole - 3, 3); }
      if (sc === 'mocassins') { hline(map, L, rows[y.foot + 5][0] + 2, rows[y.foot + 5][1] - 2, y.foot + 5, 4); hline(map, L, rows[y.foot + 4][0] + 2, rows[y.foot + 4][1] - 2, y.foot + 4, 1); }
      if (sc === 'bottines') for (let j = from + 1; j < y.foot; j++) set(map, L, s ? rows[j][1] - 1 : rows[j][0] + 1, j, 1); // élastique latéral
    } else {
      // Contrefort du talon et tirette
      for (let j = y.sole - 4; j < soleTop; j++) set(map, L, mid(j), j, 1);
      if (basket) { set(map, L, mid(from + 1), from, 5); set(map, L, mid(from + 1), from + 1, 5); }
    }
    if (sc === 'baskets_montantes') hline(map, L, rows[from + 1][0] + 1, rows[from + 1][1] - 1, from + 1, 3); // col rembourré
  }
  return L;
}

/** Ceinture (sur la taille du pantalon), cravate ou nœud papillon. */
function drawBeltTie(map, view, g, kind) {
  const L = layer(map), y = map.y, c = Math.round(map.cx), W = map.W;
  if (kind === 'ceinture') {
    const j0 = y.waist + 3, t = map.torso(j0);
    for (let j = j0; j <= j0 + 1; j++) for (let i = t[0] - 2; i <= t[1] + 2; i++) force(map, L, i, j, i === t[0] - 2 || i === t[1] + 2 ? 0 : j === j0 ? 2 : 1);
    if (view === 'face') { for (let i = c - 1; i <= c + 1; i++) { force(map, L, i, j0, 5); force(map, L, i, j0 + 1, 5); } force(map, L, c, j0, 0); }
    return L;
  }
  if (view !== 'face') return L;
  const nb = y.neckBase;
  if (/noeud|nœud|papillon/.test((g.nom || '').toLowerCase())) {
    for (let i = c - 3; i <= c + 3; i++) for (let j = nb - 1; j <= nb + 1; j++) force(map, L, i, j, Math.abs(i - c) === 3 || (j !== nb && Math.abs(i - c) < 2) ? 0 : i === c ? 1 : 2);
    return L;
  }
  for (let j = nb; j <= y.waist - 2; j++) {
    const w = j <= nb + 1 ? 1 : Math.min(2, 1 + Math.floor((j - nb) / 10));
    for (let i = c - w; i <= c + w; i++) force(map, L, i, j, Math.abs(i - c) === w ? 0 : j === nb + 1 ? 1 : 2);
  }
  for (let i = c - 2; i <= c + 2; i++) force(map, L, i, y.waist - 1, 0);
  void W;
  return L;
}

/** Écharpe, lunettes, couvre-chef, sac. */
function drawUpperAccessory(map, view, g) {
  const L = layer(map), y = map.y, c = Math.round(map.cx), sc = g.sous_categorie, txt = low(g);
  const neckRun = map.rows[y.neck][0];
  const hw = Math.round((neckRun[1] - neckRun[0]) / 2) + 2;
  if (sc === 'echarpe_foulard') {
    for (let j = y.neck + 1; j <= y.neckBase + 2; j++) for (let i = c - hw - 1; i <= c + hw + 1; i++) force(map, L, i, j, Math.abs(i - c) === hw + 1 || j === y.neck + 1 ? 0 : j % 2 ? 2 : 1);
    if (view === 'face') for (let j = y.neckBase + 3; j <= y.chest + 6; j++) for (let i = c - 5; i <= c - 2; i++) force(map, L, i, j, i === c - 5 || i === c - 2 || j === y.chest + 6 ? 0 : 2);
  }
  if (sc === 'lunettes' && view === 'face') {
    const j = y.eyes;
    for (const sgn of [-1, 1]) for (let k = 1; k <= 4; k++) { force(map, L, c + sgn * k, j - 1, 0); force(map, L, c + sgn * k, j + 1, 0); force(map, L, c + sgn * k, j, k === 1 ? 0 : /soleil|solaire/.test(txt) ? 0 : 1); }
    force(map, L, c, j - 1, 0);
  }
  if (sc === 'couvre_chef') {
    const bonnet = /bonnet|beanie/.test(txt), casquette = /casquette|cap\b/.test(txt);
    for (let j = y.top - 1; j <= y.forehead + (bonnet ? 1 : 0); j++) {
      const run = map.rows[Math.max(j, y.top)].find(([a, b]) => a <= c && b >= c) || [c, c];
      for (let i = run[0] - 1; i <= run[1] + 1; i++) force(map, L, i, j, i === run[0] - 1 || i === run[1] + 1 || j === y.top - 1 ? 0 : bonnet && i % 2 ? 1 : 2);
    }
    const brimJ = y.forehead + (bonnet ? 1 : 0);
    if (bonnet) { const r = map.rows[brimJ].find(([a, b]) => a <= c && b >= c); if (r) for (let i = r[0] - 1; i <= r[1] + 1; i++) force(map, L, i, brimJ, i % 2 ? 1 : 3); }
    else if (casquette && view === 'face') { const r = map.rows[brimJ].find(([a, b]) => a <= c && b >= c); if (r) for (let i = r[0] - 1; i <= r[1] + 1; i++) { force(map, L, i, brimJ + 1, 0); force(map, L, i, brimJ, 1); } }
    else if (!casquette) { const r = map.rows[brimJ].find(([a, b]) => a <= c && b >= c); if (r) for (let i = r[0] - 4; i <= r[1] + 4; i++) { force(map, L, i, brimJ + 1, 0); force(map, L, i, brimJ, 1); } } // chapeau à bord
  }
  if (sc === 'sac') {
    const t = map.torso(y.chest), half = Math.round((t[1] - t[0]) / 2);
    if (view === 'face') for (const sgn of [-1, 1]) for (let j = y.neckBase + 1; j <= y.chest + 4; j++) { force(map, L, c + sgn * (half - 5), j, 0); force(map, L, c + sgn * (half - 4), j, 2); }
    else {
      const w = Math.round(half * 0.75);
      for (let j = y.shoulder + 1; j <= y.waist + 2; j++) for (let i = c - w; i <= c + w; i++) force(map, L, i, j, Math.abs(i - c) === w || j === y.shoulder + 1 || j === y.waist + 2 ? 0 : j === y.shoulder + 6 ? 1 : 2);
    }
  }
  return L;
}

// ------------------------------------------------------------------ assemblage
const RANG = { chaussures: 2, pantalons: 3, tshirts: 4, pulls_sweats: 5, ceinture: 6, cravate: 6, vestes: 7, accessoires: 8 };
const rangOf = (g) => (g.categorie === 'accessoires' ? (g.sous_categorie === 'ceinture' ? 6 : g.sous_categorie === 'cravate_noeud' ? 6 : 8) : RANG[g.categorie] ?? 8);

/** Calque d'une pièce dans une vue. */
function layerOf(map, view, g, opts) {
  const o = { ...opts, ...(opts.adjustments?.[g.id] ? { ampleur: Math.round((opts.adjustments[g.id].ampleur || 0) / opts.cmParCellule), longueur: Math.round((opts.adjustments[g.id].longueur || 0) / opts.cmParCellule) } : {}) };
  switch (g.categorie) {
    case 'vestes': case 'pulls_sweats': case 'tshirts': return drawTop(map, view, g, o);
    case 'pantalons': return drawBottom(map, view, g, o);
    case 'chaussures': return drawShoes(map, view, g);
    case 'accessoires':
      if (g.sous_categorie === 'ceinture') return opts.hautRentre || opts.vesteOuverte ? drawBeltTie(map, view, g, 'ceinture') : null;
      if (g.sous_categorie === 'cravate_noeud') return drawBeltTie(map, view, g, 'cravate');
      return drawUpperAccessory(map, view, g);
    default: return null;
  }
}

/** Cartes du corps des deux vues ; les repères verticaux de la Face servent aussi au Dos. */
export function bodyMaps(m) {
  if (!m.bodyMaps) {
    const face = buildBodyMap(m.face), dos = buildBodyMap(m.dos, face.y);
    dos.y = face.y;
    m.bodyMaps = { face, dos };
  }
  return m.bodyMaps;
}

/**
 * Habille une vue : renvoie un nouveau sprite (mêmes dimensions) avec les pièces superposées dans l'ordre des calques.
 * @param sprite  vue du mannequin (mannequinView)
 * @param map     carte du corps de la vue (bodyMaps(m)[view])
 * @param pieces  fiches dressing.json portées
 * @param opts    { vesteOuverte, hautRentre, adjustments: { [id]: { ampleur, longueur } } (cm) }
 */
export function dressView(sprite, map, view, pieces, opts = {}) {
  if (!pieces?.length) return sprite;
  const cmParCellule = 183 / Math.max(1, map.y.sole - map.y.top); // mannequin de référence : 183 cm
  const hasVeste = pieces.some((g) => g.categorie === 'vestes');
  const o = { ...opts, vesteOuverte: Boolean(opts.vesteOuverte && hasVeste), cmParCellule };
  const sorted = [...pieces].sort((a, b) => rangOf(a) - rangOf(b));
  const W = map.W, H = map.H;
  const cells = new Uint32Array(W * H); // 0 = transparent
  for (const g of sorted) {
    const L = layerOf(map, view, g, o);
    if (!L) continue;
    const pal = paletteOf(g.code_hex);
    for (let k = 0; k < W * H; k++) if (L.lv[k] >= 0) cells[k] = L.lv[k] >= 6 ? L.extra[L.lv[k] - 6] : pal[L.lv[k]];
  }
  const out = new Uint8ClampedArray(sprite.data);
  const px32 = new Uint32Array(out.buffer);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const col = cells[j * W + i];
    if (!col) continue;
    const r = cellRect(map.grid, i, j);
    for (let y = Math.max(0, r.y0); y < Math.min(sprite.height, r.y1); y++) for (let x = Math.max(0, r.x0); x < Math.min(sprite.width, r.x1); x++) px32[y * sprite.width + x] = col;
  }
  return { ...sprite, data: out };
}
