import type { GoalLevel, GoalStatus, ProgressMethod, DateKind, VisionCategory, JournalKind, Flexibility } from '@/db/types';

export const LEVELS: GoalLevel[] = ['vision', '10y', '5y', 'year', 'quarter', 'month', 'week', 'day'];

export const LEVEL_LABEL: Record<GoalLevel, string> = {
  vision: 'Vision de vie',
  '10y': 'Objectif à 10 ans',
  '5y': 'Objectif à 5 ans',
  year: 'Objectif annuel',
  quarter: 'Objectif trimestriel',
  month: 'Objectif mensuel',
  week: 'Objectif hebdomadaire',
  day: 'Objectif quotidien',
};

export const LEVEL_SHORT: Record<GoalLevel, string> = {
  vision: 'Vision',
  '10y': '10 ans',
  '5y': '5 ans',
  year: 'Année',
  quarter: 'Trimestre',
  month: 'Mois',
  week: 'Semaine',
  day: 'Jour',
};

export const LEVEL_EMOJI: Record<GoalLevel, string> = {
  vision: '🌌',
  '10y': '🏔️',
  '5y': '⛰️',
  year: '🗓️',
  quarter: '🧭',
  month: '🌙',
  week: '📅',
  day: '☀️',
};

export function childLevel(level: GoalLevel): GoalLevel | null {
  const i = LEVELS.indexOf(level);
  return i >= 0 && i < LEVELS.length - 1 ? LEVELS[i + 1] : null;
}

export const STATUS_LABEL: Record<GoalStatus, string> = {
  active: 'Actif',
  paused: 'En pause',
  evolved: 'Évolué',
  abandoned: 'Abandonné volontairement',
  done: 'Accompli',
};

export const STATUS_COLOR: Record<GoalStatus, string> = {
  active: '#7c5cff',
  paused: '#f5a524',
  evolved: '#14b8a6',
  abandoned: '#94a3b8',
  done: '#22c55e',
};

export const METHOD_LABEL: Record<ProgressMethod, string> = {
  auto: 'Automatique (sous-objectifs + tâches)',
  steps: 'Par étapes (tâches terminées)',
  quantity: 'Quantitative (valeur / cible)',
  duration: 'Par durée (temps chronométré)',
  habit: 'Par habitude (réalisations)',
  milestones: 'Par jalons',
};

export const DATE_KIND_LABEL: Record<DateKind, string> = {
  deadline: 'Date limite non négociable',
  event: "Date d'événement",
  target: 'Date cible',
  start: 'Date de début',
  followup: 'Date de suivi',
};

export const FLEX_LABEL: Record<Flexibility, string> = {
  fixed: 'Fixe',
  flexible: 'Déplaçable',
  optional: 'Optionnelle',
};

export const VISION_CATEGORIES: { id: VisionCategory; label: string; emoji: string; color: string }[] = [
  { id: 'sante', label: 'Physique et santé', emoji: '💪', color: '#22c55e' },
  { id: 'finances', label: 'Finances', emoji: '💰', color: '#eab308' },
  { id: 'entrepreneuriat', label: 'Entrepreneuriat', emoji: '🚀', color: '#f97316' },
  { id: 'carriere', label: 'Carrière', emoji: '🎓', color: '#3b82f6' },
  { id: 'voyages', label: 'Voyages', emoji: '✈️', color: '#06b6d4' },
  { id: 'logement', label: 'Logement', emoji: '🏡', color: '#a16207' },
  { id: 'relations', label: 'Relations', emoji: '💞', color: '#ec4899' },
  { id: 'quotidien', label: 'Vie quotidienne', emoji: '☕', color: '#8b5cf6' },
  { id: 'spiritualite', label: 'Spiritualité', emoji: '🕊️', color: '#a78bfa' },
  { id: 'liberte', label: 'Liberté personnelle', emoji: '🦋', color: '#14b8a6' },
];

export const WHY_QUESTIONS: { key: string; q: string }[] = [
  { key: 'why', q: 'Pourquoi est-ce que je veux atteindre cet objectif ?' },
  { key: 'important', q: 'Pourquoi est-ce important pour moi ?' },
  { key: 'change', q: "Qu'est-ce que cela changera dans ma vie ?" },
  { key: 'become', q: 'Quelle personne ai-je envie de devenir ?' },
  { key: 'feel', q: "Qu'est-ce que je veux ressentir ?" },
  { key: 'energy', q: "Qu'est-ce qui me motive lorsque je manque d'énergie ?" },
  { key: 'sacrifice', q: 'Quels sacrifices suis-je prête à accepter ?' },
  { key: 'limits', q: 'Quelles limites ne veux-je pas dépasser ?' },
];

export const JOURNAL_KIND_LABEL: Record<JournalKind, string> = {
  journal: 'Journal',
  gratitude: 'Gratitude',
  dream: 'Rêve',
  intention: 'Intention du jour',
  'intention-month': 'Intention du mois',
  morning: 'Rituel du matin',
  evening: 'Bilan du soir',
  checkin: 'Humeur & énergie',
  reflection: 'Introspection',
};

export const INTROSPECTION_QUESTIONS = [
  "Qu'est-ce qui m'a donné de l'énergie aujourd'hui ?",
  "De quoi suis-je fière cette semaine, même si c'est petit ?",
  "Qu'est-ce que j'évite en ce moment, et pourquoi ?",
  'Quelle croyance me freine, et quelle preuve la contredit ?',
  'Si je me parlais comme à une amie, que me dirais-je ?',
  "Qu'est-ce qui compte vraiment pour moi cette saison ?",
  "Quelle petite action rendrait demain plus léger ?",
  "Qu'ai-je appris sur moi récemment ?",
  'Dans quelles situations est-ce que je me sens le plus moi-même ?',
  "Qu'est-ce que je peux lâcher pour faire de la place ?",
  "Quel serait le premier pas le plus simple vers mon objectif principal ?",
  'Qui ai-je envie de remercier, et pourquoi ?',
  "Qu'est-ce qui me rendrait fière dans un an ?",
  "Quand ai-je ressenti de la paix récemment ?",
];

export const AFFIRMATIONS = [
  'Chaque petite action construit la personne que je deviens.',
  "J'avance à mon rythme, et mon rythme est valable.",
  "Je peux reprendre le fil à tout moment, sans me juger.",
  'Je mérite le temps que je consacre à mes rêves.',
  'Une journée imparfaite reste une journée qui compte.',
  'Je choisis mes priorités ; mes priorités ne me choisissent pas.',
  "Ce que je fais aujourd'hui, mon futur moi me remerciera.",
  'Je suis capable d’apprendre tout ce dont j’ai besoin.',
  'Le repos fait partie du progrès.',
  'Je construis une vie qui me ressemble.',
];

export const DEFAULT_CATEGORIES = [
  { name: 'Études', color: '#3b82f6', emoji: '📚', kind: 'work' as const },
  { name: 'Entreprise', color: '#f97316', emoji: '🚀', kind: 'work' as const },
  { name: 'Sport', color: '#22c55e', emoji: '🏃‍♀️', kind: 'personal' as const },
  { name: 'Finances', color: '#eab308', emoji: '💰', kind: 'work' as const },
  { name: 'Maison', color: '#a16207', emoji: '🏡', kind: 'personal' as const },
  { name: 'Bien-être', color: '#a78bfa', emoji: '🕊️', kind: 'personal' as const },
  { name: 'Social', color: '#ec4899', emoji: '💞', kind: 'personal' as const },
  { name: 'Administratif', color: '#64748b', emoji: '🗂️', kind: 'work' as const },
];

export const PALETTE = [
  '#7c5cff', '#ff6fae', '#3b82f6', '#22c55e', '#f97316', '#eab308', '#14b8a6', '#ec4899', '#a78bfa', '#64748b', '#ef4444', '#06b6d4',
];

/** Couleurs douces proposées pour une habitude, accordées au style « Clair ». */
export const HABIT_COLORS = ['#8a2440', '#b34c66', '#dd8f9f', '#c98a4e', '#d9b25f', '#7f9f7d', '#6f9aa8', '#7d5079', '#9a8bb8'];
export const HABIT_EMOJIS = ['💧', '📖', '🏃‍♀️', '🧘‍♀️', '💪', '🧴', '💊', '🥗', '😴', '✍️', '🧹', '💼', '💰', '🎬', '💬', '🌿', '☀️', '💖'];
