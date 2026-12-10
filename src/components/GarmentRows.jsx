// Rangées horizontales de pièces (Dressing, Profil) : en-tête sobre (nom + compteur), puis défilement latéral
// natif (tactile, trackpad, molette + Maj), barre masquée, aimantation douce sur chaque carte.

import { parRangee } from '../data/rangees.js';
import { formatNumber } from '../lib/format.js';

/**
 * @param items      pièces déjà filtrées et triées
 * @param renderItem (g) => élément de la carte (sa largeur est fixée ici)
 * @param width      classes de largeur d'une carte
 */
export function GarmentRows({ items, renderItem, width = 'w-[42vw] max-w-[188px] sm:w-[176px]' }) {
  return (
    <div className="space-y-9">
      {parRangee(items).map((r) => (
        <section key={r.id} aria-label={r.label}>
          <header className="mb-3 flex items-baseline gap-2">
            <h2 className="text-[15px] font-semibold tracking-tight">{r.label}</h2>
            <span className="text-[12px] tabular-nums text-faint">{formatNumber(r.items.length)}</span>
          </header>
          <ul className="dr-scroll-x -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 px-4 pb-1 sm:gap-4">
            {r.items.map((g) => <li key={g.id} className={`${width} shrink-0 snap-start`}>{renderItem(g)}</li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
