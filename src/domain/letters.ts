import { addMonths, differenceInCalendarDays } from 'date-fns';
import { dayKey, parseDay } from '@/lib/util';

/** Une lettre à soi-même. Rangée seule sous « letter:<id> », pour que deux appareils ne s'écrasent jamais. */
export interface Letter { id: string; text: string; createdAt: string; openOn: string; openedAt?: string }
export const LETTER_PREFIX = 'letter:';

export type LetterState = 'sealed' | 'ready' | 'opened';
export const letterState = (l: Letter, today: string): LetterState => (l.openedAt ? 'opened' : l.openOn <= today ? 'ready' : 'sealed');

export function daysLeft(l: Pick<Letter, 'openOn'>, today: string) {
  return Math.max(0, differenceInCalendarDays(parseDay(l.openOn), parseDay(today)));
}

/** Dates proposées : 1 mois, 6 mois, 1 an, et la fin de l'année à venir. */
export function letterDates(today: string): { label: string; day: string }[] {
  const t = parseDay(today);
  const y = t.getFullYear() + (t.getMonth() === 11 ? 1 : 0);
  return [
    { label: 'Dans 1 mois', day: dayKey(addMonths(t, 1)) },
    { label: 'Dans 6 mois', day: dayKey(addMonths(t, 6)) },
    { label: 'Dans 1 an', day: dayKey(addMonths(t, 12)) },
    { label: `Fin ${y}`, day: `${y}-12-31` },
  ];
}

/** À ouvrir d'abord, puis les fermées de la plus proche à la plus lointaine, puis les lues. */
export function sortLetters(list: Letter[], today: string): Letter[] {
  const rank = { ready: 0, sealed: 1, opened: 2 };
  return [...list].sort((a, b) => rank[letterState(a, today)] - rank[letterState(b, today)]
    || (a.openedAt && b.openedAt ? b.openedAt.localeCompare(a.openedAt) : a.openOn.localeCompare(b.openOn)));
}
