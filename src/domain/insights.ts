/**
 * Assistant — analyses LOCALES, calculées uniquement à partir des données enregistrées.
 * Aucune information n'est inventée : chaque constat cite les chiffres qui le fondent.
 */
import { addDays, differenceInCalendarDays } from 'date-fns';
import type { Goal, ID, Task } from '@/db/types';
import type { LifeData } from './model';
import { type Graph, sessionGoalId, subtreeIds, subtreeTasks } from './tree';
import { computeProgress, progressText, goalMinutes } from './progress';
import { comparePlanReal, minutesOf, sessionCategory } from './time';
import { dayKey, minutesLabel, parseDay, sum } from '@/lib/util';
import { LEVEL_SHORT } from './constants';

export interface Insight {
  id: string;
  kind: 'neglected' | 'ambitious' | 'procrastination' | 'pattern' | 'win' | 'balance' | 'overdue';
  severity: 'info' | 'warn' | 'good';
  title: string;
  detail: string;
  suggestion?: string;
  to?: string;
}

function capacityMinutes(d: LifeData, from: Date, to: Date): number {
  let total = 0;
  for (let x = from; x <= to; x = addDays(x, 1)) {
    const a = d.settings.availability.find((y) => y.weekday === x.getDay());
    if (a?.enabled) total += (a.end - a.start) * 60;
  }
  return total * d.settings.loadFactor;
}

export function analyze(d: LifeData, graph: Graph, now = new Date()): Insight[] {
  const out: Insight[] = [];
  const ctx = { graph, sessions: d.sessions, habitLogs: d.habitLogs, contributions: d.contributions, plans: d.plans, now };
  const active = d.goals.filter((g) => g.status === 'active' && !g.suggested);
  const since14 = addDays(now, -14);

  // Objectifs négligés
  for (const g of active.filter((x) => ['10y', '5y', 'year', 'quarter', 'month'].includes(x.level))) {
    const min = goalMinutes(g.id, ctx, { start: since14, end: now });
    const doneTasks = subtreeTasks(graph, g.id).filter((t) => t.completedAt && new Date(t.completedAt) >= since14).length;
    const hasWork = subtreeTasks(graph, g.id).some((t) => t.status === 'todo' || t.status === 'doing') || (graph.children.get(g.id)?.length ?? 0) > 0;
    if (min === 0 && doneTasks === 0 && hasWork && (g.createdAt < dayKey(since14))) {
      out.push({
        id: 'neg-' + g.id, kind: 'neglected', severity: 'warn',
        title: `« ${g.title} » n'a reçu aucune attention depuis 14 jours`,
        detail: `0 minute chronométrée et 0 tâche terminée sur ce ${LEVEL_SHORT[g.level].toLowerCase()} et ses sous-objectifs.`,
        suggestion: 'Choisis la plus petite tâche possible (10 min) et planifie-la cette semaine — ou mets l’objectif en pause, sans culpabilité.',
        to: `/objectifs/${g.id}`,
      });
    }
  }

  // Objectifs trop ambitieux : charge restante vs capacité jusqu'à l'échéance
  for (const g of active.filter((x) => x.targetDate)) {
    const end = parseDay(g.targetDate!);
    if (end < now) {
      const p = computeProgress(g, ctx);
      if (p.capped < 1) out.push({ id: 'late-' + g.id, kind: 'overdue', severity: 'warn', title: `Échéance dépassée : « ${g.title} »`, detail: `Date cible ${g.targetDate}, progression ${progressText(p)}.`, suggestion: 'Ajuste la date cible, réduis le périmètre ou marque l’objectif comme évolué. Changer de plan n’est pas échouer.', to: `/objectifs/${g.id}` });
      continue;
    }
    const open = subtreeTasks(graph, g.id).filter((t) => t.status === 'todo' || t.status === 'doing');
    const estimated = open.filter((t) => t.estimateMin);
    const remaining = sum(estimated, (t) => t.estimateMin!);
    if (remaining < 60) continue;
    const cap = capacityMinutes(d, now, end);
    if (cap > 0 && remaining > cap * 0.6) {
      out.push({
        id: 'amb-' + g.id, kind: 'ambitious', severity: 'warn',
        title: `« ${g.title} » demande beaucoup d'ici le ${g.targetDate}`,
        detail: `${minutesLabel(remaining)} de travail estimé (${estimated.length} tâches chiffrées) pour ${minutesLabel(cap)} de disponibilités planifiables — soit ${Math.round((remaining / cap) * 100)} % de ton temps disponible, tous projets confondus.`,
        suggestion: 'Repousse la date, réduis le périmètre ou libère du temps ailleurs.',
        to: `/objectifs/${g.id}`,
      });
    }
  }
  if (active.filter((g) => g.level === 'year').length > 6) {
    out.push({ id: 'too-many', kind: 'ambitious', severity: 'info', title: `${active.filter((g) => g.level === 'year').length} objectifs annuels actifs en parallèle`, detail: 'Au-delà de 3 à 5 objectifs annuels, l’attention se disperse souvent.', suggestion: 'Choisis 3 priorités pour ce trimestre et mets les autres en pause.' });
  }

  // Procrastination : tâches reportées plusieurs fois
  const postponed = d.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && t.postponedCount >= 2).sort((a, b) => b.postponedCount - a.postponedCount);
  if (postponed.length) {
    out.push({
      id: 'postponed', kind: 'procrastination', severity: 'info',
      title: `${postponed.length} tâche(s) repoussée(s) au moins deux fois`,
      detail: postponed.slice(0, 5).map((t) => `« ${t.title} » (${t.postponedCount}×)`).join(', '),
      suggestion: 'Ces tâches sont peut-être trop grosses ou floues. Découpe-les en une première action de 10 minutes, ou relis ton pourquoi.',
    });
  }
  const today = dayKey(now);
  const overdue = d.tasks.filter((t) => t.status !== 'done' && t.status !== 'dropped' && t.dueDate && t.dueDate < today);
  if (overdue.length) out.push({ id: 'overdue-tasks', kind: 'overdue', severity: 'warn', title: `${overdue.length} tâche(s) en retard`, detail: overdue.slice(0, 5).map((t) => `« ${t.title} » (échéance ${t.dueDate})`).join(', '), suggestion: 'Utilise le mode « Semaine imprévue » ou replanifie-les en un clic depuis l’agenda.' });

  // Prévu vs réel sur 14 jours, par catégorie
  const blocks14 = d.blocks.filter((b) => new Date(b.start) >= since14 && new Date(b.end) <= now);
  const sessions14 = d.sessions.filter((s) => new Date(s.start) >= since14);
  if (blocks14.length >= 3) {
    const rows = comparePlanReal(blocks14, sessions14, graph, now);
    const planned = sum(rows, (r) => r.plannedMin);
    const realOnPlan = sum(rows.filter((r) => r.plannedMin > 0), (r) => Math.min(r.realMin, r.plannedMin));
    const unplanned = sum(rows.filter((r) => r.status === 'unplanned'), (r) => r.realMin);
    out.push({
      id: 'plan-real', kind: 'pattern', severity: 'info',
      title: `Sur 14 jours : ${Math.round((realOnPlan / Math.max(1, planned)) * 100)} % du prévu réalisé`,
      detail: `${minutesLabel(planned)} prévues, ${minutesLabel(realOnPlan)} réalisées sur les blocs prévus, et ${minutesLabel(unplanned)} d’activités non planifiées.`,
      suggestion: unplanned > planned * 0.5 ? 'Beaucoup d’imprévus : garde des marges plus larges (réduis le taux de remplissage dans les réglages).' : undefined,
    });
  }

  // Moments productifs : heures où tu chronomètres le plus
  if (d.sessions.length >= 8) {
    const byHour = new Array(24).fill(0);
    for (const s of d.sessions) byHour[new Date(s.start).getHours()] += s.durationSec / 60;
    const best = byHour.map((m, h) => ({ h, m })).sort((a, b) => b.m - a.m).slice(0, 2);
    out.push({ id: 'hours', kind: 'pattern', severity: 'good', title: `Tes créneaux les plus productifs : ${best.map((b) => `${b.h} h`).join(' et ')}`, detail: `Calculé sur ${d.sessions.length} sessions chronométrées.`, suggestion: 'Place tes tâches les plus exigeantes sur ces créneaux.' });
    const byDow = new Array(7).fill(0);
    for (const s of d.sessions) byDow[new Date(s.start).getDay()] += s.durationSec / 60;
    const names = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
    const low = byDow.map((m, i) => ({ i, m })).filter((x) => d.settings.availability[x.i]?.enabled).sort((a, b) => a.m - b.m)[0];
    if (low) out.push({ id: 'dow', kind: 'pattern', severity: 'info', title: `Le ${names[low.i]} est ton jour le moins actif`, detail: `${minutesLabel(low.m)} chronométrées au total ce jour-là.`, suggestion: 'C’est peut-être ton jour naturel de récupération : tu peux l’assumer comme tel.' });
  }

  // Équilibre travail / perso sur 14 jours
  if (sessions14.length >= 5) {
    let work = 0, perso = 0;
    for (const s of sessions14) {
      const c = d.categories.find((x) => x.id === sessionCategory(s, graph));
      if (c?.kind === 'personal') perso += s.durationSec / 60;
      else if (c?.kind === 'work') work += s.durationSec / 60;
    }
    if (work + perso > 0) out.push({ id: 'balance', kind: 'balance', severity: perso < (work + perso) * 0.15 ? 'warn' : 'good', title: `Équilibre : ${Math.round((work / (work + perso)) * 100)} % travail / ${Math.round((perso / (work + perso)) * 100)} % personnel`, detail: `Sur les 14 derniers jours (${minutesLabel(work)} vs ${minutesLabel(perso)}).`, suggestion: perso < (work + perso) * 0.15 ? 'Pense à protéger du temps pour toi : il compte aussi.' : undefined });
  }

  // Réussites
  const doneWeek = d.tasks.filter((t) => t.completedAt && new Date(t.completedAt) >= addDays(now, -7));
  if (doneWeek.length) out.push({ id: 'wins', kind: 'win', severity: 'good', title: `${doneWeek.length} tâche(s) terminée(s) ces 7 derniers jours`, detail: doneWeek.slice(0, 6).map((t) => t.title).join(' · ') });
  return out;
}

// ─────────────────────────────────────────────────────────────
// Analyse d'un sous-arbre (ex. révisions du BTS sur 30 jours)
// ─────────────────────────────────────────────────────────────

export interface LeafStat {
  id: ID;
  type: 'goal' | 'task';
  title: string;
  path: string;
  minutes: number;
  done: boolean;
  dueDate?: string;
  lastWorked?: string;
}

export interface SubtreeReport {
  root: Goal;
  days: number;
  totalMin: number;
  worked: LeafStat[];
  untouched: LeafStat[];
  least: LeafStat[];
  recommendations: LeafStat[];
}

export function analyzeSubtree(d: LifeData, graph: Graph, rootId: ID, days = 30, now = new Date()): SubtreeReport | null {
  const root = graph.goalById.get(rootId);
  if (!root) return null;
  const since = addDays(now, -days);
  const ids = subtreeIds(graph, rootId);
  const sessions = d.sessions.filter((s) => new Date(s.start) >= since && ids.has(sessionGoalId(s, graph) ?? ''));
  const pathOf = (gid?: ID | null) => {
    const names: string[] = [];
    let cur = gid ? graph.goalById.get(gid) : undefined;
    while (cur && cur.id !== rootId) {
      names.unshift(cur.title);
      cur = cur.parentId ? graph.goalById.get(cur.parentId) : undefined;
    }
    return names.join(' › ');
  };
  // feuilles : objectifs sans enfants + tâches
  const leaves: LeafStat[] = [];
  for (const id of ids) {
    if (id === rootId) continue;
    const g = graph.goalById.get(id)!;
    if (g.status === 'abandoned' || g.status === 'evolved' || g.suggested) continue;
    const kids = (graph.children.get(id) ?? []).length;
    const tasks = graph.tasksByGoal.get(id) ?? [];
    if (kids === 0) {
      const gs = sessions.filter((s) => {
        const sg = sessionGoalId(s, graph);
        return sg === id;
      });
      const last = gs.map((s) => s.start).sort().pop();
      leaves.push({ id, type: 'goal', title: g.title, path: pathOf(g.parentId), minutes: sum(gs, (s) => s.durationSec / 60), done: g.status === 'done', dueDate: g.targetDate, lastWorked: last });
    }
    for (const t of tasks) {
      if (t.status === 'dropped' || t.suggested) continue;
      const ts = sessions.filter((s) => s.taskId === t.id);
      const last = ts.map((s) => s.start).sort().pop();
      leaves.push({ id: t.id, type: 'task', title: t.title, path: pathOf(t.goalId), minutes: sum(ts, (s) => s.durationSec / 60), done: t.status === 'done', dueDate: t.dueDate, lastWorked: last });
    }
  }
  // un objectif feuille "porte" aussi le temps de ses tâches
  for (const l of leaves) if (l.type === 'goal') l.minutes += sum(leaves.filter((x) => x.type === 'task' && (graph.taskById.get(x.id)?.goalId === l.id)), (x) => x.minutes);
  const worked = leaves.filter((l) => l.minutes > 0).sort((a, b) => b.minutes - a.minutes);
  const untouched = leaves.filter((l) => l.minutes === 0 && !l.done);
  const least = leaves.filter((l) => l.minutes > 0 && !l.done).sort((a, b) => a.minutes - b.minutes).slice(0, 5);
  const due = (l: LeafStat) => (l.dueDate ? differenceInCalendarDays(parseDay(l.dueDate), now) : 9999);
  const recommendations = [...untouched.sort((a, b) => due(a) - due(b)), ...least].slice(0, 6);
  return { root, days, totalMin: sum(sessions, (s) => s.durationSec / 60), worked, untouched, least, recommendations };
}

export function subtreeReportText(r: SubtreeReport): string {
  const L = (l: LeafStat) => `- ${l.title}${l.path ? ` (${l.path})` : ''} : ${minutesLabel(l.minutes)}${l.dueDate ? ` — échéance ${l.dueDate}` : ''}`;
  return [
    `# Analyse « ${r.root.title} » — ${r.days} derniers jours`,
    `Temps total chronométré : ${minutesLabel(r.totalMin)}`,
    '',
    `## Travaillé (${r.worked.length})`, ...r.worked.map(L),
    '',
    `## Jamais travaillé sur la période (${r.untouched.length})`, ...r.untouched.map(L),
    '',
    `## Le moins de temps`, ...r.least.map(L),
    '',
    `## À réviser en priorité la semaine prochaine`, ...r.recommendations.map(L),
  ].join('\n');
}

/** Résumé texte de la semaine (bilan, export pour Claude). */
export function weekSummary(d: LifeData, graph: Graph, start: Date, end: Date): string {
  const sessions = d.sessions.filter((s) => new Date(s.start) >= start && new Date(s.start) <= end);
  const blocks = d.blocks.filter((b) => new Date(b.start) >= start && new Date(b.start) <= end);
  const rows = comparePlanReal(blocks, sessions, graph, new Date());
  const done = d.tasks.filter((t: Task) => t.completedAt && new Date(t.completedAt) >= start && new Date(t.completedAt) <= end);
  return [
    `Semaine du ${dayKey(start)} au ${dayKey(end)}`,
    `Temps réel total : ${minutesLabel(sum(sessions, (s) => s.durationSec / 60))} — prévu : ${minutesLabel(sum(blocks, minutesOf))}`,
    `Tâches terminées (${done.length}) : ${done.map((t) => t.title).join(', ') || 'aucune'}`,
    'Prévu / réel :',
    ...rows.map((r) => `- ${r.label} : prévu ${minutesLabel(r.plannedMin)}, réel ${minutesLabel(r.realMin)}${r.ratio !== null ? ` (${Math.round(r.ratio * 100)} %)` : ' (non planifié)'}`),
  ].join('\n');
}
