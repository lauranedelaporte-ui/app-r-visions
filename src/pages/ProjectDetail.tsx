import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { ArrowLeft, Pencil, Plus, Trash2, ExternalLink, Play } from 'lucide-react';
import clsx from 'clsx';
import { useLife } from '@/db/hooks';
import type { Task, TaskStatus } from '@/db/types';
import { Card, Checkbox, Empty, ProgressRing, Section, Segmented, Chip } from '@/ui/kit';
import TaskRow from '@/components/TaskRow';
import { useUI } from '@/components/UIProvider';
import { completeTask, deleteProject, reopenTask, saveProject, updateTask } from '@/db/actions';
import { projectMinutes, projectProgress, projectTasks } from '@/domain/projects';
import { ProjectEditor, PROJECT_STATUS } from './Projects';
import { breadcrumb } from '@/domain/tree';
import { dayKey, fmt, minutesLabel, parseDay, pct, uid } from '@/lib/util';
import { differenceInCalendarDays, addDays } from 'date-fns';
import { ask } from '@/lib/dialog';

type View = 'liste' | 'kanban' | 'arbre' | 'timeline';
const COLUMNS: { status: TaskStatus; label: string; color: string }[] = [
  { status: 'todo', label: 'À faire', color: '#94a3b8' },
  { status: 'doing', label: 'En cours', color: '#7c5cff' },
  { status: 'done', label: 'Terminé', color: '#22c55e' },
];

function KanbanCard({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({ id: task.id });
  const ui = useUI();
  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={() => ui.editTask(task)}
      className={clsx('cursor-grab touch-none rounded-2xl border-2 border-line bg-card p-3 text-sm font-bold shadow-sm', isDragging && 'z-50 opacity-80 shadow-xl')}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined }}
    >
      {task.title}
      <div className="mt-1 flex flex-wrap gap-1">
        {task.estimateMin && <Chip>{minutesLabel(task.estimateMin)}</Chip>}
        {task.dueDate && <Chip color="#f97316">{fmt(task.dueDate, 'd MMM')}</Chip>}
      </div>
    </div>
  );
}

function Column({ status, label, color, tasks }: { status: TaskStatus; label: string; color: string; tasks: Task[] }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <div ref={setNodeRef} className={clsx('min-h-48 space-y-2 rounded-3xl bg-soft p-3 transition', isOver && 'ring-4 ring-accent/30')}>
      <div className="flex items-center gap-2 font-black"><span className="h-3 w-3 rounded-full" style={{ background: color }} />{label} <span className="text-muted">({tasks.length})</span></div>
      {tasks.map((t) => <KanbanCard key={t.id} task={t} />)}
    </div>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const { d, graph } = useLife();
  const ui = useUI();
  const nav = useNavigate();
  const [view, setView] = useState<View>('liste');
  const [edit, setEdit] = useState(false);
  const [ms, setMs] = useState('');
  const [res, setRes] = useState({ label: '', url: '' });
  const project = d.projects.find((p) => p.id === id);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }));
  const tasks = useMemo(() => (project ? projectTasks(project, d.tasks) : []), [project, d.tasks]);
  if (!project) return <Empty emoji="🔍" title="Projet introuvable" action={<Link to="/projets" className="btn-primary">Retour</Link>} />;
  const pr = projectProgress(project, d.tasks);
  const goal = project.goalId ? graph.goalById.get(project.goalId) : undefined;
  const save = (patch: Partial<typeof project>) => saveProject({ ...project, ...patch });

  const onDragEnd = async (e: DragEndEvent) => {
    const status = e.over?.id as TaskStatus | undefined;
    if (!status) return;
    const t = tasks.find((x) => x.id === e.active.id);
    if (!t || t.status === status) return;
    if (status === 'done') await completeTask(t.id);
    else if (t.status === 'done') { await reopenTask(t.id); if (status === 'doing') await updateTask(t.id, { status }); }
    else await updateTask(t.id, { status });
  };

  // Timeline : jalons + tâches datées
  const items = [
    ...project.milestones.filter((m) => m.date).map((m) => ({ id: m.id, title: '🏁 ' + m.title, date: m.date!, done: m.done })),
    ...tasks.filter((t) => t.dueDate || t.plannedDate).map((t) => ({ id: t.id, title: t.title, date: (t.plannedDate ?? t.dueDate)!, done: t.status === 'done' })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const tStart = project.startDate ?? items[0]?.date ?? dayKey();
  const tEnd = project.endDate ?? items.at(-1)?.date ?? dayKey(addDays(new Date(), 30));
  const span = Math.max(1, differenceInCalendarDays(parseDay(tEnd), parseDay(tStart)));
  const posOf = (k: string) => Math.min(100, Math.max(0, (differenceInCalendarDays(parseDay(k), parseDay(tStart)) / span) * 100));

  // Arborescence : tâches groupées par chemin d'objectif
  const byPath = new Map<string, Task[]>();
  for (const t of tasks) {
    const k = breadcrumb(graph, t.goalId).map((g) => g.title).join(' › ') || 'Sans objectif';
    byPath.set(k, [...(byPath.get(k) ?? []), t]);
  }

  return (
    <div className="space-y-5">
      <button className="btn-ghost btn-sm" onClick={() => nav(-1)}><ArrowLeft size={16} /> Projets</button>
      <div className="card card-pad flex flex-wrap items-center gap-5" style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${project.color ?? '#7c5cff'} 14%, var(--card)), var(--card) 60%)` }}>
        <ProgressRing value={pr.ratio} size={100} stroke={11} color={project.color}><span className="text-xl font-black">{pct(pr.ratio)}</span></ProgressRing>
        <div className="min-w-0 flex-1 space-y-1">
          <Chip color={PROJECT_STATUS[project.status].color}>{PROJECT_STATUS[project.status].label}</Chip>
          <h1 className="text-2xl font-black">{project.emoji ?? '📁'} {project.title}</h1>
          {project.description && <p className="text-muted">{project.description}</p>}
          {/tik ?tok/i.test(project.title) && <Link to="/tiktok" className="btn-soft btn-sm mt-2">Mes comptes et relevés d’abonnés</Link>}
          {project.finalGoal && <p className="text-sm"><b>Objectif final :</b> {project.finalGoal}</p>}
          {goal && <Link to={`/objectifs/${goal.id}`} className="text-sm font-bold text-accent">🎯 {goal.title}</Link>}
          <div className="text-sm text-muted">{pr.done}/{pr.total} étapes · {minutesLabel(projectMinutes(project, d.tasks, d.sessions))} chronométrées{project.startDate ? ` · ${fmt(project.startDate, 'd MMM')}` : ''}{project.endDate ? ` → ${fmt(project.endDate, 'd MMM yyyy')}` : ''}</div>
        </div>
        <div className="flex gap-2">
          <button className="btn-soft" onClick={() => setEdit(true)}><Pencil size={16} /></button>
          <button className="btn-primary" onClick={() => ui.editTask({ projectIds: [project.id], goalId: project.goalId })}><Plus size={16} /> Tâche</button>
        </div>
      </div>

      <Segmented value={view} onChange={setView} options={[{ value: 'liste', label: 'Liste' }, { value: 'kanban', label: 'Kanban' }, { value: 'arbre', label: 'Arborescence' }, { value: 'timeline', label: 'Timeline' }]} />

      <div className="grid gap-5 lg:grid-cols-[1.5fr_1fr]">
        <div>
          {view === 'liste' && <Card>{tasks.length ? tasks.map((t) => <TaskRow key={t.id} task={t} />) : <p className="text-sm text-muted">Aucune tâche. Ajoutes-en, ou rattache des tâches existantes à ce projet depuis leur fiche.</p>}</Card>}
          {view === 'kanban' && (
            <DndContext sensors={sensors} onDragEnd={onDragEnd}>
              <div className="grid gap-3 sm:grid-cols-3">
                {COLUMNS.map((c) => <Column key={c.status} {...c} tasks={tasks.filter((t) => t.status === c.status)} />)}
              </div>
            </DndContext>
          )}
          {view === 'arbre' && (
            <Card className="space-y-4">
              {[...byPath.entries()].map(([path, ts]) => (
                <div key={path}>
                  <div className="mb-1 text-sm font-black text-muted">🎯 {path}</div>
                  <div className="border-l-2 border-line pl-3">{ts.map((t) => <TaskRow key={t.id} task={t} showPath={false} />)}</div>
                </div>
              ))}
              {!tasks.length && <p className="text-sm text-muted">Aucune tâche.</p>}
            </Card>
          )}
          {view === 'timeline' && (
            <Card>
              <div className="mb-3 flex justify-between text-xs font-bold text-muted"><span>{fmt(tStart, 'd MMM yyyy')}</span><span>{fmt(tEnd, 'd MMM yyyy')}</span></div>
              <div className="relative mb-4 h-2 rounded-full bg-line">
                <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${posOf(dayKey())}%`, background: project.color ?? 'var(--accent)' }} />
              </div>
              <div className="space-y-1.5">
                {items.map((it) => (
                  <div key={it.id} className="relative h-7">
                    <div className={clsx('absolute top-0 flex h-7 items-center whitespace-nowrap rounded-full px-2 text-xs font-bold', it.done ? 'bg-good/20 text-good' : 'bg-accent/15 text-accent')} style={{ left: `min(${posOf(it.date)}%, calc(100% - 9rem))` }}>
                      {fmt(it.date, 'd/MM')} · {it.title}
                    </div>
                  </div>
                ))}
                {!items.length && <p className="text-sm text-muted">Ajoute des dates aux tâches ou aux jalons pour les voir sur la timeline.</p>}
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-5">
          <Card>
            <Section title="🏁 Étapes & jalons">
              {project.milestones.map((m) => (
                <div key={m.id} className="flex items-center gap-2">
                  <Checkbox checked={m.done} onChange={() => save({ milestones: project.milestones.map((x) => (x.id === m.id ? { ...x, done: !x.done } : x)) })} />
                  <span className={clsx('flex-1 text-sm font-semibold', m.done && 'text-muted line-through')}>{m.title}</span>
                  <input type="date" className="input w-36 py-1 text-xs" value={m.date ?? ''} onChange={(e) => save({ milestones: project.milestones.map((x) => (x.id === m.id ? { ...x, date: e.target.value || undefined } : x)) })} />
                  <button className="btn-ghost btn-sm px-1" onClick={() => save({ milestones: project.milestones.filter((x) => x.id !== m.id) })}><Trash2 size={14} /></button>
                </div>
              ))}
              <input className="input" placeholder="Nouvelle étape… (Entrée)" value={ms} onChange={(e) => setMs(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && ms.trim()) { save({ milestones: [...project.milestones, { id: uid(), title: ms.trim(), done: false }] }); setMs(''); } }} />
            </Section>
          </Card>
          <Card>
            <Section title="🔗 Ressources & documents">
              {project.resources.map((r) => (
                <div key={r.id} className="flex items-center gap-2 text-sm">
                  {r.url ? <a href={r.url} target="_blank" rel="noreferrer" className="flex-1 truncate font-bold text-accent">{r.label} <ExternalLink size={12} className="inline" /></a> : <span className="flex-1 font-bold">{r.label}</span>}
                  <button className="btn-ghost btn-sm px-1" onClick={() => save({ resources: project.resources.filter((x) => x.id !== r.id) })}><Trash2 size={14} /></button>
                </div>
              ))}
              <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <input className="input" placeholder="Nom" value={res.label} onChange={(e) => setRes({ ...res, label: e.target.value })} />
                <input className="input" placeholder="Lien (facultatif)" value={res.url} onChange={(e) => setRes({ ...res, url: e.target.value })} />
                <button className="btn-soft" onClick={() => { if (!res.label.trim()) return; save({ resources: [...project.resources, { id: uid(), label: res.label.trim(), url: res.url.trim() || undefined }] }); setRes({ label: '', url: '' }); }}><Plus size={16} /></button>
              </div>
            </Section>
          </Card>
          <Card>
            <Section title="📝 Notes">
              <textarea className="input min-h-32" defaultValue={project.notes ?? ''} onBlur={(e) => save({ notes: e.target.value })} placeholder="Idées, décisions, contacts…" />
            </Section>
          </Card>
          <div className="flex gap-2">
            <button className="btn-soft flex-1" onClick={() => ui.start({ goalId: project.goalId, label: project.title })}><Play size={16} /> Chronométrer</button>
            <button className="btn-ghost text-bad" onClick={async () => { if (await ask('Supprimer ce projet ? Les tâches sont conservées.', { danger: true })) { await deleteProject(project.id); nav('/projets'); } }}><Trash2 size={16} /></button>
          </div>
        </div>
      </div>
      {edit && <ProjectEditor project={project} onClose={() => setEdit(false)} />}
    </div>
  );
}
