import { useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import type { PlanBlock, Task } from '@/db/types';
import { useLife } from '@/db/hooks';
import { markBlockDone, markTaskDone, reopenTask, unmarkBlockDone } from '@/db/actions';
import { minutesOf, sessionLabel, sessionsForBlock, tasksForBlock } from '@/domain/time';
import { Checkbox, Modal } from '@/ui/kit';
import { dayKey, minutesLabel, sum } from '@/lib/util';
import { toast } from '@/lib/events';
import { ask } from '@/lib/dialog';

const QUICK = [5, 10, 15, 20, 30, 45, 60, 90, 120];

/** Temps noté pour un créneau (0 = pas encore fait). */
export function useBlockDoneMinutes(b: PlanBlock): number {
  const { d, graph } = useLife();
  return sum(sessionsForBlock(b, d.sessions, d.blocks, (s) => `${s.label ?? ''} ${sessionLabel(s, graph)}`), (s) => s.durationSec / 60);
}

/** Un créneau est « fait » si du temps a été noté dessus, ou si la tâche qu'il réalise est cochée. Même règle partout (agenda, accueil). */
export function useBlockDone(b: PlanBlock): { min: number; done: boolean; taskDone: boolean } {
  const { graph } = useLife();
  const min = useBlockDoneMinutes(b);
  const taskDone = !!b.taskId && graph.taskById.get(b.taskId)?.status === 'done';
  return { min, done: min > 0 || taskDone, taskDone };
}

/** Petite case à cocher : « c'est fait », puis on demande combien de temps ça a pris. */
export function BlockDoneButton({ block, size = 26 }: { block: PlanBlock; size?: number }) {
  const { min: done, done: isDone, taskDone } = useBlockDone(block);
  const [open, setOpen] = useState(false);
  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isDone) return setOpen(true);
    if (!done && taskDone) {
      if (await ask(`Décocher « ${block.title} » ? La tâche redeviendra « à faire ».`, { ok: 'Décocher' })) await reopenTask(block.taskId!);
      return;
    }
    if (await ask(`Décocher « ${block.title} » ? Le temps noté avec cette case sera retiré (une séance chronométrée reste dans ta journée réelle).`, { ok: 'Décocher' })) await unmarkBlockDone(block);
  };
  return (
    <>
      <RoundCheck done={isDone} size={size} onClick={onClick} label={isDone ? `Fait${done ? ` en ${minutesLabel(done)}` : ''} : décocher` : `Marquer « ${block.title} » comme fait`} title={isDone ? (done ? `Fait · ${minutesLabel(done)}` : 'Fait') : 'C’est fait'} />
      {open && <DoneDialog block={block} onClose={() => setOpen(false)} />}
    </>
  );
}

function RoundCheck({ done, size, onClick, label, title }: { done: boolean; size: number; onClick: (e: React.MouseEvent) => void; label: string; title: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      onPointerDown={(e) => e.stopPropagation()}
      aria-label={label}
      title={title}
      className={clsx('grid shrink-0 place-items-center rounded-full border-2 transition', done ? 'border-good bg-good text-white' : 'border-line bg-card text-transparent hover:border-good hover:text-good')}
      style={{ width: size, height: size }}
    >
      <Check size={Math.round(size * 0.6)} strokeWidth={3} />
    </button>
  );
}

/** Créneau coché : durée + tâches qu'il réalise (cochées aussi). */
export function DoneDialog({ block, onClose }: { block: PlanBlock; onClose: () => void }) {
  const { d } = useLife();
  const [linked] = useState(() => tasksForBlock(block, d.tasks));
  const [keep, setKeep] = useState<Set<string>>(() => new Set(linked.map((t) => t.id)));
  return (
    <DurationDialog
      title={<>✅ C’est fait : {block.title}</>}
      planned={Math.round(minutesOf(block))}
      onSave={async (m) => {
        await markBlockDone(block, m, linked.filter((t) => keep.has(t.id)).map((t) => t.id));
        return true;
      }}
      onClose={onClose}
    >
      {linked.length > 0 && (
        <div className="space-y-1 rounded-2xl bg-soft p-3 text-sm">
          <div className="font-bold">Je coche aussi {linked.length > 1 ? 'ces tâches' : 'cette tâche'} :</div>
          {linked.map((t) => (
            <label key={t.id} className="flex items-center gap-2">
              <Checkbox checked={keep.has(t.id)} onChange={() => setKeep((s) => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })} />
              <span>{t.title}</span>
            </label>
          ))}
        </div>
      )}
    </DurationDialog>
  );
}

/** Case d'une tâche : cocher demande le temps passé et le note dans la journée réelle. */
export function TaskCheck({ task, color }: { task: Task; color?: string }) {
  const { d, graph } = useLife();
  const [open, setOpen] = useState(false);
  const done = task.status === 'done';
  const today = dayKey();
  // un créneau d'aujourd'hui (pas encore coché) qui prévoyait cette tâche
  const block = open
    ? d.blocks
        .filter((b) => dayKey(new Date(b.start)) === today && tasksForBlock(b, [task]).length > 0 && !sessionsForBlock(b, d.sessions, d.blocks, (s) => `${s.label ?? ''} ${sessionLabel(s, graph)}`).length)
        .sort((a, b) => a.start.localeCompare(b.start))[0]
    : undefined;
  return (
    <>
      <Checkbox checked={done} onChange={() => (done ? reopenTask(task.id) : setOpen(true))} color={color} />
      {open && (
        <DurationDialog
          title={<>✅ C’est fait : {task.title}</>}
          planned={task.estimateMin}
          onSave={async (m) => { await markTaskDone(task.id, m, block); return true; }}
          onSkip={async () => { await markTaskDone(task.id, null); }}
          onClose={() => setOpen(false)}
        >
          {block && <p className="text-xs text-muted">Le temps sera posé sur ton créneau prévu « {block.title} ».</p>}
        </DurationDialog>
      )}
    </>
  );
}

/** « Ça t'a pris combien de temps ? » : boutons rapides, « comme prévu », ou un nombre libre. */
export function DurationDialog({ title, planned, onSave, onSkip, onClose, children }: {
  title: ReactNode; planned?: number; onSave: (min: number) => Promise<boolean>; onSkip?: () => Promise<void>; onClose: () => void; children?: ReactNode;
}) {
  const [min, setMin] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    setBusy(true);
    try {
      await fn();
      toast(msg, 'good');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'warn');
    } finally {
      setBusy(false);
    }
  };
  const save = (m: number) => {
    if (!m || m <= 0) return toast('Indique combien de temps ça t’a pris.', 'warn');
    void run(() => onSave(m), `Bravo ! ${minutesLabel(m)} notées ✓`);
  };
  return (
    <Modal open onClose={onClose} title={title} footer={
      <>
        {onSkip && <button className="btn-ghost mr-auto" disabled={busy} onClick={() => run(onSkip, 'Bravo, c’est coché ✓')}>Je ne sais plus</button>}
        <button className="btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn-good" disabled={busy || !min} onClick={() => save(Number(min))}>Valider</button>
      </>
    }>
      <div className="space-y-4">
        <p className="font-bold">Ça t’a pris combien de temps ?</p>
        <div className="flex flex-wrap gap-2">
          {QUICK.map((m) => (
            <button key={m} type="button" disabled={busy} className={clsx('btn-soft btn-sm', min === m && 'ring-2 ring-good')} onClick={() => save(m)}>
              {minutesLabel(m)}
            </button>
          ))}
        </div>
        {!!planned && planned > 0 && !QUICK.includes(planned) && (
          <button type="button" disabled={busy} className="btn-soft btn-sm" onClick={() => save(planned)}>Comme prévu ({minutesLabel(planned)})</button>
        )}
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Autre :</span>
          <input
            className="input w-24"
            type="number"
            inputMode="numeric"
            min={1}
            max={720}
            value={min}
            onChange={(e) => setMin(e.target.value === '' ? '' : Math.max(0, Math.min(720, Number(e.target.value))))}
            onKeyDown={(e) => e.key === 'Enter' && min && save(Number(min))}
            placeholder="min"
          />
          <span className="text-muted">minutes</span>
        </label>
        {children}
        <p className="text-xs text-muted">Pas besoin de remplir les heures : le temps est noté dans ta journée réelle.</p>
      </div>
    </Modal>
  );
}
