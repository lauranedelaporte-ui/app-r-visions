import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useLife, useTimer } from '@/db/hooks';
import { getTimer, pauseTimer, resumeTimer, startTimer, stopTimer } from '@/db/actions';
import { Card } from '@/ui/kit';
import { minutesLabel } from '@/lib/util';

/**
 * Lien profond pour Raccourcis iOS / widgets / favoris :
 *   #/go?action=start&task=<id>|goal=<id>|label=Texte&mode=pomodoro
 *   #/go?action=stop | pause | resume | toggle
 *   #/go?to=/agenda  (simple redirection)
 */
export default function Shortcut() {
  const [p] = useSearchParams();
  const { d, graph } = useLife();
  const timer = useTimer();
  const nav = useNavigate();
  const [msg, setMsg] = useState('');
  const done = useRef(false);

  useEffect(() => {
    if (done.current) return;
    done.current = true;
    (async () => {
      const action = p.get('action');
      const to = p.get('to');
      if (to && !action) return nav(to, { replace: true });
      const t = await getTimer();
      const goAction = action === 'toggle' ? (t.status === 'idle' ? 'start' : 'stop') : action;
      if (goAction === 'start') {
        const taskId = p.get('task') ?? undefined;
        const goalId = p.get('goal') ?? (taskId ? graph.taskById.get(taskId)?.goalId ?? undefined : undefined);
        const label = p.get('label') ?? undefined;
        if (t.status !== 'idle') await stopTimer();
        await startTimer({ taskId, goalId, label, mode: p.get('mode') === 'pomodoro' ? 'pomodoro' : 'free' });
        setMsg(`▶️ Chronomètre lancé${taskId ? ` : ${graph.taskById.get(taskId)?.title ?? ''}` : label ? ` : ${label}` : ''}`);
      } else if (goAction === 'stop') {
        const s = await stopTimer();
        setMsg(s ? `⏹️ Session enregistrée : ${minutesLabel(s.durationSec / 60)}` : 'Aucune session en cours.');
      } else if (goAction === 'pause') {
        await pauseTimer();
        setMsg('⏸️ En pause');
      } else if (goAction === 'resume') {
        await resumeTimer();
        setMsg('▶️ Reprise');
      } else setMsg('Action inconnue.');
      if (to) setTimeout(() => nav(to, { replace: true }), 800);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const base = `${location.origin}${location.pathname}#/go`;
  return (
    <div className="mx-auto max-w-lg space-y-4">
      <Card className="text-center">
        <div className="text-4xl">⚡</div>
        <div className="t-title mt-2 text-lg font-black">{msg || '…'}</div>
        <div className="mt-1 text-sm text-muted">État actuel : {timer.status === 'running' ? 'en cours' : timer.status === 'paused' ? 'en pause' : 'arrêté'}</div>
        <Link to="/chrono" className="btn-primary mt-4">Ouvrir le chronomètre</Link>
      </Card>
      <Card>
        <div className="t-name font-black">Liens pour Raccourcis iOS</div>
        <p className="mt-1 text-sm text-muted">Dans l’app Raccourcis : action « Ouvrir les URL » avec l’un de ces liens (l’app doit être installée ou ouverte dans Safari).</p>
        <div className="mt-2 space-y-1 break-all font-mono text-[11px]">
          <div>{base}?action=toggle</div>
          <div>{base}?action=start&amp;label=Révisions</div>
          <div>{base}?action=stop</div>
          {d.tasks.filter((t) => t.status !== 'done' && !t.suggested).slice(0, 3).map((t) => <div key={t.id}>{base}?action=start&amp;task={t.id} <span className="font-sans text-muted">({t.title})</span></div>)}
        </div>
      </Card>
    </div>
  );
}
