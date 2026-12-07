import Dexie, { type Table } from 'dexie';
import type {
  BadgeUnlock,
  Category,
  Contribution,
  DayMark,
  FileRecord,
  Goal,
  Habit,
  HabitLog,
  HistoryEvent,
  Identity,
  JournalEntry,
  KV,
  Letter,
  PlanBlock,
  ProgressSnapshot,
  Project,
  Review,
  Reward,
  Routine,
  RoutineLog,
  Task,
  TimeSession,
  VisionItem,
  VisionStatement,
  XpEvent,
} from './types';

/**
 * Base locale IndexedDB (Dexie).
 * Local-first : l'application fonctionne hors ligne, les données restent sur l'appareil.
 * Chaque évolution de schéma = nouvelle version + migration éventuelle.
 */
export class LifeDB extends Dexie {
  goals!: Table<Goal, string>;
  tasks!: Table<Task, string>;
  projects!: Table<Project, string>;
  blocks!: Table<PlanBlock, string>;
  sessions!: Table<TimeSession, string>;
  habits!: Table<Habit, string>;
  habitLogs!: Table<HabitLog, string>;
  identities!: Table<Identity, string>;
  categories!: Table<Category, string>;
  files!: Table<FileRecord, string>;
  journal!: Table<JournalEntry, string>;
  vision!: Table<VisionItem, string>;
  visionStatements!: Table<VisionStatement, string>;
  history!: Table<HistoryEvent, string>;
  snapshots!: Table<ProgressSnapshot, string>;
  reviews!: Table<Review, string>;
  letters!: Table<Letter, string>;
  xp!: Table<XpEvent, string>;
  rewards!: Table<Reward, string>;
  badges!: Table<BadgeUnlock, string>;
  contributions!: Table<Contribution, string>;
  routines!: Table<Routine, string>;
  routineLogs!: Table<RoutineLog, string>;
  dayMarks!: Table<DayMark, string>;
  kv!: Table<KV, string>;

  constructor(name = 'life-os') {
    super(name);
    this.version(1).stores({
      goals: 'id, parentId, level, status, order',
      tasks: 'id, goalId, *projectIds, status, plannedDate, dueDate',
      projects: 'id, goalId, status',
      blocks: 'id, start, taskId, goalId, source, externalId',
      sessions: 'id, start, taskId, goalId, projectId',
      habits: 'id, archived, order',
      habitLogs: 'id, habitId, date, [habitId+date]',
      identities: 'id',
      categories: 'id, order',
      files: 'id, ownerType, ownerId',
      journal: 'id, date, kind',
      vision: 'id, year, category',
      visionStatements: 'id, year',
      history: 'id, entityId, at, entityType',
      snapshots: 'id, goalId, date',
      reviews: 'id, kind, periodKey',
      letters: 'id, openAt',
      xp: 'id, date, refId',
      rewards: 'id',
      badges: 'id',
      contributions: 'id, goalId, date',
      routines: 'id',
      routineLogs: 'id, date',
      dayMarks: 'id',
      kv: 'key',
    });
  }
}

export const db = new LifeDB();

/** Tables exportées / importées (toutes sauf les fichiers binaires, traités à part). */
export const DATA_TABLES = [
  'goals',
  'tasks',
  'projects',
  'blocks',
  'sessions',
  'habits',
  'habitLogs',
  'identities',
  'categories',
  'journal',
  'vision',
  'visionStatements',
  'history',
  'snapshots',
  'reviews',
  'letters',
  'xp',
  'rewards',
  'badges',
  'contributions',
  'routines',
  'routineLogs',
  'dayMarks',
  'kv',
] as const;

export type DataTableName = (typeof DATA_TABLES)[number];
