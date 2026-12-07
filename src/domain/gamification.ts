/**
 * Gamification bienveillante.
 * - L'XP récompense l'effort, la régularité, les petites actions ET le repos.
 * - Le temps chronométré rapporte de l'XP avec un plafond quotidien (anti-surtravail).
 * - Les séries ne punissent pas : un "joker" automatique protège un jour manqué par semaine,
 *   et les jours de repos déclarés comptent comme actifs.
 */
import { addDays, differenceInCalendarDays } from 'date-fns';
import type { Task, Goal } from '@/db/types';
import type { LifeData } from './model';
import { dayKey, parseDay, seeded, sum } from '@/lib/util';
import { goalMinutes } from './progress';
import type { Graph } from './tree';
import { monthKey, weekKey, weekRange, inRange, monthRange } from './periods';

export const XP = {
  taskBase: 10,
  habit: 8,
  journal: 5,
  rest: 15,
  routine: 10,
  review: { daily: 10, weekly: 40, monthly: 60, annual: 100 },
  goalDone: 100,
  comeback: 20,
  minutesPerXp: 5,
};

export function taskXp(t: Pick<Task, 'importance' | 'estimateMin'>): number {
  return XP.taskBase + t.importance * 5 + Math.min(12, Math.round((t.estimateMin ?? 0) / 10));
}

export function goalXp(g: Pick<Goal, 'level'>): number {
  const bonus: Record<string, number> = { vision: 500, '10y': 400, '5y': 300, year: 200, quarter: 120, month: 80, week: 40, day: 20 };
  return XP.goalDone + (bonus[g.level] ?? 0);
}

/** XP nécessaires pour passer du niveau L au niveau L+1. */
export const xpForNext = (level: number) => 100 + 50 * (level - 1);

export function levelInfo(totalXp: number) {
  let level = 1;
  let floor = 0;
  while (totalXp >= floor + xpForNext(level)) {
    floor += xpForNext(level);
    level++;
  }
  const need = xpForNext(level);
  return { level, into: totalXp - floor, need, ratio: (totalXp - floor) / need, total: totalXp };
}

export const LEVEL_TITLES = [
  'Graine', 'Pousse', 'Bourgeon', 'Exploratrice', 'Bâtisseuse', 'Stratège', 'Architecte', 'Pilote', 'Visionnaire', 'Légende',
];
export const levelTitle = (l: number) => LEVEL_TITLES[Math.min(LEVEL_TITLES.length - 1, Math.floor((l - 1) / 3))];

export function totalXp(d: Pick<LifeData, 'xp'>) {
  return sum(d.xp, (x) => x.amount);
}

export function wallet(d: Pick<LifeData, 'xp' | 'rewards'>) {
  const spent = sum(d.rewards, (r) => r.cost * r.redemptions.length);
  return totalXp(d) - spent;
}

/**
 * Jours actifs = au moins une activité réelle enregistrée (XP, temps chronométré, tâche terminée,
 * habitude validée, entrée de journal) ou un jour de repos déclaré.
 */
export function activeDays(d: Pick<LifeData, 'xp' | 'dayMarks'> & Partial<Pick<LifeData, 'sessions' | 'tasks' | 'habitLogs' | 'journal'>>): Set<string> {
  const s = new Set<string>();
  for (const x of d.xp) if (x.amount > 0) s.add(x.date);
  for (const m of d.dayMarks) if (m.rest) s.add(m.id);
  for (const x of d.sessions ?? []) s.add(dayKey(new Date(x.start)));
  for (const t of d.tasks ?? []) if (t.completedAt) s.add(dayKey(new Date(t.completedAt)));
  for (const l of d.habitLogs ?? []) s.add(l.date);
  for (const j of d.journal ?? []) s.add(j.date);
  return s;
}

export interface StreakInfo {
  current: number;
  best: number;
  activeToday: boolean;
  graceDays: string[];
  /** nombre de jours depuis la dernière activité (pour la reprise en douceur) */
  daysSinceActive: number | null;
}

export function streak(active: Set<string>, today = new Date()): StreakInfo {
  const todayK = dayKey(today);
  const activeToday = active.has(todayK);
  const graceDays: string[] = [];
  let current = 0;
  let lastGrace = -999;
  let i = activeToday ? 0 : 1;
  for (let guard = 0; guard < 3650; guard++, i++) {
    const k = dayKey(addDays(today, -i));
    if (active.has(k)) current++;
    else if (current > 0 && i - lastGrace >= 7 && active.has(dayKey(addDays(today, -i - 1)))) {
      // joker : un seul jour manqué, protégé au plus une fois par semaine
      graceDays.push(k);
      lastGrace = i;
    } else break;
  }
  // meilleure série (sans jokers, simple)
  const sorted = [...active].sort();
  let best = 0;
  let run = 0;
  let prev: string | null = null;
  for (const k of sorted) {
    if (prev && differenceInCalendarDays(parseDay(k), parseDay(prev)) === 1) run++;
    else run = 1;
    best = Math.max(best, run);
    prev = k;
  }
  best = Math.max(best, current);
  const last = sorted.filter((k) => k <= todayK).pop();
  const daysSinceActive = last ? differenceInCalendarDays(today, parseDay(last)) : null;
  return { current, best, activeToday, graceDays, daysSinceActive };
}

// ─────────────────────────────────────────────────────────────
// Badges
// ─────────────────────────────────────────────────────────────

export interface BadgeCtx {
  d: LifeData;
  graph: Graph;
  active: Set<string>;
  streak: StreakInfo;
  level: number;
}

export interface BadgeDef {
  id: string;
  title: string;
  emoji: string;
  desc: string;
  check: (c: BadgeCtx) => boolean;
}

const totalMin = (c: BadgeCtx) => sum(c.d.sessions, (s) => s.durationSec / 60);

export const BADGES: BadgeDef[] = [
  { id: 'first-task', title: 'Premier pas', emoji: '👣', desc: 'Terminer une première tâche', check: (c) => c.d.tasks.some((t) => t.status === 'done') },
  { id: 'first-timer', title: 'Le temps est à moi', emoji: '⏱️', desc: 'Enregistrer une première session chronométrée', check: (c) => c.d.sessions.length > 0 },
  { id: 'week-complete', title: 'Première semaine complète', emoji: '🗓️', desc: '7 jours actifs d’affilée (repos compris)', check: (c) => c.streak.best >= 7 },
  { id: 'hours-10', title: '10 heures de focus', emoji: '📚', desc: '10 heures chronométrées au total', check: (c) => totalMin(c) >= 600 },
  { id: 'hours-50', title: '50 heures de focus', emoji: '🔥', desc: '50 heures chronométrées au total', check: (c) => totalMin(c) >= 3000 },
  {
    id: 'study-10', title: '10 heures de révisions', emoji: '🎓', desc: '10 heures sur la catégorie Études',
    check: (c) => {
      const cat = c.d.categories.find((x) => /étude|revision|révision|bts/i.test(x.name));
      if (!cat) return false;
      return sum(c.d.sessions.filter((s) => {
        if (s.categoryId === cat.id) return true;
        const t = s.taskId ? c.graph.taskById.get(s.taskId) : undefined;
        if (t?.categoryId === cat.id) return true;
        const g = c.graph.goalById.get(s.goalId ?? t?.goalId ?? '');
        return g?.categoryId === cat.id;
      }), (s) => s.durationSec / 60) >= 600;
    },
  },
  { id: 'habit-month', title: 'Premier mois régulier', emoji: '🏅', desc: 'Une habitude réalisée sur 4 semaines différentes', check: (c) => c.d.habits.some((h) => new Set(c.d.habitLogs.filter((l) => l.habitId === h.id).map((l) => weekKey(parseDay(l.date)))).size >= 4) },
  { id: 'project-done', title: 'Projet bouclé', emoji: '🏁', desc: 'Terminer un premier projet', check: (c) => c.d.projects.some((p) => p.status === 'done') },
  { id: 'tracking-30', title: '30 jours de suivi', emoji: '🌱', desc: '30 jours actifs au total', check: (c) => c.active.size >= 30 },
  { id: 'goal-done', title: 'Objectif accompli', emoji: '🎯', desc: 'Accomplir un premier objectif', check: (c) => c.d.goals.some((g) => g.status === 'done') },
  { id: 'year-goal', title: 'Année réussie', emoji: '🏆', desc: 'Accomplir un premier objectif annuel', check: (c) => c.d.goals.some((g) => g.status === 'done' && g.level === 'year') },
  { id: 'rest-5', title: 'Le repos fait partie du progrès', emoji: '🛌', desc: 'Déclarer 5 jours de repos', check: (c) => c.d.dayMarks.filter((m) => m.rest).length >= 5 },
  { id: 'journal-10', title: 'Plume fidèle', emoji: '✍️', desc: 'Écrire 10 entrées de journal', check: (c) => c.d.journal.length >= 10 },
  { id: 'gratitude-30', title: 'Cœur reconnaissant', emoji: '💛', desc: '30 gratitudes écrites', check: (c) => c.d.journal.filter((j) => j.kind === 'gratitude').length >= 30 },
  { id: 'vision-5', title: 'Je vois ma vie', emoji: '🖼️', desc: 'Ajouter 5 éléments au tableau de vision', check: (c) => c.d.vision.length >= 5 },
  { id: 'why', title: 'Je sais pourquoi', emoji: '💡', desc: 'Remplir « Mon pourquoi » d’un objectif', check: (c) => c.d.goals.some((g) => g.why && Object.values(g.why).some((v) => v.trim().length > 10)) },
  { id: 'comeback', title: 'Le retour', emoji: '🌈', desc: 'Reprendre après une pause de 3 jours ou plus', check: (c) => c.d.xp.some((x) => x.refType === 'comeback') },
  { id: 'reviewer', title: 'Pilote de bord', emoji: '🧭', desc: '4 bilans hebdomadaires', check: (c) => c.d.reviews.filter((r) => r.kind === 'weekly').length >= 4 },
  { id: 'pomodoro-10', title: 'Tomate experte', emoji: '🍅', desc: '10 pomodoros terminés', check: (c) => sum(c.d.sessions, (s) => s.pomodoros ?? 0) >= 10 },
  { id: 'evolved', title: 'Je change de cap', emoji: '🦋', desc: 'Faire évoluer un objectif (ce n’est pas un échec)', check: (c) => c.d.goals.some((g) => g.status === 'evolved' || g.status === 'abandoned') },
  { id: 'level-5', title: 'Niveau 5', emoji: '⭐', desc: 'Atteindre le niveau 5', check: (c) => c.level >= 5 },
  { id: 'level-10', title: 'Niveau 10', emoji: '🌟', desc: 'Atteindre le niveau 10', check: (c) => c.level >= 10 },
  { id: 'letter', title: 'Chère future moi', emoji: '💌', desc: 'Écrire une lettre à mon futur moi', check: (c) => c.d.letters.length > 0 },
];

// ─────────────────────────────────────────────────────────────
// Missions générées à partir des données réelles
// ─────────────────────────────────────────────────────────────

export interface Mission {
  id: string;
  period: 'day' | 'week' | 'month';
  periodKey: string;
  title: string;
  emoji: string;
  xp: number;
  progress: number; // 0..1
  /** validée par l'utilisatrice (missions non mesurables automatiquement) */
  manual?: boolean;
  to?: string;
}

export function missions(d: LifeData, graph: Graph, now = new Date(), manualDone: Set<string> = new Set()): Mission[] {
  const today = dayKey(now);
  const wk = weekKey(now);
  const mk = monthKey(now);
  const rnd = seeded(today);
  const out: Mission[] = [];
  const ctx = { graph, sessions: d.sessions, habitLogs: d.habitLogs, contributions: d.contributions };
  const todaySessions = d.sessions.filter((s) => dayKey(new Date(s.start)) === today);

  // 1. Objectif négligé : celui qui a reçu le moins de temps sur 14 jours
  const active = d.goals.filter((g) => g.status === 'active' && !g.suggested && ['year', 'quarter', 'month', '5y', '10y'].includes(g.level));
  if (active.length) {
    const since = addDays(now, -14);
    const scored = active.map((g) => ({ g, m: goalMinutes(g.id, ctx, { start: since, end: now }) })).sort((a, b) => a.m - b.m);
    const target = scored[0].g;
    const doneMin = goalMinutes(target.id, { ...ctx, sessions: todaySessions }, null);
    out.push({ id: 'neglected', period: 'day', periodKey: today, title: `20 min pour « ${target.title} »`, emoji: '🌱', xp: 15, progress: Math.min(1, doneMin / 20), to: `/objectifs/${target.id}` });
  }
  // 2. Tâche du jour
  const doneToday = d.tasks.filter((t) => t.completedAt && dayKey(new Date(t.completedAt)) === today);
  const hasImportant = d.tasks.some((t) => t.status !== 'done' && t.importance === 3);
  out.push(
    hasImportant
      ? { id: 'important-task', period: 'day', periodKey: today, title: 'Terminer une tâche importante', emoji: '🎯', xp: 15, progress: doneToday.some((t) => t.importance === 3) ? 1 : 0, to: '/objectifs' }
      : { id: 'one-task', period: 'day', periodKey: today, title: 'Terminer une tâche, même petite', emoji: '✅', xp: 10, progress: doneToday.length ? 1 : 0, to: '/objectifs' },
  );
  // 3. Rotation bien-être (déterministe selon la date)
  const pool: Mission[] = [
    { id: 'gratitude', period: 'day', periodKey: today, title: 'Écrire une gratitude', emoji: '💛', xp: 8, progress: d.journal.some((j) => j.date === today && j.kind === 'gratitude') ? 1 : 0, to: '/interieur' },
    { id: 'checkin', period: 'day', periodKey: today, title: 'Noter mon humeur et mon énergie', emoji: '🌤️', xp: 5, progress: d.journal.some((j) => j.date === today && j.kind === 'checkin') ? 1 : 0, to: '/rituel' },
    { id: 'breathe', period: 'day', periodKey: today, title: 'Trois minutes de respiration', emoji: '🫁', xp: 8, progress: manualDone.has(`breathe:${today}`) ? 1 : 0, manual: true, to: '/interieur' },
    { id: 'vision-look', period: 'day', periodKey: today, title: 'Regarder mon tableau de vision', emoji: '🖼️', xp: 5, progress: manualDone.has(`vision-look:${today}`) ? 1 : 0, manual: true, to: '/vision' },
  ];
  if (d.habits.some((h) => !h.archived)) pool.push({ id: 'habit', period: 'day', periodKey: today, title: 'Valider une habitude', emoji: '🔁', xp: 8, progress: d.habitLogs.some((l) => l.date === today) ? 1 : 0, to: '/habitudes' });
  const a = Math.floor(rnd() * pool.length);
  out.push(pool[a]);

  // Semaine
  const wr = weekRange(now);
  const lastWeek = weekRange(addDays(now, -7));
  const lastWeekMin = sum(d.sessions.filter((s) => inRange(s.start, lastWeek)), (s) => s.durationSec / 60);
  // cible douce : 80 % de la semaine dernière (jamais une escalade), au moins 2 h
  const weekTarget = Math.max(120, Math.round((lastWeekMin * 0.8) / 30) * 30);
  const weekMin = sum(d.sessions.filter((s) => inRange(s.start, wr)), (s) => s.durationSec / 60);
  out.push({ id: 'week-focus', period: 'week', periodKey: wk, title: `Chronométrer ${Math.round(weekTarget / 60)} h cette semaine`, emoji: '⏱️', xp: 40, progress: Math.min(1, weekMin / weekTarget), to: '/chrono' });
  out.push({ id: 'week-review', period: 'week', periodKey: wk, title: 'Faire mon bilan de la semaine', emoji: '🧭', xp: 30, progress: d.reviews.some((r) => r.kind === 'weekly' && r.periodKey === wk) ? 1 : 0, to: '/bilans' });
  out.push({ id: 'week-rest', period: 'week', periodKey: wk, title: 'M’accorder un vrai jour de repos', emoji: '🛌', xp: 25, progress: d.dayMarks.some((m) => m.rest && m.id >= dayKey(wr.start) && m.id <= dayKey(wr.end)) ? 1 : 0, to: '/' });

  // Mois
  const mr = monthRange(now);
  const fin = d.goals.filter((g) => g.isFinance && g.status === 'active');
  if (fin.length) out.push({ id: 'month-finance', period: 'month', periodKey: mk, title: 'Mettre à jour mes finances', emoji: '💰', xp: 30, progress: d.contributions.some((c) => inRange(c.date, mr)) ? 1 : 0, to: '/finances' });
  out.push({ id: 'month-review', period: 'month', periodKey: mk, title: 'Faire mon bilan du mois', emoji: '🌙', xp: 50, progress: d.reviews.some((r) => r.kind === 'monthly' && r.periodKey === mk) ? 1 : 0, to: '/bilans' });
  out.push({ id: 'month-vision', period: 'month', periodKey: mk, title: 'Enrichir mon tableau de vision', emoji: '✨', xp: 20, progress: d.vision.some((v) => inRange(v.createdAt, mr)) ? 1 : 0, to: '/vision' });
  return out;
}

export const missionRef = (m: Mission) => `mission:${m.id}:${m.periodKey}`;
