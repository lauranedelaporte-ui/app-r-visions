/**
 * Import d'un historique (CSV) pour nourrir l'étude d'événements avec des signaux passés :
 * posts d'influenceurs, articles, publications économiques.
 *
 * Colonnes reconnues (en-tête obligatoire, séparateur , ou ;) :
 *   publie_le (ou published_at, date)   — obligatoire, ISO 8601 de préférence (2025-03-01T14:05:00Z)
 *   recu_le   (ou received_at)          — sinon : on suppose reçu à l'heure de publication
 *   texte     (ou text, contenu)        — obligatoire (ou titre)
 *   titre     (ou title)
 *   source    (ou compte, author)       — nom de la source / du compte
 *   url, actif (ou asset), type (news | social)
 *   prix_reception, prix_1m, prix_5m, prix_1h, prix_24h — facultatifs : prix connus (sinon mesurés si possible)
 */
import { ASSETS, type RawItem } from './signals';

export function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (first.match(/;/g) ?? []).length > (first.match(/,/g) ?? []).length ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const COLS: Record<string, string[]> = {
  published: ['publie_le', 'publié_le', 'published_at', 'publishedat', 'date', 'heure_post'],
  received: ['recu_le', 'reçu_le', 'received_at', 'receivedat', 'heure_reception'],
  text: ['texte', 'text', 'contenu', 'content', 'message'],
  title: ['titre', 'title'],
  source: ['source', 'compte', 'author', 'auteur'],
  url: ['url', 'lien', 'link'],
  asset: ['actif', 'asset', 'ticker'],
  kind: ['type', 'kind'],
  p0: ['prix_reception', 'prix', 'price', 'price_0', 'p0'],
  '1m': ['prix_1m', 'price_1m'],
  '5m': ['prix_5m', 'price_5m'],
  '1h': ['prix_1h', 'price_1h'],
  '24h': ['prix_24h', 'price_24h'],
};

export interface ImportRow {
  item: Omit<RawItem, 'id' | 'sourceId'>;
  sourceName: string;
  kind: 'news' | 'social';
  /** Prix fournis dans le fichier (réception, puis 1 min, 5 min, 1 h, 24 h après). */
  prices?: { p0: number; after: Partial<Record<'1m' | '5m' | '1h' | '24h', number>> };
}

export function importRows(text: string): { rows: ImportRow[]; errors: string[] } {
  const all = parseCsv(text.replace(/^\uFEFF/, ''));
  if (all.length < 2) return { rows: [], errors: ['Fichier vide ou sans ligne de données.'] };
  const head = all[0].map((h) => h.trim().toLowerCase());
  const col = (k: string) => head.findIndex((h) => COLS[k].includes(h));
  const ix = Object.fromEntries(Object.keys(COLS).map((k) => [k, col(k)])) as Record<string, number>;
  if (ix.published < 0) return { rows: [], errors: ['Colonne « publie_le » introuvable.'] };
  if (ix.text < 0 && ix.title < 0) return { rows: [], errors: ['Colonne « texte » ou « titre » introuvable.'] };
  const rows: ImportRow[] = [];
  const errors: string[] = [];
  all.slice(1).forEach((r, n) => {
    const get = (k: string) => (ix[k] >= 0 ? (r[ix[k]] ?? '').trim() : '');
    const pub = Date.parse(get('published'));
    if (!Number.isFinite(pub)) {
      errors.push(`Ligne ${n + 2} : date de publication illisible.`);
      return;
    }
    const recRaw = Date.parse(get('received'));
    const rec = Number.isFinite(recRaw) && recRaw >= pub ? recRaw : pub;
    const textv = get('text');
    const title = get('title') || textv.slice(0, 200);
    if (!title) {
      errors.push(`Ligne ${n + 2} : texte vide.`);
      return;
    }
    const a = get('asset').toUpperCase();
    const kindRaw = get('kind').toLowerCase();
    const kind = kindRaw.startsWith('n') || kindRaw.startsWith('a') ? 'news' : 'social';
    const num = (k: string) => {
      const x = Number(get(k).replace(/\s/g, '').replace(',', '.'));
      return get(k) !== '' && Number.isFinite(x) && x > 0 ? x : undefined;
    };
    const p0 = num('p0');
    const after: NonNullable<ImportRow['prices']>['after'] = {};
    for (const h of ['1m', '5m', '1h', '24h'] as const) {
      const x = num(h);
      if (x != null) after[h] = x;
    }
    rows.push({
      prices: p0 != null ? { p0, after } : undefined,
      sourceName: get('source') || 'Import',
      kind,
      item: {
        title,
        text: textv,
        url: get('url') || undefined,
        author: get('source') || undefined,
        origin: kind === 'social' && get('source') ? `@${get('source').replace(/^@/, '').toLowerCase()}` : undefined,
        publishedAt: new Date(pub).toISOString(),
        receivedAt: new Date(rec).toISOString(),
        assetOverride: ASSETS.some((x) => x.id === a) ? a : undefined,
      },
    });
  });
  return { rows, errors };
}
