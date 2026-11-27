// Prépare les corps 3D : models-src/*.glb (sources, non publiées) → public/models/*.bin (compact, déjà posé).
// Lancé automatiquement avant chaque build (npm run build) et manuellement par : npm run models
// Pose et mesures : src/three/bodyPrepare.js — format : src/three/bodyCodec.js.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { prepareBody } from '../src/three/bodyPrepare.js';
import { encodeBody } from '../src/three/bodyCodec.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Les modèles n'ont pas de texture : on neutralise les avertissements d'images inutiles en Node
const warn = console.warn; console.warn = () => {};

for (const sexe of ['homme', 'femme']) {
  const src = readFileSync(join(root, 'models-src', `${sexe}.glb`));
  const gltf = await new Promise((resolve, reject) =>
    new GLTFLoader().parse(src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength), '', resolve, reject));
  const model = prepareBody(gltf.scene);
  const bin = encodeBody(model);
  writeFileSync(join(root, 'public', 'models', `${sexe}.bin`), bin);
  warn.call(console, `✓ ${sexe}.bin — ${model.parts.length} sommets, ${(bin.length / 1024).toFixed(0)} Ko (source ${(src.length / 1024).toFixed(0)} Ko), bras à ${model.anglesBras.bras}° de l'horizontale, rapproché de ${model.anglesBras.rapprochement} % de la taille, avant-bras ouvert de ${model.anglesBras.avantBras}°`);
}
console.warn = warn;
