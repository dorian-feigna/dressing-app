// Formulaire de fiche technique (ajout et édition).

import { CATEGORIES, COUPES, FORMALITES, MOTIFS, SAISONS, SOUS_CATEGORIES, SOUS_TONS } from '../data/schema.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { Chip, Field, Select } from './ui.jsx';

export function GarmentForm({ value, onChange }) {
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const toggleSaison = (s) => set('saisons')(value.saisons.includes(s) ? value.saisons.filter((x) => x !== s) : [...value.saisons, s]);
  const sousCats = SOUS_CATEGORIES[value.categorie] || [];

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-5">
      <Field label="Nom" className="col-span-2">
        <input className="dr-input" value={value.nom} onChange={(e) => set('nom')(e.target.value)} placeholder="Pull col rond maille mérinos" />
      </Field>
      <Field label="Catégorie">
        <Select value={value.categorie} onChange={(v) => onChange({ ...value, categorie: v, sous_categorie: '' })} options={CATEGORIES} />
      </Field>
      <Field label="Sous-catégorie">
        <input className="dr-input" list="dr-souscats" value={value.sous_categorie} onChange={(e) => set('sous_categorie')(e.target.value)} />
        <datalist id="dr-souscats">{sousCats.map((s) => <option key={s} value={s} />)}</datalist>
      </Field>
      <Field label="Couleur principale">
        <input className="dr-input" value={value.couleur_principale} onChange={(e) => set('couleur_principale')(e.target.value)} />
      </Field>
      <Field label="Code couleur" hint="Le sous-ton et le nom se proposent depuis la teinte.">
        <div className="flex gap-2">
          <input type="color" className="h-[42px] w-12 shrink-0 cursor-pointer rounded-dr border border-line bg-surface p-1" value={value.code_hex}
            onChange={(e) => onChange({ ...value, code_hex: e.target.value.toUpperCase(), sous_ton: undertoneFromHex(e.target.value), couleur_principale: value.couleur_principale || nameFromHex(e.target.value) })} />
          <input className="dr-input font-mono text-[12px]" value={value.code_hex} onChange={(e) => set('code_hex')(e.target.value)} />
        </div>
      </Field>
      <Field label="Sous-ton"><Select value={value.sous_ton} onChange={set('sous_ton')} options={SOUS_TONS} /></Field>
      <Field label="Motif">
        <input className="dr-input" list="dr-motifs" value={value.motif} onChange={(e) => set('motif')(e.target.value)} />
        <datalist id="dr-motifs">{MOTIFS.map((s) => <option key={s} value={s} />)}</datalist>
      </Field>
      <Field label="Matière"><input className="dr-input" value={value.matiere} onChange={(e) => set('matiere')(e.target.value)} placeholder="Laine mérinos" /></Field>
      <Field label="Coupe"><Select value={value.coupe} onChange={set('coupe')} options={COUPES} /></Field>
      <Field label="Formalité">
        <Select value={String(value.formalite ?? 3)} onChange={(v) => set('formalite')(Number(v))} options={FORMALITES.map((f) => ({ value: String(f.v), label: `${f.v} · ${f.label}` }))} />
      </Field>
      <Field label="Prix d'achat (€)">
        <input className="dr-input" type="number" inputMode="decimal" min="0" step="1" value={value.prix_achat ?? ''} onChange={(e) => set('prix_achat')(e.target.value === '' ? null : Number(e.target.value))} />
      </Field>
      <Field label="Saisons" className="col-span-2">
        <div className="flex flex-wrap gap-2">
          {SAISONS.map((s) => <Chip key={s} active={value.saisons.includes(s)} onClick={() => toggleSaison(s)}>{s}</Chip>)}
        </div>
      </Field>
    </div>
  );
}
