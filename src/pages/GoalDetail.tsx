import { useMemo, useState } from 'react';
import Cover from '@/components/Cover';
import { toneOfArt } from '@/lib/tone';
import { defaultArt } from '@/domain/goalBoard';
import { GoalFill, GoalShares, useBoardPrefs } from '@/components/GoalCard';
import Gauge from '@/components/Gauge';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Play, Plus, Sparkles, Check, X, Wand2, Trash2, ListPlus } from 'lucide-react';
import { LineChart, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine } from 'recharts';
import { addDays } from 'date-fns';
import { useLife } from '@/db/hooks';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import type { Goal, GoalStatus } from '@/db/types';
import { Card, Chip, Empty, Field, Modal, ProgressBar, Segmented, Section, Checkbox } from '@/ui/kit';
import { LEVEL_EMOJI, LEVEL_LABEL, LEVEL_SHORT, METHOD_LABEL, STATUS_COLOR, STATUS_LABEL, WHY_QUESTIONS, childLevel, DATE_KIND_LABEL } from '@/domain/constants';
import { breadcrumb, subtreeIds, sessionGoalId } from '@/domain/tree';
import { pace, progressText, goalMinutes } from '@/domain/progress';
import { proposeChildren, distributeTowardsDeadline } from '@/domain/breakdown';
import { useUI } from '@/components/UIProvider';
import TaskRow from '@/components/TaskRow';
import { acceptGoal, addGoalProposals, addSuggestedTasks, createGoal, deleteGoal, rejectGoal, setGoalStatus, updateGoal, acceptTask, deleteTask } from '@/db/actions';
import { dayKey, fmt, minutesLabel, pct, uid, parseDay, sum } from '@/lib/util';
import { weekRange, monthRange } from '@/domain/periods';
import { ImageUpload, StoredAudio, StoredImage, VoiceRecorder, DeleteFileButton } from '@/components/Media';
import { HBar } from '@/components/charts';
import { toast } from '@/lib/events';
import { sessionLabel } from '@/domain/time';
import { ask } from '@/lib/dialog';

type Tab = 'contenu' | 'pourquoi' | 'planifier' | 'temps' | 'historique';

function StatusDialog({ goal, target, onClose }: { goal: Goal; target: GoalStatus; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [newTitle, setNewTitle] = useState(goal.title);
  const nav = useNavigate();
  const texts: Record<GoalStatus, string> = {
    done: 'Bravo ! Qu’est-ce que cette réussite t’a appris ?',
    paused: 'Mettre en pause, c’est choisir ses priorités. Pourquoi maintenant ?',
    abandoned: 'Abandonner volontairement un objectif n’est pas un échec : c’est une décision. Qu’est-ce qui ne te correspond plus ?',
    evolved: 'Ton objectif évolue. L’ancienne version est conservée dans tes archives. Comment se reformule-t-il ?',
    active: 'Tu reprends cet objectif. Qu’est-ce qui a changé ?',
  };
  return (
    <Modal open onClose={onClose} title={`${STATUS_LABEL[target]}`} footer={
      <>
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => {
          if (target === 'evolved') {
            const id = await createGoal({ ...goal, id: undefined, title: newTitle, status: 'active', createdAt: undefined, updatedAt: undefined, statusReason: undefined, evolvedIntoId: undefined } as unknown as Goal);
            await setGoalStatus(goal.id, 'evolved', reason, id);
            onClose();
            nav(`/objectifs/${id}`);
            return;
          }
          await setGoalStatus(goal.id, target, reason);
          onClose();
        }}>Confirmer</button>
      </>
    }>
      <div className="space-y-4">
        <p className="text-sm text-muted">{texts[target]}</p>
        {target === 'evolved' && (
          <Field label="Nouvelle formulation">
            <input className="input font-bold" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} />
          </Field>
        )}
        <Field label="Raison (conservée dans ton évolution)">
          <textarea className="input min-h-20" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        {target === 'evolved' && <p className="text-xs text-muted">Les sous-objectifs et tâches restent attachés à l’ancienne version (archivée). Tu pourras déplacer ceux que tu gardes.</p>}
      </div>
    </Modal>
  );
}

function WhyTab({ goal }: { goal: Goal }) {
  const [why, setWhy] = useState<Record<string, string>>(goal.why ?? {});
  const [quote, setQuote] = useState(goal.whyQuote ?? '');
  const save = () => updateGoal(goal.id, { why, whyQuote: quote || undefined });
  const files = goal.whyFileIds ?? [];
  const addFile = (id: string) => updateGoal(goal.id, { whyFileIds: [...files, id] });
  const removeFile = (id: string) => updateGoal(goal.id, { whyFileIds: files.filter((x) => x !== id) });
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted">Tes réponses réapparaîtront, discrètement, quand une tâche liée sera difficile à commencer (bouton 💡 sur tes priorités).</p>
      {WHY_QUESTIONS.map((q) => (
        <Field key={q.key} label={q.q}>
          <textarea className="input min-h-16" value={why[q.key] ?? ''} onChange={(e) => setWhy({ ...why, [q.key]: e.target.value })} onBlur={save} />
        </Field>
      ))}
      <Field label="Une citation qui me porte">
        <input className="input" value={quote} onChange={(e) => setQuote(e.target.value)} onBlur={save} />
      </Field>
      <div className="space-y-2">
        <div className="label">Photos & notes vocales</div>
        <div className="flex flex-wrap gap-2">
          <ImageUpload ownerType="goal" ownerId={goal.id} onSaved={addFile} />
          <VoiceRecorder ownerType="goal" ownerId={goal.id} onSaved={addFile} />
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {files.map((id) => (
            <FileTile key={id} id={id} onRemove={() => removeFile(id)} />
          ))}
        </div>
      </div>
    </div>
  );
}

function FileTile({ id, onRemove }: { id: string; onRemove: () => void }) {
  const file = useLiveQuery(() => db.files.get(id), [id]);
  const kind = file ? (file.mime.startsWith('image') ? 'image' : 'audio') : null;
  return (
    <div className="relative rounded-2xl bg-soft p-2">
      {kind === 'image' && <StoredImage id={id} className="h-36 w-full rounded-xl object-cover" />}
      {kind === 'audio' && <StoredAudio id={id} />}
      <div className="absolute right-1 top-1"><DeleteFileButton id={id} onDeleted={onRemove} /></div>
    </div>
  );
}

function PlanTab({ goal }: { goal: Goal }) {
  const { d, graph } = useLife();
  const [items, setItems] = useState('');
  const [steps, setSteps] = useState('');
  const [from, setFrom] = useState(dayKey());
  const [deadline, setDeadline] = useState(goal.targetDate ?? dayKey(addDays(new Date(), 10)));
  const [review, setReview] = useState(1);
  const [rest, setRest] = useState(0);
  const lines = items.split('\n').map((s) => s.trim()).filter(Boolean);
  const result = lines.length ? distributeTowardsDeadline({ items: lines, steps: steps.split(',').map((s) => s.trim()).filter(Boolean), from: parseDay(from), deadline: parseDay(deadline), availability: d.settings.availability, reviewDays: review, restEvery: rest }) : null;
  const suggestedTasks = d.tasks.filter((t) => t.suggested && t.goalId && subtreeIds(graph, goal.id).has(t.goalId));
  const kids = (graph.children.get(goal.id) ?? []).filter((k) => k.status !== 'abandoned' && k.status !== 'evolved');
  const fillFromChildren = () => setItems(kids.map((k) => k.title).join('\n'));

  return (
    <div className="space-y-5">
      <div className="rounded-3xl bg-soft p-4">
        <div className="t-name font-black">Répartir avant une échéance</div>
        <p className="mt-1 text-sm text-muted">Ex. 8 chapitres à réviser avant un contrôle dans 10 jours : l’application calcule une répartition réaliste, garde du temps pour une révision globale, et respecte tes jours disponibles.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label="Éléments (un par ligne)" className="sm:col-span-2" hint={kids.length ? <button className="font-bold text-accent" onClick={fillFromChildren}>Utiliser les sous-objectifs ({kids.length})</button> : undefined}>
            <textarea className="input min-h-28" value={items} onChange={(e) => setItems(e.target.value)} placeholder={'Chapitre 1\nChapitre 2\n…'} />
          </Field>
          <Field label="Étapes pour chaque élément (facultatif)" hint="Séparées par des virgules" className="sm:col-span-2">
            <input className="input" value={steps} onChange={(e) => setSteps(e.target.value)} placeholder="Réviser, Faire une fiche, Exercices" />
          </Field>
          <Field label="À partir du"><input type="date" className="input" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label="Échéance (exclue)"><input type="date" className="input" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
          <Field label="Jours de révision globale à la fin"><input type="number" min={0} max={5} className="input" value={review} onChange={(e) => setReview(Number(e.target.value))} /></Field>
          <Field label="Jour léger tous les … jours (0 = jamais)"><input type="number" min={0} max={7} className="input" value={rest} onChange={(e) => setRest(Number(e.target.value))} /></Field>
        </div>
        {result && (
          <div className="mt-4 space-y-2">
            {result.warning && <div className="rounded-2xl bg-warn/15 p-3 text-sm font-bold text-warn">{result.warning}</div>}
            <div className="text-sm font-bold">{result.plan.filter((p) => p.kind === 'work').length} séances · jusqu’à {result.perDay} par jour</div>
            <div className="max-h-64 space-y-1 overflow-y-auto">
              {result.plan.map((p, i) => (
                <div key={i} className="flex gap-3 rounded-xl bg-veil/25 px-3 py-1.5 text-sm">
                  <span className="w-24 shrink-0 font-bold capitalize text-muted">{fmt(p.date, 'EEE d MMM')}</span>
                  <span className={p.kind === 'rest' ? 'text-good' : p.kind === 'review' ? 'font-bold text-accent' : ''}>{p.title}</span>
                </div>
              ))}
            </div>
            <button className="btn-primary" onClick={async () => {
              await addSuggestedTasks(result.plan.filter((p) => p.kind !== 'rest').map((p) => ({ title: p.title, plannedDate: p.date, goalId: goal.id, dueDate: deadline, dueKind: 'event' as const, estimateMin: p.kind === 'review' ? 90 : 45 })));
              setItems('');
              toast('Propositions créées : accepte-les ou modifie-les ci-dessous.', 'good');
            }}>
              <Sparkles size={16} /> Proposer ces tâches
            </button>
          </div>
        )}
      </div>
      {suggestedTasks.length > 0 && (
        <Section title={`Tâches proposées (${suggestedTasks.length})`} action={
          <div className="flex gap-1">
            <button className="btn-good btn-sm" onClick={async () => { for (const t of suggestedTasks) await acceptTask(t.id); toast('Tâches ajoutées à ton planning.', 'good'); }}><Check size={14} /> Tout accepter</button>
            <button className="btn-soft btn-sm" onClick={async () => { for (const t of suggestedTasks) await deleteTask(t.id); }}><X size={14} /> Tout refuser</button>
          </div>
        }>
          {suggestedTasks.map((t) => <TaskRow key={t.id} task={t} showPath={false} />)}
        </Section>
      )}
    </div>
  );
}

export default function GoalDetail() {
  const { id } = useParams();
  const { d, graph, progress } = useLife();
  const ui = useUI();
  const nav = useNavigate();
  const [tab, setTab] = useState<Tab>('contenu');
  const [statusTarget, setStatusTarget] = useState<GoalStatus | null>(null);
  const [newMilestone, setNewMilestone] = useState('');
  const prefs = useBoardPrefs();
  const goal = id ? graph.goalById.get(id) : undefined;

  const snapshots = useMemo(() => (goal ? d.snapshots.filter((s) => s.goalId === goal.id).sort((a, b) => a.date.localeCompare(b.date)) : []), [d.snapshots, goal]);
  if (!goal) return <Empty emoji="🔍" title="Objectif introuvable" action={<Link to="/objectifs" className="btn-primary">Retour</Link>} />;

  const p = progress.get(goal.id)!;
  const pc = pace(goal, p);
  const crumbs = breadcrumb(graph, goal.parentId);
  const kids = graph.children.get(goal.id) ?? [];
  const tasks = (graph.tasksByGoal.get(goal.id) ?? []).filter((t) => t.status !== 'dropped');
  const cl = childLevel(goal.level);
  const ctx = { graph, sessions: d.sessions, habitLogs: d.habitLogs, contributions: d.contributions, plans: d.plans };
  const totalMin = goalMinutes(goal.id, ctx);
  const weekMin = goalMinutes(goal.id, ctx, weekRange());
  const monthMin = goalMinutes(goal.id, ctx, monthRange());
  const ids = subtreeIds(graph, goal.id);
  const sessions = d.sessions.filter((s) => ids.has(sessionGoalId(s, graph) ?? '')).sort((a, b) => b.start.localeCompare(a.start));
  const history = d.history.filter((h) => h.entityId === goal.id || (goal.evolvedIntoId && h.entityId === goal.evolvedIntoId)).sort((a, b) => b.at.localeCompare(a.at));
  const previous = d.goals.filter((g) => g.evolvedIntoId === goal.id);
  const suggestions = kids.filter((k) => k.suggested);
  const realKids = kids.filter((k) => !k.suggested);
  const byChild = realKids.map((k) => ({ k, min: goalMinutes(k.id, ctx) })).sort((a, b) => b.min - a.min);
  const maxChild = Math.max(1, ...byChild.map((x) => x.min));
  const color = goal.color ?? 'var(--accent)';

  const remove = async () => {
    if (!(await ask('Supprimer définitivement cet objectif ? Ses sous-objectifs, projets et tâches seront rattachés au niveau supérieur.\n\nAstuce : « Abandonné volontairement » ou « Évolué » conserve tout dans tes archives.', { danger: true, ok: 'Supprimer' }))) return;
    await deleteGoal(goal.id);
    nav('/objectifs');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1 text-sm font-bold text-muted">
        <button className="btn-ghost btn-sm px-2" onClick={() => nav(-1)}><ArrowLeft size={16} /></button>
        <Link to="/objectifs" className="hover:text-accent">Objectifs</Link>
        {crumbs.map((c) => (
          <span key={c.id} className="flex items-center gap-1">› <Link to={`/objectifs/${c.id}`} className="hover:text-accent">{c.title}</Link></span>
        ))}
      </div>

      <Cover id={`goal:${goal.id}`} />

      <div className="goal-head card card-pad overflow-hidden" style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${color} 14%, var(--card)), var(--card) 60%)` }}>
        <div className="flex flex-wrap items-start gap-5">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap gap-1.5">
              <Chip>{LEVEL_EMOJI[goal.level]} {LEVEL_LABEL[goal.level]}</Chip>
              <Chip color={STATUS_COLOR[goal.status]}>{STATUS_LABEL[goal.status]}</Chip>
              {goal.suggested && <Chip color="#7c5cff">Proposition</Chip>}
            </div>
            <h1 className="t-title text-2xl font-black sm:text-3xl">{goal.emoji} {goal.title}</h1>
            {goal.description && <p className="whitespace-pre-line text-muted">{goal.description}</p>}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              <span><b>Mesure :</b> {p.todo ? 'à définir' : `${d.plans?.[goal.id]?.mode === 'tasks' ? 'avec mes tâches' : METHOD_LABEL[goal.method].split(' (')[0]} — ${p.label}`}</span>
              {goal.targetDate && <span><b>{DATE_KIND_LABEL[goal.dateKind ?? 'target']} :</b> {fmt(goal.targetDate, 'd MMMM yyyy')}</span>}
              <span className="text-muted">Créé le {fmt(goal.createdAt, 'd MMM yyyy')}</span>
            </div>
            {pc.state !== 'none' && (
              <div className="text-sm">
                <span className={pc.state === 'behind' ? 'font-bold text-warn' : pc.state === 'ahead' ? 'font-bold text-good' : 'font-bold text-accent'}>
                  {pc.state === 'ahead' ? 'En avance' : pc.state === 'behind' ? 'Un peu en retard' : 'Dans le rythme'}
                </span>{' '}
                <span className="text-muted">— {pct(pc.expected)} du temps écoulé, {pct(p.capped)} accompli.</span>
              </div>
            )}
            {p.periodic && <p className="text-xs text-muted">Réalisation sur la période en cours : elle peut dépasser 100 %. La progression vers le résultat final reste plafonnée à 100 %.</p>}
          </div>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-col">
            <button className="btn-primary" onClick={() => ui.start({ goalId: goal.id })}><Play size={16} className="fill-white" /> Chronométrer</button>
            <button className="btn-soft" onClick={() => ui.editGoal(goal)}><Pencil size={16} /> Modifier</button>
            {!goal.suggested && <button className="btn-ghost text-bad" onClick={remove}><Trash2 size={16} /> Supprimer</button>}
            {goal.suggested ? (
              <>
                <button className="btn-good" onClick={() => acceptGoal(goal.id)}><Check size={16} /> Accepter</button>
                <button className="btn-soft" onClick={async () => { await rejectGoal(goal.id); nav(-1); }}><X size={16} /> Refuser</button>
              </>
            ) : (
              <select className="input py-2 text-sm font-bold" value="" onChange={(e) => e.target.value && setStatusTarget(e.target.value as GoalStatus)}>
                <option value="">Changer le statut…</option>
                {(['done', 'paused', 'active', 'evolved', 'abandoned'] as GoalStatus[]).filter((s) => s !== goal.status).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
              </select>
            )}
          </div>
        </div>
        {!goal.suggested && <div className={`goal-panel goal-tone mt-4 ${toneOfArt(prefs?.art?.[goal.id] ?? defaultArt(goal))}`}><GoalFill goal={goal} /></div>}
        {goal.statusReason && <div className="mt-3 rounded-2xl bg-soft p-3 text-sm"><b>{STATUS_LABEL[goal.status]}</b> — {goal.statusReason}</div>}
        {goal.evolvedIntoId && <Link to={`/objectifs/${goal.evolvedIntoId}`} className="mt-2 block text-sm font-bold text-accent">→ Voir la nouvelle version de cet objectif</Link>}
        {previous.map((pv) => <Link key={pv.id} to={`/objectifs/${pv.id}`} className="mt-2 block text-sm font-bold text-muted">← Évolution de « {pv.title} »</Link>)}
      </div>

      <div className="gauge-bar card">
        <Gauge value={p.periodic ? p.ratio : p.capped} todo={p.todo} label={p.periodic ? p.label : ''} />
      </div>
      <GoalShares goal={goal} />

      <Segmented value={tab} onChange={setTab} options={[
        { value: 'contenu', label: 'Contenu' }, { value: 'pourquoi', label: 'Mon pourquoi' }, { value: 'planifier', label: 'Découper & planifier' },
        { value: 'temps', label: 'Temps' }, { value: 'historique', label: 'Historique' },
      ]} />

      {tab === 'contenu' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <Section title={cl ? `Sous-objectifs (${LEVEL_SHORT[cl]})` : 'Sous-objectifs'} action={cl && <button className="btn-ghost btn-sm" onClick={() => ui.editGoal({ parentId: goal.id, level: cl, categoryId: goal.categoryId, color: goal.color })}><Plus size={16} /> Ajouter</button>}>
              {cl && goal.targetDate && (
                <button className="btn-soft w-full" onClick={async () => {
                  const props = proposeChildren(goal);
                  if (!props.length) return toast('Aucune période restante à découper avant la date cible.', 'warn');
                  await addGoalProposals(goal.id, props, goal.categoryId);
                  toast(`${props.length} propositions générées : accepte, modifie ou refuse.`, 'good');
                }}>
                  <Wand2 size={16} /> Proposer automatiquement les objectifs « {LEVEL_SHORT[cl]} »
                </button>
              )}
              {cl && !goal.targetDate && <p className="text-xs text-muted">Ajoute une date cible pour pouvoir découper automatiquement cet objectif.</p>}
              {suggestions.length > 0 && (
                <div className="space-y-2 rounded-2xl border-2 border-dashed border-accent/40 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-black text-accent">{suggestions.length} proposition(s)</span>
                    <div className="flex gap-1">
                      <button className="btn-good btn-sm" onClick={async () => { for (const s of suggestions) await acceptGoal(s.id); }}>Tout accepter</button>
                      <button className="btn-soft btn-sm" onClick={async () => { for (const s of suggestions) await rejectGoal(s.id); }}>Tout refuser</button>
                    </div>
                  </div>
                  {suggestions.map((s) => (
                    <div key={s.id} className="flex items-center gap-2 rounded-xl bg-veil/25 p-2 text-sm">
                      <Link to={`/objectifs/${s.id}`} className="min-w-0 flex-1 truncate font-bold">{s.title}</Link>
                      <button className="btn-ghost btn-sm px-2" onClick={() => ui.editGoal(s)} title="Modifier"><Pencil size={14} /></button>
                      <button className="btn-good btn-sm px-2" onClick={() => acceptGoal(s.id)} title="Accepter"><Check size={14} /></button>
                      <button className="btn-soft btn-sm px-2" onClick={() => rejectGoal(s.id)} title="Refuser"><X size={14} /></button>
                    </div>
                  ))}
                </div>
              )}
              <div className="space-y-2">
                {realKids.map((k) => {
                  const kp = progress.get(k.id)!;
                  return (
                    <Link key={k.id} to={`/objectifs/${k.id}`} className="block rounded-2xl p-2 hover:bg-soft">
                      <div className="flex justify-between gap-2 text-sm">
                        <span className="truncate font-bold">{k.emoji ?? LEVEL_EMOJI[k.level]} {k.title}</span>
                        <span className="t-name font-black text-muted">{progressText(kp)}</span>
                      </div>
                      <ProgressBar value={kp.periodic ? kp.ratio : kp.capped} color={k.color ?? goal.color} height={8} />
                    </Link>
                  );
                })}
                {!realKids.length && !suggestions.length && <p className="text-sm text-muted">Aucun sous-objectif.</p>}
              </div>
            </Section>
          </Card>
          <div className="space-y-5">
            <Card>
              <Section title={`Tâches (${tasks.length})`} action={<button className="btn-ghost btn-sm" onClick={() => ui.editTask({ goalId: goal.id, categoryId: goal.categoryId })}><ListPlus size={16} /> Ajouter</button>}>
                {tasks.length ? tasks.map((t) => <TaskRow key={t.id} task={t} showPath={false} />) : <p className="text-sm text-muted">Aucune tâche directe. Découpe l’objectif en actions concrètes, ou utilise l’onglet « Découper & planifier ».</p>}
              </Section>
            </Card>
            {(goal.method === 'milestones' || (goal.milestones?.length ?? 0) > 0) && (
              <Card>
                <Section title="Jalons">
                  {(goal.milestones ?? []).map((m) => (
                    <div key={m.id} className="flex items-center gap-3">
                      <Checkbox checked={m.done} onChange={() => updateGoal(goal.id, { milestones: goal.milestones!.map((x) => (x.id === m.id ? { ...x, done: !x.done, doneAt: !x.done ? new Date().toISOString() : undefined } : x)) })} />
                      <span className={m.done ? 'flex-1 text-muted line-through' : 'flex-1 font-semibold'}>{m.title}</span>
                      <button className="btn-ghost btn-sm px-1 text-bad" onClick={() => updateGoal(goal.id, { milestones: goal.milestones!.filter((x) => x.id !== m.id) })}><Trash2 size={14} /></button>
                    </div>
                  ))}
                  <div className="flex gap-2">
                    <input className="input" placeholder="Nouveau jalon…" value={newMilestone} onChange={(e) => setNewMilestone(e.target.value)} onKeyDown={async (e) => { if (e.key === 'Enter' && newMilestone.trim()) { await updateGoal(goal.id, { milestones: [...(goal.milestones ?? []), { id: uid(), title: newMilestone.trim(), done: false }] }); setNewMilestone(''); } }} />
                  </div>
                </Section>
              </Card>
            )}
            {snapshots.length > 1 && (
              <Card>
                <Section title="Évolution de la progression">
                  <div className="h-44">
                    <ResponsiveContainer>
                      <LineChart data={snapshots.map((s) => ({ date: fmt(s.date, 'd MMM'), v: Math.round(s.value * 100) }))}>
                        <XAxis dataKey="date" fontSize={11} tickLine={false} axisLine={false} />
                        <YAxis domain={[0, 100]} fontSize={11} tickLine={false} axisLine={false} width={30} />
                        <Tooltip formatter={(v) => `${v} %`} />
                        <ReferenceLine y={100} stroke="var(--good)" strokeDasharray="4 4" />
                        <Line type="monotone" dataKey="v" stroke={goal.color ?? '#7c5cff'} strokeWidth={3} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Section>
              </Card>
            )}
          </div>
        </div>
      )}

      {tab === 'pourquoi' && <Card><WhyTab goal={goal} /></Card>}
      {tab === 'planifier' && <Card><PlanTab goal={goal} /></Card>}

      {tab === 'temps' && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <Section title="Temps consacré (objectif + toute sa branche)">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-soft p-3"><div className="text-xs font-bold text-muted">Semaine</div><div className="t-title text-lg font-black">{minutesLabel(weekMin)}</div></div>
                <div className="rounded-2xl bg-soft p-3"><div className="text-xs font-bold text-muted">Mois</div><div className="t-title text-lg font-black">{minutesLabel(monthMin)}</div></div>
                <div className="rounded-2xl bg-soft p-3"><div className="text-xs font-bold text-muted">Total</div><div className="t-title text-lg font-black">{minutesLabel(totalMin)}</div></div>
              </div>
              <div className="space-y-2">
                {byChild.map(({ k, min }) => <HBar key={k.id} label={k.title} value={min} max={maxChild} color={k.color ?? goal.color} />)}
              </div>
            </Section>
          </Card>
          <Card>
            <Section title={`Sessions (${sessions.length})`}>
              <div className="max-h-96 space-y-1 overflow-y-auto">
                {sessions.slice(0, 100).map((s) => (
                  <div key={s.id} className="flex gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-soft">
                    <span className="w-24 shrink-0 text-muted">{fmt(s.start, 'd MMM HH:mm')}</span>
                    <span className="min-w-0 flex-1 truncate font-semibold">{sessionLabel(s, graph)}</span>
                    <span className="font-bold">{minutesLabel(s.durationSec / 60)}</span>
                  </div>
                ))}
                {!sessions.length && <p className="text-sm text-muted">Pas encore de temps enregistré.</p>}
              </div>
              <p className="text-xs text-muted">Total : {minutesLabel(sum(sessions, (s) => s.durationSec / 60))}</p>
            </Section>
          </Card>
        </div>
      )}

      {tab === 'historique' && (
        <Card>
          <Section title="Historique des modifications">
            {history.length ? (
              <div className="space-y-3">
                {history.map((h) => (
                  <div key={h.id} className="border-l-4 border-line pl-3">
                    <div className="text-xs font-bold text-muted">{fmt(h.at, 'd MMM yyyy à HH:mm')}</div>
                    <div className="font-bold">{h.summary}</div>
                    {h.reason && <div className="text-sm italic text-muted">« {h.reason} »</div>}
                    {h.type === 'updated' && h.before !== undefined && (
                      <details className="text-xs text-muted"><summary className="cursor-pointer">Détail</summary><pre className="whitespace-pre-wrap">{JSON.stringify({ avant: h.before, après: h.after }, null, 1)}</pre></details>
                    )}
                  </div>
                ))}
              </div>
            ) : <p className="text-sm text-muted">Aucun événement.</p>}
            <button className="btn-ghost btn-sm text-bad" onClick={remove}><Trash2 size={14} /> Supprimer définitivement</button>
          </Section>
        </Card>
      )}

      {statusTarget && <StatusDialog goal={goal} target={statusTarget} onClose={() => setStatusTarget(null)} />}
    </div>
  );
}
