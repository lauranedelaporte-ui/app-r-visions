import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Play, Lock, CalendarClock, Clock, Sparkles, Check, X } from 'lucide-react';
import type { Task } from '@/db/types';
import { Checkbox, Chip } from '@/ui/kit';
import { useLife, useTimer } from '@/db/hooks';
import { acceptTask, completeTask, deleteTask, reopenTask } from '@/db/actions';
import { blockingDeps, breadcrumb } from '@/domain/tree';
import { useUI } from './UIProvider';
import { dayKey, fmt, minutesLabel } from '@/lib/util';

export default function TaskRow({ task, showPath = true, compact }: { task: Task; showPath?: boolean; compact?: boolean }) {
  const { graph, d } = useLife();
  const ui = useUI();
  const timer = useTimer();
  const path = showPath ? breadcrumb(graph, task.goalId) : [];
  const blocked = blockingDeps(task, graph);
  const done = task.status === 'done';
  const today = dayKey();
  const overdue = !done && task.dueDate && task.dueDate < today;
  const running = timer.status !== 'idle' && timer.taskId === task.id;
  const cat = d.categories.find((c) => c.id === task.categoryId);

  return (
    <div className={clsx('group flex items-start gap-3 rounded-2xl px-2 py-2 transition hover:bg-soft/70', task.suggested && 'border-2 border-dashed border-accent/40 bg-accent/5')}>
      <div className="pt-0.5">
        {task.suggested ? (
          <span className="grid h-[26px] w-[26px] place-items-center text-accent"><Sparkles size={18} /></span>
        ) : (
          <Checkbox checked={done} onChange={() => (done ? reopenTask(task.id) : completeTask(task.id))} color={cat?.color} />
        )}
      </div>
      <button className="min-w-0 flex-1 text-left" onClick={() => ui.editTask(task)}>
        <div className={clsx('font-bold leading-snug', done && 'text-muted line-through')}>{task.title}</div>
        {!compact && (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {path.length > 0 && (
              <Link to={`/objectifs/${path[path.length - 1].id}`} onClick={(e) => e.stopPropagation()} className="max-w-full truncate text-xs font-semibold text-muted hover:text-accent">
                {path.map((g) => g.title).join(' › ')}
              </Link>
            )}
            {task.estimateMin ? <Chip><Clock size={11} /> {minutesLabel(task.estimateMin)}</Chip> : null}
            {task.dueDate && (
              <Chip color={overdue ? '#ef4444' : task.dueKind === 'deadline' || task.dueKind === 'event' ? '#f97316' : undefined}>
                <CalendarClock size={11} /> {task.dueKind === 'event' ? 'Le' : 'Avant le'} {fmt(task.dueDate, 'd MMM')}
              </Chip>
            )}
            {task.importance === 3 && <Chip color="#7c5cff">Important</Chip>}
            {blocked.length > 0 && <Chip color="#64748b"><Lock size={11} /> après « {blocked[0].title} »</Chip>}
            {task.postponedCount >= 2 && <Chip color="#f59e0b">reportée {task.postponedCount}×</Chip>}
          </div>
        )}
      </button>
      {task.suggested ? (
        <div className="flex gap-1">
          <button className="btn-good btn-sm" onClick={() => acceptTask(task.id)} title="Accepter"><Check size={14} /></button>
          <button className="btn-soft btn-sm" onClick={() => deleteTask(task.id)} title="Refuser"><X size={14} /></button>
        </div>
      ) : (
        !done && (
          <button
            className={clsx('grid h-9 w-9 shrink-0 place-items-center rounded-xl transition', running ? 'bg-red-500 text-white' : 'bg-accent/10 text-accent opacity-80 hover:opacity-100')}
            onClick={() => (running ? ui.stopAndAssign() : ui.start({ taskId: task.id, goalId: task.goalId ?? undefined }))}
            title={running ? 'Terminer la session' : 'Démarrer le chronomètre'}
          >
            {running ? <span className="h-3 w-3 rounded-sm bg-white" /> : <Play size={16} className="fill-current" />}
          </button>
        )
      )}
    </div>
  );
}
