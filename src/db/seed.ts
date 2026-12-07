/**
 * Données d'exemple (facultatives) : l'arborescence BTS du cahier des charges,
 * un objectif financier, des habitudes et identités. Toutes sont supprimables en un clic.
 */
import { addDays, addMonths, setHours, setMinutes, startOfDay } from 'date-fns';
import { db } from './db';
import { dayKey, nowIso, uid } from '@/lib/util';
import type { Goal, Task, TimeSession, PlanBlock, Habit, HabitLog, Identity, Contribution } from './types';

export async function seedExample() {
  const cats = await db.categories.toArray();
  const cat = (n: string) => cats.find((c) => c.name === n)?.id;
  const now = new Date();
  const today = startOfDay(now);
  const ids: { table: string; id: string }[] = [];
  const iso = nowIso();
  let order = 0;
  const G = (p: Partial<Goal> & { title: string; level: Goal['level'] }): Goal => {
    const g: Goal = { id: uid(), status: 'active', method: 'auto', order: order++, createdAt: iso, updatedAt: iso, ...p };
    ids.push({ table: 'goals', id: g.id });
    return g;
  };
  const T = (p: Partial<Task> & { title: string }): Task => {
    const t: Task = { id: uid(), projectIds: [], dependsOn: [], status: 'todo', importance: 2, urgency: 2, flexibility: 'flexible', postponedCount: 0, order: order++, createdAt: iso, updatedAt: iso, ...p };
    ids.push({ table: 'tasks', id: t.id });
    return t;
  };

  const identities: Identity[] = [
    { id: uid(), statement: 'Je suis une personne organisée', emoji: '🗂️', color: '#7c5cff', createdAt: iso },
    { id: uid(), statement: 'Je suis une personne sportive', emoji: '🏃‍♀️', color: '#22c55e', createdAt: iso },
    { id: uid(), statement: 'Je suis une personne qui gère son argent', emoji: '💰', color: '#eab308', createdAt: iso },
    { id: uid(), statement: 'Je suis une entrepreneuse', emoji: '🚀', color: '#f97316', createdAt: iso },
  ];
  identities.forEach((i) => ids.push({ table: 'identities', id: i.id }));

  const vision = G({ title: 'Une vie libre, sereine et alignée', level: 'vision', emoji: '🌌', color: '#7c5cff', description: 'Indépendance financière, un métier qui me plaît, du temps pour voyager et prendre soin de moi.' });
  const tenY = G({ title: 'Être financièrement indépendante et diriger mon entreprise', level: '10y', parentId: vision.id, targetDate: dayKey(addMonths(today, 120)), color: '#7c5cff' });
  const bts = G({
    title: 'Obtenir mon BTS immobilier', level: 'year', parentId: tenY.id, emoji: '🎓', categoryId: cat('Études'), color: '#3b82f6',
    targetDate: '2027-05-31', dateKind: 'event', startDate: dayKey(today), identityIds: [identities[0].id],
    why: {
      why: 'Pour avoir un diplôme qui m’ouvre les portes de l’immobilier et me donne confiance.',
      feel: 'Je veux ressentir la fierté d’être allée au bout.',
      energy: 'Penser à mon futur bureau, à mon indépendance, et à toutes les fois où j’ai déjà réussi des choses difficiles.',
    },
  });
  const transaction = G({ title: 'Réussir l’épreuve de transaction', level: 'quarter', parentId: bts.id, categoryId: cat('Études'), method: 'steps', targetDate: '2027-05-15' });
  const gestion = G({ title: 'Réussir l’épreuve de gestion', level: 'quarter', parentId: bts.id, categoryId: cat('Études'), targetDate: '2027-05-15' });
  const anglais = G({ title: 'Réussir l’oral d’anglais', level: 'quarter', parentId: bts.id, categoryId: cat('Études'), method: 'duration', targetMinutes: 30 * 60, periodType: 'total', targetDate: '2027-05-15' });
  const autres = G({ title: 'Réussir les autres épreuves', level: 'quarter', parentId: bts.id, categoryId: cat('Études'), method: 'milestones', milestones: [{ id: uid(), title: 'Culture générale', done: false }, { id: uid(), title: 'Économie & droit', done: false }, { id: uid(), title: 'Communication', done: false }] });
  const copro = G({ title: 'Maîtriser la copropriété', level: 'month', parentId: gestion.id, categoryId: cat('Études'), method: 'steps', targetDate: dayKey(addDays(today, 28)) });
  const locative = G({ title: 'Maîtriser la gestion locative', level: 'month', parentId: gestion.id, categoryId: cat('Études'), method: 'steps' });
  const charges = G({ title: 'Réviser les charges', level: 'month', parentId: gestion.id, categoryId: cat('Études'), method: 'steps' });
  const docs = G({ title: 'Maîtriser les documents et formalités', level: 'month', parentId: gestion.id, categoryId: cat('Études'), method: 'steps' });

  const c1 = T({ title: 'Réviser le chapitre 1 — Copropriété', goalId: copro.id, estimateMin: 60, importance: 3, urgency: 2, plannedDate: dayKey(today), categoryId: cat('Études'), minimalVersion: 'Relire le plan du chapitre', minimalMin: 15 });
  const c2 = T({ title: 'Réviser le chapitre 2 — Copropriété', goalId: copro.id, estimateMin: 60, importance: 3, dependsOn: [c1.id], plannedDate: dayKey(addDays(today, 1)), categoryId: cat('Études') });
  const fiche = T({ title: 'Faire une fiche de synthèse copropriété', goalId: copro.id, estimateMin: 45, dependsOn: [c1.id, c2.id], categoryId: cat('Études') });
  const exos = T({ title: 'Faire les exercices de copropriété', goalId: copro.id, estimateMin: 60, dependsOn: [fiche.id], categoryId: cat('Études') });
  const blanc = T({ title: 'Examen blanc de gestion', goalId: gestion.id, estimateMin: 180, dueDate: dayKey(addDays(today, 12)), dueKind: 'event', importance: 3, urgency: 3, categoryId: cat('Études') });
  const bail = T({ title: 'Ficher le bail d’habitation', goalId: locative.id, estimateMin: 45, categoryId: cat('Études') });
  const regul = T({ title: 'Exercices de régularisation des charges', goalId: charges.id, estimateMin: 60, categoryId: cat('Études') });
  const etat = T({ title: 'Apprendre l’état des lieux', goalId: docs.id, estimateMin: 30, categoryId: cat('Études'), status: 'done', completedAt: addDays(now, -2).toISOString() });
  const mandat = T({ title: 'Revoir les mandats', goalId: transaction.id, estimateMin: 45, categoryId: cat('Études'), status: 'done', completedAt: addDays(now, -4).toISOString() });
  const compromis = T({ title: 'Étudier le compromis de vente', goalId: transaction.id, estimateMin: 60, categoryId: cat('Études') });
  const oral = T({ title: 'Préparer ma présentation orale en anglais', goalId: anglais.id, estimateMin: 45, categoryId: cat('Études'), postponedCount: 2 });

  const fin = G({ title: 'Construire un patrimoine de 20 000 €', level: 'year', parentId: tenY.id, emoji: '💰', method: 'quantity', isFinance: true, targetValue: 20000, unit: '€', categoryId: cat('Finances'), color: '#eab308', targetDate: dayKey(addMonths(today, 24)), startDate: dayKey(addMonths(today, -6)), identityIds: [identities[2].id] });
  const pea = T({ title: 'Faire mon versement PEA du mois', goalId: fin.id, estimateMin: 15, categoryId: cat('Finances'), dueDate: dayKey(addDays(today, 5)), dueKind: 'target' });

  const sportG = G({ title: 'Faire du sport 2 h par semaine', level: 'week', parentId: vision.id, emoji: '🏃‍♀️', method: 'duration', targetMinutes: 120, periodType: 'week', categoryId: cat('Sport'), color: '#22c55e', identityIds: [identities[1].id] });
  const ent = G({ title: 'Lancer ma boutique Vinted', level: 'quarter', parentId: tenY.id, emoji: '🛍️', categoryId: cat('Entreprise'), color: '#f97316', targetDate: dayKey(addMonths(today, 3)), identityIds: [identities[3].id], method: 'steps' });
  const photos = T({ title: 'Prendre en photo 10 articles', goalId: ent.id, estimateMin: 60, categoryId: cat('Entreprise'), plannedDate: dayKey(today), flexibility: 'flexible' });
  const annonces = T({ title: 'Rédiger les annonces', goalId: ent.id, estimateMin: 45, dependsOn: [photos.id], categoryId: cat('Entreprise') });
  const amende = T({ title: 'Payer l’amende', estimateMin: 10, dueDate: dayKey(addDays(today, 3)), dueKind: 'deadline', importance: 2, urgency: 3, categoryId: cat('Administratif'), flexibility: 'fixed' });

  const goals = [vision, tenY, bts, transaction, gestion, anglais, autres, copro, locative, charges, docs, fin, sportG, ent];
  const tasks = [c1, c2, fiche, exos, blanc, bail, regul, etat, mandat, compromis, oral, pea, photos, annonces, amende];

  const habits: Habit[] = [
    { id: uid(), title: 'Sport', emoji: '🏃‍♀️', color: '#22c55e', frequency: 'weekly', targetCount: 2, targetMinutes: 120, identityIds: [identities[1].id], goalId: sportG.id, categoryId: cat('Sport'), essential: true, minimalVersion: '15 min de marche', archived: false, order: 0, createdAt: iso },
    { id: uid(), title: 'Lire 15 minutes', emoji: '📖', color: '#a78bfa', frequency: 'daily', targetCount: 1, targetMinutes: 15, identityIds: [identities[0].id], essential: false, archived: false, order: 1, createdAt: iso },
    { id: uid(), title: 'Boire 1,5 L d’eau', emoji: '💧', color: '#06b6d4', frequency: 'daily', targetCount: 1, identityIds: [], essential: true, archived: false, order: 2, createdAt: iso },
    { id: uid(), title: 'Bilan hebdomadaire', emoji: '🧭', color: '#7c5cff', frequency: 'weekly', targetCount: 1, identityIds: [identities[0].id], essential: false, archived: false, order: 3, createdAt: iso },
  ];
  habits.forEach((h) => ids.push({ table: 'habits', id: h.id }));

  // Historique réaliste des 10 derniers jours
  const sessions: TimeSession[] = [];
  const logs: HabitLog[] = [];
  const at = (dayOffset: number, h: number, m = 0) => setMinutes(setHours(addDays(today, dayOffset), h), m);
  const S = (dayOffset: number, h: number, min: number, p: Partial<TimeSession>) => {
    const start = at(dayOffset, h);
    const s: TimeSession = { id: uid(), start: start.toISOString(), end: new Date(start.getTime() + min * 60000).toISOString(), durationSec: min * 60, source: 'timer', createdAt: iso, ...p };
    sessions.push(s);
    ids.push({ table: 'sessions', id: s.id });
  };
  S(-9, 9, 50, { taskId: mandat.id, goalId: transaction.id });
  S(-8, 18, 60, { goalId: sportG.id, habitId: habits[0].id, label: 'Course à pied' });
  S(-7, 10, 45, { taskId: c1.id, goalId: copro.id });
  S(-6, 14, 30, { goalId: anglais.id, label: 'Podcast en anglais' });
  S(-5, 9, 75, { taskId: mandat.id, goalId: transaction.id });
  S(-4, 19, 90, { goalId: sportG.id, habitId: habits[0].id, label: 'Salle de sport' });
  S(-3, 14, 60, { label: 'Cuisine', categoryId: cat('Maison') });
  S(-2, 10, 40, { taskId: etat.id, goalId: docs.id });
  S(-1, 9, 55, { taskId: c1.id, goalId: copro.id });
  S(-1, 18, 45, { goalId: sportG.id, habitId: habits[0].id, label: 'Yoga' });
  for (const off of [-9, -8, -6, -5, -4, -2, -1]) logs.push({ id: uid(), habitId: habits[2].id, date: dayKey(addDays(today, off)), count: 1, createdAt: iso });
  for (const off of [-8, -4, -1]) logs.push({ id: uid(), habitId: habits[0].id, date: dayKey(addDays(today, off)), count: 1, minutes: 60, createdAt: iso });
  for (const off of [-7, -5, -3, -2]) logs.push({ id: uid(), habitId: habits[1].id, date: dayKey(addDays(today, off)), count: 1, minutes: 15, createdAt: iso });
  logs.forEach((l) => ids.push({ table: 'habitLogs', id: l.id }));

  // Planning prévu (hier et aujourd'hui) pour la comparaison idéal / réel
  const blocks: PlanBlock[] = [];
  const B = (dayOffset: number, h: number, min: number, p: Partial<PlanBlock> & { title: string }) => {
    const start = at(dayOffset, h);
    const b: PlanBlock = { id: uid(), start: start.toISOString(), end: new Date(start.getTime() + min * 60000).toISOString(), fixed: false, source: 'local', createdAt: iso, ...p };
    blocks.push(b);
    ids.push({ table: 'blocks', id: b.id });
  };
  B(-1, 9, 120, { title: c1.title, taskId: c1.id, goalId: copro.id, categoryId: cat('Études') });
  B(-1, 14, 60, { title: 'Vinted', taskId: photos.id, goalId: ent.id, categoryId: cat('Entreprise') });
  B(-1, 18, 30, { title: 'Sport', goalId: sportG.id, categoryId: cat('Sport') });
  B(0, 9, 60, { title: c1.title, taskId: c1.id, goalId: copro.id, categoryId: cat('Études') });
  B(0, 12, 60, { title: 'Déjeuner avec Léa', fixed: true, categoryId: cat('Social') });
  B(0, 14, 60, { title: photos.title, taskId: photos.id, goalId: ent.id, categoryId: cat('Entreprise') });
  B(0, 18, 60, { title: 'Sport', goalId: sportG.id, habitId: habits[0].id, categoryId: cat('Sport') });

  const contributions: Contribution[] = [
    { id: uid(), goalId: fin.id, date: dayKey(addMonths(today, -6)), kind: 'valuation', amount: 2500, note: 'Point de départ', createdAt: iso },
    ...[-5, -4, -3, -2, -1].map((m) => ({ id: uid(), goalId: fin.id, date: dayKey(addMonths(today, m)), kind: 'deposit' as const, amount: 250, note: 'Versement PEA', createdAt: iso })),
    { id: uid(), goalId: fin.id, date: dayKey(addDays(today, -3)), kind: 'valuation' as const, amount: 4000, note: 'Relevé', createdAt: iso },
  ];
  contributions.forEach((c) => ids.push({ table: 'contributions', id: c.id }));

  const vs = { id: String(now.getFullYear()), year: now.getFullYear(), text: 'Dans quelques années, je vis de mon activité, je voyage plusieurs fois par an, j’ai un patrimoine qui me rend sereine et je prends soin de mon corps et de mon esprit.', updatedAt: iso };
  const quotes = [
    { id: uid(), year: now.getFullYear(), category: 'liberte' as const, type: 'affirmation' as const, text: 'Je construis une vie qui me ressemble.', size: 'm' as const, order: 1, createdAt: iso },
    { id: uid(), year: now.getFullYear(), category: 'carriere' as const, type: 'quote' as const, text: 'Le succès, c’est la somme de petits efforts répétés jour après jour.', caption: 'Robert Collier', size: 'm' as const, order: 2, createdAt: iso },
    { id: uid(), year: now.getFullYear(), category: 'voyages' as const, type: 'affirmation' as const, text: 'Je découvre un nouveau pays chaque année.', size: 's' as const, order: 3, createdAt: iso },
  ];
  quotes.forEach((q) => ids.push({ table: 'vision', id: q.id }));

  await db.transaction('rw', [db.goals, db.tasks, db.identities, db.habits, db.habitLogs, db.sessions, db.blocks, db.contributions, db.visionStatements, db.vision, db.kv], async () => {
    await db.identities.bulkAdd(identities);
    await db.goals.bulkAdd(goals);
    await db.tasks.bulkAdd(tasks);
    await db.habits.bulkAdd(habits);
    await db.habitLogs.bulkAdd(logs);
    await db.sessions.bulkAdd(sessions);
    await db.blocks.bulkAdd(blocks);
    await db.contributions.bulkAdd(contributions);
    if (!(await db.visionStatements.get(vs.id))) {
      await db.visionStatements.put(vs);
      ids.push({ table: 'visionStatements', id: vs.id });
    }
    await db.vision.bulkAdd(quotes);
    await db.kv.put({ key: 'seedIds', value: ids });
  });
}

export async function removeExample() {
  const r = await db.kv.get('seedIds');
  const ids = (r?.value as { table: string; id: string }[]) ?? [];
  await db.transaction('rw', db.tables, async () => {
    for (const { table, id } of ids) await db.table(table).delete(id);
    await db.kv.delete('seedIds');
  });
}
