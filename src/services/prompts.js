// Prompts — tous construits ici pour rester lisibles, versionnés et ajustables (aucun prompt caché ailleurs).

import { formatDateLong, seasonOf } from '../lib/format.js';
import { colorimetryPromptText } from './colorimetry.js';
import { categorieLabel, familleDe, sousCategorieLabel, taxonomieTexte } from '../data/taxonomie.js';

const TAXONOMIE_TEXTE = taxonomieTexte();
import { estAuSale } from './laundry.js';

/** Dressing compact (jetons économisés) : pièces actives et propres, attributs utiles au stylisme. */
export function compactWardrobe(garments) {
  return garments.filter((g) => !g.archive && !estAuSale(g)).map((g) => ({
    id: g.id, nom: g.nom, cat: familleDe(g), sous_cat: sousCategorieLabel(g), couleur: g.couleur_principale, hex: g.code_hex,
    ton: g.sous_ton, motif: g.motif, matiere: g.matiere, coupe: g.coupe, saisons: g.saisons, formalite: g.formalite,
    dernier_port: g.dernier_port,
  }));
}

function meteoText(m) {
  if (!m) return 'Météo non disponible : raisonne sur la saison.';
  return `${m.lieu || ''} — ${m.libelle}, ${Math.round(m.temperature)} °C (ressenti ${Math.round(m.ressenti)} °C), `
    + `précipitations ${m.precipitations ?? 0} mm, probabilité de pluie ${m.probabilite_pluie ?? '—'} %, vent ${Math.round(m.vent ?? 0)} km/h.`;
}

/** Instruction système Gemini : le référentiel de stylisme complet. */
export function stylistSystem(skillXml) {
  return `Tu appliques STRICTEMENT le référentiel de stylisme suivant avant toute suggestion.\n\n${skillXml}`;
}

export function stylistUserPrompt({ garments, meteo, occasion, date, count = 3, inspiration = false, notes = '', colorimetrie = null }) {
  return [
    `Date : ${formatDateLong(date)} (saison : ${seasonOf(date)}).`,
    `Météo : ${meteoText(meteo)}`,
    `Occasion : ${occasion || 'libre'}.`,
    notes ? `Précisions : ${notes}` : '',
    colorimetryPromptText(colorimetrie),
    inspiration
      ? `Une photo d'inspiration est jointe : décompose la silhouette pièce par pièce, puis propose ${count} tenue(s) qui la reproduisent au plus près avec les équivalents EXACTS du dressing. Liste dans "manques" les pièces sans équivalent satisfaisant.`
      : `Propose ${count} tenue(s) distinctes.`,
    'Dressing disponible (JSON) :',
    JSON.stringify(compactWardrobe(garments)),
    'Réponds uniquement avec le JSON décrit dans <output_format> du référentiel.',
  ].filter(Boolean).join('\n');
}

/** Prompt à coller dans Claude Desktop (MCP Filesystem sur le clone local de dressing-data). */
export function claudeDesktopStylistPrompt({ meteo, occasion, date, count = 3, notes = '' }) {
  return `Dans le dossier dressing-data (accessible via le serveur MCP filesystem) :
1. Lis styling_skill.xml et applique strictement ses règles et son <claude_desktop_protocol>.
2. Lis dressing.json, tenues.json, journal_tenues.json et profil.json (colorimétrie : règle R7).
3. Contexte : ${formatDateLong(date)} (saison ${seasonOf(date)}). Météo : ${meteoText(meteo)} Occasion : ${occasion || 'libre'}.${notes ? ` Précisions : ${notes}` : ''}
4. Propose ${count} tenue(s) en vérifiant les règles R0 à R8 (R8 : aucune pièce au sale), privilégie les pièces dormantes, et explique-moi tes choix.
5. Après mon accord, ajoute-les à tenues.json (source "ia-claude", canvas null) en respectant le format existant.
Rappelle-moi ensuite de pousser le dépôt (commit + push) pour les voir dans l'application.`;
}

export function claudeDesktopAnalyzePrompt() {
  return `Dans le dossier dressing-data (serveur MCP filesystem) :
1. Lis styling_skill.xml (section <claude_desktop_protocol>) puis dressing.json.
2. Pour chaque vêtement avec "a_analyser": true, ouvre son image (champ image_path) et complète les champs vides :
   nom, couleur_principale, code_hex, sous_ton, motif, matiere, saisons, formalite, puis la structure en identifiants exacts :
   ${TAXONOMIE_TEXTE}
   Si tu ne peux pas lire l'image, dis-le et ne devine pas.
3. Passe "a_analyser" à false pour chaque fiche complétée, mets à jour updated_at et conserve le format exact du fichier.
4. Liste-moi les fiches modifiées, puis rappelle-moi de pousser le dépôt.`;
}

/** Prompt d'essayage virtuel photoréaliste (Gemini Plus / espace Hugging Face). */
export function tryOnPrompt(items) {
  const pieces = items.map((g, i) => `${i + 1}. ${g.nom} — ${(sousCategorieLabel(g) || categorieLabel(g.categorie)).toLowerCase()}, ${g.couleur_principale.toLowerCase()} (${g.code_hex}), ${g.matiere || 'matière non précisée'}, coupe ${String(g.coupe || '').toLowerCase()}`).join('\n');
  return `Image 1 : photo de référence de la personne. Image 2 : planche des vêtements détourés sur fond blanc.

Habille la personne de l'image 1 avec EXACTEMENT les pièces de l'image 2 :
${pieces}

Contraintes impératives :
- Conserver à l'identique le visage, la coiffure, le teint, la morphologie, la pose et le cadrage de l'image 1.
- Reproduire fidèlement chaque pièce : couleur exacte (codes hex indiqués), matière, texture, coupe et longueur ; aucun logo ni élément ajouté.
- Superposition réaliste : la couche extérieure par-dessus le haut, tombé naturel du tissu, plis cohérents avec la pose.
- Rendu photoréaliste de lookbook éditorial : lumière de studio douce et diffuse, fond uni blanc cassé (#FAF9F6), ombres légères au sol.
- Une seule image, format portrait 4:5, haute définition.`;
}
