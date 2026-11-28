// Réglages du corps de l'utilisateur (profil.json) : sexe et morphologie du mannequin pixel art.
// Partagé par la cabine d'essayage et la vue Profil.

import { MORPHO_LIMITES, SEXES } from '../data/profile.js';
import { Segmented } from './ui.jsx';

export function Slider({ label, value, min, max, step, onChange, ends, format }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[13px]"><span className="text-muted">{label}</span><span className="tabular-nums">{format ? format(value) : `${Math.round(value * 100)} %`}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--dr-color-accent)]" />
      {ends && <span className="flex justify-between text-[0.68rem] text-faint"><span>{ends[0]}</span><span>{ends[1]}</span></span>}
    </label>
  );
}

const CURSEURS = [
  { key: 'taille', label: 'Taille', format: (v) => `${v} cm` },
  { key: 'epaules', label: 'Carrure', ends: ['Étroite', 'Large'] },
  { key: 'tour_taille', label: 'Tour de taille', ends: ['Fin', 'Large'] },
  { key: 'hanches', label: 'Hanches', ends: ['Étroites', 'Larges'] },
];

/** profil : { sexe, morphologie } ; onChange(patch) → updateProfil(patch) */
export function MorphoControls({ profil, onChange }) {
  const m = profil.morphologie;
  return (
    <div className="space-y-4">
      <Segmented value={profil.sexe} onChange={(v) => onChange({ sexe: v })} className="w-full justify-between" options={SEXES} />
      {CURSEURS.map((c) => (
        <Slider key={c.key} label={c.label} value={m[c.key]} {...MORPHO_LIMITES[c.key]} ends={c.ends} format={c.format}
          onChange={(v) => onChange({ morphologie: { [c.key]: v } })} />
      ))}
    </div>
  );
}
