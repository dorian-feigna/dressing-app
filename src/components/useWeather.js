// Hook météo : géolocalisation de l'appareil (+ nom de la ville par géocodage inverse), ou ville choisie
// manuellement si refusée / préférée. Prévisions sur 16 jours (Open-Meteo, gratuit, sans clé).

import { useCallback, useEffect, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { fetchWeather, getPosition, reverseCity } from '../services/weather.js';

export function useWeather() {
  const { settings, updateSettings } = useDressing();
  const [state, setState] = useState({ meteo: null, loading: true, error: null, needCity: false });

  const load = useCallback(async (mode = settings.meteo.mode) => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      let coords;
      if (mode === 'manuel' && settings.meteo.lat !== null) {
        coords = { lat: settings.meteo.lat, lon: settings.meteo.lon, lieu: settings.meteo.ville };
      } else {
        try {
          const pos = await getPosition();
          coords = { ...pos, lieu: (await reverseCity(pos)) || 'Position actuelle' };
        } catch (geoErr) {
          if (settings.meteo.lat !== null) coords = { lat: settings.meteo.lat, lon: settings.meteo.lon, lieu: settings.meteo.ville };
          else { setState({ meteo: null, loading: false, error: `${geoErr.message} Choisis une ville.`, needCity: true }); return; }
        }
      }
      const meteo = await fetchWeather(coords);
      setState({ meteo, loading: false, error: null, needCity: false });
    } catch (e) {
      setState({ meteo: null, loading: false, error: e.message, needCity: false });
    }
  }, [settings.meteo]);

  useEffect(() => { load(); }, [load]);

  const chooseCity = useCallback((city) => {
    updateSettings({ ...settings, meteo: { mode: 'manuel', ville: city.nom, lat: city.lat, lon: city.lon } });
  }, [settings, updateSettings]);

  const useGeolocation = useCallback(() => {
    updateSettings({ ...settings, meteo: { ...settings.meteo, mode: 'geo' } });
  }, [settings, updateSettings]);

  return { ...state, reload: load, chooseCity, useGeolocation };
}
