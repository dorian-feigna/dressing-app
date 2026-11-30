// #/embellir : retour d'une image retouchée par l'app Gemini (menu de partage Android → Garde-robe).
// Le service worker a déposé l'image dans le cache « dressing-share » ; la pièce concernée est celle mémorisée
// au moment de l'envoi vers Gemini (48 h), sinon l'utilisateur la choisit.

import { useEffect, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { getPendingEnhance, takeSharedImage } from '../services/enhance.js';
import { EnhanceReview } from '../components/EnhanceReview.jsx';
import { GarmentPicker } from '../components/GarmentPicker.jsx';
import { Button, SectionTitle, Spinner } from '../components/ui.jsx';

export function EnhanceView({ navigate }) {
  const { garmentsById } = useDressing();
  const [image, setImage] = useState(undefined); // undefined = lecture, null = aucune image reçue
  const [garmentId, setGarmentId] = useState(() => {
    const p = getPendingEnhance();
    return p && garmentsById[p.id] ? p.id : null;
  });
  const [picker, setPicker] = useState(false);
  const fileInput = useRef(null);
  const garment = garmentId && garmentsById[garmentId];

  useEffect(() => {
    window.history.replaceState(null, '', `${window.location.pathname}#/embellir`);
    takeSharedImage().then(setImage).catch(() => setImage(null));
  }, []);

  const done = () => navigate('dressing');

  return (
    <div className="mx-auto max-w-lg">
      <SectionTitle kicker="Retouche Gemini" title="Image reçue" />
      <div className="dr-card space-y-4 p-6 text-[14px]">
        {image === undefined && <div className="flex justify-center py-6"><Spinner className="h-5 w-5" /></div>}
        {image === null && (
          <>
            <p>Aucune image n’a été reçue. Choisis l’image retouchée enregistrée sur le téléphone.</p>
            <Button variant="secondary" onClick={() => fileInput.current.click()}>Choisir l’image</Button>
          </>
        )}
        {image && !garment && (
          <>
            <p>Pour quelle pièce est cette image ?</p>
            <Button onClick={() => setPicker(true)}>Choisir la pièce</Button>
          </>
        )}
        {image && garment && <p className="text-muted">Traitement de l’image pour « {garment.nom || garment.id} »…</p>}
        <Button variant="ghost" onClick={done}>Retour au dressing</Button>
      </div>
      <input ref={fileInput} type="file" accept="image/*" className="hidden"
        onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) setImage(f); }} />

      {picker && (
        <GarmentPicker open title="Pièce retouchée" initial={[]} onClose={() => setPicker(false)}
          onConfirm={(ids) => { setPicker(false); if (ids[0]) setGarmentId(ids[0]); }} />
      )}
      {image && garment && <EnhanceReview garment={garment} image={image} onClose={done} onDone={done} />}
    </div>
  );
}
