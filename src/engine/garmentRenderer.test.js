// Moteur de vêtements, vérifié sur la VRAIE illustration de référence (public/assets/mannequin_reference.png,
// décodée ici sans dépendance) : alignement sur la grille native, cohérence Face/Dos, calques, veste ouverte.
import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extractMannequin, mannequinView } from './mannequinLoader.js';
import { bodyMaps, dressView, ouvertureVeste, paletteOf } from './garmentRenderer.js';
import { cellRect } from './bodyMap.js';

/** Décodeur PNG minimal (8 bits, RGB ou RGBA, non entrelacé) → { width, height, data RGBA }. */
function decodePng(buf) {
  let p = 8, width = 0, height = 0, type = 0;
  const idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), name = buf.toString('ascii', p + 4, p + 8), body = buf.subarray(p + 8, p + 8 + len);
    if (name === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); type = body[9]; }
    if (name === 'IDAT') idat.push(body);
    p += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3, stride = width * bpp, raw = inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0, b = y ? px[(y - 1) * stride + x] : 0, c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      const pr = () => { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };
      px[y * stride + x] = (src[x] + [0, a, b, (a + b) >> 1, pr()][f]) & 255;
    }
  }
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) { data.set(px.subarray(i * bpp, i * bpp + 3), i * 4); data[i * 4 + 3] = bpp === 4 ? px[i * bpp + 3] : 255; }
  return { width, height, data };
}

const m = extractMannequin(decodePng(readFileSync(new URL('../../public/assets/mannequin_reference.png', import.meta.url))));
const maps = bodyMaps(m);
const g = (o) => ({ id: o.id || o.sous_categorie, code_hex: '#2B3A55', motif: 'Uni', coupe: 'droite', ...o });
const TSHIRT = g({ categorie: 'tshirts', sous_categorie: 'tshirt', type_col: 'rond', manches: { longueur: 'courtes', emmanchure: 'droite', poignet: 'bord_simple' }, fermeture: 'ferme_enfilable', longueur_buste: 'standard', ourlet: 'droit', code_hex: '#F2F0EA' });
const BLAZER = g({ categorie: 'vestes', sous_categorie: 'blazer_costume', type_col: 'revers_crante', manches: { longueur: 'longues', emmanchure: 'droite', poignet: 'poignet_droit' }, fermeture: 'boutonnage_simple', longueur_buste: 'standard', ourlet: 'droit' });
const JEAN = g({ categorie: 'pantalons', sous_categorie: 'jean', fermeture: 'patte_boutons', ourlet: 'droit', code_hex: '#2E4A7A' });
const px = (s, x, y) => Array.from(s.data.subarray((y * s.width + x) * 4, (y * s.width + x) * 4 + 4));

describe('carte du corps', () => {
  it('repères mesurés dans l’ordre anatomique, identiques Face / Dos', () => {
    const y = maps.face.y;
    expect(y.top < y.neck && y.neck < y.shoulder && y.shoulder < y.waist && y.waist < y.crotch && y.crotch < y.knee && y.knee < y.ankle && y.ankle < y.sole).toBe(true);
    expect(maps.dos.y).toBe(maps.face.y);
    expect(maps.face.grid.px).toBeGreaterThan(5.5); expect(maps.face.grid.px).toBeLessThan(6.2);
  });
  it('grille recalée sur les bords des pixels du mannequin, Face et Dos (pas de décalage sous-pixel)', () => {
    // Part des transitions nettes de l'illustration situées exactement sur un bord de cellule : ≈ 0,17 au hasard
    for (const view of ['face', 'dos']) {
      expect(maps[view].grid.alignX).toBeGreaterThan(0.38);
      expect(maps[view].grid.alignY).toBeGreaterThan(0.38);
    }
  });
  it('mensurations : aisselle sous l’épaule, bras de part et d’autre du buste, même aisselle Face / Dos', () => {
    for (const view of ['face', 'dos']) {
      const M = maps[view].mesures, y = maps.face.y;
      expect(M.armpitY).toBe(maps.face.mesures.armpitY);
      expect(M.armpitY > M.shoulderY && M.armpitY < y.chest).toBe(true);
      expect(M.shoulderLeftX < M.neckLeftX(y.neck) && M.shoulderRightX > M.neckRightX(y.neck)).toBe(true);
      for (let j = M.armpitY; j <= M.wristY; j++) {
        expect(M.leftArmOuterX(j) <= M.leftArmInnerX(j) && M.leftArmInnerX(j) < M.torsoLeftX(j)).toBe(true);
        expect(M.torsoRightX(j) < M.rightArmInnerX(j) && M.rightArmInnerX(j) <= M.rightArmOuterX(j)).toBe(true);
      }
    }
  });
});

describe('habillage', () => {
  it('sans pièce : sprite inchangé', () => {
    const base = mannequinView(m, 'face', {});
    expect(dressView(base, maps.face, 'face', [])).toBe(base);
  });
  it('chaque cellule de vêtement est un aplat aligné sur la grille du mannequin', () => {
    const base = mannequinView(m, 'face', {});
    const out = dressView(base, maps.face, 'face', [TSHIRT, JEAN]);
    const map = maps.face;
    const [a, b] = map.legs(map.y.knee)[0];
    for (const [i, j] of [[Math.round(map.cx), map.y.chest], [Math.round((a + b) / 2), map.y.knee]]) {
      const r = cellRect(map.grid, i, j);
      const c0 = px(out, r.x0, r.y0).join();
      expect(px(out, r.x1 - 1, r.y1 - 1).join()).toBe(c0); // cellule uniforme, bords inclus
      expect(c0).not.toBe(px(base, r.x0, r.y0).join()); // recouverte par le vêtement
    }
  });
  it('aucun pixel de vêtement loin de la silhouette (pas de pixel parasite)', () => {
    for (const view of ['face', 'dos']) {
      const map = maps[view];
      const base = mannequinView(m, view, {});
      const out = dressView(base, map, view, [TSHIRT, JEAN, BLAZER]);
      let stray = 0;
      for (let j = 0; j < map.H; j++) for (let i = 0; i < map.W; i++) {
        const r = cellRect(map.grid, i, j);
        if (r.x0 < 0 || r.y0 < 0 || r.x0 >= base.width || r.y0 >= base.height) continue;
        if (px(out, r.x0, r.y0).join() === px(base, r.x0, r.y0).join()) continue;
        // Cellule modifiée : le corps doit être à moins de 8 cellules (une jambe droite tombe au-delà de la cheville)
        let near = false;
        for (let dj = -8; dj <= 8 && !near; dj++) for (let di = -8; di <= 8 && !near; di++) near = map.mask[(j + dj) * map.W + i + di] === 1;
        if (!near) stray++;
      }
      expect(stray).toBe(0);
    }
  });
  it('veste fermée : recouvre le haut au centre ; ouverte : le haut réapparaît', () => {
    const map = maps.face, c = Math.round(map.cx), j = map.y.waist - 2;
    const r = cellRect(map.grid, c, j);
    const base = mannequinView(m, 'face', {});
    const sous = px(dressView(base, map, 'face', [TSHIRT, JEAN]), r.x0 + 1, r.y0 + 1).join();
    const fermee = px(dressView(base, map, 'face', [TSHIRT, JEAN, BLAZER], { vesteOuverte: false }), r.x0 + 1, r.y0 + 1).join();
    const ouverte = px(dressView(base, map, 'face', [TSHIRT, JEAN, BLAZER], { vesteOuverte: true }), r.x0 + 1, r.y0 + 1).join();
    expect(fermee).not.toBe(sous);
    expect(ouverte).toBe(sous);
    // Le dos ne dépend pas de l'état ouvert / fermé
    const d1 = dressView(mannequinView(m, 'dos', {}), maps.dos, 'dos', [TSHIRT, BLAZER], { vesteOuverte: true });
    const d2 = dressView(mannequinView(m, 'dos', {}), maps.dos, 'dos', [TSHIRT, BLAZER], { vesteOuverte: false });
    expect(Buffer.from(d1.data).equals(Buffer.from(d2.data))).toBe(true);
  });
  it('ordre des calques : la veste passe au-dessus du pantalon quel que soit l’ordre de la liste', () => {
    const base = mannequinView(m, 'face', {});
    const a = dressView(base, maps.face, 'face', [BLAZER, JEAN, TSHIRT]);
    const b = dressView(base, maps.face, 'face', [TSHIRT, JEAN, BLAZER]);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });
  it('coupes de pantalon : barrel plus large au genou qu’à l’ourlet, large plus large que slim', () => {
    const map = maps.face, base = mannequinView(m, 'face', {});
    const largeur = (coupe, j) => { // cellules modifiées sur la ligne j, jambe gauche
      const out = dressView(base, map, 'face', [{ ...JEAN, coupe }]);
      let n = 0;
      for (let i = 0; i < Math.round(map.cx); i++) { const r = cellRect(map.grid, i, j); if (px(out, r.x0, r.y0).join() !== px(base, r.x0, r.y0).join()) n++; }
      return n;
    };
    expect(largeur('barrel', map.y.knee)).toBeGreaterThan(largeur('barrel', map.y.ankle) + 3);
    expect(largeur('large', map.y.ankle)).toBeGreaterThan(largeur('ajustee', map.y.ankle) + 6);
  });

  describe('hauts ajustés sur la carrure', () => {
    const PULL = (coupe, sous_categorie = 'pull_maille_fine') => g({ categorie: 'pulls_sweats', sous_categorie, type_col: 'rond', coupe,
      manches: { longueur: 'longues', emmanchure: 'droite', poignet: 'bord_cote' }, fermeture: 'ferme_enfilable', longueur_buste: 'standard', ourlet: 'bord_cote' });
    const MANTEAU = g({ ...BLAZER, id: 'manteau', sous_categorie: 'manteau_trench_parka', coupe: 'ample_oversize', longueur_buste: 'mi_longue_longue' });
    const modifiee = (out, base, map, i, j) => { const r = cellRect(map.grid, i, j); return px(out, r.x0 + 1, r.y0 + 1).join() !== px(base, r.x0 + 1, r.y0 + 1).join(); };
    const transparente = (out, map, i, j) => { const r = cellRect(map.grid, i, j); return px(out, (r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1)[3] < 128; }; // centre de la cellule, comme le masque

    it('marge des épaules et des manches limitée selon la coupe (1 / 2 / 3 cellules)', () => {
      for (const [coupe, marge, sc] of [['ajustee', 1], ['droite', 2], ['ample_oversize', 3], ['droite', 3, 'pull_grosse_maille']]) {
        for (const view of ['face', 'dos']) {
          const map = maps[view], base = mannequinView(m, view, {});
          const out = dressView(base, map, view, [PULL(coupe, sc)]);
          for (let j = map.y.neckBase; j <= map.y.wrist; j++) {
            const corps = [map.rows[j], map.rows[j + 1]].flat();
            const gauche = Math.min(...corps.map((r) => r[0])), droite = Math.max(...corps.map((r) => r[1]));
            let a = null, b = null;
            for (let i = 0; i < map.W; i++) if (modifiee(out, base, map, i, j)) { a ??= i; b = i; }
            if (a == null) continue;
            expect(gauche - a).toBeLessThanOrEqual(marge);
            expect(b - droite).toBeLessThanOrEqual(marge);
          }
        }
      }
    });
    it('le vide entre bras et buste reste transparent sous l’aisselle (Face et Dos)', () => {
      for (const view of ['face', 'dos']) {
        const map = maps[view], M = map.mesures, base = mannequinView(m, view, {});
        const out = dressView(base, map, view, [TSHIRT, PULL('ample_oversize', 'pull_grosse_maille'), MANTEAU]);
        let lignes = 0;
        for (let j = M.armpitY; j <= map.y.handEnd; j++) {
          for (const [debut, fin] of [[M.leftArmInnerX(j) + 1, M.torsoLeftX(j) - 1], [M.torsoRightX(j) + 1, M.rightArmInnerX(j) - 1]]) {
            if (!(fin >= debut)) continue; // bras contre le buste sur cette ligne
            let vide = false;
            for (let i = debut; i <= fin; i++) vide ||= transparente(out, map, i, j);
            expect(vide).toBe(true);
            lignes++;
          }
        }
        expect(lignes).toBeGreaterThan(40);
      }
    });
    it('longueurs de manches : longues au poignet (mains visibles), courtes à mi-biceps', () => {
      const map = maps.face, M = map.mesures, y = map.y, base = mannequinView(m, 'face', {});
      const milieu = (j) => Math.round((M.leftArmOuterX(j) + M.leftArmInnerX(j)) / 2);
      const longue = dressView(base, map, 'face', [PULL('droite')]);
      expect(modifiee(longue, base, map, milieu(M.wristY), M.wristY)).toBe(true);
      for (let j = M.wristY + 1; j <= y.handEnd; j++) expect(modifiee(longue, base, map, milieu(j), j)).toBe(false);
      const courte = dressView(base, map, 'face', [TSHIRT]);
      const fin = M.shoulderY + Math.round((y.elbow - M.shoulderY) * 0.45);
      expect(modifiee(courte, base, map, M.leftArmOuterX(fin) + 1, fin)).toBe(true);
      expect(modifiee(courte, base, map, M.leftArmOuterX(fin + 1) + 1, fin + 1)).toBe(false);
    });
  });

  describe('tombé droit et veste ouverte', () => {
    const TEE = (coupe) => ({ ...TSHIRT, id: `tee-${coupe}`, coupe });
    const bord = (out, base, map, j) => { // première et dernière cellule modifiée de la ligne, côté buste (hors bras)
      const M = map.mesures;
      let a = null, b = null;
      for (let i = Math.round(map.cx); i > 0 && !(i <= (M.leftArmInnerX(j) ?? -1)); i--) { const r = cellRect(map.grid, i, j); if (px(out, (r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1).join() !== px(base, (r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1).join()) a = i; }
      for (let i = Math.round(map.cx); i < map.W && !(i >= (M.rightArmInnerX(j) ?? map.W + 1)); i++) { const r = cellRect(map.grid, i, j); if (px(out, (r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1).join() !== px(base, (r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1).join()) b = i; }
      return [a, b];
    };
    it('coupes droite et oversize : flancs verticaux de la taille à l’ourlet ; coupe ajustée : cintrée', () => {
      for (const view of ['face', 'dos']) {
        const map = maps[view], y = map.y, base = mannequinView(m, view, {});
        for (const coupe of ['droite', 'ample_oversize']) {
          const out = dressView(base, map, view, [TEE(coupe)]);
          const ref = bord(out, base, map, y.waist);
          for (let j = y.waist; j <= y.hip; j++) expect(bord(out, base, map, j)).toEqual(ref);
        }
        const aj = dressView(base, map, view, [TEE('ajustee')]);
        expect(bord(aj, base, map, y.waist)[0]).toBeGreaterThan(bord(aj, base, map, y.hip)[0]);
      }
    });
    it('veste ouverte : ouverture droite et transparente du col à l’ourlet, sans pont de col, bords continus', () => {
      const map = maps.face, base = mannequinView(m, 'face', {});
      const { openLeftX, openRightX } = ouvertureVeste(map);
      const dessous = dressView(base, map, 'face', [TSHIRT]);
      for (const type_col of ['montant', 'roule', 'mao', 'capuche', 'revers_crante', 'revers_pointe', 'chale', 'chemise_francais', 'rond']) {
        const veste = { ...BLAZER, id: `veste-${type_col}`, type_col, fermeture: 'zip_integral', code_hex: '#3A4A3A' };
        const out = dressView(base, map, 'face', [TSHIRT, veste], { vesteOuverte: true });
        const contour = px({ data: new Uint8ClampedArray(new Uint32Array([paletteOf(veste.code_hex)[0]]).buffer), width: 1 }, 0, 0).join();
        const cell = (s, i, j) => { const r = cellRect(map.grid, i, j); return px(s, (r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1).join(); };
        // Haut de chaque bord : première ligne où le bord porte le contour de la veste
        const haut = (i) => { for (let j = 0; j < map.H; j++) if (cell(out, i, j) === contour) return j; return -1; };
        const hL = haut(openLeftX), hR = haut(openRightX);
        expect(hL).toBeGreaterThan(0);
        expect(hR).toBe(hL); // bords symétriques
        const ourlet = map.y.crotch - 1; // veste standard : ourlet au-dessus de l'entrejambe
        for (let j = 0; j < map.H; j++) {
          for (let i = openLeftX + 1; i < openRightX; i++) expect(cell(out, i, j)).toBe(cell(dessous, i, j)); // rien dans l'ouverture
          if (j >= hL && j < ourlet - 1) { expect(cell(out, openLeftX, j)).toBe(contour); expect(cell(out, openRightX, j)).toBe(contour); }
        }
      }
    });
  });
});
