import type { GoalPlan, GoalPlans } from '@/domain/split';
/**
 * Actions métier : toute écriture passe par ici.
 * Chaque action garde l'historique, attribue l'XP et déclenche les célébrations.
 */
import { db } from './db';
import type {
  Category, Contribution, Goal, GoalStatus, Habit, HabitLog, HistoryEvent, Identity, JournalEntry, Letter, PlanBlock, Project,
  Review, ReviewKind, Reward, Routine, Task, TimeSession, VisionItem, ID,
} from './types';
import { dayKey, nowIso, uid } from '@/lib/util';
import { emit, toast } from '@/lib/events';
import { DEFAULT_SETTINGS, mergeSettings, type Settings } from '@/domain/settings';
import { XP, goalXp, levelInfo, levelTitle, taskXp, activeDays } from '@/domain/gamification';
import * as Timer from '@/domain/timer';
import type { ProposedBlock, ProposedMove, DisruptedPlan } from '@/domain/scheduler';
import type { GoalProposal } from '@/domain/breakdown';
import { DEFAULT_CATEGORIES, STATUS_LABEL } from '@/domain/constants';
import { sessionsForBlock, UNLINKED } from '@/domain/time';
import { horizonDay, occurrencesBetween, parseOccurrenceId, RECURRING_KEY, type RecurringBlock } from '@/domain/recurring';
import type Dexie from 'dexie';
import { categoryMerges } from '@/lib/syncmerge';
import { EMPTY_BOOK, INCOME_KEY, type IncomeBook, type IncomeCategory, type IncomeEntry } from '@/domain/income';
import { differenceInCalendarDays } from 'date-fns';
import { parseDay } from '@/lib/util';

// ─────────────────────────── Réglages ───────────────────────────

export async function getSettings(): Promise<Settings> {
  const row = await db.kv.get('settings');
  return mergeSettings(row?.value as Partial<Settings> | undefined);
}

export async function saveSettings(patch: Partial<Settings>) {
  const cur = await getSettings();
  await db.kv.put({ key: 'settings', value: { ...cur, ...patch } });
}

export async function getKV<T>(key: string, fallback: T): Promise<T> {
  const r = await db.kv.get(key);
  return (r?.value as T) ?? fallback;
}
export async function setKV(key: string, value: unknown) {
  await db.kv.put({ key, value });
}

/** Crée dans l'agenda les prochaines occurrences des créneaux qui se répètent (sans doublon). */
export async function materializeRecurring(today = dayKey()) {
  const list = await getKV<RecurringBlock[]>(RECURRING_KEY, []);
  if (!list.length) return 0;
  const to = horizonDay(today);
  const now = nowIso();
  let added = 0;
  const next = [];
  for (const s of list) {
    const occ = occurrencesBetween(s, today, to, now);
    if (occ.length) {
      const existing = new Set((await db.blocks.bulkGet(occ.map((o) => o.id))).filter(Boolean).map((b) => b!.id));
      const fresh = occ.filter((o) => !existing.has(o.id));
      if (fresh.length) await db.blocks.bulkAdd(fresh);
      added += fresh.length;
    }
    next.push(s.doneUntil && s.doneUntil >= to ? s : { ...s, doneUntil: to });
  }
  if (next.some((s, i) => s !== list[i])) await setKV(RECURRING_KEY, next);
  return added;
}

// ─────────────────────────── XP ───────────────────────────

export async function awardXp(amount: number, reason: string, refType?: string, refId?: string, opts: { silent?: boolean; dedupe?: boolean } = {}) {
  if (!amount) return 0;
  if (opts.dedupe && refId) {
    const exists = await db.xp.where('refId').equals(refId).count();
    if (exists) return 0;
  }
  const all = await db.xp.toArray();
  const before = all.reduce((s, x) => s + x.amount, 0);
  const today = dayKey();
  // Bonus de reprise : première action du jour après ≥ 3 jours sans activité
  if (amount > 0 && !all.some((x) => x.date === today)) {
    const marks = await db.dayMarks.toArray();
    const days = [...activeDays({ xp: all, dayMarks: marks, sessions: await db.sessions.toArray(), habitLogs: await db.habitLogs.toArray() })].filter((k) => k < today).sort();
    const last = days.at(-1);
    if (last && differenceInCalendarDays(new Date(), parseDay(last)) >= 3) {
      await db.xp.add({ id: uid(), at: nowIso(), date: today, amount: XP.comeback, reason: 'Bon retour ! Reprendre, c’est déjà avancer.', refType: 'comeback' });
      emit({ type: 'toast', message: '🌈 Bon retour ! +20 XP pour la reprise. On repart en douceur.', tone: 'good' });
    }
  }
  await db.xp.add({ id: uid(), at: nowIso(), date: today, amount, reason, refType, refId });
  const after = before + amount;
  const lb = levelInfo(before).level;
  const la = levelInfo(after).level;
  if (!opts.silent && amount > 0) emit({ type: 'xp', amount, reason });
  if (la > lb) emit({ type: 'level', level: la, title: levelTitle(la) });
  return amount;
}

async function removeXp(refId: string) {
  await db.xp.where('refId').equals(refId).delete();
}

// ─────────────────────────── Historique ───────────────────────────

export async function logHistory(e: Omit<HistoryEvent, 'id' | 'at'>) {
  await db.history.add({ ...e, id: uid(), at: nowIso() });
}

// ─────────────────────────── Catégories ───────────────────────────

/** Valeurs de départ d'un appareil vide. `inCloud` : tables déjà présentes dans la sauvegarde en ligne,
 *  à ne jamais recréer (sinon chaque nouvel appareil ajoutait une copie des catégories). */
export async function ensureDefaults(inCloud: (table: string) => boolean = () => false) {
  if ((await db.categories.count()) === 0 && !inCloud('categories')) {
    await db.categories.bulkAdd(DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: uid(), order: i })));
  }
  if ((await db.routines.count()) === 0 && !inCloud('routines')) {
    await db.routines.bulkAdd([
      { id: 'morning', title: 'Rituel du matin', steps: [
        { id: uid(), label: 'Boire un grand verre d’eau' }, { id: uid(), label: 'Noter mon humeur et mon énergie' },
        { id: uid(), label: 'Choisir mon intention du jour' }, { id: uid(), label: 'Choisir mes 3 priorités' }, { id: uid(), label: 'Regarder mon tableau de vision' },
      ] },
      { id: 'evening', title: 'Rituel du soir', steps: [
        { id: uid(), label: 'Enregistrer ce que j’ai réellement fait' }, { id: uid(), label: 'Écrire 3 gratitudes' },
        { id: uid(), label: 'Préparer les priorités de demain' }, { id: uid(), label: 'Écran éteint 30 min avant de dormir' },
      ] },
    ]);
  }
  if (!(await db.kv.get('settings')) && !inCloud('kv')) await db.kv.put({ key: 'settings', value: DEFAULT_SETTINGS });
}

/** Fusionne les catégories en double (même nom) : les objectifs, tâches, créneaux… suivent la catégorie gardée. */
export async function mergeDuplicateCategories(): Promise<number> {
  const cats = await db.categories.toArray();
  const uses = new Map<string, number>();
  const tables = [db.goals, db.tasks, db.blocks, db.sessions, db.habits, db.projects] as unknown as Dexie.Table<{ categoryId?: string }, string>[];
  for (const t of tables) for (const r of await t.toArray()) if (r.categoryId) uses.set(r.categoryId, (uses.get(r.categoryId) ?? 0) + 1);
  const remap = categoryMerges(cats, uses);
  if (!remap.size) return 0;
  const from = [...remap.keys()];
  await db.transaction('rw', [db.categories, ...tables], async () => {
    for (const t of tables) {
      const rows = await t.filter((r) => !!r.categoryId && remap.has(r.categoryId)).toArray();
      for (const r of rows) await t.update((r as unknown as { id: string }).id, { categoryId: remap.get(r.categoryId!) });
    }
    await db.categories.bulkDelete(from);
  });
  return from.length;
}

export async function saveCategory(c: Partial<Category> & { name: string }) {
  if (c.id) await db.categories.update(c.id, c);
  else await db.categories.add({ color: '#7c5cff', kind: 'personal', order: await db.categories.count(), ...c, id: uid() });
}
export async function deleteCategory(id: ID) {
  await db.categories.delete(id);
}

// ─────────────────────────── Objectifs ───────────────────────────

export async function createGoal(p: Partial<Goal> & { title: string; level: Goal['level'] }): Promise<string> {
  const id = uid();
  const siblings = await db.goals.where('parentId').equals(p.parentId ?? '').count().catch(() => 0);
  const g: Goal = { status: 'active', method: 'auto', order: siblings, ...p, id, createdAt: nowIso(), updatedAt: nowIso() };
  await db.goals.add(g);
  if (!g.suggested) await logHistory({ entityType: 'goal', entityId: id, entityTitle: g.title, type: 'created', summary: `Création : ${g.title}`, after: g });
  return id;
}

export async function updateGoal(id: ID, patch: Partial<Goal>, reason?: string) {
  const before = await db.goals.get(id);
  if (!before) return;
  await db.goals.update(id, { ...patch, updatedAt: nowIso() });
  const changed = Object.keys(patch).filter((k) => JSON.stringify((before as never)[k]) !== JSON.stringify((patch as never)[k]));
  const meaningful = changed.filter((k) => !['order', 'updatedAt'].includes(k));
  if (meaningful.length && !before.suggested) {
    const pickKeys = (o: Goal) => Object.fromEntries(meaningful.map((k) => [k, (o as never)[k]]));
    await logHistory({
      entityType: 'goal', entityId: id, entityTitle: patch.title ?? before.title, type: 'updated',
      summary: `Modification : ${meaningful.join(', ')}`, before: pickKeys(before), after: pickKeys({ ...before, ...patch } as Goal), reason,
    });
  }
}

export async function setGoalStatus(id: ID, status: GoalStatus, reason?: string, evolvedIntoId?: ID) {
  const g = await db.goals.get(id);
  if (!g || g.status === status) return;
  await db.goals.update(id, { status, statusReason: reason, statusChangedAt: nowIso(), evolvedIntoId, updatedAt: nowIso() });
  await logHistory({ entityType: 'goal', entityId: id, entityTitle: g.title, type: status === 'evolved' ? 'evolved' : 'status', summary: `${STATUS_LABEL[g.status]} → ${STATUS_LABEL[status]}`, before: g.status, after: status, reason });
  if (status === 'done') {
    const xp = goalXp(g);
    await awardXp(xp, `Objectif accompli : ${g.title}`, 'goal', 'goal:' + id, { silent: true, dedupe: true });
    emit({ type: 'goal', goalId: id, title: g.title, xp });
  } else if (g.status === 'done') {
    await removeXp('goal:' + id);
  }
}

/** Déplacer un objectif dans l'arbre (sans casser l'arborescence : ses enfants le suivent). */
export async function moveGoal(id: ID, parentId: ID | null) {
  await updateGoal(id, { parentId });
}

/**
 * Suppression MANUELLE uniquement. Les enfants sont rattachés au parent (rien n'est perdu),
 * les tâches perdent leur lien. L'historique conserve un instantané complet.
 */
export async function deleteGoal(id: ID) {
  const g = await db.goals.get(id);
  if (!g) return;
  await db.transaction('rw', [db.goals, db.tasks, db.history, db.projects], async () => {
    await db.goals.where('parentId').equals(id).modify({ parentId: g.parentId ?? null });
    await db.tasks.where('goalId').equals(id).modify({ goalId: g.parentId ?? null });
    await db.projects.where('goalId').equals(id).modify({ goalId: g.parentId ?? undefined });
    await db.goals.delete(id);
    if (!g.suggested) await logHistory({ entityType: 'goal', entityId: id, entityTitle: g.title, type: 'deleted', summary: `Suppression manuelle : ${g.title}`, before: g });
  });
}

export async function addGoalProposals(parentId: ID, proposals: GoalProposal[], categoryId?: ID) {
  for (const [i, p] of proposals.entries()) {
    await createGoal({ ...p, parentId, suggested: true, order: 100 + i, categoryId });
  }
}

export async function acceptGoal(id: ID) {
  const g = await db.goals.get(id);
  if (!g) return;
  await db.goals.update(id, { suggested: false, updatedAt: nowIso() });
  await logHistory({ entityType: 'goal', entityId: id, entityTitle: g.title, type: 'created', summary: `Proposition acceptée : ${g.title}`, after: g });
}

export async function rejectGoal(id: ID) {
  const g = await db.goals.get(id);
  if (g?.suggested) await db.goals.delete(id);
}

// ─────────────────────────── Tâches ───────────────────────────

export async function createTask(p: Partial<Task> & { title: string }): Promise<string> {
  const id = uid();
  const t: Task = {
    projectIds: [], dependsOn: [], status: 'todo', importance: 2, urgency: 2, flexibility: 'flexible', postponedCount: 0, order: Date.now(),
    ...p, id, createdAt: nowIso(), updatedAt: nowIso(),
  };
  await db.tasks.add(t);
  return id;
}

export async function updateTask(id: ID, patch: Partial<Task>) {
  await db.tasks.update(id, { ...patch, updatedAt: nowIso() });
}

export async function completeTask(id: ID) {
  const t = await db.tasks.get(id);
  if (!t || t.status === 'done') return;
  const xp = taskXp(t);
  await db.tasks.update(id, { status: 'done', completedAt: nowIso(), xp, updatedAt: nowIso() });
  await awardXp(xp, `Tâche terminée : ${t.title}`, 'task', 'task:' + id, { silent: true, dedupe: true });
  emit({ type: 'task', title: t.title, xp });
  await logHistory({ entityType: 'task', entityId: id, entityTitle: t.title, type: 'status', summary: 'Tâche terminée' });
}

export async function reopenTask(id: ID) {
  await db.tasks.update(id, { status: 'todo', completedAt: undefined, updatedAt: nowIso() });
  await removeXp('task:' + id);
}

export async function postponeTask(id: ID, newDate: string | undefined) {
  const t = await db.tasks.get(id);
  if (!t) return;
  await db.tasks.update(id, { plannedDate: newDate, postponedCount: t.postponedCount + 1, updatedAt: nowIso() });
}

export async function deleteTask(id: ID) {
  await db.transaction('rw', [db.tasks, db.blocks], async () => {
    await db.tasks.delete(id);
    await db.blocks.where('taskId').equals(id).delete();
    // retirer des dépendances des autres tâches
    await db.tasks.filter((t) => t.dependsOn.includes(id)).modify((t) => {
      t.dependsOn = t.dependsOn.filter((x) => x !== id);
    });
  });
}

export async function addSuggestedTasks(items: { title: string; plannedDate?: string; goalId?: ID; estimateMin?: number; dueDate?: string; dueKind?: Task['dueKind'] }[]) {
  for (const it of items) await createTask({ ...it, suggested: true });
}
export async function acceptTask(id: ID) {
  await db.tasks.update(id, { suggested: false });
}

// ─────────────────────────── Agenda (blocs prévus) ───────────────────────────

export async function createBlock(b: Omit<PlanBlock, 'id' | 'createdAt' | 'source' | 'fixed'> & Partial<Pick<PlanBlock, 'source' | 'fixed'>>) {
  const id = uid();
  await db.blocks.add({ source: 'local', fixed: false, ...b, id, createdAt: nowIso() });
  return id;
}
export async function updateBlock(id: ID, patch: Partial<PlanBlock>) {
  await db.blocks.update(id, patch);
}
export async function deleteBlock(id: ID) {
  await db.blocks.delete(id);
  // occurrence d'un créneau qui se répète : on retient ce jour pour qu'elle ne revienne pas
  const occ = parseOccurrenceId(id);
  if (occ) {
    const list = await getKV<RecurringBlock[]>(RECURRING_KEY, []);
    if (list.some((s) => s.id === occ.seriesId)) {
      await setKV(RECURRING_KEY, list.map((s) => (s.id === occ.seriesId ? { ...s, skip: [...new Set([...(s.skip ?? []), occ.day])] } : s)));
    }
  }
}

export async function applySchedule(proposals: ProposedBlock[], moves: ProposedMove[]) {
  await db.transaction('rw', [db.blocks, db.tasks], async () => {
    for (const p of proposals) {
      const t = await db.tasks.get(p.taskId);
      await db.blocks.add({ id: uid(), start: p.start, end: p.end, title: p.title, taskId: p.taskId, goalId: t?.goalId ?? undefined, categoryId: t?.categoryId, fixed: false, source: 'local', createdAt: nowIso() });
      if (t && !t.plannedDate) await db.tasks.update(t.id, { plannedDate: dayKey(new Date(p.start)) });
    }
    for (const m of moves) await db.blocks.update(m.blockId, { start: m.start, end: m.end });
  });
}

export async function applyDisruptedPlan(plan: DisruptedPlan, weekStart: Date) {
  const ws = dayKey(weekStart);
  await db.transaction('rw', [db.tasks, db.blocks, db.dayMarks], async () => {
    for (const it of plan.items) {
      if (it.action === 'postpone') {
        await db.tasks.update(it.task.id, { plannedDate: it.newDate, postponedCount: it.task.postponedCount + 1, updatedAt: nowIso() });
        // seuls les blocs locaux à venir de cette tâche sont retirés (jamais les événements Google)
        await db.blocks.filter((b) => b.taskId === it.task.id && b.source === 'local' && new Date(b.start) > new Date()).delete();
      } else if (it.action === 'reduce') {
        await db.tasks.update(it.task.id, { notes: [it.task.notes, `⚡ Version minimale cette semaine : ${it.task.minimalVersion}`].filter(Boolean).join('\n'), estimateMin: it.task.minimalMin ?? it.task.estimateMin, updatedAt: nowIso() });
      }
    }
    await db.dayMarks.put({ id: ws, unplanned: true, note: 'Semaine imprévue' });
  });
  toast('Semaine réorganisée. Une semaine imparfaite reste une semaine qui compte. 💜', 'good');
}

// ─────────────────────────── Chronomètre ───────────────────────────

export async function getTimer(): Promise<Timer.TimerState> {
  return getKV('timer', Timer.IDLE);
}
async function setTimer(s: Timer.TimerState) {
  await setKV('timer', s);
}

export async function startTimer(opts: Partial<Timer.TimerState> = {}) {
  const cur = await getTimer();
  if (cur.status !== 'idle') {
    // une session en cours : on la termine proprement avant d'en démarrer une autre
    await stopTimer();
  }
  await setTimer(Timer.start(opts));
}
export async function pauseTimer() {
  await setTimer(Timer.pause(await getTimer()));
}
export async function resumeTimer() {
  const s = await getTimer();
  await setTimer(s.mode === 'pomodoro' && s.phase !== 'work' ? Timer.startWorkPhase(s) : Timer.resume(s));
}
export async function setTimerLink(patch: Partial<Pick<Timer.TimerState, 'taskId' | 'goalId' | 'habitId' | 'categoryId' | 'label' | 'mode'>>) {
  await setTimer({ ...(await getTimer()), ...patch });
}
export async function tickPomodoro(cfg: Timer.PomodoroCfg) {
  const s = await getTimer();
  if (s.mode !== 'pomodoro' || s.status === 'idle') return null;
  const { state, event } = Timer.advancePomodoro(s, cfg);
  if (event) await setTimer(state);
  return event ?? null;
}
export async function skipBreak() {
  await setTimer(Timer.startWorkPhase(await getTimer()));
}
export async function discardTimer() {
  await setTimer(Timer.IDLE);
}

/** Termine la session et l'enregistre. Retourne la session (pour demander « qu'ai-je fait ? » si non liée). */
export async function stopTimer(): Promise<TimeSession | null> {
  const s = await getTimer();
  if (s.status === 'idle') return null;
  const r = Timer.stop(s);
  await setTimer(Timer.IDLE);
  if (r.durationSec < 30) {
    toast('Session de moins de 30 secondes : non enregistrée.');
    return null;
  }
  const t = s.taskId ? await db.tasks.get(s.taskId) : undefined;
  const session: TimeSession = {
    // même identifiant sur deux appareils : la fin d'un compte à rebours n'est jamais notée deux fois
    id: s.targetMs ? `focus-${s.startedAt}` : uid(), countdown: s.targetMs ? true : undefined, start: r.start, end: r.end, durationSec: r.durationSec, taskId: s.taskId, goalId: s.goalId ?? t?.goalId ?? undefined,
    habitId: s.habitId, categoryId: s.categoryId, label: s.label, source: 'timer', pomodoros: s.completedPomodoros || undefined, createdAt: nowIso(),
  };
  await db.sessions.put(session);
  await awardSessionXp(session);
  if (t && t.status === 'todo') await db.tasks.update(t.id, { status: 'doing' });
  if (s.habitId) await logHabit(s.habitId, dayKey(), { minutes: Math.round(r.durationSec / 60) });
  return session;
}

async function awardSessionXp(s: TimeSession) {
  const settings = await getSettings();
  const day = dayKey(new Date(s.start));
  const already = (await db.xp.where('date').equals(day).toArray()).filter((x) => x.refType === 'session').reduce((a, x) => a + x.amount, 0);
  const raw = Math.floor(s.durationSec / 60 / XP.minutesPerXp);
  const amount = Math.max(0, Math.min(raw, settings.dailyTimeXpCap - already));
  if (amount > 0) await awardXp(amount, `Temps de focus (${Math.round(s.durationSec / 60)} min)`, 'session', 'session:' + s.id);
  else if (raw > 0) toast('Plafond d’XP du temps atteint aujourd’hui : pense à faire une vraie pause. 🌿');
}

export async function addSession(p: Omit<TimeSession, 'id' | 'createdAt' | 'durationSec' | 'source'> & { durationSec?: number }) {
  const durationSec = p.durationSec ?? Math.round((new Date(p.end).getTime() - new Date(p.start).getTime()) / 1000);
  if (durationSec <= 0) throw new Error('La fin doit être après le début.');
  const t = p.taskId ? await db.tasks.get(p.taskId) : undefined;
  const s: TimeSession = { ...p, goalId: p.goalId ?? t?.goalId ?? undefined, durationSec, source: 'manual', id: uid(), createdAt: nowIso() };
  await db.sessions.add(s);
  await awardSessionXp(s);
  return s;
}
/**
 * Coche un créneau prévu comme fait, avec le temps réellement passé.
 * La session est posée à l'heure prévue si le créneau est passé, sinon elle se termine maintenant
 * (fait plus tôt que prévu). Une tâche liée est marquée terminée.
 */
/**
 * Créneau prévu coché « fait » : on note le temps réel (à l'heure prévue, ou juste avant maintenant
 * si c'est fait plus tôt) et on coche les tâches qu'il réalise.
 */
export async function markBlockDone(b: PlanBlock, minutes: number, taskIds: ID[] = b.taskId ? [b.taskId] : []) {
  const ms = Math.round(minutes) * 60000;
  if (ms <= 0) throw new Error('Indique une durée.');
  const now = Date.now();
  const planned = new Date(b.start).getTime();
  const start = planned + ms <= now ? planned : now - ms;
  const one = taskIds.length === 1 ? await db.tasks.get(taskIds[0]) : undefined;
  const taskId = b.taskId ?? one?.id;
  const goalId = b.goalId ?? one?.goalId ?? undefined;
  const s = await addSession({
    start: new Date(start).toISOString(), end: new Date(start + ms).toISOString(),
    taskId, goalId, habitId: b.habitId, categoryId: b.categoryId ?? one?.categoryId,
    label: taskId || goalId ? undefined : b.title, blockId: b.id, blockExt: b.externalId,
  });
  for (const id of taskIds) await completeTask(id);
  return s;
}
export async function unmarkBlockDone(b: PlanBlock) {
  const all = await db.sessions.toArray();
  const blocks = await db.blocks.toArray();
  const reopen = new Set<ID>(b.taskId ? [b.taskId] : []);
  for (const s of all) {
    if (s.blockId === b.id || (b.externalId && s.blockExt === b.externalId)) {
      if (s.taskId) reopen.add(s.taskId);
      await deleteSession(s.id);
    } else if (!s.blockId && !s.blockExt && sessionsForBlock(b, [s], blocks).length) {
      // séance chronométrée reconnue par son nom : on la garde, elle ne coche juste plus ce créneau
      await updateSession(s.id, { blockId: UNLINKED });
    }
  }
  for (const id of reopen) await reopenTask(id);
}

/**
 * Tâche cochée depuis une liste : on demande le temps passé et on le note dans la journée réelle.
 * Si un créneau d'aujourd'hui la prévoyait, le temps est posé sur ce créneau ; sinon il se termine maintenant.
 * Sans durée (« je ne sais plus »), la tâche est juste cochée.
 */
export async function markTaskDone(taskId: ID, minutes: number | null, block?: PlanBlock) {
  if (minutes && minutes > 0) {
    if (block) return markBlockDone(block, minutes, [taskId]);
    const t = await db.tasks.get(taskId);
    const end = Date.now();
    await addSession({ start: new Date(end - Math.round(minutes) * 60000).toISOString(), end: new Date(end).toISOString(), taskId, goalId: t?.goalId ?? undefined, categoryId: t?.categoryId });
  }
  await completeTask(taskId);
}

export async function updateSession(id: ID, patch: Partial<TimeSession>) {
  const s = await db.sessions.get(id);
  if (!s) return;
  const next = { ...s, ...patch };
  next.durationSec = Math.max(0, Math.round((new Date(next.end).getTime() - new Date(next.start).getTime()) / 1000));
  if (patch.taskId && !patch.goalId) next.goalId = (await db.tasks.get(patch.taskId))?.goalId ?? next.goalId;
  await db.sessions.put(next);
}
export async function deleteSession(id: ID) {
  await db.sessions.delete(id);
  await removeXp('session:' + id);
}

// ─────────────────────────── Habitudes & identités ───────────────────────────

export async function saveHabit(h: Partial<Habit> & { title: string }) {
  if (h.id) await db.habits.update(h.id, h);
  else await db.habits.add({ frequency: 'daily', targetCount: 1, identityIds: [], essential: false, archived: false, order: Date.now(), ...h, id: uid(), createdAt: nowIso() });
}

/** Ajoute une réalisation (ou des minutes) à une habitude pour un jour. */
export async function logHabit(habitId: ID, date: string, opts: { count?: number; minutes?: number } = {}) {
  const existing = await db.habitLogs.where('[habitId+date]').equals([habitId, date]).first();
  if (existing) {
    await db.habitLogs.update(existing.id, { count: existing.count + (opts.count ?? (opts.minutes ? 0 : 1)), minutes: (existing.minutes ?? 0) + (opts.minutes ?? 0) });
  } else {
    const log: HabitLog = { id: uid(), habitId, date, count: opts.count ?? 1, minutes: opts.minutes, createdAt: nowIso() };
    await db.habitLogs.add(log);
    const h = await db.habits.get(habitId);
    await awardXp(XP.habit, `Habitude : ${h?.title ?? ''}`, 'habit', `habit:${habitId}:${date}`, { dedupe: true });
  }
}
export async function unlogHabit(habitId: ID, date: string) {
  const existing = await db.habitLogs.where('[habitId+date]').equals([habitId, date]).first();
  if (!existing) return;
  if (existing.count > 1) await db.habitLogs.update(existing.id, { count: existing.count - 1 });
  else {
    await db.habitLogs.delete(existing.id);
    await removeXp(`habit:${habitId}:${date}`);
  }
}

export async function saveIdentity(i: Partial<Identity> & { statement: string }) {
  if (i.id) await db.identities.update(i.id, i);
  else await db.identities.add({ ...i, id: uid(), createdAt: nowIso() });
}
export async function deleteIdentity(id: ID) {
  await db.identities.delete(id);
  await db.habits.filter((h) => h.identityIds.includes(id)).modify((h) => {
    h.identityIds = h.identityIds.filter((x) => x !== id);
  });
}

// ─────────────────────────── Journal ───────────────────────────

export async function saveJournal(e: Partial<JournalEntry> & { kind: JournalEntry['kind']; content: string }) {
  if (e.id) {
    await db.journal.update(e.id, { ...e, updatedAt: nowIso() });
    return e.id;
  }
  const id = uid();
  const date = e.date ?? dayKey();
  await db.journal.add({ date, ...e, id, createdAt: nowIso(), updatedAt: nowIso() });
  const todayCount = await db.xp.filter((x) => x.date === dayKey() && x.refType === 'journal').count();
  if (todayCount < 3) await awardXp(XP.journal, 'Moment pour moi', 'journal', 'journal:' + id, { dedupe: true });
  return id;
}
export async function deleteJournal(id: ID) {
  await db.journal.delete(id);
}

// ─────────────────────────── Jours de repos ───────────────────────────

export async function toggleRest(date = dayKey()) {
  const m = await db.dayMarks.get(date);
  const rest = !m?.rest;
  await db.dayMarks.put({ ...(m ?? { id: date }), rest });
  if (rest) {
    await awardXp(XP.rest, 'Jour de repos assumé 🛌', 'rest', 'rest:' + date, { dedupe: true });
  } else await removeXp('rest:' + date);
}

// ─────────────────────────── Routines ───────────────────────────

export async function saveRoutine(r: Routine) {
  await db.routines.put(r);
}
export async function toggleRoutineStep(routineId: 'morning' | 'evening', stepId: ID, date = dayKey()) {
  const id = `${routineId}:${date}`;
  const log = (await db.routineLogs.get(id)) ?? { id, routineId, date, doneStepIds: [] };
  const done = log.doneStepIds.includes(stepId) ? log.doneStepIds.filter((x) => x !== stepId) : [...log.doneStepIds, stepId];
  await db.routineLogs.put({ ...log, doneStepIds: done });
  const r = await db.routines.get(routineId);
  if (r && r.steps.length && r.steps.every((s) => done.includes(s.id))) {
    await awardXp(XP.routine, r.title + ' terminé', 'routine', 'routine:' + id, { dedupe: true });
  }
}

// ─────────────────────────── Vision board ───────────────────────────

/** Redimensionne une image (max 1400 px) pour un stockage local raisonnable. */
export async function resizeImage(file: Blob, max = 1400): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (scale === 1 && file.size < 900_000) return file;
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((res) => canvas.toBlob((b) => res(b ?? file), 'image/jpeg', 0.85));
  } catch {
    return file;
  }
}

export async function saveFile(blob: Blob, name: string, ownerType: 'vision' | 'goal' | 'project' | 'journal', ownerId?: ID) {
  const id = uid();
  await db.files.add({ id, blob, name, mime: blob.type || 'application/octet-stream', ownerType, ownerId, createdAt: nowIso() });
  return id;
}

export async function addVisionItem(p: Omit<VisionItem, 'id' | 'createdAt' | 'order'>, image?: File) {
  let fileId = p.fileId;
  if (image) fileId = await saveFile(await resizeImage(image), image.name, 'vision');
  await db.vision.add({ ...p, fileId, id: uid(), order: Date.now(), createdAt: nowIso() });
}
export async function updateVisionItem(id: ID, patch: Partial<VisionItem>) {
  await db.vision.update(id, patch);
}
export async function deleteVisionItem(id: ID) {
  const v = await db.vision.get(id);
  if (v?.fileId) {
    const others = await db.vision.filter((x) => x.fileId === v.fileId && x.id !== id).count();
    if (!others) await db.files.delete(v.fileId);
  }
  await db.vision.delete(id);
}
/** Copie le tableau d'une année vers une autre (pour le faire évoluer sans perdre l'ancien). */
export async function copyVisionYear(from: number, to: number) {
  const items = await db.vision.where('year').equals(from).toArray();
  await db.vision.bulkAdd(items.map((i) => ({ ...i, id: uid(), year: to, createdAt: nowIso() })));
  const st = await db.visionStatements.get(String(from));
  if (st && !(await db.visionStatements.get(String(to)))) await db.visionStatements.put({ ...st, id: String(to), year: to, updatedAt: nowIso() });
}
export async function saveVisionStatement(year: number, text: string) {
  const before = await db.visionStatements.get(String(year));
  await db.visionStatements.put({ id: String(year), year, text, updatedAt: nowIso() });
  if (before && before.text !== text) await logHistory({ entityType: 'vision', entityId: String(year), entityTitle: `Vision ${year}`, type: 'updated', summary: 'Vision de vie réécrite', before: before.text, after: text });
}

// ─────────────────────────── Bilans, lettres ───────────────────────────

export async function saveReview(kind: ReviewKind, periodKey: string, answers: Record<string, string>) {
  const id = `${kind}:${periodKey}`;
  const existing = await db.reviews.get(id);
  const r: Review = { id, kind, periodKey, answers, createdAt: existing?.createdAt ?? nowIso(), updatedAt: nowIso() };
  await db.reviews.put(r);
  if (!existing) await awardXp(XP.review[kind], `Bilan ${kind === 'daily' ? 'du jour' : kind === 'weekly' ? 'de la semaine' : kind === 'monthly' ? 'du mois' : 'annuel'}`, 'review', 'review:' + id, { dedupe: true });
}

export async function saveLetter(l: Partial<Letter> & { title: string; content: string; openAt: string }) {
  if (l.id) await db.letters.update(l.id, l);
  else await db.letters.add({ ...l, id: uid(), writtenAt: nowIso() });
}
export async function openLetter(id: ID) {
  await db.letters.update(id, { openedAt: nowIso() });
}
export async function deleteLetter(id: ID) {
  await db.letters.delete(id);
}

// ─────────────────────────── Récompenses ───────────────────────────

export async function saveReward(r: Partial<Reward> & { title: string; cost: number }) {
  if (r.id) await db.rewards.update(r.id, r);
  else await db.rewards.add({ redemptions: [], ...r, id: uid(), createdAt: nowIso() });
}
export async function redeemReward(id: ID, walletNow: number) {
  const r = await db.rewards.get(id);
  if (!r) return false;
  if (walletNow < r.cost) {
    toast(`Il te manque ${r.cost - walletNow} ⭐ pour cette récompense.`, 'warn');
    return false;
  }
  await db.rewards.update(id, { redemptions: [...r.redemptions, nowIso()] });
  emit({ type: 'badge', title: `Récompense débloquée : ${r.title}`, emoji: r.emoji ?? '🎁', desc: 'Profite, tu l’as méritée.' });
  return true;
}
export async function deleteReward(id: ID) {
  await db.rewards.delete(id);
}

// ─────────────────────────── Finances ───────────────────────────

export async function addContribution(c: Omit<Contribution, 'id' | 'createdAt'>) {
  const id = uid();
  await db.contributions.add({ ...c, id, createdAt: nowIso() });
  const g = await db.goals.get(c.goalId);
  await logHistory({ entityType: 'goal', entityId: c.goalId, entityTitle: g?.title ?? '', type: 'progress', summary: `${c.kind === 'valuation' ? 'Valorisation' : c.kind === 'deposit' ? 'Versement' : 'Retrait'} : ${c.amount} €` });
  return id;
}
/** Enregistre la mesure validée d'un objectif (ou l'efface). */
export async function saveGoalPlan(id: ID, plan: GoalPlan | null) {
  await db.transaction('rw', db.kv, async () => {
    const all = { ...(((await db.kv.get('goalPlans'))?.value as GoalPlans) ?? {}) };
    if (plan) all[id] = plan;
    else delete all[id];
    await db.kv.put({ key: 'goalPlans', value: all });
  });
}
export async function deleteContribution(id: ID) {
  await db.contributions.delete(id);
}

// ─────────────────────────── Revenus ───────────────────────────

export async function getIncomeBook(): Promise<IncomeBook> {
  return getKV<IncomeBook>(INCOME_KEY, EMPTY_BOOK);
}

/** Premier passage : quelques catégories de départ, et les ventes déjà notées dans la cagnotte Vinted. */
export async function ensureIncomeBook() {
  if (await db.kv.get(INCOME_KEY)) return;
  const goals = await db.goals.toArray();
  const vinted = goals.find((g) => g.isFinance && /vinted/i.test(g.title));
  const vintedCat: IncomeCategory = { id: uid(), name: 'Vinted', emoji: '👗', goalId: vinted?.id };
  const book: IncomeBook = {
    categories: [vintedCat, { id: uid(), name: 'Job / salaire', emoji: '💼' }, { id: uid(), name: 'Autre', emoji: '✨' }],
    entries: [],
  };
  if (vinted) {
    const cs = await db.contributions.where('goalId').equals(vinted.id).toArray();
    book.entries = cs
      .filter((c) => c.kind === 'deposit')
      .map((c) => ({ id: uid(), date: c.date, amount: c.amount, categoryId: vintedCat.id, note: c.note, contributionId: c.id }));
  }
  await setKV(INCOME_KEY, book);
}

export async function addIncome(e: Omit<IncomeEntry, 'id' | 'contributionId'>) {
  const book = await getIncomeBook();
  const cat = book.categories.find((c) => c.id === e.categoryId);
  let contributionId: ID | undefined;
  if (cat?.goalId && (await db.goals.get(cat.goalId))) {
    contributionId = uid();
    await db.contributions.add({ id: contributionId, goalId: cat.goalId, date: e.date, kind: 'deposit', amount: e.amount, note: e.note || `Revenu : ${cat.name}`, createdAt: nowIso() });
  }
  await setKV(INCOME_KEY, { ...book, entries: [...book.entries, { ...e, id: uid(), contributionId }] });
}

export async function deleteIncome(id: ID) {
  const book = await getIncomeBook();
  const e = book.entries.find((x) => x.id === id);
  if (e?.contributionId) await db.contributions.delete(e.contributionId);
  await setKV(INCOME_KEY, { ...book, entries: book.entries.filter((x) => x.id !== id) });
}

export async function saveIncomeCategory(c: Omit<IncomeCategory, 'id'> & { id?: ID }) {
  const book = await getIncomeBook();
  const cats = c.id ? book.categories.map((x) => (x.id === c.id ? { ...x, ...c, id: x.id } : x)) : [...book.categories, { ...c, id: uid() }];
  await setKV(INCOME_KEY, { ...book, categories: cats });
}

/** Retire une catégorie vide (une catégorie qui a des revenus se renomme plutôt). */
export async function deleteIncomeCategory(id: ID): Promise<boolean> {
  const book = await getIncomeBook();
  if (book.entries.some((e) => e.categoryId === id)) return false;
  await setKV(INCOME_KEY, { ...book, categories: book.categories.filter((c) => c.id !== id) });
  return true;
}

// ─────────────────────────── Projets ───────────────────────────

export async function saveProject(p: Partial<Project> & { title: string }): Promise<string> {
  if (p.id) {
    const before = await db.projects.get(p.id);
    await db.projects.update(p.id, { ...p, updatedAt: nowIso() });
    if (before && p.status && before.status !== p.status) await logHistory({ entityType: 'project', entityId: p.id, entityTitle: p.title, type: 'status', summary: `Statut : ${before.status} → ${p.status}` });
    return p.id;
  }
  const id = uid();
  await db.projects.add({ status: 'active', resources: [], milestones: [], ...p, id, createdAt: nowIso(), updatedAt: nowIso() });
  await logHistory({ entityType: 'project', entityId: id, entityTitle: p.title, type: 'created', summary: `Nouveau projet : ${p.title}` });
  return id;
}
export async function deleteProject(id: ID) {
  await db.transaction('rw', [db.projects, db.tasks], async () => {
    await db.tasks.filter((t) => t.projectIds.includes(id)).modify((t) => {
      t.projectIds = t.projectIds.filter((x) => x !== id);
    });
    await db.projects.delete(id);
  });
}

// ─────────────────────────── Badges & instantanés ───────────────────────────

export async function unlockBadges(ids: { id: string; title: string; emoji: string; desc: string }[]) {
  const fresh: typeof ids = [];
  for (const b of ids) {
    if (await db.badges.get(b.id)) continue;
    await db.badges.add({ id: b.id, unlockedAt: nowIso() });
    fresh.push(b);
  }
  // Plusieurs badges d'un coup (ex. import d'une sauvegarde) : une seule célébration groupée
  if (fresh.length > 2) emit({ type: 'badge', title: `${fresh.length} badges débloqués`, emoji: '🏅', desc: fresh.map((b) => `${b.emoji} ${b.title}`).join(' · ') });
  else for (const b of fresh) emit({ type: 'badge', title: b.title, emoji: b.emoji, desc: b.desc });
}

export async function saveSnapshots(values: { goalId: ID; value: number }[]) {
  const date = dayKey();
  await db.snapshots.bulkPut(values.map((v) => ({ id: `${v.goalId}:${date}`, goalId: v.goalId, date, value: Math.round(v.value * 1000) / 1000 })));
}
