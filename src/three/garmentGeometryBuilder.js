// Générateur de géométrie paramétrique des pièces du haut du corps (hauts, vestes & manteaux).
//
// La pièce est SCULPTÉE sur les sections polaires réelles du mannequin déformé (three/polar.js : contour
// exact du corps tranche par tranche), puis modifiée par des règles de patronage :
//  • aisance radiale selon la coupe : Ajustée 8 mm · Droite 18 mm · Ample 32 mm · Oversize 48 mm,
//    + 4 mm par couche (layerIndex) : t-shirt (1) < maille (2) < veste (3) < manteau (4) — sans collision ;
//  • épaules tombantes : au-dessus de l'emmanchure, la demi-largeur du buste est limitée par une droite
//    à 20° partant de la base du cou (transition lissée sur 2 % de hauteur), jamais sous le corps ;
//  • tombé vertical : sous la poitrine, le tissu reste « suspendu » à la poitrine d'autant plus que la
//    matière est rigide (coupe droite) ; une matière souple suit davantage la taille ;
//  • plis gravitationnels : ondulation radiale verticale qui croît vers l'ourlet, amplitude ∝ (1 − rigidité) ;
//  • manches fuselées : aisance interpolée de la tête de manche au poignet, rayon jamais croissant vers le
//    poignet (aucun évasement), poignet côtelé / boutonné / droit ;
//  • sous-maillages distincts (double face) : col (rond, V, chemise rabattu, polo, montant, roulé, capuche,
//    revers), fermeture éclair ou patte de boutonnage, ourlet, poignets, poche.
//
// Unités : fractions de la hauteur du corps (1 = 1,78 m à l'échelle 1). MM = 1 mm.
// Repère : θ = atan2(z − cz, x − cx) ; devant = +π/2, dos = −π/2.

import * as THREE from 'three';
import { BINS, convexify, meanRadius, radiusAt, sectionAt } from './polar.js';
import { BASE_H } from './geometry.js';
import { addEase, angDiff, clampTop, cutAbove, neckDip, polarLoft, rowsOf, shiftDown, smooth } from './molded.js';
import { FABRICS, fabricKind } from './fabricTextureExtractor.js';
import { FORMES_PAR_ID, formeDe, LONGUEURS } from '../data/formes.js';
import { detailsDe } from '../data/details3d.js';

export const MM = 1 / (BASE_H * 1000);
export const EASE_MM = { 'Ajustée': 8, 'Droite': 18, 'Ample': 32, 'Oversize': 48 };
export const LAYER_MM = 4;
export const SHOULDER_SLOPE = (20 * Math.PI) / 180;

const TAU = Math.PI * 2;
const FRONT = Math.PI / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));

// ------------------------------------------------------------------ spécification
/**
 * Couche d'habillage : 0 bas · 1 haut léger · 2 maille · 3 veste · 4 manteau.
 * Sert à l'aisance (+ LAYER_MM par couche) et au décalage de profondeur (polygonOffset).
 */
export function layerOf(g) {
  const sc = `${g?.sous_categorie || ''} ${g?.nom || ''}`.toLowerCase();
  if (g?.categorie === 'Bas') return 0;
  if (g?.categorie === 'Hauts') return /pull|sweat|hoodie|capuche|cardigan|gilet|maille/.test(sc) || /^(pull|sweat|hoodie|cardigan)/.test(formeDe(g) || '') ? 2 : 1;
  if (g?.categorie === 'Vestes & Manteaux') return /manteau|parka|trench|doudoune|caban/.test(sc) ? 4 : 3;
  return 1;
}

/**
 * Paramètres de construction d'une pièce du haut du corps.
 * @returns { type, forme, coupe, fabric, stiffness, layer, easeU, sleeveEaseU, hemY(L), manches, col, fermeture, poignets, ourlet, bretelles, poche }
 */
export function garmentSpec(g) {
  const det = detailsDe(g);
  const kind = fabricKind(g);
  const fab = FABRICS[kind];
  const layer = layerOf(g);
  const coupe = EASE_MM[g?.coupe] != null ? g.coupe : 'Droite';
  const sc = (g?.sous_categorie || '').toLowerCase();
  let base = EASE_MM[coupe] + layer * LAYER_MM;
  let forme = null, manches = 'longues', ourlet = 'simple', bretelles = false, poche = null, sleeveFactor = 0.72;
  let hemKey = 'bassin';
  if (g?.categorie === 'Hauts') {
    forme = FORMES_PAR_ID[formeDe(g)] || FORMES_PAR_ID.tshirt;
    manches = forme.manches;
    ourlet = forme.bandeBas ? 'cotes' : 'simple';
    bretelles = Boolean(forme.bretelles);
    poche = forme.poche || null;
    hemKey = forme.longueur;
    base += (forme.aisance - 0.01) / MM * 0.4; // nuance de la forme (un sweat est plus épais qu'un t-shirt)
  } else {
    if (/doudoune/.test(sc)) base += 26; // garnissage
    ourlet = det.poignets === 'cotes' && det.longueur === 'courte' ? 'cotes' : 'simple';
  }
  const hemY = (L) => {
    if (g?.categorie === 'Hauts') {
      if (det.longueur === 'courte') return LONGUEURS.hanche(L);
      if (det.longueur === 'longue') return LONGUEURS[hemKey](L) - 0.03;
      return LONGUEURS[hemKey](L);
    }
    if (det.longueur === 'courte') return L.hip + 0.004; // blouson : arrêté à la hanche
    if (det.longueur === 'longue') return L.knee + 0.01; // manteau
    return L.crotch - 0.018; // veste standard : couvre le fessier
  };
  return {
    type: g?.categorie === 'Hauts' ? 'haut' : 'veste',
    forme, coupe, fabric: kind, stiffness: fab.stiffness, layer,
    easeU: base * MM,
    sleeveEaseU: base * sleeveFactor * MM,
    hemY, manches, ourlet, bretelles, poche,
    col: det.col, fermeture: det.fermeture, poignets: det.poignets, longueur: det.longueur,
  };
}

/**
 * Superposition d'une tenue : pour chaque pièce du haut, aisance minimale imposée par les pièces des
 * couches inférieures (une veste reste toujours au-dessus d'un sweat oversize, avec 2 × LAYER_MM d'écart).
 * @returns { [id]: underEaseU } aisance effective maximale des couches inférieures (unités)
 */
export function outfitUnderEases(pieces, adjustments = {}) {
  const upper = pieces.filter((g) => g.categorie === 'Hauts' || g.categorie === 'Vestes & Manteaux')
    .map((g) => ({ g, layer: layerOf(g), ease: garmentSpec(g).easeU + (adjustments[g.id]?.ampleur || 0) }))
    .sort((a, b) => a.layer - b.layer);
  const eff = [], out = {};
  for (const p of upper) {
    const below = eff.filter((e) => e.layer < p.layer).reduce((m, e) => Math.max(m, e.ease), 0);
    out[p.g.id] = below;
    eff.push({ layer: p.layer, ease: Math.max(p.ease, below ? below + 2 * LAYER_MM * MM : 0) });
  }
  return out;
}

// ------------------------------------------------------------------ UV à l'échelle réelle
/**
 * UV physiques : u = longueur d'arc déroulée depuis la couture, v = hauteur, en tuiles de tileM mètres.
 * La texture de tissu (sans couture) est donc répétée à son échelle réelle sur toutes les pièces.
 * Les pièces issues de polarLoft portent l'attribut 'arc' (angle exact, sans saut à la couture) ;
 * les autres reçoivent une projection cylindrique autour de leur centre.
 */
export function physicalUV(geo, tileM) {
  const p = geo.attributes.position;
  const uv = new Float32Array(p.count * 2);
  const k = BASE_H / tileM;
  const arc = geo.attributes.arc;
  if (arc) {
    const rRef = geo.userData.rRef || 0.1;
    for (let i = 0; i < p.count; i++) { uv[i * 2] = arc.getX(i) * rRef * k; uv[i * 2 + 1] = p.getY(i) * k; }
  } else {
    geo.computeBoundingBox();
    const c = geo.boundingBox.getCenter(new THREE.Vector3());
    const size = geo.boundingBox.getSize(new THREE.Vector3());
    const R = Math.max(0.005, (size.x + size.z) / 4);
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i) - c.z, p.getX(i) - c.x) + Math.PI;
      uv[i * 2] = a * R * k; uv[i * 2 + 1] = p.getY(i) * k;
    }
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

// ------------------------------------------------------------------ outils
/** Ne garde que la bande de largeur `width` sous la ligne edgeY(θ) (revers le long d'un col V). */
function keepBelow(geo, edgeY, width, cz) {
  const p = geo.attributes.position, idx = geo.index.array, keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += p.getX(idx[t + k]); y += p.getY(idx[t + k]); z += p.getZ(idx[t + k]); }
    const e = edgeY(Math.atan2(z / 3 - cz, x / 3));
    if (y / 3 <= e + 0.002 && y / 3 >= e - width) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  geo.setIndex(keep);
  geo.computeVertexNormals();
  return geo;
}

/** Relief de côtes (bord-côte) : fonction amp de polarLoft. */
const ribAmp = (count, a = 0.0011) => (theta) => a * (0.5 + 0.5 * Math.cos(theta * count)); // vers l'extérieur uniquement
/** Segments angulaires suffisants pour un relief de `count` côtes (≥ 6 sommets par côte, sans crénelage). */
const ribSeg = (count, min = 96) => Math.max(min, count * 6);

// ------------------------------------------------------------------ construction
/**
 * Sculpte une pièce du haut du corps.
 * @param k       corps mesuré (morphBody().keys : polar, L, neckR)
 * @param spec    garmentSpec(garment)
 * @param adjust  { ampleur = 0, longueur = 0 } réglages de la cabine (fractions de hauteur)
 * @param ctx     { underEaseU } aisance des couches portées dessous (outfitUnderEases)
 * @returns [{ geo, part: 'shell' | 'rib' | 'hem' | 'trim' | 'button', name }]
 */
export function buildUpperGarment(k, spec, adjust = {}, ctx = {}) {
  const L = k.L;
  const st = k.polar.tronc;
  const parts = [];
  const push = (geo, part, name) => { parts.push({ geo, part, name }); return geo; };
  const under = ctx.underEaseU || 0;
  // Au-dessus d'une autre couche : au moins 8 mm d'écart (épaisseur des deux tissus + poche, bord-côtes)
  const ease = Math.max(spec.easeU + (adjust.ampleur || 0), under ? under + 2 * LAYER_MM * MM : 0);
  const s = spec.stiffness;
  const yTop = L.neck - 0.013; // base du cou
  const yHem = spec.hemY(L) - (adjust.longueur || 0);
  const yArm = L.shoulder - 0.075; // creux de l'aisselle
  const yChest = L.shoulder - 0.1; // ligne de poitrine
  const cz = sectionAt(st, yTop).cz;
  const neckHalf = (k.neckR || 0.036) + ease * 0.6;
  const tanS = Math.tan(SHOULDER_SLOPE);
  const chest = convexify(sectionAt(st, yChest));
  const hip = convexify(sectionAt(st, L.hip));
  const hold = 0.35 + 0.55 * s; // part du volume de poitrine conservée en descendant
  const bandH = spec.ourlet === 'cotes' ? 0.03 : 0;

  // Profil d'encolure (creux devant) selon le col
  const vDepth = spec.col === 'revers' ? (spec.type === 'veste' ? 0.15 : 0.1) : spec.forme?.id === 'cardigan' ? 0.12 : spec.forme?.id === 'tshirt-v' ? 0.065 : 0.085;
  const dip = spec.col === 'v' || spec.col === 'revers' ? neckDip(vDepth, 0.55, true)
    : spec.col === 'chemise' || spec.col === 'polo' ? neckDip(0.012, 0.5)
      : spec.col === 'montant' || spec.col === 'roule' ? neckDip(0, 1)
        : neckDip(spec.bretelles ? 0.05 : 0.018, spec.bretelles ? 0.75 : 0.85);

  // ---- buste
  const mod = (sec, y) => {
    const raw = sec.r.slice();
    convexify(sec);
    // Tombé : sous la poitrine, le tissu reste suspendu à la poitrine (plus ou moins selon la rigidité)
    if (y < yChest) {
      const t = hold * smooth((yChest - y) / 0.08);
      for (let j = 0; j < BINS; j++) sec.r[j] = Math.max(sec.r[j], lerp(sec.r[j], chest.r[j], t));
    }
    // Sous la hanche, jamais plus étroit que la hanche (le tissu ne suit pas l'entrejambe)
    if (y < L.hip) for (let j = 0; j < BINS; j++) sec.r[j] = Math.max(sec.r[j], hip.r[j]);
    const e = bandH && y < yHem + bandH ? ease * 0.8 : ease;
    addEase(sec, e);
    // Épaules tombantes : droite à 20° depuis la base du cou, transition douce vers l'emmanchure
    if (y > yArm - 0.02) {
      const w = smooth((y - (yArm - 0.02)) / 0.02);
      const dMax = neckHalf + Math.max(0, yTop - y) / tanS;
      for (let j = 0; j < BINS; j++) {
        const a = -Math.PI + ((j + 0.5) / BINS) * TAU;
        const c = Math.abs(Math.cos(a));
        if (c < 0.25) continue; // devant et dos : non concernés
        const target = Math.max(raw[j] + e * 0.6, Math.min(sec.r[j], dMax / c));
        sec.r[j] = lerp(sec.r[j], target, w);
      }
    }
  };
  // Plis gravitationnels : verticaux, croissant vers l'ourlet, plus marqués sur les flancs et le dos
  const foldA = (1 - s) * 0.5 * Math.min(ease, 0.025) + 0.0008;
  const folds = (a, y) => {
    if (y >= yChest) return 0;
    const t = smooth((yChest - y) / Math.max(0.01, yChest - yHem));
    const side = 0.55 + 0.45 * Math.abs(Math.cos(a)) + (Math.sin(a) < 0 ? 0.15 : 0);
    return foldA * t * side * (0.6 * Math.cos(9 * a + 0.8) + 0.4 * Math.cos(14 * a + 2.1));
  };
  const shell = polarLoft(rowsOf(st, yHem, yTop, mod, 0.004), { seg: 160, amp: folds });
  if (spec.bretelles) {
    // Débardeur : bretelles près du cou, emmanchures dégagées jusqu'aux aisselles
    cutAbove(shell, (th) => {
      const dF = Math.abs(angDiff(th, FRONT)), dB = Math.abs(angDiff(th, -FRONT));
      const d = Math.min(dF, dB);
      if (d < 0.38) return yTop - (dF < dB ? 0.07 : 0.035) * (1 - smooth(d / 0.38));
      if (d < 0.72) return yTop;
      return lerp(yTop, yArm, smooth((d - 0.72) / 0.3));
    }, cz);
    shell.computeVertexNormals();
  } else {
    clampTop(shell, (th) => yTop - dip(th), cz);
  }
  push(shell, 'shell', 'buste');

  // ---- ourlet inférieur
  if (spec.ourlet === 'cotes') {
    const rib = rowsOf(st, yHem, yHem + bandH, (sec, y) => { convexify(sec); if (y < L.hip) for (let j = 0; j < BINS; j++) sec.r[j] = Math.max(sec.r[j], hip.r[j]); addEase(sec, ease * 0.8 + 0.0015); }, 0.004);
    push(polarLoft(rib, { seg: ribSeg(60), amp: ribAmp(60, 0.0012) }), 'rib', 'bord-côte bas');
  } else {
    const hem = rowsOf(st, yHem, yHem + 0.007, (sec, y) => { mod(sec, y); addEase(sec, 0.0007); }, 0.0035);
    push(polarLoft(hem, { seg: 160, amp: folds }), 'hem', 'ourlet');
  }

  // ---- manches
  if (spec.manches) {
    const cuffMM = { cotes: 3, boutonnes: 6, droits: 11 }[spec.poignets] ?? 8;
    const cuffH = spec.manches === 'longues' ? { cotes: 0.032, boutonnes: 0.028, droits: 0 }[spec.poignets] ?? 0 : 0;
    for (const side of [1, -1]) {
      const arm = k.polar.bras[side];
      if (!arm) continue;
      const yS = arm.yMax - 0.004;
      const yE = spec.manches === 'courtes' ? L.shoulder - 0.1 : L.wrist + 0.018;
      const eTop = Math.max(spec.sleeveEaseU + (adjust.ampleur || 0) * 0.7, ease * 0.75);
      const eEnd = spec.manches === 'courtes' ? eTop * 0.85 : (cuffMM + spec.layer * 5) * MM; // une couche = un poignet plus large
      const rows = rowsOf(arm, yE, yS, (sec, y) => {
        convexify(sec);
        const t = clamp01((y - yE) / Math.max(1e-6, yS - yE));
        addEase(sec, lerp(eEnd, eTop, Math.sqrt(smooth(t)))); // fuselage progressif
      }, 0.004);
      // Anti-évasement : sous le biceps (la tête de manche, étroite, est exclue de la référence),
      // en descendant vers le poignet, jamais plus large que la rangée du dessus
      let iRef = rows.length - 1;
      while (iRef > 0 && rows[iRef].y > yS - 0.06) iRef--;
      for (let i = iRef - 1; i >= 0; i--) {
        const m = meanRadius(rows[i].r), mu = meanRadius(rows[i + 1].r);
        if (m > mu) for (let j = 0; j < BINS; j++) rows[i].r[j] *= mu / m;
      }
      // Tête de manche : remonte le long de la pente d'épaule et se fond dans le buste
      const last = rows[rows.length - 1];
      for (const [f, kr] of [[0.06, 0.86], [0.12, 0.64], [0.17, 0.36]]) {
        const dx = last.cx * f;
        rows.push({ y: last.y + Math.abs(dx) * tanS + 0.002, cx: last.cx - dx, cz: last.cz, r: last.r.map((v) => v * kr) });
      }
      push(polarLoft(rows, { seg: 72 }), 'shell', `manche ${side > 0 ? 'gauche' : 'droite'}`);
      // Poignet / ourlet de manche
      if (cuffH) {
        // Poignet : jamais plus large que la manche à la même hauteur (+ épaisseur), aucun évasement
        const cuff = rowsOf(arm, yE, yE + cuffH, (sec) => addEase(convexify(sec), eEnd + 0.0012), 0.004);
        for (const c of cuff) for (let j = 0; j < BINS; j++) c.r[j] = Math.min(c.r[j], rows[0].r[j] + 0.0012);
        push(polarLoft(cuff, { seg: ribSeg(22, 72), amp: spec.poignets === 'cotes' ? ribAmp(22, 0.0011) : null }), spec.poignets === 'cotes' ? 'rib' : 'hem', 'poignet');
      } else {
        const lip = rowsOf(arm, yE, yE + 0.006, (sec, y) => {
          convexify(sec);
          addEase(sec, lerp(eEnd, eTop, Math.sqrt(smooth(clamp01((y - yE) / (yS - yE))))) + 0.0007);
        }, 0.003);
        for (const c of lip) for (let j = 0; j < BINS; j++) c.r[j] = Math.min(c.r[j], rows[0].r[j] + 0.0007);
        push(polarLoft(lip, { seg: 72 }), 'hem', 'ourlet de manche');
      }
    }
  }

  // ---- col
  const neck = (y, e) => { const sec = convexify(sectionAt(st, y)); sec.y = y; return addEase(sec, e); };
  const neckBand = ({ topY, e0, e1, amp, part, dipFn = dip, a0, a1 }) => {
    const rows = [0, 0.5, 1].map((t) => {
      const y = lerp(yTop - 0.004, topY, t);
      const base = neck(yTop, e0), up = neck(topY, e1);
      return { y, cx: 0, cz: lerp(base.cz, up.cz, t), r: base.r.map((v, j) => lerp(v, up.r[j], smooth(t))) };
    });
    const geo = polarLoft(rows, { seg: ribSeg(40, 128), amp, ...(a0 != null ? { a0, a1 } : {}) });
    shiftDown(geo, dipFn, cz);
    return push(geo, part, 'col');
  };
  const isKnit = spec.fabric === 'maille' || spec.fabric === 'cotes' || spec.fabric === 'jersey' || spec.fabric === 'molleton';
  switch (spec.col) {
    case 'rond':
    case 'v':
      neckBand({ topY: L.neck + 0.002, e0: ease + 0.002, e1: 0.006, amp: isKnit ? ribAmp(40, 0.0008) : null, part: isKnit ? 'rib' : 'hem' });
      break;
    case 'chemise':
    case 'polo': {
      const fold = spec.col === 'polo' ? 0.02 : 0.03;
      neckBand({ topY: L.neck + 0.002, e0: ease, e1: 0.006, amp: null, part: 'shell', dipFn: () => 0 });
      // Pied de col (ouvert devant)
      push(polarLoft(rowsOf(st, L.neck - 0.002, L.neck + 0.016, (sec) => addEase(convexify(sec), 0.011), 0.004), { seg: 72, a0: FRONT + 0.14, a1: FRONT + TAU - 0.14 }), 'shell', 'pied de col');
      // Rabat : retombe en s'écartant du pied de col
      push(polarLoft(rowsOf(st, L.neck - fold * 0.2, L.neck + 0.018, (sec, y) => addEase(convexify(sec), 0.015 + (L.neck + 0.018 - y) * 0.45), 0.004), { seg: 72, a0: FRONT + 0.3, a1: FRONT + TAU - 0.3 }), 'shell', 'col rabattu');
      break;
    }
    case 'revers': {
      // Col tailleur : pied de col + rabat sur la nuque + revers le long de l'encolure en V
      neckBand({ topY: L.neck + 0.002, e0: ease, e1: 0.008, amp: null, part: 'shell', dipFn: () => 0, a0: FRONT + 0.45, a1: FRONT + TAU - 0.45 });
      push(polarLoft(rowsOf(st, L.neck - 0.02, L.neck + 0.02, (sec, y) => addEase(convexify(sec), 0.016 + (L.neck + 0.02 - y) * 0.5), 0.004), { seg: 72, a0: FRONT + 0.55, a1: FRONT + TAU - 0.55 }), 'shell', 'col');
      for (const sgn of [1, -1]) {
        const a0 = sgn > 0 ? FRONT + 0.02 : FRONT - 0.62, a1 = sgn > 0 ? FRONT + 0.62 : FRONT - 0.02;
        const lap = polarLoft(rowsOf(st, yTop - vDepth - 0.01, yTop, (sec, y) => { mod(sec, y); addEase(sec, 0.0035); }, 0.004), { seg: 40, a0, a1 });
        keepBelow(lap, (th) => yTop - dip(th), 0.045, cz);
        push(lap, 'shell', 'revers');
      }
      break;
    }
    case 'montant':
    case 'roule': {
      const height = spec.col === 'roule' ? 0.05 : 0.035;
      const open = spec.fermeture === 'zip' ? 0.03 : 0;
      const rows = [neck(yTop - 0.004, ease)];
      for (const [y, e] of [[L.neck - 0.006, 0.012 + spec.layer * 0.002], [L.neck + height * 0.6, 0.011 + spec.layer * 0.002], [L.neck + height, (spec.col === 'roule' ? 0.017 : 0.01) + spec.layer * 0.002]]) rows.push(neck(y, e));
      push(polarLoft(rows, { seg: ribSeg(30), amp: spec.col === 'roule' || isKnit ? ribAmp(30, 0.0011) : null, ...(open ? { a0: FRONT + open, a1: FRONT + TAU - open } : {}) }), spec.col === 'roule' ? 'rib' : 'shell', 'col');
      break;
    }
    case 'capuche': {
      neckBand({ topY: L.neck + 0.002, e0: ease + 0.002, e1: 0.007, amp: isKnit ? ribAmp(40, 0.0008) : null, part: isKnit ? 'rib' : 'hem' });
      const rows = [];
      for (const [y, e] of [[yTop - 0.02, ease * 0.9], [yTop + 0.005, ease + 0.01], [L.neck + 0.012, ease + 0.016], [L.neck + 0.03, ease + 0.006]]) rows.push(neck(y, e));
      push(polarLoft(rows, { seg: 72, a0: -FRONT - 1.4, a1: -FRONT + 1.4 }), 'shell', 'capuche');
      break;
    }
    default:
  }

  // ---- fermeture
  const frontR = (y, extra) => { const sec = sectionAt(st, y); mod(sec, y); return { cz: sec.cz, r: radiusAt(sec.r, FRONT) + extra }; };
  if (spec.fermeture === 'zip') {
    // Du bas jusqu'à l'encolure ; avec un col montant, l'ouverture du col prolonge visuellement la fermeture
    const rows = rowsOf(st, yHem + 0.002, yTop - dip(FRONT) - 0.002, (sec, y) => { mod(sec, y); addEase(sec, 0.0012); }, 0.004);
    push(polarLoft(rows, { seg: 6, a0: FRONT - 0.028, a1: FRONT + 0.028 }), 'trim', 'fermeture éclair');
    const pull = new THREE.BoxGeometry(0.006, 0.014, 0.0025);
    const at = frontR(yTop - dip(FRONT) - 0.012, 0.0025);
    pull.translate(0, yTop - dip(FRONT) - 0.012, at.cz + at.r);
    push(pull, 'trim', 'curseur');
  } else if (spec.fermeture === 'boutons') {
    const yStart = yTop - dip(FRONT) - 0.004;
    const rows = rowsOf(st, yHem + 0.002, yStart, (sec, y) => { mod(sec, y); addEase(sec, 0.0009); }, 0.004);
    push(polarLoft(rows, { seg: 8, a0: FRONT - 0.07, a1: FRONT + 0.07 }), 'hem', 'patte de boutonnage');
    const gap = spec.type === 'veste' ? 0.055 : 0.05; // ≈ 9–10 cm
    for (let y = yStart - 0.015; y > yHem + 0.02; y -= gap) {
      const at = frontR(y, 0.0016);
      const b = new THREE.CylinderGeometry(0.0045, 0.0045, 0.0016, 20);
      b.rotateX(Math.PI / 2);
      b.translate(0, y, at.cz + at.r);
      push(b, 'button', 'bouton');
    }
  }

  // ---- poche kangourou
  if (spec.poche === 'kangourou') {
    const y0 = yHem + bandH + 0.012;
    const rows = rowsOf(st, y0, y0 + 0.088, (sec, y) => { mod(sec, y); addEase(sec, 0.004 - Math.max(0, y - (y0 + 0.068)) * 0.1); }, 0.004);
    push(polarLoft(rows, { seg: 32, a0: FRONT - 0.62, a1: FRONT + 0.62 }), 'hem', 'poche');
  }
  return parts;
}
