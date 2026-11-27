// Essayage virtuel.
//  • Mode Basique (illimité, local) : mannequin 3D paramétrable (Three.js) habillé de patrons 3D de vêtements
//    texturés avec les photos de face et de dos, orientable à 360°.
//  • Mode Pro (photoréaliste, 0 €) : pack prêt à l'emploi — planche PNG des pièces + photo de référence
//    (stockée uniquement sur l'appareil) + prompt optimisé pour Gemini (abonnement Gemini Plus) ou un espace
//    Hugging Face gratuit (IDM-VTON).

import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { idbDel, idbGet, idbSet } from '../data/idb.js';
import { downloadBlob } from '../lib/image.js';
import { tryOnPrompt } from '../services/prompts.js';
import { evaluateOutfit } from '../services/stylingRules.js';
import { BoardCanvas, autoLayout, exportBoard } from '../components/BoardCanvas.jsx';
import { GarmentPicker } from '../components/GarmentPicker.jsx';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { RuleBadges } from '../components/Outfit.jsx';
import { Button, Empty, IconButton, SectionTitle, Segmented, Spinner, cx } from '../components/ui.jsx';
import { IconCopy, IconDownload, IconExternal, IconImage, IconRotate, IconShare, IconZoomFit } from '../components/Icons.jsx';

// Three.js n'est chargé qu'à l'ouverture de la cabine (≈ 600 Ko)
const Mannequin3D = lazy(() => import('../components/Mannequin3D.jsx'));
const FINITIONS = [
  { label: 'Albâtre', color: '#ECEAE6' }, { label: 'Pierre', color: '#C9C6C0' }, { label: 'Sable', color: '#D9C7AE' },
  { label: 'Noyer', color: '#8A6A50' }, { label: 'Graphite', color: '#4A4A4E' },
];

export function TryOnView({ params }) {
  const { garmentsById, settings, updateSettings, getImageUrl, notify } = useDressing();
  const morpho = settings.mannequin;
  const [mode, setMode] = useState('basique');
  const [ids, setIds] = useState(params?.vetements || []);
  const [adjust, setAdjust] = useState({}); // { [id]: { ampleur, longueur } } en fractions de la hauteur
  const [spin, setSpin] = useState(false);
  const [selected, setSelected] = useState(null);
  const [picker, setPicker] = useState(false);
  const viewer = useRef(null);
  const pieces = useMemo(() => ids.map((id) => garmentsById[id]).filter(Boolean), [ids, garmentsById]);
  const body = useMemo(() => ({ taille: morpho.taille, epaules: morpho.epaules, tour_taille: morpho.tour_taille, hanches: morpho.hanches }),
    [morpho.taille, morpho.epaules, morpho.tour_taille, morpho.hanches]);

  useEffect(() => { if (selected && !ids.includes(selected)) setSelected(null); }, [ids, selected]);

  const setMorpho = (k, v) => updateSettings({ ...settings, mannequin: { ...morpho, [k]: v } });
  const adj = (selected && adjust[selected]) || { ampleur: 0, longueur: 0 };
  const setAdj = (k, v) => setAdjust((a) => ({ ...a, [selected]: { ...adj, [k]: v } }));

  return (
    <div>
      <SectionTitle kicker="Cabine" title="Essayage virtuel"
        action={<Segmented value={mode} onChange={setMode} options={[{ value: 'basique', label: 'Mannequin 3D' }, { value: 'pro', label: 'Photoréaliste' }]} />} />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => setPicker(true)}>Choisir les pièces ({pieces.length})</Button>
        {pieces.length > 0 && <RuleBadges evaluation={evaluateOutfit(pieces, {})} />}
      </div>

      {mode === 'basique' ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="dr-stage relative overflow-hidden rounded-dr-xl border border-line">
            <Suspense fallback={<div className="flex h-[70vh] items-center justify-center"><Spinner className="h-6 w-6" /></div>}>
              <Mannequin3D ref={viewer} morpho={body} finition={morpho.finition || FINITIONS[0].color} pieces={pieces} adjustments={adjust} autoRotate={spin}
                getImageUrl={getImageUrl} className="h-[68vh] min-h-[460px] w-full cursor-grab active:cursor-grabbing" />
            </Suspense>
            <div className="absolute right-3 top-3 flex gap-1">
              <IconButton label={spin ? 'Arrêter la rotation' : 'Rotation automatique 360°'} active={spin} className={spin ? '' : 'dr-glass'} onClick={() => setSpin((v) => !v)}><IconRotate size={17} /></IconButton>
              <IconButton label="Recentrer la vue" className="dr-glass" onClick={() => viewer.current?.resetView()}><IconZoomFit size={17} /></IconButton>
              <IconButton label="Exporter en PNG" className="dr-glass" disabled={!pieces.length}
                onClick={async () => downloadBlob(await viewer.current.exportPNG(), 'essayage-3d.png')}><IconDownload size={17} /></IconButton>
            </div>
            <p className="pointer-events-none absolute bottom-3 left-0 right-0 text-center text-[11px] text-faint">Glisser pour tourner à 360° · molette ou pincement pour zoomer</p>
          </div>

          <div className="space-y-4">
            {pieces.length > 0 && (
              <div className="dr-card space-y-4 p-4">
                <div className="text-[13px] font-semibold">Ajuster une pièce</div>
                <div className="flex flex-wrap gap-2">
                  {pieces.map((g) => (
                    <button key={g.id} type="button" onClick={() => setSelected(selected === g.id ? null : g.id)} title={g.nom}
                      className={cx('dr-stage dr-press h-14 w-14 rounded-[12px] border p-1.5', selected === g.id ? 'border-ink ring-1 ring-ink' : 'border-line')}>
                      <GarmentImage garment={g} flat className="h-full w-full" />
                    </button>
                  ))}
                </div>
                {selected ? (
                  <>
                    <Slider label="Ampleur" value={adj.ampleur} min={-0.008} max={0.04} step={0.001} onChange={(v) => setAdj('ampleur', v)} format={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 178)} cm`} />
                    <Slider label="Longueur" value={adj.longueur} min={-0.12} max={0.12} step={0.002} onChange={(v) => setAdj('longueur', v)} format={(v) => `${v >= 0 ? '+' : ''}${Math.round(v * 178)} cm`} />
                    <Button variant="ghost" size="sm" onClick={() => setAdjust((a) => ({ ...a, [selected]: { ampleur: 0, longueur: 0 } }))}>Réinitialiser cette pièce</Button>
                  </>
                ) : <p className="text-[12px] text-muted">Sélectionne une pièce pour ajuster son ampleur ou sa longueur. Les pièces sans photo de dos utilisent leur tissu au dos.</p>}
              </div>
            )}

            <div className="dr-card space-y-4 p-4">
              <div className="text-[13px] font-semibold">Morphologie</div>
              <Slider label="Taille" value={morpho.taille} min={150} max={200} step={1} onChange={(v) => setMorpho('taille', v)} format={(v) => `${v} cm`} />
              <Slider label="Carrure" value={morpho.epaules} min={0.85} max={1.2} step={0.01} onChange={(v) => setMorpho('epaules', v)} ends={['Étroite', 'Large']} />
              <Slider label="Tour de taille" value={morpho.tour_taille} min={0.85} max={1.25} step={0.01} onChange={(v) => setMorpho('tour_taille', v)} ends={['Fin', 'Large']} />
              <Slider label="Hanches" value={morpho.hanches} min={0.85} max={1.25} step={0.01} onChange={(v) => setMorpho('hanches', v)} ends={['Étroites', 'Larges']} />
              <div>
                <div className="mb-2 text-[13px] text-muted">Finition du mannequin</div>
                <div className="flex gap-2">
                  {FINITIONS.map((f) => <button key={f.color} type="button" aria-label={f.label} title={f.label} onClick={() => setMorpho('finition', f.color)}
                    className={cx('dr-press h-8 w-8 rounded-full border shadow-[inset_0_-6px_10px_rgba(0,0,0,0.12)]', (morpho.finition || FINITIONS[0].color) === f.color ? 'border-ink ring-2 ring-ink ring-offset-2' : 'border-line')} style={{ background: f.color }} />)}
                </div>
              </div>
            </div>
            {!pieces.length && <p className="text-[12px] text-muted">Choisis des pièces pour habiller le mannequin.</p>}
          </div>
        </div>
      ) : (
        <ProMode pieces={pieces} morpho={morpho} notify={notify} garmentsById={garmentsById} getImageUrl={getImageUrl} />
      )}

      {picker && <GarmentPicker open initial={ids} onClose={() => setPicker(false)} onConfirm={setIds} title="Pièces à essayer" />}
    </div>
  );
}

function Slider({ label, value, min, max, step, onChange, ends, format }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[13px]"><span className="text-muted">{label}</span><span className="tabular-nums">{format ? format(value) : `${Math.round(value * 100)} %`}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--dr-color-accent)]" />
      {ends && <span className="flex justify-between text-[0.68rem] text-faint"><span>{ends[0]}</span><span>{ends[1]}</span></span>}
    </label>
  );
}

const REF_KEY = 'dressing:photo-reference';

function ProMode({ pieces, morpho, notify, garmentsById, getImageUrl }) {
  const [ref, setRef] = useState(null); // { blob, url }
  const [prompt, setPrompt] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    idbGet(REF_KEY).then((b) => b && setRef({ blob: b, url: URL.createObjectURL(b) }));
  }, []);
  useEffect(() => { setPrompt(pieces.length ? tryOnPrompt(pieces, morpho) : ''); }, [pieces, morpho]);

  async function setReference(file) {
    await idbSet(REF_KEY, file);
    setRef({ blob: file, url: URL.createObjectURL(file) });
  }

  async function boardBlob() {
    return exportBoard({ layers: autoLayout(pieces), garmentsById, getImageUrl, width: 1600, ratio: 4 / 5 });
  }

  async function share() {
    try {
      const files = [];
      if (ref) files.push(new File([ref.blob], `reference.${(ref.blob.type.split('/')[1] || 'jpg')}`, { type: ref.blob.type || 'image/jpeg' }));
      files.push(new File([await boardBlob()], 'pieces.png', { type: 'image/png' }));
      await navigator.clipboard?.writeText(prompt).catch(() => {});
      if (navigator.canShare?.({ files })) {
        await navigator.share({ files, text: prompt });
      } else {
        notify('Partage de fichiers non pris en charge ici : utilise « Télécharger la planche ».');
      }
    } catch (e) {
      if (e.name !== 'AbortError') notify(e.message, 'error');
    }
  }

  if (!pieces.length) return <Empty title="Aucune pièce sélectionnée">Choisis les pièces à essayer pour préparer le pack d&apos;essayage photoréaliste.</Empty>;

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="space-y-4">
        <div className="dr-label">1 · Photo de référence (reste sur cet appareil)</div>
        <div className="flex gap-4">
          <div className="flex aspect-[3/4] w-40 items-center justify-center overflow-hidden rounded-dr-lg border border-line bg-surface">
            {ref ? <img src={ref.url} alt="Référence" className="h-full w-full object-cover" /> : <IconImage className="text-faint" />}
          </div>
          <div className="flex flex-col gap-2">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { if (e.target.files[0]) setReference(e.target.files[0]); e.target.value = ''; }} />
            <Button variant="secondary" size="sm" onClick={() => fileRef.current.click()}>{ref ? 'Changer' : 'Importer'}</Button>
            {ref && <Button variant="ghost" size="sm" onClick={async () => { await idbDel(REF_KEY); setRef(null); }}>Supprimer</Button>}
            <p className="max-w-[12rem] text-[12px] text-faint">De face, en pied, lumière homogène, vêtements près du corps.</p>
          </div>
        </div>
        <div className="dr-label pt-4">2 · Planche des pièces</div>
        <BoardCanvas layers={autoLayout(pieces)} garmentsById={garmentsById} editable={false} className="max-w-xs" />
      </div>

      <div className="space-y-4">
        <div className="dr-label">3 · Prompt optimisé (modifiable)</div>
        <textarea className="dr-input min-h-72 font-mono text-[12px] leading-relaxed" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={share}><IconShare size={15} /> Partager le pack</Button>
          <Button variant="secondary" onClick={async () => downloadBlob(await boardBlob(), 'pieces.png')}><IconDownload size={15} /> Télécharger la planche</Button>
          <Button variant="secondary" onClick={() => navigator.clipboard.writeText(prompt).then(() => notify('Prompt copié.'))}><IconCopy size={15} /> Copier le prompt</Button>
        </div>
        <div className="flex flex-wrap gap-4 border-t border-line pt-4 text-[13px]">
          <a className="flex items-center gap-1.5 underline underline-offset-4" href="https://gemini.google.com/app" target="_blank" rel="noreferrer">Ouvrir Gemini <IconExternal size={14} /></a>
          <a className="flex items-center gap-1.5 underline underline-offset-4" href="https://huggingface.co/spaces/yisol/IDM-VTON" target="_blank" rel="noreferrer">IDM-VTON (Hugging Face) <IconExternal size={14} /></a>
        </div>
        <p className="text-[12px] leading-relaxed text-faint">
          Sur mobile, « Partager le pack » envoie la photo, la planche et le prompt (copié dans le presse-papiers) directement à l&apos;application Gemini.
          Sur ordinateur : télécharge la planche, ouvre Gemini, joins les deux images puis colle le prompt. IDM-VTON traite une pièce à la fois (haut ou bas).
        </p>
      </div>
    </div>
  );
}
