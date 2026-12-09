/**
 * Planification automatique et adaptative.
 * Principes :
 *  - on ne remplit jamais 100 % des disponibilités (loadFactor, ex. 70 %)
 *  - on laisse une marge entre deux blocs (bufferMin)
 *  - les événements fixes ne bougent jamais
 *  - on ne modifie rien sans confirmation : le résultat est une PROPOSITION
 */
import { addDays, differenceInCalendarDays, startOfDay } from 'date-fns';
import type { ID, PlanBlock, Task, Habit } from '@/db/types';
import type { DayAvailability } from './settings';
import { dayKey, parseDay } from '@/lib/util';
import { minutesOf } from './time';
import { missedTasks } from './missed';

export interface SchedSettings {
  availability: DayAvailability[];
  loadFactor: number;
  maxChunkMin: number;
  bufferMin: number;
}

export interface ProposedBlock {
  id: string;
  taskId: ID;
  title: string;
  start: string;
  end: string;
  reason: string;
}

export interface ProposedMove {
  blockId: ID;
  title: string;
  fromStart: string;
  start: string;
  end: string;
  reason: string;
}

export interface SchedResult {
  proposals: ProposedBlock[];
  moves: ProposedMove[];
  unplaceable: { taskId: ID; title: string; missingMin: number; reason: string }[];
  dayLoad: { day: string; capacityMin: number; plannedMin: number }[];
}

interface Interval {
  s: number; // ms
  e: number;
}

const MIN = 60000;
const DEFAULT_ESTIMATE = 30;

export function taskScore(t: Task, today: Date, missed?: Set<ID>): number {
  let score = t.importance * 10 + t.urgency * 6;
  if (missed?.has(t.id)) score += 60;
  if (t.flexibility === 'fixed') score += 15;
  if (t.flexibility === 'optional') score -= 15;
  if (t.dueDate) {
    const days = differenceInCalendarDays(parseDay(t.dueDate), today);
    const hard = t.dueKind === 'deadline' || t.dueKind === 'event';
    score += Math.max(0, (hard ? 40 : 20) - days * (hard ? 2 : 1));
    if (days < 0) score += 20;
  }
  score += Math.min(10, t.postponedCount * 2);
  return score;
}

/** Tri topologique (dépendances d'abord), puis par score décroissant. */
export function orderTasks(tasks: Task[], today: Date, missed?: Set<ID>, rank?: Map<ID, number>): Task[] {
  const byId = new Map(tasks.map((t) => [t.id, t]));
  // l'ordre choisi à la main dans « Mes tâches » passe avant le calcul automatique
  const r = (t: Task) => rank?.get(t.id) ?? Infinity;
  const sorted = [...tasks].sort((a, b) => (r(a) === r(b) ? 0 : r(a) - r(b)) || taskScore(b, today, missed) - taskScore(a, today, missed));
  const out: Task[] = [];
  const state = new Map<ID, 0 | 1 | 2>();
  const visit = (t: Task) => {
    const st = state.get(t.id);
    if (st === 2 || st === 1) return; // 1 = cycle : on ignore
    state.set(t.id, 1);
    for (const d of t.dependsOn) {
      const dt = byId.get(d);
      if (dt) visit(dt);
    }
    state.set(t.id, 2);
    out.push(t);
  };
  for (const t of sorted) visit(t);
  return out;
}

function windowFor(day: Date, av: DayAvailability[]): Interval | null {
  const a = av.find((x) => x.weekday === day.getDay());
  if (!a || !a.enabled || a.end <= a.start) return null;
  const base = startOfDay(day).getTime();
  return { s: base + a.start * 3600000, e: base + a.end * 3600000 };
}

function subtract(free: Interval[], busy: Interval, buffer: number): Interval[] {
  const bs = busy.s - buffer;
  const be = busy.e + buffer;
  const out: Interval[] = [];
  for (const f of free) {
    if (be <= f.s || bs >= f.e) out.push(f);
    else {
      if (bs > f.s) out.push({ s: f.s, e: bs });
      if (be < f.e) out.push({ s: be, e: f.e });
    }
  }
  return out;
}

interface DayState {
  day: Date;
  key: string;
  free: Interval[];
  capacity: number; // min autorisées
  used: number; // min déjà planifiées
}

export function buildDays(from: Date, horizonDays: number, blocks: PlanBlock[], s: SchedSettings, now = new Date()): DayState[] {
  const days: DayState[] = [];
  for (let i = 0; i < horizonDays; i++) {
    const day = addDays(startOfDay(from), i);
    const w = windowFor(day, s.availability);
    if (!w) {
      days.push({ day, key: dayKey(day), free: [], capacity: 0, used: 0 });
      continue;
    }
    let win = w;
    if (win.s < now.getTime()) win = { s: Math.ceil(now.getTime() / (15 * MIN)) * 15 * MIN, e: win.e };
    let free: Interval[] = win.e > win.s ? [win] : [];
    let used = 0;
    for (const b of blocks) {
      const bs = new Date(b.start).getTime();
      const be = new Date(b.end).getTime();
      if (be <= w.s || bs >= w.e) continue;
      free = subtract(free, { s: bs, e: be }, s.bufferMin * MIN);
      used += (Math.min(be, w.e) - Math.max(bs, w.s)) / MIN;
    }
    const total = (w.e - w.s) / MIN;
    days.push({ day, key: dayKey(day), free, capacity: total * s.loadFactor, used });
  }
  return days;
}

function place(d: DayState, minutes: number, bufferMin: number): Interval | null {
  if (d.used + minutes > d.capacity + 0.01) return null;
  for (const f of d.free) {
    if ((f.e - f.s) / MIN >= minutes) {
      const slot = { s: f.s, e: f.s + minutes * MIN };
      d.free = subtract(d.free, slot, bufferMin * MIN);
      d.used += minutes;
      return slot;
    }
  }
  return null;
}

export interface ScheduleInput {
  tasks: Task[];
  blocks: PlanBlock[];
  settings: SchedSettings;
  from?: Date;
  horizonDays?: number;
  /** ordre de priorité choisi à la main (ids de tâches, la plus importante d'abord) */
  priority?: string[];
  now?: Date;
}

/**
 * Propose des blocs de travail pour les tâches ouvertes non encore planifiées.
 * Les tâches avec échéance sont réparties sur les jours les moins chargés AVANT l'échéance
 * (répartition réaliste plutôt que tout entasser la veille).
 */
export function schedule(input: ScheduleInput): SchedResult {
  const now = input.now ?? new Date();
  const from = input.from ?? now;
  const horizon = input.horizonDays ?? 14;
  const s = input.settings;
  const today = startOfDay(now);
  const nowT = now.getTime();

  const futureBlocks = input.blocks.filter((b) => new Date(b.end).getTime() > nowT);
  const days = buildDays(from, horizon, futureBlocks, s, now);
  const dayIdx = new Map(days.map((d, i) => [d.key, i]));

  const plannedFor = new Map<ID, number>();
  for (const b of futureBlocks) if (b.taskId) plannedFor.set(b.taskId, (plannedFor.get(b.taskId) ?? 0) + minutesOf(b));

  // les idées « un jour » (optionnelles, sans date) restent dans la liste : on ne les impose pas dans l'agenda
  const open = input.tasks.filter((t) => (t.status === 'todo' || t.status === 'doing') && !t.suggested && !(t.flexibility === 'optional' && !t.dueDate));
  // prévues ces derniers jours et pas faites : on les rattrape en premier
  const missed = missedTasks(input.tasks, input.blocks, now);
  const ordered = orderTasks(open, today, missed, input.priority ? new Map(input.priority.map((id, i) => [id, i])) : undefined);
  const taskEndDay = new Map<ID, number>(); // index du jour où la tâche se termine (pour les dépendances)
  for (const b of futureBlocks) if (b.taskId) {
    const i = dayIdx.get(dayKey(new Date(b.start)));
    if (i !== undefined) taskEndDay.set(b.taskId, Math.max(taskEndDay.get(b.taskId) ?? 0, i));
  }

  const res: SchedResult = { proposals: [], moves: [], unplaceable: [], dayLoad: [] };

  for (const t of ordered) {
    // échéance lointaine (dans plusieurs mois ou années) : rien à caser maintenant
    if (t.dueDate && differenceInCalendarDays(parseDay(t.dueDate), startOfDay(from)) > horizon + 30) continue;
    const need = Math.max(0, (t.estimateMin ?? DEFAULT_ESTIMATE) - (plannedFor.get(t.id) ?? 0));
    if (need < 5) continue;
    let first = 0;
    if (t.startDate) first = Math.max(first, differenceInCalendarDays(parseDay(t.startDate), startOfDay(from)));
    if (t.plannedDate) first = Math.max(first, differenceInCalendarDays(parseDay(t.plannedDate), startOfDay(from)));
    for (const dep of t.dependsOn) {
      const e = taskEndDay.get(dep);
      if (e !== undefined) first = Math.max(first, e + 1);
    }
    let last = days.length - 1;
    if (t.dueDate) {
      const dueIdx = differenceInCalendarDays(parseDay(t.dueDate), startOfDay(from));
      // un événement (examen, contrôle) se prépare AVANT le jour J ; une date limite peut être le jour même
      last = Math.min(last, t.dueKind === 'event' ? dueIdx - 1 : dueIdx);
    }
    first = Math.max(0, first);

    const chunks: number[] = [];
    let rest = need;
    while (rest > 0) {
      const c = Math.min(s.maxChunkMin, rest);
      chunks.push(Math.max(15, Math.round(c / 5) * 5));
      rest -= c;
    }

    let placedMin = 0;
    const usedDays = new Set<number>();
    for (const c of chunks) {
      const candidates: number[] = [];
      for (let i = first; i <= last; i++) if (days[i] && days[i].capacity > 0) candidates.push(i);
      // tâche avec échéance : jour le moins chargé (proportionnellement), en évitant 2 morceaux le même jour
      // tâche sans échéance : le plus tôt possible
      const pref = t.dueDate
        ? candidates.sort((a, b) => (usedDays.has(a) ? 1 : 0) - (usedDays.has(b) ? 1 : 0) || days[a].used / days[a].capacity - days[b].used / days[b].capacity || a - b)
        : candidates.sort((a, b) => (usedDays.has(a) ? 1 : 0) - (usedDays.has(b) ? 1 : 0) || a - b);
      let ok = false;
      for (const i of pref) {
        const slot = place(days[i], c, s.bufferMin);
        if (slot) {
          res.proposals.push({
            id: `${t.id}:${slot.s}`,
            taskId: t.id,
            title: t.title,
            start: new Date(slot.s).toISOString(),
            end: new Date(slot.e).toISOString(),
            reason: t.dueDate ? `Avant l'échéance du ${t.dueDate}` : 'Créneau libre le plus proche',
          });
          usedDays.add(i);
          taskEndDay.set(t.id, Math.max(taskEndDay.get(t.id) ?? 0, i));
          placedMin += c;
          ok = true;
          break;
        }
      }
      if (!ok) break;
    }
    if (placedMin < need) {
      const missing = need - placedMin;
      res.unplaceable.push({
        taskId: t.id,
        title: t.title,
        missingMin: missing,
        reason: t.dueDate ? `Pas assez de disponibilités avant le ${t.dueDate}` : `Pas de créneau dans les ${horizon} prochains jours`,
      });
      // Tâches déplaçables : blocs flexibles déjà planifiés avant l'échéance, liés à une tâche moins urgente
      if (t.dueDate && t.dueKind && (t.dueKind === 'deadline' || t.dueKind === 'event')) {
        const taskById = new Map(input.tasks.map((x) => [x.id, x]));
        let freed = 0;
        const dueEnd = parseDay(t.dueDate).getTime();
        for (const b of futureBlocks) {
          if (freed >= missing) break;
          if (b.fixed || b.source !== 'local' || !b.taskId || b.taskId === t.id) continue;
          if (new Date(b.start).getTime() >= dueEnd) continue;
          const other = taskById.get(b.taskId);
          if (!other || other.flexibility === 'fixed') continue;
          if (other.dueDate && other.dueDate <= t.dueDate) continue;
          // chercher un créneau après l'échéance
          const startIdx = Math.max(0, differenceInCalendarDays(parseDay(t.dueDate), startOfDay(from)) + 1);
          const len = minutesOf(b);
          for (let i = startIdx; i < days.length; i++) {
            const slot = place(days[i], len, s.bufferMin);
            if (slot) {
              res.moves.push({
                blockId: b.id, title: b.title, fromStart: b.start, start: new Date(slot.s).toISOString(), end: new Date(slot.e).toISOString(),
                reason: `Libère ${Math.round(len)} min pour « ${t.title} »`,
              });
              freed += len;
              break;
            }
          }
        }
      }
    }
  }

  res.dayLoad = days.map((d) => ({ day: d.key, capacityMin: Math.round(d.capacity), plannedMin: Math.round(d.used) }));
  return res;
}

/** Conflits : blocs qui se chevauchent sur l'agenda. */
export function findConflicts(blocks: PlanBlock[]): [PlanBlock, PlanBlock][] {
  const sorted = [...blocks].sort((a, b) => a.start.localeCompare(b.start));
  const out: [PlanBlock, PlanBlock][] = [];
  for (let i = 0; i < sorted.length; i++) {
    for (let j = i + 1; j < sorted.length; j++) {
      if (sorted[j].start >= sorted[i].end) break;
      out.push([sorted[i], sorted[j]]);
    }
  }
  return out;
}

// ─────────────────────────────────────────────────────────────
// Mode « Semaine imprévue »
// ─────────────────────────────────────────────────────────────

export type DisruptedAction = 'keep' | 'reduce' | 'postpone';

export interface DisruptedItem {
  task: Task;
  action: DisruptedAction;
  reason: string;
  newDate?: string;
}

export interface DisruptedPlan {
  items: DisruptedItem[];
  essentialHabits: Habit[];
  freedMin: number;
}

/**
 * Identifie l'indispensable, réduit ce qui a une version minimale,
 * reporte le flexible sur la semaine suivante (réparti), préserve les habitudes essentielles.
 */
export function planDisruptedWeek(tasks: Task[], habits: Habit[], weekStart: Date, now = new Date()): DisruptedPlan {
  const weekEnd = addDays(weekStart, 6);
  const wsKey = dayKey(weekStart);
  const weKey = dayKey(weekEnd);
  const todayKey = dayKey(now);
  const inWeek = (d?: string) => !!d && d >= wsKey && d <= weKey;
  const open = tasks.filter((t) => (t.status === 'todo' || t.status === 'doing') && !t.suggested && (inWeek(t.plannedDate) || inWeek(t.dueDate) || (t.plannedDate && t.plannedDate < todayKey)));
  const items: DisruptedItem[] = [];
  const nextWeek = addDays(weekStart, 7);
  let spread = 0;
  let freed = 0;
  for (const t of orderTasks(open, now)) {
    const hardDue = t.dueDate && (t.dueKind === 'deadline' || t.dueKind === 'event') && t.dueDate <= dayKey(addDays(weekEnd, 3));
    if (t.flexibility === 'fixed' || hardDue || (t.importance === 3 && t.urgency === 3)) {
      if (t.minimalVersion && !hardDue && t.flexibility !== 'fixed') {
        items.push({ task: t, action: 'reduce', reason: `Version minimale : ${t.minimalVersion}` });
        freed += Math.max(0, (t.estimateMin ?? 30) - (t.minimalMin ?? 15));
      } else {
        items.push({ task: t, action: 'keep', reason: hardDue ? `Échéance ferme le ${t.dueDate}` : t.flexibility === 'fixed' ? 'Tâche fixe' : 'Importante et urgente' });
      }
    } else if (t.minimalVersion) {
      items.push({ task: t, action: 'reduce', reason: `Version minimale : ${t.minimalVersion}` });
      freed += Math.max(0, (t.estimateMin ?? 30) - (t.minimalMin ?? 15));
    } else {
      // répartition sur les jours ouvrés de la semaine suivante (lundi → vendredi)
      const d = addDays(nextWeek, spread % 5);
      spread++;
      items.push({ task: t, action: 'postpone', reason: t.flexibility === 'optional' ? 'Optionnelle : reportée sans culpabilité' : 'Flexible : reportée', newDate: dayKey(d) });
      freed += t.estimateMin ?? 30;
    }
  }
  return { items, essentialHabits: habits.filter((h) => h.essential && !h.archived), freedMin: freed };
}
