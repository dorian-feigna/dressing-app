// Aperçu 3D d'une pièce seule sur le mannequin du profil (chargé à la demande depuis la fiche).

import { Suspense, lazy, useMemo } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { FINITIONS } from '../data/profile.js';
import { Spinner } from './ui.jsx';

const Mannequin3D = lazy(() => import('./Mannequin3D.jsx'));

/** getImageUrl optionnel : pour une pièce pas encore enregistrée (photo en mémoire). */
export function FormePreview({ garment, getImageUrl }) {
  const { profil, getImageUrl: storeUrl } = useDressing();
  const pieces = useMemo(() => [garment], [garment]);
  return (
    <div className="dr-stage relative h-[340px] overflow-hidden rounded-dr-lg border border-line">
      <Suspense fallback={<div className="flex h-full items-center justify-center"><Spinner /></div>}>
        <Mannequin3D morpho={profil.morphologie} sexe={profil.sexe} finition={profil.finition || FINITIONS[0].color}
          pieces={pieces} getImageUrl={getImageUrl || storeUrl} className="h-full w-full cursor-grab active:cursor-grabbing" />
      </Suspense>
      <p className="pointer-events-none absolute bottom-2 left-0 right-0 text-center text-[11px] text-faint">Glisser pour tourner · forme ajustée à ta morphologie</p>
    </div>
  );
}
