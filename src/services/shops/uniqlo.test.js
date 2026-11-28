import { describe, expect, it } from 'vitest';
import { colorFromUrl, findPrice, parseUniqlo, priceApiUrl, uniqloInfo } from './uniqlo.js';
import { rankImages, simplifyName } from '../productImport.js';
import { photoKind, recolorData } from '../../lib/recolor.js';

const URL0 = 'https://www.uniqlo.com/fr/fr/products/E487326-000/00?colorDisplayCode=34';
const HTML = `<img src="https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/487326/chip/goods_69_487326_chip.jpg">
<span>69 BLEU MARINE</span><span>34 MARRON</span>
<img src="https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/487326/item/eugoods_34_487326_3x4.jpg">
<img src="https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/487326/sub/eugoods_487326_sub1_3x4.jpg">
<img src="https://image.uniqlo.com/UQ/ST3/WesternCommon/imagesgoods/487326/sub/goods_487326_sub1_3x4.jpg">`;

describe('UNIQLO', () => {
  it('reconnaît une fiche produit', () => {
    expect(uniqloInfo(URL0)).toEqual({ region: 'fr', lang: 'fr', productId: 'E487326-000', code: '487326', priceGroup: '00' });
    expect(uniqloInfo('https://example.com/fr/fr/products/E487326-000/00')).toBeNull();
    expect(colorFromUrl(URL0)).toBe('34');
    expect(priceApiUrl(uniqloInfo(URL0))).toContain('/fr/api/commerce/v5/fr/products/E487326-000/price-groups/00/');
  });
  it('liste coloris, photos à plat et photos portées sans doublon', () => {
    const r = parseUniqlo(HTML, uniqloInfo(URL0));
    expect(r.colors.map((c) => [c.code, c.name])).toEqual([['69', 'Bleu marine'], ['34', 'Marron']]);
    expect(r.colors[1].item).toBe('https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/487326/item/eugoods_34_487326_3x4.jpg');
    expect(r.sub).toHaveLength(1);
  });
  it('lit un prix dans un JSON de forme inconnue (promo prioritaire)', () => {
    expect(findPrice({ result: { items: [{ prices: { base: { value: 49.9, currency: { code: 'EUR' } }, promo: { value: 39.9 } } }] } })).toEqual({ prix: 39.9, devise: 'EUR' });
    expect(findPrice({ prices: { base: { value: 49.9, currency: { code: 'EUR' } }, promo: null } })).toEqual({ prix: 49.9, devise: 'EUR' });
    expect(findPrice({ a: 1 })).toBeNull();
  });
});

describe('noms et photos', () => {
  it('simplifie les noms', () => {
    expect(simplifyName('Blouson court (Col simple) pour Unisexe | UNIQLO FR', 'UNIQLO')).toBe('Blouson court');
    expect(simplifyName('UNIQLO Pull col rond en laine mérinos - Homme', 'UNIQLO')).toBe('Pull col rond');
    expect(simplifyName('Jean slim', '')).toBe('Jean slim');
  });
  it('met la photo à plat avant les photos portées', () => {
    expect(rankImages(['https://x/sub/model1.jpg', 'https://x/item/a.jpg'])[0]).toBe('https://x/item/a.jpg');
  });
});

describe('recoloration', () => {
  it('change la teinte du vêtement et garde le fond', () => {
    // 3 × 3 : fond blanc, centre rouge
    const d = new Uint8ClampedArray(9 * 4).fill(255);
    d.set([200, 30, 30, 255], 4 * 4);
    recolorData(d, 3, 3, '#1F2A44');
    expect([...d.slice(0, 4)]).toEqual([255, 255, 255, 255]);
    const [r, , b] = d.slice(16, 19);
    expect(b).toBeGreaterThan(r);
  });
});

describe('photo à plat ou portée', () => {
  const img = (w, h, paint) => { const d = new Uint8ClampedArray(w * h * 4).fill(255); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = paint(x, y); if (c) d.set([...c, 255], (y * w + x) * 4); } return d; };
  it('vêtement seul au centre = à plat, même marron', () => {
    const d = img(20, 20, (x, y) => (x > 4 && x < 15 && y > 4 && y < 15 ? [120, 80, 50] : null));
    expect(photoKind(d, 20, 20).flat).toBe(true);
  });
  it('silhouette coupée par le bas du cadre = portée', () => {
    const d = img(20, 20, (x, y) => (x > 6 && x < 13 && y > 3 ? [30, 40, 70] : null));
    expect(photoKind(d, 20, 20).flat).toBe(false);
  });
  it('vêtement + visage (peau partielle) = portée', () => {
    const d = img(20, 20, (x, y) => (x > 6 && x < 13 && y > 1 && y < 5 ? [220, 170, 140] : x > 4 && x < 15 && y >= 5 && y < 16 ? [30, 40, 70] : null));
    expect(photoKind(d, 20, 20).flat).toBe(false);
  });
});
