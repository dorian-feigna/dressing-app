// Réglages de l'avatar du mannequin (profil.json → avatar), reliés à la section Colorimétrie :
// sans réglage propre, la carnation, les cheveux et les yeux reprennent les couleurs prélevées sur la photo.

import { CARNATIONS, CHEVEUX_COULEURS, COUPES_CHEVEUX, PILOSITES, avatarEffectif, normalizeAvatar } from '../data/avatar.js';
import { Button, Select, cx } from './ui.jsx';

const SOURCE = { colorimetrie: 'reprise de ta colorimétrie', avatar: 'réglage personnel', defaut: 'par défaut' };

function Swatches({ label, list, value, onPick, source }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between text-[13px]">
        <span className="text-muted">{label}</span>
        <span className="text-[11px] text-faint">{SOURCE[source]}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {list.map((c) => (
          <button key={c.hex} type="button" title={c.label} aria-label={c.label} onClick={() => onPick(c.hex)}
            className={cx('dr-press h-7 w-7 rounded-full border', value?.toUpperCase() === c.hex ? 'border-ink ring-2 ring-ink ring-offset-2' : 'border-line')} style={{ background: c.hex }} />
        ))}
        <input type="color" aria-label={`${label} : couleur libre`} value={value || '#808080'} onChange={(e) => onPick(e.target.value.toUpperCase())}
          className="h-7 w-9 cursor-pointer rounded-dr border border-line bg-surface p-0.5" />
      </div>
    </div>
  );
}

/** profil : profil complet ; onChange(patch) → updateProfil(patch) */
export function AvatarControls({ profil, onChange }) {
  const own = normalizeAvatar(profil.avatar);
  const eff = avatarEffectif(profil);
  const set = (patch) => onChange({ avatar: { ...own, ...patch } });
  const hasColo = Boolean(profil.colorimetrie?.peau);
  return (
    <div className="space-y-4">
      <Swatches label="Carnation" list={CARNATIONS} value={eff.carnation} source={eff.source.carnation} onPick={(hex) => set({ carnation: hex })} />
      <Swatches label="Cheveux" list={CHEVEUX_COULEURS} value={eff.cheveux} source={eff.source.cheveux} onPick={(hex) => set({ cheveux: hex })} />
      <div className="grid grid-cols-2 gap-3">
        <label className="block text-[13px]">
          <span className="mb-1 block text-muted">Coiffure</span>
          <Select value={own.coupe || ''} onChange={(v) => set({ coupe: v || null })}
            options={[{ value: '', label: `Automatique — ${COUPES_CHEVEUX.find((c) => c.value === eff.coupe)?.label}` }, ...COUPES_CHEVEUX]} />
        </label>
        <label className="block text-[13px]">
          <span className="mb-1 block text-muted">Pilosité</span>
          <Select value={own.pilosite} onChange={(v) => set({ pilosite: v })} options={PILOSITES} />
        </label>
      </div>
      {/* Visage épuré du modèle de référence (homme) : la couleur des yeux ne sert qu'à la silhouette femme */}
      {profil.sexe === 'femme' && <label className="flex items-center justify-between text-[13px]">
        <span className="text-muted">Yeux <span className="text-[11px] text-faint">({SOURCE[eff.source.yeux]})</span></span>
        <input type="color" aria-label="Couleur des yeux" value={eff.yeux} onChange={(e) => set({ yeux: e.target.value.toUpperCase() })}
          className="h-7 w-9 cursor-pointer rounded-dr border border-line bg-surface p-0.5" />
      </label>}
      {hasColo && (own.carnation || own.cheveux || own.yeux) && (
        <Button variant="ghost" size="sm" onClick={() => set({ carnation: null, cheveux: null, yeux: null })}>Reprendre les couleurs de ma colorimétrie</Button>
      )}
      {!hasColo && <p className="text-[11px] leading-snug text-faint">Astuce : l&apos;analyse Colorimétrie (Profil) règle automatiquement la carnation, les cheveux et les yeux.</p>}
    </div>
  );
}
