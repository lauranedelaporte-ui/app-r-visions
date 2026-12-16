import type { PlanBlock, Task } from '@/db/types';
import { dayKey } from '@/lib/util';
import { tasksForBlock } from '@/domain/time';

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
  // créneau d'un jour d'avant, pas fait : la tâche revient en haut d'aujourd'hui, même sans date posée
  const missedOn = new Map<string, string>();
  const openTasks = tasks.filter(open);
  for (const b of blocks) {
    const bDay = dayKey(new Date(b.start));
    if (new Date(b.end) <= now && bDay < today) {
      for (const t of tasksForBlock(b, openTasks)) if ((missedOn.get(t.id) ?? '') < bDay) missedOn.set(t.id, bDay);
    }
    if (!b.taskId) continue;
    if (new Date(b.end) > now) upcoming.add(b.taskId);
    onDay.add(`${b.taskId}|${bDay}`);
  }
  for (const t of tasks) {
    if (!open(t) || upcoming.has(t.id)) continue;
    const own = t.plannedDate ?? t.dueDate;
    const missed = missedOn.get(t.id);
    // une date à venir garde la main ; sinon le créneau manqué ramène la tâche à aujourd'hui
    const date = own && (own >= today || !missed) ? own : missed;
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

/**
 * « À caser » à côté de l'agenda : seulement ce qui est à faire bientôt et qui n'a pas encore de créneau.
 * - pas ce qui commence après la semaine affichée (ex. les séances de sport des semaines suivantes) ;
 * - pas ce qui attend une autre tâche pas encore faite ;
 * - pour un projet ou un objectif découpé en étapes sans date : seulement la prochaine étape.
 */
export function toSchedule(tasks: Task[], blocks: PlanBlock[], opts: { weekEnd: string; soonLimit: string; now?: Date }): Task[] {
  const now = opts.now ?? new Date();
  const slotted = new Set(blocks.filter((b) => b.taskId && new Date(b.end) > now).map((b) => b.taskId!));
  const byId = new Map(tasks.map((t) => [t.id, t]));
  const waiting = (t: Task) => t.dependsOn.some((id) => { const x = byId.get(id); return x && x.status !== 'done' && x.status !== 'dropped'; });
  const soon = (t: Task) => {
    if (t.plannedDate) return t.plannedDate <= opts.soonLimit;
    if (t.dueDate) return t.dueDate <= opts.soonLimit;
    return t.flexibility !== 'optional';
  };
  // doublons (même titre, majuscules et accents mis à part) d'une tâche déjà casée : déjà casés aussi
  const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
  const slottedTitles = new Set(tasks.filter((t) => slotted.has(t.id)).map((t) => norm(t.title)));
  const cand = tasks.filter((t) => open(t) && !slotted.has(t.id) && !slottedTitles.has(norm(t.title)) && !(t.startDate && t.startDate > opts.weekEnd) && soon(t) && !waiting(t));
  // étapes sans date d'un même projet (ou objectif) : on ne garde que la première
  const first = new Map<string, Task>();
  for (const t of cand) {
    if (t.plannedDate || t.dueDate) continue;
    const key = t.projectIds[0] ?? t.goalId;
    if (!key) continue;
    const cur = first.get(key);
    if (!cur || t.order < cur.order) first.set(key, t);
  }
  return cand
    .filter((t) => {
      if (t.plannedDate || t.dueDate) return true;
      const key = t.projectIds[0] ?? t.goalId;
      return !key || first.get(key) === t;
    })
    .sort((a, b) => (a.dueDate ?? a.plannedDate ?? '9999').localeCompare(b.dueDate ?? b.plannedDate ?? '9999') || b.urgency - a.urgency || b.importance - a.importance);
}
