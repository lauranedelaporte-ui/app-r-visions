import { useMemo, useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDays, addMonths, addWeeks, startOfMonth, startOfWeek, endOfMonth, endOfWeek } from 'date-fns';
import { DndContext, PointerSensor, TouchSensor, useDraggable, useSensor, useSensors, type DragEndEvent, DragOverlay } from '@dnd-kit/core';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Wand2, CloudRain, RefreshCw, GripVertical, Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { PlanBlock, Task, TimeSession } from '@/db/types';
import { Card, Chip, PageHeader, Segmented, ProgressBar } from '@/ui/kit';
import { DayColumn, HourRuler, HourPx, START_H, type Lane } from '@/components/agenda/TimeGrid';
import { BlockDialog, SessionDialog, type BlockDraft, type SessionDraft } from '@/components/agenda/dialogs';
import { AutoPlanDialog, DisruptedDialog } from '@/components/agenda/PlannerDialogs';
import { TopStrip } from '@/components/agenda/TopStrip';
import { topTasks, toSchedule } from '@/domain/agendaTop';
import { comparePlanReal, minutesByDay, minutesOf, type CompareRow } from '@/domain/time';
import { Heatmap } from '@/components/charts';
import { addSession, createBlock, updateBlock, updateSession } from '@/db/actions';
import { dayKey, fmt, minutesLabel, parseDay, sum, pct, local } from '@/lib/util';
import { googleReady, syncFromGoogle, connectGoogle } from '@/lib/google';
import { useCapability } from '@/lib/host';
import { toast } from '@/lib/events';
import { findConflicts } from '@/domain/scheduler';
import { WEEK_OPTS } from '@/domain/periods';

type View = 'day' | 'week' | 'month' | 'compare' | 'heat';
/** Hauteurs d'une heure proposées par le zoom (px). */
const ZOOMS = [52, 76, 104, 140];
const ZOOM_KEY = 'lifeos-agenda-zoom';
const MODE_KEY = 'lifeos-agenda-mode';
type Mode = 'plan' | 'real' | 'both';

function DraggableTask({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `task:${task.id}`, data: { kind: 'task', task } });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={clsx('flex cursor-grab touch-none items-start gap-2 rounded-xl border-2 border-line bg-card px-2 py-1.5 text-sm active:cursor-grabbing', isDragging && 'opacity-40')}>
      <GripVertical size={14} className="mt-0.5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1 break-words font-semibold leading-snug">{task.title}</span>
      {task.estimateMin && <span className="shrink-0 whitespace-nowrap text-xs text-muted">{minutesLabel(task.estimateMin)}</span>}
    </div>
  );
}

const STATUS_STYLE: Record<CompareRow['status'], { label: string; color: string }> = {
  done: { label: 'Réalisé', color: '#22c55e' },
  exceeded: { label: 'Dépassé', color: '#eab308' },
  partial: { label: 'Partiel', color: '#f59e0b' },
  missed: { label: 'Non réalisé', color: '#94a3b8' },
  unplanned: { label: 'Non planifié', color: '#3b82f6' },
  upcoming: { label: 'À venir', color: '#a78bfa' },
  ongoing: { label: 'En cours, dans les temps', color: '#22c55e' },
};

function CompareTable({ rows }: { rows: CompareRow[] }) {
  const { d } = useLife();
  const planned = sum(rows, (r) => r.plannedMin);
  const soFar = sum(rows, (r) => r.plannedSoFarMin);
  const real = sum(rows, (r) => r.realMin);
  // « prévu tenu » : par rapport à ce qui était prévu jusqu'à maintenant, pas à toute la période
  const onPlan = sum(rows.filter((r) => r.plannedMin > 0), (r) => Math.min(r.realMin, r.plannedSoFarMin));
  const unplanned = sum(rows.filter((r) => r.status === 'unplanned'), (r) => r.realMin);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-2xl bg-soft p-3"><div className="label">Prévu</div><div className="text-xl font-black">{minutesLabel(planned)}</div>{soFar < planned - 1 && <div className="text-xs text-muted">dont {minutesLabel(soFar)} déjà passées</div>}</div>
        <div className="rounded-2xl bg-soft p-3"><div className="label">Réel</div><div className="text-xl font-black">{minutesLabel(real)}</div></div>
        <div className="rounded-2xl bg-soft p-3"><div className="label">Prévu tenu jusqu’ici</div><div className="text-xl font-black">{soFar ? pct(onPlan / soFar) : '—'}</div></div>
        <div className="rounded-2xl bg-soft p-3"><div className="label">Imprévus</div><div className="text-xl font-black">{minutesLabel(unplanned)}</div></div>
      </div>
      <div className="space-y-2">
        {rows.map((r) => {
          const cat = d.categories.find((c) => c.id === r.categoryId);
          const st = STATUS_STYLE[r.status];
          const max = Math.max(r.plannedMin, r.realMin, 1);
          return (
            <div key={r.key} className="rounded-2xl border-2 border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="h-3 w-3 rounded-full" style={{ background: cat?.color ?? '#94a3b8' }} />
                <span className="min-w-0 flex-1 truncate font-bold">{r.label}</span>
                <Chip color={st.color}>{st.label}</Chip>
                {r.ratio !== null && <span className="text-lg font-black" style={{ color: st.color }}>{pct(r.ratio)}</span>}
              </div>
              <div className="mt-2 grid grid-cols-[3.5rem_1fr_4rem] items-center gap-2 text-xs">
                <span className="font-bold text-muted">Prévu</span>
                <div className="h-2.5 rounded-full bg-line"><div className="h-full rounded-full bg-accent/60" style={{ width: `${(r.plannedMin / max) * 100}%` }} /></div>
                <span className="text-right font-bold">{minutesLabel(r.plannedMin)}</span>
                <span className="font-bold text-muted">Réel</span>
                <div className="h-2.5 rounded-full bg-line"><div className="h-full rounded-full" style={{ width: `${(r.realMin / max) * 100}%`, background: st.color }} /></div>
                <span className="text-right font-bold">{minutesLabel(r.realMin)}</span>
              </div>
              {r.plannedMin - r.plannedSoFarMin > 1 && r.plannedSoFarMin > 0 && (
                <p className="mt-1 text-xs text-muted">{minutesLabel(r.plannedSoFarMin)} prévues jusqu’ici, {minutesLabel(r.plannedMin - r.plannedSoFarMin)} encore à venir.</p>
              )}
            </div>
          );
        })}
        {!rows.length && <p className="text-sm text-muted">Rien de prévu ni de réalisé sur cette période.</p>}
      </div>
      <p className="text-xs text-muted">Règle : une activité réelle différente ne remplace jamais une tâche prévue. Elle apparaît « non planifiée » et la tâche prévue reste « non réalisée ».</p>
    </div>
  );
}

export default function Agenda() {
  const { d, graph } = useLife();
  const [params, setParams] = useSearchParams();
  const jour = params.get('jour');
  const [view, setView] = useState<View>(() => (jour || window.innerWidth < 640 ? 'day' : 'week'));
  // Par défaut : une seule colonne « Prévu », plus lisible. Le choix est retenu.
  const [mode, setModeRaw] = useState<Mode>(() => {
    const saved = local.get(MODE_KEY);
    return saved === 'plan' || saved === 'real' || saved === 'both' ? saved : 'plan';
  });
  const setMode = (m: Mode) => { setModeRaw(m); local.set(MODE_KEY, m); };
  const [cursor, setCursor] = useState(() => (jour && /^\d{4}-\d{2}-\d{2}$/.test(jour) ? parseDay(jour) : new Date()));
  const [blockDraft, setBlockDraft] = useState<BlockDraft | null>(null);
  const [sessionDraft, setSessionDraft] = useState<SessionDraft | null>(null);
  const [auto, setAuto] = useState(params.get('plan') === '1');
  const [disrupted, setDisrupted] = useState(params.get('mode') === 'reprise');
  const [dragTask, setDragTask] = useState<Task | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [hourPx, setHourPx] = useState(() => {
    const saved = Number(local.get(ZOOM_KEY));
    return ZOOMS.includes(saved) ? saved : window.innerWidth < 640 || window.innerHeight >= 800 ? 76 : 52;
  });
  const zoom = (dir: 1 | -1) => {
    const i = Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(hourPx) + dir));
    setHourPx(ZOOMS[i]);
    local.set(ZOOM_KEY, String(ZOOMS[i]));
  };

  useEffect(() => {
    // ?jour=AAAA-MM-JJ (depuis la recherche) : ouvre ce jour-là, même si l'agenda est déjà affiché
    const j = params.get('jour');
    if (j && /^\d{4}-\d{2}-\d{2}$/.test(j)) {
      setCursor(parseDay(j));
      setView('day');
    }
    if (params.get('mode') || params.get('plan') || j) setParams({}, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }));

  const days = useMemo(() => {
    if (view === 'day') return [dayKey(cursor)];
    const ws = startOfWeek(cursor, WEEK_OPTS);
    return Array.from({ length: 7 }, (_, i) => dayKey(addDays(ws, i)));
  }, [view, cursor]);

  const range = useMemo(() => {
    if (view === 'month' || view === 'heat') return { start: startOfMonth(cursor), end: endOfMonth(cursor) };
    if (view === 'day') return { start: parseDay(days[0]), end: addDays(parseDay(days[0]), 1) };
    return { start: startOfWeek(cursor, WEEK_OPTS), end: addDays(endOfWeek(cursor, WEEK_OPTS), 0) };
  }, [view, cursor, days]);

  const inRange = <T extends { start: string }>(x: T) => {
    const t = new Date(x.start);
    return t >= range.start && t < addDays(range.end, view === 'day' ? 0 : 1);
  };
  const blocks = d.blocks.filter(inRange);
  const sessions = d.sessions.filter(inRange);
  const rows = comparePlanReal(blocks, sessions, graph, new Date());
  const conflicts = findConflicts(blocks);
  const [caseQ, setCaseQ] = useState('');
  const notPlanned = d.tasks.filter((t) => (t.status === 'todo' || t.status === 'doing') && !t.suggested && !d.blocks.some((b) => b.taskId === t.id && new Date(b.end) > new Date()));
  // « À planifier » : seulement ce qui est pour maintenant (aujourd'hui, cette semaine, ce mois-ci).
  // Les étapes lointaines (virements PEA dans des années…) et les idées « un jour » restent dans Mes tâches.
  const soonLimit = dayKey(new Date(Math.max(endOfMonth(new Date()).getTime(), addDays(new Date(), 14).getTime())));
  const weekBounds: [string, string] = [dayKey(startOfWeek(parseDay(days[0]), WEEK_OPTS)), dayKey(endOfWeek(parseDay(days[days.length - 1]), WEEK_OPTS))];
  const top = topTasks(d.tasks, d.blocks, days, weekBounds, dayKey());
  const inTop = new Set([...top.week, ...[...top.byDay.values()].flat()].map((x) => x.task.id));
  const weekEnd = [weekBounds[1], dayKey(endOfWeek(new Date(), WEEK_OPTS))].sort()[1];
  const unscheduled = toSchedule(d.tasks, d.blocks, { weekEnd, soonLimit })
    .filter((t) => !((view === 'day' || view === 'week') && inTop.has(t.id)));
  // tout le reste (plus tard, « un jour », étapes suivantes) : aussi à portée de main pour le caler
  const soonIds = new Set(unscheduled.map((t) => t.id));
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hit = (t: Task) => !caseQ.trim() || norm(t.title).includes(norm(caseQ.trim()));
  const soonList = unscheduled.filter(hit);
  const laterList = notPlanned
    .filter((t) => !soonIds.has(t.id) && !inTop.has(t.id) && hit(t))
    .sort((a, b) => (a.dueDate ?? a.plannedDate ?? a.startDate ?? '9999').localeCompare(b.dueDate ?? b.plannedDate ?? b.startDate ?? '9999') || a.order - b.order);

  const shift = (n: number) => setCursor((c) => (view === 'day' ? addDays(c, n) : view === 'week' || view === 'compare' ? addWeeks(c, n) : addMonths(c, n)));
  const phone = window.innerWidth < 640;
  const title = view === 'day' ? fmt(cursor, phone ? 'EEE d MMM' : 'EEEE d MMMM') : view === 'month' || view === 'heat' ? fmt(cursor, 'MMMM yyyy') : `${phone ? 'Sem. du' : 'Semaine du'} ${fmt(parseDay(days[0]), 'd MMM')}`;

  const onEmpty = (lane: Lane, day: string, minute: number) => {
    const start = new Date(parseDay(day).getTime() + minute * 60000).toISOString();
    const end = new Date(parseDay(day).getTime() + (minute + 60) * 60000).toISOString();
    if (lane === 'plan') setBlockDraft({ start, end, title: '' });
    else setSessionDraft({ start, end });
  };

  const onDragEnd = async (e: DragEndEvent) => {
    setDragTask(null);
    const over = e.over?.id as string | undefined;
    if (!over) return;
    const [lane, day, minStr] = over.split('|');
    const minute = Number(minStr);
    const start = new Date(parseDay(day).getTime() + minute * 60000);
    const data = e.active.data.current as { kind: 'task'; task: Task } | { kind: 'block'; block: PlanBlock } | { kind: 'session'; session: TimeSession };
    if (data.kind === 'session') {
      // décaler ce que j'ai fait réellement : même durée, nouvelle heure
      if (lane !== 'real') return toast('Glisse-la dans la colonne « Réel ».', 'warn');
      const dur = new Date(data.session.end).getTime() - new Date(data.session.start).getTime();
      await updateSession(data.session.id, { start: start.toISOString(), end: new Date(start.getTime() + dur).toISOString() });
      toast(`Déplacé à ${fmt(start, 'HH:mm')} ✓`, 'good');
      return;
    }
    if (data.kind === 'task') {
      const dur = data.task.estimateMin ?? 60;
      const end = new Date(start.getTime() + dur * 60000);
      if (lane === 'plan') {
        await createBlock({ start: start.toISOString(), end: end.toISOString(), title: data.task.title, taskId: data.task.id, goalId: data.task.goalId ?? undefined, categoryId: data.task.categoryId });
        toast('Tâche planifiée ✓', 'good');
      } else {
        await addSession({ start: start.toISOString(), end: end.toISOString(), taskId: data.task.id, goalId: data.task.goalId ?? undefined });
        toast('Activité réelle enregistrée ✓', 'good');
      }
    } else if (data.kind === 'block' && lane === 'plan') {
      const dur = minutesOf(data.block);
      await updateBlock(data.block.id, { start: start.toISOString(), end: new Date(start.getTime() + dur * 60000).toISOString() });
    }
  };

  const hasConnector = !!useCapability('mcp');
  const sync = async () => {
    setSyncing(true);
    try {
      if (!googleReady()) await connectGoogle(d.settings.google.clientId);
      const n = await syncFromGoogle(addDays(new Date(), -14), addDays(new Date(), 60));
      toast(`${n} événement(s) Google importé(s).`, 'good');
    } catch (err) {
      toast((err as Error).message, 'warn');
    } finally {
      setSyncing(false);
    }
  };

  const lanes: Lane[] = mode === 'both' ? ['plan', 'real'] : [mode];
  const colMin = view === 'day' ? 0 : mode === 'both' ? 150 : 110;

  return (
    <div>
      <PageHeader
        title="Agenda"
        emoji="🗓️"
        subtitle={<span className="hidden sm:inline">Ce que je prévois, et ce que je fais vraiment.</span>}
        actions={
          <>
            {(d.settings.google.clientId || hasConnector) && <button className="btn-soft btn-sm" onClick={sync} disabled={syncing}><RefreshCw size={16} className={syncing ? 'animate-spin' : ''} /> Google</button>}
            <button className="btn-soft btn-sm" onClick={() => setDisrupted(true)} aria-label="Semaine imprévue"><CloudRain size={16} /> <span className="hidden sm:inline">Semaine imprévue</span><span className="sm:hidden">Imprévu</span></button>
            <button className="btn-primary btn-sm" onClick={() => setAuto(true)} aria-label="Planifier pour moi"><Wand2 size={16} /> <span className="hidden sm:inline">Planifier pour moi</span><span className="sm:hidden">Planifier</span></button>
          </>
        }
      />

      <div className="mb-2 flex flex-wrap items-center gap-2 sm:mb-3">
        <Segmented value={view} onChange={setView} options={[{ value: 'day', label: 'Jour' }, { value: 'week', label: 'Semaine' }, { value: 'month', label: 'Mois' }, { value: 'compare', label: 'Bilan' }, { value: 'heat', label: '🔥' }]} />
        {(view === 'day' || view === 'week') && <Segmented value={mode} onChange={setMode} options={[{ value: 'plan', label: 'Prévu' }, { value: 'real', label: 'Fait' }, { value: 'both', label: 'Les deux' }]} />}
        {(view === 'day' || view === 'week') && (
          <div className="flex items-center gap-1">
            <button className="btn-soft btn-sm" onClick={() => zoom(-1)} disabled={hourPx === ZOOMS[0]} aria-label="Réduire l’agenda"><ZoomOut size={16} /></button>
            <button className="btn-soft btn-sm" onClick={() => zoom(1)} disabled={hourPx === ZOOMS[ZOOMS.length - 1]} aria-label="Agrandir l’agenda"><ZoomIn size={16} /></button>
          </div>
        )}
      </div>
      {view !== 'heat' && (
        <div className="mb-3 flex items-center gap-2">
          <button className="btn-soft btn-sm" onClick={() => shift(-1)}><ChevronLeft size={16} /></button>
          <button className="btn-ghost btn-sm" onClick={() => setCursor(new Date())}>Aujourd’hui</button>
          <button className="btn-soft btn-sm" onClick={() => shift(1)}><ChevronRight size={16} /></button>
          <span className="ml-2 text-lg font-black capitalize">{title}</span>
        </div>
      )}

      {conflicts.length > 0 && (view === 'day' || view === 'week') && (
        <details className="mb-3 rounded-2xl bg-warn/10 px-3 py-1.5 text-xs font-bold text-warn">
          <summary className="cursor-pointer">⚠️ {conflicts.length} créneau{conflicts.length > 1 ? 'x' : ''} se chevauche{conflicts.length > 1 ? 'nt' : ''} (voir)</summary>
          <div className="mt-1 space-y-0.5 font-semibold">{conflicts.slice(0, 8).map(([a, b]) => <div key={a.id + b.id}>« {a.title} » / « {b.title} » · {fmt(a.start, 'EEE HH:mm')}</div>)}</div>
        </details>
      )}

      {(view === 'day' || view === 'week') && (
        <DndContext sensors={sensors} onDragStart={(e) => { const dt = e.active.data.current as { kind: string; task?: Task }; if (dt.kind === 'task') setDragTask(dt.task!); }} onDragEnd={onDragEnd} onDragCancel={() => setDragTask(null)}>
          <div className="grid gap-4 xl:grid-cols-[1fr_20rem] 2xl:grid-cols-[1fr_22rem]">
            <Card className="overflow-hidden p-0 sm:p-0">
              <div className="overflow-x-auto">
                <div style={{ minWidth: view === 'day' ? undefined : 40 + days.length * colMin }}>
                  <div className="sticky top-0 z-20 border-b border-line bg-surface">
                    <div className="flex">
                      <div className="w-10 shrink-0" />
                      {days.map((day) => {
                        const isToday = day === dayKey();
                        const pm = sum(d.blocks.filter((b) => dayKey(new Date(b.start)) === day), minutesOf);
                        const rm = sum(d.sessions.filter((s) => dayKey(new Date(s.start)) === day), (s) => s.durationSec / 60);
                        return (
                          <button key={day} className="min-w-0 flex-1 border-l border-line px-1 py-1.5 text-center" onClick={() => { setCursor(parseDay(day)); setView('day'); }}>
                            <div className={clsx('text-[11px] font-black uppercase', isToday ? 'text-accent' : 'text-muted')}>{fmt(day, view === 'day' ? 'EEEE' : 'EEE')}</div>
                            <div className={clsx('mx-auto grid h-8 w-8 place-items-center rounded-full text-lg font-black', isToday && 'bg-accent text-white')}>{fmt(day, 'd')}</div>
                            {view === 'day' && (pm > 0 || rm > 0) && <div className="text-[11px] font-bold text-muted">{minutesLabel(pm)} prévues · <span className="text-good">{minutesLabel(rm)} faites</span></div>}
                            {mode === 'both' && <div className={clsx('mt-1 grid text-[10px] font-black uppercase', view === 'day' ? 'grid-cols-[3fr_2fr]' : 'grid-cols-2')}><span className="text-accent">Prévu</span><span className="text-good">Fait</span></div>}
                          </button>
                        );
                      })}
                    </div>
                    <TopStrip days={days} byDay={top.byDay} week={top.week} narrow={view === 'week'} />
                  </div>
                  <HourPx.Provider value={hourPx}>
                  <div className="relative flex max-h-[calc(100dvh-9rem)] overflow-y-auto pt-2" ref={(el) => { if (el && !el.dataset.scrolled) { el.scrollTop = (Math.max(START_H, new Date().getHours() - 1) - START_H) * hourPx; el.dataset.scrolled = '1'; } }}>
                    <HourRuler />
                    {days.map((day) => (
                      <div key={day} className={clsx('grid flex-1 border-l border-line', lanes.length === 2 ? (view === 'day' ? 'grid-cols-[3fr_2fr]' : 'grid-cols-2') : 'grid-cols-1')}>
                        {lanes.map((lane) => (
                          <div key={lane} className={clsx(lane === 'real' && lanes.length === 2 && 'border-l border-dashed border-line')}>
                            <DayColumn
                              day={day}
                              lane={lane}
                              blocks={d.blocks.filter((b) => dayKey(new Date(b.start)) === day)}
                              sessions={d.sessions.filter((s) => dayKey(new Date(s.start)) === day)}
                              onEmpty={onEmpty}
                              onOpenBlock={(b) => setBlockDraft(b)}
                              onOpenSession={(s: TimeSession) => setSessionDraft(s)}
                            />
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                  </HourPx.Provider>
                </div>
              </div>
            </Card>
            <Card className="h-fit space-y-3 xl:sticky xl:top-20">
              <div className="flex items-center justify-between">
                <div className="font-black">À caser ({soonList.length + laterList.length})</div>
                <button className="btn-ghost btn-sm" onClick={() => setBlockDraft({ start: new Date().toISOString(), end: new Date(Date.now() + 3600000).toISOString(), title: '' })}><Plus size={14} /></button>
              </div>
              <p className="text-xs text-muted">Toutes tes tâches sans créneau. Glisse-en une dans l’agenda pour lui donner une heure (sur téléphone : appui long puis glisse). Ce qui a déjà un jour est en haut de l’agenda.</p>
              <input className="input !py-2 text-sm" value={caseQ} onChange={(e) => setCaseQ(e.target.value)} placeholder="Chercher une tâche…" aria-label="Chercher une tâche à caser" />
              <div className="max-h-[50vh] space-y-1.5 overflow-y-auto xl:max-h-[calc(100dvh-19rem)]">
                {soonList.length > 0 && <div className="label pt-1">À faire bientôt ({soonList.length})</div>}
                {soonList.map((t) => <DraggableTask key={t.id} task={t} />)}
                {laterList.length > 0 && <div className="label pt-2">Plus tard ou « un jour » ({laterList.length})</div>}
                {laterList.map((t) => <DraggableTask key={t.id} task={t} />)}
                {!soonList.length && !laterList.length && <p className="text-sm text-muted">{caseQ.trim() ? 'Aucune tâche ne correspond.' : 'Tout est déjà casé.'}</p>}
              </div>
            </Card>
          </div>
          <DragOverlay>{dragTask && <div className="rounded-xl bg-accent px-3 py-2 text-sm font-bold text-white shadow-xl">{dragTask.title}</div>}</DragOverlay>
        </DndContext>
      )}

      {view === 'month' && <MonthView cursor={cursor} onPick={(day) => { setCursor(parseDay(day)); setView('day'); }} />}

      {view === 'compare' && (
        <Card>
          <div className="mb-3 flex items-center gap-2">
            <span className="font-black">Comparaison idéal / réel</span>
          </div>
          <CompareTable rows={rows} />
        </Card>
      )}

      {view === 'heat' && <HeatView />}

      <BlockDialog draft={blockDraft} onClose={() => setBlockDraft(null)} />
      <SessionDialog draft={sessionDraft} onClose={() => setSessionDraft(null)} />
      {auto && <AutoPlanDialog onClose={() => setAuto(false)} />}
      {disrupted && <DisruptedDialog weekStart={startOfWeek(new Date(), WEEK_OPTS)} onClose={() => setDisrupted(false)} />}
    </div>
  );
}

function MonthView({ cursor, onPick }: { cursor: Date; onPick: (day: string) => void }) {
  const { d } = useLife();
  const start = startOfWeek(startOfMonth(cursor), WEEK_OPTS);
  const end = endOfWeek(endOfMonth(cursor), WEEK_OPTS);
  const cells: string[] = [];
  for (let x = start; x <= end; x = addDays(x, 1)) cells.push(dayKey(x));
  const month = dayKey(cursor).slice(0, 7);
  const today = dayKey();
  return (
    <Card className="p-2 sm:p-4">
      <div className="grid grid-cols-7 gap-1 text-center text-xs font-black uppercase text-muted">
        {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((x) => <div key={x}>{x}</div>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {cells.map((k) => {
          const pm = sum(d.blocks.filter((b) => dayKey(new Date(b.start)) === k), minutesOf);
          const rm = sum(d.sessions.filter((s) => dayKey(new Date(s.start)) === k), (s) => s.durationSec / 60);
          const due = d.tasks.filter((t) => t.dueDate === k && t.status !== 'done' && t.status !== 'dropped');
          const done = d.tasks.filter((t) => t.completedAt && dayKey(new Date(t.completedAt)) === k).length;
          const rest = d.dayMarks.find((m) => m.id === k)?.rest;
          return (
            <button key={k} onClick={() => onPick(k)} className={clsx('min-h-20 rounded-xl border-2 p-1 text-left transition hover:border-accent sm:min-h-24 sm:p-1.5', k.slice(0, 7) !== month ? 'border-transparent opacity-40' : 'border-line', k === today && 'border-accent bg-accent/5')}>
              <div className="flex items-center justify-between text-xs font-black">{Number(k.slice(8))}{rest && <span title="Repos">🛌</span>}</div>
              {(pm > 0 || rm > 0) && (
                <div className="mt-1 space-y-0.5">
                  <ProgressBar value={pm ? Math.min(1, pm / 480) : 0} height={4} color="color-mix(in oklab, var(--accent) 60%, transparent)" showOver={false} />
                  <ProgressBar value={rm ? Math.min(1, rm / 480) : 0} height={4} color="var(--good)" showOver={false} />
                </div>
              )}
              {rm > 0 && <div className="mt-0.5 hidden text-[10px] font-bold text-good sm:block">{minutesLabel(rm)}</div>}
              {done > 0 && <div className="text-[10px] font-bold text-muted">✓ {done}</div>}
              {due.slice(0, 2).map((t) => <div key={t.id} className="truncate rounded bg-orange-500/15 px-1 text-[10px] font-bold text-orange-600">⏰ {t.title}</div>)}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex gap-4 text-xs text-muted"><span><span className="mr-1 inline-block h-2 w-4 rounded bg-accent/60" />Prévu</span><span><span className="mr-1 inline-block h-2 w-4 rounded bg-good" />Réel</span><span>⏰ Échéance</span></div>
    </Card>
  );
}

function HeatView() {
  const { d } = useLife();
  const [cat, setCat] = useState<string>('');
  const sessions = cat ? d.sessions.filter((s) => (s.categoryId ?? d.tasks.find((t) => t.id === s.taskId)?.categoryId ?? d.goals.find((g) => g.id === s.goalId)?.categoryId) === cat) : d.sessions;
  const values = minutesByDay(sessions);
  const color = d.categories.find((c) => c.id === cat)?.color;
  return (
    <Card className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-black">🔥 Mon activité réelle sur un an</div>
        <select className="input w-auto py-1.5 text-sm" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">Toutes les catégories</option>
          {d.categories.map((c) => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
        </select>
      </div>
      <Heatmap values={values} weeks={53} color={color} />
      <p className="text-sm text-muted">Chaque case est une journée ; plus elle est intense, plus tu as chronométré de temps réel. {minutesLabel(sum([...values.values()], (x) => x))} au total.</p>
    </Card>
  );
}
