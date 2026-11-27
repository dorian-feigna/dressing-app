// Adaptateur « Démo locale » : données dans le localStorage, images dans IndexedDB.
// Au premier lancement, il s'amorce avec les données d'exemple de /public/demo.
// Sert aussi de mode autonome sans compte GitHub.

import { COLLECTIONS, SKILL_FILE, normalizeDoc } from '../schema.js';
import { applyOp } from '../operations.js';
import { idbGet, idbSet, idbClear } from '../idb.js';
import { mimeFromPath } from '../../lib/image.js';

const LS = (c) => `dressing:local:${c}`;
const IMG = (p) => `img:local:${p.replace(/^\.\//, '')}`;

export function createLocalAdapter({ base = import.meta.env.BASE_URL } = {}) {
  const demoUrl = (p) => `${base}demo/${p.replace(/^\.\//, '')}`;

  async function readDoc(collection) {
    const raw = localStorage.getItem(LS(collection));
    if (raw) return normalizeDoc(collection, JSON.parse(raw));
    const res = await fetch(demoUrl(COLLECTIONS[collection].file));
    const doc = normalizeDoc(collection, res.ok ? await res.json() : null);
    localStorage.setItem(LS(collection), JSON.stringify(doc));
    return doc;
  }

  return {
    kind: 'local',
    label: 'Démo locale (cet appareil)',

    async loadAll() {
      const [dressing, tenues, journal] = await Promise.all(Object.keys(COLLECTIONS).map(readDoc));
      let skillXml = null;
      try {
        const r = await fetch(demoUrl(SKILL_FILE));
        if (r.ok) skillXml = await r.text();
      } catch { /* hors ligne : la copie embarquée prendra le relais */ }
      return { dressing, tenues, journal, skillXml, offline: false };
    },

    async apply(op) {
      const doc = applyOp(await readDoc(op.collection), op);
      localStorage.setItem(LS(op.collection), JSON.stringify(doc));
      return { doc };
    },

    async putImage(path, blob) {
      await idbSet(IMG(path), blob);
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
