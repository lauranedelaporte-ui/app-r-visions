/**
 * Paper trading : ordres VIRTUELS uniquement. Aucun ordre réel n'est jamais passé.
 * Taille limitée (risque par trade et part maximale du capital), stop-loss systématique,
 * sortie à l'horizon où l'étude a montré l'avantage. Frais et glissement comptés à l'entrée et à la sortie.
 */
import { horizonMs, type HKey } from './eventStudy';

export interface PaperCfg {
  capital: number;
  /** Perte maximale acceptée par trade si le stop est touché (fraction du capital). */
  riskPct: number;
  /** Taille maximale d'une position (fraction du capital). */
  maxPositionPct: number;
  /** Distance du stop-loss (fraction du prix d'entrée). */
  stopPct: number;
  feeBps: number;
  slippageBps: number;
  maxOpen: number;
  /** Score minimum pour une alerte / un ordre virtuel. */
  minScore: number;
  /** Ouvrir l'ordre virtuel tout seul quand la stratégie est active (sinon : bouton dans l'alerte). */
  autoOpen: boolean;
}

export const DEFAULT_PAPER: PaperCfg = {
  capital: 10_000,
  riskPct: 0.005,
  maxPositionPct: 0.1,
  stopPct: 0.02,
  feeBps: 10,
  slippageBps: 5,
  maxOpen: 5,
  minScore: 60,
  autoOpen: true,
};

export type ExitReason = 'stop' | 'horizon' | 'manuel';
export const EXIT_LABEL: Record<ExitReason, string> = { stop: 'Stop-loss', horizon: 'Horizon atteint', manuel: 'Clôture manuelle' };

export interface Trade {
  id: string;
  itemId: string;
  type: string;
  asset: string;
  side: 'long' | 'short';
  score: number;
  explanation: string;
  postedAt: string;
  receivedAt: string;
  openedAt: string;
  /** Prix de marché à la réception (avant glissement). */
  marketPrice: number;
  entry: number;
  qty: number;
  stop: number;
  horizon: HKey;
  closeBy: string;
  status: 'ouvert' | 'ferme';
  exit?: number;
  exitAt?: string;
  reason?: ExitReason;
  fees: number;
  pnl?: number;
  lastPrice?: number;
  lastPriceAt?: string;
}

const slip = (c: PaperCfg) => c.slippageBps / 10_000;
const fee = (c: PaperCfg) => c.feeBps / 10_000;

export function realizedPnl(trades: Trade[]): number {
  return trades.reduce((a, t) => a + (t.status === 'ferme' ? t.pnl ?? 0 : 0), 0);
}
export function equityOf(cfg: PaperCfg, trades: Trade[]): number {
  return cfg.capital + realizedPnl(trades);
}
export function unrealized(t: Trade, price = t.lastPrice): number {
  if (price == null || t.status !== 'ouvert') return 0;
  const dir = t.side === 'long' ? 1 : -1;
  return dir * (price - t.entry) * t.qty - t.fees;
}

/** Quantité : le stop touché ne coûte pas plus que riskPct du capital, et la position reste ≤ maxPositionPct. */
export function sizeTrade(equity: number, entry: number, cfg: PaperCfg): number {
  if (!(entry > 0) || !(equity > 0)) return 0;
  const byRisk = (equity * cfg.riskPct) / (entry * (cfg.stopPct + 2 * slip(cfg) + 2 * fee(cfg)));
  const byCap = (equity * cfg.maxPositionPct) / entry;
  return Math.max(0, Math.min(byRisk, byCap));
}

export type OpenResult = { trade: Trade } | { refused: string };

export function openTrade(
  p: { id: string; itemId: string; type: string; asset: string; dir: 1 | -1; score: number; explanation: string; postedAt: string; receivedAt: string; price: number; horizon: HKey; now: Date },
  trades: Trade[],
  cfg: PaperCfg,
): OpenResult {
  const open = trades.filter((t) => t.status === 'ouvert');
  if (trades.some((t) => t.itemId === p.itemId)) return { refused: 'un ordre existe déjà pour ce signal' };
  if (open.length >= cfg.maxOpen) return { refused: `déjà ${open.length} positions ouvertes (maximum ${cfg.maxOpen})` };
  if (open.some((t) => t.asset === p.asset)) return { refused: 'une position est déjà ouverte sur cet actif' };
  if (!(p.price > 0)) return { refused: 'pas de prix disponible à la réception' };
  const side = p.dir === 1 ? 'long' : 'short';
  const entry = p.price * (1 + p.dir * slip(cfg));
  const qty = sizeTrade(equityOf(cfg, trades), entry, cfg);
  if (!(qty > 0)) return { refused: 'capital virtuel épuisé' };
  const stop = entry * (1 - p.dir * cfg.stopPct);
  return {
    trade: {
      id: p.id,
      itemId: p.itemId,
      type: p.type,
      asset: p.asset,
      side,
      score: p.score,
      explanation: p.explanation,
      postedAt: p.postedAt,
      receivedAt: p.receivedAt,
      openedAt: p.now.toISOString(),
      marketPrice: p.price,
      entry,
      qty,
      stop,
      horizon: p.horizon,
      closeBy: new Date(Date.parse(p.receivedAt) + horizonMs(p.horizon)).toISOString(),
      status: 'ouvert',
      fees: entry * qty * fee(cfg),
    },
  };
}

export function closeTrade(t: Trade, price: number, at: Date, reason: ExitReason, cfg: PaperCfg): Trade {
  const dir = t.side === 'long' ? 1 : -1;
  const exit = price * (1 - dir * slip(cfg));
  const fees = t.fees + exit * t.qty * fee(cfg);
  return { ...t, status: 'ferme', exit, exitAt: at.toISOString(), reason, fees, pnl: dir * (exit - t.entry) * t.qty - fees, lastPrice: price, lastPriceAt: at.toISOString() };
}

/**
 * Met à jour une position avec un nouveau prix observé :
 * stop touché → sortie au prix observé (pas au stop : en cas de trou de cotation, on prend la vraie perte) ;
 * horizon dépassé → sortie.
 */
export function updateTrade(t: Trade, price: number, at: Date, cfg: PaperCfg): Trade {
  if (t.status !== 'ouvert' || !(price > 0)) return t;
  const hitStop = t.side === 'long' ? price <= t.stop : price >= t.stop;
  if (hitStop) return closeTrade(t, price, at, 'stop', cfg);
  if (at.getTime() >= Date.parse(t.closeBy)) return closeTrade(t, price, at, 'horizon', cfg);
  return { ...t, lastPrice: price, lastPriceAt: at.toISOString() };
}

export interface PaperStats {
  closed: number;
  open: number;
  wins: number;
  pnl: number;
  equity: number;
  maxDrawdown: number;
}

export function paperStats(cfg: PaperCfg, trades: Trade[]): PaperStats {
  const closed = trades.filter((t) => t.status === 'ferme').sort((a, b) => (a.exitAt ?? '').localeCompare(b.exitAt ?? ''));
  let eq = cfg.capital;
  let peak = eq;
  let dd = 0;
  for (const t of closed) {
    eq += t.pnl ?? 0;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, (peak - eq) / peak);
  }
  return { closed: closed.length, open: trades.length - closed.length, wins: closed.filter((t) => (t.pnl ?? 0) > 0).length, pnl: eq - cfg.capital, equity: eq, maxDrawdown: dd };
}
