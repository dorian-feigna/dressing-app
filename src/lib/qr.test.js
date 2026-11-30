import { describe, expect, it } from 'vitest';
import { qrMatrix } from './qr.js';

describe('qrMatrix (QR code, correction L, mode octets)', () => {
  it('choisit la plus petite version : 17 octets → version 1 (21 × 21), 18 octets → version 2', () => {
    expect(qrMatrix('a'.repeat(17))).toHaveLength(21);
    expect(qrMatrix('a'.repeat(18))).toHaveLength(25);
  });

  it('dessine les trois motifs de repérage et le module noir fixe', () => {
    const m = qrMatrix('https://exemple.fr/#/connexion?c=abc');
    const n = m.length;
    for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      expect(m[y][x]).toBe(true); // coin extérieur noir
      expect(m[y + 1][x + 1]).toBe(false); // anneau blanc
      expect(m[y + 3][x + 3]).toBe(true); // centre noir
    }
    expect(m[n - 8][8]).toBe(true);
  });

  it('accepte un lien de connexion réaliste (~550 caractères)', () => {
    const m = qrMatrix(`https://dorian-feigna.github.io/dressing-app/#/connexion?c=${'x'.repeat(480)}`);
    expect(m.length).toBeGreaterThanOrEqual(77);
    expect(m.length).toBeLessThanOrEqual(93);
  });
});
