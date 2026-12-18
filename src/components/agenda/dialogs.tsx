import { useEffect, useState } from 'react';
import { Trash2, Play, Check, Undo2 } from 'lucide-react';
import type { PlanBlock, TimeSession } from '@/db/types';
import { Field, Modal, Toggle } from '@/ui/kit';
import { CategorySelect, GoalSelect, TaskSelect } from '../pickers';
import { useLife } from '@/db/hooks';
import { addSession, createBlock, createTask, deleteBlock, deleteSession, updateBlock, updateSession } from '@/db/actions';
import { useUI } from '../UIProvider';
import { toast } from '@/lib/events';
import { format } from 'date-fns';
import { pushBlockToGoogle, deleteGoogleEvent, googleReady } from '@/lib/google';
import { ask } from '@/lib/dialog';
import { minutesLabel, sum } from '@/lib/util';
import { minutesOf, sessionLabel, sessionsForBlock, tasksForBlock } from '@/domain/time';
import { DoneDialog } from '../BlockDone';

const toLocalInput = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm");
const fromLocalInput = (v: string) => new Date(v).toISOString();

export type BlockDraft = Partial<PlanBlock> & { start: string; end: string };

export function BlockDialog({ draft, onClose }: { draft: BlockDraft | null; onClose: () => void }) {
  const { graph, d } = useLife();
  const ui = useUI();
  const [b, setB] = useState<BlockDraft | null>(draft);
  const [done, setDone] = useState(false);
  useEffect(() => setB(draft), [draft]);
  const doneMin = b?.id && b.start && b.end ? sum(sessionsForBlock({ id: b.id, externalId: b.externalId, title: b.title ?? '', start: b.start, end: b.end }, d.sessions, d.blocks, (s) => `${s.label ?? ''} ${sessionLabel(s, graph)}`), (s) => s.durationSec / 60) : 0;
  if (!b) return null;
  const set = (p: Partial<PlanBlock>) => setB((x) => (x ? { ...x, ...p } : x));
  const task = b.taskId ? graph.taskById.get(b.taskId) : undefined;
  const readOnly = b.source === 'google';
  /** Enlève le créneau de l'agenda et garde la chose à faire dans « À caser » (crée la tâche si elle n'existait pas). */
  const backToTasks = async () => {
    const full = b as PlanBlock;
    const had = tasksForBlock({ taskId: b.taskId, title: b.title ?? '' }, d.tasks).length > 0;
    if (!had) await createTask({ title: (b.title ?? '').trim() || 'Sans titre', goalId: b.goalId, categoryId: b.categoryId, estimateMin: Math.max(5, Math.round(minutesOf(full))) });
    await deleteBlock(b.id!);
    if (b.externalId && googleReady()) await deleteGoogleEvent(full).catch(() => {});
    toast('Retiré de l’agenda : la tâche est dans « À caser » ✓', 'good');
    onClose();
  };
  const save = async () => {
    const title = b.title?.trim() || task?.title || graph.goalById.get(b.goalId ?? '')?.title || d.categories.find((c) => c.id === b.categoryId)?.name;
    if (!title) return toast('Donne un titre au bloc ou choisis une tâche.', 'warn');
    if (new Date(b.end) <= new Date(b.start)) return toast('La fin doit être après le début.', 'warn');
    const data = { ...b, title, goalId: b.goalId ?? task?.goalId ?? undefined };
    if (b.id) await updateBlock(b.id, data);
    else await createBlock(data as PlanBlock);
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={b.id ? (readOnly ? '📅 Événement Google' : 'Bloc prévu') : 'Planifier un bloc'} footer={
      <>
        {b.id && !readOnly && <button className="btn-ghost mr-auto text-bad" onClick={async () => { await deleteBlock(b.id!); if (b.externalId && googleReady()) await deleteGoogleEvent(b).catch(() => {}); onClose(); }}><Trash2 size={16} /> Supprimer</button>}
        {b.id && readOnly && (
          <button className="btn-ghost mr-auto text-bad" onClick={async () => {
            const once = !!b.externalId?.includes('_'); // occurrence d'un événement qui se répète
            if (!(await ask(`Supprimer « ${b.title} » de ton Google Agenda${once ? ' (seulement ce jour-là)' : ''} ?`, { danger: true, ok: 'Supprimer' }))) return;
            try {
              if (!googleReady()) throw new Error('Google Agenda n’est pas connecté ici.');
              await deleteGoogleEvent(b);
              await deleteBlock(b.id!);
              toast('Supprimé de ton agenda ✓', 'good');
              onClose();
            } catch (e) {
              toast(`Impossible de supprimer dans Google : ${(e as Error).message}`, 'warn');
            }
          }}><Trash2 size={16} /> Supprimer</button>
        )}
        {b.id && !readOnly && !b.habitId && doneMin === 0 && (
          <button className="btn-soft" onClick={backToTasks} title="Enlever de l’agenda et remettre dans mes tâches à caser"><Undo2 size={16} /> Remettre en tâche</button>
        )}
        {b.id && (
          <button className="btn-soft" onClick={() => { ui.start({ taskId: b.taskId, goalId: b.goalId, categoryId: b.categoryId, label: b.taskId || b.goalId ? undefined : b.title }); onClose(); }}>
            <Play size={16} /> Démarrer
          </button>
        )}
        {!readOnly && <button className="btn-primary" onClick={save}>Enregistrer</button>}
      </>
    }>
      <div className="space-y-4">
        <Field label="Titre">
          <input className="input font-bold" value={b.title ?? ''} disabled={readOnly} onChange={(e) => set({ title: e.target.value })} placeholder={task?.title ?? 'Ex. Sport, Révisions, Vinted…'} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début"><input type="datetime-local" className="input" disabled={readOnly} value={toLocalInput(b.start)} onChange={(e) => e.target.value && set({ start: fromLocalInput(e.target.value) })} /></Field>
          <Field label="Fin"><input type="datetime-local" className="input" disabled={readOnly} value={toLocalInput(b.end)} onChange={(e) => e.target.value && set({ end: fromLocalInput(e.target.value) })} /></Field>
        </div>
        {!readOnly && (
          <>
            <Field label="Tâche"><TaskSelect value={b.taskId} onChange={(taskId) => set({ taskId, goalId: taskId ? graph.taskById.get(taskId)?.goalId ?? b.goalId : b.goalId })} /></Field>
            <Field label="Objectif"><GoalSelect value={b.goalId} onChange={(goalId) => set({ goalId })} /></Field>
            <Field label="Catégorie"><CategorySelect value={b.categoryId} onChange={(categoryId) => set({ categoryId })} /></Field>
            <Toggle checked={!!b.fixed} onChange={(fixed) => set({ fixed })} label="Événement fixe (rendez-vous, cours…) : jamais déplacé automatiquement" />
          </>
        )}
        {readOnly && <p className="text-sm text-muted">Cet événement vient de Google Agenda : modifie-le dans Google Agenda, il sera mis à jour à la prochaine synchronisation. Il est respecté par la planification automatique.</p>}
        {b.id && !readOnly && googleReady() && (
          <button className="btn-soft btn-sm" onClick={async () => { try { await pushBlockToGoogle(b as PlanBlock); toast('Bloc envoyé vers Google Agenda ✓', 'good'); } catch (e) { toast(String(e), 'warn'); } }}>
            {b.externalId ? 'Mettre à jour dans Google Agenda' : 'Copier dans Google Agenda'}
          </button>
        )}
        {b.id && !doneMin && (
          <button className="btn-good btn-sm" onClick={() => setDone(true)}><Check size={14} /> C’est fait (noter le temps)</button>
        )}
        {b.id && doneMin > 0 && <p className="text-sm font-bold text-good">✓ Fait · {minutesLabel(doneMin)}</p>}
        {done && <DoneDialog block={b as PlanBlock} onClose={() => { setDone(false); onClose(); }} />}
      </div>
    </Modal>
  );
}

export type SessionDraft = Partial<TimeSession> & { start: string; end: string };

export function SessionDialog({ draft, onClose }: { draft: SessionDraft | null; onClose: () => void }) {
  const { graph } = useLife();
  const [s, setS] = useState<SessionDraft | null>(draft);
  useEffect(() => setS(draft), [draft]);
  if (!s) return null;
  const set = (p: Partial<TimeSession>) => setS((x) => (x ? { ...x, ...p } : x));
  const save = async () => {
    try {
      if (s.id) await updateSession(s.id, s);
      else await addSession(s as TimeSession);
      onClose();
    } catch (e) {
      toast((e as Error).message, 'warn');
    }
  };
  return (
    <Modal open onClose={onClose} title={s.id ? 'Activité réelle' : 'Ajouter une activité réelle'} footer={
      <>
        {s.id && <button className="btn-ghost mr-auto text-bad" onClick={async () => { if (await ask('Supprimer cette session ?', { danger: true })) { await deleteSession(s.id!); onClose(); } }}><Trash2 size={16} /> Supprimer</button>}
        <button className="btn-primary" onClick={save}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        <p className="text-sm text-muted">{s.id ? 'Pas la bonne heure ? Décale-la ici, ou glisse-la directement dans la colonne « Réel ».' : 'Une session oubliée ? Ajoute-la ici : elle comptera dans tes statistiques et tes objectifs.'}</p>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-sm font-bold text-muted">Décaler :</span>
          {[-60, -30, -15, 15, 30, 60].map((m) => (
            <button key={m} type="button" className="btn-soft btn-sm" onClick={() => set({ start: new Date(new Date(s.start).getTime() + m * 60000).toISOString(), end: new Date(new Date(s.end).getTime() + m * 60000).toISOString() })}>
              {m > 0 ? '+' : '−'}{minutesLabel(Math.abs(m))}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début"><input type="datetime-local" className="input" value={toLocalInput(s.start)} onChange={(e) => e.target.value && set({ start: fromLocalInput(e.target.value) })} /></Field>
          <Field label="Fin"><input type="datetime-local" className="input" value={toLocalInput(s.end)} onChange={(e) => e.target.value && set({ end: fromLocalInput(e.target.value) })} /></Field>
        </div>
        <Field label="Activité (texte libre)"><input className="input" value={s.label ?? ''} onChange={(e) => set({ label: e.target.value })} placeholder="Ex. Cuisine" /></Field>
        <Field label="Tâche"><TaskSelect value={s.taskId} openOnly={false} onChange={(taskId) => set({ taskId, goalId: taskId ? graph.taskById.get(taskId)?.goalId ?? s.goalId : s.goalId })} /></Field>
        <Field label="Objectif"><GoalSelect value={s.goalId} onChange={(goalId) => set({ goalId })} /></Field>
        <Field label="Catégorie"><CategorySelect value={s.categoryId} onChange={(categoryId) => set({ categoryId })} /></Field>
        <Field label="Note"><input className="input" value={s.note ?? ''} onChange={(e) => set({ note: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
