// « Embellir avec Gemini » (étape 1) : envoie la photo brute de la pièce et le prompt « boutique en ligne »
// vers l'app Gemini du téléphone. Aucun appel à l'API Gemini : 0 €, quota de la clé API intact.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { STYLES, buildEnhancePrompt, setPendingEnhance } from '../services/enhance.js';
import { blobToCanvas, canvasToBlob, downloadBlob } from '../lib/image.js';
import { Button, Segmented, Sheet, Spinner } from './ui.jsx';

const STYLE_PREF = 'dressing:embellir:style';

/** Photo à envoyer : photo brute conservée, sinon photo d'origine, sinon découpe posée sur fond blanc (JPEG). */
async function photoToSend(garment, getImageUrl) {
  const blobOf = async (p) => { const u = p && await getImageUrl(p); return u ? (await fetch(u)).blob() : null; };
  const raw = await blobOf(garment.photo_brute_path) || await blobOf(garment.original_path);
  if (raw) return { blob: raw, brute: true };
  const cut = await blobOf(garment.image_path);
  if (!cut) return null;
  const c = await blobToCanvas(cut);
  const out = document.createElement('canvas');
  out.width = c.width; out.height = c.height;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(c, 0, 0);
  return { blob: await canvasToBlob(out, 'image/jpeg', 0.92), brute: false };
}

export function EnhanceLauncher({ garment, onClose, onImported }) {
  const { getImageUrl, notify } = useDressing();
  const [style, setStyle] = useState(() => localStorage.getItem(STYLE_PREF) || 'plat');
  const [photo, setPhoto] = useState(undefined); // undefined = chargement, null = introuvable
  const [sent, setSent] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);
  const fileInput = useRef(null);
  const prompt = useMemo(() => buildEnhancePrompt(garment, { style }), [garment, style]);

  useEffect(() => {
    let alive = true;
    photoToSend(garment, getImageUrl)
      .then((p) => alive && setPhoto(p ? { ...p, url: URL.createObjectURL(p.blob) } : null))
      .catch(() => alive && setPhoto(null));
    return () => { alive = false; };
  }, [garment, getImageUrl]);
  useEffect(() => () => photo?.url && URL.revokeObjectURL(photo.url), [photo]);

  function chooseStyle(v) { setStyle(v); localStorage.setItem(STYLE_PREF, v); }

  async function copyPrompt() {
    try { await navigator.clipboard.writeText(prompt); return true; } catch { return false; }
  }

  async function send() {
    const copied = copyPrompt(); // lancé avant le partage, tant que le geste de l'utilisateur est actif
    setPendingEnhance(garment.id, style);
    const file = new File([photo.blob], `${garment.id}.jpg`, { type: photo.blob.type || 'image/jpeg' });
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: prompt });
        setSent(true);
        if (!(await copied)) notify('Prompt non copié : utilise « Voir le prompt » puis « Copier ».', 'error');
      } catch (e) {
        if (e.name !== 'AbortError') notify(`Partage impossible : ${e.message}`, 'error');
      }
    } else {
      downloadBlob(photo.blob, file.name);
      setSent(true);
      notify((await copied)
        ? 'Partage indisponible ici : photo téléchargée et prompt copié. Ouvre Gemini, joins la photo et colle le prompt.'
        : 'Partage indisponible ici : photo téléchargée. Copie le prompt avec « Voir le prompt ».', 'error');
    }
  }

  return (
    <Sheet open onClose={onClose} title="Embellir avec Gemini" wide
      footer={<>
        <Button variant="secondary" className="mr-auto" onClick={() => fileInput.current.click()}>Importer l’image retouchée</Button>
        <Button variant="secondary" onClick={onClose}>Fermer</Button>
        <Button onClick={send} disabled={!photo}>{sent ? 'Renvoyer à Gemini' : 'Envoyer à Gemini'}</Button>
      </>}>
      <input ref={fileInput} type="file" accept="image/*" className="hidden"
        onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) onImported(f); }} />

      <div className="grid gap-6 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="dr-stage mx-auto flex aspect-[3/4] w-32 items-center justify-center overflow-hidden rounded-dr-lg border border-line sm:w-auto">
          {photo === undefined && <Spinner className="h-5 w-5" />}
          {photo === null && <span className="p-3 text-center text-[12px] text-faint">Photo introuvable</span>}
          {photo && <img src={photo.url} alt="Photo envoyée à Gemini" className="h-full w-full object-cover" />}
        </div>
        <div className="min-w-0 space-y-4">
          <div>
            <div className="dr-label mb-2">Présentation</div>
            <Segmented value={style} onChange={chooseStyle} options={Object.entries(STYLES).map(([value, s]) => ({ value, label: s.label }))} />
          </div>
          {photo && !photo.brute && (
            <p className="rounded-dr bg-warn-soft px-3 py-2 text-[12px] text-warn">Pas de photo d’origine conservée : la découpe actuelle sera envoyée (sur fond blanc). Le résultat sera moins naturel.</p>
          )}
          <ol className="list-decimal space-y-1.5 pl-5 text-[13px] leading-snug">
            <li>Touche <b>Envoyer à Gemini</b> et choisis <b>Gemini</b>. Le prompt est copié : si le champ de saisie est vide, appui long › <b>Coller</b>, puis envoie.</li>
            <li>Quand l’image est prête : ouvre-la, <b>Partager</b> › <b>Garde-robe</b>.</li>
            <li>Garde-robe la détoure et vérifie la couleur. Tu choisis la version à garder.</li>
          </ol>
          <p className="text-[12px] text-muted">Garde-robe n’apparaît pas dans le menu de partage ? Télécharge l’image dans Gemini, puis touche « Importer l’image retouchée ».</p>
          <div>
            <button type="button" className="text-[13px] font-medium underline underline-offset-2" onClick={() => setShowPrompt((v) => !v)}>
              {showPrompt ? 'Masquer le prompt' : 'Voir le prompt'}
            </button>
            {showPrompt && (
              <div className="mt-2">
                <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-dr-lg border border-line bg-surface-2 p-3 font-sans text-[12px] leading-relaxed">{prompt}</pre>
                <Button size="sm" variant="secondary" className="mt-2" onClick={async () => notify(await copyPrompt() ? 'Prompt copié.' : 'Copie impossible.', 'info')}>Copier</Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </Sheet>
  );
}
