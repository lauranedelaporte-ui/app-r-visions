import type { Goal, ID } from '@/db/types';
import type { Graph } from './tree';

/** Comment un objectif se mesure, tel que validé par la personne. Gardé à part des objectifs. */
export interface GoalPlan {
  mode: 'number' | 'tasks';
  /** Part de chaque étape, en % (total 100). */
  shares?: Record<ID, number>;
  /** « À 50 %, j'en suis où ? » */
  marks?: Record<string, string>;
  at: string;
}
export type GoalPlans = Record<ID, GoalPlan>;

export interface GoalItem { id: ID; title: string; done: boolean; kind: 'jalon' | 'objectif' | 'tache'; estimateMin?: number }

/** Les étapes directes d'un objectif : jalons, sous-objectifs, tâches. */
export function goalItems(goal: Goal, graph: Graph): GoalItem[] {
  return [
    ...(goal.milestones ?? []).map((m) => ({ id: m.id, title: m.title, done: m.done, kind: 'jalon' as const })),
    ...(graph.children.get(goal.id) ?? [])
      .filter((k) => !k.suggested && k.status !== 'abandoned' && k.status !== 'evolved')
      .map((k) => ({ id: k.id, title: k.title, done: k.status === 'done', kind: 'objectif' as const })),
    ...(graph.tasksByGoal.get(goal.id) ?? [])
      .filter((t) => !t.suggested && t.status !== 'dropped')
      .map((t) => ({ id: t.id, title: t.title, done: t.status === 'done', kind: 'tache' as const, estimateMin: t.estimateMin })),
  ];
}

/** Ramène des parts à un total de 100, en nombres entiers. Sans aucune part : parts égales. */
export function balance(ids: ID[], weights: Record<ID, number> = {}): Record<ID, number> {
  if (!ids.length) return {};
  const w = ids.map((id) => Math.max(0, weights[id] || 0));
  const total = w.reduce((a, b) => a + b, 0);
  const exact = w.map((x) => (total > 0 ? (x / total) * 100 : 100 / ids.length));
  const out = exact.map(Math.floor);
  const rest = 100 - out.reduce((a, b) => a + b, 0);
  exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, rest).forEach(([, i]) => out[i]++);
  return Object.fromEntries(ids.map((id, i) => [id, out[i]]));
}

/** Lit la répartition proposée par l'IA : [{"n":1,"part":40}]. Null si elle n'est pas exploitable. */
export function parseSplit(text: string, ids: ID[]): Record<ID, number> | null {
  const m = text.match(/\[[\s\S]*\]/);
  if (!m) return null;
  try {
    const rows = JSON.parse(m[0]) as { n: number; part: number }[];
    const w: Record<ID, number> = {};
    for (const r of rows) if (ids[r.n - 1] && Number.isFinite(r.part) && r.part > 0) w[ids[r.n - 1]] = r.part;
    return Object.keys(w).length === ids.length ? balance(ids, w) : null;
  } catch {
    return null;
  }
}
