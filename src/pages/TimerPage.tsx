import { useState } from 'react';
import { Pause, Play, Square, SkipForward, Plus, Download, X } from 'lucide-react';
import clsx from 'clsx';
import { useLife, useNow, useTimer } from '@/db/hooks';
import { Card, Field, PageHeader, ProgressRing, Section, Segmented } from '@/ui/kit';
import { CategorySelect, GoalSelect, TaskSelect } from '@/components/pickers';
import { useUI } from '@/components/UIProvider';
import { discardTimer, pauseTimer, resumeTimer, saveSettings, setTimerLink, skipBreak } from '@/db/actions';
import { pomodoroView, workMs } from '@/domain/timer';
import { durationClock, dayKey, fmt, minutesLabel, sum } from '@/lib/util';
import { timerTitle } from '@/components/TimerPill';
import { SessionDialog, type SessionDraft } from '@/components/agenda/dialogs';
import { sessionLabel, sessionCategory } from '@/domain/time';
import { breadcrumb, sessionGoalId } from '@/domain/tree';
import { exportSessionsCSV, exportSessionsJSON } from '@/lib/export';
import { weekRange, inRange } from '@/domain/periods';
import { ask } from '@/lib/dialog';

export default function TimerPage() {
  const life = useLife();
  const { d, graph } = life;
  const t = useTimer();
  const ui = useUI();
  const now = useNow(250, t.status !== 'idle');
  const [mode, setMode] = useState<'free' | 'pomodoro'>(t.mode);
  const [link, setLink] = useState<{ taskId?: string; goalId?: string; categoryId?: string; label?: string; habitId?: string }>({});
  const [draft, setDraft] = useState<SessionDraft | null>(null);
  const [filter, setFilter] = useState<'today' | 'week' | 'all'>('week');
  const pv = pomodoroView(t, d.settings.pomodoro, now);
  const elapsed = workMs(t, now);
  const running = t.status !== 'idle';
  const pc = d.settings.pomodoro;

  const sessions = [...d.sessions]
    .filter((s) => (filter === 'today' ? dayKey(new Date(s.start)) === dayKey() : filter === 'week' ? inRange(s.start, weekRange()) : true))
    .sort((a, b) => b.start.localeCompare(a.start));
  const total = sum(sessions, (s) => s.durationSec / 60);
  const ringValue = pv ? 1 - Math.max(0, pv.remainingMs) / pv.lengthMs : (elapsed / 60000 % 60) / 60;
  const path = running ? breadcrumb(graph, t.goalId ?? (t.taskId ? graph.taskById.get(t.taskId)?.goalId : undefined)) : [];

  return (
    <div>
      <PageHeader title="Chronomètre" emoji="⏱️" subtitle="Le temps réel, associé automatiquement à la tâche, au projet et à l’objectif final." />
      <div className="grid gap-5 lg:grid-cols-[1fr_1.1fr]">
        <Card className="flex flex-col items-center gap-5 py-8 text-center">
          {!running && <Segmented value={mode} onChange={setMode} options={[{ value: 'free', label: '⏱️ Libre' }, { value: 'pomodoro', label: '🍅 Focus (Pomodoro)' }]} />}
          <ProgressRing value={ringValue} size={240} stroke={16} color={pv && pv.phase !== 'work' ? 'var(--good)' : undefined}>
            <div>
              <div className="t-cap text-xs font-black uppercase tracking-widest text-muted">
                {!running ? 'Prête ?' : pv ? (pv.phase === 'work' ? `Focus · ${t.completedPomodoros + 1}` : pv.phase === 'long' ? 'Grande pause' : 'Pause') : t.status === 'paused' ? 'En pause' : 'En cours'}
              </div>
              <div className="font-mono text-5xl font-black tabular-nums">{pv ? durationClock(Math.max(0, pv.remainingMs)) : durationClock(elapsed)}</div>
              {pv && <div className="text-sm font-bold text-muted">Total : {durationClock(elapsed)}</div>}
            </div>
          </ProgressRing>
          {running && (
            <div className="max-w-sm">
              <div className="t-title text-lg font-black">{timerTitle(t, life)}</div>
              {path.length > 0 && <div className="text-xs font-semibold text-muted">{path.map((g) => g.title).join(' › ')}</div>}
            </div>
          )}
          <div className="flex items-center gap-3">
            {!running && (
              <button className="btn-primary px-8 py-4 text-lg" onClick={() => ui.start({ ...link, mode })}>
                <Play size={22} className="fill-white" /> Démarrer
              </button>
            )}
            {running && t.status === 'running' && (
              <button className="btn-soft px-6 py-3.5" onClick={() => pauseTimer()}><Pause size={20} /> Pause</button>
            )}
            {running && t.status === 'paused' && (
              <button className="btn-primary px-6 py-3.5" onClick={() => resumeTimer()}><Play size={20} className="fill-white" /> {pv && pv.phase !== 'work' ? 'Nouveau focus' : 'Reprendre'}</button>
            )}
            {running && pv && pv.phase !== 'work' && t.status === 'running' && (
              <button className="btn-soft px-4 py-3.5" onClick={() => skipBreak()} title="Passer la pause"><SkipForward size={20} /></button>
            )}
            {running && (
              <button className="btn-danger px-6 py-3.5" onClick={() => ui.stopAndAssign()}><Square size={18} className="fill-white" /> TERMINER</button>
            )}
          </div>
          {running && <button className="btn-ghost btn-sm" onClick={async () => { if (await ask('Annuler cette session sans l’enregistrer ?', { ok: 'Annuler la session', cancel: 'Continuer', danger: true })) await discardTimer(); }}><X size={14} /> Annuler sans enregistrer</button>}
          <p className="max-w-sm text-xs text-muted">Le chronomètre repose sur des horodatages enregistrés : tu peux fermer l’app ou verrouiller ton iPhone, le temps sera juste à la réouverture.</p>
        </Card>

        <div className="space-y-5">
          <Card>
            <Section title={running ? 'Session associée à…' : 'Associer la session à…'}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Tâche">
                  <TaskSelect value={running ? t.taskId : link.taskId} onChange={(taskId) => {
                    const goalId = taskId ? graph.taskById.get(taskId)?.goalId ?? undefined : undefined;
                    if (running) setTimerLink({ taskId, goalId: goalId ?? t.goalId }); else setLink({ ...link, taskId, goalId: goalId ?? link.goalId });
                  }} />
                </Field>
                <Field label="Objectif">
                  <GoalSelect value={running ? t.goalId : link.goalId} onChange={(goalId) => (running ? setTimerLink({ goalId }) : setLink({ ...link, goalId }))} />
                </Field>
                <Field label="Habitude">
                  <select className="input" value={(running ? t.habitId : link.habitId) ?? ''} onChange={(e) => (running ? setTimerLink({ habitId: e.target.value || undefined }) : setLink({ ...link, habitId: e.target.value || undefined }))}>
                    <option value="">—</option>
                    {d.habits.filter((h) => !h.archived).map((h) => <option key={h.id} value={h.id}>{h.emoji} {h.title}</option>)}
                  </select>
                </Field>
                <Field label="Catégorie">
                  <CategorySelect value={running ? t.categoryId : link.categoryId} onChange={(categoryId) => (running ? setTimerLink({ categoryId }) : setLink({ ...link, categoryId }))} />
                </Field>
                <Field label="Ou texte libre" className="sm:col-span-2">
                  <input className="input" value={(running ? t.label : link.label) ?? ''} onChange={(e) => (running ? setTimerLink({ label: e.target.value }) : setLink({ ...link, label: e.target.value }))} placeholder="Ex. Cuisine, appel administratif…" />
                </Field>
              </div>
              {!running && <p className="text-xs text-muted">Tu peux aussi démarrer sans rien choisir : on te demandera ce que tu as fait à la fin.</p>}
            </Section>
          </Card>
          {(mode === 'pomodoro' || t.mode === 'pomodoro') && (
            <Card>
              <Section title="🍅 Réglages du focus">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Field label="Focus (min)"><input type="number" min={5} className="input" value={pc.workMin} onChange={(e) => saveSettings({ pomodoro: { ...pc, workMin: Number(e.target.value) || 25 } })} /></Field>
                  <Field label="Pause (min)"><input type="number" min={1} className="input" value={pc.breakMin} onChange={(e) => saveSettings({ pomodoro: { ...pc, breakMin: Number(e.target.value) || 5 } })} /></Field>
                  <Field label="Grande pause"><input type="number" min={5} className="input" value={pc.longBreakMin} onChange={(e) => saveSettings({ pomodoro: { ...pc, longBreakMin: Number(e.target.value) || 15 } })} /></Field>
                  <Field label="Cycles"><input type="number" min={2} className="input" value={pc.cyclesBeforeLong} onChange={(e) => saveSettings({ pomodoro: { ...pc, cyclesBeforeLong: Number(e.target.value) || 4 } })} /></Field>
                </div>
              </Section>
            </Card>
          )}
        </div>
      </div>

      <Card className="mt-5">
        <Section
          title={`📜 Historique · ${minutesLabel(total)}`}
          action={
            <div className="flex flex-wrap gap-1">
              <button className="btn-soft btn-sm" onClick={() => setDraft({ start: new Date(Date.now() - 3600000).toISOString(), end: new Date().toISOString() })}><Plus size={14} /> Session oubliée</button>
              <button className="btn-ghost btn-sm" onClick={() => exportSessionsCSV(d, graph)}><Download size={14} /> CSV</button>
              <button className="btn-ghost btn-sm" onClick={() => exportSessionsJSON(d, graph)}><Download size={14} /> JSON</button>
            </div>
          }
        >
          <Segmented value={filter} onChange={setFilter} options={[{ value: 'today', label: 'Aujourd’hui' }, { value: 'week', label: 'Semaine' }, { value: 'all', label: 'Tout' }]} />
          <div className="divide-y divide-line">
            {sessions.slice(0, 200).map((s) => {
              const cat = d.categories.find((c) => c.id === sessionCategory(s, graph));
              const chain = breadcrumb(graph, sessionGoalId(s, graph));
              return (
                <button key={s.id} onClick={() => setDraft(s)} className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-soft/50">
                  <span className="h-9 w-1.5 rounded-full" style={{ background: cat?.color ?? '#94a3b8' }} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-bold">{sessionLabel(s, graph)}</div>
                    <div className="truncate text-xs text-muted">{fmt(s.start, 'EEE d MMM · HH:mm')}–{fmt(s.end, 'HH:mm')}{chain.length ? ` · ${chain.map((g) => g.title).join(' › ')}` : ''}</div>
                  </div>
                  <span className={clsx('t-name shrink-0 font-black', s.source === 'manual' && 'text-muted')}>{minutesLabel(s.durationSec / 60)}{s.pomodoros ? ` · 🍅${s.pomodoros}` : ''}</span>
                </button>
              );
            })}
            {!sessions.length && <p className="py-4 text-sm text-muted">Aucune session sur cette période.</p>}
          </div>
        </Section>
      </Card>
      <SessionDialog draft={draft} onClose={() => setDraft(null)} />
    </div>
  );
}
