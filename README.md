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
   │  ├─ profile.js                     # profil : colorimétrie + couleurs du mannequin, normalisation (mannequin unique et fixe)
   │  ├─ avatar.js                      # couleurs du mannequin : carnation, cheveux, yeux (null = couleurs de la référence)
   │  ├─ formes.js                      # catalogue des formes de base (longueurs, cols, manches) + déduction
   │  ├─ details3d.js                   # détails de construction : longueur, col, fermeture, poignets
   │  ├─ duplicate.js                   # duplication d'une pièce dans un autre coloris (structure copiée, usage à zéro)
   │  ├─ operations.js                  # mutations pures sérialisables (fusion, rejeu hors ligne)
   │  ├─ DressingStore.jsx              # état React + actions métier
   │  ├─ idb.js                         # IndexedDB (images)
   │  └─ adapters/ githubSync.js (images revalidées par empreinte Git) · localAdapter.js · createAdapter.js
   ├─ services/
   │  ├─ colorimetry.js                 # 12 saisons, palettes, CIEDE2000 (local, sans IA)
   │  ├─ laundry.js                     # panier à linge : seuils de lavage, exceptions (règle R8)
   │  ├─ productImport.js               # import depuis un lien : relais, JSON-LD / OpenGraph, fiche
   │  ├─ shops/uniqlo.js · shops/uniqloHistory.js # UNIQLO : fiche produit ; historique d'achats → import groupé (favori)
   │  ├─ shops/uniqloPhotos.js          # UNIQLO : photos candidates d'un coloris (à plat, produit, portée, autres coloris)
   │  ├─ stylingRules.js                # règles R0–R7 exécutables (R7 = colorimétrie ; R8 = pièces au sale, filtrées en amont)
   │  ├─ outfitEngine.js                # générateur local de tenues
   │  ├─ ai.js                          # orchestrateur IA : nouvelles tentatives, modèles de secours, fournisseur secondaire
   │  ├─ gemini.js · openaiCompat.js    # clients Gemini et OpenAI-compatibles (OpenRouter, Groq)
   │  ├─ prompts.js                     # tous les prompts
   │  ├─ weather.js                     # Open-Meteo + géocodage
   │  ├─ backgroundRemoval.js           # détourage local en étapes (source → masque → finition carrée centrée)
   │  ├─ deviceLink.js                  # « Connecter un autre appareil » : configuration transmise par QR code / lien
   │  ├─ enhance.js                     # « Embellir avec Gemini » : prompt boutique, contrôle couleur (CIEDE2000), retour par partage
   │  ├─ stats.js · settings.js
   │  └─ logic.test.js
   ├─ engine/
   │  ├─ landmarks.js                   # repères anatomiques de la figurine homme (grille 160 × 240)
   │  ├─ pixelArtEngine.js              # décodage RLE, rampes 4 tons (OKLab), motifs, sel-out
   │  ├─ pixelPatterns.js               # fiche → patron (catalogue), couches, chargement paresseux des patrons
   │  ├─ figure.js                      # pile de calques (ombre → cheveux → corps → chaussures → bas → … → accessoires)
   │  ├─ sprites/                       # patrons indexés RLE générés par l'atelier (non versionnés, régénérés avant dev/test/build)
   │  ├─ mannequinLoader.js             # mannequin de référence (assets/mannequin_reference.png) : découpe native Face/Dos, détourage doux, recoloriage ciblé
   │  └─ fabric.js                      # famille de tissu (texture de maille)
   ├─ lib/ qr.js (encodeur QR code minimal, vérifié par décodage) · color.js · format.js · image.js (trimAndCenterCutout) · cutoutRecolor.js (nouveau coloris, OKLab) · recolor.js
   │      personDetect.js (personne sur une photo produit : zone de peau étroite en haut de l'image)
   ├─ components/                       # UI, canevas flat-lay, PixelMannequin, AvatarControls, RetouchEditor (chargé à la demande),
                                        # CenterEditor (recentrage), BatchImport (import groupé), PhotoPicker (choix de la photo boutique),
                                        # DuplicateColorSheet, DeviceLinkSheet (QR de connexion), EnhanceLauncher / EnhanceReview
                                        # (retouche par l'app Gemini), sélecteurs, météo
   └─ views/                            # Dressing (paquet principal) ; Ajouter, Styliste, Studio, Calendrier, Statistiques,
                                        # Essayage, Profil, Réglages, Connexion (#/connexion), Retouche Gemini (#/embellir)
                                        # chargés à la demande puis préchargés
```

Commandes : `npm install` · `npm run dev` · `npm test` · `npm run build` · `npm run preview` · `npm run atelier` (régénère les patrons pixel art).

Navigation : 4 onglets — Dressing (filtres, scan, ajout, attributs structurels), Profil (colorimétrie et couleurs
du mannequin, aperçu en direct), Essayage (mannequin + Styliste IA + Studio + photoréaliste), Calendrier (Mois / Semaine /
3 jours, écran fixe sans défilement, météo Open-Meteo). Statistiques et Réglages : icônes de l'en-tête.

Plusieurs appareils : le dépôt GitHub privé est la seule source de données ; le token reste propre à chaque appareil.
Pour relier un téléphone : Réglages › Stockage › « Connecter un autre appareil » sur l'appareil configuré, puis scanner
le QR code. Chaque appareil relit le dépôt à l'ouverture, au retour au premier plan (au plus toutes les 30 s) et sur le
bouton de synchronisation de l'en-tête ; une image modifiée ailleurs (empreinte différente) est retéléchargée.
Un appareil resté en « Démo locale » affiche un bandeau : ses données ne sont que sur lui.

Embellir avec Gemini (0 €, sans API) : la fiche envoie la photo brute et un prompt « boutique en ligne » à l'app Gemini
du téléphone (menu de partage ; prompt aussi copié). L'image retouchée revient par Partager › Garde-robe (share_target
POST → `public/sw.js` → `#/embellir`) ou par import. Garde-robe la détoure, compare sa couleur à celle de la fiche
(ΔE CIEDE2000 : < 3 fidèle, 3–6 visible, ≥ 6 important) et laisse choisir : retouche, retouche recolorée à la couleur
d'origine (`cutoutRecolor.js`) ou photo actuelle. La photo brute est conservée (`photo_brute_path`).

Mannequin pixel art : le corps (Face/Dos) et la chevelure par défaut sont décalqués du mannequin de référence
(`python3 scripts/atelier/decal.py mannequin.jpg` → `scripts/atelier/decals.js`) ; le crâne sous les cheveux et tous
les vêtements sont dessinés par l'atelier `scripts/atelier/` sur ses proportions (formes organiques en champs de distance
→ pixels indexés 0–5 → RLE) dans `src/engine/sprites/`. Pour retoucher un vêtement : modifier `scripts/atelier/garments.js`
(ou `body.js`), puis `npm run atelier` (ou `node scripts/atelier/build.mjs haut-blazer`). Repères anatomiques :
`src/engine/landmarks.js`. Règles anti-chevauchement (pieds sous la chaussure, tête devant le col, orientation) :
`src/engine/figure.js`. Icônes PWA : générées depuis le logo par `scripts/icons.mjs` (avant dev et build).

Les données de démo (`public/demo/`) sont une copie de `dressing-data/` : elles ne servent qu'au mode démo et peuvent être supprimées une fois le stockage GitHub configuré.
