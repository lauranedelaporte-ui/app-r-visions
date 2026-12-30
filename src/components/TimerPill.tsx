import { Link, useLocation } from 'react-router-dom';
import { Pause, Play, Square } from 'lucide-react';
import { useLife, useNow, useTimer } from '@/db/hooks';
import { countdownLeft, pomodoroView, workMs } from '@/domain/timer';
import { durationClock } from '@/lib/util';
import { pauseTimer, resumeTimer } from '@/db/actions';
import { useUI } from './UIProvider';

export function timerTitle(t: ReturnType<typeof useTimer>, life: ReturnType<typeof useLife>): string {
  if (t.taskId) return life.graph.taskById.get(t.taskId)?.title ?? 'Tâche';
  if (t.goalId) return life.graph.goalById.get(t.goalId)?.title ?? 'Objectif';
  if (t.habitId) return life.d.habits.find((h) => h.id === t.habitId)?.title ?? 'Habitude';
  return t.label || 'Session libre';
}

/** Chronomètre flottant, accessible depuis toutes les pages. */
export default function TimerPill() {
  const t = useTimer();
  const life = useLife();
  const loc = useLocation();
  const now = useNow(1000, t.status !== 'idle');
  const ui = useUI();
  if (t.status === 'idle' || loc.pathname === '/chrono' || (t.targetMs && loc.pathname === '/focus')) return null;
  const left = countdownLeft(t, now);
  const pv = pomodoroView(t, life.d.settings.pomodoro, now);
  const display = left !== null ? durationClock(Math.ceil(left / 1000) * 1000) : pv ? durationClock(Math.max(0, pv.remainingMs)) : durationClock(workMs(t, now));
  return (
    <div className="anim-slide-up fixed bottom-24 left-1/2 z-40 w-[min(92vw,420px)] -translate-x-1/2 lg:bottom-6 lg:left-auto lg:right-6 lg:translate-x-0">
      <div className="flex items-center gap-3 rounded-3xl bg-ink py-2 pl-4 pr-2 text-bg shadow-2xl">
        <span className={t.status === 'running' ? 'h-2.5 w-2.5 animate-pulse rounded-full bg-red-400' : 'h-2.5 w-2.5 rounded-full bg-yellow-300'} />
        <Link to={t.targetMs ? '/focus' : '/chrono'} className="min-w-0 flex-1">
          <div className="truncate text-xs font-bold opacity-70">
            {pv ? (pv.phase === 'work' ? 'Focus · ' : 'Pause · ') : ''}
            {timerTitle(t, life)}
          </div>
          <div className="font-mono text-lg font-black tabular-nums leading-tight">{display}</div>
        </Link>
        {t.status === 'running' ? (
          <button className="grid h-10 w-10 place-items-center rounded-2xl bg-bg/15" onClick={() => pauseTimer()} aria-label="Pause">
            <Pause size={18} />
          </button>
        ) : (
          <button className="grid h-10 w-10 place-items-center rounded-2xl bg-bg/15" onClick={() => resumeTimer()} aria-label="Reprendre">
            <Play size={18} />
          </button>
        )}
        <button className="grid h-10 w-10 place-items-center rounded-2xl bg-red-500 text-white" onClick={() => ui.stopAndAssign()} aria-label="Terminer">
          <Square size={16} className="fill-white" />
        </button>
      </div>
    </div>
  );
}
