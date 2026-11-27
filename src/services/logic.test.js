// Tests de la logique métier pure (règles, générateur, opérations, statistiques) sur les données de démo.
// Lancement : npm test

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { evaluateOutfit } from './stylingRules.js';
import { generateOutfits } from './outfitEngine.js';
import { computeStats } from './stats.js';
import { applyOp } from '../data/operations.js';
import { lightness, isNeutral } from '../lib/color.js';

const dressing = JSON.parse(readFileSync(new URL('../../public/demo/dressing.json', import.meta.url), 'utf8'));
const G = Object.fromEntries(dressing.vetements.map((g) => [g.id, g]));
const pick = (...ids) => ids.map((id) => G[id]);
const statut = (ev, id) => ev.resultats.find((r) => r.id === id).statut;
const FROID = { ressenti: 3, precipitations: 0, probabilite_pluie: 10, vent: 12 };
const DATE = '2026-11-27';

describe('couleurs', () => {
  it('calcule la clarté L* attendue', () => {
    expect(Math.round(lightness('#1B263B'))).toBe(15);
    expect(Math.round(lightness('#FFFFFF'))).toBe(100);
  });
  it('reconnaît les neutres par nom', () => {
    expect(isNeutral(G.vet_001)).toBe(true); // bleu marine
    expect(isNeutral(G.vet_004)).toBe(false); // camel
  });
});

describe('règles de stylisme', () => {
  it('valide la tenue « Bureau d’hiver » par 3 °C', () => {
    const ev = evaluateOutfit(pick('vet_001', 'vet_005', 'vet_009', 'vet_011'), { meteo: FROID, date: DATE });
    expect(ev.bloquant).toBe(false);
    expect(statut(ev, 'R6')).toBe('ok');
  });
  it('R0 : composition incomplète', () => {
    expect(statut(evaluateOutfit(pick('vet_001', 'vet_005'), {}), 'R0')).toBe('echec');
  });
  it('R1 : plus de trois couleurs hors neutres', () => {
    const ev = evaluateOutfit(pick('vet_004', 'vet_006', 'vet_014', 'vet_013', 'vet_010'), {});
    expect(statut(ev, 'R1')).toBe('echec');
  });
  it('R2 : chaud + froid sans neutre', () => {
    const ev = evaluateOutfit(pick('vet_004', 'vet_008', 'vet_013'), {});
    expect(statut(ev, 'R2')).toBe('echec');
  });
  it('R4 : haut ample + bas oversize', () => {
    expect(statut(evaluateOutfit(pick('vet_004', 'vet_008', 'vet_012'), {}), 'R4')).toBe('echec');
  });
  it('R5 : pantalon à pinces + running sans transition', () => {
    expect(statut(evaluateOutfit(pick('vet_002', 'vet_005', 'vet_013'), {}), 'R5')).toBe('echec');
  });
  it('R6 : pas de couche extérieure par 3 °C', () => {
    expect(statut(evaluateOutfit(pick('vet_003', 'vet_006', 'vet_012'), { meteo: FROID, date: DATE }), 'R6')).toBe('echec');
  });
  it('R6 : laine exclue au-delà de 25 °C', () => {
    const ev = evaluateOutfit(pick('vet_001', 'vet_007', 'vet_012'), { meteo: { ressenti: 28 }, date: '2026-07-10' });
    expect(statut(ev, 'R6')).toBe('echec');
  });
});

describe('générateur local', () => {
  it('propose 3 tenues non bloquantes, avec couche extérieure par temps froid', () => {
    const out = generateOutfits(dressing.vetements, { meteo: FROID, occasion: 'Bureau', date: DATE, count: 3 });
    expect(out.length).toBeGreaterThan(0);
    for (const t of out) {
      expect(t.evaluation.bloquant).toBe(false);
      expect(t.vetements.some((id) => G[id].categorie === 'Vestes & Manteaux')).toBe(true);
      expect(t.vetements.some((id) => G[id].archive)).toBe(false);
    }
  });
});

describe('opérations', () => {
  it('incrémente puis décrémente les ports avec recalcul du dernier port', () => {
    const doc = { schema_version: 1, vetements: [{ id: 'v1', nb_ports: 2, dernier_port: '2026-11-01' }] };
    const plus = applyOp(doc, { collection: 'dressing', type: 'garment.wear', payload: { ids: ['v1'], date: '2026-11-27', delta: 1 } });
    expect(plus.vetements[0]).toMatchObject({ nb_ports: 3, dernier_port: '2026-11-27' });
    const moins = applyOp(plus, { collection: 'dressing', type: 'garment.wear', payload: { ids: ['v1'], date: '2026-11-27', delta: -1, recalc: { v1: '2026-11-01' } } });
    expect(moins.vetements[0]).toMatchObject({ nb_ports: 2, dernier_port: '2026-11-01' });
  });
  it('ajout idempotent (rejeu de file d’attente)', () => {
    const op = { collection: 'dressing', type: 'garment.add', payload: { item: { id: 'v9' } } };
    expect(applyOp(applyOp(null, op), op).vetements).toHaveLength(1);
  });
  it('une entrée de journal par date', () => {
    let doc = applyOp(null, { collection: 'journal', type: 'journal.set', payload: { entry: { date: '2026-11-27', vetements: ['a'] } } });
    doc = applyOp(doc, { collection: 'journal', type: 'journal.set', payload: { entry: { date: '2026-11-27', vetements: ['b'] } } });
    expect(doc.entrees).toEqual([{ date: '2026-11-27', vetements: ['b'] }]);
  });
});

describe('statistiques', () => {
  it('calcule dormance et coût par port', () => {
    const s = computeStats(dressing.vetements, DATE);
    expect(s.total).toBe(14);
    expect(s.dormantes.map((d) => d.g.id)).toEqual(expect.arrayContaining(['vet_004', 'vet_008', 'vet_013']));
    const cpp = s.coutParPort.find((x) => x.g.id === 'vet_009').cpp;
    expect(cpp).toBeCloseTo(320 / 14, 5);
  });
});

import { templateFor } from '../three/garments3d.js';

describe('patrons 3D', () => {
  it('choisit le bon patron selon la catégorie', () => {
    expect(templateFor(G.vet_003)).toMatchObject({ kind: 'haut', sleeves: 'courtes' });
    expect(templateFor(G.vet_001)).toMatchObject({ kind: 'haut', sleeves: 'longues' });
    // Les ourlets dépendent des repères du corps (procédural ou modèle homme / femme)
    const L = { crotch: 0.468, knee: 0.3, ankle: 0.06 };
    const manteau = templateFor(G.vet_009), veste = templateFor(G.vet_010);
    expect(manteau).toMatchObject({ kind: 'veste', long: true });
    expect(manteau.hem(L)).toBeCloseTo(0.3);
    expect(veste.hem(L)).toBeCloseTo(0.45);
    expect(templateFor(G.vet_006)).toMatchObject({ kind: 'bas' });
    expect(templateFor(G.vet_011)).toMatchObject({ kind: 'chaussures' });
    expect(templateFor(G.vet_014)).toMatchObject({ kind: 'echarpe' });
    expect(templateFor({ categorie: 'Bas', sous_categorie: 'Jupe' })).toMatchObject({ kind: 'jupe' });
    expect(templateFor({ categorie: 'Accessoires', sous_categorie: 'Montre' })).toBeNull();
  });
});
