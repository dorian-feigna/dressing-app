// Réglages du corps de l'utilisateur (profil.json) : sexe du modèle 3D, morphologie, finition.
// Partagé par la cabine d'essayage et la vue Profil.

import { Segmented, cx } from './ui.jsx';

export const FINITIONS = [
  { label: 'Albâtre', color: '#ECEAE6' }, { label: 'Pierre', color: '#C9C6C0' }, { label: 'Sable', color: '#D9C7AE' },
  { label: 'Noyer', color: '#8A6A50' }, { label: 'Graphite', color: '#4A4A4E' },
];

export const SEXES = [
  { value: 'homme', label: 'Homme' }, { value: 'femme', label: 'Femme' }, { value: 'neutre', label: 'Neutre' },
];

export function Slider({ label, value, min, max, step, onChange, ends, format }) {
  return (
    <label className="block">
      <span className="mb-1 flex justify-between text-[13px]"><span className="text-muted">{label}</span><span className="tabular-nums">{format ? format(value) : `${Math.round(value * 100)} %`}</span></span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--dr-color-accent)]" />
      {ends && <span className="flex justify-between text-[0.68rem] text-faint"><span>{ends[0]}</span><span>{ends[1]}</span></span>}
    </label>
  );
}

/** profil : { sexe, morphologie, finition } ; onChange(patch) → updateProfil(patch) */
export function MorphoControls({ profil, onChange }) {
  const m = profil.morphologie;
  const setM = (k, v) => onChange({ morphologie: { [k]: v } });
  return (
    <div className="space-y-4">
      <Segmented value={profil.sexe || 'neutre'} onChange={(v) => onChange({ sexe: v })} className="w-full justify-between" options={SEXES} />
      <Slider label="Taille" value={m.taille} min={150} max={200} step={1} onChange={(v) => setM('taille', v)} format={(v) => `${v} cm`} />
      <Slider label="Carrure" value={m.epaules} min={0.85} max={1.2} step={0.01} onChange={(v) => setM('epaules', v)} ends={['Étroite', 'Large']} />
      <Slider label="Tour de taille" value={m.tour_taille} min={0.85} max={1.25} step={0.01} onChange={(v) => setM('tour_taille', v)} ends={['Fin', 'Large']} />
      <Slider label="Hanches" value={m.hanches} min={0.85} max={1.25} step={0.01} onChange={(v) => setM('hanches', v)} ends={['Étroites', 'Larges']} />
      <div>
        <div className="mb-2 text-[13px] text-muted">Finition du mannequin</div>
        <div className="flex gap-2">
          {FINITIONS.map((f) => <button key={f.color} type="button" aria-label={f.label} title={f.label} onClick={() => onChange({ finition: f.color })}
            className={cx('dr-press h-8 w-8 rounded-full border shadow-[inset_0_-6px_10px_rgba(0,0,0,0.12)]', (profil.finition || FINITIONS[0].color) === f.color ? 'border-ink ring-2 ring-ink ring-offset-2' : 'border-line')} style={{ background: f.color }} />)}
        </div>
      </div>
      {profil.sexe !== 'neutre' && (
        <p className="text-[0.68rem] leading-snug text-faint">Modèles 3D « Basic Human Male / Female » par DNC44 (Sketchfab), licence CC BY 4.0.</p>
      )}
    </div>
  );
}
