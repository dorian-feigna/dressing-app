// Sélecteur de pièces réutilisable (calendrier, essayage, styliste).
// Mode « rangees » (Essayage) : mêmes rangées horizontales que l'onglet Dressing (Vestes → Accessoires) ; une pièce
// par catégorie (un clic remplace la pièce portée de la même catégorie, les accessoires se cumulent), re-cliquer retire.

import { categorieLabel } from '../data/taxonomie.js';
import { useMemo, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { CATEGORIES } from '../data/schema.js';
import { GarmentImage } from './GarmentImage.jsx';
import { GarmentRows } from './GarmentRows.jsx';
import { Button, Chip, Sheet, cx } from './ui.jsx';
import { IconCheck } from './Icons.jsx';

export function GarmentGrid({ garments, selected = [], onToggle, compact }) {
  return (
    <div className={cx('grid gap-2', compact ? 'grid-cols-4 sm:grid-cols-6' : 'grid-cols-3 sm:grid-cols-5')}>
      {garments.map((g) => {
        const on = selected.includes(g.id);
        return (
          <button key={g.id} type="button" onClick={() => onToggle(g.id)}
            className={cx('dr-stage dr-press relative aspect-square rounded-dr-lg border p-[14%] transition-colors', on ? 'border-ink ring-1 ring-ink' : 'border-line hover:border-line-strong')}>
            <GarmentImage garment={g} className="h-full w-full" />
            {on && <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-ink text-surface"><IconCheck size={12} /></span>}
            <span className="sr-only">{g.nom}</span>
          </button>
        );
      })}
    </div>
  );
}

export function GarmentPicker({ open, onClose, initial = [], onConfirm, title = 'Choisir des pièces', rangees = false }) {
  const { garments, garmentsById } = useDressing();
  const [selected, setSelected] = useState(initial);
  const [cat, setCat] = useState('');
  const list = useMemo(() => garments.filter((g) => !g.archive && (!cat || g.categorie === cat)), [garments, cat]);
  const toggle = (id) => setSelected((s) => {
    if (s.includes(id)) return s.filter((x) => x !== id);
    const c = garmentsById[id]?.categorie;
    // Essayage : une seule pièce portée par catégorie, sauf les accessoires
    return rangees && c !== 'accessoires' ? [...s.filter((x) => garmentsById[x]?.categorie !== c), id] : [...s, id];
  });

  return (
    <Sheet open={open} onClose={onClose} title={title} wide
      footer={<>
        <span className="mr-auto self-center text-[13px] text-muted">{selected.length} pièce(s)</span>
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button onClick={() => { onConfirm(selected); onClose(); }}>Valider</Button>
      </>}>
      <div className="dr-scroll-x -mx-1 mb-4 flex gap-2 px-1">
        <Chip active={!cat} onClick={() => setCat('')}>Tout</Chip>
        {CATEGORIES.map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{categorieLabel(c)}</Chip>)}
      </div>
      {rangees ? (
        <GarmentRows items={list} width="w-[30vw] max-w-[132px] sm:w-[128px]" renderItem={(g) => {
          const on = selected.includes(g.id);
          return (
            <button type="button" onClick={() => toggle(g.id)} aria-pressed={on} className="group block w-full text-left">
              <div className={cx('dr-stage dr-press relative aspect-square rounded-dr-lg border p-[12%] transition-colors', on ? 'border-ink ring-2 ring-ink' : 'border-line hover:border-line-strong')}>
                <GarmentImage garment={g} className="h-full w-full" />
                {on && <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-ink px-1.5 py-0.5 text-[10px] font-medium text-surface"><IconCheck size={10} /> Portée</span>}
              </div>
              <div className={cx('mt-1.5 truncate text-[12px]', on ? 'font-medium text-ink' : 'text-muted')}>{g.nom || 'Sans nom'}</div>
            </button>
          );
        }} />
      ) : <GarmentGrid garments={list} selected={selected} onToggle={toggle} />}
    </Sheet>
  );
}
