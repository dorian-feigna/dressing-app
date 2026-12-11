// Générateur local de tenues (sans IA, sans réseau) : énumère les combinaisons plausibles,
// les note avec le moteur de règles et favorise les pièces dormantes pour faire tourner le dressing.

import { familleDe } from '../data/taxonomie.js';
import { evaluateOutfit, rolesOf, SEUILS } from './stylingRules.js';
import { OCCASIONS } from '../data/schema.js';
import { daysBetween, seasonOf, todayISO } from '../lib/format.js';
import { isNeutral } from '../lib/color.js';
import { estAuSale } from './laundry.js';

const MAX_COMBINAISONS = 60000;

function dormancyBonus(g, date) {
  const ref = g.dernier_port || g.date_ajout;
  if (!ref) return 6;
  return Math.min(10, Math.max(0, daysBetween(ref, date) / 6)); // +1 pt tous les 6 jours, plafonné à 10
}

/** Texte de justification déterministe construit à partir des règles vérifiées. */
export function explain(items, evaluation, meteo) {
  const r = rolesOf(items);
  const parts = [];
  const neutres = items.filter(isNeutral).length;
  parts.push(neutres >= items.length - 1 ? 'Palette sobre portée par les neutres' : `Palette de ${items.length - neutres} couleur(s) structurée par ${neutres} neutre(s)`);
  const r3 = evaluation.resultats.find((x) => x.id === 'R3');
  const lower = (t) => t.replace(/\.$/, '').replace(/^./, (c) => c.toLowerCase());
  if (r.haut && r.bas && r3) parts.push(lower(r3.detail));
  const r4 = evaluation.resultats.find((x) => x.id === 'R4');
  if (r4) parts.push(lower(r4.detail));
  if (meteo && Number.isFinite(meteo.ressenti)) {
    parts.push(r.exterieur ? `${r.exterieur.nom.toLowerCase()} pour ${Math.round(meteo.ressenti)} °C ressentis` : `une seule couche pour ${Math.round(meteo.ressenti)} °C ressentis`);
  }
  return parts.join(' ; ').replace(/^./, (c) => c.toUpperCase()) + '.';
}

/**
 * @param {object[]} garments  dressing complet
 * @param {object}   opts      { meteo, occasion, date, count, exclude: string[], colorimetrie: { saison } | null }
 * @returns tenues [{ nom, vetements, justification, evaluation, source:'regles' }]
 */
export function generateOutfits(garments, { meteo = null, occasion = 'Décontracté', date = todayISO(), count = 3, exclude = [], colorimetrie = null } = {}) {
  const saison = seasonOf(date);
  const occ = OCCASIONS.find((o) => o.id === occasion) || { formalite: [1, 5] };
  const [fmin, fmax] = occ.formalite;
  // Pièces actives et propres (panier à linge : services/laundry.js)
  const actifs = garments.filter((g) => !g.archive && !estAuSale(g) && !exclude.includes(g.id));
  const pool = (c, strict = true) => actifs.filter((g) => familleDe(g) === c
    && (!g.saisons?.length || g.saisons.includes(saison))
    && (!strict || (g.formalite >= fmin - 1 && g.formalite <= fmax + 1)));

  const hauts = pool('Hauts'), bas = pool('Bas'), chaussures = pool('Chaussures');
  const exterieurs = pool('Vestes & Manteaux', false);
  const echarpes = actifs.filter((g) => familleDe(g) === 'Accessoires' && /echarpe|écharpe|bonnet|couvre_chef/i.test(`${g.sous_categorie} ${g.nom}`));
  const t = meteo?.ressenti;
  const besoinExt = Number.isFinite(t) && t <= SEUILS.frais;
  const besoinEcharpe = Number.isFinite(t) && t <= 5;
  const extOptions = besoinExt ? exterieurs : [null];

  const candidats = [];
  let n = 0;
  outer: for (const h of hauts) for (const b of bas) for (const c of chaussures) for (const e of extOptions) {
    if (++n > MAX_COMBINAISONS) break outer;
    const items = [h, b, c, e].filter(Boolean);
    if (besoinEcharpe && echarpes.length) {
      // écharpe la mieux notée pour cette base
      let best = null;
      for (const a of echarpes) {
        const ev = evaluateOutfit([...items, a], { meteo, date, colorimetrie });
        if (!best || ev.score > best.ev.score) best = { a, ev };
      }
      if (best && best.ev.score >= evaluateOutfit(items, { meteo, date, colorimetrie }).score) items.push(best.a);
    }
    const ev = evaluateOutfit(items, { meteo, date, colorimetrie });
    if (ev.bloquant) continue;
    const formMoy = items.reduce((s, g) => s + (g.formalite || 3), 0) / items.length;
    const ajustOccasion = formMoy >= fmin && formMoy <= fmax ? 6 : 0;
    const dormance = items.reduce((s, g) => s + dormancyBonus(g, date), 0) / items.length;
    candidats.push({ items, ev, total: ev.score + ajustOccasion + dormance });
  }

  candidats.sort((a, b) => b.total - a.total);
  // Diversité : pas deux propositions avec le même couple haut + bas, ni plus d'une fois la même pièce principale
  // et une même couche extérieure au plus deux fois
  const retenus = [];
  const utilises = new Set();
  const exts = {};
  for (const cand of candidats) {
    const r = rolesOf(cand.items);
    const cle = [r.haut?.id, r.bas?.id];
    if (cle.some((id) => utilises.has(id))) continue;
    if (r.exterieur && (exts[r.exterieur.id] || 0) >= 2) continue;
    cle.forEach((id) => id && utilises.add(id));
    if (r.exterieur) exts[r.exterieur.id] = (exts[r.exterieur.id] || 0) + 1;
    retenus.push(cand);
    if (retenus.length >= count) break;
  }

  return retenus.map(({ items, ev }, i) => ({
    nom: `${occasion} · proposition ${i + 1}`,
    vetements: items.map((g) => g.id),
    occasion,
    justification: explain(items, ev, meteo),
    evaluation: ev,
    source: 'regles',
  }));
}
