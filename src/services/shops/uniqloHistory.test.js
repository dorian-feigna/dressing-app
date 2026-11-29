// Import par lot depuis l'historique d'achats UNIQLO : lecture des tuiles, transport, présélection.
import { describe, expect, it } from 'vitest';
import { bookmarkletCode, colorCodeOf, decodeLot, encodeLot, normalizeItem, preselect, productCode } from './uniqloHistory.js';

const IMG = (code, cc) => `https://image.uniqlo.com/UQ/ST3/eu/imagesgoods/${code}/item/eugoods_${cc}_${code}_3x4.jpg`;
const LINK = (code) => `https://www.uniqlo.com/fr/fr/products/E${code}-000/00`;
const tile = (code, cc, couleur, n, s, d, id = code) => ({ u: LINK(code), i: IMG(code, cc), n, id, c: `${cc} ${couleur}`, s, l: '', d });

// Extrait représentatif d'une page Historique › Produits (structure réelle, novembre 2026)
const RAW = [
  tile('487326', '69', 'BLEU MARINE', 'Blouson court (Col simple)', 'Homme M', '21/11/2026'),
  tile('479620', '69', 'BLEU MARINE', 'Jogging large', 'Femme M', '16/11/2026', '487617'),
  tile('488746', '09', 'NOIR', 'Pochon de rangement PUFFERTECH', 'Homme L', '16/09/2026', '492313'),
  tile('465185', '09', 'NOIR', 'T-shirt oversize AIRism en coton', 'Homme M', '16/09/2026', '482295'),
  tile('465185', '00', 'BLANC', 'T-shirt oversize AIRism en coton', 'Homme M', '16/09/2026', '482295'),
  tile('484875', '32', 'BEIGE', 'Pantalon Barrel', 'Homme M', '04/09/2026', '490634'),
  tile('484875', '09', 'NOIR', 'Pantalon Barrel', 'Homme M', '04/09/2026', '490634'),
  tile('465185', '58', 'VERT FONCÉ', 'T-shirt oversize AIRism en coton', 'Homme M', '04/09/2026', '482295'),
  tile('465185', '58', 'VERT FONCÉ', 'T-shirt oversize AIRism en coton', 'Homme L', '04/09/2026', '482295'),
  tile('482920', '38', 'MARRON FONCÉ', 'Pantalon Relax en lin mélangé', 'Homme M', '28/05/2026'),
  { ...tile('439661', '69', 'BLEU MARINE', 'Caleçon', 'Homme M', '07/03/2026', '482587'), u: 'https://www.uniqlo.com/fr/fr/products/E439661-000/01' },
  tile('465185', '09', 'NOIR', 'T-shirt oversize AIRism en coton', 'Homme M', '07/03/2026', '475355'),
];

// Fiches déjà présentes (extrait du dressing réel) : couleur renommée, dupliqué sans lien d'achat
const DRESSING = [
  { id: 'vet_016', nom: 'Blouson court', couleur_principale: 'Bleu marine', lien_achat: LINK('487326') },
  { id: 'vet_017', nom: 'Jogging large', couleur_principale: 'Indigo', lien_achat: LINK('479620') },
  { id: 'vet_018', nom: 'T-shirt oversize', couleur_principale: 'Noir', lien_achat: LINK('465185') },
  { id: 'vet_019', nom: 'T-shirt oversize', couleur_principale: 'Blanc', lien_achat: LINK('465185') },
  { id: 'vet_020', nom: 'Pantalon Barrel', couleur_principale: 'Beige', lien_achat: LINK('484875') },
  { id: 'vet_021', nom: 'Pantalon Barrel', couleur_principale: 'Noir', lien_achat: '', duplique_de: 'vet_020' },
  { id: 'vet_001', nom: 'Pull col rond', couleur_principale: 'Bleu marine' },
];

describe('historique UNIQLO', () => {
  it('codes produit et coloris', () => {
    expect(productCode(LINK('465185'))).toBe('465185');
    expect(productCode('https://exemple.fr')).toBe('');
    expect(colorCodeOf(`${LINK('465185')}?colorDisplayCode=58`)).toBe('58');
    expect(colorCodeOf(IMG('465185', '00'))).toBe('00');
  });

  it('tuile → article : code du lien (pas l’ID affiché), coloris, taille, date ISO, lien avec coloris', () => {
    const it = normalizeItem(RAW[1]);
    expect(it).toMatchObject({
      code: '479620', idAffiche: '487617', colorCode: '69', couleur: 'Bleu marine', taille: 'M', dateAchat: '2026-11-16',
      lien: 'https://www.uniqlo.com/fr/fr/products/E479620-000/00?colorDisplayCode=69', nonVetement: false,
    });
    expect(normalizeItem(RAW[2]).nonVetement).toBe(true);  // pochon
    expect(normalizeItem(RAW[10]).nonVetement).toBe(true); // caleçon
  });

  it('transport base64url aller-retour (accents, ™)', () => {
    const lot = { v: 1, items: [{ ...RAW[7], n: 'Pull en maille Soufflé Yarn™' }] };
    const back = decodeLot(encodeLot(lot));
    expect(back[0]).toMatchObject({ nom: 'Pull en maille Soufflé Yarn™', couleur: 'Vert foncé' });
    expect(decodeLot('pas-du-base64!')).toEqual([]);
  });

  it('présélection : déjà ajoutés, hors dressing et doublons décochés', () => {
    const res = preselect(RAW.map(normalizeItem), DRESSING);
    const by = (i) => res[i];
    expect(by(0)).toMatchObject({ statut: 'deja', dejaId: 'vet_016', selected: false });
    expect(by(1)).toMatchObject({ statut: 'deja', dejaId: 'vet_017' }); // « Indigo » : seule ligne de ce produit
    expect(by(2).statut).toBe('horsDressing');
    expect(by(3)).toMatchObject({ statut: 'deja', dejaId: 'vet_018' });
    expect(by(4)).toMatchObject({ statut: 'deja', dejaId: 'vet_019' });
    expect(by(5)).toMatchObject({ statut: 'deja', dejaId: 'vet_020' });
    expect(by(6)).toMatchObject({ statut: 'deja', dejaId: 'vet_021' }); // dupliqué : code repris de la source
    expect(by(7)).toMatchObject({ statut: 'nouveau', selected: true });
    expect(by(8)).toMatchObject({ statut: 'doublon', selected: false }); // même T-shirt vert, autre taille
    expect(by(9)).toMatchObject({ statut: 'nouveau', selected: true });
    expect(by(10).statut).toBe('horsDressing');
    expect(by(11)).toMatchObject({ statut: 'doublon', selected: false }); // 2e T-shirt noir (achat de mars)
  });

  it('pièces importées en lot sans choix de photo : à refaire (même identifiant), cochées', () => {
    const dressing = [
      ...DRESSING,
      { id: 'vet_022', couleur_principale: 'Vert foncé', lien_achat: `${LINK('465185')}?colorDisplayCode=58`, date_achat: '2026-09-04' },
      { id: 'vet_023', couleur_principale: 'Marron foncé', lien_achat: `${LINK('482920')}?colorDisplayCode=38`, date_achat: '2026-05-28', photo_validee: true },
    ];
    const res = preselect(RAW.map(normalizeItem), dressing);
    expect(res[7]).toMatchObject({ statut: 'aRefaire', dejaId: 'vet_022', selected: true });
    expect(res[9]).toMatchObject({ statut: 'deja', dejaId: 'vet_023', selected: false }); // photo déjà choisie
    expect(res[0].statut).toBe('deja'); // ajouté à la main (sans date_achat) : intact
  });

  it('le favori est une URL javascript: qui ouvre l’app avec la liste', () => {
    const code = bookmarkletCode('https://exemple.github.io/dressing-app/');
    expect(code.startsWith('javascript:')).toBe(true);
    const src = decodeURIComponent(code.slice(11));
    expect(src).toContain('a.fr-ec-product-tile');
    expect(src).toContain('"https://exemple.github.io/dressing-app/"+\'#/ajouter?lot=\'');
    expect(() => new Function(src)).not.toThrow(); // syntaxe valide
  });
});
