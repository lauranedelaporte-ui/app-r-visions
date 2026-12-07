import type { Project, Task, TimeSession } from '@/db/types';
import { sum } from '@/lib/util';

export function projectTasks(p: Project, tasks: Task[]) {
  return tasks.filter((t) => t.projectIds.includes(p.id) && t.status !== 'dropped' && !t.suggested);
}

/** Progression d'un projet : tâches + jalons terminés / total. */
export function projectProgress(p: Project, tasks: Task[]) {
  const ts = projectTasks(p, tasks);
  const total = ts.length + p.milestones.length;
  const done = ts.filter((t) => t.status === 'done').length + p.milestones.filter((m) => m.done).length;
  return { ratio: total ? done / total : p.status === 'done' ? 1 : 0, done, total };
}

export function projectMinutes(p: Project, tasks: Task[], sessions: TimeSession[]) {
  const ids = new Set(projectTasks(p, tasks).map((t) => t.id));
  return sum(sessions.filter((s) => s.projectId === p.id || (s.taskId && ids.has(s.taskId))), (s) => s.durationSec / 60);
}
