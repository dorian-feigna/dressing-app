// Studio flat-lay : composition libre de planches (glisser-déposer, échelle, rotation, calques),
// enregistrement dans tenues.json et export PNG. Liste des tenues enregistrées en dessous.

import { categorieLabel } from '../data/taxonomie.js';
import { useEffect, useMemo, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { CATEGORIES, OCCASIONS } from '../data/schema.js';
import { evaluateOutfit } from '../services/stylingRules.js';
import { downloadBlob } from '../lib/image.js';
import { formatDateShort, todayISO } from '../lib/format.js';
import { BoardCanvas, autoLayout, exportBoard } from '../components/BoardCanvas.jsx';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { OutfitCollage, RuleBadges } from '../components/Outfit.jsx';
import { Button, Chip, Empty, Field, IconButton, SectionTitle, Segmented, Select, cx } from '../components/ui.jsx';
import { PixelMannequin } from '../components/PixelMannequin.jsx';
import { IconDown, IconDownload, IconHeart, IconLayers, IconPlus, IconTrash, IconUp } from '../components/Icons.jsx';

const SOURCES = { manuel: 'Manuel', regles: 'Règles', 'ia-gemini': 'Gemini', 'ia-claude': 'Claude' };
const blank = () => ({ id: null, nom: '', occasion: 'Décontracté', favori: false, justification: '', source: 'manuel' });

export function StudioView({ params, navigate }) {
  const { garments, garmentsById, outfits, saveOutfit, deleteOutfit, getImageUrl, notify, setJournalEntry, profil } = useDressing();
  const [meta, setMeta] = useState(blank);
  const [layers, setLayers] = useState([]);
  const [selected, setSelected] = useState(null);
  const [cat, setCat] = useState('tshirts');
  const [filterSource, setFilterSource] = useState('');
  const [stage, setStage] = useState('planche'); // planche flat-lay | mannequin pixel art

  function load(outfit) {
    const items = outfit.vetements.map((id) => garmentsById[id]).filter(Boolean);
    const calques = outfit.canvas?.calques?.filter((c) => garmentsById[c.vet_id]);
    setMeta({ id: outfit.id, nom: outfit.nom, occasion: outfit.occasion || '', favori: Boolean(outfit.favori), justification: outfit.justification || '', source: outfit.source || 'manuel' });
    setLayers(calques?.length ? calques : autoLayout(items));
    setSelected(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  useEffect(() => {
    const o = params?.outfitId && outfits.find((x) => x.id === params.outfitId);
    if (o) load(o);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params?.outfitId]);

  const items = layers.map((l) => garmentsById[l.vet_id]).filter(Boolean);
  const evaluation = items.length ? evaluateOutfit(items, { colorimetrie: profil?.colorimetrie }) : null;
  const sel = layers.find((l) => l.vet_id === selected);

  function addPiece(g) {
    if (layers.some((l) => l.vet_id === g.id)) { setSelected(g.id); return; }
    const [slot] = autoLayout([g]);
    const z = Math.max(0, ...layers.map((l) => l.z)) + 1;
    setLayers([...layers, { ...slot, z }]);
    setSelected(g.id);
  }

  function reorder(dir) {
    if (!sel) return;
    const sorted = [...layers].sort((a, b) => a.z - b.z);
    const i = sorted.findIndex((l) => l.vet_id === selected);
    const j = i + dir;
    if (j < 0 || j >= sorted.length) return;
    [sorted[i], sorted[j]] = [sorted[j], sorted[i]];
    setLayers(sorted.map((l, k) => ({ ...l, z: k + 1 })));
  }

  async function save() {
    if (!layers.length) return notify('Ajoute au moins une pièce.');
    const saved = await saveOutfit({
      ...(meta.id ? outfits.find((o) => o.id === meta.id) : {}),
      ...meta, id: meta.id || undefined, nom: meta.nom || 'Tenue sans titre',
      vetements: layers.map((l) => l.vet_id),
      canvas: { ratio: '4:5', fond: '#FFFFFF', calques: layers },
    });
    setMeta((m) => ({ ...m, id: saved.id, nom: saved.nom }));
    notify(`« ${saved.nom} » enregistrée.`);
  }

  async function exportPng() {
    const blob = await exportBoard({ layers, garmentsById, getImageUrl });
    downloadBlob(blob, `${(meta.nom || 'tenue').replace(/[^\w-]+/g, '_')}.png`);
  }

  const palette = useMemo(() => garments.filter((g) => !g.archive && g.categorie === cat), [garments, cat]);
  const savedList = outfits.filter((o) => !filterSource || o.source === filterSource).slice().reverse();

  return (
    <div>
      <SectionTitle kicker="Studio" title={meta.id ? meta.nom : 'Nouvelle planche'}
        action={<Button variant="secondary" size="sm" onClick={() => { setMeta(blank()); setLayers([]); setSelected(null); }}><IconPlus size={15} /> Nouvelle</Button>} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_minmax(0,1fr)_260px]">
        {/* Bibliothèque de pièces */}
        <aside className="order-3 min-w-0 lg:order-1">
          <div className="dr-scroll-x -mx-1 mb-3 flex gap-2 px-1 lg:flex-wrap">
            {CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{categorieLabel(c)}</Chip>)}
          </div>
          <div className="dr-scroll-x flex gap-2 lg:grid lg:max-h-[62vh] lg:grid-cols-2 lg:overflow-y-auto">
            {palette.map((g) => (
              <button key={g.id} type="button" onClick={() => addPiece(g)} title={g.nom}
                className={cx('aspect-square w-24 shrink-0 border bg-surface p-2 lg:w-auto', layers.some((l) => l.vet_id === g.id) ? 'border-ink' : 'border-line hover:border-line-strong')}>
                <GarmentImage garment={g} className="h-full w-full" />
              </button>
            ))}
            {!palette.length && <p className="py-6 text-[12px] text-faint">Aucune pièce dans cette catégorie.</p>}
          </div>
        </aside>

        {/* Plateau */}
        <div className="order-1 min-w-0 lg:order-2">
          <div className="mx-auto max-w-[560px]">
            <div className="mb-3 flex justify-center">
              <Segmented value={stage} onChange={setStage} options={[{ value: 'planche', label: 'Planche' }, { value: 'mannequin', label: 'Mannequin' }]} />
            </div>
            {stage === 'planche'
              ? <BoardCanvas layers={layers} onChange={setLayers} garmentsById={garmentsById} selectedId={selected} onSelect={setSelected} />
              : <PixelMannequin pieces={items} profil={profil} className="rounded-dr-lg border border-line" />}
            <div className="mt-3 flex flex-wrap items-center gap-1">
              <IconButton label="Monter le calque" onClick={() => reorder(1)} disabled={!sel}><IconUp size={18} /></IconButton>
              <IconButton label="Descendre le calque" onClick={() => reorder(-1)} disabled={!sel}><IconDown size={18} /></IconButton>
              <IconButton label="Retirer la pièce" onClick={() => { setLayers(layers.filter((l) => l.vet_id !== selected)); setSelected(null); }} disabled={!sel}><IconTrash size={18} /></IconButton>
              {sel && (
                <label className="ml-2 flex items-center gap-2 text-[12px] text-muted">
                  Rotation
                  <input type="range" min="-180" max="180" value={sel.rot || 0} className="w-28 accent-[var(--dr-color-ink)]"
                    onChange={(e) => setLayers(layers.map((l) => (l.vet_id === selected ? { ...l, rot: Number(e.target.value) } : l)))} />
                </label>
              )}
              <span className="ml-auto" />
              <IconButton label="Disposition automatique" onClick={() => setLayers(autoLayout(items))} disabled={!layers.length}><IconLayers size={18} /></IconButton>
              <IconButton label="Exporter en PNG" onClick={exportPng} disabled={!layers.length}><IconDownload size={18} /></IconButton>
            </div>
            <p className="mt-1 text-[12px] text-faint">Glisser pour déplacer · pincer ou poignée ronde pour redimensionner · poignée haute pour pivoter.</p>
          </div>
        </div>

        {/* Propriétés */}
        <aside className="order-2 min-w-0 space-y-5 lg:order-3">
          <Field label="Nom de la tenue"><input className="dr-input" value={meta.nom} onChange={(e) => setMeta({ ...meta, nom: e.target.value })} placeholder="Bureau d'hiver" /></Field>
          <Field label="Occasion"><Select value={meta.occasion} onChange={(v) => setMeta({ ...meta, occasion: v })} options={OCCASIONS.map((o) => o.id)} placeholder="—" /></Field>
          <Field label="Note de style"><textarea className="dr-input min-h-20" value={meta.justification} onChange={(e) => setMeta({ ...meta, justification: e.target.value })} /></Field>
          <button type="button" onClick={() => setMeta({ ...meta, favori: !meta.favori })} className={cx('flex items-center gap-2 text-[13px]', meta.favori ? 'text-ink' : 'text-muted')}>
            <IconHeart size={16} fill={meta.favori ? 'currentColor' : 'none'} /> {meta.favori ? 'Favorite' : 'Ajouter aux favorites'}
          </button>
          {evaluation && <div className="border-t border-line pt-4"><div className="dr-label mb-2">Contrôle des règles</div><RuleBadges evaluation={evaluation} /></div>}
          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            <Button onClick={save} disabled={!layers.length}>Enregistrer</Button>
            <Button variant="secondary" disabled={!layers.length}
              onClick={async () => { await setJournalEntry({ date: todayISO(), statut: 'porte', tenue_id: meta.id, vetements: layers.map((l) => l.vet_id), note: meta.nom }); notify('Tenue du jour enregistrée.'); }}>
              Porter aujourd&apos;hui
            </Button>
            <Button variant="ghost" disabled={!layers.length} onClick={() => navigate('essayage', { vetements: layers.map((l) => l.vet_id) })}>Essayer</Button>
          </div>
        </aside>
      </div>

      {/* Tenues enregistrées */}
      <section className="mt-16">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <h3 className="dr-title text-[22px]">Mes tenues <span className="text-muted">({outfits.length})</span></h3>
          <div className="flex flex-wrap gap-2">
            <Chip active={!filterSource} onClick={() => setFilterSource('')}>Toutes</Chip>
            {Object.entries(SOURCES).map(([k, v]) => <Chip key={k} active={filterSource === k} onClick={() => setFilterSource(k)}>{v}</Chip>)}
          </div>
        </div>
        {savedList.length === 0 ? <Empty title="Aucune tenue enregistrée">Compose une planche puis enregistre-la.</Empty> : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-4">
            {savedList.map((o) => (
              <div key={o.id} className="group relative">
                <button type="button" onClick={() => load(o)} className="block w-full text-left">
                  <div className="dr-tilt overflow-hidden rounded-dr-lg transition-shadow group-hover:shadow-[var(--dr-shadow-2)]">
                    {o.canvas?.calques?.length
                      ? <BoardCanvas layers={o.canvas.calques.filter((c) => garmentsById[c.vet_id])} garmentsById={garmentsById} editable={false} />
                      : <OutfitCollage garments={o.vetements.map((id) => garmentsById[id]).filter(Boolean)} className="overflow-hidden rounded-dr-lg border border-line" />}
                  </div>
                  <div className="mt-2.5 pr-9">
                    <div className="truncate text-[14px] font-medium leading-tight">{o.favori && '♥ '}{o.nom}</div>
                    <div className="truncate text-[12px] text-muted">{SOURCES[o.source] || o.source} · {o.occasion || '—'} · {formatDateShort(o.date_creation)}</div>
                  </div>
                </button>
                <IconButton label="Supprimer la tenue" className="absolute bottom-0 right-0 opacity-60 hover:opacity-100"
                  onClick={async () => { if (window.confirm(`Supprimer « ${o.nom} » ?`)) { await deleteOutfit(o.id); if (meta.id === o.id) setMeta(blank()); } }}>
                  <IconTrash size={16} />
                </IconButton>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
