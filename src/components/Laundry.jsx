// Panier à linge : section « Entretien » de la fiche et feuille « J'ai lancé une machine ».
// Règles et seuils : services/laundry.js (règle R8 pour Claude Desktop).

import { useMemo, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { SEUILS_DEFAUT, etatLavage, finSemaine, groupeLavage, seuilParDefaut } from '../services/laundry.js';
import { formatDateShort, todayISO } from '../lib/format.js';
import { GarmentImage } from './GarmentImage.jsx';
import { Button, Select, Sheet, cx } from './ui.jsx';

const plural = (n, s, p = `${s}s`) => `${n} ${n > 1 ? p : s}`;
const SEUIL_OPTIONS = [
  ...Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: plural(i + 1, 'port') })),
  { value: '14', label: '14 ports' },
  { value: '0', label: 'Jamais au sale' },
];

/** Libellé court de l'état de lavage (cartes, listes). */
export function laundryLabel(g, today = todayISO()) {
  const e = etatLavage(g, today);
  if (!e.lavable) return null;
  if (e.auSale) return 'Au sale';
  if (!e.ports) return null;
  return `${e.ports}/${e.seuil} port${e.seuil > 1 ? 's' : ''}`;
}

/** Section Entretien de la fiche : état, seuil propre, exception temporaire, actions. */
export function CareSection({ garment, draft, setDraft }) {
  const { washGarments, updateGarment, notify } = useDressing();
  const today = todayISO();
  const e = etatLavage(draft, today);
  const defaut = seuilParDefaut(draft);
  const groupe = SEUILS_DEFAUT.find((s) => s.cle === groupeLavage(draft));
  const [exSeuil, setExSeuil] = useState(String(draft.lavage_exception?.seuil ?? Math.max(1, (e.seuil || 1) + 1)));

  async function markDirty() {
    const ports = Math.max(e.seuil || 1, e.ports);
    await updateGarment(garment.id, { ports_depuis_lavage: ports });
    setDraft((d) => ({ ...d, ports_depuis_lavage: ports }));
    notify('Pièce mise au sale.');
  }
  async function markClean() {
    await washGarments([garment.id], today);
    setDraft((d) => ({ ...d, ports_depuis_lavage: 0, dernier_lavage: today }));
    notify('Pièce marquée propre.');
  }

  return (
    <div className="mt-3 rounded-dr-lg border border-line p-3.5">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold">Entretien</span>
        <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-medium', e.auSale ? 'bg-warn-soft text-warn' : 'bg-surface-2 text-muted')}>
          {!e.lavable ? 'Ne passe pas au sale' : e.auSale ? 'Au sale' : `Propre · encore ${plural(e.restant, 'port')}`}
        </span>
      </div>
      <p className="mb-3 text-[12px] text-muted">
        {plural(e.ports, 'port')} depuis le dernier lavage{draft.dernier_lavage ? ` (${formatDateShort(draft.dernier_lavage)})` : ''}.
        {' '}Seuil appliqué : {e.lavable ? plural(e.seuil, 'port') : 'jamais'}
        {e.origine === 'exception' ? ` — exception jusqu'au ${formatDateShort(e.jusqu_au)}` : e.origine === 'fiche' ? ' — propre à cette pièce' : ` — défaut ${groupe?.label.toLowerCase()}`}.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-[12px]">
          <span className="mb-1 block text-muted">Au sale après (cette pièce)</span>
          <Select value={draft.seuil_lavage == null ? '' : String(draft.seuil_lavage)}
            onChange={(v) => setDraft((d) => ({ ...d, seuil_lavage: v === '' ? null : Number(v) }))}
            options={[{ value: '', label: `Par défaut (${defaut ? plural(defaut, 'port') : 'jamais'})` }, ...SEUIL_OPTIONS]} />
        </label>
        <label className="block text-[12px]">
          <span className="mb-1 block text-muted">Exception 7 jours : au sale après</span>
          <div className="flex gap-2">
            <Select className="flex-1" value={exSeuil} onChange={setExSeuil} options={SEUIL_OPTIONS} />
            {draft.lavage_exception && draft.lavage_exception.jusqu_au >= today
              ? <Button variant="secondary" onClick={() => setDraft((d) => ({ ...d, lavage_exception: null }))}>Retirer</Button>
              : <Button variant="secondary" onClick={() => setDraft((d) => ({ ...d, lavage_exception: { seuil: Number(exSeuil), jusqu_au: finSemaine(today) } }))}>Appliquer</Button>}
          </div>
        </label>
      </div>
      {e.lavable && (
        <div className="mt-3 flex flex-wrap gap-2">
          {e.ports > 0 && <Button size="sm" variant="secondary" onClick={markClean}>Lavée (propre)</Button>}
          {!e.auSale && <Button size="sm" variant="ghost" onClick={markDirty}>Mettre au sale</Button>}
        </div>
      )}
      <p className="mt-2 text-[11px] text-faint">Seuil et exception sont enregistrés avec la fiche.</p>
    </div>
  );
}

/** Panier à linge : pièces au sale (cochées) et pièces déjà portées (à ajouter si besoin), puis machine. */
export function LaundrySheet({ onClose }) {
  const { garments, washGarments, notify } = useDressing();
  const today = todayISO();
  const rows = useMemo(() => garments.filter((g) => !g.archive)
    .map((g) => ({ g, e: etatLavage(g, today) }))
    .filter(({ e }) => e.lavable && e.ports > 0)
    .sort((a, b) => Number(b.e.auSale) - Number(a.e.auSale) || b.e.ports - a.e.ports), [garments, today]);
  const [sel, setSel] = useState(() => new Set(rows.filter((r) => r.e.auSale).map((r) => r.g.id)));
  const toggle = (id) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function wash() {
    await washGarments([...sel], today);
    notify(`${plural(sel.size, 'pièce lavée', 'pièces lavées')} : de nouveau disponibles.`);
    onClose();
  }

  const group = (dirty) => rows.filter((r) => r.e.auSale === dirty);
  return (
    <Sheet open onClose={onClose} title="Panier à linge" wide
      footer={<>
        <Button variant="secondary" onClick={onClose}>Fermer</Button>
        <Button onClick={wash} disabled={!sel.size}>J'ai lancé une machine ({sel.size})</Button>
      </>}>
      {!rows.length ? <p className="text-[13px] text-muted">Rien à laver : aucune pièce portée depuis son dernier lavage.</p> : (
        <div className="space-y-6">
          {[true, false].map((dirty) => group(dirty).length > 0 && (
            <div key={String(dirty)}>
              <div className="mb-2 text-[12px] font-medium">{dirty ? 'Au sale (indisponibles)' : 'Portées, encore propres — à ajouter à la machine si besoin'}</div>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {group(dirty).map(({ g, e }) => (
                  <button key={g.id} type="button" onClick={() => toggle(g.id)}
                    className={cx('dr-press min-w-0 rounded-dr-md border p-1.5 text-left', sel.has(g.id) ? 'border-ink ring-1 ring-ink' : 'border-line')}>
                    <div className="dr-stage aspect-square overflow-hidden rounded-dr-sm p-[10%]"><GarmentImage garment={g} flat className="h-full w-full" /></div>
                    <div className="mt-1 truncate text-[11px]">{g.nom}</div>
                    <div className="text-[10px] text-faint">{e.ports}/{e.seuil} · {sel.has(g.id) ? 'dans la machine' : 'hors machine'}</div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Sheet>
  );
}
