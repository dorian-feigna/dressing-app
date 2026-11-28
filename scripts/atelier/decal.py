#!/usr/bin/env python3
"""Atelier pixel art — décalque de l'image de référence « Modèle éditorial & minimaliste ».

Usage : python3 scripts/atelier/decal.py chemin/vers/reference.jpg
Produit scripts/atelier/decals.js (matrices indexées RLE, même format que src/engine/sprites) et, pour contrôle,
scripts/atelier/decals-apercu.png (non versionné).

Méthode (déterministe, sans IA) :
 1. Les 4 figures de la référence (corps Face, corps Dos, habillé Face, habillé Dos) sont rééchantillonnées sur
    la grille 160 × 240 : sommet du crâne → y = 14, axe du corps → x = 80, 1 px de la grille = 1080/214 px de
    l'image (la figure mesure 214 px du crâne au sol). Chaque pixel prend la médiane 3 × 3 de l'image (anti-JPEG).
 2. Le fond albâtre, l'ombre au sol et les légendes sont retirés.
 3. Chaque pixel reçoit une matière, classée dans l'espace perceptif OKLab : peau, boxer (neutre), veste
    (bleu marine), pantalon (écru), chaussures, métal (zip). Les contours brun-anthracite prennent la matière
    de leur voisin le plus proche.
 4. Le ton est quantifié en 4 valeurs par rapport à la teinte dominante de sa matière (la base = indice 4) :
    lumière 5 (≥ base + 0,02), base 4, ombre moyenne 3 (≥ base − 0,085), ombre profonde 2, contour 1
    (≤ base − 0,17 ou trait de contour). La couleur réelle n'est jamais conservée : elle est réappliquée à
    l'exécution (carnation, code_hex) → recoloration sans perte des ombres.
"""
import json
import sys
from collections import deque
from pathlib import Path

import numpy as np
from PIL import Image

HERE = Path(__file__).resolve().parent
W, H, CX, HEAD_TOP, FIG_H = 160, 240, 80, 14, 214
BG = np.array([247, 246, 241])
# Figures de la référence : axe du corps (x image), sommet du crâne et bas des pieds (y image)
FIGURES = {
    'nu_face': (327.0, 288, 1368),
    'nu_dos': (960.0, 288, 1366),
    'ha_face': (1627.5, 288, 1368),
    'ha_dos': (2245.5, 288, 1368),
}
MAT = {'main': 0, 'alt': 1, 'metal': 2, 'sole': 7}


def oklab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    l = np.cbrt(c @ np.array([[0.4122214708, 0.2119034982, 0.0883024619], [0.5363325363, 0.6806995451, 0.2817188376], [0.0514459929, 0.1073969566, 0.6299787005]]))
    lab = l @ np.array([[0.2104542553, 1.9779984951, 0.0259040371], [0.793617785, -2.428592205, 0.7827717662], [-0.0040720468, 0.4505937099, -0.808675766]])
    L = lab[..., 0]
    C = np.hypot(lab[..., 1], lab[..., 2])
    h = np.degrees(np.arctan2(lab[..., 2], lab[..., 1])) % 360
    return L, C, h


def resample(img, cx, top, bottom):
    s = (bottom - top) / FIG_H
    out = np.zeros((H, W, 3))
    for y in range(H):
        for x in range(W):
            ix, iy = int(round(cx + (x + 0.5 - CX) * s)), int(round(top + (y + 0.5 - HEAD_TOP) * s))
            if 1 <= ix < img.shape[1] - 1 and 1 <= iy < img.shape[0] - 1:
                out[y, x] = np.median(img[iy - 1:iy + 2, ix - 1:ix + 2].reshape(-1, 3), axis=0)
            else:
                out[y, x] = BG
    return out


def components(mask):
    """Composantes 8-connexes : liste de listes de (y, x)."""
    seen = np.zeros_like(mask, bool)
    comps = []
    for y0, x0 in zip(*np.nonzero(mask)):
        if seen[y0, x0]:
            continue
        q, comp = deque([(y0, x0)]), []
        seen[y0, x0] = True
        while q:
            y, x = q.popleft()
            comp.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    yy, xx = y + dy, x + dx
                    if 0 <= yy < H and 0 <= xx < W and mask[yy, xx] and not seen[yy, xx]:
                        seen[yy, xx] = True
                        q.append((yy, xx))
        comps.append(comp)
    return comps


def classify(rgb, dressed):
    """Masque de premier plan + matière par pixel ('', 'skin', 'boxer', 'jacket', 'pants', 'shoes', 'metal')."""
    L, C, h = oklab(rgb)
    dist = np.abs(rgb - BG).sum(2)
    fg = dist > 30
    yy = np.arange(H)[:, None].repeat(W, 1)
    fg &= ~((yy >= 205) & (L > 0.82) & (C < 0.03))  # ombre au sol (gris albâtre, sans chroma)
    fg[:10] = False                                   # légendes « Face » / « Dos »
    # Trous intérieurs (reflets d'un écru presque aussi clair que le fond) : tout pixel de fond non relié au
    # bord de l'image appartient au vêtement
    outside = np.zeros_like(fg)
    q = deque([(y, x) for y in range(H) for x in (0, W - 1)] + [(y, x) for x in range(W) for y in (0, H - 1)])
    for y, x in q:
        outside[y, x] = not fg[y, x]
    while q:
        y, x = q.popleft()
        if fg[y, x]:
            continue
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            y2, x2 = y + dy, x + dx
            if 0 <= y2 < H and 0 <= x2 < W and not fg[y2, x2] and not outside[y2, x2]:
                outside[y2, x2] = True
                q.append((y2, x2))
    fg = ~outside
    fg[:10] = False
    keep = np.zeros_like(fg)
    for comp in components(fg):
        if len(comp) >= 20:
            for y, x in comp:
                keep[y, x] = True
    fg = keep
    mat = np.full((H, W), '', dtype=object)
    skin = (h > 15) & (h < 85) & (C > 0.04) & (L > 0.58)
    for y, x in zip(*np.nonzero(fg)):
        if skin[y, x]:
            mat[y, x] = 'skin'
        elif not dressed:
            if C[y, x] < 0.045 and L[y, x] > 0.6 and 100 <= y <= 145:
                mat[y, x] = 'boxer'
        else:
            if y >= 212 and L[y, x] < 0.55 and not (200 < h[y, x] < 300 and C[y, x] > 0.04 and y < 216):
                mat[y, x] = 'shoes'
            elif 215 < h[y, x] < 300 and C[y, x] > 0.025 and L[y, x] < 0.6:
                mat[y, x] = 'jacket'
            elif L[y, x] > 0.72 and C[y, x] < 0.06 and y > 100 and abs(x - CX) <= 26:
                mat[y, x] = 'pants'
            elif L[y, x] > 0.6 and C[y, x] < 0.03 and y < 70 and abs(x - CX) <= 3:
                mat[y, x] = 'metal'
    # Contours et pixels sombres non classés : matière du voisin classé le plus proche (parcours en largeur)
    q = deque((y, x) for y, x in zip(*np.nonzero(fg)) if mat[y, x])
    outline = fg & (mat == '')
    while q:
        y, x = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            yy2, xx2 = y + dy, x + dx
            if 0 <= yy2 < H and 0 <= xx2 < W and fg[yy2, xx2] and not mat[yy2, xx2]:
                mat[yy2, xx2] = mat[y, x]
                q.append((yy2, xx2))
    return fg, mat, outline, L


def tones(fg, mat, outline, L, materials):
    """Indices 0–5 pour les pixels des matières demandées (base = luminosité dominante de chaque matière)."""
    idx = np.zeros((H, W), np.uint8)
    for m in materials:
        sel = fg & (mat == m) & ~outline
        if not sel.any():
            continue
        hist, edges = np.histogram(L[sel], bins=np.arange(0, 1.01, 0.01))
        base = edges[hist.argmax()] + 0.005
        for y, x in zip(*np.nonzero(fg & (mat == m))):
            l = L[y, x]
            if outline[y, x] or l <= base - 0.17:
                t = 1
            elif l >= base + 0.02:
                t = 5
            elif l >= base - 0.03:
                t = 4
            elif l >= base - 0.085:
                t = 3
            else:
                t = 2
            idx[y, x] = t
    return idx


def rle(arr):
    out, i, flat = [], 0, list(arr)
    while i < len(flat):
        j = i + 1
        while j < len(flat) and flat[j] == flat[i]:
            j += 1
        out.append(chr(97 + int(flat[i])) + (str(j - i) if j - i > 1 else ''))
        i = j
    return ''.join(out)


def sprite(idx, matrole):
    # Poussières : îlots de moins de 6 pixels (bords d'une autre matière) retirés
    for comp in components(idx > 0):
        if len(comp) < 6:
            for y, x in comp:
                idx[y, x] = 0
    ys, xs = np.nonzero(idx)
    y0, y1, x0, x1 = ys.min(), ys.max(), xs.min(), xs.max()
    ci, cm = idx[y0:y1 + 1, x0:x1 + 1], matrole[y0:y1 + 1, x0:x1 + 1].copy()
    cm[ci == 0] = 0
    return {'x': int(x0), 'y': int(y0), 'w': int(x1 - x0 + 1), 'h': int(y1 - y0 + 1), 'idx': rle(ci.ravel()), 'mat': rle(cm.ravel()) if cm.any() else ''}


def main(path):
    img = np.asarray(Image.open(path).convert('RGB')).astype(float)
    out, previews = {}, []
    for name, (cx, top, bottom) in FIGURES.items():
        view = 'face' if name.endswith('face') else 'dos'
        rgb = resample(img, cx, top, bottom)
        dressed = name.startswith('ha')
        fg, mat, outline, L = classify(rgb, dressed)
        if not dressed:
            idx = tones(fg, mat, outline, L, ['skin', 'boxer'])
            role = np.where(mat == 'boxer', MAT['alt'], MAT['main']).astype(np.uint8)
            out[f'corps|{view}'] = sprite(idx, role)
        else:
            for key, mats, roles in (('veste-capuche', ['jacket', 'metal'], {'metal': MAT['metal']}),
                                     ('large', ['pants'], {}),
                                     ('derbies', ['shoes'], {})):
                idx = tones(fg, mat, outline, L, mats)
                role = np.zeros((H, W), np.uint8)
                for m, r in roles.items():
                    role[mat == m] = r
                if key == 'derbies':  # semelle : 2 dernières lignes de chaque chaussure
                    for x in range(W):
                        col = np.nonzero(idx[:, x])[0]
                        if len(col):
                            role[max(col.max() - 1, 0):col.max() + 1, x] = MAT['sole']
                out[f'{key}|{view}'] = sprite(idx, role)
        previews.append(rgb.astype(np.uint8))
    js = ('// Généré par scripts/atelier/decal.py à partir de l\'image de référence « Modèle éditorial & minimaliste ».\n'
          '// Matrices indexées (ton 0–5 + matière) sur la grille 160 × 240, compressées en RLE (voir pixelArtEngine.decodeRLE).\n'
          '// Ne pas modifier à la main : relancer le script sur l\'image de référence.\n'
          'export default ' + json.dumps(out, indent=1, ensure_ascii=False) + ';\n')
    (HERE / 'decals.js').write_text(js, encoding='utf-8')
    Image.fromarray(np.hstack(previews)).save(HERE / 'decals-apercu.png')
    print('decals.js :', ', '.join(f'{k} ({v["w"]}×{v["h"]})' for k, v in out.items()))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'reference.jpg')
