import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronRight, Plus, ListPlus, Play, Search, ChevronsDownUp, ChevronsUpDown } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Goal, ID } from '@/db/types';
import { Chip, Empty, PageHeader, ProgressBar, Segmented } from '@/ui/kit';
import { LEVEL_EMOJI, LEVEL_SHORT, STATUS_COLOR, STATUS_LABEL, childLevel } from '@/domain/constants';
import { useUI } from '@/components/UIProvider';
import TaskRow from '@/components/TaskRow';
import { canMoveGoal } from '@/domain/tree';
import { moveGoal } from '@/db/actions';
import { pct } from '@/lib/util';
import { toast } from '@/lib/events';

type Filter = 'active' | 'all' | 'archived';

const visible = (g: Goal, f: Filter) => (f === 'all' ? true : f === 'active' ? g.status === 'active' || g.status === 'paused' : g.status !== 'active' && g.status !== 'paused');

function Node({ goal, depth, filter, showTasks, open, toggle, query, dragging, setDragging }: {
  goal: Goal; depth: number; filter: Filter; showTasks: boolean; open: Set<ID>; toggle: (id: ID) => void; query: string;
  dragging: ID | null; setDragging: (id: ID | null) => void;
}) {
  const { graph, progress } = useLife();
  const ui = useUI();
  const kids = (graph.children.get(goal.id) ?? []).filter((k) => visible(k, filter) || k.suggested);
  const tasks = (graph.tasksByGoal.get(goal.id) ?? []).filter((t) => t.status !== 'dropped');
  const isOpen = open.has(goal.id) || !!query;
  const p = progress.get(goal.id)!;
  const hasChildren = kids.length > 0 || (showTasks && tasks.length > 0);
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
          'group my-1 flex items-center gap-1.5 rounded-2xl border-2 bg-card px-1 py-1.5 transition sm:my-1.5 sm:gap-3 sm:px-3 sm:py-2',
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
            <span className="line-clamp-2 break-words font-extrabold leading-snug">{goal.title}</span>
            <Chip>{LEVEL_SHORT[goal.level]}</Chip>
            {goal.status !== 'active' && <Chip color={STATUS_COLOR[goal.status]}>{STATUS_LABEL[goal.status]}</Chip>}
            {goal.suggested && <Chip color="#7c5cff">✨ Proposition</Chip>}
          </div>
          <div className="mt-1 flex items-center gap-2">
            <ProgressBar value={p.periodic ? p.ratio : p.capped} color={goal.color} height={8} className="max-w-56 flex-1" />
            <span className="shrink-0 whitespace-nowrap text-xs font-black text-muted">{pct(p.periodic ? p.ratio : p.capped)}</span>
          </div>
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
        </div>
      </div>
      {isOpen && (
        <div>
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
  const [showTasks, setShowTasks] = useState(true);
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState<ID | null>(null);
  const roots = (graph.children.get('root') ?? []).filter((g) => visible(g, filter) || g.suggested);
  const [open, setOpen] = useState<Set<ID>>(() => new Set(d.goals.filter((g) => ['vision', '10y', '5y', 'year'].includes(g.level)).map((g) => g.id)));
  const toggle = (id: ID) => setOpen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const orphanTasks = useMemo(() => d.tasks.filter((t) => !t.goalId && t.status !== 'done' && t.status !== 'dropped'), [d.tasks]);

  return (
    <div>
      <PageHeader
        title="Objectifs"
        emoji="🪆"
        subtitle="Des rêves à 10 ans jusqu’à la tâche du jour : chaque petite action sait à quoi elle contribue."
        actions={<button className="btn-primary" onClick={() => ui.editGoal({ level: roots.length ? 'year' : '10y' })}><Plus size={18} /> Nouvel objectif</button>}
      />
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
          className="card card-pad"
          onDragOver={(e) => dragging && e.preventDefault()}
          onDrop={async (e) => { if (dragging && e.target === e.currentTarget) { await moveGoal(dragging, null); toast('Objectif placé à la racine.', 'good'); } }}
        >
          {roots.map((g) => (
            <Node key={g.id} goal={g} depth={0} filter={filter} showTasks={showTasks} open={open} toggle={toggle} query={query} dragging={dragging} setDragging={setDragging} />
          ))}
          <p className="mt-3 hidden text-xs text-muted sm:block">Astuce : glisse un objectif sur un autre pour le déplacer (toute sa branche suit). Dépose-le ici, dans le vide, pour en faire une racine.</p>
        </div>
      )}

      {orphanTasks.length > 0 && (
        <div className="card card-pad mt-5">
          <div className="h-section mb-2">📥 Tâches non rattachées ({orphanTasks.length})</div>
          <p className="mb-2 text-sm text-muted">Ouvre une tâche pour la relier à un objectif : son temps comptera alors pour lui.</p>
          {orphanTasks.map((t) => <TaskRow key={t.id} task={t} />)}
        </div>
      )}
    </div>
  );
}
