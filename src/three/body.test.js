import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodeBody, encodeBody } from './bodyCodec.js';
import { morphBody } from './body.js';
import { normalizeProfil } from '../data/profile.js';

const load = (sexe) => {
  const b = readFileSync(new URL(`../../public/models/${sexe}.bin`, import.meta.url));
  return decodeBody(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
};

describe('corps 3D', () => {
  it('codec : aller-retour fidèle (positions à 1e-4 près, poids à 1/255 près)', () => {
    const model = {
      pos: Float32Array.from([0, 0, 0, 0.1234, 0.9876, -0.05, -0.2, 0.5, 0.01]),
      parts: Uint8Array.from([0, 2, 4]), armW: Float32Array.from([0, 1, 0.5]), legW: Float32Array.from([0, 0, 1]),
      index: Uint32Array.from([0, 1, 2]), profil: Float32Array.from([0.1, 0.2]), L: { neck: 0.87 },
    };
    const back = decodeBody(encodeBody(model).buffer);
    model.pos.forEach((v, i) => expect(back.pos[i]).toBeCloseTo(v, 4));
    expect(Array.from(back.parts)).toEqual([0, 2, 4]);
    expect(back.armW[2]).toBeCloseTo(0.5, 2);
    expect(Array.from(back.index)).toEqual([0, 1, 2]);
    expect(back.L.neck).toBe(0.87);
  });

  for (const sexe of ['homme', 'femme']) {
    it(`${sexe} : corps préparé, normalisé et mesurable`, () => {
      const m = load(sexe);
      let minY = Infinity, maxY = -Infinity;
      for (let i = 1; i < m.pos.length; i += 3) { minY = Math.min(minY, m.pos[i]); maxY = Math.max(maxY, m.pos[i]); }
      expect(minY).toBeCloseTo(0, 3);
      expect(maxY).toBeCloseTo(1, 3);
      const { L } = m;
      expect(L.ankle < L.knee && L.knee < L.crotch && L.crotch < L.hip && L.hip < L.waist && L.waist < L.shoulder && L.shoulder < L.neck).toBe(true);
      const { keys } = morphBody(m, { epaules: 1.1, tour_taille: 1.1, hanches: 1.1 });
      const { tronc, jambe, bras, cou } = keys.polar;
      expect(tronc.rows.length).toBeGreaterThan(40);
      expect(jambe[1].rows.length).toBeGreaterThan(30);
      expect(bras[-1].rows.length).toBeGreaterThan(20);
      expect(cou.rows.length).toBeGreaterThan(5);
      // Le moule épouse le corps : toutes les sections sont renseignées et de rayon plausible
      for (const st of [tronc, jambe[1], bras[1]]) for (const row of st.rows) for (const r of row.r) expect(r > 0 && r < 0.3).toBe(true);
    });
  }

  it('profil : sexe « neutre » retiré → homme, morphologie bornée', () => {
    const p = normalizeProfil({ sexe: 'neutre', morphologie: { hanches: 9 } });
    expect(p.sexe).toBe('homme');
    expect(p.morphologie.hanches).toBe(1.25);
    expect(p.morphologie.taille).toBe(178);
    expect(normalizeProfil(null).sexe).toBe('homme');
  });
});
