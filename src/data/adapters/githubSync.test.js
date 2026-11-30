// Tests de githubSync contre un faux serveur « Contents API » en mémoire :
// lecture/écriture, rejeu sur conflit de sha, file d'attente hors ligne.

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createGithubAdapter } from './githubSync.js';

// --- localStorage minimal pour l'environnement Node
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s) => Buffer.from(s, 'base64').toString('utf8');

/** Faux GitHub : fichiers { path: { text, sha } } ; `online` simule la coupure réseau. */
function fakeGithub() {
  const files = {};
  let n = 0;
  const state = { files, online: true, injectConflict: false, puts: 0 };
  globalThis.fetch = vi.fn(async (url, opts = {}) => {
    if (!state.online) throw new TypeError('Failed to fetch');
    const path = decodeURIComponent(new URL(url).pathname.split('/contents/')[1] || '');
    const json = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });
    if (!opts.method || opts.method === 'GET') {
      const f = files[path];
      if (!f) return json(404, { message: 'Not Found' });
      return json(200, { sha: f.sha, encoding: 'base64', content: b64(f.text) });
    }
    const body = JSON.parse(opts.body);
    state.puts++;
    if (state.injectConflict) {
      // Quelqu'un (Claude Desktop) a modifié le fichier juste avant notre écriture
      state.injectConflict = false;
      const doc = JSON.parse(files[path].text);
      doc.vetements.push({ id: 'vet_claude' });
      files[path] = { text: JSON.stringify(doc), sha: `s${++n}` };
    }
    if ((files[path]?.sha || undefined) !== body.sha) return json(409, { message: 'sha mismatch' });
    files[path] = { text: unb64(body.content), sha: `s${++n}` };
    return json(201, { content: { sha: files[path].sha } });
  });
  return state;
}

const cfg = { owner: 'dorian', repo: 'dressing-data', branch: 'main', token: 't' };
const addOp = (id) => ({ collection: 'dressing', type: 'garment.add', payload: { item: { id } } });

describe('githubSync', () => {
  let gh;
  beforeEach(() => { store.clear(); gh = fakeGithub(); });

  it('crée le fichier puis ajoute une pièce', async () => {
    const a = createGithubAdapter(cfg);
    await a.apply(addOp('vet_001'));
    expect(JSON.parse(gh.files['dressing.json'].text).vetements.map((v) => v.id)).toEqual(['vet_001']);
  });

  it('rejoue l’opération sur la version distante en cas de conflit (aucune perte)', async () => {
    const a = createGithubAdapter(cfg);
    await a.apply(addOp('vet_001'));
    gh.injectConflict = true;
    await a.apply(addOp('vet_002'));
    const ids = JSON.parse(gh.files['dressing.json'].text).vetements.map((v) => v.id);
    expect(ids).toEqual(['vet_001', 'vet_claude', 'vet_002']);
  });

  it('met en file d’attente hors ligne puis synchronise dans l’ordre', async () => {
    const a = createGithubAdapter(cfg);
    gh.online = false;
    expect(await a.apply(addOp('vet_001'))).toEqual({ queued: true });
    expect(await a.apply(addOp('vet_002'))).toEqual({ queued: true });
    expect(a.pendingCount()).toBe(2);
    const offline = await a.loadAll();
    expect(offline.offline).toBe(true);
    expect(offline.dressing.vetements).toHaveLength(2); // cache optimiste
    gh.online = true;
    const r = await a.flush();
    expect(r.remaining).toBe(0);
    expect(JSON.parse(gh.files['dressing.json'].text).vetements.map((v) => v.id)).toEqual(['vet_001', 'vet_002']);
  });

  it('écrit du JSON indenté et lisible (UTF-8 préservé)', async () => {
    const a = createGithubAdapter(cfg);
    await a.apply({ collection: 'dressing', type: 'garment.add', payload: { item: { id: 'vet_001', nom: 'Écharpe côtelée' } } });
    const text = gh.files['dressing.json'].text;
    expect(text).toContain('\n  "vetements"');
    expect(text).toContain('Écharpe côtelée');
  });
});

describe('gitBlobSha', () => {
  it('donne la même empreinte que « git hash-object »', async () => {
    const { gitBlobSha } = await import('./githubSync.js');
    // printf 'hello' | git hash-object --stdin
    expect(await gitBlobSha(new Blob(['hello']))).toBe('b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0');
  });
});
