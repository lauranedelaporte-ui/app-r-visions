import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Sunrise, Moon, Lightbulb, BedDouble, ChevronRight, Check } from 'lucide-react';
import { useLife, useTimer } from '@/db/hooks';
import { Card, Checkbox, ProgressBar } from '@/ui/kit';
import { progressText } from '@/domain/progress';
import TaskRow from '@/components/TaskRow';
import MonthWheel from '@/components/MonthWheel';
import DaySummary from '@/components/DaySummary';
import HabitFlower from '@/components/HabitFlower';
import Cover from '@/components/Cover';
import VisionBoard, { AddPhotosButton } from '@/components/VisionBoard';
import YearCard from '@/components/YearCard';
import WhyNudge from '@/components/WhyNudge';
import { useUI } from '@/components/UIProvider';
import { tasksForDay } from '@/domain/today';
import { activeDays, levelInfo, levelTitle, missions, streak, totalXp } from '@/domain/gamification';
import { createTask, getKV, logHabit, setKV, toggleRest, unlogHabit } from '@/db/actions';
import { dayKey, fmt, local, minutesLabel, pick, seeded, sum } from '@/lib/util';
import { AFFIRMATIONS } from '@/domain/constants';
import { blocksOfDay, sessionsOfDay, sessionLabel, sessionsForBlock } from '@/domain/time';
import { lastDoneInPeriod, periodAmount, periodTarget, RHYTHMS, rhythmOf } from '@/domain/habits';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import type { Habit, PlanBlock, Task } from '@/db/types';
import { BlockDoneButton, TaskCheck } from '@/components/BlockDone';
import clsx from 'clsx';

/** Teintes pastel translucides des cartes empilées de la journée. */
const TINTS = ['rgba(214,238,228,.5)', 'rgba(255,236,206,.6)', 'rgba(255,244,196,.62)', 'rgba(232,222,255,.6)', 'rgba(255,220,226,.62)', 'rgba(212,230,250,.62)'];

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
    <Link to={m.to ?? '/vision'} className="card card-caramel card-pad block">
      <div className="t-soft text-[12.5px] text-muted">Boussole du jour</div>
      <div className="t-title mt-2 text-lg leading-snug tracking-tight">{m.text}</div>
      {m.source && <div className="mt-1 text-sm text-muted">{m.source}</div>}
    </Link>
  );
}

function Comeback({ days }: { days: number }) {
  return (
    <Card>
      <div className="flex items-start gap-3">
        <div className="space-y-1">
          <div className="font-medium">Content de te revoir !</div>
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

/** Les habitudes en ronds : plein = fait sur la période, contour = à faire. Un appui coche pour aujourd'hui. */
function HabitDots() {
  const { d } = useLife();
  const now = new Date();
  const today = dayKey();
  const list = d.habits.filter((h) => !h.archived).sort((a, b) => a.order - b.order);
  if (!list.length) return null;
  const state = list.map((h) => ({ h, amount: periodAmount(h, d.habitLogs, now), target: periodTarget(h) }));
  const nDone = state.filter((x) => x.amount >= x.target).length;
  // Beaucoup d'habitudes : deux lignes par jour, une par semaine et par mois ; le reste sur demande (choix retenu sur cet appareil).
  const short = RHYTHMS.flatMap((r) => state.filter((x) => rhythmOf(x.h) === r.value).slice(0, r.value === 'daily' ? 8 : 4));
  const [all, setAll] = useState(() => local.get('lifeos-habits-all') === '1');
  const shown = all ? state : short;
  const toggle = (h: Habit, done: boolean, amount: number, target: number) => {
    if (done) {
      const last = d.habitLogs.filter((l) => l.habitId === h.id).sort((a, b) => b.date.localeCompare(a.date))[0];
      return last ? unlogHabit(h.id, last.date) : undefined;
    }
    return logHabit(h.id, today, h.targetMinutes ? { minutes: target - amount } : {});
  };
  return (
    <div className="card card-rose card-pad">
      <div className="card-head t-soft flex items-baseline justify-between text-[12.5px] text-muted">
        <Link to="/habitudes" className="head-title">Mes habitudes</Link>
        <span>{nDone} sur {list.length}</span>
      </div>
      <HabitFlower className="mx-auto mt-3 block w-[168px]" petals={state.map((x) => ({ id: x.h.id, ratio: x.amount / x.target }))} />
      {RHYTHMS.map((r) => {
        const list = shown.filter((x) => rhythmOf(x.h) === r.value);
        if (!list.length) return null;
        const every = state.filter((x) => rhythmOf(x.h) === r.value);
        return (
          <section key={r.value} className="mt-4" aria-label={r.label}>
            <div className="flex items-baseline justify-between text-[12.5px]"><h3 className="font-medium">{r.label}</h3><span className="tabular-nums text-muted">{every.filter((x) => x.amount >= x.target).length} sur {every.length}</span></div>
            <div className="mt-2.5 grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-5">
              {list.map(({ h, amount, target }) => {
                const done = amount >= target;
                return (
                  <button key={h.id} type="button" className="group flex flex-col items-center gap-1.5 text-center" onClick={() => toggle(h, done, amount, target)} aria-pressed={done} title={done ? 'Fait : appuyer pour décocher' : 'Appuyer pour cocher'}>
                    <span
                      className={clsx('habit-dot grid h-12 w-12 place-items-center rounded-full text-[11px] transition-transform duration-150 ease-out group-active:scale-95', !done && 'border-[1.5px] border-ink/50')}
                      style={done ? { background: 'var(--dot)' } : undefined}
                    >
                      {done ? <Check size={18} strokeWidth={2} className="check-pop text-white" /> : target > 1 && amount > 0 ? `${h.targetMinutes ? minutesLabel(amount) : amount}/${h.targetMinutes ? minutesLabel(target) : target}` : <span className="text-[19px] leading-none">{h.emoji}</span>}
                    </span>
                    <span className={clsx('line-clamp-2 text-[11.5px] leading-tight', !done && 'opacity-60')}>{h.title}</span>
                    {done && h.frequency !== 'daily' && <span className="-mt-1 text-[10.5px] leading-tight text-muted">{fmt(lastDoneInPeriod(h, d.habitLogs, now) ?? today, h.frequency === 'weekly' ? 'EEEE' : 'd MMM')}</span>}
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
      {state.length > short.length && (
        <button type="button" className="t-soft mt-4 w-full rounded-full bg-veil/30 py-2 text-[12.5px] text-muted transition-colors hover:bg-veil/50" onClick={() => { local.set('lifeos-habits-all', all ? '0' : '1'); setAll(!all); }} aria-expanded={all}>
          {all ? 'Réduire' : `Voir les ${state.length} habitudes`}
        </button>
      )}
    </div>
  );
}

/** Une carte de la pile « Ma journée ». La carte du moment est plus grande et propose le chrono. */
function DayCard({ block: b, index, now, done, label, first }: { block: PlanBlock; index: number; now: 'now' | 'next' | null; done: boolean; label: string; first: boolean }) {
  const ui = useUI();
  const timer = useTimer();
  if (now) {
    return (
      <div className={clsx('day-card day-now glass', first && '!mt-0')}>
        <div className="min-w-0 flex-1">
          <small>{now === 'now' ? 'Maintenant' : 'Ensuite'}{label ? ` · ${label}` : ''}</small>
          <div className="display mt-2 line-clamp-2 text-[30px] leading-[1.08] sm:text-[36px]">{b.title}</div>
          <div className="mt-3.5 flex items-center gap-3">
            {timer.status === 'idle' ? (
              <button type="button" className="flex items-center" onClick={() => ui.start({ taskId: b.taskId, goalId: b.goalId, habitId: b.habitId, categoryId: b.categoryId, label: b.title })}>
                <span className="-mr-2 flex h-10 items-center rounded-full bg-[var(--pill)] pl-5 pr-6 text-[13.5px] text-[var(--on-white)]">Démarrer le chrono</span>
                <span className="grid h-10 w-10 place-items-center rounded-full bg-[var(--pill)] text-[var(--on-white)] outline outline-[3px] outline-white/35"><ChevronRight size={16} /></span>
              </button>
            ) : (
              <Link to="/chrono" className="flex h-10 items-center rounded-full bg-[var(--pill)] px-5 text-[13.5px] text-[var(--on-white)]">Chrono en cours</Link>
            )}
            <BlockDoneButton block={b} size={32} />
          </div>
        </div>
        <span className="time">{fmt(b.start, 'HH:mm')}</span>
      </div>
    );
  }
  return (
    <div className={clsx('day-card glass', first && '!mt-0', done && 'opacity-70')} style={{ '--tint': TINTS[index % TINTS.length] } as React.CSSProperties}>
      <div className="min-w-0 flex-1">
        <small>{done ? 'Fait' : label || 'Prévu'}</small>
        <div className={clsx('truncate', done && 'line-through')}>{b.title}</div>
      </div>
      <span className="time">{fmt(b.start, 'HH:mm')}</span>
      <BlockDoneButton block={b} size={24} />
    </div>
  );
}

export default function Dashboard() {
  const { d, graph, progress } = useLife();
  const ui = useUI();
  const [quick, setQuick] = useState('');
  const [why, setWhy] = useState<Task | null>(null);
  const today = dayKey();
  const manual = useLiveQuery(async () => new Set(((await db.kv.get('manualMissions'))?.value as string[]) ?? []), []) ?? new Set<string>();

  const { open, doneToday, priorities } = useMemo(() => tasksForDay(d.tasks), [d.tasks]);
  const st = useMemo(() => streak(activeDays(d)), [d]);
  const lvl = levelInfo(totalXp(d));
  const todaySessions = sessionsOfDay(d.sessions, today);
  const todayMin = sum(todaySessions, (s) => s.durationSec / 60);
  const ms = missions(d, graph, new Date(), manual);
  const restToday = d.dayMarks.find((m) => m.id === today)?.rest;
  const active = d.goals.filter((g) => g.status === 'active' && !g.suggested);
  const bigGoals = active.filter((g) => !g.parentId).slice(0, 5);
  const weekGoals = active.filter((g) => g.level === 'week' || g.level === 'month').slice(0, 6);
  const hour = new Date().getHours();
  const ritualDone = d.journal.some((j) => j.date === today && (j.kind === (hour < 15 ? 'morning' : 'evening')));

  // Ma journée : créneaux du jour, avec la même règle « fait » que l'agenda
  const day = useMemo(() => {
    const nowIso = new Date().toISOString();
    const plan = blocksOfDay(d.blocks, today).sort((a, b) => a.start.localeCompare(b.start));
    const rows = plan.map((b) => {
      const min = sum(sessionsForBlock(b, d.sessions, d.blocks, (s) => `${s.label ?? ''} ${sessionLabel(s, graph)}`), (s) => s.durationSec / 60);
      const done = min > 0 || (!!b.taskId && graph.taskById.get(b.taskId)?.status === 'done');
      const label = d.categories.find((c) => c.id === b.categoryId)?.name ?? (b.goalId ? graph.goalById.get(b.goalId)?.title ?? '' : '');
      return { b, done, label };
    });
    const cur = rows.find((r) => !r.done && r.b.start <= nowIso && r.b.end > nowIso);
    const next = cur ? undefined : rows.find((r) => !r.done && r.b.start > nowIso);
    return { rows, focus: cur?.b.id ?? next?.b.id, kind: (cur ? 'now' : 'next') as 'now' | 'next', nDone: rows.filter((r) => r.done).length };
  }, [d.blocks, d.sessions, d.categories, graph, today]);

  const addQuick = async () => {
    if (!quick.trim()) return;
    await createTask({ title: quick.trim(), plannedDate: today });
    setQuick('');
  };

  return (
    <div className="home-rise">
      <Cover id="home" fallback="soir" className="mb-5" />
      <VisionBoard />
      <div className="grid gap-x-8 gap-y-8 xl:grid-cols-2 min-[1500px]:gap-x-10 min-[1500px]:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)_minmax(0,.95fr)]">
        {/* Gauche : titre, habitudes, priorités */}
        <div className="space-y-4 xl:col-span-2 min-[1500px]:col-span-1">
          <h1 className="home-title display break-words text-[84px] leading-[.98] sm:text-[96px] min-[1500px]:text-[clamp(64px,5.2vw,96px)]">
            Planner
          </h1>
          {/* Deux colonnes sur ordinateur ; une seule sur téléphone et grand écran, dans l'ordre des « order-n » */}
          <div className="grid items-start gap-4 md:grid-cols-2 min-[1500px]:grid-cols-1">
            <div className="contents md:block md:space-y-4 min-[1500px]:contents">
              <div className="order-1"><MonthWheel /></div>
              <div className="card-dark order-4 px-6 py-5">
                <div className="card-head flex items-baseline justify-between gap-3">
                  <span className="t-title text-2xl tracking-tight">Priorités</span>
                  <span className="t-soft text-[12.5px] opacity-50">Série · {st.current} jour{st.current > 1 ? 's' : ''}</span>
                </div>
                {priorities.length ? (
                  <div className="mt-3 space-y-1">
                    {priorities.map((t) => (
                      <div key={t.id} className="flex items-center gap-3 text-sm">
                        <TaskCheck task={t} />
                        <button type="button" className="min-w-0 flex-1 truncate py-1.5 text-left opacity-90" onClick={() => ui.editTask(t)}>{t.title}</button>
                        <button type="button" className="grid h-8 w-8 place-items-center rounded-full opacity-50 hover:bg-veil/10 hover:opacity-100" onClick={() => setWhy(t)} title="J’ai du mal à commencer" aria-label="J’ai du mal à commencer"><Lightbulb size={15} /></button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm opacity-70">Rien d’urgent aujourd’hui. Profite d’une journée plus légère.</p>
                )}
                <button type="button" className="t-soft mt-3 flex items-center gap-1.5 text-[12.5px] opacity-60 hover:opacity-100" onClick={() => ui.editTask({ plannedDate: today, importance: 3 })}><Plus size={14} /> Ajouter une priorité</button>
              </div>
            </div>
            <div className="contents md:block md:space-y-4 min-[1500px]:contents">
              <div className="order-2"><DaySummary /></div>
              <div className="order-3 space-y-4">
                <div className="flex flex-wrap gap-2">
                  {!ritualDone && (
                    <Link to="/rituel" className="btn-soft btn-sm">
                      {hour < 15 ? <Sunrise size={16} /> : <Moon size={16} />} {hour < 15 ? 'Rituel du matin' : 'Bilan du soir'} · 3 min
                    </Link>
                  )}
                  <AddPhotosButton />
                </div>
                {st.daysSinceActive !== null && st.daysSinceActive >= 3 && <Comeback days={st.daysSinceActive} />}
              </div>
              <div className="order-5"><HabitDots /></div>
            </div>
          </div>
        </div>

        {/* Centre : ma journée en cartes empilées */}
        <div className="space-y-4 xl:pt-3">
          <div className="stack-head flex items-baseline justify-between gap-3 pb-2">
            <Link to="/agenda" className="t-title text-[26px] tracking-tight">Ma journée</Link>
            <span className="t-soft text-[12.5px] text-muted">{day.rows.length ? `${day.nDone} fait${day.nDone > 1 ? 's' : ''} · ${day.rows.length - day.nDone} à venir` : ''}</span>
          </div>
          {day.rows.length ? (
            <div className="stack overflow-hidden rounded-[26px] shadow-[0_30px_60px_-34px_var(--glass-shadow)]">
              {day.rows.map((r, i) => (
                <DayCard key={r.b.id} block={r.b} index={i} first={i === 0} done={r.done} label={r.label} now={r.b.id === day.focus ? day.kind : null} />
              ))}
            </div>
          ) : (
            <div className="card card-pad text-sm text-muted">
              Aucun créneau prévu aujourd’hui. <Link to="/agenda" className="text-ink underline underline-offset-4">Planifier ma journée</Link>
            </div>
          )}

          <Card>
            <div className="card-head flex items-baseline justify-between gap-3">
              <span className="h-section">À faire aujourd’hui</span>
              <span className="t-soft text-[12.5px] text-muted">{open.length} à faire · {doneToday.length} terminée{doneToday.length > 1 ? 's' : ''}</span>
            </div>
            <div className="mt-3 flex gap-2">
              <input className="input" placeholder="Ajouter une tâche pour aujourd’hui…" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addQuick()} />
              <button className="btn-primary !px-3.5" onClick={addQuick} aria-label="Ajouter"><Plus size={18} /></button>
            </div>
            <div className="mt-2 space-y-0.5">
              {open.slice(3).map((t) => <TaskRow key={t.id} task={t} />)}
              {doneToday.map((t) => <TaskRow key={t.id} task={t} compact />)}
            </div>
            {open.length <= 3 && !doneToday.length && <p className="mt-2 text-sm text-muted">Tes autres tâches vivent dans <Link className="text-ink underline underline-offset-4" to="/objectifs">Objectifs</Link> et l’<Link className="text-ink underline underline-offset-4" to="/agenda">Agenda</Link>.</p>}
          </Card>

          {todaySessions.length > 0 && (
            <Card>
              <div className="card-head flex items-baseline justify-between gap-3">
                <span className="h-section">Temps réel</span>
                <span className="t-soft text-[12.5px] text-muted">{minutesLabel(todayMin)} aujourd’hui</span>
              </div>
              <div className="mt-3 space-y-1">
                {todaySessions.sort((a, b) => a.start.localeCompare(b.start)).map((s) => (
                  <div key={s.id} className="flex items-center gap-3 text-sm">
                    <span className="w-11 shrink-0 tabular-nums text-muted">{fmt(s.start, 'HH:mm')}</span>
                    <span className="min-w-0 flex-1 truncate">{sessionLabel(s, graph)}</span>
                    <span className="shrink-0 tabular-nums text-muted">{minutesLabel(s.durationSec / 60)}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Droite : objectifs en bandes de verre, boussole, progression */}
        <div className="space-y-4 xl:pt-3">
          <div className="stack-head flex items-baseline justify-between gap-3 pb-2">
            <span className="t-title text-[26px] tracking-tight">Mes objectifs</span>
            <Link to="/objectifs" className="t-soft text-[12.5px] text-muted">Tout voir</Link>
          </div>
          {bigGoals.length ? (
            <div className="stack overflow-hidden rounded-[26px] shadow-[0_30px_60px_-34px_var(--glass-shadow)]">
              {bigGoals.map((g, i) => {
                const p = progress.get(g.id);
                const v = p ? (p.periodic ? p.ratio : p.capped) : 0;
                return (
                  <Link key={g.id} to={`/objectifs/${g.id}`} className={`goal-band glass tone-${i % 5}`}>
                    <div className="flex items-baseline justify-between gap-4">
                      <span className="display min-w-0 truncate text-[26px] leading-none sm:text-[30px]">{g.title}</span>
                      <span className="shrink-0 text-[17px] tabular-nums">{progressText(p)}</span>
                    </div>
                    <div className="h-[3px] rounded-full bg-ink/15"><div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, Math.max(0, v * 100))}%` }} /></div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="card card-pad text-sm text-muted">
              Pas encore d’objectifs. <button type="button" className="text-ink underline underline-offset-4" onClick={() => ui.editGoal({ level: 'year' })}>Créer mon premier objectif</button>
            </div>
          )}

          <Motivation />

          {weekGoals.length > 0 && (
            <Card>
              <div className="card-head"><span className="h-section">Cette semaine et ce mois</span></div>
              <div className="mt-3 space-y-3">
                {weekGoals.map((g) => {
                  const p = progress.get(g.id)!;
                  return (
                    <Link key={g.id} to={`/objectifs/${g.id}`} className="block">
                      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                        <span className="truncate">{g.title}</span>
                        <span className="shrink-0 tabular-nums text-muted">{progressText(p)}</span>
                      </div>
                      <ProgressBar value={p.periodic ? p.ratio : p.capped} height={6} showOver={false} />
                    </Link>
                  );
                })}
              </div>
            </Card>
          )}

          <Card>
            <div className="card-head flex items-baseline justify-between gap-3">
              <span className="h-section">Niveau {lvl.level}</span>
              <span className="t-soft text-[12.5px] text-muted">{levelTitle(lvl.level)} · {lvl.into} / {lvl.need} XP</span>
            </div>
            <div className="mt-3"><ProgressBar value={lvl.ratio} height={6} /></div>
            <div className="mt-4 space-y-2.5">
              {ms.filter((m) => m.period === 'day').concat(ms.filter((m) => m.period === 'week').slice(0, 1)).map((m) => (
                <div key={m.id + m.periodKey} className="flex items-center gap-3 text-sm">
                  {m.manual ? (
                    <Checkbox size={22} checked={m.progress >= 1} onChange={async () => {
                      const list = new Set(await getKV<string[]>('manualMissions', []));
                      const k = `${m.id}:${m.periodKey}`;
                      if (list.has(k)) list.delete(k); else list.add(k);
                      await setKV('manualMissions', [...list]);
                    }} />
                  ) : (
                    <span className={clsx('grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full', m.progress >= 1 ? 'bg-good text-white' : 'border-[1.5px] border-ink/30')}>{m.progress >= 1 && <Check size={13} strokeWidth={3} />}</span>
                  )}
                  <Link to={m.to ?? '/'} className={clsx('min-w-0 flex-1 truncate', m.progress >= 1 && 'text-muted line-through')}>{m.title}</Link>
                  <span className="t-soft shrink-0 text-[12.5px] tabular-nums text-muted">+{m.xp} XP</span>
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <button type="button" className={clsx('btn-sm', restToday ? 'btn-good' : 'btn-soft')} onClick={() => toggleRest(today)}>
                <BedDouble size={14} /> {restToday ? 'Jour de repos assumé' : 'Déclarer un jour de repos'}
              </button>
              {st.graceDays.length > 0 && <span className="t-soft text-[12.5px] text-muted" title="Un jour manqué protégé par un joker">Joker utilisé</span>}
              <Link to="/progression" className="t-soft ml-auto text-[12.5px] text-muted">Tout voir</Link>
            </div>
          </Card>
        </div>
      </div>
      <div className="mt-8"><YearCard /></div>
      <WhyNudge task={why} onClose={() => setWhy(null)} />
    </div>
  );
}
