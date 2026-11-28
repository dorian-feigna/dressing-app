// Bibliothèque de patrons Pixel Art (grille 160 × 240, vues Face et Dos) : catalogue et chargement.
//
// Les patrons sont des matrices indexées compressées en RLE, générées par l'atelier (scripts/atelier) dans
// src/engine/sprites/ — un fichier par patron, chargé à la demande (seuls les vêtements portés sont téléchargés).
// Ce module relie une fiche de dressing.json (catégorie, sous-catégorie, forme, détails, coupe) au bon patron,
// et décide de l'ordre des couches et des retouches à l'exécution (rentré, longueur, ampleur).

import { FORMES_PAR_ID, formeDe } from '../data/formes.js';
import { coupeLabel, detailsDe, ourletBas } from '../data/details3d.js';
import { fabricLike } from './fabric.js';
import { Y } from './landmarks.js';

export const COUPES = ['Ajustée', 'Droite', 'Ample', 'Oversize'];

// ------------------------------------------------------------------ chargement paresseux
const loaders = import.meta.glob('./sprites/*.js');
const cache = new Map();

/** Fichier de patrons déjà chargé (sinon null). */
export const spritesOf = (file) => cache.get(file) || null;

/** Charge les fichiers de patrons (une seule fois chacun). */
export async function loadSpriteFiles(files) {
  await Promise.all([...new Set(files)].filter((f) => !cache.has(f)).map(async (f) => {
    const load = loaders[`./sprites/${f}.js`];
    if (!load) throw new Error(`Patron introuvable : ${f}`);
    const mod = await load();
    cache.set(f, mod.default);
  }));
}

// ------------------------------------------------------------------ correspondance fiche → patron
// Attributs structurels (data/details3d.js) → patron :
//   type_col   col_chemise → chemise / polo / surchemise / revers · col_montant → camionneur, roulé, blouson ·
//              col_rond, col_v → t-shirt, pull · capuche → hoodie, veste à capuche, parka · sans_col → débardeur
//   ourlet     droit → chemise-droite, jogging-droit · arrondi → chemise (pans) · bord_cote → pull, sweat,
//              blouson, jogging (bas de jambe resserré)
//   fermeture  demi_zip → pull camionneur · zip (haut à capuche) → veste à capuche · boutons (maille) → cardigan ·
//              ouverte → déclinaison « -ouvert » (devant fendu, la couche du dessous apparaît)
//   coupe      Ajustée / Droite / Ample / Oversize → aisance du patron (clé `${vue}|${coupe}`)
const OPENABLE = new Set(['blazer', 'manteau', 'surchemise', 'blouson', 'veste-capuche', 'parka', 'doudoune', 'cardigan']);
const opened = (key, det) => (det.fermeture === 'ouverte' && OPENABLE.has(key) ? `${key}-ouvert` : key);
const low = (g) => `${g?.sous_categorie || ''} ${g?.nom || ''}`.toLowerCase();

/** Patron d'un haut (catégorie Hauts) : forme du catalogue, corrigée par les attributs structurels. */
function topKeyOfHaut(g) {
  const f = formeDe(g) || 'tshirt';
  const det = detailsDe(g);
  const knit = /^pull|cardigan/.test(f);
  let key = f.startsWith('chemise') ? 'chemise' : f;
  switch (det.col) {
    case 'capuche': key = det.fermeture === 'zip' ? 'veste-capuche' : 'hoodie'; break;
    case 'roule': key = 'pull-roule'; break;
    case 'montant': key = 'pull-camionneur'; break;
    case 'chemise': if (!key.startsWith('chemise')) key = 'chemise'; break;
    case 'polo': key = 'polo'; break;
    case 'v': if (key === 'tshirt') key = 'tshirt-v'; else if (key === 'pull-rond' || (knit && key !== 'cardigan')) key = 'pull-v'; break;
    case 'rond': if (key === 'tshirt-v') key = 'tshirt'; else if (key === 'pull-v') key = 'pull-rond'; break;
    case 'aucun': key = 'debardeur'; break;
    default:
  }
  if (det.fermeture === 'demi_zip' && /^(pull|sweat)/.test(key)) key = 'pull-camionneur';
  if (det.fermeture === 'boutons' && knit && key !== 'polo') key = 'cardigan';
  if (key === 'chemise' && det.ourlet === 'droit') key = 'chemise-droite';
  if (key === 'tshirt' && det.ourlet === 'bord_cote' && FORMES_PAR_ID[f]?.manches === 'longues') key = 'sweat';
  return opened(key, det);
}

/** Patron d'une veste ou d'un manteau : sous-catégorie, puis attributs structurels (col, ourlet, fermeture). */
function topKeyOfVeste(g) {
  const det = detailsDe(g);
  return opened(vesteBase(g, det), det);
}
function vesteBase(g, det) {
  const s = low(g);
  if (/doudoune|puffer|matelass/.test(s)) return 'doudoune';
  if (/parka|anorak/.test(s)) return 'parka';
  if (/manteau|caban|pardessus|trench|duffle/.test(s)) return 'manteau';
  if (/blazer|veston|costume|tailleur/.test(s)) return det.longueur === 'longue' ? 'manteau' : 'blazer';
  if (/surchemise|chemise|jean|denim|workwear|sherpa/.test(s)) return det.ourlet === 'bord_cote' ? 'blouson' : 'surchemise';
  if (/capuche|hood/.test(s) || det.col === 'capuche') return det.longueur === 'longue' ? 'parka' : 'veste-capuche';
  if (/blouson|bomber|teddy|harrington|aviateur|perfecto|cuir|coach/.test(s)) return 'blouson';
  if (det.col === 'revers') return det.longueur === 'longue' ? 'manteau' : 'blazer';
  if (det.col === 'chemise') return det.ourlet === 'bord_cote' ? 'blouson' : 'surchemise'; // col chemise + bord-côte : blouson (harrington)
  if (det.ourlet === 'bord_cote') return 'blouson';
  return det.longueur === 'longue' ? 'parka' : 'blouson';
}

/** Patron d'un bas : forme du catalogue (jean détecté par la sous-catégorie ou la matière). */
function bottomKey(g) {
  const f = formeDe(g) || 'droit';
  if (FORMES_PAR_ID[f]?.famille === 'jupe') return null; // jupes : silhouette femme (moteur dédié)
  const jean = /jean|denim/.test(low(g)) || /jean|denim/i.test(g?.matiere || '');
  if (jean && (f === 'droit' || f === 'large' || f === 'evase' || f === 'chino')) return 'jean';
  if (jean && f === 'slim') return 'jean-slim';
  // Ourlet : jogging à jambe droite, ou bas de jambe resserré (bord-côte) sur un pantalon souple
  const ourlet = ourletBas(g);
  if (f === 'jogging' && ourlet === 'droit') return 'jogging-droit';
  if (ourlet === 'bord_cote' && !jean && (f === 'droit' || f === 'chino' || f === 'large' || f === 'cargo')) return 'jogging';
  return f;
}

/** Patron de chaussures. */
function shoeKey(g) {
  const s = low(g);
  if (/basket|sneaker|running|tennis|trainer/.test(s)) return 'baskets';
  if (/richelieu|oxford/.test(s)) return 'richelieu';
  if (/mocassin|loafer|bateau/.test(s)) return 'mocassins';
  if (/bottine|boot|chelsea|botte/.test(s)) return 'bottines';
  if (/sandale|tong|claquette|mule/.test(s)) return 'sandales';
  if (/escarpin/.test(s)) return 'escarpins';
  return 'derbies';
}

/** Accessoire dessinable (sinon null). */
function accessoryKey(g) {
  const s = low(g);
  if (/écharpe|echarpe|foulard|chèche|cheche/.test(s)) return 'echarpe';
  if (/ceinture/.test(s)) return 'ceinture';
  if (/bonnet/.test(s)) return 'bonnet';
  if (/casquette|cap\b/.test(s)) return 'casquette';
  if (/lunette/.test(s)) return 'lunettes';
  if (/montre/.test(s)) return 'montre';
  if (/\bsac\b|bag|cabas|besace|sacoche/.test(s)) return 'sac';
  return null;
}

/** Couche de rendu d'une pièce : 4 chaussures · 4,5 haut rentré · 5 bas · 7 haut · 8 maille · 9 veste · 10 accessoires. */
export function slotOf(g) {
  switch (g.categorie) {
    case 'Chaussures': return 4;
    case 'Bas': return 5;
    case 'Hauts': {
      if (isTucked(g)) return 4.5;
      return /^(pull|sweat|hoodie|cardigan)/.test(topKeyOfHaut(g)) ? 8 : 7;
    }
    case 'Vestes & Manteaux': return 9;
    case 'Accessoires': return 10;
    case 'Ensembles': return /costume/i.test(g.sous_categorie || '') ? 9 : 7;
    default: return null;
  }
}

/** Haut porté rentré dans le pantalon : chemises et polos habillés (formalité ≥ 3, hors Oversize). */
export function isTucked(g) {
  if (g.categorie !== 'Hauts' || g.coupe === 'Oversize') return false;
  const f = formeDe(g) || '';
  return /^(chemise|polo)/.test(f) && Number(g.formalite ?? 3) >= 3;
}

/** Coupe effective (avec le réglage d'ampleur : ±1 cran par tranche de 1,5 px). */
export function coupeOf(g, ampleur = 0) {
  let c = coupeLabel(g.coupe); // « ajustee » comme « Ajustée »
  if (!c && g.categorie === 'Hauts') {
    const f = formeDe(g) || '';
    c = f === 'chemise-ajustee' ? 'Ajustée' : f === 'chemise-oversize' ? 'Oversize' : 'Droite';
  }
  const i = Math.max(0, Math.min(COUPES.length - 1, COUPES.indexOf(c || 'Droite') + Math.round((ampleur || 0) / 1.5)));
  return COUPES[i];
}

/**
 * Plan de rendu d'une pièce : fichier de patrons, clé, couche, retouches.
 * @returns { file, key(view), slot, coupe, hood, motif, stretch } | null
 */
export function planOf(g, adj = {}) {
  const slot = slotOf(g);
  if (!slot) return null;
  const coupe = coupeOf(g, adj.ampleur);
  const motif = motifOf(g);
  const base = { slot, coupe, motif, longueur: Math.round(adj.longueur || 0), g };
  if (g.categorie === 'Hauts') {
    const k = topKeyOfHaut(g);
    return { ...base, file: `haut-${k}`, key: (v) => `${v}|${coupe}`, hood: k === 'hoodie' || k.startsWith('veste-capuche'), zone: [Y.waistY - 4, 0] };
  }
  if (g.categorie === 'Vestes & Manteaux') {
    const k = topKeyOfVeste(g);
    return { ...base, file: `haut-${k}`, key: (v) => `${v}|${coupe}`, hood: /^(veste-capuche|parka)/.test(k), zone: [Y.waistY - 4, 0] };
  }
  if (g.categorie === 'Bas') {
    const k = bottomKey(g);
    return k ? { ...base, file: `bas-${k}`, key: (v) => `${v}|${coupe}`, zone: [Y.kneeY + 6, 0] } : null;
  }
  if (g.categorie === 'Chaussures') {
    const k = shoeKey(g);
    return { ...base, file: 'chaussures', key: (v) => `${k}|${v}`, openShoe: k === 'sandales' }; // sandales : pied visible
  }
  if (g.categorie === 'Accessoires') {
    const k = accessoryKey(g);
    return k ? { ...base, file: 'accessoires', key: (v) => `${k}|${v}` } : null;
  }
  if (g.categorie === 'Ensembles' && /costume/i.test(g.sous_categorie || '')) {
    // Costume : pantalon droit (couche 5) + veste de costume (couche 9), même tissu
    return [
      { ...base, slot: 5, file: 'bas-droit', key: (v) => `${v}|${coupe}`, zone: [Y.kneeY + 6, 0] },
      { ...base, slot: 9, file: 'haut-blazer', key: (v) => `${v}|${coupe}`, zone: [Y.waistY - 4, 0] },
    ];
  }
  return null; // robes et combinaisons : silhouette femme
}

/** Motif effectif : motif de la fiche, ou texture de maille discrète pour une pièce tricotée unie. */
export function motifOf(g) {
  const m = g.motif || 'Uni';
  if (m !== 'Uni') return m;
  return fabricLike(g) === 'maille' ? 'maille' : null;
}

/** Fichiers nécessaires au rendu (corps, cheveux, pièces). */
export function filesFor(pieces = [], adjustments = {}) {
  const files = ['corps', 'cheveux'];
  for (const g of pieces) {
    const p = planOf(g, adjustments[g.id] || {});
    for (const q of [].concat(p || [])) files.push(q.file);
    if (p && !Array.isArray(p) && p.hood) files.push('accessoires');
  }
  return [...new Set(files)];
}
