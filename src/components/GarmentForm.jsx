// Formulaire de fiche technique (ajout et édition).

import { Suspense, lazy, useState } from 'react';
import { CATEGORIES, COUPES, FORMALITES, MOTIFS, SAISONS, SOUS_CATEGORIES, SOUS_TONS } from '../data/schema.js';
import { FORMES_PAR_ID, formesDe, inferForme } from '../data/formes.js';
import { COLS, FERMETURES, LONGUEURS_PIECE, POIGNETS, detailsDe } from '../data/details3d.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { Button, Chip, Field, Select, Spinner } from './ui.jsx';

const FormePreview = lazy(() => import('./FormePreview.jsx').then((m) => ({ default: m.FormePreview })));

/** previewImageUrl : résolveur d'images pour l'aperçu 3D d'une pièce non enregistrée (écran d'ajout). */
export function GarmentForm({ value, onChange, previewImageUrl }) {
  const [preview, setPreview] = useState(false);
  const formes = formesDe(value.categorie);
  const auto = FORMES_PAR_ID[inferForme(value)];
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const toggleSaison = (s) => set('saisons')(value.saisons.includes(s) ? value.saisons.filter((x) => x !== s) : [...value.saisons, s]);
  const sousCats = SOUS_CATEGORIES[value.categorie] || [];

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-5">
      <Field label="Nom" className="col-span-2">
        <input className="dr-input" value={value.nom} onChange={(e) => set('nom')(e.target.value)} placeholder="Pull col rond maille mérinos" />
      </Field>
      <Field label="Catégorie">
        <Select value={value.categorie} onChange={(v) => onChange({ ...value, categorie: v, sous_categorie: '', forme: null })} options={CATEGORIES} />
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
      {formes.length === 0 && value.categorie === 'Vestes & Manteaux' && (
        <Field label="Aperçu 3D" className="col-span-2">
          <Button variant="secondary" onClick={() => setPreview((p) => !p)}>{preview ? 'Masquer' : 'Aperçu 3D'}</Button>
          {preview && (
            <div className="mt-3">
              <Suspense fallback={<div className="flex h-[340px] items-center justify-center"><Spinner /></div>}>
                <FormePreview garment={value} getImageUrl={previewImageUrl} />
              </Suspense>
            </div>
          )}
        </Field>
      )}
      {formes.length > 0 && (
        <Field label="Forme 3D" className="col-span-2" hint={`Forme de base du vêtement sur le mannequin. Automatique : déduite de la sous-catégorie, du nom et de la coupe${auto ? ` (${auto.label})` : ''}.`}>
          <div className="flex gap-2">
            <Select className="flex-1" value={value.forme || ''} onChange={(v) => onChange({ ...value, forme: v || null })}
              options={[{ value: '', label: `Automatique${auto ? ` — ${auto.label}` : ''}` }, ...formes.map((f) => ({ value: f.id, label: `${f.label} — ${f.description}` }))]} />
            <Button variant="secondary" onClick={() => setPreview((p) => !p)}>{preview ? 'Masquer' : 'Aperçu 3D'}</Button>
          </div>
          {preview && (
            <div className="mt-3">
              <Suspense fallback={<div className="flex h-[340px] items-center justify-center"><Spinner /></div>}>
                <FormePreview garment={value} getImageUrl={previewImageUrl} />
              </Suspense>
            </div>
          )}
        </Field>
      )}
      {(value.categorie === 'Hauts' || value.categorie === 'Vestes & Manteaux') && (() => {
        const det = detailsDe(value);
        const opt = (list, key) => [{ value: '', label: `Automatique — ${list.find((o) => o.value === det.auto[key])?.label || ''}` }, ...list];
        return (
          <>
            <Field label="Longueur" hint="Détail de construction 3D."><Select value={value.longueur || ''} onChange={set('longueur')} options={opt(LONGUEURS_PIECE, 'longueur')} /></Field>
            <Field label="Col"><Select value={value.col || ''} onChange={set('col')} options={opt(COLS, 'col')} /></Field>
            <Field label="Fermeture"><Select value={value.fermeture || ''} onChange={set('fermeture')} options={opt(FERMETURES, 'fermeture')} /></Field>
            <Field label="Poignets"><Select value={value.poignets || ''} onChange={set('poignets')} options={opt(POIGNETS, 'poignets')} /></Field>
          </>
        );
      })()}
      <Field label="Formalité">
        <Select value={String(value.formalite ?? 3)} onChange={(v) => set('formalite')(Number(v))} options={FORMALITES.map((f) => ({ value: String(f.v), label: `${f.v} · ${f.label}` }))} />
      </Field>
      <Field label="Prix d'achat (€)">
        <input className="dr-input" type="number" inputMode="decimal" min="0" step="1" value={value.prix_achat ?? ''} onChange={(e) => set('prix_achat')(e.target.value === '' ? null : Number(e.target.value))} />
      </Field>
      <Field label="Marque"><input className="dr-input" value={value.marque || ''} onChange={(e) => set('marque')(e.target.value)} /></Field>
      <Field label="Lien d'achat" hint="Page de l'article dans la boutique.">
        <input className="dr-input" inputMode="url" autoCapitalize="none" value={value.lien_achat || ''} onChange={(e) => set('lien_achat')(e.target.value.trim())} placeholder="https://…" />
      </Field>
      <Field label="Saisons" className="col-span-2">
        <div className="flex flex-wrap gap-2">
          {SAISONS.map((s) => <Chip key={s} active={value.saisons.includes(s)} onClick={() => toggleSaison(s)}>{s}</Chip>)}
        </div>
      </Field>
    </div>
  );
}
