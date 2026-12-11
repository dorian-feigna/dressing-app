// Essayage : onglet unique qui regroupe l'essayage sur le mannequin, le Styliste IA et le Studio (planches).
// Les couleurs du mannequin et la colorimétrie se règlent uniquement dans l'onglet Profil.
//  • Mannequin (illimité, local, instantané) : figurine pixel art Face et Dos, habillée par engine/garmentRenderer.js
//    d'après la structure des fiches ; vues Face, Dos ou Face + Dos ; veste ouverte / fermée, haut rentré ;
//    ajustement d'ampleur et de longueur par pièce. Choix des pièces en rangées, comme l'onglet Dressing.
//  • Styliste IA : tenues générées (occasion, météo, règles du styling_skill.xml, inspiration), appliquées
//    d'un geste sur le mannequin (« Essayer »).
//  • Studio : planches de tenues composées à la main, essayables de même.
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
import { GarmentImage } from '../components/GarmentImage.jsx';
import { RuleBadges } from '../components/Outfit.jsx';
import { Slider } from '../components/Slider.jsx';
import { PixelMannequin } from '../components/PixelMannequin.jsx';
import { StylistView } from './StylistView.jsx';
import { StudioView } from './StudioView.jsx';
import { Button, Empty, IconButton, SectionTitle, Segmented, cx } from '../components/ui.jsx';
import { IconCopy, IconDownload, IconExternal, IconImage, IconShare, IconUser } from '../components/Icons.jsx';

const PANNEAUX = [
  { value: 'mannequin', label: 'Mannequin' },
  { value: 'styliste', label: 'Styliste IA' },
  { value: 'studio', label: 'Studio' },
  { value: 'pro', label: 'Photoréaliste' },
];

export function TryOnView({ params, navigate }) {
  const { garmentsById, profil, getImageUrl, notify } = useDressing();
  const [mode, setMode] = useState(() => (PANNEAUX.some((p) => p.value === params?.panneau) ? params.panneau : 'mannequin'));
  const [ids, setIds] = useState(params?.vetements || []);
  const [studioParams, setStudioParams] = useState(params?.outfitId ? { outfitId: params.outfitId } : null);
  const [adjust, setAdjust] = useState({}); // { [id]: { ampleur, longueur } } en pixels (≈ cm)
  const [selected, setSelected] = useState(null);
  const [picker, setPicker] = useState(false);
  const [vesteOuverte, setVesteOuverte] = useState(false);
  const [hautRentre, setHautRentre] = useState(false);
  const viewer = useRef(null);
  const pieces = useMemo(() => ids.map((id) => garmentsById[id]).filter(Boolean), [ids, garmentsById]);

  // Navigation entrante (Calendrier → Styliste, Dressing → Essayer…) : panneau et pièces
  useEffect(() => {
    if (params?.vetements) { setIds(params.vetements); setMode('mannequin'); }
    else if (PANNEAUX.some((p) => p.value === params?.panneau)) setMode(params.panneau);
    if (params?.outfitId) setStudioParams({ outfitId: params.outfitId });
  }, [params]);
  useEffect(() => { if (selected && !ids.includes(selected)) setSelected(null); }, [ids, selected]);

  /** Navigation des panneaux intégrés : « Essayer » applique la tenue au mannequin sans quitter l'onglet. */
  const inner = (target, p = null) => {
    if (target === 'essayage') { if (p?.vetements) { setIds(p.vetements); setAdjust({}); } setMode('mannequin'); window.scrollTo({ top: 0 }); return; }
    if (target === 'studio') { setStudioParams(p); setMode('studio'); return; }
    if (target === 'styliste') { setMode('styliste'); return; }
    navigate?.(target, p);
  };

  const adj = (selected && adjust[selected]) || { ampleur: 0, longueur: 0 };
  const setAdj = (k, v) => setAdjust((a) => ({ ...a, [selected]: { ...adj, [k]: v } }));

  return (
    <div>
      <SectionTitle kicker="Cabine" title="Essayage"
        action={<Segmented value={mode} onChange={setMode} options={PANNEAUX} className="dr-scroll-x max-w-full" />} />

      {mode === 'styliste' && <StylistView navigate={inner} embedded />}
      {mode === 'studio' && <StudioView key={studioParams?.outfitId || 'nouvelle'} navigate={inner} params={studioParams} />}

      {(mode === 'mannequin' || mode === 'pro') && (
        <div className="mb-6 flex flex-wrap items-center gap-3">
          <Button variant="secondary" onClick={() => setPicker(true)}>Choisir les pièces ({pieces.length})</Button>
          {pieces.length > 0 && <RuleBadges evaluation={evaluateOutfit(pieces, { colorimetrie: profil.colorimetrie })} />}
        </div>
      )}

      {mode === 'mannequin' && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="relative overflow-hidden rounded-dr-xl border border-line">
            <PixelMannequin ref={viewer} pieces={pieces} profil={profil} adjustments={adjust} vesteOuverte={vesteOuverte} hautRentre={hautRentre} className="min-h-[420px]" />
            <div className="absolute right-3 top-3">
              <IconButton label="Exporter en PNG" className="dr-glass" onClick={async () => downloadBlob(await viewer.current.exportPNG(), 'essayage.png')}><IconDownload size={17} /></IconButton>
            </div>
          </div>

          <div className="space-y-4">
            {(pieces.some((g) => g.categorie === 'vestes') || pieces.some((g) => g.sous_categorie === 'ceinture')) && (
              <div className="dr-card space-y-3 p-4">
                {pieces.some((g) => g.categorie === 'vestes') && (
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="font-medium">Veste</span>
                    <Segmented value={vesteOuverte ? 'ouverte' : 'fermee'} onChange={(v) => setVesteOuverte(v === 'ouverte')} options={[{ value: 'ouverte', label: 'Ouverte' }, { value: 'fermee', label: 'Fermée' }]} />
                  </div>
                )}
                {pieces.some((g) => g.sous_categorie === 'ceinture') && (
                  <div className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="font-medium">Haut</span>
                    <Segmented value={hautRentre ? 'rentre' : 'sorti'} onChange={(v) => setHautRentre(v === 'rentre')} options={[{ value: 'rentre', label: 'Rentré' }, { value: 'sorti', label: 'Sorti' }]} />
                  </div>
                )}
              </div>
            )}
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
                    <Slider label="Ampleur" value={adj.ampleur} min={-1} max={6} step={0.5} onChange={(v) => setAdj('ampleur', v)} format={(v) => `${v >= 0 ? '+' : ''}${v} cm`} />
                    <Slider label="Longueur" value={adj.longueur} min={-20} max={20} step={1} onChange={(v) => setAdj('longueur', v)} format={(v) => `${v >= 0 ? '+' : ''}${v} cm`} />
                    <Button variant="ghost" size="sm" onClick={() => setAdjust((a) => ({ ...a, [selected]: { ampleur: 0, longueur: 0 } }))}>Réinitialiser cette pièce</Button>
                  </>
                ) : <p className="text-[12px] text-muted">Sélectionne une pièce pour ajuster son ampleur ou sa longueur.</p>}
              </div>
            )}

            <div className="dr-card flex items-center justify-between gap-3 p-4 text-[12px] text-muted">
              <span>Couleurs du mannequin et colorimétrie se règlent dans l&apos;onglet Profil.</span>
              <Button size="sm" variant="secondary" onClick={() => navigate?.('profil')}><IconUser size={14} /> Profil</Button>
            </div>
            {!pieces.length && (
              <p className="text-[12px] text-muted">
                Choisis des pièces, ou demande une tenue au <button type="button" className="font-medium text-accent hover:underline" onClick={() => setMode('styliste')}>Styliste IA</button>.
              </p>
            )}
          </div>
        </div>
      )}
      {mode === 'pro' && <ProMode pieces={pieces} notify={notify} garmentsById={garmentsById} getImageUrl={getImageUrl} />}

      {picker && <GarmentPicker open rangees initial={ids} onClose={() => setPicker(false)} onConfirm={setIds} title="Pièces à essayer" />}
    </div>
  );
}

const REF_KEY = 'dressing:photo-reference';

function ProMode({ pieces, notify, garmentsById, getImageUrl }) {
  const [ref, setRef] = useState(null); // { blob, url }
  const [prompt, setPrompt] = useState('');
  const fileRef = useRef(null);

  useEffect(() => {
    idbGet(REF_KEY).then((b) => b && setRef({ blob: b, url: URL.createObjectURL(b) }));
  }, []);
  useEffect(() => { setPrompt(pieces.length ? tryOnPrompt(pieces) : ''); }, [pieces]);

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
