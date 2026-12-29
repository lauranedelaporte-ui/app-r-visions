import type {
  BadgeUnlock, Category, Contribution, DayMark, Goal, Habit, HabitLog, HistoryEvent, Identity, JournalEntry, Letter,
  PlanBlock, ProgressSnapshot, Project, Review, Reward, Routine, RoutineLog, Task, TimeSession, VisionItem, VisionStatement, XpEvent,
} from '@/db/types';
import type { Settings } from './settings';

/** Instantané complet des données (hors fichiers binaires) utilisé par tous les calculs. */
export interface LifeData {
  goals: Goal[];
  tasks: Task[];
  projects: Project[];
  blocks: PlanBlock[];
  sessions: TimeSession[];
  habits: Habit[];
  habitLogs: HabitLog[];
  identities: Identity[];
  categories: Category[];
  journal: JournalEntry[];
  vision: VisionItem[];
  visionStatements: VisionStatement[];
  history: HistoryEvent[];
  snapshots: ProgressSnapshot[];
  reviews: Review[];
  letters: Letter[];
  xp: XpEvent[];
  rewards: Reward[];
  badges: BadgeUnlock[];
  contributions: Contribution[];
  routines: Routine[];
  routineLogs: RoutineLog[];
  dayMarks: DayMark[];
  /** Mesure validée de chaque objectif (parts des tâches, repères). */
  plans?: import('./split').GoalPlans;
  settings: Settings;
}

export function emptyData(settings: Settings): LifeData {
  return {
    goals: [], tasks: [], projects: [], blocks: [], sessions: [], habits: [], habitLogs: [], identities: [], categories: [],
    journal: [], vision: [], visionStatements: [], history: [], snapshots: [], reviews: [], letters: [], xp: [], rewards: [],
    badges: [], contributions: [], routines: [], routineLogs: [], dayMarks: [], settings,
  };
}
