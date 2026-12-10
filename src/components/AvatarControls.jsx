// Couleurs du mannequin (profil.json → avatar) : carnation, cheveux, yeux.
// « Référence » (par défaut) = pixels de l'illustration de référence à l'identique, sans aucune transformation.
// Une autre pastille (ou une couleur libre) applique un décalage HSL ciblé à la seule zone concernée.

import { CARNATIONS, CHEVEUX_COULEURS, REFERENCE_COULEURS, YEUX_COULEURS, normalizeAvatar } from '../data/avatar.js';
import { Button, cx } from './ui.jsx';

function Swatches({ label, list, refHex, value, onPick }) {
  const chip = (active) => cx('dr-press h-7 w-7 rounded-full border', active ? 'border-ink ring-2 ring-ink ring-offset-2' : 'border-line');
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-[13px]">
        <span className="text-muted">{label}</span>
        <span className="text-[11px] text-faint">{value ? 'choix personnel' : 'référence (couleur d’origine)'}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" title="Référence (couleur d’origine)" aria-label={`${label} : référence`} onClick={() => onPick(null)}
          className={cx(chip(!value), 'relative')} style={{ background: refHex }}>
          <span className="absolute -bottom-1 -right-1 rounded-full bg-surface px-1 text-[8px] font-semibold leading-tight text-ink shadow">R</span>
        </button>
        {list.map((c) => (
          <button key={c.hex} type="button" title={c.label} aria-label={c.label} onClick={() => onPick(c.hex)}
            className={chip(value === c.hex)} style={{ background: c.hex }} />
        ))}
        <input type="color" aria-label={`${label} : couleur libre`} value={value || refHex} onChange={(e) => onPick(e.target.value.toUpperCase())}
          className="h-7 w-9 cursor-pointer rounded-dr border border-line bg-surface p-0.5" />
      </div>
    </div>
  );
}

/** profil : profil complet ; onChange(patch) → updateProfil(patch) */
export function AvatarControls({ profil, onChange }) {
  const own = normalizeAvatar(profil.avatar);
  const set = (patch) => onChange({ avatar: { ...own, ...patch } });
  return (
    <div className="space-y-4">
      <Swatches label="Carnation" list={CARNATIONS} refHex={REFERENCE_COULEURS.carnation} value={own.carnation} onPick={(hex) => set({ carnation: hex })} />
      <Swatches label="Cheveux" list={CHEVEUX_COULEURS} refHex={REFERENCE_COULEURS.cheveux} value={own.cheveux} onPick={(hex) => set({ cheveux: hex })} />
      <Swatches label="Yeux" list={YEUX_COULEURS} refHex={REFERENCE_COULEURS.yeux} value={own.yeux} onPick={(hex) => set({ yeux: hex })} />
      {(own.carnation || own.cheveux || own.yeux) && (
        <Button variant="ghost" size="sm" onClick={() => set({ carnation: null, cheveux: null, yeux: null })}>Revenir aux couleurs de référence</Button>
      )}
    </div>
  );
}
