// #/connexion?c=… : ouverture d'un lien « Connecter un autre appareil » (QR code scanné sur le téléphone).
// Le code est lu une fois puis effacé de l'adresse (le token ne reste pas dans l'historique du navigateur).

import { useEffect, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { applyDevicePayload, decodeDeviceLink } from '../services/deviceLink.js';
import { Button, SectionTitle } from '../components/ui.jsx';

export function ConnectView({ navigate, params }) {
  const { settings, updateSettings, adapter, notify } = useDressing();
  const [{ payload, error }] = useState(() => {
    try { return { payload: decodeDeviceLink(params?.c), error: null }; } catch (e) { return { payload: null, error: e.message }; }
  });

  // Efface le code de l'adresse dès l'affichage
  useEffect(() => { window.history.replaceState(null, '', `${window.location.pathname}#/connexion`); }, []);

  function connect() {
    updateSettings(applyDevicePayload(settings, payload));
    window.history.replaceState(null, '', `${window.location.pathname}#/dressing`);
    navigate('dressing');
    notify(`Appareil connecté à ${payload.gh.o}/${payload.gh.r}. Chargement du dressing…`);
  }

  const rows = payload ? [
    ['Dépôt', `${payload.gh.o}/${payload.gh.r} (branche ${payload.gh.b || 'main'})`],
    ['Clé Gemini', payload.gm ? 'incluse' : 'non incluse'],
    ['IA de secours', payload.sc ? 'incluse' : 'non incluse'],
    ['Relais d’import', payload.ir ? 'inclus' : 'non inclus'],
  ] : [];

  return (
    <div className="mx-auto max-w-lg">
      <SectionTitle kicker="Configuration" title="Connecter cet appareil" />
      {error ? (
        <div className="dr-card p-6">
          <p className="mb-5 text-[14px]">{error}</p>
          <Button variant="secondary" onClick={() => navigate('reglages')}>Ouvrir les réglages</Button>
        </div>
      ) : (
        <div className="dr-card p-6">
          <dl className="mb-5 space-y-2 text-[14px]">
            {rows.map(([k, v]) => (
              <div key={k} className="flex flex-wrap justify-between gap-x-4">
                <dt className="text-muted">{k}</dt><dd className="break-all font-medium">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mb-6 text-[12px] leading-relaxed text-muted">
            Cet appareil affichera le dressing du dépôt ci-dessus.
            {adapter.kind === 'local' ? ' Les données de démo locales restent sur l’appareil mais ne seront plus affichées.' : ' La configuration actuelle de cet appareil sera remplacée.'}
            {' '}La météo et les réglages d’image de cet appareil sont conservés.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={connect}>Connecter cet appareil</Button>
            <Button variant="secondary" onClick={() => navigate('dressing')}>Annuler</Button>
          </div>
        </div>
      )}
    </div>
  );
}
