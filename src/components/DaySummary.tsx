import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { addDays, startOfWeek } from 'date-fns';
import { useLife } from '@/db/hooks';
import { dayScore, type DayScore } from '@/domain/dayScore';
import { WEEK_OPTS } from '@/domain/periods';
import { dayKey, fmt, parseDay } from '@/lib/util';
import { useTween } from '@/lib/useTween';

const PARTS: { key: 'blocks' | 'tasks' | 'habits'; label: string; tone: number }[] = [
  { key: 'blocks', label: 'Agenda', tone: 0 },
  { key: 'tasks', label: 'Tâches', tone: 3 },
  { key: 'habits', label: 'Habitudes', tone: 2 },
];

function Ring({ value }: { value: number }) {
  return (
    <svg viewBox="0 0 40 40" className="absolute inset-0 h-full w-full -rotate-90" aria-hidden="true">
      <circle cx="20" cy="20" r="18" className="day-ring-bg" />
      {value > 0 && <circle cx="20" cy="20" r="18" pathLength={100} strokeDasharray={`${value * 100} 100`} className="day-ring" />}
    </svg>
  );
}

/** Ma journée en un coup d'œil : un pourcentage, son détail, et la semaine en petits ronds. */
export default function DaySummary() {
  const { d, graph } = useLife();
  const today = dayKey();
  const [picked, setPicked] = useState<string | null>(null);
  const week = useMemo(() => {
    const start = startOfWeek(parseDay(today), WEEK_OPTS);
    return Array.from({ length: 7 }, (_, i) => dayKey(addDays(start, i))).map((day) => ({ day, score: dayScore(d, graph, day) }));
  }, [d, graph, today]);
  const day = picked && week.some((w) => w.day === picked) ? picked : today;
  const s: DayScore = week.find((w) => w.day === day)!.score;
  const percent = useTween(Math.round((s.ratio ?? 0) * 100), 0);
  const future = day > today;
  const name = fmt(day, 'EEEE');

  return (
    <section className="card card-pad" aria-label="Ma journée en un coup d’œil">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="t-title text-[24px] leading-tight first-letter:uppercase">{name}</h2>
          <p className="mt-0.5 text-[13px] text-muted">{fmt(day, 'd MMMM')}{d.dayMarks.find((m) => m.id === day)?.rest ? ' · repos' : ''}</p>
        </div>
        {s.ratio !== null && (
          <div className="shrink-0 text-right">
            <div className="text-[38px] font-light leading-none tracking-tight tabular-nums">{future ? s.total : `${percent} %`}</div>
            <p className="mt-1 text-[13px] text-muted">{future ? 'choses prévues' : `${s.done} sur ${s.total}`}</p>
          </div>
        )}
      </div>

      {s.ratio === null ? (
        <p className="mt-4 text-[14px] text-muted">Rien de prévu ce jour-là.</p>
      ) : (
        <div className="mt-4 grid grid-cols-3 gap-4">
          {PARTS.filter((p) => s[p.key].total > 0).map((p) => (
            <div key={p.key} className={`tone-${p.tone}`}>
              <div className="flex items-baseline justify-between gap-1 text-[13px]"><span className="text-muted">{p.label}</span><span className="tabular-nums">{future ? s[p.key].total : `${s[p.key].done}/${s[p.key].total}`}</span></div>
              <div className="day-bar mt-1.5"><div style={{ width: `${future ? 0 : (s[p.key].done / s[p.key].total) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-5 grid grid-cols-7">
        {week.map((w) => (
          <button key={w.day} type="button" onClick={() => setPicked(w.day)} aria-pressed={w.day === day}
            aria-label={`${fmt(w.day, 'EEEE d MMMM')}${w.day <= today && w.score.ratio !== null ? `, ${Math.round(w.score.ratio * 100)} %` : ''}`}
            className="flex flex-col items-center gap-1.5 py-1 text-[11px] text-muted">
            <span>{fmt(w.day, 'EEEEE').toUpperCase()}</span>
            <span className={clsx('day-dot relative grid h-9 w-9 place-items-center rounded-full text-[14px] tabular-nums', w.day === day && 'day-dot-on')}>
              {w.day <= today && w.score.ratio !== null && <Ring value={w.score.ratio} />}
              {fmt(w.day, 'd')}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
