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

/** Remplit une région (prédicat cellule → partie ou 0), puis ombre, lumière et contour. */
function paintRegion(map, L, test, { motif = 'Uni', shade = true } = {}) {
  const { W, H } = map;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const p = test(i, j);
    if (p) { L.part[j * W + i] = p; L.lv[j * W + i] = 2; }
  }
  const at = (i, j) => (inside(map, i, j) ? L.part[j * W + i] : 0);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i, p = L.part[k];
    if (!p) continue;
    // Contour : bord de la région ou couture entre deux parties (manche / corps)
    if (at(i - 1, j) !== p || at(i + 1, j) !== p || at(i, j - 1) !== p || at(i, j + 1) !== p) {
      const sameRegion = at(i - 1, j) && at(i + 1, j) && at(i, j - 1) && at(i, j + 1);
      L.lv[k] = sameRegion ? 1 : 0; // couture intérieure : ombre ; bord extérieur : contour
      continue;
    }
    let lv = 2;
    if (shade) {
      // Volume : lumière côté gauche, ombre côté droit et sous les emmanchures (2 cellules depuis le bord)
      if (at(i - 2, j) !== p) lv = 3;
      else if (at(i + 2, j) !== p || at(i + 3, j) !== p) lv = 1;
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
const EASE = { ajustee: 0, droite: 1, ample_oversize: 2, fuselee: 1 };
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
    case 'courtes': return y.shoulder + Math.round((y.elbow - y.shoulder) * 0.62);
    case 'trois_quarts': return y.elbow + Math.round((y.wrist - y.elbow) * 0.55);
    default: return y.wrist + (g.categorie === 'vestes' ? 1 : 0);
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
 * Haut, pull ou veste : buste + manches, encolure, ourlet, poignets, puis détails de col, de fermeture et de
 * sous-catégorie. Pour une veste ouverte (Face), le centre est dégagé et les pans s'écartent.
 */
function drawTop(map, view, g, opts) {
  const L = layer(map), y = map.y, cx = map.cx;
  // Aisance (cellules) : coupe + ajustement manuel ; une veste se porte par-dessus (+1), une doudoune est gonflée (+1)
  const ease = (EASE[g.coupe] ?? 1) + (opts.ampleur || 0) + (g.categorie === 'vestes' ? 1 : 0) + (g.sous_categorie === 'doudoune' ? 1 : 0);
  const hem = hemY(map, g, opts) + (opts.longueur || 0);
  const sEnd = sleeveEnd(map, g);
  const col = g.type_col || 'rond';
  const neckRun = map.rows[y.neck][0];
  const hw = Math.round((neckRun[1] - neckRun[0]) / 2) + 1;
  const top0 = ['montant', 'roule', 'mao'].includes(col) && view === 'face' ? y.neck + 2 : y.neckBase;
  const open = g.categorie === 'vestes' && opts.vesteOuverte && view === 'face';
  const flare = (j) => (j > y.hip ? Math.round((j - y.hip) * (g.sous_categorie === 'manteau_trench_parka' ? 0.18 : 0.08)) : 0);
  const raglan = g.manches?.emmanchure === 'raglan', drop = g.manches?.emmanchure === 'epaule_tombante';
  const sansManches = !sEnd;

  paintRegion(map, L, (i, j) => {
    if (j < top0 || j > hem) return 0;
    const dx = i - cx;
    if (j - y.neckBase < neckCut(col, dx, hw, view)) return 0;
    // Buste
    const t = map.torso(Math.min(j, y.crotch - 1));
    if (!t) return 0;
    const e = ease + flare(j) - (g.coupe === 'fuselee' ? Math.round((j - y.waist) / 10) * (j > y.waist ? 1 : 0) : 0);
    const inBody = j < y.shoulder ? map.mask[j * map.W + i] === 1 && Math.abs(dx) <= (t[1] - t[0]) / 2 + (sansManches ? 0 : 6) + e
      : i >= t[0] - e && i <= t[1] + e;
    // Haut des épaules : une cellule d'aisance au-dessus de la peau
    const onShoulder = j < y.shoulder && j >= y.neckBase - 1 && map.mask[(j + 1) * map.W + i] === 1 && Math.abs(dx) > hw && Math.abs(dx) <= (t[1] - t[0]) / 2 + 8 + e;
    if (sansManches && j < y.shoulder + 6 && Math.abs(dx) > (t[1] - t[0]) / 2 - 1) return 0; // emmanchure dégagée
    if (inBody || (!sansManches && onShoulder)) {
      // Veste ouverte : les pans s'écartent de part et d'autre de l'axe (3 cellules au col, 6 à l'ourlet)
      if (open && Math.abs(dx) <= 3 + Math.round(((j - y.neckBase) / Math.max(1, hem - y.neckBase)) * 3)) return 0;
      // Raglan : la manche remonte en diagonale jusqu'au col
      if (!sansManches && raglan && j < y.shoulder + 8 && Math.abs(dx) > hw + (j - y.neckBase) * 0.9) return 2;
      if (!sansManches && drop && j >= y.shoulder - 2 && Math.abs(dx) > (t[1] - t[0]) / 2 - 1 && j < y.shoulder + 10) return 2;
      return 1;
    }
    // Manches
    if (!sansManches && j >= y.shoulder - 2 && j <= sEnd) {
      const arms = map.arms(Math.max(j, y.shoulder));
      for (const [a, b] of arms) if (i >= a - ease && i <= b + ease) return 2;
    }
    return 0;
  }, { motif: g.motif });

  const P = L.part, W = map.W;
  const has = (i, j) => inside(map, i, j) && P[j * W + i];
  // Ourlet du bas
  const hemRow = (j0, lvA, lvB) => { for (let i = 0; i < W; i++) if (has(i, j0) && P[j0 * W + i] === 1) set(map, L, i, j0, (i % 2 ? lvA : lvB)); };
  if (g.ourlet === 'bord_cote' || g.sous_categorie === 'blouson_bomber') { hemRow(hem - 1, 1, 3); hemRow(hem - 2, 1, 3); }
  else hemRow(hem - 1, 1, 1);
  if (g.ourlet === 'fente_dos' && view === 'dos') for (let j = hem - 5; j <= hem; j++) { erase(map, L, Math.round(cx), j); set(map, L, Math.round(cx) - 1, j, 0); set(map, L, Math.round(cx) + 1, j, 0); }
  // Poignets
  if (sEnd) {
    const cuff = g.manches?.poignet;
    for (const [a, b] of map.arms(sEnd)) {
      for (let i = a - ease; i <= b + ease; i++) {
        if (cuff === 'bord_cote') { set(map, L, i, sEnd - 1, i % 2 ? 1 : 3); set(map, L, i, sEnd - 2, i % 2 ? 1 : 3); }
        else if (cuff === 'poignet_boutonne') { set(map, L, i, sEnd - 1, 3); set(map, L, i, sEnd - 2, 3); }
        else set(map, L, i, sEnd - 1, 1);
      }
      if (cuff === 'poignet_boutonne' && view === 'face') set(map, L, Math.round((a + b) / 2), sEnd - 1, 4);
    }
  }
  // Emmanchures d'un sans-manches : bord-côte
  if (sansManches) for (let j = y.neckBase; j < y.shoulder + 8; j++) for (let i = 0; i < W; i++) if (has(i, j) && (!has(i - 1, j) || !has(i + 1, j)) && j > y.neckBase + 1) set(map, L, i, j, 1);

  // ---- Col (face et dos)
  const c = Math.round(cx);
  if (view === 'dos') {
    if (['chemise_francais', 'chemise_italien', 'chemise_boutonne', 'polo', 'revers_crante', 'revers_pointe', 'chale', 'mao'].includes(col)) hline(map, L, c - hw, c + hw, y.neckBase, 3);
    if (['montant', 'roule'].includes(col)) for (let j = y.neck + 2; j < y.neckBase + 1; j++) for (let i = c - hw; i <= c + hw; i++) force(map, L, i, j, col === 'roule' && i % 2 ? 1 : 2);
    if (col === 'capuche') drawHoodBack(map, L, c, hw);
  } else {
    drawCollarFace(map, L, col, c, hw, g);
  }

  // ---- Fermeture (face) et détails de sous-catégorie
  if (view === 'face') drawClosure(map, L, g, c, hem, open, col);
  drawSubDetails(map, L, view, g, c, hem, hw, open);
  return L;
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

function drawClosure(map, L, g, c, hem, open, col) {
  const y = map.y;
  const from = ['revers_crante', 'revers_pointe', 'chale', 'v'].includes(col) ? y.neckBase + Math.round(((map.rows[y.neck][0][1] - map.rows[y.neck][0][0]) / 2 + 1) * 1.6) + 1 : y.neckBase + 1;
  if (open) { // bords des pans ouverts
    for (let j = y.neckBase; j <= hem; j++) for (let i = c - 9; i <= c + 9; i++) {
      const k = j * map.W + i;
      if (L.part[k] && (!L.part[k - 1] || !L.part[k + 1])) L.lv[k] = g.fermeture?.startsWith('zip') ? 4 : 0;
    }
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

/** Pantalon, jean, cargo, jogging, short : ceinture, jambes, braguette, poches, ourlet. */
function drawBottom(map, view, g, opts) {
  const L = layer(map), y = map.y, cx = map.cx, sc = g.sous_categorie;
  const ease = (EASE[g.coupe] ?? 1) + (opts.ampleur || 0) + (sc === 'jogging' || sc === 'cargo' ? 1 : 0);
  const top = y.waist + 3;
  let hem = sc === 'short_bermuda' ? y.knee - 3 : sc === 'jogging' ? y.ankle + 1 : y.ankle + 3;
  hem += opts.longueur || 0;
  const hipT = map.torso(y.crotch - 1);
  paintRegion(map, L, (i, j) => {
    if (j < top || j > hem) return 0;
    if (j < y.crotch) { const t = map.torso(j); return i >= t[0] - ease && i <= t[1] + ease ? 1 : 0; }
    // Jambes : les deux segments du masque, élargis ; fuselé = aisance décroissante vers la cheville
    const taper = g.coupe === 'fuselee' ? Math.round(((j - y.crotch) / (y.ankle - y.crotch)) * 2) : 0;
    const e = Math.max(0, ease - taper);
    const legs = map.legs(Math.min(j, y.ankle));
    for (const [a, b] of legs) {
      if (i >= a - e && i <= b + e) {
        // Ne pas combler l'entrejambe
        if ((a + b) / 2 < cx && i > cx - 1) return 0;
        if ((a + b) / 2 > cx && i < cx + 1) return 0;
        return (a + b) / 2 < cx ? 2 : 3;
      }
    }
    // Jambe large au-delà du mollet : prolonge la largeur de la cuisse
    if (sc !== 'jogging' && j > y.knee && i >= hipT[0] - ease && i <= hipT[1] + ease && Math.abs(i - cx) > 2) {
      const above = map.legs(y.knee);
      for (const [a, b] of above) if (i >= a - e && i <= b + e) return (a + b) / 2 < cx ? 2 : 3;
    }
    return 0;
  }, { motif: g.motif });
  const c = Math.round(cx), W = map.W;
  // Ceinture du pantalon (bande + passants)
  for (let i = 0; i < W; i++) if (L.part[(top + 1) * W + i]) set(map, L, i, top + 1, sc === 'jogging' ? (i % 2 ? 1 : 3) : 1);
  if (sc === 'jogging') { set(map, L, c - 1, top + 2, 4); set(map, L, c + 1, top + 2, 4); set(map, L, c - 1, top + 3, 4); set(map, L, c + 1, top + 4, 4); }
  if (view === 'face') {
    if (sc !== 'jogging' && sc !== 'short_bermuda' || /chino|jean/.test(low(g))) vline(map, L, c - 1, top + 2, y.crotch - 2, 1); // braguette
    if (sc === 'jean') for (const sgn of [-1, 1]) for (let k = 0; k < 4; k++) set(map, L, c + sgn * (8 + k), top + 2 + k, 1); // poches avant
  } else if (sc === 'jean' || sc === 'chino_habille' || sc === 'cargo') { // poches arrière plaquées
    for (const sgn of [-1, 1]) {
      const i0 = c + sgn * 4 + (sgn < 0 ? -6 : 0);
      for (let i = i0; i <= i0 + 6; i++) { set(map, L, i, top + 4, sc === 'jean' ? 4 : 1); set(map, L, i, top + 10, 1); }
      for (let j = top + 4; j <= top + 10; j++) { set(map, L, i0, j, 1); set(map, L, i0 + 6, j, 1); }
    }
  }
  if (sc === 'cargo') for (const [a, b] of map.legs(y.crotch + 8)) { // poches latérales des cuisses
    const outer = (a + b) / 2 < cx ? a - ease : b + ease - 4;
    for (let j = y.crotch + 6; j <= y.crotch + 14; j++) { set(map, L, outer, j, 0); set(map, L, outer + 4, j, 0); }
    for (let i = outer; i <= outer + 4; i++) { set(map, L, i, y.crotch + 6, 0); set(map, L, i, y.crotch + 14, 0); set(map, L, i, y.crotch + 8, 1); }
  }
  if (sc === 'chino_habille' && view === 'face') for (const [a, b] of map.legs(y.knee)) vline(map, L, Math.round((a + b) / 2), y.crotch + 2, hem - 2, 3); // pli marqué
  // Ourlet
  for (let i = 0; i < W; i++) {
    if (!L.part[hem * W + i]) continue;
    if (g.ourlet === 'bord_cote' || sc === 'jogging') { set(map, L, i, hem - 1, i % 2 ? 1 : 3); set(map, L, i, hem - 2, i % 2 ? 1 : 3); }
    else if (g.ourlet === 'revers') { set(map, L, i, hem - 1, 3); set(map, L, i, hem - 2, 3); set(map, L, i, hem - 3, 1); }
    else set(map, L, i, hem - 1, 1);
  }
  return L;
}

/** Chaussures : pieds recouverts de la cheville (variable) à la semelle, semelle et détails. */
function drawShoes(map, view, g) {
  const L = layer(map), y = map.y, sc = g.sous_categorie;
  const from = { baskets_montantes: y.ankle - 4, bottines: y.ankle - 6, mocassins: y.foot + 1, chaussures_ville: y.foot, sandales_espadrilles: y.foot }[sc] ?? y.foot - 1;
  const feet = (j) => map.rows[j].filter(([a, b]) => b - a < map.W / 3);
  paintRegion(map, L, (i, j) => {
    if (j < from || j > y.sole) return 0;
    if (sc === 'sandales_espadrilles' && j < y.sole - 1 && (j - from) % 4 > 1) return 0; // brides
    for (const [a, b] of feet(j)) if (i >= a - 1 && i <= b + 1 && map.mask[j * map.W + Math.min(map.W - 1, Math.max(0, i))] !== 2) return (a + b) / 2 < map.cx ? 1 : 2;
    return 0;
  }, { motif: 'Uni' });
  for (let i = 0; i < map.W; i++) {
    if (!L.part[y.sole * map.W + i]) continue;
    if (sc === 'baskets_basses' || sc === 'baskets_montantes') { set(map, L, i, y.sole - 1, 5); set(map, L, i, y.sole, 0); }
    if (sc === 'sandales_espadrilles' && /espadrille/.test(low(g))) set(map, L, i, y.sole - 1, 5);
  }
  if (view === 'face' && (sc === 'baskets_basses' || sc === 'baskets_montantes')) {
    for (const [a, b] of feet(from + 3)) { const m = Math.round((a + b) / 2); for (let j = from + 2; j < y.sole - 3; j += 2) set(map, L, m, j, 4); }
  }
  if (sc === 'mocassins' && view === 'face') for (const [a, b] of feet(y.sole - 4)) hline(map, L, a + 1, b - 1, y.sole - 4, 1);
  if (sc === 'chaussures_ville') for (const [a, b] of feet(y.sole - 2)) set(map, L, Math.round((a + b) / 2), y.sole - 2, 3);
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
    const face = buildBodyMap(m.face), dos = buildBodyMap(m.dos);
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
    for (let k = 0; k < W * H; k++) if (L.lv[k] >= 0) cells[k] = pal[L.lv[k]];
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
