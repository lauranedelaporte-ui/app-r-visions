import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays, startOfWeek } from 'date-fns';
import clsx from 'clsx';
import { Archive, Pencil, Plus, Trash2, Minus } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Habit, Identity } from '@/db/types';
import { Card, ColorPicker, Empty, Field, Modal, PageHeader, ProgressBar, Section, Segmented, Toggle, Chip } from '@/ui/kit';
import HabitGrid from '@/components/HabitGrid';
import { GoalSelect, MultiPick } from '@/components/pickers';
import { deleteIdentity, logHabit, saveHabit, saveIdentity, unlogHabit } from '@/db/actions';
import { FREQ_LABEL, habitStats, PERIOD_WORD } from '@/domain/habits';
import { Heatmap } from '@/components/charts';
import { dayKey, fmt, minutesLabel, pct, sum } from '@/lib/util';
import { PALETTE } from '@/domain/constants';
import { sessionGoalId } from '@/domain/tree';
import { WEEK_OPTS } from '@/domain/periods';
import { ask } from '@/lib/dialog';

function HabitEditor({ habit, onClose }: { habit: Partial<Habit>; onClose: () => void }) {
  const { d } = useLife();
  const [h, setH] = useState<Partial<Habit>>(habit);
  const set = (x: Partial<Habit>) => setH((y) => ({ ...y, ...x }));
  return (
    <Modal open onClose={onClose} title={h.id ? 'Modifier l’habitude' : 'Nouvelle habitude'} footer={
      <>
        {h.id && <button className="btn-ghost mr-auto" onClick={async () => { await saveHabit({ ...(h as Habit), archived: !h.archived }); onClose(); }}><Archive size={16} /> {h.archived ? 'Réactiver' : 'Archiver'}</button>}
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { if (!h.title?.trim()) return; await saveHabit(h as Habit); onClose(); }}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        <Field label="Habitude">
          <div className="flex gap-2">
            <input className="input w-16 text-center text-xl" value={h.emoji ?? ''} onChange={(e) => set({ emoji: e.target.value })} placeholder="🔁" />
            <input autoFocus className="input font-bold" value={h.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Ex. Lire 10 pages" />
          </div>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Fréquence">
            <select className="input" value={h.frequency ?? 'daily'} onChange={(e) => set({ frequency: e.target.value as Habit['frequency'] })}>
              <option value="daily">Quotidienne</option>
              <option value="weekly">Hebdomadaire</option>
              <option value="monthly">Mensuelle</option>
            </select>
          </Field>
          <Field label="Nombre de fois">
            <input type="number" min={1} className="input" value={h.targetCount ?? 1} onChange={(e) => set({ targetCount: Math.max(1, +e.target.value || 1) })} />
          </Field>
        </div>
        <Field label="Ou cible en minutes (facultatif)" hint="Si renseigné, ce sont les minutes (chronomètre ou saisie) qui comptent.">
          <input type="number" min={0} className="input" value={h.targetMinutes ?? ''} onChange={(e) => set({ targetMinutes: +e.target.value || undefined })} />
        </Field>
        <Field label="Version minimale" hint="Pour les jours difficiles : la plus petite action qui compte quand même.">
          <input className="input" value={h.minimalVersion ?? ''} onChange={(e) => set({ minimalVersion: e.target.value })} placeholder="Ex. Lire 1 page" />
        </Field>
        <Field label="Identités renforcées">
          <MultiPick items={d.identities} value={h.identityIds ?? []} onChange={(identityIds) => set({ identityIds })} label={(i) => `${i.emoji ?? '✨'} ${i.statement}`} />
        </Field>
        <Field label="Contribue à l’objectif"><GoalSelect value={h.goalId} onChange={(goalId) => set({ goalId })} /></Field>
        <Toggle checked={!!h.essential} onChange={(essential) => set({ essential })} label="Habitude essentielle (conservée en semaine imprévue)" />
        <Field label="Couleur"><ColorPicker value={h.color} onChange={(color) => set({ color })} palette={PALETTE} /></Field>
      </div>
    </Modal>
  );
}

function IdentityEditor({ identity, onClose }: { identity: Partial<Identity>; onClose: () => void }) {
  const [i, setI] = useState(identity);
  return (
    <Modal open onClose={onClose} title={i.id ? 'Modifier l’identité' : 'Nouvelle identité'} footer={
      <>
        {i.id && <button className="btn-ghost mr-auto text-bad" onClick={async () => { if (await ask('Supprimer cette identité ?', { danger: true })) { await deleteIdentity(i.id!); onClose(); } }}><Trash2 size={16} /></button>}
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { if (!i.statement?.trim()) return; await saveIdentity(i as Identity); onClose(); }}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        <Field label="Je suis quelqu’un qui…">
          <div className="flex gap-2">
            <input className="input w-16 text-center text-xl" value={i.emoji ?? ''} onChange={(e) => setI({ ...i, emoji: e.target.value })} placeholder="✨" />
            <input autoFocus className="input font-bold" value={i.statement ?? ''} onChange={(e) => setI({ ...i, statement: e.target.value })} placeholder="Je suis une personne organisée" />
          </div>
        </Field>
        <Field label="Couleur"><ColorPicker value={i.color} onChange={(color) => setI({ ...i, color })} palette={PALETTE} /></Field>
      </div>
    </Modal>
  );
}

function HabitCard({ h, restDays, onEdit }: { h: Habit; restDays: Set<string>; onEdit: () => void }) {
  const { d } = useLife();
  const [open, setOpen] = useState(false);
  const st = habitStats(h, d.habitLogs, restDays);
  const today = new Date();
  const weekStart = startOfWeek(today, WEEK_OPTS);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const logOf = (k: string) => d.habitLogs.find((l) => l.habitId === h.id && l.date === k);
  const color = h.color ?? 'var(--accent)';
  const values = useMemo(() => new Map(d.habitLogs.filter((l) => l.habitId === h.id).map((l) => [l.date, h.targetMinutes ? l.minutes ?? 0 : l.count])), [d.habitLogs, h]);
  const [w1, w2] = PERIOD_WORD[h.frequency];
  return (
    <Card className={clsx(h.archived && 'opacity-60')}>
      <div className="flex items-start gap-3">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `color-mix(in oklab, ${color} 18%, transparent)` }}>{h.emoji ?? '🔁'}</div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="t-name truncate font-black">{h.title}</div>
            {h.essential && <Chip color="#f59e0b">essentielle</Chip>}
          </div>
          <div className="text-xs font-semibold text-muted">
            {h.targetMinutes ? `${minutesLabel(h.targetMinutes)}` : `${h.targetCount}×`} {FREQ_LABEL[h.frequency]} · 🔥 {st.current} {st.current > 1 ? w2 : w1} · record {st.best} · {pct(st.rate)} sur 12 {w2}
          </div>
          {h.minimalVersion && <div className="text-xs text-muted">🌱 Version minimale : {h.minimalVersion}</div>}
        </div>
        <button className="btn-ghost btn-sm px-2" onClick={onEdit} aria-label="Modifier"><Pencil size={15} /></button>
      </div>

      {h.frequency === 'daily' ? (
        <div className="mt-3 grid grid-cols-7 gap-1.5">
          {days.map((day) => {
            const k = dayKey(day);
            const l = logOf(k);
            const amount = h.targetMinutes ? l?.minutes ?? 0 : l?.count ?? 0;
            const done = amount >= (h.targetMinutes ?? h.targetCount);
            const future = k > dayKey(today);
            const rest = restDays.has(k);
            return (
              <button
                key={k}
                disabled={future}
                onClick={() => (l && done ? unlogHabit(h.id, k) : logHabit(h.id, k, h.targetMinutes ? { minutes: h.targetMinutes - amount } : {}))}
                className={clsx('flex flex-col items-center rounded-2xl border-2 py-1.5 text-xs font-bold transition active:scale-95', future ? 'border-transparent text-muted/50' : done ? 'border-transparent text-white' : amount ? 'border-dashed' : 'border-line text-muted', k === dayKey(today) && !done && 'border-ink/40')}
                style={done ? { background: color } : amount ? { borderColor: color } : undefined}
                title={rest ? 'Jour de repos' : undefined}
              >
                <span className="uppercase">{fmt(day, 'EEEEE')}</span>
                <span className="text-base leading-5">{done ? '✓' : rest ? '🛌' : amount ? amount : fmt(day, 'd')}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="mt-3 flex items-center gap-3">
          <ProgressBar value={st.amountNow / st.target} color={h.color} />
          <span className="shrink-0 text-sm font-black">{h.targetMinutes ? `${minutesLabel(st.amountNow)} / ${minutesLabel(st.target)}` : `${st.amountNow}/${st.target}`}</span>
          <button className="btn-soft btn-sm px-2" aria-label="Retirer" onClick={() => unlogHabit(h.id, [...d.habitLogs].filter((l) => l.habitId === h.id).sort((a, b) => b.date.localeCompare(a.date))[0]?.date ?? dayKey())}><Minus size={15} /></button>
          <button className="btn-primary btn-sm" onClick={() => logHabit(h.id, dayKey(), h.targetMinutes ? { minutes: 15 } : {})}>{h.targetMinutes ? '+15 min' : '+1'}</button>
        </div>
      )}
      <button className="mt-2 text-xs font-bold text-accent" onClick={() => setOpen(!open)}>{open ? 'Masquer l’historique' : 'Voir l’historique'}</button>
      {open && <div className="mt-2"><Heatmap values={values} weeks={20} color={color} unit={h.targetMinutes ? 'min' : 'count'} /></div>}
    </Card>
  );
}

export default function Habits() {
  const { d, graph } = useLife();
  const [tab, setTab] = useState<'habits' | 'identities'>('habits');
  const [editH, setEditH] = useState<Partial<Habit> | null>(null);
  const [editI, setEditI] = useState<Partial<Identity> | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const restDays = useMemo(() => new Set(d.dayMarks.filter((m) => m.rest).map((m) => m.id)), [d.dayMarks]);
  const habits = d.habits.filter((h) => showArchived || !h.archived).sort((a, b) => a.order - b.order);
  const today = dayKey();
  const todayDone = d.habits.filter((h) => !h.archived && h.frequency === 'daily').filter((h) => habitStats(h, d.habitLogs, restDays).doneNow).length;
  const todayTotal = d.habits.filter((h) => !h.archived && h.frequency === 'daily').length;
  const since30 = dayKey(addDays(new Date(), -30));

  return (
    <div>
      <PageHeader
        title="Habitudes & identités"
        emoji="🔁"
        subtitle="Chaque répétition est un vote pour la personne que tu deviens."
        actions={tab === 'habits' ? <button className="btn-primary" onClick={() => setEditH({ frequency: 'daily', targetCount: 1, identityIds: [] })}><Plus size={18} /> Habitude</button> : <button className="btn-primary" onClick={() => setEditI({})}><Plus size={18} /> Identité</button>}
      />
      <Segmented className="mb-4" value={tab} onChange={setTab} options={[{ value: 'habits', label: 'Habitudes' }, { value: 'identities', label: 'Identités' }]} />

      {tab === 'habits' && (
        <>
          {todayTotal > 0 && (
            <Card className="mb-4 flex items-center gap-4">
              <div className="text-3xl">{todayDone === todayTotal ? '🌟' : '🌱'}</div>
              <div className="flex-1">
                <div className="t-name font-black">Aujourd’hui : {todayDone}/{todayTotal} habitudes quotidiennes</div>
                <ProgressBar value={todayDone / todayTotal} className="mt-1" />
              </div>
            </Card>
          )}
          <HabitGrid habits={habits} />
          {habits.length ? (
            <div className="grid gap-4 lg:grid-cols-2">{habits.map((h) => <HabitCard key={h.id} h={h} restDays={restDays} onEdit={() => setEditH(h)} />)}</div>
          ) : (
            <Empty emoji="🔁" title="Aucune habitude" action={<button className="btn-primary" onClick={() => setEditH({ frequency: 'daily', targetCount: 1, identityIds: [] })}>Créer une habitude</button>}>
              Commence petit : une habitude que tu peux tenir même un mauvais jour.
            </Empty>
          )}
          {d.habits.some((h) => h.archived) && <button className="btn-ghost btn-sm mt-4" onClick={() => setShowArchived(!showArchived)}>{showArchived ? 'Masquer' : 'Afficher'} les habitudes archivées</button>}
          <p className="mt-4 text-xs text-muted">Un jour de repos déclaré (bouton 🛌 sur l’accueil) ne casse jamais une série quotidienne. Aujourd’hui : {fmt(today, 'EEEE d MMMM')}.</p>
        </>
      )}

      {tab === 'identities' && (
        d.identities.length ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {d.identities.map((i) => {
              const hs = d.habits.filter((h) => h.identityIds.includes(i.id) && !h.archived);
              const gs = d.goals.filter((g) => g.identityIds?.includes(i.id) && !g.suggested);
              const gIds = new Set(gs.map((g) => g.id));
              const votes = sum(d.habitLogs.filter((l) => l.date >= since30 && hs.some((h) => h.id === l.habitId)), (l) => l.count || 1);
              const minutes = sum(d.sessions.filter((s) => s.start >= since30 && (gIds.has(sessionGoalId(s, graph) ?? '') || hs.some((h) => h.id === s.habitId))), (s) => s.durationSec / 60);
              const tasksDone = d.tasks.filter((t) => t.completedAt && t.completedAt >= since30 && t.goalId && gIds.has(t.goalId)).length;
              return (
                <Card key={i.id}>
                  <div className="flex items-start gap-3">
                    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl text-2xl" style={{ background: `color-mix(in oklab, ${i.color ?? '#7c5cff'} 18%, transparent)` }}>{i.emoji ?? '✨'}</div>
                    <div className="flex-1">
                      <div className="t-title text-lg font-black">{i.statement}</div>
                      <div className="text-sm text-muted">30 derniers jours : <b className="text-ink">{votes}</b> votes d’habitude · <b className="text-ink">{tasksDone}</b> tâches · <b className="text-ink">{minutesLabel(minutes)}</b></div>
                    </div>
                    <button className="btn-ghost btn-sm px-2" onClick={() => setEditI(i)}><Pencil size={15} /></button>
                  </div>
                  <Section title="Habitudes qui la renforcent" className="mt-3">
                    {hs.length ? <div className="flex flex-wrap gap-1.5">{hs.map((h) => <Chip key={h.id} color={h.color}>{h.emoji} {h.title}</Chip>)}</div> : <p className="text-sm text-muted">Aucune — relie une habitude à cette identité depuis sa fiche.</p>}
                  </Section>
                  <Section title="Objectifs liés" className="mt-3">
                    {gs.length ? <div className="space-y-1">{gs.map((g) => <Link key={g.id} to={`/objectifs/${g.id}`} className="block truncate text-sm font-bold text-accent">{g.emoji ?? '🎯'} {g.title}</Link>)}</div> : <p className="text-sm text-muted">Aucun — choisis les identités dans la fiche d’un objectif.</p>}
                  </Section>
                </Card>
              );
            })}
          </div>
        ) : (
          <Empty emoji="✨" title="Qui veux-tu devenir ?" action={<button className="btn-primary" onClick={() => setEditI({})}>Ajouter une identité</button>}>
            « Je suis une personne organisée », « Je prends soin de mon corps »… Relie ensuite habitudes et objectifs à ces identités.
          </Empty>
        )
      )}
      {editH && <HabitEditor habit={editH} onClose={() => setEditH(null)} />}
      {editI && <IdentityEditor identity={editI} onClose={() => setEditI(null)} />}
    </div>
  );
}
