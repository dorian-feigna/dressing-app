// Aperçu pixel art d'une pièce seule sur le mannequin du profil (depuis la fiche, avant enregistrement).

import { useMemo } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { PixelMannequin } from './PixelMannequin.jsx';

export function FormePreview({ garment }) {
  const { profil } = useDressing();
  const pieces = useMemo(() => [garment], [garment]);
  return <PixelMannequin pieces={pieces} profil={profil} className="rounded-dr-lg border border-line" />;
}
