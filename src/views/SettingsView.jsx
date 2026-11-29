// Réglages : stockage GitHub (token local), IA (Gemini + secours), météo, images, données.

import { useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { COLLECTIONS } from '../data/schema.js';
import { createGithubAdapter } from '../data/adapters/githubSync.js';
import { createLocalAdapter } from '../data/adapters/localAdapter.js';
import { downloadBlob } from '../lib/image.js';
import { geminiGenerate, listModels, pickFallbacks } from '../services/gemini.js';
import { PRESETS, compatGenerate, compatListModels } from '../services/openaiCompat.js';
import { callAI } from '../services/ai.js';
import { CityPicker } from '../components/CityPicker.jsx';
import { Button, Chip, Field, SectionTitle, Select, Spinner, Toggle } from '../components/ui.jsx';
import { testRelay } from '../services/productImport.js';
import { cutoutPaths, recenterAll } from '../services/recenter.js';

function Block({ title, children, desc }) {
  return (
    <section className="grid gap-6 border-t border-line py-8 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div>
        <h3 className="dr-title text-[18px]">{title}</h3>
        {desc && <p className="mt-2 text-[12px] leading-relaxed text-muted">{desc}</p>}
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

/** Recadrage des découpes déjà enregistrées (carré standard, marge 10 %, pièce centrée). */
function RecenterBlock({ img, notify }) {
  const { dressing, getImageUrl, replaceImage } = useDressing();
  const [progress, setProgress] = useState(null); // { done, total }
  const [report, setReport] = useState(null);
  const total = cutoutPaths(dressing.vetements).length;

  async function run() {
    setReport(null);
    setProgress({ done: 0, total });
    const r = await recenterAll({
      garments: dressing.vetements, getImageUrl, replaceImage, size: img.maxSize, quality: img.quality,
      onProgress: ({ done, total: t }) => setProgress({ done, total: t }),
    });
    setProgress(null);
    setReport(r);
    notify(`${r.recentered} visuel(s) recentré(s), ${r.skipped} déjà au format.${r.failed.length ? ` ${r.failed.length} échec(s).` : ''}`, r.failed.length ? 'error' : 'info');
  }

  return (
    <div className="border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="ghost" size="sm" disabled={!!progress || !total} onClick={run}>
          {progress ? <Spinner /> : null} Recentrer les visuels existants
        </Button>
        <span className="text-[12px] text-faint">
          {progress ? `${progress.done} / ${progress.total}…` : `${total} visuel(s) · carré ${img.maxSize} px, marge 10 %, pièce centrée`}
        </span>
      </div>
      {report?.failed.length > 0 && (
        <ul className="mt-2 list-disc pl-5 text-[12px] text-muted">{report.failed.map((f) => <li key={f}>{f}</li>)}</ul>
      )}
    </div>
  );
}

/** Relais Cloudflare pour l'import depuis un lien (guide : README, « Import depuis un lien »). */
function ImportRelayBlock({ settings, updateSettings, notify }) {
  const [relay, setRelay] = useState(settings.importRelay || { url: '', key: '' });
  const [testing, setTesting] = useState(false);
  async function saveAndTest() {
    const next = { url: relay.url.trim().replace(/\/+$/, ''), key: relay.key.trim() };
    updateSettings({ ...settings, importRelay: next });
    setTesting(true);
    try {
      await testRelay(next);
      notify('Relais opérationnel : tu peux importer depuis un lien.');
    } catch (e) {
      notify(e.message, 'error');
    } finally {
      setTesting(false);
    }
  }
  return (
    <Block title="Import depuis un lien" desc="Ton relais Cloudflare gratuit lit la page produit d'une boutique (le navigateur ne peut pas la lire seul). Adresse et clé restent dans ce navigateur.">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Adresse du relais" hint="Ex. https://garde-robe-relais.ton-pseudo.workers.dev">
          <input className="dr-input" value={relay.url} onChange={(e) => setRelay({ ...relay, url: e.target.value })} autoCapitalize="none" inputMode="url" />
        </Field>
        <Field label="Clé du relais" hint="La valeur de RELAY_KEY saisie dans Cloudflare.">
          <input className="dr-input font-mono text-[12px]" type="password" value={relay.key} onChange={(e) => setRelay({ ...relay, key: e.target.value })} autoComplete="off" />
        </Field>
      </div>
      <Button variant="secondary" disabled={testing || !relay.url || !relay.key} onClick={saveAndTest}>{testing && <Spinner />} Enregistrer et tester</Button>
    </Block>
  );
}

export function SettingsView() {
  const { settings, updateSettings, adapter, pending, flush, reload, notify, skillXml, dressing, tenues, journal } = useDressing();
  const [gh, setGh] = useState(settings.github);
  const [storage, setStorage] = useState(settings.storage);
  const [gem, setGem] = useState(settings.gemini);
  const [sec, setSec] = useState(settings.secondaire);
  const [secModels, setSecModels] = useState([]);
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState('');
  const [log, setLog] = useState('');
  const [cityOpen, setCityOpen] = useState(false);

  const run = async (key, fn) => {
    setBusy(key);
    try { await fn(); } catch (e) { notify(e.message, 'error'); } finally { setBusy(''); }
  };

  // ---------------------------------------------------------------- GitHub
  const testGithub = () => run('test', async () => {
    const r = await createGithubAdapter(gh).testConnection();
    if (!r.private) notify('Attention : le dépôt est PUBLIC. Tes données seraient visibles par tous.', 'error');
    notify(r.canWrite ? `Connexion réussie (${r.private ? 'dépôt privé' : 'dépôt public'}, branche par défaut : ${r.defaultBranch}).` : 'Connexion réussie mais le token n’a pas le droit d’écriture.', r.canWrite ? 'info' : 'error');
  });

  const initFiles = () => run('init', async () => {
    const created = await createGithubAdapter(gh).initMissingFiles(skillXml);
    notify(created.length ? `Créé(s) : ${created.join(', ')}` : 'Tous les fichiers existent déjà.');
  });

  const migrate = () => run('migrate', async () => {
    if (!window.confirm('Remplacer les fichiers JSON du dépôt par les données locales (démo) et envoyer leurs images ?')) return;
    const local = createLocalAdapter();
    const remote = createGithubAdapter(gh);
    const data = await local.loadAll();
    for (const c of Object.keys(COLLECTIONS)) {
      setLog(`Envoi de ${COLLECTIONS[c].file}…`);
      await remote.apply({ collection: c, type: 'doc.replace', payload: { doc: data[c] } });
    }
    const items = data.dressing.vetements;
    for (let i = 0; i < items.length; i++) {
      setLog(`Image ${i + 1} / ${items.length}…`);
      const blob = await local.getImageBlob(items[i].image_path);
      if (blob) await remote.putImage(items[i].image_path, blob);
    }
    setLog('');
    notify('Migration terminée.');
  });

  const saveStorage = () => {
    updateSettings({ ...settings, storage, github: gh });
    notify(storage === 'github' ? 'Stockage GitHub activé.' : 'Mode démo locale activé.');
  };

  // ---------------------------------------------------------------- IA
  const loadModels = () => run('models', async () => {
    const list = await listModels(gem.apiKey);
    setModels(list);
    const fallbacks = pickFallbacks(list, gem.model);
    setGem((g) => ({ ...g, fallbacks }));
    notify(`${list.length} modèle(s) disponible(s) ; ${fallbacks.length} modèle(s) de secours retenus.`);
  });
  const testGemini = () => run('gtest', async () => {
    const txt = await geminiGenerate({ apiKey: gem.apiKey, model: gem.model, text: 'Réponds uniquement : OK', json: false, temperature: 0 });
    notify(`${gem.model} répond : ${txt.trim().slice(0, 40)}`);
  });
  const loadSecModels = () => run('smodels', async () => {
    const list = await compatListModels(sec);
    setSecModels(list);
    notify(`${list.length} modèle(s) ; ${list.filter((m) => m.vision && m.free).length} gratuit(s) acceptant les images.`);
  });
  const testSecondary = () => run('stest', async () => {
    const txt = await compatGenerate(sec, { text: 'Réponds uniquement : OK', json: false, temperature: 0 });
    notify(`${sec.model} répond : ${String(txt).trim().slice(0, 40)}`);
  });
  const testChain = () => run('chain', async () => {
    const next = { ...settings, gemini: gem, secondaire: sec };
    const { model, provider } = await callAI(next, { text: 'Réponds uniquement : OK', json: false, temperature: 0, onStatus: (m) => notify(m) });
    notify(`Chaîne IA opérationnelle : réponse de ${model} (${provider === 'gemini' ? 'Gemini' : 'secours'}).`);
  });
  const saveAI = () => { updateSettings({ ...settings, gemini: gem, secondaire: sec }); notify('Réglages IA enregistrés.'); };

  // ---------------------------------------------------------------- Données
  const exportJson = () => {
    for (const [c, doc] of [['dressing', dressing], ['tenues', tenues], ['journal', journal]]) {
      downloadBlob(new Blob([JSON.stringify(doc, null, 2) + '\n'], { type: 'application/json' }), COLLECTIONS[c].file);
    }
  };

  const img = settings.images;
  const setImg = (k, v) => updateSettings({ ...settings, images: { ...img, [k]: v } });

  return (
    <div className="max-w-4xl">
      <SectionTitle kicker="Configuration" title="Réglages" />

      <Block title="Stockage" desc="Le dépôt GitHub privé est la base de données : JSON lisibles + dossier images/. Le token reste dans ce navigateur uniquement.">
        <div className="flex gap-2">
          <Chip active={storage === 'local'} onClick={() => setStorage('local')}>Démo locale</Chip>
          <Chip active={storage === 'github'} onClick={() => setStorage('github')}>Dépôt GitHub privé</Chip>
        </div>
        {storage === 'github' && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Utilisateur GitHub"><input className="dr-input" value={gh.owner} onChange={(e) => setGh({ ...gh, owner: e.target.value.trim() })} autoCapitalize="none" /></Field>
            <Field label="Dépôt privé"><input className="dr-input" value={gh.repo} onChange={(e) => setGh({ ...gh, repo: e.target.value.trim() })} autoCapitalize="none" /></Field>
            <Field label="Branche"><input className="dr-input" value={gh.branch} onChange={(e) => setGh({ ...gh, branch: e.target.value.trim() })} autoCapitalize="none" /></Field>
            <Field label="Personal Access Token" hint="Fine-grained, limité à ce dépôt, permission Contents : Read and write.">
              <input className="dr-input font-mono text-[12px]" type="password" value={gh.token} onChange={(e) => setGh({ ...gh, token: e.target.value.trim() })} autoComplete="off" />
            </Field>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button variant="secondary" size="sm" onClick={testGithub} disabled={busy || !gh.token}>{busy === 'test' && <Spinner />} Tester</Button>
              <Button variant="secondary" size="sm" onClick={initFiles} disabled={busy || !gh.token}>{busy === 'init' && <Spinner />} Créer les fichiers manquants</Button>
              <Button variant="secondary" size="sm" onClick={migrate} disabled={busy || !gh.token}>{busy === 'migrate' && <Spinner />} Envoyer les données locales</Button>
            </div>
            {log && <p className="text-[12px] text-muted sm:col-span-2">{log}</p>}
          </div>
        )}
        <Button onClick={saveStorage}>Appliquer</Button>
        <p className="text-[12px] text-faint">Source active : {adapter.label}</p>
      </Block>

      <Block title="Synchronisation" desc="Hors ligne, les modifications sont mises en file d'attente et rejouées automatiquement au retour du réseau.">
        <p className="text-[13px]">{pending ? `${pending} modification(s) en attente d’envoi.` : 'Tout est synchronisé.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => run('flush', async () => { const r = await flush(); notify(r ? `${r} élément(s) toujours en attente.` : 'Synchronisation terminée.'); })} disabled={busy === 'flush'}>Synchroniser maintenant</Button>
          <Button variant="secondary" size="sm" onClick={() => run('reload', reload)}>Recharger depuis la source</Button>
        </div>
      </Block>

      <Block title="Intelligence artificielle" desc="Gemini (clé gratuite Google AI Studio) est appelé en premier. En cas de surcharge (503) ou de quota (429) : nouvelles tentatives automatiques, puis modèles de secours, puis fournisseur secondaire. Si tout est saturé, la pièce est enregistrée et analysée plus tard, automatiquement.">
        <div className="space-y-4 rounded-dr-lg border border-line p-4">
          <div className="text-[13px] font-semibold">1 · Gemini</div>
          <Field label="Clé API Gemini"><input className="dr-input font-mono text-[12px]" type="password" value={gem.apiKey} onChange={(e) => setGem({ ...gem, apiKey: e.target.value.trim() })} autoComplete="off" /></Field>
          <Field label="Modèle principal" hint="Par défaut gemini-3.8-flash (précis), avec gemini-3.5-flash-lite (rapide) en secours.">
            {models.length ? <Select value={gem.model} onChange={(v) => setGem({ ...gem, model: v, fallbacks: pickFallbacks(models, v) })} options={models.map((m) => ({ value: m.id, label: `${m.label} (${m.id})` }))} />
              : <input className="dr-input font-mono text-[12px]" value={gem.model} onChange={(e) => setGem({ ...gem, model: e.target.value.trim() })} />}
          </Field>
          <Field label="Modèles de secours (dans l'ordre, séparés par des virgules)" hint="Remplis automatiquement par « Charger les modèles ».">
            <input className="dr-input font-mono text-[12px]" value={(gem.fallbacks || []).join(', ')}
              onChange={(e) => setGem({ ...gem, fallbacks: e.target.value.split(',').map((x) => x.trim()).filter(Boolean) })} />
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" size="sm" onClick={loadModels} disabled={!gem.apiKey || !!busy}>{busy === 'models' && <Spinner />} Charger les modèles</Button>
            <Button variant="secondary" size="sm" onClick={testGemini} disabled={!gem.apiKey || !!busy}>{busy === 'gtest' && <Spinner />} Tester le modèle principal</Button>
          </div>
        </div>

        <div className="space-y-4 rounded-dr-lg border border-line p-4">
          <Toggle checked={sec.enabled} onChange={(v) => setSec({ ...sec, enabled: v })} label="2 · Fournisseur de secours (gratuit)" />
          {sec.enabled && (
            <>
              <Field label="Fournisseur">
                <Select value={sec.preset} onChange={(v) => setSec({ ...sec, preset: v, baseUrl: PRESETS[v].baseUrl || sec.baseUrl, model: PRESETS[v].model })}
                  options={Object.entries(PRESETS).map(([k, p]) => ({ value: k, label: p.label }))} />
              </Field>
              {sec.preset === 'custom' && <Field label="URL de base (…/v1)"><input className="dr-input font-mono text-[12px]" value={sec.baseUrl} onChange={(e) => setSec({ ...sec, baseUrl: e.target.value.trim() })} /></Field>}
              <Field label="Clé API" hint={PRESETS[sec.preset]?.keyUrl ? `Crée une clé gratuite sur ${PRESETS[sec.preset].keyUrl.replace('https://', '')}` : undefined}>
                <input className="dr-input font-mono text-[12px]" type="password" value={sec.apiKey} onChange={(e) => setSec({ ...sec, apiKey: e.target.value.trim() })} autoComplete="off" />
              </Field>
              <Field label="Modèle (doit accepter les images)" hint={sec.preset === 'openrouter' ? '« openrouter/free » choisit automatiquement un modèle gratuit disponible.' : 'Charge la liste puis choisis un modèle marqué « images ».'}>
                {secModels.length
                  ? <Select value={sec.model} onChange={(v) => setSec({ ...sec, model: v })} options={secModels.map((m) => ({ value: m.id, label: `${m.id}${m.vision ? ' · images' : ''}${m.free ? ' · gratuit' : ''}` }))} />
                  : <input className="dr-input font-mono text-[12px]" value={sec.model} onChange={(e) => setSec({ ...sec, model: e.target.value.trim() })} />}
              </Field>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={loadSecModels} disabled={!sec.apiKey || !!busy}>{busy === 'smodels' && <Spinner />} Charger les modèles</Button>
                <Button variant="secondary" size="sm" onClick={testSecondary} disabled={!sec.apiKey || !sec.model || !!busy}>{busy === 'stest' && <Spinner />} Tester</Button>
              </div>
              <p className="text-[12px] text-faint">Un échec « appel bloqué par le navigateur » signifie que ce service refuse les appels directs depuis une page web : choisis-en un autre.</p>
            </>
          )}
        </div>

        <Toggle checked={gem.autoAnalyze} onChange={(v) => setGem({ ...gem, autoAnalyze: v })} label="Analyser automatiquement les nouvelles pièces et relancer les fiches en attente" />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={testChain} disabled={!!busy || !(gem.apiKey || (sec.enabled && sec.apiKey))}>{busy === 'chain' && <Spinner />} Tester toute la chaîne</Button>
          <Button size="sm" onClick={saveAI}>Enregistrer</Button>
        </div>
      </Block>

      <ImportRelayBlock settings={settings} updateSettings={updateSettings} notify={notify} />

      <Block title="Météo" desc="Open-Meteo, gratuit et sans clé. Géolocalisation de l'appareil, ou ville fixe.">
        <div className="flex gap-2">
          <Chip active={settings.meteo.mode === 'geo'} onClick={() => updateSettings({ ...settings, meteo: { ...settings.meteo, mode: 'geo' } })}>Géolocalisation</Chip>
          <Chip active={settings.meteo.mode === 'manuel'} onClick={() => setCityOpen(true)}>Ville fixe{settings.meteo.ville ? ` · ${settings.meteo.ville}` : ''}</Chip>
        </div>
        <p className="text-[12px] text-faint">Si la localisation est refusée, la ville fixe sert de repli.</p>
      </Block>

      <Block title="Images" desc="Traitement 100 % local. Chaque découpe est recadrée en carré, pièce centrée avec 10 % de marge. Le WebP divise le poids par 2 à 4 par rapport au PNG, transparence conservée.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Format"><Select value={img.format} onChange={(v) => setImg('format', v)} options={[{ value: 'image/webp', label: 'WebP (recommandé)' }, { value: 'image/png', label: 'PNG' }]} /></Field>
          <Field label="Taille du carré"><Select value={String(img.maxSize)} onChange={(v) => setImg('maxSize', Number(v))} options={['600', '800', '1000', '1200'].map((v) => ({ value: v, label: `${v} × ${v} px${v === '800' ? ' (standard)' : ''}` }))} /></Field>
          <Field label="Modèle de détourage"><Select value={img.model} onChange={(v) => setImg('model', v)} options={[{ value: 'isnet_quint8', label: 'Rapide (plus léger)' }, { value: 'isnet_fp16', label: 'Équilibré (recommandé)' }, { value: 'isnet', label: 'Précis (plus lourd)' }]} /></Field>
          <div className="sm:col-span-2"><Toggle checked={img.keepOriginals} onChange={(v) => setImg('keepOriginals', v)} label="Conserver la photo d'origine et le masque (retouche possible plus tard, ≈ 200 Ko par pièce)" /></div>
          <Field label={`Normalisation de l'exposition · ${Math.round(img.exposure * 100)} %`}>
            <input type="range" min="0" max="1" step="0.05" value={img.exposure} onChange={(e) => setImg('exposure', Number(e.target.value))} className="w-full accent-[var(--dr-color-ink)]" />
          </Field>
        </div>
        <RecenterBlock img={img} notify={notify} />
      </Block>

      <Block title="Données" desc="Export des trois fichiers JSON pour sauvegarde ou import dans l'application centrale.">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={exportJson}>Exporter les JSON</Button>
          {adapter.kind === 'local' && (
            <Button variant="danger" size="sm" onClick={async () => { if (window.confirm('Effacer les données de démo de cet appareil ?')) { await adapter.reset(); reload(); } }}>Réinitialiser la démo</Button>
          )}
        </div>
      </Block>

      <CityPicker open={cityOpen} onClose={() => setCityOpen(false)} onPick={(c) => updateSettings({ ...settings, meteo: { mode: 'manuel', ville: c.nom, lat: c.lat, lon: c.lon } })} />
    </div>
  );
}
