import type { PlanBlock, Task } from '@/db/types';
import { dayKey } from '@/lib/util';

/**
 * Bande du haut de l'agenda (comme les « journée entière » d'Apple) :
 * ce que j'ai à faire un jour ou une semaine donnés, mais sans heure posée.
 */
export interface TopItem {
  task: Task;
  /** day : prévue ce jour-là · due : échéance ce jour-là · late : date passée, ramenée à aujourd'hui · week : à faire avant l'échéance, dans la semaine */
  kind: 'day' | 'due' | 'late' | 'week';
  /** Date d'origine (pour « depuis lun. » ou « avant jeu. ») */
  date: string;
}

const open = (t: Task) => (t.status === 'todo' || t.status === 'doing') && !t.suggested;
const order = (a: TopItem, b: TopItem) =>
  b.task.importance - a.task.importance || b.task.urgency - a.task.urgency || a.date.localeCompare(b.date) || a.task.title.localeCompare(b.task.title);

/**
 * @param days jours affichés (1 en vue jour, 7 en vue semaine)
 * @param week premier et dernier jour de la semaine affichée
 */
export function topTasks(tasks: Task[], blocks: PlanBlock[], days: string[], week: [string, string], today: string, now = new Date()): { byDay: Map<string, TopItem[]>; week: TopItem[] } {
  const byDay = new Map<string, TopItem[]>(days.map((d) => [d, []]));
  const weekItems: TopItem[] = [];
  // tâches qui ont déjà un créneau : à venir, ou posé tel jour
  const upcoming = new Set<string>();
  const onDay = new Set<string>();
  for (const b of blocks) {
    if (!b.taskId) continue;
    if (new Date(b.end) > now) upcoming.add(b.taskId);
    onDay.add(`${b.taskId}|${dayKey(new Date(b.start))}`);
  }
  for (const t of tasks) {
    if (!open(t) || upcoming.has(t.id)) continue;
    const date = t.plannedDate ?? t.dueDate;
    if (!date) continue;
    let item: TopItem;
    let day: string | undefined;
    if (date < today) {
      item = { task: t, kind: 'late', date };
      day = today;
    } else if (t.plannedDate) {
      item = { task: t, kind: 'day', date };
      day = date;
    } else if (date === today) {
      item = { task: t, kind: 'due', date };
      day = date;
    } else {
      // seulement une échéance : à faire « d'ici là », pas forcément ce jour-là
      if (date >= week[0] && date <= week[1]) weekItems.push({ task: t, kind: 'week', date });
      continue;
    }
    if (onDay.has(`${t.id}|${day}`)) continue;
    byDay.get(day)?.push(item);
  }
  for (const list of byDay.values()) list.sort(order);
  weekItems.sort((a, b) => a.date.localeCompare(b.date) || order(a, b));
  return { byDay, week: weekItems };
}
