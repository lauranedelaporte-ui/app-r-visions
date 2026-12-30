import type { LifeData } from './model';
import type { Graph } from './tree';
import { blocksOfDay, sessionLabel, sessionsForBlock, tasksForBlock } from './time';
import { periodAmount, periodTarget } from './habits';
import { dayKey, parseDay, sum } from '@/lib/util';

export interface Part { done: number; total: number }
export interface DayScore { blocks: Part; tasks: Part; habits: Part; done: number; total: number; /** null : rien de prévu ce jour-là. */ ratio: number | null }

/**
 * Une journée en un pourcentage : ce qui est fait sur ce qui était prévu ce jour-là
 * (créneaux, tâches datées du jour, habitudes de chaque jour). Une tâche qui a son créneau ne compte qu'une fois.
 * Les tâches des jours d'avant ne font pas baisser la journée.
 */
export function dayScore(d: Pick<LifeData, 'blocks' | 'tasks' | 'sessions' | 'habits' | 'habitLogs'>, graph: Graph, day: string): DayScore {
  const plan = blocksOfDay(d.blocks, day);
  const viaBlock = new Set(plan.flatMap((b) => tasksForBlock(b, d.tasks, true).map((t) => t.id)));
  const blockDone = plan.filter((b) => (b.taskId && graph.taskById.get(b.taskId)?.status === 'done')
    || sum(sessionsForBlock(b, d.sessions, d.blocks, (s) => `${s.label ?? ''} ${sessionLabel(s, graph)}`), (s) => s.durationSec) > 0).length;
  const own = d.tasks.filter((t) => !t.suggested && !viaBlock.has(t.id));
  const tasksDone = own.filter((t) => t.status === 'done' && t.completedAt && dayKey(new Date(t.completedAt)) === day).length;
  const tasksOpen = own.filter((t) => (t.status === 'todo' || t.status === 'doing') && t.plannedDate === day).length;
  const habits = d.habits.filter((h) => !h.archived && h.frequency === 'daily' && dayKey(new Date(h.createdAt)) <= day);
  const date = parseDay(day);
  const habitsDone = habits.filter((h) => periodAmount(h, d.habitLogs, date) >= periodTarget(h)).length;
  const parts = { blocks: { done: blockDone, total: plan.length }, tasks: { done: tasksDone, total: tasksDone + tasksOpen }, habits: { done: habitsDone, total: habits.length } };
  const all = Object.values(parts);
  const done = sum(all, (p) => p.done);
  const total = sum(all, (p) => p.total);
  return { ...parts, done, total, ratio: total ? done / total : null };
}
