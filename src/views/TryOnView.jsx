// Essayage virtuel.
//  • Mode Basique (illimité, local) : pièces détourées superposées sur une silhouette paramétrable.
//  • Mode Pro (photoréaliste, 0 €) : pack prêt à l'emploi — planche PNG des pièces + photo de référence
//    (stockée uniquement sur l'appareil) + prompt optimisé pour Gemini (abonnement Gemini Plus) ou un espace
//    Hugging Face gratuit (IDM-VTON).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { idbDel, idbGet, idbSet } from '../data/idb.js';
import { downloadBlob } from '../lib/image.js';
import { tryOnPrompt } from '../services/prompts.js';
import { evaluateOutfit } from '../services/stylingRules.js';
import { BoardCanvas, autoLayout, exportBoard } from '../components/BoardCanvas.jsx';
import { GarmentPicker } from '../components/GarmentPicker.jsx';
import { RuleBadges } from '../components/Outfit.jsx';
import { Button, Chip, Empty, SectionTitle, cx } from '../components/ui.jsx';
import { IconCopy, IconDownload, IconExternal, IconImage, IconShare } from '../components/Icons.jsx';

const W = 400, H = 800, FEET = 790;
const TEINTS = ['#F1E6DA', '#E7D3BF', '#D2B394', '#A9805E', '#6F4E37', '#E7E2DA'];

/** Géométrie de la silhouette (repère 400 × 800) selon la morphologie. */
function geometry(m) {
  const s = Math.min(1.08, Math.max(0.9, m.taille / 178));
  return { s, SW: 82 * m.epaules, WW: 52 * m.tour_taille, HW: 70 * m.hanches };
}

function Mannequin({ morpho }) {
  const { s, SW, WW, HW } = geometry(morpho);
  const c = 200;
  const torso = `M ${c - SW} 140 Q ${c} 124 ${c + SW} 140 L ${c + SW * 0.86} 230 Q ${c + WW + 4} 290 ${c + WW} 330 Q ${c + HW} 365 ${c + HW} 410 L ${c - HW} 410 Q ${c - HW} 365 ${c - WW} 330 Q ${c - WW - 4} 290 ${c - SW * 0.86} 230 Z`;
  const leg = (side) => {
    const o = side * HW, inner = side * 8;
    return `M ${c + inner} 410 L ${c + o} 410 Q ${c + o * 0.92} 520 ${c + o * 0.62} 600 L ${c + o * 0.42} 745 L ${c + inner + side * 10} 745 Q ${c + inner + side * 14} 600 ${c + inner} 470 Z`;
  };
  const arm = (side) => `M ${c + side * SW} 140 Q ${c + side * (SW + 26)} 170 ${c + side * (SW + 22)} 280 L ${c + side * (SW + 14)} 430 L ${c + side * (SW - 2)} 430 L ${c + side * (SW - 6)} 280 Q ${c + side * (SW - 10)} 200 ${c + side * SW * 0.86} 230 Z`;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
      <g transform={`translate(${c} ${FEET}) scale(${s}) translate(${-c} ${-FEET})`} fill={morpho.teint} stroke="#CFCAC1" strokeWidth="1.2">
        <ellipse cx={c} cy="70" rx="30" ry="38" />
        <path d={`M ${c - 12} 104 L ${c - 14} 132 L ${c + 14} 132 L ${c + 12} 104 Z`} />
        <path d={arm(-1)} /><path d={arm(1)} />
        <path d={leg(-1)} /><path d={leg(1)} />
        <path d={torso} />
        <ellipse cx={c - HW * 0.5} cy="760" rx="26" ry="10" /><ellipse cx={c + HW * 0.5} cy="760" rx="26" ry="10" />
      </g>
    </svg>
  );
}

/** Ancrages normalisés des pièces sur la silhouette. */
function anchorLayers(garments, morpho) {
  const { s, SW, HW } = geometry(morpho);
  const slot = {
    'Vestes & Manteaux': { top: 120, w: SW * 2 * 1.55, z: 4 },
    'Hauts': { top: 126, w: SW * 2 * 1.38, z: 3 },
    'Ensembles': { top: 126, w: SW * 2 * 1.4, z: 3 },
    'Bas': { top: 318, w: HW * 2 * 1.3, z: 2 },
    'Chaussures': { top: 728, w: HW * 2 + 40, z: 1 },
    'Accessoires': { top: 112, w: 90, z: 5 },
  };
  return garments.map((g) => {
    const a = slot[g.categorie] || { top: 300, w: 120, z: 6 };
    const w = a.w * s, top = FEET + (a.top - FEET) * s;
    return { vet_id: g.id, x: (200 - w / 2) / W, y: top / H, w: w / W, rot: 0, z: a.z };
  });
}

export function TryOnView({ params }) {
  const { garmentsById, settings, updateSettings, getImageUrl, notify } = useDressing();
  const morpho = settings.mannequin;
  const [mode, setMode] = useState('basique');
  const [ids, setIds] = useState(params?.vetements || []);
  const [layers, setLayers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [picker, setPicker] = useState(false);
  const pieces = useMemo(() => ids.map((id) => garmentsById[id]).filter(Boolean), [ids, garmentsById]);

  // Replacement automatique quand les pièces ou la morphologie changent
  useEffect(() => { setLayers(anchorLayers(pieces, morpho)); }, [pieces, morpho]);

  const setMorpho = (k, v) => updateSettings({ ...settings, mannequin: { ...morpho, [k]: v } });

  return (
    <div>
      <SectionTitle kicker="Cabine" title="Essayage virtuel"
        action={<div className="flex gap-2"><Chip active={mode === 'basique'} onClick={() => setMode('basique')}>Basique</Chip><Chip active={mode === 'pro'} onClick={() => setMode('pro')}>Pro</Chip></div>} />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <Button variant="secondary" onClick={() => setPicker(true)}>Choisir les pièces ({pieces.length})</Button>
        {pieces.length > 0 && <RuleBadges evaluation={evaluateOutfit(pieces, {})} />}
      </div>

      {mode === 'basique' ? (
        <div className="grid gap-8 md:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
          <div className="mx-auto w-full max-w-[420px]">
            <BoardCanvas layers={layers} onChange={setLayers} garmentsById={garmentsById} selectedId={selected} onSelect={setSelected}
              ratio="1 / 2" background="#FAF9F6" backgroundNode={<Mannequin morpho={morpho} />} />
            <div className="mt-3 flex justify-between">
              <Button variant="ghost" size="sm" onClick={() => setLayers(anchorLayers(pieces, morpho))} disabled={!pieces.length}>Replacer</Button>
              <Button variant="ghost" size="sm" disabled={!pieces.length}
                onClick={async () => downloadBlob(await exportBoard({ layers, garmentsById, getImageUrl, width: 1000, ratio: 1 / 2, background: '#FAF9F6' }), 'essayage.png')}>
                <IconDownload size={15} /> PNG
              </Button>
            </div>
          </div>
          <div className="space-y-6">
            <div className="dr-card space-y-5 p-5">
              <div className="dr-label">Morphologie</div>
              <Slider label="Taille" value={morpho.taille} min={150} max={200} step={1} unit=" cm" onChange={(v) => setMorpho('taille', v)} />
              <Slider label="Carrure" value={morpho.epaules} min={0.85} max={1.2} step={0.01} onChange={(v) => setMorpho('epaules', v)} ends={['Étroite', 'Large']} />
              <Slider label="Tour de taille" value={morpho.tour_taille} min={0.85} max={1.25} step={0.01} onChange={(v) => setMorpho('tour_taille', v)} ends={['Fin', 'Large']} />
              <Slider label="Hanches" value={morpho.hanches} min={0.85} max={1.25} step={0.01} onChange={(v) => setMorpho('hanches', v)} ends={['Étroites', 'Larges']} />
              <div>
                <div className="mb-2 text-sm">Teinte de la silhouette</div>
                <div className="flex gap-2">
                  {TEINTS.map((t) => <button key={t} type="button" aria-label={t} onClick={() => setMorpho('teint', t)}
                    className={cx('h-8 w-8 rounded-full border', morpho.teint === t ? 'border-ink' : 'border-line')} style={{ background: t }} />)}
                </div>
              </div>
            </div>
            <p className="text-xs text-faint">Ajuste chaque pièce en la faisant glisser ; pince ou utilise la poignée ronde pour la taille. La morphologie est mémorisée sur cet appareil.</p>
          </div>
        </div>
      ) : (
        <ProMode pieces={pieces} morpho={morpho} notify={notify} garmentsById={garmentsById} getImageUrl={getImageUrl} />
      )}

      {picker && <GarmentPicker open initial={ids} onClose={() => setPicker(false)} onConfirm={setIds} title="Pièces à essayer" />}
    </div>
  );
}

function Slider({ label, value, min, max, step, unit = '', onChange, ends }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-sm"><span>{label}</span><span className="tabular-nums text-muted">{ends ? `${Math.round(value * 100)} %` : `${value}${unit}`}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--dr-color-ink)]" />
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
          <div className="flex aspect-[3/4] w-40 items-center justify-center overflow-hidden border border-line bg-surface">
            {ref ? <img src={ref.url} alt="Référence" className="h-full w-full object-cover" /> : <IconImage className="text-faint" />}
          </div>
          <div className="flex flex-col gap-2">
            <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { if (e.target.files[0]) setReference(e.target.files[0]); e.target.value = ''; }} />
            <Button variant="secondary" size="sm" onClick={() => fileRef.current.click()}>{ref ? 'Changer' : 'Importer'}</Button>
            {ref && <Button variant="ghost" size="sm" onClick={async () => { await idbDel(REF_KEY); setRef(null); }}>Supprimer</Button>}
            <p className="max-w-[12rem] text-xs text-faint">De face, en pied, lumière homogène, vêtements près du corps.</p>
          </div>
        </div>
        <div className="dr-label pt-4">2 · Planche des pièces</div>
        <BoardCanvas layers={autoLayout(pieces)} garmentsById={garmentsById} editable={false} className="max-w-xs" />
      </div>

      <div className="space-y-4">
        <div className="dr-label">3 · Prompt optimisé (modifiable)</div>
        <textarea className="dr-input min-h-72 font-mono text-xs leading-relaxed" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <Button onClick={share}><IconShare size={15} /> Partager le pack</Button>
          <Button variant="secondary" onClick={async () => downloadBlob(await boardBlob(), 'pieces.png')}><IconDownload size={15} /> Télécharger la planche</Button>
          <Button variant="secondary" onClick={() => navigator.clipboard.writeText(prompt).then(() => notify('Prompt copié.'))}><IconCopy size={15} /> Copier le prompt</Button>
        </div>
        <div className="flex flex-wrap gap-4 border-t border-line pt-4 text-sm">
          <a className="flex items-center gap-1.5 underline underline-offset-4" href="https://gemini.google.com/app" target="_blank" rel="noreferrer">Ouvrir Gemini <IconExternal size={14} /></a>
          <a className="flex items-center gap-1.5 underline underline-offset-4" href="https://huggingface.co/spaces/yisol/IDM-VTON" target="_blank" rel="noreferrer">IDM-VTON (Hugging Face) <IconExternal size={14} /></a>
        </div>
        <p className="text-xs leading-relaxed text-faint">
          Sur mobile, « Partager le pack » envoie la photo, la planche et le prompt (copié dans le presse-papiers) directement à l&apos;application Gemini.
          Sur ordinateur : télécharge la planche, ouvre Gemini, joins les deux images puis colle le prompt. IDM-VTON traite une pièce à la fois (haut ou bas).
        </p>
      </div>
    </div>
  );
}
