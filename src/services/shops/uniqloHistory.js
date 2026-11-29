// Import par lot depuis l'historique d'achats UNIQLO (Mon compte › Historique des achats › Produits).
//
// La page est derrière la connexion de l'utilisateur : l'app ne peut pas la lire elle-même. Un favori
// (bookmarklet) exécuté SUR cette page lit les tuiles produit et ouvre l'app avec la liste dans l'adresse
// (#/ajouter?lot=…, encodée en base64url). Rien ne transite par un serveur.
//
// Structure constatée sur uniqlo.com/fr (novembre 2026) — une tuile par article acheté :
//   <a class="fr-ec-product-tile" href="…/products/E465185-000/00">
//     <img src="…/imagesgoods/465185/item/eugoods_58_465185_3x4.jpg">   ← photo à plat du coloris acheté
//     <h3>T-shirt oversize AIRism en coton</h3>
//     <p>ID du produit: 482295</p> <p>Coloris: 58 VERT FONCÉ</p> <p>Taille: Homme M</p>
//     [<p>Longueur: Regular</p>] <p>Date d'achat: 04/09/2026</p> <p>Lieu de l'achat: …</p>
// L'« ID du produit » affiché diffère parfois du code du lien et de l'image (482295 ↔ 465185) :
// le code de référence est celui du lien (E465185), le même que dans lien_achat des fiches existantes.

import { normalize } from '../../lib/color.js';

/** Code produit (6 chiffres) d'un lien UNIQLO (…/products/E465185-000/00) ; '' sinon. */
export function productCode(url = '') {
  return (String(url).match(/\/products\/E?(\d{6})-\d{3}/i) || [])[1] || '';
}

/** Code coloris d'un lien (?colorDisplayCode=58) ou d'une image (eugoods_58_465185) ; '' sinon. */
export function colorCodeOf(url = '') {
  const s = String(url);
  return (s.match(/[?&]colorDisplayCode=(\d{2})/) || s.match(/goods_(\d{2})_\d{6}/) || [])[1] || '';
}

/** Articles hors dressing (rangement, sous-vêtements…) : décochés par défaut. */
export const NON_VETEMENT = /\b(pochon|pochette de rangement|housse|cintre|trousse|parapluie|masque|caleçons?|calecons?|slips?|boxers?|culottes?|soutien-gorge|brassi[eè]re|chaussettes?|socquettes?|collants?)\b/i;

const cap = (s) => { const t = String(s || '').trim().toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); };
const isoDate = (fr) => { const m = String(fr || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? `${m[3]}-${m[2]}-${m[1]}` : ''; };

/**
 * Article brut du favori → article normalisé.
 * raw : { u: lien, i: image, n: nom, id: ID affiché, c: « 58 VERT FONCÉ », s: « Homme M », l: longueur, d: « 04/09/2026 » }
 */
export function normalizeItem(raw, index = 0) {
  const url = String(raw.u || '');
  const code = productCode(url) || (String(raw.i || '').match(/imagesgoods\/(\d{6})\//) || [])[1] || '';
  const [, colorCode = '', colorName = ''] = String(raw.c || '').match(/^\s*(\d{2})?\s*(.*)$/) || [];
  const cc = colorCode || colorCodeOf(raw.i);
  const nom = String(raw.n || '').trim();
  const lien = code ? `https://www.uniqlo.com/fr/fr/products/E${code}-000/00${cc ? `?colorDisplayCode=${cc}` : ''}` : url;
  return {
    key: `${index}-${code}-${cc}-${raw.s || ''}-${raw.d || ''}`,
    nom,
    image: String(raw.i || ''),
    lien,
    code,
    colorCode: cc,
    couleur: cap(colorName),
    idAffiche: String(raw.id || ''),
    taille: String(raw.s || '').replace(/^(homme|femme|enfant|unisexe)\s+/i, '').trim(),
    longueur: String(raw.l || '').trim(),
    dateAchat: isoDate(raw.d),
    nonVetement: NON_VETEMENT.test(nom),
  };
}

// ------------------------------------------------------------------ transport (favori → app)
const b64url = {
  enc: (s) => btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''),
  dec: (s) => decodeURIComponent(escape(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')))),
};
export const encodeLot = (lot) => b64url.enc(JSON.stringify(lot));

/** Liste reçue dans l'adresse → articles normalisés (vide si illisible). */
export function decodeLot(str) {
  try {
    const lot = JSON.parse(b64url.dec(str));
    return (lot.items || []).map(normalizeItem).filter((x) => x.image || x.lien);
  } catch {
    return [];
  }
}

/**
 * Code du favori à installer. appUrl = adresse de l'app (sans #). Le script lit les tuiles de la page,
 * puis ouvre l'app avec la liste ; il n'envoie rien ailleurs.
 */
export function bookmarkletCode(appUrl) {
  const src = `(()=>{const T=[...document.querySelectorAll('a.fr-ec-product-tile')].map(a=>{const g=r=>{const p=[...a.querySelectorAll('p')].find(p=>r.test(p.textContent.trim()));return p?p.textContent.split(':').slice(1).join(':').trim():''};const i=a.querySelector('img');return{u:a.href,i:i?(i.currentSrc||i.src):'',n:((a.querySelector('h3')||{}).textContent||'').trim(),id:g(/^ID/),c:g(/^Colo/),s:g(/^(Taille|Size)/),l:g(/^(Longueur|Length)/),d:g(/^Date/)}}).filter(x=>x.i||x.u);if(!T.length){alert('Garde-robe : aucun article trouvé. Ouvre Mon compte › Historique des achats › Produits, puis clique à nouveau sur le favori.');return}const j=JSON.stringify({v:1,src:'uniqlo',items:T});const b=btoa(unescape(encodeURIComponent(j))).replace(/\\+/g,'-').replace(/\\//g,'_').replace(/=+$/,'');window.open(${JSON.stringify(appUrl)}+'#/ajouter?lot='+b,'_blank')})()`;
  return `javascript:${encodeURIComponent(src)}`;
}

// ------------------------------------------------------------------ dédoublonnage
/** Code produit d'une fiche : son lien d'achat, ou celui de la pièce dont elle est un dupliqué. */
function garmentCode(g, byId) {
  return productCode(g.lien_achat) || (g.duplique_de && byId[g.duplique_de] ? productCode(byId[g.duplique_de].lien_achat) : '');
}

/**
 * Pré-sélection du lot :
 *  • « deja »   : article déjà présent dans le dressing (même code produit ; coloris par code, sinon par nom,
 *                 sinon seule ligne restante de ce produit) → décoché ;
 *  • « horsDressing » : pochon, sous-vêtement… → décoché ;
 *  • « doublon » : même produit, même coloris qu'une ligne précédente (autre taille ou autre achat) →
 *                 décoché, à cocher si l'on possède vraiment 2 exemplaires ;
 *  • « aRefaire » : déjà présent, mais créé par un import groupé sans choix de photo (date_achat renseignée,
 *                 photo_validee absente) → coché : la photo est à choisir, la fiche est refaite au même identifiant.
 * @returns items enrichis { statut: 'nouveau'|'deja'|'aRefaire'|'horsDressing'|'doublon', dejaId, selected }
 */
export function preselect(items, garments) {
  const byId = Object.fromEntries(garments.map((g) => [g.id, g]));
  const out = items.map((it) => ({ ...it, statut: it.nonVetement ? 'horsDressing' : 'nouveau', dejaId: null }));
  const free = (code) => out.filter((it) => it.statut === 'nouveau' && it.code === code);
  // Pièces archivées comprises : elles ont bien été ajoutées un jour
  const owned = garments.map((g) => ({ g, code: garmentCode(g, byId) })).filter((x) => x.code);

  // 1. Correspondance exacte (code coloris dans le lien, ou nom de couleur identique)
  const later = [];
  for (const { g, code } of owned) {
    const cc = colorCodeOf(g.lien_achat);
    const hit = free(code).find((it) => (cc && it.colorCode === cc) || normalize(it.couleur) === normalize(g.couleur_principale));
    if (hit) { hit.statut = 'deja'; hit.dejaId = g.id; } else later.push({ g, code });
  }
  // 2. Fiche dont la couleur a été renommée (« Indigo » pour « Bleu marine ») : seule ligne restante du produit
  for (const { g, code } of later) {
    const rest = free(code);
    if (rest.length === 1) { rest[0].statut = 'deja'; rest[0].dejaId = g.id; }
  }
  // 3. Doublons dans le lot : même produit et même coloris qu'une ligne précédente
  const seen = new Map();
  for (const it of out) {
    const k = `${it.code}-${it.colorCode}`;
    if (it.code && seen.has(k) && it.statut === 'nouveau') it.statut = 'doublon';
    if (it.code) seen.set(k, true);
  }
  // 4. Pièces importées en lot avant le choix de photo : à refaire
  for (const it of out) {
    const g = it.statut === 'deja' && byId[it.dejaId];
    if (g && g.date_achat && !g.photo_validee) it.statut = 'aRefaire';
  }
  return out.map((it) => ({ ...it, selected: it.statut === 'nouveau' || it.statut === 'aRefaire' }));
}
