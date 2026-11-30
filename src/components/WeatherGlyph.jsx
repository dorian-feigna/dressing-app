// Pictogramme météo au trait (même style que Icons.jsx) à partir d'un code WMO d'Open-Meteo.
//   0–1 soleil · 2 soleil voilé · 3 nuages · 45–48 brouillard · 51–67, 80–82 pluie · 71–77, 85–86 neige · 95–99 orage

import { weatherLabel } from '../services/weather.js';

/** Teintes douces par type de temps (option colored) : repérage au premier coup d'œil, sans couleurs criardes. */
export const WEATHER_TONES = {
  soleil: '#D99A16', eclaircies: '#C9962E', nuages: '#7D838C', brouillard: '#959BA4',
  pluie: '#3566D6', neige: '#5E9BD1', orage: '#6A5FB0',
};

const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round' };
const SUN = <><circle cx="12" cy="12" r="3.6" /><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6" /></>;
const CLOUD = <path d="M7.5 18h9a3.5 3.5 0 0 0 .4-7 5 5 0 0 0-9.6 1.3A2.9 2.9 0 0 0 7.5 18z" />;

export function kindOf(code) {
  if (code == null) return null;
  if (code <= 1) return 'soleil';
  if (code === 2) return 'eclaircies';
  if (code === 3) return 'nuages';
  if (code === 45 || code === 48) return 'brouillard';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'neige';
  if (code >= 95) return 'orage';
  return 'pluie';
}

export function WeatherGlyph({ code, size = 16, className, colored = false }) {
  const k = kindOf(code);
  if (!k) return null;
  let paths;
  switch (k) {
    case 'soleil': paths = SUN; break;
    case 'eclaircies': paths = <><circle cx="9" cy="9" r="2.6" /><path d="M9 3.6v1.2M3.6 9h1.2M5.2 5.2l.9.9M12.8 5.2l-.9.9" /><path d="M9 19h8a3 3 0 0 0 .3-6 4.3 4.3 0 0 0-8.2 1.2A2.4 2.4 0 0 0 9 19z" /></>; break;
    case 'nuages': paths = CLOUD; break;
    case 'brouillard': paths = <path d="M4.5 9h15M3.5 12.5h17M5.5 16h13" />; break;
    case 'neige': paths = <><path d="M7.5 14h9a3.2 3.2 0 0 0 .4-6.4 4.6 4.6 0 0 0-8.8 1.2A2.6 2.6 0 0 0 7.5 14z" /><path d="M9 17.5v.01M12 19.5v.01M15 17.5v.01M10.5 21v.01M13.5 21v.01" /></>; break;
    case 'orage': paths = <><path d="M7.5 14h9a3.2 3.2 0 0 0 .4-6.4 4.6 4.6 0 0 0-8.8 1.2A2.6 2.6 0 0 0 7.5 14z" /><path d="M12.5 15l-2 3.5h3l-2 3.5" /></>; break;
    default: paths = <><path d="M7.5 14h9a3.2 3.2 0 0 0 .4-6.4 4.6 4.6 0 0 0-8.8 1.2A2.6 2.6 0 0 0 7.5 14z" /><path d="M9 17l-1 2.5M12.5 17l-1 2.5M16 17l-1 2.5" /></>;
  }
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} {...base} strokeWidth={colored ? 1.8 : 1.5} className={className}
      style={colored ? { color: WEATHER_TONES[k] } : undefined} role="img" aria-label={weatherLabel(code)}>
      <title>{weatherLabel(code)}</title>
      {paths}
    </svg>
  );
}
