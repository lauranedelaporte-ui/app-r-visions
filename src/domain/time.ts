import type { Category, ID, PlanBlock, Task, TimeSession } from '@/db/types';
import { ancestors, type Graph, sessionGoalId } from './tree';
import { dayKey } from '@/lib/util';

export const minutesOf = (b: { start: string; end: string }) => Math.max(0, (new Date(b.end).getTime() - new Date(b.start).getTime()) / 60000);

/** Catégorie effective d'une session : explicite, sinon tâche, sinon objectif (ou ancêtre). */
export function sessionCategory(s: TimeSession, graph: Graph): ID | undefined {
  if (s.categoryId) return s.categoryId;
  const t = s.taskId ? graph.taskById.get(s.taskId) : undefined;
  if (t?.categoryId) return t.categoryId;
  const gid = sessionGoalId(s, graph);
  for (const g of ancestors(graph, gid)) if (g.categoryId) return g.categoryId;
  return undefined;
}

export function blockCategory(b: PlanBlock, graph: Graph): ID | undefined {
  if (b.categoryId) return b.categoryId;
  const t = b.taskId ? graph.taskById.get(b.taskId) : undefined;
  if (t?.categoryId) return t.categoryId;
  const gid = b.goalId ?? t?.goalId ?? undefined;
  for (const g of ancestors(graph, gid)) if (g.categoryId) return g.categoryId;
  return undefined;
}

export function sessionLabel(s: TimeSession, graph: Graph): string {
  if (s.taskId) return graph.taskById.get(s.taskId)?.title ?? s.label ?? 'Tâche supprimée';
  const gid = sessionGoalId(s, graph);
  if (gid) return graph.goalById.get(gid)?.title ?? s.label ?? 'Objectif';
  return s.label || 'Activité libre';
}

export type CompareStatus = 'done' | 'partial' | 'exceeded' | 'missed' | 'unplanned' | 'upcoming' | 'ongoing';

export interface CompareRow {
  key: string;
  label: string;
  categoryId?: ID;
  plannedMin: number;
  /** prévu dont l'heure est déjà passée (le reste est encore à venir) */
  plannedSoFarMin: number;
  realMin: number;
  /** réel / prévu jusqu'ici (ou prévu total si tout est passé) ; null si rien n'était prévu */
  ratio: number | null;
  status: CompareStatus;
  taskId?: ID;
  goalId?: ID;
}

/** La session réalise-t-elle ce créneau (cochée « fait » depuis le planning) ? */
export function isBlockSession(s: TimeSession, b: Pick<PlanBlock, 'id' | 'externalId'>): boolean {
  return s.blockId === b.id || (!!b.externalId && s.blockExt === b.externalId);
}

function blockKeys(b: PlanBlock): string[] {
  const k: string[] = [];
  if (b.taskId) k.push('t:' + b.taskId);
  else if (b.goalId) k.push('g:' + b.goalId);
  else if (b.habitId) k.push('h:' + b.habitId);
  else if (b.categoryId) k.push('c:' + b.categoryId);
  k.push('l:' + b.title.trim().toLowerCase());
  k.push('b:' + b.id);
  if (b.externalId) k.push('x:' + b.externalId);
  return k;
}

function sessionKeys(s: TimeSession, graph: Graph): string[] {
  const k: string[] = [];
  if (s.blockId) k.push('b:' + s.blockId);
  if (s.blockExt) k.push('x:' + s.blockExt);
  if (s.taskId) k.push('t:' + s.taskId);
  const gid = sessionGoalId(s, graph);
  if (gid) for (const g of ancestors(graph, gid)) k.push('g:' + g.id);
  if (s.habitId) k.push('h:' + s.habitId);
  const cat = sessionCategory(s, graph);
  if (cat) k.push('c:' + cat);
  k.push('l:' + sessionLabel(s, graph).trim().toLowerCase());
  return k;
}

/**
 * Compare le prévu (blocs de l'agenda idéal) et le réel (sessions) sur une période.
 * Règle d'or : une activité réelle différente ne "remplace" jamais une tâche prévue.
 * Elle apparaît comme "non planifiée" et la tâche prévue reste "non réalisée".
 */
export function comparePlanReal(blocks: PlanBlock[], sessions: TimeSession[], graph: Graph, now = new Date()): CompareRow[] {
  const rows = new Map<string, CompareRow>();
  const keyIndex = new Map<string, string>(); // n'importe quelle clé de bloc → clé principale
  let lastEnd = 0;
  for (const b of blocks) {
    const keys = blockKeys(b);
    const main = keys[0];
    const t = b.taskId ? graph.taskById.get(b.taskId) : undefined;
    const row = rows.get(main) ?? {
      key: main, label: t?.title ?? b.title, categoryId: blockCategory(b, graph), plannedMin: 0, plannedSoFarMin: 0, realMin: 0, ratio: null,
      status: 'missed' as CompareStatus, taskId: b.taskId, goalId: b.goalId ?? t?.goalId ?? undefined,
    };
    row.plannedMin += minutesOf(b);
    // un créneau compte dans « prévu jusqu'ici » une fois terminé (pas pendant qu'il se déroule)
    if (new Date(b.end).getTime() <= now.getTime()) row.plannedSoFarMin += minutesOf(b);
    rows.set(main, row);
    for (const k of keys) if (!keyIndex.has(k)) keyIndex.set(k, main);
    lastEnd = Math.max(lastEnd, new Date(b.end).getTime());
  }
  for (const s of sessions) {
    const keys = sessionKeys(s, graph);
    const matched = keys.map((k) => keyIndex.get(k)).find(Boolean);
    if (matched) {
      rows.get(matched)!.realMin += s.durationSec / 60;
    } else {
      const k = 'u:' + keys[0];
      const row = rows.get(k) ?? {
        key: k, label: sessionLabel(s, graph), categoryId: sessionCategory(s, graph), plannedMin: 0, plannedSoFarMin: 0, realMin: 0, ratio: null,
        status: 'unplanned' as CompareStatus, taskId: s.taskId, goalId: sessionGoalId(s, graph),
      };
      row.realMin += s.durationSec / 60;
      rows.set(k, row);
    }
  }
  for (const r of rows.values()) {
    if (r.plannedMin > 0) {
      // On compare à ce qui était prévu JUSQU'À MAINTENANT : un mercredi, les cours de jeudi
      // et vendredi ne comptent pas encore comme « pas faits ».
      const soFar = r.plannedSoFarMin;
      const rest = r.plannedMin - soFar;
      if (r.realMin >= r.plannedMin * 1.1) r.status = 'exceeded';
      else if (r.realMin >= r.plannedMin * 0.9) r.status = 'done';
      else if (soFar < 1) r.status = r.realMin > 0 ? 'ongoing' : 'upcoming';
      else if (rest > 0.5 && r.realMin >= soFar * 0.9) r.status = 'ongoing';
      else if (r.realMin === 0) r.status = 'missed';
      else r.status = 'partial';
      r.ratio = r.realMin / (rest > 0.5 && soFar >= 1 ? soFar : r.plannedMin);
    }
  }
  void lastEnd;
  return [...rows.values()].sort((a, b) => b.plannedMin + b.realMin - (a.plannedMin + a.realMin));
}

export function minutesByDay(sessions: TimeSession[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const s of sessions) {
    const k = dayKey(new Date(s.start));
    m.set(k, (m.get(k) ?? 0) + s.durationSec / 60);
  }
  return m;
}

export function minutesByCategory(sessions: TimeSession[], graph: Graph, categories: Category[]) {
  const m = new Map<string, number>();
  for (const s of sessions) {
    const c = sessionCategory(s, graph) ?? 'none';
    m.set(c, (m.get(c) ?? 0) + s.durationSec / 60);
  }
  return [...m.entries()]
    .map(([id, min]) => {
      const c = categories.find((x) => x.id === id);
      return { id, name: c?.name ?? 'Non attribué', color: c?.color ?? '#94a3b8', kind: c?.kind, min };
    })
    .sort((a, b) => b.min - a.min);
}

/** Minutes par objectif racine (le grand objectif auquel chaque minute contribue). */
export function minutesByRootGoal(sessions: TimeSession[], graph: Graph) {
  const m = new Map<string, number>();
  for (const s of sessions) {
    const a = ancestors(graph, sessionGoalId(s, graph));
    const root = a[a.length - 1];
    const k = root?.id ?? 'none';
    m.set(k, (m.get(k) ?? 0) + s.durationSec / 60);
  }
  return [...m.entries()]
    .map(([id, min]) => {
      const g = graph.goalById.get(id);
      return { id, name: g?.title ?? 'Sans objectif', color: g?.color ?? '#94a3b8', min };
    })
    .sort((a, b) => b.min - a.min);
}

/** Sessions qui chevauchent une journée donnée. */
export function sessionsOfDay(sessions: TimeSession[], day: string) {
  return sessions.filter((s) => dayKey(new Date(s.start)) === day);
}
export function blocksOfDay(blocks: PlanBlock[], day: string) {
  return blocks.filter((b) => dayKey(new Date(b.start)) === day);
}

const STOP = new Set(['les', 'des', 'une', 'aux', 'mon', 'mes', 'ton', 'tes', 'son', 'ses', 'pour', 'sur', 'avec', 'plus', 'pas', 'que', 'qui', 'dans', 'par', 'est', 'faire', 'avant', 'apres', 'demain', 'jeudi', 'aujourd', 'hui']);
/** Mots significatifs d'un titre (sans accents, emojis, ponctuation ni petits mots). */
export function titleWords(s: string): string[] {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter((w) => w.length >= 3 && !STOP.has(w));
}

/**
 * Tâches réalisées par un créneau : la tâche liée, sinon les tâches dont tous les mots
 * se retrouvent dans le titre du créneau (ex. un événement Google « 📞 Appeler Euromaster (pneus) + la banque (frais) »
 * coche « Appeler Euromaster (pneus) » et « Appeler la banque (frais) »).
 */
export function tasksForBlock(b: Pick<PlanBlock, 'taskId' | 'title'>, tasks: Task[], includeDone = false): Task[] {
  const ok = (t: Task) => !t.suggested && t.status !== 'dropped' && (includeDone || t.status !== 'done');
  if (b.taskId) return tasks.filter((t) => t.id === b.taskId && ok(t));
  const bw = new Set(titleWords(b.title));
  return tasks.filter((t) => {
    if (!ok(t)) return false;
    const tw = titleWords(t.title);
    return tw.length >= 2 && tw.every((w) => bw.has(w));
  });
}

/** Valeur posée sur une séance qu'on a « décochée » d'un créneau : elle ne s'y rattache plus par son nom. */
export const UNLINKED = 'none';

/**
 * Séances réelles qui réalisent un créneau prévu :
 *  - celles qui y sont rattachées (case « c'est fait » cochée sur ce créneau) ;
 *  - celles du même jour, rattachées à rien, dont le nom reprend les mots du créneau
 *    (ex. le chrono « 🏃 Un peu de sport » coche le créneau Google « Sport »).
 *    Si plusieurs créneaux du jour correspondent, la séance va au plus proche dans le temps.
 */
export function sessionsForBlock(
  b: Pick<PlanBlock, 'id' | 'externalId' | 'title' | 'start' | 'end'>,
  sessions: TimeSession[],
  blocks: Pick<PlanBlock, 'id' | 'externalId' | 'title' | 'start' | 'end'>[],
  labelOf: (s: TimeSession) => string = (s) => s.label ?? '',
): TimeSession[] {
  const bw = titleWords(b.title);
  const day = dayKey(new Date(b.start));
  const mid = (x: { start: string; end: string }) => (new Date(x.start).getTime() + new Date(x.end).getTime()) / 2;
  const covers = (x: { title: string }, sw: Set<string>) => {
    const w = titleWords(x.title);
    return w.length > 0 && w.every((k) => sw.has(k));
  };
  return sessions.filter((s) => {
    if (isBlockSession(s, b)) return true;
    if (s.blockId || s.blockExt || !bw.length || dayKey(new Date(s.start)) !== day) return false;
    const sw = new Set(titleWords(labelOf(s)));
    if (!covers(b, sw)) return false;
    // le créneau correspondant le plus proche de la séance garde la séance
    const t = mid(s);
    const rivals = blocks.filter((x) => x.id !== b.id && dayKey(new Date(x.start)) === day && covers(x, sw));
    return rivals.every((x) => Math.abs(mid(x) - t) > Math.abs(mid(b) - t) || (Math.abs(mid(x) - t) === Math.abs(mid(b) - t) && x.id > b.id));
  });
}
