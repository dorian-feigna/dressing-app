// Schéma des données — source de vérité côté code. Les fichiers JSON restent lisibles et éditables
// à la main, par Claude Desktop ou par l'application centrale.

import { DEFAULT_PROFIL, normalizeProfil } from './profile.js';
import { validForme } from './formes.js';
import { CATEGORIES, SOUS_CATEGORIES_TAXO, COUPES as COUPES_TAXO, familleDe, migrerTaxonomie, sanitizeStructure } from './taxonomie.js';

export const SCHEMA_VERSION = 1;

/** Collections : nom logique → fichier JSON et clé du tableau principal. */
export const COLLECTIONS = {
  dressing: { file: 'dressing.json', key: 'vetements' },
  tenues: { file: 'tenues.json', key: 'tenues' },
  journal: { file: 'journal_tenues.json', key: 'entrees' },
  // Profil : objet unique (colorimétrie et couleurs du mannequin) — la photo du visage n'y figure jamais
  profil: { file: 'profil.json', key: 'profil', object: true },
};

export const SKILL_FILE = 'styling_skill.xml';

// Catégories, sous-catégories et coupes : identifiants de la taxonomie (data/taxonomie.js)
export { CATEGORIES };
export const SOUS_CATEGORIES = Object.fromEntries(Object.entries(SOUS_CATEGORIES_TAXO).map(([c, l]) => [c, l.map((o) => o.value)]));
export const COUPES = COUPES_TAXO;
export const SOUS_TONS = ['chaud', 'froid', 'neutre'];
export const SAISONS = ['Printemps', 'Été', 'Automne', 'Hiver'];
export const MOTIFS = ['Uni', 'Rayé', 'Carreaux', 'Chiné', 'Côtelé', 'Torsadé', 'Imprimé', 'Pied-de-poule', 'Fleuri'];
export const FORMALITES = [
  { v: 1, label: 'Sport / détente' },
  { v: 2, label: 'Décontracté' },
  { v: 3, label: 'Smart casual' },
  { v: 4, label: 'Habillé' },
  { v: 5, label: 'Cérémonie' },
];
export const OCCASIONS = [
  { id: 'Bureau', formalite: [3, 4] },
  { id: 'Décontracté', formalite: [1, 3] },
  { id: 'Dîner', formalite: [3, 5] },
  { id: 'Sport', formalite: [1, 2] },
  { id: 'Cérémonie', formalite: [4, 5] },
  { id: 'Voyage', formalite: [1, 3] },
];

export function emptyDoc(collection) {
  const c = COLLECTIONS[collection];
  return { schema_version: SCHEMA_VERSION, updated_at: null, [c.key]: c.object ? structuredClone(DEFAULT_PROFIL) : [] };
}

/** Accepte un tableau nu (ancien format) ou un objet incomplet et renvoie un document conforme. */
export function normalizeDoc(collection, raw) {
  const { key, object } = COLLECTIONS[collection];
  if (!raw) return emptyDoc(collection);
  if (object) {
    const p = raw[key] && typeof raw[key] === 'object' && !Array.isArray(raw[key]) ? raw[key] : {};
    return {
      schema_version: raw.schema_version ?? SCHEMA_VERSION, updated_at: raw.updated_at ?? null, ...raw,
      [key]: normalizeProfil(p),
    };
  }
  const items = Array.isArray(raw) ? raw : Array.isArray(raw[key]) ? raw[key] : [];
  // dressing.json : migration sans IA des fiches de l'ancien schéma (idempotente, conservée à la prochaine écriture)
  const list = collection === 'dressing' ? items.map(migrerTaxonomie) : items;
  if (Array.isArray(raw)) return { ...emptyDoc(collection), [key]: list };
  return { schema_version: raw.schema_version ?? SCHEMA_VERSION, updated_at: raw.updated_at ?? null, ...raw, [key]: list };
}

export function nextId(prefix, items) {
  const max = items.reduce((m, it) => {
    const match = new RegExp(`^${prefix}_(\\d+)$`).exec(it.id || '');
    return match ? Math.max(m, Number(match[1])) : m;
  }, 0);
  return `${prefix}_${String(max + 1).padStart(3, '0')}`;
}

export function newGarment(id, extension = 'webp') {
  return {
    id,
    nom: '',
    image_path: `./images/${id}.${extension}`,
    categorie: 'tshirts',
    sous_categorie: '',
    couleur_principale: '',
    code_hex: '#808080',
    sous_ton: 'neutre',
    motif: 'Uni',
    matiere: '',
    forme: null, // forme de base 3D (data/formes.js) ; null = déduite automatiquement
    // Structure (data/taxonomie.js) : '' = à classer, null = non applicable à la catégorie
    type_col: '',
    manches: { longueur: '', emmanchure: '', poignet: '' },
    fermeture: '',
    coupe: '',
    longueur_buste: '',
    ourlet: '',
    saisons: [],
    formalite: 3,
    prix_achat: null,
    date_ajout: null,
    nb_ports: 0,
    dernier_port: null,
    // Lavage (services/laundry.js) : seuil propre (null = défaut de la catégorie, 0 = ne se lave pas),
    // ports depuis le dernier lavage, date du dernier lavage, exception temporaire { seuil, jusqu_au }
    seuil_lavage: null,
    ports_depuis_lavage: 0,
    dernier_lavage: null,
    lavage_exception: null,
    // Achat en ligne (import depuis un lien)
    marque: '',
    lien_achat: '',
    archive: false,
  };
}

/** Nettoie et contraint une fiche (valeurs IA ou saisies) aux valeurs autorisées. */
export function sanitizeGarment(g) {
  // Ancien schéma converti, puis catégorie, sous-catégorie et structure contraintes à la taxonomie
  const out = sanitizeStructure(migrerTaxonomie({ ...g }));
  if (!SOUS_TONS.includes(out.sous_ton)) out.sous_ton = 'neutre';
  out.forme = validForme(out.forme, familleDe(out));
  out.saisons = Array.isArray(out.saisons) ? out.saisons.filter((s) => SAISONS.includes(s)) : [];
  const f = Number(out.formalite);
  out.formalite = Number.isFinite(f) ? Math.min(5, Math.max(1, Math.round(f))) : 3;
  if (!/^#[0-9a-f]{6}$/i.test(out.code_hex || '')) out.code_hex = '#808080';
  out.code_hex = out.code_hex.toUpperCase();
  const p = out.prix_achat === '' || out.prix_achat === null ? null : Number(out.prix_achat);
  out.prix_achat = Number.isFinite(p) ? p : null;
  out.nb_ports = Math.max(0, Number(out.nb_ports) || 0);
  const seuil = out.seuil_lavage === '' || out.seuil_lavage == null ? null : Math.round(Number(out.seuil_lavage));
  out.seuil_lavage = Number.isFinite(seuil) && seuil >= 0 ? Math.min(30, seuil) : null;
  out.ports_depuis_lavage = Math.max(0, Math.round(Number(out.ports_depuis_lavage)) || 0);
  const ex = out.lavage_exception;
  out.lavage_exception = ex && Number.isInteger(ex.seuil) && ex.seuil >= 0 && /^\d{4}-\d{2}-\d{2}$/.test(ex.jusqu_au || '') ? { seuil: ex.seuil, jusqu_au: ex.jusqu_au } : null;
  if (out.lien_achat && !/^https?:\/\//i.test(out.lien_achat)) out.lien_achat = '';
  out.archive = Boolean(out.archive);
  return out;
}
