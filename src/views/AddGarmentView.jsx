// Scan caméra et embellissement automatique : capture (flux vidéo avec repère de cadrage, appareil photo natif
// ou galerie) → détourage local → rognage, exposition, 800 px → fiche pré-remplie (couleur extraite + vision IA).

import { useEffect, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { newGarment, sanitizeGarment } from '../data/schema.js';
import { nameFromHex, undertoneFromHex } from '../lib/color.js';
import { todayISO } from '../lib/format.js';
import { processGarmentPhoto } from '../services/backgroundRemoval.js';
import { analyzeGarment } from '../services/gemini.js';
import { claudeDesktopAnalyzePrompt } from '../services/prompts.js';
import { isGeminiReady } from '../services/settings.js';
import { GarmentForm } from '../components/GarmentForm.jsx';
import { Button, SectionTitle, Spinner, Toggle, portal } from '../components/ui.jsx';
import { IconCamera, IconClose, IconImage, IconRotate, IconSparkle } from '../components/Icons.jsx';

const STEP_LABEL = {
  modele: 'Téléchargement du modèle de détourage (une seule fois)…',
  detourage: 'Détourage en cours…',
  finition: 'Rognage, exposition et redimensionnement…',
};

export function AddGarmentView({ navigate }) {
  const { settings, addGarment, nextGarmentId, notify } = useDressing();
  const [step, setStep] = useState('source');
  const [removeBg, setRemoveBg] = useState(true);
  const [progress, setProgress] = useState({ step: 'detourage', ratio: 0 });
  const [result, setResult] = useState(null); // { blob, url, hex, ext }
  const [draft, setDraft] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [deferToClaude, setDeferToClaude] = useState(false);
  const nativeInput = useRef(null);
  const galleryInput = useRef(null);

  useEffect(() => () => result?.url && URL.revokeObjectURL(result.url), [result]);

  async function handleFile(file) {
    if (!file) return;
    setStep('processing');
    setProgress({ step: removeBg ? 'detourage' : 'finition', ratio: 0 });
    try {
      const out = await processGarmentPhoto(file, {
        removeBg, model: settings.images.model, maxSize: settings.images.maxSize,
        format: settings.images.format, quality: settings.images.quality, exposure: settings.images.exposure,
        onProgress: setProgress,
      });
      const url = URL.createObjectURL(out.blob);
      setResult({ ...out, url });
      const base = newGarment('vet_tmp', out.ext);
      const initial = { ...base, code_hex: out.hex, couleur_principale: nameFromHex(out.hex), sous_ton: undertoneFromHex(out.hex), date_ajout: todayISO() };
      setDraft(initial);
      setStep('form');
      if (isGeminiReady(settings) && settings.gemini.autoAnalyze) runAnalysis(out.blob, initial);
    } catch (e) {
      notify(`Traitement impossible : ${e.message}`, 'error');
      setStep('source');
    }
  }

  async function runAnalysis(blob, base) {
    setAnalyzing(true);
    try {
      const patch = await analyzeGarment({ apiKey: settings.gemini.apiKey, model: settings.gemini.model, blob });
      setDraft((d) => ({ ...(d || base), ...patch }));
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setAnalyzing(false);
    }
  }

  async function save(again) {
    const id = nextGarmentId();
    const item = sanitizeGarment({ ...draft, id, image_path: `./images/${id}.${result.ext}` });
    if (deferToClaude) item.a_analyser = true;
    await addGarment(item, result.blob);
    notify(`${item.nom || id} ajoutée au dressing.`);
    setResult(null); setDraft(null); setDeferToClaude(false);
    if (again) setStep('source'); else navigate('dressing');
  }

  return (
    <div className="mx-auto max-w-3xl">
      <SectionTitle kicker="Nouvelle pièce" title="Ajouter au dressing" />

      {step === 'source' && (
        <div className="dr-fade space-y-6">
          <div className="grid gap-3 sm:grid-cols-3">
            <SourceButton icon={<IconCamera size={28} />} title="Scanner" text="Viseur avec repère de cadrage" onClick={() => setStep('camera')} />
            <SourceButton icon={<IconCamera size={28} />} title="Appareil photo" text="Application photo du téléphone" onClick={() => nativeInput.current.click()} />
            <SourceButton icon={<IconImage size={28} />} title="Galerie" text="Importer une photo existante" onClick={() => galleryInput.current.click()} />
          </div>
          <input ref={nativeInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { handleFile(e.target.files[0]); e.target.value = ''; }} />
          <input ref={galleryInput} type="file" accept="image/*" className="hidden" onChange={(e) => { handleFile(e.target.files[0]); e.target.value = ''; }} />
          <div className="dr-card px-5 py-3"><Toggle checked={removeBg} onChange={setRemoveBg} label="Détourage automatique (traitement local, gratuit)" /></div>
          <ul className="space-y-1.5 text-sm text-muted">
            <li>— Pose la pièce à plat sur un fond uni et contrasté, à la lumière du jour.</li>
            <li>— Cadre la pièce entière, sans la toucher aux bords.</li>
            <li>— Le premier détourage télécharge le modèle (quelques dizaines de Mo), ensuite tout est en cache.</li>
          </ul>
        </div>
      )}

      {step === 'camera' && <CameraCapture onCancel={() => setStep('source')} onCapture={handleFile} />}

      {step === 'processing' && (
        <div className="dr-card dr-fade flex flex-col items-center px-6 py-16 text-center">
          <Spinner className="mb-5 h-6 w-6" />
          <p className="dr-title mb-2 text-2xl">{STEP_LABEL[progress.step] || 'Traitement…'}</p>
          {progress.ratio > 0 && progress.ratio < 1 && (
            <div className="mt-3 h-px w-48 bg-line"><div className="h-px bg-ink transition-all" style={{ width: `${Math.round(progress.ratio * 100)}%` }} /></div>
          )}
        </div>
      )}

      {step === 'form' && draft && result && (
        <div className="dr-fade grid gap-8 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <div>
            <div className="dr-checker flex aspect-[4/5] items-center justify-center border border-line p-[8%]">
              <img src={result.url} alt="Aperçu détouré" className="max-h-full max-w-full object-contain" />
            </div>
            <p className="mt-2 text-xs text-faint">{result.width} × {result.height} px · {result.ext.toUpperCase()} · {Math.round(result.blob.size / 1024)} Ko</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {isGeminiReady(settings) && (
                <Button variant="secondary" size="sm" disabled={analyzing} onClick={() => runAnalysis(result.blob, draft)}>
                  {analyzing ? <Spinner /> : <IconSparkle size={15} />} {analyzing ? 'Analyse…' : 'Analyser avec Gemini'}
                </Button>
              )}
              <Button variant="ghost" size="sm" onClick={() => { setStep('source'); setResult(null); }}><IconRotate size={15} /> Reprendre</Button>
            </div>
            <div className="mt-5 border-t border-line pt-4">
              <Toggle checked={deferToClaude} onChange={setDeferToClaude} label="Laisser Claude Desktop compléter la fiche" />
              {deferToClaude && (
                <button type="button" className="mt-2 text-left text-xs text-muted underline underline-offset-4"
                  onClick={() => navigator.clipboard.writeText(claudeDesktopAnalyzePrompt()).then(() => notify('Prompt Claude Desktop copié.'))}>
                  Copier le prompt à coller dans Claude Desktop
                </button>
              )}
            </div>
          </div>
          <div>
            {analyzing && <p className="mb-4 flex items-center gap-2 text-sm text-muted"><Spinner /> Gemini remplit la fiche technique…</p>}
            <GarmentForm value={draft} onChange={setDraft} />
            <div className="mt-8 flex flex-wrap justify-end gap-2">
              <Button variant="secondary" onClick={() => save(true)}>Enregistrer et continuer</Button>
              <Button onClick={() => save(false)}>Enregistrer</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function SourceButton({ icon, title, text, onClick }) {
  return (
    <button type="button" onClick={onClick} className="dr-card flex flex-col items-start gap-6 p-5 text-left transition-colors hover:border-ink">
      <span className="text-muted">{icon}</span>
      <span>
        <span className="dr-title block text-2xl">{title}</span>
        <span className="text-xs text-muted">{text}</span>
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
        {error && <div className="absolute inset-x-6 top-6 rounded-dr bg-white px-4 py-3 text-sm text-bad">{error}</div>}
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
