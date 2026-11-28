import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from './worker.js';

const env = { RELAY_KEY: 'secret', ALLOWED_ORIGINS: 'https://moi.github.io' };
const call = (target, headers = {}) => worker.fetch(new Request(`https://relais.workers.dev/?url=${encodeURIComponent(target)}`, {
  headers: { Origin: 'https://moi.github.io', 'X-Relay-Key': 'secret', ...headers },
}), env);

afterEach(() => vi.unstubAllGlobals());

describe('relais Cloudflare', () => {
  it('refuse origine inconnue, clé absente, adresse privée', async () => {
    expect((await call('https://shop.fr/p', { Origin: 'https://autre.site' })).status).toBe(403);
    expect((await call('https://shop.fr/p', { 'X-Relay-Key': 'faux' })).status).toBe(401);
    expect((await call('http://192.168.1.10/admin')).status).toBe(400);
    expect((await call('http://localhost:8080')).status).toBe(400);
    expect((await call('file:///etc/passwd')).status).toBe(400);
  });
  it('test de connexion sans appel extérieur', async () => {
    const res = await call('https://example.com/?ping=garde-robe');
    expect(await res.text()).toBe('ok');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe('https://moi.github.io');
  });
  it('relaie HTML et images, refuse les autres contenus', async () => {
    vi.stubGlobal('fetch', vi.fn(async (u) => {
      if (u.endsWith('.zip')) return new Response('x', { headers: { 'Content-Type': 'application/zip' } });
      const r = new Response('<html>produit</html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      Object.defineProperty(r, 'url', { value: 'https://shop.fr/p?final=1' });
      return r;
    }));
    const ok = await call('https://shop.fr/p');
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('produit');
    expect(ok.headers.get('X-Final-Url')).toBe('https://shop.fr/p?final=1');
    expect((await call('https://shop.fr/a.zip')).status).toBe(415);
  });
  it('pré-vol CORS', async () => {
    const res = await worker.fetch(new Request('https://relais.workers.dev/?url=x', { method: 'OPTIONS', headers: { Origin: 'https://moi.github.io' } }), env);
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Headers')).toBe('X-Relay-Key');
  });
});
