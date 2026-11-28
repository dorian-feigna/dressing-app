// Adaptateur « Démo locale » : données dans le localStorage, images dans IndexedDB.
// Au premier lancement, il s'amorce avec les données d'exemple de /public/demo.
// Sert aussi de mode autonome sans compte GitHub.

import { COLLECTIONS, SKILL_FILE, normalizeDoc } from '../schema.js';
import { applyOp } from '../operations.js';
import { idbDel, idbGet, idbSet, idbClear } from '../idb.js';
import { mimeFromPath } from '../../lib/image.js';

const LS = (c) => `dressing:local:${c}`;
const IMG = (p) => `img:local:${p.replace(/^\.\//, '')}`;

export function createLocalAdapter({ base = import.meta.env.BASE_URL } = {}) {
  const demoUrl = (p) => `${base}demo/${p.replace(/^\.\//, '')}`;

  async function readDoc(collection) {
    const raw = localStorage.getItem(LS(collection));
    if (raw) return normalizeDoc(collection, JSON.parse(raw));
    let data = null;
    try {
      const res = await fetch(demoUrl(COLLECTIONS[collection].file));
      // Fichier absent : certains hébergeurs renvoient la page HTML d'accueil au lieu d'une 404
      if (res.ok) data = JSON.parse(await res.text());
    } catch { data = null; }
    const doc = normalizeDoc(collection, data);
    localStorage.setItem(LS(collection), JSON.stringify(doc));
    return doc;
  }

  return {
    kind: 'local',
    label: 'Démo locale (cet appareil)',

    async loadAll() {
      const names = Object.keys(COLLECTIONS);
      const docs = Object.fromEntries((await Promise.all(names.map(readDoc))).map((d, i) => [names[i], d]));
      let skillXml = null;
      try {
        const r = await fetch(demoUrl(SKILL_FILE));
        if (r.ok) skillXml = await r.text();
      } catch { /* hors ligne : la copie embarquée prendra le relais */ }
      return { ...docs, skillXml, offline: false };
    },

    async apply(op) {
      const doc = applyOp(await readDoc(op.collection), op);
      localStorage.setItem(LS(op.collection), JSON.stringify(doc));
      return { doc };
    },

    async putImage(path, blob) {
      await idbSet(IMG(path), blob);
    },

    async deleteImage(path) {
      await idbDel(IMG(path));
    },

    async getImageBlob(path) {
      const cached = await idbGet(IMG(path));
      if (cached) return cached;
      const res = await fetch(demoUrl(path));
      if (!res.ok) return null;
      return new Blob([await res.arrayBuffer()], { type: mimeFromPath(path) });
    },

    pendingCount: () => 0,
    async flush() { return { remaining: 0, errors: [] }; },

    /** Réinitialise la démo (efface données et images locales). */
    async reset() {
      Object.keys(COLLECTIONS).forEach((c) => localStorage.removeItem(LS(c)));
      await idbClear('img:local:');
    },
  };
}
