import clsx from 'clsx';
import { Check } from 'lucide-react';
import type { Habit, HabitLog } from '@/db/types';
import { logHabit, unlogHabit } from '@/db/actions';
import { periodAmount, periodTarget, RHYTHMS } from '@/domain/habits';
import { dayKey, fmt, minutesLabel } from '@/lib/util';

export const habitColor = (h: Pick<Habit, 'color'>) => h.color ?? 'var(--accent)';

/** Le compteur de la période : « 3/6 », « 10 min / 20 min ». */
export const habitCount = (h: Pick<Habit, 'targetMinutes'>, amount: number, target: number) =>
  h.targetMinutes ? `${minutesLabel(amount)} / ${minutesLabel(target)}` : `${amount}/${target}`;

/** Appuyer : une fois de plus (ou les minutes qui restent) ; déjà fait : retire la dernière fois. */
export function tickHabit(h: Habit, logs: HabitLog[]) {
  const amount = periodAmount(h, logs, new Date());
  const target = periodTarget(h);
  if (amount < target) return logHabit(h.id, dayKey(), h.targetMinutes ? { minutes: target - amount } : {});
  const last = logs.filter((l) => l.habitId === h.id && l.date <= dayKey()).sort((a, b) => b.date.localeCompare(a.date))[0];
  return last ? unlogHabit(h.id, last.date) : undefined;
}

/** Une habitude en carte de couleur douce : la carte ouvre le détail, le rond coche. */
export default function HabitTile({ h, amount, doneOn, onOpen, onTick }: { /** jour où elle a été faite, pour une habitude à la semaine ou au mois */ doneOn?: string; h: Pick<Habit, 'title' | 'emoji' | 'color' | 'frequency' | 'targetCount' | 'targetMinutes' | 'archived'>; amount: number; onOpen?: () => void; onTick?: () => void }) {
  const target = periodTarget(h as Habit);
  const done = amount >= target;
  const daily = h.frequency === 'daily';
  const sub = !daily && done ? (doneOn ? `Fait ${fmt(doneOn, h.frequency === 'weekly' ? 'EEEE' : "'le' d MMMM")}` : `Fait ${RHYTHMS.find((r) => r.value === h.frequency)!.now}`)
    : target > 1 ? habitCount(h, amount, target) : null;
  return (
    <div className={clsx('habit-tile', done && 'habit-tile-done', h.archived && 'opacity-60')} style={{ '--hc': habitColor(h) } as React.CSSProperties}>
      <button type="button" className="flex min-w-0 flex-1 items-center gap-2 self-stretch text-left" onClick={onOpen} disabled={!onOpen} aria-label={`${h.title || 'Habitude'} : voir le détail`}>
        <span className="shrink-0 text-[20px] leading-none">{h.emoji || '🔁'}</span>
        <span className="min-w-0">
          <span className="line-clamp-3 text-[13px] font-medium leading-tight">{h.title || 'Mon habitude'}</span>
          {sub && <span className="mt-0.5 block text-[12px] tabular-nums text-muted">{sub}</span>}
        </span>
      </button>
      <button type="button" className="habit-tick" onClick={onTick} disabled={!onTick} aria-pressed={done} aria-label={`${h.title || 'Habitude'} : ${done ? 'décocher' : 'cocher'}`}>
        <svg viewBox="0 0 32 32" aria-hidden="true">
          <circle cx="16" cy="16" r="13" className="habit-tick-bg" />
          {!done && amount > 0 && <circle cx="16" cy="16" r="13" pathLength={100} strokeDasharray={`${(amount / target) * 100} 100`} transform="rotate(-90 16 16)" className="habit-tick-arc" />}
        </svg>
        {done && <Check size={16} strokeWidth={2.4} className="check-pop relative text-white" />}
      </button>
    </div>
  );
}
