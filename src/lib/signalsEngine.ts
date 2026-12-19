/**
 * Module « Signaux d'actualité » : stockage, collecte, mesure des prix, alertes et ordres virtuels.
 * PAPER TRADING UNIQUEMENT : aucune fonction ici (ni ailleurs) ne passe d'ordre réel.
 */
import { db } from '@/db/db';
import { analyzeAll, DEFAULT_ANALYZE, typeLabel, assetName, type AnalyzeCfg, type Analysis, type PriceContext, type RawItem, type SourceDef } from '@/domain/signals';
import { DEFAULT_STUDY, HORIZONS, horizonMs, strategyState, studyAll, type HKey, type Sample, type StudyCfg, type StudyResult } from '@/domain/eventStudy';
import { closeTrade, DEFAULT_PAPER, openTrade, updateTrade, type PaperCfg, type Trade } from '@/domain/paper';
import { candles, fetchable, fetchSource, hasPriceFeed, priceAt } from './signalSources';
import { notify } from './feedback';
import { emit } from './events';
import { uid } from './util';

export interface StoredItem extends RawItem {
  /** Premier prix négociable après réception, et son heure réelle. */
  p0?: number;
  p0At?: string;
  pre1h?: number;
  after: Partial<Record<HKey, number>>;
  /** Pas de flux de prix pour cet actif : prix à saisir à la main. */
  manualPrices?: boolean;
  alertedAt?: string;
  decision?: 'suivie' | 'ignoree';
  decisionAt?: string;
  /** Refus d'ouverture d'un ordre virtuel (pourquoi). */
  tradeNote?: string;
}

export interface SignalCfg {
  collect: boolean;
  intervalMin: number;
  notifications: boolean;
  /** Alerter aussi pour les types encore en observation (sans ordre virtuel). */
  alertObservation: boolean;
  minSamples: number;
  fdr: number;
  analyze: AnalyzeCfg;
  paper: PaperCfg;
}

export interface SignalStore {
  sources: SourceDef[];
  items: StoredItem[];
  trades: Trade[];
  /** Types mis en pause à la main (restent en observation même avec un avantage). */
  paused: string[];
  cfg: SignalCfg;
  lastRun?: string;
}

export const DEFAULT_CFG: SignalCfg = {
  collect: false,
  intervalMin: 5,
  notifications: true,
  alertObservation: true,
  minSamples: DEFAULT_STUDY.minSamples,
  fdr: DEFAULT_STUDY.fdr,
  analyze: DEFAULT_ANALYZE,
  paper: DEFAULT_PAPER,
};

export const DEFAULT_SOURCES: SourceDef[] = [
  { id: 'gdelt-btc', name: 'GDELT · Bitcoin', kind: 'news', type: 'gdelt', target: '(bitcoin OR btc) sourcelang:english', reliability: 0.5, verified: false, enabled: true },
  { id: 'gdelt-tsla', name: 'GDELT · Tesla', kind: 'news', type: 'gdelt', target: 'tesla sourcelang:english', reliability: 0.5, verified: false, enabled: true },
  { id: 'gdelt-spx', name: 'GDELT · S&P 500', kind: 'news', type: 'gdelt', target: '"s&p 500" sourcelang:english', reliability: 0.5, verified: false, enabled: true },
  { id: 'rss-fed', name: 'Réserve fédérale (communiqués)', kind: 'news', type: 'rss', target: 'https://www.federalreserve.gov/feeds/press_all.xml', reliability: 1, verified: true, enabled: false },
  { id: 'rss-sec', name: 'SEC (communiqués)', kind: 'news', type: 'rss', target: 'https://www.sec.gov/news/pressreleases.rss', reliability: 1, verified: true, enabled: false },
  { id: 'rss-coindesk', name: 'CoinDesk', kind: 'news', type: 'rss', target: 'https://www.coindesk.com/arc/outboundfeeds/rss/', reliability: 0.75, verified: false, enabled: false },
  { id: 'newsapi-markets', name: 'NewsAPI · marchés', kind: 'news', type: 'newsapi', target: 'bitcoin OR tesla OR "S&P 500"', reliability: 0.5, verified: false, enabled: false },
  { id: 'calendar', name: 'Calendrier économique', kind: 'calendar', type: 'calendar', reliability: 1, verified: true, enabled: true },
  { id: 'manual', name: 'Saisie manuelle', kind: 'social', type: 'manual', reliability: 0.35, verified: false, group: 'manual', enabled: true },
];

const KEY = 'signals';
export const MAX_ITEMS = 4000;

export function emptyStore(): SignalStore {
  return { sources: DEFAULT_SOURCES, items: [], trades: [], paused: [], cfg: DEFAULT_CFG };
}

export function withDefaults(s?: Partial<SignalStore>): SignalStore {
  const e = emptyStore();
  if (!s) return e;
  return {
    ...e,
    ...s,
    sources: s.sources ?? e.sources,
    items: s.items ?? [],
    trades: s.trades ?? [],
    paused: s.paused ?? [],
    cfg: { ...e.cfg, ...s.cfg, analyze: { ...e.cfg.analyze, ...s.cfg?.analyze }, paper: { ...e.cfg.paper, ...s.cfg?.paper } },
  };
}

export async function loadStore(): Promise<SignalStore> {
  return withDefaults((await db.kv.get(KEY))?.value as Partial<SignalStore> | undefined);
}

/** Lecture-modification-écriture atomique (la page et les tâches de fond écrivent toutes les deux). */
export async function updateStore(fn: (s: SignalStore) => SignalStore | void): Promise<SignalStore> {
  return db.transaction('rw', db.kv, async () => {
    const cur = await loadStore();
    const next = fn(cur) ?? cur;
    await db.kv.put({ key: KEY, value: prune(next) });
    return next;
  });
}

/** Garde la base légère : on oublie d'abord les vieux éléments sans prix ni ordre. */
export function prune(s: SignalStore): SignalStore {
  if (s.items.length <= MAX_ITEMS) return s;
  const keep = new Set(s.trades.map((t) => t.itemId));
  const sorted = [...s.items].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
  const drop = new Set<string>();
  for (const it of sorted) {
    if (s.items.length - drop.size <= MAX_ITEMS) break;
    if (!keep.has(it.id) && it.p0 == null) drop.add(it.id);
  }
  for (const it of sorted) {
    if (s.items.length - drop.size <= MAX_ITEMS) break;
    if (!keep.has(it.id)) drop.add(it.id);
  }
  return { ...s, items: s.items.filter((i) => !drop.has(i.id)) };
}

export const studyCfg = (c: SignalCfg): StudyCfg => ({ minSamples: c.minSamples, fdr: c.fdr, feeBps: c.paper.feeBps, slippageBps: c.paper.slippageBps });

export function priceContexts(items: StoredItem[]): Record<string, PriceContext> {
  const out: Record<string, PriceContext> = {};
  for (const i of items) if (i.p0 != null || i.pre1h != null) out[i.id] = { p0: i.p0, pre1h: i.pre1h };
  return out;
}

export interface Derived {
  analysis: Map<string, Analysis>;
  samples: Sample[];
  study: StudyResult[];
  studyByType: Map<string, StudyResult>;
}

/** Tout ce qui se recalcule à partir des données brutes (aucune analyse n'est figée en base). */
export function derive(s: SignalStore): Derived {
  const analysis = analyzeAll(s.items, s.sources, s.cfg.analyze, priceContexts(s.items));
  const samples: Sample[] = [];
  for (const it of s.items) {
    const a = analysis.get(it.id);
    // l'étude porte sur les éléments qui auraient pu déclencher un signal (garde-fous passés)
    if (!a?.type || a.status !== 'signal' || it.p0 == null) continue;
    samples.push({ itemId: it.id, clusterId: a.clusterId, type: a.type, at: Date.parse(it.p0At ?? it.receivedAt), dir: a.sentimentLabel === 'positif' ? 1 : -1, p0: it.p0, after: it.after });
  }
  const study = studyAll(samples, studyCfg(s.cfg));
  return { analysis, samples, study, studyByType: new Map(study.map((r) => [r.type, r])) };
}

// ---------------------------------------------------------------------------
// Ajout d'éléments
// ---------------------------------------------------------------------------

export function addItems(s: SignalStore, items: RawItem[]): { store: SignalStore; added: string[] } {
  const have = new Set(s.items.map((i) => i.id));
  const fresh = items.filter((i) => i.title && !have.has(i.id) && (have.add(i.id), true));
  const added: StoredItem[] = fresh.map((i) => ({ ...i, after: {}, manualPrices: undefined }));
  return { store: { ...s, items: [...s.items, ...added] }, added: added.map((i) => i.id) };
}

// ---------------------------------------------------------------------------
// Boucles de fond
// ---------------------------------------------------------------------------

let running = false;

/** Collecte toutes les sources actives, puis traite les nouveautés (prix, alertes, ordres virtuels). */
export async function collectNow(opts: { force?: boolean } = {}): Promise<{ added: number; errors: string[] }> {
  if (running) return { added: 0, errors: [] };
  running = true;
  try {
    const s = await loadStore();
    if (!opts.force && !s.cfg.collect) return { added: 0, errors: [] };
    const now = new Date();
    const results = await Promise.all(
      s.sources.filter((x) => x.enabled && fetchable(x)).map(async (src) => {
        try {
          return { src, items: await fetchSource(src, now, AbortSignal.timeout?.(20_000)) };
        } catch (e) {
          return { src, items: [] as RawItem[], error: e instanceof Error ? e.message : String(e) };
        }
      }),
    );
    let added: string[] = [];
    await updateStore((cur) => {
      const r = addItems(cur, results.flatMap((x) => x.items));
      added = r.added;
      const stamp = now.toISOString();
      return {
        ...r.store,
        lastRun: stamp,
        sources: r.store.sources.map((src) => {
          const res = results.find((x) => x.src.id === src.id);
          if (!res) return src;
          const err = (res as { error?: string }).error;
          return { ...src, lastFetch: stamp, lastError: err ? (err === 'Failed to fetch' ? 'accès refusé par le site (CORS) : ajoute un relais dans les réglages' : err) : undefined };
        }),
      };
    });
    if (added.length) await processNew(added);
    return { added: added.length, errors: results.filter((x) => (x as { error?: string }).error).map((x) => `${x.src.name} : ${(x as { error?: string }).error}`) };
  } finally {
    running = false;
  }
}

/** Nouveaux éléments : prix à la réception, analyse, alerte, et ordre virtuel si la stratégie est active. */
export async function processNew(ids: string[]): Promise<void> {
  let s = await loadStore();
  const firstPass = derive(s);
  const priced: Record<string, Partial<StoredItem>> = {};
  for (const id of ids) {
    const it = s.items.find((i) => i.id === id);
    const a = firstPass.analysis.get(id);
    if (!it || !a?.asset) continue;
    if (!hasPriceFeed(a.asset)) {
      priced[id] = { manualPrices: true };
      continue;
    }
    // l'élément doit être récent pour être négociable maintenant ; les vieux seront mesurés plus tard
    try {
      const t = Date.parse(it.receivedAt);
      const [p, pre] = await Promise.all([priceAt(a.asset, t), priceAt(a.asset, t - 3_600_000)]);
      if (p) priced[id] = { p0: p.price, p0At: new Date(p.at).toISOString(), pre1h: pre?.price };
    } catch {
      /* réessayé par measureNow */
    }
  }
  s = await updateStore((cur) => ({ ...cur, items: cur.items.map((i) => (priced[i.id] ? { ...i, ...priced[i.id] } : i)) }));

  const { analysis, studyByType } = derive(s);
  const now = new Date();
  const alerts: { id: string; title: string; body: string }[] = [];
  const newTrades: Trade[] = [];
  const notes: Record<string, string> = {};
  for (const id of ids) {
    const it = s.items.find((i) => i.id === id);
    const a = analysis.get(id);
    if (!it || !a?.type || a.status !== 'signal' || a.score < s.cfg.paper.minScore) continue;
    // on n'alerte que sur l'actualité « chaude » (reçue il y a moins de 2 h)
    if (now.getTime() - Date.parse(it.receivedAt) > 2 * 3_600_000) continue;
    const state = strategyState(a.type, studyByType, s.paused);
    if (state === 'observation' && !s.cfg.alertObservation) continue;
    const study = studyByType.get(a.type);
    let tradeLine = state === 'active' ? '' : ' Stratégie en observation : aucun ordre virtuel.';
    if (state === 'active' && s.cfg.paper.autoOpen) {
      const r = openTrade(
        { id: uid(), itemId: id, type: a.type, asset: a.asset!, dir: a.sentimentLabel === 'positif' ? 1 : -1, score: a.score, explanation: a.explanation, postedAt: it.publishedAt, receivedAt: it.receivedAt, price: it.p0 ?? NaN, horizon: study?.best ?? '1h', now },
        [...s.trades, ...newTrades],
        s.cfg.paper,
      );
      if ('trade' in r) {
        newTrades.push(r.trade);
        tradeLine = ` Ordre virtuel ${r.trade.side === 'long' ? 'achat' : 'vente'} ouvert (stop ${(s.cfg.paper.stopPct * 100).toFixed(1)} %).`;
      } else {
        notes[id] = r.refused;
        tradeLine = ` Pas d’ordre virtuel : ${r.refused}.`;
      }
    }
    alerts.push({ id, title: `${a.score}/100 · ${assetName(a.asset)} ${a.sentimentLabel === 'positif' ? '↑' : '↓'}`, body: `${a.explanation}${tradeLine} La décision t’appartient.` });
  }
  if (!alerts.length && !newTrades.length) return;
  const stamp = now.toISOString();
  await updateStore((cur) => ({
    ...cur,
    trades: [...cur.trades, ...newTrades.filter((t) => !cur.trades.some((x) => x.itemId === t.itemId))],
    items: cur.items.map((i) => (alerts.some((x) => x.id === i.id) ? { ...i, alertedAt: stamp, tradeNote: notes[i.id] } : i)),
  }));
  for (const al of alerts) {
    const shown = s.cfg.notifications && (await notify(`Signal ${al.title}`, al.body));
    if (!shown || !document.hidden) emit({ type: 'toast', message: `Signal ${al.title} — ${al.body}`, tone: 'info' });
  }
}

/** Complète les prix manquants : à la réception (p0) puis 1 min, 5 min, 1 h, 24 h après. */
export async function measureNow(maxCalls = 30): Promise<number> {
  const s = await loadStore();
  const { analysis } = derive(s);
  const now = Date.now();
  const patches: Record<string, Partial<StoredItem>> = {};
  let calls = 0;
  for (const it of [...s.items].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))) {
    if (calls >= maxCalls) break;
    const a = analysis.get(it.id);
    if (!a?.asset || a.status === 'sans-actif' || a.status === 'neutre') continue;
    if (!hasPriceFeed(a.asset)) {
      if (!it.manualPrices) patches[it.id] = { manualPrices: true };
      continue;
    }
    try {
      if (it.p0 == null) {
        calls++;
        const p = await priceAt(a.asset, Date.parse(it.receivedAt));
        if (p) patches[it.id] = { p0: p.price, p0At: new Date(p.at).toISOString(), manualPrices: undefined };
        continue;
      }
      const base = Date.parse(it.p0At ?? it.receivedAt);
      const after = { ...it.after };
      let changed = false;
      for (const h of HORIZONS) {
        if (after[h.key] != null || base + h.ms > now || calls >= maxCalls) continue;
        calls++;
        const p = await priceAt(a.asset, base + h.ms);
        if (p) {
          after[h.key] = p.price;
          changed = true;
        }
      }
      if (changed) patches[it.id] = { after };
    } catch {
      /* réseau : on réessaiera */
    }
  }
  if (Object.keys(patches).length) await updateStore((cur) => ({ ...cur, items: cur.items.map((i) => (patches[i.id] ? { ...i, ...patches[i.id], after: { ...i.after, ...patches[i.id].after } } : i)) }));
  return Object.keys(patches).length;
}

/**
 * Suit les positions virtuelles : on rejoue les bougies depuis le dernier passage, pour qu'un stop touché
 * pendant que l'app était fermée soit bien pris en compte (au prix réel, trou de cotation compris).
 */
export async function tradesTick(): Promise<void> {
  const s = await loadStore();
  const open = s.trades.filter((t) => t.status === 'ouvert');
  if (!open.length) return;
  const now = Date.now();
  const updated: Trade[] = [];
  for (const t of open) {
    if (!hasPriceFeed(t.asset)) continue;
    try {
      const from = Date.parse(t.lastPriceAt ?? t.openedAt);
      const end = Math.min(now, Date.parse(t.closeBy) + 60_000);
      const list = (await candles(t.asset, from, end)).filter((c) => c.t >= from - 60_000);
      let cur = t;
      for (const c of list) {
        const at = new Date(c.t);
        const stopHit = cur.side === 'long' ? c.l <= cur.stop : c.h >= cur.stop;
        if (stopHit) {
          const gap = cur.side === 'long' ? c.o < cur.stop : c.o > cur.stop;
          cur = closeTrade(cur, gap ? c.o : cur.stop, at, 'stop', s.cfg.paper);
          break;
        }
        if (c.t >= Date.parse(cur.closeBy)) {
          cur = closeTrade(cur, c.o, at, 'horizon', s.cfg.paper);
          break;
        }
        cur = updateTrade(cur, c.c, new Date(c.t + 60_000), s.cfg.paper);
      }
      if (cur !== t) updated.push(cur);
    } catch {
      /* réseau : on réessaiera */
    }
  }
  if (!updated.length) return;
  await updateStore((cur) => ({ ...cur, trades: cur.trades.map((t) => updated.find((u) => u.id === t.id) ?? t) }));
  for (const t of updated.filter((u) => u.status === 'ferme')) {
    const msg = `Ordre virtuel ${assetName(t.asset)} clôturé (${t.reason === 'stop' ? 'stop-loss' : 'horizon'}) : ${(t.pnl ?? 0) >= 0 ? '+' : ''}${(t.pnl ?? 0).toFixed(2)} € virtuels.`;
    emit({ type: 'toast', message: msg, tone: (t.pnl ?? 0) >= 0 ? 'good' : 'warn' });
  }
}

// ---------------------------------------------------------------------------
// Actions de la page
// ---------------------------------------------------------------------------

export async function openManualTrade(itemId: string): Promise<string> {
  const s = await loadStore();
  const { analysis, studyByType } = derive(s);
  const it = s.items.find((i) => i.id === itemId);
  const a = analysis.get(itemId);
  if (!it || !a?.type || !a.asset) return 'Élément introuvable.';
  if (a.status !== 'signal') return 'Les garde-fous bloquent ce signal : pas d’ordre, même virtuel.';
  if (strategyState(a.type, studyByType, s.paused) !== 'active') return 'Cette stratégie est en observation : l’étude d’événements n’a pas encore montré d’avantage.';
  let price = it.p0;
  if (price == null && hasPriceFeed(a.asset)) price = (await priceAt(a.asset, Date.parse(it.receivedAt)))?.price;
  const r = openTrade(
    { id: uid(), itemId, type: a.type, asset: a.asset, dir: a.sentimentLabel === 'positif' ? 1 : -1, score: a.score, explanation: a.explanation, postedAt: it.publishedAt, receivedAt: it.receivedAt, price: price ?? NaN, horizon: studyByType.get(a.type)?.best ?? '1h', now: new Date() },
    s.trades,
    s.cfg.paper,
  );
  if ('refused' in r) return `Ordre virtuel refusé : ${r.refused}.`;
  await updateStore((cur) => ({ ...cur, trades: [...cur.trades, r.trade] }));
  return 'Ordre virtuel ouvert.';
}

export async function closeManual(tradeId: string, price: number): Promise<void> {
  await updateStore((cur) => ({ ...cur, trades: cur.trades.map((t) => (t.id === tradeId && t.status === 'ouvert' ? closeTrade(t, price, new Date(), 'manuel', cur.cfg.paper) : t)) }));
}

export async function lastPrice(assetId: string): Promise<number | null> {
  if (!hasPriceFeed(assetId)) return null;
  const now = Date.now();
  const list = await candles(assetId, now - 10 * 60_000, now);
  return list.length ? list[list.length - 1].c : null;
}

export { typeLabel, horizonMs };
