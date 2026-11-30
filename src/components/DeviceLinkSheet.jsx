// « Connecter un autre appareil » : QR code (et lien à copier) contenant la configuration de cet appareil.
// Scanné avec l'appareil photo du téléphone, il ouvre Garde-robe déjà reliée au même dépôt GitHub.

import { useMemo, useState } from 'react';
import { qrMatrix } from '../lib/qr.js';
import { devicePayload, deviceLinkUrl } from '../services/deviceLink.js';
import { Button, Sheet, Toggle } from './ui.jsx';

/** QR code en SVG (modules noirs regroupés en un seul tracé : net à toute taille). */
function QrSvg({ text, size = 264 }) {
  const { n, d } = useMemo(() => {
    const m = qrMatrix(text); // correction d'erreur L = QR le moins dense
    const count = m.length;
    let path = '';
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) if (m[r][c]) path += `M${c + 4} ${r + 4}h1v1h-1z`;
    }
    return { n: count + 8, d: path }; // marge blanche de 4 modules (norme)
  }, [text]);
  return (
    <svg viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" role="img" aria-label="QR code de connexion">
      <rect width={n} height={n} fill="#FFFFFF" />
      <path d={d} fill="#0E0E10" />
    </svg>
  );
}

export function DeviceLinkSheet({ settings, onClose, notify }) {
  const [includeAI, setIncludeAI] = useState(true);
  const url = useMemo(() => deviceLinkUrl(devicePayload(settings, { includeAI })), [settings, includeAI]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      notify('Lien copié. Ouvre-le sur l’autre appareil, puis efface-le de l’endroit où tu l’as collé.');
    } catch {
      notify('Copie impossible : utilise le QR code.', 'error');
    }
  }

  return (
    <Sheet open onClose={onClose} title="Connecter un autre appareil"
      footer={<><Button variant="secondary" onClick={copy}>Copier le lien</Button><Button onClick={onClose}>Terminé</Button></>}>
      <ol className="mb-5 list-decimal space-y-1 pl-5 text-[13px] text-muted">
        <li>Sur le téléphone, ouvre l’appareil photo et scanne ce code.</li>
        <li>Ouvre le lien proposé, puis touche « Connecter cet appareil ».</li>
        <li>Le téléphone affiche alors le même dressing que cet ordinateur.</li>
      </ol>
      <div className="mb-5 flex justify-center rounded-dr-lg border border-line bg-surface p-3">
        <QrSvg text={url} />
      </div>
      <Toggle checked={includeAI} onChange={setIncludeAI} label="Inclure les clés IA et le relais d’import" />
      <p className="mt-4 rounded-dr bg-surface-2 p-3 text-[12px] leading-relaxed text-muted">
        Ce code contient ton token GitHub{includeAI ? ' et tes clés' : ''} : ne le photographie pas et ne le partage pas.
        Il ne transite par aucun serveur : l’app le lit directement dans l’adresse, puis l’efface.
        Sur Android, l’app installée partage les réglages de Chrome : ouvre le lien dans Chrome.
      </p>
    </Sheet>
  );
}
