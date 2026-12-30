import { useMemo, useRef, useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { addDays, addMonths, addWeeks, endOfDay, startOfMonth, startOfWeek, endOfMonth, endOfWeek } from 'date-fns';
import { DndContext, useDraggable, type DragStartEvent, DragOverlay } from '@dnd-kit/core';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Wand2, CloudRain, RefreshCw, GripVertical, Plus, ZoomIn, ZoomOut } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { PlanBlock, Task, TimeSession } from '@/db/types';
import { Card, Chip, Segmented } from '@/ui/kit';
import { DayColumn, HourRuler, HourPx, START_H, Tiny } from '@/components/agenda/TimeGrid';
import { columnAt, getGhost, setGhost, useGhost, useHoldSensors, type Lane } from '@/components/agenda/drag';
import { droppedStart, minuteAt, movedStart, swipeDir } from '@/domain/agendaMove';
import { buzz } from '@/lib/feedback';
import { BlockDialog, SessionDialog, type BlockDraft, type SessionDraft } from '@/components/agenda/dialogs';
import { AutoPlanDialog, DisruptedDialog } from '@/components/agenda/PlannerDialogs';
import { TopStrip } from '@/components/agenda/TopStrip';
import { topTasks, toSchedule } from '@/domain/agendaTop';
import { blockCategory, comparePlanReal, minutesByDay, minutesOf, sessionCategory, sessionLabel, type CompareRow } from '@/domain/time';
import { Heatmap } from '@/components/charts';
import { addSession, createBlock, updateBlock, updateSession } from '@/db/actions';
import { dayKey, fmt, minutesLabel, parseDay, sum, pct, local } from '@/lib/util';
import { googleReady, syncFromGoogle, connectGoogle } from '@/lib/google';
import { useCapability } from '@/lib/host';
import { toast } from '@/lib/events';
import { findConflicts } from '@/domain/scheduler';
import { WEEK_OPTS } from '@/domain/periods';

type View = 'day' | 'three' | 'week' | 'month' | 'compare' | 'heat';
/** Hauteurs d'une heure proposées par le zoom (px). */
const ZOOMS = [52, 76, 104, 140];
const ZOOM_KEY = 'lifeos-agenda-zoom';
const VIEW_KEY = 'lifeos-agenda-view';
const MODE_KEY = 'lifeos-agenda-mode';
type Mode = 'plan' | 'real' | 'both';

function DraggableTask({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `task:${task.id}`, data: { kind: 'task', task } });
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={clsx('hold flex cursor-grab items-start gap-2 rounded-xl border-2 border-line bg-card px-2 py-1.5 text-sm active:cursor-grabbing', isDragging && 'opacity-40')}>
      <GripVertical size={14} className="mt-0.5 shrink-0 text-muted" />
      <span className="min-w-0 flex-1 break-words font-semibold leading-snug">{task.title}</span>
      {task.estimateMin && <span className="shrink-0 whitespace-nowrap text-xs text-muted">{minutesLabel(task.estimateMin)}</span>}
    </div>
  );
}

/** Tâche tenue : elle s'efface dès que l'aperçu apparaît dans la grille, pour laisser lire l'heure. */
function HeldTask({ title }: { title: string }) {
  const g = useGhost();
  return <div className={clsx('rounded-xl bg-accent px-3 py-2 text-sm text-white shadow-xl transition-opacity', g && 'opacity-0')}>{title}</div>;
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
        <div className="rounded-2xl bg-soft p-3"><div className="label">Prévu</div><div className="t-title text-xl font-black">{minutesLabel(planned)}</div>{soFar < planned - 1 && <div className="text-xs text-muted">dont {minutesLabel(soFar)} déjà passées</div>}</div>
        <div className="rounded-2xl bg-soft p-3"><div className="label">Réel</div><div className="t-title text-xl font-black">{minutesLabel(real)}</div></div>
        <div className="rounded-2xl bg-soft p-3"><div className="label">Prévu tenu jusqu’ici</div><div className="t-title text-xl font-black">{soFar ? pct(onPlan / soFar) : '—'}</div></div>
        <div className="rounded-2xl bg-soft p-3"><div className="label">Imprévus</div><div className="t-title text-xl font-black">{minutesLabel(unplanned)}</div></div>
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
                {r.ratio !== null && <span className="t-title text-lg font-black" style={{ color: st.color }}>{pct(r.ratio)}</span>}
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
  const [view, setViewRaw] = useState<View>(() => {
    if (jour) return params.get('vue') === 'mois' ? 'month' : 'day';
    const saved = local.get(VIEW_KEY);
    return saved === 'day' || saved === 'three' || saved === 'week' || saved === 'month' ? saved : window.innerWidth < 640 ? 'day' : 'week';
  });
  const setView = (v: View) => { setViewRaw(v); local.set(VIEW_KEY, v); };
  const grid = view === 'day' || view === 'three' || view === 'week';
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
      setViewRaw(params.get('vue') === 'mois' ? 'month' : 'day');
    }
    if (params.get('mode') || params.get('plan') || j) setParams({}, { replace: true });
  }, [params]); // eslint-disable-line react-hooks/exhaustive-deps

  const sensors = useHoldSensors();

  const days = useMemo(() => {
    if (view === 'day') return [dayKey(cursor)];
    if (view === 'three') return [0, 1, 2].map((i) => dayKey(addDays(cursor, i)));
    const ws = startOfWeek(cursor, WEEK_OPTS);
    return Array.from({ length: 7 }, (_, i) => dayKey(addDays(ws, i)));
  }, [view, cursor]);

  const range = useMemo(() => {
    if (view === 'month' || view === 'heat') return { start: startOfMonth(cursor), end: endOfMonth(cursor) };
    if (view === 'day' || view === 'three') return { start: parseDay(days[0]), end: endOfDay(parseDay(days[days.length - 1])) };
    return { start: startOfWeek(cursor, WEEK_OPTS), end: endOfWeek(cursor, WEEK_OPTS) };
  }, [view, cursor, days]);

  const inRange = <T extends { start: string }>(x: T) => {
    const t = new Date(x.start);
    return t >= range.start && t <= range.end;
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
    .filter((t) => !(grid && inTop.has(t.id)));
  // tout le reste (plus tard, « un jour », étapes suivantes) : aussi à portée de main pour le caler
  const soonIds = new Set(unscheduled.map((t) => t.id));
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const hit = (t: Task) => !caseQ.trim() || norm(t.title).includes(norm(caseQ.trim()));
  const soonList = unscheduled.filter(hit);
  const laterList = notPlanned
    .filter((t) => !soonIds.has(t.id) && !inTop.has(t.id) && hit(t))
    .sort((a, b) => (a.dueDate ?? a.plannedDate ?? a.startDate ?? '9999').localeCompare(b.dueDate ?? b.plannedDate ?? b.startDate ?? '9999') || a.order - b.order);

  const shift = (n: number) => setCursor((c) => (view === 'day' ? addDays(c, n) : view === 'three' ? addDays(c, 3 * n) : view === 'week' || view === 'compare' ? addWeeks(c, n) : addMonths(c, n)));
  const phone = window.innerWidth < 640;
  // comme Google Agenda : le mois en grand (« déc. – janv. 2027 » quand la semaine est à cheval)
  const [first, last] = view === 'month' || view === 'heat' || view === 'compare' ? [cursor, cursor] : [parseDay(days[0]), parseDay(days[days.length - 1])];
  const title = first.getMonth() === last.getMonth() ? fmt(first, 'MMMM yyyy') : `${fmt(first, 'MMM')} – ${fmt(last, 'MMM yyyy')}`;
  const tiny = phone && view === 'week' && mode !== 'both';
  const strip = phone && view === 'day';
  const weekOfCursor = Array.from({ length: 7 }, (_, i) => dayKey(addDays(startOfWeek(cursor, WEEK_OPTS), i)));

  const onEmpty = (lane: Lane, day: string, minute: number) => {
    const start = new Date(parseDay(day).getTime() + minute * 60000).toISOString();
    const end = new Date(parseDay(day).getTime() + (minute + 60) * 60000).toISOString();
    if (lane === 'plan') setBlockDraft({ start, end, title: '' });
    else setSessionDraft({ start, end });
  };

  // ---- Déplacer : position du doigt (ou de la souris), et ce qu'on tient ----
  type Held = { kind: 'task'; task: Task } | { kind: 'block'; block: PlanBlock } | { kind: 'session'; session: TimeSession };
  const point = useRef({ x: 0, y: 0 });
  const held = useRef<{ data: Held; grab: number; start: number; dur: number; title: string; color: string } | null>(null);
  const stopTracking = useRef<(() => void) | null>(null);
  useEffect(() => () => { stopTracking.current?.(); setGhost(null); }, []);

  const onDragStart = (e: DragStartEvent) => {
    const data = e.active.data.current as Held;
    const ev = e.activatorEvent as MouseEvent & TouchEvent;
    const p = ev.touches?.[0] ?? ev;
    point.current = { x: p.clientX, y: p.clientY };
    const track = (m: MouseEvent | TouchEvent) => {
      const q = 'touches' in m ? m.touches[0] : m;
      if (q) point.current = { x: q.clientX, y: q.clientY };
    };
    window.addEventListener('mousemove', track, true);
    window.addEventListener('touchmove', track, { capture: true, passive: true });
    stopTracking.current = () => { window.removeEventListener('mousemove', track, true); window.removeEventListener('touchmove', track, true); stopTracking.current = null; };
    const col = columnAt(p.clientX, p.clientY);
    const grab = col ? minuteAt(col.y, hourPx, START_H) : 0;
    const colorOf = (id?: string) => d.categories.find((c) => c.id === id)?.color ?? 'var(--no-cat)';
    if (data.kind === 'task') {
      setDragTask(data.task);
      held.current = { data, grab: 0, start: 0, dur: data.task.estimateMin ?? 60, title: data.task.title, color: colorOf(data.task.categoryId) };
    } else {
      const x = data.kind === 'block' ? data.block : data.session;
      const s = new Date(x.start);
      held.current = {
        data, grab, start: s.getHours() * 60 + s.getMinutes(), dur: (new Date(x.end).getTime() - s.getTime()) / 60000,
        title: data.kind === 'block' ? data.block.title : sessionLabel(data.session, graph),
        color: data.kind === 'block' ? data.block.color ?? colorOf(blockCategory(data.block, graph)) : colorOf(sessionCategory(data.session, graph)),
      };
    }
    buzz(15);
    onDragMove();
  };
  const onDragMove = () => {
    const h = held.current;
    if (!h) return;
    const col = columnAt(point.current.x, point.current.y);
    if (!col) return setGhost(null);
    const at = minuteAt(col.y, hourPx, START_H);
    // un rendez-vous prévu reste dans « Prévu », ce qui est fait reste dans « Fait » : seuls le jour et l'heure changent
    const lane: Lane = h.data.kind === 'task' ? col.lane : h.data.kind === 'block' ? 'plan' : 'real';
    setGhost({ lane, day: col.day, start: h.data.kind === 'task' ? droppedStart(at) : movedStart(h.start, h.grab, at), dur: h.dur, title: h.title, color: h.color });
  };
  const endDrag = () => {
    stopTracking.current?.();
    setDragTask(null);
    setGhost(null);
    held.current = null;
  };
  const onDragEnd = async () => {
    onDragMove();
    const h = held.current;
    const g = getGhost();
    endDrag();
    if (!h || !g) return;
    const start = new Date(parseDay(g.day).getTime() + g.start * 60000);
    const end = new Date(start.getTime() + h.dur * 60000);
    const times = { start: start.toISOString(), end: end.toISOString() };
    if (h.data.kind === 'task') {
      const t = h.data.task;
      if (g.lane === 'plan') {
        await createBlock({ ...times, title: t.title, taskId: t.id, goalId: t.goalId ?? undefined, categoryId: t.categoryId });
        toast('Tâche planifiée ✓', 'good');
      } else {
        await addSession({ ...times, taskId: t.id, goalId: t.goalId ?? undefined });
        toast('Activité réelle enregistrée ✓', 'good');
      }
      return;
    }
    const old = h.data.kind === 'block' ? h.data.block : h.data.session;
    // appui long sans bouger : rien ne change
    if (g.start === h.start && g.day === dayKey(new Date(old.start))) return;
    if (h.data.kind === 'block') await updateBlock(old.id, times);
    else await updateSession(old.id, times);
    toast(`Déplacé : ${fmt(start, 'EEE d MMM')} à ${fmt(start, 'HH:mm')} ✓`, 'good');
  };

  // ---- Balayer vers la gauche ou la droite pour changer de jour ----
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const onTouchStart = (e: React.TouchEvent) => {
    swipe.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  };
  const onTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const s = swipe.current;
    swipe.current = null;
    const box = e.currentTarget;
    if (!s || held.current || box.scrollWidth > box.clientWidth + 2) return;
    const q = e.changedTouches[0];
    const dir = swipeDir(q.clientX - s.x, q.clientY - s.y, Date.now() - s.t);
    if (dir) shift(dir);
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
  const colMin = view === 'day' || phone && mode !== 'both' ? 0 : mode === 'both' ? 150 : 92;

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h1 className="h-page !text-[30px] sm:!text-[46px] first-letter:uppercase">{title}</h1>
        {view !== 'heat' && (
          <div className="ml-auto flex items-center gap-1 sm:ml-2">
            <button className="btn-soft btn-sm max-sm:!px-2.5" onClick={() => setCursor(new Date())} aria-label="Aujourd’hui">
              <span className="max-sm:hidden">Aujourd’hui</span>
              <span className="grid h-[18px] w-[18px] place-items-center rounded-[5px] border-[1.5px] border-current text-[10px] leading-none sm:hidden">{new Date().getDate()}</span>
            </button>
            <button className="btn-ghost btn-sm !px-2" onClick={() => shift(-1)} aria-label="Précédent"><ChevronLeft size={18} /></button>
            <button className="btn-ghost btn-sm !px-2" onClick={() => shift(1)} aria-label="Suivant"><ChevronRight size={18} /></button>
          </div>
        )}
        <Segmented className="lg:ml-auto" value={view} onChange={setView} options={[{ value: 'day', label: 'Jour' }, { value: 'three', label: '3 jours' }, { value: 'week', label: 'Semaine' }, { value: 'month', label: 'Mois' }, { value: 'compare', label: 'Bilan' }, { value: 'heat', label: 'Activité' }]} />
      </div>
      <div className="scrollbar-none -mx-4 mb-3 flex items-center gap-2 overflow-x-auto px-4 [&>*]:shrink-0">
        {grid && <Segmented value={mode} onChange={setMode} options={[{ value: 'plan', label: 'Prévu' }, { value: 'real', label: 'Fait' }, { value: 'both', label: 'Les deux' }]} />}
        {grid && (
          <div className="flex items-center gap-1">
            <button className="btn-soft btn-sm" onClick={() => zoom(-1)} disabled={hourPx === ZOOMS[0]} aria-label="Réduire l’agenda"><ZoomOut size={16} /></button>
            <button className="btn-soft btn-sm" onClick={() => zoom(1)} disabled={hourPx === ZOOMS[ZOOMS.length - 1]} aria-label="Agrandir l’agenda"><ZoomIn size={16} /></button>
          </div>
        )}
        <button className="btn-primary btn-sm sm:ml-auto" onClick={() => setAuto(true)}><Wand2 size={16} /> Planifier pour moi</button>
        <button className="btn-soft btn-sm" onClick={() => setDisrupted(true)}><CloudRain size={16} /> Semaine imprévue</button>
        {(d.settings.google.clientId || hasConnector) && <button className="btn-soft btn-sm" onClick={sync} disabled={syncing}><RefreshCw size={16} className={syncing ? 'animate-spin' : ''} /> Google</button>}
      </div>

      {conflicts.length > 0 && grid && (
        <details className="mb-3 rounded-2xl bg-warn/10 px-3 py-1.5 text-xs font-bold text-warn">
          <summary className="cursor-pointer">{conflicts.length} créneau{conflicts.length > 1 ? 'x' : ''} se chevauche{conflicts.length > 1 ? 'nt' : ''} (voir)</summary>
          <div className="mt-1 space-y-0.5 font-semibold">{conflicts.slice(0, 8).map(([a, b]) => <div key={a.id + b.id}>« {a.title} » / « {b.title} » · {fmt(a.start, 'EEE HH:mm')}</div>)}</div>
        </details>
      )}

      {grid && (
        <DndContext sensors={sensors} autoScroll={{ threshold: { x: 0, y: 0.08 }, acceleration: 5 }} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={endDrag}>
          <div className="grid gap-4 min-[1400px]:grid-cols-[1fr_18rem] 2xl:grid-cols-[1fr_20rem]">
            <Card className="!overflow-hidden !p-0 max-sm:-mx-2">
              <div className="overflow-x-auto" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
                <div style={{ minWidth: view === 'day' ? undefined : 40 + days.length * colMin }}>
                  <div className="sticky top-0 z-20 border-b border-line bg-surface">
                    {strip && (
                      <div className="grid grid-cols-7 px-1 pt-1.5">
                        {weekOfCursor.map((day) => (
                          <button key={day} className="flex flex-col items-center gap-0.5 pb-1" onClick={() => setCursor(parseDay(day))} aria-label={fmt(day, 'EEEE d MMMM')} aria-current={day === days[0] ? 'date' : undefined}>
                            <span className={clsx('text-[11px] uppercase', day === dayKey() ? 'text-accent' : 'text-muted')}>{fmt(day, 'EEEEE')}</span>
                            <span className={clsx('grid h-8 w-8 place-items-center rounded-full text-[15px]', day === dayKey() ? 'bg-accent text-white' : day === days[0] && 'bg-accent/20', day === days[0] && day === dayKey() && 'ring-2 ring-accent/30')}>{fmt(day, 'd')}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    <div className={clsx('flex', strip && mode !== 'both' && !blocks.length && !sessions.length && 'hidden')}>
                      <div className="w-10 shrink-0" />
                      {days.map((day) => {
                        const isToday = day === dayKey();
                        const pm = sum(d.blocks.filter((b) => dayKey(new Date(b.start)) === day), minutesOf);
                        const rm = sum(d.sessions.filter((s) => dayKey(new Date(s.start)) === day), (s) => s.durationSec / 60);
                        return (
                          <button key={day} className="min-w-0 flex-1 border-l border-line px-1 py-1.5 text-center" onClick={() => { setCursor(parseDay(day)); setView('day'); }}>
                            {!strip && <div className={clsx('text-[11px] uppercase', isToday ? 'text-accent' : 'text-muted')}>{fmt(day, view === 'day' ? 'EEEE' : tiny ? 'EEEEE' : 'EEE')}</div>}
                            {!strip && <div className={clsx('mx-auto grid place-items-center rounded-full', tiny ? 'h-7 w-7 text-sm' : 'h-9 w-9 text-xl', isToday && 'bg-accent text-white')}>{fmt(day, 'd')}</div>}
                            {view === 'day' && (pm > 0 || rm > 0) && <div className="text-[11px] text-muted">{minutesLabel(pm)} prévues · <span className="text-good">{minutesLabel(rm)} faites</span></div>}
                            {mode === 'both' && <div className={clsx('mt-1 grid text-[10px] font-black uppercase', view === 'day' ? 'grid-cols-[3fr_2fr]' : 'grid-cols-2')}><span className="text-accent">Prévu</span><span className="text-good">Fait</span></div>}
                          </button>
                        );
                      })}
                    </div>
                    <TopStrip days={days} byDay={top.byDay} week={top.week} narrow={view !== 'day'} tiny={tiny} phone={phone} />
                  </div>
                  <HourPx.Provider value={hourPx}><Tiny.Provider value={tiny}>
                  <div className="relative flex max-h-[calc(100dvh-15rem)] min-h-80 overflow-y-auto overscroll-y-auto lg:max-h-[calc(100dvh-13rem)]" ref={(el) => { if (el && !el.dataset.scrolled) { el.scrollTop = (Math.max(START_H, new Date().getHours() - 1) - START_H) * hourPx; el.dataset.scrolled = '1'; } }}>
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
                  </Tiny.Provider></HourPx.Provider>
                </div>
              </div>
            </Card>
            <Card className="h-fit space-y-3 min-[1400px]:sticky min-[1400px]:top-4">
              <div className="flex items-center justify-between">
                <div className="t-name font-black">À caser ({soonList.length + laterList.length})</div>
                <button className="btn-ghost btn-sm" onClick={() => setBlockDraft({ start: new Date().toISOString(), end: new Date(Date.now() + 3600000).toISOString(), title: '' })}><Plus size={14} /></button>
              </div>
              <p className="text-xs text-muted">Toutes tes tâches sans créneau. Glisse-en une dans l’agenda pour lui donner une heure (sur téléphone : appui long puis glisse). Ce qui a déjà un jour est en haut de l’agenda.</p>
              <input className="input !py-2 text-sm" value={caseQ} onChange={(e) => setCaseQ(e.target.value)} placeholder="Chercher une tâche…" aria-label="Chercher une tâche à caser" />
              <div className="max-h-[50vh] space-y-1.5 overflow-y-auto min-[1400px]:max-h-[calc(100dvh-15rem)]">
                {soonList.length > 0 && <div className="label pt-1">À faire bientôt ({soonList.length})</div>}
                {soonList.map((t) => <DraggableTask key={t.id} task={t} />)}
                {laterList.length > 0 && <div className="label pt-2">Plus tard ou « un jour » ({laterList.length})</div>}
                {laterList.map((t) => <DraggableTask key={t.id} task={t} />)}
                {!soonList.length && !laterList.length && <p className="text-sm text-muted">{caseQ.trim() ? 'Aucune tâche ne correspond.' : 'Tout est déjà casé.'}</p>}
              </div>
            </Card>
          </div>
          <DragOverlay>{dragTask && <HeldTask title={dragTask.title} />}</DragOverlay>
        </DndContext>
      )}

      {view === 'month' && <MonthView cursor={cursor} onPick={(day) => { setCursor(parseDay(day)); setView('day'); }} />}

      {view === 'compare' && (
        <Card>
          <div className="mb-3 flex flex-wrap items-baseline gap-2">
            <span className="t-name font-black">Comparaison idéal / réel</span>
            <span className="text-sm text-muted">semaine du {fmt(startOfWeek(cursor, WEEK_OPTS), 'd MMMM')}</span>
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

/** Mois façon Google Agenda : chaque jour montre ses rendez-vous en petites étiquettes. */
function MonthView({ cursor, onPick }: { cursor: Date; onPick: (day: string) => void }) {
  const { d, graph } = useLife();
  const start = startOfWeek(startOfMonth(cursor), WEEK_OPTS);
  const end = endOfWeek(endOfMonth(cursor), WEEK_OPTS);
  const cells: string[] = [];
  for (let x = start; x <= end; x = addDays(x, 1)) cells.push(dayKey(x));
  const month = dayKey(cursor).slice(0, 7);
  const today = dayKey();
  const MAX = 4;
  const byDay = new Map<string, PlanBlock[]>();
  for (const b of [...d.blocks].sort((a, b) => a.start.localeCompare(b.start))) {
    const k = dayKey(new Date(b.start));
    byDay.set(k, [...(byDay.get(k) ?? []), b]);
  }
  return (
    <Card className="!overflow-hidden !p-0 max-sm:-mx-2">
      <div className="bg-surface/70">
        <div className="grid grid-cols-7 border-b border-line py-1.5 text-center text-[11px] uppercase text-muted">
          {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((x) => <div key={x}>{x}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((k, i) => {
            const rm = sum(d.sessions.filter((s) => dayKey(new Date(s.start)) === k), (s) => s.durationSec / 60);
            const due = d.tasks.filter((t) => t.dueDate === k && t.status !== 'done' && t.status !== 'dropped');
            const done = d.tasks.filter((t) => t.completedAt && dayKey(new Date(t.completedAt)) === k).length;
            const rest = d.dayMarks.find((m) => m.id === k)?.rest;
            const items = [
              ...due.map((t) => ({ id: t.id, text: `⏰ ${t.title}`, color: '#e09a3a' })),
              ...(byDay.get(k) ?? []).map((b) => ({ id: b.id, text: b.title, color: b.color ?? d.categories.find((c) => c.id === blockCategory(b, graph))?.color ?? 'var(--no-cat)' })),
            ];
            return (
              <button key={k} onClick={() => onPick(k)} aria-label={`${fmt(k, 'EEEE d MMMM')}, ${items.length} élément${items.length > 1 ? 's' : ''}`} className={clsx('flex min-h-[92px] flex-col gap-0.5 border-line p-0.5 pb-1 text-left transition-colors hover:bg-soft sm:min-h-28 sm:p-1', i % 7 > 0 && 'border-l', i > 6 && 'border-t')}>
                <span className={clsx('mx-auto grid h-6 w-6 place-items-center rounded-full text-xs', k === today ? 'bg-accent text-white' : k.slice(0, 7) !== month && 'text-muted opacity-60')}>{Number(k.slice(8))}</span>
                {items.slice(0, items.length > MAX ? MAX - 1 : MAX).map((x) => (
                  <span key={x.id} className="block w-full overflow-hidden whitespace-nowrap rounded-[4px] px-1 text-[10px] leading-[15px] sm:text-[11.5px] sm:leading-[18px]" style={{ background: `color-mix(in oklab, ${x.color} 30%, var(--surface))` }}>{x.text}</span>
                ))}
                {items.length > MAX && <span className="px-1 text-[10px] text-muted">+{items.length - MAX + 1}</span>}
                {(rm > 0 || done > 0 || rest) && <span className="mt-auto block w-full truncate px-1 text-[10px] text-good">{rest ? '🛌 ' : ''}{done > 0 ? `✓ ${done} ` : ''}<span className="hidden sm:inline">{rm > 0 ? minutesLabel(rm) : ''}</span></span>}
              </button>
            );
          })}
        </div>
      </div>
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
        <div className="t-name font-black">Mon activité réelle sur un an</div>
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
