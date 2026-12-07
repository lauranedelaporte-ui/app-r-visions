import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { TimeSession } from '@/db/types';
import TaskEditor, { type TaskDraft } from './TaskEditor';
import GoalEditor, { type GoalDraft } from './GoalEditor';
import { Field, Modal } from '@/ui/kit';
import { CategorySelect, GoalSelect, TaskSelect } from './pickers';
import { completeTask, startTimer, stopTimer, updateSession } from '@/db/actions';
import { minutesLabel } from '@/lib/util';
import type { TimerState } from '@/domain/timer';
import { useLife } from '@/db/hooks';

interface UI {
  editTask: (t: TaskDraft) => void;
  editGoal: (g: GoalDraft, onSaved?: (id: string) => void) => void;
  /** Termine le chronomètre ; si la session n'est rattachée à rien, demande ce qui a été fait. */
  stopAndAssign: () => Promise<void>;
  start: (opts: Partial<TimerState>) => Promise<void>;
  assignSession: (s: TimeSession) => void;
}

const Ctx = createContext<UI | null>(null);
export const useUI = () => {
  const c = useContext(Ctx);
  if (!c) throw new Error('UIProvider manquant');
  return c;
};

function AssignDialog({ session, onClose }: { session: TimeSession; onClose: () => void }) {
  const { graph } = useLife();
  const [s, setS] = useState(session);
  const task = s.taskId ? graph.taskById.get(s.taskId) : undefined;
  return (
    <Modal
      open
      onClose={onClose}
      title={`⏱️ ${minutesLabel(session.durationSec / 60)} enregistrées`}
      footer={
        <>
          <button className="btn-soft" onClick={onClose}>Plus tard</button>
          <button
            className="btn-primary"
            onClick={async () => {
              await updateSession(s.id, { taskId: s.taskId, goalId: s.goalId, label: s.label, categoryId: s.categoryId, note: s.note });
              onClose();
            }}
          >
            Enregistrer
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-muted">Qu’as-tu fait pendant cette session ? Le temps sera compté pour la tâche et tous les objectifs auxquels elle contribue.</p>
        <Field label="Activité (texte libre)">
          <input className="input" value={s.label ?? ''} onChange={(e) => setS({ ...s, label: e.target.value })} placeholder="Ex. Cuisine, rangement, révisions…" />
        </Field>
        <Field label="Tâche">
          <TaskSelect value={s.taskId} onChange={(taskId) => setS({ ...s, taskId, goalId: taskId ? graph.taskById.get(taskId)?.goalId ?? s.goalId : s.goalId })} />
        </Field>
        <Field label="Objectif">
          <GoalSelect value={s.goalId} onChange={(goalId) => setS({ ...s, goalId })} />
        </Field>
        <Field label="Catégorie">
          <CategorySelect value={s.categoryId} onChange={(categoryId) => setS({ ...s, categoryId })} />
        </Field>
        <Field label="Note">
          <input className="input" value={s.note ?? ''} onChange={(e) => setS({ ...s, note: e.target.value })} placeholder="Ce que j’ai accompli, ce qui reste…" />
        </Field>
        {task && task.status !== 'done' && (
          <button className="btn-good w-full" onClick={async () => { await updateSession(s.id, { taskId: s.taskId, goalId: s.goalId, label: s.label, note: s.note }); await completeTask(task.id); onClose(); }}>
            ✓ J’ai terminé « {task.title} »
          </button>
        )}
      </div>
    </Modal>
  );
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [task, setTask] = useState<TaskDraft | null>(null);
  const [goal, setGoal] = useState<{ draft: GoalDraft; onSaved?: (id: string) => void } | null>(null);
  const [assign, setAssign] = useState<TimeSession | null>(null);

  const stopAndAssign = useCallback(async () => {
    const s = await stopTimer();
    if (s) setAssign(s);
  }, []);

  const ui = useMemo<UI>(
    () => ({
      editTask: (t) => setTask(t),
      editGoal: (draft, onSaved) => setGoal({ draft, onSaved }),
      stopAndAssign,
      start: (opts) => startTimer(opts),
      assignSession: (s) => setAssign(s),
    }),
    [stopAndAssign],
  );

  return (
    <Ctx.Provider value={ui}>
      {children}
      <TaskEditor draft={task} onClose={() => setTask(null)} />
      <GoalEditor draft={goal?.draft ?? null} onSaved={goal?.onSaved} onClose={() => setGoal(null)} />
      {assign && <AssignDialog session={assign} onClose={() => setAssign(null)} />}
    </Ctx.Provider>
  );
}
