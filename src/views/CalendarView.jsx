// Calendrier mensuel : tenue du jour, planification, journal (journal_tenues.json).
// Passer une entrée au statut « porté » incrémente nb_ports et met à jour dernier_port des pièces.

import { useMemo, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { formatDateLong, formatMonth, todayISO } from '../lib/format.js';
import { evaluateOutfit } from '../services/stylingRules.js';
import { weatherLabel } from '../services/weather.js';
import { useWeather } from '../components/useWeather.js';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { GarmentPicker } from '../components/GarmentPicker.jsx';
import { OutfitCollage, RuleBadges } from '../components/Outfit.jsx';
import { Button, Chip, Field, IconButton, SectionTitle, Sheet, cx } from '../components/ui.jsx';
import { IconChevronLeft, IconChevronRight, IconSparkle } from '../components/Icons.jsx';

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

function monthGrid(year, month) {
  const first = new Date(year, month, 1);
  const offset = (first.getDay() + 6) % 7; // lundi = 0
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(todayISO(new Date(year, month, d)));
  while (cells.length % 7) cells.push(null);
  return cells;
}

export function CalendarView({ navigate }) {
  const { entries, garmentsById } = useDressing();
  const weather = useWeather();
  const today = todayISO();
  const [cursor, setCursor] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  const [openDate, setOpenDate] = useState(null);

  const byDate = useMemo(() => Object.fromEntries(entries.map((e) => [e.date, e])), [entries]);
  const cells = monthGrid(cursor.y, cursor.m);
  const prefix = `${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}`;
  const monthEntries = entries.filter((e) => e.date.startsWith(prefix) && e.statut === 'porte');
  const distinct = new Set(monthEntries.flatMap((e) => e.vetements)).size;
  const todayEntry = byDate[today];
  const shift = (n) => setCursor(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });

  return (
    <div>
      <SectionTitle kicker="Journal" title="Calendrier" />

      {/* Tenue du jour */}
      <div className="dr-card mb-10 grid overflow-hidden md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <div className="border-b border-line md:border-b-0 md:border-r">
          {todayEntry?.vetements?.length
            ? <OutfitCollage garments={todayEntry.vetements.map((id) => garmentsById[id]).filter(Boolean)} />
            : <div className="flex aspect-[4/3] items-center justify-center bg-bg text-[13px] text-faint">Aucune tenue notée</div>}
        </div>
        <div className="flex flex-col justify-between gap-6 p-6">
          <div>
            <div className="dr-label mb-2">Tenue du jour · {formatDateLong(today)}</div>
            <p className="dr-title text-[22px]">{todayEntry ? (todayEntry.statut === 'porte' ? 'Portée aujourd’hui' : 'Planifiée') : 'Rien de noté pour l’instant'}</p>
            {todayEntry?.note && <p className="mt-2 text-[13px] text-muted">{todayEntry.note}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setOpenDate(today)}>{todayEntry ? 'Modifier' : 'Noter ma tenue'}</Button>
            <Button variant="secondary" onClick={() => navigate('styliste')}><IconSparkle size={15} /> Suggestions</Button>
          </div>
        </div>
      </div>

      {/* Mois */}
      <div className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-1">
          <IconButton label="Mois précédent" onClick={() => shift(-1)}><IconChevronLeft /></IconButton>
          <h3 className="dr-title w-52 text-center text-[20px] capitalize">{formatMonth(new Date(cursor.y, cursor.m, 1))}</h3>
          <IconButton label="Mois suivant" onClick={() => shift(1)}><IconChevronRight /></IconButton>
        </div>
        <p className="hidden text-[12px] text-muted sm:block">{monthEntries.length} jour(s) notés · {distinct} pièce(s) distinctes</p>
      </div>

      <div className="grid grid-cols-7 overflow-hidden rounded-dr-lg border border-line bg-surface shadow-[var(--dr-shadow-1)] [&>*:nth-child(7n)]:border-r-0">
        {WEEKDAYS.map((d) => <div key={d} className="dr-label border-b border-r border-line py-2 text-center">{d}</div>)}
        {cells.map((iso, i) => {
          if (!iso) return <div key={`x${i}`} className="aspect-square border-b border-r border-line bg-bg sm:aspect-[4/5]" />;
          const e = byDate[iso];
          const thumbs = (e?.vetements || []).map((id) => garmentsById[id]).filter(Boolean).slice(0, 4);
          return (
            <button key={iso} type="button" onClick={() => setOpenDate(iso)}
              className="relative flex aspect-square flex-col border-b border-r border-line p-1 text-left transition-colors hover:bg-surface-2 sm:aspect-[4/5] sm:p-2">
              <span className="flex items-center gap-1 text-[11px] sm:text-[12px]">
                <span className={cx('flex h-5 min-w-5 items-center justify-center rounded-full px-1 tabular-nums', iso === today ? 'bg-ink font-semibold text-surface' : 'text-muted')}>{Number(iso.slice(8))}</span>
                {e && <span className={cx('h-1.5 w-1.5 rounded-full', e.statut === 'porte' ? 'bg-ink' : 'border border-ink')} />}
              </span>
              {thumbs.length > 0 && (
                <div className="mt-auto grid grid-cols-2 gap-0.5">
                  {thumbs.map((g) => <GarmentImage key={g.id} garment={g} className="aspect-square" />)}
                </div>
              )}
            </button>
          );
        })}
      </div>
      <p className="mt-3 flex gap-4 text-[12px] text-muted">
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-ink" /> Portée</span>
        <span className="flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full border border-ink" /> Planifiée</span>
      </p>

      {openDate && <DaySheet key={openDate} date={openDate} entry={byDate[openDate]} forecast={weather.meteo?.jours?.find((j) => j.date === openDate)} onClose={() => setOpenDate(null)} />}
    </div>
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
