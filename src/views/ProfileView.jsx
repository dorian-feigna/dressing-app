// Profil : colorimétrie et couleurs du mannequin, à côté de l'aperçu en direct (Face + Dos).
// Le mannequin est unique et fixe (illustration de référence) : ni sexe ni morphologie.
//   • Section unique « Colorimétrie » : carnation, cheveux, yeux réglés à la main (le mannequin suit en direct),
//     veines et bijoux, puis « Recalculer ma saison » (12 saisons, sous-ton) à partir de ces couleurs ;
//   • « Définir via une photo » (accordéon fermé par défaut) : la pipette prélève peau, cheveux et yeux ; « Appliquer »
//     met à jour les sélecteurs, le mannequin et la saison en une fois ;
//   • palette de la saison, puis pièces portées près du visage en rangées horizontales (même ordre que Dressing).
// La photo du visage reste UNIQUEMENT sur cet appareil (IndexedDB) : seules les couleurs et le résultat de l'analyse
// sont enregistrés dans profil.json.

import { useEffect, useMemo, useRef, useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { idbDel, idbGet, idbSet } from '../data/idb.js';
import { REFERENCE_COULEURS, normalizeAvatar } from '../data/avatar.js';
import { downscaleBlob, blobToCanvas } from '../lib/image.js';
import { rgbToHex } from '../lib/color.js';
import { todayISO } from '../lib/format.js';
import { SAISONS_COULEUR, STATUT_LABEL, analyzeColorimetry, colorMatch, nearFace } from '../services/colorimetry.js';
import { AvatarControls } from '../components/AvatarControls.jsx';
import { GarmentRows } from '../components/GarmentRows.jsx';
import { PixelMannequin } from '../components/PixelMannequin.jsx';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { Button, SectionTitle, Segmented, Select, Swatch, cx } from '../components/ui.jsx';
import { IconCamera, IconTrash } from '../components/Icons.jsx';

const FACE_KEY = 'dressing:photo-visage';
const ZONES = [
  { value: 'peau', label: 'Peau', hint: 'Joue ou front, hors zone brillante ou ombrée' },
  { value: 'cheveux', label: 'Cheveux', hint: 'Mèche bien éclairée, près des racines' },
  { value: 'yeux', label: 'Yeux', hint: "Iris, à côté de la pupille (zoome si besoin)" },
];

/** Colorimétrie calculée à partir de trois couleurs (peau, cheveux, yeux) et des deux indices de sous-ton. */
const colorimetrieDe = (colors, veines, bijoux) => ({
  ...colors, veines, bijoux, ...analyzeColorimetry({ ...colors, veines, bijoux }), choix_manuel: false, date: todayISO(),
});

export function ProfileView() {
  const { profil, updateProfil, notify, garments } = useDressing();
  const colo = profil.colorimetrie;
  const avatar = normalizeAvatar(profil.avatar);
  const [veines, setVeines] = useState(colo?.veines || 'mixtes');
  const [bijoux, setBijoux] = useState(colo?.bijoux || 'les deux');

  // Couleurs actuelles du mannequin : choix explicite, sinon couleur de la référence
  const actuelles = {
    peau: avatar.carnation || REFERENCE_COULEURS.carnation,
    cheveux: avatar.cheveux || REFERENCE_COULEURS.cheveux,
    yeux: avatar.yeux || REFERENCE_COULEURS.yeux,
  };

  function recalculer() {
    const c = colorimetrieDe(actuelles, veines, bijoux);
    updateProfil({ colorimetrie: c });
    notify(`Colorimétrie enregistrée : ${SAISONS_COULEUR[c.saison].nom}.`);
  }

  /** Couleurs prélevées sur la photo → sélecteurs, mannequin et saison (une seule écriture). */
  function appliquerPhoto(colors) {
    const c = colorimetrieDe(colors, veines, bijoux);
    updateProfil({ avatar: { carnation: colors.peau, cheveux: colors.cheveux, yeux: colors.yeux }, colorimetrie: c });
    notify(`Couleurs de la photo appliquées : ${SAISONS_COULEUR[c.saison].nom}.`);
  }

  return (
    <div>
      <SectionTitle kicker="Profil" title="Mannequin & colorimétrie" />
      <div className="grid gap-6 lg:grid-cols-[minmax(260px,340px)_minmax(0,1fr)]">
        {/* Aperçu en direct (reste visible pendant le réglage sur ordinateur) */}
        <aside className="min-w-0 lg:sticky lg:top-20 lg:self-start">
          <div className="dr-card p-3">
            <PixelMannequin profil={profil} className="overflow-hidden rounded-dr-lg" />
          </div>
        </aside>

        <div className="min-w-0 space-y-6">
          <section className="dr-card p-5">
            <h2 className="mb-1 text-[15px] font-semibold">Colorimétrie</h2>
            <p className="mb-5 text-[12px] text-muted">Tes couleurs : elles habillent le mannequin en direct et définissent ta saison.</p>
            <AvatarControls profil={profil} onChange={updateProfil} />

            <div className="mt-6 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 text-[12px] text-muted">Veines du poignet, à la lumière du jour</div>
                <Segmented value={veines} onChange={setVeines} options={[{ value: 'bleues', label: 'Bleu / violet' }, { value: 'vertes', label: 'Vertes' }, { value: 'mixtes', label: 'Difficile à dire' }]} />
              </div>
              <div>
                <div className="mb-1.5 text-[12px] text-muted">Bijoux qui te mettent en valeur</div>
                <Segmented value={bijoux} onChange={setBijoux} options={[{ value: 'argent', label: 'Argent' }, { value: 'or', label: 'Or' }, { value: 'les deux', label: 'Les deux' }]} />
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button onClick={recalculer}>{colo ? 'Recalculer ma saison' : 'Calculer ma saison'}</Button>
              {colo && <span className="text-[12px] text-faint">Saison actuelle : {SAISONS_COULEUR[colo.saison].nom}</span>}
            </div>

            {/* Analyse par photo : repliée par défaut */}
            <details className="group mt-6 rounded-dr-lg border border-line">
              <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[13px] font-medium [&::-webkit-details-marker]:hidden">
                Définir via une photo
                <span aria-hidden className="text-faint transition-transform group-open:rotate-180">⌄</span>
              </summary>
              <div className="border-t border-line p-4">
                <FaceAnalysis initial={actuelles} onApply={appliquerPhoto} />
              </div>
            </details>
          </section>
          {colo && <PaletteCard colorimetrie={colo} onOverride={(id) => updateProfil({ colorimetrie: { ...colo, saison: id, choix_manuel: true } })} />}
          {colo && <WardrobeMatch garments={garments} saison={colo.saison} />}
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ photo + pipette
function FaceAnalysis({ initial, onApply }) {
  const [photo, setPhoto] = useState(null); // Blob
  const [zone, setZone] = useState('peau');
  const [colors, setColors] = useState(initial);
  const [picked, setPicked] = useState({});
  const [zoom, setZoom] = useState(1);
  const canvasRef = useRef(null);
  const srcRef = useRef(null); // canvas pleine résolution (échantillonnage)
  const fileRef = useRef(null);
  const marks = useRef({});

  useEffect(() => { idbGet(FACE_KEY).then((b) => b && setPhoto(b)).catch(() => {}); }, []);

  useEffect(() => {
    let alive = true;
    if (!photo) { srcRef.current = null; return undefined; }
    blobToCanvas(photo).then((c) => { if (alive) { srcRef.current = c; draw(); } });
    return () => { alive = false; };
  }, [photo]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw(); }, [zoom, picked]); // eslint-disable-line react-hooks/exhaustive-deps

  function draw() {
    const src = srcRef.current, cv = canvasRef.current;
    if (!src || !cv) return;
    // À 1× la photo entière tient dans le cadre (440 px de haut max) ; 2× et 3× agrandissent avec défilement
    const fit = Math.min(cv.parentElement.clientWidth, (440 * src.width) / src.height);
    const w = Math.round(fit * zoom);
    const h = Math.round((w * src.height) / src.width);
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.drawImage(src, 0, 0, w, h);
    for (const [z, p] of Object.entries(marks.current)) {
      const x = p.x * w, y = p.y * h;
      ctx.lineWidth = 2; ctx.strokeStyle = '#FFFFFF';
      ctx.beginPath(); ctx.arc(x, y, 9, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = '#0E0E10'; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(x, y, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#FFFFFF'; ctx.font = '600 11px Inter, sans-serif';
      ctx.fillText(ZONES.find((o) => o.value === z).label, x + 14, y + 4);
    }
  }

  async function onFile(e) {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const small = await downscaleBlob(f, 1400);
    await idbSet(FACE_KEY, small);
    marks.current = {};
    setPicked({}); setZoom(1); setPhoto(small);
  }

  async function removePhoto() {
    await idbDel(FACE_KEY);
    marks.current = {};
    setPhoto(null); setPicked({});
  }

  /** Médiane des pixels dans un disque (rayon adapté à la zone) : résiste aux reflets et aux cils. */
  function sample(evt) {
    const src = srcRef.current, cv = canvasRef.current;
    if (!src) return;
    const rect = cv.getBoundingClientRect();
    const fx = (evt.clientX - rect.left) / rect.width, fy = (evt.clientY - rect.top) / rect.height;
    const sx = Math.round(fx * src.width), sy = Math.round(fy * src.height);
    const r = Math.max(2, Math.round(src.width * (zone === 'yeux' ? 0.004 : zone === 'cheveux' ? 0.012 : 0.015)));
    const x0 = Math.max(0, sx - r), y0 = Math.max(0, sy - r);
    const data = src.getContext('2d').getImageData(x0, y0, Math.min(src.width - x0, 2 * r + 1), Math.min(src.height - y0, 2 * r + 1));
    const ch = [[], [], []];
    for (let y = 0; y < data.height; y++) for (let x = 0; x < data.width; x++) {
      if ((x0 + x - sx) ** 2 + (y0 + y - sy) ** 2 > r * r) continue;
      const i = (y * data.width + x) * 4;
      ch[0].push(data.data[i]); ch[1].push(data.data[i + 1]); ch[2].push(data.data[i + 2]);
    }
    if (!ch[0].length) return;
    const med = ch.map((a) => a.sort((m, n) => m - n)[a.length >> 1]);
    const hex = rgbToHex(med).toUpperCase();
    marks.current = { ...marks.current, [zone]: { x: fx, y: fy } };
    setColors((c) => ({ ...c, [zone]: hex }));
    setPicked((p) => ({ ...p, [zone]: true }));
    const next = ZONES[ZONES.findIndex((o) => o.value === zone) + 1];
    if (next && !picked[next.value]) setZone(next.value);
  }

  const zoneInfo = ZONES.find((o) => o.value === zone);
  const nbPicked = Object.keys(picked).length;
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center justify-between gap-3">
        <p className="text-[12px] leading-relaxed text-muted">
          Photo de face, lumière du jour indirecte, sans maquillage ni filtre. Elle reste sur cet appareil.
        </p>
        {photo && <Button variant="ghost" size="sm" onClick={removePhoto}><IconTrash size={16} /> Supprimer</Button>}
      </div>

      <input ref={fileRef} type="file" accept="image/*" capture="user" className="hidden" onChange={onFile} />
      {!photo ? (
        <button type="button" onClick={() => fileRef.current?.click()}
          className="dr-press mt-3 flex h-40 w-full flex-col items-center justify-center gap-2 rounded-dr-lg border border-dashed border-line-strong text-[13px] text-muted hover:text-ink">
          <IconCamera size={24} /> Prendre ou choisir une photo du visage
        </button>
      ) : (
        <>
          <div className="mb-3 mt-3 flex flex-wrap items-center gap-3">
            <Segmented value={zone} onChange={setZone} options={ZONES.map((z) => ({ value: z.value, label: `${picked[z.value] ? '✓ ' : ''}${z.label}` }))} />
            <Segmented value={zoom} onChange={setZoom} options={[{ value: 1, label: '1×' }, { value: 2, label: '2×' }, { value: 3, label: '3×' }]} />
            <Button variant="ghost" size="sm" onClick={() => fileRef.current?.click()}>Changer</Button>
          </div>
          <p className="mb-2 text-[12px] text-muted">Touche la photo — <span className="text-ink">{zoneInfo.label}</span> : {zoneInfo.hint}.</p>
          <div className="mb-4 max-h-[460px] overflow-auto rounded-dr-lg border border-line bg-surface-2">
            <canvas ref={canvasRef} onClick={sample} className="mx-auto block cursor-crosshair" />
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {ZONES.map((z) => (
              <span key={z.value} className={cx('flex items-center gap-1.5 text-[12px]', picked[z.value] ? 'text-ink' : 'text-faint')}>
                <Swatch hex={colors[z.value]} size={14} /> {z.label}
              </span>
            ))}
            <Button size="sm" disabled={!nbPicked} onClick={() => onApply(colors)}>Appliquer ces couleurs</Button>
          </div>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ résultat
function Axis({ label, value, ends }) {
  const pct = ((value + 1) / 2) * 100;
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-muted"><span>{ends[0]}</span><span className="text-ink">{label}</span><span>{ends[1]}</span></div>
      <div className="relative h-1.5 rounded-full bg-surface-2">
        <span className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface bg-ink shadow" style={{ left: `${pct}%` }} />
      </div>
    </div>
  );
}

function SwatchGrid({ colors, crossed }) {
  return (
    <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
      {colors.map((c) => (
        <div key={c.hex + c.nom} className="min-w-0">
          <div className="relative h-11 rounded-dr-md border border-[rgba(0,0,0,0.06)]" style={{ background: c.hex }}>
            {crossed && <span className="absolute inset-0 flex items-center justify-center text-[18px] text-white mix-blend-difference">✕</span>}
          </div>
          <div className="mt-1 truncate text-[10.5px] text-muted" title={`${c.nom} ${c.hex}`}>{c.nom}</div>
        </div>
      ))}
    </div>
  );
}

function PaletteCard({ colorimetrie, onOverride }) {
  const s = SAISONS_COULEUR[colorimetrie.saison];
  const options = Object.entries(SAISONS_COULEUR).map(([id, x]) => ({ value: id, label: x.nom }));
  return (
    <div className="dr-card p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[11px] uppercase tracking-[0.12em] text-faint">Ta saison · {s.famille}</div>
          <div className="dr-title text-[22px]">{s.nom}</div>
          <p className="mt-1 max-w-md text-[13px] text-muted">{s.description} Métaux : {s.metaux}.</p>
        </div>
        <div className="w-48">
          <Select value={colorimetrie.saison} onChange={onOverride} options={options} />
          <div className="mt-1 text-right text-[11px] text-faint">
            {colorimetrie.choix_manuel ? 'Choisie manuellement' : `Confiance ${colorimetrie.confiance}`}
          </div>
        </div>
      </div>
      {colorimetrie.axes && (
        <div className="mb-5 grid gap-3 sm:grid-cols-3">
          <Axis label="Température" value={colorimetrie.axes.t} ends={['Froid', 'Chaud']} />
          <Axis label="Valeur" value={colorimetrie.axes.v} ends={['Foncé', 'Clair']} />
          <Axis label="Intensité" value={colorimetrie.axes.c} ends={['Doux', 'Vif']} />
        </div>
      )}
      {!colorimetrie.choix_manuel && colorimetrie.classement?.length > 1 && (
        <p className="mb-4 text-[12px] text-muted">
          Saisons voisines : {colorimetrie.classement.slice(1).map((x) => SAISONS_COULEUR[x.id].nom).join(', ')} — si le résultat te semble faux,
          reprends la photo à la lumière du jour ou choisis la saison dans la liste.
        </p>
      )}
      <div className="space-y-4">
        <div><div className="mb-2 text-[12px] font-medium">Couleurs à porter près du visage</div><SwatchGrid colors={s.palette} /></div>
        <div><div className="mb-2 text-[12px] font-medium">Neutres de base</div><SwatchGrid colors={s.neutres} /></div>
        <div><div className="mb-2 text-[12px] font-medium">À éviter près du visage</div><SwatchGrid colors={s.eviter} crossed /></div>
      </div>
    </div>
  );
}

const ORDRE = ['ideale', 'compatible', 'eloignee', 'eviter'];

function WardrobeMatch({ garments, saison }) {
  const rows = useMemo(() => garments.filter((g) => !g.archive && nearFace(g))
    .map((g) => ({ g, m: colorMatch(g.code_hex, saison) })).filter((x) => x.m)
    .sort((a, b) => ORDRE.indexOf(a.m.statut) - ORDRE.indexOf(b.m.statut)), [garments, saison]);
  const match = useMemo(() => new Map(rows.map((x) => [x.g.id, x.m])), [rows]);
  return (
    <div className="dr-card p-5">
      <h2 className="mb-1 text-[15px] font-semibold">Ton dressing face à ta palette</h2>
      <p className="mb-4 text-[12px] text-muted">Pièces portées près du visage, des plus accordées aux plus éloignées. Bas et chaussures restent libres.</p>
      <div className="mb-6 grid grid-cols-4 gap-2 text-center">
        {ORDRE.map((st) => (
          <div key={st} className="rounded-dr-md border border-line p-2">
            <div className="dr-title text-[20px] tabular-nums">{rows.filter((x) => x.m.statut === st).length}</div>
            <div className="text-[11px] text-muted">{STATUT_LABEL[st]}</div>
          </div>
        ))}
      </div>
      <GarmentRows items={rows.map((x) => x.g)} width="w-[34vw] max-w-[150px] sm:w-[140px]" renderItem={(g) => {
        const m = match.get(g.id);
        return (
          <div className="min-w-0" title={`${g.nom} — proche de ${m.proche.nom} (ΔE ${m.ecart})`}>
            <div className={cx('dr-stage relative aspect-square overflow-hidden rounded-dr-md border border-line p-[6%]', m.statut === 'eviter' && 'opacity-60')}>
              <GarmentImage garment={g} flat className="h-full w-full" />
              <span className={cx('absolute left-1.5 top-1.5 rounded-full bg-surface/90 px-1.5 py-0.5 text-[10px] font-medium', m.statut === 'eviter' ? 'text-[var(--dr-color-bad)]' : m.statut === 'eloignee' ? 'text-muted' : 'text-ink')}>
                {STATUT_LABEL[m.statut]}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-1 text-[11.5px]"><Swatch hex={g.code_hex} size={8} /><span className="truncate">{g.nom}</span></div>
            <div className="flex items-center gap-1 text-[10.5px] text-faint"><Swatch hex={m.proche.hex} size={7} /><span className="truncate">{m.proche.nom}</span></div>
          </div>
        );
      }} />
    </div>
  );
}
