// Patrons 3D de vêtements — vraie 3D orientable à 360°, sans IA ni service externe.
//
// Principe : chaque type de vêtement est un « patron » généré à partir des sections du corps du mannequin
// (three/body.js), agrandies d'une aisance qui dépend de la coupe (ajustée → oversize). Il épouse donc
// la morphologie choisie. Habillage :
//  • devant : photo de face projetée (zone du buste détectée automatiquement) ;
//  • dos    : photo de dos projetée en miroir (ou échantillon de tissu si aucune photo de dos) ;
//  • manches, col, accessoires : échantillon de tissu répété.
// Les faces sont réparties en deux groupes (devant / dos) selon l'orientation de leur normale.

import * as THREE from 'three';
import { ellipsoid, loft } from './geometry.js';
import { analyzeLayout, makeSwatch } from './textureLayout.js';

const EASE = { 'Ajustée': 0.005, 'Droite': 0.011, 'Ample': 0.022, 'Oversize': 0.034 };
const lerp = (a, b, t) => a + (b - a) * t;

/** Type de patron selon la catégorie / sous-catégorie. */
export function templateFor(g) {
  const sc = (g.sous_categorie || '').toLowerCase();
  switch (g.categorie) {
    case 'Hauts':
      if (/débardeur|debardeur/.test(sc)) return { kind: 'haut', sleeves: null, hem: (L) => L.crotch + 0.032 };
      if (/t-shirt|tee|polo/.test(sc)) return { kind: 'haut', sleeves: 'courtes', hem: (L) => L.crotch + 0.032, collar: /polo/.test(sc) };
      return { kind: 'haut', sleeves: 'longues', hem: (L) => L.crotch + 0.022, collar: /chemise|blouse/.test(sc) };
    case 'Vestes & Manteaux': {
      const long = /manteau|trench|parka/.test(sc);
      return { kind: 'veste', sleeves: 'longues', hem: long ? (L) => L.knee : (L) => L.crotch - 0.018, long, collar: true, puff: /doudoune/.test(sc) ? 0.03 : 0, flare: long ? 0.08 : 0.02 };
    }
    case 'Bas':
      if (/short/.test(sc)) return { kind: 'bas', legEnd: (L) => (L.crotch + L.knee) / 2 + 0.002 };
      if (/jupe/.test(sc)) return { kind: 'jupe', hem: (L) => L.crotch - 0.068 };
      return { kind: 'bas', legEnd: /jean/.test(sc) ? (L) => L.ankle - 0.01 : (L) => L.ankle - 0.002 };
    case 'Ensembles':
      if (/combinaison/.test(sc)) return { kind: 'combinaison', sleeves: 'longues' };
      if (/costume/.test(sc)) return { kind: 'costume' };
      return { kind: 'robe', hem: (L) => L.knee + 0.03 };
    case 'Chaussures':
      return { kind: 'chaussures' };
    case 'Accessoires':
      if (/écharpe|echarpe|foulard/.test(sc)) return { kind: 'echarpe' };
      if (/bonnet/.test(sc)) return { kind: 'bonnet' };
      if (/ceinture/.test(sc)) return { kind: 'ceinture' };
      return null;
    default:
      return null;
  }
}

/** Ordre de superposition : aisance supplémentaire pour que les couches ne se croisent pas. */
const LAYER = { bas: 0, jupe: 0.002, ceinture: 0.006, haut: 0.006, robe: 0.006, combinaison: 0.006, veste: 0.022, costume: 0.022, echarpe: 0.03, bonnet: 0.004, chaussures: 0 };

// ------------------------------------------------------------------ enveloppes
/** Section du corps (buste/bassin) à une hauteur y, par interpolation linéaire des sections du mannequin. */
function torsoAt(torso, y) {
  if (y <= torso[0].y) return { ...torso[0] };
  for (let i = 0; i < torso.length - 1; i++) {
    const a = torso[i], b = torso[i + 1];
    if (y <= b.y) {
      const t = (y - a.y) / (b.y - a.y);
      return { y, rx: lerp(a.rx, b.rx, t), zf: lerp(a.zf, b.zf, t), zb: lerp(a.zb, b.zb, t), cz: lerp(a.cz || 0, b.cz || 0, t) };
    }
  }
  return { ...torso[torso.length - 1] };
}

/**
 * Coque de buste / robe / manteau de yBottom à yTop. Sous les hanches, l'enveloppe englobe les deux jambes
 * et s'évase (flare), comme un tissu qui tombe des hanches.
 */
/** Demi-largeur extérieure des jambes (|cx| + rx) à la hauteur y — 0 hors des jambes. */
function legOuter(k, y) {
  let best = 0;
  for (const side of [-1, 1]) {
    const secs = k.leg(side);
    for (let i = 0; i < secs.length - 1; i++) {
      const a = secs[i], b = secs[i + 1];
      if (y <= a.y && y >= b.y) {
        const t = (a.y - y) / Math.max(1e-6, a.y - b.y);
        best = Math.max(best, Math.abs(lerp(a.cx || 0, b.cx || 0, t)) + lerp(a.rx, b.rx, t));
      }
    }
  }
  return best;
}

function shellKeys(k, yBottom, yTop, ease, flare = 0) {
  const hipY = k.L.hip;
  const hip = torsoAt(k.torso, hipY);
  const keys = [];
  const steps = Math.max(4, Math.round((yTop - yBottom) / 0.02));
  for (let i = 0; i <= steps; i++) {
    const y = lerp(yBottom, yTop, i / steps);
    let s;
    if (y < hipY) {
      // Sous les hanches : enveloppe des deux jambes (au moins la largeur des hanches) + évasement
      const d = hipY - y;
      s = { y, rx: Math.max(hip.rx, legOuter(k, y) + 0.006) + flare * d, zf: hip.zf + 0.012 + flare * d * 0.55, zb: hip.zb + 0.006 + flare * d * 0.55, cz: hip.cz || 0 };
    } else s = { ...torsoAt(k.torso, y) };
    if (y < hipY + 0.04) s.rx = Math.max(s.rx, legOuter(k, y) + 0.006);
    keys.push({ y, rx: s.rx + ease, zf: s.zf + ease, zb: s.zb + ease, cz: s.cz || 0 });
  }
  return keys;
}

function legKeys(k, side, yEnd, ease, coupe) {
  const src = k.leg(side).filter((s) => s.y >= yEnd - 1e-6);
  const kneeLine = k.L.knee + 0.08;
  const thigh = src.find((s) => s.y <= kneeLine) || src[src.length - 1];
  // Jambe droite ou ample : le tissu tombe verticalement sous le genou au lieu de suivre le mollet
  const fall = { 'Ajustée': 0.0, 'Droite': 0.78, 'Ample': 0.95, 'Oversize': 1.05 }[coupe] ?? 0.78;
  const keys = src.map((s) => {
    const minR = s.y < kneeLine ? thigh.rx * fall : 0;
    return { ...s, rx: Math.max(s.rx, minR) + ease, zf: Math.max(s.zf, minR) + ease, zb: Math.max(s.zb, minR) + ease };
  });
  const last = keys[keys.length - 1];
  if (last.y > yEnd + 0.005) keys.push({ ...last, y: yEnd });
  return keys;
}

function sleeveKeys(k, side, end, ease) {
  const yEnd = end === 'courtes' ? k.L.shoulder - 0.1 : k.L.wrist + 0.005;
  const arm = k.arm(side).filter((s) => s.y >= yEnd - 1e-6).map((s) => ({ ...s, rx: s.rx + ease, zf: s.zf + ease, zb: s.zb + ease }));
  const last = arm[arm.length - 1];
  if (last.y > yEnd + 0.005) {
    const all = k.arm(side);
    const i = all.findIndex((s) => s.y < yEnd);
    const a = all[i - 1], b = all[i], t = (a.y - yEnd) / (a.y - b.y);
    arm.push({ y: yEnd, cx: lerp(a.cx, b.cx, t), cz: lerp(a.cz || 0, b.cz || 0, t), rx: lerp(a.rx, b.rx, t) + ease, zf: lerp(a.zf, b.zf, t) + ease, zb: lerp(a.zb, b.zb, t) + ease });
  }
  // Tête de manche arrondie qui se fond dans l'épaule (pas d'arête ouverte au-dessus de l'épaule)
  const top = arm[0];
  arm.unshift({ ...top, y: top.y + 0.008, cx: top.cx * 0.94, rx: top.rx * 0.55, zf: top.zf * 0.6, zb: top.zb * 0.6 });
  arm.unshift({ ...top, y: top.y + 0.012, cx: top.cx * 0.9, rx: 0.008, zf: 0.008, zb: 0.008 });
  return arm.reverse(); // loft attend des y croissants
}

// ------------------------------------------------------------------ habillage (UV)
/**
 * Projection plane devant / dos : uv (canal 0) pour la face, uv1 (canal 1) pour le dos (miroir horizontal),
 * puis répartition des triangles en deux groupes selon l'orientation de leur normale.
 */
function projectFrontBack(geo, { xMin, xMax, yTop, yBot }, front, back) {
  const p = geo.attributes.position, n = geo.attributes.normal;
  const uv = new Float32Array(p.count * 2), uv1 = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    const fx = THREE.MathUtils.clamp((p.getX(i) - xMin) / (xMax - xMin), 0, 1);
    const fy = THREE.MathUtils.clamp((yTop - p.getY(i)) / (yTop - yBot), 0, 1);
    uv[i * 2] = lerp(front.x0, front.x1, fx);
    uv[i * 2 + 1] = 1 - lerp(front.y0, front.y1, fy);
    uv1[i * 2] = lerp(back.x0, back.x1, 1 - fx);
    uv1[i * 2 + 1] = 1 - lerp(back.y0, back.y1, fy);
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(uv1, 2));
  const idx = geo.index.array, fronts = [], backs = [];
  for (let t = 0; t < idx.length; t += 3) {
    const nz = n.getZ(idx[t]) + n.getZ(idx[t + 1]) + n.getZ(idx[t + 2]);
    (nz >= 0 ? fronts : backs).push(idx[t], idx[t + 1], idx[t + 2]);
  }
  geo.setIndex([...fronts, ...backs]);
  geo.clearGroups();
  geo.addGroup(0, fronts.length, 0);
  geo.addGroup(fronts.length, backs.length, 1);
  return geo;
}

/** Coordonnées cylindriques pour un tissu répété (manches, col, accessoires). */
function cylindricalUV(geo, repeat = 3) {
  const p = geo.attributes.position;
  geo.computeBoundingBox();
  const c = geo.boundingBox.getCenter(new THREE.Vector3());
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = ((Math.atan2(p.getZ(i) - c.z, p.getX(i) - c.x) / (2 * Math.PI)) + 0.5) * repeat;
    uv[i * 2 + 1] = p.getY(i) * repeat * 8;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return geo;
}

function xRange(keys) {
  let a = Infinity, b = -Infinity;
  for (const s of keys) { a = Math.min(a, (s.cx || 0) - s.rx); b = Math.max(b, (s.cx || 0) + s.rx); }
  return [a, b];
}

// ------------------------------------------------------------------ construction
function texFrom(source, { repeat = false } = {}) {
  const t = new THREE.Texture(source);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.needsUpdate = true;
  return t;
}

/** Image posée sur un fond opaque de la couleur moyenne du tissu : un échantillonnage en bordure de photo
 *  (zone transparente) ne produit jamais de taches noires sur le vêtement 3D. */
function opaque(img, swatchCanvas) {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth; c.height = img.naturalHeight;
  const ctx = c.getContext('2d');
  const px = swatchCanvas.getContext('2d').getImageData(0, 0, 1, 1).data;
  ctx.fillStyle = `rgb(${px[0]},${px[1]},${px[2]})`;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0);
  return c;
}

const fabricMat = (map, extra = {}) => new THREE.MeshStandardMaterial({ map, roughness: 0.86, metalness: 0, side: THREE.DoubleSide, ...extra });

/**
 * Construit le vêtement 3D.
 * @param garment fiche du vêtement
 * @param images  { front: HTMLImageElement, back?: HTMLImageElement }
 * @param k       sections et repères du corps mesuré (three/body.js → morphBody().keys)
 * @param adjust  { ampleur = 0, longueur = 0 } (fractions de la hauteur)
 * @returns THREE.Group | null (accessoire sans représentation 3D)
 */
export function buildGarment3D(garment, images, k, adjust = {}) {
  const tpl = templateFor(garment);
  if (!tpl || !images.front) return null;
  const L = k.L;
  const val = (x) => (typeof x === 'function' ? x(L) : x);
  const top = L.neck - 0.013; // encolure
  const ease = (EASE[garment.coupe] ?? 0.011) + (LAYER[tpl.kind] || 0) + (tpl.puff || 0) + (adjust.ampleur || 0);
  const dl = adjust.longueur || 0; // allonge (+) ou raccourcit (−) l'ourlet
  const sleeveEase = Math.min(0.02, ease * 0.45 + 0.004); // une manche reste plus près du bras que le corps du vêtement

  const frontL = analyzeLayout(images.front);
  const backImg = images.back || null;
  const backL = backImg ? analyzeLayout(backImg) : null;
  const swatchCanvas = makeSwatch(images.front, frontL);
  const swatch = texFrom(swatchCanvas, { repeat: true });
  const frontTex = texFrom(opaque(images.front, swatchCanvas));
  const backTex = backImg ? texFrom(opaque(backImg, makeSwatch(backImg, backL))) : null;
  if (backTex) backTex.channel = 1;

  const frontMat = fabricMat(frontTex);
  // Sans photo de dos : tissu répété à une échelle proche de celle de la face
  const backSwatch = swatch.clone();
  backSwatch.repeat.set(5, 6);
  backSwatch.needsUpdate = true;
  const backMat = backTex ? fabricMat(backTex) : fabricMat(backSwatch);
  const swatchMat = fabricMat(swatch);
  const group = new THREE.Group();
  const add = (geo, mats) => { const m = new THREE.Mesh(geo, mats); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };

  // Zone de la photo utilisée pour un corps de vêtement : buste seul pour les hauts à manches, cadre complet sinon
  const rect = (L, torsoOnly) => (torsoOnly
    ? { x0: L.torso.x0, x1: L.torso.x1, y0: L.box.y0, y1: L.box.y1 }
    : { x0: L.box.x0, x1: L.box.x1, y0: L.box.y0, y1: L.box.y1 });
  // Sans photo de dos, le dos utilise l'échantillon de tissu (canal 0, coordonnées quelconques)
  const backRect = (torsoOnly) => (backL ? rect(backL, torsoOnly) : { x0: 0, x1: 1, y0: 0, y1: 1 });

  const body = (keys, torsoOnly) => {
    const geo = loft(keys, { capTop: false, capBottom: false });
    const [xMin, xMax] = xRange(keys);
    projectFrontBack(geo, { xMin, xMax, yTop: keys[keys.length - 1].y, yBot: keys[0].y }, rect(frontL, torsoOnly), backRect(torsoOnly));
    add(geo, [frontMat, backMat]);
  };
  const sleeves = (end, sEase) => {
    for (const s of [-1, 1]) add(cylindricalUV(loft(sleeveKeys(k, s, end, sEase), { capTop: false, capBottom: false }), 2), swatchMat);
  };
  const collar = (e) => {
    const r0 = k.neckR, cz = k.neckCz || 0;
    const keys = [
      { y: L.neck - 0.02, cz, rx: r0 * 1.22 + e * 0.6, zf: r0 * 1.17 + e * 0.6, zb: r0 * 1.11 + e * 0.6 },
      { y: L.neck, cz, rx: r0 * 1.08 + e * 0.5, zf: r0 * 1.03 + e * 0.5, zb: r0 * 1.03 + e * 0.5 },
      { y: L.neck + 0.016, cz, rx: r0 * 1.03 + e * 0.5, zf: r0 * 0.95 + e * 0.5, zb: r0 + e * 0.5 },
    ];
    add(cylindricalUV(loft(keys, { capTop: false, capBottom: false }), 2), swatchMat);
  };
  const trousers = (legEnd, pEase, withPelvis = true) => {
    const waistTop = L.waist + 0.005;
    // Fond de pantalon prolongé sous l'entrejambe : couvre la jonction des deux jambes
    const pelvis = shellKeys(k, L.crotch - 0.025, waistTop, pEase);
    const legs = [-1, 1].map((s) => legKeys(k, s, legEnd - dl, pEase, garment.coupe));
    const [xMin, xMax] = xRange([...pelvis, ...legs.flat()]);
    const yTop = waistTop, yBot = Math.min(...legs.map((l) => l[l.length - 1].y));
    const parts = withPelvis ? [loft(pelvis, { capTop: false, capBottom: true })] : [];
    parts.push(...legs.map((l) => loft(l.slice().reverse(), { capTop: false, capBottom: false })));
    for (const geo of parts) {
      projectFrontBack(geo, { xMin, xMax, yTop, yBot }, rect(frontL, false), backRect(false));
      add(geo, [frontMat, backMat]);
    }
  };

  switch (tpl.kind) {
    case 'haut':
    case 'veste': {
      body(shellKeys(k, val(tpl.hem) - dl, top, ease, tpl.flare || 0), Boolean(tpl.sleeves));
      if (tpl.sleeves) sleeves(tpl.sleeves, sleeveEase);
      if (tpl.collar) collar(ease);
      break;
    }
    case 'robe':
      body(shellKeys(k, val(tpl.hem) - dl, top, ease, 0.24), false);
      break;
    case 'jupe':
      body(shellKeys(k, val(tpl.hem) - dl, L.waist + 0.005, ease, 0.2), false);
      break;
    case 'bas':
      trousers(val(tpl.legEnd), ease);
      break;
    case 'combinaison':
      body(shellKeys(k, L.crotch + 0.032, top, ease), true);
      sleeves('longues', sleeveEase);
      trousers(L.ankle - 0.002, ease - 0.002, true);
      break;
    case 'costume':
      body(shellKeys(k, L.crotch - 0.018 - dl, top, ease, 0.02), true);
      sleeves('longues', sleeveEase);
      collar(ease);
      trousers(L.ankle - 0.002, ease - 0.016);
      break;
    case 'chaussures': {
      // Photo de profil projetée sur le côté de chaque chaussure (miroir pour le pied droit)
      const L0 = frontL;
      for (const s of [-1, 1]) {
        const f = k.feet[s];
        const rx = f.rx + 0.009, rz = f.rz + 0.016, ry = Math.max(0.03, f.h * 0.78);
        const upper = ellipsoid(rx, ry, rz);
        upper.translate(f.cx, ry * 0.85, f.cz);
        const p = upper.attributes.position;
        const uv = new Float32Array(p.count * 2);
        for (let i = 0; i < p.count; i++) {
          let fz = (p.getZ(i) - (f.cz - rz)) / (2 * rz);
          if (s > 0) fz = 1 - fz;
          const fy = (ry * 1.85 - p.getY(i)) / (ry * 1.85);
          uv[i * 2] = lerp(L0.box.x0, L0.box.x1, THREE.MathUtils.clamp(fz, 0, 1));
          uv[i * 2 + 1] = 1 - lerp(L0.box.y0, L0.box.y0 + (L0.box.y1 - L0.box.y0) * 0.55, THREE.MathUtils.clamp(fy, 0, 1));
        }
        upper.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
        add(upper, fabricMat(frontTex, { roughness: 0.55, side: THREE.FrontSide }));
        const sole = ellipsoid(rx + 0.002, 0.008, rz + 0.003);
        sole.translate(f.cx, 0.006, f.cz);
        add(sole, new THREE.MeshStandardMaterial({ color: '#ECEAE5', roughness: 0.7 }));
      }
      break;
    }
    case 'echarpe': {
      const ring = new THREE.TorusGeometry(0.052, 0.02, 24, 64);
      ring.rotateX(Math.PI / 2);
      ring.scale(1, 1.4, 0.95);
      ring.scale(k.neckR / 0.036, 1, k.neckR / 0.036);
      ring.translate(0, L.neck - 0.024, (k.neckCz || 0) + 0.004);
      add(cylindricalUV(ring, 3), swatchMat);
      for (const [cx, len] of [[-0.03, 0.2], [0.035, 0.16]]) {
        const y0 = L.neck - 0.036, chest = torsoAt(k.torso, L.shoulder - 0.06);
        const zc = (chest.cz || 0) + chest.zf + ease + 0.01;
        const tail = loft([
          { y: y0 - len, cx, cz: zc, rx: 0.03, zf: 0.007, zb: 0.007 },
          { y: y0 - len / 2, cx, cz: zc - 0.002, rx: 0.031, zf: 0.008, zb: 0.008 },
          { y: y0, cx: cx * 0.8, cz: zc - 0.013, rx: 0.028, zf: 0.01, zb: 0.01 },
        ]);
        add(cylindricalUV(tail, 1), swatchMat);
      }
      break;
    }
    case 'bonnet': {
      const cap = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.52);
      const hd = k.head;
      cap.scale(hd.rx * 1.09, hd.ry * 1.1, hd.rz * 1.09);
      cap.rotateX(-0.12);
      cap.translate(hd.cx, hd.cy + hd.ry * 0.1, hd.cz);
      add(cylindricalUV(cap, 3), swatchMat);
      break;
    }
    case 'ceinture': {
      const keys = shellKeys(k, L.waist - 0.01, L.waist + 0.008, 0.012 + (adjust.ampleur || 0));
      add(cylindricalUV(loft(keys, { capTop: false, capBottom: false }), 6), swatchMat);
      break;
    }
    default:
      return null;
  }

  group.userData = { garmentId: garment.id, kind: tpl.kind };
  return group;
}

export function disposeGroup(group) {
  group.traverse((o) => {
    o.geometry?.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    mats.forEach((m) => { m.map?.dispose(); m.dispose(); });
  });
}
