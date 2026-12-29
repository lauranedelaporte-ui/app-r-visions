import { useMemo, useState } from 'react';
import { toast } from '@/lib/events';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { Chip, ColorPicker, Empty, Field, Modal, PageHeader, ProgressBar, Segmented } from '@/ui/kit';
import { GoalSelect } from '@/components/pickers';
import { saveProject } from '@/db/actions';
import { projectMinutes, projectProgress } from '@/domain/projects';
import type { Goal, Project } from '@/db/types';
import { ancestors } from '@/domain/tree';
import { LEVEL_EMOJI } from '@/domain/constants';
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

function ProjectCard({ p, linkable }: { p: Project; linkable: boolean }) {
  const { d, graph } = useLife();
  const pr = projectProgress(p, d.tasks);
  const goal = p.goalId ? graph.goalById.get(p.goalId) : undefined;
  const st = PROJECT_STATUS[p.status];
  return (
    <div className="rounded-2xl border-2 border-line p-3 transition hover:border-accent/50">
      <Link to={`/projets/${p.id}`} className="block">
        <div className="flex items-start justify-between gap-2">
          <div className="text-2xl">{p.emoji ?? '📁'}</div>
          <Chip color={st.color}>{st.label}</Chip>
        </div>
        <div className="t-name mt-1 font-black">{p.title}</div>
        {goal && <div className="truncate text-xs font-semibold text-muted">🎯 {goal.title}</div>}
        <div className="mt-2 flex items-center gap-2">
          <ProgressBar value={pr.ratio} color={p.color} />
          <span className="text-sm font-black">{pct(pr.ratio)}</span>
        </div>
        <div className="mt-1 flex justify-between text-xs text-muted">
          <span>{pr.done}/{pr.total} étapes · {minutesLabel(projectMinutes(p, d.tasks, d.sessions))}</span>
          {p.endDate && <span>→ {fmt(p.endDate, 'd MMM yyyy')}</span>}
        </div>
      </Link>
      {linkable && (
        <GoalSelect className="mt-2 py-1.5 text-sm" placeholder="🎯 Relier à un objectif…" value={p.goalId} onChange={async (goalId) => {
          if (!goalId) return;
          await saveProject({ id: p.id, title: p.title, goalId });
          toast(`Rangé sous « ${graph.goalById.get(goalId)?.title ?? 'cet objectif'} » ✓`, 'good');
        }} />
      )}
    </div>
  );
}

export default function Projects() {
  const { d, graph } = useLife();
  const [edit, setEdit] = useState<Partial<Project> | null>(null);
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const list = d.projects.filter((p) => filter === 'all' || (p.status !== 'done' && p.status !== 'archived'));
  // rangés par grand objectif (la racine de l'objectif auquel le projet contribue)
  const groups = useMemo(() => {
    const m = new Map<string, { root?: Goal; items: Project[] }>();
    for (const p of list) {
      const root = p.goalId ? ancestors(graph, p.goalId).at(-1) : undefined;
      const k = root?.id ?? 'none';
      if (!m.has(k)) m.set(k, { root, items: [] });
      m.get(k)!.items.push(p);
    }
    return [...m.values()].sort((a, b) => (a.root ? 0 : 1) - (b.root ? 0 : 1) || (a.root?.order ?? 0) - (b.root?.order ?? 0));
  }, [list, graph]);
  return (
    <div>
      <PageHeader title="Projets" emoji="📁" subtitle="Plus qu’une liste : étapes, échéances, ressources, temps passé, reliés à tes objectifs." actions={<button className="btn-primary" onClick={() => setEdit({ status: 'active' })}><Plus size={18} /> Nouveau projet</button>} />
      <Segmented className="mb-4" value={filter} onChange={setFilter} options={[{ value: 'open', label: 'En cours' }, { value: 'all', label: 'Tous' }]} />
      {list.length ? (
        <div className="space-y-3">
          {groups.map(({ root, items }) => (
            <details key={root?.id ?? 'none'} className="card card-pad" style={root ? { borderLeft: `6px solid ${root.color ?? 'var(--accent)'}` } : undefined}>
              <summary className="t-name flex cursor-pointer items-center gap-2 font-black">
                <span className="text-xl">{root ? root.emoji ?? LEVEL_EMOJI[root.level] : '📥'}</span>
                <span className="min-w-0 flex-1 truncate">{root ? root.title : 'Pas encore reliés à un objectif'}</span>
                <Chip>{items.length} projet{items.length > 1 ? 's' : ''}</Chip>
              </summary>
              {!root && <p className="mt-2 text-sm text-muted">Choisis l’objectif de chaque projet juste en dessous : il ira se ranger dans la bonne boîte (ici et dans Objectifs).</p>}
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((p) => <ProjectCard key={p.id} p={p} linkable={!root} />)}
              </div>
            </details>
          ))}
        </div>
      ) : (
        <Empty emoji="📁" title="Aucun projet" action={<button className="btn-primary" onClick={() => setEdit({ status: 'active' })}>Créer un projet</button>}>Un projet regroupe des tâches (éventuellement issues de plusieurs objectifs), des jalons, des notes et des ressources.</Empty>
      )}
      {edit && <ProjectEditor project={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
