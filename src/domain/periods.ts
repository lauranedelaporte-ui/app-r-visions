import {
  addDays, endOfMonth, endOfWeek, endOfYear, getISOWeek, getISOWeekYear, startOfMonth, startOfWeek, startOfYear, endOfQuarter, startOfQuarter,
} from 'date-fns';
import type { PeriodType } from '@/db/types';
import { dayKey } from '@/lib/util';

export const WEEK_OPTS = { weekStartsOn: 1 as const };

export interface Range {
  start: Date; // inclus
  end: Date; // inclus (fin de journée)
}

export function weekRange(d = new Date()): Range {
  return { start: startOfWeek(d, WEEK_OPTS), end: endOfWeek(d, WEEK_OPTS) };
}
export function monthRange(d = new Date()): Range {
  return { start: startOfMonth(d), end: endOfMonth(d) };
}
export function yearRange(d = new Date()): Range {
  return { start: startOfYear(d), end: endOfYear(d) };
}
export function quarterRange(d = new Date()): Range {
  return { start: startOfQuarter(d), end: endOfQuarter(d) };
}

export function periodRange(p: PeriodType | undefined, d = new Date()): Range | null {
  switch (p) {
    case 'week':
      return weekRange(d);
    case 'month':
      return monthRange(d);
    case 'year':
      return yearRange(d);
    default:
      return null;
  }
}

export function inRange(iso: string, r: Range | null): boolean {
  if (!r) return true;
  const t = new Date(iso.length === 10 ? iso + 'T12:00:00' : iso).getTime();
  return t >= r.start.getTime() && t <= r.end.getTime();
}

export function dayInRange(day: string, r: Range): boolean {
  return day >= dayKey(r.start) && day <= dayKey(r.end);
}

export function daysOf(r: Range): string[] {
  const out: string[] = [];
  let d = new Date(r.start);
  while (d <= r.end) {
    out.push(dayKey(d));
    d = addDays(d, 1);
  }
  return out;
}

export function weekKey(d = new Date()): string {
  return `${getISOWeekYear(d)}-S${String(getISOWeek(d)).padStart(2, '0')}`;
}
export function monthKey(d = new Date()): string {
  return dayKey(d).slice(0, 7);
}

export const PERIOD_LABEL: Record<PeriodType, string> = {
  total: 'au total',
  week: 'cette semaine',
  month: 'ce mois-ci',
  year: 'cette année',
};
