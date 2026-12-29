import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronRight, Plus, ListPlus, Play, Search, ChevronsDownUp, ChevronsUpDown, Trash2, FolderKanban } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Goal, ID, Project } from '@/db/types';
import { Chip, Empty, PageHeader, ProgressBar, Segmented } from '@/ui/kit';
import { LEVEL_EMOJI, LEVEL_SHORT, STATUS_COLOR, STATUS_LABEL, childLevel } from '@/domain/constants';
import { useUI } from '@/components/UIProvider';
import GoalBoard from '@/components/GoalBoard';
import { progressText } from '@/domain/progress';
import TaskRow from '@/components/TaskRow';
import { canMoveGoal } from '@/domain/tree';
import { deleteGoal, moveGoal } from '@/db/actions';
import { ask } from '@/lib/dialog';
import { projectProgress } from '@/domain/projects';
import { local, pct } from '@/lib/util';
import { toast } from '@/lib/events';

type Filter = 'active' | 'all' | 'archived';
const VIEW_KEY = 'lifeos-goals-view';
const OPEN_KEY = 'lifeos-goals-open';

export async function confirmDeleteGoal(goal: Goal) {
  if (!(await ask(`Supprimer « ${goal.title} » ?\n\nSes sous-objectifs, projets et tâches ne sont pas supprimés : ils remontent d’un niveau.\n\nAstuce : « Abandonné volontairement » (dans l’objectif) le garde dans tes archives.`, { danger: true, ok: 'Supprimer' }))) return;
  await deleteGoal(goal.id);
  toast('Objectif supprimé.', 'good');
}

function ProjectRow({ project }: { project: Project }) {
  const { d } = useLife();
  const pr = projectProgress(project, d.tasks);
  return (
    <Link to={`/projets/${project.id}`} className="my-1 flex items-center gap-2 rounded-2xl border-2 border-transparent bg-soft/60 px-2 py-1.5 hover:border-line sm:px-3">
      <span className="shrink-0 text-lg">{project.emoji ?? '📁'}</span>
      <span className="min-w-0 flex-1 truncate font-bold">{project.title}</span>
      <Chip>Projet</Chip>
      {pr.total > 0 && <span className="shrink-0 text-xs font-black text-muted">{pct(pr.ratio)}</span>}
    </Link>
  );
}

const visible = (g: Goal, f: Filter) => (f === 'all' ? true : f === 'active' ? g.status === 'active' || g.status === 'paused' : g.status !== 'active' && g.status !== 'paused');

function Node({ goal, depth, filter, showTasks, open, toggle, query, dragging, setDragging }: {
  goal: Goal; depth: number; filter: Filter; showTasks: boolean; open: Set<ID>; toggle: (id: ID) => void; query: string;
  dragging: ID | null; setDragging: (id: ID | null) => void;
}) {
  const { graph, progress } = useLife();
  const ui = useUI();
  const kids = (graph.children.get(goal.id) ?? []).filter((k) => visible(k, filter) || k.suggested);
  const { d } = useLife();
  const tasks = (graph.tasksByGoal.get(goal.id) ?? []).filter((t) => t.status !== 'dropped');
  const openTasks = tasks.filter((t) => t.status !== 'done');
  const projects = d.projects.filter((x) => x.goalId === goal.id && x.status !== 'archived');
  const isOpen = open.has(goal.id) || !!query;
  const p = progress.get(goal.id)!;
  const hasChildren = kids.length > 0 || projects.length > 0 || (showTasks && tasks.length > 0);
  const summary = [kids.length && `${kids.length} sous-objectif${kids.length > 1 ? 's' : ''}`, projects.length && `${projects.length} projet${projects.length > 1 ? 's' : ''}`, openTasks.length && `${openTasks.length} tâche${openTasks.length > 1 ? 's' : ''}`].filter(Boolean).join(' · ');
  const [over, setOver] = useState(false);
  const matches = !query || goal.title.toLowerCase().includes(query.toLowerCase());
  const childMatches = (id: ID): boolean => (graph.children.get(id) ?? []).some((c) => c.title.toLowerCase().includes(query.toLowerCase()) || childMatches(c.id)) || (graph.tasksByGoal.get(id) ?? []).some((t) => t.title.toLowerCase().includes(query.toLowerCase()));
  if (query && !matches && !childMatches(goal.id)) return null;

  return (
    <div className={clsx(depth > 0 && 'ml-2 border-l-2 border-line pl-1.5 sm:ml-5 sm:pl-4')}>
      <div
        draggable
        onDragStart={(e) => { e.stopPropagation(); setDragging(goal.id); }}
        onDragEnd={() => setDragging(null)}
        onDragOver={(e) => { if (dragging && dragging !== goal.id) { e.preventDefault(); setOver(true); } }}
        onDragLeave={() => setOver(false)}
        onDrop={async (e) => {
          e.preventDefault(); e.stopPropagation(); setOver(false);
          if (!dragging) return;
          if (!canMoveGoal(graph, dragging, goal.id)) return toast('Impossible : un objectif ne peut pas être placé sous un de ses propres sous-objectifs.', 'warn');
          await moveGoal(dragging, goal.id);
          toast('Objectif déplacé — toute sa branche a suivi.', 'good');
        }}
        className={clsx(
          'goal-row group my-1 flex items-center gap-1.5 rounded-2xl border-2 bg-veil/10 px-1 py-1.5 transition sm:my-1.5 sm:gap-3 sm:px-3 sm:py-2',
          over ? 'border-accent bg-accent/5' : 'border-transparent hover:border-line',
          goal.suggested && 'border-dashed border-accent/50 bg-accent/5',
          (goal.status === 'abandoned' || goal.status === 'evolved') && 'opacity-60',
        )}
      >
        <button className={clsx('grid h-7 w-6 shrink-0 sm:w-7 place-items-center rounded-lg text-muted transition', !hasChildren && 'invisible')} onClick={() => toggle(goal.id)} aria-label="Déplier">
          <ChevronRight size={18} className={clsx('transition', isOpen && 'rotate-90')} />
        </button>
        <span className="shrink-0 text-lg sm:text-xl">{goal.emoji ?? LEVEL_EMOJI[goal.level]}</span>
        <Link to={`/objectifs/${goal.id}`} className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2">
            <span className="t-name line-clamp-2 break-words font-extrabold leading-snug">{goal.title}</span>
            <Chip>{LEVEL_SHORT[goal.level]}</Chip>
            {goal.status !== 'active' && <Chip color={STATUS_COLOR[goal.status]}>{STATUS_LABEL[goal.status]}</Chip>}
            {goal.suggested && <Chip color="#7c5cff">Proposition</Chip>}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <ProgressBar value={p.periodic ? p.ratio : p.capped} color={goal.color} height={8} className="max-w-56 flex-1" />
            <span className="shrink-0 whitespace-nowrap text-xs font-black text-muted">{progressText(p)}</span>
          </div>
          {!isOpen && summary && <div className="mt-0.5 text-xs font-semibold text-muted">{summary}</div>}
        </Link>
        <div className="flex shrink-0 gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100">
          {childLevel(goal.level) && (
            <button className="btn-ghost btn-sm px-1.5 sm:px-2" title="Ajouter un sous-objectif" onClick={() => { ui.editGoal({ parentId: goal.id, level: childLevel(goal.level)!, categoryId: goal.categoryId, color: goal.color }); }}>
              <Plus size={16} />
            </button>
          )}
          <button className="btn-ghost btn-sm hidden px-2 sm:inline-flex" title="Ajouter une tâche" onClick={() => ui.editTask({ goalId: goal.id, categoryId: goal.categoryId })}>
            <ListPlus size={16} />
          </button>
          <button className="btn-ghost btn-sm hidden px-2 sm:inline-flex" title="Chronométrer" onClick={() => ui.start({ goalId: goal.id })}>
            <Play size={15} />
          </button>
          <button className="btn-ghost btn-sm px-1.5 text-muted hover:text-bad sm:px-2" title="Supprimer cet objectif" aria-label={`Supprimer ${goal.title}`} onClick={() => confirmDeleteGoal(goal)}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      {isOpen && (
        <div>
          {projects.length > 0 && (
            <div className="ml-3 border-l-2 border-line pl-2 sm:ml-5 sm:pl-3">
              {projects.map((x) => <ProjectRow key={x.id} project={x} />)}
            </div>
          )}
          {kids.map((k) => (
            <Node key={k.id} goal={k} depth={depth + 1} filter={filter} showTasks={showTasks} open={open} toggle={toggle} query={query} dragging={dragging} setDragging={setDragging} />
          ))}
          {showTasks && tasks.length > 0 && (
            <div className="ml-3 border-l-2 border-dashed border-line pl-2 sm:ml-5 sm:pl-3">
              {tasks.filter((t) => !query || t.title.toLowerCase().includes(query.toLowerCase())).map((t) => <TaskRow key={t.id} task={t} showPath={false} />)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function Goals() {
  const { d, graph } = useLife();
  const ui = useUI();
  const [filter, setFilter] = useState<Filter>('active');
  const [view, setViewRaw] = useState<'cards' | 'tree'>(() => (local.get(VIEW_KEY) === 'tree' ? 'tree' : 'cards'));
  const setView = (v: 'cards' | 'tree') => { setViewRaw(v); local.set(VIEW_KEY, v); };
  const [showTasks, setShowTasks] = useState(true);
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState<ID | null>(null);
  const roots = (graph.children.get('root') ?? []).filter((g) => visible(g, filter) || g.suggested);
  // Tout est replié par défaut ; on se souvient de ce que tu as ouvert.
  const [open, setOpenRaw] = useState<Set<ID>>(() => { try { return new Set(JSON.parse(local.get(OPEN_KEY) ?? '[]')); } catch { return new Set(); } });
  const setOpen = (fn: Set<ID> | ((s: Set<ID>) => Set<ID>)) => setOpenRaw((s) => { const n = typeof fn === 'function' ? fn(s) : fn; local.set(OPEN_KEY, JSON.stringify([...n])); return n; });
  const toggle = (id: ID) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const orphanProjects = d.projects.filter((x) => (!x.goalId || !graph.goalById.has(x.goalId)) && x.status !== 'archived' && x.status !== 'done');
  const orphanTasks = useMemo(() => d.tasks.filter((t) => !t.goalId && t.status !== 'done' && t.status !== 'dropped'), [d.tasks]);

  return (
    <div>
      <PageHeader
        title="Objectifs"
        emoji="🪆"
        subtitle="Des rêves à 10 ans jusqu’à la tâche du jour : chaque petite action sait à quoi elle contribue."
        actions={<button className="btn-primary" onClick={() => ui.editGoal({ level: roots.length ? 'year' : '10y' })}><Plus size={18} /> Nouvel objectif</button>}
      />
      <Segmented className="mb-4" value={view} onChange={setView} options={[{ value: 'cards', label: 'Cartes' }, { value: 'tree', label: 'Arbre' }]} />
      {view === 'cards' ? <GoalBoard /> : (<>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Segmented value={filter} onChange={setFilter} options={[{ value: 'active', label: 'En cours' }, { value: 'all', label: 'Tous' }, { value: 'archived', label: 'Archivés' }]} />
        <div className="relative min-w-44 flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input className="input pl-9" placeholder="Rechercher…" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <button className="btn-soft btn-sm" onClick={() => setShowTasks((x) => !x)}>{showTasks ? 'Masquer' : 'Afficher'} les tâches</button>
        <button className="btn-ghost btn-sm" onClick={() => setOpen(new Set(d.goals.map((g) => g.id)))} title="Tout déplier"><ChevronsUpDown size={16} /></button>
        <button className="btn-ghost btn-sm" onClick={() => setOpen(new Set())} title="Tout replier"><ChevronsDownUp size={16} /></button>
      </div>

      {roots.length === 0 ? (
        <Empty emoji="🪆" title="Ton arbre d’objectifs est vide" action={<button className="btn-primary" onClick={() => ui.editGoal({ level: '10y' })}>Définir mon objectif à 10 ans</button>}>
          Commence par le plus grand : ta vision ou ton objectif à 10 ans. Tu pourras ensuite le découper automatiquement en étapes.
        </Empty>
      ) : (
        <div
          className="space-y-3"
          onDragOver={(e) => dragging && e.preventDefault()}
          onDrop={async (e) => { if (dragging && e.target === e.currentTarget) { await moveGoal(dragging, null); toast('Objectif placé à la racine.', 'good'); } }}
        >
          {/* une boîte par grand objectif */}
          {roots.map((g) => (
            <div key={g.id} className="card px-1 py-1 sm:px-3 sm:py-2" style={{ borderLeft: `6px solid ${g.color ?? 'var(--accent)'}` }}>
              <Node goal={g} depth={0} filter={filter} showTasks={showTasks} open={open} toggle={toggle} query={query} dragging={dragging} setDragging={setDragging} />
            </div>
          ))}
          <p className="hidden text-xs text-muted sm:block">Astuce : touche ▸ pour ouvrir une boîte. Glisse un objectif sur un autre pour le déplacer (toute sa branche suit). 🗑️ pour supprimer.</p>
        </div>
      )}

      {orphanProjects.length > 0 && (
        <details className="card card-pad mt-5">
          <summary className="h-section cursor-pointer"><FolderKanban size={18} className="mr-1 inline" /> Projets pas encore reliés à un objectif ({orphanProjects.length})</summary>
          <p className="my-2 text-sm text-muted">Ouvre un projet puis « Modifier » → « Contribue à l’objectif » pour le ranger dans la bonne boîte. Tu peux aussi le faire d’un coup depuis la page Projets.</p>
          {orphanProjects.map((x) => <ProjectRow key={x.id} project={x} />)}
        </details>
      )}

      {orphanTasks.length > 0 && (
        <details className="card card-pad mt-5">
          <summary className="h-section cursor-pointer">Tâches non rattachées ({orphanTasks.length})</summary>
          <p className="mb-2 text-sm text-muted">Ouvre une tâche pour la relier à un objectif : son temps comptera alors pour lui.</p>
          {orphanTasks.map((t) => <TaskRow key={t.id} task={t} />)}
        </details>
      )}
      </>)}
    </div>
  );
}
