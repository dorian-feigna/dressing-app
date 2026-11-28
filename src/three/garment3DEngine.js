// Moteur de rendu 3D des vêtements — 100 % local (Three.js), sans API ni service externe.
//
//  • Géométrie : hauts et vestes sculptés par garmentGeometryBuilder (aisance selon la coupe, couches,
//    épaules tombantes, tombé et plis selon la rigidité de la matière, manches fuselées, sous-maillages
//    de col / fermeture / poignets / ourlet) ; bas, robes, ensembles et ceinture moulés par molded.js.
//  • Matière : fabricTextureExtractor échantillonne une zone homogène du tissu sur la photo détourée et
//    produit une tuile sans couture + carte normale propres à la matière. AUCUNE photo entière n'est
//    projetée ni répétée sur le maillage : toutes les pièces utilisent la tuile de tissu, à l'échelle réelle.
//  • Rendu : MeshPhysicalMaterial (sheen / sheenRoughness = velouté du textile), double face, décalage de
//    profondeur par couche (polygonOffset) contre le z-fighting entre un haut, une maille et une veste.

import * as THREE from 'three';
import { ellipsoid, loft } from './geometry.js';
import { buildMolded } from './molded.js';
import { radiusAt, sectionAt } from './polar.js';
import { buildUpperGarment, garmentSpec, layerOf, physicalUV } from './garmentGeometryBuilder.js';
export { outfitUnderEases } from './garmentGeometryBuilder.js';
import { extractFabric, fabricKind } from './fabricTextureExtractor.js';
import { FORMES_PAR_ID, formeDe } from '../data/formes.js';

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

// ------------------------------------------------------------------ matières
/** Matière extraite, mise en cache par photo (une même pièce reconstruite à chaque réglage). */
const fabricCache = new WeakMap();
function fabricFor(garment, images) {
  const kind = fabricKind(garment);
  const key = `${kind}|${images.back?.src || ''}|${garment.code_hex || ''}`;
  let byImg = fabricCache.get(images.front);
  if (!byImg) { byImg = new Map(); fabricCache.set(images.front, byImg); }
  if (!byImg.has(key)) byImg.set(key, extractFabric(images.front, images.back || null, kind, garment.code_hex));
  return byImg.get(key);
}

function tileTexture(source, srgb) {
  const t = new THREE.CanvasTexture(source);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; // tuile sans couture uniquement (jamais une photo entière)
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * Jeu de matériaux d'une pièce : tissu principal, bord-côtes, ourlets / pattes (même tissu, un ton plus
 * sombre), fermeture éclair, boutons.
 */
function materialsFor(fabric, layer) {
  const p = fabric.params;
  const map = tileTexture(fabric.albedo, true), normalMap = tileTexture(fabric.normal, false);
  const ribMap = tileTexture(fabric.ribAlbedo, true), ribNormal = tileTexture(fabric.ribNormal, false);
  const sheenColor = new THREE.Color(fabric.color).lerp(new THREE.Color('#ffffff'), 0.35);
  const common = {
    side: THREE.DoubleSide,
    metalness: 0,
    sheen: p.sheen,
    sheenRoughness: p.sheenRoughness,
    sheenColor,
    polygonOffset: true,
    polygonOffsetFactor: -layer, // une couche extérieure passe devant une couche intérieure proche
    polygonOffsetUnits: -layer * 2,
  };
  const n = new THREE.Vector2(p.normal * 0.6, p.normal * 0.6); // relief discret : lisible de près, sans moiré de loin
  return {
    shell: new THREE.MeshPhysicalMaterial({ ...common, map, normalMap, normalScale: n, roughness: p.roughness, clearcoat: p.clearcoat || 0, clearcoatRoughness: 0.6 }),
    rib: new THREE.MeshPhysicalMaterial({ ...common, map: ribMap, normalMap: ribNormal, normalScale: new THREE.Vector2(0.7, 0.7), roughness: Math.min(1, p.roughness + 0.05) }),
    hem: new THREE.MeshPhysicalMaterial({ ...common, map, normalMap, normalScale: n, roughness: p.roughness, color: '#E2E2E2' }),
    trim: new THREE.MeshPhysicalMaterial({ ...common, color: new THREE.Color(fabric.color).multiplyScalar(0.55), roughness: 0.35, metalness: 0.6, sheen: 0 }),
    button: new THREE.MeshPhysicalMaterial({ ...common, side: THREE.FrontSide, color: new THREE.Color(fabric.color).multiplyScalar(0.7), roughness: 0.3, clearcoat: 0.8, sheen: 0 }),
    tileM: p.tileM,
  };
}

// ------------------------------------------------------------------ construction
/**
 * Construit le vêtement 3D.
 * @param garment fiche du vêtement (catégorie, forme, coupe, matière, détails 3D…)
 * @param images  { front: HTMLImageElement (photo détourée), back?: HTMLImageElement }
 * @param k       corps mesuré (three/body.js → morphBody().keys)
 * @param adjust  { ampleur = 0, longueur = 0 } (fractions de la hauteur)
 * @param ctx     { underEaseU } aisance des couches portées dessous (outfitUnderEases)
 * @returns THREE.Group | null (accessoire sans représentation 3D)
 */
export function buildGarment3D(garment, images, k, adjust = {}, ctx = {}) {
  const tpl = templateFor(garment);
  if (!tpl || !images.front) return null;
  const layer = layerOf(garment);
  const fabric = fabricFor(garment, images);
  const mats = materialsFor(fabric, layer);
  const group = new THREE.Group();
  const add = (geo, mat, name = '') => {
    physicalUV(geo, mats.tileM);
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.castShadow = true;
    m.receiveShadow = true;
    m.renderOrder = layer;
    group.add(m);
    return m;
  };
  const L = k.L;
  const upper = garment.categorie === 'Hauts' || garment.categorie === 'Vestes & Manteaux';

  if (upper) {
    for (const { geo, part, name } of buildUpperGarment(k, garmentSpec(garment), adjust, ctx)) add(geo, mats[part] || mats.shell, name);
  } else if (['forme', 'robe', 'combinaison', 'costume', 'ceinture'].includes(tpl.kind)) {
    // Bas et pièces entières : moulage existant, habillé de la tuile de tissu (aucune projection de photo)
    buildMolded({
      k, kind: tpl.kind, forme: tpl.forme, tpl, coupe: garment.coupe, adjust,
      add: (geo, mat) => add(geo, Array.isArray(mat) ? mats.shell : mat),
      frontBack: () => mats.shell,
      swatchMat: mats.shell, ribMat: mats.rib, pocketMat: mats.hem,
      cyl: (geo) => geo,
    });
  } else if (tpl.kind === 'chaussures') {
    for (const s of [-1, 1]) {
      const f = k.feet[s];
      const rx = f.rx + 0.009, rz = f.rz + 0.016, ry = Math.max(0.03, f.h * 0.78);
      const upperGeo = ellipsoid(rx, ry, rz);
      upperGeo.translate(f.cx, ry * 0.85, f.cz);
      add(upperGeo, mats.shell, 'tige');
      const sole = ellipsoid(rx + 0.002, 0.008, rz + 0.003);
      sole.translate(f.cx, 0.006, f.cz);
      const soleMesh = add(sole, new THREE.MeshStandardMaterial({ color: '#ECEAE5', roughness: 0.7 }), 'semelle');
      soleMesh.renderOrder = layer;
    }
  } else if (tpl.kind === 'echarpe') {
    const neck = sectionAt(k.polar.cou, L.neck - 0.02);
    const ring = new THREE.TorusGeometry(0.052, 0.02, 24, 64);
    ring.rotateX(Math.PI / 2);
    ring.scale(1, 1.4, 0.95);
    ring.scale(k.neckR / 0.036, 1, k.neckR / 0.036);
    ring.translate(0, L.neck - 0.024, neck.cz + 0.004);
    add(ring, mats.shell, 'tour de cou');
    const chest = sectionAt(k.polar.tronc, L.shoulder - 0.06);
    const zc = chest.cz + radiusAt(chest.r, Math.PI / 2) + 0.03;
    for (const [cx, len] of [[-0.03, 0.2], [0.035, 0.16]]) {
      const y0 = L.neck - 0.036;
      const tail = loft([
        { y: y0 - len, cx, cz: zc, rx: 0.03, zf: 0.007, zb: 0.007 },
        { y: y0 - len / 2, cx, cz: zc - 0.002, rx: 0.031, zf: 0.008, zb: 0.008 },
        { y: y0, cx: cx * 0.8, cz: zc - 0.013, rx: 0.028, zf: 0.01, zb: 0.01 },
      ]);
      add(tail, mats.shell, 'pan');
    }
  } else if (tpl.kind === 'bonnet') {
    const cap = new THREE.SphereGeometry(1, 48, 24, 0, Math.PI * 2, 0, Math.PI * 0.52);
    const hd = k.head;
    cap.scale(hd.rx * 1.09, hd.ry * 1.1, hd.rz * 1.09);
    cap.rotateX(-0.12);
    cap.translate(hd.cx, hd.cy + hd.ry * 0.1, hd.cz);
    add(cap, mats.rib, 'bonnet');
  } else {
    return null;
  }

  group.userData = { garmentId: garment.id, kind: tpl.kind, layer, fabric: fabric.kind, color: fabric.color };
  return group;
}

export function disposeGroup(group) {
  const done = new Set();
  group.traverse((o) => {
    o.geometry?.dispose();
    const list = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of list) {
      if (done.has(m)) continue;
      done.add(m);
      for (const key of ['map', 'normalMap']) m[key]?.dispose();
      m.dispose();
    }
  });
}
