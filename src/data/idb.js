// Mini-enveloppe IndexedDB (clé → valeur) pour les images (blobs) : le localStorage est limité
// à ~5 Mo et ne stocke que du texte, inadapté aux photos.

const DB_NAME = 'dressing-module';
const STORE = 'kv';
let dbPromise = null;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(mode, fn) {
  return open().then((db) => new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(req?.result);
    t.onerror = () => reject(t.error);
  }));
}

export const idbGet = (key) => tx('readonly', (s) => s.get(key));
export const idbSet = (key, value) => tx('readwrite', (s) => s.put(value, key));
export const idbDel = (key) => tx('readwrite', (s) => s.delete(key));
export const idbKeys = () => tx('readonly', (s) => s.getAllKeys());
export async function idbClear(prefix = '') {
  const keys = await idbKeys();
  await Promise.all(keys.filter((k) => String(k).startsWith(prefix)).map((k) => idbDel(k)));
}
