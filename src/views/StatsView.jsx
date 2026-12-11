// Statistiques de style et de rentabilité (calculées à la volée depuis dressing.json).

import { categorieLabel } from '../data/taxonomie.js';
import { useMemo } from 'react';
import { useDressing } from '../data/DressingStore.jsx';
import { formatDateShort, formatEUR, formatNumber, formatPct } from '../lib/format.js';
import { SEUIL_DORMANCE, computeStats } from '../services/stats.js';
import { GarmentImage } from '../components/GarmentImage.jsx';
import { Empty, SectionTitle, Swatch } from '../components/ui.jsx';

function Kpi({ label, value, sub }) {
  return (
    <div className="bg-surface p-5">
      <div className="dr-label mb-2">{label}</div>
      <div className="dr-title text-[32px]">{value}</div>
      {sub && <div className="mt-1 text-[12px] text-muted">{sub}</div>}
    </div>
  );
}

function Panel({ title, children, className = '' }) {
  return (
    <section className={`dr-card p-5 sm:p-6 ${className}`}>
      <h3 className="dr-title mb-5 text-2xl">{title}</h3>
      {children}
    </section>
  );
}

function Row({ g, right, sub }) {
  return (
    <li className="flex items-center gap-3 py-2.5">
      <GarmentImage garment={g} flat className="dr-stage h-11 w-11 shrink-0 rounded-[10px] border border-line p-1.5" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px]">{g.nom}</div>
        {sub && <div className="text-[12px] text-muted">{sub}</div>}
      </div>
      <div className="text-right text-[13px] tabular-nums">{right}</div>
    </li>
  );
}

export function StatsView() {
  const { garments } = useDressing();
  const s = useMemo(() => computeStats(garments), [garments]);
  if (!s.total) return <div><SectionTitle kicker="Analyse" title="Statistiques" /><Empty title="Pas encore de données">Ajoute des pièces pour voir tes statistiques.</Empty></div>;
  const maxCat = Math.max(...s.parCategorie.map((c) => c.n));
  const maxPal = Math.max(...s.palette.map((p) => p.n));

  return (
    <div>
      <SectionTitle kicker="Analyse" title="Statistiques" />

      <div className="mb-8 grid grid-cols-2 gap-px border border-line bg-line lg:grid-cols-4">
        <Kpi label="Pièces actives" value={formatNumber(s.total)} sub={`${formatNumber(s.archives)} archivée(s)`} />
        <Kpi label="Valeur du dressing" value={formatEUR(s.valeur)} sub="Prix d'achat renseignés" />
        <Kpi label="Coût moyen par port" value={formatEUR(s.coutMoyenParPort, 2)} sub="Σ prix ÷ Σ ports" />
        <Kpi label="Taux de dormance" value={formatPct(s.tauxDormance)} sub={`${s.dormantes.length} pièce(s) > ${SEUIL_DORMANCE} j`} />
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Panel title="Répartition par catégorie">
          <ul className="space-y-3">
            {s.parCategorie.map((c) => (
              <li key={c.categorie} className="grid grid-cols-[8.5rem_1fr_4.5rem] items-center gap-3 text-[13px]">
                <span>{categorieLabel(c.categorie)}</span>
                <span className="h-1.5 bg-bg"><span className="block h-1.5 bg-accent" style={{ width: `${(c.n / maxCat) * 100}%` }} /></span>
                <span className="text-right tabular-nums text-muted">{c.n} · {formatPct(c.part)}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Palette de couleurs">
          <div className="mb-5 flex h-10 overflow-hidden border border-line">
            {s.palette.map((p) => <span key={p.nom} title={`${p.nom} · ${p.n}`} style={{ background: p.hex, flex: p.n }} />)}
          </div>
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2 text-[13px]">
            {s.palette.map((p) => (
              <li key={p.nom} className="flex items-center gap-2">
                <Swatch hex={p.hex} size={12} />
                <span className="flex-1 truncate">{p.nom}</span>
                <span className="h-1 w-10 bg-bg"><span className="block h-1 bg-line-strong" style={{ width: `${(p.n / maxPal) * 100}%` }} /></span>
                <span className="w-5 text-right tabular-nums text-muted">{p.n}</span>
              </li>
            ))}
          </ul>
        </Panel>

        <Panel title="Les plus portées">
          <ul className="divide-y divide-line">
            {s.plusPortees.map((g) => <Row key={g.id} g={g} right={`${formatNumber(g.nb_ports)} ports`} sub={`Dernier port : ${formatDateShort(g.dernier_port)}`} />)}
          </ul>
        </Panel>

        <Panel title={`Pièces dormantes (> ${SEUIL_DORMANCE} jours)`}>
          {s.dormantes.length ? (
            <ul className="divide-y divide-line">
              {s.dormantes.slice(0, 8).map(({ g, jours, jamais }) => (
                <Row key={g.id} g={g} right={jours === null ? '—' : `${formatNumber(jours)} j`} sub={jamais ? 'Jamais portée' : `Dernier port : ${formatDateShort(g.dernier_port)}`} />
              ))}
            </ul>
          ) : <p className="text-[13px] text-muted">Aucune pièce dormante : tout le dressing tourne.</p>}
        </Panel>

        <Panel title="Coût par port" className="lg:col-span-2">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-[13px]">
              <thead>
                <tr className="border-b border-line text-left">
                  <th className="dr-label py-2 font-normal">Pièce</th>
                  <th className="dr-label py-2 text-right font-normal">Prix</th>
                  <th className="dr-label py-2 text-right font-normal">Ports</th>
                  <th className="dr-label py-2 text-right font-normal">Coût / port</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {s.coutParPort.map(({ g, cpp }) => (
                  <tr key={g.id}>
                    <td className="py-2.5"><span className="flex items-center gap-2"><Swatch hex={g.code_hex} size={10} />{g.nom}</span></td>
                    <td className="py-2.5 text-right tabular-nums">{formatEUR(g.prix_achat)}</td>
                    <td className="py-2.5 text-right tabular-nums">{formatNumber(g.nb_ports)}</td>
                    <td className="py-2.5 text-right tabular-nums">{cpp === null ? <span className="text-faint">non portée</span> : formatEUR(cpp, 2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}
