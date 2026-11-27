// Point d'entrée autonome (PWA). L'application centrale n'utilise pas ce fichier : elle importe src/index.js.

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { DressingModule } from './DressingModule.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <DressingModule />
  </StrictMode>,
);

// Service worker : uniquement en production (en développement, il masquerait les modifications à chaud)
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch((e) => console.warn('Service worker non enregistré :', e));
  });
}
