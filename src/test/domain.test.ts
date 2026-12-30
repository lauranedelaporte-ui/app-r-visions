import { yearMonths, wheelYear } from '@/domain/monthWheel';
import { letterDates, letterState, sortLetters, type Letter } from '@/domain/letters';
import { countdownLeft, start as startT, stop as stopT, pause as pauseT } from '@/domain/timer';
import { groupByKind, reorderWithin, taskKind } from '@/domain/taskKind';
import { dayScore } from '@/domain/dayScore';
import { balance, parseSplit } from '@/domain/split';
import { boardGoals } from '@/domain/goalBoard';
import { describe, it, expect } from 'vitest';
import { goal, task, session, block } from './factories';
import { buildGraph, ancestors, canMoveGoal, wouldCreateDepCycle } from '@/domain/tree';
import { computeProgress, financeCurrent } from '@/domain/progress';
import { comparePlanReal, isBlockSession, sessionsForBlock, UNLINKED } from '@/domain/time';
import * as T from '@/domain/timer';
import { schedule, planDisruptedWeek, orderTasks } from '@/domain/scheduler';
import { distributeTowardsDeadline, proposeChildren } from '@/domain/breakdown';
import { levelInfo, streak } from '@/domain/gamification';
import { project, requiredMonthly } from '@/domain/finance';
import { DEFAULT_SETTINGS } from '@/domain/settings';

const ctxOf = (goals: any[], tasks: any[], sessions: any[] = [], extra: any = {}) => ({
  graph: buildGraph(goals, tasks), sessions, habitLogs: [], contributions: [], ...extra,
});

describe('arborescence (poupées russes)', () => {
  const bts = goal({ title: 'BTS', level: '5y' });
  const gestion = goal({ title: 'Gestion', parentId: bts.id, level: 'year' });
  const copro = goal({ title: 'Copropriété', parentId: gestion.id, level: 'month' });
  const g = buildGraph([bts, gestion, copro], []);
  it('remonte les ancêtres jusqu’à la racine', () => {
    expect(ancestors(g, copro.id).map((x) => x.title)).toEqual(['Copropriété', 'Gestion', 'BTS']);
  });
  it('interdit de déplacer un objectif sous son propre descendant', () => {
    expect(canMoveGoal(g, bts.id, copro.id)).toBe(false);
    expect(canMoveGoal(g, copro.id, bts.id)).toBe(true);
  });
  it('détecte les cycles de dépendances', () => {
    const a = task(); const b = task({ dependsOn: [a.id] });
    const gg = buildGraph([], [a, b]);
    expect(wouldCreateDepCycle(gg, a.id, b.id)).toBe(true);
    expect(wouldCreateDepCycle(gg, b.id, a.id)).toBe(false);
  });
});

describe('méthodes de progression', () => {
  it('A. par étapes : 4 / 10 = 40 %', () => {
    const g = goal({ method: 'steps' });
    const tasks = Array.from({ length: 10 }, (_, i) => task({ goalId: g.id, status: i < 4 ? 'done' : 'todo' }));
    const p = computeProgress(g, ctxOf([g], tasks));
    expect(p.ratio).toBeCloseTo(0.4);
  });
  it('B. quantitative : 4 000 / 20 000 € = 20 %', () => {
    const g = goal({ method: 'quantity', currentValue: 4000, targetValue: 20000, unit: '€' });
    expect(computeProgress(g, ctxOf([g], [])).ratio).toBeCloseTo(0.2);
  });
  it('C. par durée : 3 h faites / 2 h prévues = 150 %, plafonné à 100 % vers le résultat', () => {
    const g = goal({ method: 'duration', targetMinutes: 120, periodType: 'week' });
    const now = new Date('2026-03-04T12:00:00');
    const s = [session({ goalId: g.id, start: '2026-03-03T09:00:00', min: 180 })];
    const p = computeProgress(g, { ...ctxOf([g], [], s), now });
    expect(p.ratio).toBeCloseTo(1.5);
    expect(p.capped).toBe(1);
  });
  it('D. par habitude : 7 / 8 séances = 87,5 %', () => {
    const g = goal({ method: 'habit', habitId: 'h1', targetCount: 8, periodType: 'month' });
    const now = new Date('2026-03-20T12:00:00');
    const logs = Array.from({ length: 7 }, (_, i) => ({ id: 'l' + i, habitId: 'h1', date: `2026-03-0${i + 1}`, count: 1, createdAt: '' }));
    const p = computeProgress(g, { ...ctxOf([g], []), habitLogs: logs, now });
    expect(p.ratio).toBeCloseTo(0.875);
  });
  it('E. par jalons pondérés', () => {
    const g = goal({ method: 'milestones', milestones: [{ id: 'a', title: 'a', done: true, weight: 3 }, { id: 'b', title: 'b', done: false, weight: 1 }] });
    expect(computeProgress(g, ctxOf([g], [])).ratio).toBeCloseTo(0.75);
  });
  it('auto : moyenne des sous-objectifs, ignore les objectifs abandonnés et les propositions', () => {
    const root = goal();
    const a = goal({ parentId: root.id, status: 'done' });
    const b = goal({ parentId: root.id });
    const c = goal({ parentId: root.id, status: 'abandoned' });
    const d = goal({ parentId: root.id, suggested: true });
    const p = computeProgress(root, ctxOf([root, a, b, c, d], []));
    expect(p.ratio).toBeCloseTo(0.5);
  });
  it('le temps d’une tâche remonte jusqu’à l’objectif final', () => {
    const bts = goal({ method: 'duration', targetMinutes: 600, periodType: 'total' });
    const ch = goal({ parentId: bts.id });
    const t = task({ goalId: ch.id });
    const p = computeProgress(bts, ctxOf([bts, ch], [t], [session({ taskId: t.id, start: '2026-03-03T09:00:00', min: 45 })]));
    expect(p.done).toBe(45);
  });
  it('finances : valorisation + versements postérieurs', () => {
    const g = goal({ id: 'f', isFinance: true, method: 'quantity', targetValue: 20000 });
    const c = [
      { id: '1', goalId: 'f', date: '2026-01-01', kind: 'deposit' as const, amount: 1000, createdAt: '1' },
      { id: '2', goalId: 'f', date: '2026-02-01', kind: 'valuation' as const, amount: 4000, createdAt: '2' },
      { id: '3', goalId: 'f', date: '2026-03-01', kind: 'deposit' as const, amount: 500, createdAt: '3' },
    ];
    expect(financeCurrent(g, c)).toBe(4500);
  });
  it('palier : suit le montant réel de la cagnotte', () => {
    const pot = goal({ id: 'pot', isFinance: true, method: 'quantity', targetValue: 20000 });
    const step = goal({ id: 'p27', method: 'quantity', targetValue: 6000, financeSourceId: 'pot' });
    const c = [{ id: '1', goalId: 'pot', date: '2027-01-01', kind: 'valuation' as const, amount: 3000, createdAt: '1' }];
    const p = computeProgress(step, { ...ctxOf([pot, step], [], []), contributions: c });
    expect(p.done).toBe(3000);
    expect(p.ratio).toBe(0.5);
  });
  it('palier « total versé » : une baisse de valeur ne fait pas reculer le palier', () => {
    const pot = goal({ id: 'pea', isFinance: true, method: 'quantity', targetValue: 169500 });
    const step = goal({ id: 'v27', method: 'quantity', targetValue: 4633, financeSourceId: 'pea', financeMetric: 'invested' });
    const c = [
      { id: '1', goalId: 'pea', date: '2027-01-01', kind: 'deposit' as const, amount: 4633, createdAt: '1' },
      { id: '2', goalId: 'pea', date: '2027-12-31', kind: 'valuation' as const, amount: 4100, createdAt: '2' },
    ];
    expect(computeProgress(step, { ...ctxOf([pot, step], [], []), contributions: c }).ratio).toBe(1);
  });
});

describe('habitudes', () => {
  it('un objectif « habitude » sans cible propre suit la cible de l’habitude', () => {
    const g = goal({ id: 'm', method: 'habit', habitId: 'h', periodType: 'week' });
    const habit = { id: 'h', title: 'Muscu', frequency: 'weekly', targetCount: 3, identityIds: [], essential: false, archived: false, order: 0, createdAt: '' };
    const today = new Date().toISOString().slice(0, 10);
    const ctx = ctxOf([g], [], [], { habits: [habit], habitLogs: [{ id: '1', habitId: 'h', date: today, count: 1, createdAt: '' }] });
    const p = computeProgress(g, ctx);
    expect(p.total).toBe(3);
    expect(p.done).toBe(1);
  });
});

describe('prévu vs réel', () => {
  it('ne remplace jamais une tâche prévue par une autre activité', () => {
    const vinted = task({ title: 'Vinted' });
    const sport = task({ title: 'Sport' });
    const g = buildGraph([], [vinted, sport]);
    const blocks = [
      block({ taskId: sport.id, title: 'Sport', start: '2026-03-02T08:00:00', min: 120 }),
      block({ taskId: vinted.id, title: 'Vinted', start: '2026-03-02T14:00:00', min: 60 }),
    ];
    const sessions = [
      session({ taskId: sport.id, start: '2026-03-02T08:00:00', min: 180 }),
      session({ label: 'Cuisine', start: '2026-03-02T14:00:00', min: 60 }),
    ];
    const rows = comparePlanReal(blocks, sessions, g, new Date('2026-03-03'));
    const r = (l: string) => rows.find((x) => x.label === l)!;
    expect(r('Sport').ratio).toBeCloseTo(1.5);
    expect(r('Sport').status).toBe('exceeded');
    expect(r('Vinted').status).toBe('missed');
    expect(r('Cuisine').status).toBe('unplanned');
  });
});

describe('chronomètre à horodatages', () => {
  it('survit à la fermeture : le temps est recalculé à partir des horodatages', () => {
    const t0 = new Date('2026-03-02T10:00:00');
    let s = T.start({ label: 'Révisions' }, t0);
    s = T.pause(s, new Date('2026-03-02T10:20:00'));
    s = T.resume(s, new Date('2026-03-02T10:30:00'));
    // "application fermée" puis rouverte 25 min plus tard
    const st = T.stop(s, new Date('2026-03-02T10:55:00'));
    expect(st.durationSec).toBe(45 * 60);
  });
  it('pomodoro : la phase de travail est plafonnée et passe en pause', () => {
    const cfg = { workMin: 25, breakMin: 5, longBreakMin: 15, cyclesBeforeLong: 4, autoStartBreak: true };
    const t0 = new Date('2026-03-02T10:00:00');
    const s = T.start({ mode: 'pomodoro' }, t0);
    const { state, event } = T.advancePomodoro(s, cfg, new Date('2026-03-02T10:40:00'));
    expect(event).toBe('work-done');
    expect(T.workMs(state, new Date('2026-03-02T10:40:00'))).toBe(25 * 60000);
    expect(state.phase).toBe('break');
  });
});

describe('planification', () => {
  const settings = { availability: DEFAULT_SETTINGS.availability, loadFactor: 0.7, maxChunkMin: 90, bufferMin: 15 };
  const now = new Date('2026-03-02T07:00:00'); // lundi
  it('ne dépasse jamais le taux de remplissage', () => {
    const tasks = Array.from({ length: 30 }, () => task({ estimateMin: 120 }));
    const r = schedule({ tasks, blocks: [], settings, now, horizonDays: 7 });
    for (const d of r.dayLoad) expect(d.plannedMin).toBeLessThanOrEqual(d.capacityMin + 1);
    expect(r.unplaceable.length).toBeGreaterThan(0);
  });
  it('prépare un contrôle AVANT le jour J et respecte les événements fixes', () => {
    const exam = task({ title: 'Réviser', estimateMin: 240, dueDate: '2026-03-06', dueKind: 'event' });
    const fixed = block({ fixed: true, title: 'Cours', start: '2026-03-02T09:00:00', min: 480 });
    const r = schedule({ tasks: [exam], blocks: [fixed], settings, now, horizonDays: 10 });
    expect(r.proposals.length).toBeGreaterThan(1);
    for (const p of r.proposals) {
      expect(p.start < '2026-03-06').toBe(true);
      const overlap = new Date(p.start) < new Date(fixed.end) && new Date(p.end) > new Date(fixed.start);
      expect(overlap).toBe(false);
    }
  });
  it('respecte les dépendances', () => {
    const a = task({ title: 'A', estimateMin: 60, importance: 1 });
    const b = task({ title: 'B', estimateMin: 60, importance: 3, dependsOn: [a.id] });
    expect(orderTasks([b, a], now).map((t) => t.title)).toEqual(['A', 'B']);
  });
  it('semaine imprévue : garde l’indispensable, réduit, reporte', () => {
    const ws = new Date('2026-03-02T00:00:00');
    const tasks = [
      task({ title: 'Amende', plannedDate: '2026-03-03', dueDate: '2026-03-05', dueKind: 'deadline' }),
      task({ title: 'Sport', plannedDate: '2026-03-03', minimalVersion: '15 min de marche' }),
      task({ title: 'Vinted', plannedDate: '2026-03-04' }),
    ];
    const p = planDisruptedWeek(tasks, [], ws, now);
    const act = (t: string) => p.items.find((i) => i.task.title === t)!.action;
    expect(act('Amende')).toBe('keep');
    expect(act('Sport')).toBe('reduce');
    expect(act('Vinted')).toBe('postpone');
  });
});

describe('découpage', () => {
  it('8 chapitres en 10 jours avec révision globale finale', () => {
    const r = distributeTowardsDeadline({ items: Array.from({ length: 8 }, (_, i) => `Chapitre ${i + 1}`), from: new Date('2026-03-02'), deadline: new Date('2026-03-12'), reviewDays: 1 });
    const work = r.plan.filter((p) => p.kind === 'work');
    expect(work).toHaveLength(8);
    expect(r.plan.at(-1)!.kind).toBe('review');
    expect(new Set(work.map((w) => w.date)).size).toBe(8); // un chapitre par jour
  });
  it('objectif quantitatif annuel → paliers trimestriels cumulés', () => {
    const g = goal({ level: 'year', method: 'quantity', currentValue: 4000, targetValue: 20000, startDate: '2026-01-01', targetDate: '2026-12-31' });
    const ps = proposeChildren(g, new Date('2026-01-01T08:00:00'));
    expect(ps).toHaveLength(4);
    expect(ps.at(-1)!.targetValue).toBe(20000);
    expect(ps[0].level).toBe('quarter');
  });
});

describe('gamification', () => {
  it('niveaux progressifs', () => {
    expect(levelInfo(0).level).toBe(1);
    expect(levelInfo(100).level).toBe(2);
    expect(levelInfo(249).level).toBe(2);
    expect(levelInfo(250).level).toBe(3);
  });
  it('un jour manqué est protégé par un joker, pas deux d’affilée', () => {
    const today = new Date('2026-03-10T12:00:00');
    const a = new Set(['2026-03-10', '2026-03-09', '2026-03-07', '2026-03-06']);
    expect(streak(a, today).current).toBe(4);
    const b = new Set(['2026-03-10', '2026-03-07']);
    expect(streak(b, today).current).toBe(1);
  });
});

describe('finances', () => {
  it('distingue sommes investies et valorisation', () => {
    const p = project({ initial: 1000, monthly: 100, annualRate: 0, years: 1 });
    expect(p.at(-1)!.invested).toBe(2200);
    expect(p.at(-1)!.gains).toBe(0);
    expect(requiredMonthly({ current: 0, target: 1200, months: 12, annualRate: 0 })).toBeCloseTo(100);
  });
});

import { habitStats, habitTotal, lastDoneInPeriod, periodDone } from '@/domain/habits';
import { activeDays } from '@/domain/gamification';
import { projectProgress } from '@/domain/projects';
import type { Habit, HabitLog, Project } from '@/db/types';

describe('habitudes', () => {
  const h: Habit = { id: 'h1', title: 'Lire', frequency: 'daily', targetCount: 1, identityIds: [], essential: false, archived: false, order: 0, createdAt: '2026-03-01T08:00:00' };
  const log = (date: string): HabitLog => ({ id: date, habitId: 'h1', date, count: 1, createdAt: date });
  const now = new Date('2026-03-10T20:00:00');
  it('série quotidienne : la journée en cours ne casse pas la série', () => {
    const logs = ['2026-03-07', '2026-03-08', '2026-03-09'].map(log);
    const st = habitStats(h, logs, new Set(), now);
    expect(st.current).toBe(3);
    expect(st.doneNow).toBe(false);
  });
  it('un jour de repos déclaré est neutre', () => {
    const logs = ['2026-03-07', '2026-03-09', '2026-03-10'].map(log);
    expect(habitStats(h, logs, new Set(['2026-03-08']), now).current).toBe(3);
    expect(habitStats(h, logs, new Set(), now).current).toBe(2);
  });
  it('habitude hebdomadaire en minutes', () => {
    const w: Habit = { ...h, frequency: 'weekly', targetMinutes: 120 };
    const logs: HabitLog[] = [{ ...log('2026-03-09'), minutes: 60 }, { ...log('2026-03-10'), minutes: 70 }];
    const st = habitStats(w, logs, new Set(), now);
    expect(st.amountNow).toBe(130);
    expect(st.doneNow).toBe(true);
  });
});

describe('jours actifs & projets', () => {
  it('le temps chronométré, sans XP, compte comme jour actif', () => {
    const a = activeDays({ xp: [], dayMarks: [], sessions: [session({ start: '2026-03-05T10:00:00', min: 30 })] });
    expect(a.has('2026-03-05')).toBe(true);
  });
  it('progression de projet = tâches + jalons, plafonnée par construction', () => {
    const p: Project = { id: 'p', title: 'Vinted', status: 'active', resources: [], milestones: [{ id: 'm', title: 'Boutique ouverte', done: true }], createdAt: '', updatedAt: '' };
    const ts = [task({ projectIds: ['p'], status: 'done' }), task({ projectIds: ['p'] }), task({ projectIds: ['p'], status: 'dropped' })];
    const r = projectProgress(p, ts);
    expect(r.total).toBe(3);
    expect(r.ratio).toBeCloseTo(2 / 3);
  });
});

describe('créneau coché « fait »', () => {
  it('relie la session au créneau, même après une resynchro Google (nouvel id)', () => {
    const b = block({ title: 'Ranger ma chambre', externalId: 'g1', start: '2026-12-08T11:00:00Z', min: 30 });
    const s = session({ blockId: b.id, blockExt: 'g1', start: '2026-12-08T11:00:00Z', min: 20 });
    expect(isBlockSession(s, b)).toBe(true);
    expect(isBlockSession(s, { id: 'autre-id', externalId: 'g1' })).toBe(true);
    expect(isBlockSession(s, { id: 'autre-id' })).toBe(false);
  });
  it('une séance chronométrée coche le créneau du même nom, le plus proche', () => {
    const sport = block({ title: 'Sport', externalId: 'g2', start: '2026-12-08T09:30:00Z', min: 30 });
    const soir = block({ title: 'Sport', start: '2026-12-08T18:00:00Z', min: 30 });
    const oral = block({ title: 'Oral à voix haute', start: '2026-12-08T10:00:00Z', min: 50 });
    const all = [sport, soir, oral];
    const s = session({ label: '🏃 Un peu de sport (30 min)', start: '2026-12-08T10:50:00Z', min: 66 });
    expect(sessionsForBlock(sport, [s], all)).toHaveLength(1);
    expect(sessionsForBlock(soir, [s], all)).toHaveLength(0);
    expect(sessionsForBlock(oral, [s], all)).toHaveLength(0);
    // autre jour : rien
    expect(sessionsForBlock(sport, [session({ label: 'Sport', start: '2026-12-09T09:30:00Z', min: 30 })], all)).toHaveLength(0);
    // décochée : ne se rattache plus par son nom
    expect(sessionsForBlock(sport, [{ ...s, blockId: UNLINKED }], all)).toHaveLength(0);
  });
});

import { occurrencesBetween, horizonDay, parseOccurrenceId } from '@/domain/recurring';
describe('créneaux qui se répètent', () => {
  const s = { id: 'x', title: 'Souplesse', days: [5], time: '18:30', minutes: 25, from: '2026-12-11', until: '2027-06-30' };
  it('crée les vendredis dans la fenêtre, avec des ids stables', () => {
    const o = occurrencesBetween(s, '2026-12-09', '2026-12-31', 'now');
    expect(o.map((b) => b.id)).toEqual(['rec-x-2026-12-11', 'rec-x-2026-12-18', 'rec-x-2026-12-25']);
    const st = new Date(o[0].start);
    expect([st.getHours(), st.getMinutes()]).toEqual([18, 30]);
    expect((new Date(o[0].end).getTime() - st.getTime()) / 60000).toBe(25);
  });
  it('ne recrée pas ce qui est déjà fait et respecte la date de fin', () => {
    expect(occurrencesBetween({ ...s, skip: ['2026-12-11', '2026-12-18'] }, '2026-12-09', '2026-12-31', 'now').map((b) => b.id)).toEqual(['rec-x-2026-12-25']);
    // perdues pendant une synchro : elles reviennent, même si la série a déjà été préparée
    expect(occurrencesBetween({ ...s, doneUntil: '2027-02-04' }, '2026-12-09', '2026-12-31', 'now')).toHaveLength(3);
    expect(parseOccurrenceId('rec-souplesse-ven-2026-12-11')).toEqual({ seriesId: 'souplesse-ven', day: '2026-12-11' });
    expect(occurrencesBetween(s, '2027-06-20', '2027-07-31', 'now').map((b) => b.id)).toEqual(['rec-x-2027-06-25']);
  });
  it('une seule fois quand il n’y a pas de jours', () => {
    const one = { ...s, days: [], from: '2026-12-12', until: undefined };
    expect(occurrencesBetween(one, '2026-12-09', '2027-01-31', 'now').map((b) => b.id)).toEqual(['rec-x-2026-12-12']);
    expect(occurrencesBetween(one, '2026-12-13', '2027-01-31', 'now')).toEqual([]);
  });
  it('horizon', () => expect(horizonDay('2026-12-09', 7)).toBe('2026-12-16'));
});

import { taskHorizon, laterBucket } from '@/domain/horizon';
describe('tâches rangées par moment', () => {
  const today = '2026-12-09'; // mercredi
  it('semaine, mois, sans date, plus tard, un jour', () => {
    expect(taskHorizon(task({ dueDate: '2026-12-13' }), today)).toBe('week');
    expect(taskHorizon(task({ dueDate: '2026-12-01' }), today)).toBe('week'); // en retard
    expect(taskHorizon(task({ dueDate: '2026-12-14' }), today)).toBe('month');
    expect(taskHorizon(task({ dueDate: '2027-01-05' }), today)).toBe('later');
    expect(taskHorizon(task({ dueDate: '2033-12-31', plannedDate: '2026-12-11' }), today)).toBe('week');
    expect(taskHorizon(task({}), today)).toBe('nodate');
    expect(taskHorizon(task({ flexibility: 'optional' }), today)).toBe('someday');
    expect(laterBucket(task({ dueDate: '2027-01-20' }), today)).toBe('next-month');
    expect(laterBucket(task({ dueDate: '2027-09-01' }), today)).toBe('year');
    expect(laterBucket(task({ dueDate: '2033-01-01' }), today)).toBe('beyond');
  });
});
describe('planification : échéances lointaines', () => {
  const settings = { availability: DEFAULT_SETTINGS.availability, loadFactor: 0.7, maxChunkMin: 90, bufferMin: 15 };
  it('ne cale pas maintenant une tâche prévue dans des années', () => {
    const far = task({ title: 'Virement 2033', estimateMin: 15, dueDate: '2033-01-01' });
    const near = task({ title: 'Bientôt', estimateMin: 15, dueDate: '2026-03-20' });
    const r = schedule({ tasks: [far, near], blocks: [], settings, now: new Date('2026-03-02T07:00:00'), horizonDays: 14 });
    expect(r.proposals.map((p) => p.taskId)).toEqual([near.id]);
    expect(r.unplaceable).toEqual([]);
  });
});

import { missedTasks } from '@/domain/missed';
describe('tâches à rattraper', () => {
  const now = new Date('2026-12-09T15:00:00');
  it('créneau passé cette semaine sans nouveau créneau, ou date dépassée', () => {
    const a = task({ title: 'Appeler la banque (frais)' });
    const b = task({ title: 'Refaire mes ongles', plannedDate: '2026-12-08' });
    const c = task({ title: 'Payer mon amende', plannedDate: '2026-12-08' });
    const old = task({ title: 'Ranger le garage' });
    const blocks = [
      block({ title: '📞 Appeler Euromaster (pneus) + la banque (frais)', start: '2026-12-08T17:00:00', min: 30 }),
      block({ title: 'Payer mon amende', start: '2026-12-10T09:00:00', min: 15 }), // recalée demain
      block({ title: 'Ranger le garage', start: '2026-11-20T10:00:00', min: 60 }), // trop ancien
    ];
    expect([...missedTasks([a, b, c, old], blocks, now)].sort()).toEqual([a.id, b.id].sort());
  });
  it('passent en premier dans la planification', () => {
    const big = task({ title: 'Important', importance: 3, urgency: 3 });
    const m = task({ title: 'Oubliée', importance: 1, urgency: 1 });
    expect(orderTasks([big, m], now, new Set([m.id])).map((t) => t.title)).toEqual(['Oubliée', 'Important']);
  });
});

describe('prévu / réel en cours de semaine', () => {
  it('un mercredi midi, 16 h de cours faites sur 24 h prévues = dans les temps', () => {
    const blocks = ['2026-12-07', '2026-12-08', '2026-12-09'].map((d) => block({ title: 'École', start: `${d}T08:00:00`, min: 480 }));
    const sessions = ['2026-12-07', '2026-12-08'].map((d) => session({ label: 'École', start: `${d}T08:00:00`, min: 480 }));
    const [r] = comparePlanReal(blocks, sessions, buildGraph([], []), new Date('2026-12-09T12:00:00'));
    expect(r.plannedMin).toBe(1440);
    expect(r.plannedSoFarMin).toBe(960);
    expect(r.status).toBe('ongoing');
    expect(r.ratio).toBe(1);
  });
});

describe('ordre choisi à la main', () => {
  it('passe avant le calcul automatique', () => {
    const a = task({ title: 'A', importance: 3, urgency: 3 });
    const b = task({ title: 'B', importance: 1, urgency: 1 });
    expect(orderTasks([a, b], new Date(), undefined, new Map([[b.id, 0], [a.id, 1]])).map((t) => t.title)).toEqual(['B', 'A']);
  });
});

import { searchAll, norm } from '@/domain/search';
describe('recherche agenda + tâches', () => {
  const now = new Date('2026-12-09T12:00:00Z');
  it('trouve sans accents ni majuscules, à venir d’abord', () => {
    const blocks = [
      block({ id: 'p', title: 'Appeler Euromaster', start: '2026-12-01T10:00:00Z', min: 15 }),
      block({ id: 'f2', title: 'Pneus chez Euromaster', start: '2026-12-19T10:00:00Z', min: 60 }),
      block({ id: 'f1', title: 'Réparer pneus EUROMASTER', start: '2026-12-09T16:00:00Z', min: 60 }),
      block({ id: 'x', title: 'Cours', start: '2026-12-09T08:00:00Z', min: 120 }),
    ];
    const tasks = [task({ id: 'd', title: 'Appeler Euromaster', status: 'done' }), task({ id: 'o', title: 'Faire réparer mes pneus chez Euromaster' })];
    const r = searchAll('éuromaster', tasks, blocks, now);
    expect(r.blocks.map((b) => b.id)).toEqual(['f1', 'f2', 'p']);
    expect(r.tasks.map((t) => t.id)).toEqual(['o', 'd']);
    expect(searchAll('pneus euromaster', tasks, blocks, now).blocks.map((b) => b.id)).toEqual(['f1', 'f2']);
    expect(searchAll('  ', tasks, blocks, now).blocks).toEqual([]);
    expect(norm('Été')).toBe('ete');
  });
});

import { totalsByCategory, totalIn } from '@/domain/income';
describe('revenus par catégorie', () => {
  const book = {
    categories: [{ id: 'v', name: 'Vinted' }, { id: 'j', name: 'Job' }, { id: 'a', name: 'Autre' }],
    entries: [
      { id: '1', date: '2026-12-09', amount: 30, categoryId: 'v' },
      { id: '2', date: '2026-12-02', amount: 15, categoryId: 'v' },
      { id: '3', date: '2026-11-20', amount: 200, categoryId: 'j' },
      { id: '4', date: '2025-06-01', amount: 50, categoryId: 'a' },
      { id: '5', date: '2026-12-20', amount: 99, categoryId: 'v' },
    ],
  };
  it('totalise par période sans compter le futur', () => {
    const m = totalsByCategory(book, 'month', '2026-12-09');
    expect(m[0]).toMatchObject({ total: 45, count: 2 });
    expect(m.find((r) => r.category.id === 'j')?.total).toBe(0);
    expect(totalIn(book, 'year', '2026-12-09')).toBe(245);
    expect(totalIn(book, 'all', '2026-12-09')).toBe(295);
  });
});

import { lostRows } from '@/lib/syncmerge';
describe('synchro : jamais effacer ce qui n’a pas été supprimé ici', () => {
  it('récupère les lignes perdues, laisse partir les vraies suppressions', () => {
    const remote = [{ id: 'a' }, { id: 'euromaster' }, { id: 'supprimé' }];
    const local = [{ id: 'a' }, { id: 'nouveau' }];
    expect(lostRows('blocks', local, remote, { supprimé: 1 }).map((r) => r.id)).toEqual(['euromaster']);
    expect(lostRows('kv', [{ key: 'x' }], [{ key: 'x' }, { key: 'y' }]).map((r) => r.key)).toEqual(['y']);
  });
});

import { salvageRows, categoryMerges } from '@/lib/syncmerge';
describe('sauvegarde abîmée : on récupère ce qui est entier', () => {
  const rows = Array.from({ length: 20 }, (_, i) => ({ id: `b${String(i).padStart(2, '0')}`, start: `s${i}`, title: `T{${i}}, "x"`, source: 'local', createdAt: 'c' }));
  const json = JSON.stringify(rows);
  it('deux versions mélangées en plein milieu d’un élément', () => {
    const a = json.slice(0, 700);
    const other = JSON.stringify(rows.map((r) => ({ ...r, title: r.title + '!' })));
    const mixed = a + other.slice(760);
    const got = salvageRows('blocks', mixed);
    expect(got.length).toBeGreaterThanOrEqual(17);
    expect(new Set(got.map((r) => r.id)).size).toBe(got.length);
    expect(got.every((r) => typeof r.title === 'string' && 'createdAt' in r)).toBe(true);
  });
  it('ne prend pas un sous-élément pour une ligne', () => {
    const goals = Array.from({ length: 12 }, (_, i) => ({ id: `g${i}`, title: 'G', level: 'year', createdAt: 'c', milestones: [{ id: `m${i}a`, title: 'a' }, { id: `m${i}b`, title: 'b' }] }));
    const s = JSON.stringify(goals);
    const got = salvageRows('goals', s.slice(0, 150) + s.slice(170));
    expect(got.some((r) => String(r.id).startsWith('m'))).toBe(false);
    expect(got.length).toBeGreaterThanOrEqual(10);
  });
  it('version intacte : tout revient', () => {
    expect(salvageRows('blocks', json)).toHaveLength(20);
    expect(salvageRows('kv', JSON.stringify([{ key: 'a', value: { x: [{ y: 1 }, { z: 2 }] } }, { key: 'b', value: 1 }]))).toHaveLength(2);
  });
  it('catégories en double : on garde la plus utilisée', () => {
    const cats = [{ id: 'f1', name: 'Finances', order: 0 }, { id: 'f2', name: 'Finances', order: 0 }, { id: 's1', name: 'Sport', order: 1 }, { id: 'f3', name: 'finances ', order: 0 }];
    const m = categoryMerges(cats, new Map([['f2', 5], ['f1', 1]]));
    expect([...m]).toEqual([['f1', 'f2'], ['f3', 'f2']]);
  });
});

import { topTasks } from '@/domain/agendaTop';
describe('bande « sans heure » de l’agenda', () => {
  const days = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'];
  const wk: [string, string] = ['2026-12-07', '2026-12-13'];
  const now = new Date('2026-12-10T10:00:00');
  it('range par jour, ramène le passé à aujourd’hui, met les échéances dans la semaine', () => {
    const tasks = [
      task({ id: 'p', plannedDate: '2026-12-11' }),
      task({ id: 'late', plannedDate: '2026-12-08' }),
      task({ id: 'dueToday', dueDate: '2026-12-10' }),
      task({ id: 'dueSun', dueDate: '2026-12-13' }),
      task({ id: 'next', dueDate: '2026-12-20' }),
      task({ id: 'nodate' }),
      task({ id: 'done', plannedDate: '2026-12-11', status: 'done' }),
      task({ id: 'slotted', plannedDate: '2026-12-11' }),
      task({ id: 'pastSlot', plannedDate: '2026-12-10' }),
    ];
    const blocks = [
      block({ taskId: 'slotted', start: '2026-12-11T09:00:00', min: 30 }),
      block({ taskId: 'pastSlot', start: '2026-12-10T08:00:00', min: 30 }),
    ];
    const r = topTasks(tasks, blocks, days, wk, '2026-12-10', now);
    expect(r.byDay.get('2026-12-11')!.map((x) => x.task.id)).toEqual(['p']);
    expect(r.byDay.get('2026-12-10')!.map((x) => x.task.id).sort()).toEqual(['dueToday', 'late']);
    expect(r.byDay.get('2026-12-08')).toEqual([]);
    expect(r.week.map((x) => x.task.id)).toEqual(['dueSun']);
  });
  it('ramène en haut d’aujourd’hui une tâche dont le créneau d’un jour d’avant n’a pas été fait', () => {
    const tasks = [
      task({ id: 'missed' }),
      task({ id: 'replanned' }),
      task({ id: 'doneOne', status: 'done' }),
      task({ id: 'thisMorning' }),
    ];
    const blocks = [
      block({ taskId: 'missed', start: '2026-12-08T09:00:00', min: 30 }),
      block({ taskId: 'replanned', start: '2026-12-08T10:00:00', min: 30 }),
      block({ taskId: 'replanned', start: '2026-12-11T10:00:00', min: 30 }),
      block({ taskId: 'doneOne', start: '2026-12-08T11:00:00', min: 30 }),
      block({ taskId: 'thisMorning', start: '2026-12-10T08:00:00', min: 30 }),
    ];
    const r = topTasks(tasks, blocks, days, wk, '2026-12-10', now);
    const today = r.byDay.get('2026-12-10')!;
    expect(today.map((x) => x.task.id)).toEqual(['missed']);
    expect(today[0]).toMatchObject({ kind: 'late', date: '2026-12-08' });
  });
});

import { toSchedule } from '@/domain/agendaTop';
describe('« À caser » à côté de l’agenda', () => {
  const now = new Date('2026-12-11T12:00:00');
  const opts = { weekEnd: '2026-12-13', soonLimit: '2026-12-31', now };
  it('cache les séances des semaines suivantes, les étapes d’après et ce qui attend', () => {
    const a = task({ id: 'a', title: 'NFC 3', projectIds: ['p'], order: 3 });
    const tasks = [
      task({ id: 'sport', title: 'Sport sem. 14', startDate: '2026-12-14', dueDate: '2026-12-20' }),
      a,
      task({ id: 'b', title: 'NFC 4', projectIds: ['p'], order: 4 }),
      task({ id: 'c', title: 'Trier 1/4', goalId: 'g', order: 1 }),
      task({ id: 'd', title: 'Trier 2/4', goalId: 'g', order: 2 }),
      task({ id: 'e', title: 'Contrôle', goalId: 'g', order: 9, dueDate: '2026-12-28' }),
      task({ id: 'f', title: 'Lessive' }),
      task({ id: 'w', title: 'Attend', dependsOn: ['f'] }),
      task({ id: 'busy', title: 'Déjà casée' }),
    ];
    const blocks = [block({ taskId: 'busy', start: '2026-12-12T10:00:00', min: 30 })];
    expect(toSchedule(tasks, blocks, opts).map((t) => t.id).sort()).toEqual(['a', 'c', 'e', 'f']);
  });
});

describe('« À caser » et doublons', () => {
  it('cache le doublon d’une tâche déjà casée', () => {
    const now = new Date('2026-12-11T12:00:00');
    const tasks = [task({ id: 'x', title: 'sache linge' }), task({ id: 'y', title: 'Sache  linge' })];
    const blocks = [block({ taskId: 'x', start: '2026-12-11T22:00:00', min: 5 })];
    expect(toSchedule(tasks, blocks, { weekEnd: '2026-12-13', soonLimit: '2026-12-31', now })).toEqual([]);
  });
});

describe('cartes d’objectifs', () => {
  it('garde le plus grand objectif daté de l’année, sans répéter ses sous-objectifs', () => {
    const a = goal({ id: 'a', level: 'year', targetDate: '2027-12-31' });
    const b = goal({ id: 'b', level: 'quarter', parentId: 'a', targetDate: '2027-03-31' });
    const c = goal({ id: 'c', level: 'quarter', targetDate: '2027-01-31' });
    const e = goal({ id: 'e', level: 'year', targetDate: '2028-01-31' });
    const all = [a, b, c, e];
    const ids = (p = {}) => boardGoals(all, buildGraph(all, []), 2027, p).map((g) => g.id);
    expect(ids()).toEqual(['c', 'a']);
    expect(ids({ hidden: ['a'], shown: ['e'] })).toEqual(['c', 'e']);
  });
  it('« à définir » tant que rien n’est validé, puis chaque tâche ajoute sa part', () => {
    const g = goal({ id: 'g', method: 'auto' });
    const ts = [task({ id: 't1', goalId: 'g', status: 'done' }), task({ id: 't2', goalId: 'g' })];
    const c = ctxOf([g], ts);
    expect(computeProgress(g, { ...c, plans: {} }).todo).toBe(true);
    const p = computeProgress(g, { ...c, plans: { g: { mode: 'tasks', shares: { t1: 30, t2: 70 }, at: '' } } });
    expect(p.todo).toBeFalsy();
    expect(p.capped).toBeCloseTo(0.3);
  });
  it('un objectif chiffré suit le vrai chiffre, pas les tâches', () => {
    const g = goal({ id: 'g', method: 'quantity', targetValue: 1000000, currentValue: 270000, unit: '€' });
    expect(computeProgress(g, { ...ctxOf([g], [task({ goalId: 'g', status: 'done' })]), plans: {} }).capped).toBeCloseTo(0.27);
    const empty = goal({ id: 'h', method: 'quantity', targetValue: 1000000 });
    expect(computeProgress(empty, { ...ctxOf([empty], []), plans: {} }).todo).toBe(true);
  });
  it('les parts font toujours 100', () => {
    expect(balance(['a', 'b', 'c'])).toEqual({ a: 34, b: 33, c: 33 });
    expect(balance(['a', 'b'], { a: 1, b: 3 })).toEqual({ a: 25, b: 75 });
    expect(parseSplit('Voici : [{"n":1,"part":60},{"n":2,"part":60}]', ['a', 'b'])).toEqual({ a: 50, b: 50 });
    expect(parseSplit('[{"n":1,"part":60}]', ['a', 'b'])).toBeNull();
  });
});

describe('catégories de tâches', () => {
  const today = '2026-12-30';
  it('suit les boutons de l’éditeur, une seule catégorie par tâche', () => {
    expect(taskKind(task({ urgency: 3, importance: 3 }), today)).toBe('urgent');
    expect(taskKind(task({ importance: 3, estimateMin: 10 }), today)).toBe('impact');
    expect(taskKind(task({ estimateMin: 15 }), today)).toBe('quick');
    expect(taskKind(task({ flexibility: 'optional', importance: 1, urgency: 1, estimateMin: 10 }), today)).toBe('someday');
    expect(taskKind(task(), today)).toBe('normal');
  });
  it('devient urgente à l’approche d’une vraie date limite, pas d’une date visée', () => {
    expect(taskKind(task({ dueKind: 'deadline', dueDate: '2027-01-06' }), today)).toBe('urgent');
    expect(taskKind(task({ dueKind: 'deadline', dueDate: '2027-01-07' }), today)).toBe('normal');
    expect(taskKind(task({ dueKind: 'target', dueDate: '2026-12-31' }), today)).toBe('normal');
  });
  it('ne perd aucune tâche et garde l’ordre', () => {
    const l = [task({ id: 'a' }), task({ id: 'b', importance: 3 }), task({ id: 'c' })];
    expect(groupByKind(l, today).map((g) => g.tasks.map((t) => t.id))).toEqual([['b'], ['a', 'c']]);
    expect(reorderWithin(['a', 'b', 'c'], ['a', 'c'], ['c', 'a'])).toEqual(['c', 'b', 'a']);
  });
});

describe('la journée en un pourcentage', () => {
  it('compte une seule fois une tâche qui a son créneau, et ignore les retards', () => {
    const done = task({ id: 'a', status: 'done', completedAt: '2026-03-03T10:00:00', plannedDate: '2026-03-03' });
    const tasks = [done, task({ id: 'b', plannedDate: '2026-03-03' }), task({ id: 'late', plannedDate: '2026-03-01' })];
    const d = { tasks, blocks: [block({ taskId: 'a', start: '2026-03-03T09:00:00', min: 60 })], sessions: [], habits: [], habitLogs: [] };
    const g = buildGraph([], tasks);
    expect(dayScore(d, g, '2026-03-03')).toMatchObject({ done: 1, total: 2, ratio: 0.5, blocks: { done: 1, total: 1 }, tasks: { done: 0, total: 1 } });
    expect(dayScore(d, g, '2026-03-04').ratio).toBeNull();
  });
});

describe('total d’une habitude', () => {
  it('compte les fois, ou les minutes si la cible est en minutes', () => {
    const logs = [{ id: '1', habitId: 'a', date: '2026-03-01', count: 2, minutes: 10, createdAt: '' }, { id: '2', habitId: 'a', date: '2026-03-02', count: 1, createdAt: '' }, { id: '3', habitId: 'b', date: '2026-03-02', count: 9, createdAt: '' }];
    expect(habitTotal({ id: 'a' }, logs)).toBe(3);
    expect(habitTotal({ id: 'a', targetMinutes: 20 }, logs)).toBe(10);
  });
});

describe('habitude du mois ou de la semaine', () => {
  const log = (date: string) => [{ id: '1', habitId: 'a', date, count: 1, createdAt: '' }];
  const h = (frequency: 'weekly' | 'monthly') => ({ id: 'a', title: 'A', frequency, targetCount: 1, identityIds: [], essential: false, archived: false, order: 0, createdAt: '2026-01-01T00:00:00' });
  it('reste faite jusqu’à la fin de la période, puis repart à zéro', () => {
    const l = log('2026-03-03');
    expect(periodDone(h('monthly'), l, new Date(2026, 2, 31))).toBe(true);
    expect(lastDoneInPeriod(h('monthly'), l, new Date(2026, 2, 31))).toBe('2026-03-03');
    expect(periodDone(h('monthly'), l, new Date(2026, 3, 1))).toBe(false);
    expect(periodDone(h('weekly'), l, new Date(2026, 2, 8))).toBe(true);
    expect(periodDone(h('weekly'), l, new Date(2026, 2, 9))).toBe(false);
  });
});

describe('roue des mois', () => {
  it('compte ce qui est noté dans chaque mois, et prépare l’année suivante en décembre', () => {
    const m = yearMonths({
      blocks: [block({ start: '2027-01-05T09:00:00', min: 30 }), block({ start: '2026-01-05T09:00:00', min: 30 })],
      tasks: [task({ dueDate: '2027-03-02' }), task({ dueDate: '2027-03-03', status: 'done' })],
      goals: [goal({ targetDate: '2027-12-31' }), goal({ targetDate: '2027-12-31', status: 'done' })],
    }, 2027);
    expect([m[0].blocks, m[2].tasks, m[11].goals.length, m[5].empty]).toEqual([1, 1, 1, true]);
    expect(wheelYear(new Date(2026, 11, 30))).toBe(2027);
    expect(wheelYear(new Date(2027, 0, 1))).toBe(2027);
  });
});

describe('lettres au futur', () => {
  const l = (p: Partial<Letter>): Letter => ({ id: 'a', text: 't', createdAt: '2026-12-30T10:00:00Z', openOn: '2027-06-30', ...p });
  it('reste fermée jusqu’à la date, puis s’ouvre', () => {
    expect(letterState(l({}), '2027-06-29')).toBe('sealed');
    expect(letterState(l({}), '2027-06-30')).toBe('ready');
    expect(letterState(l({ openedAt: '2027-07-01T10:00:00Z' }), '2027-07-02')).toBe('opened');
    expect(letterDates('2026-12-30').map((x) => x.day)).toEqual(['2027-01-30', '2027-06-30', '2027-12-30', '2027-12-31']);
    expect(sortLetters([l({ id: 'far', openOn: '2028-01-01' }), l({ id: 'near', openOn: '2027-01-02' }), l({ id: 'ready', openOn: '2026-01-01' })], '2026-12-30').map((x) => x.id)).toEqual(['ready', 'near', 'far']);
  });
});

describe('compte à rebours Focus', () => {
  const t0 = new Date('2026-12-30T10:00:00Z');
  const at = (min: number) => new Date(t0.getTime() + min * 60000);
  it('ne note que la durée visée, même si l’app était fermée, et tient compte des pauses', () => {
    const s = startT({ targetMs: 15 * 60000 }, t0);
    expect(countdownLeft(s, at(5))).toBe(10 * 60000);
    expect(stopT(s, at(60))).toEqual({ start: t0.toISOString(), end: at(15).toISOString(), durationSec: 900 });
    expect(countdownLeft(pauseT(s, at(5)), at(60))).toBe(10 * 60000);
    expect(countdownLeft(startT({}, t0), at(5))).toBeNull();
  });
});
