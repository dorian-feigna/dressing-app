// Import de plusieurs pièces d'un coup.
//  • Historique d'achats UNIQLO : le favori « Envoyer vers Garde-robe », cliqué sur la page
//    Mon compte › Historique des achats › Produits, ouvre l'app avec la liste (#/ajouter?lot=…).
//  • Liens collés (un par ligne, toute boutique) : chaque page est lue comme un import depuis un lien.
// Avant l'import : pièces déjà présentes, hors dressing (pochon, sous-vêtements) et doublons décochés.
// Pour chaque pièce cochée, à la suite : photo à plat du coloris acheté (via le relais) → détourage local →
// fiche pré-remplie (nom, catégorie, matière, couleur, taille, date d'achat, lien, prix affiché aujourd'hui)
// → enregistrement ; l'analyse IA (col, ourlet, fermeture…) suit en file d'attente, sans écraser ces champs.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { newGarment, sanitizeGarment } from '../data/schema.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { todayISO } from '../lib/format.js';
import { encodeMask, encodeSource, processGarmentPhoto } from '../services/backgroundRemoval.js';
import { importProduct, productToGarment, relayFetch } from '../services/productImport.js';
import { findPrice, priceApiUrl } from '../services/shops/uniqlo.js';
import { bookmarkletCode, decodeLot, preselect, productCode } from '../services/shops/uniqloHistory.js';
import { isAIReady } from '../services/settings.js';
import { Button, Spinner, cx } from './ui.jsx';
import { IconCheck, IconCopy } from './Icons.jsx';

const STATUT = {
  nouveau: { label: 'Nouveau', cls: 'bg-accent-soft text-accent' },
  deja: { label: 'Déjà dans le dressing', cls: 'bg-surface-2 text-muted' },
  horsDressing: { label: 'Hors dressing', cls: 'bg-surface-2 text-muted' },
  doublon: { label: 'Doublon possible', cls: 'bg-warn-soft text-warn' },
};

/** Identifiant suivant (vet_022 → vet_023) sans attendre le rafraîchissement de l'état. */
const bump = (id, n) => id.replace(/(\d+)$/, (d) => String(Number(d) + n).padStart(d.length, '0'));

export function BatchImport({ lot, onDone, onCancel, onOpenSettings }) {
  const { garments, garmentsById, settings, addGarment, nextGarmentId, notify, analyzePending } = useDressing();
  const [items, setItems] = useState(() => (lot ? preselect(decodeLot(lot), garments) : []));
  const [links, setLinks] = useState('');
  const [progress, setProgress] = useState({}); // { [key]: { state: 'attente'|'cours'|'ok'|'erreur', message } }
  const [running, setRunning] = useState(false);
  const relayOk = Boolean(settings.importRelay?.url && settings.importRelay?.key);

  // L'adresse contenait la liste : on la retire (retour arrière propre, pas de réimport au rechargement)
  useEffect(() => { if (lot) window.history.replaceState(null, '', `${window.location.pathname}#/ajouter`); }, [lot]);

  const selected = items.filter((it) => it.selected);
  const toggle = (key) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, selected: !x.selected } : x)));
  const counts = useMemo(() => items.reduce((c, it) => ({ ...c, [it.statut]: (c[it.statut] || 0) + 1 }), {}), [items]);

  function fromLinks() {
    const urls = [...new Set(links.split(/\s+/).filter((u) => /^https?:\/\//.test(u)))];
    const list = urls.map((u, i) => ({ key: `lien-${i}`, nom: '', image: '', lien: u, code: productCode(u), colorCode: '', couleur: '', taille: '', dateAchat: '', parLien: true, nonVetement: false }));
    setItems(preselect(list, garments).map((it) => ({ ...it, selected: it.statut !== 'deja' })));
  }

  /** Une pièce : photo → détourage → fiche → enregistrement. */
  async function importOne(it, id) {
    const relay = settings.importRelay;
    const img = settings.images;
    let photo, fields, touched;
    if (it.parLien) {
      const res = await importProduct(relay, it.lien);
      photo = res.photos[0].blob;
      ({ fields, touched } = res);
    } else {
      photo = await (await relayFetch(relay, it.image)).blob();
      let prix = null;
      try {
        const pr = findPrice(await (await relayFetch(relay, priceApiUrl({ region: 'fr', lang: 'fr', productId: `E${it.code}-000`, priceGroup: '00' }))).json());
        if (pr && /EUR|€/i.test(pr.devise || 'EUR')) prix = pr.prix;
      } catch { /* prix facultatif */ }
      ({ fields, touched } = productToGarment({
        nom: it.nom, marque: 'UNIQLO', url: it.lien, prix, devise: 'EUR', categorie: '', matiere: '', description: it.nom, couleur: it.couleur,
      }));
    }
    const out = await processGarmentPhoto(photo, { removeBg: true, model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure });
    const ai = isAIReady(settings) && settings.gemini.autoAnalyze;
    const item = sanitizeGarment({
      ...newGarment(id, out.ext),
      ...fields,
      couleur_principale: fields.couleur_principale || nameFromHex(out.hex),
      code_hex: out.hex,
      sous_ton: undertoneFromHex(out.hex),
      date_ajout: it.dateAchat || todayISO(),
      ...(it.dateAchat ? { date_achat: it.dateAchat } : {}),
      ...(it.taille ? { taille: it.taille } : {}),
      ...(ai ? { a_analyser: true, champs_saisis: [...new Set([...touched, 'couleur_principale', 'code_hex', 'sous_ton'])] } : {}),
    });
    const extras = img.keepOriginals ? { sourceBlob: await encodeSource(out.source), maskBlob: await encodeMask(out.mask, out.source.width, out.source.height) } : {};
    await addGarment(item, out.blob, extras);
    return item;
  }

  async function run() {
    setRunning(true);
    const todo = selected;
    setProgress(Object.fromEntries(todo.map((it) => [it.key, { state: 'attente' }])));
    const first = nextGarmentId();
    let ok = 0;
    for (let i = 0; i < todo.length; i++) {
      const it = todo[i];
      setProgress((p) => ({ ...p, [it.key]: { state: 'cours' } }));
      try {
        const saved = await importOne(it, bump(first, ok));
        ok++;
        setProgress((p) => ({ ...p, [it.key]: { state: 'ok', message: saved.id } }));
      } catch (e) {
        setProgress((p) => ({ ...p, [it.key]: { state: 'erreur', message: e.message } }));
      }
    }
    setRunning(false);
    notify(`${ok} pièce(s) ajoutée(s)${ok < todo.length ? `, ${todo.length - ok} échec(s)` : ''}.`, ok < todo.length ? 'error' : 'info');
    if (ok && isAIReady(settings)) analyzePending();
  }

  const done = Object.values(progress).length > 0 && !running;

  if (!items.length) {
    return <LotSetup links={links} setLinks={setLinks} onLinks={fromLinks} onCancel={onCancel} />;
  }

  return (
    <div className="dr-fade space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {items.length} article(s) reçu(s) · <span className="text-ink">{selected.length} coché(s)</span>
          {counts.deja ? ` · ${counts.deja} déjà dans le dressing` : ''}{counts.horsDressing ? ` · ${counts.horsDressing} hors dressing` : ''}{counts.doublon ? ` · ${counts.doublon} doublon(s) possible(s)` : ''}
        </p>
        {!running && !done && (
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setItems((xs) => xs.map((x) => ({ ...x, selected: x.statut === 'nouveau' })))}>Présélection</Button>
            <Button size="sm" variant="ghost" onClick={() => setItems((xs) => xs.map((x) => ({ ...x, selected: false })))}>Tout décocher</Button>
          </div>
        )}
      </div>

      {!relayOk && (
        <div className="rounded-dr-lg bg-warn-soft px-4 py-3 text-[13px] text-warn">
          Le relais d&apos;import (gratuit) est nécessaire pour télécharger les photos.{' '}
          <button type="button" className="underline underline-offset-2" onClick={onOpenSettings}>Le configurer dans Réglages</button>
        </div>
      )}

      <ul className="divide-y divide-line rounded-dr-lg border border-line bg-surface">
        {items.map((it) => {
          const st = STATUT[it.statut];
          const pr = progress[it.key];
          const deja = it.dejaId && garmentsById[it.dejaId];
          return (
            <li key={it.key}>
              <label className={cx('flex items-center gap-3 px-3 py-2.5', !running && !done && 'cursor-pointer hover:bg-surface-2')}>
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--dr-color-ink)]" checked={it.selected} disabled={running || done} onChange={() => toggle(it.key)} />
                <span className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-surface-2">
                  {it.image ? <img src={it.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-contain" /> : <span className="text-[10px] text-faint">lien</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{it.nom || it.lien}</span>
                  <span className="block truncate text-[12px] text-muted">
                    {[it.couleur, it.taille && `taille ${it.taille}`, it.dateAchat && `acheté le ${it.dateAchat.split('-').reverse().join('/')}`].filter(Boolean).join(' · ')}
                  </span>
                  {deja && <span className="block truncate text-[11px] text-faint">Fiche existante : {deja.nom} ({deja.couleur_principale}, {deja.id})</span>}
                  {pr?.state === 'erreur' && <span className="block text-[11px] text-bad">{pr.message}</span>}
                </span>
                {pr ? (
                  <span className="shrink-0 text-[12px]">
                    {pr.state === 'attente' && <span className="text-faint">En attente</span>}
                    {pr.state === 'cours' && <Spinner />}
                    {pr.state === 'ok' && <span className="flex items-center gap-1 text-ok"><IconCheck size={14} /> {pr.message}</span>}
                    {pr.state === 'erreur' && <span className="text-bad">Échec</span>}
                  </span>
                ) : <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', st.cls)}>{st.label}</span>}
              </label>
            </li>
          );
        })}
      </ul>

      {counts.doublon > 0 && !done && (
        <p className="text-[12px] text-muted">« Doublon possible » : même article et même coloris qu&apos;une autre ligne (autre taille ou autre achat). Coche-le si tu possèdes vraiment plusieurs exemplaires.</p>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {done ? (
          <Button onClick={onDone}>Voir le dressing</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={onCancel} disabled={running}>Annuler</Button>
            <Button onClick={run} disabled={running || !selected.length || !relayOk}>
              {running ? <Spinner className="border-t-surface" /> : null}
              {running ? `Import en cours (${Object.values(progress).filter((p) => p.state === 'ok' || p.state === 'erreur').length}/${selected.length})…` : `Importer ${selected.length} pièce(s)`}
            </Button>
          </>
        )}
      </div>
      {running && <p className="text-right text-[12px] text-faint">Garde cet onglet ouvert : chaque pièce est détourée sur cet appareil (quelques secondes chacune).</p>}
    </div>
  );
}

/** Sans liste reçue : installation du favori UNIQLO, ou collage de liens. */
function LotSetup({ links, setLinks, onLinks, onCancel }) {
  const { notify } = useDressing();
  const appUrl = `${window.location.origin}${window.location.pathname}`;
  const code = useMemo(() => bookmarkletCode(appUrl), [appUrl]);
  const linkRef = useRef(null);
  // React refuse les liens « javascript: » dans href : l'attribut est posé directement sur l'élément
  useEffect(() => { linkRef.current?.setAttribute('href', code); }, [code]);

  return (
    <div className="dr-fade grid gap-5 md:grid-cols-2">
      <section className="dr-card space-y-3 p-5">
        <h3 className="text-[15px] font-semibold">Depuis l&apos;historique d&apos;achats UNIQLO</h3>
        <ol className="list-decimal space-y-1.5 pl-5 text-[13px] text-muted">
          <li>Sur ordinateur, affiche la barre de favoris, puis glisse ce bouton dedans :{' '}
            <a ref={linkRef} onClick={(e) => e.preventDefault()} draggable
              className="ml-1 inline-flex items-center rounded-full bg-ink px-3 py-1 text-[12px] font-medium text-surface">Envoyer vers Garde-robe</a>
          </li>
          <li>Connecte-toi sur uniqlo.com, ouvre <span className="text-ink">Mon compte › Historique des achats › Produits</span>.</li>
          <li>Clique sur le favori : la liste s&apos;ouvre ici, pièces déjà présentes et hors dressing décochées.</li>
        </ol>
        <Button size="sm" variant="ghost" onClick={() => navigator.clipboard.writeText(code).then(() => notify('Code du favori copié : crée un favori et colle-le comme adresse.'))}>
          <IconCopy size={14} /> Copier le code du favori
        </Button>
        <p className="text-[12px] text-faint">Le favori lit seulement la liste affichée et l&apos;ouvre dans l&apos;app ; rien n&apos;est envoyé ailleurs. Ton mot de passe n&apos;est jamais lu.</p>
      </section>
      <section className="dr-card space-y-3 p-5">
        <h3 className="text-[15px] font-semibold">Depuis des liens (toutes boutiques)</h3>
        <textarea className="dr-input min-h-36 font-mono text-[12px]" value={links} onChange={(e) => setLinks(e.target.value)}
          placeholder={'Un lien produit par ligne\nhttps://www.uniqlo.com/fr/fr/products/E465185-000/00?colorDisplayCode=58\n…'} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel}>Retour</Button>
          <Button onClick={onLinks} disabled={!/https?:\/\//.test(links)}>Préparer l&apos;import</Button>
        </div>
      </section>
    </div>
  );
}
