// Format binaire compact des corps préparés (public/models/*.bin), ≈ 60 % plus léger que les GLB d'origine.
//
//   'DRB1' | u32 taille de l'en-tête | en-tête JSON UTF-8 { version, n, indexCount, indexBits, L } | alignement 4
//   Int16  positions  n × 3  (valeur × 32000, positions normalisées : |v| ≤ 1)
//   Float32 profil    profilLength
//   Uint8  parts      n       (PART de bodyPrepare.js)
//   Uint8  armW, legW n, n   (poids × 255)
//   alignement 4 | Uint16 ou Uint32 index  indexCount

const MAGIC = 'DRB1';
const Q = 32000;
const align4 = (x) => (x + 3) & ~3;

export function encodeBody(model) {
  const n = model.parts.length;
  const indexCount = model.index ? model.index.length : 0;
  const indexBits = n < 65536 ? 16 : 32;
  const header = new TextEncoder().encode(JSON.stringify({
    version: 1, n, indexCount, indexBits, profilLength: model.profil.length, L: model.L,
  }));
  let off = align4(8 + header.length);
  const offPos = off; off += n * 3 * 2; off = align4(off);
  const offProfil = off; off += model.profil.length * 4;
  const offParts = off; off += n * 3; off = align4(off);
  const offIndex = off; off += indexCount * (indexBits / 8);
  const buf = new ArrayBuffer(off);
  const u8 = new Uint8Array(buf);
  u8.set(new TextEncoder().encode(MAGIC), 0);
  new DataView(buf).setUint32(4, header.length, true);
  u8.set(header, 8);
  const pos = new Int16Array(buf, offPos, n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = Math.round(Math.max(-1, Math.min(1, model.pos[i])) * Q);
  new Float32Array(buf, offProfil, model.profil.length).set(model.profil);
  u8.set(model.parts, offParts);
  for (let i = 0; i < n; i++) {
    u8[offParts + n + i] = Math.round(Math.min(1, model.armW[i]) * 255);
    u8[offParts + 2 * n + i] = Math.round(Math.min(1, model.legW[i]) * 255);
  }
  if (indexCount) (indexBits === 16 ? new Uint16Array(buf, offIndex, indexCount) : new Uint32Array(buf, offIndex, indexCount)).set(model.index);
  return u8;
}

export function decodeBody(buf) {
  const u8 = new Uint8Array(buf);
  if (new TextDecoder().decode(u8.subarray(0, 4)) !== MAGIC) throw new Error('Fichier de corps 3D invalide.');
  const headerLen = new DataView(buf).getUint32(4, true);
  const h = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + headerLen)));
  const { n, indexCount, indexBits, profilLength } = h;
  let off = align4(8 + headerLen);
  const q = new Int16Array(buf, off, n * 3); off = align4(off + n * 3 * 2);
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n * 3; i++) pos[i] = q[i] / Q;
  const profil = new Float32Array(buf.slice(off, off + profilLength * 4)); off += profilLength * 4;
  const parts = u8.slice(off, off + n);
  const armW = Float32Array.from(u8.subarray(off + n, off + 2 * n), (x) => x / 255);
  const legW = Float32Array.from(u8.subarray(off + 2 * n, off + 3 * n), (x) => x / 255);
  off = align4(off + 3 * n);
  const index = indexCount ? (indexBits === 16 ? new Uint16Array(buf.slice(off, off + indexCount * 2)) : new Uint32Array(buf.slice(off, off + indexCount * 4))) : null;
  return { pos, parts, armW, legW, index, profil, L: h.L };
}
