import { describe, expect, it } from 'vitest';
import { completerStructure, migrerTaxonomie, sanitizeStructure, structureIncomplete } from './taxonomie.js';
import { normalizeDoc } from './schema.js';

describe('taxonomie', () => {
  it('migration sans perte : identifiants, image, historique et anciens détails conservés', () => {
    const old = { id: 'vet_007', image_path: './images/vet_007.webp', nb_ports: 12, dernier_port: '2026-11-02', categorie: 'Bas', sous_categorie: 'Jean',
      coupe: 'Droite', type_col: '', ourlet: 'droit', longueur: 'standard', col: '', poignets: '' };
    const g = migrerTaxonomie(old);
    expect(g).toMatchObject({ id: 'vet_007', image_path: './images/vet_007.webp', nb_ports: 12, dernier_port: '2026-11-02',
      categorie: 'pantalons', sous_categorie: 'jean', coupe: 'droite', fermeture: '', ourlet: '', type_col: null, manches: null, longueur_buste: null,
      details_historiques: { ourlet: 'droit', longueur: 'standard' } });
    expect('longueur' in g).toBe(false);
    expect(migrerTaxonomie(g)).toBe(g); // idempotente
  });
  it('cas ambigus laissés à classer ; dressing.json migré au chargement', () => {
    const doc = normalizeDoc('dressing', { vetements: [{ id: 'a', categorie: 'Hauts', sous_categorie: 'Débardeur' }, { id: 'b', categorie: 'Vestes & Manteaux', sous_categorie: 'Veste' }] });
    expect(doc.vetements.map((g) => [g.categorie, g.sous_categorie])).toEqual([['tshirts', ''], ['vestes', '']]);
    expect(doc.vetements.every(structureIncomplete)).toBe(true);
  });
  it('valeurs hors arborescence rejetées, champs non applicables à null', () => {
    const g = sanitizeStructure({ categorie: 'chaussures', sous_categorie: 'bottines', type_col: 'rond', manches: { longueur: 'longues' }, coupe: 'droite' });
    expect(g).toMatchObject({ sous_categorie: 'bottines', type_col: null, manches: null, coupe: null });
    expect(structureIncomplete(g)).toBe(false);
    expect(sanitizeStructure({ categorie: 'tshirts', sous_categorie: 'pull', type_col: 'col_rond' })).toMatchObject({ sous_categorie: '', type_col: '' });
  });
  it('classification : champs vides complétés, saisies conservées, catégorie corrigée si la sous-catégorie manquait', () => {
    const ia = { categorie: 'pulls_sweats', sous_categorie: 'hoodie', type_col: 'capuche', manches: { longueur: 'longues', emmanchure: 'raglan', poignet: 'bord_cote' },
      fermeture: 'ferme_enfilable', coupe: 'ample_oversize', longueur_buste: 'standard', ourlet: 'bord_cote' };
    const saisi = { categorie: 'pulls_sweats', sous_categorie: 'sweatshirt', coupe: 'droite', type_col: '', manches: { longueur: 'longues', emmanchure: '', poignet: '' } };
    expect(completerStructure(saisi, ia)).toMatchObject({ sous_categorie: 'sweatshirt', coupe: 'droite', type_col: 'capuche', manches: { emmanchure: 'raglan' } });
    const migre = { categorie: 'tshirts', sous_categorie: '', coupe: 'droite' };
    expect(completerStructure(migre, ia)).toMatchObject({ categorie: 'pulls_sweats', sous_categorie: 'hoodie', coupe: 'ample_oversize' });
  });

  it('précise la coupe ample héritée d\'un pantalon (barrel, large) et cantonne ces coupes aux pantalons', () => {
    const pant = { categorie: 'pantalons', sous_categorie: '', coupe: 'ample_oversize', fermeture: '', ourlet: '' };
    expect(completerStructure(pant, { categorie: 'pantalons', sous_categorie: 'chino_habille', coupe: 'barrel', fermeture: 'patte_boutons', ourlet: 'droit' }).coupe).toBe('barrel');
    expect(completerStructure({ ...pant, coupe: 'droite' }, { categorie: 'pantalons', coupe: 'large' }).coupe).toBe('droite');
    expect(sanitizeStructure({ categorie: 'vestes', coupe: 'barrel' }).coupe).toBe('ample_oversize');
  });
  it('une pièce sans manches n\'attend ni emmanchure ni poignet', () => {
    const base = { categorie: 'vestes', sous_categorie: 'doudoune', type_col: 'montant', fermeture: 'zip_integral', coupe: 'droite', longueur_buste: 'standard', ourlet: 'droit' };
    expect(structureIncomplete({ ...base, manches: { longueur: 'sans_manches', emmanchure: '', poignet: '' } })).toBe(false);
    expect(structureIncomplete({ ...base, manches: { longueur: 'longues', emmanchure: 'droite', poignet: '' } })).toBe(true);
  });
});
