// Tests de résilience de la couche IA (fetch simulé) : nouvelles tentatives sur 503,
// bascule vers les modèles de secours puis vers le fournisseur secondaire, arrêt sur clé invalide.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { callAI, withRetry } from './ai.js';

const ok = (text) => ({ ok: true, status: 200, headers: new Headers(), json: async () => ({ candidates: [{ content: { parts: [{ text }] } }] }) });
const fail = (status) => ({ ok: false, status, headers: new Headers(), json: async () => ({ error: { message: `HTTP ${status}` } }) });
const compatOk = (text) => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: text } }] }) });

const settings = (over = {}) => ({
  gemini: { apiKey: 'k', model: 'gemini-flash-latest', fallbacks: ['gemini-flash-lite-latest'], ...over.gemini },
  secondaire: { enabled: false, baseUrl: 'https://openrouter.ai/api/v1', apiKey: '', model: 'openrouter/free', ...over.secondaire },
});

afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('withRetry', () => {
  it('réessaie sur 503 puis réussit', async () => {
    let n = 0;
    const r = await withRetry(async () => { if (++n < 3) { const e = new Error('503'); e.status = 503; throw e; } return 'ok'; }, { delays: [1, 1, 1] });
    expect(r).toBe('ok');
    expect(n).toBe(3);
  });
  it('ne réessaie pas une erreur définitive (401)', async () => {
    let n = 0;
    await expect(withRetry(async () => { n++; const e = new Error('401'); e.status = 401; throw e; }, { delays: [1, 1] })).rejects.toThrow('401');
    expect(n).toBe(1);
  });
});

describe('callAI', () => {
  it('bascule immédiatement sur le modèle de secours au premier échec du principal', async () => {
    vi.useFakeTimers();
    const calls = [];
    globalThis.fetch = vi.fn(async (url) => {
      calls.push(url);
      return url.includes('gemini-flash-latest') ? fail(503) : ok('{"ok":true}');
    });
    const p = callAI(settings(), { text: 'x' });
    await vi.runAllTimersAsync();
    const r = await p;
    expect(r.model).toBe('gemini-flash-lite-latest');
    expect(calls.filter((u) => u.includes('gemini-flash-latest'))).toHaveLength(1); // 1 seul essai, bascule immédiate
  });

  it('bascule sur le fournisseur secondaire si tout Gemini est saturé', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn(async (url) => (url.includes('openrouter') ? compatOk('{"source":"secours"}') : fail(503)));
    const p = callAI(settings({ secondaire: { enabled: true, apiKey: 'or' } }), { text: 'x' });
    await vi.runAllTimersAsync();
    const r = await p;
    expect(r.provider).toBe('secondaire');
    expect(r.data).toEqual({ source: 'secours' });
  });

  it('s’arrête sur une clé Gemini invalide sans essayer les secours Gemini', async () => {
    const calls = [];
    globalThis.fetch = vi.fn(async (url) => { calls.push(url); return fail(403); });
    await expect(callAI(settings(), { text: 'x' })).rejects.toThrow(/IA indisponible/);
    expect(calls).toHaveLength(1);
  });
});
