import { describe, expect, it } from 'vitest';
import { buildEnhancePrompt, colorVerdict } from './enhance.js';

describe('prompt « Embellir avec Gemini »', () => {
  const pantalon = { nom: 'Pantalon barrel', categorie: 'Bas', sous_categorie: 'Pantalon' };

  it('nomme la pièce et donne les consignes de mise en forme de sa catégorie', () => {
    const p = buildEnhancePrompt(pantalon, { style: 'plat' });
    expect(p).toContain('Pantalon « Pantalon barrel »');
    expect(p).toContain('Jambes droites, parallèles');
    expect(p).toContain('flat lay');
  });

  it('contient les exigences de fidélité et la correction du Pixel 8 Pro', () => {
    const p = buildEnhancePrompt(pantalon);
    for (const attendu of ['braguette', 'boutons', 'surpiqûres', 'Logos', 'Google Pixel 8 Pro', 'En cas de doute, conserve la couleur', "N'ajoute rien"]) {
      expect(p).toContain(attendu);
    }
  });

  it('mannequin invisible : aucune personne ni mannequin visible', () => {
    const p = buildEnhancePrompt({ categorie: 'Hauts', sous_categorie: 'Chemise' }, { style: 'fantome' });
    expect(p).toContain('ghost mannequin');
    expect(p).toContain('aucune personne');
  });
});

describe('contrôle de la couleur (CIEDE2000)', () => {
  it('même couleur : fidèle', () => expect(colorVerdict('#1F3A5F', '#1F3A5F').niveau).toBe('fidele'));
  it('léger décalage : fidèle ou écart visible, jamais « important »', () => expect(colorVerdict('#1F3A5F', '#223D62').niveau).toBe('fidele'));
  it('autre couleur : écart important', () => expect(colorVerdict('#1F3A5F', '#7A2E2E').niveau).toBe('fort'));
  it('pas de référence : non comparable', () => expect(colorVerdict(null, '#000000').niveau).toBe('inconnu'));
});
