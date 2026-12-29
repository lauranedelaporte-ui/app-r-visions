import { addDays, startOfWeek } from 'date-fns';
import { dayKey, fmt, minutesLabel } from '@/lib/util';
import { useState } from 'react';

/** Calendrier thermique façon "contributions" : intensité = activité réelle (minutes). */
export function Heatmap({ values, weeks = 26, color = 'var(--accent)', unit = 'min', onPick }: { values: Map<string, number>; weeks?: number; color?: string; unit?: 'min' | 'count'; onPick?: (day: string) => void }) {
  const [hover, setHover] = useState<string | null>(null);
  const end = new Date();
  const start = startOfWeek(addDays(end, -7 * (weeks - 1)), { weekStartsOn: 1 });
  const max = Math.max(1, ...values.values());
  const cols: string[][] = [];
  for (let w = 0; w < weeks; w++) {
    const col: string[] = [];
    for (let i = 0; i < 7; i++) col.push(dayKey(addDays(start, w * 7 + i)));
    cols.push(col);
  }
  const today = dayKey(end);
  const h = hover ? values.get(hover) ?? 0 : null;
  return (
    <div>
      <div className="scrollbar-none overflow-x-auto">
        <div className="flex gap-[3px]">
          {cols.map((col, ci) => (
            <div key={ci} className="flex flex-col gap-[3px]">
              {col.map((k) => {
                const v = values.get(k) ?? 0;
                const a = v ? 0.2 + 0.8 * Math.min(1, v / max) : 0;
                return (
                  <button
                    key={k}
                    type="button"
                    onMouseEnter={() => setHover(k)}
                    onClick={() => { setHover(k); onPick?.(k); }}
                    className="h-3.5 w-3.5 rounded-[4px] sm:h-4 sm:w-4"
                    style={{ background: k > today ? 'transparent' : v ? `color-mix(in oklab, ${color} ${Math.round(a * 100)}%, transparent)` : 'var(--line)', outline: k === today ? '2px solid var(--ink)' : undefined }}
                    title={`${fmt(k, 'EEE d MMM')} : ${unit === 'min' ? minutesLabel(v) : v}`}
                  />
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div className="mt-2 h-5 text-xs text-muted">{hover && <><b className="text-ink">{fmt(hover, 'EEEE d MMMM')}</b> · {unit === 'min' ? minutesLabel(h ?? 0) : h}</>}</div>
    </div>
  );
}

/** Barre horizontale simple et lisible. */
export function HBar({ label, value, max, color, right }: { label: string; value: number; max: number; color?: string; right?: string }) {
  return (
    <div>
      <div className="flex justify-between gap-2 text-sm">
        <span className="truncate font-bold">{label}</span>
        <span className="t-name shrink-0 font-black text-muted">{right ?? minutesLabel(value)}</span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full" style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: color ?? 'var(--accent)' }} />
      </div>
    </div>
  );
}
