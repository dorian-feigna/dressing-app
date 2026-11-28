// Cabine d'essayage 3D (Three.js, rendu local et gratuit).
//
// Corps homme ou femme (three/body.js, modèles préparés hors ligne) habillé de vêtements sculptés sur sa
// morphologie (three/garment3DEngine.js), texturés par une tuile de tissu extraite de la photo.
// Éclairage studio : environnement RoomEnvironment (PMREM) + lumière directionnelle douce à ombres PCF
// adoucies. Rotation libre à 360° (OrbitControls amorti) et vues rapides Face / Profil / Dos.

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BASE_H } from '../three/geometry.js';
import { loadBody, morphBody } from '../three/body.js';
import { buildGarment3D, disposeGroup, outfitUnderEases } from '../three/garments3d.js';
import { FINITIONS } from '../data/profile.js';
import { loadImage } from '../lib/image.js';
import { Button } from './ui.jsx';

/** Azimut de caméra (rad) des vues rapides : face (devant, +z), profil (côté gauche du mannequin), dos. */
const VIEWS = { face: 0, profil: Math.PI / 2, dos: Math.PI };

// ------------------------------------------------------------------ composant
export const Mannequin3D = forwardRef(function Mannequin3D({ morpho, sexe = 'homme', finition = FINITIONS[0].color, pieces = [], adjustments = {}, getImageUrl, className }, ref) {
  const [bodyVersion, setBodyVersion] = useState(0);
  const [status, setStatus] = useState('loading'); // loading | ready | error
  const [attempt, setAttempt] = useState(0);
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

    // Vue rapide : rotation animée (ease-in-out) de l'azimut autour de la cible, distance et hauteur conservées
    const view = { anim: null };
    const sph = new THREE.Spherical();
    const offset = new THREE.Vector3();
    view.go = (theta) => {
      offset.copy(camera.position).sub(controls.target);
      sph.setFromVector3(offset);
      let to = theta;
      while (to - sph.theta > Math.PI) to -= Math.PI * 2;
      while (to - sph.theta < -Math.PI) to += Math.PI * 2;
      view.anim = { from: sph.theta, to, radius: sph.radius, phi: sph.phi, t0: performance.now(), dur: 650 };
    };
    const stepView = (now) => {
      const a = view.anim;
      if (!a) return;
      const u = Math.min(1, (now - a.t0) / a.dur);
      const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      sph.set(a.radius, a.phi, a.from + (a.to - a.from) * e);
      camera.position.setFromSpherical(sph).add(controls.target);
      if (u >= 1) view.anim = null;
    };
    controls.addEventListener('start', () => { view.anim = null; }); // l'utilisateur reprend la main

    let raf;
    const loop = (now = performance.now()) => { stepView(now); controls.update(); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
    loop();

    three.current = { renderer, scene, camera, controls, root, view, body: null, garments: new THREE.Group(), imgCache: new Map() };
    root.add(three.current.garments);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // Corps : reconstruit à chaque changement de sexe, de morphologie ou de finition ;
  // ses mesures (t.keys) servent à ajuster les vêtements.
  useEffect(() => {
    let alive = true;
    const t = three.current;
    if (!t) return undefined;
    setStatus((s) => (s === 'ready' ? s : 'loading'));
    loadBody(sexe).then((model) => {
      if (!alive) return;
      const scale = BASE_H * Math.min(1.08, Math.max(0.9, morpho.taille / 178));
      const res = morphBody(model, morpho);
      const body = new THREE.Group();
      const mesh = new THREE.Mesh(res.geometry, new THREE.MeshPhysicalMaterial({ color: finition, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.2 }));
      mesh.castShadow = true; mesh.receiveShadow = true;
      body.add(mesh);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.012, 64), new THREE.MeshPhysicalMaterial({ color: '#E2E0DC', roughness: 0.35, clearcoat: 0.6 }));
      base.position.y = -0.006; base.receiveShadow = true;
      body.add(base);
      body.scale.setScalar(scale);
      if (t.body) { t.root.remove(t.body); t.body.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
      t.body = body;
      t.keys = res.keys;
      t.root.add(body);
      t.garments.scale.setScalar(scale);
      t.controls.target.set(0, 0.53 * scale, 0);
      setStatus('ready');
      setBodyVersion((v) => v + 1);
    }).catch(() => { if (alive) setStatus('error'); });
    return () => { alive = false; };
  }, [morpho, finition, sexe, attempt]);

  // Vêtements : patrons reconstruits quand les pièces, leurs réglages ou la morphologie changent
  useEffect(() => {
    let alive = true;
    const t = three.current;
    if (!t || !t.keys) return undefined;
    (async () => {
      const groups = [];
      const under = outfitUnderEases(pieces, adjustments); // superposition sans collision
      for (const g of pieces) {
        try {
          const [fu, bu] = await Promise.all([getImageUrl(g.image_path), g.image_dos_path ? getImageUrl(g.image_dos_path) : null]);
          if (!fu) continue;
          const front = t.imgCache.get(fu) || await loadImage(fu);
          t.imgCache.set(fu, front);
          let back = null;
          if (bu) { back = t.imgCache.get(bu) || await loadImage(bu); t.imgCache.set(bu, back); }
          const grp = buildGarment3D(g, { front, back }, t.keys, adjustments[g.id], { underEaseU: under[g.id] || 0 });
          if (grp) groups.push(grp);
        } catch (e) {
          console.warn('Vêtement 3D non construit', g.id, e);
        }
      }
      if (!alive) { groups.forEach(disposeGroup); return; }
      t.garments.children.slice().forEach((grp) => { t.garments.remove(grp); disposeGroup(grp); });
      groups.forEach((grp) => t.garments.add(grp));
    })();
    return () => { alive = false; };
  }, [pieces, adjustments, bodyVersion, getImageUrl]);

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
    /** Vue rapide animée : 'face' | 'profil' | 'dos'. */
    setView: (name) => three.current?.view.go(VIEWS[name] ?? 0),
  }), []);

  return (
    <div className={className} style={{ position: 'relative' }}>
      <div ref={hostRef} className="absolute inset-0" style={{ touchAction: 'none' }} />
      {status === 'ready' && (
        <div className="absolute right-2 top-2 flex overflow-hidden rounded-dr-md border border-line bg-surface/90 text-[11px] shadow-sm">
          {[['face', 'Face'], ['profil', 'Profil'], ['dos', 'Dos']].map(([v, label], i) => (
            <button key={v} type="button" className={`px-2.5 py-1.5 hover:bg-surface-2 ${i ? 'border-l border-line' : ''}`} onClick={() => three.current?.view.go(VIEWS[v])}>{label}</button>
          ))}
        </div>
      )}
      {status !== 'ready' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
          {status === 'loading' ? <span className="text-[13px] text-muted">Chargement du mannequin…</span> : (
            <>
              <p className="max-w-xs text-[13px] text-muted">Modèle 3D indisponible : vérifie ta connexion (il est téléchargé une seule fois, puis disponible hors ligne).</p>
              <Button variant="secondary" size="sm" onClick={() => setAttempt((a) => a + 1)}>Réessayer</Button>
            </>
          )}
        </div>
      )}
    </div>
  );
});

export default Mannequin3D;
