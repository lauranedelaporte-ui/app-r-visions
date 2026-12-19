/**
 * Étude d'événements : pour chaque type de signal passé, que s'est-il passé 1 min, 5 min, 1 h et 24 h
 * après la RÉCEPTION (c'est le premier moment où l'on pouvait agir), frais et glissement compris ?
 *
 * Méthode (volontairement prudente) :
 *  - une grappe d'éléments sur le même événement ne compte qu'UNE fois (pas de faux « grand échantillon ») ;
 *  - rendement dans le sens du signal : positif → achat, négatif → vente à découvert ;
 *  - net = brut − aller-retour (2 × (frais + glissement)) ;
 *  - test t sur la moyenne, p-values corrigées pour les tests multiples (Benjamini-Hochberg
 *    sur tous les types × horizons testés) ;
 *  - stabilité : la moyenne nette doit être positive sur la 1re ET la 2e moitié chronologique.
 * Un signal n'a un « avantage » que s'il passe tout cela sur assez d'exemples. Sinon : bruit ou données insuffisantes.
 */

export const HORIZONS = [
  { key: '1m', ms: 60_000, label: '1 min' },
  { key: '5m', ms: 5 * 60_000, label: '5 min' },
  { key: '1h', ms: 3_600_000, label: '1 h' },
  { key: '24h', ms: 86_400_000, label: '24 h' },
] as const;
export type HKey = (typeof HORIZONS)[number]['key'];
export const horizonMs = (k: HKey) => HORIZONS.find((h) => h.key === k)!.ms;
export const horizonLabel = (k: HKey) => HORIZONS.find((h) => h.key === k)!.label;

export interface Sample {
  itemId: string;
  clusterId: string;
  type: string;
  /** Heure de réception (ms). */
  at: number;
  /** +1 = achat, −1 = vente. */
  dir: 1 | -1;
  p0: number;
  after: Partial<Record<HKey, number>>;
}

export interface StudyCfg {
  /** Exemples indépendants minimum avant de conclure. */
  minSamples: number;
  /** Taux de fausses découvertes accepté (Benjamini-Hochberg). */
  fdr: number;
  feeBps: number;
  slippageBps: number;
}
export const DEFAULT_STUDY: StudyCfg = { minSamples: 30, fdr: 0.05, feeBps: 10, slippageBps: 5 };

export const roundTripCost = (c: Pick<StudyCfg, 'feeBps' | 'slippageBps'>) => (2 * (c.feeBps + c.slippageBps)) / 10_000;

export interface HorizonStat {
  h: HKey;
  n: number;
  meanGross: number;
  meanNet: number;
  median: number;
  sd: number;
  t: number;
  p: number;
  /** p-value corrigée (Benjamini-Hochberg). */
  q: number;
  /** Part des cas gagnants après frais. */
  hit: number;
  firstHalf: number;
  secondHalf: number;
  passes: boolean;
}

export type Verdict = 'avantage' | 'bruit' | 'insuffisant' | 'inverse';
export const VERDICT_LABEL: Record<Verdict, string> = {
  avantage: 'Avantage statistique',
  bruit: 'Bruit',
  insuffisant: 'Pas assez d’exemples',
  inverse: 'Le marché fait l’inverse',
};

export interface StudyResult {
  type: string;
  n: number;
  horizons: HorizonStat[];
  verdict: Verdict;
  best?: HKey;
  reason: string;
}

// --- statistiques ---

function erf(x: number): number {
  // Abramowitz & Stegun 7.1.26
  const s = Math.sign(x);
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}
export const normCdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));

/** p-value bilatérale d'un test t (approximation normale corrigée pour les petits n). */
export function pValueT(t: number, df: number): number {
  if (!Number.isFinite(t)) return t === 0 ? 1 : 0;
  if (df <= 0) return 1;
  // correction de Cornish-Fisher simple : rapproche la loi de Student de la normale
  const z = t * (1 - 1 / (4 * df)) / Math.sqrt(1 + (t * t) / (2 * df));
  return Math.min(1, 2 * (1 - normCdf(Math.abs(z))));
}

export function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}
export function stdev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = mean(xs);
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}
function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Benjamini-Hochberg : renvoie les q-values dans le même ordre. */
export function bhAdjust(ps: number[]): number[] {
  const n = ps.length;
  const idx = ps.map((p, i) => ({ p, i })).sort((a, b) => a.p - b.p);
  const q = new Array<number>(n);
  let min = 1;
  for (let r = n - 1; r >= 0; r--) {
    min = Math.min(min, (idx[r].p * n) / (r + 1));
    q[idx[r].i] = min;
  }
  return q;
}

/** Une grappe = un exemple : on garde le premier élément reçu de chaque grappe. */
export function dedupeClusters(samples: Sample[]): Sample[] {
  const seen = new Set<string>();
  return [...samples]
    .sort((a, b) => a.at - b.at)
    .filter((s) => (seen.has(s.clusterId) ? false : (seen.add(s.clusterId), true)));
}

/** Rendement dans le sens du signal, avant frais. */
export const directional = (s: Sample, h: HKey): number | undefined => {
  const p = s.after[h];
  return p == null || !s.p0 ? undefined : (s.dir * (p - s.p0)) / s.p0;
};

function stat(samples: Sample[], h: HKey, cost: number): Omit<HorizonStat, 'q' | 'passes'> {
  const gross = samples.map((s) => directional(s, h)).filter((x): x is number => x != null);
  const net = gross.map((g) => g - cost);
  const n = net.length;
  const m = mean(net);
  const sd = stdev(net);
  const t = n >= 2 && sd > 0 ? m / (sd / Math.sqrt(n)) : 0;
  const half = Math.floor(n / 2);
  return {
    h,
    n,
    meanGross: mean(gross),
    meanNet: m,
    median: median(net),
    sd,
    t,
    p: n >= 2 && sd > 0 ? pValueT(t, n - 1) : 1,
    hit: n ? net.filter((x) => x > 0).length / n : 0,
    firstHalf: mean(net.slice(0, half)),
    secondHalf: mean(net.slice(half)),
  };
}

const pctTxt = (x: number) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(2)} %`;

/** Étudie tous les types d'un coup (la correction des tests multiples porte sur l'ensemble). */
export function studyAll(all: Sample[], cfg: StudyCfg = DEFAULT_STUDY): StudyResult[] {
  const cost = roundTripCost(cfg);
  const byType = new Map<string, Sample[]>();
  for (const s of all) byType.set(s.type, [...(byType.get(s.type) ?? []), s]);

  const rows: { type: string; n: number; stats: Omit<HorizonStat, 'q' | 'passes'>[] }[] = [];
  for (const [type, list] of byType) {
    const uniq = dedupeClusters(list);
    rows.push({ type, n: uniq.length, stats: HORIZONS.map((h) => stat(uniq, h.key, cost)) });
  }
  // correction multiple : uniquement sur les tests qui ont assez d'exemples
  const tested: { r: number; k: number; p: number }[] = [];
  rows.forEach((row, r) => row.stats.forEach((s, k) => s.n >= cfg.minSamples && tested.push({ r, k, p: s.p })));
  const qs = bhAdjust(tested.map((x) => x.p));
  const qOf = new Map(tested.map((x, i) => [`${x.r}:${x.k}`, qs[i]]));

  return rows
    .map((row, r): StudyResult => {
      const horizons: HorizonStat[] = row.stats.map((s, k) => {
        const q = qOf.get(`${r}:${k}`) ?? 1;
        const passes = s.n >= cfg.minSamples && s.meanNet > 0 && q < cfg.fdr && s.hit > 0.5 && s.firstHalf > 0 && s.secondHalf > 0;
        return { ...s, q, passes };
      });
      const enough = horizons.some((h) => h.n >= cfg.minSamples);
      const winners = horizons.filter((h) => h.passes).sort((a, b) => b.t - a.t);
      const inverse = horizons.filter((h) => h.n >= cfg.minSamples && h.meanGross < 0 && h.q < cfg.fdr).sort((a, b) => a.t - b.t)[0];
      let verdict: Verdict;
      let reason: string;
      const nMax = Math.max(0, ...horizons.map((h) => h.n));
      if (!enough) {
        verdict = 'insuffisant';
        reason = `${nMax} exemple${nMax > 1 ? 's' : ''} indépendant${nMax > 1 ? 's' : ''} sur ${cfg.minSamples} nécessaires : on observe encore.`;
      } else if (winners.length) {
        const w = winners[0];
        verdict = 'avantage';
        reason = `À ${horizonLabel(w.h)} : ${pctTxt(w.meanNet)} en moyenne après frais sur ${w.n} cas, ${Math.round(w.hit * 100)} % gagnants, significatif après correction (q = ${w.q.toFixed(3)}) et stable sur les deux moitiés.`;
      } else if (inverse) {
        verdict = 'inverse';
        reason = `À ${horizonLabel(inverse.h)}, le prix part en moyenne dans l’autre sens (${pctTxt(inverse.meanGross)} avant frais) : ce n’est pas un signal exploitable tel quel.`;
      } else {
        verdict = 'bruit';
        const b = [...horizons].filter((h) => h.n >= cfg.minSamples).sort((a, b2) => b2.meanNet - a.meanNet)[0];
        const why = !b ? '' : b.meanNet <= 0 ? 'le gain moyen ne couvre pas les frais' : b.q >= cfg.fdr ? 'l’écart n’est pas significatif (peut venir du hasard)' : b.hit <= 0.5 ? 'pas plus d’une fois sur deux gagnant' : 'le résultat n’est pas stable dans le temps';
        reason = `Aucun horizon ne bat le hasard : ${why}${b ? ` (meilleur : ${horizonLabel(b.h)}, ${pctTxt(b.meanNet)} après frais)` : ''}.`;
      }
      return { type: row.type, n: nMax, horizons, verdict, best: winners[0]?.h, reason };
    })
    .sort((a, b) => (a.verdict === 'avantage' ? 0 : 1) - (b.verdict === 'avantage' ? 0 : 1) || b.n - a.n);
}

// ---------------------------------------------------------------------------
// Règles d'activation
// ---------------------------------------------------------------------------

export type StrategyState = 'active' | 'observation';

/**
 * Une stratégie n'est active QUE si l'étude montre un avantage sur assez d'exemples.
 * On peut la mettre en pause à la main, jamais l'activer sans preuve.
 */
export function strategyState(type: string | undefined, results: Map<string, StudyResult>, paused: string[]): StrategyState {
  if (!type || paused.includes(type)) return 'observation';
  return results.get(type)?.verdict === 'avantage' ? 'active' : 'observation';
}
