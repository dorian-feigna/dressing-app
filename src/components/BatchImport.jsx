// Import de plusieurs pièces d'un coup.
//  • Historique d'achats UNIQLO : le favori « Envoyer vers Garde-robe », cliqué sur la page
//    Mon compte › Historique des achats › Produits, ouvre l'app avec la liste (#/ajouter?lot=…).
//  • Liens collés (un par ligne, toute boutique) : chaque page est lue comme un import depuis un lien.
// Avant l'import : pièces déjà présentes, hors dressing (pochon, sous-vêtements) et doublons décochés ; pièces
// importées en lot avant le choix de photo (« à refaire ») cochées.
// Pour chaque pièce cochée, à la suite : CHOIX DE LA PHOTO (PhotoPicker : vignettes, personne détectée, coloris
// acheté appliqué) → détourage local → aperçu → validation → fiche pré-remplie (nom, catégorie, matière, couleur,
// taille, date d'achat, lien) → enregistrement. L'analyse IA (col, ourlet, fermeture…) suit en file d'attente.
// « À refaire » : la fiche est refaite au même identifiant (ports, tenues et journal conservés).

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { newGarment, sanitizeGarment } from '../data/schema.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { todayISO } from '../lib/format.js';
import { encodeMask, encodeSource, processGarmentPhoto } from '../services/backgroundRemoval.js';
import { importProduct, productToGarment } from '../services/productImport.js';
import { bookmarkletCode, colorCodeOf, decodeLot, preselect, productCode } from '../services/shops/uniqloHistory.js';
import { isAIReady } from '../services/settings.js';
import { PhotoPicker } from './PhotoPicker.jsx';
import { Button, Spinner, cx } from './ui.jsx';
import { IconCheck, IconCopy } from './Icons.jsx';

const STATUT = {
  nouveau: { label: 'Nouveau', cls: 'bg-accent-soft text-accent' },
  aRefaire: { label: 'Photo à choisir', cls: 'bg-warn-soft text-warn' },
  deja: { label: 'Déjà dans le dressing', cls: 'bg-surface-2 text-muted' },
  horsDressing: { label: 'Hors dressing', cls: 'bg-surface-2 text-muted' },
  doublon: { label: 'Doublon possible', cls: 'bg-warn-soft text-warn' },
};

/** Champs remis à zéro quand une fiche est refaite (ils seront relus par l'IA sur la bonne photo). */
const CHAMPS_IA = ['categorie', 'sous_categorie', 'matiere', 'coupe', 'motif', 'saisons', 'formalite', 'forme', 'longueur', 'col', 'type_col', 'ourlet', 'fermeture', 'poignets'];

/** Identifiant suivant (vet_022 → vet_023) sans attendre le rafraîchissement de l'état. */
const bump = (id, n) => id.replace(/(\d+)$/, (d) => String(Number(d) + n).padStart(d.length, '0'));

export function BatchImport({ lot, onDone, onCancel, onOpenSettings }) {
  const { garments, garmentsById, settings, addGarment, replaceGarmentPhoto, nextGarmentId, notify, analyzePending } = useDressing();
  const [items, setItems] = useState(() => (lot ? preselect(decodeLot(lot), garments) : []));
  const [links, setLinks] = useState('');
  const [progress, setProgress] = useState({}); // { [key]: { state: 'attente'|'cours'|'ok'|'passe'|'erreur', message } }
  const [queue, setQueue] = useState(null); // { list: items à traiter, index, firstId, added }
  const relayOk = Boolean(settings.importRelay?.url && settings.importRelay?.key);
  const ai = isAIReady(settings) && settings.gemini.autoAnalyze;

  // L'adresse contenait la liste : on la retire (retour arrière propre, pas de réimport au rechargement)
  useEffect(() => { if (lot) window.history.replaceState(null, '', `${window.location.pathname}#/ajouter`); }, [lot]);

  const selected = items.filter((it) => it.selected);
  const toggle = (key) => setItems((xs) => xs.map((x) => (x.key === key ? { ...x, selected: !x.selected } : x)));
  const counts = useMemo(() => items.reduce((c, it) => ({ ...c, [it.statut]: (c[it.statut] || 0) + 1 }), {}), [items]);
  const running = Boolean(queue && queue.index < queue.list.length);
  const done = Boolean(queue && queue.index >= queue.list.length);
  const current = running ? queue.list[queue.index] : null;

  function fromLinks() {
    const urls = [...new Set(links.split(/\s+/).filter((u) => /^https?:\/\//.test(u)))];
    const list = urls.map((u, i) => ({ key: `lien-${i}`, nom: '', image: '', lien: u, code: productCode(u), colorCode: colorCodeOf(u), couleur: '', taille: '', dateAchat: '', parLien: true, nonVetement: false }));
    setItems(preselect(list, garments).map((it) => ({ ...it, selected: it.statut !== 'deja' })));
  }

  function start() {
    setProgress(Object.fromEntries(selected.map((it) => [it.key, { state: 'attente' }])));
    setQueue({ list: selected, index: 0, firstId: nextGarmentId(), added: 0 });
  }
  const mark = (key, state, message) => setProgress((p) => ({ ...p, [key]: { state, message } }));
  const next = (addedNow = 0) => setQueue((q) => ({ ...q, index: q.index + 1, added: q.added + addedNow }));
  useEffect(() => { if (current) mark(current.key, 'cours'); }, [current]);
  // Fin de la file : bilan et analyse IA des nouvelles fiches
  const reported = useRef(false);
  useEffect(() => {
    if (!done || reported.current) return;
    reported.current = true;
    const vals = Object.values(progress);
    const ok = vals.filter((p) => p.state === 'ok').length;
    notify(`${ok} pièce(s) enregistrée(s)${vals.some((p) => p.state === 'erreur') ? ', avec des échecs' : ''}.`);
    if (ok && isAIReady(settings)) analyzePending();
  }, [done]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Champs de la fiche lus dans l'historique (ou la page produit pour un lien collé). */
  function fieldsOf(it, extra = {}) {
    const p = { nom: it.nom, marque: 'UNIQLO', url: it.lien, prix: null, devise: 'EUR', categorie: '', matiere: '', description: it.nom, couleur: it.couleur, ...extra };
    return productToGarment(p);
  }

  /** Photo validée → enregistrement (nouvelle fiche, ou fiche refaite au même identifiant). */
  async function save(it, photo, fieldsTouched = fieldsOf(it)) {
    const { fields, touched } = fieldsTouched;
    const extras = settings.images.keepOriginals && photo.source && photo.mask
      ? { sourceBlob: await encodeSource(photo.source), maskBlob: await encodeMask(photo.mask, photo.source.width, photo.source.height) }
      : {};
    const common = {
      ...fields,
      couleur_principale: fields.couleur_principale || nameFromHex(photo.hex),
      code_hex: photo.hex,
      sous_ton: undertoneFromHex(photo.hex),
      ...(it.dateAchat ? { date_achat: it.dateAchat } : {}),
      ...(it.taille ? { taille: it.taille } : {}),
      photo_validee: true,
      ...(ai ? { a_analyser: true, champs_saisis: [...new Set([...touched, 'couleur_principale', 'code_hex', 'sous_ton'])] } : {}),
    };
    if (it.statut === 'aRefaire' && garmentsById[it.dejaId]) {
      const g = garmentsById[it.dejaId];
      const defaults = newGarment(g.id);
      const reset = Object.fromEntries(CHAMPS_IA.map((k) => [k, defaults[k]]));
      await replaceGarmentPhoto(g, { blob: photo.blob, ext: photo.ext, ...extras }, sanitizeGarment({ ...g, ...reset, ...common }));
      return g.id;
    }
    const id = bump(queue.firstId, queue.added);
    const item = sanitizeGarment({ ...newGarment(id, photo.ext), ...common, date_ajout: it.dateAchat || todayISO() });
    await addGarment(item, photo.blob, extras);
    return id;
  }

  async function onValidate(photo) {
    const it = current;
    mark(it.key, 'cours', 'Enregistrement…');
    try {
      const id = await save(it, photo);
      mark(it.key, 'ok', id);
      next(it.statut === 'aRefaire' ? 0 : 1);
    } catch (e) {
      mark(it.key, 'erreur', e.message);
      next();
    }
  }

  // Lien collé hors UNIQLO : pas de choix de photo possible ici → première photo de la page, détourée
  useEffect(() => {
    if (!current || (current.code && current.colorCode)) return;
    let alive = true;
    (async () => {
      try {
        const res = await importProduct(settings.importRelay, current.lien);
        const img = settings.images;
        const out = await processGarmentPhoto(res.photos[0].blob, { removeBg: true, model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure });
        if (!alive) return;
        const id = await save(current, { blob: out.blob, ext: out.ext, hex: out.hex, source: out.source, mask: out.mask }, { fields: res.fields, touched: res.touched });
        mark(current.key, 'ok', id);
        next(current.statut === 'aRefaire' ? 0 : 1);
      } catch (e) {
        if (alive) { mark(current.key, 'erreur', e.message); next(); }
      }
    })();
    return () => { alive = false; };
  }, [current]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!items.length) {
    return <LotSetup links={links} setLinks={setLinks} onLinks={fromLinks} onCancel={onCancel} />;
  }

  return (
    <div className="dr-fade space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {items.length} article(s) reçu(s) · <span className="text-ink">{selected.length} coché(s)</span>
          {counts.aRefaire ? ` · ${counts.aRefaire} photo(s) à choisir` : ''}{counts.deja ? ` · ${counts.deja} déjà dans le dressing` : ''}
          {counts.horsDressing ? ` · ${counts.horsDressing} hors dressing` : ''}{counts.doublon ? ` · ${counts.doublon} doublon(s) possible(s)` : ''}
        </p>
        {!queue && (
          <div className="flex gap-2">
            <Button size="sm" variant="ghost" onClick={() => setItems((xs) => xs.map((x) => ({ ...x, selected: x.statut === 'nouveau' || x.statut === 'aRefaire' })))}>Présélection</Button>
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
              <label className={cx('flex items-center gap-3 px-3 py-2.5', !queue && 'cursor-pointer hover:bg-surface-2')}>
                <input type="checkbox" className="h-4 w-4 shrink-0 accent-[var(--dr-color-ink)]" checked={it.selected} disabled={Boolean(queue)} onChange={() => toggle(it.key)} />
                <span className="flex h-14 w-11 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-surface-2">
                  {it.image ? <img src={it.image} alt="" referrerPolicy="no-referrer" loading="lazy" className="h-full w-full object-contain" /> : <span className="text-[10px] text-faint">lien</span>}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{it.nom || it.lien}</span>
                  <span className="block truncate text-[12px] text-muted">
                    {[it.couleur, it.taille && `taille ${it.taille}`, it.dateAchat && `acheté le ${it.dateAchat.split('-').reverse().join('/')}`].filter(Boolean).join(' · ')}
                  </span>
                  {deja && <span className="block truncate text-[11px] text-faint">{it.statut === 'aRefaire' ? 'Fiche refaite au même identifiant : ' : 'Fiche existante : '}{deja.nom} ({deja.couleur_principale}, {deja.id})</span>}
                  {pr?.state === 'erreur' && <span className="block text-[11px] text-bad">{pr.message}</span>}
                </span>
                {pr ? (
                  <span className="shrink-0 text-[12px]">
                    {pr.state === 'attente' && <span className="text-faint">En attente</span>}
                    {pr.state === 'cours' && <Spinner />}
                    {pr.state === 'ok' && <span className="flex items-center gap-1 text-ok"><IconCheck size={14} /> {pr.message}</span>}
                    {pr.state === 'passe' && <span className="text-faint">Passé</span>}
                    {pr.state === 'erreur' && <span className="text-bad">Échec</span>}
                  </span>
                ) : <span className={cx('shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium', st.cls)}>{st.label}</span>}
              </label>
            </li>
          );
        })}
      </ul>

      {(counts.doublon > 0 || counts.aRefaire > 0) && !queue && (
        <ul className="space-y-1 text-[12px] text-muted">
          {counts.aRefaire > 0 && <li>« Photo à choisir » : pièce déjà importée sans choix de photo ; sa fiche sera refaite avec la photo que tu choisis (ports et tenues conservés).</li>}
          {counts.doublon > 0 && <li>« Doublon possible » : même article et même coloris qu&apos;une autre ligne (autre taille ou autre achat). Coche-le si tu possèdes vraiment plusieurs exemplaires.</li>}
        </ul>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {done ? (
          <Button onClick={onDone}>Voir le dressing</Button>
        ) : !queue && (
          <>
            <Button variant="secondary" onClick={onCancel}>Annuler</Button>
            <Button onClick={start} disabled={!selected.length || !relayOk}>Choisir les photos et importer ({selected.length})</Button>
          </>
        )}
      </div>

      {current && current.code && current.colorCode && (
        <PhotoPicker
          key={current.key}
          title={`${queue.index + 1} / ${queue.list.length} · ${current.nom || 'Article'}`}
          subtitle={[current.couleur, current.taille && `taille ${current.taille}`].filter(Boolean).join(' · ')}
          code={current.code} colorCode={current.colorCode} couleur={current.couleur}
          validateLabel={queue.index + 1 < queue.list.length ? 'Valider et passer au suivant' : 'Valider'}
          onValidate={onValidate}
          onSkip={() => { mark(current.key, 'passe'); next(); }}
          onCancel={() => { setProgress((p) => Object.fromEntries(Object.entries(p).map(([k, v]) => [k, v.state === 'attente' || v.state === 'cours' ? { state: 'passe' } : v]))); setQueue((q) => ({ ...q, index: q.list.length })); }}
        />
      )}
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
