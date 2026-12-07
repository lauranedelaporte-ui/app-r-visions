import { addDays } from 'date-fns';
import type { Task } from '@/db/types';
import { dayKey } from '@/lib/util';
import { taskScore } from './scheduler';

/** Tâches de la journée : prévues aujourd'hui, en retard, ou à échéance très proche. */
export function tasksForDay(tasks: Task[], day = new Date()) {
  const k = dayKey(day);
  const soon = dayKey(addDays(day, 2));
  const open = tasks.filter(
    (t) =>
      !t.suggested &&
      (t.status === 'todo' || t.status === 'doing') &&
      ((t.plannedDate && t.plannedDate <= k) || (t.dueDate && t.dueDate <= soon && (t.dueKind === 'deadline' || t.dueKind === 'event' || !t.dueKind)) || t.status === 'doing'),
  );
  open.sort((a, b) => taskScore(b, day) - taskScore(a, day));
  const doneToday = tasks.filter((t) => t.status === 'done' && t.completedAt && dayKey(new Date(t.completedAt)) === k);
  return { open, doneToday, priorities: open.slice(0, 3) };
}
