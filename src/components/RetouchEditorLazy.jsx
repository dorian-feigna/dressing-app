// Éditeur de détourage chargé à la demande (≈ 20 Ko de code utilisé seulement lors d'une retouche).

import { Suspense, lazy } from 'react';
import { Spinner, portal } from './ui.jsx';

const Editor = lazy(() => import('./RetouchEditor.jsx').then((m) => ({ default: m.RetouchEditor })));

export function RetouchEditor(props) {
  return (
    <Suspense fallback={portal(<div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(14,14,16,0.35)]"><Spinner className="h-6 w-6" /></div>)}>
      <Editor {...props} />
    </Suspense>
  );
}
