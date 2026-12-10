import { useEffect, useState } from 'react';
import type { Task } from '@/db/types';
import { Field, Modal, Segmented, Toggle } from '@/ui/kit';
import { CategorySelect, GoalSelect, MultiPick } from './pickers';
import { useLife } from '@/db/hooks';
import { applySchedule, createBlock, createTask, deleteTask, updateBlock, updateTask } from '@/db/actions';
import { schedule } from '@/domain/scheduler';
import { dayKey, fmt, minutesLabel } from '@/lib/util';
import clsx from 'clsx';
import { DATE_KIND_LABEL, FLEX_LABEL } from '@/domain/constants';
import { wouldCreateDepCycle } from '@/domain/tree';
import { toast } from '@/lib/events';
import { Trash2 } from 'lucide-react';
import { ask } from '@/lib/dialog';

export type TaskDraft = Partial<Task>;

export default function TaskEditor({ draft, onClose }: { draft: TaskDraft | null; onClose: () => void }) {
  const { d, graph } = useLife();
  const [t, setT] = useState<TaskDraft>({});
  const [more, setMore] = useState(false);
  const [plan, setPlan] = useState(true);
  const [time, setTime] = useState('');
  // créneau déjà prévu pour cette tâche (le prochain), pour afficher / déplacer son heure
  const slot = draft?.id ? d.blocks.filter((b) => b.taskId === draft.id && b.source === 'local' && b.end >= new Date().toISOString()).sort((a, b) => a.start.localeCompare(b.start))[0] : undefined;
  useEffect(() => {
    setT(draft ?? {});
    setMore(!!draft?.id);
    setPlan(!draft?.id && !draft?.plannedDate);
    setTime(slot && draft?.plannedDate === dayKey(slot.start) ? fmt(slot.start, 'HH:mm') : '');
  }, [draft]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!draft) return null;
  const set = (p: Partial<Task>) => setT((x) => ({ ...x, ...p }));

  const impact = t.importance === 3;
  const urgent = t.urgency === 3;
  const someday = t.flexibility === 'optional';
  const quick = !!t.estimateMin && t.estimateMin <= 15;
  const kind = (k: 'impact' | 'urgent' | 'quick' | 'someday') => {
    if (k === 'impact') set({ importance: impact ? 2 : 3, ...(someday ? { flexibility: 'flexible', urgency: 2 } : {}) });
    if (k === 'urgent') set({ urgency: urgent ? 2 : 3, dueKind: t.dueKind ?? 'deadline', ...(someday ? { flexibility: 'flexible', importance: 2 } : {}) });
    if (k === 'quick') set({ estimateMin: quick ? undefined : 10 });
    if (k === 'someday') {
      set(someday ? { flexibility: 'flexible', importance: 2, urgency: 2 } : { flexibility: 'optional', importance: 1, urgency: 1 });
      if (!someday) setPlan(false);
    }
  };

  const save = async () => {
    if (!t.title?.trim()) return toast('Donne un titre à la tâche.', 'warn');
    if (urgent && !t.dueDate) return toast('C’est urgent : pour quand ? Indique la date limite.', 'warn');
    const data = { ...t, title: t.title.trim(), projectIds: t.projectIds ?? [], dependsOn: t.dependsOn ?? [] };
    // Une heure précise = un vrai créneau dans l'agenda (sinon la tâche n'a qu'un jour, sans heure)
    const atTime = async (taskId: string) => {
      if (!t.plannedDate || !time) return false;
      const start = new Date(`${t.plannedDate}T${time}`);
      const end = new Date(start.getTime() + (t.estimateMin ?? 30) * 60000);
      const sameDay = slot && dayKey(slot.start) === t.plannedDate ? slot : undefined;
      if (sameDay) await updateBlock(sameDay.id, { start: start.toISOString(), end: end.toISOString(), title: data.title });
      else await createBlock({ title: data.title, taskId, goalId: t.goalId ?? undefined, categoryId: t.categoryId, start: start.toISOString(), end: end.toISOString(), fixed: true });
      toast(`Dans ton agenda : ${fmt(start, 'EEEE d')} à ${time} 📅`, 'good');
      return true;
    };
    if (t.id) {
      await updateTask(t.id, data);
      await atTime(t.id);
      return onClose();
    }
    const id = await createTask(data as Task);
    onClose();
    if (await atTime(id)) return;
    if (!plan) return toast(someday ? 'Idée gardée dans ta liste 💭' : 'Tâche ajoutée ✓', 'good');
    // la caler tout de suite dans un créneau libre (avant la date limite s'il y en a une)
    const task: Task = { ...(data as Task), id, status: 'todo', postponedCount: 0, order: Date.now(), importance: data.importance ?? 2, urgency: data.urgency ?? 2, flexibility: data.flexibility ?? 'flexible', createdAt: '', updatedAt: '' };
    const res = schedule({ tasks: [task], blocks: d.blocks, settings: { availability: d.settings.availability, loadFactor: d.settings.loadFactor, maxChunkMin: d.settings.maxChunkMin, bufferMin: d.settings.bufferMin }, horizonDays: 21 });
    if (res.proposals.length) {
      await applySchedule(res.proposals, []);
      toast(`Calée dans ton agenda : ${fmt(res.proposals[0].start, 'EEEE d à HH:mm')} 📅`, 'good');
    } else {
      toast(`Tâche ajoutée. Pas de créneau libre${t.dueDate ? ` avant le ${fmt(t.dueDate, 'd MMM')}` : ''} : regarde l’agenda.`, 'warn');
    }
  };

  const depCandidates = d.tasks.filter((x) => x.id !== t.id && x.status !== 'dropped' && !x.suggested && !(t.id && wouldCreateDepCycle(graph, t.id, x.id)));

  return (
    <Modal
      open
      onClose={onClose}
      title={t.id ? 'Modifier la tâche' : 'Nouvelle tâche'}
      footer={
        <>
          {t.id && (
            <button className="btn-ghost mr-auto text-bad" onClick={async () => { if (await ask('Supprimer définitivement cette tâche ?', { danger: true })) { await deleteTask(t.id!); onClose(); } }}>
              <Trash2 size={16} /> Supprimer
            </button>
          )}
          <button className="btn-soft" onClick={onClose}>Annuler</button>
          <button className="btn-primary" onClick={save}>Enregistrer</button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label="Quoi ?">
          <input autoFocus className="input text-lg font-bold" value={t.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Ex. Réviser le chapitre 1 de copropriété" onKeyDown={(e) => e.key === 'Enter' && !more && save()} />
        </Field>
        <div>
          <div className="label mb-2">C’est quoi comme tâche ?</div>
          <div className="grid grid-cols-2 gap-2">
            {([
              ['impact', '🌱 Impact', 'Ça change quelque chose dans ma vie', impact],
              ['urgent', '⏰ Urgent', 'Il y a une date limite', urgent],
              ['quick', '⚡ Rapide', 'Moins de 15 min', quick],
              ['someday', '💭 Un jour', 'Une idée, pas pressé', someday],
            ] as const).map(([k, label, hint, on]) => (
              <button key={k} type="button" onClick={() => kind(k)} className={clsx('rounded-2xl border-2 p-2 text-left transition', on ? 'border-accent bg-accent/10' : 'border-line hover:border-accent/50')}>
                <div className="text-sm font-black">{label}</div>
                <div className="text-xs text-muted">{hint}</div>
              </button>
            ))}
          </div>
          {urgent && (
            <Field label="C’est pour quand ? (date limite)">
              <input type="date" className="input" value={t.dueDate ?? ''} onChange={(e) => set({ dueDate: e.target.value || undefined, dueKind: t.dueKind ?? 'deadline' })} />
            </Field>
          )}
        </div>
        <div>
          <div className="label mb-2">Ça prend combien de temps, à peu près ?</div>
          <div className="flex flex-wrap gap-2">
            {[5, 10, 15, 30, 45, 60, 90, 120].map((m) => (
              <button key={m} type="button" className={clsx('btn-soft btn-sm', t.estimateMin === m && 'ring-2 ring-accent')} onClick={() => set({ estimateMin: t.estimateMin === m ? undefined : m })}>{minutesLabel(m)}</button>
            ))}
          </div>
        </div>
        {!t.id && <Toggle checked={plan} onChange={setPlan} label="📅 Me la caler dans l’agenda (dans un créneau libre)" />}
        <Field label="Contribue à l’objectif" hint="Le temps et la progression remonteront jusqu’au grand objectif.">
          <GoalSelect value={t.goalId} onChange={(goalId) => set({ goalId })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prévue le">
            <input type="date" className="input" value={t.plannedDate ?? ''} onChange={(e) => set({ plannedDate: e.target.value || undefined })} />
          </Field>
          <Field label="À quelle heure ?" hint={t.plannedDate ? (time ? 'Un créneau sera mis dans ton agenda.' : 'Sans heure : la tâche est pour ce jour-là, mais pas dans l’agenda.') : 'Choisis d’abord le jour.'}>
            <input type="time" className="input" value={time} disabled={!t.plannedDate} onChange={(e) => { setTime(e.target.value); if (e.target.value) setPlan(false); }} />
          </Field>
          <Field label="Durée estimée (min)">
            <input type="number" min={5} step={5} className="input" value={t.estimateMin ?? ''} onChange={(e) => set({ estimateMin: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
        </div>
        {!more && (
          <button className="btn-ghost btn-sm" onClick={() => setMore(true)}>
            + Échéance, dépendances, projets, version minimale…
          </button>
        )}
        {more && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Importance">
                <Segmented value={String(t.importance ?? 2) as '1' | '2' | '3'} onChange={(v) => set({ importance: Number(v) as 1 | 2 | 3 })} options={[{ value: '1', label: 'Faible' }, { value: '2', label: 'Moyenne' }, { value: '3', label: 'Forte' }]} />
              </Field>
              <Field label="Urgence">
                <Segmented value={String(t.urgency ?? 2) as '1' | '2' | '3'} onChange={(v) => set({ urgency: Number(v) as 1 | 2 | 3 })} options={[{ value: '1', label: 'Faible' }, { value: '2', label: 'Moyenne' }, { value: '3', label: 'Forte' }]} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Échéance">
                <input type="date" className="input" value={t.dueDate ?? ''} onChange={(e) => set({ dueDate: e.target.value || undefined, dueKind: t.dueKind ?? 'deadline' })} />
              </Field>
              <Field label="Type de date">
                <select className="input" value={t.dueKind ?? 'deadline'} onChange={(e) => set({ dueKind: e.target.value as Task['dueKind'] })}>
                  {(['deadline', 'event', 'target', 'followup'] as const).map((k) => (
                    <option key={k} value={k}>{DATE_KIND_LABEL[k]}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pas avant le">
                <input type="date" className="input" value={t.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || undefined })} />
              </Field>
              <Field label="Flexibilité">
                <select className="input" value={t.flexibility ?? 'flexible'} onChange={(e) => set({ flexibility: e.target.value as Task['flexibility'] })}>
                  {(['fixed', 'flexible', 'optional'] as const).map((k) => (
                    <option key={k} value={k}>{FLEX_LABEL[k]}</option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label="Catégorie">
              <CategorySelect value={t.categoryId} onChange={(categoryId) => set({ categoryId })} />
            </Field>
            <div className="grid grid-cols-[1fr_7rem] gap-3">
              <Field label="Version minimale" hint="Utilisée en semaine chargée : « faire au moins… »">
                <input className="input" value={t.minimalVersion ?? ''} onChange={(e) => set({ minimalVersion: e.target.value || undefined })} placeholder="Ex. relire la fiche 10 min" />
              </Field>
              <Field label="Durée (min)">
                <input type="number" className="input" value={t.minimalMin ?? ''} onChange={(e) => set({ minimalMin: e.target.value ? Number(e.target.value) : undefined })} />
              </Field>
            </div>
            <Field label="Dépend de (à faire avant)">
              <MultiPick items={depCandidates} value={t.dependsOn ?? []} onChange={(dependsOn) => set({ dependsOn })} label={(x) => x.title} />
            </Field>
            <Field label="Projets" hint="Une tâche peut appartenir à plusieurs projets.">
              <MultiPick items={d.projects.filter((p) => p.status !== 'archived')} value={t.projectIds ?? []} onChange={(projectIds) => set({ projectIds })} label={(p) => `${p.emoji ?? '📁'} ${p.title}`} />
            </Field>
            <Field label="Notes">
              <textarea className="input min-h-20" value={t.notes ?? ''} onChange={(e) => set({ notes: e.target.value })} />
            </Field>
          </>
        )}
      </div>
    </Modal>
  );
}
