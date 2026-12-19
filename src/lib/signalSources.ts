/**
 * Collecte des signaux d'actualité et des prix (réseau).
 *
 * Seules des API publiques et autorisées sont utilisées :
 *  - GDELT DOC 2.0 (gratuit, sans clé) ; NewsAPI (clé gratuite) ; flux RSS/Atom ;
 *  - Bluesky (API publique AppView) et Mastodon (API publique) pour les comptes influents ;
 *  - prix : Binance (données de marché publiques, minute par minute) et Twelve Data (clé gratuite).
 * X/Twitter n'a pas d'accès gratuit utilisable depuis un navigateur : ses posts peuvent être collés
 * à la main ou importés en CSV.
 *
 * Les clés et l'adresse du relais (proxy CORS) restent sur l'appareil (localStorage) :
 * jamais exportées ni synchronisées.
 */
import { local } from './util';
import { embedded } from './host';
import { assetById, domainOf, type RawItem, type SourceDef } from '@/domain/signals';

export interface Secrets {
  newsapiKey: string;
  twelveKey: string;
  /** Préfixe d'un relais CORS à toi, ex. « https://mon-relais.exemple/?url= » (RSS et NewsAPI). */
  proxy: string;
}
const SECRET_KEYS: Record<keyof Secrets, string> = { newsapiKey: 'signals.newsapiKey', twelveKey: 'signals.twelveKey', proxy: 'signals.proxy' };
export function getSecrets(): Secrets {
  return { newsapiKey: local.get(SECRET_KEYS.newsapiKey) ?? '', twelveKey: local.get(SECRET_KEYS.twelveKey) ?? '', proxy: local.get(SECRET_KEYS.proxy) ?? '' };
}
export function setSecret(k: keyof Secrets, v: string) {
  if (v) local.set(SECRET_KEYS[k], v.trim());
  else local.remove(SECRET_KEYS[k]);
}

/** Empreinte stable (FNV-1a) pour dédoublonner les éléments. */
export function hashId(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

const withProxy = (url: string, proxy: string) => (proxy ? `${proxy}${encodeURIComponent(url)}` : url);

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return (await r.json()) as T;
}

export function stripHtml(html: string): string {
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  }
  return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

const clip = (s: string, n = 600) => (s.length > n ? `${s.slice(0, n)}…` : s);

function mk(src: SourceDef, p: { title: string; text?: string; url?: string; origin?: string; author?: string; publishedAt: string }, now: Date): RawItem {
  const published = Number.isFinite(Date.parse(p.publishedAt)) ? new Date(p.publishedAt).toISOString() : now.toISOString();
  return {
    id: hashId(`${src.id}|${p.url || `${p.title}|${published}`}`),
    sourceId: src.id,
    title: clip(p.title.trim(), 300),
    text: clip(stripHtml(p.text ?? '')),
    url: p.url,
    origin: p.origin ?? domainOf(p.url),
    author: p.author,
    publishedAt: published,
    receivedAt: now.toISOString(),
  };
}

// --- RSS / Atom ---

export function parseFeed(xml: string, src: SourceDef, now: Date): RawItem[] {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('flux illisible');
  const nodes = [...doc.querySelectorAll('item, entry')];
  const txt = (n: Element, sel: string) => n.querySelector(sel)?.textContent?.trim() ?? '';
  return nodes.slice(0, 50).map((n) => {
    const link = n.querySelector('link')?.getAttribute('href') || txt(n, 'link');
    return mk(src, {
      title: txt(n, 'title'),
      text: txt(n, 'description') || txt(n, 'summary') || txt(n, 'content'),
      url: link || undefined,
      author: txt(n, 'author name') || txt(n, 'author') || undefined,
      publishedAt: txt(n, 'pubDate') || txt(n, 'published') || txt(n, 'updated') || txt(n, 'date'),
    }, now);
  });
}

// --- GDELT ---

interface GdeltResp { articles?: { url: string; title: string; seendate: string; domain: string }[] }
const gdeltDate = (s: string) => s.replace(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/, '$1-$2-$3T$4:$5:$6Z');

async function fetchGdelt(src: SourceDef, now: Date, signal?: AbortSignal): Promise<RawItem[]> {
  const q = encodeURIComponent(src.target || 'bitcoin');
  const r = await getJson<GdeltResp>(`https://api.gdeltproject.org/api/v2/doc/doc?query=${q}&mode=ArtList&format=json&maxrecords=50&sort=DateDesc&timespan=2h`, signal);
  return (r.articles ?? []).map((a) => mk(src, { title: a.title, url: a.url, origin: a.domain, publishedAt: gdeltDate(a.seendate) }, now));
}

// --- NewsAPI ---

interface NewsApiResp { status: string; message?: string; articles?: { source: { name: string }; author?: string; title: string; description?: string; url: string; publishedAt: string }[] }

async function fetchNewsApi(src: SourceDef, now: Date, s: Secrets, signal?: AbortSignal): Promise<RawItem[]> {
  if (!s.newsapiKey) throw new Error('clé NewsAPI manquante (Réglages du module)');
  const url = `https://newsapi.org/v2/everything?q=${encodeURIComponent(src.target || 'bitcoin')}&sortBy=publishedAt&pageSize=50&apiKey=${s.newsapiKey}`;
  const r = await getJson<NewsApiResp>(withProxy(url, s.proxy), signal);
  if (r.status !== 'ok') throw new Error(r.message ?? 'NewsAPI a refusé la demande');
  return (r.articles ?? []).map((a) => mk(src, { title: a.title, text: a.description, url: a.url, author: a.author ?? a.source.name, publishedAt: a.publishedAt }, now));
}

// --- Bluesky ---

interface BskyFeed { feed?: { post: { uri: string; author: { handle: string; displayName?: string }; record: { text?: string; createdAt?: string }; indexedAt: string } }[] }

async function fetchBluesky(src: SourceDef, now: Date, signal?: AbortSignal): Promise<RawItem[]> {
  const actor = (src.target ?? '').replace(/^@/, '');
  if (!actor) throw new Error('compte Bluesky manquant');
  const r = await getJson<BskyFeed>(`https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(actor)}&limit=30&filter=posts_no_replies`, signal);
  return (r.feed ?? [])
    .filter((f) => f.post.author.handle === actor || !actor.includes('.'))
    .map(({ post }) => {
      const text = post.record.text ?? '';
      return mk(src, {
        title: text.split('\n')[0].slice(0, 200) || '(post sans texte)',
        text,
        url: `https://bsky.app/profile/${post.author.handle}/post/${post.uri.split('/').pop()}`,
        origin: `@${post.author.handle}`,
        author: post.author.displayName || post.author.handle,
        publishedAt: post.record.createdAt ?? post.indexedAt,
      }, now);
    });
}

// --- Mastodon ---

async function fetchMastodon(src: SourceDef, now: Date, signal?: AbortSignal): Promise<RawItem[]> {
  const m = (src.target ?? '').replace(/^@/, '').match(/^([^@]+)@(.+)$/);
  if (!m) throw new Error('compte Mastodon attendu sous la forme nom@instance');
  const [, user, instance] = m;
  const acc = await getJson<{ id: string }>(`https://${instance}/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`, signal);
  const list = await getJson<{ id: string; created_at: string; content: string; url: string }[]>(`https://${instance}/api/v1/accounts/${acc.id}/statuses?limit=30&exclude_replies=true&exclude_reblogs=true`, signal);
  return list.map((s) => {
    const text = stripHtml(s.content);
    return mk(src, { title: text.slice(0, 200) || '(post sans texte)', text, url: s.url, origin: `@${user}@${instance}`, author: user, publishedAt: s.created_at }, now);
  });
}

/** Récupère les nouveaux éléments d'une source. */
export async function fetchSource(src: SourceDef, now = new Date(), signal?: AbortSignal): Promise<RawItem[]> {
  const s = getSecrets();
  switch (src.type) {
    case 'rss': {
      if (!src.target) throw new Error('adresse du flux manquante');
      const r = await fetch(withProxy(src.target, s.proxy), { signal });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return parseFeed(await r.text(), src, now);
    }
    case 'gdelt':
      return fetchGdelt(src, now, signal);
    case 'newsapi':
      return fetchNewsApi(src, now, s, signal);
    case 'bluesky':
      return fetchBluesky(src, now, signal);
    case 'mastodon':
      return fetchMastodon(src, now, signal);
    default:
      return [];
  }
}

export const fetchable = (s: SourceDef) => ['rss', 'gdelt', 'newsapi', 'bluesky', 'mastodon'].includes(s.type);

// ---------------------------------------------------------------------------
// Prix
// ---------------------------------------------------------------------------

export interface Candle { t: number; o: number; h: number; l: number; c: number }

export const hasPriceFeed = (assetId?: string): boolean => {
  // Dans un artefact claude.ai, aucune requête vers un autre site n'est permise : prix à saisir à la main.
  if (embedded) return false;
  const a = assetById(assetId);
  return !!a && (!!a.binance || (!!a.twelve && !!getSecrets().twelveKey));
};

const BINANCE = ['https://data-api.binance.vision', 'https://api.binance.com'];

async function binanceCandles(symbol: string, from: number, to: number, signal?: AbortSignal): Promise<Candle[]> {
  const span = Math.max(60_000, to - from);
  const iv = span <= 1000 * 60_000 ? ['1m', 60_000] : span <= 1000 * 5 * 60_000 ? ['5m', 300_000] : span <= 1000 * 15 * 60_000 ? ['15m', 900_000] : ['1h', 3_600_000];
  const start = Math.floor(from / (iv[1] as number)) * (iv[1] as number);
  let lastErr: unknown;
  for (const host of BINANCE) {
    try {
      const rows = await getJson<[number, string, string, string, string][]>(`${host}/api/v3/klines?symbol=${symbol}&interval=${iv[0]}&startTime=${start}&endTime=${to}&limit=1000`, signal);
      return rows.map((r) => ({ t: r[0], o: +r[1], h: +r[2], l: +r[3], c: +r[4] }));
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr;
}

const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

async function twelveCandles(symbol: string, from: number, to: number, key: string, signal?: AbortSignal): Promise<Candle[]> {
  const span = Math.max(60_000, to - from);
  const iv = span <= 4000 * 60_000 ? '1min' : span <= 4000 * 15 * 60_000 ? '15min' : '1h';
  const r = await getJson<{ status?: string; message?: string; values?: { datetime: string; open: string; high: string; low: string; close: string }[] }>(
    `https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}&interval=${iv}&start_date=${encodeURIComponent(utc(from))}&end_date=${encodeURIComponent(utc(to))}&timezone=UTC&order=ASC&outputsize=5000&apikey=${key}`,
    signal,
  );
  if (r.status === 'error') {
    if (/no data/i.test(r.message ?? '')) return [];
    throw new Error(r.message ?? 'Twelve Data a refusé la demande');
  }
  return (r.values ?? []).map((v) => ({ t: Date.parse(`${v.datetime.replace(' ', 'T')}Z`), o: +v.open, h: +v.high, l: +v.low, c: +v.close }));
}

/** Bougies entre deux instants (granularité adaptée à la durée). */
export async function candles(assetId: string, from: number, to: number, signal?: AbortSignal): Promise<Candle[]> {
  const a = assetById(assetId);
  if (!a) return [];
  if (a.binance) return binanceCandles(a.binance, from, to, signal);
  const key = getSecrets().twelveKey;
  if (a.twelve && key) return twelveCandles(a.twelve, from, to, key, signal);
  return [];
}

/**
 * Premier prix négociable à partir de l'instant t : ouverture de la première bougie (≥ t).
 * Marché fermé : renvoie l'ouverture suivante, avec son heure réelle. `null` si t est dans le futur.
 */
export async function priceAt(assetId: string, t: number, signal?: AbortSignal): Promise<{ price: number; at: number } | null> {
  if (t > Date.now()) return null;
  const minute = Math.ceil(t / 60_000) * 60_000;
  const first = async (window: number) => (await candles(assetId, minute, Math.min(Date.now(), minute + window), signal)).find((x) => x.t >= minute);
  // d'abord l'heure qui suit (minute par minute) ; marché fermé : on cherche la prochaine ouverture (week-end, jour férié)
  const c = (await first(60 * 60_000)) ?? (assetById(assetId)?.binance ? undefined : await first(4 * 86_400_000));
  return c ? { price: c.o, at: c.t } : null;
}
