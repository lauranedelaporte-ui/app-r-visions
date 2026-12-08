import { useDraggable, useDroppable } from '@dnd-kit/core';
import clsx from 'clsx';
import type { PlanBlock, TimeSession } from '@/db/types';
import { useLife } from '@/db/hooks';
import { blockCategory, sessionCategory, sessionLabel } from '@/domain/time';
import { dayKey, fmt, minutesLabel, parseDay } from '@/lib/util';
import { Lock } from 'lucide-react';
import { BlockDoneButton, useBlockDoneMinutes } from '@/components/BlockDone';

export const START_H = 6;
export const END_H = 24;
export const HOUR_PX = 52;
const SLOT_MIN = 30;

export type Lane = 'plan' | 'real';

interface Item {
  id: string;
  start: number; // minutes depuis minuit
  end: number;
}

/** Répartition des éléments qui se chevauchent en colonnes. */
function layout<T extends Item>(items: T[]): (T & { col: number; cols: number })[] {
  const sorted = [...items].sort((a, b) => a.start - b.start || b.end - a.end);
  const out: (T & { col: number; cols: number })[] = [];
  let group: (T & { col: number; cols: number })[] = [];
  let groupEnd = -1;
  const flush = () => {
    const cols = Math.max(1, ...group.map((g) => g.col + 1));
    for (const g of group) g.cols = cols;
    out.push(...group);
    group = [];
  };
  for (const it of sorted) {
    if (it.start >= groupEnd && group.length) flush();
    const used = new Set(group.filter((g) => g.end > it.start).map((g) => g.col));
    let col = 0;
    while (used.has(col)) col++;
    group.push({ ...it, col, cols: 1 });
    groupEnd = Math.max(groupEnd, it.end);
  }
  if (group.length) flush();
  return out;
}

const minOfDay = (iso: string, day: string) => {
  const d = new Date(iso);
  const base = parseDay(day).getTime();
  return Math.round((d.getTime() - base) / 60000);
};

function Slot({ id, top, onClick }: { id: string; top: number; onClick: () => void }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return <div ref={setNodeRef} onClick={onClick} className={clsx('absolute inset-x-0 cursor-cell border-t border-line/40', isOver && 'bg-accent/20')} style={{ top, height: (HOUR_PX * SLOT_MIN) / 60 }} />;
}

function BlockView({ b, day, onOpen }: { b: PlanBlock & { col: number; cols: number; s: number; e: number }; day: string; onOpen: (b: PlanBlock) => void }) {
  const { d, graph } = useLife();
  const draggable = b.source === 'local';
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: `block:${b.id}`, disabled: !draggable, data: { kind: 'block', block: b } });
  const cat = d.categories.find((c) => c.id === blockCategory(b, graph));
  const color = b.color ?? cat?.color ?? '#7c5cff';
  const task = b.taskId ? graph.taskById.get(b.taskId) : undefined;
  const doneMin = useBlockDoneMinutes(b);
  const top = ((Math.max(b.s, START_H * 60) - START_H * 60) / 60) * HOUR_PX;
  const h = Math.max(18, ((Math.min(b.e, END_H * 60) - Math.max(b.s, START_H * 60)) / 60) * HOUR_PX - 2);
  void day;
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => { e.stopPropagation(); onOpen(b); }}
      className={clsx('absolute z-10 cursor-pointer overflow-hidden rounded-xl border-l-4 px-1.5 py-1 text-[11px] leading-tight shadow-sm transition', isDragging && 'z-30 opacity-70 shadow-xl', b.source === 'google' && 'border-dashed')}
      style={{
        top, height: h, left: `calc(${(b.col / b.cols) * 100}% + 1px)`, width: `calc(${100 / b.cols}% - 2px)`,
        background: `color-mix(in oklab, ${color} 22%, var(--card))`, borderColor: color, color: 'var(--ink)',
        transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, touchAction: draggable ? 'none' : undefined,
      }}
      title={`${b.title} · ${fmt(b.start, 'HH:mm')}–${fmt(b.end, 'HH:mm')}`}
    >
      <div className="flex items-start gap-1">
        <div className={clsx('min-w-0 flex-1 truncate font-extrabold', (task?.status === 'done' || doneMin > 0) && 'line-through opacity-60')}>
          {b.fixed && <Lock size={9} className="mr-0.5 inline" />}
          {b.title}
        </div>
        {h > 22 && <BlockDoneButton block={b} size={16} />}
      </div>
      {h > 30 && <div className="opacity-70">{fmt(b.start, 'HH:mm')}–{fmt(b.end, 'HH:mm')}</div>}
    </div>
  );
}

function SessionView({ s, onOpen }: { s: TimeSession & { col: number; cols: number; s0: number; e0: number }; onOpen: (s: TimeSession) => void }) {
  const { d, graph } = useLife();
  const cat = d.categories.find((c) => c.id === sessionCategory(s, graph));
  const color = cat?.color ?? '#22c55e';
  const top = ((Math.max(s.s0, START_H * 60) - START_H * 60) / 60) * HOUR_PX;
  const h = Math.max(16, ((Math.min(s.e0, END_H * 60) - Math.max(s.s0, START_H * 60)) / 60) * HOUR_PX - 2);
  return (
    <div
      onClick={(e) => { e.stopPropagation(); onOpen(s); }}
      className="absolute z-10 cursor-pointer overflow-hidden rounded-xl px-1.5 py-1 text-[11px] font-bold leading-tight text-white shadow-sm"
      style={{ top, height: h, left: `calc(${(s.col / s.cols) * 100}% + 1px)`, width: `calc(${100 / s.cols}% - 2px)`, background: color }}
      title={`${sessionLabel(s, graph)} · ${minutesLabel(s.durationSec / 60)}`}
    >
      <div className="truncate">✓ {sessionLabel(s, graph)}</div>
      {h > 28 && <div className="opacity-80">{minutesLabel(s.durationSec / 60)}</div>}
    </div>
  );
}

export function DayColumn({ day, lane, blocks, sessions, onEmpty, onOpenBlock, onOpenSession }: {
  day: string; lane: Lane; blocks: PlanBlock[]; sessions: TimeSession[];
  onEmpty: (lane: Lane, day: string, minute: number) => void; onOpenBlock: (b: PlanBlock) => void; onOpenSession: (s: TimeSession) => void;
}) {
  const slots = [];
  for (let m = START_H * 60; m < END_H * 60; m += SLOT_MIN) {
    const top = ((m - START_H * 60) / 60) * HOUR_PX;
    slots.push(<Slot key={m} id={`${lane}|${day}|${m}`} top={top} onClick={() => onEmpty(lane, day, m)} />);
  }
  const now = new Date();
  const isToday = dayKey(now) === day;
  const nowTop = ((now.getHours() * 60 + now.getMinutes() - START_H * 60) / 60) * HOUR_PX;
  return (
    <div className={clsx('relative', lane === 'real' ? 'bg-good/[0.04]' : '')} style={{ height: (END_H - START_H) * HOUR_PX }}>
      {slots}
      {lane === 'plan' &&
        layout(blocks.map((b) => ({ id: b.id, start: minOfDay(b.start, day), end: minOfDay(b.end, day), b }))).map((x) => (
          <BlockView key={x.id} b={{ ...x.b, col: x.col, cols: x.cols, s: x.start, e: x.end }} day={day} onOpen={onOpenBlock} />
        ))}
      {lane === 'real' &&
        layout(sessions.map((s) => ({ id: s.id, start: minOfDay(s.start, day), end: minOfDay(s.end, day), s }))).map((x) => (
          <SessionView key={x.id} s={{ ...x.s, col: x.col, cols: x.cols, s0: x.start, e0: x.end }} onOpen={onOpenSession} />
        ))}
      {isToday && nowTop > 0 && <div className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-red-500" style={{ top: nowTop }}><div className="-mt-1 h-2.5 w-2.5 rounded-full bg-red-500" /></div>}
    </div>
  );
}

export function HourRuler() {
  const hours = [];
  for (let h = START_H; h < END_H; h++) hours.push(h);
  return (
    <div className="relative w-10 shrink-0" style={{ height: (END_H - START_H) * HOUR_PX }}>
      {hours.map((h) => (
        <div key={h} className="absolute right-1 -translate-y-2 text-[10px] font-bold text-muted" style={{ top: (h - START_H) * HOUR_PX }}>
          {h}h
        </div>
      ))}
    </div>
  );
}
