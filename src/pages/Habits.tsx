import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addDays } from 'date-fns';
import clsx from 'clsx';
import { Archive, Pencil, Plus, Trash2 } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Habit, Identity } from '@/db/types';
import { Card, ColorPicker, Empty, Field, Modal, PageHeader, Section, Segmented, Toggle, Chip } from '@/ui/kit';
import HabitGrid from '@/components/HabitGrid';
import { GoalSelect, MultiPick } from '@/components/pickers';
import HabitTile, { tickHabit } from '@/components/HabitTile';
import HabitDetail from '@/components/HabitDetail';
import { deleteIdentity, saveHabit, saveIdentity } from '@/db/actions';
import { lastDoneInPeriod, periodAmount, periodDone, RHYTHMS, rhythmOf } from '@/domain/habits';
import { dayKey, fmt, minutesLabel, sum } from '@/lib/util';
import { HABIT_COLORS, HABIT_EMOJIS, PALETTE } from '@/domain/constants';
import { sessionGoalId } from '@/domain/tree';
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
        <div className="mx-auto max-w-[240px]"><HabitTile h={{ title: h.title ?? '', emoji: h.emoji, color: h.color, frequency: h.frequency ?? 'daily', targetCount: h.targetCount ?? 1, targetMinutes: h.targetMinutes, archived: false }} amount={0} /></div>
        <Field label="Habitude">
          <div className="flex gap-2">
            <input className="input w-16 text-center text-xl" value={h.emoji ?? ''} onChange={(e) => set({ emoji: e.target.value })} placeholder="🔁" />
            <input autoFocus className="input font-bold" value={h.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Ex. Lire 10 pages" />
          </div>
        </Field>
        <div className="scrollbar-none -mx-5 flex gap-1 overflow-x-auto px-5" role="group" aria-label="Choisir un emoji">
          {HABIT_EMOJIS.map((e) => <button key={e} type="button" aria-pressed={h.emoji === e} aria-label={`Emoji ${e}`} onClick={() => set({ emoji: e })} className={clsx('grid h-10 w-10 shrink-0 place-items-center rounded-full text-[20px]', h.emoji === e && 'bg-soft')}>{e}</button>)}
        </div>
        <div className="space-y-1.5"><span className="label">Couleur</span><ColorPicker value={h.color} onChange={(color) => set({ color })} palette={HABIT_COLORS} /></div>
        <div className="space-y-1.5"><span className="label block">Rythme</span><Segmented value={h.frequency ?? 'daily'} onChange={(frequency) => set({ frequency })} options={RHYTHMS} /></div>
        <div>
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

export default function Habits() {
  const { d, graph } = useLife();
  const [tab, setTab] = useState<'habits' | 'identities'>('habits');
  const [editH, setEditH] = useState<Partial<Habit> | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [editI, setEditI] = useState<Partial<Identity> | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const restDays = useMemo(() => new Set(d.dayMarks.filter((m) => m.rest).map((m) => m.id)), [d.dayMarks]);
  const habits = d.habits.filter((h) => showArchived || !h.archived).sort((a, b) => a.order - b.order);
  const today = dayKey();
  const now = new Date();
  const opened = d.habits.find((h) => h.id === openId);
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
          {habits.length ? (
            <>
              {RHYTHMS.map((r) => {
                const list = habits.filter((h) => rhythmOf(h) === r.value);
                const active = list.filter((h) => !h.archived);
                return (
                  <section key={r.value} className="card card-pad mb-4" aria-label={r.label}>
                    <div className="card-head mb-3 flex items-center justify-between gap-2">
                      <h2 className="h-section">{r.label}</h2>
                      <span className="flex items-center gap-2 text-[13px] text-muted">
                        {active.length > 0 && <span className="tabular-nums">{active.filter((h) => periodDone(h, d.habitLogs, now)).length} sur {active.length} {r.now}</span>}
                        <button type="button" className="grid h-9 w-9 place-items-center rounded-full bg-soft text-accent" aria-label={`Ajouter une habitude ${r.label.toLowerCase()}`} onClick={() => setEditH({ frequency: r.value, targetCount: 1, identityIds: [] })}><Plus size={16} /></button>
                      </span>
                    </div>
                    {list.length ? (
                      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 min-[1500px]:grid-cols-4">
                        {list.map((h) => <HabitTile key={h.id} h={h} amount={periodAmount(h, d.habitLogs, now)} doneOn={lastDoneInPeriod(h, d.habitLogs, now)} onOpen={() => setOpenId(h.id)} onTick={() => void tickHabit(h, d.habitLogs)} />)}
                      </div>
                    ) : <p className="text-[13.5px] text-muted">Aucune habitude ici pour l’instant.</p>}
                  </section>
                );
              })}
              <p className="-mt-1 mb-4 px-1 text-[12.5px] text-muted">Touche le rond pour cocher. Touche la carte pour voir ton calendrier ou changer le rythme.</p>
              <HabitGrid habits={habits} />
            </>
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
      {opened && !editH && <HabitDetail h={opened} restDays={restDays} onEdit={() => setEditH(opened)} onClose={() => setOpenId(null)} />}
      {editH && <HabitEditor habit={editH} onClose={() => setEditH(null)} />}
      {editI && <IdentityEditor identity={editI} onClose={() => setEditI(null)} />}
    </div>
  );
}
