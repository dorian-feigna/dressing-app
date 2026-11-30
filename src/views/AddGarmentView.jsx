// Scan caméra et embellissement automatique : capture (flux vidéo avec repère de cadrage, appareil photo natif
// ou galerie) → détourage local → rognage, exposition, 800 px → fiche pré-remplie (couleur extraite + vision IA).

import { useEffect, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { newGarment, sanitizeGarment } from '../data/schema.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { todayISO } from '../lib/format.js';
import { encodeMask, encodeSource, processGarmentPhoto } from '../services/backgroundRemoval.js';
import { analyzeGarment } from '../services/ai.js';
import { claudeDesktopAnalyzePrompt } from '../services/prompts.js';
import { isAIReady } from '../services/settings.js';
import { GarmentForm } from '../components/GarmentForm.jsx';
import { RetouchEditor } from '../components/RetouchEditorLazy.jsx';
import { Button, SectionTitle, Spinner, Toggle, portal } from '../components/ui.jsx';
import { IconBrush, IconCamera, IconClose, IconImage, IconLayers, IconLink, IconRotate, IconSparkle } from '../components/Icons.jsx';
import { LinkImport } from '../components/LinkImport.jsx';
import { BatchImport } from '../components/BatchImport.jsx';

const STEP_LABEL = {
  modele: 'Téléchargement du modèle de détourage',
  detourage: 'Détourage en cours',
  finition: 'Rognage, exposition et redimensionnement',
};

export function AddGarmentView({ navigate, params }) {
  const { settings, addGarment, nextGarmentId, notify } = useDressing();
  const [step, setStep] = useState(params?.lot ? 'lot' : params?.lien ? 'lien' : params?.scan ? 'camera' : 'source'); // scan : viseur direct ; lot : import groupé
  const [removeBg, setRemoveBg] = useState(true);
  const [progress, setProgress] = useState({ step: 'detourage', ratio: 0 });
  const [result, setResult] = useState(null); // { blob, url, hex, ext, width, height, source, mask }
  const [draft, setDraft] = useState(null);
  const [touched, setTouched] = useState(() => new Set()); // champs modifiés à la main (protégés de l'IA)
  const [ai, setAi] = useState({ running: false, message: '', failed: false });
  const [deferToClaude, setDeferToClaude] = useState(false);
  const [retouching, setRetouching] = useState(null); // 'face' | 'dos' | null
  const [back, setBack] = useState(null); // photo du dos : { blob, url, ext, source, mask }
  const [backBusy, setBackBusy] = useState(false);
  const backInput = useRef(null);
  const backCamera = useRef(null);
  const nativeInput = useRef(null);
  const galleryInput = useRef(null);

  useEffect(() => () => result?.url && URL.revokeObjectURL(result.url), [result]);

  function setResultFrom(out) {
    setResult((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url);
      return { ...out, url: URL.createObjectURL(out.blob) };
    });
  }

  /**
   * Détourage local et analyse IA lancés EN PARALLÈLE (Promise.allSettled) : l'IA reçoit tout de suite une copie
   * 512 px de la photo brute au lieu d'attendre la fin du détourage (plusieurs secondes sur mobile).
   * La fiche s'affiche dès que le détourage est prêt ; si l'IA répond avant, son résultat est gardé de côté
   * puis fusionné (les champs saisis à la main ou lus sur la boutique restent prioritaires).
   * @param imported import depuis un lien : { fields (valeurs de la boutique), touched (protégés de l'IA), back }
   */
  async function handleFile(file, imported = null) {
    if (!file) return;
    setStep('processing');
    setProgress({ step: removeBg ? 'detourage' : 'finition', ratio: 0 });
    aiPatchRef.current = null;
    const protectedFields = new Set(imported?.touched || []);
    touchedRef.current = protectedFields;
    setTouched(protectedFields);
    const img = settings.images;
    const processing = processGarmentPhoto(file, {
      removeBg, model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure,
      onProgress: setProgress,
    }).then((out) => {
      setResultFrom(out);
      const initial = { ...newGarment('vet_tmp', out.ext), code_hex: out.hex, couleur_principale: nameFromHex(out.hex), sous_ton: undertoneFromHex(out.hex), date_ajout: todayISO(), ...(imported?.fields || {}) };
      setDraft(withAI(initial, aiPatchRef.current));
      if (imported?.back) handleBack(imported.back);
      setStep('form');
      return out;
    });
    const analysis = isAIReady(settings) && settings.gemini.autoAnalyze ? runAnalysis(file) : Promise.resolve();
    const [done] = await Promise.allSettled([processing, analysis]);
    if (done.status === 'rejected') {
      notify(`Traitement impossible : ${done.reason?.message || done.reason}`, 'error');
      setStep('source');
    }
  }

  /** Photo du dos : même traitement local (détourage, finition), sans appel à l'IA. */
  async function handleBack(file) {
    if (!file) return;
    setBackBusy(true);
    try {
      const img = settings.images;
      const out = await processGarmentPhoto(file, { removeBg, model: img.model, maxSize: img.maxSize, format: img.format, quality: img.quality, exposure: img.exposure });
      setBack((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return { ...out, url: URL.createObjectURL(out.blob) }; });
    } catch (e) {
      notify(`Photo du dos non traitée : ${e.message}`, 'error');
    } finally {
      setBackBusy(false);
    }
  }

  /** Fusionne le résultat de l'IA dans une fiche, sans toucher aux champs protégés. */
  function withAI(d, patch) {
    if (!d || !patch) return d;
    return { ...d, ...Object.fromEntries(Object.entries(patch).filter(([k]) => !touchedRef.current.has(k))) };
  }

  async function runAnalysis(blob) {
    setAi({ running: true, message: '', failed: false });
    try {
      const t0 = performance.now();
      const { patch, model } = await analyzeGarment(settings, blob, { onStatus: (m) => setAi((a) => ({ ...a, message: m })) });
      aiPatchRef.current = patch; // si la fiche n'est pas encore affichée, fusion à la fin du détourage
      setDraft((d) => withAI(d, patch));
      setAi({ running: false, message: `Fiche remplie par ${model} en ${((performance.now() - t0) / 1000).toFixed(1)} s.`, failed: false });
    } catch (e) {
      setAi({ running: false, message: e.message, failed: true });
    }
  }

  const touchedRef = useRef(touched);
  touchedRef.current = touched;
  const aiPatchRef = useRef(null); // résultat IA arrivé avant la fin du détourage
  function onFormChange(next) {
    const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(draft[k]));
    setTouched((t) => new Set([...t, ...changed]));
    setDraft(next);
  }

  async function save(again) {
    const id = nextGarmentId();
    const item = sanitizeGarment({ ...draft, id, image_path: `./images/${id}.${result.ext}` });
    // IA indisponible ou report volontaire : la fiche sera complétée automatiquement plus tard
    if (deferToClaude || ai.failed || ai.running) {
      item.a_analyser = true;
      if (touched.size) item.champs_saisis = [...touched];
    }
    const extras = settings.images.keepOriginals
      ? { sourceBlob: await encodeSource(result.source), maskBlob: await encodeMask(result.mask, result.source.width, result.source.height) }
      : {};
    if (back) Object.assign(extras, { backBlob: back.blob, backExt: back.ext });
    await addGarment(item, result.blob, extras);
    notify(item.a_analyser ? `${item.nom || id} ajoutée : l'analyse IA sera relancée automatiquement.` : `${item.nom || id} ajoutée au dressing.`);
    setResult(null); setDraft(null); setDeferToClaude(false); setAi({ running: false, message: '', failed: false });
    setBack((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return null; });
    if (again === 'embellir') navigate('dressing', { ouvrir: id, embellir: true });
    else if (again) setStep('source');
    else navigate('dressing');
  }

  if (retouching && result) {
    const target = retouching === 'dos' ? back : result;
    return (
      <RetouchEditor
        source={target.source} mask={target.mask}
        onCancel={() => setRetouching(null)}
        onApply={async (out) => {
          // Le masque retouché devient la référence (enregistrement et éventuelle nouvelle retouche)
          if (retouching === 'dos') setBack((prev) => { if (prev?.url) URL.revokeObjectURL(prev.url); return { ...out, url: URL.createObjectURL(out.blob), source: prev.source, mask: out.mask }; });
          else setResultFrom({ ...out, source: result.source, mask: out.mask });
          setRetouching(null);
        }}
      />
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <SectionTitle kicker="Nouvelle pièce" title="Ajouter au dressing" />

      {step === 'source' && (
        <div className="dr-fade space-y-5">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <SourceButton icon={<IconCamera size={22} />} title="Scanner" text="Viseur avec repère de cadrage" onClick={() => setStep('camera')} primary />
            <SourceButton icon={<IconCamera size={22} />} title="Appareil photo" text="Application photo du téléphone" onClick={() => nativeInput.current.click()} />
            <SourceButton icon={<IconImage size={22} />} title="Galerie" text="Importer une photo existante" onClick={() => galleryInput.current.click()} />
            <SourceButton icon={<IconLink size={22} />} title="Depuis un lien" text="Article acheté en ligne" onClick={() => setStep('lien')} />
            <SourceButton icon={<IconLayers size={22} />} title="Plusieurs pièces" text="Historique UNIQLO ou liste de liens" onClick={() => setStep('lot')} />
          </div>
          <input ref={nativeInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { handleFile(e.target.files[0]); e.target.value = ''; }} />
          <input ref={galleryInput} type="file" accept="image/*" className="hidden" onChange={(e) => { handleFile(e.target.files[0]); e.target.value = ''; }} />
          <div className="dr-card px-5 py-3"><Toggle checked={removeBg} onChange={setRemoveBg} label="Détourage automatique (traitement local, gratuit)" /></div>
          <ul className="space-y-1.5 text-[13px] text-muted">
            <li>Pose la pièce à plat sur un fond uni et contrasté, à la lumière du jour.</li>
            <li>Cadre la pièce entière, sans la toucher aux bords, manches écartées à 45°.</li>
            <li>Puis retourne la pièce pour la photo du dos (même cadrage) : elle habille le dos du vêtement en 3D.</li>
            <li>Le premier détourage télécharge le modèle (quelques dizaines de Mo), ensuite tout est en cache.</li>
          </ul>
        </div>
      )}

      {step === 'lien' && (
        <LinkImport relay={settings.importRelay} initialUrl={params?.lien || ''} onCancel={() => setStep('source')} onOpenSettings={() => navigate('reglages')}
          onPick={({ front, back: backBlob, fields, touched: t }) => handleFile(front, { fields, touched: t, back: backBlob })} />
      )}

      {step === 'lot' && (
        <BatchImport lot={params?.lot} onDone={() => navigate('dressing')} onCancel={() => setStep('source')} onOpenSettings={() => navigate('reglages')} />
      )}

      {step === 'camera' && <CameraCapture onCancel={() => setStep('source')} onCapture={handleFile} />}

      {step === 'processing' && (
        <div className="dr-card dr-fade flex flex-col items-center px-6 py-20 text-center">
          <Spinner className="mb-5 h-6 w-6" />
          <p className="dr-title mb-3 text-[17px]">{STEP_LABEL[progress.step] || 'Traitement'}…</p>
          {progress.ratio > 0 && progress.ratio < 1 && (
            <div className="h-1 w-56 overflow-hidden rounded-full bg-line"><div className="h-full rounded-full bg-accent transition-all" style={{ width: `${Math.round(progress.ratio * 100)}%` }} /></div>
          )}
        </div>
      )}

      {step === 'form' && draft && result && (
        <div className="dr-fade grid gap-8 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div>
            <div className="dr-checker relative flex aspect-[4/5] items-center justify-center overflow-hidden rounded-dr-lg border border-line p-[9%]">
              <img src={result.url} alt="Aperçu détouré" className="dr-garment max-h-full max-w-full object-contain" />
            </div>
            <p className="mt-2 text-[12px] text-faint">{result.width} × {result.height} px · {result.ext.toUpperCase()} · {Math.round(result.blob.size / 1024)} Ko</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setRetouching('face')}><IconBrush size={15} /> Retoucher le détourage</Button>
              {isAIReady(settings) && (
                <Button variant="secondary" size="sm" disabled={ai.running} onClick={() => runAnalysis(result.blob)}>
                  {ai.running ? <Spinner /> : <IconSparkle size={15} />} {ai.running ? 'Analyse…' : 'Analyser'}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => { setStep('source'); setResult(null); }}><IconRotate size={15} /> Reprendre</Button>
            </div>
            <div className="mt-5 rounded-dr-lg border border-line p-3">
              <div className="flex items-center gap-3">
                <div className="dr-checker flex h-20 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[10px] border border-line p-1">
                  {backBusy ? <Spinner /> : back ? <img src={back.url} alt="Dos" className="max-h-full max-w-full object-contain" /> : <span className="text-[11px] text-faint">Dos</span>}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium">Photo du dos</div>
                  <div className="text-[12px] text-muted">{back ? 'Utilisée pour le dos du vêtement 3D.' : 'Recommandée : sans elle, le dos du vêtement 3D reprend le tissu de la face.'}</div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    <Button size="sm" variant="secondary" disabled={backBusy} onClick={() => backCamera.current.click()}><IconCamera size={14} /> Photo</Button>
                    <Button size="sm" variant="secondary" disabled={backBusy} onClick={() => backInput.current.click()}><IconImage size={14} /> Galerie</Button>
                    {back && <Button size="sm" variant="ghost" onClick={() => setRetouching('dos')}><IconBrush size={14} /> Retoucher</Button>}
                    {back && <Button size="sm" variant="ghost" onClick={() => setBack(null)}>Retirer</Button>}
                  </div>
                </div>
              </div>
              <input ref={backCamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { handleBack(e.target.files[0]); e.target.value = ''; }} />
              <input ref={backInput} type="file" accept="image/*" className="hidden" onChange={(e) => { handleBack(e.target.files[0]); e.target.value = ''; }} />
            </div>
            <div className="mt-5 border-t border-line pt-4">
              <Toggle checked={deferToClaude} onChange={setDeferToClaude} label="Compléter la fiche plus tard (IA ou Claude Desktop)" />
              {deferToClaude && (
                <button type="button" className="mt-2 text-left text-[12px] text-muted underline underline-offset-4"
                  onClick={() => navigator.clipboard.writeText(claudeDesktopAnalyzePrompt()).then(() => notify('Prompt Claude Desktop copié.'))}>
                  Copier le prompt à coller dans Claude Desktop
                </button>
              )}
            </div>
          </div>
          <div>
            {(ai.running || ai.message) && (
              <div className={`mb-5 flex items-start gap-2 rounded-dr-lg px-3.5 py-2.5 text-[13px] ${ai.failed ? 'bg-warn-soft text-warn' : 'bg-accent-soft text-accent'}`}>
                {ai.running ? <Spinner className="mt-0.5 shrink-0" /> : <IconSparkle size={15} className="mt-0.5 shrink-0" />}
                <span>
                  {ai.running ? (ai.message || 'L’IA remplit la fiche technique…') : ai.message}
                  {ai.failed && ' Tu peux enregistrer : la fiche sera analysée automatiquement dès que l’IA répondra.'}
                </span>
              </div>
            )}
            <GarmentForm value={draft} onChange={onFormChange}
              previewImageUrl={async (p) => (p === draft.image_path ? result.url : null)} />
            <div className="mt-8 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => save(true)}>Enregistrer et continuer</Button>
              {result?.source && settings.images.keepOriginals && (
                <Button variant="secondary" onClick={() => save('embellir')}>Enregistrer et embellir avec Gemini</Button>
              )}
              <Button onClick={() => save(false)}>Enregistrer</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SourceButton({ icon, title, text, onClick, primary }) {
  return (
    <button type="button" onClick={onClick}
      className={`dr-press group flex flex-col items-start gap-8 rounded-dr-lg border p-5 text-left transition-all hover:shadow-[var(--dr-shadow-2)] ${primary ? 'border-ink bg-ink text-surface' : 'border-line bg-surface'}`}>
      <span className={`flex h-10 w-10 items-center justify-center rounded-full ${primary ? 'bg-[rgba(255,255,255,0.12)]' : 'bg-surface-2 text-muted'}`}>{icon}</span>
      <span>
        <span className="block text-[15px] font-semibold">{title}</span>
        <span className={`text-[12px] ${primary ? 'text-[rgba(255,255,255,0.65)]' : 'text-muted'}`}>{text}</span>
      </span>
    </button>
  );
}

/** Viseur plein écran : caméra arrière, repère de cadrage 4:5, capture en pleine résolution. */
function CameraCapture({ onCapture, onCancel }) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [error, setError] = useState(null);
  const [facing, setFacing] = useState('environment');

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('Caméra non disponible (HTTPS requis).');
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1920 } }, audio: false,
        });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        streamRef.current = stream;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      } catch (e) {
        setError(e.name === 'NotAllowedError' ? 'Accès à la caméra refusé.' : e.message);
      }
    })();
    return () => { cancelled = true; streamRef.current?.getTracks().forEach((t) => t.stop()); };
  }, [facing]);

  function capture() {
    const v = videoRef.current;
    if (!v?.videoWidth) return;
    const c = document.createElement('canvas');
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext('2d').drawImage(v, 0, 0);
    c.toBlob((b) => b && onCapture(b), 'image/jpeg', 0.92);
  }

  return portal(
    <div className="fixed inset-0 z-50 flex flex-col bg-[#111]">
      <div className="relative flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
        {/* Repère de cadrage 4:5 avec coins */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-8">
          <div className="relative aspect-[4/5] w-full max-w-md shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]">
            {['left-0 top-0 border-l border-t', 'right-0 top-0 border-r border-t', 'left-0 bottom-0 border-l border-b', 'right-0 bottom-0 border-r border-b'].map((p) => (
              <span key={p} className={`absolute h-8 w-8 border-white/90 ${p}`} />
            ))}
            <span className="absolute inset-x-0 -bottom-8 text-center text-[0.7rem] uppercase tracking-[0.14em] text-white/80">La pièce entière dans le cadre</span>
          </div>
        </div>
        {error && <div className="absolute inset-x-6 top-6 rounded-dr bg-white px-4 py-3 text-[13px] text-bad">{error}</div>}
      </div>
      <div className="flex items-center justify-between px-8 pb-[calc(1.5rem+env(safe-area-inset-bottom))] pt-5">
        <button type="button" onClick={onCancel} className="flex h-12 w-12 items-center justify-center text-white" aria-label="Annuler"><IconClose size={26} /></button>
        <button type="button" onClick={capture} disabled={!!error} aria-label="Capturer"
          className="h-[72px] w-[72px] rounded-full border-[3px] border-white p-1 disabled:opacity-40"><span className="block h-full w-full rounded-full bg-white" /></button>
        <button type="button" onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))} className="flex h-12 w-12 items-center justify-center text-white" aria-label="Changer de caméra"><IconRotate size={24} /></button>
      </div>
    </div>,
  );
}
