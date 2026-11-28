// Mannequin Pixel Art 2D haute définition (vues Face et Dos, grille 160 × 240) : rendu local sur Canvas.
// L'avatar (carnation, cheveux, pilosité, yeux) vient du profil et de la section Colorimétrie ; les vêtements
// sont des patrons indexés RLE (engine/sprites), chargés à la demande puis recolorés selon leur code_hex.
// Affichage net : facteur d'échelle entier, image-rendering: pixelated, aucun lissage.

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { figureReady, prepareFigure, renderFigure } from '../engine/figure.js';
import { BACKGROUND } from '../engine/pixelArtEngine.js';
import { avatarEffectif } from '../data/avatar.js';
import { Segmented, cx } from './ui.jsx';

const VIEWS = [{ value: 'duo', label: 'Face + Dos' }, { value: 'face', label: 'Face' }, { value: 'dos', label: 'Dos' }];

/** Canvas à l'échelle entière la plus grande possible dans la largeur disponible (pixels nets). */
function FigureCanvas({ img, label }) {
  const box = useRef(null);
  const ref = useRef(null);
  const [scale, setScale] = useState(2);
  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([e]) => setScale(Math.max(1, Math.min(4, Math.floor(e.contentRect.width / img.width)))));
    ro.observe(el);
    return () => ro.disconnect();
  }, [img.width]);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  }, [img]);
  return (
    // overflow-hidden + max-width : la largeur du canvas ne peut pas élargir sa colonne (pas de boucle avec le
    // ResizeObserver) ; l'échelle entière est recalculée sur la largeur réellement disponible.
    <figure ref={box} className="flex min-w-0 flex-1 flex-col items-center overflow-hidden">
      {label && <figcaption className="mb-1 text-[12px] tracking-wide text-muted">{label}</figcaption>}
      <canvas ref={ref} aria-label={`Mannequin vue ${label || ''}`} style={{ imageRendering: 'pixelated', width: img.width * scale, maxWidth: '100%', height: 'auto', aspectRatio: `${img.width} / ${img.height}` }} />
    </figure>
  );
}

/**
 * @param pieces      vêtements portés (fiches dressing.json)
 * @param profil      profil (sexe, morphologie, avatar, colorimetrie)
 * @param adjustments { [id]: { ampleur, longueur } } en pixels (≈ 0,8 cm)
 * @param view        vue imposée ('duo' | 'face' | 'dos') ; sinon bascule affichée
 */
export const PixelMannequin = forwardRef(function PixelMannequin({ pieces = [], profil, adjustments = {}, view: forced, showToggle = true, className }, ref) {
  const [view, setView] = useState(forced || 'duo');
  const [loaded, setLoaded] = useState(0); // incrémenté quand de nouveaux patrons sont en cache
  const [error, setError] = useState(null);
  const v = forced || view;
  const avatar = useMemo(() => avatarEffectif(profil), [profil]);
  const opts = { sexe: profil?.sexe, pieces, adjustments };
  const ready = figureReady(opts);

  useEffect(() => {
    if (ready) return undefined;
    let alive = true;
    prepareFigure(opts).then(() => alive && setLoaded((n) => n + 1)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [ready, pieces, adjustments, profil?.sexe]); // eslint-disable-line react-hooks/exhaustive-deps

  const render = (which) => renderFigure({ view: which, sexe: profil?.sexe, morpho: profil?.morphologie, avatar, pieces, adjustments });
  const deps = [v, avatar, pieces, adjustments, profil?.sexe, profil?.morphologie, ready, loaded];
  const face = useMemo(() => (!ready || v === 'dos' ? null : render('face')), deps); // eslint-disable-line react-hooks/exhaustive-deps
  const dos = useMemo(() => (!ready || v === 'face' ? null : render('dos')), deps); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    /** PNG net (pixels agrandis sans lissage) des vues affichées, fond albâtre. */
    exportPNG: (scale = 5) => {
      const imgs = [face, dos].filter(Boolean);
      if (!imgs.length) return Promise.resolve(null);
      const { width: W, height: H } = imgs[0];
      const gap = 12;
      const c = document.createElement('canvas');
      c.width = (W * imgs.length + gap * (imgs.length - 1)) * scale;
      c.height = H * scale;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = BACKGROUND;
      ctx.fillRect(0, 0, c.width, c.height);
      imgs.forEach((img, k) => {
        const tmp = document.createElement('canvas');
        tmp.width = W; tmp.height = H;
        tmp.getContext('2d').putImageData(new ImageData(img.data, W, H), 0, 0);
        ctx.drawImage(tmp, k * (W + gap) * scale, 0, W * scale, H * scale);
      });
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
        {error && <p className="py-10 text-[13px] text-muted">Patrons indisponibles : {error}</p>}
        {!error && !ready && <p className="py-10 text-[13px] text-muted">Chargement des patrons…</p>}
        {face && <FigureCanvas img={face} label={v === 'duo' ? 'Face' : ''} />}
        {dos && <FigureCanvas img={dos} label={v === 'duo' ? 'Dos' : ''} />}
      </div>
    </div>
  );
});

export default PixelMannequin;
