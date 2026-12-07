/**
 * Découpage automatique (poupées russes).
 * Tout ce qui est généré ici est une PROPOSITION : enregistrée avec suggested=true,
 * l'utilisatrice accepte, modifie ou refuse.
 */
import {
  addDays, addMonths, addQuarters, addWeeks, addYears, differenceInCalendarDays, endOfMonth, endOfQuarter, endOfWeek, endOfYear,
  format, getQuarter, max as maxDate, min as minDate, startOfMonth, startOfQuarter, startOfWeek, startOfYear,
} from 'date-fns';
import { fr } from 'date-fns/locale';
import type { Goal, GoalLevel } from '@/db/types';
import type { DayAvailability } from './settings';
import { childLevel } from './constants';
import { dayKey, parseDay } from '@/lib/util';

export interface GoalProposal {
  title: string;
  level: GoalLevel;
  startDate: string;
  targetDate: string;
  method: Goal['method'];
  targetValue?: number;
  unit?: string;
  targetMinutes?: number;
  description?: string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function periods(level: GoalLevel, from: Date, to: Date): { start: Date; end: Date; label: string }[] {
  const out: { start: Date; end: Date; label: string }[] = [];
  let cur = from;
  let guard = 0;
  while (cur <= to && guard++ < 120) {
    let start: Date, end: Date, label: string, next: Date;
    switch (level) {
      case '5y':
        start = cur; end = minDate([addDays(addYears(cur, 5), -1), to]); label = `Horizon ${format(end, 'yyyy')}`; next = addYears(cur, 5); break;
      case 'year':
        start = startOfYear(cur); end = endOfYear(cur); label = format(cur, 'yyyy'); next = addYears(start, 1); break;
      case 'quarter':
        start = startOfQuarter(cur); end = endOfQuarter(cur); label = `T${getQuarter(cur)} ${format(cur, 'yyyy')}`; next = addQuarters(start, 1); break;
      case 'month':
        start = startOfMonth(cur); end = endOfMonth(cur); label = cap(format(cur, 'MMMM yyyy', { locale: fr })); next = addMonths(start, 1); break;
      case 'week':
        start = startOfWeek(cur, { weekStartsOn: 1 }); end = endOfWeek(cur, { weekStartsOn: 1 }); label = `Semaine du ${format(start, 'd MMM', { locale: fr })}`; next = addWeeks(start, 1); break;
      case 'day':
        start = cur; end = cur; label = cap(format(cur, 'EEEE d MMM', { locale: fr })); next = addDays(cur, 1); break;
      default:
        return out;
    }
    out.push({ start: maxDate([start, from]), end: minDate([end, to]), label });
    cur = next;
  }
  return out;
}

/**
 * Propose les sous-objectifs du niveau inférieur sur la période restante.
 * - objectif quantitatif : cibles cumulées interpolées linéairement (ex. 20 000 € → paliers)
 * - objectif de durée "au total" : minutes réparties proportionnellement à la durée des périodes
 * - autre : jalons par période, à compléter
 */
export function proposeChildren(goal: Goal, now = new Date(), maxCount = 12): GoalProposal[] {
  const level = childLevel(goal.level);
  if (!level || !goal.targetDate) return [];
  const from = maxDate([now, goal.startDate ? parseDay(goal.startDate) : now]);
  const to = parseDay(goal.targetDate);
  if (to < from) return [];
  const ps = periods(level, from, to).slice(0, maxCount);
  const totalDays = Math.max(1, differenceInCalendarDays(to, from) + 1);
  let elapsed = 0;
  return ps.map((p) => {
    const days = differenceInCalendarDays(p.end, p.start) + 1;
    elapsed += days;
    const share = elapsed / totalDays;
    const base: GoalProposal = {
      title: `${p.label} — ${goal.title}`,
      level,
      startDate: dayKey(p.start),
      targetDate: dayKey(p.end),
      method: 'auto',
    };
    if (goal.method === 'quantity' && goal.targetValue) {
      const start = goal.currentValue ?? 0;
      const target = Math.round(start + (goal.targetValue - start) * share);
      return { ...base, method: 'quantity', targetValue: target, unit: goal.unit, title: `${p.label} : atteindre ${target.toLocaleString('fr-FR')} ${goal.unit ?? ''}`.trim(), description: `Palier intermédiaire vers « ${goal.title} ». Mets à jour la valeur actuelle ou relie-le à l'objectif financier.` };
    }
    if (goal.method === 'duration' && goal.targetMinutes && (!goal.periodType || goal.periodType === 'total')) {
      const min = Math.round((goal.targetMinutes * days) / totalDays);
      return { ...base, method: 'duration', targetMinutes: min, title: `${p.label} : ${Math.round(min / 60)} h sur ${goal.title}` };
    }
    return { ...base, description: `Ce que je veux avoir accompli pour « ${goal.title} » d'ici la fin de cette période.` };
  });
}

export interface DistributedItem {
  title: string;
  date: string;
  kind: 'work' | 'review' | 'rest';
}

/**
 * Répartition réaliste d'éléments (ex. 8 chapitres) avant une échéance (ex. contrôle dans 10 jours).
 * - garde les derniers jours pour une révision globale
 * - n'utilise que les jours disponibles
 * - prévoit un jour léger tous les `restEvery` jours
 * - plusieurs étapes possibles par élément (lire, fiche, exercices)
 */
export function distributeTowardsDeadline(opts: {
  items: string[];
  steps?: string[];
  from: Date;
  deadline: Date;
  availability?: DayAvailability[];
  reviewDays?: number;
  restEvery?: number;
}): { plan: DistributedItem[]; perDay: number; warning?: string } {
  const steps = opts.steps?.length ? opts.steps : [''];
  const work: string[] = [];
  for (const it of opts.items) for (const st of steps) work.push(st ? `${st} — ${it}` : it);
  const reviewDays = opts.reviewDays ?? 1;
  const restEvery = opts.restEvery ?? 0;
  const days: Date[] = [];
  for (let d = opts.from; d < opts.deadline; d = addDays(d, 1)) {
    const a = opts.availability?.find((x) => x.weekday === d.getDay());
    if (opts.availability && (!a || !a.enabled)) continue;
    days.push(d);
  }
  if (!days.length) return { plan: [], perDay: 0, warning: "Aucun jour disponible avant l'échéance." };
  const reviewCount = Math.min(reviewDays, Math.max(0, days.length - 1));
  const workDaysAll = days.slice(0, days.length - reviewCount);
  const workDays = restEvery > 0 ? workDaysAll.filter((_, i) => (i + 1) % restEvery !== 0) : workDaysAll;
  const restDays = restEvery > 0 ? workDaysAll.filter((_, i) => (i + 1) % restEvery === 0) : [];
  const usable = workDays.length ? workDays : workDaysAll;
  const perDay = Math.ceil(work.length / usable.length);
  const plan: DistributedItem[] = [];
  // répartition équilibrée : l'élément i va au jour floor(i * n / total)
  work.forEach((w, i) => {
    const di = Math.floor((i * usable.length) / work.length);
    plan.push({ title: w, date: dayKey(usable[di]), kind: 'work' });
  });
  for (const r of restDays) plan.push({ title: 'Jour léger : repos ou rattrapage', date: dayKey(r), kind: 'rest' });
  for (const d of days.slice(days.length - reviewCount)) plan.push({ title: 'Révision globale / examen blanc', date: dayKey(d), kind: 'review' });
  plan.sort((a, b) => a.date.localeCompare(b.date));
  const warning = perDay > 4 ? `Rythme soutenu : jusqu'à ${perDay} éléments par jour. Envisage de commencer plus tôt ou de réduire le périmètre.` : undefined;
  return { plan, perDay, warning };
}
