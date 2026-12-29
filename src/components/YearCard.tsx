import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { yearNumbers, yearsWithData } from '@/domain/year';
import { dayKey, fmt, num } from '@/lib/util';

const MONTHS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

/** « Mon année en chiffres » : quelques grands chiffres et une petite case par jour. */
export default function YearCard() {
  const { d } = useLife();
  const years = useMemo(() => yearsWithData(d), [d]);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const y = useMemo(() => yearNumbers(d, year), [d, year]);
  const today = dayKey();
  const max = Math.max(1, ...y.byDay.values());
  const i = years.indexOf(year);
  const hours = y.minutes / 60;
  const stats: [string, string][] = [
    [num(y.tasks), y.tasks > 1 ? 'tâches terminées' : 'tâche terminée'],
    [`${num(hours)} h`, 'de temps réel'],
    [num(y.habits), y.habits > 1 ? 'habitudes cochées' : 'habitude cochée'],
    [num(y.activeDays), y.activeDays > 1 ? 'jours actifs' : 'jour actif'],
    [num(y.bestStreak), y.bestStreak > 1 ? 'jours d’affilée au mieux' : 'jour d’affilée au mieux'],
    [num(y.goals), y.goals > 1 ? 'objectifs atteints' : 'objectif atteint'],
  ];
  return (
    <section className="card card-pad" aria-label={`Mon année ${year} en chiffres`}>
      <div className="card-head flex items-center justify-between gap-3">
        <h2 className="t-title text-[26px] tracking-tight">Mon année en chiffres</h2>
        <div className="flex items-center text-sm text-muted">
          {years.length > 1 && <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-soft disabled:opacity-30" disabled={i <= 0} onClick={() => setYear(years[i - 1])} aria-label="Année précédente"><ChevronLeft size={16} /></button>}
          <span className="tabular-nums">{year}</span>
          {years.length > 1 && <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-soft disabled:opacity-30" disabled={i >= years.length - 1} onClick={() => setYear(years[i + 1])} aria-label="Année suivante"><ChevronRight size={16} /></button>}
        </div>
      </div>
      <div className="mt-4 grid gap-6 md:grid-cols-2 md:items-center md:gap-10">
        <div className="grid grid-cols-3 gap-x-3 gap-y-5">
          {stats.map(([v, label]) => (
            <div key={label} className="year-num">
              <div className="display text-[34px] leading-none sm:text-[42px]">{v}</div>
              <div className="mt-1.5 text-[12px] leading-tight text-muted">{label}</div>
            </div>
          ))}
        </div>
        <div>
          <div className="space-y-[3px]" role="img" aria-label={`${y.byDay.size} jours avec au moins une action notée en ${year}`}>
            {MONTHS.map((m, mi) => {
              const n = new Date(year, mi + 1, 0).getDate();
              return (
                <div key={mi} className="grid items-center gap-[3px]" style={{ gridTemplateColumns: '12px repeat(31, minmax(0, 1fr))' }}>
                  <span className="text-[9px] leading-none text-muted">{m}</span>
                  {Array.from({ length: n }, (_, di) => {
                    const k = `${year}-${String(mi + 1).padStart(2, '0')}-${String(di + 1).padStart(2, '0')}`;
                    const v = y.byDay.get(k) ?? 0;
                    return (
                      <span key={k} title={`${fmt(k, 'd MMMM')} : ${v} action${v > 1 ? 's' : ''}`} className="aspect-square rounded-[3px]"
                        style={{ background: v ? `color-mix(in oklab, var(--heat) ${Math.round(35 + 65 * Math.sqrt(v / max))}%, var(--cell))` : k > today ? 'color-mix(in srgb, var(--veil) 16%, transparent)' : 'color-mix(in srgb, var(--veil) 42%, transparent)', outline: k === today ? '1.5px solid var(--ink)' : undefined }} />
                    );
                  })}
                </div>
              );
            })}
          </div>
          <p className="mt-2 text-[11.5px] text-muted">Une case par jour. Plus elle est vive, plus tu as noté de choses.</p>
        </div>
      </div>
    </section>
  );
}
