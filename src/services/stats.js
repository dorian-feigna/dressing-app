// Statistiques de style et de rentabilité — calcul pur, sans état (réutilisable par l'app centrale).

import { CATEGORIES } from '../data/schema.js';
import { daysBetween, todayISO } from '../lib/format.js';

export const SEUIL_DORMANCE = 60; // jours

export function computeStats(garments, today = todayISO()) {
  const actifs = garments.filter((g) => !g.archive);
  const total = actifs.length;

  const parCategorie = CATEGORIES.map((c) => {
    const n = actifs.filter((g) => g.categorie === c).length;
    return { categorie: c, n, part: total ? n / total : 0 };
  }).filter((x) => x.n > 0);

  const palette = Object.values(actifs.reduce((acc, g) => {
    const k = g.couleur_principale || g.code_hex;
    acc[k] = acc[k] || { nom: k, hex: g.code_hex, n: 0 };
    acc[k].n++;
    return acc;
  }, {})).sort((a, b) => b.n - a.n);

  // Dormante : non portée depuis plus de 60 jours (ou jamais portée et ajoutée il y a plus de 60 jours)
  const dormantes = actifs
    .map((g) => {
      const ref = g.dernier_port || g.date_ajout;
      return { g, jours: ref ? daysBetween(ref, today) : null, jamais: !g.dernier_port };
    })
    .filter((x) => x.jours === null || x.jours > SEUIL_DORMANCE)
    .sort((a, b) => (b.jours ?? 9999) - (a.jours ?? 9999));

  const plusPortees = [...actifs].sort((a, b) => (b.nb_ports || 0) - (a.nb_ports || 0)).slice(0, 5);

  const avecPrix = actifs.filter((g) => Number.isFinite(g.prix_achat) && g.prix_achat > 0);
  const coutParPort = avecPrix
    .map((g) => ({ g, cpp: g.nb_ports > 0 ? g.prix_achat / g.nb_ports : null }))
    .sort((a, b) => (b.cpp ?? Infinity) - (a.cpp ?? Infinity));

  const valeur = avecPrix.reduce((s, g) => s + g.prix_achat, 0);
  const portsTotaux = avecPrix.reduce((s, g) => s + (g.nb_ports || 0), 0);

  return {
    total,
    archives: garments.length - total,
    valeur,
    coutMoyenParPort: portsTotaux ? valeur / portsTotaux : null, // moyenne pondérée : Σ prix / Σ ports
    tauxDormance: total ? dormantes.length / total : 0,
    parCategorie, palette, dormantes, plusPortees, coutParPort,
  };
}
