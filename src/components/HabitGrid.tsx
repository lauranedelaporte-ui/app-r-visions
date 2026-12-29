import { useMemo, useState } from 'react';
import { addMonths, startOfMonth } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Habit } from '@/db/types';
import { logHabit, unlogHabit } from '@/db/actions';
import { dayKey, fmt } from '@/lib/util';

/** Toutes les habitudes d'un mois en petites cases : une ligne par habitude, une case par jour. */
export default function HabitGrid({ habits }: { habits: Habit[] }) {
  const { d } = useLife();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const today = dayKey();
  const key = dayKey(month).slice(0, 7);
  const n = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const days = Array.from({ length: n }, (_, i) => `${key}-${String(i + 1).padStart(2, '0')}`);
  const logs = useMemo(() => new Map(d.habitLogs.filter((l) => l.date.startsWith(key)).map((l) => [`${l.habitId}|${l.date}`, l])), [d.habitLogs, key]);
  if (!habits.length) return null;
  return (
    <section className="card card-pad mb-4" aria-label="Grille du mois">
      <div className="card-head mb-3 flex items-center justify-between gap-2">
        <h2 className="h-section">Ma grille du mois</h2>
        <div className="flex items-center text-sm text-muted">
          <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-soft" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mois précédent"><ChevronLeft size={16} /></button>
          <span className="min-w-24 text-center capitalize">{fmt(month, 'MMM yyyy')}</span>
          <button type="button" className="grid h-9 w-9 place-items-center rounded-full hover:bg-soft disabled:opacity-30" disabled={key >= today.slice(0, 7)} onClick={() => setMonth(addMonths(month, 1))} aria-label="Mois suivant"><ChevronRight size={16} /></button>
        </div>
      </div>
      {/* Sur téléphone, la grille défile sur le côté ; elle s'ouvre sur aujourd'hui. */}
      <div className="scrollbar-none overflow-x-auto" key={key} ref={(el) => {
        if (!el || el.dataset.placed) return;
        el.dataset.placed = '1';
        const cell = el.querySelector<HTMLElement>(`[data-day="${today}"]`);
        if (cell) el.scrollLeft = cell.offsetLeft - el.clientWidth + 60;
      }}>
        <div className="relative min-w-[820px] space-y-1">
          <div className="grid items-end gap-1" style={{ gridTemplateColumns: `130px repeat(${n}, minmax(0, 1fr))` }}>
            <span className="sticky left-0 z-10 self-stretch rounded-r-lg bg-surface" />
            {days.map((k) => <span key={k} data-day={k} className={`text-center text-[10px] tabular-nums ${k === today ? 'text-ink' : 'text-muted'}`}>{Number(k.slice(8))}</span>)}
          </div>
          {habits.map((h) => (
            <div key={h.id} className="grid items-center gap-1" style={{ gridTemplateColumns: `130px repeat(${n}, minmax(0, 1fr))` }}>
              <span className="sticky left-0 z-10 truncate rounded-r-lg bg-surface py-0.5 pl-1.5 pr-2 text-[12px]" title={h.title}>{h.emoji} {h.title}</span>
              {days.map((k) => {
                const l = logs.get(`${h.id}|${k}`);
                const goal = h.targetMinutes ?? (h.frequency === 'daily' ? Math.max(1, h.targetCount) : 1);
                const amount = h.targetMinutes ? l?.minutes ?? 0 : l?.count ?? 0;
                const done = amount >= goal;
                const color = h.color ?? 'var(--accent)';
                return (
                  <button key={k} type="button" disabled={k > today} aria-pressed={done} aria-label={`${h.title}, ${fmt(k, 'd MMMM')} : ${done ? 'fait' : 'à faire'}`} title={`${h.title} · ${fmt(k, 'EEE d MMM')}`}
                    onClick={() => (done ? unlogHabit(h.id, k) : logHabit(h.id, k, h.targetMinutes ? { minutes: h.targetMinutes - amount } : {}))}
                    className="aspect-square w-full rounded-[6px] transition-transform active:scale-90 disabled:opacity-40"
                    style={{ background: done ? `color-mix(in oklab, ${color} 62%, var(--cell))` : amount > 0 ? `color-mix(in oklab, ${color} 28%, var(--cell))` : 'color-mix(in srgb, var(--veil) 45%, transparent)', outline: k === today ? '1.5px solid color-mix(in srgb, var(--ink) 45%, transparent)' : undefined }} />
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
