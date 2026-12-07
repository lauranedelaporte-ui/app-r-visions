import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { Chip, ColorPicker, Empty, Field, Modal, PageHeader, ProgressBar, Segmented } from '@/ui/kit';
import { GoalSelect } from '@/components/pickers';
import { saveProject } from '@/db/actions';
import { projectMinutes, projectProgress } from '@/domain/projects';
import type { Project } from '@/db/types';
import { fmt, minutesLabel, pct } from '@/lib/util';
import { PALETTE } from '@/domain/constants';

export const PROJECT_STATUS: Record<Project['status'], { label: string; color: string }> = {
  idea: { label: 'Idée', color: '#a78bfa' },
  active: { label: 'En cours', color: '#7c5cff' },
  paused: { label: 'En pause', color: '#f59e0b' },
  done: { label: 'Terminé', color: '#22c55e' },
  archived: { label: 'Archivé', color: '#94a3b8' },
};

export function ProjectEditor({ project, onClose }: { project: Partial<Project> | null; onClose: () => void }) {
  const [p, setP] = useState<Partial<Project>>(project ?? {});
  const nav = useNavigate();
  if (!project) return null;
  const set = (x: Partial<Project>) => setP((y) => ({ ...y, ...x }));
  return (
    <Modal open onClose={onClose} title={p.id ? 'Modifier le projet' : 'Nouveau projet'} footer={
      <>
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { if (!p.title?.trim()) return; const id = await saveProject(p as Project); onClose(); if (!p.id) nav(`/projets/${id}`); }}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        <Field label="Titre">
          <div className="flex gap-2">
            <input className="input w-16 text-center text-xl" value={p.emoji ?? ''} onChange={(e) => set({ emoji: e.target.value })} placeholder="📁" />
            <input autoFocus className="input font-bold" value={p.title ?? ''} onChange={(e) => set({ title: e.target.value })} />
          </div>
        </Field>
        <Field label="Description"><textarea className="input min-h-16" value={p.description ?? ''} onChange={(e) => set({ description: e.target.value })} /></Field>
        <Field label="Objectif final du projet"><input className="input" value={p.finalGoal ?? ''} onChange={(e) => set({ finalGoal: e.target.value })} placeholder="À quoi je saurai que c’est réussi ?" /></Field>
        <Field label="Contribue à l’objectif"><GoalSelect value={p.goalId} onChange={(goalId) => set({ goalId })} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Début"><input type="date" className="input" value={p.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || undefined })} /></Field>
          <Field label="Fin"><input type="date" className="input" value={p.endDate ?? ''} onChange={(e) => set({ endDate: e.target.value || undefined })} /></Field>
        </div>
        <Field label="Statut">
          <select className="input" value={p.status ?? 'active'} onChange={(e) => set({ status: e.target.value as Project['status'] })}>
            {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="Couleur"><ColorPicker value={p.color} onChange={(color) => set({ color })} palette={PALETTE} /></Field>
      </div>
    </Modal>
  );
}

export default function Projects() {
  const { d, graph } = useLife();
  const [edit, setEdit] = useState<Partial<Project> | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const list = d.projects.filter((p) => filter === 'all' || (p.status !== 'done' && p.status !== 'archived'));
  return (
    <div>
      <PageHeader title="Projets" emoji="📁" subtitle="Plus qu’une liste : étapes, échéances, ressources, temps passé, reliés à tes objectifs." actions={<button className="btn-primary" onClick={() => setEdit({ status: 'active' })}><Plus size={18} /> Nouveau projet</button>} />
      <Segmented className="mb-4" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'En cours' }, { value: 'all', label: 'Tous' }]} />
      {list.length ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((p) => {
            const pr = projectProgress(p, d.tasks);
            const goal = p.goalId ? graph.goalById.get(p.goalId) : undefined;
            const st = PROJECT_STATUS[p.status];
            return (
              <Link key={p.id} to={`/projets/${p.id}`} className="card card-pad block transition hover:-translate-y-0.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-3xl">{p.emoji ?? '📁'}</div>
                  <Chip color={st.color}>{st.label}</Chip>
                </div>
                <div className="mt-2 text-lg font-black">{p.title}</div>
                {goal && <div className="truncate text-xs font-semibold text-muted">🎯 {goal.title}</div>}
                <div className="mt-3 flex items-center gap-2">
                  <ProgressBar value={pr.ratio} color={p.color} />
                  <span className="text-sm font-black">{pct(pr.ratio)}</span>
                </div>
                <div className="mt-2 flex justify-between text-xs text-muted">
                  <span>{pr.done}/{pr.total} étapes · {minutesLabel(projectMinutes(p, d.tasks, d.sessions))}</span>
                  {p.endDate && <span>→ {fmt(p.endDate, 'd MMM yyyy')}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <Empty emoji="📁" title="Aucun projet" action={<button className="btn-primary" onClick={() => setEdit({ status: 'active' })}>Créer un projet</button>}>Un projet regroupe des tâches (éventuellement issues de plusieurs objectifs), des jalons, des notes et des ressources.</Empty>
      )}
      {edit && <ProjectEditor project={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
