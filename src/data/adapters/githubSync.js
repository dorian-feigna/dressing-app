// githubSync.js — Adaptateur de stockage sur un dépôt GitHub PRIVÉ via l'API REST officielle (fetch natif).
//
// Principes :
//  • Lecture : Contents API (JSON + sha). Au-delà de 1 Mo, l'API ne renvoie pas le contenu → relecture
//    en média « raw » (jusqu'à 100 Mo).
//  • Écriture : PUT avec le sha lu juste avant. En cas de conflit (409 / sha périmé), on relit la version
//    distante et on REJOUE l'opération dessus (jusqu'à 3 essais) : aucune modification distante n'est écrasée.
//  • Sérialisation : toutes les écritures passent par une file promise unique (pas de course entre nos
//    propres commits).
//  • Hors ligne : cache localStorage des 3 JSON (+ sha) et file d'opérations rejouée au retour du réseau ;
//    les images en attente restent dans IndexedDB.
//  • Images entre appareils : chaque chargement lit l'arbre du dépôt (1 appel, empreinte « sha » de chaque
//    fichier). Une image en cache dont l'empreinte diffère (recentrée, retouchée ou remplacée sur un autre
//    appareil) est retéléchargée. L'empreinte d'une image en cache est l'empreinte Git de son contenu.
//  • Le token n'est stocké que dans le localStorage de l'appareil et n'est envoyé qu'à api.github.com.

import { COLLECTIONS, SKILL_FILE, normalizeDoc, emptyDoc } from '../schema.js';
import { applyOp } from '../operations.js';
import { idbDel, idbGet, idbSet } from '../idb.js';
import { blobToBase64, mimeFromPath } from '../../lib/image.js';

const API = 'https://api.github.com';

export class GithubError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

const isNetworkError = (e) => e instanceof TypeError || e?.name === 'TypeError' || e?.status === 0;

function utf8ToB64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function b64ToUtf8(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

const cleanPath = (p) => p.replace(/^\.\//, '').replace(/^\/+/, '');

/** Empreinte Git d'un contenu (sha-1 de « blob <taille>\0<octets> ») : identique au sha de l'arbre du dépôt. */
export async function gitBlobSha(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const head = new TextEncoder().encode(`blob ${bytes.length}`);
  const all = new Uint8Array(head.length + 1 + bytes.length);
  all.set(head, 0);
  all[head.length] = 0;
  all.set(bytes, head.length + 1);
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-1', all));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
const encodePath = (p) => cleanPath(p).split('/').map(encodeURIComponent).join('/');

function explain(status, body) {
  if (status === 401) return 'Token GitHub invalide ou expiré.';
  if (status === 403) return body?.message?.includes('rate limit') ? 'Quota API GitHub atteint, réessaie dans une heure.' : 'Accès refusé : vérifie les permissions « Contents : Read and write » du token.';
  if (status === 404) return 'Dépôt ou fichier introuvable (nom du dépôt, propriétaire ou droits du token).';
  if (status === 409) return 'Conflit de version.';
  if (status === 422) return `Requête refusée par GitHub${body?.message ? ` : ${body.message}` : ''}.`;
  return `Erreur GitHub ${status}${body?.message ? ` : ${body.message}` : ''}`;
}

export function createGithubAdapter({ owner, repo, branch = 'main', token }) {
  if (!owner || !repo || !token) throw new Error('Configuration GitHub incomplète.');
  const ns = `dressing:gh:${owner}/${repo}`;
  const cacheKey = (c) => `${ns}:${c}`;
  const queueKey = `${ns}:queue`;
  const imgKey = (p) => `img:gh:${owner}/${repo}:${cleanPath(p)}`;
  const shaKey = (p) => `imgsha:gh:${owner}/${repo}:${cleanPath(p)}`;
  let remoteShas = null; // Map chemin → sha, lue au dernier chargement (null : inconnue → cache utilisé tel quel)
  const uploading = new Set(); // images locales pas encore envoyées : le cache local fait foi

  // ------------------------------------------------------------------ HTTP
  async function gh(path, { method = 'GET', body, accept = 'application/vnd.github+json', raw = false } = {}) {
    const res = await fetch(`${API}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: accept,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
    });
    if (!res.ok) {
      let payload = null;
      try { payload = await res.json(); } catch { /* corps vide */ }
      throw new GithubError(explain(res.status, payload), res.status);
    }
    if (raw) return res;
    return res.status === 204 ? null : res.json();
  }

  const contentsUrl = (p) => `/repos/${owner}/${repo}/contents/${encodePath(p)}`;

  async function getMeta(path) {
    try {
      return await gh(`${contentsUrl(path)}?ref=${encodeURIComponent(branch)}`);
    } catch (e) {
      if (e.status === 404) return null;
      throw e;
    }
  }

  async function readText(path) {
    const meta = await getMeta(path);
    if (!meta) return { text: null, sha: null };
    if (meta.content && meta.encoding === 'base64') return { text: b64ToUtf8(meta.content), sha: meta.sha };
    // Fichier > 1 Mo : contenu non inclus → lecture en média brut
    const res = await gh(`${contentsUrl(path)}?ref=${encodeURIComponent(branch)}`, { accept: 'application/vnd.github.raw+json', raw: true });
    return { text: await res.text(), sha: meta.sha };
  }

  async function readJson(collection) {
    const { text, sha } = await readText(COLLECTIONS[collection].file);
    let raw = null;
    try { raw = text ? JSON.parse(text) : null; } catch (e) {
      throw new Error(`${COLLECTIONS[collection].file} : JSON invalide (${e.message})`);
    }
    return { doc: normalizeDoc(collection, raw), sha };
  }

  async function putFile(path, base64, sha, message) {
    return gh(contentsUrl(path), { method: 'PUT', body: { message, content: base64, branch, ...(sha ? { sha } : {}) } });
  }

  // ------------------------------------------------------------------ cache & file d'attente
  const readCache = (c) => { try { return JSON.parse(localStorage.getItem(cacheKey(c))); } catch { return null; } };
  const writeCache = (c, value) => localStorage.setItem(cacheKey(c), JSON.stringify(value));
  const readQueue = () => { try { return JSON.parse(localStorage.getItem(queueKey)) || []; } catch { return []; } };
  const writeQueue = (q) => localStorage.setItem(queueKey, JSON.stringify(q));
  const enqueue = (item) => writeQueue([...readQueue(), item]);

  let chain = Promise.resolve();
  function serialize(task) {
    const run = chain.then(task, task);
    chain = run.catch(() => {});
    return run;
  }

  const messageOf = (op) => {
    const p = op.payload || {};
    const ref = p.item?.id || p.id || p.entry?.date || p.date || (p.ids ? p.ids.join(',') : '');
    return `dressing: ${op.type}${ref ? ` ${ref}` : ''}`;
  };

  /** Relit la version distante, rejoue l'opération, écrit ; réessaie en cas de conflit de sha. */
  async function commitOp(op) {
    const file = COLLECTIONS[op.collection].file;
    for (let attempt = 0; attempt < 3; attempt++) {
      const { doc, sha } = await readJson(op.collection);
      const next = applyOp(doc, op);
      try {
        const res = await putFile(file, utf8ToB64(JSON.stringify(next, null, 2) + '\n'), sha, messageOf(op));
        writeCache(op.collection, { doc: next, sha: res.content.sha });
        return next;
      } catch (e) {
        const conflict = e.status === 409 || (e.status === 422 && /sha/i.test(e.message));
        if (!conflict || attempt === 2) throw e;
      }
    }
    return null;
  }

  async function uploadImage(path, blob) {
    const meta = await getMeta(path);
    const res = await putFile(path, await blobToBase64(blob), meta?.sha, `dressing: image ${cleanPath(path)}`);
    const sha = res?.content?.sha;
    if (sha) {
      await idbSet(shaKey(path), sha);
      remoteShas?.set(cleanPath(path), sha);
    }
  }

  /** Empreintes de tous les fichiers du dépôt (null si l'arbre est trop grand ou illisible). */
  async function loadTree() {
    try {
      const t = await gh(`/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
      if (!t || t.truncated) return null;
      return new Map(t.tree.filter((e) => e.type === 'blob').map((e) => [e.path, e.sha]));
    } catch (e) {
      if (isNetworkError(e)) throw e;
      return null;
    }
  }

  const isPendingImage = (p) => uploading.has(cleanPath(p))
    || readQueue().some((i) => i.kind === 'image' && cleanPath(i.path) === cleanPath(p));

  /** Supprime un fichier du dépôt (absent : rien à faire). */
  async function removeFile(path) {
    const meta = await getMeta(path);
    if (!meta) return;
    await gh(contentsUrl(path), { method: 'DELETE', body: { message: `dressing: suppression ${cleanPath(path)}`, sha: meta.sha, branch } });
  }

  async function flushQueue() {
    const errors = [];
    let queue = readQueue();
    while (queue.length) {
      const item = queue[0];
      try {
        if (item.kind === 'image') {
          const blob = await idbGet(imgKey(item.path));
          if (blob) await uploadImage(item.path, blob);
        } else if (item.kind === 'image-delete') {
          await removeFile(item.path);
        } else {
          await commitOp(item);
        }
      } catch (e) {
        if (isNetworkError(e)) break; // toujours hors ligne : on garde la file intacte
        errors.push(`${item.type || 'image'} : ${e.message}`); // erreur définitive : on retire l'élément pour ne pas bloquer
      }
      queue = queue.slice(1);
      writeQueue(queue);
    }
    return { remaining: readQueue().length, errors };
  }

  // ------------------------------------------------------------------ interface adaptateur
  return {
    kind: 'github',
    label: `GitHub · ${owner}/${repo}`,

    async loadAll() {
      try {
        if (readQueue().length) await serialize(flushQueue);
        // Collections et référentiel lus en parallèle
        const [entries, { text: skillXml }, tree] = await Promise.all([
          Promise.all(Object.keys(COLLECTIONS).map(async (c) => {
            const { doc, sha } = await readJson(c);
            writeCache(c, { doc, sha });
            return [c, doc];
          })),
          readText(SKILL_FILE),
          loadTree(),
        ]);
        remoteShas = tree;
        return { ...Object.fromEntries(entries), skillXml, offline: false };
      } catch (e) {
        if (!isNetworkError(e)) throw e;
        const cached = Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, readCache(c)?.doc || emptyDoc(c)]));
        return { ...cached, skillXml: null, offline: true };
      }
    },

    apply(op) {
      // Mise à jour optimiste du cache local, puis écriture distante sérialisée
      const cached = readCache(op.collection);
      writeCache(op.collection, { doc: applyOp(cached?.doc, op), sha: cached?.sha ?? null });
      return serialize(async () => {
        if (readQueue().length) { enqueue(op); return { queued: true }; } // on préserve l'ordre
        try {
          return { doc: await commitOp(op) };
        } catch (e) {
          if (isNetworkError(e)) { enqueue(op); return { queued: true }; }
          throw e;
        }
      });
    },

    async putImage(path, blob) {
      uploading.add(cleanPath(path));
      await idbSet(imgKey(path), blob);
      await idbDel(shaKey(path));
      return serialize(async () => {
        try {
          await uploadImage(path, blob);
          uploading.delete(cleanPath(path));
          return { queued: false };
        } catch (e) {
          if (isNetworkError(e)) { enqueue({ kind: 'image', path }); uploading.delete(cleanPath(path)); return { queued: true }; }
          uploading.delete(cleanPath(path));
          throw e;
        }
      });
    },

    /** Suppression définitive d'une image (mise en file d'attente hors ligne). */
    async deleteImage(path) {
      await idbDel(imgKey(path));
      await idbDel(shaKey(path));
      remoteShas?.delete(cleanPath(path));
      return serialize(async () => {
        if (readQueue().length) { enqueue({ kind: 'image-delete', path }); return { queued: true }; }
        try {
          await removeFile(path);
          return { queued: false };
        } catch (e) {
          if (isNetworkError(e)) { enqueue({ kind: 'image-delete', path }); return { queued: true }; }
          throw e;
        }
      });
    },

    async getImageBlob(path) {
      const cached = await idbGet(imgKey(path));
      const remote = remoteShas?.get(cleanPath(path));
      if (cached) {
        // Pas d'empreinte distante connue, ou envoi local en attente : le cache fait foi
        if (!remote || isPendingImage(path)) return cached;
        let local = await idbGet(shaKey(path));
        if (!local) { // cache antérieur à cette version : empreinte calculée une fois
          try { local = await gitBlobSha(cached); await idbSet(shaKey(path), local); } catch { return cached; }
        }
        if (local === remote) return cached;
      }
      try {
        const res = await gh(`${contentsUrl(path)}?ref=${encodeURIComponent(branch)}`, { accept: 'application/vnd.github.raw+json', raw: true });
        const blob = new Blob([await res.arrayBuffer()], { type: mimeFromPath(path) });
        await idbSet(imgKey(path), blob);
        if (remote) await idbSet(shaKey(path), remote);
        return blob;
      } catch (e) {
        if (e.status === 404 || isNetworkError(e)) return cached || null;
        throw e;
      }
    },

    pendingCount: () => readQueue().length,
    flush: () => serialize(flushQueue),

    // ---------------------------------------------------------------- outils de configuration
    /** Vérifie le token et les droits d'écriture. */
    async testConnection() {
      const info = await gh(`/repos/${owner}/${repo}`);
      return { private: info.private, canWrite: Boolean(info.permissions?.push), defaultBranch: info.default_branch };
    },

    /** Crée les fichiers manquants (JSON vides + styling_skill.xml) sans rien écraser. */
    async initMissingFiles(skillXml) {
      const created = [];
      for (const c of Object.keys(COLLECTIONS)) {
        const file = COLLECTIONS[c].file;
        if (!(await getMeta(file))) {
          await putFile(file, utf8ToB64(JSON.stringify(emptyDoc(c), null, 2) + '\n'), null, `dressing: init ${file}`);
          created.push(file);
        }
      }
      if (skillXml && !(await getMeta(SKILL_FILE))) {
        await putFile(SKILL_FILE, utf8ToB64(skillXml), null, `dressing: init ${SKILL_FILE}`);
        created.push(SKILL_FILE);
      }
      return created;
    },
  };
}
