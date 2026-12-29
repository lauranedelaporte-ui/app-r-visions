import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { addDays, addMonths, addWeeks, addYears, endOfDay, startOfDay } from 'date-fns';
import { ChevronLeft, ChevronRight, Copy, CalendarArrowUp } from 'lucide-react';
import clsx from 'clsx';
import { useLife } from '@/db/hooks';
import type { ReviewKind, Task } from '@/db/types';
import { Card, Chip, PageHeader, Section, Segmented, Stat } from '@/ui/kit';
import { comparePlanReal, minutesOf, type CompareStatus } from '@/domain/time';
import { monthKey, monthRange, weekKey, weekRange, yearRange, type Range } from '@/domain/periods';
import { postponeTask, saveReview } from '@/db/actions';
import { weekSummary } from '@/domain/insights';
import { dayKey, fmt, minutesLabel, pct, sum } from '@/lib/util';
import { toast } from '@/lib/events';
import { STATUS_LABEL } from '@/domain/constants';

const QUESTIONS: Record<ReviewKind, { key: string; q: string }[]> = {
  daily: [
    { key: 'wins', q: 'Qu’est-ce qui s’est bien passé aujourd’hui ?' },
    { key: 'hard', q: 'Qu’est-ce qui a été difficile ?' },
    { key: 'learned', q: 'Qu’ai-je appris ?' },
    { key: 'tomorrow', q: 'Ma priorité n°1 pour demain' },
  ],
  weekly: [
    { key: 'proud', q: 'De quoi suis-je fière cette semaine ?' },
    { key: 'energy', q: 'Qu’est-ce qui m’a donné / pris de l’énergie ?' },
    { key: 'gap', q: 'Pourquoi le réel a-t-il différé du prévu ? (sans jugement)' },
    { key: 'adjust', q: 'Que vais-je ajuster la semaine prochaine ?' },
    { key: 'focus', q: 'Mes 3 priorités de la semaine prochaine' },
  ],
  monthly: [
    { key: 'highlights', q: 'Les moments forts du mois' },
    { key: 'progress', q: 'Où ai-je le plus progressé ?' },
    { key: 'drop', q: 'Que puis-je arrêter ou simplifier ?' },
    { key: 'intention', q: 'Mon intention pour le mois prochain' },
  ],
  annual: [
    { key: 'proud', q: 'Ce dont je suis le plus fière cette année' },
    { key: 'changed', q: 'Comment ai-je changé ?' },
    { key: 'evolved', q: 'Quels objectifs ont évolué, et pourquoi ?' },
    { key: 'let-go', q: 'Ce que j’ai choisi de laisser partir' },
    { key: 'next', q: 'La personne que je veux devenir l’an prochain' },
  ],
};

const STATUS_UI: Record<CompareStatus, { label: string; emoji: string; color: string }> = {
  done: { label: 'Réalisé', emoji: '✅', color: '#22c55e' },
  exceeded: { label: 'Dépassé', emoji: '🚀', color: '#7c5cff' },
  partial: { label: 'Partiellement réalisé', emoji: '🌓', color: '#f59e0b' },
  missed: { label: 'Non réalisé', emoji: '⏸️', color: '#94a3b8' },
  unplanned: { label: 'Non planifié', emoji: '✨', color: '#06b6d4' },
  upcoming: { label: 'À venir', emoji: '⏳', color: '#a78bfa' },
  ongoing: { label: 'En cours, dans les temps', emoji: '🟢', color: '#22c55e' },
};

function rangeOf(kind: ReviewKind, anchor: Date): Range {
  if (kind === 'daily') return { start: startOfDay(anchor), end: endOfDay(anchor) };
  if (kind === 'weekly') return weekRange(anchor);
  if (kind === 'monthly') return monthRange(anchor);
  return yearRange(anchor);
}
function keyOf(kind: ReviewKind, anchor: Date) {
  if (kind === 'daily') return dayKey(anchor);
  if (kind === 'weekly') return weekKey(anchor);
  if (kind === 'monthly') return monthKey(anchor);
  return String(anchor.getFullYear());
}
function shift(kind: ReviewKind, d: Date, n: number) {
  if (kind === 'daily') return addDays(d, n);
  if (kind === 'weekly') return addWeeks(d, n);
  if (kind === 'monthly') return addMonths(d, n);
  return addYears(d, n);
}
function title(kind: ReviewKind, r: Range) {
  if (kind === 'daily') return fmt(r.start, 'EEEE d MMMM yyyy');
  if (kind === 'weekly') return `Semaine du ${fmt(r.start, 'd MMM')} au ${fmt(r.end, 'd MMM yyyy')}`;
  if (kind === 'monthly') return fmt(r.start, 'MMMM yyyy');
  return fmt(r.start, 'yyyy');
}

export default function Reviews() {
  const { d, graph } = useLife();
  const [params, setParams] = useSearchParams();
  const kind = (params.get('k') as ReviewKind) || 'weekly';
  const [anchor, setAnchor] = useState(new Date());
  const r = rangeOf(kind, anchor);
  const key = keyOf(kind, anchor);
  const existing = d.reviews.find((x) => x.id === `${kind}:${key}`);
  const [answers, setAnswers] = useState<Record<string, string>>(existing?.answers ?? {});
  useEffect(() => setAnswers(existing?.answers ?? {}), [existing?.id, existing?.updatedAt]); // eslint-disable-line react-hooks/exhaustive-deps

  const inR = (iso: string) => new Date(iso) >= r.start && new Date(iso) <= r.end;
  const sessions = d.sessions.filter((s) => inR(s.start));
  const blocks = d.blocks.filter((b) => inR(b.start));
  const now = new Date();
  const rows = useMemo(() => comparePlanReal(blocks, sessions, graph, now), [blocks, sessions, graph]); // eslint-disable-line react-hooks/exhaustive-deps
  const done = d.tasks.filter((t) => t.completedAt && inR(t.completedAt));
  const missedTasks = d.tasks.filter((t) => (t.status === 'todo' || t.status === 'doing') && !t.suggested && t.plannedDate && t.plannedDate >= dayKey(r.start) && t.plannedDate <= dayKey(r.end) && t.plannedDate < dayKey(now));
  const realMin = sum(sessions, (s) => s.durationSec / 60);
  const planMin = sum(blocks, minutesOf);
  const habitVotes = d.habitLogs.filter((l) => l.date >= dayKey(r.start) && l.date <= dayKey(r.end)).length;
  const goalsChanged = d.history.filter((h) => h.entityType === 'goal' && h.type === 'status' && inR(h.at));
  const groups = (['done', 'exceeded', 'ongoing', 'partial', 'missed', 'unplanned', 'upcoming'] as CompareStatus[]).map((s) => ({ s, rows: rows.filter((x) => x.status === s) })).filter((g) => g.rows.length);
  const tomorrow = dayKey(addDays(now, 1));
  const nextMonday = dayKey(weekRange(addWeeks(now, 1)).start);

  const postponeAll = async (ts: Task[], date: string) => {
    for (const t of ts) await postponeTask(t.id, date);
    toast(`${ts.length} tâche(s) reportée(s) au ${fmt(date, 'EEEE d MMMM')}. Aucune culpabilité : on réajuste.`, 'good');
  };

  return (
    <div className="space-y-5">
      <PageHeader title="Bilans" emoji="🧭" subtitle="Regarder ce qui s’est passé, avec bienveillance, puis réajuster." />
      <Segmented value={kind} onChange={(k) => { setParams({ k }); setAnchor(new Date()); }} options={[{ value: 'daily', label: 'Jour' }, { value: 'weekly', label: 'Semaine' }, { value: 'monthly', label: 'Mois' }, { value: 'annual', label: 'Année' }]} />
      <div className="flex items-center justify-between gap-2">
        <button className="btn-soft btn-sm" onClick={() => setAnchor(shift(kind, anchor, -1))}><ChevronLeft size={16} /></button>
        <div className="t-name text-center font-black capitalize">{title(kind, r)} {existing && <Chip color="#22c55e">fait</Chip>}</div>
        <button className="btn-soft btn-sm" disabled={r.end >= now} onClick={() => setAnchor(shift(kind, anchor, 1))}><ChevronRight size={16} /></button>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat emoji="⏱️" label="Temps réel" value={minutesLabel(realMin)} sub={`prévu : ${minutesLabel(planMin)}`} />
        <Stat emoji="🎯" label="Réel / prévu" value={planMin ? pct(realMin / planMin) : '—'} />
        <Stat emoji="✅" label="Tâches terminées" value={done.length} />
        <Stat emoji="🔁" label="Habitudes validées" value={habitVotes} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[1.2fr_1fr]">
        <div className="space-y-5">
          <Card>
            <Section title="Prévu vs réel" action={kind === 'weekly' && <button className="btn-ghost btn-sm" onClick={async () => { await navigator.clipboard.writeText(weekSummary(d, graph, r.start, r.end)); toast('Résumé copié', 'good'); }}><Copy size={14} /> Copier</button>}>
              {groups.length ? (
                <div className="space-y-3">
                  {groups.map((g) => (
                    <div key={g.s}>
                      <div className="mb-1 text-sm font-black" style={{ color: STATUS_UI[g.s].color }}>{STATUS_UI[g.s].emoji} {STATUS_UI[g.s].label} ({g.rows.length})</div>
                      {g.rows.map((x) => (
                        <div key={x.key} className="flex justify-between gap-2 rounded-xl px-2 py-1 text-sm odd:bg-soft">
                          <span className="truncate font-semibold">{x.label}</span>
                          <span className="shrink-0 text-muted">{minutesLabel(x.realMin)}{x.plannedMin ? ` / ${minutesLabel(x.plannedMin)}` : ''}</span>
                        </div>
                      ))}
                    </div>
                  ))}
                  <p className="text-xs text-muted">Une activité réelle différente n’« efface » jamais ce qui était prévu : elle apparaît en « non planifié », et la tâche prévue reste visible pour être reportée.</p>
                </div>
              ) : <p className="text-sm text-muted">Rien de prévu ni de chronométré sur cette période.</p>}
            </Section>
          </Card>

          {missedTasks.length > 0 && (
            <Card>
              <Section title={`⏸️ Prévu mais pas fait (${missedTasks.length})`}>
                <p className="mb-2 text-sm text-muted">C’est normal, la vie bouge. Reporte en un clic :</p>
                <div className="mb-3 flex flex-wrap gap-2">
                  <button className="btn-primary btn-sm" onClick={() => postponeAll(missedTasks, tomorrow)}><CalendarArrowUp size={14} /> Tout à demain</button>
                  <button className="btn-soft btn-sm" onClick={() => postponeAll(missedTasks, nextMonday)}>Tout à lundi prochain</button>
                  <Link to="/agenda?plan=1" className="btn-soft btn-sm">Replanifier intelligemment</Link>
                </div>
                {missedTasks.map((t) => (
                  <div key={t.id} className="flex items-center gap-2 border-t border-line py-2 text-sm">
                    <span className="flex-1 truncate font-semibold">{t.title}{t.postponedCount > 2 && <span className="ml-1 text-xs text-warn">(reportée {t.postponedCount}×, à découper ?)</span>}</span>
                    <button className="btn-ghost btn-sm" onClick={() => postponeAll([t], tomorrow)}>Demain</button>
                    <button className="btn-ghost btn-sm" onClick={() => postponeAll([t], nextMonday)}>Lundi</button>
                  </div>
                ))}
              </Section>
            </Card>
          )}

          {(done.length > 0 || goalsChanged.length > 0) && (
            <Card>
              <Section title="🌟 Ce que j’ai accompli">
                <ul className="space-y-1 text-sm">
                  {done.map((t) => <li key={t.id}>✅ {t.title}</li>)}
                  {goalsChanged.map((h) => <li key={h.id}>🎯 {h.entityTitle} — {h.summary}{h.reason ? ` (« ${h.reason} »)` : ''}</li>)}
                </ul>
              </Section>
            </Card>
          )}
          {kind === 'annual' && (
            <Card>
              <Section title="Objectifs de l’année">
                {d.goals.filter((g) => !g.suggested && (g.level === 'year' || g.level === '5y' || g.level === '10y')).map((g) => (
                  <Link key={g.id} to={`/objectifs/${g.id}`} className="flex justify-between py-1 text-sm"><span className="truncate font-semibold">{g.title}</span><Chip>{STATUS_LABEL[g.status]}</Chip></Link>
                ))}
                <Link to="/evolution" className="mt-2 inline-block text-sm font-bold text-accent">Voir mon évolution →</Link>
              </Section>
            </Card>
          )}
        </div>

        <Card className="h-fit">
          <Section title="✍️ Mes réponses">
            <div className="space-y-4">
              {QUESTIONS[kind].map((q) => (
                <label key={q.key} className="block">
                  <span className="label">{q.q}</span>
                  <textarea className="input min-h-20" value={answers[q.key] ?? ''} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value })} />
                </label>
              ))}
              <button
                className={clsx('w-full', existing ? 'btn-soft' : 'btn-primary')}
                onClick={async () => { await saveReview(kind, key, answers); toast(existing ? 'Bilan mis à jour' : 'Bilan enregistré 🌟', 'good'); }}
              >
                {existing ? 'Mettre à jour' : 'Enregistrer le bilan'}
              </button>
            </div>
          </Section>
        </Card>
      </div>
    </div>
  );
}
