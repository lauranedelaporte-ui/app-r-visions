import type { Goal, ID } from '@/db/types';
import { ancestors, type Graph } from './tree';

export type ArtKind = 'cochon' | 'plante' | 'maison' | 'livres' | 'gourde' | 'bocal';

/** Réglages des cartes d'objectifs : gardés à part, les objectifs eux-mêmes ne changent pas. */
export interface BoardPrefs { shown?: ID[]; hidden?: ID[]; art?: Record<ID, ArtKind> }

const LEVELS = new Set(['10y', '5y', 'year', 'quarter']);

/** Objectifs d'une année : ceux dont la date cible tombe dedans, sans répéter ce qui est déjà contenu dans un plus grand. */
export function boardGoals(goals: Goal[], graph: Graph, year: number, prefs: BoardPrefs = {}): Goal[] {
  const live = goals.filter((g) => !g.suggested && ['active', 'paused', 'done'].includes(g.status));
  const dated = live.filter((g) => LEVELS.has(g.level) && g.targetDate?.startsWith(String(year)));
  const ids = new Set(dated.map((g) => g.id));
  const auto = new Set(dated.filter((g) => !ancestors(graph, g.parentId).some((a) => ids.has(a.id))).map((g) => g.id));
  const shown = new Set(prefs.shown ?? []);
  const hidden = new Set(prefs.hidden ?? []);
  return live
    .filter((g) => (auto.has(g.id) || shown.has(g.id)) && !hidden.has(g.id))
    .sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.targetDate ?? '9999').localeCompare(b.targetDate ?? '9999') || a.order - b.order);
}

/** Dessin proposé d'après l'objectif ; elle peut en choisir un autre. */
export function defaultArt(g: Goal): ArtKind {
  const t = g.title.toLowerCase();
  if (/abonn|tik ?tok|instagram|youtube|communaut|audience/.test(t)) return 'plante';
  if (/bts|examen|oral|épreuve|dipl[oô]m|étud|révis|anglais|livre|lire|moyenne/.test(t)) return 'livres';
  if (/apport|maison|propriétaire|appartement|logement/.test(t)) return 'maison';
  if (g.isFinance || g.financeSourceId || g.unit === '€') return 'cochon';
  if (/sport|courir|yoga|muscu|santé|marche|\beau\b/.test(t)) return 'gourde';
  return 'bocal';
}
