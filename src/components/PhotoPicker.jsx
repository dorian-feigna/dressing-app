// Choix de la photo d'un article UNIQLO (import groupé, ou « Changer la photo » depuis la fiche).
//  1. Vignettes de toutes les photos de l'article : coloris acheté d'abord, puis photos « sub », photo portée,
//     photos à plat des autres coloris. Badge « Personne détectée » (rouge) ou « Sans personne ».
//  2. La photo choisie est détourée et recadrée sur cet appareil ; si elle n'est pas dans le coloris acheté,
//     elle est recolorisée à la couleur de la pastille de ce coloris (option, activée par défaut).
//  3. Aperçu du résultat : « Valider » ou « Choisir une autre photo ». Une personne détectée sur la photo retenue
//     est signalée en rouge : c'est un problème à corriger avant de valider.

import { useEffect, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { blobToCanvas } from '../lib/image.js';
import { detectPerson } from '../lib/personDetect.js';
import { recolorCutout } from '../lib/cutoutRecolor.js';
import { relayFetch } from '../services/productImport.js';
import { processGarmentPhoto } from '../services/backgroundRemoval.js';
import { defaultCandidate, loadUniqloCandidates } from '../services/shops/uniqloPhotos.js';
import { Button, Sheet, Spinner, Swatch, Toggle, cx } from './ui.jsx';

const KIND = { 'item-plat': 'Coloris acheté', sub: 'Photo produit', 'item-porte': 'Coloris acheté', 'autre-coloris': 'Autre coloris', coloris: 'Coloris' };

/**
 * @param code code produit (6 chiffres) · colorCode code coloris acheté · couleur nom du coloris
 * @param onValidate({ blob, ext, hex, source, mask }) découpe finale (source/mask null si recolorisée)
 */
export function PhotoPicker({ title, subtitle, code, colorCode, couleur, onValidate, onCancel, onSkip, validateLabel = 'Valider' }) {
  const { settings, notify } = useDressing();
  const relay = settings.importRelay;
  const [state, setState] = useState({ step: 'chargement', message: '' });
  const [cands, setCands] = useState([]);
  const [targetHex, setTargetHex] = useState(null);
  const [sel, setSel] = useState(0);
  const [recolor, setRecolor] = useState(true);
  const [result, setResult] = useState(null); // { blob, url, ext, hex, source, mask, person }

  useEffect(() => {
    let alive = true;
    setState({ step: 'chargement', message: '' });
    loadUniqloCandidates(relay, code, colorCode, { onStatus: (m) => alive && setState({ step: 'chargement', message: m }) })
      .then(({ candidates, targetHex: t }) => {
        if (!alive) return;
        if (!candidates.length) throw new Error('Aucune photo trouvée pour cet article.');
        const i = defaultCandidate(candidates);
        setCands(candidates); setTargetHex(t); setSel(i); setRecolor(candidates[i].needsRecolor);
        setState({ step: 'choix' });
      })
      .catch((e) => alive && setState({ step: 'erreur', message: e.message }));
    return () => { alive = false; };
  }, [relay, code, colorCode]);

  useEffect(() => () => result?.url && URL.revokeObjectURL(result.url), [result]);

  function choose(i) { setSel(i); setRecolor(cands[i].needsRecolor); }

  async function process() {
    const c = cands[sel];
    setState({ step: 'traitement', message: 'Détourage et recadrage…' });
    try {
      const photo = c.blob || await (await relayFetch(relay, c.url)).blob();
      const img = settings.images;
      const out = await processGarmentPhoto(photo, { removeBg: true, model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure });
      let final = { blob: out.blob, ext: out.ext, hex: out.hex, source: out.source, mask: out.mask };
      if (recolor && targetHex) {
        const rc = await recolorCutout(out.blob, targetHex, { format: img.format, quality: img.quality });
        // Recolorisée : la photo d'origine n'a plus la bonne couleur → pas de source conservée pour la retouche
        final = { blob: rc.blob, ext: rc.ext, hex: targetHex, source: null, mask: null };
      }
      const person = detectPerson(await blobToCanvas(final.blob)).person;
      setResult({ ...final, url: URL.createObjectURL(final.blob), person });
      setState({ step: 'apercu' });
    } catch (e) {
      notify(`Traitement impossible : ${e.message}`, 'error');
      setState({ step: 'choix' });
    }
  }

  const c = cands[sel];
  return (
    <Sheet open onClose={onCancel} title={title} wide
      footer={<>
        {onSkip && <Button variant="ghost" className="mr-auto" onClick={onSkip}>Passer cet article</Button>}
        <Button variant="secondary" onClick={onCancel}>Annuler</Button>
        {state.step === 'choix' && <Button onClick={process} disabled={!c}>Détourer cette photo</Button>}
        {state.step === 'apercu' && <>
          <Button variant="secondary" onClick={() => setState({ step: 'choix' })}>Choisir une autre photo</Button>
          {result?.person
            ? <Button variant="ghost" onClick={() => onValidate(result)}>Valider quand même</Button>
            : <Button onClick={() => onValidate(result)}>{validateLabel}</Button>}
        </>}
      </>}>
      {subtitle && <p className="mb-4 text-[13px] text-muted">{subtitle}</p>}

      {(state.step === 'chargement' || state.step === 'traitement') && (
        <div className="flex flex-col items-center gap-3 py-16 text-[13px] text-muted"><Spinner className="h-6 w-6" />{state.message}</div>
      )}
      {state.step === 'erreur' && <p className="rounded-dr-lg bg-bad-soft px-4 py-3 text-[13px] text-bad">{state.message}</p>}

      {state.step === 'choix' && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {cands.map((x, i) => (
              <button key={x.url} type="button" onClick={() => choose(i)}
                className={cx('dr-press relative overflow-hidden rounded-dr-lg border bg-surface-2 text-left', i === sel ? 'border-ink ring-2 ring-ink' : 'border-line')}>
                <img src={x.url} alt="" referrerPolicy="no-referrer" loading="lazy" className="aspect-[3/4] w-full object-cover" />
                <span className="absolute inset-x-1 bottom-1 flex flex-wrap gap-1">
                  {x.person === true && <span className="rounded-full bg-bad px-1.5 py-0.5 text-[10px] font-medium text-surface">Personne détectée</span>}
                  {x.person === false && <span className="rounded-full bg-ok px-1.5 py-0.5 text-[10px] font-medium text-surface">Sans personne</span>}
                  <span className="rounded-full bg-surface/90 px-1.5 py-0.5 text-[10px] text-muted">{KIND[x.kind]}{x.kind === 'coloris' || x.kind === 'autre-coloris' ? ` ${x.color}` : ''}</span>
                </span>
              </button>
            ))}
          </div>
          <div className="mt-4 space-y-2 rounded-dr-lg border border-line p-3">
            <Toggle checked={recolor && Boolean(targetHex)} onChange={setRecolor}
              label={`Appliquer le coloris acheté${couleur ? ` (${couleur.toLowerCase()})` : ''}`} />
            <p className="flex items-center gap-2 text-[12px] text-muted">
              {targetHex ? <><Swatch hex={targetHex} size={12} /> Couleur de la pastille UNIQLO : {targetHex}</> : 'Pastille du coloris indisponible : recolorisation impossible.'}
            </p>
            <p className="text-[12px] text-faint">Choisis une photo du vêtement seul, sur fond uni. Si elle est dans un autre coloris, laisse la recolorisation activée.</p>
          </div>
        </>
      )}

      {state.step === 'apercu' && result && (
        <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="dr-checker flex aspect-square items-center justify-center overflow-hidden rounded-dr-lg border border-line">
            <img src={result.url} alt="Résultat" className="h-full w-full object-contain" />
          </div>
          <div className="space-y-3 text-[13px]">
            {result.person
              ? <p className="rounded-dr-lg bg-bad-soft px-3 py-2 text-bad">Une personne semble encore présente après le détourage : choisis une autre photo (vêtement seul, fond uni).</p>
              : <p className="rounded-dr-lg bg-ok-soft px-3 py-2 text-ok">Aucune personne détectée : vêtement seul.</p>}
            <p className="flex items-center gap-2 text-muted"><Swatch hex={result.hex} size={12} /> Couleur retenue : {result.hex}{recolor && targetHex ? ' (coloris acheté appliqué)' : ''}</p>
          </div>
        </div>
      )}
    </Sheet>
  );
}
