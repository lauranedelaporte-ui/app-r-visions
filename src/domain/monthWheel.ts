import type { Goal, PlanBlock, Task } from '@/db/types';
import { dayKey } from '@/lib/util';
import { taskDate } from './horizon';

export interface MonthInfo { blocks: number; tasks: number; goals: Goal[]; empty: boolean }

/** L'année affichée à l'ouverture : l'année en cours, ou la suivante en décembre, quand on la prépare. */
export const wheelYear = (now: Date) => now.getFullYear() + (now.getMonth() === 11 ? 1 : 0);

/** Ce qui est déjà noté dans chacun des 12 mois : créneaux de l'agenda, tâches datées à faire, objectifs à cette date. */
export function yearMonths(d: { blocks: PlanBlock[]; tasks: Task[]; goals: Goal[] }, year: number): MonthInfo[] {
  const out: MonthInfo[] = Array.from({ length: 12 }, () => ({ blocks: 0, tasks: 0, goals: [], empty: true }));
  const at = (day?: string) => (day?.startsWith(`${year}-`) ? out[Number(day.slice(5, 7)) - 1] : undefined);
  for (const b of d.blocks) { const m = at(dayKey(new Date(b.start))); if (m) m.blocks++; }
  for (const t of d.tasks) {
    if (t.suggested || t.status === 'done' || t.status === 'dropped') continue;
    const m = at(taskDate(t));
    if (m) m.tasks++;
  }
  for (const g of d.goals) if (g.status === 'active' && !g.suggested) at(g.targetDate)?.goals.push(g);
  for (const m of out) m.empty = !m.blocks && !m.tasks && !m.goals.length;
  return out;
}
