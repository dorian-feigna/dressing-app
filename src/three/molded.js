// Vêtements MOULÉS sur le corps : chaque surface est construite à partir des sections polaires réelles du
// mannequin déformé (polar.js), agrandies d'une aisance. Le vêtement suit donc exactement le sexe et la
// morphologie (carrure, taille, hanches, poitrine, fessiers, mollets).
//
// Primitives : polarLoft (surface entre sections), modificateurs de section (aisance, chute en tube,
// bord-côte, évasement), découpe d'encolure / d'emmanchure, poches.
// Les paramètres de chaque forme viennent de data/formes.js.

import * as THREE from 'three';
import { BINS, STEP, convexify, meanRadius, radiusAt, sectionAt } from './polar.js';
import { COUPE_FACTEUR, LONGUEURS } from '../data/formes.js';

const TAU = Math.PI * 2;
const FRONT = Math.PI / 2;
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
export const smooth = (t) => { const x = clamp01(t); return x * x * (3 - 2 * x); };
/** Écart angulaire signé ramené dans [−π, π]. */
export const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= TAU; while (d < -Math.PI) d += TAU; return d; };

// ------------------------------------------------------------------ sections
/** Sections de yBot à yTop (inclus) prises dans une pile, modifiées par fn(sec, y). */
export function rowsOf(st, yBot, yTop, fn = null, step = STEP) {
  const n = Math.max(1, Math.ceil((yTop - yBot) / step));
  const rows = [];
  for (let i = 0; i <= n; i++) {
    const y = lerp(yBot, yTop, i / n);
    const sec = sectionAt(st, y);
    sec.y = y;
    if (fn) fn(sec, y);
    rows.push(sec);
  }
  return rows;
}

export const addEase = (sec, e) => { for (let j = 0; j < BINS; j++) sec.r[j] += e; return sec; };
/** Tissu qui tombe : rayon au moins égal à R (tube autour du centre de la section). */
export const atLeast = (sec, R) => { for (let j = 0; j < BINS; j++) sec.r[j] = Math.max(sec.r[j], R); return sec; };
/** Côtes de maille / plis : ondulation radiale régulière. */
export const ripple = (sec, amp, count) => {
  for (let j = 0; j < BINS; j++) sec.r[j] += amp * Math.cos((j / BINS) * TAU * count);
  return sec;
};

// ------------------------------------------------------------------ surface
/**
 * Surface passant par des sections polaires (y croissants).
 * @param opts.a0, a1  plage angulaire (anneau complet par défaut, couture au dos)
 * @param opts.amp     relief radial supplémentaire en fonction de l'angle (côtes, plis) : (θ, y) => dr
 */
export function polarLoft(rows, { seg = 96, a0 = -FRONT, a1 = a0 + TAU, amp = null } = {}) {
  const pos = [], idx = [], arc = [];
  const W = seg + 1;
  let rSum = 0;
  for (const r of rows) {
    for (let j = 0; j <= seg; j++) {
      const a = a0 + (j / seg) * (a1 - a0);
      const rad = radiusAt(r.r, a) + (amp ? amp(a, r.y) : 0);
      pos.push(r.cx + rad * Math.cos(a), r.y, r.cz + rad * Math.sin(a));
      arc.push(a - a0); // angle déroulé depuis la couture : base des UV à l'échelle réelle (garmentGeometryBuilder.physicalUV)
      rSum += rad;
    }
  }
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('arc', new THREE.Float32BufferAttribute(arc, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.userData.rRef = rSum / Math.max(1, arc.length); // rayon moyen : conversion angle → longueur d'arc
  return g;
}

/**
 * Bord supérieur découpé (encolure, emmanchures) : chaque sommet au-dessus de edgeY(θ) y est ramené.
 * edgeY reçoit l'angle autour de l'axe (cx = 0, cz donné).
 */
export function clampTop(geo, edgeY, cz) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const lim = edgeY(Math.atan2(p.getZ(i) - cz, p.getX(i)));
    if (p.getY(i) > lim) p.setY(i, lim);
  }
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Abaisse une pièce (bord-côte d'encolure) selon le même profil de découpe. */
export function shiftDown(geo, dip, cz) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - dip(Math.atan2(p.getZ(i) - cz, p.getX(i))));
  p.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/** Retire les triangles situés au-dessus de edgeY(θ) (emmanchures dégagées d'un débardeur). */
export function cutAbove(geo, edgeY, cz) {
  const p = geo.attributes.position, idx = geo.index.array, keep = [];
  for (let t = 0; t < idx.length; t += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) { x += p.getX(idx[t + k]); y += p.getY(idx[t + k]); z += p.getZ(idx[t + k]); }
    if (y / 3 <= edgeY(Math.atan2(z / 3 - cz, x / 3))) keep.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  geo.setIndex(keep);
  return geo;
}

/** Profil d'encolure devant : creux de profondeur `depth` sur une demi-largeur angulaire `width`. */
export const neckDip = (depth, width, sharp = false) => (theta) => {
  const t = 1 - Math.abs(angDiff(theta, FRONT)) / width;
  if (t <= 0) return 0;
  return depth * (sharp ? t : smooth(t));
};

// ------------------------------------------------------------------ assemblage
/**
 * Construit un vêtement moulé.
 * @param ctx { k (corps mesuré : k.polar, k.L), kind, forme | tpl, coupe, adjust, add(geo, mats),
 *              frontBack(geo, torsoOnly, box?) → [devant, dos], swatchMat, ribMat, pocketMat, cyl(geo, rep) }
 */
export function buildMolded(ctx) {
  const { k, kind } = ctx;
  if (kind === 'forme') {
    const f = ctx.forme;
    if (f.categorie === 'Bas') return f.famille === 'jupe' ? skirt(ctx, f) : trousers(ctx, f);
    return top(ctx, f);
  }
  const L = k.L;
  const adj = ctx.adjust || {};
  switch (kind) {
    case 'veste': {
      const t = ctx.tpl;
      const ease = 0.03 + (t.puff || 0) + (adj.ampleur || 0) + coupeEase(ctx.coupe, 0.008);
      const hem = t.hem(L) - (adj.longueur || 0);
      body(ctx, { yBot: hem, yTop: L.neck - 0.013, ease, flare: t.flare || 0, torsoOnly: true });
      sleeves(ctx, { end: 'longues', ease: 0.02 + (t.puff || 0) * 0.6, poignet: null });
      collarShirt(ctx, { ease: 0.022, fold: 0.04, yTop: L.neck - 0.013, shellEase: ease });
      return;
    }
    case 'robe':
      body(ctx, { yBot: ctx.tpl.hem(L) - (adj.longueur || 0), yTop: L.neck - 0.013, ease: 0.01 + coupeEase(ctx.coupe, 0.006) + (adj.ampleur || 0), flare: 0.24, torsoOnly: false, dip: neckDip(0.03, 0.9) });
      return;
    case 'combinaison':
      body(ctx, { yBot: L.crotch + 0.03, yTop: L.neck - 0.013, ease: 0.014 + (adj.ampleur || 0), torsoOnly: true, dip: neckDip(0.02, 0.9) });
      sleeves(ctx, { end: 'longues', ease: 0.01 });
      trousers(ctx, { aisance: { hanche: 0.012, cuisse: 0.013, genou: 0.011, ourlet: 0.009 }, longueur: 'cheville', chute: { depuis: 'genou', debut: 0.84, fin: 0.84 } });
      return;
    case 'costume':
      body(ctx, { yBot: L.crotch - 0.018 - (adj.longueur || 0), yTop: L.neck - 0.013, ease: 0.024 + (adj.ampleur || 0), flare: 0.02, torsoOnly: true });
      sleeves(ctx, { end: 'longues', ease: 0.016 });
      collarShirt(ctx, { ease: 0.02, fold: 0.04, yTop: L.neck - 0.013, shellEase: 0.024 });
      trousers(ctx, { aisance: { hanche: 0.009, cuisse: 0.01, genou: 0.008, ourlet: 0.006 }, longueur: 'cheville', chute: { depuis: 'genou', debut: 0.82, fin: 0.8 } });
      return;
    case 'ceinture': {
      const rows = rowsOf(k.polar.tronc, L.waist - 0.006, L.waist + 0.012, (s) => addEase(convexify(s), 0.016 + (adj.ampleur || 0)), 0.006);
      ctx.add(ctx.cyl(polarLoft(rows), 6), ctx.swatchMat);
      return;
    }
    default:
  }
}

const coupeEase = (coupe, base) => base * ((COUPE_FACTEUR[coupe] ?? 1) - 1);

// ------------------------------------------------------------------ buste
/**
 * Coque de buste (haut, veste, robe) moulée sur le tronc, convexifiée (le tissu fait pont sur les creux),
 * avec évasement sous la hanche et découpe d'encolure.
 */
function body(ctx, { yBot, yTop, ease, flare = 0, torsoOnly, dip = neckDip(0.016, 0.85), easeAt = null, bretelles = false }) {
  const { k } = ctx;
  const L = k.L;
  // Sous la hanche, le tissu tombe : jamais plus étroit que la hanche (il ne suit pas l'entrejambe)
  const hipSec = convexify(sectionAt(k.polar.tronc, L.hip));
  const mod = (s, y) => {
    convexify(s);
    if (y < L.hip) for (let j = 0; j < BINS; j++) s.r[j] = Math.max(s.r[j], hipSec.r[j]);
    addEase(s, easeAt ? easeAt(y) : ease);
    if (flare && y < L.hip) addEase(s, flare * (L.hip - y));
  };
  const cz = sectionAt(k.polar.tronc, yTop).cz;
  const finish = (geo) => {
    clampTop(geo, (th) => yTop - dip(th), cz);
    const mats = ctx.frontBack(geo, torsoOnly);
    ctx.add(geo, mats);
  };
  if (!bretelles) {
    finish(polarLoft(rowsOf(k.polar.tronc, yBot, yTop, mod)));
    return;
  }
  // Débardeur : bretelles près du cou, emmanchures dégagées jusqu'aux aisselles, encolure arrondie
  const armpit = L.shoulder - 0.075;
  const geo = polarLoft(rowsOf(k.polar.tronc, yBot, yTop, mod, 0.004), { seg: 144 });
  cutAbove(geo, (th) => {
    const dF = Math.abs(angDiff(th, FRONT)), dB = Math.abs(angDiff(th, -FRONT));
    const d = Math.min(dF, dB); // 0 au milieu devant / dos, π/2 sur les côtés
    if (d < 0.38) return yTop - (dF < dB ? 0.07 : 0.035) * (1 - smooth(d / 0.38)); // encolure
    if (d < 0.72) return yTop; // bretelle
    return lerp(yTop, armpit, smooth((d - 0.72) / 0.3)); // emmanchure
  }, cz);
  geo.computeVertexNormals();
  ctx.add(geo, ctx.frontBack(geo, torsoOnly));
}

// ------------------------------------------------------------------ manches
function sleeves(ctx, { end, ease, poignet = null }) {
  const { k } = ctx;
  const L = k.L;
  for (const side of [1, -1]) {
    const st = k.polar.bras[side];
    if (!st) continue;
    const yTop = st.yMax - 0.004;
    const yEnd = end === 'courtes' ? L.shoulder - 0.1 : L.wrist + 0.018; // au-dessus de la base du pouce
    const cuff = poignet ? (poignet === 'cotes' ? 0.032 : 0.028) : 0;
    const rows = rowsOf(st, yEnd, yTop, (s, y) => {
      convexify(s);
      const inCuff = cuff && y < yEnd + cuff;
      addEase(s, inCuff ? (poignet === 'cotes' ? 0.004 : ease * 0.8 + 0.002) : ease);
      if (cuff && !inCuff && y < yEnd + cuff + 0.02) {
        // transition douce entre la manche et le poignet
        const t = (y - yEnd - cuff) / 0.02;
        const target = poignet === 'cotes' ? 0.004 : ease * 0.8 + 0.002;
        addEase(s, (target - ease) * (1 - smooth(t)));
      }
    });
    // Tête de manche arrondie qui se fond dans l'épaule
    const last = rows[rows.length - 1];
    const cap1 = { ...last, y: yTop + 0.006, cx: last.cx * 0.95, r: last.r.map((v) => v * 0.62) };
    const cap2 = { ...last, y: yTop + 0.01, cx: last.cx * 0.9, r: new Float32Array(BINS).fill(0.006) };
    rows.push(cap1, cap2);
    ctx.add(ctx.cyl(polarLoft(rows, { seg: 64 }), 2), ctx.swatchMat);
    if (poignet === 'cotes') {
      const rib = rowsOf(st, yEnd, yEnd + cuff, (s) => addEase(convexify(s), 0.0045));
      ctx.add(ctx.cyl(polarLoft(rib, { seg: 64, amp: (a) => 0.0011 * Math.cos(a * 22) }), 2), ctx.ribMat);
    }
  }
}

// ------------------------------------------------------------------ cols
/** Col montant (chemise, polo, veste) : pied de col + rabat qui retombe sur les épaules (ouvert devant). */
function collarShirt(ctx, { ease = 0.006, fold = 0.024, yTop, shellEase = 0.012 } = {}) {
  const { k } = ctx;
  const L = k.L;
  // Raccord entre le haut du vêtement et la base du cou (pas de jour entre col et épaules)
  neckRib(ctx, { yTop, ease: shellEase, dip: () => 0, shellCz: 0, plain: true });
  const st = k.polar.tronc;
  const stand = rowsOf(st, L.neck - 0.002, L.neck + 0.016, (s) => addEase(convexify(s), ease + 0.005), 0.004);
  ctx.add(ctx.cyl(polarLoft(stand, { seg: 64, a0: FRONT + 0.14, a1: FRONT + TAU - 0.14 }), 2), ctx.swatchMat);
  // Rabat : retombe en s'écartant légèrement du pied de col (plus long pour une veste)
  const flap = rowsOf(st, L.neck - fold * 0.2, L.neck + 0.018, (s, y) => addEase(convexify(s), ease + 0.009 + (L.neck + 0.018 - y) * 0.45), 0.004);
  ctx.add(ctx.cyl(polarLoft(flap, { seg: 64, a0: FRONT + 0.3, a1: FRONT + TAU - 0.3 }), 2), ctx.swatchMat);
}

/** Bord-côte d'encolure : relie le haut du vêtement au cou, suit la découpe d'encolure. */
function neckRib(ctx, { yTop, ease, dip, shellCz, plain = false }) {
  const { k } = ctx;
  const L = k.L;
  const base = sectionAt(k.polar.tronc, yTop);
  convexify(base);
  addEase(base, ease + 0.002);
  const neck = sectionAt(k.polar.tronc, L.neck + 0.002);
  convexify(neck);
  addEase(neck, 0.006);
  const rows = [0, 0.5, 1].map((t) => ({
    y: lerp(yTop - 0.004, L.neck + 0.002, t), cx: 0, cz: lerp(base.cz, neck.cz, t),
    r: base.r.map((v, j) => lerp(v, neck.r[j], smooth(t))),
  }));
  const geo = polarLoft(rows, { seg: 96, amp: plain ? null : (a) => 0.0008 * Math.cos(a * 40) });
  shiftDown(geo, dip, shellCz);
  ctx.add(ctx.cyl(geo, 3), plain ? ctx.swatchMat : ctx.ribMat);
}

/** Col roulé / montant : tube sur le cou. */
function collarTube(ctx, { yTop, ease, height, roll }) {
  const { k } = ctx;
  const L = k.L;
  const base = convexify(sectionAt(k.polar.tronc, yTop));
  addEase(base, ease);
  const rows = [{ ...base, y: yTop - 0.004 }];
  for (const [y, e] of [[L.neck - 0.006, 0.012], [L.neck + height * 0.6, 0.011], [L.neck + height, roll ? 0.017 : 0.01]]) {
    const s = convexify(sectionAt(k.polar.tronc, y));
    s.y = y;
    rows.push(addEase(s, e));
  }
  ctx.add(ctx.cyl(polarLoft(rows, { seg: 80, amp: roll ? (a) => 0.0012 * Math.cos(a * 30) : null }), 3), roll ? ctx.ribMat : ctx.swatchMat);
}

/** Capuche baissée : volume posé sur la nuque et le haut du dos. */
function hood(ctx, { yTop }) {
  const { k } = ctx;
  const L = k.L;
  const rows = [];
  for (const [y, e] of [[yTop - 0.02, 0.014], [yTop + 0.005, 0.024], [L.neck + 0.012, 0.03], [L.neck + 0.03, 0.02]]) {
    const s = convexify(sectionAt(k.polar.tronc, y));
    s.y = y;
    rows.push(addEase(s, e));
  }
  ctx.add(ctx.cyl(polarLoft(rows, { seg: 72, a0: -FRONT - 1.4, a1: -FRONT + 1.4 }), 2), ctx.swatchMat);
}

// ------------------------------------------------------------------ hauts
function top(ctx, f) {
  const { k } = ctx;
  const L = k.L;
  const adj = ctx.adjust || {};
  const fac = COUPE_FACTEUR[ctx.coupe] ?? 1;
  const ease = f.aisance * fac + 0.006 + (adj.ampleur || 0); // 0,006 : couche au-dessus du bas
  const yTop = L.neck - 0.013;
  const yHem = LONGUEURS[f.longueur](L) - (adj.longueur || 0);
  const dip = f.col === 'v' ? neckDip(f.id === 'cardigan' ? 0.12 : f.id === 'tshirt-v' ? 0.065 : 0.085, 0.55, true)
    : f.col === 'chemise' || f.col === 'polo' ? neckDip(0.012, 0.5)
      : f.col === 'roule' || f.col === 'montant' ? neckDip(0, 1)
        : neckDip(f.bretelles ? 0.05 : 0.018, f.bretelles ? 0.75 : 0.85);
  const band = f.bandeBas ? 0.03 : 0;
  // Bord-côte en bas : le tissu se resserre légèrement sur les 3 derniers centimètres
  const easeAt = (y) => (band && y < yHem + band ? ease * 0.82 : ease);
  body(ctx, { yBot: yHem, yTop, ease, torsoOnly: Boolean(f.manches), dip, easeAt, bretelles: f.bretelles });
  if (band) {
    const rib = rowsOf(k.polar.tronc, yHem, yHem + band, (s) => addEase(convexify(s), ease * 0.82 + 0.002));
    ctx.add(ctx.cyl(polarLoft(rib, { amp: (a) => 0.0012 * Math.cos(a * 60) }), 4), ctx.ribMat);
  }
  if (f.manches) sleeves(ctx, { end: f.manches, ease: f.aisanceManche * fac + 0.004, poignet: f.poignets || null });
  const cz = sectionAt(k.polar.tronc, yTop).cz;
  switch (f.col) {
    case 'cotes': neckRib(ctx, { yTop, ease, dip, shellCz: cz }); break;
    case 'chemise': collarShirt(ctx, { ease: 0.006, fold: 0.03, yTop, shellEase: ease }); break;
    case 'polo': collarShirt(ctx, { ease: 0.005, fold: 0.02, yTop, shellEase: ease }); break;
    case 'roule': collarTube(ctx, { yTop, ease, height: 0.05, roll: true }); break;
    case 'montant': collarTube(ctx, { yTop, ease, height: 0.035, roll: false }); break;
    case 'capuche': neckRib(ctx, { yTop, ease, dip, shellCz: cz }); hood(ctx, { yTop }); break;
    default:
  }
  if (f.poche === 'kangourou') {
    const rows = rowsOf(k.polar.tronc, yHem + band + 0.012, yHem + band + 0.1, (s, y) => {
      convexify(s);
      addEase(s, ease + 0.005 - Math.max(0, y - (yHem + band + 0.08)) * 0.1);
    });
    ctx.add(polarLoft(rows, { seg: 32, a0: FRONT - 0.62, a1: FRONT + 0.62 }), ctx.pocketMat);
  }
}

// ------------------------------------------------------------------ bas
/** Aisance interpolée entre hanche, cuisse, genou et ourlet. */
function easeProfile(L, a, yHem) {
  const pts = [[L.hip, a.hanche], [L.crotch - 0.06, a.cuisse], [L.knee, a.genou], [yHem, a.ourlet]];
  return (y) => {
    if (y >= pts[0][0]) return pts[0][1];
    for (let i = 0; i < pts.length - 1; i++) {
      const [y0, e0] = pts[i], [y1, e1] = pts[i + 1];
      if (y >= y1) return lerp(e0, e1, (y0 - y) / Math.max(1e-6, y0 - y1));
    }
    return pts[pts.length - 1][1];
  };
}

function trousers(ctx, f) {
  const { k } = ctx;
  const L = k.L;
  const adj = ctx.adjust || {};
  const yHem = LONGUEURS[f.longueur](L) - (adj.longueur || 0);
  const e0 = easeProfile(L, f.aisance, yHem);
  const ease = (y) => e0(y) + (adj.ampleur || 0);
  // Taille mi-haute : à mi-chemin entre la hanche et la taille naturelle (ceinture élastique un peu plus haut)
  const waist = lerp(L.hip, L.waist, f.ceinture ? 0.62 : 0.5);
  const parts = [];
  // Bassin : du dessous de l'entrejambe à la ceinture (enveloppe convexe : couture d'entrejambe)
  parts.push(polarLoft(rowsOf(k.polar.tronc, L.crotch - 0.02, waist, (s, y) => addEase(convexify(s), ease(y)))));
  const yStart = L.crotch + 0.035;
  const dropY = f.chute ? { entrejambe: L.crotch - 0.01, cuisse: L.crotch - 0.08, genou: L.knee + 0.05 }[f.chute.depuis] : null;
  const thighY = L.crotch - 0.07;
  for (const side of [1, -1]) {
    const st = k.polar.jambe[side];
    // Référence de chute : rayon moyen de la cuisse (+ aisance), le tube s'en déduit (data/formes.js)
    const R0 = dropY != null ? meanRadius(sectionAt(st, thighY).r) + ease(thighY) : 0;
    // Rayon du tube de chute : nul en haut de cuisse, monte en douceur jusqu'au point de chute
    // (aucune marche), puis évolue de debut à fin jusqu'à l'ourlet
    const blend = dropY != null ? Math.max(0.05, thighY - dropY) : 0;
    const tube = (y) => {
      if (dropY == null) return 0;
      if (y >= dropY) return R0 * f.chute.debut * (1 - smooth((y - dropY) / blend));
      return R0 * lerp(f.chute.debut, f.chute.fin, (dropY - y) / Math.max(1e-6, dropY - yHem));
    };
    const rows = rowsOf(st, yHem, yStart, (s, y) => {
      const inCuff = f.poignet && y < yHem + f.poignet;
      addEase(s, inCuff ? 0.004 : ease(y));
      let R = tube(y);
      if (f.poignet) R *= 1 - smooth((yHem + f.poignet + 0.03 - y) / 0.03); // resserrage vers la cheville élastique
      if (R > 0) atLeast(s, R);
    });
    parts.push(polarLoft(rows));
    if (f.poches === 'cargo') {
      const out = side > 0 ? 0 : Math.PI; // côté extérieur de la jambe
      const pr = rowsOf(st, L.knee + 0.04, L.knee + 0.14, (s, y) => {
        addEase(s, ease(y) + 0.007);
        const R = tube(y);
        if (R > 0) atLeast(s, R + 0.007);
      });
      const geo = polarLoft(pr, { seg: 20, a0: out - 0.62, a1: out + 0.62 });
      ctx.add(geo, ctx.pocketMat);
    }
    if (f.poignet) {
      const rib = rowsOf(st, yHem, yHem + f.poignet, (s) => addEase(s, 0.0045));
      ctx.add(ctx.cyl(polarLoft(rib, { seg: 64, amp: (a) => 0.001 * Math.cos(a * 24) }), 2), ctx.ribMat);
    }
  }
  if (f.ceinture === 'cotes') {
    const rib = rowsOf(k.polar.tronc, waist - 0.03, waist, (s) => addEase(convexify(s), ease(waist) + 0.0015));
    ctx.add(ctx.cyl(polarLoft(rib, { amp: (a) => 0.001 * Math.cos(a * 60) }), 4), ctx.ribMat);
  }
  const box = new THREE.Box3();
  parts.forEach((g) => { g.computeBoundingBox(); box.union(g.boundingBox); });
  for (const geo of parts) ctx.add(geo, ctx.frontBack(geo, false, box));
}

function skirt(ctx, f) {
  const { k } = ctx;
  const L = k.L;
  const adj = ctx.adjust || {};
  const yHem = LONGUEURS[f.longueur](L) - (adj.longueur || 0);
  const e0 = easeProfile(L, f.aisance, yHem);
  const waist = L.waist + 0.005;
  const { evase = 0, plis = 0 } = f.jupe;
  const rows = rowsOf(k.polar.tronc, yHem, waist, (s, y) => {
    convexify(s);
    addEase(s, e0(y) + (adj.ampleur || 0) + 0.002);
    if (evase && y < L.hip) addEase(s, evase * (L.hip - y));
  });
  const amp = plis ? (a, y) => plis * clamp01((L.hip + 0.02 - y) / (L.hip + 0.02 - yHem)) * Math.cos(a * 34) : null;
  const geo = polarLoft(rows, { amp });
  ctx.add(geo, ctx.frontBack(geo, false));
}
