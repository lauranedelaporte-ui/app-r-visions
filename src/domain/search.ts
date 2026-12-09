import type { PlanBlock, Task } from '@/db/types';

/** minuscules, sans accents : « Éuromaster » trouve « euromaster ». */
export function norm(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function matches(words: string[], ...texts: (string | undefined)[]) {
  const hay = norm(texts.filter(Boolean).join(' '));
  return words.every((w) => hay.includes(w));
}

export interface SearchResult {
  /** créneaux à venir (du plus proche au plus lointain), puis passés (du plus récent au plus ancien) */
  blocks: PlanBlock[];
  /** tâches à faire d'abord, puis faites */
  tasks: Task[];
}

/** Cherche un créneau de l'agenda ou une tâche par mots (tous les mots doivent y être). */
export function searchAll(query: string, tasks: Task[], blocks: PlanBlock[], now = new Date(), limit = 30): SearchResult {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return { blocks: [], tasks: [] };
  const nowIso = now.toISOString();
  const found = blocks.filter((b) => matches(words, b.title));
  const upcoming = found.filter((b) => b.end >= nowIso).sort((a, b) => a.start.localeCompare(b.start));
  const past = found.filter((b) => b.end < nowIso).sort((a, b) => b.start.localeCompare(a.start));
  const rank = (t: Task) => (t.status === 'done' ? 2 : t.status === 'dropped' ? 3 : 0);
  const ts = tasks
    .filter((t) => !t.suggested && matches(words, t.title, t.notes))
    .sort((a, b) => rank(a) - rank(b) || (a.dueDate ?? a.plannedDate ?? '9').localeCompare(b.dueDate ?? b.plannedDate ?? '9'));
  return { blocks: [...upcoming, ...past].slice(0, limit), tasks: ts.slice(0, limit) };
}
