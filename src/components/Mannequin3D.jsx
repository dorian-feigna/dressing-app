// Cabine d'essayage 3D (Three.js, rendu local et gratuit).
//
// Mannequin de vitrine généré procéduralement : chaque partie du corps est un « loft » de sections
// elliptiques interpolées (spline de Catmull-Rom) → surfaces continues et lisses, sans primitives
// géométriques visibles. La morphologie (taille, carrure, tour de taille, hanches) modifie directement
// les sections. Les vêtements sont des surfaces texturées (photos détourées) bombées pour épouser le corps,
// éclairées comme la scène et projetant leur ombre sur le mannequin : rendu « fausse 3D » crédible
// en vue de face, d'où une rotation limitée à ±35°.

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const BASE_H = 1.78; // hauteur de référence (m)

export const FINITIONS = [
  { id: 'albatre', label: 'Albâtre', color: '#ECEAE6' },
  { id: 'pierre', label: 'Pierre', color: '#C9C6C0' },
  { id: 'sable', label: 'Sable', color: '#D9C7AE' },
  { id: 'noyer', label: 'Noyer', color: '#8A6A50' },
  { id: 'graphite', label: 'Graphite', color: '#4A4A4E' },
];

// ------------------------------------------------------------------ géométrie
/** Interpolation de Catmull-Rom d'un tableau de valeurs (t ∈ [0, n-1]). */
function catmull(vals, t) {
  const i = Math.min(vals.length - 2, Math.max(0, Math.floor(t)));
  const u = t - i;
  const p0 = vals[Math.max(0, i - 1)], p1 = vals[i], p2 = vals[i + 1], p3 = vals[Math.min(vals.length - 1, i + 2)];
  return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u + (-p0 + 3 * p1 - 3 * p2 + p3) * u * u * u);
}

/**
 * Surface lissée passant par des sections elliptiques horizontales.
 * keys : [{ y, rx, zf, zb, cx = 0, cz = 0 }] (zf / zb : profondeur avant / arrière, corps asymétrique)
 */
function loft(keys, { seg = 56, sub = 10, capTop = true, capBottom = true } = {}) {
  const fields = ['y', 'rx', 'zf', 'zb', 'cx', 'cz'];
  const cols = Object.fromEntries(fields.map((f) => [f, keys.map((k) => k[f] ?? 0)]));
  const rows = [];
  const n = (keys.length - 1) * sub;
  for (let s = 0; s <= n; s++) {
    const t = s / sub;
    rows.push(Object.fromEntries(fields.map((f) => [f, catmull(cols[f], t)])));
  }
  const pos = [], idx = [];
  for (const r of rows) {
    for (let j = 0; j <= seg; j++) {
      const a = -Math.PI / 2 + (j / seg) * Math.PI * 2; // couture à l'arrière
      const sz = Math.sin(a);
      pos.push(r.cx + r.rx * Math.cos(a), r.y, r.cz + (sz > 0 ? r.zf : r.zb) * sz);
    }
  }
  const W = seg + 1;
  for (let i = 0; i < rows.length - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * W + j, b = a + 1, c = a + W, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const cap = (rowI, up) => {
    const r = rows[rowI];
    const center = pos.length / 3;
    pos.push(r.cx, r.y + (up ? 0.002 : -0.002), r.cz);
    for (let j = 0; j < seg; j++) {
      const a = rowI * W + j, b = a + 1;
      if (up) idx.push(a, b, center); else idx.push(b, a, center);
    }
  };
  if (capBottom) cap(0, false);
  if (capTop) cap(rows.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Sections du corps (fractions de la hauteur), modulées par la morphologie. */
function bodyKeys({ epaules: e = 1, tour_taille: w = 1, hanches: h = 1 }) {
  const torso = [
    { y: 0.468, rx: 0.100 * h, zf: 0.066, zb: 0.074 },
    { y: 0.500, rx: 0.117 * h, zf: 0.072, zb: 0.084 },
    { y: 0.535, rx: 0.121 * h, zf: 0.069, zb: 0.083 },
    { y: 0.580, rx: 0.111 * (h + w) / 2, zf: 0.064, zb: 0.068 },
    { y: 0.622, rx: 0.099 * w, zf: 0.061, zb: 0.058 },
    { y: 0.668, rx: 0.106 * (w + e) / 2, zf: 0.069, zb: 0.060 },
    { y: 0.720, rx: 0.117 * e, zf: 0.077, zb: 0.066 },
    { y: 0.770, rx: 0.124 * e, zf: 0.069, zb: 0.064 },
    { y: 0.803, rx: 0.127 * e, zf: 0.054, zb: 0.055 },
    { y: 0.822, rx: 0.106 * e, zf: 0.045, zb: 0.046 },
    { y: 0.836, rx: 0.058, zf: 0.040, zb: 0.040 },
    { y: 0.846, rx: 0.036, zf: 0.035, zb: 0.035 },
  ];
  const neck = [
    { y: 0.835, rx: 0.036, zf: 0.034, zb: 0.036, cz: -0.002 },
    { y: 0.860, rx: 0.032, zf: 0.031, zb: 0.032, cz: 0.000 },
    { y: 0.886, rx: 0.030, zf: 0.029, zb: 0.030, cz: 0.004 },
  ];
  const leg = (s) => [
    { y: 0.505, cx: s * 0.058 * h, rx: 0.064 * h, zf: 0.068, zb: 0.072 },
    { y: 0.450, cx: s * 0.061 * h, rx: 0.061 * h, zf: 0.064, zb: 0.067 },
    { y: 0.380, cx: s * 0.058 * h, rx: 0.052, zf: 0.054, zb: 0.056 },
    { y: 0.300, cx: s * 0.052, rx: 0.039, zf: 0.040, zb: 0.040 },
    { y: 0.250, cx: s * 0.050, rx: 0.041, zf: 0.040, zb: 0.050 },
    { y: 0.175, cx: s * 0.048, rx: 0.034, zf: 0.033, zb: 0.040 },
    { y: 0.070, cx: s * 0.046, rx: 0.022, zf: 0.023, zb: 0.025 },
    { y: 0.035, cx: s * 0.046, rx: 0.021, zf: 0.022, zb: 0.024 },
  ];
  const sx = 0.127 * e;
  const arm = (s) => [
    { y: 0.822, cx: s * (sx - 0.006), rx: 0.036, zf: 0.040, zb: 0.040 },
    { y: 0.790, cx: s * (sx + 0.010), rx: 0.035, zf: 0.036, zb: 0.036 },
    { y: 0.700, cx: s * (sx + 0.022), rx: 0.030, zf: 0.031, zb: 0.031, cz: 0.002 },
    { y: 0.625, cx: s * (sx + 0.030), rx: 0.024, zf: 0.025, zb: 0.025, cz: 0.008 },
    { y: 0.560, cx: s * (sx + 0.036), rx: 0.026, zf: 0.026, zb: 0.026, cz: 0.016 },
    { y: 0.470, cx: s * (sx + 0.042), rx: 0.018, zf: 0.020, zb: 0.020, cz: 0.024 },
  ];
  return { torso, neck, leg, arm, sx };
}

function ellipsoid(rx, ry, rz) {
  const g = new THREE.SphereGeometry(1, 48, 32);
  g.scale(rx, ry, rz);
  return g;
}

/** Construit le mannequin (groupe à l'échelle de la taille choisie). */
export function buildMannequin(morpho, color) {
  const k = bodyKeys(morpho);
  const mat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.48, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.45, sheen: 0.2 });
  const group = new THREE.Group();
  const add = (geo) => { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; };

  add(loft(k.torso));
  add(loft(k.neck, { capTop: false, capBottom: false }));
  const head = add(ellipsoid(0.054, 0.072, 0.063));
  head.position.set(0, 0.928, 0.008);
  head.rotation.x = -0.12;
  for (const s of [-1, 1]) {
    add(loft(k.leg(s)));
    add(loft(k.arm(s)));
    const hand = add(ellipsoid(0.017, 0.044, 0.027));
    hand.position.set(s * (k.sx + 0.044), 0.43, 0.026);
    hand.rotation.z = s * 0.06;
    const foot = add(ellipsoid(0.03, 0.022, 0.068));
    foot.position.set(s * 0.047, 0.022, 0.03);
  }
  // Socle discret
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.012, 64), new THREE.MeshPhysicalMaterial({ color: '#E2E0DC', roughness: 0.35, clearcoat: 0.6 }));
  base.position.y = -0.006;
  base.receiveShadow = true;
  group.add(base);

  const s = Math.min(1.08, Math.max(0.9, morpho.taille / 178));
  group.scale.setScalar(BASE_H * s);
  group.userData = { sx: k.sx, scale: BASE_H * s };
  return group;
}

// ------------------------------------------------------------------ vêtements
const SLOTS = {
  'Vestes & Manteaux': { top: 0.848, w: (m) => 0.127 * (m.epaules || 1) * 2 * 1.78, bulge: 0.3, z: 0.1, order: 4 },
  'Hauts': { top: 0.842, w: (m) => 0.127 * (m.epaules || 1) * 2 * 1.58, bulge: 0.28, z: 0.088, order: 3 },
  'Ensembles': { top: 0.842, w: (m) => 0.127 * (m.epaules || 1) * 2 * 1.6, bulge: 0.28, z: 0.088, order: 3 },
  'Bas': { top: 0.632, w: (m) => 0.121 * (m.hanches || 1) * 2 * 1.42, bulge: 0.22, z: 0.08, order: 2 },
  'Chaussures': { top: 0.062, w: () => 0.2, bulge: 0.08, z: 0.1, order: 1 },
  'Accessoires': { top: 0.872, w: () => 0.15, bulge: 0.15, z: 0.105, order: 5 },
};

/** Surface bombée (paraboloïde léger) : le vêtement « enveloppe » le corps et capte la lumière. */
function bentPlane(w, h, bulge) {
  const g = new THREE.PlaneGeometry(w, h, 48, 24);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) / (w / 2), y = p.getY(i) / (h / 2);
    p.setZ(i, w * bulge * (1 - x * x) * 0.5 + w * bulge * 0.18 * (1 - y * y));
  }
  g.computeVertexNormals();
  return g;
}

async function garmentMesh(garment, url, morpho, adjust = {}, cache) {
  // Textures mises en cache : un réglage de position ne recharge pas l'image
  let tex = cache.get(url);
  if (!tex) {
    tex = await new THREE.TextureLoader().loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    cache.set(url, tex);
  }
  const slot = SLOTS[garment.categorie] || { top: 0.6, w: () => 0.25, bulge: 0.1, z: 0.1, order: 6 };
  const w = slot.w(morpho) * (adjust.scale || 1);
  const h = w * (tex.image.height / tex.image.width);
  const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 });
  const mesh = new THREE.Mesh(bentPlane(w, h, slot.bulge), mat);
  mesh.castShadow = true;
  mesh.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tex, alphaTest: 0.35 });
  // Le sommet du bombé (centre du vêtement) affleure l'avant du corps ; les bords reculent et l'enveloppent
  const crown = w * slot.bulge * 0.5 + w * slot.bulge * 0.18;
  mesh.position.set(adjust.dx || 0, slot.top + (adjust.dy || 0) - h / 2, slot.z + slot.order * 0.004 - crown);
  mesh.renderOrder = slot.order;
  mesh.userData.garmentId = garment.id;
  return mesh;
}

// ------------------------------------------------------------------ composant
export const Mannequin3D = forwardRef(function Mannequin3D({ morpho, finition = FINITIONS[0].color, pieces = [], adjustments = {}, getImageUrl, className }, ref) {
  const hostRef = useRef(null);
  const three = useRef(null);

  // Initialisation de la scène (une fois)
  useEffect(() => {
    const host = hostRef.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.32;

    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    camera.position.set(0.35, 1.05, 4.6);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.95, 0);
    controls.enablePan = false;
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 2.2;
    controls.maxDistance = 6.5;
    controls.minAzimuthAngle = -0.6;
    controls.maxAzimuthAngle = 0.6;
    controls.minPolarAngle = 1.2;
    controls.maxPolarAngle = 1.75;
    controls.update();

    // Éclairage studio : principale douce, débouchage, contre-jour
    // Lumière principale latérale : révèle le modelé du mannequin et le bombé des vêtements
    const key = new THREE.DirectionalLight('#fffaf3', 2.9);
    key.position.set(3.4, 3.9, 2.6);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -1.2; key.shadow.camera.right = 1.2; key.shadow.camera.top = 2.4; key.shadow.camera.bottom = -0.3;
    key.shadow.radius = 6;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key);
    const fill = new THREE.DirectionalLight('#dfe6f0', 0.45);
    fill.position.set(-3, 2, 2);
    scene.add(fill);
    const rim = new THREE.DirectionalLight('#ffffff', 1.1);
    rim.position.set(-1.5, 3, -3);
    scene.add(rim);

    const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 64), new THREE.ShadowMaterial({ opacity: 0.14 }));
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);

    const root = new THREE.Group();
    scene.add(root);

    const resize = () => {
      const { width, height } = host.getBoundingClientRect();
      if (!width || !height) return;
      renderer.setSize(width, height, false);
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    let raf;
    const loop = () => { controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
    loop();

    three.current = { renderer, scene, camera, controls, root, body: null, garments: new THREE.Group(), texCache: new Map() };
    root.add(three.current.garments);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
      three.current.texCache.forEach((tx) => tx.dispose());
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // Corps : reconstruit quand la morphologie ou la finition change
  useEffect(() => {
    const t = three.current;
    if (!t) return;
    if (t.body) { t.root.remove(t.body); t.body.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
    t.body = buildMannequin(morpho, finition);
    t.root.add(t.body);
    t.garments.scale.setScalar(t.body.userData.scale);
    t.controls.target.set(0, 0.53 * t.body.userData.scale, 0);
  }, [morpho, finition]);

  // Vêtements : rechargés quand les pièces, leurs réglages ou la morphologie changent
  useEffect(() => {
    let alive = true;
    const t = three.current;
    if (!t) return undefined;
    (async () => {
      const meshes = [];
      for (const g of pieces) {
        const url = await getImageUrl(g.image_path);
        if (url) meshes.push(await garmentMesh(g, url, morpho, adjustments[g.id], t.texCache));
      }
      const drop = (m) => { m.geometry.dispose(); m.material.dispose(); m.customDepthMaterial?.dispose(); };
      if (!alive) { meshes.forEach(drop); return; }
      t.garments.children.slice().forEach((m) => { t.garments.remove(m); drop(m); });
      meshes.forEach((m) => t.garments.add(m));
    })();
    return () => { alive = false; };
  }, [pieces, adjustments, morpho, getImageUrl]);

  useImperativeHandle(ref, () => ({
    /** Capture PNG de la vue actuelle (haute définition). */
    exportPNG: () => new Promise((resolve) => {
      const t = three.current;
      t.renderer.render(t.scene, t.camera);
      t.renderer.domElement.toBlob(resolve, 'image/png');
    }),
    resetView: () => {
      const t = three.current;
      t.camera.position.set(0.35, 1.05, 4.6);
      t.controls.update();
    },
  }), []);

  return <div ref={hostRef} className={className} style={{ touchAction: 'none' }} />;
});

export default Mannequin3D;
