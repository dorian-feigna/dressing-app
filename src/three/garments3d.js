// Vêtements 3D — vraie 3D orientable à 360°, sans IA ni service externe.
//
// Principe : chaque vêtement est MOULÉ sur le corps du mannequin (three/molded.js) à partir des sections
// réelles du corps déformé + une aisance propre à sa forme de base (data/formes.js pour les hauts et les bas).
// Il suit donc exactement le sexe et la morphologie choisis. Habillage :
//  • devant : photo de face projetée (zone du buste détectée automatiquement) ;
//  • dos    : photo de dos projetée en miroir (ou échantillon de tissu si aucune photo de dos) ;
//  • manches, cols, bord-côtes, accessoires : échantillon de tissu répété.
// Les faces sont réparties en deux groupes (devant / dos) selon l'orientation de leur normale.

import * as THREE from 'three';
import { ellipsoid, loft } from './geometry.js';
import { analyzeLayout, makeSwatch } from './textureLayout.js';
import { buildMolded } from './molded.js';
import { radiusAt, sectionAt } from './polar.js';
import { FORMES_PAR_ID, formeDe } from '../data/formes.js';

const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Type de vêtement 3D. Hauts et bas : forme de base du catalogue (enregistrée ou déduite).
 * Autres catégories : patron générique (veste, robe, ensemble, chaussures, accessoires).
 */
export function templateFor(g) {
  const sc = (g.sous_categorie || '').toLowerCase();
  switch (g.categorie) {
    case 'Hauts':
    case 'Bas': {
      const forme = FORMES_PAR_ID[formeDe(g)];
      return forme ? { kind: 'forme', forme } : null;
    }
    case 'Vestes & Manteaux': {
      const long = /manteau|trench|parka/.test(sc);
      return { kind: 'veste', hem: long ? (L) => L.knee : (L) => L.crotch - 0.018, long, puff: /doudoune/.test(sc) ? 0.03 : 0, flare: long ? 0.08 : 0.02 };
    }
    case 'Ensembles':
      if (/combinaison/.test(sc)) return { kind: 'combinaison' };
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

// ------------------------------------------------------------------ habillage (UV)
/**
 * Projection plane devant / dos : uv (canal 0) pour la face, uv1 (canal 1) pour le dos (miroir horizontal),
 * puis répartition des triangles en deux groupes selon l'orientation de leur normale.
 */
export function projectFrontBack(geo, { xMin, xMax, yTop, yBot }, front, back) {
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
export function cylindricalUV(geo, repeat = 3) {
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
 * @param garment fiche du vêtement (forme, coupe, catégorie…)
 * @param images  { front: HTMLImageElement, back?: HTMLImageElement }
 * @param k       corps mesuré (three/body.js → morphBody().keys : k.polar, k.L, k.feet, k.head)
 * @param adjust  { ampleur = 0, longueur = 0 } (fractions de la hauteur)
 * @returns THREE.Group | null (accessoire sans représentation 3D)
 */
export function buildGarment3D(garment, images, k, adjust = {}) {
  const tpl = templateFor(garment);
  if (!tpl || !images.front) return null;
  const L = k.L;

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
  // Bord-côtes et poches : même tissu, légèrement plus sombre (relief lisible)
  const ribMat = fabricMat(swatch, { color: '#E4E4E4', roughness: 0.92 });
  const pocketMat = fabricMat(swatch, { color: '#D6D6D6' });
  const group = new THREE.Group();
  const add = (geo, mats) => { const m = new THREE.Mesh(geo, mats); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };

  // Zone de la photo utilisée : buste seul pour les hauts à manches, cadre complet sinon
  const rect = (lay, torsoOnly) => (torsoOnly
    ? { x0: lay.torso.x0, x1: lay.torso.x1, y0: lay.box.y0, y1: lay.box.y1 }
    : { x0: lay.box.x0, x1: lay.box.x1, y0: lay.box.y0, y1: lay.box.y1 });
  const backRect = (torsoOnly) => (backL ? rect(backL, torsoOnly) : { x0: 0, x1: 1, y0: 0, y1: 1 });
  /** Projection face / dos sur une pièce (cadre : sa boîte englobante ou celle de l'ensemble) */
  const frontBack = (geo, torsoOnly, box = null) => {
    let b = box;
    if (!b) { geo.computeBoundingBox(); b = geo.boundingBox; }
    projectFrontBack(geo, { xMin: b.min.x, xMax: b.max.x, yTop: b.max.y, yBot: b.min.y }, rect(frontL, torsoOnly), backRect(torsoOnly));
    return [frontMat, backMat];
  };

  switch (tpl.kind) {
    case 'forme':
    case 'veste':
    case 'robe':
    case 'combinaison':
    case 'costume':
    case 'ceinture':
      buildMolded({ k, kind: tpl.kind, forme: tpl.forme, tpl, coupe: garment.coupe, adjust, add, frontBack, swatchMat, ribMat, pocketMat, cyl: cylindricalUV });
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
      // Anneau autour du cou (rayon mesuré sur le cou) + deux pans posés sur la poitrine
      const neck = sectionAt(k.polar.cou, L.neck - 0.02);
      const ring = new THREE.TorusGeometry(0.052, 0.02, 24, 64);
      ring.rotateX(Math.PI / 2);
      ring.scale(1, 1.4, 0.95);
      ring.scale(k.neckR / 0.036, 1, k.neckR / 0.036);
      ring.translate(0, L.neck - 0.024, neck.cz + 0.004);
      add(cylindricalUV(ring, 3), swatchMat);
      const chest = sectionAt(k.polar.tronc, L.shoulder - 0.06);
      const zc = chest.cz + radiusAt(chest.r, Math.PI / 2) + 0.03;
      for (const [cx, len] of [[-0.03, 0.2], [0.035, 0.16]]) {
        const y0 = L.neck - 0.036;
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
