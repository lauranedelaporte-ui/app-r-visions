import { useMemo, useState } from 'react';
import clsx from 'clsx';
import { addMonths, getDay, startOfMonth } from 'date-fns';
import { Check, ChevronLeft, ChevronRight, Minus, Pencil, Plus } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Habit } from '@/db/types';
import { logHabit, saveHabit, unlogHabit } from '@/db/actions';
import { FREQ_LABEL, habitStats, habitTotal, PERIOD_WORD, RHYTHMS } from '@/domain/habits';
import { Modal, Segmented } from '@/ui/kit';
import { Heatmap } from '@/components/charts';
import { habitColor, habitCount } from '@/components/HabitTile';
import { dayKey, fmt, minutesLabel, pct } from '@/lib/util';

/** Le détail d'une habitude : série, record, total et calendrier du mois. */
export default function HabitDetail({ h, restDays, onEdit, onClose }: { h: Habit; restDays: Set<string>; onEdit: () => void; onClose: () => void }) {
  const { d } = useLife();
  const [month, setMonth] = useState(() => startOfMonth(new Date()));
  const [history, setHistory] = useState(false);
  const today = dayKey();
  const st = habitStats(h, d.habitLogs, restDays);
  const values = useMemo(() => new Map(d.habitLogs.filter((l) => l.habitId === h.id).map((l) => [l.date, h.targetMinutes ? l.minutes ?? 0 : l.count])), [d.habitLogs, h]);
  const total = habitTotal(h, d.habitLogs);
  const [w1, w2] = PERIOD_WORD[h.frequency];
  const key = dayKey(month).slice(0, 7);
  const n = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  // Un jour est plein quand la cible du jour est atteinte ; pour une habitude à la semaine ou au mois, dès une fois.
  const goal = h.frequency === 'daily' ? st.target : 1;
  const lastLog = [...values.keys()].filter((k) => k <= today).sort().pop();
  const count = (x: number, one: string, many: string) => <>{x} <small>{x > 1 ? many : one}</small></>;
  const stats = [
    { label: 'Série en cours', value: count(st.current, w1, w2) },
    { label: 'Plus longue', value: count(st.best, w1, w2) },
    { label: 'Total', value: h.targetMinutes ? minutesLabel(total) : count(total, 'fois', 'fois') },
  ];
  return (
    <Modal open onClose={onClose} title="Mon habitude" footer={<button type="button" className="btn-soft" onClick={onEdit}><Pencil size={15} /> Modifier</button>}>
      <div style={{ '--hc': habitColor(h) } as React.CSSProperties}>
        <div className="text-center">
          <div className="text-[38px] leading-none">{h.emoji || '🔁'}</div>
          <h3 className="mt-2 text-[19px] font-medium leading-tight">{h.title}</h3>
          <p className="mt-1 text-[13px] text-muted">{h.targetMinutes ? minutesLabel(h.targetMinutes) : `${h.targetCount} fois`} {FREQ_LABEL[h.frequency]}{h.essential ? ' · essentielle' : ''}</p>
          {h.minimalVersion && <p className="mt-0.5 text-[13px] text-muted">Version minimale : {h.minimalVersion}</p>}
        </div>

        <div className="mt-3 text-center"><Segmented value={h.frequency} onChange={(frequency) => void saveHabit({ id: h.id, title: h.title, frequency })} options={RHYTHMS} /></div>

        <div className="mt-4 flex items-center justify-center gap-4">
          <button type="button" className="habit-step" aria-label="Retirer" disabled={!st.amountNow} onClick={() => lastLog && unlogHabit(h.id, lastLog)}><Minus size={16} /></button>
          <span className="min-w-20 text-center text-[17px] tabular-nums">{habitCount(h, st.amountNow, st.target)}</span>
          <button type="button" className="habit-step" aria-label="Ajouter" disabled={h.frequency === 'daily' && st.target === 1 && st.doneNow} onClick={() => logHabit(h.id, today, h.targetMinutes ? { minutes: Math.min(15, st.target - st.amountNow) > 0 ? Math.min(15, st.target - st.amountNow) : 15 } : {})}><Plus size={16} /></button>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-2">
          {stats.map((s) => <div key={s.label} className="habit-stat"><dt>{s.label}</dt><dd>{s.value}</dd></div>)}
        </dl>

        <div className="mt-5 flex items-center justify-between">
          <button type="button" className="grid h-10 w-10 place-items-center rounded-full hover:bg-soft" onClick={() => setMonth(addMonths(month, -1))} aria-label="Mois précédent"><ChevronLeft size={17} /></button>
          <span className="text-[15px] font-medium first-letter:uppercase">{fmt(month, 'MMMM yyyy')}</span>
          <button type="button" className="grid h-10 w-10 place-items-center rounded-full hover:bg-soft disabled:opacity-30" disabled={key >= today.slice(0, 7)} onClick={() => setMonth(addMonths(month, 1))} aria-label="Mois suivant"><ChevronRight size={17} /></button>
        </div>
        <div className="mt-1 grid grid-cols-7 justify-items-center gap-y-1.5">
          {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x, i) => <span key={i} className="pb-0.5 text-[11px] text-muted">{x}</span>)}
          {Array.from({ length: n }, (_, i) => {
            const k = `${key}-${String(i + 1).padStart(2, '0')}`;
            const amount = values.get(k) ?? 0;
            const done = amount >= goal;
            const rest = restDays.has(k);
            return (
              <button key={k} type="button" disabled={k > today} aria-pressed={done} style={i ? undefined : { gridColumnStart: ((getDay(month) + 6) % 7) + 1 }}
                aria-label={`${fmt(k, 'd MMMM')} : ${done ? 'fait' : amount ? 'commencé' : rest ? 'repos' : 'pas noté'}`}
                onClick={() => (done ? unlogHabit(h.id, k) : logHabit(h.id, k, h.targetMinutes ? { minutes: st.target - amount } : {}))}
                className={clsx('habit-day', done ? 'habit-day-done' : amount > 0 && 'habit-day-part', k === today && 'habit-day-today')}>
                {done ? <Check size={15} strokeWidth={2.4} /> : rest ? '🛌' : i + 1}
              </button>
            );
          })}
        </div>
        <p className="mt-3 text-center text-[12.5px] text-muted">Touche un jour pour le cocher ou le décocher.</p>

        <button type="button" className="mt-3 text-[13px] font-medium text-accent" onClick={() => setHistory(!history)} aria-expanded={history}>{history ? 'Masquer l’historique' : 'Voir l’historique'}</button>
        {history && (
          <div className="mt-2">
            <p className="mb-2 text-[12.5px] text-muted">{pct(st.rate)} sur les 12 {w2} d’avant</p>
            <Heatmap values={values} weeks={20} color={habitColor(h)} unit={h.targetMinutes ? 'min' : 'count'} />
          </div>
        )}
      </div>
    </Modal>
  );
}
