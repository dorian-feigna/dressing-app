// Styliste IA : météo en direct + occasion (+ photo d'inspiration) → tenues justifiées et contrôlées par les règles.
// Trois moteurs : règles locales (hors ligne, instantané), Gemini (clé gratuite), Claude Desktop (prompt à copier).

import { useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { OCCASIONS } from '../data/schema.js';
import { addDays, formatDateLong, todayISO } from '../lib/format.js';
import { generateOutfits } from '../services/outfitEngine.js';
import { evaluateOutfit } from '../services/stylingRules.js';
import { suggestOutfits } from '../services/ai.js';
import { claudeDesktopStylistPrompt, stylistSystem, stylistUserPrompt } from '../services/prompts.js';
import { isAIReady } from '../services/settings.js';
import { weatherForDay } from '../services/weather.js';
import { useWeather } from '../components/useWeather.js';
import { CityPicker } from '../components/CityPicker.jsx';
import { OutfitCollage, RuleBadges, WeatherCard } from '../components/Outfit.jsx';
import { autoLayout } from '../components/BoardCanvas.jsx';
import { Button, Chip, Empty, SectionTitle, Spinner, cx } from '../components/ui.jsx';
import { IconCopy, IconImage, IconSparkle } from '../components/Icons.jsx';
import { estAuSale } from '../services/laundry.js';

const DAYS = [{ i: 0, label: 'Aujourd’hui' }, { i: 1, label: 'Demain' }, { i: 2, label: 'Après-demain' }];

export function StylistView({ navigate, embedded = false }) {
  const { garments, garmentsById, settings, skillXml, saveOutfit, setJournalEntry, notify, profil } = useDressing();
  const colorimetrie = profil?.colorimetrie || null;
  const weather = useWeather();
  const [day, setDay] = useState(0);
  const [occasion, setOccasion] = useState('Décontracté');
  const [notes, setNotes] = useState('');
  const [engine, setEngine] = useState(isAIReady(settings) ? 'gemini' : 'regles');
  const [inspiration, setInspiration] = useState(null); // { blob, url }
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState('');
  const [cityOpen, setCityOpen] = useState(false);
  const fileRef = useRef(null);

  const date = addDays(todayISO(), day);
  const meteo = useMemo(() => weatherForDay(weather.meteo, day), [weather.meteo, day]);
  const claudePrompt = useMemo(() => claudeDesktopStylistPrompt({ meteo, occasion, date, notes }), [meteo, occasion, date, notes]);

  /** Valide les identifiants renvoyés par l'IA et réévalue chaque tenue avec le moteur local. */
  function validate(raw, source) {
    return (raw?.tenues || []).map((t) => {
      const ids = [...new Set((t.vetements || []).filter((id) => garmentsById[id] && !garmentsById[id].archive && !estAuSale(garmentsById[id])))];
      const rejected = (t.vetements || []).filter((id) => !ids.includes(id));
      return {
        nom: t.nom || 'Proposition', vetements: ids, occasion: t.occasion || occasion, justification: t.justification || '',
        manques: t.manques || [], rejected, source,
        evaluation: evaluateOutfit(ids.map((id) => garmentsById[id]), { meteo, date, colorimetrie }),
      };
    }).filter((t) => t.vetements.length);
  }

  async function run() {
    setLoading(true);
    setResults([]);
    try {
      if (engine === 'regles') {
        const out = generateOutfits(garments, { meteo, occasion, date, count: 3, colorimetrie });
        if (!out.length) notify('Aucune combinaison ne respecte les règles : élargis l’occasion ou complète le dressing.');
        setResults(out);
      } else {
        const { data: raw, model } = await suggestOutfits(settings, {
          system: stylistSystem(skillXml),
          userPrompt: stylistUserPrompt({ garments, meteo, occasion, date, count: 3, inspiration: Boolean(inspiration), notes, colorimetrie }),
          inspirationBlob: inspiration?.blob,
          onStatus: setStatus,
        });
        notify(`Propositions générées par ${model}.`);
        const out = validate(raw, 'ia-gemini');
        if (!out.length) throw new Error('Gemini n’a renvoyé aucune tenue exploitable.');
        setResults(out);
      }
    } catch (e) {
      notify(`${e.message} Bascule sur les règles locales.`, 'error');
      setResults(generateOutfits(garments, { meteo, occasion, date, count: 3, colorimetrie }));
    } finally {
      setLoading(false);
      setStatus('');
    }
  }

  async function keep(t) {
    const items = t.vetements.map((id) => garmentsById[id]);
    const saved = await saveOutfit({ nom: t.nom, vetements: t.vetements, occasion: t.occasion, justification: t.justification, source: t.source, canvas: { ratio: '4:5', fond: '#FFFFFF', calques: autoLayout(items) } });
    notify(`« ${saved.nom} » enregistrée dans tes tenues.`);
    return saved;
  }

  async function wear(t) {
    await setJournalEntry({ date, statut: day === 0 ? 'porte' : 'planifie', tenue_id: null, vetements: t.vetements, note: occasion });
    notify(day === 0 ? 'Tenue du jour enregistrée.' : `Tenue planifiée pour ${formatDateLong(date)}.`);
  }

  return (
    <div>
      {!embedded && <SectionTitle kicker="Styliste" title="Que porter ?" />}
      <DirtyNotice garments={garments} />

      <div className="mb-6 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <WeatherCard meteo={meteo} loading={weather.loading} error={weather.error} onLocate={weather.useGeolocation} onChangeCity={() => setCityOpen(true)} />
        <div className="dr-card space-y-4 p-5">
          <div>
            <div className="dr-label mb-2">Jour</div>
            <div className="flex flex-wrap gap-2">{DAYS.map((d) => <Chip key={d.i} active={day === d.i} onClick={() => setDay(d.i)}>{d.label}</Chip>)}</div>
          </div>
          <div>
            <div className="dr-label mb-2">Occasion</div>
            <div className="flex flex-wrap gap-2">{OCCASIONS.map((o) => <Chip key={o.id} active={occasion === o.id} onClick={() => setOccasion(o.id)}>{o.id}</Chip>)}</div>
          </div>
        </div>
      </div>

      <div className="dr-card mb-8 grid gap-5 p-5 md:grid-cols-[1fr_auto]">
        <div className="space-y-4">
          <div>
            <div className="dr-label mb-2">Moteur</div>
            <div className="flex flex-wrap gap-2">
              <Chip active={engine === 'regles'} onClick={() => setEngine('regles')}>Règles locales</Chip>
              <Chip active={engine === 'gemini'} onClick={() => setEngine('gemini')} disabled={!isAIReady(settings)}>IA (Gemini + secours)</Chip>
              <Chip active={engine === 'claude'} onClick={() => setEngine('claude')}>Claude Desktop</Chip>
            </div>
            {!isAIReady(settings) && <p className="mt-2 text-[12px] text-faint">Ajoute une clé Gemini (ou un fournisseur de secours) dans Réglages pour activer l&apos;IA.</p>}
          </div>
          <input className="dr-input" placeholder="Précisions (facultatif) : rendez-vous client, beaucoup de marche…" value={notes} onChange={(e) => setNotes(e.target.value)} />
          {engine === 'gemini' && (
            <div className="flex items-center gap-3">
              <input ref={fileRef} type="file" accept="image/*" className="hidden"
                onChange={(e) => { const f = e.target.files[0]; if (f) setInspiration({ blob: f, url: URL.createObjectURL(f) }); e.target.value = ''; }} />
              {inspiration ? (
                <>
                  <img src={inspiration.url} alt="Inspiration" className="h-16 w-14 border border-line object-cover" />
                  <span className="text-[12px] text-muted">Silhouette à reproduire avec ton dressing</span>
                  <Button variant="ghost" size="sm" onClick={() => setInspiration(null)}>Retirer</Button>
                </>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => fileRef.current.click()}><IconImage size={15} /> Photo d&apos;inspiration</Button>
              )}
            </div>
          )}
        </div>
        {engine !== 'claude' && (
          <div className="flex items-end">
            <Button size="lg" className="w-full md:w-auto" onClick={run} disabled={loading}>
              {loading ? <Spinner className="border-t-surface" /> : <IconSparkle size={16} />} Composer
            </Button>
          </div>
        )}
      </div>

      {engine === 'claude' && (
        <div className="dr-card dr-fade mb-8 p-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div className="dr-label">Prompt pour Claude Desktop</div>
            <Button size="sm" variant="secondary" onClick={() => navigator.clipboard.writeText(claudePrompt).then(() => notify('Prompt copié.'))}><IconCopy size={15} /> Copier</Button>
          </div>
          <pre className="whitespace-pre-wrap border border-line bg-bg p-4 text-[12px] leading-relaxed text-muted">{claudePrompt}</pre>
          <p className="mt-3 text-[12px] text-faint">Claude lit et écrit directement dans le clone local de dressing-data. Pousse le dépôt puis actualise l&apos;application pour retrouver ses tenues dans le Studio.</p>
        </div>
      )}

      {loading && (
        <div className="flex flex-col items-center gap-3 py-16 text-[13px] text-muted">
          <Spinner className="h-6 w-6" />
          {status || (engine === 'gemini' ? 'L’IA compose tes tenues…' : 'Composition…')}
        </div>
      )}

      {!loading && engine !== 'claude' && results.length === 0 && (
        <Empty title="Prêt à composer">Choisis le jour et l&apos;occasion : chaque proposition est vérifiée par les six règles du référentiel de stylisme.</Empty>
      )}

      <div className="grid gap-8 md:grid-cols-2 xl:grid-cols-3">
        {results.map((t, i) => {
          const items = t.vetements.map((id) => garmentsById[id]).filter(Boolean);
          return (
            <article key={i} className="dr-card dr-fade flex flex-col overflow-hidden transition-shadow hover:shadow-[var(--dr-shadow-2)]" style={{ animationDelay: `${i * 60}ms` }}>
              <OutfitCollage garments={items} />
              <div className="flex flex-1 flex-col p-5">
                <div className="dr-label mb-1">{t.source === 'ia-gemini' ? 'IA' : 'Règles locales'} · {t.occasion}</div>
                <h3 className="dr-title mb-2 text-[18px]">{t.nom}</h3>
                <p className="mb-4 text-[13px] leading-relaxed text-muted">{t.justification}</p>
                {t.manques?.length > 0 && <p className="mb-3 text-[12px] text-warn">Sans équivalent : {t.manques.join(', ')}</p>}
                {t.rejected?.length > 0 && <p className="mb-3 text-[12px] text-faint">Identifiants ignorés (inexistants) : {t.rejected.join(', ')}</p>}
                <div className="mb-5"><RuleBadges evaluation={t.evaluation} /></div>
                <div className={cx('mt-auto flex flex-wrap gap-2')}>
                  <Button size="sm" onClick={() => wear(t)}>{day === 0 ? 'Porter' : 'Planifier'}</Button>
                  <Button size="sm" variant="secondary" onClick={() => keep(t)}>Enregistrer</Button>
                  <Button size="sm" variant="ghost" onClick={async () => { const s = await keep(t); navigate('studio', { outfitId: s.id }); }}>Studio</Button>
                  <Button size="sm" variant="ghost" onClick={() => navigate('essayage', { vetements: t.vetements })}>Essayer</Button>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      <CityPicker open={cityOpen} onClose={() => setCityOpen(false)} onPick={weather.chooseCity} />
    </div>
  );
}

/** Rappel : pièces au sale exclues des propositions. */
function DirtyNotice({ garments }) {
  const n = garments.filter((g) => !g.archive && estAuSale(g)).length;
  if (!n) return null;
  return <p className="-mt-4 mb-6 text-[13px] text-muted">{n} pièce{n > 1 ? 's' : ''} au sale exclue{n > 1 ? 's' : ''} des propositions — passe par le panier à linge du Dressing après une machine.</p>;
}
