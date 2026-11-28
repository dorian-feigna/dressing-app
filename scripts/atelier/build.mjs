#!/usr/bin/env node
// Atelier pixel art — génère les patrons indexés RLE de src/engine/sprites/ (un fichier par patron).
//
//   node scripts/atelier/build.mjs              tout régénérer (en parallèle, un processus par cœur)
//   node scripts/atelier/build.mjs tshirt jean  seulement ces fichiers
//   node scripts/atelier/build.mjs --list       liste des fichiers
//   node scripts/atelier/build.mjs --if-needed  ne régénère que si l'atelier a changé (empreinte des sources)
//
// Les patrons ne sont pas versionnés (src/engine/sprites/ est ignoré par git) : ils sont régénérés
// automatiquement avant `npm run dev`, `npm test` et `npm run build` (scripts pre* de package.json), donc
// aussi par l'intégration continue GitHub. Seules les SOURCES de l'atelier font foi.
//
// Chaque fichier exporte un objet { "<vue>|<coupe>": patron } ; un patron = { x, y, w, h, idx, mat } :
// boîte englobante dans la grille 160 × 240 + matrices ton (0–5) et matière, compressées en RLE (texte lisible,
// voir src/engine/pixelArtEngine.js → decodeRLE). Les fichiers générés ne se modifient pas à la main : on
// retouche les formes de l'atelier (body.js, garments.js) puis on relance ce script.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { bodySheet, hairSheets, beardSheet } from './body.js';
import { ACCESSORIES, BOTTOMS, COUPES, SHOES, TOPS, accessorySheet, bottomSheet, hoodSheet, shoeSheet, topSheet } from './garments.js';
import { toSprite } from './pack.js';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = join(here, '../../src/engine/sprites');
const VIEWS = ['face', 'dos'];
const COUPES_CHEVEUX = ['rase', 'court', 'boucle', 'mi-long', 'long', 'chignon'];

/** Fichiers à produire : nom → fonction qui renvoie { clé: patron }. */
const FILES = {
  corps: () => Object.fromEntries(VIEWS.map((v) => [v, toSprite(bodySheet(v))])),
  cheveux: () => {
    const out = {};
    for (const c of COUPES_CHEVEUX) for (const v of VIEWS) {
      const h = hairSheets(c, v);
      out[`${c}|${v}|avant`] = toSprite(h.front);
      if (h.back) out[`${c}|${v}|arriere`] = toSprite(h.back);
    }
    for (const b of ['moustache', 'barbe-courte', 'barbe']) out[`pilosite|${b}`] = toSprite(beardSheet(b));
    return out;
  },
  chaussures: () => {
    const out = {};
    for (const k of Object.keys(SHOES)) for (const v of VIEWS) out[`${k}|${v}`] = toSprite(shoeSheet(k, v).main);
    return out;
  },
  accessoires: () => {
    const out = {};
    for (const k of ACCESSORIES) for (const v of VIEWS) { const s = accessorySheet(k, v); if (s) out[`${k}|${v}`] = toSprite(s.main); }
    for (const c of COUPES) out[`capuche|${c}`] = toSprite(hoodSheet(c).main);
    return out;
  },
};
for (const k of Object.keys(TOPS)) FILES[`haut-${k}`] = () => {
  const out = {};
  for (const c of COUPES) for (const v of VIEWS) out[`${v}|${c}`] = toSprite(topSheet(k, v, c).main);
  return out;
};
for (const k of Object.keys(BOTTOMS)) FILES[`bas-${k}`] = () => {
  const out = {};
  for (const c of COUPES) for (const v of VIEWS) out[`${v}|${c}`] = toSprite(bottomSheet(k, v, c).main);
  return out;
};

function writeFile(name) {
  const t0 = Date.now();
  const data = FILES[name]();
  const body = Object.entries(data).map(([k, s]) => `  ${JSON.stringify(k)}: { x: ${s.x}, y: ${s.y}, w: ${s.w}, h: ${s.h},\n    idx: ${JSON.stringify(s.idx)},\n    mat: ${JSON.stringify(s.mat)} },`).join('\n');
  const src = `// Généré par scripts/atelier/build.mjs — ne pas modifier à la main (retoucher l'atelier puis relancer).\n// Patron « ${name} » : matrices indexées (ton 0–5 + matière) sur la grille 160 × 240, compressées en RLE.\nexport default {\n${body}\n};\n`;
  writeFileSync(join(OUT, `${name}.js`), src);
  console.log(`${name.padEnd(24)} ${String(Object.keys(data).length).padStart(3)} patrons  ${(src.length / 1024).toFixed(0).padStart(4)} Ko  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

/** Empreinte des sources qui déterminent les patrons (atelier + repères + encodeur RLE). */
function sourcesHash() {
  const h = createHash('sha1');
  const files = [...readdirSync(here).filter((f) => /\.m?js$/.test(f)).sort().map((f) => join(here, f)),
    join(here, '../../src/engine/landmarks.js'), join(here, '../../src/engine/pixelArtEngine.js')];
  for (const f of files) h.update(readFileSync(f));
  return h.digest('hex');
}
const STAMP = join(OUT, '.empreinte');

let args = process.argv.slice(2);
mkdirSync(OUT, { recursive: true });
if (args[0] === '--if-needed') {
  const ok = existsSync(STAMP) && readFileSync(STAMP, 'utf8').trim() === sourcesHash()
    && Object.keys(FILES).every((n) => existsSync(join(OUT, `${n}.js`)));
  if (ok) { console.log('Patrons pixel art à jour.'); process.exit(0); }
  console.log('Génération des patrons pixel art (atelier)…');
  args = [];
}
if (args[0] === '--list') {
  console.log(Object.keys(FILES).join('\n'));
} else if (args.length) {
  for (const n of args) {
    if (!FILES[n]) throw new Error(`Patron inconnu : ${n}`);
    writeFile(n);
  }
} else {
  // Tout : file d'attente répartie sur les cœurs disponibles
  const queue = Object.keys(FILES);
  const n = Math.max(1, cpus().length);
  let running = 0;
  await new Promise((resolve, reject) => {
    const next = () => {
      if (!queue.length && !running) return resolve();
      while (running < n && queue.length) {
        const name = queue.shift();
        running++;
        const p = spawn(process.execPath, [fileURLToPath(import.meta.url), name], { stdio: 'inherit' });
        p.on('exit', (code) => { running--; if (code) reject(new Error(`${name} : code ${code}`)); else next(); });
      }
    };
    next();
  });
  writeFileSync(STAMP, `${sourcesHash()}\n`);
  console.log('Terminé.');
}
