// Opérations de mutation — fonctions PURES (document → nouveau document).
// Chaque action de l'interface devient une opération sérialisable { collection, type, payload } :
//   - appliquée immédiatement à l'état local (interface réactive) ;
//   - rejouée sur la DERNIÈRE version distante du fichier au moment de l'écriture (fusion sans écraser
//     les modifications faites entre-temps par Claude Desktop ou un autre appareil) ;
//   - mise en file d'attente telle quelle si l'appareil est hors ligne.

import { COLLECTIONS, normalizeDoc } from './schema.js';

const stamp = (doc) => ({ ...doc, updated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z') });

const HANDLERS = {
  // ---------------------------------------------------------------- dressing.json
  'garment.add': (doc, { item }) => {
    if (doc.vetements.some((v) => v.id === item.id)) return doc; // idempotent (rejeu de file)
    return { ...doc, vetements: [...doc.vetements, item] };
  },
  'garment.update': (doc, { id, patch }) => ({
    ...doc,
    vetements: doc.vetements.map((v) => (v.id === id ? { ...v, ...patch } : v)),
  }),
  /**
   * Port de pièces : delta +1 ajoute un port (dernier_port = max(actuel, date)) ;
   * delta −1 retire un port et, si dernier_port correspondait à la date retirée, le recalcule
   * à partir de `recalc` (dernière date portée restante dans le journal, ou null).
   */
  'garment.wear': (doc, { ids, date, delta, recalc = {} }) => ({
    ...doc,
    vetements: doc.vetements.map((v) => {
      if (!ids.includes(v.id)) return v;
      if (delta > 0) {
        return { ...v, nb_ports: (v.nb_ports || 0) + 1, dernier_port: !v.dernier_port || date > v.dernier_port ? date : v.dernier_port };
      }
      const dernier = v.dernier_port === date ? (recalc[v.id] ?? null) : v.dernier_port;
      return { ...v, nb_ports: Math.max(0, (v.nb_ports || 0) - 1), dernier_port: dernier };
    }),
  }),

  // ---------------------------------------------------------------- tenues.json
  'outfit.upsert': (doc, { item }) => {
    const exists = doc.tenues.some((t) => t.id === item.id);
    return { ...doc, tenues: exists ? doc.tenues.map((t) => (t.id === item.id ? item : t)) : [...doc.tenues, item] };
  },
  'outfit.delete': (doc, { id }) => ({ ...doc, tenues: doc.tenues.filter((t) => t.id !== id) }),

  // ---------------------------------------------------------------- journal_tenues.json (une entrée par date)
  'journal.set': (doc, { entry }) => ({
    ...doc,
    entrees: [...doc.entrees.filter((e) => e.date !== entry.date), entry].sort((a, b) => a.date.localeCompare(b.date)),
  }),
  'journal.delete': (doc, { date }) => ({ ...doc, entrees: doc.entrees.filter((e) => e.date !== date) }),

  // ---------------------------------------------------------------- profil.json (fusion d'un patch)
  'profil.set': (doc, { patch }) => ({
    ...doc,
    profil: {
      ...doc.profil, ...patch,
      morphologie: { ...doc.profil.morphologie, ...(patch.morphologie || {}) },
    },
  }),

  // ---------------------------------------------------------------- remplacement complet (migration)
  'doc.replace': (_doc, { doc }) => doc,
};

export function applyOp(doc, op) {
  const handler = HANDLERS[op.type];
  if (!handler) throw new Error(`Opération inconnue : ${op.type}`);
  return stamp(handler(normalizeDoc(op.collection, doc), op.payload));
}

export function fileOf(collection) {
  return COLLECTIONS[collection].file;
}
