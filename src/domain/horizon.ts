import { endOfMonth, endOfWeek, addMonths, addYears } from 'date-fns';
import type { Task } from '@/db/types';
import { dayKey, parseDay } from '@/lib/util';

/** Quand une tâche est à prévoir, vu d'aujourd'hui. */
export type Horizon = 'week' | 'month' | 'nodate' | 'later' | 'someday';

/** Date qui compte pour la planifier : la plus proche entre la date prévue et l'échéance. */
export function taskDate(t: Task): string | undefined {
  const ds = [t.plannedDate, t.dueDate].filter(Boolean) as string[];
  return ds.length ? ds.sort()[0] : undefined;
}

export function taskHorizon(t: Task, today: string): Horizon {
  const d = taskDate(t);
  if (!d) return t.flexibility === 'optional' ? 'someday' : 'nodate';
  const now = parseDay(today);
  if (d <= dayKey(endOfWeek(now, { weekStartsOn: 1 }))) return 'week';
  if (d <= dayKey(endOfMonth(now))) return 'month';
  return 'later';
}

/** Pour « Plus tard » : le mois prochain, dans l'année, ou plus loin. */
export function laterBucket(t: Task, today: string): 'next-month' | 'year' | 'beyond' {
  const d = taskDate(t) ?? '';
  const now = parseDay(today);
  if (d <= dayKey(endOfMonth(addMonths(now, 1)))) return 'next-month';
  if (d <= dayKey(addYears(now, 1))) return 'year';
  return 'beyond';
}

/** Les plus importantes d'abord, puis les plus urgentes, puis par date. */
export function byPriority(a: Task, b: Task): number {
  return b.importance - a.importance || b.urgency - a.urgency || (taskDate(a) ?? '9999').localeCompare(taskDate(b) ?? '9999') || a.order - b.order;
}
