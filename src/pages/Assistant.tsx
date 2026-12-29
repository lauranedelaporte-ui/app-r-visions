import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from 'date-fns';
import clsx from 'clsx';
import { Copy, Download, Send, Square, Sparkles, Trash2, CalendarPlus, Share2 } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { Card, Empty, PageHeader, Section, Segmented, Toggle, Chip } from '@/ui/kit';
import { GoalSelect } from '@/components/pickers';
import { analyze, analyzeSubtree, subtreeReportText, type Insight } from '@/domain/insights';
import { claudeReport } from '@/lib/export';
import { askClaude, askClaudeHosted, HostUnavailableError, type ChatMsg } from '@/lib/ai';
import { embedded, useCapability, type SampleFn } from '@/lib/host';
import { readSharedReportDate, shareReportWithClaude, unshareReportWithClaude } from '@/lib/cloud';
import { addSuggestedTasks } from '@/db/actions';
import { dayKey, downloadFile, fmt, minutesLabel } from '@/lib/util';
import { toast } from '@/lib/events';

const SEV: Record<Insight['severity'], { cls: string; emoji: string }> = {
  warn: { cls: 'border-warn/50 bg-warn/5', emoji: '💡' },
  info: { cls: 'border-line', emoji: '🔎' },
  good: { cls: 'border-good/50 bg-good/5', emoji: '🌟' },
};

const SUGGESTIONS = [
  'Fais-moi un bilan bienveillant de ma semaine.',
  'Quels objectifs ai-je négligés, et par quoi commencer ?',
  'Propose-moi un planning réaliste pour la semaine prochaine.',
  'Mes objectifs sont-ils trop ambitieux par rapport à mon temps disponible ?',
];

function Chat() {
  const { d, graph } = useLife();
  const [msgs, setMsgs] = useState<ChatMsg[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [withJournal, setWithJournal] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const key = d.settings.ai.apiKey;
  const sample = useCapability<SampleFn>('sample');
  const [hostOff, setHostOff] = useState(false);
  const engine: 'claude.ai' | 'api' | null = sample && !hostOff ? 'claude.ai' : key ? 'api' : null;
  if (sample === undefined && embedded) return <div className="py-6 text-center text-sm text-muted">Connexion à Claude…</div>;
  if (!engine) {
    return (
      <Empty emoji="🔑" title="Assistant IA non configuré" action={!embedded && <Link to="/reglages" className="btn-primary">Ajouter ma clé API</Link>}>
        {embedded
          ? 'Claude n’est pas disponible dans cet affichage (autorisation refusée ou compte non connecté). Les analyses ci-dessus fonctionnent sans IA, et tu peux copier le rapport pour le coller dans une conversation.'
          : 'Les analyses ci-dessus fonctionnent sans IA. Pour discuter avec Claude à partir de tes données : ouvre Life OS comme artefact dans claude.ai (aucune clé nécessaire), ou ajoute une clé API Anthropic (console.anthropic.com) dans les réglages — elle reste sur ton appareil.'}
      </Empty>
    );
  }
  const send = async (text: string) => {
    if (!text.trim() || busy) return;
    setErr(null);
    const next: ChatMsg[] = [...msgs, { role: 'user', content: text.trim() }];
    setMsgs([...next, { role: 'assistant', content: '' }]);
    setInput('');
    setBusy(true);
    abort.current = new AbortController();
    const show = (full: string) => setMsgs((m) => [...m.slice(0, -1), { role: 'assistant', content: full }]);
    try {
      const report = claudeReport(d, graph, { days: 30, includeJournal: withJournal });
      let res;
      if (engine === 'claude.ai') {
        res = await askClaudeHosted({ sample: sample!, report, messages: next, signal: abort.current.signal, onFull: show });
      } else {
        let full = '';
        res = await askClaude({
          apiKey: key,
          model: d.settings.ai.model,
          report,
          messages: next,
          signal: abort.current.signal,
          onText: (t) => show((full += t)),
        });
      }
      setMsgs((m) => [...m.slice(0, -1), { role: 'assistant', content: res.text || m[m.length - 1].content }]);
    } catch (e) {
      if (e instanceof HostUnavailableError) setHostOff(true);
      setErr((e as Error).message);
      setMsgs((m) => (m[m.length - 1]?.content ? m : m.slice(0, -1)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted">
        <Toggle checked={withJournal} onChange={setWithJournal} label="Inclure mon journal (30 j)" />
        <span>Envoyé : ton arbre d’objectifs, tâches, temps, habitudes et finances des 30 derniers jours — rien d’autre.</span>
        {msgs.length > 0 && <button className="btn-ghost btn-sm ml-auto" onClick={() => setMsgs([])}><Trash2 size={14} /> Effacer</button>}
      </div>
      <div className="space-y-3">
        {msgs.map((m, i) => (
          <div key={i} className={clsx('max-w-[90%] whitespace-pre-wrap rounded-3xl px-4 py-3 text-sm leading-relaxed', m.role === 'user' ? 'ml-auto bg-accent text-white' : 'bg-soft')}>
            {m.content || (busy && i === msgs.length - 1 ? <span className="animate-pulse">Claude réfléchit…</span> : '')}
          </div>
        ))}
      </div>
      {!msgs.length && <div className="flex flex-wrap gap-2">{SUGGESTIONS.map((s) => <button key={s} className="btn-soft btn-sm" onClick={() => send(s)}>{s}</button>)}</div>}
      {err && <div className="rounded-2xl bg-bad/10 p-3 text-sm font-bold text-bad">{err}</div>}
      <div className="flex gap-2">
        <textarea className="input min-h-12 flex-1" rows={1} value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(input); } }} placeholder="Pose ta question…" />
        {busy ? <button className="btn-soft" onClick={() => abort.current?.abort()}><Square size={16} /></button> : <button className="btn-primary" onClick={() => send(input)}><Send size={16} /></button>}
      </div>
      <p className="text-[11px] text-muted">
        {engine === 'claude.ai'
          ? 'Claude répond via ton compte claude.ai (aucune clé API). La première question te demande d’autoriser Life OS à utiliser Claude.'
          : `Modèle : ${d.settings.ai.model}. Le repli automatique côté serveur est activé : si ce modèle décline une demande, l’API peut la confier à un modèle de secours.`}
      </p>
    </div>
  );
}

export default function Assistant() {
  const { d, graph } = useLife();
  const insights = useMemo(() => analyze(d, graph), [d, graph]);
  const roots = d.goals.filter((g) => !g.suggested && g.status === 'active' && (graph.children.get(g.id) ?? []).length > 0);
  const [rootId, setRootId] = useState<string | undefined>(roots.find((g) => g.level === 'year')?.id ?? roots[0]?.id);
  const [days, setDays] = useState(30);
  const report = useMemo(() => (rootId ? analyzeSubtree(d, graph, rootId, days) : null), [d, graph, rootId, days]);
  const [expDays, setExpDays] = useState('30');
  const [withJournal, setWithJournal] = useState(false);
  const md = useMemo(() => claudeReport(d, graph, { days: +expDays, includeJournal: withJournal }), [d, graph, expDays, withJournal]);
  const hostDb = !!useCapability('db');
  const [shared, setShared] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  useEffect(() => {
    if (hostDb) readSharedReportDate().then((x) => setShared(x || null));
  }, [hostDb]);

  const planRecommendations = async () => {
    if (!report) return;
    // Les recommandations « objectif » deviennent des tâches proposées (à accepter/refuser) ;
    // les tâches existantes ne sont pas modifiées sans confirmation : elles se planifient depuis l'agenda.
    const goalsRec = report.recommendations.filter((l) => l.type === 'goal');
    const items = goalsRec.map((l, i) => ({ title: `Travailler : ${l.title}`, goalId: l.id, plannedDate: dayKey(addDays(new Date(), 1 + Math.floor((i * 6) / Math.max(1, goalsRec.length)))), estimateMin: 45 }));
    if (!items.length) return toast('Les recommandations sont déjà des tâches : utilise « Planifier pour moi » dans l’agenda.', 'info');
    await addSuggestedTasks(items);
    toast(`${items.length} tâches proposées sur les 7 prochains jours. Accepte ou refuse-les dans l’objectif.`, 'good');
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Assistant" emoji="🤖" subtitle="Des analyses calculées à partir de tes vraies données. Aucune information inventée." />

      <Card>
        <Section title="Ce que je remarque">
          {insights.length ? (
            <div className="grid gap-3 md:grid-cols-2">
              {insights.map((i) => (
                <div key={i.id} className={clsx('rounded-3xl border-2 p-4', SEV[i.severity].cls)}>
                  <div className="t-name font-black">{SEV[i.severity].emoji} {i.title}</div>
                  <div className="mt-1 text-sm text-muted">{i.detail}</div>
                  {i.suggestion && <div className="mt-2 text-sm font-semibold">👉 {i.suggestion}</div>}
                  {i.to && <Link to={i.to} className="mt-2 inline-block text-sm font-bold text-accent">Y aller →</Link>}
                </div>
              ))}
            </div>
          ) : <p className="text-sm text-muted">Pas encore assez de données pour des observations fiables. Utilise le chronomètre et l’agenda quelques jours.</p>}
        </Section>
      </Card>

      <Card>
        <Section title="🔬 Analyse d’un objectif en détail">
          <p className="-mt-1 mb-3 text-sm text-muted">Ex. « Analyse mes révisions de BTS des 30 derniers jours » : ce que tu as travaillé, jamais touché, le moins travaillé, et quoi réviser en priorité.</p>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <GoalSelect value={rootId} onChange={setRootId} placeholder="— Choisir un objectif —" />
            <Segmented value={String(days)} onChange={(v) => setDays(+v)} options={[7, 14, 30, 90].map((x) => ({ value: String(x), label: `${x} j` }))} />
          </div>
          {report && (
            <div className="mt-4 space-y-4">
              <div className="text-sm">Temps total sur la période : <b>{minutesLabel(report.totalMin)}</b></div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-1 text-sm font-black text-good">✅ Travaillé ({report.worked.length})</div>
                  {report.worked.slice(0, 8).map((l) => <div key={l.id} className="flex justify-between gap-2 text-sm"><span className="truncate">{l.title}</span><span className="shrink-0 font-bold text-muted">{minutesLabel(l.minutes)}</span></div>)}
                  {!report.worked.length && <p className="text-sm text-muted">Rien sur la période.</p>}
                </div>
                <div>
                  <div className="mb-1 text-sm font-black text-warn">⏸️ Jamais travaillé ({report.untouched.length})</div>
                  {report.untouched.slice(0, 8).map((l) => <div key={l.id} className="flex justify-between gap-2 text-sm"><span className="truncate">{l.title}</span>{l.dueDate && <span className="shrink-0 text-xs text-muted">éch. {fmt(l.dueDate, 'd MMM')}</span>}</div>)}
                </div>
              </div>
              <div className="rounded-3xl bg-accent/10 p-4">
                <div className="t-name font-black text-accent">🎯 À réviser en priorité la semaine prochaine</div>
                <ol className="mt-1 list-inside list-decimal text-sm">{report.recommendations.map((l) => <li key={l.id}><b>{l.title}</b>{l.path && <span className="text-muted"> · {l.path}</span>}{l.minutes ? <span className="text-muted"> ({minutesLabel(l.minutes)})</span> : <Chip className="ml-1">jamais</Chip>}</li>)}</ol>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button className="btn-primary btn-sm" disabled={!report.recommendations.length} onClick={planRecommendations}><CalendarPlus size={14} /> Proposer un planning</button>
                  <button className="btn-soft btn-sm" onClick={async () => { await navigator.clipboard.writeText(subtreeReportText(report)); toast('Analyse copiée', 'good'); }}><Copy size={14} /> Copier</button>
                </div>
              </div>
            </div>
          )}
          {!roots.length && <p className="mt-3 text-sm text-muted">Crée un objectif avec des sous-objectifs ou des tâches pour l’analyser.</p>}
        </Section>
      </Card>

      <Card>
        <Section title="📤 Exporter pour Claude">
          <p className="-mt-1 mb-3 text-sm text-muted">Un rapport Markdown structuré de tes vraies données, à coller dans une conversation Claude (claude.ai) pour une analyse plus poussée.</p>
          <div className="flex flex-wrap items-center gap-3">
            <Segmented value={expDays} onChange={setExpDays} options={[{ value: '7', label: '7 j' }, { value: '30', label: '30 j' }, { value: '90', label: '90 j' }]} />
            <Toggle checked={withJournal} onChange={setWithJournal} label="Inclure le journal" />
          </div>
          <pre className="mt-3 max-h-64 overflow-auto rounded-2xl bg-soft p-3 text-xs">{md}</pre>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className="btn-primary btn-sm" onClick={async () => { try { await navigator.clipboard.writeText(md); toast('Rapport copié — colle-le dans Claude', 'good'); } catch { toast('Copie refusée par le navigateur : sélectionne le texte ci-dessus.', 'warn'); } }}><Copy size={14} /> Copier</button>
            <button className="btn-soft btn-sm" onClick={() => downloadFile(`life-os-rapport-${dayKey()}.md`, md, 'text/markdown')}><Download size={14} /> Télécharger</button>
          </div>
          {hostDb && (
            <div className="mt-4 rounded-2xl border-2 border-accent/30 p-3 text-sm">
              <div className="t-name font-black">🔗 Relier à mes conversations Claude</div>
              <p className="mt-1 text-muted">
                Enregistre ce rapport dans l’artefact pour que Claude puisse le lire quand tu lui demandes, dans n’importe quelle conversation (« lis mon rapport Life OS »). Il est privé : seul ton compte y a accès. Il n’est mis à jour que quand tu cliques.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button className="btn-primary btn-sm" disabled={sharing} onClick={async () => { setSharing(true); try { await shareReportWithClaude(md); setShared(new Date().toISOString()); toast('Rapport enregistré pour Claude ✓', 'good'); } catch (e) { toast(`Enregistrement impossible : ${(e as { message?: string }).message ?? e}`, 'warn'); } finally { setSharing(false); } }}>
                  <Share2 size={14} /> {shared ? 'Mettre à jour le rapport' : 'Enregistrer le rapport pour Claude'}
                </button>
                {shared && <button className="btn-ghost btn-sm" onClick={async () => { await unshareReportWithClaude(); setShared(null); toast('Rapport retiré'); }}>Retirer</button>}
                {shared && <span className="text-xs text-muted">Dernière mise à jour : {fmt(shared, 'd MMM HH:mm')}</span>}
              </div>
            </div>
          )}
        </Section>
      </Card>

      <Card>
        <Section title={<span className="flex items-center gap-2"><Sparkles size={18} className="text-accent" /> Discuter avec Claude <Chip>optionnel</Chip></span>}>
          <Chat />
        </Section>
      </Card>
    </div>
  );
}
