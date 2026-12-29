import { progressText } from '@/domain/progress';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from 'date-fns';
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from 'recharts';
import { useLife } from '@/db/hooks';
import { Card, PageHeader, ProgressBar, Section, Segmented, Stat, Empty } from '@/ui/kit';
import { HBar, Heatmap } from '@/components/charts';
import { comparePlanReal, minutesByCategory, minutesByDay, minutesByRootGoal, minutesOf } from '@/domain/time';
import { activeDays } from '@/domain/gamification';
import { habitStats } from '@/domain/habits';
import { LEVEL_SHORT } from '@/domain/constants';
import { dayKey, fmt, minutesLabel, pct, sum } from '@/lib/util';
import { projectMinutes } from '@/domain/projects';

const RANGES = { '7': 7, '30': 30, '90': 90, '365': 365 } as const;
type R = keyof typeof RANGES;

const tooltipStyle = { background: 'var(--card)', border: '2px solid var(--line)', borderRadius: 16, fontWeight: 700, color: 'var(--ink)' };

export default function Stats() {
  const { d, graph, progress } = useLife();
  const [range, setRange] = useState<R>('30');
  const days = RANGES[range];
  const now = new Date();
  const since = addDays(now, -(days - 1));
  const sinceK = dayKey(since);
  const sessions = useMemo(() => d.sessions.filter((s) => dayKey(new Date(s.start)) >= sinceK), [d.sessions, sinceK]);
  const blocks = useMemo(() => d.blocks.filter((b) => dayKey(new Date(b.start)) >= sinceK && new Date(b.end) <= now), [d.blocks, sinceK, now]);
  const totalMin = sum(sessions, (s) => s.durationSec / 60);
  const plannedMin = sum(blocks, minutesOf);
  const byDay = minutesByDay(sessions);
  const active = activeDays(d);
  const activeInRange = [...active].filter((k) => k >= sinceK && k <= dayKey(now)).length;
  const tasksDone = d.tasks.filter((t) => t.completedAt && dayKey(new Date(t.completedAt)) >= sinceK);
  const cats = minutesByCategory(sessions, graph, d.categories);
  const roots = minutesByRootGoal(sessions, graph);
  const unattributed = sum(sessions.filter((s) => !s.taskId && !s.goalId && !s.categoryId && !s.habitId && !s.projectId), (s) => s.durationSec / 60);
  const work = sum(cats.filter((c) => c.kind === 'work'), (c) => c.min);
  const perso = sum(cats.filter((c) => c.kind === 'personal'), (c) => c.min);
  const rows = comparePlanReal(blocks, sessions, graph, now);
  const restDays = new Set(d.dayMarks.filter((m) => m.rest).map((m) => m.id));

  const daily = Array.from({ length: Math.min(days, 90) }, (_, i) => {
    const k = dayKey(addDays(now, -(Math.min(days, 90) - 1 - i)));
    const planned = sum(d.blocks.filter((b) => dayKey(new Date(b.start)) === k), minutesOf);
    return { k, label: fmt(k, days <= 7 ? 'EEE' : 'd/MM'), réel: Math.round(byDay.get(k) ?? 0), prévu: Math.round(planned) };
  });
  // Agrégation hebdomadaire pour 365 jours
  const weekly = useMemo(() => {
    if (days < 365) return [];
    const out: { label: string; heures: number }[] = [];
    for (let w = 51; w >= 0; w--) {
      const end = addDays(now, -w * 7);
      const start = addDays(end, -6);
      const m = sum(d.sessions.filter((s) => new Date(s.start) >= start && new Date(s.start) <= end), (s) => s.durationSec / 60);
      out.push({ label: fmt(start, 'd/MM'), heures: Math.round((m / 60) * 10) / 10 });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days, d.sessions]);

  const moods = d.journal.filter((j) => j.kind === 'checkin' && j.date >= sinceK).sort((a, b) => a.date.localeCompare(b.date)).map((j) => ({ label: fmt(j.date, 'd/MM'), humeur: j.mood, énergie: j.energy }));
  const goals = d.goals.filter((g) => g.status === 'active' && !g.suggested && ['10y', '5y', 'year', 'quarter', 'month'].includes(g.level)).sort((a, b) => (['10y', '5y', 'year', 'quarter', 'month'].indexOf(a.level) - ['10y', '5y', 'year', 'quarter', 'month'].indexOf(b.level)));
  const projects = d.projects.filter((p) => p.status !== 'archived').map((p) => ({ p, min: projectMinutes(p, d.tasks, sessions) })).filter((x) => x.min > 0).sort((a, b) => b.min - a.min);
  const maxCat = Math.max(1, ...cats.map((c) => c.min));
  const maxRoot = Math.max(1, ...roots.map((c) => c.min));
  const allHeat = useMemo(() => minutesByDay(d.sessions), [d.sessions]);

  return (
    <div className="space-y-5">
      <PageHeader title="Statistiques" emoji="📊" subtitle="Uniquement tes données réelles. Rien n’est estimé ni inventé." />
      <Segmented value={range} onChange={setRange} options={[{ value: '7', label: '7 j' }, { value: '30', label: '30 j' }, { value: '90', label: '3 mois' }, { value: '365', label: '1 an' }]} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat emoji="⏱️" label="Temps chronométré" value={minutesLabel(totalMin)} sub={`${sessions.length} sessions · ${minutesLabel(totalMin / Math.max(1, activeInRange))}/jour actif`} />
        <Stat emoji="🗓️" label="Prévu vs réel" value={plannedMin ? pct(totalMin / plannedMin) : '—'} sub={`prévu ${minutesLabel(plannedMin)}`} />
        <Stat emoji="✅" label="Tâches terminées" value={tasksDone.length} sub={`${d.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && !t.suggested).length} ouvertes`} />
        <Stat emoji="🔥" label="Jours actifs" value={`${activeInRange}/${days}`} sub="repos déclarés inclus" />
      </div>

      {!d.sessions.length && !d.tasks.length ? (
        <Empty emoji="📊" title="Pas encore de données">Lance le chronomètre ou termine une tâche : les graphiques se rempliront avec tes vraies activités.</Empty>
      ) : (
        <>
          <Card>
            <Section title={days >= 365 ? 'Heures par semaine' : 'Prévu et réel par jour (minutes)'}>
              <div className="h-64">
                <ResponsiveContainer>
                  {days >= 365 ? (
                    <BarChart data={weekly}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} interval={5} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={30} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Bar dataKey="heures" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  ) : (
                    <BarChart data={daily}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} interval={days > 30 ? 6 : days > 7 ? 2 : 0} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={36} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend />
                      <Bar dataKey="prévu" fill="var(--line)" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="réel" fill="var(--accent)" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  )}
                </ResponsiveContainer>
              </div>
            </Section>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <Section title="Par catégorie">
                {cats.length ? (
                  <div className="grid items-center gap-4 sm:grid-cols-[160px_1fr]">
                    <div className="h-40">
                      <ResponsiveContainer>
                        <PieChart>
                          <Pie data={cats} dataKey="min" nameKey="name" innerRadius={40} outerRadius={70} paddingAngle={2}>
                            {cats.map((c) => <Cell key={c.id} fill={c.color} />)}
                          </Pie>
                          <Tooltip contentStyle={tooltipStyle} formatter={(v) => minutesLabel(Number(v))} />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-2">{cats.map((c) => <HBar key={c.id} label={c.name} value={c.min} max={maxCat} color={c.color} />)}</div>
                  </div>
                ) : <p className="text-sm text-muted">Aucune session sur la période.</p>}
                {(work > 0 || perso > 0) && (
                  <div className="mt-3 rounded-2xl bg-soft p-3 text-sm">
                    <b>Équilibre :</b> travail/études {minutesLabel(work)} ({pct(work / Math.max(1, work + perso))}) · vie perso {minutesLabel(perso)} ({pct(perso / Math.max(1, work + perso))})
                  </div>
                )}
                {unattributed > 0 && <p className="mt-2 text-xs text-muted">{minutesLabel(unattributed)} de sessions non attribuées : rattache-les depuis l’historique du chronomètre pour des statistiques plus justes.</p>}
              </Section>
            </Card>
            <Card>
              <Section title="Vers quels grands objectifs va mon temps ?">
                <div className="space-y-2">{roots.length ? roots.map((r) => <HBar key={r.id} label={r.name} value={r.min} max={maxRoot} color={r.color} />) : <p className="text-sm text-muted">Aucune session.</p>}</div>
              </Section>
              {projects.length > 0 && (
                <Section title="Par projet" className="mt-4">
                  <div className="space-y-2">{projects.map(({ p, min }) => <HBar key={p.id} label={`${p.emoji ?? '📁'} ${p.title}`} value={min} max={projects[0].min} color={p.color} />)}</div>
                </Section>
              )}
            </Card>
          </div>

          <Card>
            <Section title="Prévu / réel par activité">
              {rows.length ? (
                <div className="space-y-2">
                  {rows.slice(0, 12).map((r) => (
                    <div key={r.key} className="grid grid-cols-[1fr_auto] items-center gap-2 text-sm">
                      <div className="min-w-0">
                        <div className="truncate font-bold">{r.label}</div>
                        <ProgressBar value={r.ratio ?? 1} height={8} color={r.status === 'unplanned' ? '#94a3b8' : undefined} />
                      </div>
                      <div className="text-right text-xs font-bold text-muted">{minutesLabel(r.realMin)}<br />/ {r.plannedMin ? minutesLabel(r.plannedMin) : 'non prévu'}</div>
                    </div>
                  ))}
                </div>
              ) : <p className="text-sm text-muted">Planifie des blocs dans l’agenda pour comparer.</p>}
            </Section>
          </Card>

          <div className="grid gap-5 lg:grid-cols-2">
            <Card>
              <Section title="Progression des objectifs" action={<Link to="/objectifs" className="text-sm font-bold text-accent">Tout voir</Link>}>
                <div className="space-y-3">
                  {goals.slice(0, 10).map((g) => {
                    const p = progress.get(g.id);
                    return (
                      <Link key={g.id} to={`/objectifs/${g.id}`} className="block">
                        <div className="flex justify-between text-sm"><span className="truncate font-bold">{LEVEL_SHORT[g.level]} · {g.title}</span><span className="t-name font-black">{progressText(p)}</span></div>
                        <ProgressBar value={p?.ratio ?? 0} color={g.color} height={8} />
                      </Link>
                    );
                  })}
                  {!goals.length && <p className="text-sm text-muted">Aucun objectif actif.</p>}
                </div>
              </Section>
            </Card>
            <Card>
              <Section title="Habitudes (12 dernières périodes)">
                <div className="space-y-2">
                  {d.habits.filter((h) => !h.archived).map((h) => {
                    const st = habitStats(h, d.habitLogs, restDays);
                    return <HBar key={h.id} label={`${h.emoji ?? '🔁'} ${h.title}`} value={st.rate} max={1} color={h.color} right={`${pct(st.rate)} · 🔥${st.current}`} />;
                  })}
                  {!d.habits.length && <p className="text-sm text-muted">Aucune habitude.</p>}
                </div>
              </Section>
            </Card>
          </div>

          {moods.length > 1 && (
            <Card>
              <Section title="Humeur & énergie (1 à 5)">
                <div className="h-48">
                  <ResponsiveContainer>
                    <LineChart data={moods}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                      <YAxis domain={[1, 5]} ticks={[1, 2, 3, 4, 5]} tick={{ fontSize: 11, fill: 'var(--muted)' }} width={24} />
                      <Tooltip contentStyle={tooltipStyle} />
                      <Legend />
                      <Line type="monotone" dataKey="humeur" stroke="#ec4899" strokeWidth={3} dot={{ r: 3 }} />
                      <Line type="monotone" dataKey="énergie" stroke="#f59e0b" strokeWidth={3} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </Section>
            </Card>
          )}

          <Card>
            <Section title="Mon année en un coup d’œil">
              <Heatmap values={allHeat} weeks={53} />
            </Section>
          </Card>
        </>
      )}
    </div>
  );
}
