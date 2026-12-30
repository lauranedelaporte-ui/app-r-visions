import { addDays } from 'date-fns';
import type { Task } from '@/db/types';
import { dayKey, parseDay } from '@/lib/util';

/** Les catégories de tâches : les mêmes que les quatre boutons de l'éditeur, plus « le reste ». */
export type TaskKind = 'urgent' | 'impact' | 'quick' | 'normal' | 'someday';

export const TASK_KINDS: { kind: TaskKind; label: string; hint: string; tone: number }[] = [
  { kind: 'urgent', label: 'Urgent', hint: 'Il y a une date limite', tone: 0 },
  { kind: 'impact', label: 'Impact', hint: 'Ça change quelque chose dans ma vie', tone: 4 },
  { kind: 'quick', label: 'Rapide', hint: 'Moins de 15 min', tone: 3 },
  { kind: 'normal', label: 'Le reste', hint: 'Ni urgent, ni rapide', tone: 2 },
  { kind: 'someday', label: 'Un jour', hint: 'Une idée, pas pressé', tone: 1 },
];

/**
 * Une tâche n'apparaît que dans une catégorie, la première qui correspond.
 * Rien n'est écrit dans la tâche : tout se déduit de ce qui est déjà rempli.
 */
export function taskKind(t: Task, today: string): TaskKind {
  const soon = dayKey(addDays(parseDay(today), 7));
  const hardDate = t.dueKind === 'deadline' || t.dueKind === 'event';
  if (t.urgency === 3 || (hardDate && !!t.dueDate && t.dueDate <= soon)) return 'urgent';
  if (t.flexibility === 'optional') return 'someday';
  if (t.importance === 3) return 'impact';
  if (t.estimateMin && t.estimateMin <= 15) return 'quick';
  return 'normal';
}

/** Range une liste par catégorie, sans changer l'ordre à l'intérieur ; les catégories vides sont retirées. */
export function groupByKind(tasks: Task[], today: string) {
  return TASK_KINDS.map((k) => ({ ...k, tasks: tasks.filter((t) => taskKind(t, today) === k.kind) })).filter((g) => g.tasks.length);
}

/** Déplace une tâche dans sa catégorie : les autres tâches gardent leur place dans la liste complète. */
export function reorderWithin(all: string[], group: string[], next: string[]): string[] {
  const inGroup = new Set(group);
  let i = 0;
  return all.map((id) => (inGroup.has(id) ? next[i++] : id));
}
