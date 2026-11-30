// « Embellir avec Gemini » (étape 2) : image retouchée reçue → détourage + centrage → contrôle de la couleur
// (CIEDE2000 entre la couleur de la fiche et celle de la retouche) → choix de l'utilisateur :
//   • retouche Gemini telle quelle (la couleur de la fiche suit la retouche) ;
//   • retouche recolorée à la couleur d'origine (script de recoloration OKLab déjà utilisé pour les coloris) ;
//   • garder la photo actuelle.
// La photo brute du téléphone est conservée (photo_brute_path) pour pouvoir relancer une retouche plus tard.

import { useEffect, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { encodeMask, encodeSource, processGarmentPhoto } from '../services/backgroundRemoval.js';
import { clearPendingEnhance, colorVerdict } from '../services/enhance.js';
import { recolorCutout } from '../lib/cutoutRecolor.js';
import { undertoneFromHex } from '../lib/color.js';
import { formatNumber, todayISO } from '../lib/format.js';
import { GarmentImage } from './GarmentImage.jsx';
import { Button, Sheet, Spinner, cx } from './ui.jsx';

const TONE = {
  fidele: 'bg-ok-soft text-ok',
  ecart: 'bg-warn-soft text-warn',
  fort: 'bg-bad-soft text-bad',
  inconnu: 'bg-surface-2 text-muted',
};

function Swatch({ hex, label }) {
  return (
    <span className="mt-2 flex items-center gap-1.5 text-[11px] text-muted">
      <span className="h-4 w-4 shrink-0 rounded-full border border-line" style={{ background: hex }} />
      <span className="break-words">{label} · {hex?.toUpperCase()}</span>
    </span>
  );
}

function Option({ active, disabled, onClick, title, children }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cx('dr-press min-w-0 rounded-dr-lg border p-2 text-left disabled:opacity-40', active ? 'border-ink ring-2 ring-ink' : 'border-line')}>
      <span className="dr-stage flex aspect-square items-center justify-center overflow-hidden rounded-[10px] p-[4%]">{children}</span>
      <span className="mt-2 block text-[13px] font-medium leading-snug">{title}</span>
    </button>
  );
}

export function EnhanceReview({ garment, image, onClose, onDone }) {
  const { settings, getImageUrl, replaceGarmentPhoto, replaceImage, notify } = useDressing();
  const [state, setState] = useState({ step: 'traitement', message: 'Détourage de l’image retouchée…' });
  const [res, setRes] = useState(null); // { out, url, verdict, rc, rcUrl }
  const [choice, setChoice] = useState(null);
  const [saving, setSaving] = useState(false);
  const refHex = garment.code_hex;

  useEffect(() => {
    let alive = true;
    (async () => {
      const img = settings.images;
      const out = await processGarmentPhoto(image, { removeBg: true, model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure });
      const verdict = colorVerdict(refHex, out.hex);
      let rc = null;
      if (refHex && verdict.niveau !== 'fidele') {
        if (alive) setState({ step: 'traitement', message: 'Préparation de la version recolorée…' });
        rc = await recolorCutout(out.blob, refHex, { format: img.format, quality: img.quality });
      }
      if (!alive) return;
      setRes({ out, url: URL.createObjectURL(out.blob), verdict, rc, rcUrl: rc && URL.createObjectURL(rc.blob) });
      setChoice(verdict.niveau === 'fidele' ? 'gemini' : null); // écart : pas de choix par défaut
      setState({ step: 'choix' });
    })().catch((e) => alive && setState({ step: 'erreur', message: `Traitement impossible : ${e.message}` }));
    return () => { alive = false; };
  }, [image, refHex, settings.images]);
  useEffect(() => () => { if (res) { URL.revokeObjectURL(res.url); if (res.rcUrl) URL.revokeObjectURL(res.rcUrl); } }, [res]);

  async function validate() {
    if (choice === 'garder') { clearPendingEnhance(); notify('Photo actuelle conservée.'); onDone(); return; }
    setSaving(true);
    try {
      const patch = { retouche_ia: 'gemini', retouche_ia_le: todayISO() };
      // Photo brute du téléphone mise de côté une fois pour toutes (la photo d'origine va être remplacée)
      if (!garment.photo_brute_path && garment.original_path) {
        const u = await getImageUrl(garment.original_path);
        if (u) {
          const path = `./originals/${garment.id}_brute.jpg`;
          await replaceImage(path, await (await fetch(u)).blob());
          patch.photo_brute_path = path;
        }
      }
      const { out, rc } = res;
      if (choice === 'gemini') {
        const sourceBlob = await encodeSource(out.source);
        const maskBlob = await encodeMask(out.mask, out.source.width, out.source.height);
        await replaceGarmentPhoto(garment, { blob: out.blob, ext: out.ext, sourceBlob, maskBlob },
          { ...patch, code_hex: out.hex, sous_ton: undertoneFromHex(out.hex) });
      } else {
        await replaceGarmentPhoto(garment, { blob: rc.blob, ext: rc.ext }, patch);
      }
      clearPendingEnhance();
      notify('Photo retouchée enregistrée.');
      onDone();
    } catch (e) {
      notify(`Enregistrement impossible : ${e.message}`, 'error');
    } finally {
      setSaving(false);
    }
  }

  const v = res?.verdict;
  return (
    <Sheet open onClose={onClose} title={`Retouche Gemini · ${garment.nom || garment.id}`} wide
      footer={<>
        <Button variant="secondary" onClick={onClose}>Annuler</Button>
        {state.step === 'choix' && <Button onClick={validate} disabled={!choice || saving}>{saving && <Spinner />} Valider</Button>}
      </>}>
      {state.step === 'traitement' && <div className="flex flex-col items-center gap-3 py-16 text-[13px] text-muted"><Spinner className="h-6 w-6" />{state.message}</div>}
      {state.step === 'erreur' && <p className="rounded-dr-lg bg-bad-soft px-4 py-3 text-[13px] text-bad">{state.message}</p>}
      {state.step === 'choix' && res && (
        <>
          <div className={cx('mb-5 rounded-dr-lg px-4 py-3 text-[13px] leading-relaxed', TONE[v.niveau])}>
            <b className="font-semibold">{v.label}</b>
            {v.delta != null && <> · écart ΔE {formatNumber(v.delta, 1)} (sous 3 : imperceptible ; au-delà de 6 : nettement visible)</>}
            {v.niveau !== 'fidele' && (
              <span className="mt-1 block text-ink/80">
                La couleur de référence a été mesurée sur ta photo du Pixel. Si Gemini a corrigé une dominante de l’éclairage,
                l’écart peut être justifié : compare avec le vêtement en main, à la lumière du jour, puis choisis.
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <Option active={choice === 'gemini'} onClick={() => setChoice('gemini')} title="Retouche Gemini">
              <img src={res.url} alt="" className="h-full w-full object-contain" />
            </Option>
            {res.rc && (
              <Option active={choice === 'recolor'} onClick={() => setChoice('recolor')} title="Retouche, couleur d’origine">
                <img src={res.rcUrl} alt="" className="h-full w-full object-contain" />
              </Option>
            )}
            <Option active={choice === 'garder'} onClick={() => setChoice('garder')} title="Garder la photo actuelle">
              <GarmentImage garment={garment} className="h-full w-full" />
            </Option>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-6">
            {refHex && <Swatch hex={refHex} label="Couleur d’origine (fiche)" />}
            <Swatch hex={res.out.hex} label="Couleur de la retouche" />
          </div>
          <p className="mt-4 text-[12px] text-faint">
            Vérifie aussi les détails (boutons, poches, logos) : l’IA peut les modifier sans que la couleur change.
            {res.rc && ' La version recolorée ne conserve pas de photo d’origine : « Retoucher le détourage » travaillera sur la découpe.'}
          </p>
        </>
      )}
    </Sheet>
  );
}
