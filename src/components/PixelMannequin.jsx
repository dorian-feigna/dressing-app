// Mannequin Pixel Art 2D (vues Face et Dos) : rendu instantané sur Canvas, sans dépendance 3D.
// L'avatar (carnation, cheveux, pilosité, yeux) vient du profil et de la section Colorimétrie ;
// les vêtements sont dessinés par la bibliothèque de patrons (engine/pixelPatterns.js).

import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { renderFigure } from '../engine/figure.js';
import { BACKGROUND, H, W } from '../engine/pixelArtEngine.js';
import { avatarEffectif } from '../data/avatar.js';
import { Segmented, cx } from './ui.jsx';

const VIEWS = [{ value: 'duo', label: 'Face + Dos' }, { value: 'face', label: 'Face' }, { value: 'dos', label: 'Dos' }];

function FigureCanvas({ img, label }) {
  const ref = useRef(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = W; c.height = H;
    c.getContext('2d').putImageData(new ImageData(img.data, W, H), 0, 0);
  }, [img]);
  return (
    <figure className="flex min-w-0 flex-1 flex-col items-center">
      {label && <figcaption className="mb-1 text-[12px] tracking-wide text-muted">{label}</figcaption>}
      <canvas ref={ref} aria-label={`Mannequin vue ${label || ''}`} className="aspect-[2/3] w-full max-w-[420px]" style={{ imageRendering: 'pixelated' }} />
    </figure>
  );
}

/**
 * @param pieces      vêtements portés (fiches dressing.json)
 * @param profil      profil (sexe, morphologie, avatar, colorimetrie)
 * @param adjustments { [id]: { ampleur, longueur } } en pixels (≈ cm)
 * @param view        vue imposée ('duo' | 'face' | 'dos') ; sinon bascule affichée
 */
export const PixelMannequin = forwardRef(function PixelMannequin({ pieces = [], profil, adjustments = {}, view: forced, showToggle = true, className }, ref) {
  const [view, setView] = useState(forced || 'duo');
  const v = forced || view;
  const avatar = useMemo(() => avatarEffectif(profil), [profil]);
  const render = (which) => renderFigure({ view: which, sexe: profil?.sexe, morpho: profil?.morphologie, avatar, pieces, adjustments });
  const face = useMemo(() => (v === 'dos' ? null : render('face')), [v, avatar, pieces, adjustments, profil?.sexe, profil?.morphologie]); // eslint-disable-line react-hooks/exhaustive-deps
  const dos = useMemo(() => (v === 'face' ? null : render('dos')), [v, avatar, pieces, adjustments, profil?.sexe, profil?.morphologie]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    /** PNG net (pixels agrandis sans lissage) des vues affichées, fond albâtre. */
    exportPNG: (scale = 6) => {
      const imgs = [face, dos].filter(Boolean);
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
        {face && <FigureCanvas img={face} label={v === 'duo' ? 'Face' : ''} />}
        {dos && <FigureCanvas img={dos} label={v === 'duo' ? 'Dos' : ''} />}
      </div>
    </div>
  );
});

export default PixelMannequin;
