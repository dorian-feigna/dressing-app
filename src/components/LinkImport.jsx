// Import depuis le lien d'une boutique : lecture de la page via le relais, choix des photos face / dos.

import { sousCategorieLabel } from '../data/taxonomie.js';
import { useEffect, useMemo, useState } from 'react';
import { importProduct } from '../services/productImport.js';
import { chipColor, classifyBlob, garmentMask, recolorBlob } from '../lib/recolor.js';
import { blobToCanvas } from '../lib/image.js';
import { nameFromHex, rgbToHex, undertoneFromHex } from '../lib/color.js';
import { formatEUR } from '../lib/format.js';
import { useDressing } from '../data/DressingStore.jsx';
import { priceFromUrl } from '../services/ai.js';
import { isAIReady } from '../services/settings.js';
import { Button, Spinner, cx } from './ui.jsx';

/** Couleur moyenne du vêtement sur une photo à plat (secours si la pastille manque). */
async function flatColor(blob) {
  const c = await blobToCanvas(blob);
  const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
  const m = garmentMask(data, c.width, c.height);
  const s = [0, 0, 0]; let n = 0;
  for (let i = 0; i < m.length; i++) if (m[i]) { s[0] += data[i * 4]; s[1] += data[i * 4 + 1]; s[2] += data[i * 4 + 2]; n++; }
  return n ? rgbToHex(s.map((v) => v / n)) : null;
}

/**
 * Photos de référence : les photos À PLAT donnent la coupe et la forme (modélisation 3D, détourage net).
 * Face = photo à plat du coloris choisi, sinon celle d'un autre coloris ; dos = autre photo à plat.
 * Si la référence n'est pas du coloris choisi, elle est recolorée (forme et plis conservés).
 * @returns { photos, front, back, note }
 */
async function prepareRefs(originals, sel) {
  const flats = originals.filter((ph) => ph.flat);
  if (!flats.length) {
    const i = Math.max(0, originals.findIndex((ph) => ph.color === sel?.code));
    return { photos: originals, front: i, back: null, note: 'Aucune photo à plat trouvée : choisis la photo la plus nette.' };
  }
  const f = flats.find((ph) => ph.color === sel?.code) || flats[0];
  const b = flats.find((ph) => ph !== f && ph.kind === 'sub') || flats.find((ph) => ph !== f && ph.color === f.color) || null;
  const recolor = async (ph) => (sel?.hex && ph.color !== sel.code
    ? { url: `${ph.url}#${sel.code}`, blob: await recolorBlob(ph.blob, sel.hex), kind: 'item', flat: true, color: sel.code, recolored: true, from: ph.color }
    : null);
  const rf = await recolor(f), rb = b ? await recolor(b) : null;
  const extra = [rf, rb].filter(Boolean);
  const photos = [...extra, ...originals];
  const front = rf ? 0 : photos.indexOf(f);
  const back = rb ? extra.indexOf(rb) : b ? photos.indexOf(b) : null;
  return { photos, front, back, note: rf ? { from: f.color } : '' };
}

/**
 * @param relay     réglages du relais { url, key }
 * @param initialUrl lien reçu par partage (Android) ou saisi
 * @param onPick    ({ front: Blob, back: Blob|null, fields, touched }) → suite du parcours d'ajout
 */
export function LinkImport({ relay, initialUrl = '', onPick, onCancel, onOpenSettings }) {
  const { settings } = useDressing();
  // Secours prix : une requête Gemini (url_context) si la page n'a donné aucun prix
  const findPriceAI = isAIReady(settings) ? (u) => priceFromUrl(settings, u) : null;
  const [url, setUrl] = useState(initialUrl);
  const [state, setState] = useState({ loading: false, status: '', error: '' });
  const [data, setData] = useState(null); // { product, photos[{url, blob}], fields, touched }
  const [front, setFront] = useState(0);
  const [back, setBack] = useState(null);
  const [color, setColor] = useState(null); // { code, name, hex }
  const [recoloring, setRecoloring] = useState(false);
  const [note, setNote] = useState('');
  const thumbs = useMemo(() => (data?.photos || []).map((p) => URL.createObjectURL(p.blob)), [data]);
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  useEffect(() => { if (initialUrl && relay?.url) read(initialUrl); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function read(target = url) {
    if (!/^https?:\/\//i.test(target.trim())) { setState({ loading: false, status: '', error: 'Colle un lien complet (https://…).' }); return; }
    setState({ loading: true, status: '', error: '' });
    setData(null); setFront(0); setBack(null); setColor(null); setNote('');
    try {
      const out = await importProduct(relay, target.trim(), { findPriceAI, onStatus: (status) => setState((s) => ({ ...s, status })) });
      // Couleur de chaque coloris : pastille, sinon moyenne de sa photo à plat
      await Promise.all((out.colors || []).map(async (c) => {
        if (c.chipBlob) c.hex = await chipColor(c.chipBlob).catch(() => null);
        const flat = out.photos.find((ph) => ph.kind === 'item' && ph.color === c.code);
        if (!c.hex && flat) c.hex = await flatColor(flat.blob).catch(() => null);
      }));
      out.chipThumbs = Object.fromEntries((out.colors || []).filter((c) => c.chipBlob).map((c) => [c.code, URL.createObjectURL(c.chipBlob)]));
      // Photo à plat ou portée (le lien « item » d'UNIQLO montre parfois un mannequin)
      setState((s) => ({ ...s, status: 'Repérage des photos à plat…' }));
      await Promise.all(out.photos.map(async (ph) => { ph.flat = (await classifyBlob(ph.blob).catch(() => ({ flat: ph.kind === 'item' }))).flat; }));
      out.originals = out.photos;
      const sel = out.colors?.find((c) => c.code === out.selectedColor) || null;
      const refs = await prepareRefs(out.originals, sel);
      setData({ ...out, photos: refs.photos }); setFront(refs.front); setBack(refs.back); setNote(refs.note);
      if (sel) setColor({ code: sel.code, name: sel.name, hex: sel.hex });
      setState({ loading: false, status: '', error: '' });
    } catch (e) {
      setState({ loading: false, status: '', error: e.message });
    }
  }

  /** Choix du coloris : mêmes photos de référence (à plat), recolorées dans ce coloris si besoin. */
  async function pickColor(c) {
    setColor({ code: c.code, name: c.name, hex: c.hex });
    setRecoloring(true);
    try {
      const refs = await prepareRefs(data.originals || data.photos, c);
      setData({ ...data, photos: refs.photos }); setFront(refs.front); setBack(refs.back); setNote(refs.note);
    } finally { setRecoloring(false); }
  }

  const colorName = (code) => data?.colors?.find((c) => c.code === code)?.name || (code ? `coloris ${code}` : '');
  const frontPhoto = data?.photos?.[front];
  const mismatch = Boolean(color && frontPhoto?.color && !frontPhoto.recolored && frontPhoto.color !== color.code);
  const ownFlat = color ? (data?.photos || []).findIndex((ph) => ph.flat && ph.color === color.code) : -1;

  function useOwnFlat() { setFront(ownFlat); if (back === ownFlat) setBack(null); }

  /** Recolore la photo de face choisie vers le coloris sélectionné (forme et plis conservés). */
  async function recolorFront() {
    if (!frontPhoto || !color?.hex) return;
    setRecoloring(true);
    try {
      const blob = await recolorBlob(frontPhoto.blob, color.hex);
      const photos = [{ url: `${frontPhoto.url}#${color.code}`, blob, kind: 'item', flat: frontPhoto.flat, color: color.code, recolored: true, from: frontPhoto.color }, ...data.photos.filter((ph) => !ph.recolored)];
      setData({ ...data, photos }); setFront(0); setBack(null);
    } finally { setRecoloring(false); }
  }

  /** Valeurs envoyées à la fiche : coloris choisi (nom boutique + couleur de la pastille). */
  function finalFields() {
    const fields = { ...data.fields }, touched = new Set(data.touched);
    if (color?.hex) { fields.code_hex = color.hex; fields.sous_ton = undertoneFromHex(color.hex); touched.add('code_hex'); touched.add('sous_ton'); }
    if (color) { fields.couleur_principale = color.name || nameFromHex(color.hex); touched.add('couleur_principale'); }
    return { fields, touched: [...touched] };
  }

  if (!relay?.url || !relay?.key) {
    return (
      <div className="dr-card dr-fade space-y-3 p-5">
        <p className="text-[14px] font-medium">Relais d’import à configurer (une seule fois, gratuit)</p>
        <p className="text-[13px] text-muted">Les boutiques en ligne ne laissent pas une application web lire leurs pages directement. Un petit relais Cloudflare gratuit s’en charge : le guide pas à pas est dans le README, section « Import depuis un lien ».</p>
        <div className="flex gap-2">
          <Button onClick={onOpenSettings}>Ouvrir les réglages</Button>
          <Button variant="secondary" onClick={onCancel}>Retour</Button>
        </div>
      </div>
    );
  }

  const p = data?.product;
  return (
    <div className="dr-fade space-y-5">
      <div className="dr-card p-5">
        <label className="mb-2 block text-[13px] font-medium" htmlFor="dr-lien">Lien de l’article</label>
        <div className="flex gap-2">
          <input id="dr-lien" className="dr-input flex-1" inputMode="url" autoCapitalize="none" placeholder="https://boutique.fr/produit/…" value={url}
            onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && read()} />
          <Button onClick={() => read()} disabled={state.loading || !url}>{state.loading && <Spinner />} Lire</Button>
        </div>
        {state.loading && state.status && <p className="mt-2 text-[12px] text-muted">{state.status}</p>}
        {state.error && <p className="mt-2 text-[13px] text-bad">{state.error}</p>}
      </div>

      {p && (
        <div className="dr-card p-5">
          <div className="mb-4">
            <div className="text-[15px] font-semibold">{data.fields.nom || p.nom}</div>
            <div className="text-[13px] text-muted">
              {[data.fields.marque, data.fields.prix_achat ? formatEUR(data.fields.prix_achat, 2) : p.prix ? `${p.prix} ${p.devise}` : 'prix non trouvé', sousCategorieLabel(data.fields), data.fields.matiere, color?.name || data.fields.couleur_principale].filter(Boolean).join(' · ')}
            </div>
          </div>
          {data.colors?.length > 1 && (
            <div className="mb-4">
              <p className="mb-2 text-[12px] text-muted">Ton coloris (celui que tu possèdes){color?.name ? ` : ${color.name}` : ''}</p>
              <div className="flex flex-wrap gap-2">
                {data.colors.map((c) => (
                  <button key={c.code} type="button" title={c.name || c.code} aria-label={c.name || `Coloris ${c.code}`} onClick={() => pickColor(c)}
                    className={cx('h-9 w-9 overflow-hidden rounded-full border', color?.code === c.code ? 'border-ink ring-2 ring-ink ring-offset-1' : 'border-line')}
                    style={{ background: c.hex || 'var(--color-surface-2, #e5e7eb)' }}>
                    {data.chipThumbs?.[c.code] && <img src={data.chipThumbs[c.code]} alt="" className="h-full w-full object-cover" />}
                  </button>
                ))}
              </div>
              {(note || recoloring) && <p className="mt-2 text-[12px] text-muted">{recoloring ? 'Recoloration…' : typeof note === 'string' ? note : `Photos à plat du coloris « ${colorName(note.from)} » recolorées en « ${color?.name || color?.code} » : la coupe reste celle de la photo d’origine.`}</p>}
              {mismatch && (
                <div className="mt-3 rounded-dr-md border border-line bg-surface-2 p-3 text-[12px]">
                  <p className="mb-2">La photo de face montre le coloris « {colorName(frontPhoto.color)} », pas « {color.name || color.code} ».</p>
                  <div className="flex flex-wrap gap-2">
                    {ownFlat >= 0 && <Button variant="secondary" onClick={useOwnFlat}>Prendre la photo à plat {color.name || color.code}</Button>}
                    <Button variant="secondary" disabled={recoloring || !color.hex} onClick={recolorFront}>{recoloring && <Spinner />} Recolorer cette photo</Button>
                  </div>
                </div>
              )}
            </div>
          )}
          <p className="mb-3 text-[12px] text-muted">Choisis la photo de face (de préférence la pièce seule, à plat ou sur fond uni), puis éventuellement celle du dos.</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {thumbs.map((src, i) => (
              <div key={src} className={cx('overflow-hidden rounded-dr-md border', front === i ? 'border-ink ring-1 ring-ink' : back === i ? 'border-accent ring-1 ring-accent' : 'border-line')}>
                <div className="relative">
                  <img src={src} alt="" className="aspect-[4/5] w-full bg-surface-2 object-contain" />
                  <span className="absolute left-1 top-1 rounded bg-surface/90 px-1 text-[10px] text-muted">
                    {data.photos[i]?.recolored ? `recolorée (${colorName(data.photos[i].from)})` : data.photos[i]?.flat ? 'à plat' : 'portée'}{data.photos[i]?.color ? ` · ${colorName(data.photos[i].color)}` : ''}
                  </span>
                </div>
                <div className="flex text-[11px]">
                  <button type="button" className={cx('flex-1 py-1.5', front === i ? 'bg-ink text-surface' : 'hover:bg-surface-2')} onClick={() => { setFront(i); if (back === i) setBack(null); }}>Face</button>
                  <button type="button" className={cx('flex-1 border-l border-line py-1.5', back === i ? 'bg-accent text-surface' : 'hover:bg-surface-2')} disabled={front === i} onClick={() => setBack(back === i ? null : i)}>Dos</button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onCancel}>Annuler</Button>
            <Button disabled={recoloring} onClick={() => onPick({ front: data.photos[front].blob, back: back != null ? data.photos[back].blob : null, ...finalFields() })}>
              Continuer : détourage et fiche
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
