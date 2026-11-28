// Lecteur spécifique UNIQLO : la page ne contient ni JSON-LD ni prix, mais ses images suivent
// des motifs stables (constatés sur uniqlo.com/fr, novembre 2026) :
//   photo à plat (fond neutre) par coloris : …/imagesgoods/{code}/item/eugoods_{coloris}_{code}_3x4.jpg
//   pastille de coloris                    : …/imagesgoods/{code}/chip/goods_{coloris}_{code}_chip.jpg
//   photos portées                         : …/imagesgoods/{code}/sub/…_3x4.jpg
// Le prix vient de l'API commerce publique du site (lue via le relais, réponse JSON). Son format
// n'est pas documenté : la lecture est défensive et, à défaut, l'appelant peut demander à Gemini.

const IMG = 'https://image.uniqlo.com/UQ/ST3';

/** { region, lang, productId, priceGroup, code } si le lien est une fiche UNIQLO, sinon null. */
export function uniqloInfo(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (!/(^|\.)uniqlo\.com$/i.test(u.hostname)) return null;
  const m = u.pathname.match(/^\/([a-z]{2})\/([a-z]{2})\/products\/(E?(\d{6})-\d{3})(?:\/(\d{2}))?/i);
  if (!m) return null;
  return { region: m[1].toLowerCase(), lang: m[2].toLowerCase(), productId: m[3].toUpperCase(), code: m[4], priceGroup: m[5] || '00' };
}

export const itemImage = (code, color) => `${IMG}/eu/imagesgoods/${code}/item/eugoods_${color}_${code}_3x4.jpg`;
export const chipImage = (code, color) => `${IMG}/WesternCommon/imagesgoods/${code}/chip/goods_${color}_${code}_chip.jpg`;

/** Coloris (code + nom) et photos portées trouvés dans le HTML de la page. */
export function parseUniqlo(html, info) {
  const { code } = info;
  const codes = [...new Set([...html.matchAll(new RegExp(`goods_(\\d{2})_${code}`, 'g'))].map((m) => m[1]))];
  const colors = codes.map((c) => {
    // Nom affiché sous la forme « 69 BLEU MARINE »
    const n = html.match(new RegExp(`\\b${c}\\s+([A-ZÀÂÇÉÈÊËÎÏÔÛÙÜ][A-ZÀÂÇÉÈÊËÎÏÔÛÙÜ' -]{2,28}[A-ZÀÂÇÉÈÊËÎÏÔÛÙÜ])`));
    const name = n ? n[1].trim().toLowerCase().replace(/^./, (x) => x.toUpperCase()) : '';
    return { code: c, name, chip: chipImage(code, c), item: itemImage(code, c) };
  });
  const subs = [...new Set([...html.matchAll(new RegExp(`https://image\\.uniqlo\\.com/[^"'\\s?]*imagesgoods/${code}/sub/[^"'\\s?]+\\.jpg`, 'g'))].map((m) => m[0]))];
  // Une même photo portée existe en eu/ et WesternCommon/ : on garde un exemplaire par nom de fichier
  const seen = new Set();
  const sub = subs.filter((u) => { const f = u.split('/').pop().replace(/^(eu)?goods_/, ''); if (seen.has(f)) return false; seen.add(f); return true; });
  return { colors, sub: sub.slice(0, 8) };
}

/** Coloris présélectionné : celui du lien (?colorDisplayCode=69) s'il existe, sinon le premier. */
export function colorFromUrl(url) {
  try { return new URL(url).searchParams.get('colorDisplayCode') || null; } catch { return null; }
}

/** Cherche un prix dans une réponse JSON de forme inconnue (base / promo { value }). */
export function findPrice(obj) {
  const found = [];
  const walk = (o, key = '', depth = 0) => {
    if (!o || typeof o !== 'object' || depth > 8) return;
    if (/price|base|promo/i.test(key) && typeof o.value === 'number' && o.value > 0) found.push({ key, value: o.value, currency: o.currency?.code || o.currency || 'EUR' });
    for (const [k, v] of Object.entries(o)) walk(v, k, depth + 1);
  };
  walk(obj);
  if (!found.length) return null;
  const promo = found.find((f) => /promo/i.test(f.key));
  const pick = promo || found.find((f) => /base/i.test(f.key)) || found[0];
  return { prix: pick.value, devise: typeof pick.currency === 'string' ? pick.currency : 'EUR' };
}

export const priceApiUrl = (info) =>
  `https://www.uniqlo.com/${info.region}/api/commerce/v5/${info.lang}/products/${info.productId}/price-groups/${info.priceGroup}/l2s?withPrices=true&withStocks=false&httpFailure=true`;
