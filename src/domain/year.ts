/** « Mon année en chiffres » : uniquement ce qui est réellement enregistré dans l'app. */
import type { LifeData } from './model';
import { addDays } from 'date-fns';
import { dayKey, parseDay, sum } from '@/lib/util';
import { activeDays } from './gamification';

export interface YearNumbers {
  tasks: number;
  minutes: number;
  habits: number;
  goals: number;
  activeDays: number;
  bestStreak: number;
  /** Actions par jour (tâches terminées + habitudes cochées + séances). */
  byDay: Map<string, number>;
}

type Data = Pick<LifeData, 'tasks' | 'sessions' | 'habitLogs' | 'goals' | 'xp' | 'dayMarks' | 'journal'>;

export function yearNumbers(d: Data, year: number): YearNumbers {
  const inYear = (k: string) => k.startsWith(`${year}-`);
  const day = (iso: string) => dayKey(new Date(iso));
  const byDay = new Map<string, number>();
  const add = (k: string, n = 1) => byDay.set(k, (byDay.get(k) ?? 0) + n);
  const tasks = d.tasks.filter((t) => t.status === 'done' && t.completedAt && inYear(day(t.completedAt)));
  const sessions = d.sessions.filter((s) => inYear(day(s.start)));
  const logs = d.habitLogs.filter((l) => inYear(l.date) && (l.count > 0 || (l.minutes ?? 0) > 0));
  for (const t of tasks) add(day(t.completedAt!));
  for (const s of sessions) add(day(s.start));
  for (const l of logs) add(l.date);
  const active = new Set([...activeDays(d)].filter(inYear));
  return {
    tasks: tasks.length,
    minutes: sum(sessions, (s) => s.durationSec / 60),
    habits: sum(logs, (l) => Math.max(1, l.count)),
    goals: d.goals.filter((g) => g.status === 'done' && g.statusChangedAt && inYear(day(g.statusChangedAt))).length,
    activeDays: active.size,
    bestStreak: longestRun(active),
    byDay,
  };
}

/** Plus longue suite de jours d'affilée. */
function longestRun(days: Set<string>): number {
  let best = 0;
  for (const k of days) {
    if (days.has(dayKey(addDays(parseDay(k), -1)))) continue;
    let n = 1;
    while (days.has(dayKey(addDays(parseDay(k), n)))) n++;
    best = Math.max(best, n);
  }
  return best;
}

/** Années qui contiennent quelque chose, plus l'année en cours. */
export function yearsWithData(d: Data, now = new Date()): number[] {
  const ys = new Set([now.getFullYear()]);
  for (const k of activeDays(d)) if (Number(k.slice(0, 4)) <= now.getFullYear()) ys.add(Number(k.slice(0, 4)));
  return [...ys].sort((a, b) => a - b);
}
