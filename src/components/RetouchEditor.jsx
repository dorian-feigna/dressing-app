// Éditeur de retouche du détourage (plein écran, souris et tactile).
//
// Outils :
//  • Effacer / Restaurer au pinceau (taille, dureté) ;
//  • « Bord intelligent » : le pinceau n'agit que sur les pixels dont la couleur est proche de celle
//    prélevée au début du tracé → on peut frotter le long d'un bord sans mordre sur le vêtement ;
//  • Baguette magique : clic = remplissage par similarité de couleur (zone contiguë), pour retirer ou ajouter ;
//  • Affinage global : lisser les bords, réduire / étendre d'un pixel ;
//  • Annuler / rétablir (25 niveaux), zoom molette ou pincement, déplacement à deux doigts ou clic droit.
// Le masque est un tableau 0–255 de la taille de la photo source ; l'affichage ne recalcule que la zone modifiée.

import { useCallback, useEffect, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { blobToCanvas } from '../lib/image.js';
import { alphaOf, decodeMask, encodeMask, encodeSource, finalizeCutout, loadSource } from '../services/backgroundRemoval.js';
import { Button, IconButton, Segmented, Spinner, Toggle, cx, portal } from './ui.jsx';
import { IconClose, IconRedo, IconUndo, IconZoomFit } from './Icons.jsx';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const UNDO_MAX = 25;
const TINT = [62, 92, 126]; // zones retirées affichées en bleu ardoise translucide

export function RetouchEditor({ source, mask, limited = false, onCancel, onApply }) {
  const { settings, notify } = useDressing();
  const viewportRef = useRef(null);
  const canvasRef = useRef(null);
  const st = useRef(null); // { W, H, src: Uint8ClampedArray RGBA, mask, maxMask, img: ImageData, sourceCanvas, sourceBlob }
  const undo = useRef([]);
  const redo = useRef([]);
  const pointers = useRef(new Map());
  const stroke = useRef(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tool, setTool] = useState('effacer');
  const [wandMode, setWandMode] = useState('retirer');
  const [size, setSize] = useState(40);
  const [hardness, setHardness] = useState(0.6);
  const [tolerance, setTolerance] = useState(28);
  const [smart, setSmart] = useState(true);
  const [ghost, setGhost] = useState(true);
  const [view, setView] = useState({ scale: 1, tx: 0, ty: 0 });
  const [cursor, setCursor] = useState(null);
  const [, setHistoryTick] = useState(0);
  const ghostRef = useRef(true);

  // ---------------------------------------------------------------- chargement
  useEffect(() => {
    let alive = true;
    (async () => {
      const sourceCanvas = source instanceof HTMLCanvasElement ? source : limited ? await blobToCanvas(source) : await loadSource(source);
      const W = sourceCanvas.width, H = sourceCanvas.height;
      const src = sourceCanvas.getContext('2d').getImageData(0, 0, W, H).data;
      let m;
      if (mask instanceof Uint8ClampedArray) m = new Uint8ClampedArray(mask);
      else if (mask) m = await decodeMask(mask, W, H);
      else m = alphaOf(sourceCanvas);
      if (!alive) return;
      const c = canvasRef.current;
      c.width = W; c.height = H;
      st.current = {
        W, H, src, mask: m, maxMask: limited ? new Uint8ClampedArray(m) : null,
        img: c.getContext('2d').createImageData(W, H), sourceCanvas,
        sourceBlob: !limited && source instanceof Blob ? source : null,
      };
      renderRect(0, 0, W, H);
      fit();
      setReady(true);
    })().catch((e) => notify(`Retouche impossible : ${e.message}`, 'error'));
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- rendu (zone modifiée uniquement)
  const renderRect = useCallback((x0, y0, x1, y1) => {
    const s = st.current;
    if (!s) return;
    x0 = clamp(Math.floor(x0), 0, s.W); y0 = clamp(Math.floor(y0), 0, s.H);
    x1 = clamp(Math.ceil(x1), 0, s.W); y1 = clamp(Math.ceil(y1), 0, s.H);
    if (x1 <= x0 || y1 <= y0) return;
    const d = s.img.data;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const i = y * s.W + x, p = i * 4, a = s.mask[i];
        if (ghostRef.current && a < 255) {
          // Zones retirées : visibles en transparence teintée pour pouvoir les restaurer
          const k = (255 - a) / 255 * 0.45;
          d[p] = s.src[p] * (1 - k) + TINT[0] * k;
          d[p + 1] = s.src[p + 1] * (1 - k) + TINT[1] * k;
          d[p + 2] = s.src[p + 2] * (1 - k) + TINT[2] * k;
          d[p + 3] = Math.max(a, 90);
        } else {
          d[p] = s.src[p]; d[p + 1] = s.src[p + 1]; d[p + 2] = s.src[p + 2]; d[p + 3] = a;
        }
      }
    }
    canvasRef.current.getContext('2d').putImageData(s.img, 0, 0, x0, y0, x1 - x0, y1 - y0);
  }, []);

  useEffect(() => { ghostRef.current = ghost; if (st.current) renderRect(0, 0, st.current.W, st.current.H); }, [ghost, renderRect]);

  // ---------------------------------------------------------------- vue (zoom / déplacement)
  function fit() {
    const s = st.current, vp = viewportRef.current;
    if (!s || !vp) return;
    const r = vp.getBoundingClientRect();
    const scale = Math.min(r.width / s.W, r.height / s.H) * 0.92;
    setView({ scale, tx: (r.width - s.W * scale) / 2, ty: (r.height - s.H * scale) / 2 });
  }

  function zoomAt(factor, cx0, cy0) {
    setView((v) => {
      const scale = clamp(v.scale * factor, 0.05, 12);
      const k = scale / v.scale;
      return { scale, tx: cx0 - (cx0 - v.tx) * k, ty: cy0 - (cy0 - v.ty) * k };
    });
  }

  const toImage = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    const s = st.current;
    return { x: ((e.clientX - r.left) / r.width) * s.W, y: ((e.clientY - r.top) / r.height) * s.H };
  };

  // ---------------------------------------------------------------- historique
  function pushUndo() {
    undo.current.push(new Uint8ClampedArray(st.current.mask));
    if (undo.current.length > UNDO_MAX) undo.current.shift();
    redo.current = [];
    setHistoryTick((t) => t + 1);
  }
  function restore(from, to) {
    const s = st.current;
    if (!from.current.length) return;
    to.current.push(new Uint8ClampedArray(s.mask));
    s.mask = from.current.pop();
    renderRect(0, 0, s.W, s.H);
    setHistoryTick((t) => t + 1);
  }

  // ---------------------------------------------------------------- outils
  function sampleColor(x, y) {
    const s = st.current;
    let r = 0, g = 0, b = 0, n = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const px = clamp(Math.round(x) + dx, 0, s.W - 1), py = clamp(Math.round(y) + dy, 0, s.H - 1);
      const p = (py * s.W + px) * 4;
      r += s.src[p]; g += s.src[p + 1]; b += s.src[p + 2]; n++;
    }
    return [r / n, g / n, b / n];
  }

  function dab(cx0, cy0) {
    const s = st.current, st0 = stroke.current;
    const r = size / 2, inner = r * hardness, tol2 = (tolerance * 2.6) ** 2;
    const x0 = Math.max(0, Math.floor(cx0 - r)), x1 = Math.min(s.W, Math.ceil(cx0 + r));
    const y0 = Math.max(0, Math.floor(cy0 - r)), y1 = Math.min(s.H, Math.ceil(cy0 + r));
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const d = Math.hypot(x - cx0, y - cy0);
        if (d > r) continue;
        let w = d <= inner ? 1 : 1 - (d - inner) / Math.max(1e-3, r - inner);
        const i = y * s.W + x;
        if (smart && st0.ref) {
          const p = i * 4;
          const dc = (s.src[p] - st0.ref[0]) ** 2 + (s.src[p + 1] - st0.ref[1]) ** 2 + (s.src[p + 2] - st0.ref[2]) ** 2;
          if (dc > tol2) continue;
          w *= 1 - dc / tol2 * 0.5; // transition douce près de la limite de tolérance
        }
        if (tool === 'effacer') s.mask[i] = Math.min(s.mask[i], 255 * (1 - w));
        else {
          const target = Math.max(s.mask[i], 255 * w);
          s.mask[i] = s.maxMask ? Math.min(target, s.maxMask[i]) : target;
        }
      }
    }
    renderRect(x0, y0, x1, y1);
  }

  function strokeTo(p) {
    const st0 = stroke.current;
    const step = Math.max(1, size / 5);
    const dist = Math.hypot(p.x - st0.last.x, p.y - st0.last.y);
    const n = Math.ceil(dist / step);
    for (let k = 1; k <= n; k++) dab(st0.last.x + ((p.x - st0.last.x) * k) / n, st0.last.y + ((p.y - st0.last.y) * k) / n);
    st0.last = p;
  }

  /** Baguette magique : remplissage 4-connexe par similarité de couleur avec le point cliqué. */
  function wand(p) {
    const s = st.current;
    const sx = Math.floor(p.x), sy = Math.floor(p.y);
    if (sx < 0 || sy < 0 || sx >= s.W || sy >= s.H) return;
    pushUndo();
    const ref = sampleColor(sx, sy), tol2 = (tolerance * 2.6) ** 2;
    const seen = new Uint8Array(s.W * s.H);
    const stack = new Int32Array(s.W * s.H);
    let top = 0, minX = sx, maxX = sx, minY = sy, maxY = sy, count = 0;
    stack[top++] = sy * s.W + sx;
    seen[sy * s.W + sx] = 1;
    const value = wandMode === 'retirer' ? 0 : 255;
    while (top) {
      const i = stack[--top];
      const x = i % s.W, y = (i / s.W) | 0, p4 = i * 4;
      const dc = (s.src[p4] - ref[0]) ** 2 + (s.src[p4 + 1] - ref[1]) ** 2 + (s.src[p4 + 2] - ref[2]) ** 2;
      if (dc > tol2) continue;
      s.mask[i] = value === 255 && s.maxMask ? s.maxMask[i] : value;
      count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && !seen[i - 1]) { seen[i - 1] = 1; stack[top++] = i - 1; }
      if (x < s.W - 1 && !seen[i + 1]) { seen[i + 1] = 1; stack[top++] = i + 1; }
      if (y > 0 && !seen[i - s.W]) { seen[i - s.W] = 1; stack[top++] = i - s.W; }
      if (y < s.H - 1 && !seen[i + s.W]) { seen[i + s.W] = 1; stack[top++] = i + s.W; }
    }
    smoothRegion(minX - 2, minY - 2, maxX + 3, maxY + 3);
    renderRect(minX - 3, minY - 3, maxX + 4, maxY + 4);
    if (!count) notify('Aucune zone de cette couleur à cet endroit.');
  }

  /** Flou 3×3 du masque sur une zone (anti-crénelage des bords). */
  function smoothRegion(x0, y0, x1, y1) {
    const s = st.current;
    x0 = clamp(x0, 1, s.W - 1); y0 = clamp(y0, 1, s.H - 1); x1 = clamp(x1, 1, s.W - 1); y1 = clamp(y1, 1, s.H - 1);
    const copy = new Uint8ClampedArray(s.mask);
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += copy[(y + dy) * s.W + x + dx];
      const i = y * s.W + x;
      const v = sum / 9;
      s.mask[i] = s.maxMask ? Math.min(v, s.maxMask[i]) : v;
    }
  }

  /** Érosion (−1) ou dilatation (+1) d'un pixel sur tout le masque. */
  function morph(dir) {
    const s = st.current;
    pushUndo();
    const copy = new Uint8ClampedArray(s.mask);
    for (let y = 1; y < s.H - 1; y++) for (let x = 1; x < s.W - 1; x++) {
      let v = copy[y * s.W + x];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n = copy[(y + dy) * s.W + x + dx];
        v = dir < 0 ? Math.min(v, n) : Math.max(v, n);
      }
      const i = y * s.W + x;
      s.mask[i] = s.maxMask ? Math.min(v, s.maxMask[i]) : v;
    }
    renderRect(0, 0, s.W, s.H);
  }

  function smoothAll() {
    const s = st.current;
    pushUndo();
    smoothRegion(1, 1, s.W - 1, s.H - 1);
    renderRect(0, 0, s.W, s.H);
  }

  // ---------------------------------------------------------------- pointeurs
  function onDown(e) {
    if (!st.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      // Deuxième doigt : on abandonne le tracé (annulé) et on passe en zoom / déplacement
      if (stroke.current?.started) { restore(undo, redo); redo.current.pop(); }
      stroke.current = null;
      return;
    }
    if (e.button === 2 || e.button === 1) { stroke.current = { pan: true, x: e.clientX, y: e.clientY }; return; }
    const p = toImage(e);
    if (tool === 'baguette') { wand(p); return; }
    pushUndo();
    stroke.current = { started: true, last: p, ref: smart ? sampleColor(p.x, p.y) : null };
    dab(p.x, p.y);
  }

  function onMove(e) {
    const vp = viewportRef.current.getBoundingClientRect();
    if (st.current && e.pointerType !== 'touch') {
      setCursor({ x: e.clientX - vp.left, y: e.clientY - vp.top });
    }
    if (!pointers.current.has(e.pointerId)) return;
    const prev = pointers.current.get(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)[1];
      const d0 = Math.hypot(prev.x - other.x, prev.y - other.y), d1 = Math.hypot(a.x - b.x, a.y - b.y);
      const cx0 = (a.x + b.x) / 2 - vp.left, cy0 = (a.y + b.y) / 2 - vp.top;
      setView((v) => {
        const scale = clamp(v.scale * (d1 / Math.max(1, d0)), 0.05, 12), k = scale / v.scale;
        return { scale, tx: cx0 - (cx0 - v.tx) * k + (e.clientX - prev.x) / 2, ty: cy0 - (cy0 - v.ty) * k + (e.clientY - prev.y) / 2 };
      });
      return;
    }
    const s = stroke.current;
    if (!s) return;
    if (s.pan) {
      setView((v) => ({ ...v, tx: v.tx + e.clientX - s.x, ty: v.ty + e.clientY - s.y }));
      s.x = e.clientX; s.y = e.clientY;
      return;
    }
    if (s.started) strokeTo(toImage(e));
  }

  function onUp(e) {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) stroke.current = null;
  }

  function onWheel(e) {
    const vp = viewportRef.current.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - vp.left, e.clientY - vp.top);
  }

  // Raccourcis clavier : Ctrl+Z / Ctrl+Y, [ et ] pour la taille du pinceau
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); restore(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); restore(redo, undo); }
      else if (e.key === '[') setSize((v) => clamp(v - 5, 4, 300));
      else if (e.key === ']') setSize((v) => clamp(v + 5, 4, 300));
      else if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  async function apply() {
    const s = st.current;
    setBusy(true);
    try {
      const img = settings.images;
      const result = await finalizeCutout(s.sourceCanvas, s.mask, {
        maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: limited ? 0 : img.exposure,
      });
      const keep = !limited && img.keepOriginals;
      await onApply({
        ...result,
        mask: s.mask,
        sourceBlob: keep ? (s.sourceBlob || await encodeSource(s.sourceCanvas)) : null,
        maskBlob: keep ? await encodeMask(s.mask, s.W, s.H) : null,
      });
    } catch (e) {
      notify(`Échec : ${e.message}`, 'error');
      setBusy(false);
    }
  }

  const brushPx = size * view.scale;

  return portal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-bg">
      {/* Barre supérieure */}
      <div className="dr-glass flex h-14 shrink-0 items-center gap-2 border-b border-line px-3">
        <IconButton label="Fermer sans enregistrer" onClick={onCancel}><IconClose /></IconButton>
        <div className="mr-auto">
          <div className="text-[14px] font-semibold">Retouche du détourage</div>
          {limited && <div className="text-[11px] text-muted">Photo d&apos;origine non conservée : restauration limitée à la découpe actuelle</div>}
        </div>
        <IconButton label="Annuler (Ctrl+Z)" onClick={() => restore(undo, redo)} disabled={!undo.current.length}><IconUndo size={18} /></IconButton>
        <IconButton label="Rétablir (Ctrl+Y)" onClick={() => restore(redo, undo)} disabled={!redo.current.length}><IconRedo size={18} /></IconButton>
        <IconButton label="Ajuster à l'écran" onClick={fit}><IconZoomFit size={18} /></IconButton>
        <Button onClick={apply} disabled={!ready || busy} className="ml-1">{busy && <Spinner className="border-t-surface" />} Appliquer</Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Zone de travail */}
        <div
          ref={viewportRef}
          className="dr-checker relative min-h-0 flex-1 touch-none select-none overflow-hidden"
          style={{ cursor: tool === 'baguette' ? 'crosshair' : 'none' }}
          onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          onPointerLeave={() => setCursor(null)} onWheel={onWheel} onContextMenu={(e) => e.preventDefault()}
        >
          <canvas ref={canvasRef} className="absolute left-0 top-0 origin-top-left"
            style={{ transform: `translate(${view.tx}px, ${view.ty}px) scale(${view.scale})`, imageRendering: view.scale > 2 ? 'pixelated' : 'auto' }} />
          {cursor && tool !== 'baguette' && (
            <span className="pointer-events-none absolute rounded-full border border-white shadow-[0_0_0_1px_rgba(0,0,0,0.5)]"
              style={{ left: cursor.x - brushPx / 2, top: cursor.y - brushPx / 2, width: brushPx, height: brushPx }} />
          )}
          {!ready && <div className="absolute inset-0 flex items-center justify-center"><Spinner className="h-6 w-6" /></div>}
        </div>

        {/* Outils */}
        <div className="shrink-0 space-y-4 border-t border-line bg-surface p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] lg:w-[300px] lg:border-l lg:border-t-0">
          <Segmented value={tool} onChange={setTool} className="w-full justify-between"
            options={[{ value: 'effacer', label: 'Effacer' }, { value: 'restaurer', label: 'Restaurer' }, { value: 'baguette', label: 'Baguette' }]} />

          {tool === 'baguette' ? (
            <>
              <Segmented value={wandMode} onChange={setWandMode} options={[{ value: 'retirer', label: 'Retirer la zone' }, { value: 'ajouter', label: 'Ajouter la zone' }]} />
              <p className="text-[12px] text-muted">Clique sur une zone de couleur homogène (reste de fond, ombre…) : elle est sélectionnée jusqu&apos;aux contours.</p>
            </>
          ) : (
            <>
              <Range label="Taille" value={size} min={4} max={300} onChange={setSize} unit=" px" />
              <Range label="Dureté" value={Math.round(hardness * 100)} min={0} max={100} onChange={(v) => setHardness(v / 100)} unit=" %" />
              <Toggle checked={smart} onChange={setSmart} label="Bord intelligent" />
              <p className="-mt-2 text-[12px] text-muted">N&apos;agit que sur la couleur prélevée au début du tracé : longe un bord sans toucher au vêtement.</p>
            </>
          )}
          {(tool === 'baguette' || smart) && <Range label="Tolérance de couleur" value={tolerance} min={4} max={90} onChange={setTolerance} />}

          <div className="grid grid-cols-3 gap-1.5 border-t border-line pt-4">
            <Button size="sm" variant="secondary" onClick={() => morph(-1)}>Réduire</Button>
            <Button size="sm" variant="secondary" onClick={smoothAll}>Lisser</Button>
            <Button size="sm" variant="secondary" onClick={() => morph(1)}>Étendre</Button>
          </div>
          <Toggle checked={ghost} onChange={setGhost} label="Voir les zones retirées" />
          <p className="hidden text-[11px] text-faint lg:block">Molette : zoom · clic droit glissé : déplacer · [ ] : taille du pinceau · Ctrl+Z : annuler</p>
          <p className="text-[11px] text-faint lg:hidden">Un doigt : peindre · deux doigts : zoomer et déplacer</p>
        </div>
      </div>
    </div>,
  );
}

function Range({ label, value, min, max, onChange, unit = '' }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[13px]"><span className="text-muted">{label}</span><span className="tabular-nums">{value}{unit}</span></span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className={cx('w-full accent-[var(--dr-color-accent)]')} />
    </label>
  );
}
