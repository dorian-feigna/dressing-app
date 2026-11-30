import { describe, expect, it } from 'vitest';
import { applyDevicePayload, decodeDeviceLink, devicePayload, encodeDeviceLink } from './deviceLink.js';
import { DEFAULT_SETTINGS } from './settings.js';

const pc = {
  ...DEFAULT_SETTINGS,
  storage: 'github',
  github: { owner: 'dorian-feigna', repo: 'dressing-data', branch: 'main', token: 'github_pat_ABC' },
  gemini: { ...DEFAULT_SETTINGS.gemini, apiKey: 'AIza-clé' },
  importRelay: { url: 'https://relais.example.workers.dev', key: 'k' },
  meteo: { mode: 'manuel', ville: 'Paris', lat: 48.8, lon: 2.3 },
};

describe('lien de connexion d’un autre appareil', () => {
  it('aller-retour : le téléphone obtient le dépôt, le token, les clés IA et le relais', () => {
    const code = encodeDeviceLink(devicePayload(pc));
    expect(code).toMatch(/^[A-Za-z0-9_-]+$/); // utilisable tel quel dans une adresse
    const phone = applyDevicePayload({ ...DEFAULT_SETTINGS, meteo: { mode: 'geo', ville: '', lat: null, lon: null } }, decodeDeviceLink(code));
    expect(phone.storage).toBe('github');
    expect(phone.github).toEqual(pc.github);
    expect(phone.gemini.apiKey).toBe('AIza-clé');
    expect(phone.importRelay).toEqual(pc.importRelay);
    expect(phone.meteo.mode).toBe('geo'); // réglage propre au téléphone conservé
  });

  it('sans les clés IA : seul le dépôt est transmis', () => {
    const p = decodeDeviceLink(encodeDeviceLink(devicePayload(pc, { includeAI: false })));
    expect(p.gm).toBeUndefined();
    expect(p.ir).toBeUndefined();
    expect(applyDevicePayload(DEFAULT_SETTINGS, p).gemini.apiKey).toBe('');
  });

  it('lien abîmé ou incomplet : erreur lisible', () => {
    expect(() => decodeDeviceLink('xyz')).toThrow(/illisible|incomplet/);
    expect(() => decodeDeviceLink(encodeDeviceLink({ v: 1, gh: { o: 'a' } }))).toThrow(/incomplet/);
  });
});
