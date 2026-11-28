// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { firstUrl, parseProductPage, productToGarment } from './productImport.js';

const JSONLD_PAGE = `<!doctype html><html><head>
<title>Pull col rond en laine mérinos - Maison Exemple | Boutique</title>
<link rel="canonical" href="/fr/p/pull-merinos-123">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
  {"@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":1,"name":"Homme"},{"@type":"ListItem","position":2,"name":"Pulls & Gilets"}]},
  {"@type":"Product","name":"Pull col rond en laine mérinos","brand":{"@type":"Brand","name":"Maison Exemple"},
   "image":["//cdn.exemple.fr/img/pull-1.jpg",{"@type":"ImageObject","url":"https://cdn.exemple.fr/img/pull-2.jpg"}],
   "color":"bleu marine","description":"Maille fine 100 % laine mérinos.",
   "offers":{"@type":"Offer","price":"89.00","priceCurrency":"EUR"}}]}</script>
</head><body></body></html>`;

const OG_PAGE = `<!doctype html><html><head>
<meta property="og:title" content="Jean droit brut | Denim Co">
<meta property="og:image" content="https://img.denim.co/jean-front.jpg">
<meta property="og:image" content="https://img.denim.co/jean-back.jpg">
<meta property="product:price:amount" content="119,90"><meta property="product:price:currency" content="EUR">
<meta property="og:site_name" content="Denim Co">
</head><body><img src="/logo.svg"></body></html>`;

describe('import depuis un lien', () => {
  it('JSON-LD Product (@graph, marque, images, prix, fil d’Ariane)', () => {
    const p = parseProductPage(JSONLD_PAGE, 'https://www.exemple.fr/fr/p/pull-merinos-123?utm=x');
    expect(p).toMatchObject({ nom: 'Pull col rond en laine mérinos', marque: 'Maison Exemple', prix: 89, devise: 'EUR', couleur: 'bleu marine' });
    expect(p.images).toEqual(['https://cdn.exemple.fr/img/pull-1.jpg', 'https://cdn.exemple.fr/img/pull-2.jpg']);
    expect(p.url).toBe('https://www.exemple.fr/fr/p/pull-merinos-123');
    const { fields, touched } = productToGarment(p);
    expect(fields).toMatchObject({ categorie: 'Hauts', sous_categorie: 'Pull', matiere: 'Laine mérinos', prix_achat: 89, marque: 'Maison Exemple', couleur_principale: 'Bleu marine' });
    expect(touched).toContain('nom');
  });
  it('OpenGraph : titre nettoyé, prix à virgule, plusieurs images', () => {
    const p = parseProductPage(OG_PAGE, 'https://denim.co/jean');
    expect(p.prix).toBe(119.9);
    expect(p.images).toEqual(['https://img.denim.co/jean-front.jpg', 'https://img.denim.co/jean-back.jpg']);
    const { fields } = productToGarment(p);
    expect(fields).toMatchObject({ nom: 'Jean droit brut', categorie: 'Bas', sous_categorie: 'Jean', marque: 'Denim Co' });
  });
  it('lien extrait d’un texte partagé', () => {
    expect(firstUrl('Regarde ce pull https://shop.fr/p/1?x=2 dispo')).toBe('https://shop.fr/p/1?x=2');
    expect(firstUrl('pas de lien')).toBeNull();
  });
});
