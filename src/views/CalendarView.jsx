// Calendrier compact « écran fixe » : la page tient dans la hauteur visible, sans défilement vertical.
// Vues Mois / Semaine / 3 jours, météo Open-Meteo (gratuite, sans clé) par géolocalisation ou ville choisie,
// tenue planifiée ou portée sur chaque créneau (journal_tenues.json).
// Passer une entrée au statut « porté » incrémente nb_ports et met à jour dernier_port des pièces.
//
// Découpage (CSS) : la racine .dr-fit-screen a une hauteur calculée (100dvh − en-tête − barre d'onglets mobile)
// et se partage en deux rangées flex : barre d'outils (hauteur naturelle, shrink-0) + grille (flex-1, min-h-0).
// La grille utilise des pistes fractionnaires : Mois = 7 colonnes × n semaines (repeat(n, minmax(0, 1fr))),
// Semaine = 7 colonnes × 1 rangée, 3 jours = 3 colonnes × 1 rangée. Chaque case a overflow-hidden : son contenu
// (vignettes de la tenue) se réduit à la place disponible au lieu d'allonger la page.
// Aucun texte n'est tronqué : les libellés passent à la ligne. Chaque case est un conteneur (@container) :
// la taille du pictogramme et des températures s'adapte à la largeur réelle de la case (téléphone ou ordinateur).

import { useMemo, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { addDays, formatDateLong, formatMonth, parseISO, todayISO } from '../lib/format.js';
import { evaluateOutfit } from '../services/stylingRules.js';
import { weatherLabel } from '../services/weather.js';
import { useWeather } from '../components/useWeather.js';
import { CityPicker } from '../components/CityPicker.jsx';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { GarmentPicker } from '../components/GarmentPicker.jsx';
import { OutfitCollage, RuleBadges } from '../components/Outfit.jsx';
import { WeatherGlyph } from '../components/WeatherGlyph.jsx';
import { Button, Chip, Field, IconButton, Segmented, Sheet, cx } from '../components/ui.jsx';
import { IconChevronLeft, IconChevronRight, IconLocation, IconPlus } from '../components/Icons.jsx';

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];
const MODES = [{ value: 'mois', label: 'Mois' }, { value: 'semaine', label: 'Semaine' }, { value: '3j', label: '3 jours' }];
const dfWeekday = new Intl.DateTimeFormat('fr-FR', { weekday: 'short' });
const dfRange = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short' });

/** Lundi de la semaine d'une date ISO. */
const mondayOf = (iso) => addDays(iso, -((parseISO(iso).getDay() + 6) % 7));

/** Cases du mois (null = hors mois), complétées à des semaines entières. */
function monthCells(year, month) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(todayISO(new Date(year, month, d)));
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function CalendarView() {
  const { entries, garmentsById } = useDressing();
  const weather = useWeather();
  const today = todayISO();
  const [mode, setMode] = useState(() => (window.matchMedia?.('(max-width: 640px)').matches ? '3j' : 'semaine'));
  const [anchor, setAnchor] = useState(today); // date de référence de la période affichée
  const [openDate, setOpenDate] = useState(null);
  const [cityPicker, setCityPicker] = useState(false);

  const byDate = useMemo(() => Object.fromEntries(entries.map((e) => [e.date, e])), [entries]);
  const forecast = useMemo(() => Object.fromEntries((weather.meteo?.jours || []).map((j) => [j.date, j])), [weather.meteo]);

  // Période affichée
  const a = parseISO(anchor);
  let days, title;
  if (mode === 'mois') {
    days = monthCells(a.getFullYear(), a.getMonth());
    title = formatMonth(new Date(a.getFullYear(), a.getMonth(), 1));
  } else {
    const start = mode === 'semaine' ? mondayOf(anchor) : anchor;
    const n = mode === 'semaine' ? 7 : 3;
    days = Array.from({ length: n }, (_, i) => addDays(start, i));
    title = `${dfRange.format(parseISO(days[0]))} – ${dfRange.format(parseISO(days[n - 1]))}`;
  }
  const shift = (dir) => {
    if (mode === 'mois') { const d = new Date(a.getFullYear(), a.getMonth() + dir, 1); setAnchor(todayISO(d)); }
    else setAnchor(addDays(anchor, dir * (mode === 'semaine' ? 7 : 3)));
  };
  const cols = mode === '3j' ? 3 : 7;
  const rows = mode === 'mois' ? days.length / 7 : 1;

  return (
    <div className="dr-fit-screen gap-3">
      {/* Barre d'outils. Téléphone : période + « Aujourd'hui » / sélecteur de vue + ajout / carte météo.
          Ordinateur : une seule ligne (ordre rétabli par les classes sm:order-*). */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center">
          <IconButton label="Période précédente" onClick={() => shift(-1)}><IconChevronLeft size={18} /></IconButton>
          <h1 className="dr-title min-w-[8.5rem] whitespace-nowrap text-center text-[16px] capitalize sm:min-w-[11rem] sm:text-[19px]">{title}</h1>
          <IconButton label="Période suivante" onClick={() => shift(1)}><IconChevronRight size={18} /></IconButton>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setAnchor(today)}>Aujourd’hui</Button>
        <span className="order-1 h-0 basis-full sm:hidden" aria-hidden="true" />
        <Button size="sm" className="order-3 shrink-0 sm:order-last" onClick={() => setOpenDate(today)} aria-label="Noter la tenue du jour"><IconPlus size={14} /><span className="hidden sm:inline"> Tenue du jour</span></Button>
        <div className="order-2 min-w-0 flex-1 sm:order-none sm:flex-none">
          <Segmented value={mode} onChange={setMode} options={MODES} className="w-full sm:w-auto [&>button]:flex-1" />
        </div>
        <WeatherNow weather={weather} todayForecast={forecast[today]} onCity={() => setCityPicker(true)} />
      </div>

      {/* Grille : remplit toute la hauteur restante */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-dr-lg border border-line bg-surface shadow-[var(--dr-shadow-1)]">
        {mode === 'mois' && (
          <div className="grid shrink-0 grid-cols-7 border-b border-line">
            {WEEKDAYS.map((d) => <div key={d} className="dr-label py-1.5 text-center">{d}</div>)}
          </div>
        )}
        <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridTemplateRows: `repeat(${rows}, minmax(0, 1fr))` }}>
          {days.map((iso, i) => (iso
            ? <DayCell key={iso} iso={iso} today={today} entry={byDate[iso]} forecast={forecast[iso]} garmentsById={garmentsById}
                large={mode !== 'mois'} last={(i + 1) % cols === 0} onOpen={() => setOpenDate(iso)} />
            : <div key={`x${i}`} className={cx('border-b border-r border-line bg-bg', (i + 1) % cols === 0 && 'border-r-0')} />))}
        </div>
      </div>
      <p className="flex shrink-0 gap-4 text-[11px] text-muted">
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-ink" /> Portée</span>
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full border border-ink" /> Planifiée</span>
        <span className="hidden sm:inline">Prévisions Open-Meteo sur 16 jours</span>
      </p>

      {openDate && <DaySheet key={openDate} date={openDate} entry={byDate[openDate]} forecast={forecast[openDate]} onClose={() => setOpenDate(null)} />}
      {cityPicker && <CityPicker open onClose={() => setCityPicker(false)} onPick={weather.chooseCity} />}
    </div>
  );
}

/** Météo actuelle : grand pictogramme et température, libellé, min/max du jour et ville (passent à la ligne). */
function WeatherNow({ weather, todayForecast, onCity }) {
  const now = weather.meteo?.actuel;
  return (
    <div className="order-4 flex w-full min-w-0 items-center gap-3 rounded-dr-lg border border-line bg-surface px-3 py-2 sm:order-none sm:ml-auto sm:w-auto sm:max-w-md">
      {weather.loading ? <span className="flex-1 text-[13px] text-muted">Météo…</span> : now ? (
        <>
          <WeatherGlyph code={now.code_meteo} size={34} colored className="shrink-0" />
          <span className="shrink-0 text-[28px] font-semibold leading-none tracking-[-0.02em] tabular-nums" title={`Ressenti ${Math.round(now.ressenti)}°`}>{Math.round(now.temperature)}°</span>
          <span className="min-w-0 flex-1 leading-snug">
            <span className="block text-[13px] font-medium">
              {now.libelle}
              {todayForecast && <span className="whitespace-nowrap font-normal text-muted"> · {Math.round(todayForecast.tmax)}° / {Math.round(todayForecast.tmin)}°</span>}
            </span>
            <button type="button" onClick={onCity} className="mt-0.5 flex items-start gap-1 text-left text-[12px] text-muted hover:text-ink" title="Changer de ville">
              <IconLocation size={13} className="mt-px shrink-0" /><span className="break-words">{weather.meteo.lieu}</span>
            </button>
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 break-words text-[13px] text-muted" title={weather.error || ''}>{weather.error ? 'Météo indisponible : choisis une ville.' : 'Météo indisponible.'}</span>
      )}
      <span className="flex shrink-0 items-center">
        <IconButton label="Météo de ma position" onClick={weather.useGeolocation}><IconLocation size={17} /></IconButton>
        <Button size="sm" variant="secondary" onClick={onCity}>Ville</Button>
      </span>
    </div>
  );
}

/** Pictogramme goutte (probabilité de pluie). */
const Drop = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true"><path d="M12 3.5c3.2 4 5.5 7.2 5.5 10a5.5 5.5 0 0 1-11 0c0-2.8 2.3-6 5.5-10z" /></svg>
);

/**
 * Case d'un jour : date, météo prévue (pictogramme en couleur, max en gras, min en gris, pluie probable),
 * statut, tenue (vignettes réduites à la place disponible). Tailles selon la largeur de la case (@container).
 */
function DayCell({ iso, today, entry, forecast, garmentsById, large, last, onOpen }) {
  const items = (entry?.vetements || []).map((id) => garmentsById[id]).filter(Boolean);
  const isToday = iso === today;
  const rain = forecast?.pluie_proba;
  return (
    <button type="button" onClick={onOpen}
      className={cx('@container flex min-h-0 min-w-0 flex-col overflow-hidden border-b border-r border-line p-1 text-left transition-colors hover:bg-surface-2 @min-[6rem]:p-1.5', last && 'border-r-0', iso < today && 'bg-bg/40')}>
      <span className="flex shrink-0 items-start justify-between gap-1">
        <span className="flex flex-col items-start leading-tight">
          {large && <span className="px-0.5 text-[10px] font-medium uppercase tracking-[0.04em] text-muted @min-[6rem]:text-[11px]">{dfWeekday.format(parseISO(iso))}</span>}
          <span className={cx('flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-[12px] tabular-nums @min-[6rem]:text-[13px]',
            isToday ? 'bg-ink font-semibold text-surface' : large ? 'font-semibold text-ink' : 'text-muted')}>
            {Number(iso.slice(8))}
          </span>
        </span>
        {entry && <span className={cx('mt-1 h-2 w-2 shrink-0 rounded-full', entry.statut === 'porte' ? 'bg-ink' : 'border border-ink')} title={entry.statut === 'porte' ? 'Portée' : 'Planifiée'} />}
      </span>
      {forecast && (
        <span className="mt-1 flex shrink-0 flex-wrap items-center gap-x-1.5 gap-y-0.5" title={`${weatherLabel(forecast.code)} · ${Math.round(forecast.tmin)}° / ${Math.round(forecast.tmax)}°`}>
          <WeatherGlyph code={forecast.code} colored size={20}
            className={cx('shrink-0', large ? 'h-6 w-6 @min-[6rem]:h-8 @min-[6rem]:w-8' : 'h-4 w-4 @min-[5rem]:h-5 @min-[5rem]:w-5')} />
          <span className="flex flex-wrap items-baseline gap-x-1 leading-none tabular-nums">
            <span className={cx('font-semibold text-ink', large ? 'text-[15px] @min-[6rem]:text-[19px]' : 'text-[12px] @min-[5rem]:text-[14px]')}>{Math.round(forecast.tmax)}°</span>
            <span className={cx('text-muted', large ? 'text-[12px] @min-[6rem]:text-[14px]' : 'text-[10px] @min-[5rem]:text-[12px]')}>{Math.round(forecast.tmin)}°</span>
          </span>
        </span>
      )}
      {large && rain != null && rain >= 20 && (
        <span className="mt-0.5 flex shrink-0 items-center gap-0.5 text-[11px] font-medium tabular-nums text-[#3566D6] @min-[6rem]:text-[12px]" title="Probabilité de pluie">
          <Drop className="h-2.5 w-2.5 shrink-0 @min-[6rem]:h-3 @min-[6rem]:w-3" />
          <span className="whitespace-nowrap">{rain}<span className="hidden @min-[6rem]:inline">{' '}</span>%</span>
        </span>
      )}
      {items.length > 0 && (
        <span className="mt-1 grid min-h-0 flex-1 grid-cols-2 content-start gap-0.5">
          {items.slice(0, large ? 6 : 4).map((g) => <GarmentImage key={g.id} garment={g} className="aspect-square min-h-0" />)}
        </span>
      )}
      {large && entry?.note && <span className="mt-1 shrink-0 break-words text-[11px] leading-snug text-faint">{entry.note}</span>}
    </button>
  );
}

function DaySheet({ date, entry, forecast, onClose }) {
  const { outfits, garmentsById, setJournalEntry, deleteJournalEntry, notify, profil } = useDressing();
  const today = todayISO();
  const [draft, setDraft] = useState(() => entry || { date, statut: date <= today ? 'porte' : 'planifie', tenue_id: null, vetements: [], note: '' });
  const [picker, setPicker] = useState(false);
  const items = draft.vetements.map((id) => garmentsById[id]).filter(Boolean);
  const meteo = forecast ? { ressenti: (forecast.ressenti_min + forecast.ressenti_max) / 2, precipitations: forecast.pluie_mm, probabilite_pluie: forecast.pluie_proba, vent: forecast.vent_max } : null;

  async function save() {
    await setJournalEntry(draft);
    notify('Journal mis à jour.');
    onClose();
  }

  return (
    <Sheet open onClose={onClose} title={formatDateLong(date)} wide
      footer={<>
        {entry && <Button variant="danger" className="mr-auto" onClick={async () => { await deleteJournalEntry(date); onClose(); }}>Supprimer</Button>}
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        <Button onClick={save} disabled={!draft.vetements.length}>Enregistrer</Button>
      </>}>
      {forecast && (
        <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-dr-lg border border-line bg-surface-2 px-4 py-3">
          <WeatherGlyph code={forecast.code} size={40} colored className="shrink-0" />
          <span className="leading-none tabular-nums">
            <span className="text-[26px] font-semibold tracking-[-0.02em]">{Math.round(forecast.tmax)}°</span>
            <span className="ml-1.5 text-[16px] text-muted">{Math.round(forecast.tmin)}°</span>
          </span>
          <span className="min-w-0 flex-1 text-[13px] leading-snug">
            <span className="block font-medium">{weatherLabel(forecast.code)}</span>
            <span className="text-muted">Pluie {forecast.pluie_proba ?? '—'} %{forecast.vent_max != null && ` · vent ${Math.round(forecast.vent_max)} km/h`}</span>
          </span>
        </div>
      )}
      <div className="mb-6 flex gap-2">
        <Chip active={draft.statut === 'porte'} onClick={() => setDraft({ ...draft, statut: 'porte' })} disabled={date > today}>Portée</Chip>
        <Chip active={draft.statut === 'planifie'} onClick={() => setDraft({ ...draft, statut: 'planifie' })}>Planifiée</Chip>
      </div>

      {outfits.length > 0 && (
        <div className="mb-6">
          <div className="dr-label mb-2">Depuis mes tenues</div>
          <div className="dr-scroll-x flex gap-3">
            {outfits.map((o) => (
              <button key={o.id} type="button" onClick={() => setDraft({ ...draft, tenue_id: o.id, vetements: o.vetements })}
                className={cx('w-28 shrink-0 text-left', draft.tenue_id === o.id ? 'opacity-100' : 'opacity-70 hover:opacity-100')}>
                <OutfitCollage garments={o.vetements.map((id) => garmentsById[id]).filter(Boolean)} className={cx('border', draft.tenue_id === o.id ? 'border-ink' : 'border-line')} />
                <span className="mt-1 block break-words text-[12px] leading-snug">{o.nom}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="mb-3 flex items-center justify-between">
        <div className="dr-label">Pièces ({items.length}){draft.vetements.length > items.length && <span className="ml-2 normal-case tracking-normal text-faint">+ {draft.vetements.length - items.length} pièce(s) supprimée(s)</span>}</div>
        <Button size="sm" variant="secondary" onClick={() => setPicker(true)}>Choisir les pièces</Button>
      </div>
      {items.length ? (
        <>
          <OutfitCollage garments={items} className="mb-4 max-w-sm border border-line" />
          <RuleBadges evaluation={evaluateOutfit(items, { meteo, date, colorimetrie: profil?.colorimetrie })} />
        </>
      ) : <p className="text-[13px] text-faint">Sélectionne une tenue enregistrée ou des pièces.</p>}

      <Field label="Note" className="mt-6"><input className="dr-input" value={draft.note} onChange={(e) => setDraft({ ...draft, note: e.target.value })} placeholder="Occasion, ressenti, remarque…" /></Field>

      {picker && <GarmentPicker open initial={draft.vetements} onClose={() => setPicker(false)} onConfirm={(ids) => setDraft({ ...draft, vetements: ids, tenue_id: null })} />}
    </Sheet>
  );
}
