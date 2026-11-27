// Formats d'affichage : conventions financières (séparateur de milliers, négatifs entre parenthèses).

const nf0 = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function formatNumber(n, decimals = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  const f = decimals ? nf2 : nf0;
  return n < 0 ? `(${f.format(Math.abs(n))})` : f.format(n);
}

export function formatEUR(n, decimals = 0) {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return `${formatNumber(n, decimals)} €`;
}

export function formatPct(ratio) {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) return '—';
  return `${formatNumber(Math.round(ratio * 100))} %`;
}

/** Date ISO locale du jour (AAAA-MM-JJ) — sans décalage UTC. */
export function todayISO(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const j = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${j}`;
}

export function parseISO(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function daysBetween(isoA, isoB) {
  return Math.round((parseISO(isoB) - parseISO(isoA)) / 86400000);
}

export function addDays(iso, n) {
  const d = parseISO(iso);
  d.setDate(d.getDate() + n);
  return todayISO(d);
}

const dfLong = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const dfShort = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
const dfMonth = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' });

export const formatDateLong = (iso) => (iso ? dfLong.format(parseISO(iso)) : '—');
export const formatDateShort = (iso) => (iso ? dfShort.format(parseISO(iso)) : '—');
export const formatMonth = (d) => dfMonth.format(d);

/** Saison météorologique (hémisphère nord) d'une date ISO. */
export function seasonOf(iso = todayISO()) {
  const m = parseISO(iso).getMonth() + 1;
  if (m === 12 || m <= 2) return 'Hiver';
  if (m <= 5) return 'Printemps';
  if (m <= 8) return 'Été';
  return 'Automne';
}
