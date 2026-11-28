// Météo Open-Meteo (gratuit, sans clé ni inscription) + géocodage Open-Meteo (ville → coordonnées).
// Open-Meteo ne propose pas de géocodage inverse (coordonnées → ville) : le nom de la position actuelle vient de
// l'API gratuite côté client de BigDataCloud (sans clé ni compte), avec repli sur « Position actuelle ».
// Cache de 30 minutes dans le localStorage pour limiter les appels et fonctionner hors ligne.

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const GEOCODE = 'https://geocoding-api.open-meteo.com/v1/search';
const REVERSE = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const CACHE_KEY = 'dressing:meteo:cache';
const TTL = 30 * 60 * 1000;

// Codes météo WMO → libellé FR
const WMO = {
  0: 'Ciel dégagé', 1: 'Peu nuageux', 2: 'Partiellement nuageux', 3: 'Couvert',
  45: 'Brouillard', 48: 'Brouillard givrant',
  51: 'Bruine légère', 53: 'Bruine', 55: 'Bruine dense', 56: 'Bruine verglaçante', 57: 'Bruine verglaçante dense',
  61: 'Pluie faible', 63: 'Pluie', 65: 'Pluie forte', 66: 'Pluie verglaçante', 67: 'Pluie verglaçante forte',
  71: 'Neige faible', 73: 'Neige', 75: 'Neige forte', 77: 'Grains de neige',
  80: 'Averses faibles', 81: 'Averses', 82: 'Averses violentes', 85: 'Averses de neige', 86: 'Averses de neige fortes',
  95: 'Orage', 96: 'Orage avec grêle', 99: 'Orage violent avec grêle',
};
export const weatherLabel = (code) => WMO[code] ?? '—';

export function getPosition(timeout = 8000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Géolocalisation indisponible sur cet appareil.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
      (e) => reject(new Error(e.code === 1 ? 'Localisation refusée.' : 'Position introuvable.')),
      { enableHighAccuracy: false, timeout, maximumAge: 30 * 60 * 1000 },
    );
  });
}

export async function searchCity(query) {
  if (!query || query.trim().length < 2) return [];
  const params = new URLSearchParams({ name: query.trim(), count: '6', language: 'fr', format: 'json' });
  const res = await fetch(`${GEOCODE}?${params}`);
  if (!res.ok) throw new Error('Recherche de ville indisponible.');
  const data = await res.json();
  return (data.results || []).map((r) => ({
    nom: r.name, region: [r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude,
  }));
}

/** Nom de la ville d'une position (géocodage inverse, ~100 ms) ; null si indisponible. */
export async function reverseCity({ lat, lon }) {
  try {
    const params = new URLSearchParams({ latitude: String(lat), longitude: String(lon), localityLanguage: 'fr' });
    const res = await fetch(`${REVERSE}?${params}`);
    if (!res.ok) return null;
    const d = await res.json();
    return d.city || d.locality || d.principalSubdivision || null;
  } catch {
    return null;
  }
}

/** Renvoie { lieu, actuel:{...}, jours:[{date, tmin, tmax, ressenti_min, ressenti_max, pluie_mm, pluie_proba, vent_max, code}] } */
export async function fetchWeather({ lat, lon, lieu }) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (cached?.key === key && Date.now() - cached.at < TTL) return cached.data;
  } catch { /* cache illisible */ }

  const params = new URLSearchParams({
    latitude: String(lat), longitude: String(lon), timezone: 'auto', forecast_days: '16', wind_speed_unit: 'kmh',
    current: 'temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,relative_humidity_2m',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,apparent_temperature_max,apparent_temperature_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max',
  });
  let data;
  try {
    const res = await fetch(`${FORECAST}?${params}`);
    if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
    data = await res.json();
  } catch (e) {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached?.key === key) return { ...cached.data, stale: true };
    throw new Error(`Météo indisponible (${e.message}).`);
  }

  const d = data.daily;
  const jours = d.time.map((date, i) => ({
    date, code: d.weather_code[i], tmin: d.temperature_2m_min[i], tmax: d.temperature_2m_max[i],
    ressenti_min: d.apparent_temperature_min[i], ressenti_max: d.apparent_temperature_max[i],
    pluie_mm: d.precipitation_sum[i], pluie_proba: d.precipitation_probability_max[i], vent_max: d.wind_speed_10m_max[i],
  }));
  const c = data.current;
  const result = {
    lieu: lieu || 'Position actuelle',
    actuel: {
      temperature: c.temperature_2m, ressenti: c.apparent_temperature, precipitations: c.precipitation,
      probabilite_pluie: jours[0]?.pluie_proba ?? null, vent: c.wind_speed_10m, humidite: c.relative_humidity_2m,
      code_meteo: c.weather_code, libelle: weatherLabel(c.weather_code),
    },
    jours,
  };
  localStorage.setItem(CACHE_KEY, JSON.stringify({ key, at: Date.now(), data: result }));
  return result;
}

/**
 * Contexte météo utilisé par le styliste pour un jour donné (0 = aujourd'hui, 1 = demain…).
 * Aujourd'hui : conditions actuelles ; autres jours : moyenne du ressenti min/max.
 */
export function weatherForDay(meteo, dayIndex = 0) {
  if (!meteo) return null;
  const j = meteo.jours[dayIndex];
  if (dayIndex === 0) return { ...meteo.actuel, lieu: meteo.lieu, date: j?.date, tmin: j?.tmin, tmax: j?.tmax };
  if (!j) return null;
  return {
    lieu: meteo.lieu, date: j.date, temperature: (j.tmin + j.tmax) / 2, ressenti: (j.ressenti_min + j.ressenti_max) / 2,
    precipitations: j.pluie_mm, probabilite_pluie: j.pluie_proba, vent: j.vent_max, code_meteo: j.code,
    libelle: weatherLabel(j.code), tmin: j.tmin, tmax: j.tmax,
  };
}
