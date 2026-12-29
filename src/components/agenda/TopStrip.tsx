import { useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { useUI } from '@/components/UIProvider';
import { completeTask } from '@/db/actions';
import { toast } from '@/lib/events';
import { fmt } from '@/lib/util';
import type { TopItem } from '@/domain/agendaTop';

function hint(it: TopItem): string | null {
  if (it.kind === 'late') return `depuis ${fmt(it.date, 'EEE d')}`;
  if (it.kind === 'due') return '⏰ aujourd’hui';
  if (it.kind === 'week') return `avant ${fmt(it.date, 'EEE d')}`;
  return null;
}

/** Une tâche « sans heure » : touche pour l'ouvrir, glisse-la dans l'agenda pour lui donner une heure. */
function TopChip({ it, slot, compact, tiny }: { it: TopItem; slot: string; compact?: boolean; tiny?: boolean }) {
  const { d } = useLife();
  const ui = useUI();
  const t = it.task;
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `top:${slot}:${t.id}`, data: { kind: 'task', task: t } });
  const color = d.categories.find((c) => c.id === t.categoryId)?.color ?? 'var(--no-cat)';
  const h = hint(it);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => ui.editTask(t)}
      title={`${t.title}${h ? ` · ${h}` : ''} — glisse-la dans l’agenda pour lui donner une heure`}
      className={clsx('flex min-w-0 cursor-pointer hold items-start gap-1 rounded-md px-1 py-0.5 font-medium leading-tight', tiny ? 'text-[10px]' : 'text-[12px]', isDragging && 'opacity-40')}
      style={{ background: `color-mix(in oklab, ${color} 16%, var(--card))`, color: 'var(--ink)' }}
    >
      {!tiny && <button
        aria-label={`Fait : ${t.title}`}
        className="mt-px grid h-4 w-4 shrink-0 place-items-center rounded-full border-2 bg-card"
        style={{ borderColor: color }}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={async (e) => { e.stopPropagation(); await completeTask(t.id); toast('Bravo, c’est fait ✓', 'good'); }}
      >
        <Check size={9} strokeWidth={4} className="opacity-0 hover:opacity-60" />
      </button>}
      <span className="min-w-0 flex-1 line-clamp-2 break-words">{t.title}</span>
      {h && !compact && <span className="shrink-0 text-[10px] font-semibold text-muted">{h}</span>}
    </div>
  );
}

const MAX_DAY = 3;
/** En vue jour il y a la place : on montre plus de tâches d'un coup. */
const MAX_DAY_WIDE = 10;
const MAX_WEEK = 6;
/** Sur téléphone, les heures doivent rester visibles : le reste se déplie avec « + n autres ». */
const MAX_WEEK_PHONE = 1;

/** Bande du haut : par jour, puis « cette semaine ». N'affiche rien s'il n'y a rien. */
export function TopStrip({ days, byDay, week, narrow, tiny, phone }: { days: string[]; byDay: Map<string, TopItem[]>; week: TopItem[]; narrow: boolean; tiny?: boolean; phone?: boolean }) {
  const [all, setAll] = useState(false);
  const maxWeek = phone ? MAX_WEEK_PHONE : MAX_WEEK;
  const hasDay = days.some((d) => (byDay.get(d)?.length ?? 0) > 0);
  if (!hasDay && !week.length) return null;
  const more = (n: number) => (
    <button className="w-full rounded-lg px-1 text-left text-[11px] font-black text-accent hover:bg-soft" onClick={() => setAll(true)}>+ {n} autre{n > 1 ? 's' : ''}</button>
  );
  return (
    <div className="border-t border-line bg-soft/40">
      {hasDay && (
        <div className="flex">
          <div className="w-10 shrink-0 pr-1 pt-1 text-right text-[10px] font-black uppercase leading-tight text-muted">sans<br />heure</div>
          {days.map((day) => {
            const list = byDay.get(day) ?? [];
            const shown = all ? list : list.slice(0, narrow || phone ? MAX_DAY : MAX_DAY_WIDE);
            return (
              <div key={day} className="min-w-0 flex-1 space-y-0.5 border-l border-line p-0.5">
                {shown.map((it) => <TopChip key={it.task.id} it={it} slot={day} compact={narrow} tiny={tiny} />)}
                {list.length > shown.length && more(list.length - shown.length)}
              </div>
            );
          })}
        </div>
      )}
      {week.length > 0 && (
        <div className={clsx('flex', hasDay && 'border-t border-dashed border-line')}>
          <div className="w-10 shrink-0 pr-1 pt-1 text-right text-[10px] font-black uppercase leading-tight text-muted">cette<br />sem.</div>
          <div className="min-w-0 flex-1 border-l border-line">
            {/* reste visible même quand la semaine défile sur le côté (téléphone) */}
            <div className="sticky left-10 grid max-w-[calc(100vw-5.5rem)] gap-0.5 p-0.5 sm:max-w-none sm:grid-cols-2 lg:grid-cols-3">
            {(all ? week : week.slice(0, maxWeek)).map((it) => <TopChip key={it.task.id} it={it} slot="week" />)}
            {!all && week.length > maxWeek && more(week.length - maxWeek)}
            </div>
          </div>
        </div>
      )}
      {all && <button className="w-full py-0.5 text-[11px] font-black text-muted hover:text-accent" onClick={() => setAll(false)}>Réduire</button>}
    </div>
  );
}
