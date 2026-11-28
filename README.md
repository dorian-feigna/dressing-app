# dressing-app — PWA du module Dressing

React 19 · Vite · Tailwind CSS v4 · Three.js · aucune API payante. Guide complet : `../README.md`.

```
dressing-app/
├─ index.html · vite.config.js · package.json
├─ .github/workflows/deploy.yml        # test + build + GitHub Pages
├─ models-src/ homme.glb · femme.glb   # modèles 3D sources (CC BY 4.0, DNC44) — non publiés
├─ cloudflare-relay/worker.js         # relais d'import depuis un lien (à déployer sur Cloudflare, gratuit)
├─ scripts/prepare-bodies.mjs          # GLB → public/models/*.bin (pose, mesures) ; lancé avant chaque build
├─ public/
│  ├─ manifest.webmanifest · sw.js      # PWA (installable, hors ligne)
│  ├─ icons/
│  ├─ models/ homme.bin · femme.bin     # corps préparés (≈ 70 % plus légers que les GLB) + CREDITS.txt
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
   │  ├─ profile.js                     # profil : sexes, finitions, bornes de morphologie, normalisation
   │  ├─ formes.js                      # catalogue des formes de base 3D (aisances, longueurs, cols) + déduction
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
   ├─ three/
   │  ├─ bodyPrepare.js                 # préparation hors ligne : segmentation, proportions, pose (bras près du corps), repères
   │  ├─ bodyCodec.js                   # format binaire compact des corps
   │  ├─ body.js                        # exécution : chargement, morphologie, mesures pour les patrons
   │  ├─ polar.js                       # sections polaires du corps déformé (moule des vêtements)
   │  ├─ molded.js                      # vêtements moulés : hauts, bas, jupes, vestes, robes, cols, manches, poches
   │  ├─ garments3d.js · geometry.js    # assemblage + textures face / dos, chaussures et accessoires
   │  └─ textureLayout.js               # projection des photos face / dos
   ├─ lib/ color.js · format.js · image.js
   ├─ components/                       # UI, canevas flat-lay, Mannequin3D (Three.js), RetouchEditor (chargé à la demande), sélecteurs, météo
   └─ views/                            # Dressing (paquet principal) ; Ajouter, Styliste, Studio, Calendrier, Statistiques,
                                        # Essayage, Profil, Réglages chargés à la demande puis préchargés en arrière-plan
```

Commandes : `npm install` · `npm run dev` · `npm test` · `npm run build` (régénère d'abord les corps 3D) · `npm run models` · `npm run preview`.

Réglages de pose (écart bras / corps, écart des pieds) : constante `POSE` de `src/three/bodyPrepare.js`, puis `npm run models`.

Les données de démo (`public/demo/`) sont une copie de `dressing-data/` : elles ne servent qu'au mode démo et peuvent être supprimées une fois le stockage GitHub configuré.
