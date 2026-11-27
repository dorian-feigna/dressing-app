// État applicatif du module (contexte React). Toutes les écritures passent par dispatch(op) :
// application locale immédiate + persistance par l'adaptateur (GitHub, local ou celui de l'app centrale).

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { applyOp } from './operations.js';
import { COLLECTIONS, nextId, normalizeDoc } from './schema.js';
import { createAdapter } from './adapters/createAdapter.js';
import { loadSettings, saveSettings } from '../services/settings.js';
import bundledSkill from '../styling/styling_skill.xml?raw';
import { todayISO } from '../lib/format.js';

const Ctx = createContext(null);
export const useDressing = () => useContext(Ctx);

export function DressingProvider({ adapter: externalAdapter, children }) {
  const [settings, setSettings] = useState(loadSettings);
  // L'adaptateur ne dépend QUE des réglages de stockage (changer la morphologie ou la météo ne recharge rien)
  const storageKey = JSON.stringify([settings.storage, settings.github]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const adapter = useMemo(() => externalAdapter || createAdapter(settings), [externalAdapter, storageKey]);

  const [state, setState] = useState({
    status: 'loading', error: null, offline: false,
    dressing: normalizeDoc('dressing'), tenues: normalizeDoc('tenues'), journal: normalizeDoc('journal'),
    skillXml: bundledSkill,
  });
  const [pending, setPending] = useState(0);
  const [toasts, setToasts] = useState([]);
  const stateRef = useRef(state);
  stateRef.current = state;
  const inflight = useRef({ dressing: 0, tenues: 0, journal: 0 });
  const urlCache = useRef(new Map());

  // ------------------------------------------------------------------ notifications
  const notify = useCallback((message, tone = 'info') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, message, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);

  // ------------------------------------------------------------------ chargement
  const reload = useCallback(async () => {
    setState((s) => ({ ...s, status: s.status === 'ready' ? 'ready' : 'loading', error: null }));
    try {
      const data = await adapter.loadAll();
      setState((s) => ({
        ...s, status: 'ready', offline: data.offline,
        dressing: data.dressing, tenues: data.tenues, journal: data.journal,
        skillXml: data.skillXml || bundledSkill,
      }));
      setPending(adapter.pendingCount());
      if (data.offline) notify('Hors ligne : affichage du cache local. Les modifications seront synchronisées au retour du réseau.');
    } catch (e) {
      setState((s) => ({ ...s, status: 'error', error: e.message }));
    }
  }, [adapter, notify]);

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
      if (res?.doc && inflight.current[op.collection] === 1) {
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
    async addGarment(item, blob) {
      const url = URL.createObjectURL(blob);
      urlCache.current.set(item.image_path, url); // affichage immédiat, avant la fin de l'envoi
      adapter.putImage(item.image_path, blob)
        .then(() => setPending(adapter.pendingCount()))
        .catch((e) => notify(`Image non envoyée : ${e.message}`, 'error'));
      await dispatch({ collection: 'dressing', type: 'garment.add', payload: { item } });
    },
    updateGarment: (id, patch) => dispatch({ collection: 'dressing', type: 'garment.update', payload: { id, patch } }),
    async replaceImage(path, blob) {
      const old = urlCache.current.get(path);
      if (old) URL.revokeObjectURL(old);
      urlCache.current.set(path, URL.createObjectURL(blob));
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

  const value = useMemo(() => ({
    ...state,
    garments: state.dressing.vetements,
    outfits: state.tenues.tenues,
    entries: state.journal.entrees,
    garmentsById: Object.fromEntries(state.dressing.vetements.map((g) => [g.id, g])),
    pending, toasts, settings, adapter,
    reload, flush, notify, getImageUrl, updateSettings, dispatch,
    ...actions,
  }), [state, pending, toasts, settings, adapter, reload, flush, notify, getImageUrl, updateSettings, dispatch, actions]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** URL d'objet d'une image du dépôt (chargée à la demande, mise en cache IndexedDB par l'adaptateur). */
export function useImageUrl(path) {
  const { getImageUrl } = useDressing();
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    getImageUrl(path).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => { alive = false; };
  }, [path, getImageUrl]);
  return url;
}

export { COLLECTIONS };
