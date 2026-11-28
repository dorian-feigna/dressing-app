#!/usr/bin/env python3
"""Atelier pixel art — décalque du mannequin de référence « Mannequin par défaut (183 cm, élancé & sportif) ».

Usage : python3 scripts/atelier/decal.py chemin/vers/mannequin.jpg
Produit scripts/atelier/decals.js (matrices indexées RLE, même format que src/engine/sprites) et, pour contrôle,
scripts/atelier/decals-apercu.png (non versionné).

Méthode (déterministe, sans IA) :
 1. Les 2 figures du mannequin (Face, Dos) sont rééchantillonnées sur la grille 160 × 240 : sommet du crâne
    → y = 14, axe du corps → x = 80, 1 px de la grille = 1087/214 px de l'image (la figure mesure 214 px du
    crâne au sol). Chaque pixel prend la médiane 3 × 3 de l'image (anti-JPEG). La planche de jambes seules
    (à gauche de la référence) n'est pas utilisée : elle reprend les jambes de la vue de face.
 2. Le fond albâtre, l'ombre au sol et les légendes sont retirés.
 3. Chaque pixel reçoit une matière, classée dans l'espace perceptif OKLab : peau, boxer (neutre), cheveux.
    Les contours brun-anthracite prennent la matière de leur voisin le plus proche.
 4. Le ton est quantifié en 4 valeurs par rapport à la teinte dominante de sa matière (la base = indice 4) :
    lumière 5 (≥ base + 0,02), base 4, ombre moyenne 3 (≥ base − 0,085), ombre profonde 2, contour 1
    (≤ base − 0,17 ou trait de contour). La couleur réelle n'est jamais conservée : elle est réappliquée à
    l'exécution (carnation, cheveux, yeux) → recoloration sans perte des ombres.
 5. Les cheveux sont séparés du corps (patron « cheveux|reference ») : le crâne qu'ils recouvrent est redessiné
    par l'atelier (build.mjs), si bien que toutes les coiffures (et le crâne nu) se posent sur le même corps.
 6. Visage : yeux redessinés en glyphes lisibles de 4 × 2 px (paupière, blanc de l'œil, iris recoloré par la
    couleur des yeux, pupille), sourcils dans la couleur des cheveux.
"""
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
    'face': (960.0, 281, 1368),
    'dos': (1633.0, 281, 1366),
}
MAT = {'main': 0, 'alt': 1, 'metal': 2, 'hair': 4, 'eyes': 5, 'sole': 7}
# Limite basse des cheveux (y grille) : front en vue de face, nuque en vue de dos
HAIR_MAX_Y = {'face': 29, 'dos': 41}
# Yeux (vue de face) : colonnes de l'œil gauche (miroir pour l'œil droit), ligne de la paupière et de l'œil
EYE_X, LID_Y, EYE_Y, BROW_Y = (73, 74, 75, 76), 30, 31, 28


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


def classify(rgb, view):
    """Masque de premier plan + matière par pixel ('', 'skin', 'boxer', 'hair')."""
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
    hairy = (h >= 62) & (C > 0.045) & (L < 0.75)  # blond foncé doré : plus jaune et plus sombre que la peau
    for y, x in zip(*np.nonzero(fg)):
        if y <= HAIR_MAX_Y[view] and hairy[y, x]:
            mat[y, x] = 'hair'
        elif skin[y, x]:
            mat[y, x] = 'skin'
        elif C[y, x] < 0.045 and L[y, x] > 0.6 and 100 <= y <= 145:
            mat[y, x] = 'boxer'
    # Mèches sombres et contour de la chevelure : pixels sombres reliés aux cheveux, au-dessus de la limite
    q = deque((y, x) for y, x in zip(*np.nonzero(mat == 'hair')))
    while q:
        y, x = q.popleft()
        for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
            y2, x2 = y + dy, x + dx
            if 0 <= y2 <= HAIR_MAX_Y[view] and 0 <= x2 < W and fg[y2, x2] and not mat[y2, x2] and (L[y2, x2] < 0.5 or h[y2, x2] >= 62):
                mat[y2, x2] = 'hair'
                q.append((y2, x2))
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


def face_glyphs(idx, role):
    """Yeux lisibles (4 × 2 px) et sourcils, vue de face. Rôles : 1 neutre (blanc de l'œil), 4 cheveux, 5 yeux."""
    for xs in (EYE_X, tuple(2 * CX - 1 - x for x in reversed(EYE_X))):
        inner = xs[2] if xs[0] < CX else xs[1]       # iris tourné vers le nez, regard droit devant
        outer_white = xs[0] if xs[0] < CX else xs[3]
        inner_white = xs[3] if xs[0] < CX else xs[0]
        for x in xs:                                  # paupière supérieure : trait sombre de la peau
            idx[LID_Y, x], role[LID_Y, x] = 1, MAT['main']
        idx[EYE_Y, outer_white], role[EYE_Y, outer_white] = 5, MAT['alt']
        idx[EYE_Y, inner_white], role[EYE_Y, inner_white] = 4, MAT['alt']
        iris = [x for x in xs if x not in (outer_white, inner_white)]
        for x in iris:
            idx[EYE_Y, x], role[EYE_Y, x] = (2 if x == inner else 3), MAT['eyes']
        idx[EYE_Y + 1, xs[0]:xs[3] + 1] = np.maximum(3, idx[EYE_Y + 1, xs[0]:xs[3] + 1])  # ombre de la paupière inférieure
        brow = range(xs[0] - (1 if xs[0] < CX else 0), xs[3] + (1 if xs[0] > CX else 0) + 1)
        for x in brow:                                # sourcil : couleur des cheveux
            idx[BROW_Y, x], role[BROW_Y, x] = 2, MAT['hair']


def main(path):
    img = np.asarray(Image.open(path).convert('RGB')).astype(float)
    out, previews = {}, []
    for view, (cx, top, bottom) in FIGURES.items():
        rgb = resample(img, cx, top, bottom)
        fg, mat, outline, L = classify(rgb, view)
        idx = tones(fg, mat, outline, L, ['skin', 'boxer'])
        role = np.where(mat == 'boxer', MAT['alt'], MAT['main']).astype(np.uint8)
        # Restes de mèches sur le front / la nuque : pixel sombre voisin des cheveux → retiré (le crâne redessiné
        # le remplace) ; pixel sombre isolé dans la peau → ombre moyenne
        hair = mat == 'hair'
        for y in range(12, HAIR_MAX_Y[view] + 1):
            for x in range(1, W - 1):
                if not 0 < idx[y, x] <= 2:
                    continue
                nb = ((-1, 0), (1, 0), (0, -1), (0, 1))
                if any(hair[y + dy, x + dx] for dy, dx in nb) and y < HAIR_MAX_Y[view] - 2:
                    idx[y, x] = 0
                elif all(idx[y + dy, x + dx] >= 3 for dy, dx in nb):
                    idx[y, x] = 3
        if view == 'face':
            face_glyphs(idx, role)
        out[f'corps|{view}'] = sprite(idx, role)
        hidx = tones(fg, mat, outline, L, ['hair'])
        out[f'cheveux|{view}'] = sprite(hidx, np.zeros((H, W), np.uint8))
        previews.append(rgb.astype(np.uint8))
    # Chaînes RLE découpées en lignes de 80 caractères (fichier lisible, différences git localisées)
    def chunks(t):
        return '[\n' + ''.join(f"    '{t[i:i + 80]}',\n" for i in range(0, len(t), 80)) + "  ].join('')" if t else "''"
    body = ''.join(f"  '{k}': {{ x: {v['x']}, y: {v['y']}, w: {v['w']}, h: {v['h']},\n  idx: {chunks(v['idx'])},\n  mat: {chunks(v['mat'])} }},\n" for k, v in out.items())
    js = ('// Généré par scripts/atelier/decal.py à partir du mannequin de référence (« Mannequin par défaut », 183 cm).\n'
          '// Matrices indexées (ton 0–5 + matière) sur la grille 160 × 240, compressées en RLE (voir pixelArtEngine.decodeRLE).\n'
          '// Ne pas modifier à la main : relancer le script sur l\'image de référence.\n'
          'export default {\n' + body + '};\n')
    (HERE / 'decals.js').write_text(js, encoding='utf-8')
    Image.fromarray(np.hstack(previews)).save(HERE / 'decals-apercu.png')
    print('decals.js :', ', '.join(f'{k} ({v["w"]}×{v["h"]})' for k, v in out.items()))


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'mannequin.jpg')
