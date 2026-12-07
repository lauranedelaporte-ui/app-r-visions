import { useEffect, useState } from 'react';
import type { Task } from '@/db/types';
import { Field, Modal, Segmented } from '@/ui/kit';
import { CategorySelect, GoalSelect, MultiPick } from './pickers';
import { useLife } from '@/db/hooks';
import { createTask, deleteTask, updateTask } from '@/db/actions';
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
  useEffect(() => {
    setT(draft ?? {});
    setMore(!!draft?.id);
  }, [draft]);
  if (!draft) return null;
  const set = (p: Partial<Task>) => setT((x) => ({ ...x, ...p }));

  const save = async () => {
    if (!t.title?.trim()) return toast('Donne un titre à la tâche.', 'warn');
    const data = { ...t, title: t.title.trim(), projectIds: t.projectIds ?? [], dependsOn: t.dependsOn ?? [] };
    if (t.id) await updateTask(t.id, data);
    else await createTask(data as Task);
    onClose();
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
        <Field label="Contribue à l’objectif" hint="Le temps et la progression remonteront jusqu’au grand objectif.">
          <GoalSelect value={t.goalId} onChange={(goalId) => set({ goalId })} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Prévue le">
            <input type="date" className="input" value={t.plannedDate ?? ''} onChange={(e) => set({ plannedDate: e.target.value || undefined })} />
          </Field>
          <Field label="Durée estimée (min)">
            <input type="number" min={5} step={5} className="input" value={t.estimateMin ?? ''} onChange={(e) => set({ estimateMin: e.target.value ? Number(e.target.value) : undefined })} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Importance">
            <Segmented value={String(t.importance ?? 2) as '1' | '2' | '3'} onChange={(v) => set({ importance: Number(v) as 1 | 2 | 3 })} options={[{ value: '1', label: 'Faible' }, { value: '2', label: 'Moyenne' }, { value: '3', label: 'Forte' }]} />
          </Field>
          <Field label="Urgence">
            <Segmented value={String(t.urgency ?? 2) as '1' | '2' | '3'} onChange={(v) => set({ urgency: Number(v) as 1 | 2 | 3 })} options={[{ value: '1', label: 'Faible' }, { value: '2', label: 'Moyenne' }, { value: '3', label: 'Forte' }]} />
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
