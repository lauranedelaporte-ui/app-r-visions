/**
 * Projections financières — SIMULATIONS, jamais des garanties.
 * On distingue toujours : sommes investies (certaines), valorisation projetée et rendement hypothétique.
 */
export interface ProjectionPoint {
  year: number;
  invested: number;
  value: number;
  gains: number;
}

export function project(opts: { initial: number; monthly: number; annualRate: number; years: number; feesRate?: number }): ProjectionPoint[] {
  const r = (opts.annualRate - (opts.feesRate ?? 0)) / 100 / 12;
  let value = opts.initial;
  let invested = opts.initial;
  const out: ProjectionPoint[] = [{ year: 0, invested, value, gains: 0 }];
  for (let m = 1; m <= opts.years * 12; m++) {
    value = value * (1 + r) + opts.monthly;
    invested += opts.monthly;
    if (m % 12 === 0) out.push({ year: m / 12, invested: Math.round(invested), value: Math.round(value), gains: Math.round(value - invested) });
  }
  return out;
}

/** Mois nécessaires pour atteindre une cible (null si jamais en 100 ans). */
export function monthsToTarget(opts: { current: number; monthly: number; annualRate: number; target: number }): number | null {
  const r = opts.annualRate / 100 / 12;
  let v = opts.current;
  for (let m = 0; m <= 1200; m++) {
    if (v >= opts.target) return m;
    v = v * (1 + r) + opts.monthly;
  }
  return null;
}

/** Versement mensuel nécessaire pour atteindre la cible à une échéance (taux donné). */
export function requiredMonthly(opts: { current: number; target: number; months: number; annualRate: number }): number {
  const r = opts.annualRate / 100 / 12;
  const n = Math.max(1, opts.months);
  const fvCurrent = opts.current * Math.pow(1 + r, n);
  const rest = opts.target - fvCurrent;
  if (rest <= 0) return 0;
  if (r === 0) return rest / n;
  return (rest * r) / (Math.pow(1 + r, n) - 1);
}

export const SCENARIOS = [
  { id: 'prudent', label: 'Prudent', rate: 2, color: '#94a3b8' },
  { id: 'median', label: 'Intermédiaire', rate: 5, color: '#7c5cff' },
  { id: 'dynamique', label: 'Dynamique', rate: 7, color: '#22c55e' },
];
