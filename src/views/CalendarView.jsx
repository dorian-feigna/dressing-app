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
const dfDay = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric' });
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
  const now = weather.meteo?.actuel;

  return (
    <div className="dr-fit-screen gap-3">
      {/* Barre d'outils : période, navigation, vue, météo */}
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex items-center">
          <IconButton label="Période précédente" onClick={() => shift(-1)}><IconChevronLeft size={18} /></IconButton>
          <h1 className="dr-title min-w-[8.5rem] text-center text-[16px] capitalize sm:min-w-[11rem] sm:text-[19px]">{title}</h1>
          <IconButton label="Période suivante" onClick={() => shift(1)}><IconChevronRight size={18} /></IconButton>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setAnchor(today)}>Aujourd’hui</Button>
        <Segmented value={mode} onChange={setMode} options={MODES} />
        <div className="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-[12px] sm:flex-none">
          {weather.loading ? <span className="text-muted">Météo…</span> : now ? (
            <span className="flex min-w-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1" title={`${now.libelle} · ressenti ${Math.round(now.ressenti)}°`}>
              <WeatherGlyph code={now.code_meteo} size={15} />
              <span className="font-semibold tabular-nums">{Math.round(now.temperature)}°</span>
              <span className="truncate text-muted">{weather.meteo.lieu}</span>
            </span>
          ) : <span className="hidden min-w-0 truncate text-muted sm:inline" title={weather.error || ''}>{weather.error ? 'Météo : choisis une ville' : 'Météo indisponible'}</span>}
          <IconButton label="Météo de ma position" onClick={weather.useGeolocation}><IconLocation size={16} /></IconButton>
          <Button size="sm" variant="secondary" onClick={() => setCityPicker(true)}>Ville</Button>
          <Button size="sm" onClick={() => setOpenDate(today)} aria-label="Noter la tenue du jour"><IconPlus size={14} /><span className="hidden sm:inline"> Tenue du jour</span></Button>
        </div>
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

/** Case d'un jour : date, météo prévue, statut, tenue (vignettes réduites à la place disponible). */
function DayCell({ iso, today, entry, forecast, garmentsById, large, last, onOpen }) {
  const items = (entry?.vetements || []).map((id) => garmentsById[id]).filter(Boolean);
  const isToday = iso === today;
  return (
    <button type="button" onClick={onOpen}
      className={cx('flex min-h-0 min-w-0 flex-col overflow-hidden border-b border-r border-line p-1 text-left transition-colors hover:bg-surface-2 sm:p-1.5', last && 'border-r-0', iso < today && 'bg-bg/40')}>
      <span className="flex shrink-0 items-center gap-1 text-[11px]">
        <span className={cx('flex h-5 min-w-5 items-center justify-center rounded-full px-1 tabular-nums', isToday ? 'bg-ink font-semibold text-surface' : 'text-muted')}>
          {large ? dfDay.format(parseISO(iso)) : Number(iso.slice(8))}
        </span>
        {entry && <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', entry.statut === 'porte' ? 'bg-ink' : 'border border-ink')} />}
        {forecast && (
          <span className="ml-auto flex items-center gap-0.5 text-muted" title={weatherLabel(forecast.code)}>
            <WeatherGlyph code={forecast.code} size={large ? 15 : 12} />
            <span className="hidden tabular-nums sm:inline">{Math.round(forecast.tmax)}°</span>
          </span>
        )}
      </span>
      {large && forecast && (
        <span className="mt-0.5 shrink-0 truncate text-[11px] text-muted">
          {Math.round(forecast.tmin)}° / {Math.round(forecast.tmax)}° · pluie {forecast.pluie_proba ?? '—'} %
        </span>
      )}
      {items.length > 0 && (
        <span className={cx('mt-1 grid min-h-0 flex-1 gap-0.5', large ? 'grid-cols-2 content-start' : 'grid-cols-2')}>
          {items.slice(0, large ? 6 : 4).map((g) => <GarmentImage key={g.id} garment={g} className="aspect-square min-h-0" />)}
        </span>
      )}
      {large && entry?.note && <span className="mt-1 shrink-0 truncate text-[11px] text-faint">{entry.note}</span>}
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
        <p className="mb-5 text-[13px] text-muted">Prévision : {weatherLabel(forecast.code)}, {Math.round(forecast.tmin)}° / {Math.round(forecast.tmax)}°, pluie {forecast.pluie_proba ?? '—'} %.</p>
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
                <span className="mt-1 block truncate text-[12px]">{o.nom}</span>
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
