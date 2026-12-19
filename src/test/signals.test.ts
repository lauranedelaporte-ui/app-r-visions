import { describe, it, expect } from 'vitest';
import { analyzeAll, detectAsset, sentimentOf, calendarSentiment, freshnessOf, type RawItem, type SourceDef } from '@/domain/signals';
import { bhAdjust, dedupeClusters, pValueT, strategyState, studyAll, type Sample } from '@/domain/eventStudy';
import { closeTrade, DEFAULT_PAPER, openTrade, sizeTrade, updateTrade, type Trade } from '@/domain/paper';
import { importRows, parseCsv } from '@/domain/signalsImport';
import { prune, withDefaults, addItems } from '@/lib/signalsEngine';

const T0 = Date.parse('2026-03-02T14:00:00Z');
const at = (min: number) => new Date(T0 + min * 60000).toISOString();
const src = (p: Partial<SourceDef> & { id: string }): SourceDef => ({ name: p.id, kind: 'news', type: 'manual', reliability: 0.5, verified: false, enabled: true, ...p });
let n = 0;
const item = (p: Partial<RawItem>): RawItem => ({ id: `i${++n}`, sourceId: 'x', title: '', text: '', publishedAt: at(0), receivedAt: at(1), ...p });

describe('analyse : actif, sentiment, fraîcheur', () => {
  it('reconnaît l’actif le plus cité, sans faux positif (« method » ≠ ETH)', () => {
    expect(detectAsset('Tesla shares jump after earnings', 'The method used by Tesla').asset).toBe('TSLA');
    expect(detectAsset('Le S&P 500 recule', '').asset).toBe('SPX');
    expect(detectAsset('A new method', 'nothing here').asset).toBeUndefined();
  });
  it('repère les cashtags inconnus (petits actifs)', () => {
    expect(detectAsset('$PEPEX to the moon', '').cashtags).toEqual(['$pepex']);
  });
  it('sentiment positif / négatif, en français et en anglais, avec négation', () => {
    expect(sentimentOf('SEC approves Bitcoin ETF, price surges').score).toBeGreaterThan(0.5);
    expect(sentimentOf('Bitcoin s’effondre après un piratage').score).toBeLessThan(-0.5);
    expect(sentimentOf('The SEC did not approve the ETF').score).toBeLessThan(0);
  });
  it('publication économique : inflation plus forte que prévu = négatif, emploi plus fort = positif', () => {
    expect(calendarSentiment({ event: 'inflation', country: 'US', actual: 3.4, forecast: 3.1 })).toBeLessThan(0);
    expect(calendarSentiment({ event: 'emploi', country: 'US', actual: 250, forecast: 180 })).toBeGreaterThan(0);
    expect(calendarSentiment({ event: 'taux', country: 'US', actual: 4.5, forecast: 4.5 })).toBe(0);
  });
  it('fraîcheur : 1 à la publication, 0,5 après 20 min', () => {
    expect(freshnessOf(at(0), at(0)).value).toBe(1);
    expect(freshnessOf(at(0), at(20)).value).toBeCloseTo(0.5);
  });
});

describe('garde-fous', () => {
  const social = src({ id: 'soc', kind: 'social', reliability: 0.35 });
  const reuters = src({ id: 'reu', reliability: 0.95, verified: true });
  it('une seule source non vérifiée ne donne jamais un signal', () => {
    const i = item({ sourceId: 'soc', title: 'Bitcoin rally incoming, bullish', origin: '@a' });
    const a = analyzeAll([i], [social]).get(i.id)!;
    expect(a.status).toBe('non-confirme');
    expect(a.score).toBeLessThanOrEqual(49);
    expect(a.flags.some((f) => f.code === 'source-unique')).toBe(true);
  });
  it('deux sources indépendantes qui disent la même chose → signal', () => {
    const a1 = item({ sourceId: 'soc', title: 'Bitcoin rally, bullish', origin: '@a', receivedAt: at(1) });
    const a2 = item({ sourceId: 'soc', title: 'BTC surges, very bullish', origin: '@b', receivedAt: at(3) });
    const res = analyzeAll([a1, a2], [social]);
    expect(res.get(a1.id)!.status).toBe('non-confirme'); // au moment où le 1er arrive, il est seul
    expect(res.get(a2.id)!.status).toBe('signal');
    expect(res.get(a2.id)!.clusterId).toBe(a1.id);
  });
  it('une source vérifiée suffit', () => {
    const i = item({ sourceId: 'reu', title: 'Tesla recall hits shares, stock plunges' });
    expect(analyzeAll([i], [reuters]).get(i.id)!.status).toBe('signal');
  });
  it('bloque le vocabulaire de pump and dump et les petits actifs inconnus', () => {
    const i = item({ sourceId: 'soc', title: '$PEPEX 100x guaranteed, buy now 🚀🚀🚀', origin: '@z' });
    const a = analyzeAll([i], [social]).get(i.id)!;
    expect(a.pumpRisk).toBeGreaterThanOrEqual(0.6);
  });
  it('bloque un domaine qui imite une grande agence', () => {
    const i = item({ sourceId: 'gd', title: 'Bitcoin ETF approved by SEC, bitcoin surges', url: 'https://reuters-breaking.co/x' });
    const a = analyzeAll([i], [src({ id: 'gd', type: 'gdelt' })]).get(i.id)!;
    expect(a.flags.some((f) => f.code === 'imitation')).toBe(true);
    expect(a.status).toBe('bloque');
  });
  it('signale un post positif quand le prix avait déjà bondi juste avant', () => {
    const a1 = item({ sourceId: 'soc', title: 'Dogecoin bullish rally', origin: '@a' });
    const a2 = item({ sourceId: 'soc', title: 'DOGE surges bullish', origin: '@b', receivedAt: at(2) });
    const res = analyzeAll([a1, a2], [social], undefined, { [a2.id]: { pre1h: 0.1, p0: 0.115 } });
    expect(res.get(a2.id)!.flags.some((f) => f.code === 'pump-premouv')).toBe(true);
  });
  it('détecte une rafale de comptes peu fiables', () => {
    const posts = Array.from({ length: 6 }, (_, k) => item({ sourceId: 'soc', title: 'Solana bullish', origin: `@u${k}`, receivedAt: at(k) }));
    const res = analyzeAll(posts, [social]);
    expect(res.get(posts[5].id)!.flags.some((f) => f.code === 'pump-rafale')).toBe(true);
  });
  it('n’utilise jamais une information reçue APRÈS l’élément analysé', () => {
    const late = item({ sourceId: 'reu', title: 'Bitcoin surges', receivedAt: at(30) });
    const early = item({ sourceId: 'soc', title: 'Bitcoin rally bullish', origin: '@a', receivedAt: at(5) });
    expect(analyzeAll([late, early], [social, reuters]).get(early.id)!.status).toBe('non-confirme');
  });
});

describe('étude d’événements', () => {
  const mk = (k: number, ret: number, type = 'social|BTC|positif', cluster = `c${k}`): Sample => ({ itemId: `s${k}`, clusterId: cluster, type, at: T0 + k * 3600_000, dir: 1, p0: 100, after: { '1m': 100, '5m': 100 * (1 + ret), '1h': 100 * (1 + ret / 2), '24h': 100 } });
  it('pas assez d’exemples → insuffisant (reste en observation)', () => {
    const r = studyAll(Array.from({ length: 10 }, (_, k) => mk(k, 0.02)))[0];
    expect(r.verdict).toBe('insuffisant');
    expect(strategyState(r.type, new Map([[r.type, r]]), [])).toBe('observation');
  });
  it('un avantage net, régulier et significatif → avantage, stratégie active', () => {
    const r = studyAll(Array.from({ length: 40 }, (_, k) => mk(k, 0.01 + (k % 3) * 0.002)))[0];
    expect(r.verdict).toBe('avantage');
    expect(r.best).toBe('5m');
    expect(strategyState(r.type, new Map([[r.type, r]]), [])).toBe('active');
    expect(strategyState(r.type, new Map([[r.type, r]]), [r.type])).toBe('observation');
  });
  it('un gain plus petit que les frais → bruit', () => {
    const r = studyAll(Array.from({ length: 40 }, (_, k) => mk(k, 0.0002 + (k % 2) * 0.0001)))[0];
    expect(r.verdict).toBe('bruit');
  });
  it('des résultats aléatoires → bruit', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
    const r = studyAll(Array.from({ length: 60 }, (_, k) => mk(k, rnd() * 0.02)))[0];
    expect(r.verdict).not.toBe('avantage');
  });
  it('une grappe (même événement repris 40 fois) ne compte qu’une fois', () => {
    const s = Array.from({ length: 40 }, (_, k) => mk(k, 0.02, undefined, 'same'));
    expect(dedupeClusters(s)).toHaveLength(1);
    expect(studyAll(s)[0].verdict).toBe('insuffisant');
  });
  it('stats : p-value et Benjamini-Hochberg', () => {
    expect(pValueT(0, 30)).toBeCloseTo(1);
    expect(pValueT(3, 100)).toBeLessThan(0.01);
    const q = bhAdjust([0.01, 0.04, 0.03, 0.5]);
    expect(q[0]).toBeCloseTo(0.04);
    expect(q[1]).toBeCloseTo(0.0533, 3);
    expect(q[2]).toBeCloseTo(0.0533, 3);
    expect(q[3]).toBeCloseTo(0.5);
  });
});

describe('paper trading', () => {
  const cfg = { ...DEFAULT_PAPER, capital: 10_000, riskPct: 0.01, maxPositionPct: 0.5, stopPct: 0.02, feeBps: 0, slippageBps: 0 };
  const base = { id: 't', itemId: 'i', type: 'x', asset: 'BTC', score: 80, explanation: '', postedAt: at(0), receivedAt: at(1), price: 100, horizon: '1h' as const, now: new Date(T0) };
  it('taille limitée : la perte au stop = 1 % du capital, jamais plus de 50 % investis', () => {
    expect(sizeTrade(10_000, 100, cfg)).toBeCloseTo(50); // 100 € de risque / 2 € par unité
    expect(sizeTrade(10_000, 100, { ...cfg, maxPositionPct: 0.1 })).toBeCloseTo(10);
  });
  it('stop-loss : achat stoppé à −2 %, perte au prix observé (trou de cotation compris)', () => {
    const r = openTrade({ ...base, dir: 1 }, [], cfg);
    if (!('trade' in r)) throw new Error(r.refused);
    expect(r.trade.stop).toBeCloseTo(98);
    const t = updateTrade(r.trade, 97, new Date(T0 + 60000), cfg);
    expect(t.status).toBe('ferme');
    expect(t.reason).toBe('stop');
    expect(t.pnl).toBeCloseTo(-150);
  });
  it('vente à découvert gagnante clôturée à l’horizon, frais déduits', () => {
    const c = { ...cfg, feeBps: 10 };
    const r = openTrade({ ...base, dir: -1 }, [], c);
    if (!('trade' in r)) throw new Error(r.refused);
    const t = updateTrade(r.trade, 99, new Date(Date.parse(r.trade.closeBy) + 1), c);
    expect(t.reason).toBe('horizon');
    expect(t.pnl!).toBeCloseTo(r.trade.qty * 1 - r.trade.qty * (100 + 99) * 0.001);
  });
  it('refuse un 2e ordre sur le même actif et au-delà du maximum de positions', () => {
    const r = openTrade({ ...base, dir: 1 }, [], cfg) as { trade: Trade };
    expect('refused' in openTrade({ ...base, id: 'b', itemId: 'j', dir: 1 }, [r.trade], cfg)).toBe(true);
    const many = Array.from({ length: 5 }, (_, k) => ({ ...r.trade, id: `t${k}`, itemId: `k${k}`, asset: `A${k}` }));
    expect(openTrade({ ...base, itemId: 'z', asset: 'ETH', dir: 1 }, many, cfg)).toEqual({ refused: expect.stringContaining('maximum') });
  });
  it('clôture manuelle', () => {
    const r = openTrade({ ...base, dir: 1 }, [], cfg) as { trade: Trade };
    expect(closeTrade(r.trade, 101, new Date(), 'manuel', cfg).pnl).toBeCloseTo(r.trade.qty);
  });
});

describe('import CSV et stockage', () => {
  it('lit un CSV avec guillemets, point-virgule et colonnes françaises', () => {
    expect(parseCsv('a;b\n"x;y";"il dit ""oui"""\n')).toEqual([['a', 'b'], ['x;y', 'il dit "oui"']]);
    const { rows, errors } = importRows('publie_le,recu_le,source,texte,actif\n2025-01-02T10:00:00Z,2025-01-02T10:03:00Z,@elon,"Dogecoin to the moon",DOGE\nbad,,x,y,\n');
    expect(rows).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(rows[0].item.receivedAt).toBe('2025-01-02T10:03:00.000Z');
    expect(rows[0].item.assetOverride).toBe('DOGE');
  });
  it('dédoublonne et garde la base sous la limite sans perdre les éléments mesurés', () => {
    const s = withDefaults();
    const r = addItems(s, [item({ id: 'a', title: 'x' }), item({ id: 'a', title: 'x' })]);
    expect(r.added).toEqual(['a']);
    const big = { ...s, items: Array.from({ length: 4010 }, (_, k) => ({ ...item({ id: `p${k}`, title: 't', receivedAt: at(k) }), after: {}, p0: k < 5 ? 1 : undefined })) };
    const p = prune(big);
    expect(p.items).toHaveLength(4000);
    expect(p.items.filter((i) => i.p0 != null)).toHaveLength(5);
  });
});
