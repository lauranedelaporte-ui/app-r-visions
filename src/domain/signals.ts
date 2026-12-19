/**
 * Signaux d'actualité — analyse d'un élément (article, post, publication économique).
 *
 * Tout est calculé ici, sans réseau : actif concerné, sentiment, importance, fiabilité, fraîcheur,
 * recoupement entre sources, garde-fous (fausses infos, pump and dump) puis score 0-100 et une phrase.
 *
 * Règle d'honnêteté : l'analyse d'un élément ne regarde QUE ce qui avait été reçu avant lui
 * (jamais l'avenir), pour que l'étude d'événements mesure ce qu'on aurait vraiment pu faire.
 */

export type AssetClass = 'crypto' | 'action' | 'indice' | 'forex' | 'matiere';

export interface AssetDef {
  id: string;
  name: string;
  cls: AssetClass;
  /** Mots qui désignent l'actif (minuscules, sans accents). */
  keywords: string[];
  /** Paire Binance (prix minute gratuits, sans clé). */
  binance?: string;
  /** Symbole Twelve Data (actions, indices, forex ; clé gratuite). */
  twelve?: string;
}

export const ASSETS: AssetDef[] = [
  { id: 'BTC', name: 'Bitcoin', cls: 'crypto', keywords: ['bitcoin', 'btc', '$btc', 'xbt'], binance: 'BTCUSDT' },
  { id: 'ETH', name: 'Ethereum', cls: 'crypto', keywords: ['ethereum', 'ether', 'eth', '$eth'], binance: 'ETHUSDT' },
  { id: 'SOL', name: 'Solana', cls: 'crypto', keywords: ['solana', '$sol'], binance: 'SOLUSDT' },
  { id: 'XRP', name: 'XRP', cls: 'crypto', keywords: ['xrp', 'ripple', '$xrp'], binance: 'XRPUSDT' },
  { id: 'DOGE', name: 'Dogecoin', cls: 'crypto', keywords: ['dogecoin', 'doge', '$doge'], binance: 'DOGEUSDT' },
  { id: 'TSLA', name: 'Tesla', cls: 'action', keywords: ['tesla', 'tsla', '$tsla'], twelve: 'TSLA' },
  { id: 'NVDA', name: 'Nvidia', cls: 'action', keywords: ['nvidia', 'nvda', '$nvda'], twelve: 'NVDA' },
  { id: 'AAPL', name: 'Apple', cls: 'action', keywords: ['apple', 'aapl', '$aapl', 'iphone'], twelve: 'AAPL' },
  { id: 'MSFT', name: 'Microsoft', cls: 'action', keywords: ['microsoft', 'msft', '$msft'], twelve: 'MSFT' },
  { id: 'AMZN', name: 'Amazon', cls: 'action', keywords: ['amazon', 'amzn', '$amzn'], twelve: 'AMZN' },
  { id: 'SPX', name: 'S&P 500', cls: 'indice', keywords: ['s&p 500', 's&p500', 'sp500', 's&p', 'spx', 'spy', 'wall street'], twelve: 'SPY' },
  { id: 'NDX', name: 'Nasdaq 100', cls: 'indice', keywords: ['nasdaq', 'nasdaq 100', 'qqq'], twelve: 'QQQ' },
  { id: 'CAC', name: 'CAC 40', cls: 'indice', keywords: ['cac 40', 'cac40', 'bourse de paris'] },
  { id: 'GOLD', name: 'Or', cls: 'matiere', keywords: ['gold', "l'or", "prix de l'or", "once d'or", 'xau'], binance: 'PAXGUSDT' },
  { id: 'EURUSD', name: 'EUR/USD', cls: 'forex', keywords: ['eur/usd', 'eurusd', 'euro dollar', 'euro-dollar'], twelve: 'EUR/USD' },
];

export const assetById = (id?: string): AssetDef | undefined => ASSETS.find((a) => a.id === id);
export const assetName = (id?: string): string => assetById(id)?.name ?? id ?? '—';

// ---------------------------------------------------------------------------
// Sources et éléments
// ---------------------------------------------------------------------------

export type SourceKind = 'news' | 'social' | 'calendar';
export type SourceType = 'rss' | 'gdelt' | 'newsapi' | 'bluesky' | 'mastodon' | 'manual' | 'calendar';

export interface SourceDef {
  id: string;
  name: string;
  kind: SourceKind;
  type: SourceType;
  /** Adresse du flux RSS, requête GDELT/NewsAPI, compte Bluesky (handle) ou Mastodon (user@instance). */
  target?: string;
  /** Fiabilité 0-1 (réglable). */
  reliability: number;
  /** Source vérifiée : officielle ou grande agence. Une seule source vérifiée suffit. */
  verified: boolean;
  /** Pour un compte : poids de son audience 0-1 (importance). */
  influence?: number;
  /** Regroupement pour l'étude d'événements (ex. « Elon Musk ») ; par défaut : type de source. */
  group?: string;
  enabled: boolean;
  lastFetch?: string;
  lastError?: string;
}

export type CalendarEvent = 'inflation' | 'taux' | 'emploi' | 'pib' | 'autre';
export const CALENDAR_LABEL: Record<CalendarEvent, string> = {
  inflation: 'Inflation (CPI)',
  taux: 'Décision de taux',
  emploi: 'Emploi (NFP / chômage)',
  pib: 'Croissance (PIB)',
  autre: 'Autre publication',
};

export interface CalendarData {
  event: CalendarEvent;
  country: string;
  actual?: number;
  forecast?: number;
  previous?: number;
}

export interface RawItem {
  id: string;
  sourceId: string;
  title: string;
  text: string;
  url?: string;
  /** Domaine du site (news) ou identifiant du compte (social). */
  origin?: string;
  author?: string;
  /** Heure de publication (ou du post). */
  publishedAt: string;
  /** Heure à laquelle l'outil l'a reçu : c'est à partir d'elle qu'on peut agir. */
  receivedAt: string;
  calendar?: CalendarData;
  /** Actif imposé à la main (sinon détecté). */
  assetOverride?: string;
}

// ---------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`´]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Nombre d'occurrences d'un mot-clé, avec des frontières de mot (« eth » ne matche pas « method »). */
export function countKeyword(text: string, kw: string): number {
  const re = new RegExp(`(^|[^a-z0-9$&])${escapeRe(kw)}(?=$|[^a-z0-9&])`, 'g');
  return (text.match(re) ?? []).length;
}

/** Actif principal : celui qui est le plus cité (le titre compte double). */
export function detectAsset(title: string, text: string): { asset?: string; others: string[]; cashtags: string[] } {
  const t = normalize(title);
  const b = normalize(text);
  const scores = ASSETS.map((a) => ({ id: a.id, s: a.keywords.reduce((n, k) => n + 2 * countKeyword(t, k) + countKeyword(b, k), 0) })).filter((x) => x.s > 0);
  scores.sort((x, y) => y.s - x.s);
  const known = new Set(ASSETS.flatMap((a) => a.keywords.filter((k) => k.startsWith('$'))));
  const cashtags = [...new Set([...`${t} ${b}`.matchAll(/\$([a-z][a-z0-9]{1,9})\b/g)].map((m) => `$${m[1]}`))].filter((c) => !known.has(c));
  return { asset: scores[0]?.id, others: scores.slice(1).map((x) => x.id), cashtags };
}

// ---------------------------------------------------------------------------
// Sentiment (lexique financier français + anglais, avec négation)
// ---------------------------------------------------------------------------

const LEXICON: [string, number][] = [
  // positif
  ['surge', 2], ['surges', 2], ['soar', 2], ['soars', 2], ['rally', 1.5], ['rallies', 1.5], ['jump', 1.5], ['jumps', 1.5], ['gain', 1], ['gains', 1],
  ['rise', 1], ['rises', 1], ['beat', 1.5], ['beats', 1.5], ['record high', 2], ['all-time high', 2], ['bullish', 2], ['upgrade', 1.5], ['upgraded', 1.5],
  ['approve', 2], ['approved', 2], ['approval', 2], ['partnership', 1], ['adoption', 1.5], ['buy', 1], ['buys', 1], ['bought', 1], ['outperform', 1.5],
  ['strong demand', 1.5], ['inflows', 1.5], ['rate cut', 1.5], ['cuts rates', 1.5], ['stimulus', 1], ['profit', 1], ['growth', 1], ['acquire', 0.5],
  ['hausse', 1], ['bondit', 2], ["s'envole", 2], ['envolee', 2], ['grimpe', 1.5], ['record', 1], ['approuve', 2], ['approbation', 2], ['feu vert', 2],
  ['partenariat', 1], ['adoption', 1.5], ['achete', 1], ['achat', 0.5], ['relevement', 1], ['depasse les attentes', 2], ['superieur aux attentes', 1.5],
  ['baisse des taux', 1.5], ['optimisme', 1.5], ['rebond', 1.5], ['benefice', 1], ['croissance', 1], ['flux entrants', 1.5],
  // négatif
  ['plunge', -2], ['plunges', -2], ['crash', -2.5], ['crashes', -2.5], ['drop', -1.5], ['drops', -1.5], ['fall', -1], ['falls', -1], ['slump', -2], ['tumble', -2],
  ['miss', -1.5], ['misses', -1.5], ['downgrade', -1.5], ['downgraded', -1.5], ['bearish', -2], ['ban', -2], ['bans', -2], ['banned', -2], ['hack', -2.5], ['hacked', -2.5],
  ['exploit', -2], ['lawsuit', -1.5], ['sues', -1.5], ['sued', -1.5], ['charges', -1.5], ['charged', -1.5], ['investigation', -1.5], ['probe', -1.5], ['fraud', -2.5],
  ['bankruptcy', -3], ['bankrupt', -3], ['insolvency', -3], ['recall', -1.5], ['layoffs', -1], ['sell-off', -2], ['selloff', -2], ['outflows', -1.5], ['reject', -2],
  ['rejected', -2], ['rejects', -2], ['delay', -1], ['delayed', -1], ['rate hike', -1.5], ['hikes rates', -1.5], ['recession', -2], ['liquidation', -1.5], ['liquidations', -1.5],
  ['warning', -1], ['loss', -1], ['losses', -1], ['sell', -1], ['sells', -1], ['sold', -1], ['dump', -2], ['dumps', -2],
  ['chute', -2], ['plonge', -2], ["s'effondre", -2.5], ['effondrement', -2.5], ['baisse', -1], ['recul', -1], ['recule', -1], ['piratage', -2.5], ['pirate', -2],
  ['proces', -1.5], ['plainte', -1.5], ['enquete', -1.5], ['fraude', -2.5], ['faillite', -3], ['rappel', -1], ['licenciements', -1], ['interdiction', -2], ['interdit', -2],
  ['rejet', -2], ['rejete', -2], ['retard', -1], ['hausse des taux', -1.5], ['recession', -2], ['inferieur aux attentes', -1.5], ['decoit', -1.5], ['deception', -1.5],
  ['perte', -1], ['pertes', -1], ['vend', -1], ['vente massive', -2], ['flux sortants', -1.5], ['avertissement', -1], ['sanction', -1.5], ['amende', -1.5],
];

const NEGATIONS = new Set(['not', 'no', 'never', "don't", "doesn't", "won't", "isn't", "didn't", 'without', 'pas', 'jamais', 'aucun', 'aucune', 'sans', 'ni', 'non']);

const LEX = LEXICON.map(([term, w]) => ({ toks: term.split(' '), w }));

export function tokenize(s: string): string[] {
  return normalize(s)
    .replace(/[^a-z0-9$&'/\- ]/g, ' ')
    .split(' ')
    .filter(Boolean);
}

/** Sentiment −1..1 et mots qui l'expliquent. */
export function sentimentOf(text: string): { score: number; hits: string[] } {
  const toks = tokenize(text);
  let total = 0;
  const hits: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    for (const { toks: t, w } of LEX) {
      if (toks[i] !== t[0]) continue;
      if (t.length > 1 && t.some((x, j) => toks[i + j] !== x)) continue;
      const negated = toks.slice(Math.max(0, i - 3), i).some((x) => NEGATIONS.has(x));
      total += negated ? -w * 0.7 : w;
      hits.push((negated ? 'pas ' : '') + t.join(' '));
    }
  }
  return { score: Math.tanh(total / 3), hits };
}

export type Sentiment = 'positif' | 'negatif' | 'neutre';
export const sentimentLabel = (s: number): Sentiment => (s > 0.15 ? 'positif' : s < -0.15 ? 'negatif' : 'neutre');

/**
 * Publication économique : le sens vient de la surprise (réel − prévu).
 * Hypothèse de départ (à valider par l'étude d'événements) : inflation ou taux plus hauts que prévu
 * = négatif pour les actifs risqués ; emploi ou PIB plus forts que prévu = positif.
 */
export function calendarSentiment(c: CalendarData): number {
  if (c.actual == null || c.forecast == null) return 0;
  const diff = c.actual - c.forecast;
  if (diff === 0) return 0;
  const scale = Math.max(Math.abs(c.forecast), 0.1);
  const size = Math.min(1, Math.abs(diff) / scale / 0.05 + 0.3); // 5 % d'écart relatif ≈ surprise forte
  const sign = c.event === 'inflation' || c.event === 'taux' ? -1 : c.event === 'autre' ? 0 : 1;
  return sign * Math.sign(diff) * size;
}

// ---------------------------------------------------------------------------
// Fiabilité des sites
// ---------------------------------------------------------------------------

export const DOMAIN_RELIABILITY: Record<string, number> = {
  'reuters.com': 0.95, 'apnews.com': 0.92, 'bloomberg.com': 0.92, 'ft.com': 0.9, 'wsj.com': 0.9, 'afp.com': 0.92, 'lesechos.fr': 0.88,
  'lemonde.fr': 0.86, 'boursorama.com': 0.7, 'cnbc.com': 0.82, 'marketwatch.com': 0.78, 'barrons.com': 0.82, 'nytimes.com': 0.86, 'bbc.co.uk': 0.86,
  'bbc.com': 0.86, 'economist.com': 0.88, 'coindesk.com': 0.75, 'theblock.co': 0.75, 'decrypt.co': 0.65, 'cointelegraph.com': 0.6,
  'federalreserve.gov': 1, 'sec.gov': 1, 'ecb.europa.eu': 1, 'bls.gov': 1, 'bea.gov': 1, 'insee.fr': 1, 'banque-france.fr': 1, 'amf-france.org': 1,
  'investor.tesla.com': 1, 'ir.tesla.com': 1,
};
const SATIRE = ['theonion.com', 'legorafi.fr', 'babylonbee.com', 'nordpresse.be', 'thehardtimes.net'];
const BRANDS = ['reuters', 'bloomberg', 'coindesk', 'cnbc', 'wsj', 'apnews', 'federalreserve', 'lesechos', 'binance', 'coinbase', 'tesla', 'blackrock'];

export function domainOf(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return undefined;
  }
}

function knownDomain(d: string): string | undefined {
  return Object.keys(DOMAIN_RELIABILITY).find((k) => d === k || d.endsWith(`.${k}`));
}

/** Fiabilité d'un élément : celle du site s'il est connu, sinon celle de la source. */
export function reliabilityOf(item: RawItem, src?: SourceDef): { value: number; verified: boolean } {
  const d = item.origin && item.origin.includes('.') ? item.origin : domainOf(item.url);
  const k = d ? knownDomain(d) : undefined;
  if (k && (src?.type === 'gdelt' || src?.type === 'newsapi' || !src)) {
    const v = DOMAIN_RELIABILITY[k];
    return { value: v, verified: v >= 0.85 };
  }
  const v = src?.reliability ?? 0.4;
  return { value: v, verified: !!src?.verified };
}

// ---------------------------------------------------------------------------
// Importance
// ---------------------------------------------------------------------------

const MAJOR: string[] = [
  'sec', 'etf', 'fed', 'fomc', 'bce', 'ecb', 'powell', 'lagarde', 'earnings', 'resultats', 'guidance', 'halving', 'bankruptcy', 'faillite', 'hack', 'piratage',
  'acquisition', 'rachat', 'merger', 'fusion', 'ban', 'interdiction', 'lawsuit', 'proces', 'investigation', 'enquete', 'approval', 'approbation', 'cpi', 'inflation',
  'rate', 'taux', 'payrolls', 'nfp', 'chomage', 'unemployment', 'recall', 'rappel', 'tariff', 'tariffs', 'droits de douane', 'sanction', 'defaut de paiement',
];

export function importanceOf(item: RawItem, src: SourceDef | undefined, asset: string | undefined): number {
  const t = normalize(`${item.title} ${item.text}`);
  let v = src?.kind === 'calendar' ? 0.6 : src?.kind === 'social' ? 0.25 + 0.4 * (src.influence ?? 0.3) : 0.35;
  const major = MAJOR.filter((k) => countKeyword(t, k) > 0).length;
  v += Math.min(0.35, major * 0.12);
  if (asset && assetById(asset)?.keywords.some((k) => countKeyword(normalize(item.title), k) > 0)) v += 0.1;
  if (item.calendar) v += Math.min(0.3, Math.abs(calendarSentiment(item.calendar)) * 0.3);
  return Math.max(0, Math.min(1, v));
}

// ---------------------------------------------------------------------------
// Fraîcheur
// ---------------------------------------------------------------------------

/** Fraîcheur 1 → 0 selon le délai entre publication et réception (demi-vie 20 min). */
export function freshnessOf(publishedAt: string, at: string, halfLifeMin = 20): { value: number; delayMin: number } {
  const delayMin = Math.max(0, (Date.parse(at) - Date.parse(publishedAt)) / 60000);
  return { value: Math.pow(0.5, delayMin / halfLifeMin), delayMin };
}

// ---------------------------------------------------------------------------
// Garde-fous
// ---------------------------------------------------------------------------

export type FlagCode = 'source-unique' | 'fausse-info' | 'imitation' | 'satire' | 'rumeur' | 'ancien' | 'contredit' | 'pump-hype' | 'pump-rafale' | 'pump-petit' | 'pump-premouv';
export interface Flag {
  code: FlagCode;
  label: string;
}

const RUMOR = ['rumor', 'rumour', 'rumeur', 'unconfirmed', 'non confirme', 'reportedly', 'selon des rumeurs', 'insider says', 'leaked', 'fuite', 'il parait', 'sources say'];
const HYPE = ['100x', '1000x', 'x100', 'x1000', 'to the moon', 'moon', 'mooning', 'next bitcoin', 'prochain bitcoin', 'guaranteed', 'garanti', 'last chance', 'derniere chance', 'buy now',
  'achetez maintenant', 'achete maintenant', "don't miss", 'ne ratez pas', 'presale', 'prevente', 'airdrop', 'gem', 'pepite', 'easy money', 'argent facile', 'pump', 'lambo', 'send it', 'ape in'];

export function fakeNewsSignals(item: RawItem, src: SourceDef | undefined, verifiedSource: boolean): { risk: number; flags: Flag[] } {
  const flags: Flag[] = [];
  let risk = 0;
  const d = item.origin && item.origin.includes('.') ? item.origin : domainOf(item.url);
  if (d && SATIRE.some((s) => d === s || d.endsWith(`.${s}`))) {
    risk += 0.9;
    flags.push({ code: 'satire', label: `${d} est un site satirique` });
  }
  if (d && !knownDomain(d)) {
    const brand = BRANDS.find((b) => d.replace(/[^a-z]/g, '').includes(b));
    if (brand) {
      risk += 0.6;
      flags.push({ code: 'imitation', label: `le domaine ${d} imite « ${brand} »` });
    }
  }
  const raw = `${item.title} ${item.text}`;
  const t = normalize(raw);
  const rumor = RUMOR.filter((k) => countKeyword(t, k) > 0);
  if (rumor.length) {
    risk += 0.25;
    flags.push({ code: 'rumeur', label: `formulation de rumeur (« ${rumor[0]} »)` });
  }
  const letters = raw.replace(/[^A-Za-z]/g, '');
  const caps = letters.length > 20 ? raw.replace(/[^A-Z]/g, '').length / letters.length : 0;
  const bangs = (raw.match(/!/g) ?? []).length;
  if (!verifiedSource && (caps > 0.5 || bangs >= 3 || /\b(breaking|urgent|flash)\b/i.test(item.title))) {
    risk += 0.2;
    flags.push({ code: 'fausse-info', label: 'ton sensationnaliste d’une source non vérifiée' });
  }
  const ageH = (Date.parse(item.receivedAt) - Date.parse(item.publishedAt)) / 3600000;
  if (ageH > 48) {
    risk += 0.3;
    flags.push({ code: 'ancien', label: `information vieille de ${Math.round(ageH / 24)} jours remise en circulation` });
  }
  if (src?.kind === 'calendar') risk = 0;
  return { risk: Math.min(1, risk), flags };
}

export function pumpSignals(item: RawItem, asset: string | undefined, cashtags: string[]): { risk: number; flags: Flag[] } {
  const flags: Flag[] = [];
  let risk = 0;
  const t = normalize(`${item.title} ${item.text}`);
  const hype = HYPE.filter((k) => countKeyword(t, k) > 0);
  const rockets = (`${item.title} ${item.text}`.match(/🚀|💎|🌕|🔥/gu) ?? []).length;
  if (hype.length || rockets >= 3) {
    risk += Math.min(0.6, 0.3 * hype.length + (rockets >= 3 ? 0.2 : 0));
    flags.push({ code: 'pump-hype', label: hype.length ? `vocabulaire de pump (« ${hype.slice(0, 2).join(' », « ')} »)` : 'avalanche d’émojis 🚀' });
  }
  if (!asset && cashtags.length) {
    risk += 0.4;
    flags.push({ code: 'pump-petit', label: `petit actif inconnu (${cashtags.slice(0, 2).join(', ')})` });
  }
  return { risk: Math.min(1, risk), flags };
}

// ---------------------------------------------------------------------------
// Analyse complète d'un lot (avec recoupement)
// ---------------------------------------------------------------------------

export type ItemStatus = 'signal' | 'non-confirme' | 'bloque' | 'neutre' | 'sans-actif';
export const STATUS_LABEL: Record<ItemStatus, string> = {
  signal: 'Signal',
  'non-confirme': 'Non confirmé',
  bloque: 'Bloqué',
  neutre: 'Neutre',
  'sans-actif': 'Aucun actif',
};

export interface Analysis {
  asset?: string;
  others: string[];
  sentiment: number;
  sentimentLabel: Sentiment;
  words: string[];
  importance: number;
  reliability: number;
  verified: boolean;
  freshness: number;
  delayMin: number;
  /** Sources indépendantes (dont celle-ci) qui disent la même chose avant ou en même temps. */
  corroboration: number;
  verifiedInCluster: boolean;
  fakeRisk: number;
  pumpRisk: number;
  flags: Flag[];
  status: ItemStatus;
  score: number;
  explanation: string;
  /** Type de signal pour l'étude d'événements, ex. « social|BTC|positif ». */
  type?: string;
  clusterId: string;
}

export interface AnalyzeCfg {
  /** Fenêtre de recoupement (min). */
  clusterMin: number;
  /** Nombre de posts peu fiables sur le même actif qui fait penser à une rafale coordonnée. */
  burstCount: number;
  /** Hausse avant le post (en fraction) qui fait penser que le pump a déjà commencé. */
  preMovePct: number;
}
export const DEFAULT_ANALYZE: AnalyzeCfg = { clusterMin: 60, burstCount: 5, preMovePct: 0.05 };

export interface PriceContext {
  /** Prix 1 h avant la réception, et à la réception. */
  pre1h?: number;
  p0?: number;
}

const originKey = (it: RawItem) => (it.origin || domainOf(it.url) || it.author || it.sourceId).toLowerCase();

export function sourceGroup(src: SourceDef | undefined, item: RawItem): string {
  if (src?.group?.trim()) return src.group.trim();
  if (item.calendar) return `cal-${item.calendar.event}`;
  return src?.kind ?? 'news';
}

export function typeKey(group: string, asset: string, sentiment: Sentiment): string {
  return `${group}|${asset}|${sentiment}`;
}

const GROUP_LABEL: Record<string, string> = { news: 'Article de presse', social: 'Post d’un compte influent', manual: 'Saisie manuelle' };
export function typeLabel(type: string): string {
  const [g, a, s] = type.split('|');
  const gl = g.startsWith('cal-') ? CALENDAR_LABEL[g.slice(4) as CalendarEvent] ?? g : GROUP_LABEL[g] ?? g;
  return `${gl} · ${assetName(a)} · ${s === 'positif' ? 'positif' : s === 'negatif' ? 'négatif' : 'neutre'}`;
}

const relWord = (r: number) => (r >= 0.85 ? 'source fiable' : r >= 0.6 ? 'source correcte' : 'source peu fiable');
const impWord = (i: number) => (i >= 0.7 ? 'très importante' : i >= 0.45 ? 'importante' : 'secondaire');
const delayWord = (m: number) => (m < 1 ? 'en moins d’une minute' : m < 60 ? `${Math.round(m)} min après publication` : m < 48 * 60 ? `${Math.round(m / 60)} h après publication` : `${Math.round(m / 1440)} j après publication`);

/**
 * Analyse un lot d'éléments. Chaque élément est analysé avec ce qui était arrivé AVANT lui (ou en même temps).
 */
export function analyzeAll(items: RawItem[], sources: SourceDef[], cfg: AnalyzeCfg = DEFAULT_ANALYZE, prices: Record<string, PriceContext> = {}): Map<string, Analysis> {
  const srcById = new Map(sources.map((s) => [s.id, s]));
  const sorted = [...items].sort((a, b) => a.receivedAt.localeCompare(b.receivedAt) || a.id.localeCompare(b.id));
  type Base = { it: RawItem; src?: SourceDef; asset?: string; others: string[]; cashtags: string[]; sent: number; words: string[]; rel: { value: number; verified: boolean }; t: number };
  const base: Base[] = sorted.map((it) => {
    const src = srcById.get(it.sourceId);
    const det = detectAsset(it.title, it.text);
    const asset = it.assetOverride || (it.calendar ? undefined : det.asset) || (it.calendar ? 'SPX' : undefined);
    const s = it.calendar ? { score: calendarSentiment(it.calendar), hits: [] as string[] } : sentimentOf(`${it.title}. ${it.text}`);
    return { it, src, asset, others: det.others, cashtags: det.cashtags, sent: s.score, words: s.hits, rel: reliabilityOf(it, src), t: Date.parse(it.receivedAt) };
  });

  const out = new Map<string, Analysis>();
  const win = cfg.clusterMin * 60000;
  // grappes : même actif, même sens, dans la fenêtre — une grappe = un seul événement
  const clusterOf = new Map<string, string>();
  for (let i = 0; i < base.length; i++) {
    const b = base[i];
    const lab = sentimentLabel(b.sent);
    // antérieurs ou simultanés, même actif, dans la fenêtre
    const prior = b.asset ? base.slice(0, i + 1).filter((x) => x.asset === b.asset && b.t - x.t <= win) : [b];
    const same = prior.filter((x) => sentimentLabel(x.sent) === lab);
    const firstSame = same.find((x) => x !== b && clusterOf.has(x.it.id));
    const clusterId = firstSame ? clusterOf.get(firstSame.it.id)! : b.it.id;
    clusterOf.set(b.it.id, clusterId);

    const origins = new Set(same.map((x) => originKey(x.it)));
    const corroboration = origins.size;
    const verifiedInCluster = same.some((x) => x.rel.verified);
    const contradicted = lab !== 'neutre' && prior.some((x) => x.rel.verified && sentimentLabel(x.sent) !== 'neutre' && sentimentLabel(x.sent) !== lab);

    const fake = fakeNewsSignals(b.it, b.src, b.rel.verified);
    if (contradicted) {
      fake.risk = Math.min(1, fake.risk + 0.4);
      fake.flags.push({ code: 'contredit', label: 'contredit par une source vérifiée' });
    }
    const pump = pumpSignals(b.it, b.asset, b.cashtags);
    if (b.src?.kind === 'social' && b.asset) {
      const lowSocial = prior.filter((x) => x.src?.kind === 'social' && x.rel.value < 0.5 && b.t - x.t <= 30 * 60000);
      const authors = new Set(lowSocial.map((x) => originKey(x.it)));
      if (authors.size >= cfg.burstCount) {
        pump.risk = Math.min(1, pump.risk + 0.35);
        pump.flags.push({ code: 'pump-rafale', label: `rafale de ${authors.size} comptes peu fiables sur ${assetName(b.asset)} en 30 min` });
      }
    }
    const pc = prices[b.it.id];
    if (pc?.pre1h && pc.p0 && lab === 'positif') {
      const pre = pc.p0 / pc.pre1h - 1;
      if (pre >= cfg.preMovePct && b.rel.value < 0.85) {
        pump.risk = Math.min(1, pump.risk + 0.3);
        pump.flags.push({ code: 'pump-premouv', label: `le prix avait déjà pris ${(pre * 100).toFixed(1)} % dans l’heure avant` });
      }
    }

    const importance = importanceOf(b.it, b.src, b.asset);
    const fr = freshnessOf(b.it.publishedAt, b.it.receivedAt);
    const corrFactor = verifiedInCluster ? 1 : Math.min(1, (corroboration - 1) / 2);
    const danger = Math.max(fake.risk, pump.risk);
    const flags = [...fake.flags, ...pump.flags];

    let status: ItemStatus;
    if (!b.asset) status = 'sans-actif';
    else if (danger >= 0.6) status = 'bloque';
    else if (lab === 'neutre') status = 'neutre';
    else if (!verifiedInCluster && corroboration < 2) status = 'non-confirme';
    else status = 'signal';
    if (status === 'non-confirme') flags.unshift({ code: 'source-unique', label: 'une seule source, non vérifiée' });

    let score = 100 * (0.3 * importance + 0.25 * b.rel.value + 0.15 * fr.value + 0.15 * Math.abs(b.sent) + 0.15 * corrFactor) * (1 - 0.8 * danger);
    if (status === 'non-confirme') score = Math.min(score, 49);
    if (status === 'bloque') score = Math.min(score, 20);
    if (status === 'neutre' || status === 'sans-actif') score = Math.min(score, 30);
    score = Math.round(Math.max(0, Math.min(100, score)));

    const who = b.src?.name ?? 'Source';
    const what = b.asset
      ? `${lab === 'positif' ? 'nouvelle positive' : lab === 'negatif' ? 'nouvelle négative' : 'nouvelle neutre'} ${impWord(importance)} pour ${assetName(b.asset)}`
      : 'aucun actif suivi reconnu';
    const conf = verifiedInCluster ? (corroboration > 1 ? `confirmée par ${corroboration} sources dont une vérifiée` : b.src?.kind === 'social' ? 'compte authentifié' : 'source vérifiée') : corroboration > 1 ? `recoupée par ${corroboration} sources indépendantes` : 'une seule source non vérifiée';
    const danger_ = status === 'bloque' ? ` — bloquée : ${flags.filter((f) => f.code !== 'source-unique').map((f) => f.label).slice(0, 2).join(', ')}` : '';
    const explanation = `${who}, ${relWord(b.rel.value)} : ${what}, reçue ${delayWord(fr.delayMin)}, ${conf}${danger_}.`;

    out.set(b.it.id, {
      asset: b.asset,
      others: b.others,
      sentiment: b.sent,
      sentimentLabel: lab,
      words: b.words,
      importance,
      reliability: b.rel.value,
      verified: b.rel.verified,
      freshness: fr.value,
      delayMin: fr.delayMin,
      corroboration,
      verifiedInCluster,
      fakeRisk: fake.risk,
      pumpRisk: pump.risk,
      flags,
      status,
      score,
      explanation,
      type: b.asset ? typeKey(sourceGroup(b.src, b.it), b.asset, lab) : undefined,
      clusterId,
    });
  }
  return out;
}
