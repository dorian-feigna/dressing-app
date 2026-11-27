// Composant racine AUTONOME du module Dressing — point d'entrée unique pour l'application centrale.
//
//   import { DressingModule } from 'dressing-app/src/index.js';
//   <DressingModule adapter={monAdaptateur} initialView="styliste" hashRouting={false} />
//
// Props :
//   adapter      (optionnel) adaptateur de stockage respectant le contrat de data/adapters/createAdapter.js ;
//                par défaut : GitHub ou démo locale selon les réglages de l'appareil.
//   initialView  (optionnel) 'dressing' | 'ajouter' | 'styliste' | 'studio' | 'calendrier' | 'stats' | 'essayage' | 'reglages'
//   hashRouting  (optionnel) false quand l'application hôte gère déjà l'URL.

import './styles/index.css';
import { DressingProvider } from './data/DressingStore.jsx';
import { Shell } from './Shell.jsx';

export function DressingModule({ adapter, initialView = 'dressing', hashRouting = true }) {
  return (
    <DressingProvider adapter={adapter}>
      <Shell initialView={initialView} hashRouting={hashRouting} />
    </DressingProvider>
  );
}

export default DressingModule;
