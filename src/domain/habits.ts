/**
 * Habitudes : calcul des périodes réussies et des séries.
 * Pas de punition : la série affichée est informative, et un jour de repos déclaré ne la casse pas.
 */
import { addDays, addMonths, addWeeks, startOfMonth, startOfWeek } from 'date-fns';
import type { Habit, HabitLog } from '@/db/types';
import { dayKey, parseDay } from '@/lib/util';
import { WEEK_OPTS } from './periods';

export function periodStart(h: Pick<Habit, 'frequency'>, d: Date): Date {
  if (h.frequency === 'weekly') return startOfWeek(d, WEEK_OPTS);
  if (h.frequency === 'monthly') return startOfMonth(d);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function nextPeriod(h: Pick<Habit, 'frequency'>, d: Date, n: number) {
  if (h.frequency === 'weekly') return addWeeks(d, n);
  if (h.frequency === 'monthly') return addMonths(d, n);
  return addDays(d, n);
}

/** Nombre de réalisations (ou minutes si l'habitude a une cible en minutes) sur la période contenant `d`. */
export function periodAmount(h: Habit, logs: HabitLog[], d: Date): number {
  const s = periodStart(h, d);
  const e = nextPeriod(h, s, 1);
  const from = dayKey(s);
  const to = dayKey(addDays(e, -1));
  const mine = logs.filter((l) => l.habitId === h.id && l.date >= from && l.date <= to);
  return h.targetMinutes ? mine.reduce((a, l) => a + (l.minutes ?? 0), 0) : mine.reduce((a, l) => a + l.count, 0);
}

export function periodTarget(h: Habit) {
  return h.targetMinutes ?? Math.max(1, h.targetCount);
}

export function periodDone(h: Habit, logs: HabitLog[], d: Date) {
  return periodAmount(h, logs, d) >= periodTarget(h);
}

export interface HabitStats {
  current: number;
  best: number;
  /** taux de réussite sur les 12 dernières périodes écoulées (hors période en cours) */
  rate: number;
  amountNow: number;
  target: number;
  doneNow: boolean;
}

/**
 * Série en périodes consécutives réussies. La période en cours ne casse pas la série tant qu'elle n'est pas finie.
 * Pour les habitudes quotidiennes, les jours de repos déclarés sont neutres (ni réussis ni manqués).
 */
export function habitStats(h: Habit, logs: HabitLog[], restDays: Set<string> = new Set(), now = new Date()): HabitStats {
  const target = periodTarget(h);
  const amountNow = periodAmount(h, logs, now);
  const doneNow = amountNow >= target;
  const created = periodStart(h, new Date(h.createdAt));
  const firstLog = logs.filter((l) => l.habitId === h.id).map((l) => l.date).sort()[0];
  const origin = firstLog && parseDay(firstLog) < created ? periodStart(h, parseDay(firstLog)) : created;

  let current = doneNow ? 1 : 0;
  let p = nextPeriod(h, periodStart(h, now), -1);
  for (let guard = 0; guard < 2000 && p >= origin; guard++, p = nextPeriod(h, p, -1)) {
    if (h.frequency === 'daily' && restDays.has(dayKey(p))) continue;
    if (periodDone(h, logs, p)) current++;
    else break;
  }

  // meilleure série depuis l'origine
  let best = 0;
  let run = 0;
  let ok = 0;
  let counted = 0;
  const startNow = periodStart(h, now);
  const recentFrom = nextPeriod(h, startNow, -12);
  for (let q = origin, guard = 0; q < startNow && guard < 4000; q = nextPeriod(h, q, 1), guard++) {
    const rest = h.frequency === 'daily' && restDays.has(dayKey(q));
    const done = periodDone(h, logs, q);
    if (done) run++;
    else if (!rest) run = 0;
    best = Math.max(best, run);
    if (q >= recentFrom && !rest) {
      counted++;
      if (done) ok++;
    }
  }
  best = Math.max(best, current);
  return { current, best, rate: counted ? ok / counted : doneNow ? 1 : 0, amountNow, target, doneNow };
}

/** Les trois rythmes, dans l'ordre d'affichage. */
export const RHYTHMS: { value: Habit['frequency']; label: string; now: string }[] = [
  { value: 'daily', label: 'Par jour', now: 'aujourd’hui' },
  { value: 'weekly', label: 'Par semaine', now: 'cette semaine' },
  { value: 'monthly', label: 'Par mois', now: 'ce mois-ci' },
];

/** Le rythme d'une habitude ; sans rythme connu, elle compte par jour (comme dans les calculs). */
export const rhythmOf = (h: Pick<Habit, 'frequency'>): Habit['frequency'] => (h.frequency === 'weekly' || h.frequency === 'monthly' ? h.frequency : 'daily');

/** Dernier jour où l'habitude a été faite dans la période en cours. */
export function lastDoneInPeriod(h: Habit, logs: HabitLog[], now: Date): string | undefined {
  const from = dayKey(periodStart(h, now));
  return logs.filter((l) => l.habitId === h.id && l.date >= from && l.date <= dayKey(now)).map((l) => l.date).sort().pop();
}

export const FREQ_LABEL: Record<Habit['frequency'], string> = { daily: 'par jour', weekly: 'par semaine', monthly: 'par mois' };
export const PERIOD_WORD: Record<Habit['frequency'], [string, string]> = { daily: ['jour', 'jours'], weekly: ['semaine', 'semaines'], monthly: ['mois', 'mois'] };

/** Tout ce qui a été fait depuis le début : des fois, ou des minutes si l'habitude a une cible en minutes. */
export function habitTotal(h: Pick<Habit, 'id' | 'targetMinutes'>, logs: HabitLog[]): number {
  return logs.filter((l) => l.habitId === h.id).reduce((a, l) => a + (h.targetMinutes ? l.minutes ?? 0 : l.count), 0);
}
