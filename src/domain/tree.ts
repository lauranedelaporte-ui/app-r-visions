import type { Goal, Task, TimeSession, ID } from '@/db/types';

/** Index des relations entre objectifs, tâches et sessions. Construit une fois par rendu. */
export interface Graph {
  goalById: Map<ID, Goal>;
  taskById: Map<ID, Task>;
  children: Map<ID | 'root', Goal[]>;
  tasksByGoal: Map<ID, Task[]>;
}

export function buildGraph(goals: Goal[], tasks: Task[]): Graph {
  const goalById = new Map(goals.map((g) => [g.id, g]));
  const taskById = new Map(tasks.map((t) => [t.id, t]));
  const children = new Map<ID | 'root', Goal[]>();
  for (const g of goals) {
    const key = g.parentId && goalById.has(g.parentId) ? g.parentId : 'root';
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(g);
  }
  for (const list of children.values()) list.sort((a, b) => a.order - b.order || a.createdAt.localeCompare(b.createdAt));
  const tasksByGoal = new Map<ID, Task[]>();
  for (const t of tasks) {
    if (!t.goalId) continue;
    if (!tasksByGoal.has(t.goalId)) tasksByGoal.set(t.goalId, []);
    tasksByGoal.get(t.goalId)!.push(t);
  }
  for (const list of tasksByGoal.values()) list.sort((a, b) => a.order - b.order);
  return { goalById, taskById, children, tasksByGoal };
}

/** Chaîne des ancêtres, du parent direct jusqu'à la racine. Protégé contre les cycles. */
export function ancestors(graph: Graph, goalId: ID | undefined | null): Goal[] {
  const out: Goal[] = [];
  const seen = new Set<ID>();
  let cur = goalId ? graph.goalById.get(goalId) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    out.push(cur);
    cur = cur.parentId ? graph.goalById.get(cur.parentId) : undefined;
  }
  return out;
}

/** Fil d'Ariane racine → objectif (inclus). */
export function breadcrumb(graph: Graph, goalId: ID | undefined | null): Goal[] {
  return ancestors(graph, goalId).reverse();
}

/** Ensemble des identifiants du sous-arbre (objectif inclus). */
export function subtreeIds(graph: Graph, goalId: ID): Set<ID> {
  const out = new Set<ID>();
  const stack = [goalId];
  while (stack.length) {
    const id = stack.pop()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const c of graph.children.get(id) ?? []) stack.push(c.id);
  }
  return out;
}

export function subtreeTasks(graph: Graph, goalId: ID): Task[] {
  const ids = subtreeIds(graph, goalId);
  const out: Task[] = [];
  for (const id of ids) out.push(...(graph.tasksByGoal.get(id) ?? []));
  return out;
}

/** Vérifie qu'un déplacement ne crée pas de cycle (on ne peut pas mettre un objectif sous son propre descendant). */
export function canMoveGoal(graph: Graph, goalId: ID, newParentId: ID | null): boolean {
  if (!newParentId) return true;
  if (newParentId === goalId) return false;
  return !subtreeIds(graph, goalId).has(newParentId);
}

/** Objectif auquel une session de temps est rattachée (explicite, sinon via la tâche). */
export function sessionGoalId(s: TimeSession, graph: Graph): ID | undefined {
  if (s.goalId) return s.goalId;
  if (s.taskId) return graph.taskById.get(s.taskId)?.goalId ?? undefined;
  return undefined;
}

/** Racine (objectif de plus haut niveau) d'un objectif. */
export function rootOf(graph: Graph, goalId: ID | undefined | null): Goal | undefined {
  const a = ancestors(graph, goalId);
  return a[a.length - 1];
}

/** Dépendances non terminées d'une tâche. */
export function blockingDeps(task: Task, graph: Graph): Task[] {
  return task.dependsOn.map((id) => graph.taskById.get(id)).filter((t): t is Task => !!t && t.status !== 'done' && t.status !== 'dropped');
}

/** Détecte un cycle de dépendances si on ajoute dep à task. */
export function wouldCreateDepCycle(graph: Graph, taskId: ID, depId: ID): boolean {
  if (taskId === depId) return true;
  const stack = [depId];
  const seen = new Set<ID>();
  while (stack.length) {
    const id = stack.pop()!;
    if (id === taskId) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    const t = graph.taskById.get(id);
    if (t) stack.push(...t.dependsOn);
  }
  return false;
}
