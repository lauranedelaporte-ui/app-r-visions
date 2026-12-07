/** Réglages utilisateur (stockés dans la table kv sous la clé "settings"). */
export interface DayAvailability {
  /** 0 = dimanche … 6 = samedi */
  weekday: number;
  enabled: boolean;
  /** heures au format décimal (8.5 = 8 h 30) */
  start: number;
  end: number;
}

export interface Settings {
  name: string;
  theme: 'light' | 'dark' | 'system';
  accent: string;
  availability: DayAvailability[];
  /** part des disponibilités qu'on s'autorise à planifier (0.7 = 70 %) */
  loadFactor: number;
  /** durée max d'un bloc de travail planifié automatiquement (min) */
  maxChunkMin: number;
  /** pause minimale entre deux blocs (min) */
  bufferMin: number;
  pomodoro: { workMin: number; breakMin: number; longBreakMin: number; cyclesBeforeLong: number; autoStartBreak: boolean };
  reminders: {
    enabled: boolean;
    morning: string; // HH:mm
    evening: string;
    weeklyDay: number; // 0..6
    weeklyTime: string;
  };
  sound: boolean;
  haptics: boolean;
  /** Plafond quotidien d'XP gagnés via le temps chronométré (anti-surtravail). */
  dailyTimeXpCap: number;
  google: { clientId: string; calendarIds: string[]; writeCalendarId: string };
  ai: { apiKey: string; model: string };
  lock: { enabled: boolean; hash: string; salt: string };
  onboarded: boolean;
}

const weekdays = (start: number, end: number) =>
  [0, 1, 2, 3, 4, 5, 6].map((w) => ({ weekday: w, enabled: w !== 0, start: w === 6 ? 10 : start, end: w === 6 ? 16 : end }));

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  theme: 'system',
  accent: '#7c5cff',
  availability: weekdays(9, 19),
  loadFactor: 0.7,
  maxChunkMin: 90,
  bufferMin: 15,
  pomodoro: { workMin: 25, breakMin: 5, longBreakMin: 15, cyclesBeforeLong: 4, autoStartBreak: true },
  reminders: { enabled: false, morning: '08:00', evening: '21:00', weeklyDay: 0, weeklyTime: '18:00' },
  sound: true,
  haptics: true,
  dailyTimeXpCap: 120,
  google: { clientId: '', calendarIds: [], writeCalendarId: 'primary' },
  ai: { apiKey: '', model: 'claude-opus-5-5' },
  lock: { enabled: false, hash: '', salt: '' },
  onboarded: false,
};

export function mergeSettings(s: Partial<Settings> | undefined): Settings {
  const base = structuredClone(DEFAULT_SETTINGS);
  if (!s) return base;
  return {
    ...base,
    ...s,
    pomodoro: { ...base.pomodoro, ...(s.pomodoro ?? {}) },
    reminders: { ...base.reminders, ...(s.reminders ?? {}) },
    google: { ...base.google, ...(s.google ?? {}) },
    ai: { ...base.ai, ...(s.ai ?? {}) },
    lock: { ...base.lock, ...(s.lock ?? {}) },
    availability: s.availability?.length === 7 ? s.availability : base.availability,
  };
}
