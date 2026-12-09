import type { DayKey, ID } from '@/db/types';

export interface IncomeCategory {
  id: ID;
  name: string;
  emoji?: string;
  /** Cagnotte (objectif finances) alimentée automatiquement par ces revenus. */
  goalId?: ID;
}
export interface IncomeEntry {
  id: ID;
  date: DayKey;
  amount: number;
  categoryId: ID;
  note?: string;
  /** Versement créé dans la cagnotte liée (supprimé avec le revenu). */
  contributionId?: ID;
}
export interface IncomeBook {
  categories: IncomeCategory[];
  entries: IncomeEntry[];
}

export const INCOME_KEY = 'incomes';
export const EMPTY_BOOK: IncomeBook = { categories: [], entries: [] };

export type IncomePeriod = 'month' | 'year' | 'all';

export function periodStart(p: IncomePeriod, today: DayKey): DayKey | null {
  if (p === 'month') return today.slice(0, 7) + '-01';
  if (p === 'year') return today.slice(0, 4) + '-01-01';
  return null;
}

export function inPeriod(e: IncomeEntry, p: IncomePeriod, today: DayKey) {
  const s = periodStart(p, today);
  return (!s || e.date >= s) && e.date <= today;
}

export interface CategoryTotal {
  category: IncomeCategory;
  total: number;
  count: number;
}

/** Total par catégorie sur la période (catégories vides incluses, plus grosse d'abord). */
export function totalsByCategory(book: IncomeBook, p: IncomePeriod, today: DayKey): CategoryTotal[] {
  const rows = book.categories.map((c) => {
    const es = book.entries.filter((e) => e.categoryId === c.id && inPeriod(e, p, today));
    return { category: c, total: es.reduce((n, e) => n + e.amount, 0), count: es.length };
  });
  return rows.sort((a, b) => b.total - a.total);
}

export function totalIn(book: IncomeBook, p: IncomePeriod, today: DayKey) {
  return book.entries.filter((e) => inPeriod(e, p, today)).reduce((n, e) => n + e.amount, 0);
}
