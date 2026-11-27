// Réglages : stockage GitHub (token local), IA Gemini, météo, images, données.

import { useState } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { COLLECTIONS } from '../data/schema.js';
import { createGithubAdapter } from '../data/adapters/githubSync.js';
import { createLocalAdapter } from '../data/adapters/localAdapter.js';
import { downloadBlob } from '../lib/image.js';
import { generate, listModels } from '../services/gemini.js';
import { CityPicker } from '../components/CityPicker.jsx';
import { Button, Chip, Field, SectionTitle, Select, Spinner, Toggle } from '../components/ui.jsx';

function Block({ title, children, desc }) {
  return (
    <section className="grid gap-6 border-t border-line py-8 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div>
        <h3 className="dr-title text-2xl">{title}</h3>
        {desc && <p className="mt-2 text-xs leading-relaxed text-muted">{desc}</p>}
      </div>
      <div className="space-y-5">{children}</div>
    </section>
  );
}

export function SettingsView() {
  const { settings, updateSettings, adapter, pending, flush, reload, notify, skillXml, dressing, tenues, journal } = useDressing();
  const [gh, setGh] = useState(settings.github);
  const [storage, setStorage] = useState(settings.storage);
  const [gem, setGem] = useState(settings.gemini);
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

  // ---------------------------------------------------------------- Gemini
  const loadModels = () => run('models', async () => {
    const list = await listModels(gem.apiKey);
    setModels(list);
    notify(`${list.length} modèle(s) disponible(s).`);
  });
  const testGemini = () => run('gtest', async () => {
    const txt = await generate({ apiKey: gem.apiKey, model: gem.model, parts: [{ text: 'Réponds uniquement : OK' }], json: false, temperature: 0 });
    notify(`Gemini répond : ${txt.trim().slice(0, 40)}`);
  });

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
              <input className="dr-input font-mono text-xs" type="password" value={gh.token} onChange={(e) => setGh({ ...gh, token: e.target.value.trim() })} autoComplete="off" />
            </Field>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <Button variant="secondary" size="sm" onClick={testGithub} disabled={busy || !gh.token}>{busy === 'test' && <Spinner />} Tester</Button>
              <Button variant="secondary" size="sm" onClick={initFiles} disabled={busy || !gh.token}>{busy === 'init' && <Spinner />} Créer les fichiers manquants</Button>
              <Button variant="secondary" size="sm" onClick={migrate} disabled={busy || !gh.token}>{busy === 'migrate' && <Spinner />} Envoyer les données locales</Button>
            </div>
            {log && <p className="text-xs text-muted sm:col-span-2">{log}</p>}
          </div>
        )}
        <Button onClick={saveStorage}>Appliquer</Button>
        <p className="text-xs text-faint">Source active : {adapter.label}</p>
      </Block>

      <Block title="Synchronisation" desc="Hors ligne, les modifications sont mises en file d'attente et rejouées automatiquement au retour du réseau.">
        <p className="text-sm">{pending ? `${pending} modification(s) en attente d’envoi.` : 'Tout est synchronisé.'}</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={() => run('flush', async () => { const r = await flush(); notify(r ? `${r} élément(s) toujours en attente.` : 'Synchronisation terminée.'); })} disabled={busy === 'flush'}>Synchroniser maintenant</Button>
          <Button variant="secondary" size="sm" onClick={() => run('reload', reload)}>Recharger depuis la source</Button>
        </div>
      </Block>

      <Block title="Intelligence artificielle" desc="Clé gratuite Google AI Studio (aistudio.google.com). Quotas du palier gratuit fixés par Google ; en cas de dépassement, les règles locales prennent le relais.">
        <Field label="Clé API Gemini"><input className="dr-input font-mono text-xs" type="password" value={gem.apiKey} onChange={(e) => setGem({ ...gem, apiKey: e.target.value.trim() })} autoComplete="off" /></Field>
        <Field label="Modèle" hint="« gemini-flash-latest » suit la dernière version Flash. Charge la liste pour choisir un modèle précis.">
          {models.length ? <Select value={gem.model} onChange={(v) => setGem({ ...gem, model: v })} options={models.map((m) => ({ value: m.id, label: `${m.label} (${m.id})` }))} />
            : <input className="dr-input font-mono text-xs" value={gem.model} onChange={(e) => setGem({ ...gem, model: e.target.value.trim() })} />}
        </Field>
        <Toggle checked={gem.autoAnalyze} onChange={(v) => setGem({ ...gem, autoAnalyze: v })} label="Analyser automatiquement chaque nouvelle pièce" />
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" onClick={loadModels} disabled={!gem.apiKey || busy}>{busy === 'models' && <Spinner />} Charger les modèles</Button>
          <Button variant="secondary" size="sm" onClick={testGemini} disabled={!gem.apiKey || busy}>{busy === 'gtest' && <Spinner />} Tester</Button>
          <Button size="sm" onClick={() => { updateSettings({ ...settings, gemini: gem }); notify('Réglages IA enregistrés.'); }}>Enregistrer</Button>
        </div>
      </Block>

      <Block title="Météo" desc="Open-Meteo, gratuit et sans clé. Géolocalisation de l'appareil, ou ville fixe.">
        <div className="flex gap-2">
          <Chip active={settings.meteo.mode === 'geo'} onClick={() => updateSettings({ ...settings, meteo: { ...settings.meteo, mode: 'geo' } })}>Géolocalisation</Chip>
          <Chip active={settings.meteo.mode === 'manuel'} onClick={() => setCityOpen(true)}>Ville fixe{settings.meteo.ville ? ` · ${settings.meteo.ville}` : ''}</Chip>
        </div>
        <p className="text-xs text-faint">Si la localisation est refusée, la ville fixe sert de repli.</p>
      </Block>

      <Block title="Images" desc="Traitement 100 % local. Le WebP divise le poids par 2 à 4 par rapport au PNG, transparence conservée.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Format"><Select value={img.format} onChange={(v) => setImg('format', v)} options={[{ value: 'image/webp', label: 'WebP (recommandé)' }, { value: 'image/png', label: 'PNG' }]} /></Field>
          <Field label="Côté maximal"><Select value={String(img.maxSize)} onChange={(v) => setImg('maxSize', Number(v))} options={['600', '800', '1000', '1200'].map((v) => ({ value: v, label: `${v} px` }))} /></Field>
          <Field label="Modèle de détourage"><Select value={img.model} onChange={(v) => setImg('model', v)} options={[{ value: 'isnet_quint8', label: 'Rapide (plus léger)' }, { value: 'isnet_fp16', label: 'Équilibré (recommandé)' }, { value: 'isnet', label: 'Précis (plus lourd)' }]} /></Field>
          <Field label={`Normalisation de l'exposition · ${Math.round(img.exposure * 100)} %`}>
            <input type="range" min="0" max="1" step="0.05" value={img.exposure} onChange={(e) => setImg('exposure', Number(e.target.value))} className="w-full accent-[var(--dr-color-ink)]" />
          </Field>
        </div>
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
