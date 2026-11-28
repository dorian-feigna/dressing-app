# dressing-app — PWA du module Dressing

React 19 · Vite · Tailwind CSS v4 · Canvas 2D (pixel art) · aucune API payante. Guide complet : `../README.md`.

```
dressing-app/
├─ index.html · vite.config.js · package.json
├─ .github/workflows/deploy.yml        # test + build + GitHub Pages
├─ cloudflare-relay/worker.js         # relais d'import depuis un lien (à déployer sur Cloudflare, gratuit)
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
   │  ├─ profile.js                     # profil : sexes, bornes de morphologie, avatar, normalisation
   │  ├─ avatar.js                      # avatar pixel art : carnation, cheveux, pilosité, yeux (relié à la colorimétrie)
   │  ├─ formes.js                      # catalogue des formes de base (longueurs, cols, manches) + déduction
   │  ├─ details3d.js                   # détails de construction : longueur, col, fermeture, poignets
   │  ├─ operations.js                  # mutations pures sérialisables (fusion, rejeu hors ligne)
   │  ├─ DressingStore.jsx              # état React + actions métier
   │  ├─ idb.js                         # IndexedDB (images)
   │  └─ adapters/ githubSync.js · localAdapter.js · createAdapter.js
   ├─ services/
   │  ├─ colorimetry.js                 # 12 saisons, palettes, CIEDE2000 (local, sans IA)
   │  ├─ laundry.js                     # panier à linge : seuils de lavage, exceptions (règle R8)
   │  ├─ productImport.js               # import depuis un lien : relais, JSON-LD / OpenGraph, fiche
   │  ├─ stylingRules.js                # règles R0–R7 exécutables (R7 = colorimétrie ; R8 = pièces au sale, filtrées en amont)
   │  ├─ outfitEngine.js                # générateur local de tenues
   │  ├─ ai.js                          # orchestrateur IA : nouvelles tentatives, modèles de secours, fournisseur secondaire
   │  ├─ gemini.js · openaiCompat.js    # clients Gemini et OpenAI-compatibles (OpenRouter, Groq)
   │  ├─ prompts.js                     # tous les prompts
   │  ├─ weather.js                     # Open-Meteo + géocodage
   │  ├─ backgroundRemoval.js           # détourage local en étapes (source → masque → finition)
   │  ├─ stats.js · settings.js
   │  └─ logic.test.js
   ├─ engine/
   │  ├─ pixelArtEngine.js              # grille 128 × 192, calques, ombrage, fusion code_hex, motifs, palette de peau
   │  ├─ pixelPatterns.js               # gabarit de corps, cheveux, patrons Face / Dos (hauts, vestes, bas, chaussures, accessoires)
   │  ├─ figure.js                      # pile de calques (fond → cheveux → corps → bas → … → accessoires)
   │  └─ fabric.js                      # famille de tissu (texture de maille)
   ├─ lib/ color.js · format.js · image.js
   ├─ components/                       # UI, canevas flat-lay, PixelMannequin, AvatarControls, RetouchEditor (chargé à la demande), sélecteurs, météo
   └─ views/                            # Dressing (paquet principal) ; Ajouter, Styliste, Studio, Calendrier, Statistiques,
                                        # Essayage, Profil, Réglages chargés à la demande puis préchargés en arrière-plan
```

Commandes : `npm install` · `npm run dev` · `npm test` · `npm run build` · `npm run preview`.

Proportions de la figurine (repères en pixels) : `makeFrame` de `src/engine/pixelPatterns.js`.

Les données de démo (`public/demo/`) sont une copie de `dressing-data/` : elles ne servent qu'au mode démo et peuvent être supprimées une fois le stockage GitHub configuré.
