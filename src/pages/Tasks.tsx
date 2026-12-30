import { useMemo, useState, type ReactNode } from 'react';
import { Plus, Wand2, GripVertical, Play, ChevronDown } from 'lucide-react';
import { differenceInCalendarDays } from 'date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { DndContext, PointerSensor, TouchSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import clsx from 'clsx';
import type { Task } from '@/db/types';
import { db } from '@/db/db';
import { useLife, useTimer } from '@/db/hooks';
import { setKV } from '@/db/actions';
import { Card, Segmented } from '@/ui/kit';
import { useUI } from '@/components/UIProvider';
import { TaskCheck } from '@/components/BlockDone';
import { AutoPlanDialog } from '@/components/agenda/PlannerDialogs';
import { dayKey, fmt, local, parseDay } from '@/lib/util';
import { byPriority, taskDate, taskHorizon } from '@/domain/horizon';
import { missedTasks } from '@/domain/missed';
import { groupByKind, reorderWithin } from '@/domain/taskKind';

const ORDER_KEY = 'taskPriorityOrder';
type Tab = 'now' | 'later' | 'done';
type View = 'kind' | 'order';
const VIEW_KEY = 'lifeos-tasks-view';
const CLOSED_KEY = 'lifeos-tasks-closed';

/** Petite indication de date, sans rien d'autre. */
function when(t: Task, today: string, missed: boolean, slot?: string): string | null {
  if (missed) return 'à rattraper';
  // un créneau prévu à venir : on montre le jour ET l'heure
  if (slot) {
    const n = differenceInCalendarDays(new Date(slot), parseDay(today));
    return `${n === 0 ? 'aujourd’hui' : n === 1 ? 'demain' : n < 7 ? fmt(slot, 'EEEE') : fmt(slot, 'd MMM')} ${fmt(slot, 'HH:mm')}`;
  }
  const d = taskDate(t);
  if (!d) return null;
  const n = differenceInCalendarDays(parseDay(d), parseDay(today));
  if (n < 0) return 'à rattraper';
  if (n === 0) return t.plannedDate === today ? 'aujourd’hui, sans heure' : 'aujourd’hui';
  if (n === 1) return 'demain';
  if (n < 7) return fmt(parseDay(d), 'EEEE');
  return fmt(parseDay(d), 'd MMM');
}

function SortRow({ task, hint }: { task: Task; hint: string | null }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: task.id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={clsx(isDragging && 'relative z-10 rounded-2xl shadow-xl ring-2 ring-accent/40')}>
      <Row task={task} hint={hint} handle={
        <button ref={setActivatorNodeRef} {...attributes} {...listeners} className="grid h-9 w-7 shrink-0 cursor-grab touch-none place-items-center text-muted active:cursor-grabbing" aria-label="Glisser pour changer l’ordre">
          <GripVertical size={18} />
        </button>
      } />
    </div>
  );
}

function Row({ task, hint, handle }: { task: Task; hint: string | null; handle?: ReactNode }) {
  const ui = useUI();
  const timer = useTimer();
  const { d } = useLife();
  const running = timer.status !== 'idle' && timer.taskId === task.id;
  const done = task.status === 'done';
  const cat = d.categories.find((c) => c.id === task.categoryId);
  return (
    <div className={clsx('task-row flex items-center gap-2 rounded-2xl bg-veil/25 py-1.5', handle ? 'px-1' : 'px-2')}>
      {handle}
      <TaskCheck task={task} color={cat?.color} />
      <button className="min-w-0 flex-1 text-left" onClick={() => ui.editTask(task)}>
        <span className={clsx('row-title font-bold leading-snug', done && 'text-muted line-through')}>{task.title}</span>
        {hint && <span className={clsx('ml-2 whitespace-nowrap text-xs font-semibold', hint === 'à rattraper' ? 'text-warn' : 'text-muted')}>{hint}</span>}
      </button>
      {!done && (
        <button
          className={clsx('play grid h-8 w-8 shrink-0 place-items-center rounded-xl', running ? 'bg-red-500 text-white' : 'text-accent/70 hover:bg-accent/10')}
          onClick={() => (running ? ui.stopAndAssign() : ui.start({ taskId: task.id, goalId: task.goalId ?? undefined }))}
          title={running ? 'Terminer la session' : 'Démarrer le chronomètre'}
        >
          {running ? <span className="h-3 w-3 rounded-sm bg-white" /> : <Play size={15} className="fill-current" />}
        </button>
      )}
    </div>
  );
}

/** Une catégorie de tâches, avec son titre qu'on touche pour replier. */
function KindSection({ label, hint, tone, count, closed, onToggle, children }: { label: string; hint: string; tone: number; count: number; closed: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <section className={`tone-${tone} mb-4`}>
      <button type="button" onClick={onToggle} aria-expanded={!closed} className="mb-1.5 flex w-full items-center gap-2 px-1 py-1 text-left">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: 'var(--tone, var(--accent))' }} />
        <span className="font-bold">{label}</span>
        <span className="text-sm text-muted">{count}</span>
        <span className="min-w-0 flex-1 truncate text-right text-xs text-muted">{hint}</span>
        <ChevronDown size={16} className={clsx('shrink-0 text-muted transition', closed && '-rotate-90')} />
      </button>
      {!closed && children}
    </section>
  );
}

/** Mes tâches : rangées par catégorie, ou en une seule liste dans l'ordre que je choisis (je glisse pour réordonner). */
export default function Tasks() {
  const { d } = useLife();
  const ui = useUI();
  const [title, setTitle] = useState('');
  const [auto, setAuto] = useState(false);
  const [tab, setTab] = useState<Tab>('now');
  const [view, setView] = useState<View>(() => (local.get(VIEW_KEY) === 'order' ? 'order' : 'kind'));
  const [closed, setClosed] = useState<string[]>(() => (local.get(CLOSED_KEY) ?? '').split(',').filter(Boolean));
  const changeView = (v: View) => { setView(v); local.set(VIEW_KEY, v); };
  const toggle = (key: string) => {
    const next = closed.includes(key) ? closed.filter((k) => k !== key) : [...closed, key];
    setClosed(next);
    local.set(CLOSED_KEY, next.join(','));
  };
  const today = dayKey();
  const slots = useMemo(() => {
    const nowIso = new Date().toISOString();
    const m = new Map<string, string>();
    for (const b of d.blocks) if (b.taskId && b.end >= nowIso && (!m.has(b.taskId) || b.start < m.get(b.taskId)!)) m.set(b.taskId, b.start);
    return m;
  }, [d.blocks]);
  const saved = useLiveQuery(async () => ((await db.kv.get(ORDER_KEY))?.value as string[] | undefined) ?? [], []) ?? [];

  const { now, later, done, missed } = useMemo(() => {
    const missed = missedTasks(d.tasks, d.blocks);
    const open = d.tasks.filter((t) => !t.suggested && (t.status === 'todo' || t.status === 'doing'));
    const isNow = (t: Task) => missed.has(t.id) || ['week', 'month', 'nodate'].includes(taskHorizon(t, today));
    // ordre par défaut : à rattraper, puis les plus importantes / urgentes
    const auto = (a: Task, b: Task) => Number(missed.has(b.id)) - Number(missed.has(a.id)) || byPriority(a, b);
    const pos = new Map(saved.map((id, i) => [id, i]));
    // les nouvelles tâches (jamais rangées) arrivent en haut ; le reste suit mon ordre
    const now = open.filter(isNow).sort((a, b) => (pos.get(a.id) ?? -1) - (pos.get(b.id) ?? -1) || auto(a, b));
    const later = open.filter((t) => !isNow(t)).sort((a, b) => (taskDate(a) ?? '9999').localeCompare(taskDate(b) ?? '9999'));
    const done = d.tasks.filter((t) => t.status === 'done' && t.completedAt && differenceInCalendarDays(new Date(), new Date(t.completedAt)) <= 7)
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return { now, later, done, missed };
  }, [d.tasks, d.blocks, today, saved]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 120, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const onDragEnd = (group: Task[]) => async (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const ids = group.map((t) => t.id);
    const moved = arrayMove(ids, ids.indexOf(String(e.active.id)), ids.indexOf(String(e.over.id)));
    const next = reorderWithin(now.map((t) => t.id), ids, moved);
    const keep = saved.filter((id) => !next.includes(id) && d.tasks.some((t) => t.id === id && t.status !== 'done'));
    await setKV(ORDER_KEY, [...next, ...keep]);
  };

  const add = () => {
    ui.editTask({ title: title.trim() || undefined });
    setTitle('');
  };

  const sortable = (list: Task[]) => (
    <Card className="!p-1.5">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd(list)}>
        <SortableContext items={list.map((t) => t.id)} strategy={verticalListSortingStrategy}>
          <div className="divide-y divide-line/60">
            {list.map((t) => <SortRow key={t.id} task={t} hint={when(t, today, missed.has(t.id), slots.get(t.id))} />)}
          </div>
        </SortableContext>
      </DndContext>
    </Card>
  );
  const plain = (list: Task[]) => (
    <Card className="!p-1.5"><div className="divide-y divide-line/60">{list.map((t) => <Row key={t.id} task={t} hint={taskDate(t) ? fmt(parseDay(taskDate(t)!), 'd MMM yyyy') : 'un jour'} />)}</div></Card>
  );
  const sections = (tab: Tab, list: Task[], render: (l: Task[]) => ReactNode) =>
    groupByKind(list, today).map((g) => {
      const key = `${tab}-${g.kind}`;
      return (
        <KindSection key={key} label={g.label} hint={g.hint} tone={g.tone} count={g.tasks.length} closed={closed.includes(key)} onToggle={() => toggle(key)}>
          {render(g.tasks)}
        </KindSection>
      );
    });

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="h-page">Mes tâches</h1>
        <button className="btn-soft btn-sm" onClick={() => setAuto(true)} title="Caler mes tâches dans l’agenda"><Wand2 size={16} /> <span className="hidden sm:inline">Caler dans l’agenda</span></button>
      </div>

      <form className="mb-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input flex-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ajouter une tâche…" />
        <button className="btn-primary" type="submit" aria-label="Ajouter"><Plus size={18} /></button>
      </form>

      <Segmented
        className="mb-3"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'now', label: `À faire (${now.length})` },
          { value: 'later', label: `Plus tard (${later.length})` },
          { value: 'done', label: `Faites (${done.length})` },
        ]}
      />

      {tab !== 'done' && (
        <div className="mb-3 flex items-center gap-3 px-1 text-xs">
          {([['kind', 'Par catégorie'], ['order', tab === 'now' ? 'Mon ordre' : 'Par date']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => changeView(v)} className={clsx('py-1', view === v ? 'font-bold text-accent' : 'text-muted')}>{label}</button>
          ))}
        </div>
      )}

      {tab === 'now' && (
        <>
          <p className="mb-2 text-xs text-muted">{view === 'kind' ? 'Touche une tâche pour changer sa catégorie. Glisse avec ⠿ pour changer l’ordre.' : 'La plus importante en haut. Glisse avec ⠿ pour changer l’ordre.'}</p>
          {!now.length ? <p className="text-sm text-muted">Rien à faire pour l’instant 🙂</p> : view === 'kind' ? sections('now', now, sortable) : sortable(now)}
        </>
      )}

      {tab === 'later' && (
        <>
          <p className="mb-2 text-xs text-muted">Les dates lointaines et les idées « un jour ». Pas besoin d’y penser maintenant.</p>
          {!later.length ? <p className="text-sm text-muted">Rien pour plus tard.</p> : view === 'kind' ? sections('later', later, plain) : plain(later)}
        </>
      )}

      {tab === 'done' && (
        done.length ? (
          <Card className="!p-1.5"><div className="divide-y divide-line/60">{done.map((t) => <Row key={t.id} task={t} hint={null} />)}</div></Card>
        ) : <p className="text-sm text-muted">Les tâches cochées ces 7 derniers jours apparaîtront ici.</p>
      )}

      {auto && <AutoPlanDialog onClose={() => setAuto(false)} />}
    </div>
  );
}
