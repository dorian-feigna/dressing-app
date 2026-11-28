// Import depuis le lien d'une boutique : lecture de la page via le relais, choix des photos face / dos.

import { useEffect, useMemo, useState } from 'react';
import { importProduct } from '../services/productImport.js';
import { formatEUR } from '../lib/format.js';
import { Button, Spinner, cx } from './ui.jsx';

/**
 * @param relay     réglages du relais { url, key }
 * @param initialUrl lien reçu par partage (Android) ou saisi
 * @param onPick    ({ front: Blob, back: Blob|null, fields, touched }) → suite du parcours d'ajout
 */
export function LinkImport({ relay, initialUrl = '', onPick, onCancel, onOpenSettings }) {
  const [url, setUrl] = useState(initialUrl);
  const [state, setState] = useState({ loading: false, status: '', error: '' });
  const [data, setData] = useState(null); // { product, photos[{url, blob}], fields, touched }
  const [front, setFront] = useState(0);
  const [back, setBack] = useState(null);
  const thumbs = useMemo(() => (data?.photos || []).map((p) => URL.createObjectURL(p.blob)), [data]);
  useEffect(() => () => thumbs.forEach((u) => URL.revokeObjectURL(u)), [thumbs]);
  useEffect(() => { if (initialUrl && relay?.url) read(initialUrl); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function read(target = url) {
    if (!/^https?:\/\//i.test(target.trim())) { setState({ loading: false, status: '', error: 'Colle un lien complet (https://…).' }); return; }
    setState({ loading: true, status: '', error: '' });
    setData(null); setFront(0); setBack(null);
    try {
      const out = await importProduct(relay, target.trim(), { onStatus: (status) => setState((s) => ({ ...s, status })) });
      setData(out);
      setState({ loading: false, status: '', error: '' });
    } catch (e) {
      setState({ loading: false, status: '', error: e.message });
    }
  }

  if (!relay?.url || !relay?.key) {
    return (
      <div className="dr-card dr-fade space-y-3 p-5">
        <p className="text-[14px] font-medium">Relais d’import à configurer (une seule fois, gratuit)</p>
        <p className="text-[13px] text-muted">Les boutiques en ligne ne laissent pas une application web lire leurs pages directement. Un petit relais Cloudflare gratuit s’en charge : le guide pas à pas est dans le README, section « Import depuis un lien ».</p>
        <div className="flex gap-2">
          <Button onClick={onOpenSettings}>Ouvrir les réglages</Button>
          <Button variant="secondary" onClick={onCancel}>Retour</Button>
        </div>
      </div>
    );
  }

  const p = data?.product;
  return (
    <div className="dr-fade space-y-5">
      <div className="dr-card p-5">
        <label className="mb-2 block text-[13px] font-medium" htmlFor="dr-lien">Lien de l’article</label>
        <div className="flex gap-2">
          <input id="dr-lien" className="dr-input flex-1" inputMode="url" autoCapitalize="none" placeholder="https://boutique.fr/produit/…" value={url}
            onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && read()} />
          <Button onClick={() => read()} disabled={state.loading || !url}>{state.loading && <Spinner />} Lire</Button>
        </div>
        {state.loading && state.status && <p className="mt-2 text-[12px] text-muted">{state.status}</p>}
        {state.error && <p className="mt-2 text-[13px] text-bad">{state.error}</p>}
      </div>

      {p && (
        <div className="dr-card p-5">
          <div className="mb-4">
            <div className="text-[15px] font-semibold">{data.fields.nom || p.nom}</div>
            <div className="text-[13px] text-muted">
              {[data.fields.marque, data.fields.prix_achat ? formatEUR(data.fields.prix_achat, 2) : p.prix ? `${p.prix} ${p.devise}` : null, data.fields.sous_categorie, data.fields.matiere, data.fields.couleur_principale].filter(Boolean).join(' · ')}
            </div>
          </div>
          <p className="mb-3 text-[12px] text-muted">Choisis la photo de face (de préférence la pièce seule, à plat ou sur fond uni), puis éventuellement celle du dos.</p>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
            {thumbs.map((src, i) => (
              <div key={src} className={cx('overflow-hidden rounded-dr-md border', front === i ? 'border-ink ring-1 ring-ink' : back === i ? 'border-accent ring-1 ring-accent' : 'border-line')}>
                <img src={src} alt="" className="aspect-[4/5] w-full bg-surface-2 object-contain" />
                <div className="flex text-[11px]">
                  <button type="button" className={cx('flex-1 py-1.5', front === i ? 'bg-ink text-surface' : 'hover:bg-surface-2')} onClick={() => { setFront(i); if (back === i) setBack(null); }}>Face</button>
                  <button type="button" className={cx('flex-1 border-l border-line py-1.5', back === i ? 'bg-accent text-surface' : 'hover:bg-surface-2')} disabled={front === i} onClick={() => setBack(back === i ? null : i)}>Dos</button>
                </div>
              </div>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button variant="secondary" onClick={onCancel}>Annuler</Button>
            <Button onClick={() => onPick({ front: data.photos[front].blob, back: back != null ? data.photos[back].blob : null, fields: data.fields, touched: data.touched })}>
              Continuer : détourage et fiche
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
