// Coquille de navigation : en-tête éditorial (ordinateur) + barre d'onglets (mobile).
// Routage par hash (#/studio) : bouton retour du téléphone fonctionnel, compatible GitHub Pages.

import { useCallback, useEffect, useState } from 'react';
import { useDressing } from './data/DressingStore.jsx';
import { WardrobeView } from './views/WardrobeView.jsx';
import { AddGarmentView } from './views/AddGarmentView.jsx';
import { StylistView } from './views/StylistView.jsx';
import { StudioView } from './views/StudioView.jsx';
import { CalendarView } from './views/CalendarView.jsx';
import { StatsView } from './views/StatsView.jsx';
import { TryOnView } from './views/TryOnView.jsx';
import { SettingsView } from './views/SettingsView.jsx';
import { Button, IconButton, Spinner, Toasts, cx } from './components/ui.jsx';
import { IconCalendar, IconChart, IconCloudOff, IconFigure, IconHanger, IconLayers, IconPlus, IconSettings, IconSparkle, IconSync } from './components/Icons.jsx';

const VIEWS = {
  dressing: { label: 'Dressing', Comp: WardrobeView, icon: IconHanger },
  ajouter: { label: 'Ajouter', Comp: AddGarmentView, icon: IconPlus },
  styliste: { label: 'Styliste', Comp: StylistView, icon: IconSparkle },
  studio: { label: 'Studio', Comp: StudioView, icon: IconLayers },
  calendrier: { label: 'Calendrier', Comp: CalendarView, icon: IconCalendar },
  stats: { label: 'Statistiques', Comp: StatsView, icon: IconChart },
  essayage: { label: 'Essayage', Comp: TryOnView, icon: IconFigure },
  reglages: { label: 'Réglages', Comp: SettingsView, icon: IconSettings },
};
const DESKTOP_NAV = ['dressing', 'styliste', 'studio', 'calendrier', 'essayage', 'stats'];
const MOBILE_NAV = ['dressing', 'studio', 'ajouter', 'styliste', 'calendrier'];
const MOBILE_TOP = ['essayage', 'stats', 'reglages'];

const viewFromHash = (fallback) => {
  const v = window.location.hash.replace(/^#\/?/, '').split('?')[0];
  return VIEWS[v] ? v : fallback;
};

export function Shell({ initialView = 'dressing', hashRouting = true }) {
  const { status, error, toasts, pending, offline, reload, flush, adapter } = useDressing();
  const [view, setView] = useState(() => (hashRouting ? viewFromHash(initialView) : initialView));
  const [params, setParams] = useState(null);

  useEffect(() => {
    if (!hashRouting) return undefined;
    const onHash = () => { setView(viewFromHash(initialView)); setParams(null); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [hashRouting, initialView]);

  const navigate = useCallback((v, p = null) => {
    setParams(p);
    setView(v);
    if (hashRouting && viewFromHash('') !== v) window.history.pushState(null, '', `#/${v}`);
    window.scrollTo({ top: 0 });
  }, [hashRouting]);

  const { Comp } = VIEWS[view];

  return (
    <div className="dr-root min-h-screen">
      <header className="sticky top-0 z-40 border-b border-line bg-[color-mix(in_srgb,var(--dr-color-bg)_92%,transparent)] backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1400px] items-center gap-6 px-[var(--dr-space-page)]">
          <button type="button" onClick={() => navigate('dressing')} className="flex items-baseline gap-2">
            <span className="dr-title whitespace-nowrap text-[1.7rem] italic">Garde-robe</span>
          </button>
          <nav className="hidden flex-1 items-center gap-6 lg:flex">
            {DESKTOP_NAV.map((v) => (
              <button key={v} type="button" onClick={() => navigate(v)}
                className={cx('dr-label py-1 transition-colors hover:text-ink', view === v ? 'border-b border-ink text-ink' : 'border-b border-transparent')}>
                {VIEWS[v].label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1">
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

      <main className="dr-safe-bottom mx-auto max-w-[1400px] px-[var(--dr-space-page)] pt-8 lg:pb-16">
        {status === 'loading' && <div className="flex justify-center py-32"><Spinner className="h-6 w-6" /></div>}
        {status === 'error' && (
          <div className="dr-card mx-auto max-w-lg px-6 py-10 text-center">
            <p className="dr-title mb-2 text-2xl">Chargement impossible</p>
            <p className="mb-6 text-sm text-muted">{error}</p>
            <div className="flex justify-center gap-2">
              <Button variant="secondary" onClick={reload}>Réessayer</Button>
              <Button onClick={() => navigate('reglages')}>Réglages</Button>
            </div>
          </div>
        )}
        {status === 'error' && view === 'reglages' && <div className="mt-10"><SettingsView /></div>}
        {status === 'ready' && <div key={view} className="dr-fade"><Comp navigate={navigate} params={params} /></div>}
      </main>

      {/* Barre d'onglets mobile */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] lg:hidden">
        <div className="mx-auto grid h-[var(--dr-nav-height)] max-w-md grid-cols-5">
          {MOBILE_NAV.map((v) => {
            const Icon = VIEWS[v].icon;
            if (v === 'ajouter') {
              return (
                <button key={v} type="button" onClick={() => navigate(v)} aria-label="Ajouter une pièce" className="flex items-center justify-center">
                  <span className={cx('flex h-11 w-11 items-center justify-center rounded-full', view === v ? 'bg-accent text-surface' : 'bg-ink text-surface')}><IconPlus size={20} /></span>
                </button>
              );
            }
            return (
              <button key={v} type="button" onClick={() => navigate(v)} className={cx('flex flex-col items-center justify-center gap-1', view === v ? 'text-ink' : 'text-faint')}>
                <Icon size={20} />
                <span className="text-[0.6rem] uppercase tracking-[0.12em]">{VIEWS[v].label}</span>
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
      {pending > 0 && <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-warn px-1 text-[0.6rem] text-surface">{pending}</span>}
    </IconButton>
  );
}
