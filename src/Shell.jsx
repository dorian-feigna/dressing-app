// Coquille de navigation : 4 onglets — Dressing, Profil, Essayage, Calendrier — en-tête (ordinateur) et barre
// d'onglets flottante (mobile). Statistiques et Réglages : icônes de l'en-tête. Ajouter : bouton du Dressing.
// Routage par hash (#/essayage) : bouton retour du téléphone fonctionnel, compatible GitHub Pages.
// Anciennes adresses conservées : #/studio et #/styliste ouvrent l'onglet Essayage sur le bon panneau.
// #/ajouter?lot=… : import groupé envoyé par le favori de l'historique d'achats UNIQLO.
// #/connexion?c=… : lien « Connecter un autre appareil » (QR code affiché dans les Réglages).
// #/embellir : image retouchée par l'app Gemini, reçue par le menu de partage Android (voir public/sw.js).

import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useDressing } from './data/DressingStore.jsx';
import { WardrobeView } from './views/WardrobeView.jsx';
import { Button, IconButton, Spinner, Toasts, cx } from './components/ui.jsx';
import { AppLogo, IconCalendar, IconChart, IconCloudOff, IconFigure, IconHanger, IconPlus, IconSettings, IconSync, IconUser } from './components/Icons.jsx';
import { firstUrl } from './services/productImport.js';

// Vue d'accueil (Dressing) dans le paquet principal ; les autres sont chargées à la demande, puis
// préchargées en arrière-plan une fois l'app affichée (navigation instantanée et disponibles hors ligne).
const LOADERS = {
  ajouter: () => import('./views/AddGarmentView.jsx').then((m) => ({ default: m.AddGarmentView })),
  calendrier: () => import('./views/CalendarView.jsx').then((m) => ({ default: m.CalendarView })),
  stats: () => import('./views/StatsView.jsx').then((m) => ({ default: m.StatsView })),
  essayage: () => import('./views/TryOnView.jsx').then((m) => ({ default: m.TryOnView })),
  profil: () => import('./views/ProfileView.jsx').then((m) => ({ default: m.ProfileView })),
  reglages: () => import('./views/SettingsView.jsx').then((m) => ({ default: m.SettingsView })),
  connexion: () => import('./views/ConnectView.jsx').then((m) => ({ default: m.ConnectView })),
  embellir: () => import('./views/EnhanceView.jsx').then((m) => ({ default: m.EnhanceView })),
};
const L = Object.fromEntries(Object.entries(LOADERS).map(([k, load]) => [k, lazy(load)]));

const VIEWS = {
  dressing: { label: 'Dressing', Comp: WardrobeView, icon: IconHanger },
  profil: { label: 'Profil', Comp: L.profil, icon: IconUser },
  essayage: { label: 'Essayage', Comp: L.essayage, icon: IconFigure },
  calendrier: { label: 'Calendrier', Comp: L.calendrier, icon: IconCalendar, fit: true },
  // Hors onglets
  ajouter: { label: 'Ajouter', Comp: L.ajouter, icon: IconPlus, parent: 'dressing' },
  stats: { label: 'Statistiques', Comp: L.stats, icon: IconChart },
  reglages: { label: 'Réglages', Comp: L.reglages, icon: IconSettings },
  connexion: { label: 'Connexion', Comp: L.connexion, icon: IconSettings, parent: 'reglages' },
  embellir: { label: 'Retouche Gemini', Comp: L.embellir, icon: IconHanger, parent: 'dressing' },
};
const TABS = ['dressing', 'profil', 'essayage', 'calendrier'];
const HEADER_ICONS = ['stats', 'reglages'];
/** Anciennes vues fusionnées dans Essayage : adresse → panneau. */
const ALIASES = { studio: { view: 'essayage', panneau: 'studio' }, styliste: { view: 'essayage', panneau: 'styliste' } };

/** Précharge toutes les vues quand le navigateur est inactif. */
function prefetchViews() {
  const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1500));
  idle(() => {
    Object.values(LOADERS).forEach((load) => load().catch(() => {}));
    import('./components/RetouchEditor.jsx').catch(() => {});
  });
}
/** Vue et paramètres d'une adresse #/vue (alias résolus). */
const routeFromHash = (fallback) => {
  const [v, query = ''] = window.location.hash.replace(/^#\/?/, '').split('?');
  if (ALIASES[v]) return { view: ALIASES[v].view, params: { panneau: ALIASES[v].panneau } };
  // Import groupé : #/ajouter?lot=… (liste envoyée par le favori de l'historique d'achats)
  const lot = v === 'ajouter' ? new URLSearchParams(query).get('lot') : null;
  if (v === 'connexion') return { view: 'connexion', params: { c: new URLSearchParams(query).get('c') } };
  return { view: VIEWS[v] ? v : fallback, params: lot ? { lot } : null };
};

export function Shell({ initialView = 'dressing', hashRouting = true }) {
  const { status, error, toasts, pending, offline, reload, sync, syncing, adapter, analysis } = useDressing();
  const [view, setView] = useState(() => (hashRouting ? routeFromHash(initialView).view : initialView));
  const [params, setParams] = useState(() => (hashRouting ? routeFromHash(initialView).params : null));

  useEffect(() => {
    if (!hashRouting) return undefined;
    const onHash = () => { const r = routeFromHash(initialView); setView(r.view); setParams(r.params); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [hashRouting, initialView]);

  useEffect(() => { if (status === 'ready') prefetchViews(); }, [status === 'ready']); // eslint-disable-line react-hooks/exhaustive-deps

  // Partage Android (« Partager » depuis une boutique → Garde-robe) : manifest share_target
  // → ouverture avec ?url=… ou ?text=… ; on ouvre l'ajout depuis un lien puis on nettoie l'adresse.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const lien = firstUrl(q.get('url')) || firstUrl(q.get('text')) || firstUrl(q.get('title'));
    if (!lien) return;
    window.history.replaceState(null, '', `${window.location.pathname}#/ajouter`);
    setParams({ lien });
    setView('ajouter');
  }, []);

  const navigate = useCallback((target, p = null) => {
    const alias = ALIASES[target];
    const v = alias ? alias.view : target;
    setParams(alias ? { ...(p || {}), panneau: alias.panneau } : p);
    setView(v);
    if (hashRouting && window.location.hash.replace(/^#\/?/, '').split('?')[0] !== v) window.history.pushState(null, '', `#/${v}`);
    window.scrollTo({ top: 0 });
  }, [hashRouting]);

  const { Comp, fit } = VIEWS[view];
  const activeTab = VIEWS[view].parent || view;

  return (
    <div className="dr-root min-h-screen">
      <header className="dr-glass sticky top-0 z-40 border-b border-[rgba(14,14,16,0.06)]">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-6 px-[var(--dr-space-page)]">
          <button type="button" onClick={() => navigate('dressing')} className="flex items-center gap-2" aria-label="Accueil">
            <AppLogo size={28} />
            <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.02em]">Garde-robe</span>
          </button>
          <nav className="hidden flex-1 justify-center lg:flex">
            <div className="flex items-center gap-0.5 rounded-full border border-line bg-surface-2 p-0.5">
              {TABS.map((v) => (
                <button key={v} type="button" onClick={() => navigate(v)} aria-current={activeTab === v ? 'page' : undefined}
                  className={cx('dr-press h-8 rounded-full px-4 text-[13px] font-medium transition-all',
                    activeTab === v ? 'bg-surface text-ink shadow-[var(--dr-shadow-2)]' : 'text-muted hover:text-ink')}>
                  {VIEWS[v].label}
                </button>
              ))}
            </div>
          </nav>
          <div className="ml-auto flex items-center gap-0.5">
            {analysis.running && (
              <span className="mr-1 hidden items-center gap-2 rounded-full bg-accent-soft px-3 py-1 text-[12px] font-medium text-accent sm:flex" title={analysis.message}>
                <Spinner className="h-3 w-3" /> Analyse IA {analysis.done}/{analysis.total}
              </span>
            )}
            <SyncBadge pending={pending} offline={offline} label={adapter.label} local={adapter.kind === 'local'} syncing={syncing}
              onClick={() => sync()} />
            {HEADER_ICONS.map((v) => {
              const Icon = VIEWS[v].icon;
              return (
                <IconButton key={v} label={VIEWS[v].label} onClick={() => navigate(v)} active={view === v}>
                  <Icon size={19} />
                </IconButton>
              );
            })}
          </div>
        </div>
      </header>

      <main className={cx('mx-auto max-w-[1320px] px-[var(--dr-space-page)]', fit ? 'pt-3 lg:pt-4' : 'dr-safe-bottom pt-8 lg:pb-20 lg:pt-10')}>
        {status === 'loading' && <div className="flex justify-center py-32"><Spinner className="h-6 w-6" /></div>}
        {status === 'error' && (
          <div className="dr-card mx-auto max-w-lg px-6 py-10 text-center">
            <p className="dr-title mb-2 text-[18px]">Chargement impossible</p>
            <p className="mb-6 text-[13px] text-muted">{error}</p>
            <div className="flex justify-center gap-2">
              <Button variant="secondary" onClick={reload}>Réessayer</Button>
              <Button onClick={() => navigate('reglages')}>Réglages</Button>
            </div>
          </div>
        )}
        {status === 'error' && (view === 'reglages' || view === 'connexion') && (
          <Suspense fallback={null}><div className="mt-10">{view === 'connexion' ? <L.connexion navigate={navigate} params={params} /> : <L.reglages navigate={navigate} params={params} />}</div></Suspense>
        )}
        {status === 'ready' && adapter.kind === 'local' && view !== 'reglages' && view !== 'connexion' && !fit && (
          <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-dr-lg border border-line bg-surface-2 px-4 py-3 text-[13px]">
            <span className="min-w-0 flex-1 text-muted"><b className="font-semibold text-ink">Démo locale :</b> ce dressing n’existe que sur cet appareil. Connecte le dépôt GitHub pour retrouver les mêmes pièces sur ordinateur et téléphone.</span>
            <Button size="sm" variant="secondary" onClick={() => navigate('reglages')}>Connecter</Button>
          </div>
        )}
        {status === 'ready' && (
          <Suspense fallback={<div className="flex justify-center py-24"><Spinner className="h-5 w-5" /></div>}>
            <div key={view} className={cx('dr-fade', fit && 'h-full')}><Comp navigate={navigate} params={params} /></div>
          </Suspense>
        )}
      </main>

      {/* Barre d'onglets mobile flottante : 4 onglets, fond opaque (lisible au-dessus des photos) */}
      <nav className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] lg:hidden">
        <div className="mx-auto grid h-[var(--dr-nav-height)] max-w-md grid-cols-4 rounded-dr-xl border border-line bg-surface shadow-[var(--dr-shadow-3)]">
          {TABS.map((v) => {
            const Icon = VIEWS[v].icon;
            return (
              <button key={v} type="button" onClick={() => navigate(v)} aria-current={activeTab === v ? 'page' : undefined}
                className={cx('dr-press flex flex-col items-center justify-center gap-0.5', activeTab === v ? 'text-ink' : 'text-faint')}>
                <Icon size={20} />
                <span className="text-[10px] font-medium">{VIEWS[v].label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <Toasts toasts={toasts} />
    </div>
  );
}

function SyncBadge({ pending, offline, label, local, syncing, onClick }) {
  const title = syncing ? 'Synchronisation…'
    : local ? 'Démo locale : données de cet appareil uniquement'
      : offline ? `Hors ligne · ${pending} en attente`
        : pending ? `${pending} modification(s) en attente · toucher pour synchroniser` : `Synchroniser · ${label}`;
  return (
    <IconButton label={title} onClick={onClick} disabled={syncing} className={cx('relative', syncing && 'disabled:opacity-100')}>
      {offline ? <IconCloudOff size={18} /> : <IconSync size={18} className={syncing ? 'animate-spin' : undefined} />}
      {pending > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warn px-1 text-[10px] text-surface">{pending}</span>}
      {local && !pending && <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-warn" aria-hidden="true" />}
    </IconButton>
  );
}
