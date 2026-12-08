import { useMemo, useState } from 'react';
import { Plus, Wand2 } from 'lucide-react';
import { differenceInCalendarDays } from 'date-fns';
import type { Task } from '@/db/types';
import { useLife } from '@/db/hooks';
import { Card, PageHeader, Section } from '@/ui/kit';
import TaskRow from '@/components/TaskRow';
import { useUI } from '@/components/UIProvider';
import { AutoPlanDialog } from '@/components/agenda/PlannerDialogs';
import { dayKey, parseDay } from '@/lib/util';

type Group = { key: string; title: string; hint: string; tasks: Task[] };

/** Toutes mes tâches, triées : urgent, impact, rapide, le reste, et les idées « un jour ». */
export default function Tasks() {
  const { d } = useLife();
  const ui = useUI();
  const [title, setTitle] = useState('');
  const [auto, setAuto] = useState(false);
  const [showDone, setShowDone] = useState(false);
  const today = dayKey();

  const { groups, done } = useMemo(() => {
    const open = d.tasks.filter((t) => !t.suggested && (t.status === 'todo' || t.status === 'doing'));
    const soon = (t: Task) => !!t.dueDate && differenceInCalendarDays(parseDay(t.dueDate), parseDay(today)) <= 7;
    const byDue = (a: Task, b: Task) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || a.order - b.order;
    const taken = new Set<string>();
    const pick = (f: (t: Task) => boolean) => open.filter((t) => !taken.has(t.id) && f(t)).map((t) => (taken.add(t.id), t));
    const gs: Group[] = [
      { key: 'urgent', title: '⏰ Urgent', hint: 'Une date limite approche', tasks: pick((t) => t.urgency === 3 || soon(t)).sort(byDue) },
      { key: 'impact', title: '🌱 Impact', hint: 'Ça change vraiment quelque chose', tasks: pick((t) => t.importance === 3).sort(byDue) },
      { key: 'quick', title: '⚡ Rapides', hint: 'Moins de 15 min : parfait entre deux trucs', tasks: pick((t) => t.flexibility !== 'optional' && !!t.estimateMin && t.estimateMin <= 15).sort(byDue) },
      { key: 'rest', title: '📋 À faire', hint: 'Le reste, sans urgence', tasks: pick((t) => t.flexibility !== 'optional').sort(byDue) },
      { key: 'someday', title: '💭 Un jour', hint: 'Des idées, pas pressé : je ne les cale pas dans l’agenda', tasks: pick(() => true).sort(byDue) },
    ];
    const done = d.tasks.filter((t) => t.status === 'done' && t.completedAt && differenceInCalendarDays(new Date(), new Date(t.completedAt)) <= 7)
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return { groups: gs, done };
  }, [d.tasks, today]);

  const add = () => {
    ui.editTask({ title: title.trim() || undefined });
    setTitle('');
  };
  const count = groups.reduce((n, g) => n + g.tasks.length, 0);

  return (
    <div>
      <PageHeader
        title="Mes tâches"
        emoji="✅"
        subtitle="Vide ta tête ici. Pour chaque tâche je te demande si elle a de l’impact, si elle est urgente (et pour quand), puis je la cale dans ton agenda."
        actions={<button className="btn-primary" onClick={() => setAuto(true)}><Wand2 size={16} /> Caler mes tâches dans l’agenda</button>}
      />

      <Card className="mb-5">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="input flex-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Envoyer la facture du dentiste à la Sécu" />
          <button className="btn-primary" type="submit"><Plus size={16} /> Ajouter</button>
        </form>
      </Card>

      {count === 0 && <p className="mb-5 text-sm text-muted">Rien en attente. Ajoute ce qui te passe par la tête 🙂</p>}

      <div className="space-y-6">
        {groups.filter((g) => g.tasks.length).map((g) => (
          <Section key={g.key} title={<>{g.title} <span className="text-sm font-bold text-muted">({g.tasks.length})</span></>}>
            <p className="-mt-2 text-xs text-muted">{g.hint}</p>
            <Card className="space-y-1">{g.tasks.map((t) => <TaskRow key={t.id} task={t} />)}</Card>
          </Section>
        ))}
        {done.length > 0 && (
          <Section title={<>✅ Faites cette semaine <span className="text-sm font-bold text-muted">({done.length})</span></>} action={<button className="btn-ghost btn-sm" onClick={() => setShowDone((x) => !x)}>{showDone ? 'Masquer' : 'Voir'}</button>}>
            {showDone && <Card className="space-y-1">{done.map((t) => <TaskRow key={t.id} task={t} compact />)}</Card>}
          </Section>
        )}
      </div>
      {auto && <AutoPlanDialog onClose={() => setAuto(false)} />}
    </div>
  );
}
