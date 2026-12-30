import { useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { Pause, Play, Square } from 'lucide-react';
import { useLife, useNow, useTimer } from '@/db/hooks';
import { discardTimer, pauseTimer, resumeTimer, startTimer, stopTimer } from '@/db/actions';
import { countdownLeft, workMs } from '@/domain/timer';
import { timerTitle } from '@/components/TimerPill';
import { TaskSelect } from '@/components/pickers';
import { PageHeader, ProgressRing } from '@/ui/kit';
import { dayKey, durationClock, sum } from '@/lib/util';

export const FOCUS_LABEL = 'Focus';

/** Focus 15 minutes : un compte à rebours tout simple. Le temps est noté dans le temps réel. */
export default function Focus() {
  const life = useLife();
  const t = useTimer();
  const now = useNow(250, t.status !== 'idle');
  const [minutes, setMinutes] = useState(15);
  const [taskId, setTaskId] = useState<string | undefined>();
  const left = countdownLeft(t, now);
  const active = left !== null;
  const other = t.status !== 'idle' && !active;
  const total = active ? t.targetMs! : minutes * 60000;
  const today = life.d.sessions.filter((s) => s.countdown && dayKey(new Date(s.start)) === dayKey());
  const mins = Math.round(sum(today, (s) => s.durationSec) / 60);
  return (
    <div className="mx-auto max-w-lg">
      <PageHeader title="Focus" subtitle="Une seule chose à la fois, sans pression." />
      <div className="card card-pad flex flex-col items-center text-center">
        <div className={clsx('focus-glow my-3', active && t.status === 'running' && 'focus-glow-on')}>
          <ProgressRing value={active ? 1 - left / total : 0} size={248} stroke={8}>
            <div>
              <div className="text-[56px] font-light leading-none tracking-tight tabular-nums" role="timer">{durationClock(active ? Math.ceil(left / 1000) * 1000 : total)}</div>
              <p className="mt-2 max-w-[170px] truncate text-[13.5px] text-muted">{active ? (t.status === 'paused' ? 'En pause' : t.taskId ? timerTitle(t, life) : 'En cours') : 'Quand tu veux'}</p>
            </div>
          </ProgressRing>
        </div>
        {other ? (
          <div className="mt-2">
            <p className="text-[14px] text-muted">Un chronomètre tourne déjà : {timerTitle(t, life)}.</p>
            <Link to="/chrono" className="btn-soft mt-3">Voir le chronomètre</Link>
          </div>
        ) : active ? (
          <div className="mt-2 flex items-center gap-3">
            {t.status === 'running'
              ? <button type="button" className="btn-soft" onClick={() => void pauseTimer()}><Pause size={16} /> Pause</button>
              : <button type="button" className="btn-primary" onClick={() => void resumeTimer()}><Play size={16} /> Reprendre</button>}
            <button type="button" className="btn-ghost" onClick={() => void (workMs(t) < 30000 ? discardTimer() : stopTimer())}><Square size={14} /> Arrêter</button>
          </div>
        ) : (
          <>
            <div className="mt-2 flex gap-2" role="group" aria-label="Durée">
              {[5, 15, 25, 45].map((m) => <button key={m} type="button" aria-pressed={minutes === m} onClick={() => setMinutes(m)} className={clsx('min-h-[40px] rounded-full px-3.5 text-[14px] tabular-nums transition-colors', minutes === m ? 'bg-accent text-[var(--accent-ink)]' : 'bg-soft')}>{m} min</button>)}
            </div>
            <div className="mt-4 w-full text-left"><span className="label">Sur quoi ? (facultatif)</span><div className="mt-1.5"><TaskSelect value={taskId} onChange={setTaskId} /></div></div>
            <button type="button" className="btn-primary mt-4 w-full" onClick={() => void startTimer({ targetMs: minutes * 60000, taskId, goalId: (taskId && life.graph.taskById.get(taskId)?.goalId) || undefined, label: taskId ? undefined : FOCUS_LABEL })}><Play size={16} /> Commencer</button>
          </>
        )}
        {mins > 0 && !active && <p className="mt-4 text-[13px] text-muted">Aujourd’hui : {mins} min de focus</p>}
      </div>
      <p className="mt-3 px-2 text-center text-[12.5px] text-muted">Le temps fait est noté dans ton temps réel. Si tu fermes l’app, le compte à rebours continue.</p>
    </div>
  );
}
