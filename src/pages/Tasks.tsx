import { useMemo, useState, type ReactNode } from 'react';
import { Plus, Wand2 } from 'lucide-react';
import { differenceInCalendarDays } from 'date-fns';
import type { Task } from '@/db/types';
import { useLife } from '@/db/hooks';
import { Card, PageHeader, Section } from '@/ui/kit';
import TaskRow from '@/components/TaskRow';
import { useUI } from '@/components/UIProvider';
import { AutoPlanDialog } from '@/components/agenda/PlannerDialogs';
import { dayKey } from '@/lib/util';
import { byPriority, laterBucket, taskDate, taskHorizon, type Horizon } from '@/domain/horizon';
import { missedTasks } from '@/domain/missed';

type Key = Horizon | 'missed';
const SECTIONS: { key: Key; title: string; hint: string; folded?: boolean }[] = [
  { key: 'missed', title: '🔁 À rattraper en priorité', hint: 'Prévues ces derniers jours, pas encore faites. Elles passent avant le reste, et « Caler mes tâches » les replace en premier.' },
  { key: 'week', title: '📅 Cette semaine', hint: 'À faire d’ici dimanche (ou déjà en retard). Les plus importantes en premier.' },
  { key: 'month', title: '🗓️ Ce mois-ci', hint: 'Avant la fin du mois.' },
  { key: 'nodate', title: '📋 Sans date', hint: 'À caser quand tu as un moment. Les plus importantes en premier.' },
  { key: 'later', title: '⏳ Plus tard', hint: 'Des dates lointaines : rangées ici pour que tu n’aies pas à y penser maintenant.', folded: true },
  { key: 'someday', title: '💭 Un jour', hint: 'Des idées, pas pressé : je ne les cale pas dans l’agenda.', folded: true },
];

const LATER: { key: ReturnType<typeof laterBucket>; title: string }[] = [
  { key: 'next-month', title: 'Le mois prochain' },
  { key: 'year', title: 'Dans l’année' },
  { key: 'beyond', title: 'Dans plus d’un an' },
];

/** Toutes mes tâches, rangées par moment : cette semaine, ce mois, sans date, plus tard, un jour. */
export default function Tasks() {
  const { d } = useLife();
  const ui = useUI();
  const [title, setTitle] = useState('');
  const [auto, setAuto] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const today = dayKey();

  const { groups, done } = useMemo(() => {
    const todo = d.tasks.filter((t) => !t.suggested && (t.status === 'todo' || t.status === 'doing'));
    const missed = missedTasks(d.tasks, d.blocks);
    const groups = new Map<Key, Task[]>(SECTIONS.map((s) => [s.key, []]));
    for (const t of todo) groups.get(missed.has(t.id) ? 'missed' : taskHorizon(t, today))!.push(t);
    for (const [k, list] of groups) list.sort(k === 'later' ? (a, b) => (taskDate(a) ?? '').localeCompare(taskDate(b) ?? '') : byPriority);
    const done = d.tasks.filter((t) => t.status === 'done' && t.completedAt && differenceInCalendarDays(new Date(), new Date(t.completedAt)) <= 7)
      .sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''));
    return { groups, done };
  }, [d.tasks, d.blocks, today]);

  const add = () => {
    ui.editTask({ title: title.trim() || undefined });
    setTitle('');
  };
  const count = (k: Key) => groups.get(k)!.length;
  const soon = count('missed') + count('week') + count('month') + count('nodate');
  const toggle = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const list = (ts: Task[]) => <Card className="space-y-1">{ts.map((t) => <TaskRow key={t.id} task={t} />)}</Card>;

  return (
    <div>
      <PageHeader
        title="Mes tâches"
        emoji="✅"
        subtitle="Vide ta tête ici. Je range tout par moment : ce qui est pour cette semaine, ce mois-ci, et ce qui peut attendre."
        actions={<button className="btn-primary" onClick={() => setAuto(true)}><Wand2 size={16} /> Caler mes tâches dans l’agenda</button>}
      />

      <Card className="mb-5">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="input flex-1" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex. Envoyer la facture du dentiste à la Sécu" />
          <button className="btn-primary" type="submit"><Plus size={16} /> Ajouter</button>
        </form>
      </Card>

      {soon === 0 && <p className="mb-5 text-sm text-muted">Rien pour les semaines qui viennent. Ajoute ce qui te passe par la tête 🙂</p>}

      <div className="space-y-6">
        {SECTIONS.filter((s) => count(s.key)).map((s) => {
          const ts = groups.get(s.key)!;
          const shown = s.folded ? !!open[s.key] : true;
          let body: ReactNode = null;
          if (shown && s.key === 'later') {
            body = LATER.map((b) => {
              const sub = ts.filter((t) => laterBucket(t, today) === b.key);
              return sub.length ? <div key={b.key} className="space-y-2"><div className="label">{b.title} ({sub.length})</div>{list(sub)}</div> : null;
            });
          } else if (shown) body = list(ts);
          return (
            <Section
              key={s.key}
              title={<>{s.title} <span className="text-sm font-bold text-muted">({ts.length})</span></>}
              action={s.folded ? <button className="btn-ghost btn-sm" onClick={() => toggle(s.key)}>{shown ? 'Masquer' : 'Voir'}</button> : undefined}
            >
              <p className="-mt-2 text-xs text-muted">{s.hint}</p>
              {body && <div className="space-y-4">{body}</div>}
            </Section>
          );
        })}
        {done.length > 0 && (
          <Section title={<>✅ Faites cette semaine <span className="text-sm font-bold text-muted">({done.length})</span></>} action={<button className="btn-ghost btn-sm" onClick={() => toggle('done')}>{open.done ? 'Masquer' : 'Voir'}</button>}>
            {open.done && <Card className="space-y-1">{done.map((t) => <TaskRow key={t.id} task={t} compact />)}</Card>}
          </Section>
        )}
      </div>
      {auto && <AutoPlanDialog onClose={() => setAuto(false)} />}
    </div>
  );
}
