import type { Contribution, Goal, Habit, HabitLog, ID, TimeSession } from '@/db/types';
import { clamp, pct, sum } from '@/lib/util';
import { goalItems, type GoalPlans } from './split';
import { type Graph, sessionGoalId, subtreeIds, subtreeTasks } from './tree';
import { inRange, periodRange, PERIOD_LABEL, type Range } from './periods';

/**
 * Résultat de progression.
 * - ratio   : réalisation brute, peut dépasser 1 (ex. 3 h faites / 2 h prévues = 1,5)
 * - capped  : progression vers le résultat final, plafonnée à 1
 * On ne confond jamais les deux : l'interface affiche "ratio" pour une période
 * et "capped" pour la progression vers l'objectif.
 */
export interface Progress {
  ratio: number;
  capped: number;
  label: string;
  done?: number;
  total?: number;
  unit?: string;
  periodic?: boolean;
  /** Pas encore de mesure validée : on affiche « à définir », jamais un % trompeur. */
  todo?: boolean;
}

/** Le % à afficher, ou « à définir ». */
export const progressText = (p?: Progress) => (!p || p.todo ? 'à définir' : pct(p.periodic ? p.ratio : p.capped));

export interface ProgressCtx {
  graph: Graph;
  sessions: TimeSession[];
  habitLogs: HabitLog[];
  contributions: Contribution[];
  /** Pour qu'un objectif « habitude » sans cible propre suive la cible de l'habitude. */
  habits?: Habit[];
  /** Mesures validées. Absent : ancien calcul (moyenne des étapes). */
  plans?: GoalPlans;
  now?: Date;
}

const COUNTED = (g: Goal) => g.status !== 'abandoned' && g.status !== 'evolved' && !g.suggested;

/** Valeur actuelle d'un objectif financier à partir des versements / valorisations. */
export function financeCurrent(goal: Goal, contributions: Contribution[]): number {
  const list = contributions.filter((c) => c.goalId === goal.id).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  if (!list.length) return goal.currentValue ?? 0;
  let lastValIdx = -1;
  list.forEach((c, i) => {
    if (c.kind === 'valuation') lastValIdx = i;
  });
  let base = lastValIdx >= 0 ? list[lastValIdx].amount : 0;
  for (let i = lastValIdx + 1; i < list.length; i++) {
    const c = list[i];
    base += c.kind === 'deposit' ? c.amount : c.kind === 'withdrawal' ? -c.amount : 0;
  }
  return base;
}

/**
 * Total investi (versements − retraits), indépendamment de la valorisation.
 * Si le suivi commence par un relevé de valeur (compte existant avant l'app), ce premier relevé
 * est compté comme capital de départ : sinon il apparaîtrait à tort comme une plus-value.
 */
export function financeInvested(goalId: ID, contributions: Contribution[]): number {
  const list = contributions.filter((c) => c.goalId === goalId).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  const start = list[0]?.kind === 'valuation' ? list[0].amount : 0;
  return start + sum(list, (c) => (c.kind === 'deposit' ? c.amount : c.kind === 'withdrawal' ? -c.amount : 0));
}

/** Minutes chronométrées sur le sous-arbre d'un objectif, éventuellement sur une période. */
export function goalMinutes(goalId: ID, ctx: ProgressCtx, range: Range | null = null): number {
  const ids = subtreeIds(ctx.graph, goalId);
  return sum(
    ctx.sessions.filter((s) => {
      const gid = sessionGoalId(s, ctx.graph);
      return gid && ids.has(gid) && inRange(s.start, range);
    }),
    (s) => s.durationSec / 60,
  );
}

export function computeProgress(goal: Goal, ctx: ProgressCtx, depth = 0): Progress {
  const now = ctx.now ?? new Date();
  const finish = (p: Progress): Progress => (goal.status === 'done' ? { ...p, ratio: Math.max(p.ratio, 1), capped: 1 } : p);

  const plan = ctx.plans?.[goal.id];
  if (ctx.plans && plan?.mode === 'tasks') {
    if (depth > 30) return { ratio: 0, capped: 0, label: '—' };
    const items = goalItems(goal, ctx.graph);
    const shares = plan.shares ?? {};
    const total = sum(items, (i) => shares[i.id] ?? 0);
    const got = sum(items, (i) => {
      const part = shares[i.id] ?? 0;
      if (i.done || !part) return i.done ? part : 0;
      return i.kind === 'objectif' ? part * computeProgress(ctx.graph.goalById.get(i.id)!, ctx, depth + 1).capped : 0;
    });
    const done = items.filter((i) => i.done).length;
    const r = total > 0 ? got / total : 0;
    return finish({ ratio: r, capped: clamp(r), done, total: items.length, label: `${done} / ${items.length} étapes`, todo: total <= 0 && goal.status !== 'done' });
  }
  if (ctx.plans && goal.status !== 'done') {
    const byHand = goal.method === 'quantity' && !goal.isFinance && !goal.financeSourceId;
    if (['auto', 'steps', 'milestones'].includes(goal.method) || (goal.method === 'quantity' && (!goal.targetValue || (byHand && goal.currentValue == null)))) {
      const items = goalItems(goal, ctx.graph);
      const done = items.filter((i) => i.done).length;
      const number = goal.method === 'quantity';
      return { ratio: 0, capped: 0, done: number ? 0 : done, total: number ? goal.targetValue ?? 0 : items.length, unit: number ? goal.unit : undefined, label: number || !items.length ? 'à définir' : `${done} / ${items.length} étapes`, todo: true };
    }
  }

  switch (goal.method) {
    case 'steps': {
      const tasks = subtreeTasks(ctx.graph, goal.id).filter((t) => t.status !== 'dropped' && !t.suggested);
      if (tasks.length) {
        const done = tasks.filter((t) => t.status === 'done').length;
        const r = done / tasks.length;
        return finish({ ratio: r, capped: clamp(r), done, total: tasks.length, label: `${done} / ${tasks.length} étapes` });
      }
      const kids = (ctx.graph.children.get(goal.id) ?? []).filter(COUNTED);
      const done = kids.filter((k) => k.status === 'done').length;
      const r = kids.length ? done / kids.length : 0;
      return finish({ ratio: r, capped: clamp(r), done, total: kids.length, label: `${done} / ${kids.length} sous-objectifs` });
    }
    case 'quantity': {
      // Palier relié à une cagnotte : on lit le montant réel de la cagnotte, pas une saisie à part
      const src = goal.financeSourceId ? ctx.graph.goalById.get(goal.financeSourceId) : undefined;
      const cur = src ? (goal.financeMetric === 'invested' ? financeInvested(src.id, ctx.contributions) : financeCurrent(src, ctx.contributions)) : goal.isFinance ? financeCurrent(goal, ctx.contributions) : goal.currentValue ?? 0;
      const target = goal.targetValue ?? 0;
      const r = target > 0 ? cur / target : 0;
      return finish({ ratio: r, capped: clamp(r), done: cur, total: target, unit: goal.unit, label: `${fmtN(cur)} / ${fmtN(target)} ${goal.unit ?? ''}`.trim() });
    }
    case 'duration': {
      const range = periodRange(goal.periodType, now);
      const min = goalMinutes(goal.id, ctx, range);
      const target = goal.targetMinutes ?? 0;
      const r = target > 0 ? min / target : 0;
      const per = goal.periodType && goal.periodType !== 'total' ? ` ${PERIOD_LABEL[goal.periodType]}` : '';
      return finish({
        ratio: r, capped: clamp(r), done: min, total: target, unit: 'min', periodic: !!range,
        label: `${fmtH(min)} / ${fmtH(target)}${per}`,
      });
    }
    case 'habit': {
      const range = periodRange(goal.periodType ?? 'month', now);
      const logs = ctx.habitLogs.filter((l) => l.habitId === goal.habitId && inRange(l.date, range));
      const done = sum(logs, (l) => l.count);
      const target = goal.targetCount ?? ctx.habits?.find((h) => h.id === goal.habitId)?.targetCount ?? 0;
      const r = target > 0 ? done / target : 0;
      return finish({
        ratio: r, capped: clamp(r), done, total: target, periodic: true,
        label: `${done} / ${target} ${PERIOD_LABEL[goal.periodType ?? 'month']}`,
      });
    }
    case 'milestones': {
      const ms = goal.milestones ?? [];
      const totalW = sum(ms, (m) => m.weight ?? 1);
      const doneW = sum(ms.filter((m) => m.done), (m) => m.weight ?? 1);
      const r = totalW ? doneW / totalW : 0;
      return finish({ ratio: r, capped: clamp(r), done: ms.filter((m) => m.done).length, total: ms.length, label: `${ms.filter((m) => m.done).length} / ${ms.length} jalons` });
    }
    case 'auto':
    default: {
      if (depth > 30) return { ratio: 0, capped: 0, label: '—' };
      const kids = (ctx.graph.children.get(goal.id) ?? []).filter(COUNTED);
      const tasks = (ctx.graph.tasksByGoal.get(goal.id) ?? []).filter((t) => t.status !== 'dropped' && !t.suggested);
      const parts: number[] = [];
      for (const k of kids) parts.push(k.status === 'done' ? 1 : computeProgress(k, ctx, depth + 1).capped);
      for (const t of tasks) parts.push(t.status === 'done' ? 1 : 0);
      const r = parts.length ? sum(parts, (x) => x) / parts.length : goal.status === 'done' ? 1 : 0;
      const doneItems = kids.filter((k) => k.status === 'done').length + tasks.filter((t) => t.status === 'done').length;
      return finish({ ratio: r, capped: clamp(r), done: doneItems, total: parts.length, label: parts.length ? `${doneItems} / ${parts.length} éléments terminés` : 'Aucun sous-élément' });
    }
  }
}

/** Calcule la progression de tous les objectifs (mémoïsable). */
export function computeAll(goals: Goal[], ctx: ProgressCtx): Map<ID, Progress> {
  const out = new Map<ID, Progress>();
  for (const g of goals) out.set(g.id, computeProgress(g, ctx));
  return out;
}

function fmtN(n: number) {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 }).format(n);
}
function fmtH(min: number) {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

/** Rythme : l'objectif est-il en avance / à l'heure / en retard par rapport au temps écoulé ? */
export function pace(goal: Goal, p: Progress, now = new Date()): { expected: number; delta: number; state: 'ahead' | 'on' | 'behind' | 'none' } {
  if (!goal.startDate && !goal.createdAt) return { expected: 0, delta: 0, state: 'none' };
  if (!goal.targetDate || p.periodic || p.todo) return { expected: 0, delta: 0, state: 'none' };
  const start = new Date((goal.startDate ?? goal.createdAt.slice(0, 10)) + 'T00:00:00').getTime();
  const end = new Date(goal.targetDate + 'T23:59:59').getTime();
  if (end <= start) return { expected: 0, delta: 0, state: 'none' };
  const expected = clamp((now.getTime() - start) / (end - start));
  const delta = p.capped - expected;
  return { expected, delta, state: delta > 0.05 ? 'ahead' : delta < -0.1 ? 'behind' : 'on' };
}
