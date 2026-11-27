import { useEffect, useState } from 'react';
import { searchCity } from '../services/weather.js';
import { Sheet, Spinner } from './ui.jsx';

/** Recherche de ville (géocodage Open-Meteo) — repli quand la géolocalisation est refusée. */
export function CityPicker({ open, onClose, onPick }) {
  const [q, setQ] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (q.trim().length < 2) { setResults([]); return undefined; }
    const t = setTimeout(async () => {
      setLoading(true); setError(null);
      try { setResults(await searchCity(q)); } catch (e) { setError(e.message); } finally { setLoading(false); }
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  return (
    <Sheet open={open} onClose={onClose} title="Ville pour la météo">
      <input autoFocus className="dr-input mb-4" placeholder="Paris, Lyon, Madrid…" value={q} onChange={(e) => setQ(e.target.value)} />
      {loading && <Spinner />}
      {error && <p className="text-[13px] text-bad">{error}</p>}
      <ul className="divide-y divide-line">
        {results.map((r) => (
          <li key={`${r.lat},${r.lon}`}>
            <button type="button" className="flex w-full items-baseline justify-between gap-3 py-3 text-left hover:text-accent" onClick={() => { onPick(r); onClose(); }}>
              <span>{r.nom}</span><span className="text-[12px] text-muted">{r.region}</span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
