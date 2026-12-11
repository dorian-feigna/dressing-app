// État applicatif du module (contexte React). Toutes les écritures passent par dispatch(op) :
// application locale immédiate + persistance par l'adaptateur (GitHub, local ou celui de l'app centrale).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { applyOp } from './operations.js';
import { COLLECTIONS, nextId, normalizeDoc } from './schema.js';
import { createAdapter } from './adapters/createAdapter.js';
import { loadSettings, saveSettings, isAIReady } from '../services/settings.js';
import { analyzeGarment, classifyGarment } from '../services/ai.js';
import { completerStructure, structureIncomplete } from './taxonomie.js';
import bundledSkill from '../styling/styling_skill.xml?raw';
import { todayISO } from '../lib/format.js';

const Ctx = createContext(null);
const PROFIL_NETTOYE = 'dressing:profil-mannequin-fixe'; // nettoyage unique de profil.json (voir reload)
export const useDressing = () => useContext(Ctx);

export function DressingProvider({ adapter: externalAdapter, children }) {
  const [settings, setSettings] = useState(loadSettings);
  // L'adaptateur ne dépend QUE des réglages de stockage (changer la météo ne recharge rien)
  const storageKey = JSON.stringify([settings.storage, settings.github]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const adapter = useMemo(() => externalAdapter || createAdapter(settings), [externalAdapter, storageKey]);

  const [state, setState] = useState({
    status: 'loading', error: null, offline: false,
    ...Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, normalizeDoc(c)])),
    skillXml: bundledSkill,
  });
  const [pending, setPending] = useState(0);
  const [toasts, setToasts] = useState([]);
  // File d'analyse IA des fiches « a_analyser » (relance automatique quand l'IA redevient disponible)
  const [analysis, setAnalysis] = useState({ running: false, done: 0, total: 0, message: '' });
  const analysisRun = useRef(false);
  const [imgVersion, setImgVersion] = useState(0); // incrémenté après une retouche → rechargement des vignettes
  const stateRef = useRef(state);
  stateRef.current = state;
  const inflight = useRef(Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, 0])));
  const profilTimer = useRef(null);
  const profilPatch = useRef(null);
  const urlCache = useRef(new Map());

  // ------------------------------------------------------------------ notifications
  const notify = useCallback((message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);

  // ------------------------------------------------------------------ chargement
  const [syncing, setSyncing] = useState(false);
  const lastSync = useRef(0);
  const adopt = useCallback((data) => {
    setState((s) => ({
      ...s, status: 'ready', error: null, offline: data.offline,
      ...Object.fromEntries(Object.keys(COLLECTIONS).map((c) => [c, data[c] || normalizeDoc(c)])),
      skillXml: data.skillXml || bundledSkill,
    }));
    setPending(adapter.pendingCount());
    lastSync.current = Date.now();
  }, [adapter]);

  /** Vignettes : on relit chaque image (l'adaptateur retélécharge celles modifiées sur un autre appareil). */
  const refreshImages = useCallback(() => {
    const old = [...urlCache.current.values()];
    urlCache.current.clear();
    setImgVersion((v) => v + 1);
    setTimeout(() => old.forEach((u) => URL.revokeObjectURL(u)), 10000);
  }, []);

  const reload = useCallback(async () => {
    setState((s) => ({ ...s, status: s.status === 'ready' ? 'ready' : 'loading', error: null }));
    try {
      const data = await adapter.loadAll();
      adopt(data);
      // Nettoyage unique (mannequin fixe) : profil.json réécrit sans sexe ni morphologie ni coiffure/pilosité
      // (la normalisation les a déjà retirés en mémoire ; cette écriture les retire du fichier et du cache local).
      if (!data.offline && localStorage.getItem(PROFIL_NETTOYE) !== '1') {
        dispatch({ collection: 'profil', type: 'profil.set', payload: { patch: {} } })
          .then(() => localStorage.setItem(PROFIL_NETTOYE, '1')).catch(() => {});
      }
      if (data.offline) notify('Hors ligne : affichage du cache local. Les modifications seront synchronisées au retour du réseau.');
    } catch (e) {
      setState((s) => ({ ...s, status: 'error', error: e.message }));
    }
  }, [adapter, notify, adopt]);

  useEffect(() => {
    urlCache.current.forEach((u) => URL.revokeObjectURL(u));
    urlCache.current.clear();
    reload();
  }, [reload]);

  // Rejeu de la file d'attente au retour du réseau
  useEffect(() => {
    const onOnline = async () => {
      const { remaining, errors } = await adapter.flush();
      setPending(remaining);
      setState((s) => ({ ...s, offline: false }));
      errors.forEach((m) => notify(m, 'error'));
      if (!remaining) notify('Synchronisation terminée.');
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [adapter, notify]);

  // ------------------------------------------------------------------ écriture
  const dispatch = useCallback(async (op) => {
    setState((s) => ({ ...s, [op.collection]: applyOp(s[op.collection], op) }));
    inflight.current[op.collection]++;
    try {
      const res = await adapter.apply(op);
      // Si plus aucune écriture en vol sur la collection, on adopte la version fusionnée distante
      // (sauf profil avec une modification en attente : elle serait masquée jusqu'au prochain envoi)
      if (res?.doc && inflight.current[op.collection] === 1 && !(op.collection === 'profil' && profilPatch.current)) {
        setState((s) => ({ ...s, [op.collection]: res.doc }));
      }
      if (res?.queued) setState((s) => ({ ...s, offline: true }));
    } catch (e) {
      notify(`Échec de l'enregistrement : ${e.message}`, 'error');
      throw e;
    } finally {
      inflight.current[op.collection]--;
      setPending(adapter.pendingCount());
    }
  }, [adapter, notify]);

  // ------------------------------------------------------------------ images
  const getImageUrl = useCallback(async (path) => {
    if (!path) return null;
    const cache = urlCache.current;
    if (cache.has(path)) return cache.get(path);
    const blob = await adapter.getImageBlob(path);
    if (!blob) return null;
    const url = URL.createObjectURL(blob);
    cache.set(path, url);
    return url;
  }, [adapter]);

  // ------------------------------------------------------------------ actions métier
  const actions = useMemo(() => ({
    /**
     * Ajoute une pièce. extras.sourceBlob / extras.maskBlob : photo d'origine et masque de détourage,
     * conservés dans originals/ pour permettre une retouche ultérieure.
     */
    async addGarment(item, blob, extras = {}) {
      const url = URL.createObjectURL(blob);
      urlCache.current.set(item.image_path, url); // affichage immédiat, avant la fin de l'envoi
      const full = { ...item };
      const uploads = [[item.image_path, blob]];
      if (extras.sourceBlob && extras.maskBlob) {
        full.original_path = `./originals/${item.id}.jpg`;
        full.masque_path = `./originals/${item.id}_masque.png`;
        uploads.push([full.original_path, extras.sourceBlob], [full.masque_path, extras.maskBlob]);
      }
      if (extras.backBlob) {
        full.image_dos_path = `./images/${item.id}_dos.${extras.backExt || 'webp'}`;
        urlCache.current.set(full.image_dos_path, URL.createObjectURL(extras.backBlob));
        uploads.push([full.image_dos_path, extras.backBlob]);
      }
      for (const [path, b] of uploads) {
        adapter.putImage(path, b)
          .then(() => setPending(adapter.pendingCount()))
          .catch((e) => notify(`Fichier non envoyé (${path}) : ${e.message}`, 'error'));
      }
      await dispatch({ collection: 'dressing', type: 'garment.add', payload: { item: full } });
    },
    /** Ajoute ou remplace la photo du dos d'une pièce (habillage du dos en 3D). */
    async setBackImage(garment, blob, ext = 'webp') {
      const path = garment.image_dos_path || `./images/${garment.id}_dos.${ext}`;
      const old = urlCache.current.get(path);
      if (old) URL.revokeObjectURL(old);
      urlCache.current.set(path, URL.createObjectURL(blob));
      await adapter.putImage(path, blob);
      setImgVersion((v) => v + 1);
      if (!garment.image_dos_path) await dispatch({ collection: 'dressing', type: 'garment.update', payload: { id: garment.id, patch: { image_dos_path: path } } });
      setPending(adapter.pendingCount());
    },
    /** Remplace la découpe d'une pièce après retouche (et met à jour source + masque conservés). */
    async retouchGarment(garment, { blob, sourceBlob, maskBlob, hex }) {
      const old = urlCache.current.get(garment.image_path);
      if (old) URL.revokeObjectURL(old);
      urlCache.current.set(garment.image_path, URL.createObjectURL(blob));
      await adapter.putImage(garment.image_path, blob);
      const patch = {};
      if (sourceBlob && maskBlob) {
        const original = garment.original_path || `./originals/${garment.id}.jpg`;
        const masque = garment.masque_path || `./originals/${garment.id}_masque.png`;
        if (!garment.original_path) await adapter.putImage(original, sourceBlob);
        await adapter.putImage(masque, maskBlob);
        urlCache.current.delete(masque);
        Object.assign(patch, { original_path: original, masque_path: masque });
      }
      setImgVersion((v) => v + 1);
      await dispatch({ collection: 'dressing', type: 'garment.update', payload: { id: garment.id, patch: { ...patch, retouche_le: todayISO() } } });
      setPending(adapter.pendingCount());
      return hex;
    },
    updateGarment: (id, patch) => dispatch({ collection: 'dressing', type: 'garment.update', payload: { id, patch } }),

    /**
     * Suppression définitive : retrait des tenues (une tenue de moins de 2 pièces disparaît), fiche,
     * puis photos (face, dos, original, masque). Le journal garde la trace (« pièce supprimée »).
     */
    async deleteGarment(garment) {
      await dispatch({ collection: 'tenues', type: 'outfit.removeGarment', payload: { garmentId: garment.id } });
      await dispatch({ collection: 'dressing', type: 'garment.delete', payload: { id: garment.id } });
      const paths = [garment.image_path, garment.image_dos_path, garment.original_path, garment.masque_path].filter(Boolean);
      for (const path of paths) {
        const url = urlCache.current.get(path);
        if (url) { URL.revokeObjectURL(url); urlCache.current.delete(path); }
        try { await adapter.deleteImage?.(path); } catch (e) { notify(`Photo ${path} non supprimée : ${e.message}`, 'error'); }
      }
      setPending(adapter.pendingCount());
    },

    /** « J'ai lancé une machine » : compteurs de lavage remis à zéro. */
    washGarments: (ids, date = todayISO()) => ids.length && dispatch({ collection: 'dressing', type: 'garment.wash', payload: { ids, date } }),
    /**
     * Nouvelle photo pour une pièce existante (photo boutique choisie) : découpe, et photo d'origine + masque
     * si fournis (sinon les anciens sont retirés de la fiche, la retouche partira de la découpe). `patch` complète
     * la fiche (couleur, champs remis à zéro…). Usage, tenues et journal sont conservés (même identifiant).
     */
    async replaceGarmentPhoto(garment, { blob, ext, sourceBlob, maskBlob }, patch = {}) {
      const path = garment.image_path?.endsWith(`.${ext}`) ? garment.image_path : `./images/${garment.id}.${ext}`;
      const old = urlCache.current.get(path);
      if (old) URL.revokeObjectURL(old);
      urlCache.current.set(path, URL.createObjectURL(blob));
      await adapter.putImage(path, blob);
      if (garment.image_path && garment.image_path !== path) {
        try { await adapter.deleteImage?.(garment.image_path); } catch { /* ancien fichier laissé en place */ }
      }
      const files = { image_path: path };
      if (sourceBlob && maskBlob) {
        const original = garment.original_path || `./originals/${garment.id}.jpg`;
        const masque = garment.masque_path || `./originals/${garment.id}_masque.png`;
        await adapter.putImage(original, sourceBlob);
        await adapter.putImage(masque, maskBlob);
        urlCache.current.delete(original); urlCache.current.delete(masque);
        Object.assign(files, { original_path: original, masque_path: masque });
      } else {
        for (const p of [garment.original_path, garment.masque_path].filter(Boolean)) {
          urlCache.current.delete(p);
          try { await adapter.deleteImage?.(p); } catch { /* ancien fichier laissé en place */ }
        }
        Object.assign(files, { original_path: null, masque_path: null });
      }
      setImgVersion((v) => v + 1);
      await dispatch({ collection: 'dressing', type: 'garment.update', payload: { id: garment.id, patch: { ...patch, ...files } } });
      setPending(adapter.pendingCount());
    },
    /** Remplace une image existante (même chemin) : affichage immédiat puis envoi au dépôt. */
    async replaceImage(path, blob) {
      const old = urlCache.current.get(path);
      if (old) URL.revokeObjectURL(old);
      urlCache.current.set(path, URL.createObjectURL(blob));
      setImgVersion((v) => v + 1);
      await adapter.putImage(path, blob);
      setPending(adapter.pendingCount());
    },
    nextGarmentId: () => nextId('vet', stateRef.current.dressing.vetements),

    async saveOutfit(outfit) {
      const item = { favori: false, canvas: null, justification: '', occasion: '', source: 'manuel', ...outfit };
      if (!item.id) item.id = nextId('ten', stateRef.current.tenues.tenues);
      if (!item.date_creation) item.date_creation = todayISO();
      await dispatch({ collection: 'tenues', type: 'outfit.upsert', payload: { item } });
      return item;
    },
    /**
     * Met à jour le profil. Affichage immédiat ; écriture regroupée 1 s après la dernière modification
     * (le sélecteur de couleur libre ne déclenche pas un commit GitHub par mouvement).
     */
    updateProfil(patch) {
      profilPatch.current = { ...(profilPatch.current || {}), ...patch };
      setState((s) => ({ ...s, profil: applyOp(s.profil, { collection: 'profil', type: 'profil.set', payload: { patch } }) }));
      clearTimeout(profilTimer.current);
      profilTimer.current = setTimeout(() => {
        const p = profilPatch.current;
        profilPatch.current = null;
        if (p) dispatch({ collection: 'profil', type: 'profil.set', payload: { patch: p } }).catch(() => {});
      }, 1000);
    },

    deleteOutfit: (id) => dispatch({ collection: 'tenues', type: 'outfit.delete', payload: { id } }),

    /**
     * Enregistre l'entrée du journal pour une date et ajuste nb_ports / dernier_port :
     * seules les pièces qui ENTRENT ou SORTENT du statut « porté » pour cette date sont modifiées.
     */
    async setJournalEntry(entry) {
      const entrees = stateRef.current.journal.entrees;
      const prev = entrees.find((e) => e.date === entry.date);
      const before = prev?.statut === 'porte' ? prev.vetements : [];
      const after = entry.statut === 'porte' ? entry.vetements : [];
      const added = after.filter((id) => !before.includes(id));
      const removed = before.filter((id) => !after.includes(id));
      await dispatch({ collection: 'journal', type: 'journal.set', payload: { entry } });
      await wear(added, removed, entry.date, [...entrees.filter((e) => e.date !== entry.date), entry]);
    },
    async deleteJournalEntry(date) {
      const entrees = stateRef.current.journal.entrees;
      const prev = entrees.find((e) => e.date === date);
      await dispatch({ collection: 'journal', type: 'journal.delete', payload: { date } });
      if (prev?.statut === 'porte') await wear([], prev.vetements, date, entrees.filter((e) => e.date !== date));
    },
  }), [adapter, dispatch, notify]);

  async function wear(added, removed, date, journalAfter) {
    if (added.length) await dispatch({ collection: 'dressing', type: 'garment.wear', payload: { ids: added, date, delta: 1 } });
    if (removed.length) {
      const recalc = {};
      for (const id of removed) {
        const last = journalAfter.filter((e) => e.statut === 'porte' && e.vetements.includes(id)).map((e) => e.date).sort().pop();
        recalc[id] = last ?? null;
      }
      await dispatch({ collection: 'dressing', type: 'garment.wear', payload: { ids: removed, date, delta: -1, recalc } });
    }
  }

  /**
   * Analyse séquentielle des fiches marquées a_analyser (4 s entre deux appels pour ménager les quotas).
   * S'arrête à la première indisponibilité de l'IA : la file sera reprise au prochain lancement.
   */
  const analyzePending = useCallback(async ({ silent = false } = {}) => {
    if (analysisRun.current || !isAIReady(settings)) return;
    const queue = stateRef.current.dressing.vetements.filter((g) => g.a_analyser && !g.archive);
    if (!queue.length) return;
    analysisRun.current = true;
    setAnalysis({ running: true, done: 0, total: queue.length, message: '' });
    let done = 0;
    try {
      for (const g of queue) {
        const url = await getImageUrl(g.image_path);
        if (!url) continue;
        const blob = await (await fetch(url)).blob();
        const { patch } = await analyzeGarment(settings, blob, { onStatus: (m) => setAnalysis((a) => ({ ...a, message: m })) });
        // On ne remplace que les champs vides ou par défaut : une saisie manuelle n'est jamais écrasée
        const current = stateRef.current.dressing.vetements.find((x) => x.id === g.id) || g;
        // Les champs saisis à la main (liste champs_saisis, enregistrée à l'ajout) ne sont jamais écrasés
        const locked = new Set(current.champs_saisis || []);
        const merged = Object.fromEntries(Object.entries(patch).filter(([k]) => !locked.has(k)));
        await dispatch({ collection: 'dressing', type: 'garment.update', payload: { id: g.id, patch: { ...merged, a_analyser: false, champs_saisis: undefined } } });
        done++;
        setAnalysis((a) => ({ ...a, done, message: '' }));
        await new Promise((r) => setTimeout(r, 4000));
      }
      if (!silent || done) notify(`${done} fiche(s) complétée(s) par l'IA.`);
    } catch (e) {
      if (!silent) notify(`${e.message} Les fiches restantes seront analysées plus tard.`, 'error');
    } finally {
      analysisRun.current = false;
      setAnalysis({ running: false, done: 0, total: 0, message: '' });
    }
  }, [settings, getImageUrl, dispatch, notify]);

  /**
   * « Analyser et classifier le dressing » : pièces dont la sous-catégorie ou la structure est incomplète
   * (archivées comprises). Image réduite à 512 px JPEG 0,75 et métadonnées (nom, catégorie, matière, motif) envoyées
   * à Gemini (modèle des Réglages puis secours). Seuls les champs vides sont complétés (completerStructure).
   * Enregistrement par paquets de 10 fiches (une écriture localStorage + GitHub chacun) : une interruption ne perd
   * que le paquet en cours. Arrêt à la première indisponibilité de l'IA ; relancer reprend là où il s'est arrêté.
   */
  const classifyAll = useCallback(async ({ signal } = {}) => {
    if (analysisRun.current) return;
    if (!isAIReady(settings)) { notify('Ajoute une clé Gemini dans les Réglages pour classifier le dressing.', 'error'); return; }
    const queue = stateRef.current.dressing.vetements.filter(structureIncomplete);
    if (!queue.length) { notify('Toutes les pièces sont déjà classées.'); return; }
    analysisRun.current = true;
    setAnalysis({ running: true, done: 0, total: queue.length, message: '' });
    let patches = {}, done = 0, classees = 0;
    const echecs = [];
    const save = async () => {
      const ids = Object.keys(patches);
      if (!ids.length) return;
      const batch = patches;
      patches = {};
      await dispatch({ collection: 'dressing', type: 'garment.patchMany', payload: { patches: batch, ids } });
    };
    try {
      for (const g of queue) {
        if (signal?.aborted) break;
        try {
          const url = await getImageUrl(g.image_path);
          if (!url) throw new Error('image introuvable');
          const blob = await (await fetch(url)).blob();
          const meta = { nom: g.nom, categorie: g.categorie, matiere: g.matiere, motif: g.motif };
          const { patch } = await classifyGarment(settings, blob, meta, { signal, onStatus: (m) => setAnalysis((a) => ({ ...a, message: m })) });
          const current = stateRef.current.dressing.vetements.find((x) => x.id === g.id) || g;
          patches[g.id] = completerStructure(current, patch);
          classees++;
        } catch (e) {
          if (signal?.aborted) break;
          echecs.push(`${g.nom || g.id} : ${e.message}`);
          if (e.status === 503) break; // IA indisponible (quota, surcharge) : reprise au prochain lancement
        }
        done++;
        setAnalysis((a) => ({ ...a, done, message: '' }));
        if (Object.keys(patches).length >= 10) await save();
        if (done < queue.length && !signal?.aborted) await new Promise((r) => setTimeout(r, 4000)); // ménage les quotas
      }
      await save();
      const reste = queue.length - classees;
      notify(`${classees} pièce(s) classée(s)${reste ? `, ${reste} restante(s) — relance pour reprendre` : ''}.${echecs.length ? ` ${echecs[echecs.length - 1]}` : ''}`, echecs.length ? 'error' : 'info');
    } catch (e) {
      notify(`Classification interrompue : ${e.message}`, 'error');
    } finally {
      analysisRun.current = false;
      setAnalysis({ running: false, done: 0, total: 0, message: '' });
    }
  }, [settings, getImageUrl, dispatch, notify]);

  // Relance automatique, une fois par session, quelques secondes après le chargement
  const autoAnalysisDone = useRef(false);
  useEffect(() => {
    if (state.status !== 'ready' || autoAnalysisDone.current || !isAIReady(settings) || !settings.gemini.autoAnalyze) return undefined;
    autoAnalysisDone.current = true;
    const t = setTimeout(() => analyzePending({ silent: true }), 6000);
    return () => clearTimeout(t);
  }, [state.status, settings, analyzePending]);

  const updateSettings = useCallback((next) => {
    saveSettings(next);
    setSettings(next);
  }, []);

  const flush = useCallback(async () => {
    const { remaining, errors } = await adapter.flush();
    setPending(remaining);
    errors.forEach((m) => notify(m, 'error'));
    return remaining;
  }, [adapter, notify]);

  /**
   * Synchronisation (bouton de l'en-tête, retour au premier plan) : envoie la file d'attente, relit le dépôt,
   * puis rafraîchit les vignettes. En cas d'échec, les données affichées sont conservées.
   * silent : pas de message de réussite (synchronisation automatique).
   */
  const syncRun = useRef(false);
  const sync = useCallback(async ({ silent = false } = {}) => {
    if (syncRun.current || stateRef.current.status !== 'ready') return;
    if (Object.values(inflight.current).some((n) => n > 0) || profilPatch.current) return; // écriture en cours
    syncRun.current = true;
    setSyncing(true);
    try {
      if (adapter.pendingCount()) {
        const { errors } = await adapter.flush();
        errors.forEach((m) => notify(m, 'error'));
      }
      const data = await adapter.loadAll();
      adopt(data);
      refreshImages();
      if (silent) return;
      if (adapter.kind === 'local') notify('Démo locale : ces données ne sont que sur cet appareil. Connecte le dépôt GitHub (Réglages) pour retrouver le même dressing partout.', 'error');
      else if (data.offline) notify('Hors ligne : affichage du cache local. Nouvel essai au retour du réseau.', 'error');
      else {
        const left = adapter.pendingCount();
        notify(left ? `Synchronisé, sauf ${left} élément(s) en attente.` : `Synchronisé · ${data.dressing?.vetements?.length ?? 0} pièce(s).`);
      }
    } catch (e) {
      if (!silent) notify(`Synchronisation impossible : ${e.message}`, 'error');
    } finally {
      syncRun.current = false;
      setSyncing(false);
    }
  }, [adapter, adopt, refreshImages, notify]);

  // Retour au premier plan (autre appareil utilisé entre-temps) : synchronisation discrète, au plus toutes les 30 s
  useEffect(() => {
    if (adapter.kind === 'local') return undefined;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSync.current > 30000) sync({ silent: true });
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [adapter, sync]);

  const value = useMemo(() => ({
    ...state,
    garments: state.dressing.vetements,
    outfits: state.tenues.tenues,
    entries: state.journal.entrees,
    profil: state.profil.profil,
    garmentsById: Object.fromEntries(state.dressing.vetements.map((g) => [g.id, g])),
    pending, toasts, settings, adapter, analysis, imgVersion, syncing,
    reload, flush, sync, notify, getImageUrl, updateSettings, dispatch, analyzePending, classifyAll,
    ...actions,
  }), [state, pending, toasts, settings, adapter, analysis, imgVersion, syncing, reload, flush, sync, notify, getImageUrl, updateSettings, dispatch, analyzePending, classifyAll, actions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** URL d'objet d'une image du dépôt (chargée à la demande, mise en cache IndexedDB par l'adaptateur). */
export function useImageUrl(path) {
  const { getImageUrl, imgVersion } = useDressing();
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    getImageUrl(path).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => { alive = false; };
  }, [path, getImageUrl, imgVersion]);
  return url;
}

export { COLLECTIONS };
