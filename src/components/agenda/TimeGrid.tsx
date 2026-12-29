import { createContext, useContext, useState } from 'react';
import { useDraggable } from '@dnd-kit/core';
import clsx from 'clsx';
import type { PlanBlock, TimeSession } from '@/db/types';
import { useLife } from '@/db/hooks';
import { blockCategory, sessionCategory, sessionLabel } from '@/domain/time';
import { dayKey, fmt, minutesLabel, parseDay } from '@/lib/util';
import { Lock } from 'lucide-react';
import { BlockDoneButton, useBlockDone } from '@/components/BlockDone';
import { updateBlock } from '@/db/actions';
import { resizedDuration } from '@/domain/agendaMove';
import { useGhost, type Lane } from './drag';

/** Toute la journée, comme Google Agenda (l'affichage s'ouvre à l'heure actuelle). */
export const START_H = 0;
export const END_H = 24;
export const HOUR_PX = 52;
/** Hauteur d'une heure en pixels (zoom de l'agenda). */
export const HourPx = createContext(HOUR_PX);
/** Colonnes très étroites (semaine entière sur téléphone) : texte réduit, sans case à cocher. */
export const Tiny = createContext(false);
const SLOT_MIN = 15;
const hm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;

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

function Slot({ top, onClick, line }: { top: number; onClick: () => void; line: 'hour' | 'half' | 'none' }) {
  const HOUR = useContext(HourPx);
  // seulement les heures bien marquées, les demi-heures à peine : moins de traits, plus lisible
  return <div onClick={onClick} className={clsx('absolute inset-x-0 cursor-cell', line === 'hour' && 'border-t border-line/70', line === 'half' && 'border-t border-dotted border-line/30')} style={{ top, height: (HOUR * SLOT_MIN) / 60 }} />;
}

/** Un créneau de 4 h ou plus (école, travail…) sert de fond : il ne rétrécit plus tout le reste de la journée. */
export const BG_MIN = 240;

function BlockView({ b, day, onOpen, bg, inset = 0 }: { b: PlanBlock & { col: number; cols: number; s: number; e: number }; day: string; onOpen: (b: PlanBlock) => void; bg?: boolean; inset?: number }) {
  const { d, graph } = useLife();
  const draggable = b.source === 'local';
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `block:${b.id}`, disabled: !draggable, data: { kind: 'block', block: b } });
  const cat = d.categories.find((c) => c.id === blockCategory(b, graph));
  const color = b.color ?? cat?.color ?? 'var(--no-cat)';
  const { min: doneMin, done: isDone } = useBlockDone(b);
  const HOUR = useContext(HourPx);
  const top = ((Math.max(b.s, START_H * 60) - START_H * 60) / 60) * HOUR;
  const h = Math.max(18, ((Math.min(b.e, END_H * 60) - Math.max(b.s, START_H * 60)) / 60) * HOUR - 2);
  void day;
  const tiny = useContext(Tiny);
  // étirer le bas du créneau à la souris pour changer sa durée
  const [stretch, setStretch] = useState<number | null>(null);
  const shownH = stretch === null ? h : Math.max(18, (stretch / 60) * HOUR - 2);
  const resize = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = e.currentTarget;
    const y0 = e.clientY;
    const dur = b.e - b.s;
    let next = dur;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setStretch((next = resizedDuration(b.s, dur, ((ev.clientY - y0) / HOUR) * 60)));
    const end = async (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
      if (ev.type === 'pointerup' && next !== dur) await updateBlock(b.id, { end: new Date(new Date(b.start).getTime() + next * 60000).toISOString() });
      setStretch(null);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  };
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => { e.stopPropagation(); onOpen(b); }}
      className={clsx('hold group absolute cursor-pointer overflow-hidden rounded-lg leading-snug transition-opacity', tiny ? 'px-1 py-px text-[10px] leading-[1.15]' : clsx('border-l-[3px] px-1.5 py-0.5', HOUR >= 70 ? 'text-[13px]' : 'text-[12px]'), bg ? 'z-[5]' : 'z-10', isDragging && 'opacity-35')}
      style={{
        top, height: shownH, left: `calc(${(b.col / b.cols) * 100}% + ${(tiny ? inset / 3 : inset) + 1}px)`, width: `calc(${100 / b.cols}% - ${(tiny ? inset / 3 : inset) + 2}px)`,
        background: `color-mix(in oklab, ${color} ${bg ? 14 : b.source === 'google' ? 24 : 32}%, var(--surface))`, borderColor: color, color: 'var(--ink)', boxShadow: '0 0 0 1px var(--surface)',
      }}
      title={`${b.title} · ${fmt(b.start, 'HH:mm')}–${fmt(b.end, 'HH:mm')}`}
    >
      <div className="flex items-start gap-1">
        <div className={clsx('min-w-0 flex-1 font-medium', tiny ? 'overflow-hidden break-words' : h < 30 ? 'truncate' : h < 54 ? 'line-clamp-2' : 'line-clamp-4', isDone && 'line-through opacity-60')}>
          {b.fixed && !tiny && <Lock size={9} className="mr-0.5 inline opacity-60" />}
          {b.title}
          {h < 54 && !tiny && <span className="ml-1 font-normal opacity-60">{fmt(b.start, 'HH:mm')}</span>}
        </div>
        {h > 22 && !tiny && <BlockDoneButton block={b} size={HOUR >= 70 ? 22 : 16} />}
      </div>
      {h >= 54 && !tiny && <div className="text-[11px] font-normal opacity-60">{fmt(b.start, 'HH:mm')}–{stretch === null ? fmt(b.end, 'HH:mm') : hm(b.s + stretch)}{doneMin > 0 && <span className="font-medium text-good"> · fait</span>}</div>}
      {draggable && (
        <div className="absolute inset-x-0 bottom-0 hidden h-1.5 cursor-ns-resize opacity-0 group-hover:opacity-100 [@media(hover:hover)_and_(pointer:fine)]:block" onPointerDown={resize} onMouseDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()} title="Étirer pour changer la durée">
          <div className="mx-auto mt-0.5 h-[3px] w-6 rounded-full bg-ink/40" />
        </div>
      )}
    </div>
  );
}

/** Aperçu à l'endroit où l'élément tenu va se poser, avec sa future heure. */
function GhostView({ lane, day }: { lane: Lane; day: string }) {
  const g = useGhost();
  const HOUR = useContext(HourPx);
  const tiny = useContext(Tiny);
  if (!g || g.lane !== lane || g.day !== day) return null;
  return (
    <div className={clsx('pointer-events-none absolute inset-x-0.5 z-30 overflow-hidden rounded-lg border-2 px-1.5 py-0.5 shadow-xl', tiny ? 'text-[10px] leading-tight' : 'text-[13px] leading-snug')}
      style={{ top: ((g.start - START_H * 60) / 60) * HOUR, height: Math.max(24, (g.dur / 60) * HOUR - 2), background: `color-mix(in oklab, ${g.color} 45%, var(--surface))`, borderColor: g.color }}>
      <div className="font-medium tabular-nums">{hm(g.start)}{!tiny && `–${hm(g.start + g.dur)}`}</div>
      <div className="truncate">{g.title}</div>
    </div>
  );
}

function SessionView({ s, onOpen }: { s: TimeSession & { col: number; cols: number; s0: number; e0: number }; onOpen: (s: TimeSession) => void }) {
  const { d, graph } = useLife();
  const HOUR = useContext(HourPx);
  // glisser une séance réelle pour la décaler (sur téléphone : appui long puis glisse)
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `session:${s.id}`, data: { kind: 'session', session: s } });
  const cat = d.categories.find((c) => c.id === sessionCategory(s, graph));
  const color = cat?.color ?? '#22c55e';
  const top = ((Math.max(s.s0, START_H * 60) - START_H * 60) / 60) * HOUR;
  const h = Math.max(16, ((Math.min(s.e0, END_H * 60) - Math.max(s.s0, START_H * 60)) / 60) * HOUR - 2);
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => { e.stopPropagation(); onOpen(s); }}
      className={clsx('hold absolute z-10 cursor-grab overflow-hidden rounded-lg px-1.5 py-1 font-medium leading-tight text-white', HOUR >= 70 ? 'text-[13px]' : 'text-[11px]', isDragging && 'opacity-35')}
      style={{
        top, height: h, left: `calc(${(s.col / s.cols) * 100}% + 1px)`, width: `calc(${100 / s.cols}% - 2px)`, background: color,
      }}
      title={`${sessionLabel(s, graph)} · ${minutesLabel(s.durationSec / 60)}`}
    >
      <div className={h < 40 ? 'truncate' : 'line-clamp-3'}>✓ {sessionLabel(s, graph)}</div>
      {h > 28 && <div className="opacity-80">{fmt(s.start, 'HH:mm')}–{fmt(s.end, 'HH:mm')} · {minutesLabel(s.durationSec / 60)}</div>}
    </div>
  );
}

export function DayColumn({ day, lane, blocks, sessions, onEmpty, onOpenBlock, onOpenSession }: {
  day: string; lane: Lane; blocks: PlanBlock[]; sessions: TimeSession[];
  onEmpty: (lane: Lane, day: string, minute: number) => void; onOpenBlock: (b: PlanBlock) => void; onOpenSession: (s: TimeSession) => void;
}) {
  const HOUR = useContext(HourPx);
  const slots = [];
  for (let m = START_H * 60; m < END_H * 60; m += SLOT_MIN) {
    const top = ((m - START_H * 60) / 60) * HOUR;
    slots.push(<Slot key={m} top={top} line={m % 60 === 0 ? 'hour' : m % 30 === 0 && HOUR >= 70 ? 'half' : 'none'} onClick={() => onEmpty(lane, day, m)} />);
  }
  const now = new Date();
  const isToday = dayKey(now) === day;
  const nowTop = ((now.getHours() * 60 + now.getMinutes() - START_H * 60) / 60) * HOUR;
  return (
    <div data-agenda-col={`${lane}|${day}`} className={clsx('relative', lane === 'real' ? 'bg-good/[0.04]' : '')} style={{ height: (END_H - START_H) * HOUR }}>
      {slots}
      {lane === 'plan' && (() => {
        const items = blocks.map((b) => ({ id: b.id, start: minOfDay(b.start, day), end: minOfDay(b.end, day), b }));
        const isBg = (x: { start: number; end: number }) => x.end - x.start >= BG_MIN;
        const bgs = items.filter(isBg);
        const fg = items.filter((x) => !isBg(x));
        // les créneaux posés sur un fond sont un peu décalés pour laisser voir sa couleur
        const over = (x: { start: number; end: number }) => bgs.some((g) => g.start < x.end && x.start < g.end);
        return (
          <>
            {layout(bgs).map((x) => <BlockView key={x.id} bg b={{ ...x.b, col: x.col, cols: x.cols, s: x.start, e: x.end }} day={day} onOpen={onOpenBlock} />)}
            {layout(fg).map((x) => <BlockView key={x.id} inset={over(x) ? 14 : 0} b={{ ...x.b, col: x.col, cols: x.cols, s: x.start, e: x.end }} day={day} onOpen={onOpenBlock} />)}
          </>
        );
      })()}
      {lane === 'real' &&
        layout(sessions.map((s) => ({ id: s.id, start: minOfDay(s.start, day), end: minOfDay(s.end, day), s }))).map((x) => (
          <SessionView key={x.id} s={{ ...x.s, col: x.col, cols: x.cols, s0: x.start, e0: x.end }} onOpen={onOpenSession} />
        ))}
      <GhostView lane={lane} day={day} />
      {isToday && nowTop > 0 && <div className="pointer-events-none absolute inset-x-0 z-20 h-0.5 bg-bad" style={{ top: nowTop }}><div className="-ml-1 -mt-[5px] h-3 w-3 -translate-y-px rounded-full bg-bad" /></div>}
    </div>
  );
}

export function HourRuler() {
  const HOUR_PX = useContext(HourPx);
  const hours = [];
  for (let h = START_H + 1; h < END_H; h++) hours.push(h);
  return (
    <div className="relative w-10 shrink-0" style={{ height: (END_H - START_H) * HOUR_PX }}>
      {hours.map((h) => (
        <div key={h} className={clsx('absolute right-1 -translate-y-2 font-semibold tabular-nums text-muted', HOUR_PX >= 70 ? 'text-xs' : 'text-[11px]')} style={{ top: (h - START_H) * HOUR_PX }}>
          {String(h).padStart(2, '0')}:00
        </div>
      ))}
    </div>
  );
}
