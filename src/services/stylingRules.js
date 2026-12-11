// Moteur de règles déterministe — traduction exécutable de styling_skill.xml (R0 à R7).
// Il contrôle TOUTE tenue, quelle que soit sa source (manuelle, règles locales, Gemini, Claude) :
// l'IA propose, les règles vérifient. Les seuils chiffrés doivent rester alignés avec le XML.

import { familleDe } from '../data/taxonomie.js';
import { isNeutral, lightness, normalize } from '../lib/color.js';
import { seasonOf } from '../lib/format.js';
import { SAISONS_COULEUR, STATUT_LABEL, colorMatch, nearFace } from './colorimetry.js';

export const SEUILS = {
  maxCouleurs: 3,
  contrasteOk: 25,       // écart de clarté L* conforme
  tonSurTon: 10,         // en dessous : ton sur ton assumé
  ecartFormaliteMax: 2,  // au-delà : rupture de registre
  froid: 8,              // ressenti ≤ 8 °C : couche extérieure obligatoire
  frais: 14,             // ressenti ≤ 14 °C : couche extérieure recommandée
  doux: 20,              // ressenti ≥ 20 °C : couche extérieure superflue
  chaud: 25,             // ressenti ≥ 25 °C : laine et velours exclus
  pluieMm: 0.5,
  pluieProba: 50,
  vent: 30,
};

const AMPLES = ['ample', 'oversize', 'ample_oversize', 'large', 'barrel'];
const TEXTURES = ['cotele', 'torsade', 'grosse maille', 'velours', 'laine bouillie', 'sherpa', 'mohair'];
const MATIERES_CHAUDES = ['laine', 'cachemire', 'velours', 'flanelle', 'merinos', 'drap', 'sherpa', 'mohair', 'alpaga'];
const MATIERES_FRAGILES_PLUIE = ['daim', 'suede', 'nubuck', 'toile'];
const EXTERIEURS_CHAUDS = ['manteau', 'doudoune', 'parka', 'caban', 'drap', 'duvet', 'laine bouillie', 'sherpa', 'shearling'];

const isAmple = (g) => g && AMPLES.includes(normalize(g.coupe));
const isTextured = (g) => g && TEXTURES.some((t) => normalize(`${g.motif} ${g.matiere} ${g.nom}`).includes(t));
const cat = (items, c) => items.filter((g) => familleDe(g) === c);

/** Rôles d'une tenue : haut principal, bas, couche extérieure, chaussures. */
export function rolesOf(items) {
  return {
    haut: cat(items, 'Hauts')[0] || null,
    bas: cat(items, 'Bas')[0] || null,
    ensemble: cat(items, 'Ensembles')[0] || null,
    exterieur: cat(items, 'Vestes & Manteaux')[0] || null,
    chaussures: cat(items, 'Chaussures')[0] || null,
  };
}

const ok = (id, nom, detail) => ({ id, nom, statut: 'ok', detail });
const warn = (id, nom, detail) => ({ id, nom, statut: 'avertissement', detail });
const fail = (id, nom, detail) => ({ id, nom, statut: 'echec', detail });

/**
 * Évalue une tenue.
 * @param {object[]} items  pièces (objets de dressing.json)
 * @param {object}   ctx    { meteo: {ressenti, precipitations, probabilite_pluie, vent} | null, date: 'AAAA-MM-JJ',
 *                            colorimetrie: { saison } | null (profil.json) }
 * @returns {{ score:number, bloquant:boolean, resultats:object[] }}
 */
export function evaluateOutfit(items, ctx = {}) {
  const r = rolesOf(items);
  const res = [];

  // R0 — composition minimale
  const corps = r.ensemble || (r.haut && r.bas);
  if (!corps || !r.chaussures) {
    const manque = [!corps && (r.haut ? 'un bas' : r.bas ? 'un haut' : 'un haut et un bas'), !r.chaussures && 'des chaussures'].filter(Boolean).join(' et ');
    res.push(fail('R0', 'Composition', `Il manque ${manque}.`));
  } else res.push(ok('R0', 'Composition', 'Silhouette complète.'));

  // R1 — 3 couleurs max hors neutres
  const couleurs = [...new Set(items.filter((g) => !isNeutral(g)).map((g) => normalize(g.couleur_principale) || g.code_hex))];
  res.push(couleurs.length > SEUILS.maxCouleurs
    ? fail('R1', 'Trois couleurs', `${couleurs.length} couleurs hors neutres (maximum ${SEUILS.maxCouleurs}).`)
    : ok('R1', 'Trois couleurs', couleurs.length ? `${couleurs.length} couleur(s) hors neutres.` : 'Palette entièrement neutre.'));

  // R2 — sous-tons
  const tons = new Set(items.map((g) => g.sous_ton));
  if (tons.has('chaud') && tons.has('froid')) {
    res.push(tons.has('neutre')
      ? ok('R2', 'Sous-tons', 'Chaud et froid arbitrés par une pièce neutre.')
      : fail('R2', 'Sous-tons', 'Mélange chaud/froid sans pièce neutre pour faire le pont.'));
  } else res.push(ok('R2', 'Sous-tons', tons.has('chaud') ? 'Ensemble chaud cohérent.' : tons.has('froid') ? 'Ensemble froid cohérent.' : 'Ensemble neutre.'));

  // R3 — contraste de clarté haut / bas
  if (r.haut && r.bas) {
    const ecart = Math.abs(lightness(r.haut.code_hex) - lightness(r.bas.code_hex));
    const e = Math.round(ecart);
    if (ecart >= SEUILS.contrasteOk) res.push(ok('R3', 'Contraste', `Écart de clarté franc (${e} pts L*).`));
    else if (ecart < SEUILS.tonSurTon) res.push(ok('R3', 'Contraste', `Ton sur ton assumé (${e} pts L*).`));
    else res.push(warn('R3', 'Contraste', `Haut et bas trop proches sans être identiques (${e} pts L*).`));
  } else res.push(ok('R3', 'Contraste', 'Non applicable.'));

  // R4 — volumes
  if (isAmple(r.haut) && isAmple(r.bas)) res.push(fail('R4', 'Volumes', 'Haut et bas amples : la ligne se perd.'));
  else if (isAmple(r.exterieur) && isAmple(r.bas)) res.push(warn('R4', 'Volumes', 'Couche extérieure et bas tous deux amples.'));
  else if ((isAmple(r.haut) || isTextured(r.haut)) && r.bas && !isAmple(r.bas)) res.push(ok('R4', 'Volumes', 'Volume du haut compensé par un bas structuré.'));
  else res.push(ok('R4', 'Volumes', 'Proportions équilibrées.'));

  // R5 — registres
  const f = items.map((g) => Number(g.formalite)).filter(Number.isFinite);
  if (f.length) {
    const min = Math.min(...f), max = Math.max(...f);
    if (max - min <= SEUILS.ecartFormaliteMax) res.push(ok('R5', 'Registre', `Registres cohérents (${min} à ${max}).`));
    else if (f.some((v) => v > min && v < max)) res.push(warn('R5', 'Registre', `Écart ${min}→${max} adouci par une pièce de transition.`));
    else res.push(fail('R5', 'Registre', `Rupture de formalité ${min}→${max} sans transition.`));
  }

  // R6 — pertinence thermique et saison
  const m = ctx.meteo;
  const saison = seasonOf(ctx.date);
  const horsSaison = items.filter((g) => g.saisons?.length && !g.saisons.includes(saison));
  if (m && Number.isFinite(m.ressenti)) {
    const t = m.ressenti;
    const chaudes = items.filter((g) => MATIERES_CHAUDES.some((x) => normalize(g.matiere).includes(x)));
    const pluie = (m.precipitations ?? 0) >= SEUILS.pluieMm || (m.probabilite_pluie ?? 0) >= SEUILS.pluieProba;
    const fragiles = items.filter((g) => MATIERES_FRAGILES_PLUIE.some((x) => normalize(g.matiere).includes(x)));
    const tr = Math.round(t);
    const extChaud = r.exterieur && EXTERIEURS_CHAUDS.some((x) => normalize(`${r.exterieur.sous_categorie} ${r.exterieur.matiere}`).includes(x));
    if (t <= SEUILS.froid && !r.exterieur) res.push(fail('R6', 'Thermique', `Ressenti ${tr} °C : couche extérieure indispensable.`));
    else if (t <= SEUILS.froid && !extChaud) res.push(warn('R6', 'Thermique', `Ressenti ${tr} °C : ${r.exterieur.nom.toLowerCase()} trop légère, préférer un manteau.`));
    else if (t >= SEUILS.chaud && chaudes.length) res.push(fail('R6', 'Thermique', `Ressenti ${tr} °C : ${chaudes.map((g) => g.matiere.toLowerCase()).join(', ')} trop chaud.`));
    else if (t <= SEUILS.frais && !r.exterieur) res.push(warn('R6', 'Thermique', `Ressenti ${tr} °C : une veste mi-saison est recommandée.`));
    else if (t >= SEUILS.doux && r.exterieur) res.push(warn('R6', 'Thermique', `Ressenti ${tr} °C : couche extérieure superflue.`));
    else if (pluie && fragiles.length) res.push(warn('R6', 'Thermique', `Pluie annoncée : éviter ${fragiles.map((g) => g.matiere.toLowerCase()).join(', ')}.`));
    else if ((m.vent ?? 0) >= SEUILS.vent && !r.exterieur) res.push(warn('R6', 'Thermique', `Vent à ${Math.round(m.vent)} km/h : prévoir une couche fermée.`));
    else if (horsSaison.length) res.push(warn('R6', 'Thermique', `Hors saison (${saison}) : ${horsSaison.map((g) => g.nom).join(', ')}.`));
    else res.push(ok('R6', 'Thermique', `Adapté à ${tr} °C ressentis${pluie ? ', pluie prise en compte' : ''}.`));
  } else if (horsSaison.length) {
    res.push(warn('R6', 'Thermique', `Hors saison (${saison}) : ${horsSaison.map((g) => g.nom).join(', ')}.`));
  } else {
    res.push(ok('R6', 'Thermique', 'Pas de météo fournie ; saison respectée.'));
  }

  // R7 — colorimétrie personnelle (pièces portées près du visage), jamais bloquante
  const saisonCouleur = ctx.colorimetrie?.saison && SAISONS_COULEUR[ctx.colorimetrie.saison];
  if (saisonCouleur) {
    const visage = items.filter((g) => g && nearFace(g) && !isNeutral(g))
      .map((g) => ({ g, m: colorMatch(g.code_hex, ctx.colorimetrie.saison) })).filter((x) => x.m);
    const aEviter = visage.filter((x) => x.m.statut === 'eviter');
    const eloignees = visage.filter((x) => x.m.statut === 'eloignee');
    if (aEviter.length) res.push(warn('R7', 'Colorimétrie', `${aEviter.map((x) => x.g.nom).join(', ')} : couleur à éviter près du visage (${saisonCouleur.nom}) — l'écarter du visage ou intercaler un neutre de ta palette.`));
    else if (eloignees.length) res.push(ok('R7', 'Colorimétrie', `${eloignees.map((x) => x.g.nom).join(', ')} hors palette ${saisonCouleur.nom} : acceptable, encore mieux avec une écharpe ou un col de ta palette.`));
    else if (visage.length) res.push(ok('R7', 'Colorimétrie', `Couleurs près du visage ${visage.map((x) => STATUT_LABEL[x.m.statut].toLowerCase()).join(' / ')} pour ${saisonCouleur.nom}.`));
    else res.push(ok('R7', 'Colorimétrie', 'Neutres près du visage.'));
  }

  const penalite = res.reduce((p, x) => p + (x.statut === 'echec' ? 25 : x.statut === 'avertissement' ? 8 : 0), 0);
  return {
    score: Math.max(0, 100 - penalite),
    bloquant: res.some((x) => x.statut === 'echec' && ['R0', 'R1', 'R6'].includes(x.id)),
    resultats: res,
  };
}
