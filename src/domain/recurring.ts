import type { PlanBlock } from '@/db/types';

/**
 * Créneau qui se répète, rangé dans Life OS (et pas dans Google Agenda).
 * L'app en crée les occurrences quelques semaines à l'avance, comme des blocs normaux :
 * on peut les déplacer, les cocher ou en supprimer une sans toucher aux autres.
 */
export interface RecurringBlock {
  id: string;
  title: string;
  /** jours de la semaine (0 = dimanche) ; vide = une seule fois, le jour `from` */
  days: number[];
  /** heure de début « HH:mm », heure locale */
  time: string;
  minutes: number;
  /** premier et dernier jour (AAAA-MM-JJ, inclus) */
  from: string;
  until?: string;
  categoryId?: string;
  habitId?: string;
  taskId?: string;
  goalId?: string;
  /** occurrences déjà préparées jusqu'à ce jour inclus (information seulement) */
  doneUntil?: string;
  /** jours (AAAA-MM-JJ) dont l'occurrence a été supprimée à la main : elle ne revient jamais */
  skip?: string[];
}

export const RECURRING_KEY = 'recurringBlocks';
export const RECURRING_HORIZON_DAYS = 56;

const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const atDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** Occurrences à créer entre `fromDay` et `toDay` inclus (jours locaux). */
export function occurrencesBetween(s: RecurringBlock, fromDay: string, toDay: string, createdAt: string): PlanBlock[] {
  // On repart toujours de `fromDay` : une occurrence perdue (synchro) revient ; une occurrence
  // supprimée à la main est dans `skip` et ne revient pas.
  const first = [s.from, fromDay].sort().pop()!;
  const skip = new Set(s.skip ?? []);
  const last = [toDay, s.until ?? toDay, s.days.length ? toDay : s.from].sort()[0];
  const [h, mi] = s.time.split(':').map(Number);
  const out: PlanBlock[] = [];
  for (let d = atDay(first); key(d) <= last; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) {
    if (s.days.length ? !s.days.includes(d.getDay()) : key(d) !== s.from) continue;
    if (skip.has(key(d))) continue;
    const start = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi);
    const end = new Date(start.getTime() + s.minutes * 60000);
    out.push({
      id: `rec-${s.id}-${key(d)}`, start: start.toISOString(), end: end.toISOString(), title: s.title, fixed: true, source: 'local', createdAt,
      ...(s.categoryId && { categoryId: s.categoryId }), ...(s.habitId && { habitId: s.habitId }), ...(s.taskId && { taskId: s.taskId }), ...(s.goalId && { goalId: s.goalId }),
    });
  }
  return out;
}

/** Dernier jour à préparer à partir d'aujourd'hui. */
export function horizonDay(today: string, days = RECURRING_HORIZON_DAYS): string {
  const d = atDay(today);
  return key(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days));
}

/** `rec-<série>-<AAAA-MM-JJ>` → série et jour (sinon null). */
export function parseOccurrenceId(id: string): { seriesId: string; day: string } | null {
  const m = /^rec-(.+)-(\d{4}-\d{2}-\d{2})$/.exec(id);
  return m ? { seriesId: m[1], day: m[2] } : null;
}
