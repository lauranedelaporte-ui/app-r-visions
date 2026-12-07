import type { Goal, Task, TimeSession, PlanBlock } from '@/db/types';
let n = 0;
const id = () => 'x' + ++n;
const iso = '2026-01-01T00:00:00.000Z';
export const goal = (p: Partial<Goal> = {}): Goal => ({ id: id(), title: 'G', level: 'year', status: 'active', method: 'auto', order: 0, createdAt: iso, updatedAt: iso, ...p });
export const task = (p: Partial<Task> = {}): Task => ({ id: id(), title: 'T', projectIds: [], dependsOn: [], status: 'todo', importance: 2, urgency: 2, flexibility: 'flexible', postponedCount: 0, order: 0, createdAt: iso, updatedAt: iso, ...p });
export const session = (p: Partial<TimeSession> & { start: string; min: number }): TimeSession => {
  const end = new Date(new Date(p.start).getTime() + p.min * 60000).toISOString();
  const { min, ...rest } = p;
  return { id: id(), end, durationSec: min * 60, source: 'timer', createdAt: iso, ...rest };
};
export const block = (p: Partial<PlanBlock> & { start: string; min: number }): PlanBlock => {
  const end = new Date(new Date(p.start).getTime() + p.min * 60000).toISOString();
  const { min, ...rest } = p;
  return { id: id(), title: 'B', end, fixed: false, source: 'local', createdAt: iso, ...rest };
};
