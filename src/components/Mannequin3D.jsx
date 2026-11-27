// Cabine d'essayage 3D (Three.js, rendu local et gratuit).
//
// Mannequin de vitrine procédural (three/body.js) habillé de patrons 3D de vêtements (three/garments3d.js)
// texturés avec les photos de face et de dos : vraie 3D, rotation libre à 360°, rotation automatique en option.

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BASE_H, bodyKeys, buildMannequin } from '../three/body.js';
import { loadBodyModel, morphBody } from '../three/glbBody.js';
import { buildGarment3D, disposeGroup } from '../three/garments3d.js';

function loadImg(url) {
  return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = url; });
}

export const FINITIONS = [
  { id: 'albatre', label: 'Albâtre', color: '#ECEAE6' },
  { id: 'pierre', label: 'Pierre', color: '#C9C6C0' },
  { id: 'sable', label: 'Sable', color: '#D9C7AE' },
  { id: 'noyer', label: 'Noyer', color: '#8A6A50' },
  { id: 'graphite', label: 'Graphite', color: '#4A4A4E' },
];

// ------------------------------------------------------------------ composant
export const Mannequin3D = forwardRef(function Mannequin3D({ morpho, sexe = 'neutre', finition = FINITIONS[0].color, pieces = [], adjustments = {}, getImageUrl, autoRotate = false, className, onError }, ref) {
  const [bodyVersion, setBodyVersion] = useState(0);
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
    renderer.shadowMap.type = THREE.PCFShadowMap;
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
    controls.autoRotateSpeed = 1.6;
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

    three.current = { renderer, scene, camera, controls, root, body: null, garments: new THREE.Group(), imgCache: new Map() };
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

  // Corps : reconstruit quand la morphologie ou la finition change
  // Corps : mannequin procédural (neutre) ou modèle réaliste homme / femme, reconstruit à chaque
  // changement de morphologie ; ses mesures (t.keys) servent à ajuster les vêtements.
  useEffect(() => {
    let alive = true;
    const t = three.current;
    if (!t) return undefined;
    (async () => {
      let body, keys;
      const scale = BASE_H * Math.min(1.08, Math.max(0.9, morpho.taille / 178));
      if (sexe === 'homme' || sexe === 'femme') {
        try {
          const model = await loadBodyModel(`${import.meta.env.BASE_URL}models/${sexe}.glb`);
          const res = morphBody(model, morpho);
          const mat = new THREE.MeshPhysicalMaterial({ color: finition, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.5, sheen: 0.2 });
          const mesh = new THREE.Mesh(res.geometry, mat);
          mesh.castShadow = true; mesh.receiveShadow = true;
          body = new THREE.Group();
          body.add(mesh);
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.012, 64), new THREE.MeshPhysicalMaterial({ color: '#E2E0DC', roughness: 0.35, clearcoat: 0.6 }));
          base.position.y = -0.006; base.receiveShadow = true;
          body.add(base);
          body.scale.setScalar(scale);
          keys = res.keys;
        } catch (e) {
          onError?.(`Modèle 3D ${sexe} indisponible (${e.message}) : mannequin neutre utilisé.`);
        }
      }
      if (!body) {
        body = buildMannequin(morpho, finition);
        keys = bodyKeys(morpho);
      }
      if (!alive) return;
      if (t.body) { t.root.remove(t.body); t.body.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); }
      t.body = body;
      t.keys = keys;
      t.root.add(body);
      t.garments.scale.setScalar(scale);
      t.controls.target.set(0, 0.53 * scale, 0);
      setBodyVersion((v) => v + 1);
    })();
    return () => { alive = false; };
  }, [morpho, finition, sexe]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (three.current) three.current.controls.autoRotate = autoRotate; }, [autoRotate]);

  // Vêtements : patrons reconstruits quand les pièces, leurs réglages ou la morphologie changent
  useEffect(() => {
    let alive = true;
    const t = three.current;
    if (!t || !t.keys) return undefined;
    (async () => {
      const groups = [];
      for (const g of pieces) {
        try {
          const [fu, bu] = await Promise.all([getImageUrl(g.image_path), g.image_dos_path ? getImageUrl(g.image_dos_path) : null]);
          if (!fu) continue;
          const front = t.imgCache.get(fu) || await loadImg(fu);
          t.imgCache.set(fu, front);
          let back = null;
          if (bu) { back = t.imgCache.get(bu) || await loadImg(bu); t.imgCache.set(bu, back); }
          const grp = buildGarment3D(g, { front, back }, t.keys, adjustments[g.id]);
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
  }), []);

  return <div ref={hostRef} className={className} style={{ touchAction: 'none' }} />;
});

export default Mannequin3D;
