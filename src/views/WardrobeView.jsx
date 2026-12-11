// Catalogue : rangées horizontales par catégorie (ordre fixe, data/rangees.js), filtrables multicritère, sans limite
// de volume, avec archivage, suppression, panier à linge, analyse IA, retouche, recentrage (automatique ou manuel)
// et duplication dans un autre coloris. Les rangées sans pièce correspondant aux filtres sont masquées.
// Vignettes : découpes carrées centrées (trimAndCenterCutout), affichées en flexbox + object-fit: contain.

import { useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { COUPES, FORMALITES, SAISONS, SOUS_TONS, sanitizeGarment } from '../data/schema.js';
import { daysBetween, formatDateShort, formatEUR, formatNumber, todayISO } from '../lib/format.js';
import { normalize, undertoneFromHex } from '../lib/color.js';
import { FERMETURES, OURLETS, TYPES_COL, sousCategorieLabel, structureIncomplete } from '../data/taxonomie.js';
import { analyzeGarment } from '../services/ai.js';
import { processGarmentPhoto } from '../services/backgroundRemoval.js';
import { isAIReady } from '../services/settings.js';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { GarmentRows } from '../components/GarmentRows.jsx';
import { RANGEES, rangeeDe } from '../data/rangees.js';
import { GarmentForm } from '../components/GarmentForm.jsx';
import { DuplicateColorSheet } from '../components/DuplicateColorSheet.jsx';
import { CenterEditor } from '../components/CenterEditor.jsx';
import { PhotoPicker } from '../components/PhotoPicker.jsx';
import { colorCodeOf, productCode } from '../services/shops/uniqloHistory.js';
import { encodeMask, encodeSource } from '../services/backgroundRemoval.js';
import { RetouchEditor } from '../components/RetouchEditorLazy.jsx';
import { EnhanceLauncher } from '../components/EnhanceLauncher.jsx';
import { EnhanceReview } from '../components/EnhanceReview.jsx';
import { Button, Chip, Empty, Field, SectionTitle, Select, Sheet, Spinner, Swatch, cx } from '../components/ui.jsx';
import { IconArchive, IconCamera, IconCopy, IconFilter, IconPlus, IconSearch, IconSparkle, IconBrush, IconImage, IconTrash, IconWash, IconZoomFit } from '../components/Icons.jsx';
import { CareSection, LaundrySheet } from '../components/Laundry.jsx';
import { estAuSale } from '../services/laundry.js';
import { SAISONS_COULEUR, STATUT_LABEL, colorMatch, nearFace } from '../services/colorimetry.js';

const SORTS = [
  { value: 'recent', label: 'Ajout récent' },
  { value: 'ports_desc', label: 'Plus portées' },
  { value: 'ports_asc', label: 'Moins portées' },
  { value: 'dormant', label: 'Dormantes d’abord' },
  { value: 'prix_desc', label: 'Prix décroissant' },
  { value: 'nom', label: 'Nom (A→Z)' },
];

const EMPTY_FILTERS = { couleur: '', saison: '', sous_ton: '', coupe: '', formalite: '', statut: 'actifs', lavage: '', type_col: '', ourlet: '', fermeture: '' };

export function WardrobeView({ navigate, params }) {
  const { garments, settings, analysis, analyzePending, classifyAll } = useDressing();
  const [classifyCtl, setClassifyCtl] = useState(null); // AbortController de la classification en cours
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [sort, setSort] = useState('recent');
  const [showFilters, setShowFilters] = useState(false);
  // Ouverture directe d'une fiche (après « Enregistrer et embellir » dans l'ajout)
  const [openId, setOpenId] = useState(() => params?.ouvrir || null);
  const [autoEnhance, setAutoEnhance] = useState(() => (params?.embellir ? params.ouvrir : null)); // une seule fois
  const [laundry, setLaundry] = useState(false);
  const dirtyCount = useMemo(() => garments.filter((g) => !g.archive && estAuSale(g)).length, [garments]);

  const couleurs = useMemo(() => {
    const m = new Map();
    garments.forEach((g) => g.couleur_principale && !m.has(g.couleur_principale) && m.set(g.couleur_principale, g.code_hex));
    return [...m.entries()];
  }, [garments]);

  const pendingAnalysis = garments.filter((g) => g.a_analyser && !g.archive).length;
  const aClasser = garments.filter(structureIncomplete).length;

  async function classifier() {
    const ctl = new AbortController();
    setClassifyCtl(ctl);
    try { await classifyAll({ signal: ctl.signal }); } finally { setClassifyCtl(null); }
  }

  const list = useMemo(() => {
    const nq = normalize(q);
    const today = todayISO();
    const out = garments.filter((g) => {
      if (filters.statut === 'actifs' && g.archive) return false;
      if (filters.statut === 'archives' && !g.archive) return false;
      if (cat && rangeeDe(g) !== cat) return false;
      if (filters.couleur && g.couleur_principale !== filters.couleur) return false;
      if (filters.saison && !g.saisons?.includes(filters.saison)) return false;
      if (filters.sous_ton && g.sous_ton !== filters.sous_ton) return false;
      if (filters.coupe && g.coupe !== filters.coupe) return false;
      if (filters.formalite && String(g.formalite) !== filters.formalite) return false;
      // Attributs structurels de la taxonomie (valeurs enregistrées)
      if (filters.type_col && g.type_col !== filters.type_col) return false;
      if (filters.fermeture && g.fermeture !== filters.fermeture) return false;
      if (filters.ourlet && g.ourlet !== filters.ourlet) return false;
      if (filters.lavage === 'propres' && estAuSale(g)) return false;
      if (filters.lavage === 'sale' && !estAuSale(g)) return false;
      if (nq && !normalize(`${g.nom} ${sousCategorieLabel(g)} ${g.couleur_principale} ${g.matiere} ${g.motif}`).includes(nq)) return false;
      return true;
    });
    const idle = (g) => daysBetween(g.dernier_port || g.date_ajout || today, today);
    const cmp = {
      recent: (a, b) => (b.date_ajout || '').localeCompare(a.date_ajout || '') || b.id.localeCompare(a.id),
      ports_desc: (a, b) => (b.nb_ports || 0) - (a.nb_ports || 0),
      ports_asc: (a, b) => (a.nb_ports || 0) - (b.nb_ports || 0),
      dormant: (a, b) => idle(b) - idle(a),
      prix_desc: (a, b) => (b.prix_achat || 0) - (a.prix_achat || 0),
      nom: (a, b) => (a.nom || '').localeCompare(b.nom || '', 'fr'),
    }[sort];
    return out.sort(cmp);
  }, [garments, q, cat, filters, sort]);

  const activeFilters = Object.entries(filters).filter(([k, v]) => v && !(k === 'statut' && v === 'actifs')).length;
  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: f[k] === v ? '' : v }));

  return (
    <div>
      <SectionTitle
        kicker={`${formatNumber(garments.filter((g) => !g.archive).length)} pièces`}
        title="Dressing"
        action={(
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => navigate('ajouter', { scan: true })}><IconCamera size={16} /> Scanner</Button>
            <Button onClick={() => navigate('ajouter')}><IconPlus size={16} /> Ajouter</Button>
          </div>
        )}
      />

      {pendingAnalysis > 0 && (
        <div className="dr-card mb-6 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <span className="flex items-center gap-2 text-[13px]">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-warn-soft text-warn"><IconSparkle size={13} /></span>
            {analysis.running
              ? <>Analyse en cours : {analysis.done}/{analysis.total}{analysis.message && <span className="text-muted"> · {analysis.message}</span>}</>
              : <>{pendingAnalysis} fiche(s) en attente d&apos;analyse IA</>}
          </span>
          {!analysis.running && isAIReady(settings) && <Button size="sm" variant="secondary" onClick={() => analyzePending()}>Analyser maintenant</Button>}
        </div>
      )}

      {(aClasser > 0 || classifyCtl) && (
        <div className="dr-card mb-6 px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 text-[13px]">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-surface-2 text-muted"><IconSparkle size={13} /></span>
              {classifyCtl && analysis.running
                ? <>Classification : {analysis.done}/{analysis.total}{analysis.message && <span className="text-muted"> · {analysis.message}</span>}</>
                : <>{aClasser} pièce(s) sans structure complète (sous-catégorie, col, manches, fermeture, coupe, longueur, ourlet)</>}
            </span>
            {classifyCtl
              ? <Button size="sm" variant="ghost" onClick={() => classifyCtl.abort()}>Arrêter</Button>
              : <Button size="sm" variant="secondary" disabled={analysis.running} onClick={classifier}>Analyser et classifier le dressing</Button>}
          </div>
          {classifyCtl && analysis.total > 0 && (
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={analysis.total} aria-valuenow={analysis.done}>
              <div className="h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${(100 * analysis.done) / analysis.total}%` }} />
            </div>
          )}
        </div>
      )}

      <div className="mb-4 flex gap-2">
        <label className="dr-input flex min-w-0 flex-1 items-center gap-2 py-0">
          <IconSearch size={16} className="text-faint" />
          <input className="h-10 min-w-0 flex-1 bg-transparent outline-none" placeholder="Rechercher une pièce, une matière…" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <Button variant={showFilters || activeFilters ? 'primary' : 'secondary'} onClick={() => setShowFilters((s) => !s)} aria-expanded={showFilters}>
          <IconFilter size={16} /> <span className="hidden sm:inline">Filtres</span>{activeFilters ? ` · ${activeFilters}` : ''}
        </Button>
        <Button variant="secondary" onClick={() => setLaundry(true)} title="Panier à linge" aria-label="Panier à linge">
          <IconWash size={16} /> <span className="hidden sm:inline">Panier à linge</span>{dirtyCount ? ` ${dirtyCount}` : ''}
        </Button>
      </div>

      <div className="dr-scroll-x -mx-1 mb-8 flex gap-1.5 px-1">
        <Chip active={!cat} onClick={() => setCat('')}>Tout</Chip>
        {RANGEES.map((r) => <Chip key={r.id} active={cat === r.id} onClick={() => setCat(cat === r.id ? '' : r.id)}>{r.label}</Chip>)}
      </div>

      {showFilters && (
        <div className="dr-card dr-fade mb-8 grid gap-6 p-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-3">
            <div className="dr-label mb-2">Couleur</div>
            <div className="flex flex-wrap gap-1.5">
              {couleurs.map(([nom, hex]) => (
                <button key={nom} type="button" onClick={() => set('couleur')(nom)}
                  className={cx('dr-press flex h-8 items-center gap-2 rounded-full border px-3 text-[13px]', filters.couleur === nom ? 'border-ink bg-surface-2' : 'border-line')}>
                  <Swatch hex={hex} /> {nom}
                </button>
              ))}
            </div>
          </div>
          <div>
            <div className="dr-label mb-2">Saison</div>
            <div className="flex flex-wrap gap-1.5">{SAISONS.map((s) => <Chip key={s} active={filters.saison === s} onClick={() => set('saison')(s)}>{s}</Chip>)}</div>
          </div>
          <div>
            <div className="dr-label mb-2">Sous-ton</div>
            <div className="flex flex-wrap gap-1.5">{SOUS_TONS.map((s) => <Chip key={s} active={filters.sous_ton === s} onClick={() => set('sous_ton')(s)}>{s}</Chip>)}</div>
          </div>
          <Field label="Coupe"><Select value={filters.coupe} onChange={(v) => setFilters((f) => ({ ...f, coupe: v }))} options={COUPES} placeholder="Toutes" /></Field>
          <Field label="Type de col"><Select value={filters.type_col} onChange={(v) => setFilters((f) => ({ ...f, type_col: v }))} options={TYPES_COL} placeholder="Tous" /></Field>
          <Field label="Ourlet"><Select value={filters.ourlet} onChange={(v) => setFilters((f) => ({ ...f, ourlet: v }))} options={OURLETS} placeholder="Tous" /></Field>
          <Field label="Fermeture"><Select value={filters.fermeture} onChange={(v) => setFilters((f) => ({ ...f, fermeture: v }))} options={FERMETURES} placeholder="Toutes" /></Field>
          <Field label="Formalité"><Select value={filters.formalite} onChange={(v) => setFilters((f) => ({ ...f, formalite: v }))} options={FORMALITES.map((f) => ({ value: String(f.v), label: `${f.v} · ${f.label}` }))} placeholder="Toutes" /></Field>
          <Field label="Lavage"><Select value={filters.lavage} onChange={(v) => setFilters((f) => ({ ...f, lavage: v }))} options={[{ value: 'propres', label: 'Propres (disponibles)' }, { value: 'sale', label: 'Au sale' }]} placeholder="Toutes" /></Field>
          <Field label="Statut"><Select value={filters.statut} onChange={(v) => setFilters((f) => ({ ...f, statut: v }))} options={[{ value: 'actifs', label: 'Actives' }, { value: 'archives', label: 'Archivées' }, { value: 'tous', label: 'Toutes' }]} /></Field>
          <Field label="Tri"><Select value={sort} onChange={setSort} options={SORTS} /></Field>
          <div className="flex items-end sm:col-span-2 lg:col-span-3">
            <Button variant="ghost" size="sm" onClick={() => { setFilters(EMPTY_FILTERS); setCat(''); setQ(''); }}>Réinitialiser</Button>
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <Empty title="Aucune pièce" action={<Button onClick={() => navigate('ajouter')}><IconPlus size={16} /> Ajouter une pièce</Button>}>
          {garments.length ? 'Aucun résultat pour ces filtres.' : 'Photographie ta première pièce pour commencer.'}
        </Empty>
      ) : (
        <GarmentRows items={list} renderItem={(g) => (
          <button type="button" onClick={() => setOpenId(g.id)} className="group block w-full text-left">
            <div className={cx('dr-tilt dr-stage relative aspect-[4/5] overflow-hidden rounded-dr-lg border border-line p-[4%] transition-shadow group-hover:shadow-[var(--dr-shadow-2)]', g.archive && 'opacity-50')}>
              <GarmentImage garment={g} className="h-full w-full" />
              {g.a_analyser && <span className="absolute left-2.5 top-2.5 rounded-full bg-warn-soft px-2 py-0.5 text-[11px] font-medium text-warn">À analyser</span>}
              {!g.archive && estAuSale(g) && <span className="absolute right-2.5 top-2.5 rounded-full bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-muted">Au sale</span>}
            </div>
            <div className="mt-2.5 truncate text-[14px] font-medium leading-tight">{g.nom || 'Sans nom'}</div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted">
              <Swatch hex={g.code_hex} size={8} /> <span className="truncate">{[sousCategorieLabel(g), g.couleur_principale].filter(Boolean).join(' · ')}</span>
            </div>
          </button>
        )} />
      )}

      {openId && <GarmentDetail key={openId} id={openId} autoEnhance={autoEnhance === openId} onClose={() => { setOpenId(null); setAutoEnhance(null); }} onOpen={setOpenId} />}
      {laundry && <LaundrySheet onClose={() => setLaundry(false)} />}
    </div>
  );
}

/** Compatibilité de la couleur de la pièce avec la saison colorimétrique du profil (règle R7). */
function ColorimetryChip({ garment, saison }) {
  if (!saison || !nearFace(garment)) return null;
  const m = colorMatch(garment.code_hex, saison);
  if (!m) return null;
  const tone = m.statut === 'eviter' ? 'text-[var(--dr-color-bad)]' : m.statut === 'eloignee' ? 'text-muted' : 'text-ink';
  return (
    <p className={cx('mt-3 flex items-center gap-1.5 text-[12px]', tone)} title={`Écart CIEDE2000 : ${m.ecart}`}>
      <Swatch hex={m.proche.hex} size={10} />
      Colorimétrie {SAISONS_COULEUR[saison].nom} : {STATUT_LABEL[m.statut].toLowerCase()} (proche de {m.proche.nom.toLowerCase()})
    </p>
  );
}

function GarmentDetail({ id, onClose, onOpen, autoEnhance = false }) {
  const { garmentsById, updateGarment, deleteGarment, settings, getImageUrl, setJournalEntry, entries, notify, retouchGarment, setBackImage, replaceGarmentPhoto, profil } = useDressing();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const backInput = useRef(null);
  const garment = garmentsById[id];
  const [draft, setDraft] = useState(() => ({ ...garment }));
  const [busy, setBusy] = useState('');
  const [retouch, setRetouch] = useState(null); // { source, mask, limited }
  const [duplicate, setDuplicate] = useState(false);
  const [centering, setCentering] = useState(false);
  const [shopPhoto, setShopPhoto] = useState(false);
  // Embellir avec Gemini : null | { step: 'lancer' } | { step: 'revue', image }
  const [enhance, setEnhance] = useState(() => (autoEnhance ? { step: 'lancer' } : null));
  if (!garment) return null;
  // Pièce UNIQLO : photos de la boutique disponibles (lien d'achat, ou celui de la pièce dupliquée)
  const shopLink = garment.lien_achat || garmentsById[garment.duplique_de]?.lien_achat || '';
  const shopCode = productCode(shopLink);

  const today = todayISO();
  const cpp = garment.prix_achat && garment.nb_ports ? garment.prix_achat / garment.nb_ports : null;
  const wornToday = entries.some((e) => e.date === today && e.statut === 'porte' && e.vetements.includes(id));
  const blobOf = async (path) => { const u = path && await getImageUrl(path); return u ? (await fetch(u)).blob() : null; };

  async function save() {
    const clean = sanitizeGarment(draft);
    const patch = Object.fromEntries(Object.entries(clean).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(garment[k])));
    if (garment.a_analyser) patch.a_analyser = false;
    if (Object.keys(patch).length) await updateGarment(id, patch);
    notify('Fiche enregistrée.');
    onClose();
  }

  async function analyze() {
    setBusy('ia');
    try {
      const { patch, model } = await analyzeGarment(settings, await blobOf(garment.image_path), { onStatus: (m) => notify(m) });
      setDraft((d) => ({ ...d, ...patch }));
      notify(`Fiche proposée par ${model} : vérifie puis enregistre.`);
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setBusy('');
    }
  }

  async function openRetouch() {
    setBusy('retouche');
    try {
      const source = await blobOf(garment.original_path);
      const mask = source ? await blobOf(garment.masque_path) : null;
      // Sans photo d'origine : retouche sur la découpe elle-même (restauration limitée à ses pixels)
      setRetouch(source ? { source, mask, limited: false } : { source: await blobOf(garment.image_path), mask: null, limited: true });
    } finally {
      setBusy('');
    }
  }

  async function addBack(file) {
    if (!file) return;
    setBusy('dos');
    try {
      const img = settings.images;
      const out = await processGarmentPhoto(file, { model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure });
      await setBackImage(garment, out.blob, out.ext);
      notify('Photo du dos enregistrée : le vêtement 3D l’utilise désormais.');
    } catch (e) {
      notify(`Photo du dos non traitée : ${e.message}`, 'error');
    } finally {
      setBusy('');
    }
  }

  async function wearToday() {
    const existing = entries.find((e) => e.date === today);
    const base = existing?.statut === 'porte' ? existing : { date: today, statut: 'porte', tenue_id: null, vetements: [], note: existing?.note || '' };
    await setJournalEntry({ ...base, statut: 'porte', tenue_id: null, vetements: [...new Set([...base.vetements, id])] });
    notify('Ajoutée à la tenue du jour.');
  }

  if (retouch) {
    return (
      <RetouchEditor
        source={retouch.source} mask={retouch.mask} limited={retouch.limited}
        onCancel={() => setRetouch(null)}
        onApply={async (result) => { await retouchGarment(garment, result); notify('Détourage mis à jour.'); setRetouch(null); }}
      />
    );
  }

  if (enhance?.step === 'lancer') {
    return <EnhanceLauncher garment={garment} onClose={() => setEnhance(null)} onImported={(image) => setEnhance({ step: 'revue', image })} />;
  }
  if (enhance?.step === 'revue') {
    return <EnhanceReview garment={garment} image={enhance.image} onClose={() => setEnhance(null)} onDone={() => setEnhance(null)} />;
  }

  if (shopPhoto) {
    return (
      <PhotoPicker title={`Photo de « ${garment.nom || garment.id} »`} subtitle="Choisis la photo du vêtement seul, sur fond uni."
        code={shopCode} colorCode={colorCodeOf(garment.lien_achat)} couleur={garment.couleur_principale}
        onCancel={() => setShopPhoto(false)}
        onValidate={async (photo) => {
          try {
            const extras = settings.images.keepOriginals && photo.source && photo.mask
              ? { sourceBlob: await encodeSource(photo.source), maskBlob: await encodeMask(photo.mask, photo.source.width, photo.source.height) } : {};
            await replaceGarmentPhoto(garment, { blob: photo.blob, ext: photo.ext, ...extras }, { code_hex: photo.hex, sous_ton: undertoneFromHex(photo.hex), photo_validee: true });
            notify('Photo remplacée.');
          } catch (e) {
            notify(`Photo non remplacée : ${e.message}`, 'error');
          }
          setShopPhoto(false);
        }} />
    );
  }

  if (centering) {
    return <CenterEditor garment={garment} onClose={() => setCentering(false)} />;
  }

  if (duplicate) {
    return <DuplicateColorSheet garment={garment} onClose={() => setDuplicate(false)} onCreated={(item) => onOpen(item.id)} />;
  }

  if (confirmDelete) {
    return (
      <Sheet open onClose={() => setConfirmDelete(false)} title="Supprimer définitivement ?"
        footer={<>
          <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Annuler</Button>
          <Button variant="danger" onClick={async () => { onClose(); await deleteGarment(garment); notify(`« ${garment.nom || garment.id} » supprimée.`); }}>Supprimer</Button>
        </>}>
        <div className="space-y-3 text-[14px]">
          <p><strong>{garment.nom || garment.id}</strong> sera effacée du dressing, avec ses photos (face, dos, original). Cette action est irréversible.</p>
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-muted">
            <li>Retirée des tenues enregistrées ; une tenue réduite à moins de 2 pièces est supprimée.</li>
            <li>Le calendrier et les statistiques gardent l’historique (« pièce supprimée »).</li>
            <li>Pour la mettre seulement de côté, utilise plutôt <em>Archiver</em>.</li>
          </ul>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet open onClose={onClose} title={garment.nom || 'Fiche'} wide
      footer={<>
        <Button variant="ghost" onClick={async () => { await updateGarment(id, { archive: !garment.archive }); onClose(); }}>
          <IconArchive size={16} /> {garment.archive ? 'Restaurer' : 'Archiver'}
        </Button>
        <Button variant="ghost" className="mr-auto text-bad" onClick={() => setConfirmDelete(true)}>
          <IconTrash size={16} /> Supprimer
        </Button>
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button onClick={save}>Enregistrer</Button>
      </>}>
      <div className="grid gap-8 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div>
          <div className="dr-stage aspect-[4/5] rounded-dr-lg border border-line p-[3%]"><GarmentImage garment={garment} className="h-full w-full" /></div>
          <dl className="mt-3 grid grid-cols-3 divide-x divide-line rounded-dr-lg border border-line bg-surface text-center">
            <div className="p-3"><dt className="dr-label">Ports</dt><dd className="mt-1 text-[20px] font-semibold tabular-nums">{formatNumber(garment.nb_ports)}</dd></div>
            <div className="p-3"><dt className="dr-label">Coût / port</dt><dd className="mt-1 text-[20px] font-semibold tabular-nums">{cpp ? formatEUR(cpp, 2) : '—'}</dd></div>
            <div className="p-3"><dt className="dr-label">Dernier</dt><dd className="mt-2 text-[12px]">{formatDateShort(garment.dernier_port)}</dd></div>
          </dl>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" disabled={wornToday} onClick={wearToday}>{wornToday ? 'Portée aujourd’hui' : 'Portée aujourd’hui'}</Button>
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => setEnhance({ step: 'lancer' })}><IconSparkle size={15} /> Embellir avec Gemini</Button>
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => setDuplicate(true)}><IconCopy size={15} /> Dupliquer dans un autre coloris</Button>
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => setCentering(true)}><IconZoomFit size={15} /> Recentrer</Button>
            {shopCode && <Button variant="secondary" size="sm" disabled={!!busy} onClick={() => setShopPhoto(true)}><IconImage size={15} /> Changer la photo</Button>}
            <Button variant="secondary" size="sm" disabled={!!busy} onClick={openRetouch}>{busy === 'retouche' ? <Spinner /> : <IconBrush size={15} />} Retoucher le détourage</Button>
            {isAIReady(settings) && (
              <Button variant="secondary" size="sm" disabled={!!busy} onClick={analyze}>{busy === 'ia' ? <Spinner /> : <IconSparkle size={15} />} Analyser</Button>
            )}
          </div>
          <div className="mt-3 flex items-center gap-3 rounded-dr-lg border border-line p-2.5">
            <div className="dr-stage flex h-16 w-14 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-line p-1">
              {garment.image_dos_path ? <GarmentImage garment={{ ...garment, image_path: garment.image_dos_path }} flat className="h-full w-full" /> : <span className="text-[11px] text-faint">Dos</span>}
            </div>
            <div className="min-w-0 flex-1 text-[12px] text-muted">{garment.image_dos_path ? 'Photo du dos utilisée pour le vêtement 3D.' : 'Pas de photo du dos : le dos 3D reprend le tissu.'}</div>
            <Button size="sm" variant="secondary" disabled={!!busy} onClick={() => backInput.current.click()}>{busy === 'dos' ? <Spinner /> : null}{garment.image_dos_path ? 'Remplacer' : 'Ajouter'}</Button>
            <input ref={backInput} type="file" accept="image/*" className="hidden" onChange={(e) => { addBack(e.target.files[0]); e.target.value = ''; }} />
          </div>
          <CareSection garment={garment} draft={draft} setDraft={setDraft} />
          {garment.lien_achat && (
            <p className="mt-3 text-[12px]"><a className="underline underline-offset-2" href={garment.lien_achat} target="_blank" rel="noopener noreferrer">Voir l’article{garment.marque ? ` ${garment.marque}` : ''} en ligne</a></p>
          )}
          <ColorimetryChip garment={garment} saison={profil?.colorimetrie?.saison} />
          <p className="mt-3 text-[12px] text-faint">{garment.id} · ajoutée le {formatDateShort(garment.date_ajout)}</p>
        </div>
        <GarmentForm value={draft} onChange={setDraft} />
      </div>
    </Sheet>
  );
}
