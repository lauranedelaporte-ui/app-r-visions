import { useMemo } from 'react';
import type { Goal, ID } from '@/db/types';
import { useLife } from '@/db/hooks';
import { LEVEL_EMOJI } from '@/domain/constants';
import clsx from 'clsx';

/** Liste aplatie de l'arbre des objectifs, avec profondeur (pour les sélecteurs). */
export function useGoalOptions(opts: { exclude?: Set<ID>; includeInactive?: boolean } = {}) {
  const { graph } = useLife();
  return useMemo(() => {
    const out: { goal: Goal; depth: number }[] = [];
    const walk = (parent: ID | 'root', depth: number) => {
      for (const g of graph.children.get(parent) ?? []) {
        if (opts.exclude?.has(g.id)) continue;
        if (!opts.includeInactive && (g.status === 'abandoned' || g.status === 'evolved' || g.suggested)) continue;
        out.push({ goal: g, depth });
        walk(g.id, depth + 1);
      }
    };
    walk('root', 0);
    return out;
  }, [graph, opts.exclude, opts.includeInactive]);
}

export function GoalSelect({ value, onChange, exclude, placeholder = '— Aucun —', className }: { value?: ID | null; onChange: (id: ID | undefined) => void; exclude?: Set<ID>; placeholder?: string; className?: string }) {
  const options = useGoalOptions({ exclude });
  return (
    <select className={clsx('input', className)} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{placeholder}</option>
      {options.map(({ goal, depth }) => (
        <option key={goal.id} value={goal.id}>
          {'   '.repeat(depth)}
          {goal.emoji ?? LEVEL_EMOJI[goal.level]} {goal.title}
        </option>
      ))}
    </select>
  );
}

export function TaskSelect({ value, onChange, exclude, placeholder = '— Aucune —', openOnly = true }: { value?: ID; onChange: (id: ID | undefined) => void; exclude?: Set<ID>; placeholder?: string; openOnly?: boolean }) {
  const { d, graph } = useLife();
  const tasks = d.tasks
    .filter((t) => !exclude?.has(t.id) && !t.suggested && (!openOnly || t.status === 'todo' || t.status === 'doing' || t.id === value))
    .sort((a, b) => a.title.localeCompare(b.title));
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{placeholder}</option>
      {tasks.map((t) => (
        <option key={t.id} value={t.id}>
          {t.title}
          {t.goalId ? ` · ${graph.goalById.get(t.goalId)?.title ?? ''}` : ''}
        </option>
      ))}
    </select>
  );
}

export function CategorySelect({ value, onChange }: { value?: ID; onChange: (id: ID | undefined) => void }) {
  const { d } = useLife();
  return (
    <select className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">— Aucune —</option>
      {d.categories.map((c) => (
        <option key={c.id} value={c.id}>
          {c.emoji} {c.name}
        </option>
      ))}
    </select>
  );
}

export function MultiPick<T extends { id: ID }>({ items, value, onChange, label }: { items: T[]; value: ID[]; onChange: (v: ID[]) => void; label: (t: T) => string }) {
  if (!items.length) return <div className="text-sm text-muted">Rien à sélectionner pour l’instant.</div>;
  return (
    <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
      {items.map((it) => {
        const on = value.includes(it.id);
        return (
          <button
            key={it.id}
            type="button"
            onClick={() => onChange(on ? value.filter((x) => x !== it.id) : [...value, it.id])}
            className={clsx('rounded-full border-2 px-3 py-1 text-xs font-bold transition', on ? 'border-accent bg-accent/10 text-accent' : 'border-line text-muted')}
          >
            {label(it)}
          </button>
        );
      })}
    </div>
  );
}
