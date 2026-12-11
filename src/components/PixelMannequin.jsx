// Mannequin (vues Face et Dos) : silhouette unique et fixe, extraite de l'illustration de référence
// public/assets/mannequin_reference.png À SA RÉSOLUTION NATIVE (engine/mannequinLoader.js) — aucun
// sous-échantillonnage, aucune morphologie : la finesse du visage, de la barbe, des boucles et des contours est
// conservée au pixel près. Couleurs d'origine par défaut ; décalage ciblé seulement pour une couleur choisie
// explicitement dans le Profil.
// Affichage : canvas dimensionné en pixels physiques (taille CSS × devicePixelRatio), réduction par paliers
// de 50 % puis lissage haute qualité → rendu net sur écran standard comme Retina, sur fond albâtre.
// Vêtements : engine/garmentRenderer.js les dessine dans la grille native du pixel art, calque par calque, d'après la
// structure des fiches (catégorie, sous-catégorie, col, manches, fermeture, coupe, longueur, ourlet, couleur, motif).

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { BACKGROUND } from '../engine/pixelArtEngine.js';
import { loadMannequin, mannequinView } from '../engine/mannequinLoader.js';
import { bodyMaps, dressView } from '../engine/garmentRenderer.js';
import { avatarEffectif } from '../data/avatar.js';
import { Segmented, cx } from './ui.jsx';

export const AFFICHER_VETEMENTS = true;
const MAX_HEIGHT = 640; // hauteur d'affichage maximale (px CSS)

const VIEWS = [{ value: 'duo', label: 'Face + Dos' }, { value: 'face', label: 'Face' }, { value: 'dos', label: 'Dos' }];

/** Sprite RGBA → canvas hors écran à la résolution native. */
function spriteCanvas(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  c.getContext('2d').putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return c;
}

/** Dessine src dans dst (taille du backing store) : réductions successives de 50 %, puis lissage haute qualité. */
function drawScaled(src, dst) {
  let cur = src;
  while (cur.width / 2 >= dst.width && cur.height / 2 >= dst.height) {
    const half = document.createElement('canvas');
    half.width = Math.max(1, Math.round(cur.width / 2)); half.height = Math.max(1, Math.round(cur.height / 2));
    const hc = half.getContext('2d');
    hc.imageSmoothingEnabled = true; hc.imageSmoothingQuality = 'high';
    hc.drawImage(cur, 0, 0, half.width, half.height);
    cur = half;
  }
  const ctx = dst.getContext('2d');
  ctx.clearRect(0, 0, dst.width, dst.height);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(cur, 0, 0, dst.width, dst.height);
}

/** Vue à la plus grande taille possible (largeur disponible, hauteur ≤ MAX_HEIGHT, jamais au-delà de la taille native). */
function FigureCanvas({ img, label }) {
  const box = useRef(null);
  const ref = useRef(null);
  const [avail, setAvail] = useState(0);
  const src = useMemo(() => spriteCanvas(img), [img]);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setAvail(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cssW = Math.max(1, Math.min(avail || img.width, img.width, Math.floor((MAX_HEIGHT * img.width) / img.height)));
  const cssH = Math.round((cssW * img.height) / img.width);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.min(img.width, Math.round(cssW * dpr)) || 1;
    c.height = Math.round((c.width * img.height) / img.width) || 1;
    drawScaled(src, c);
  }, [src, cssW, img.width, img.height]);
  return (
    // overflow-hidden + min-w-0 : la largeur du canvas ne peut pas élargir sa colonne (pas de boucle avec le ResizeObserver)
    <figure ref={box} className="flex min-w-0 flex-1 flex-col items-center overflow-hidden">
      {label && <figcaption className="mb-1 text-[12px] tracking-wide text-muted">{label}</figcaption>}
      <canvas ref={ref} aria-label={`Mannequin vue ${label || ''}`} style={{ width: cssW, height: cssH }} />
    </figure>
  );
}

/**
 * @param pieces       vêtements portés (fiches dressing.json)
 * @param profil       profil (avatar : couleurs choisies, colorimetrie)
 * @param view         vue imposée ('duo' | 'face' | 'dos') ; sinon bascule affichée
 * @param vesteOuverte veste ou manteau porté ouvert (vue Face)
 * @param hautRentre   haut de base rentré dans le pantalon (la ceinture devient visible)
 * @param adjustments  { [id]: { ampleur, longueur } } en cm
 */
export const PixelMannequin = forwardRef(function PixelMannequin({ profil, pieces = [], vesteOuverte = false, hautRentre = false, adjustments, view: forced, showToggle = true, className }, ref) {
  const [view, setView] = useState(forced || 'duo');
  const [error, setError] = useState(null);
  const [mannequin, setMannequin] = useState(null);
  const v = forced || view;
  const avatar = useMemo(() => avatarEffectif(profil), [profil]);

  useEffect(() => {
    let alive = true;
    loadMannequin().then((m) => alive && setMannequin(m)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, []);

  const opts = useMemo(() => ({ vesteOuverte, hautRentre, adjustments }), [vesteOuverte, hautRentre, adjustments]);
  const habiller = (view) => {
    const base = mannequinView(mannequin, view, avatar);
    return AFFICHER_VETEMENTS && pieces.length ? dressView(base, bodyMaps(mannequin)[view], view, pieces, opts) : base;
  };
  const face = useMemo(() => (!mannequin || v === 'dos' ? null : habiller('face')), [mannequin, v, avatar, pieces, opts]); // eslint-disable-line react-hooks/exhaustive-deps
  const dos = useMemo(() => (!mannequin || v === 'face' ? null : habiller('dos')), [mannequin, v, avatar, pieces, opts]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    /** PNG des vues affichées à la résolution native, fond albâtre. */
    exportPNG: () => {
      const imgs = [face, dos].filter(Boolean);
      if (!imgs.length) return Promise.resolve(null);
      const { width: W, height: H } = imgs[0];
      const gap = 40;
      const c = document.createElement('canvas');
      c.width = W * imgs.length + gap * (imgs.length - 1);
      c.height = H;
      const ctx = c.getContext('2d');
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, c.width, c.height);
      imgs.forEach((img, k) => ctx.drawImage(spriteCanvas(img), k * (W + gap), 0));
      return new Promise((resolve) => c.toBlob(resolve, 'image/png'));
    },
  }), [face, dos]);

  return (
    <div className={cx('flex flex-col', className)} style={{ background: BACKGROUND }}>
      {showToggle && !forced && (
        <div className="flex justify-center pt-3">
          <Segmented value={view} onChange={setView} options={VIEWS} />
        </div>
      )}
      <div className="flex flex-1 items-start justify-center gap-4 p-3">
        {error && <p className="py-10 text-[13px] text-muted">Mannequin indisponible : {error}</p>}
        {!error && !mannequin && <p className="py-10 text-[13px] text-muted">Chargement du mannequin…</p>}
        {face && <FigureCanvas img={face} label={v === 'duo' ? 'Face' : ''} />}
        {dos && <FigureCanvas img={dos} label={v === 'duo' ? 'Dos' : ''} />}
      </div>
    </div>
  );
});

export default PixelMannequin;
