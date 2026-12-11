// Formulaire de fiche technique (ajout et édition) : catégorie, sous-catégorie et structure de la taxonomie
// (data/taxonomie.js) ; les champs structurels non applicables à la catégorie sont masqués (valeur null).

import { Suspense, lazy, useState } from 'react';
import { FORMALITES, MOTIFS, SAISONS, SOUS_TONS } from '../data/schema.js';
import { FORMES_PAR_ID, formesDe, inferForme } from '../data/formes.js';
import {
  CATEGORIES_TAXO, COUPES, EMMANCHURES, FERMETURES, LONGUEURS_BUSTE, MANCHES_LONGUEURS, OURLETS, POIGNETS, SOUS_CATEGORIES_TAXO, TYPES_COL,
  champsApplicables, familleDe, sanitizeStructure,
} from '../data/taxonomie.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { Button, Chip, Field, Select, Spinner } from './ui.jsx';

const FormePreview = lazy(() => import('./FormePreview.jsx').then((m) => ({ default: m.FormePreview })));

/** Fiche technique ; l'aperçu dessine la pièce sur le mannequin pixel art (sans photo). */
export function GarmentForm({ value, onChange }) {
  const [preview, setPreview] = useState(false);
  const formes = formesDe(familleDe(value));
  const app = champsApplicables(value.categorie);
  const aClasser = (list) => [{ value: '', label: 'À classer' }, ...list];
  const setManche = (k) => (v) => onChange({ ...value, manches: { ...value.manches, [k]: v } });
  const auto = FORMES_PAR_ID[inferForme(value)];
  const set = (k) => (v) => onChange({ ...value, [k]: v });
  const toggleSaison = (s) => set('saisons')(value.saisons.includes(s) ? value.saisons.filter((x) => x !== s) : [...value.saisons, s]);

  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-5">
      <Field label="Nom" className="col-span-2">
        <input className="dr-input" value={value.nom} onChange={(e) => set('nom')(e.target.value)} placeholder="Pull col rond maille mérinos" />
      </Field>
      <Field label="Catégorie">
        {/* Changement de catégorie : sous-catégorie et structure repartent « à classer » ou « non applicable » */}
        <Select value={value.categorie} onChange={(v) => onChange(sanitizeStructure({ ...value, categorie: v, sous_categorie: '', forme: null }))} options={CATEGORIES_TAXO} />
      </Field>
      <Field label="Sous-catégorie">
        <Select value={value.sous_categorie || ''} onChange={set('sous_categorie')} options={aClasser(SOUS_CATEGORIES_TAXO[value.categorie] || [])} />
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
      {app.length > 0 && (
        <div className="col-span-2 grid grid-cols-2 gap-x-4 gap-y-5 border-t border-line pt-5">
          <div className="dr-label col-span-2 -mb-2">Structure de la pièce</div>
          {app.includes('coupe') && <Field label="Coupe"><Select value={value.coupe || ''} onChange={set('coupe')} options={aClasser(COUPES)} /></Field>}
          {app.includes('fermeture') && <Field label="Fermeture"><Select value={value.fermeture || ''} onChange={set('fermeture')} options={aClasser(FERMETURES)} /></Field>}
          {app.includes('type_col') && <Field label="Type de col"><Select value={value.type_col || ''} onChange={set('type_col')} options={aClasser(TYPES_COL)} /></Field>}
          {app.includes('longueur_buste') && <Field label="Longueur du buste"><Select value={value.longueur_buste || ''} onChange={set('longueur_buste')} options={aClasser(LONGUEURS_BUSTE)} /></Field>}
          {app.includes('ourlet') && <Field label="Ourlet"><Select value={value.ourlet || ''} onChange={set('ourlet')} options={aClasser(OURLETS)} /></Field>}
          {app.includes('manches') && (
            <>
              <Field label="Manches — longueur"><Select value={value.manches?.longueur || ''} onChange={setManche('longueur')} options={aClasser(MANCHES_LONGUEURS)} /></Field>
              <Field label="Manches — emmanchure"><Select value={value.manches?.emmanchure || ''} onChange={setManche('emmanchure')} options={aClasser(EMMANCHURES)} /></Field>
              <Field label="Manches — poignet"><Select value={value.manches?.poignet || ''} onChange={setManche('poignet')} options={aClasser(POIGNETS)} /></Field>
            </>
          )}
        </div>
      )}
      {formes.length === 0 && familleDe(value) === 'Vestes & Manteaux' && (
        <Field label="Aperçu sur le mannequin" className="col-span-2">
          <Button variant="secondary" onClick={() => setPreview((p) => !p)}>{preview ? 'Masquer' : 'Aperçu'}</Button>
          {preview && (
            <div className="mt-3">
              <Suspense fallback={<div className="flex h-[340px] items-center justify-center"><Spinner /></div>}>
                <FormePreview garment={value} />
              </Suspense>
            </div>
          )}
        </Field>
      )}
      {formes.length > 0 && (
        <Field label="Forme" className="col-span-2" hint={`Forme de base du vêtement sur le mannequin. Automatique : déduite de la sous-catégorie, du nom et de la coupe${auto ? ` (${auto.label})` : ''}.`}>
          <div className="flex gap-2">
            <Select className="flex-1" value={value.forme || ''} onChange={(v) => onChange({ ...value, forme: v || null })}
              options={[{ value: '', label: `Automatique${auto ? ` — ${auto.label}` : ''}` }, ...formes.map((f) => ({ value: f.id, label: `${f.label} — ${f.description}` }))]} />
            <Button variant="secondary" onClick={() => setPreview((p) => !p)}>{preview ? 'Masquer' : 'Aperçu'}</Button>
          </div>
          {preview && (
            <div className="mt-3">
              <Suspense fallback={<div className="flex h-[340px] items-center justify-center"><Spinner /></div>}>
                <FormePreview garment={value} />
              </Suspense>
            </div>
          )}
        </Field>
      )}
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
