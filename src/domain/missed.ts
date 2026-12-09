import type { PlanBlock, Task } from '@/db/types';
import { tasksForBlock } from '@/domain/time';
import { dayKey } from '@/lib/util';

const WEEK = 7 * 86400e3;

/**
 * Tâches prévues ces 7 derniers jours (créneau passé dans l'agenda, date prévue ou échéance dépassée)
 * et pas encore faites, sans nouveau créneau à venir : à rattraper en priorité.
 */
export function missedTasks(tasks: Task[], blocks: PlanBlock[], now = new Date()): Set<string> {
  const open = tasks.filter((t) => !t.suggested && (t.status === 'todo' || t.status === 'doing'));
  const today = dayKey(now);
  const t0 = now.getTime();
  const past = new Set<string>();
  const future = new Set<string>();
  for (const b of blocks) {
    const s = new Date(b.start).getTime();
    const e = new Date(b.end).getTime();
    if (e >= t0) {
      for (const t of tasksForBlock(b, open)) future.add(t.id);
    } else if (s >= t0 - WEEK) {
      for (const t of tasksForBlock(b, open)) past.add(t.id);
    }
  }
  const out = new Set<string>();
  for (const t of open) {
    if (future.has(t.id)) continue;
    const late = (t.plannedDate && t.plannedDate < today) || (t.dueDate && t.dueDate < today);
    if (past.has(t.id) || late) out.add(t.id);
  }
  return out;
}
