// Briques d'affichage des tenues : collage, pastilles de règles, carte météo.

import { familleDe } from '../data/taxonomie.js';
import { useState } from 'react';
import { GarmentImage } from './GarmentImage.jsx';
import { Button, cx } from './ui.jsx';
import { IconLocation } from './Icons.jsx';

const ORDER = ['Vestes & Manteaux', 'Hauts', 'Ensembles', 'Bas', 'Chaussures', 'Accessoires'];

/** Collage éditorial compact : pièces ordonnées de haut en bas de silhouette. */
export function OutfitCollage({ garments, className }) {
  const items = [...garments].sort((a, b) => ORDER.indexOf(familleDe(a)) - ORDER.indexOf(familleDe(b)));
  const n = items.length;
  const cols = n <= 1 ? 1 : n === 2 || n === 4 ? 2 : 3;
  const pad = (cols - (n % cols)) % cols; // cellules vides pour compléter la grille
  return (
    <div className={cx('grid gap-px bg-line', className)} style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {items.map((g) => (
        <div key={g.id} className="dr-stage aspect-square p-[14%]">
          <GarmentImage garment={g} className="h-full w-full" />
        </div>
      ))}
      {Array.from({ length: pad }, (_, i) => <div key={`pad${i}`} className="dr-stage" />)}
    </div>
  );
}

const TONE = {
  ok: 'bg-ok-soft text-ok',
  avertissement: 'bg-warn-soft text-warn',
  echec: 'bg-bad-soft text-bad',
};

export function RuleBadges({ evaluation, detailed = false }) {
  const [open, setOpen] = useState(detailed);
  if (!evaluation) return null;
  const alerts = evaluation.resultats.filter((r) => r.statut !== 'ok');
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex flex-wrap items-center gap-1.5" aria-expanded={open}>
        {evaluation.resultats.map((r) => (
          <span key={r.id} title={`${r.nom} : ${r.detail}`} className={cx('rounded-full px-2 py-0.5 text-[11px] font-medium', TONE[r.statut])}>{r.id}</span>
        ))}
        <span className="ml-1 text-[12px] font-medium tabular-nums text-muted">{evaluation.score}/100</span>
      </button>
      {open && (
        <ul className="mt-3 space-y-1.5 text-[12px]">
          {(detailed ? evaluation.resultats : alerts.length ? alerts : evaluation.resultats).map((r) => (
            <li key={r.id} className="flex gap-2">
              <span className={cx('h-fit shrink-0 rounded-full px-1.5 text-[0.65rem]', TONE[r.statut])}>{r.id}</span>
              <span className="text-muted"><span className="text-ink">{r.nom}.</span> {r.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function WeatherCard({ meteo, error, loading, onLocate, onChangeCity, compact }) {
  if (loading) return <div className="dr-card px-5 py-4 text-[13px] text-muted">Météo en cours de chargement…</div>;
  if (error || !meteo) {
    return (
      <div className="dr-card flex h-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-[13px]">
        <span className="flex items-center gap-2 text-muted"><IconLocation size={15} /> {error || 'Météo indisponible.'}</span>
        <Button size="sm" variant="secondary" onClick={onChangeCity}>Choisir une ville</Button>
      </div>
    );
  }
  return (
    <div className={cx('dr-card flex flex-wrap items-end justify-between gap-4', compact ? 'px-4 py-3' : 'px-5 py-5')}>
      <div>
        <div className="dr-label mb-1 flex items-center gap-1.5"><IconLocation size={13} /> {meteo.lieu}</div>
        <div className="flex items-baseline gap-3">
          <span className={cx('font-semibold tracking-[-0.04em] tabular-nums', compact ? 'text-[34px]' : 'text-[44px]')}>{Math.round(meteo.temperature)}°</span>
          <span className="text-[13px] text-muted">ressenti {Math.round(meteo.ressenti)}° · {meteo.libelle}</span>
        </div>
      </div>
      <dl className="flex gap-5 text-[12px] text-muted">
        <div><dt className="dr-label">Pluie</dt><dd className="mt-0.5 text-ink">{meteo.precipitations ?? 0} mm · {meteo.probabilite_pluie ?? '—'} %</dd></div>
        <div><dt className="dr-label">Vent</dt><dd className="mt-0.5 text-ink">{Math.round(meteo.vent ?? 0)} km/h</dd></div>
        <div className="flex items-end gap-3">
          {onLocate && <button type="button" className="text-[12px] font-medium text-accent hover:underline" onClick={onLocate}>Ma position</button>}
          {onChangeCity && <button type="button" className="text-[12px] font-medium text-accent hover:underline" onClick={onChangeCity}>Ville</button>}
        </div>
      </dl>
    </div>
  );
}
