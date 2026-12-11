// Canevas de composition (flat-lay et essayage basique).
// Coordonnées NORMALISÉES (0–1, relatives au plateau) : x, y = coin haut-gauche, w = largeur, rot en degrés,
// z = ordre des calques. Indépendant de la taille d'écran → stockable tel quel dans tenues.json.
// Les événements de déplacement des poignées remontent (bubbling) jusqu'au calque parent.
// Gestes : glisser (souris / doigt), pincer à deux doigts pour redimensionner, poignées d'échelle et de rotation.

import { familleDe } from '../data/taxonomie.js';
import { useRef } from 'react';
import { useImageUrl } from '../data/DressingStore.jsx';
import { cx } from './ui.jsx';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function LayerImage({ garment }) {
  const url = useImageUrl(garment?.image_path);
  if (!url) return <div className="aspect-square w-full rounded-full opacity-20" style={{ background: garment?.code_hex || '#ddd' }} />;
  return <img src={url} alt={garment?.nom || ''} draggable={false} className="pointer-events-none block w-full select-none" />;
}

export function BoardCanvas({ layers, onChange, garmentsById, editable = true, selectedId = null, onSelect, ratio = '4 / 5', background = '#FFFFFF', backgroundNode = null, className }) {
  const boardRef = useRef(null);
  const gesture = useRef(null); // { mode, id, start…, pointers: Map }

  const update = (id, patch) => onChange?.(layers.map((l) => (l.vet_id === id ? { ...l, ...patch } : l)));
  const rect = () => boardRef.current.getBoundingClientRect();

  function onLayerDown(e, layer, mode = 'move') {
    if (!editable) return;
    e.stopPropagation();
    onSelect?.(layer.vet_id);
    e.currentTarget.setPointerCapture(e.pointerId);
    const g = gesture.current?.id === layer.vet_id && gesture.current.mode === 'move' && mode === 'move' ? gesture.current : null;
    if (g) {
      // Deuxième doigt sur le même calque → pincement
      g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const [a, b] = [...g.pointers.values()];
      g.pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), w: layer.w };
      return;
    }
    gesture.current = {
      mode, id: layer.vet_id, sx: e.clientX, sy: e.clientY, layer: { ...layer }, r: rect(),
      pointers: new Map([[e.pointerId, { x: e.clientX, y: e.clientY }]]), pinch: null,
    };
  }

  function onLayerMove(e) {
    const g = gesture.current;
    if (!g || !g.pointers.has(e.pointerId)) return;
    g.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const { r, layer } = g;
    if (g.pinch && g.pointers.size >= 2) {
      const [a, b] = [...g.pointers.values()];
      const w = clamp(g.pinch.w * (Math.hypot(a.x - b.x, a.y - b.y) / g.pinch.dist), 0.06, 1.2);
      update(g.id, { w, x: layer.x + (layer.w - w) / 2 });
      return;
    }
    const dx = (e.clientX - g.sx) / r.width;
    const dy = (e.clientY - g.sy) / r.height;
    if (g.mode === 'move') {
      update(g.id, { x: clamp(layer.x + dx, -layer.w / 2, 1 - layer.w / 2), y: clamp(layer.y + dy, -0.2, 0.95) });
    } else if (g.mode === 'scale') {
      const w = clamp(layer.w + dx, 0.06, 1.2);
      update(g.id, { w });
    } else if (g.mode === 'rotate') {
      const el = boardRef.current.querySelector(`[data-layer="${g.id}"]`).getBoundingClientRect();
      const cxp = el.left + el.width / 2, cyp = el.top + el.height / 2;
      let deg = (Math.atan2(e.clientY - cyp, e.clientX - cxp) * 180) / Math.PI + 90;
      if (deg > 180) deg -= 360;
      if (Math.abs(deg) < 4) deg = 0; // aimantation à l'horizontale
      update(g.id, { rot: Math.round(deg) });
    }
  }

  function onLayerUp(e) {
    const g = gesture.current;
    if (!g) return;
    g.pointers.delete(e.pointerId);
    if (g.pointers.size === 0) gesture.current = null;
    else if (g.pinch) { g.pinch = null; const [[, p]] = [...g.pointers]; g.sx = p.x; g.sy = p.y; g.layer = layers.find((l) => l.vet_id === g.id); }
  }

  const sorted = [...layers].sort((a, b) => a.z - b.z);

  return (
    <div
      ref={boardRef}
      className={cx('relative w-full overflow-hidden rounded-dr-lg border border-line', className)}
      style={{ aspectRatio: ratio, background }}
      onPointerDown={() => editable && onSelect?.(null)}
    >
      {backgroundNode}
      {sorted.map((l) => {
        const garment = garmentsById[l.vet_id];
        const sel = editable && selectedId === l.vet_id;
        return (
          <div
            key={l.vet_id}
            data-layer={l.vet_id}
            className={cx('absolute', editable && 'cursor-grab touch-none active:cursor-grabbing', sel && 'outline outline-1 outline-offset-4 outline-[var(--dr-color-accent)]')}
            style={{ left: `${l.x * 100}%`, top: `${l.y * 100}%`, width: `${l.w * 100}%`, transform: `rotate(${l.rot || 0}deg)`, zIndex: l.z }}
            onPointerDown={(e) => onLayerDown(e, l)}
            onPointerMove={onLayerMove}
            onPointerUp={onLayerUp}
            onPointerCancel={onLayerUp}
          >
            <LayerImage garment={garment} />
            {sel && (
              <>
                <span
                  className="absolute -right-3 -bottom-3 h-6 w-6 cursor-nwse-resize touch-none rounded-full border border-ink bg-surface"
                  onPointerDown={(e) => onLayerDown(e, l, 'scale')}
                  aria-label="Redimensionner"
                />
                <span
                  className="absolute -top-8 left-1/2 h-6 w-6 -translate-x-1/2 cursor-alias touch-none rounded-full border border-ink bg-surface"
                  onPointerDown={(e) => onLayerDown(e, l, 'rotate')}
                  aria-label="Pivoter"
                />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Disposition automatique d'une liste de pièces façon flat-lay éditorial (plateau 4:5). */
export function autoLayout(garments) {
  const slots = {
    'Vestes & Manteaux': { x: 0.05, y: 0.05, w: 0.46 },
    'Hauts': { x: 0.5, y: 0.06, w: 0.42 },
    'Ensembles': { x: 0.5, y: 0.06, w: 0.42 },
    'Bas': { x: 0.55, y: 0.42, w: 0.3 },
    'Chaussures': { x: 0.1, y: 0.7, w: 0.34 },
    'Accessoires': { x: 0.14, y: 0.42, w: 0.22 },
  };
  const used = {};
  return garments.map((g, i) => {
    const f = familleDe(g);
    const s = slots[f] || { x: 0.3, y: 0.3, w: 0.3 };
    const k = used[f] = (used[f] || 0) + 1;
    const shift = (k - 1) * 0.06;
    return { vet_id: g.id, x: s.x + shift, y: s.y + shift, w: s.w, rot: 0, z: i + 1 };
  });
}

/**
 * Export PNG haute définition d'une planche.
 * @param drawBackground optionnel (ctx, W, H) => Promise|void : dessine un fond (ex. mannequin)
 */
export async function exportBoard({ layers, garmentsById, getImageUrl, width = 1600, ratio = 4 / 5, background = '#FFFFFF', drawBackground }) {
  const W = width, H = Math.round(width / ratio);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, W, H);
  if (drawBackground) await drawBackground(ctx, W, H);
  for (const l of [...layers].sort((a, b) => a.z - b.z)) {
    const url = await getImageUrl(garmentsById[l.vet_id]?.image_path);
    if (!url) continue;
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const w = l.w * W, h = w * (img.naturalHeight / img.naturalWidth);
    ctx.save();
    ctx.translate(l.x * W + w / 2, l.y * H + h / 2);
    ctx.rotate(((l.rot || 0) * Math.PI) / 180);
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  return new Promise((res) => canvas.toBlob(res, 'image/png'));
}
