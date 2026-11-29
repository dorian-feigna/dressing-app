// Modale « Dupliquer dans un autre coloris » : choix du coloris (pipette, teintes courantes, nom, sous-ton),
// aperçu avant / après recolorisé en direct, puis création d'une nouvelle pièce indépendante.
// L'image (et la photo du dos si elle existe) est recolorisée localement sur un canevas hors écran,
// au même format que les autres découpes (Réglages → Images), puis envoyée dans images/ du dépôt.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { SOUS_TONS } from '../data/schema.js';
import { buildDuplicate } from '../data/duplicate.js';
import { PALETTE_NOMS, nameFromHex, rgbToHex, undertoneFromHex } from '../lib/color.js';
import { blobToCanvas, canvasToBlob, dominantColor } from '../lib/image.js';
import { recolorCanvas, recolorCutout } from '../lib/cutoutRecolor.js';
import { todayISO } from '../lib/format.js';
import { Button, Field, Segmented, Sheet, Spinner, cx } from './ui.jsx';

const TEINTES = Object.entries(PALETTE_NOMS).map(([nom, rgb]) => ({ nom, hex: rgbToHex(rgb) }));
const PREVIEW_MAX = 360; // aperçu réduit : recalcul instantané à chaque changement de couleur

/** Copie réduite d'un canvas pour l'aperçu. */
function shrink(canvas, max) {
  const k = Math.min(1, max / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.round(canvas.width * k); c.height = Math.round(canvas.height * k);
  c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
  return c;
}

export function DuplicateColorSheet({ garment, onClose, onCreated }) {
  const { getImageUrl, settings, addGarment, nextGarmentId, notify } = useDressing();
  const [hex, setHex] = useState(garment.code_hex || '#808080');
  const [nom, setNom] = useState('');
  const [sousTon, setSousTon] = useState(undertoneFromHex(garment.code_hex || '#808080'));
  const [nomTouche, setNomTouche] = useState(false);
  const [tonTouche, setTonTouche] = useState(false);
  const [src, setSrc] = useState(null); // { canvas (pleine taille), small, sourceHex, blob }
  const [previewUrl, setPreviewUrl] = useState(null);
  const [busy, setBusy] = useState(false);
  const timer = useRef(null);

  // Image source : chargée une fois ; la couleur d'origine est mesurée sur l'image (plus fiable que la fiche)
  useEffect(() => {
    let alive = true;
    (async () => {
      const url = await getImageUrl(garment.image_path);
      if (!url) throw new Error('Image de la pièce introuvable.');
      const blob = await (await fetch(url)).blob();
      const canvas = await blobToCanvas(blob);
      if (alive) setSrc({ canvas, small: shrink(canvas, PREVIEW_MAX), sourceHex: dominantColor(canvas), blob });
    })().catch((e) => notify(e.message, 'error'));
    return () => { alive = false; };
  }, [garment.image_path, getImageUrl, notify]);

  // Aperçu recolorisé (différé de 120 ms pendant le glissement de la pipette)
  useEffect(() => {
    if (!src || !/^#[0-9a-f]{6}$/i.test(hex)) return undefined;
    clearTimeout(timer.current);
    let url = null;
    timer.current = setTimeout(async () => {
      const blob = await canvasToBlob(recolorCanvas(src.small, hex, src.sourceHex), 'image/png');
      url = URL.createObjectURL(blob);
      setPreviewUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return url; });
    }, 120);
    return () => clearTimeout(timer.current);
  }, [src, hex]);
  useEffect(() => () => previewUrl && URL.revokeObjectURL(previewUrl), [previewUrl]);

  const originalUrl = useMemo(() => (src ? URL.createObjectURL(src.blob) : null), [src]);
  useEffect(() => () => originalUrl && URL.revokeObjectURL(originalUrl), [originalUrl]);

  /** Nouvelle couleur : nom et sous-ton se proposent automatiquement tant qu'ils n'ont pas été saisis. */
  function pick(newHex, newNom = null) {
    const h = newHex.toUpperCase();
    setHex(h);
    if (newNom) { setNom(newNom); setNomTouche(true); } else if (!nomTouche) setNom(nameFromHex(h));
    if (!tonTouche) setSousTon(undertoneFromHex(h));
  }
  useEffect(() => { if (!nomTouche && !nom) setNom(nameFromHex(hex)); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const valide = /^#[0-9a-f]{6}$/i.test(hex);
  const memeCouleur = hex.toUpperCase() === (garment.code_hex || '').toUpperCase();

  async function create() {
    if (!src || !valide) return;
    setBusy(true);
    try {
      const img = settings.images;
      const enc = { format: img.format, quality: img.quality };
      const face = await recolorCutout(src.blob, hex, enc);
      let back = null;
      if (garment.image_dos_path) {
        const u = await getImageUrl(garment.image_dos_path);
        if (u) back = await recolorCutout(await (await fetch(u)).blob(), hex, enc);
      }
      const id = nextGarmentId();
      const item = buildDuplicate(garment, { code_hex: hex, couleur_principale: nom.trim() || nameFromHex(hex), sous_ton: sousTon }, id, face.ext, todayISO());
      await addGarment(item, face.blob, back ? { backBlob: back.blob, backExt: back.ext } : {});
      notify(`« ${item.nom || id} » créée en ${item.couleur_principale.toLowerCase()}.`);
      onCreated?.(item);
    } catch (e) {
      notify(`Duplication impossible : ${e.message}`, 'error');
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Dupliquer dans un autre coloris"
      footer={<>
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button onClick={create} disabled={!src || busy || !valide || memeCouleur}>{busy ? <Spinner className="border-t-surface" /> : null} Créer la variante</Button>
      </>}>
      <div className="mb-5 grid grid-cols-2 gap-3">
        {[['Original', originalUrl], ['Nouveau coloris', previewUrl]].map(([label, url]) => (
          <div key={label}>
            <div className="dr-label mb-1.5">{label}</div>
            <div className="dr-checker flex aspect-square items-center justify-center overflow-hidden rounded-dr-lg border border-line">
              {url ? <img src={url} alt={label} className="h-full w-full object-contain" /> : <Spinner />}
            </div>
          </div>
        ))}
      </div>

      <div className="dr-label mb-2">Teintes courantes</div>
      <div className="mb-5 flex flex-wrap gap-1.5">
        {TEINTES.map((t) => (
          <button key={t.nom} type="button" title={t.nom} aria-label={t.nom} onClick={() => pick(t.hex, t.nom)}
            className={cx('dr-press h-7 w-7 rounded-full border', hex === t.hex ? 'border-ink ring-2 ring-ink ring-offset-1' : 'border-[rgba(0,0,0,0.12)]')}
            style={{ background: t.hex }} />
        ))}
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        <Field label="Couleur">
          <div className="flex gap-2">
            <input type="color" value={valide ? hex : '#808080'} onChange={(e) => pick(e.target.value)}
              className="h-[42px] w-12 shrink-0 cursor-pointer rounded-dr border border-line bg-surface p-1" aria-label="Sélecteur de couleur" />
            <input className="dr-input font-mono text-[12px]" value={hex}
              onChange={(e) => { const v = e.target.value.trim(); if (/^#[0-9a-f]{6}$/i.test(v)) pick(v); else setHex(v); }} />
          </div>
        </Field>
        <Field label="Nom de la couleur">
          <input className="dr-input" value={nom} onChange={(e) => { setNom(e.target.value); setNomTouche(true); }} placeholder="Bordeaux" />
        </Field>
        <Field label="Sous-ton" className="col-span-2">
          <Segmented value={sousTon} onChange={(v) => { setSousTon(v); setTonTouche(true); }} options={SOUS_TONS.map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) }))} />
        </Field>
      </div>
      <p className="mt-4 text-[12px] leading-relaxed text-muted">
        Seule la teinte dominante change : ombres, plis, texture, logos et coutures contrastées sont conservés.
        La variante est une nouvelle pièce (0 port), avec la même coupe, matière, col, ourlet et fermeture.
        {memeCouleur && <span className="block text-warn">Choisis une couleur différente de l’original.</span>}
      </p>
    </Sheet>
  );
}
