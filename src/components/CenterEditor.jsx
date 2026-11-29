// Recentrage d'une pièce, depuis sa fiche : centrage automatique (trimAndCenterCutout : carré, marge 10 %,
// pièce centrée), puis réglage manuel si besoin — glisser pour déplacer, curseur pour la taille, boutons
// de centrage horizontal / vertical (aimantation au centre à ±6 px). Face et dos se règlent séparément.
// L'image remplace la découpe existante (même fichier dans images/) ; l'ancienne reste dans l'historique Git.

import { useEffect, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { blobToCanvas, canvasToBlob, centerPlacement, cropToContent, mimeFromPath, placeCutout } from '../lib/image.js';
import { Button, Segmented, Sheet, Spinner } from './ui.jsx';

const MARGIN = 0.1;
const SNAP = 6; // aimantation au centre (px du carré)

export function CenterEditor({ garment, onClose }) {
  const { getImageUrl, replaceImage, settings, notify } = useDressing();
  const size = settings.images.maxSize || 800;
  const faces = [{ value: 'image_path', label: 'Face' }, ...(garment.image_dos_path ? [{ value: 'image_dos_path', label: 'Dos' }] : [])];
  const [side, setSide] = useState('image_path');
  const [crop, setCrop] = useState(null); // pièce rognée
  const [auto, setAuto] = useState(null); // { scale, cx, cy } du centrage automatique
  const [pose, setPose] = useState(null); // { scale, cx, cy } courant
  const [busy, setBusy] = useState(false);
  const view = useRef(null);
  const drag = useRef(null);

  // Chargement de la découpe et calcul du centrage automatique
  useEffect(() => {
    let alive = true;
    setCrop(null); setPose(null);
    (async () => {
      const url = await getImageUrl(garment[side]);
      if (!url) throw new Error('Image introuvable.');
      const c = cropToContent(await blobToCanvas(await (await fetch(url)).blob()));
      const p = centerPlacement(c.width, c.height, size, MARGIN);
      const a = { scale: p.scale, cx: p.dx + p.fw / 2, cy: p.dy + p.fh / 2 };
      if (alive) { setCrop(c); setAuto(a); setPose(a); }
    })().catch((e) => notify(e.message, 'error'));
    return () => { alive = false; };
  }, [garment, side, size, getImageUrl, notify]);

  // Aperçu : pièce + repères (zone utile 10 %, axes centraux)
  useEffect(() => {
    const cv = view.current;
    if (!cv || !crop || !pose) return;
    cv.width = size; cv.height = size;
    const ctx = cv.getContext('2d');
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(placeCutout(crop, { size, ...pose }), 0, 0);
    const m = size * MARGIN;
    ctx.save();
    ctx.setLineDash([10, 8]);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(37, 99, 235, 0.55)';
    ctx.strokeRect(m, m, size - 2 * m, size - 2 * m);
    ctx.strokeStyle = 'rgba(14, 14, 16, 0.18)';
    ctx.beginPath(); ctx.moveTo(size / 2, 0); ctx.lineTo(size / 2, size); ctx.moveTo(0, size / 2); ctx.lineTo(size, size / 2); ctx.stroke();
    ctx.restore();
  }, [crop, pose, size]);

  const snap = (v) => (Math.abs(v - size / 2) <= SNAP ? size / 2 : v);
  const k = () => size / view.current.getBoundingClientRect().width; // px écran → px du carré

  function onDown(e) {
    if (!pose) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, cx: pose.cx, cy: pose.cy };
  }
  function onMove(e) {
    const d = drag.current;
    if (!d) return;
    const f = k();
    setPose((p) => ({ ...p, cx: snap(d.cx + (e.clientX - d.x) * f), cy: snap(d.cy + (e.clientY - d.y) * f) }));
  }
  const onUp = () => { drag.current = null; };

  const ratio = pose && auto ? pose.scale / auto.scale : 1;
  const setRatio = (r) => setPose((p) => ({ ...p, scale: auto.scale * r }));

  async function apply() {
    setBusy(true);
    try {
      const path = garment[side];
      const type = mimeFromPath(path);
      const blob = await canvasToBlob(placeCutout(crop, { size, ...pose }), type, settings.images.quality);
      if (blob.type !== type) throw new Error(`encodage ${type} indisponible dans ce navigateur`);
      await replaceImage(path, blob);
      notify(`${side === 'image_path' ? 'Face' : 'Dos'} recentré${side === 'image_path' ? 'e' : ''}.`);
      onClose();
    } catch (e) {
      notify(`Recentrage impossible : ${e.message}`, 'error');
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Recentrer la pièce"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button onClick={apply} disabled={!pose || busy}>{busy ? <Spinner className="border-t-surface" /> : null} Enregistrer</Button>
      </>}>
      {faces.length > 1 && <Segmented value={side} onChange={setSide} options={faces} className="mb-4" />}
      <div className="dr-checker mx-auto mb-4 aspect-square w-full max-w-[420px] overflow-hidden rounded-dr-lg border border-line">
        {pose ? (
          <canvas ref={view} className="h-full w-full cursor-grab touch-none active:cursor-grabbing"
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
        ) : <div className="flex h-full items-center justify-center"><Spinner /></div>}
      </div>
      <div className="space-y-4">
        <label className="block">
          <span className="mb-1 flex justify-between text-[12px] text-muted"><span>Taille</span><span className="tabular-nums">{Math.round(ratio * 100)} %</span></span>
          <input type="range" min="0.5" max="1.6" step="0.01" value={ratio} disabled={!pose} onChange={(e) => setRatio(Number(e.target.value))}
            className="w-full accent-[var(--dr-color-ink)]" />
        </label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" disabled={!pose} onClick={() => setPose(auto)}>Centrage automatique</Button>
          <Button size="sm" variant="ghost" disabled={!pose} onClick={() => setPose((p) => ({ ...p, cx: size / 2 }))}>Centrer horizontalement</Button>
          <Button size="sm" variant="ghost" disabled={!pose} onClick={() => setPose((p) => ({ ...p, cy: size / 2 }))}>Centrer verticalement</Button>
        </div>
        <p className="text-[12px] leading-relaxed text-muted">
          Glisse la pièce pour la déplacer. Le cadre bleu marque la marge de 10 % ; la pièce s&apos;aimante au centre.
          Le centrage automatique se base sur les pixels visibles : si une ombre ou un reste de fond le décale, règle-le à la main.
        </p>
      </div>
    </Sheet>
  );
}
