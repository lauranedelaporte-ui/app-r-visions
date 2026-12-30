// ─────────────────────────────────────────────────────────────
// LIFE OS — Modèle de données
// Toutes les dates "jour" sont des chaînes yyyy-MM-dd (fuseau local).
// Tous les instants sont des chaînes ISO 8601.
// ─────────────────────────────────────────────────────────────

export type ID = string;
export type DayKey = string; // yyyy-MM-dd
export type ISO = string;

/** Niveaux du système "poupées russes". */
export type GoalLevel = 'vision' | '10y' | '5y' | 'year' | 'quarter' | 'month' | 'week' | 'day';

/** Statuts : aucun n'est un échec. "abandoned" = abandon volontaire et assumé. */
export type GoalStatus = 'active' | 'paused' | 'evolved' | 'abandoned' | 'done';

/**
 * Méthodes de calcul de progression.
 * - auto      : moyenne pondérée des sous-objectifs + tâches directes
 * - steps     : tâches terminées / tâches totales (sous-arbre)
 * - quantity  : valeur actuelle / valeur cible (ex. patrimoine)
 * - duration  : minutes réellement chronométrées / minutes cibles
 * - habit     : réalisations d'une habitude / réalisations prévues
 * - milestones: jalons validés (pondérés) / total
 */
export type ProgressMethod = 'auto' | 'steps' | 'quantity' | 'duration' | 'habit' | 'milestones';

/** Types de dates distincts (cf. cahier des charges §7). */
export type DateKind = 'deadline' | 'event' | 'target' | 'start' | 'followup';

export type PeriodType = 'total' | 'week' | 'month' | 'year';

export interface Milestone {
  id: ID;
  title: string;
  done: boolean;
  doneAt?: ISO;
  weight?: number;
  date?: DayKey;
}

export interface Goal {
  id: ID;
  title: string;
  description?: string;
  level: GoalLevel;
  parentId?: ID | null;
  status: GoalStatus;
  method: ProgressMethod;
  // quantité
  targetValue?: number;
  currentValue?: number;
  unit?: string;
  // durée / habitude
  targetMinutes?: number;
  targetCount?: number;
  periodType?: PeriodType;
  habitId?: ID;
  milestones?: Milestone[];
  // dates
  startDate?: DayKey;
  targetDate?: DayKey;
  dateKind?: DateKind;
  // apparence / liens
  categoryId?: ID;
  color?: string;
  emoji?: string;
  identityIds?: ID[];
  isFinance?: boolean;
  /** Palier : la quantité suit le montant d'un autre objectif financier (cagnotte) au lieu d'une saisie manuelle. */
  financeSourceId?: ID;
  /** Ce que lit le palier : la valeur de la cagnotte (défaut) ou le total versé (ce qui ne dépend que de moi). */
  financeMetric?: 'value' | 'invested';
  // motivation
  why?: Record<string, string>;
  whyQuote?: string;
  whyFileIds?: ID[]; // photos / notes vocales
  // évolution
  evolvedIntoId?: ID;
  statusReason?: string;
  statusChangedAt?: ISO;
  /** Proposition générée automatiquement, en attente d'acceptation. */
  suggested?: boolean;
  order: number;
  createdAt: ISO;
  updatedAt: ISO;
}

export type TaskStatus = 'todo' | 'doing' | 'done' | 'dropped';
export type Flexibility = 'fixed' | 'flexible' | 'optional';

export interface Task {
  id: ID;
  title: string;
  notes?: string;
  goalId?: ID | null;
  projectIds: ID[];
  dependsOn: ID[];
  status: TaskStatus;
  /** 1 = faible, 3 = forte */
  importance: 1 | 2 | 3;
  urgency: 1 | 2 | 3;
  flexibility: Flexibility;
  estimateMin?: number;
  minimalVersion?: string;
  minimalMin?: number;
  startDate?: DayKey;
  dueDate?: DayKey;
  dueKind?: DateKind;
  /** Jour auquel la tâche est prévue (planning idéal "journée"). */
  plannedDate?: DayKey;
  categoryId?: ID;
  postponedCount: number;
  suggested?: boolean;
  xp?: number;
  completedAt?: ISO;
  order: number;
  createdAt: ISO;
  updatedAt: ISO;
}

export type PlanSource = 'local' | 'google';

/** Bloc de l'agenda IDÉAL / PRÉVISIONNEL. */
export interface PlanBlock {
  id: ID;
  start: ISO;
  end: ISO;
  title: string;
  taskId?: ID;
  goalId?: ID;
  habitId?: ID;
  categoryId?: ID;
  /** Événement fixe (rendez-vous, cours…) : jamais déplacé automatiquement. */
  fixed: boolean;
  source: PlanSource;
  externalId?: string;
  calendarId?: string;
  color?: string;
  createdAt: ISO;
}

/** Session de temps RÉEL (chronomètre ou saisie manuelle). */
export interface TimeSession {
  id: ID;
  start: ISO;
  end: ISO;
  durationSec: number;
  taskId?: ID;
  goalId?: ID;
  projectId?: ID;
  habitId?: ID;
  categoryId?: ID;
  label?: string;
  note?: string;
  source: 'timer' | 'manual';
  /** Créneau prévu que cette session réalise (coché « fait » depuis le planning). */
  blockId?: ID;
  /** Identifiant Google du créneau : il survit aux resynchronisations, contrairement à blockId. */
  blockExt?: string;
  pomodoros?: number;
  /** faite avec le compte à rebours « Focus » */
  countdown?: boolean;
  createdAt: ISO;
}

export type HabitFrequency = 'daily' | 'weekly' | 'monthly';

export interface Habit {
  id: ID;
  title: string;
  emoji?: string;
  color?: string;
  frequency: HabitFrequency;
  /** nombre de réalisations attendues par période */
  targetCount: number;
  /** minutes attendues par période (optionnel) */
  targetMinutes?: number;
  identityIds: ID[];
  goalId?: ID;
  categoryId?: ID;
  /** Habitude essentielle : préservée en mode "semaine imprévue". */
  essential: boolean;
  minimalVersion?: string;
  archived: boolean;
  order: number;
  createdAt: ISO;
}

export interface HabitLog {
  id: ID;
  habitId: ID;
  date: DayKey;
  count: number;
  minutes?: number;
  note?: string;
  createdAt: ISO;
}

export interface Identity {
  id: ID;
  statement: string;
  emoji?: string;
  color?: string;
  createdAt: ISO;
}

export type CategoryKind = 'work' | 'personal';

export interface Category {
  id: ID;
  name: string;
  color: string;
  emoji?: string;
  kind: CategoryKind;
  googleCalendarId?: string;
  order: number;
}

export type ProjectStatus = 'idea' | 'active' | 'paused' | 'done' | 'archived';

export interface Resource {
  id: ID;
  label: string;
  url?: string;
}

export interface Project {
  id: ID;
  title: string;
  description?: string;
  finalGoal?: string;
  goalId?: ID;
  status: ProjectStatus;
  startDate?: DayKey;
  endDate?: DayKey;
  color?: string;
  emoji?: string;
  notes?: string;
  resources: Resource[];
  milestones: Milestone[];
  categoryId?: ID;
  createdAt: ISO;
  updatedAt: ISO;
}

export interface FileRecord {
  id: ID;
  ownerType: 'vision' | 'goal' | 'project' | 'journal';
  ownerId?: ID;
  name: string;
  mime: string;
  blob: Blob;
  createdAt: ISO;
}

export type JournalKind =
  | 'journal'
  | 'gratitude'
  | 'dream'
  | 'intention'
  | 'intention-month'
  | 'morning'
  | 'evening'
  | 'checkin'
  | 'reflection';

export interface JournalEntry {
  id: ID;
  date: DayKey;
  kind: JournalKind;
  title?: string;
  content: string;
  prompt?: string;
  mood?: number; // 1..5
  energy?: number; // 1..5
  createdAt: ISO;
  updatedAt: ISO;
}

export type VisionCategory =
  | 'sante'
  | 'finances'
  | 'entrepreneuriat'
  | 'carriere'
  | 'voyages'
  | 'logement'
  | 'relations'
  | 'quotidien'
  | 'spiritualite'
  | 'liberte';

export interface VisionItem {
  id: ID;
  year: number;
  category: VisionCategory;
  type: 'image' | 'quote' | 'affirmation';
  fileId?: ID;
  text?: string;
  caption?: string;
  size: 's' | 'm' | 'l';
  order: number;
  createdAt: ISO;
}

export interface VisionStatement {
  id: ID; // = année
  year: number;
  text: string;
  updatedAt: ISO;
}

export type HistoryType = 'created' | 'updated' | 'status' | 'progress' | 'deleted' | 'evolved' | 'note';

export interface HistoryEvent {
  id: ID;
  entityType: 'goal' | 'project' | 'task' | 'vision' | 'habit';
  entityId: ID;
  entityTitle: string;
  at: ISO;
  type: HistoryType;
  summary: string;
  before?: unknown;
  after?: unknown;
  reason?: string;
}

export interface ProgressSnapshot {
  id: string; // goalId:date
  goalId: ID;
  date: DayKey;
  value: number; // 0..1 (plafonné)
}

export type ReviewKind = 'daily' | 'weekly' | 'monthly' | 'annual';

export interface Review {
  id: string; // kind:periodKey
  kind: ReviewKind;
  periodKey: string;
  answers: Record<string, string>;
  createdAt: ISO;
  updatedAt: ISO;
}

export interface Letter {
  id: ID;
  title: string;
  content: string;
  writtenAt: ISO;
  openAt: DayKey;
  openedAt?: ISO;
}

export interface XpEvent {
  id: ID;
  at: ISO;
  date: DayKey;
  amount: number;
  reason: string;
  refType?: string;
  refId?: ID;
}

export interface Reward {
  id: ID;
  title: string;
  emoji?: string;
  cost: number;
  redemptions: ISO[];
  createdAt: ISO;
}

export interface BadgeUnlock {
  id: string; // clé du badge
  unlockedAt: ISO;
}

export interface Contribution {
  id: ID;
  goalId: ID;
  date: DayKey;
  /** deposit/withdrawal = flux ; valuation = valeur totale constatée à cette date */
  kind: 'deposit' | 'withdrawal' | 'valuation';
  amount: number;
  note?: string;
  createdAt: ISO;
}

export interface RoutineStep {
  id: ID;
  label: string;
  minutes?: number;
}

export interface Routine {
  id: 'morning' | 'evening';
  title: string;
  steps: RoutineStep[];
}

export interface RoutineLog {
  id: string; // routineId:date
  routineId: 'morning' | 'evening';
  date: DayKey;
  doneStepIds: ID[];
}

export interface DayMark {
  /** date */
  id: DayKey;
  rest?: boolean;
  unplanned?: boolean;
  note?: string;
}

export interface KV {
  key: string;
  value: unknown;
}
