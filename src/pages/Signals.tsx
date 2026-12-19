import { useMemo, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import clsx from 'clsx';
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CalendarClock, ExternalLink, FileUp, Pause, Play, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { Card, Chip, Empty, Field, PageHeader, Section, Segmented, Stat, Toggle } from '@/ui/kit';
import { ask } from '@/lib/dialog';
import { toast } from '@/lib/events';
import { fmt, uid } from '@/lib/util';
import {
  ASSETS, assetName, CALENDAR_LABEL, STATUS_LABEL, typeLabel,
  type Analysis, type CalendarEvent, type ItemStatus, type SourceDef, type SourceKind, type SourceType,
} from '@/domain/signals';
import { HORIZONS, strategyState, VERDICT_LABEL, type HKey, type StudyResult, type Verdict } from '@/domain/eventStudy';
import { EXIT_LABEL, paperStats, unrealized, type Trade } from '@/domain/paper';
import { importRows } from '@/domain/signalsImport';
import {
  addItems, closeManual, collectNow, derive, lastPrice, measureNow, openManualTrade, processNew, updateStore, withDefaults,
  type SignalStore, type StoredItem,
} from '@/lib/signalsEngine';
import { getSecrets, hashId, hasPriceFeed, setSecret } from '@/lib/signalSources';
import { embedded } from '@/lib/host';

type Tab = 'alertes' | 'flux' | 'etude' | 'journal' | 'reglages';

const money = (n: number) => n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const price = (n?: number) => (n == null ? '–' : n.toLocaleString('fr-FR', { maximumSignificantDigits: 6 }));
const pctS = (x: number, d = 2) => `${x >= 0 ? '+' : ''}${(x * 100).toFixed(d)} %`;
const dt = (iso?: string) => (iso ? fmt(iso, 'd MMM HH:mm:ss') : '–');
const localInput = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);

const STATUS_COLOR: Record<ItemStatus, string> = { signal: 'var(--good)', 'non-confirme': 'var(--warn)', bloque: 'var(--bad)', neutre: 'var(--muted)', 'sans-actif': 'var(--muted)' };
const VERDICT_COLOR: Record<Verdict, string> = { avantage: 'var(--good)', bruit: 'var(--muted)', insuffisant: 'var(--warn)', inverse: 'var(--bad)' };

export default function Signals() {
  const raw = useLiveQuery(async () => (await db.kv.get('signals'))?.value as Partial<SignalStore> | undefined, []);
  const s = useMemo(() => withDefaults(raw), [raw]);
  const d = useMemo(() => derive(s), [s]);
  const [tab, setTab] = useState<Tab>('alertes');
  const [busy, setBusy] = useState(false);

  const stats = paperStats(s.cfg.paper, s.trades);
  const active = d.study.filter((r) => strategyState(r.type, d.studyByType, s.paused) === 'active');
  const day = Date.now() - 86_400_000;
  const signals24 = s.items.filter((i) => Date.parse(i.receivedAt) > day && d.analysis.get(i.id)?.status === 'signal').length;

  const collect = async () => {
    setBusy(true);
    try {
      const r = await collectNow({ force: true });
      await measureNow();
      toast(r.errors.length ? `${r.added} nouveaux éléments. Problèmes : ${r.errors.join(' · ')}` : `${r.added} nouveaux éléments collectés.`, r.errors.length ? 'warn' : 'good');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Signaux d’actualité"
        subtitle="Actualités, posts de comptes influents et calendrier économique → score, étude d’événements, ordres virtuels."
        actions={embedded ? undefined : <button className="btn-soft" onClick={collect} disabled={busy}><RefreshCw size={16} className={busy ? 'animate-spin' : ''} /> Collecter maintenant</button>}
      />
      <div className="mb-5 flex items-start gap-3 rounded-[20px] border border-line bg-soft px-4 py-3 text-sm">
        <ShieldAlert size={18} className="mt-0.5 shrink-0 text-warn" />
        <div>
          <b>Paper trading uniquement.</b> Aucun ordre réel n’est jamais passé : capital, ordres et gains sont virtuels. Les alertes ne sont pas des conseils
          d’investissement ; la décision finale t’appartient.
        </div>
      </div>

      {embedded && (
        <div className="mb-5 rounded-[20px] border border-line bg-soft px-4 py-3 text-sm">
          <b>Dans claude.ai, la page ne peut joindre aucun site extérieur</b> : pas de collecte automatique ni de prix en direct ici. Ajoute les posts et
          publications à la main, importe un historique CSV avec ses prix, et saisis les prix dans le Journal. Tout le reste (score, garde-fous, étude
          d’événements, ordres virtuels) fonctionne, et tes données sont sauvegardées en ligne, en privé.
        </div>
      )}
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Capital virtuel" value={money(stats.equity)} sub={`${pctS(stats.pnl / s.cfg.paper.capital)} depuis le début`} color={stats.pnl >= 0 ? 'var(--good)' : 'var(--bad)'} />
        <Stat label="Ordres virtuels" value={`${stats.open} ouverts`} sub={`${stats.closed} clôturés · ${stats.closed ? Math.round((stats.wins / stats.closed) * 100) : 0} % gagnants`} />
        <Stat label="Stratégies actives" value={active.length} sub={`${d.study.length - active.length} en observation`} />
        <Stat label="Signaux 24 h" value={signals24} sub={s.cfg.collect ? `collecte toutes les ${s.cfg.intervalMin} min` : 'collecte automatique coupée'} />
      </div>

      <Segmented
        className="mb-5"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'alertes', label: 'Alertes' },
          { value: 'flux', label: 'Flux' },
          { value: 'etude', label: 'Étude d’événements' },
          { value: 'journal', label: 'Journal' },
          { value: 'reglages', label: 'Sources & réglages' },
        ]}
      />
      {tab === 'alertes' && <Alerts s={s} d={d} />}
      {tab === 'flux' && <Feed s={s} d={d} />}
      {tab === 'etude' && <Study s={s} d={d} />}
      {tab === 'journal' && <Journal s={s} d={d} />}
      {tab === 'reglages' && <SettingsTab s={s} />}
    </div>
  );
}

type D = ReturnType<typeof derive>;

// ---------------------------------------------------------------------------

function ScoreBadge({ a }: { a: Analysis }) {
  const c = a.status === 'signal' ? (a.score >= 70 ? 'var(--good)' : 'var(--accent)') : STATUS_COLOR[a.status];
  return (
    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-lg font-black tabular-nums" style={{ background: `color-mix(in oklab, ${c} 16%, transparent)`, color: c }} title="Score sur 100">
      {a.score}
    </div>
  );
}

function Direction({ a }: { a: Analysis }) {
  if (a.sentimentLabel === 'positif') return <span className="inline-flex items-center gap-1 text-good"><ArrowUpRight size={15} /> positif</span>;
  if (a.sentimentLabel === 'negatif') return <span className="inline-flex items-center gap-1 text-bad"><ArrowDownRight size={15} /> négatif</span>;
  return <span className="text-muted">neutre</span>;
}

function ItemCard({ it, a, s, d, children }: { it: StoredItem; a: Analysis; s: SignalStore; d: D; children?: ReactNode }) {
  const src = s.sources.find((x) => x.id === it.sourceId);
  const state = a.type ? strategyState(a.type, d.studyByType, s.paused) : undefined;
  return (
    <Card>
      <div className="flex gap-3">
        <ScoreBadge a={a} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            <Chip color={STATUS_COLOR[a.status]}>{STATUS_LABEL[a.status]}</Chip>
            {a.asset && <b>{assetName(a.asset)}</b>}
            <Direction a={a} />
            {state && a.status === 'signal' && <Chip color={state === 'active' ? 'var(--good)' : undefined}>{state === 'active' ? 'Stratégie active' : 'En observation'}</Chip>}
            <span className="text-muted">{src?.name ?? 'Source'}{it.author && it.author !== src?.name ? ` · ${it.author}` : ''}</span>
          </div>
          <div className="mt-1 font-semibold leading-snug">
            {it.title}
            {it.url && <a href={it.url} target="_blank" rel="noreferrer noopener" className="ml-1 inline-block align-middle text-muted hover:text-ink" aria-label="Ouvrir la source"><ExternalLink size={13} /></a>}
          </div>
          <p className="mt-1 text-sm text-muted">{a.explanation}</p>
          {a.flags.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {a.flags.map((f, k) => <Chip key={k} color={f.code === 'source-unique' ? 'var(--warn)' : 'var(--bad)'}><AlertTriangle size={11} /> {f.label}</Chip>)}
            </div>
          )}
          <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[12px] text-muted sm:grid-cols-4">
            <span>Publié : {dt(it.publishedAt)}</span>
            <span>Reçu : {dt(it.receivedAt)}</span>
            <span>Prix à la réception : {price(it.p0)}</span>
            <span>Importance {Math.round(a.importance * 100)} · fiabilité {Math.round(a.reliability * 100)} · fraîcheur {Math.round(a.freshness * 100)}</span>
          </div>
          {children}
        </div>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function Alerts({ s, d }: { s: SignalStore; d: D }) {
  const alerts = s.items.filter((i) => i.alertedAt).sort((a, b) => (b.alertedAt ?? '').localeCompare(a.alertedAt ?? '')).slice(0, 60);
  const decide = (id: string, decision: StoredItem['decision']) =>
    updateStore((cur) => ({ ...cur, items: cur.items.map((i) => (i.id === id ? { ...i, decision, decisionAt: new Date().toISOString() } : i)) }));
  if (!alerts.length)
    return (
      <Empty emoji="🔔" title="Aucune alerte pour l’instant">
        Une alerte arrive quand un élément passe les garde-fous (sources recoupées ou vérifiées, pas de signe de manipulation) et atteint le score minimum ({s.cfg.paper.minScore}/100).
        Active la collecte dans « Sources & réglages ».
      </Empty>
    );
  return (
    <div className="space-y-3">
      {alerts.map((it) => {
        const a = d.analysis.get(it.id);
        if (!a) return null;
        const trade = s.trades.find((t) => t.itemId === it.id);
        const state = a.type ? strategyState(a.type, d.studyByType, s.paused) : 'observation';
        return (
          <ItemCard key={it.id} it={it} a={a} s={s} d={d}>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {trade ? (
                <Chip color="var(--accent)">Ordre virtuel {trade.side === 'long' ? 'achat' : 'vente'} · {trade.status === 'ouvert' ? 'ouvert' : `${EXIT_LABEL[trade.reason!]} ${money(trade.pnl ?? 0)}`}</Chip>
              ) : state === 'active' && a.status === 'signal' ? (
                <button className="btn-soft btn-sm" onClick={async () => toast(await openManualTrade(it.id))}>Ouvrir l’ordre virtuel</button>
              ) : (
                <span className="text-[12.5px] text-muted">{it.tradeNote ? `Pas d’ordre virtuel : ${it.tradeNote}.` : 'Pas d’ordre virtuel : stratégie en observation.'}</span>
              )}
              <span className="flex-1" />
              <span className="text-[12.5px] text-muted">Ma décision :</span>
              <button className={clsx('btn-sm', it.decision === 'suivie' ? 'btn-primary' : 'btn-ghost')} onClick={() => decide(it.id, 'suivie')}>Je le suis</button>
              <button className={clsx('btn-sm', it.decision === 'ignoree' ? 'btn-primary' : 'btn-ghost')} onClick={() => decide(it.id, 'ignoree')}>J’ignore</button>
            </div>
          </ItemCard>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------

function Feed({ s, d }: { s: SignalStore; d: D }) {
  const [filter, setFilter] = useState<'tout' | ItemStatus>('tout');
  const [limit, setLimit] = useState(50);
  const list = s.items
    .filter((i) => filter === 'tout' || d.analysis.get(i.id)?.status === filter)
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  const counts = (st: ItemStatus) => s.items.filter((i) => d.analysis.get(i.id)?.status === st).length;
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <ManualForm s={s} />
        <CalendarForm s={s} />
      </div>
      <ImportCard s={s} />
      <Section
        title={`Flux (${s.items.length})`}
        action={
          <select className="input !w-auto" value={filter} onChange={(e) => { setFilter(e.target.value as typeof filter); setLimit(50); }} aria-label="Filtrer">
            <option value="tout">Tout</option>
            {(['signal', 'non-confirme', 'bloque', 'neutre', 'sans-actif'] as ItemStatus[]).map((st) => <option key={st} value={st}>{STATUS_LABEL[st]} ({counts(st)})</option>)}
          </select>
        }
      >
        {!list.length && <p className="text-sm text-muted">Rien ici pour l’instant.</p>}
        <div className="space-y-3">
          {list.slice(0, limit).map((it) => {
            const a = d.analysis.get(it.id);
            if (!a) return null;
            return (
              <ItemCard key={it.id} it={it} a={a} s={s} d={d}>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <select
                    className="input !h-8 !w-auto !py-0 text-[12.5px]"
                    value={it.assetOverride ?? ''}
                    onChange={(e) => updateStore((cur) => ({ ...cur, items: cur.items.map((x) => (x.id === it.id ? { ...x, assetOverride: e.target.value || undefined, p0: undefined, p0At: undefined, pre1h: undefined, after: {} } : x)) }))}
                    aria-label="Corriger l’actif"
                  >
                    <option value="">Actif détecté{a.asset ? ` (${assetName(a.asset)})` : ''}</option>
                    {ASSETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                  <button className="btn-ghost btn-sm !px-2" onClick={async () => { if (await ask('Supprimer cet élément ?', { danger: true })) void updateStore((cur) => ({ ...cur, items: cur.items.filter((x) => x.id !== it.id) })); }} aria-label="Supprimer"><Trash2 size={14} /></button>
                </div>
              </ItemCard>
            );
          })}
        </div>
        {list.length > limit && <button className="btn-ghost" onClick={() => setLimit(limit + 50)}>Voir plus</button>}
      </Section>
    </div>
  );
}

function ManualForm({ s }: { s: SignalStore }) {
  const manual = s.sources.filter((x) => x.type === 'manual');
  const [f, setF] = useState({ sourceId: manual[0]?.id ?? 'manual', author: '', text: '', url: '', published: localInput(), received: localInput() });
  const add = async () => {
    if (!f.text.trim()) return;
    const pub = new Date(f.published).toISOString();
    const rec = new Date(Math.max(Date.parse(f.received), Date.parse(f.published))).toISOString();
    const item = {
      id: hashId(`${f.sourceId}|${f.author}|${f.text}|${pub}`), sourceId: f.sourceId, title: f.text.split('\n')[0].slice(0, 200), text: f.text, url: f.url || undefined,
      origin: f.author ? `@${f.author.replace(/^@/, '').toLowerCase()}` : undefined, author: f.author || undefined, publishedAt: pub, receivedAt: rec,
    };
    let added: string[] = [];
    await updateStore((cur) => { const r = addItems(cur, [item]); added = r.added; return r.store; });
    if (added.length) await processNew(added);
    setF({ ...f, text: '', url: '' });
    toast(added.length ? 'Ajouté et analysé.' : 'Déjà présent.', 'good');
  };
  return (
    <Card>
      <div className="h-section mb-3">Ajouter un post ou une info</div>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="grid grid-cols-2 gap-2">
          <select className="input" value={f.sourceId} onChange={(e) => setF({ ...f, sourceId: e.target.value })} aria-label="Source">
            {manual.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
          <input className="input" value={f.author} onChange={(e) => setF({ ...f, author: e.target.value })} placeholder="Compte (ex. @elonmusk)" aria-label="Compte" />
        </div>
        <textarea className="input min-h-20" value={f.text} onChange={(e) => setF({ ...f, text: e.target.value })} placeholder="Texte du post ou de l’article" aria-label="Texte" />
        <input className="input" value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })} placeholder="Lien (facultatif)" aria-label="Lien" />
        <div className="grid grid-cols-2 gap-2">
          <Field label="Heure du post"><input className="input" type="datetime-local" value={f.published} onChange={(e) => setF({ ...f, published: e.target.value })} /></Field>
          <Field label="Heure de réception"><input className="input" type="datetime-local" value={f.received} onChange={(e) => setF({ ...f, received: e.target.value })} /></Field>
        </div>
        <button className="btn-primary" type="submit" disabled={!f.text.trim()}><Plus size={16} /> Analyser</button>
      </form>
    </Card>
  );
}

function CalendarForm({ s }: { s: SignalStore }) {
  const cal = s.sources.find((x) => x.type === 'calendar');
  const [f, setF] = useState({ event: 'inflation' as CalendarEvent, country: 'US', when: localInput(), forecast: '', actual: '', previous: '', asset: 'SPX' });
  const add = async () => {
    if (!cal) return;
    const when = new Date(f.when).toISOString();
    const n = (v: string) => (v.trim() === '' ? undefined : Number(v.replace(',', '.')));
    const title = `${CALENDAR_LABEL[f.event]} ${f.country} : ${f.actual || '?'} (prévu ${f.forecast || '?'}, précédent ${f.previous || '?'})`;
    const item = { id: hashId(`cal|${f.event}|${f.country}|${when}|${f.asset}`), sourceId: cal.id, title, text: '', publishedAt: when, receivedAt: new Date(Math.max(Date.now(), Date.parse(when))).toISOString(), assetOverride: f.asset, calendar: { event: f.event, country: f.country, actual: n(f.actual), forecast: n(f.forecast), previous: n(f.previous) } };
    if (Date.parse(when) < Date.now() - 3_600_000) item.receivedAt = when; // historique : reçu à la publication
    let added: string[] = [];
    await updateStore((cur) => { const r = addItems(cur, [item]); added = r.added; return r.store; });
    if (added.length) await processNew(added);
    toast(added.length ? 'Publication ajoutée.' : 'Déjà présente.', 'good');
  };
  return (
    <Card>
      <div className="h-section mb-3 flex items-center gap-2"><CalendarClock size={18} /> Calendrier économique</div>
      <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div className="grid grid-cols-[1.4fr_0.6fr] gap-2">
          <select className="input" value={f.event} onChange={(e) => setF({ ...f, event: e.target.value as CalendarEvent })} aria-label="Publication">
            {(Object.keys(CALENDAR_LABEL) as CalendarEvent[]).map((k) => <option key={k} value={k}>{CALENDAR_LABEL[k]}</option>)}
          </select>
          <input className="input" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value })} placeholder="Pays" aria-label="Pays" />
        </div>
        <div className="grid grid-cols-3 gap-2">
          <input className="input" inputMode="decimal" value={f.forecast} onChange={(e) => setF({ ...f, forecast: e.target.value })} placeholder="Prévu" aria-label="Prévu (consensus)" />
          <input className="input" inputMode="decimal" value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} placeholder="Réel" aria-label="Réel" />
          <input className="input" inputMode="decimal" value={f.previous} onChange={(e) => setF({ ...f, previous: e.target.value })} placeholder="Précédent" aria-label="Précédent" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Heure de publication"><input className="input" type="datetime-local" value={f.when} onChange={(e) => setF({ ...f, when: e.target.value })} /></Field>
          <Field label="Actif étudié">
            <select className="input" value={f.asset} onChange={(e) => setF({ ...f, asset: e.target.value })}>
              {ASSETS.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
            </select>
          </Field>
        </div>
        <p className="text-xs text-muted">Le sens vient de la surprise (réel − prévu). Hypothèse de départ : inflation ou taux plus hauts que prévu = négatif ; emploi ou PIB plus forts = positif. L’étude d’événements dira si elle tient.</p>
        <button className="btn-primary" type="submit" disabled={!f.actual || !f.forecast}><Plus size={16} /> Ajouter</button>
      </form>
    </Card>
  );
}

function ImportCard({ s }: { s: SignalStore }) {
  const ref = useRef<HTMLInputElement>(null);
  const onFile = async (file: File) => {
    const { rows, errors } = importRows(await file.text());
    if (!rows.length) return toast(errors[0] ?? 'Rien à importer.', 'warn');
    let added: string[] = [];
    await updateStore((cur) => {
      const sources = [...cur.sources];
      const items = rows.map((r) => {
        let src = sources.find((x) => x.type === 'manual' && x.name.toLowerCase() === r.sourceName.toLowerCase());
        if (!src) {
          src = { id: uid(), name: r.sourceName, kind: r.kind, type: 'manual', reliability: r.kind === 'news' ? 0.6 : 0.35, verified: false, enabled: true };
          sources.push(src);
        }
        return { ...r.item, id: hashId(`${src.id}|${r.item.url ?? `${r.item.title}|${r.item.publishedAt}`}`), sourceId: src.id, prices: r.prices };
      });
      const res = addItems({ ...cur, sources }, items.map(({ prices: _p, ...x }) => x));
      const priced = new Map(items.filter((x) => x.prices).map((x) => [x.id, x]));
      res.store.items = res.store.items.map((i) => {
        const x = priced.get(i.id);
        return x?.prices && res.added.includes(i.id) ? { ...i, p0: x.prices.p0, p0At: i.receivedAt, after: x.prices.after } : i;
      });
      added = res.added;
      return res.store;
    });
    toast(`${added.length} éléments importés${errors.length ? ` · ${errors.length} lignes ignorées` : ''}. Les prix passés sont mesurés en arrière-plan.`, 'good');
    void measureNow(60);
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="h-section">Importer un historique (CSV)</div>
          <p className="text-sm text-muted">
            Pour nourrir l’étude d’événements avec des signaux passés. Colonnes : <code>publie_le</code>, <code>recu_le</code> (facultatif), <code>source</code>, <code>texte</code>, <code>url</code>, <code>actif</code>, <code>type</code> (news / social), et si tu les as : <code>prix_reception</code>, <code>prix_1m</code>, <code>prix_5m</code>, <code>prix_1h</code>, <code>prix_24h</code>.
            Sans <code>recu_le</code>, on suppose une réception à l’heure de publication. {s.sources.length} sources connues.
          </p>
        </div>
        <button className="btn-soft" onClick={() => ref.current?.click()}><FileUp size={16} /> Choisir un fichier</button>
        <input ref={ref} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function Study({ s, d }: { s: SignalStore; d: D }) {
  const cost = (2 * (s.cfg.paper.feeBps + s.cfg.paper.slippageBps)) / 100;
  const togglePause = (type: string) => updateStore((cur) => ({ ...cur, paused: cur.paused.includes(type) ? cur.paused.filter((x) => x !== type) : [...cur.paused, type] }));
  return (
    <div className="space-y-4">
      <Card>
        <div className="h-section mb-2">Comment c’est mesuré</div>
        <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
          <li>Pour chaque type de signal passé (source · actif · sens), on regarde le prix 1 min, 5 min, 1 h et 24 h après <b>la réception</b> (le premier moment où tu pouvais agir).</li>
          <li>Rendement dans le sens du signal, <b>frais et glissement compris</b> : {cost.toFixed(2)} % par aller-retour.</li>
          <li>Un même événement repris par plusieurs sources ne compte qu’une fois. Seuls les éléments qui ont passé les garde-fous sont étudiés.</li>
          <li>« Avantage » seulement si : au moins {s.cfg.minSamples} exemples indépendants, gain moyen net positif, plus d’une fois sur deux gagnant, significatif après correction des tests multiples (taux de fausses découvertes {Math.round(s.cfg.fdr * 100)} %) et positif sur la 1re <b>et</b> la 2e moitié de l’historique.</li>
          <li>Sinon la stratégie reste <b>en observation</b> : alertes possibles, aucun ordre virtuel. Tu peux mettre en pause une stratégie active, jamais activer une stratégie sans preuve.</li>
        </ul>
      </Card>
      {!d.study.length && (
        <Empty emoji="🔬" title="Pas encore de données">
          L’étude démarre dès que des signaux ont un prix à la réception. Collecte des actualités, ajoute des posts ou importe un historique.
        </Empty>
      )}
      {d.study.map((r) => <StudyCard key={r.type} r={r} paused={s.paused.includes(r.type)} onToggle={() => togglePause(r.type)} state={strategyState(r.type, d.studyByType, s.paused)} />)}
    </div>
  );
}

function StudyCard({ r, paused, onToggle, state }: { r: StudyResult; paused: boolean; onToggle: () => void; state: 'active' | 'observation' }) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="font-semibold">{typeLabel(r.type)}</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px]">
            <Chip color={VERDICT_COLOR[r.verdict]}>{VERDICT_LABEL[r.verdict]}</Chip>
            <Chip color={state === 'active' ? 'var(--good)' : undefined}>{state === 'active' ? 'Active' : paused ? 'En pause (observation)' : 'En observation'}</Chip>
            <span className="text-muted">{r.n} exemple{r.n > 1 ? 's' : ''} indépendant{r.n > 1 ? 's' : ''}</span>
          </div>
        </div>
        {r.verdict === 'avantage' && (
          <button className="btn-ghost btn-sm" onClick={onToggle}>{paused ? <><Play size={14} /> Réactiver</> : <><Pause size={14} /> Mettre en pause</>}</button>
        )}
      </div>
      <p className="mt-2 text-sm text-muted">{r.reason}</p>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[480px] text-sm tabular-nums">
          <thead className="text-[12px] text-muted">
            <tr><th className="py-1 text-left font-normal">Horizon</th><th className="text-right font-normal">Cas</th><th className="text-right font-normal">Moyenne nette</th><th className="text-right font-normal">Médiane</th><th className="text-right font-normal">Gagnants</th><th className="text-right font-normal">q</th></tr>
          </thead>
          <tbody>
            {r.horizons.map((h) => (
              <tr key={h.h} className={clsx('border-t border-line', h.passes && 'font-semibold')}>
                <td className="py-1">{HORIZONS.find((x) => x.key === h.h)!.label}{h.h === r.best ? ' ★' : ''}</td>
                <td className="text-right">{h.n}</td>
                <td className="text-right" style={{ color: h.n ? (h.meanNet > 0 ? 'var(--good)' : 'var(--bad)') : undefined }}>{h.n ? pctS(h.meanNet, 3) : '–'}</td>
                <td className="text-right">{h.n ? pctS(h.median, 3) : '–'}</td>
                <td className="text-right">{h.n ? `${Math.round(h.hit * 100)} %` : '–'}</td>
                <td className="text-right">{h.q < 1 ? h.q.toFixed(3) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function Journal({ s, d }: { s: SignalStore; d: D }) {
  const trades = [...s.trades].sort((a, b) => b.openedAt.localeCompare(a.openedAt));
  const manual = s.items
    .filter((i) => i.manualPrices && d.analysis.get(i.id)?.status === 'signal')
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 30);
  const measured = s.items
    .filter((i) => i.p0 != null && d.analysis.get(i.id)?.status === 'signal')
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, 100);
  return (
    <div className="space-y-6">
      <Section title={`Ordres virtuels (${trades.length})`}>
        {!trades.length && <p className="text-sm text-muted">Aucun ordre virtuel : ils ne s’ouvrent que pour les stratégies actives (avantage prouvé).</p>}
        <div className="space-y-3">{trades.map((t) => <TradeRow key={t.id} t={t} item={s.items.find((i) => i.id === t.itemId)} />)}</div>
      </Section>

      {manual.length > 0 && (
        <Section title="Prix à saisir à la main">
          <p className="text-sm text-muted">Pas de flux de prix gratuit pour ces actifs (ou clé Twelve Data absente). Note les prix pour qu’ils comptent dans l’étude.</p>
          <div className="space-y-2">{manual.map((it) => <ManualPrices key={it.id} it={it} />)}</div>
        </Section>
      )}

      <Section title="Journal des signaux">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm tabular-nums">
            <thead className="text-[12px] text-muted">
              <tr>
                <th className="py-1 text-left font-normal">Signal</th><th className="text-left font-normal">Post</th><th className="text-left font-normal">Réception</th><th className="text-right font-normal">Prix réception</th>
                {HORIZONS.map((h) => <th key={h.key} className="text-right font-normal">+{h.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {measured.map((it) => {
                const a = d.analysis.get(it.id)!;
                const dir = a.sentimentLabel === 'positif' ? 1 : -1;
                return (
                  <tr key={it.id} className="border-t border-line">
                    <td className="max-w-[220px] truncate py-1" title={it.title}>{assetName(a.asset)} {dir > 0 ? '↑' : '↓'} · {it.title}</td>
                    <td>{dt(it.publishedAt)}</td>
                    <td>{dt(it.receivedAt)}</td>
                    <td className="text-right">{price(it.p0)}</td>
                    {HORIZONS.map((h) => {
                      const p = it.after[h.key];
                      const r = p != null && it.p0 ? (dir * (p - it.p0)) / it.p0 : undefined;
                      return <td key={h.key} className="text-right" title={p != null ? `Prix ${price(p)}` : 'pas encore mesuré'} style={{ color: r == null ? undefined : r > 0 ? 'var(--good)' : 'var(--bad)' }}>{r == null ? '…' : pctS(r)}</td>;
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!measured.length && <p className="text-sm text-muted">Aucun signal mesuré pour l’instant.</p>}
        </div>
        <p className="text-xs text-muted">Rendements dans le sens du signal, avant frais. Les prix suivent la première cotation après réception (marché fermé : à la réouverture).</p>
      </Section>
    </div>
  );
}

function TradeRow({ t, item }: { t: Trade; item?: StoredItem }) {
  const live = t.status === 'ouvert' ? unrealized(t) : t.pnl ?? 0;
  const [exitInput, setExitInput] = useState<string | null>(null);
  const close = async () => {
    const p = hasPriceFeed(t.asset) ? await lastPrice(t.asset).catch(() => null) : null;
    if (p && p > 0) await closeManual(t.id, p);
    else setExitInput(String(+(t.lastPrice ?? t.entry).toPrecision(6)));
  };
  const confirmExit = async () => {
    const p = Number((exitInput ?? '').replace(',', '.'));
    if (p > 0) { await closeManual(t.id, p); setExitInput(null); }
  };
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <b>{assetName(t.asset)}</b>
        <Chip color={t.side === 'long' ? 'var(--good)' : 'var(--bad)'}>{t.side === 'long' ? 'Achat virtuel' : 'Vente virtuelle'}</Chip>
        <Chip>{t.status === 'ouvert' ? 'Ouvert' : EXIT_LABEL[t.reason!]}</Chip>
        <span className="text-muted">score {t.score}</span>
        <span className="flex-1" />
        <b style={{ color: live >= 0 ? 'var(--good)' : 'var(--bad)' }}>{money(live)}{t.status === 'ouvert' ? ' (latent)' : ''}</b>
        {t.status === 'ouvert' && exitInput == null && <button className="btn-ghost btn-sm" onClick={close}>Clôturer</button>}
      </div>
      {exitInput != null && (
        <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void confirmExit(); }}>
          <span className="text-[12.5px] text-muted">Prix de sortie :</span>
          <input className="input !w-36" inputMode="decimal" value={exitInput} onChange={(e) => setExitInput(e.target.value)} aria-label={`Prix de sortie pour ${assetName(t.asset)}`} />
          <button className="btn-primary btn-sm" type="submit">Clôturer</button>
          <button className="btn-ghost btn-sm" type="button" onClick={() => setExitInput(null)}>Annuler</button>
        </form>
      )}
      <p className="mt-1 text-[12.5px] text-muted">{t.explanation}</p>
      <div className="mt-2 grid grid-cols-2 gap-x-4 gap-y-0.5 text-[12px] text-muted sm:grid-cols-4">
        <span>Heure du post : {dt(t.postedAt)}</span>
        <span>Ma réception : {dt(t.receivedAt)}</span>
        <span>Prix à la réception : {price(t.marketPrice)}</span>
        <span>Entrée (glissement inclus) : {price(t.entry)}</span>
        <span>Quantité : {price(t.qty)} ({money(t.qty * t.entry)})</span>
        <span>Stop-loss : {price(t.stop)}</span>
        <span>Sortie prévue : {dt(t.closeBy)}</span>
        <span>{t.status === 'ouvert' ? `Dernier prix : ${price(t.lastPrice)}` : `Sortie : ${price(t.exit)} le ${dt(t.exitAt)}`}</span>
        {item && HORIZONS.map((h) => <span key={h.key}>Prix +{h.label} : {price(item.after[h.key])}</span>)}
        <span>Frais : {money(t.fees)}</span>
      </div>
    </Card>
  );
}

function ManualPrices({ it }: { it: StoredItem }) {
  const [v, setV] = useState<Record<string, string>>({ p0: it.p0?.toString() ?? '', ...Object.fromEntries(HORIZONS.map((h) => [h.key, it.after[h.key]?.toString() ?? ''])) });
  const save = () => {
    const n = (x: string) => (x.trim() === '' ? undefined : Number(x.replace(',', '.')));
    const after: Partial<Record<HKey, number>> = {};
    for (const h of HORIZONS) { const x = n(v[h.key]); if (x && x > 0) after[h.key] = x; }
    const p0 = n(v.p0);
    void updateStore((cur) => ({ ...cur, items: cur.items.map((x) => (x.id === it.id ? { ...x, p0: p0 && p0 > 0 ? p0 : undefined, p0At: x.receivedAt, after } : x)) }));
    toast('Prix enregistrés.', 'good');
  };
  return (
    <Card>
      <div className="mb-2 truncate text-sm font-semibold" title={it.title}>{dt(it.receivedAt)} · {it.title}</div>
      <form className="grid grid-cols-3 gap-2 sm:grid-cols-6" onSubmit={(e) => { e.preventDefault(); save(); }}>
        <input className="input" inputMode="decimal" placeholder="Réception" value={v.p0} onChange={(e) => setV({ ...v, p0: e.target.value })} aria-label="Prix à la réception" />
        {HORIZONS.map((h) => <input key={h.key} className="input" inputMode="decimal" placeholder={`+${h.label}`} value={v[h.key]} onChange={(e) => setV({ ...v, [h.key]: e.target.value })} aria-label={`Prix ${h.label} après`} />)}
        <button className="btn-soft" type="submit">OK</button>
      </form>
    </Card>
  );
}

// ---------------------------------------------------------------------------

function NumField({ label, value, onChange, step = 'any', hint, scale = 1 }: { label: string; value: number; onChange: (v: number) => void; step?: string; hint?: string; scale?: number }) {
  return (
    <Field label={label} hint={hint}>
      <input className="input" type="number" step={step} defaultValue={+(value * scale).toFixed(6)} onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x) && x >= 0) onChange(x / scale); }} />
    </Field>
  );
}

function SettingsTab({ s }: { s: SignalStore }) {
  const [sec, setSec] = useState(getSecrets);
  const cfg = s.cfg;
  const setCfg = (patch: Partial<SignalStore['cfg']>) => updateStore((cur) => ({ ...cur, cfg: { ...cur.cfg, ...patch } }));
  const setPaper = (patch: Partial<SignalStore['cfg']['paper']>) => updateStore((cur) => ({ ...cur, cfg: { ...cur.cfg, paper: { ...cur.cfg.paper, ...patch } } }));
  const setSrc = (id: string, patch: Partial<SourceDef>) => updateStore((cur) => ({ ...cur, sources: cur.sources.map((x) => (x.id === id ? { ...x, ...patch } : x)) }));
  const askNotif = async () => {
    if (!('Notification' in window)) return toast('Notifications non disponibles ici.', 'warn');
    const p = await Notification.requestPermission();
    toast(p === 'granted' ? 'Notifications activées.' : 'Notifications refusées par le navigateur.', p === 'granted' ? 'good' : 'warn');
  };
  return (
    <div className="space-y-6">
      <Section title="Collecte et alertes">
        <Card>
          <div className="space-y-3">
            <Toggle checked={cfg.collect} onChange={(v) => setCfg({ collect: v })} label="Collecte automatique (quand l’app est ouverte)" />
            <Toggle checked={cfg.notifications} onChange={(v) => setCfg({ notifications: v })} label="Notifications système pour les alertes" />
            <Toggle checked={cfg.alertObservation} onChange={(v) => setCfg({ alertObservation: v })} label="Alerter aussi pour les stratégies en observation (sans ordre)" />
            <Toggle checked={cfg.paper.autoOpen} onChange={(v) => setPaper({ autoOpen: v })} label="Ouvrir l’ordre virtuel tout seul quand la stratégie est active" />
            <div className="grid gap-3 sm:grid-cols-3">
              <NumField label="Collecter toutes les (min)" value={cfg.intervalMin} onChange={(v) => setCfg({ intervalMin: Math.max(1, Math.round(v)) })} step="1" />
              <NumField label="Score minimum d’une alerte" value={cfg.paper.minScore} onChange={(v) => setPaper({ minScore: Math.min(100, Math.round(v)) })} step="1" />
              <Field label="Notifications"><button className="btn-soft w-full" onClick={askNotif}>Autoriser</button></Field>
            </div>
          </div>
        </Card>
      </Section>

      <Section title="Paper trading et étude">
        <Card>
          <div className="grid gap-3 sm:grid-cols-3">
            <NumField label="Capital virtuel (€)" value={cfg.paper.capital} onChange={(v) => setPaper({ capital: v })} />
            <NumField label="Risque max par ordre (%)" value={cfg.paper.riskPct} scale={100} onChange={(v) => setPaper({ riskPct: Math.min(0.05, v) })} hint="perte si le stop est touché ; plafonné à 5 %" />
            <NumField label="Taille max d’une position (%)" value={cfg.paper.maxPositionPct} scale={100} onChange={(v) => setPaper({ maxPositionPct: Math.min(1, v) })} />
            <NumField label="Stop-loss (%)" value={cfg.paper.stopPct} scale={100} onChange={(v) => setPaper({ stopPct: Math.max(0.001, v) })} />
            <NumField label="Frais par ordre (points de base)" value={cfg.paper.feeBps} onChange={(v) => setPaper({ feeBps: v })} hint="10 = 0,10 %" />
            <NumField label="Glissement (points de base)" value={cfg.paper.slippageBps} onChange={(v) => setPaper({ slippageBps: v })} />
            <NumField label="Positions ouvertes max" value={cfg.paper.maxOpen} step="1" onChange={(v) => setPaper({ maxOpen: Math.max(1, Math.round(v)) })} />
            <NumField label="Exemples minimum pour conclure" value={cfg.minSamples} step="1" onChange={(v) => setCfg({ minSamples: Math.max(20, Math.round(v)) })} hint="jamais moins de 20" />
            <NumField label="Taux de fausses découvertes (%)" value={cfg.fdr} scale={100} onChange={(v) => setCfg({ fdr: Math.min(0.1, Math.max(0.001, v)) })} hint="5 % par défaut, 10 % maximum" />
          </div>
        </Card>
      </Section>

      <Section title="Clés et relais (restent sur cet appareil)">
        <Card>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Clé NewsAPI" hint="newsapi.org, gratuite"><input className="input" type="password" value={sec.newsapiKey} onChange={(e) => { setSecret('newsapiKey', e.target.value); setSec(getSecrets()); }} /></Field>
            <Field label="Clé Twelve Data" hint="prix des actions, indices, forex"><input className="input" type="password" value={sec.twelveKey} onChange={(e) => { setSecret('twelveKey', e.target.value); setSec(getSecrets()); }} /></Field>
            <Field label="Relais CORS (facultatif)" hint="préfixe d’URL à toi, pour RSS et NewsAPI"><input className="input" value={sec.proxy} placeholder="https://mon-relais/?url=" onChange={(e) => { setSecret('proxy', e.target.value); setSec(getSecrets()); }} /></Field>
          </div>
          <p className="mt-3 text-xs text-muted">
            GDELT, Bluesky, Mastodon et les prix crypto (Binance) marchent sans clé. Beaucoup de sites (flux RSS, NewsAPI hors localhost) refusent les appels directs depuis un navigateur : il faut alors un relais.
            X/Twitter n’a pas d’accès gratuit utilisable ici : colle ses posts à la main ou importe-les en CSV.
          </p>
        </Card>
      </Section>

      <Section title={`Sources (${s.sources.length})`}>
        <AddSource />
        <div className="space-y-3">
          {s.sources.map((src) => (
            <Card key={src.id}>
              <div className="flex flex-wrap items-center gap-3">
                <Toggle checked={src.enabled} onChange={(v) => setSrc(src.id, { enabled: v })} />
                <div className="min-w-0 flex-1">
                  <div className="font-semibold">{src.name}</div>
                  <div className="truncate text-[12px] text-muted">{TYPE_LABEL[src.type]}{src.target ? ` · ${src.target}` : ''}{src.lastFetch ? ` · lu ${dt(src.lastFetch)}` : ''}</div>
                  {src.lastError && <div className="text-[12px] text-bad">{src.lastError}</div>}
                </div>
                {!['calendar', 'manual'].includes(src.id) && (
                  <button className="btn-ghost btn-sm !px-2" onClick={async () => { if (await ask(`Retirer la source ${src.name} ?`, { danger: true })) void updateStore((cur) => ({ ...cur, sources: cur.sources.filter((x) => x.id !== src.id) })); }} aria-label={`Retirer ${src.name}`}><Trash2 size={14} /></button>
                )}
              </div>
              <div className="mt-3 grid gap-3 sm:grid-cols-4">
                <Field label={`Fiabilité : ${Math.round(src.reliability * 100)}`}>
                  <input type="range" min={0} max={100} value={Math.round(src.reliability * 100)} onChange={(e) => setSrc(src.id, { reliability: Number(e.target.value) / 100 })} className="w-full" />
                </Field>
                {src.kind === 'social' && (
                  <Field label={`Influence : ${Math.round((src.influence ?? 0.3) * 100)}`}>
                    <input type="range" min={0} max={100} value={Math.round((src.influence ?? 0.3) * 100)} onChange={(e) => setSrc(src.id, { influence: Number(e.target.value) / 100 })} className="w-full" />
                  </Field>
                )}
                <Field label="Groupe pour l’étude" hint="ex. « Elon Musk » ; vide = par type de source">
                  <input className="input" defaultValue={src.group ?? ''} onBlur={(e) => setSrc(src.id, { group: e.target.value.trim() || undefined })} />
                </Field>
                <Field label="Vérifiée">
                  <Toggle checked={src.verified} onChange={(v) => setSrc(src.id, { verified: v })} label={src.verified ? 'une seule suffit' : 'à recouper'} />
                </Field>
              </div>
            </Card>
          ))}
        </div>
      </Section>
    </div>
  );
}

const TYPE_LABEL: Record<SourceType, string> = { rss: 'Flux RSS', gdelt: 'GDELT', newsapi: 'NewsAPI', bluesky: 'Bluesky', mastodon: 'Mastodon', manual: 'Saisie / import', calendar: 'Calendrier économique' };

function AddSource() {
  const [f, setF] = useState<{ type: SourceType; name: string; target: string }>({ type: 'bluesky', name: '', target: '' });
  const HINT: Partial<Record<SourceType, string>> = { rss: 'https://… (adresse du flux)', gdelt: 'requête, ex. nvidia sourcelang:english', newsapi: 'requête, ex. nvidia OR "nvda"', bluesky: 'compte, ex. nom.bsky.social', mastodon: 'compte, ex. nom@mastodon.social', manual: 'nom du compte ou du média' };
  const add = () => {
    if (!f.name.trim() && !f.target.trim()) return;
    const kind: SourceKind = f.type === 'bluesky' || f.type === 'mastodon' ? 'social' : 'news';
    const src: SourceDef = {
      id: uid(), name: f.name.trim() || f.target.trim(), kind, type: f.type, target: f.target.trim() || undefined,
      reliability: kind === 'social' ? 0.35 : 0.6, verified: false, influence: kind === 'social' ? 0.5 : undefined, enabled: true,
    };
    void updateStore((cur) => ({ ...cur, sources: [...cur.sources, src] }));
    setF({ ...f, name: '', target: '' });
  };
  return (
    <Card>
      <form className="grid gap-2 sm:grid-cols-[auto_1fr_1.4fr_auto]" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <select className="input" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as SourceType })} aria-label="Type de source">
          {(['bluesky', 'mastodon', 'rss', 'gdelt', 'newsapi', 'manual'] as SourceType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
        </select>
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nom" aria-label="Nom" />
        <input className="input" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })} placeholder={HINT[f.type]} aria-label="Adresse, requête ou compte" />
        <button className="btn-primary" type="submit"><Plus size={16} /> Source</button>
      </form>
    </Card>
  );
}
