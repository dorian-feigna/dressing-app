// Coquille de navigation : en-tête éditorial (ordinateur) + barre d'onglets (mobile).
// Routage par hash (#/studio) : bouton retour du téléphone fonctionnel, compatible GitHub Pages.

import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { useDressing } from './data/DressingStore.jsx';
import { WardrobeView } from './views/WardrobeView.jsx';
import { Button, IconButton, Spinner, Toasts, cx } from './components/ui.jsx';
import { IconCalendar, IconChart, IconCloudOff, IconFigure, IconHanger, IconLayers, IconPlus, IconSettings, IconSparkle, IconSync, IconUser } from './components/Icons.jsx';
import { firstUrl } from './services/productImport.js';

// Vue d'accueil (Dressing) dans le paquet principal ; les autres sont chargées à la demande, puis
// préchargées en arrière-plan une fois l'app affichée (navigation instantanée et disponibles hors ligne).
const LOADERS = {
  ajouter: () => import('./views/AddGarmentView.jsx').then((m) => ({ default: m.AddGarmentView })),
  styliste: () => import('./views/StylistView.jsx').then((m) => ({ default: m.StylistView })),
  studio: () => import('./views/StudioView.jsx').then((m) => ({ default: m.StudioView })),
  calendrier: () => import('./views/CalendarView.jsx').then((m) => ({ default: m.CalendarView })),
  stats: () => import('./views/StatsView.jsx').then((m) => ({ default: m.StatsView })),
  essayage: () => import('./views/TryOnView.jsx').then((m) => ({ default: m.TryOnView })),
  profil: () => import('./views/ProfileView.jsx').then((m) => ({ default: m.ProfileView })),
  reglages: () => import('./views/SettingsView.jsx').then((m) => ({ default: m.SettingsView })),
};
const L = Object.fromEntries(Object.entries(LOADERS).map(([k, load]) => [k, lazy(load)]));

const VIEWS = {
  dressing: { label: 'Dressing', Comp: WardrobeView, icon: IconHanger },
  ajouter: { label: 'Ajouter', Comp: L.ajouter, icon: IconPlus },
  styliste: { label: 'Styliste', Comp: L.styliste, icon: IconSparkle },
  studio: { label: 'Studio', Comp: L.studio, icon: IconLayers },
  calendrier: { label: 'Calendrier', Comp: L.calendrier, icon: IconCalendar },
  stats: { label: 'Statistiques', Comp: L.stats, icon: IconChart },
  essayage: { label: 'Essayage', Comp: L.essayage, icon: IconFigure },
  profil: { label: 'Profil', Comp: L.profil, icon: IconUser },
  reglages: { label: 'Réglages', Comp: L.reglages, icon: IconSettings },
};

/** Précharge toutes les vues quand le navigateur est inactif. */
function prefetchViews() {
  const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 1500));
  idle(() => {
    Object.values(LOADERS).forEach((load) => load().catch(() => {}));
    import('./components/RetouchEditor.jsx').catch(() => {});
  });
}
const DESKTOP_NAV = ['dressing', 'styliste', 'studio', 'calendrier', 'essayage', 'profil', 'stats'];
const MOBILE_NAV = ['dressing', 'studio', 'ajouter', 'styliste', 'calendrier'];
const MOBILE_TOP = ['essayage', 'profil', 'stats', 'reglages'];

const viewFromHash = (fallback) => {
  const v = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return VIEWS[v] ? v : fallback;
};

export function Shell({ initialView = 'dressing', hashRouting = true }) {
  const { status, error, toasts, pending, offline, reload, flush, adapter, analysis } = useDressing();
  const [view, setView] = useState(() => (hashRouting ? viewFromHash(initialView) : initialView));
  const [params, setParams] = useState(null);

  useEffect(() => {
    if (!hashRouting) return undefined;
    const onHash = () => { setView(viewFromHash(initialView)); setParams(null); };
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

  const navigate = useCallback((v, p = null) => {
    setParams(p);
    setView(v);
    if (hashRouting && viewFromHash('') !== v) window.history.pushState(null, '', `#/${v}`);
    window.scrollTo({ top: 0 });
  }, [hashRouting]);

  const { Comp } = VIEWS[view];

  return (
    <div className="dr-root min-h-screen">
      <header className="dr-glass sticky top-0 z-40 border-b border-[rgba(14,14,16,0.06)]">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center gap-6 px-[var(--dr-space-page)]">
          <button type="button" onClick={() => navigate('dressing')} className="flex items-center gap-2" aria-label="Accueil">
            <span className="flex h-7 w-7 items-center justify-center rounded-[8px] bg-ink text-surface"><IconHanger size={16} /></span>
            <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.02em]">Garde-robe</span>
          </button>
          <nav className="hidden flex-1 justify-center lg:flex">
            <div className="flex items-center gap-0.5 rounded-full border border-line bg-surface-2 p-0.5">
              {DESKTOP_NAV.map((v) => (
                <button key={v} type="button" onClick={() => navigate(v)}
                  className={cx('dr-press h-8 rounded-full px-3.5 text-[13px] font-medium transition-all',
                    view === v ? 'bg-surface text-ink shadow-[var(--dr-shadow-2)]' : 'text-muted hover:text-ink')}>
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
            <SyncBadge pending={pending} offline={offline} label={adapter.label}
              onClick={async () => { if (pending) await flush(); await reload(); }} />
            {MOBILE_TOP.map((v) => {
              const Icon = VIEWS[v].icon;
              return (
                <IconButton key={v} label={VIEWS[v].label} onClick={() => navigate(v)} active={view === v}
                  className={cx(v !== 'reglages' && 'lg:hidden')}>
                  <Icon size={19} />
                </IconButton>
              );
            })}
            <span className="ml-2 hidden lg:block"><Button size="sm" onClick={() => navigate('ajouter')}><IconPlus size={15} /> Ajouter</Button></span>
          </div>
        </div>
      </header>

      <main className="dr-safe-bottom mx-auto max-w-[1320px] px-[var(--dr-space-page)] pt-8 lg:pb-20 lg:pt-10">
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
        {status === 'error' && view === 'reglages' && (
          <Suspense fallback={null}><div className="mt-10"><L.reglages navigate={navigate} params={params} /></div></Suspense>
        )}
        {status === 'ready' && (
          <Suspense fallback={<div className="flex justify-center py-24"><Spinner className="h-5 w-5" /></div>}>
            <div key={view} className="dr-fade"><Comp navigate={navigate} params={params} /></div>
          </Suspense>
        )}
      </main>

      {/* Barre d'onglets mobile flottante */}
      <nav className="fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] lg:hidden">
        <div className="dr-glass mx-auto grid h-[var(--dr-nav-height)] max-w-md grid-cols-5 rounded-dr-xl border border-[rgba(14,14,16,0.06)] shadow-[var(--dr-shadow-3)]">
          {MOBILE_NAV.map((v) => {
            const Icon = VIEWS[v].icon;
            if (v === 'ajouter') {
              return (
                <button key={v} type="button" onClick={() => navigate(v)} aria-label="Ajouter une pièce" className="dr-press flex items-center justify-center">
                  <span className={cx('flex h-11 w-11 items-center justify-center rounded-full shadow-[var(--dr-shadow-2)]', view === v ? 'bg-accent text-surface' : 'bg-ink text-surface')}><IconPlus size={20} /></span>
                </button>
              );
            }
            return (
              <button key={v} type="button" onClick={() => navigate(v)} className={cx('dr-press flex flex-col items-center justify-center gap-0.5', view === v ? 'text-ink' : 'text-faint')}>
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

function SyncBadge({ pending, offline, label, onClick }) {
  const title = offline ? `Hors ligne · ${pending} en attente` : pending ? `${pending} modification(s) en attente` : `Synchronisé · ${label}`;
  return (
    <IconButton label={title} onClick={onClick} className="relative">
      {offline ? <IconCloudOff size={18} /> : <IconSync size={18} />}
      {pending > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warn px-1 text-[10px] text-surface">{pending}</span>}
    </IconButton>
  );
}
