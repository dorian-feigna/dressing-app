// Panier à linge — calcul pur (réutilisable par l'app centrale et décrit pour Claude Desktop dans la règle R8).
//
// Une pièce compte ses ports depuis le dernier lavage (ports_depuis_lavage). Elle passe « au sale »,
// donc indisponible pour le styliste, quand ce compteur atteint son seuil de lavage :
//   1. exception temporaire active (lavage_exception : { seuil, jusqu_au }) ;
//   2. sinon seuil propre à la fiche (seuil_lavage) ;
//   3. sinon seuil par défaut de sa catégorie (SEUILS_DEFAUT).
// Seuil 0 = ne passe jamais au sale (veste, chaussures…). « J'ai lancé une machine » remet le compteur à 0.

import { familleDe } from '../data/taxonomie.js';
import { formeDe } from '../data/formes.js';
import { todayISO } from '../lib/format.js';

/** Seuils par défaut (nombre de ports avant lavage ; 0 = jamais). */
export const SEUILS_DEFAUT = [
  { cle: 'haut-leger', label: 'T-shirts, chemises, polos, débardeurs', seuil: 1 },
  { cle: 'maille', label: 'Pulls, sweats, cardigans', seuil: 2 },
  { cle: 'jean', label: 'Jeans', seuil: 7 },
  { cle: 'bas', label: 'Autres bas (pantalons, jupes, shorts)', seuil: 3 },
  { cle: 'robe', label: 'Robes, combinaisons', seuil: 1 },
  { cle: 'jamais', label: 'Vestes, manteaux, costumes, chaussures, accessoires', seuil: 0 },
];
const SEUIL = Object.fromEntries(SEUILS_DEFAUT.map((s) => [s.cle, s.seuil]));
const MAILLE = new Set(['pull-rond', 'pull-v', 'pull-roule', 'pull-camionneur', 'cardigan', 'sweat', 'hoodie']);

/** Groupe de lavage par défaut d'une pièce. */
export function groupeLavage(g) {
  const t = `${g.sous_categorie || ''} ${g.nom || ''}`.toLowerCase();
  switch (familleDe(g)) {
    case 'Hauts': return MAILLE.has(formeDe(g)) ? 'maille' : 'haut-leger';
    case 'Bas': return /\bjeans?\b/.test(t) ? 'jean' : 'bas';
    case 'Ensembles': return /costume/.test(t) ? 'jamais' : 'robe';
    default: return 'jamais';
  }
}

export const seuilParDefaut = (g) => SEUIL[groupeLavage(g)];

/** Exception temporaire encore valable à la date donnée. */
export const exceptionActive = (g, today = todayISO()) =>
  (g.lavage_exception && g.lavage_exception.jusqu_au >= today ? g.lavage_exception : null);

/** Seuil appliqué aujourd'hui et son origine (traçabilité). */
export function seuilEffectif(g, today = todayISO()) {
  const ex = exceptionActive(g, today);
  if (ex) return { seuil: ex.seuil, origine: 'exception', jusqu_au: ex.jusqu_au };
  if (Number.isInteger(g.seuil_lavage)) return { seuil: g.seuil_lavage, origine: 'fiche' };
  return { seuil: seuilParDefaut(g), origine: 'defaut' };
}

/** État de lavage d'une pièce. */
export function etatLavage(g, today = todayISO()) {
  const { seuil, origine, jusqu_au } = seuilEffectif(g, today);
  const ports = g.ports_depuis_lavage || 0;
  const lavable = seuil > 0;
  return { seuil, origine, jusqu_au, ports, lavable, auSale: lavable && ports >= seuil, restant: lavable ? Math.max(0, seuil - ports) : null };
}

export const estAuSale = (g, today = todayISO()) => etatLavage(g, today).auSale;

/** Pièces utilisables par le styliste : actives et propres. */
export const disponibles = (garments, today = todayISO()) => garments.filter((g) => !g.archive && !estAuSale(g, today));

/** Date de fin d'une exception d'une semaine commençant aujourd'hui (incluse). */
export function finSemaine(today = todayISO()) {
  const d = new Date(`${today}T12:00:00`);
  d.setDate(d.getDate() + 6);
  return d.toISOString().slice(0, 10);
}
