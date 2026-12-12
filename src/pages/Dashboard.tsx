import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Play, Sunrise, Moon, Lightbulb, BedDouble, ChevronRight, Sparkles } from 'lucide-react';
import { useLife, useTimer } from '@/db/hooks';
import { Card, Checkbox, Empty, ProgressBar, ProgressRing, Section } from '@/ui/kit';
import TaskRow from '@/components/TaskRow';
import WhyNudge from '@/components/WhyNudge';
import { useUI } from '@/components/UIProvider';
import { tasksForDay } from '@/domain/today';
import { activeDays, levelInfo, levelTitle, missions, streak, totalXp } from '@/domain/gamification';
import { createTask, getKV, setKV, toggleRest } from '@/db/actions';
import { dayKey, fmt, minutesLabel, pct, pick, seeded, sum } from '@/lib/util';
import { AFFIRMATIONS, LEVEL_EMOJI } from '@/domain/constants';
import { blocksOfDay, sessionsOfDay, sessionLabel } from '@/domain/time';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import type { PlanBlock, Task } from '@/db/types';
import { BlockDoneButton, useBlockDone } from '@/components/BlockDone';
import clsx from 'clsx';

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bel après-midi' : 'Bonsoir';
}

function Motivation() {
  const { d } = useLife();
  const today = dayKey();
  const rnd = seeded('mot' + today);
  const pool: { text: string; source?: string; to?: string }[] = AFFIRMATIONS.map((a) => ({ text: a }));
  for (const g of d.goals) {
    if (g.status !== 'active') continue;
    for (const v of Object.values(g.why ?? {})) if (v && v.trim().length > 12) pool.push({ text: v, source: g.title, to: `/objectifs/${g.id}` }, { text: v, source: g.title, to: `/objectifs/${g.id}` });
  }
  for (const v of d.vision) if (v.type !== 'image' && v.text) pool.push({ text: v.text, source: 'Ma vie idéale', to: '/vision' });
  const st = d.visionStatements.sort((a, b) => b.year - a.year)[0];
  if (st?.text) pool.push({ text: st.text.slice(0, 180), source: `Ma vision ${st.year}`, to: '/vision' });
  const m = pick(pool, rnd);
  return (
    <Link to={m.to ?? '/vision'} className="block rounded-3xl bg-gradient-to-br from-accent to-pink-400 p-5 text-white shadow-lg transition hover:-translate-y-0.5">
      <div className="flex items-center gap-2 text-xs font-black uppercase tracking-widest opacity-80"><Sparkles size={14} /> Ma boussole du jour</div>
      <div className="mt-2 text-lg font-extrabold leading-snug">« {m.text} »</div>
      {m.source && <div className="mt-1 text-sm opacity-80">— {m.source}</div>}
    </Link>
  );
}

function Comeback({ days }: { days: number }) {
  return (
    <Card className="border-2 border-good/40 bg-good/5">
      <div className="flex items-start gap-3">
        <div className="text-3xl">🌈</div>
        <div className="space-y-1">
          <div className="font-black">Content de te revoir !</div>
          <p className="text-sm text-muted">
            {days} jours sans suivi, et c’est complètement OK. On ne rattrape pas tout : on reprend le fil avec <b>une seule</b> petite action aujourd’hui.
          </p>
          <div className="flex flex-wrap gap-2 pt-1">
            <Link to="/agenda?mode=reprise" className="btn-primary btn-sm">Réorganiser ma semaine en douceur</Link>
            <Link to="/rituel" className="btn-soft btn-sm">Faire le rituel (3 min)</Link>
          </div>
        </div>
      </div>
    </Card>
  );
}

function PlanRow({ block: b, color }: { block: PlanBlock; color?: string }) {
  const { min: done, done: isDone } = useBlockDone(b);
  return (
    <div className={clsx('flex items-center gap-2 rounded-xl px-3 py-2 text-sm', isDone ? 'bg-good/10' : 'bg-soft')}>
      <span className="font-mono text-xs font-bold text-muted">{fmt(b.start, 'HH:mm')}</span>
      <span className="h-4 w-1 shrink-0 rounded-full" style={{ background: color ?? 'var(--accent)' }} />
      <span className={clsx('min-w-0 flex-1 truncate font-semibold', isDone && 'text-muted line-through')}>{b.title}</span>
      {done > 0 && <span className="shrink-0 text-xs font-bold text-good">{minutesLabel(done)}</span>}
      <BlockDoneButton block={b} size={24} />
    </div>
  );
}

export default function Dashboard() {
  const { d, graph, progress } = useLife();
  const ui = useUI();
  const timer = useTimer();
  const [quick, setQuick] = useState('');
  const [why, setWhy] = useState<Task | null>(null);
  const today = dayKey();
  const manual = useLiveQuery(async () => new Set(((await db.kv.get('manualMissions'))?.value as string[]) ?? []), []) ?? new Set<string>();

  const { open, doneToday, priorities } = useMemo(() => tasksForDay(d.tasks), [d.tasks]);
  const st = useMemo(() => streak(activeDays(d)), [d]);
  const lvl = levelInfo(totalXp(d));
  const todaySessions = sessionsOfDay(d.sessions, today);
  const todayMin = sum(todaySessions, (s) => s.durationSec / 60);
  const plan = blocksOfDay(d.blocks, today).sort((a, b) => a.start.localeCompare(b.start));
  const ms = missions(d, graph, new Date(), manual);
  const restToday = d.dayMarks.find((m) => m.id === today)?.rest;
  const weekGoals = d.goals.filter((g) => g.status === 'active' && !g.suggested && (g.level === 'week' || g.level === 'month')).slice(0, 6);
  const bigGoals = d.goals.filter((g) => g.status === 'active' && !g.suggested && ['10y', '5y', 'year'].includes(g.level)).slice(0, 4);
  const hour = new Date().getHours();
  const ritualDone = d.journal.some((j) => j.date === today && (j.kind === (hour < 15 ? 'morning' : 'evening')));

  const addQuick = async () => {
    if (!quick.trim()) return;
    await createTask({ title: quick.trim(), plannedDate: today });
    setQuick('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-sm font-bold capitalize text-muted">{fmt(new Date(), 'EEEE d MMMM')}</div>
          <h1 className="h-page">{greeting()}{d.settings.name ? `, ${d.settings.name}` : ''} 👋</h1>
        </div>
        {!ritualDone && (
          <Link to="/rituel" className="btn-soft">
            {hour < 15 ? <Sunrise size={18} /> : <Moon size={18} />} {hour < 15 ? 'Rituel du matin' : 'Bilan du soir'} · 3 min
          </Link>
        )}
      </div>

      {st.daysSinceActive !== null && st.daysSinceActive >= 3 && <Comeback days={st.daysSinceActive} />}

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          {/* 1. Priorités du jour */}
          <Card>
            <Section
              title="🎯 Mes 3 priorités du jour"
              action={<button className="btn-ghost btn-sm" onClick={() => ui.editTask({ plannedDate: today, importance: 3 })}><Plus size={16} /> Ajouter</button>}
            >
              {priorities.length ? (
                <div className="space-y-1">
                  {priorities.map((t, i) => (
                    <div key={t.id} className="flex items-center gap-1">
                      <span className="w-5 text-center text-sm font-black text-muted">{i + 1}</span>
                      <div className="min-w-0 flex-1"><TaskRow task={t} /></div>
                      <button className="btn-ghost btn-sm" onClick={() => setWhy(t)} title="J’ai du mal à commencer"><Lightbulb size={16} /></button>
                    </div>
                  ))}
                </div>
              ) : (
                <Empty emoji="🌤️" title="Rien d’urgent aujourd’hui">
                  Ajoute une tâche pour aujourd’hui, ou profite d’une journée plus légère.
                </Empty>
              )}
            </Section>
          </Card>

          {/* 3. Tâches */}
          <Card>
            <Section title={`✅ À faire aujourd’hui (${open.length})`} action={<span className="text-sm font-bold text-good">{doneToday.length} terminée(s)</span>}>
              <div className="flex gap-2">
                <input className="input" placeholder="Ajouter une tâche pour aujourd’hui…" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addQuick()} />
                <button className="btn-primary" onClick={addQuick} aria-label="Ajouter"><Plus size={18} /></button>
              </div>
              <div className="space-y-0.5">
                {open.slice(3).map((t) => <TaskRow key={t.id} task={t} />)}
                {doneToday.map((t) => <TaskRow key={t.id} task={t} compact />)}
              </div>
              {open.length <= 3 && !doneToday.length && <p className="text-sm text-muted">Tes autres tâches vivent dans <Link className="font-bold text-accent" to="/objectifs">Objectifs</Link> et l’<Link className="font-bold text-accent" to="/agenda">Agenda</Link>.</p>}
            </Section>
          </Card>

          {/* 2. Planning */}
          <Card>
            <Section title="🗓️ Mon planning" action={<Link to="/agenda" className="btn-ghost btn-sm">Agenda <ChevronRight size={16} /></Link>}>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <div className="label mb-2">Prévu</div>
                  {plan.length ? (
                    <div className="space-y-1.5">
                      {plan.map((b) => <PlanRow key={b.id} block={b} color={b.color ?? d.categories.find((c) => c.id === b.categoryId)?.color} />)}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">Aucun bloc prévu. <Link to="/agenda" className="font-bold text-accent">Planifier ma journée</Link></p>
                  )}
                </div>
                <div>
                  <div className="label mb-2">Réel · {minutesLabel(todayMin)}</div>
                  {todaySessions.length ? (
                    <div className="space-y-1.5">
                      {todaySessions.sort((a, b) => a.start.localeCompare(b.start)).map((s) => (
                        <div key={s.id} className="flex items-center gap-2 rounded-xl bg-good/10 px-3 py-2 text-sm">
                          <span className="font-mono text-xs font-bold text-muted">{fmt(s.start, 'HH:mm')}</span>
                          <span className="truncate font-semibold">{sessionLabel(s, graph)}</span>
                          <span className="ml-auto text-xs font-bold text-good">{minutesLabel(s.durationSec / 60)}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-muted">Lance le chronomètre pour enregistrer ce que tu fais vraiment.</p>
                  )}
                </div>
              </div>
            </Section>
          </Card>
        </div>

        <div className="space-y-5">
          <Motivation />

          {/* 4. Chronomètre */}
          <Card className="flex items-center gap-4">
            <div className="grid h-14 w-14 place-items-center rounded-2xl bg-accent/15 text-2xl">⏱️</div>
            <div className="min-w-0 flex-1">
              <div className="font-black">Chronomètre</div>
              <div className="text-sm text-muted">{timer.status === 'idle' ? `${minutesLabel(todayMin)} aujourd’hui` : 'Session en cours…'}</div>
            </div>
            {timer.status === 'idle' ? (
              <button className="btn-primary" onClick={() => ui.start({ taskId: priorities[0]?.id, goalId: priorities[0]?.goalId ?? undefined })}>
                <Play size={16} className="fill-white" /> {priorities[0] ? 'Priorité 1' : 'Démarrer'}
              </button>
            ) : (
              <Link to="/chrono" className="btn-soft">Ouvrir</Link>
            )}
          </Card>

          {/* 5. Progression */}
          <Card>
            <div className="flex items-center gap-4">
              <ProgressRing value={lvl.ratio} size={76} stroke={9}>
                <div className="text-xl font-black">{lvl.level}</div>
              </ProgressRing>
              <div className="flex-1">
                <div className="text-xs font-black uppercase tracking-wide text-accent">{levelTitle(lvl.level)}</div>
                <div className="font-black">{lvl.into} / {lvl.need} XP</div>
                <div className="mt-1 flex gap-3 text-sm font-bold">
                  <span className="text-orange-500">🔥 {st.current} jour{st.current > 1 ? 's' : ''}</span>
                  {st.graceDays.length > 0 && <span className="text-muted" title="Un jour manqué protégé par un joker">🛡️ joker utilisé</span>}
                </div>
              </div>
            </div>
            <button
              className={clsx('mt-4 flex w-full items-center justify-center gap-2 rounded-2xl border-2 py-2 text-sm font-bold transition', restToday ? 'border-good bg-good/10 text-good' : 'border-line text-muted hover:bg-soft')}
              onClick={() => toggleRest(today)}
            >
              <BedDouble size={16} /> {restToday ? 'Jour de repos assumé ✓ (compte dans ta série)' : 'Déclarer un jour de repos'}
            </button>
          </Card>

          {/* Missions */}
          <Card>
            <Section title="🗺️ Missions" action={<Link to="/progression" className="btn-ghost btn-sm">Tout voir</Link>}>
              <div className="space-y-2">
                {ms.filter((m) => m.period === 'day').concat(ms.filter((m) => m.period === 'week').slice(0, 1)).map((m) => (
                  <div key={m.id + m.periodKey} className="flex items-center gap-3">
                    {m.manual ? (
                      <Checkbox checked={m.progress >= 1} onChange={async () => {
                        const list = new Set(await getKV<string[]>('manualMissions', []));
                        const k = `${m.id}:${m.periodKey}`;
                        if (list.has(k)) list.delete(k); else list.add(k);
                        await setKV('manualMissions', [...list]);
                      }} />
                    ) : (
                      <span className="text-xl">{m.emoji}</span>
                    )}
                    <Link to={m.to ?? '/'} className="min-w-0 flex-1">
                      <div className={clsx('truncate text-sm font-bold', m.progress >= 1 && 'text-muted line-through')}>{m.title}</div>
                      <ProgressBar value={m.progress} height={7} color={m.progress >= 1 ? 'var(--good)' : undefined} />
                    </Link>
                    <span className="text-xs font-black text-yellow-600">+{m.xp}</span>
                  </div>
                ))}
              </div>
            </Section>
          </Card>

          {/* 6. Objectifs de la semaine */}
          <Card>
            <Section title="📅 Objectifs de la semaine & du mois" action={<Link to="/objectifs" className="btn-ghost btn-sm">Tous</Link>}>
              {weekGoals.length || bigGoals.length ? (
                <div className="space-y-3">
                  {[...weekGoals, ...bigGoals].map((g) => {
                    const p = progress.get(g.id)!;
                    return (
                      <Link key={g.id} to={`/objectifs/${g.id}`} className="block">
                        <div className="flex items-center justify-between gap-2 text-sm">
                          <span className="truncate font-bold">{g.emoji ?? LEVEL_EMOJI[g.level]} {g.title}</span>
                          <span className="shrink-0 font-black" style={{ color: p.ratio > 1 ? '#eab308' : undefined }}>{pct(p.periodic ? p.ratio : p.capped)}</span>
                        </div>
                        <ProgressBar value={p.periodic ? p.ratio : p.capped} color={g.color} height={9} />
                        <div className="mt-0.5 text-xs text-muted">{p.label}</div>
                      </Link>
                    );
                  })}
                </div>
              ) : (
                <Empty emoji="🧭" title="Pas encore d’objectifs" action={<button className="btn-primary btn-sm" onClick={() => ui.editGoal({ level: 'year' })}>Créer mon premier objectif</button>} />
              )}
            </Section>
          </Card>
        </div>
      </div>
      <WhyNudge task={why} onClose={() => setWhy(null)} />
    </div>
  );
}
