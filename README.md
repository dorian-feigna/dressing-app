# dressing-app — PWA du module Dressing

React 19 · Vite · Tailwind CSS v4 · Three.js · aucune API payante. Guide complet : `../README.md`.

```
dressing-app/
├─ index.html · vite.config.js · package.json
├─ .github/workflows/deploy.yml        # test + build + GitHub Pages
├─ public/
│  ├─ manifest.webmanifest · sw.js      # PWA (installable, hors ligne)
│  ├─ icons/
│  └─ demo/                             # jeu de données de démonstration (copie de dressing-data)
└─ src/
   ├─ main.jsx                          # entrée autonome (PWA)
   ├─ index.js                          # API publique pour l'application centrale
   ├─ DressingModule.jsx                # composant racine encapsulable
   ├─ Shell.jsx                         # navigation (hash), en-tête, barre d'onglets mobile
   ├─ styles/theme.css                  # variables --dr-* (couleurs, typos, espacements)
   ├─ styles/index.css                  # Tailwind + correspondance avec theme.css
   ├─ styling/styling_skill.xml         # copie embarquée du référentiel (secours hors ligne)
   ├─ data/
   │  ├─ schema.js                      # schémas, listes de valeurs, normalisation
   │  ├─ operations.js                  # mutations pures sérialisables (fusion, rejeu hors ligne)
   │  ├─ DressingStore.jsx              # état React + actions métier
   │  ├─ idb.js                         # IndexedDB (images)
   │  └─ adapters/ githubSync.js · localAdapter.js · createAdapter.js
   ├─ services/
   │  ├─ stylingRules.js                # règles R0–R6 exécutables
   │  ├─ outfitEngine.js                # générateur local de tenues
   │  ├─ ai.js                          # orchestrateur IA : nouvelles tentatives, modèles de secours, fournisseur secondaire
   │  ├─ gemini.js · openaiCompat.js    # clients Gemini et OpenAI-compatibles (OpenRouter, Groq)
   │  ├─ prompts.js                     # tous les prompts
   │  ├─ weather.js                     # Open-Meteo + géocodage
   │  ├─ backgroundRemoval.js           # détourage local en étapes (source → masque → finition)
   │  ├─ stats.js · settings.js
   │  └─ logic.test.js
   ├─ three/ body.js · garments3d.js · textureLayout.js   # mannequin, patrons 3D de vêtements, projection des photos
   ├─ lib/ color.js · format.js · image.js
   ├─ components/                       # UI, canevas flat-lay, Mannequin3D (Three.js), RetouchEditor, sélecteurs, météo
   └─ views/                            # Dressing, Ajouter, Styliste, Studio, Calendrier, Statistiques, Essayage, Réglages
```

Commandes : `npm install` · `npm run dev` · `npm test` · `npm run build` · `npm run preview`.

Les données de démo (`public/demo/`) sont une copie de `dressing-data/` : elles ne servent qu'au mode démo et peuvent être supprimées une fois le stockage GitHub configuré.
