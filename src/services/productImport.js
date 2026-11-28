// Import d'un vêtement depuis le lien d'une boutique en ligne.
//
// 1. La page produit est lue via le relais Cloudflare de l'utilisateur (cloudflare-relay/worker.js) :
//    le navigateur ne peut pas lire directement un autre site (CORS).
// 2. Analyse locale, sans IA : données structurées schema.org (JSON-LD « Product »), puis balises
//    OpenGraph / produit, puis images de la page en dernier recours.
// 3. Correspondance avec la fiche : nom, marque, prix, matière, couleur, catégorie et sous-catégorie
//    (mots-clés), lien d'achat. L'IA complète ensuite le reste à partir de la photo choisie.

import { SOUS_CATEGORIES } from '../data/schema.js';

export class ImportError extends Error {}

const clean = (s) => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');

/** Requête via le relais ; renvoie la réponse (contenu + URL finale après redirections). */
export async function relayFetch(relay, url) {
  if (!relay?.url || !relay?.key) throw new ImportError('Relais d’import non configuré : Réglages → Import depuis un lien.');
  let res;
  try {
    res = await fetch(`${relay.url.replace(/\/+$/, '')}/?url=${encodeURIComponent(url)}`, { headers: { 'X-Relay-Key': relay.key } });
  } catch {
    throw new ImportError('Relais injoignable : vérifie la connexion et l’adresse du relais.');
  }
  if (!res.ok) {
    // Message texte : erreur du relais lui-même ; sinon, réponse de la boutique transmise telle quelle
    const fromRelay = (res.headers.get('Content-Type') || '').startsWith('text/plain');
    const msg = fromRelay ? await res.text().catch(() => '') : '';
    if (res.status === 401) throw new ImportError('Clé du relais refusée : vérifie la clé dans Réglages.');
    if (fromRelay && msg) throw new ImportError(msg);
    if ([403, 429, 503].includes(res.status)) throw new ImportError(`La boutique bloque la lecture automatique (${res.status}). Ajoute la photo depuis ta galerie.`);
    throw new ImportError(`La boutique a répondu ${res.status} : vérifie le lien.`);
  }
  return res;
}

/** Vérifie la configuration du relais sans appeler de boutique. */
export async function testRelay(relay) {
  const res = await relayFetch(relay, 'https://example.com/?ping=garde-robe');
  return (await res.text()) === 'ok';
}

// ------------------------------------------------------------------ analyse de la page
function jsonLdNodes(doc) {
  const out = [];
  const walk = (n) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) { n.forEach(walk); return; }
    out.push(n);
    if (n['@graph']) walk(n['@graph']);
    if (n.hasVariant) walk(n.hasVariant);
  };
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    try { walk(JSON.parse(s.textContent.trim().replace(/;\s*$/, ''))); } catch { /* bloc mal formé : ignoré */ }
  });
  return out;
}

const typeIs = (n, t) => [].concat(n['@type'] || []).some((x) => String(x).toLowerCase() === t);
const textOf = (v) => (typeof v === 'string' ? v : v?.name || v?.['@value'] || '');
const imagesOf = (v) => [].concat(v || []).map((x) => (typeof x === 'string' ? x : x?.contentUrl || x?.url)).filter(Boolean);

function offerOf(node) {
  const offers = [].concat(node.offers || []).flatMap((o) => (o?.offers ? [].concat(o.offers) : [o]));
  for (const o of offers) {
    const p = o?.price ?? o?.lowPrice ?? o?.priceSpecification?.price;
    const n = Number(String(p ?? '').replace(',', '.').replace(/[^\d.]/g, ''));
    if (Number.isFinite(n) && n > 0) return { prix: n, devise: o.priceCurrency || o.priceSpecification?.priceCurrency || '' };
  }
  return null;
}

/**
 * Données produit extraites d'une page HTML.
 * @returns { nom, marque, prix, devise, couleur, matiere, description, categorie, images[], url }
 */
export function parseProductPage(html, pageUrl) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const abs = (u) => { try { return new URL(u.startsWith('//') ? `https:${u}` : u, pageUrl).href; } catch { return null; } };
  const meta = (...names) => {
    for (const n of names) {
      const el = doc.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
      if (el?.content) return clean(el.content);
    }
    return '';
  };
  const nodes = jsonLdNodes(doc);
  const product = nodes.find((n) => typeIs(n, 'product') || typeIs(n, 'productgroup') || typeIs(n, 'individualproduct'));
  const variant = product?.hasVariant ? [].concat(product.hasVariant)[0] : null;
  const crumbs = nodes.find((n) => typeIs(n, 'breadcrumblist'))?.itemListElement;
  const breadcrumb = [].concat(crumbs || []).map((i) => textOf(i?.item) || i?.name).filter(Boolean).join(' › ');

  const offer = (product && (offerOf(product) || (variant && offerOf(variant)))) || null;
  const metaPrice = Number((meta('product:price:amount', 'og:price:amount', 'price') || '').replace(',', '.'));
  const images = [
    ...imagesOf(product?.image), ...imagesOf(variant?.image),
    ...[...doc.querySelectorAll('meta[property="og:image"], meta[property="og:image:secure_url"], meta[name="twitter:image"]')].map((m) => m.content),
    doc.querySelector('link[rel="image_src"]')?.href,
  ].filter(Boolean);
  // Dernier recours : grandes images de la page
  if (images.length < 2) {
    doc.querySelectorAll('img').forEach((img) => {
      const src = img.getAttribute('data-src') || img.getAttribute('src') || '';
      const w = Number(img.getAttribute('width') || 0);
      if (src && !/\.svg|sprite|logo|icon|pixel/i.test(src) && (w === 0 || w >= 300)) images.push(src);
    });
  }
  const uniq = [...new Set(images.map(abs).filter((u) => u && /^https?:/.test(u)))].slice(0, 12);

  return {
    nom: clean(textOf(product?.name) || meta('og:title', 'twitter:title') || doc.title),
    marque: clean(textOf(product?.brand) || meta('product:brand', 'og:brand', 'brand') || meta('og:site_name')),
    prix: offer?.prix || (Number.isFinite(metaPrice) && metaPrice > 0 ? metaPrice : null),
    devise: offer?.devise || meta('product:price:currency', 'og:price:currency'),
    couleur: clean(textOf(product?.color) || textOf(variant?.color) || meta('product:color')),
    matiere: clean(textOf(product?.material) || textOf(variant?.material)),
    description: clean(textOf(product?.description) || meta('og:description', 'description')).slice(0, 600),
    categorie: clean(`${textOf(product?.category)} ${breadcrumb}`),
    images: uniq,
    url: abs(doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '') || pageUrl,
  };
}

// ------------------------------------------------------------------ correspondance avec la fiche
// Mots-clés → (catégorie, sous-catégorie) ; l'ordre compte (le plus spécifique d'abord).
const MOTS_CLES = [
  [/doudoune|puffer/, 'Vestes & Manteaux', 'Doudoune'], [/parka/, 'Vestes & Manteaux', 'Parka'], [/trench/, 'Vestes & Manteaux', 'Trench'],
  [/manteau|caban|coat/, 'Vestes & Manteaux', 'Manteau'], [/blazer|veste de costume/, 'Vestes & Manteaux', 'Blazer'],
  [/surchemise|overshirt/, 'Vestes & Manteaux', 'Surchemise'], [/blouson|bomber|teddy|perfecto/, 'Vestes & Manteaux', 'Blouson'],
  [/veste|jacket/, 'Vestes & Manteaux', 'Veste'],
  [/combinaison|jumpsuit/, 'Ensembles', 'Combinaison'], [/costume|suit\b/, 'Ensembles', 'Costume'], [/robe|dress/, 'Ensembles', 'Robe'],
  [/jogging|jogger|pantalon de survêtement/, 'Bas', 'Jogging'], [/\bjeans?\b|denim/, 'Bas', 'Jean'], [/cargo/, 'Bas', 'Cargo'],
  [/chino/, 'Bas', 'Chino'], [/short|bermuda/, 'Bas', 'Short'], [/jupe|skirt/, 'Bas', 'Jupe'], [/pantalon|trousers|pants/, 'Bas', 'Pantalon'],
  [/sweat|hoodie|capuche/, 'Hauts', 'Sweat'], [/cardigan|gilet/, 'Hauts', 'Cardigan'], [/polo/, 'Hauts', 'Polo'],
  [/pull|maille|knit|sweater|jumper|col roulé/, 'Hauts', 'Pull'], [/chemise|shirt(?!.*t-shirt)/, 'Hauts', 'Chemise'],
  [/blouse/, 'Hauts', 'Blouse'], [/débardeur|debardeur|tank/, 'Hauts', 'Débardeur'], [/t-shirt|tee-shirt|tshirt|\btee\b/, 'Hauts', 'T-shirt'],
  [/basket|sneaker/, 'Chaussures', 'Baskets'], [/running/, 'Chaussures', 'Running'], [/bottine|boots?\b|chelsea/, 'Chaussures', 'Bottines'],
  [/mocassin|loafer/, 'Chaussures', 'Mocassins'], [/derby|richelieu/, 'Chaussures', 'Derbies'], [/sandale/, 'Chaussures', 'Sandales'],
  [/escarpin/, 'Chaussures', 'Escarpins'],
  [/écharpe|echarpe|foulard|scarf/, 'Accessoires', 'Écharpe'], [/bonnet|beanie/, 'Accessoires', 'Bonnet'], [/ceinture|belt/, 'Accessoires', 'Ceinture'],
  [/casquette|cap\b/, 'Accessoires', 'Casquette'], [/\bsac\b|bag/, 'Accessoires', 'Sac'],
];
const MATIERES = ['laine mérinos', 'cachemire', 'mérinos', 'laine', 'coton biologique', 'coton', 'lin', 'soie', 'denim', 'cuir', 'daim', 'velours', 'polyester', 'viscose', 'élasthanne', 'nylon', 'polyamide', 'acrylique', 'tencel', 'lyocell'];

/** Valeurs de fiche déduites de la page + liste des champs à protéger de l'analyse IA. */
export function productToGarment(p) {
  const fields = {}, touched = [];
  const put = (k, v) => { if (v !== '' && v != null) { fields[k] = v; touched.push(k); } };
  const marque = p.marque && !/^(www\.|https?:)/i.test(p.marque) ? p.marque : '';
  let nom = p.nom;
  if (marque && nom.toLowerCase().startsWith(marque.toLowerCase())) nom = nom.slice(marque.length).replace(/^[\s\-–|:]+/, '');
  nom = nom.split(/\s[|–-]\s/)[0]; // « Pull col rond - Marque | Boutique » → « Pull col rond »
  put('nom', clean(nom).slice(0, 90));
  put('marque', marque);
  put('lien_achat', p.url);
  if (p.prix && (!p.devise || /EUR|€/i.test(p.devise))) put('prix_achat', Math.round(p.prix * 100) / 100);
  // Le nom du produit prime ; la catégorie de la boutique (fil d'Ariane) ne sert qu'à défaut
  const name = p.nom.toLowerCase();
  const hit = MOTS_CLES.find(([re]) => re.test(name)) || MOTS_CLES.find(([re]) => re.test(p.categorie.toLowerCase()));
  if (hit && SOUS_CATEGORIES[hit[1]]?.includes(hit[2])) { put('categorie', hit[1]); put('sous_categorie', hit[2]); }
  const matText = `${p.matiere} ${p.description}`.toLowerCase();
  const mat = p.matiere || MATIERES.find((m) => matText.includes(m));
  if (mat) put('matiere', mat.charAt(0).toUpperCase() + mat.slice(1));
  if (p.couleur) put('couleur_principale', p.couleur.charAt(0).toUpperCase() + p.couleur.slice(1));
  return { fields, touched };
}

/** Lit la page produit via le relais, puis télécharge les vignettes (4 en parallèle). */
export async function importProduct(relay, url, { onStatus } = {}) {
  onStatus?.('Lecture de la page…');
  const res = await relayFetch(relay, url);
  const finalUrl = res.headers.get('X-Final-Url') || url;
  const product = parseProductPage(await res.text(), finalUrl);
  if (!product.images.length) throw new ImportError('Aucune photo trouvée sur cette page : ajoute la photo depuis ta galerie.');
  onStatus?.('Téléchargement des photos…');
  const blobs = [];
  for (let i = 0; i < product.images.length; i += 4) {
    const batch = await Promise.all(product.images.slice(i, i + 4).map(async (u) => {
      try {
        const r = await relayFetch(relay, u);
        const b = await r.blob();
        return b.type.startsWith('image/') && b.size > 3000 ? { url: u, blob: b } : null;
      } catch { return null; }
    }));
    blobs.push(...batch.filter(Boolean));
  }
  if (!blobs.length) throw new ImportError('Photos inaccessibles via le relais : ajoute la photo depuis ta galerie.');
  return { product, photos: blobs, ...productToGarment(product) };
}

/** Premier lien http(s) d'un texte partagé (« Regarde ce pull https://… »). */
export const firstUrl = (text) => (String(text || '').match(/https?:\/\/[^\s<>"]+/) || [null])[0];
