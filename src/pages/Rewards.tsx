import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { addDays } from 'date-fns';
import clsx from 'clsx';
import { Plus, Trash2, Pencil } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { db } from '@/db/db';
import type { Reward } from '@/db/types';
import { Card, Checkbox, Empty, Field, Modal, PageHeader, ProgressBar, ProgressRing, Section, Segmented, Stat } from '@/ui/kit';
import { activeDays, BADGES, levelInfo, levelTitle, missions, streak, totalXp, wallet, type Mission } from '@/domain/gamification';
import { deleteReward, getKV, redeemReward, saveReward, setKV } from '@/db/actions';
import { dayKey, fmt, sum } from '@/lib/util';
import { Heatmap } from '@/components/charts';
import { ask } from '@/lib/dialog';

function RewardEditor({ r, onClose }: { r: Partial<Reward>; onClose: () => void }) {
  const [x, setX] = useState(r);
  return (
    <Modal open onClose={onClose} title={x.id ? 'Modifier la récompense' : 'Nouvelle récompense'} footer={
      <>
        {x.id && <button className="btn-ghost mr-auto text-bad" onClick={async () => { if (await ask('Supprimer cette récompense ?', { danger: true })) { await deleteReward(x.id!); onClose(); } }}><Trash2 size={16} /></button>}
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { if (!x.title?.trim() || !x.cost) return; await saveReward(x as Reward); onClose(); }}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        <Field label="Je m’offre…">
          <div className="flex gap-2">
            <input className="input w-16 text-center text-xl" value={x.emoji ?? ''} onChange={(e) => setX({ ...x, emoji: e.target.value })} placeholder="🎁" />
            <input autoFocus className="input font-bold" value={x.title ?? ''} onChange={(e) => setX({ ...x, title: e.target.value })} placeholder="Un bain moussant, une soirée film, un resto…" />
          </div>
        </Field>
        <Field label="Coût en étoiles ⭐" hint="Repère : une journée active rapporte en général 40 à 120 ⭐."><input type="number" min={1} className="input" value={x.cost ?? ''} onChange={(e) => setX({ ...x, cost: +e.target.value })} /></Field>
      </div>
    </Modal>
  );
}

function MissionRow({ m }: { m: Mission }) {
  const done = m.progress >= 1;
  return (
    <div className="flex items-center gap-3 rounded-2xl px-2 py-2 hover:bg-soft">
      {m.manual ? (
        <Checkbox checked={done} onChange={async () => {
          const list = new Set(await getKV<string[]>('manualMissions', []));
          const k = `${m.id}:${m.periodKey}`;
          if (list.has(k)) list.delete(k); else list.add(k);
          await setKV('manualMissions', [...list]);
        }} />
      ) : <span className="grid h-[26px] w-[26px] place-items-center text-xl">{done ? '✅' : m.emoji}</span>}
      <div className="min-w-0 flex-1">
        {m.to ? <Link to={m.to} className={clsx('block truncate font-bold', done && 'text-muted line-through')}>{m.title}</Link> : <div className="font-bold">{m.title}</div>}
        {!m.manual && <ProgressBar value={m.progress} height={6} className="mt-1" showOver={false} />}
      </div>
      <span className="shrink-0 rounded-full bg-warn/15 px-2 py-0.5 text-xs font-black text-warn">+{m.xp}</span>
    </div>
  );
}

export default function Rewards() {
  const { d, graph } = useLife();
  const [tab, setTab] = useState<'missions' | 'badges' | 'shop' | 'xp'>('missions');
  const [edit, setEdit] = useState<Partial<Reward> | null>(null);
  const manual = useLiveQuery(async () => new Set(((await db.kv.get('manualMissions'))?.value as string[]) ?? []), []) ?? new Set<string>();
  const total = totalXp(d);
  const lvl = levelInfo(total);
  const purse = wallet(d);
  const active = useMemo(() => activeDays(d), [d]);
  const st = useMemo(() => streak(active), [active]);
  const ms = useMemo(() => missions(d, graph, new Date(), manual), [d, graph, manual]);
  const unlocked = new Map(d.badges.map((b) => [b.id, b.unlockedAt]));
  const xpByDay = useMemo(() => {
    const m = new Map<string, number>();
    for (const x of d.xp) m.set(x.date, (m.get(x.date) ?? 0) + x.amount);
    return m;
  }, [d.xp]);
  const week = sum(d.xp.filter((x) => x.date >= dayKey(addDays(new Date(), -6))), (x) => x.amount);

  return (
    <div className="space-y-5">
      <PageHeader title="Ma progression" emoji="🏆" subtitle="Tes efforts réels, transformés en XP. Le repos compte aussi." />
      <Card className="flex flex-wrap items-center gap-5 bg-gradient-to-br from-accent/15 to-accent/5">
        <ProgressRing value={lvl.ratio} size={110} stroke={12}>
          <div className="text-center"><div className="text-xs font-bold text-muted">niveau</div><div className="t-title text-3xl font-black">{lvl.level}</div></div>
        </ProgressRing>
        <div className="flex-1">
          <div className="t-title text-2xl font-black">{levelTitle(lvl.level)}</div>
          <div className="text-sm text-muted">{lvl.into} / {lvl.need} XP vers le niveau {lvl.level + 1} · {total} XP au total</div>
          <ProgressBar value={lvl.ratio} className="mt-2" />
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat emoji="🔥" label="Série actuelle" value={`${st.current} j`} sub={st.graceDays.length ? `${st.graceDays.length} joker(s) utilisé(s)` : 'jours actifs ou de repos'} />
        <Stat emoji="🏅" label="Meilleure série" value={`${st.best} j`} />
        <Stat emoji="⭐" label="Étoiles disponibles" value={purse} sub="à dépenser en récompenses" />
        <Stat emoji="📅" label="XP sur 7 jours" value={week} />
      </div>
      <p className="text-xs text-muted">🛡️ Joker : un jour manqué par semaine ne casse pas ta série. Et un jour de repos déclaré compte comme un jour actif.</p>

      <Segmented value={tab} onChange={setTab} options={[{ value: 'missions', label: '🎯 Missions' }, { value: 'badges', label: '🏅 Badges' }, { value: 'shop', label: '🎁 Récompenses' }, { value: 'xp', label: '📜 Journal XP' }]} />

      {tab === 'missions' && (
        <div className="grid gap-4 lg:grid-cols-3">
          {(['day', 'week', 'month'] as const).map((p) => (
            <Card key={p}>
              <Section title={p === 'day' ? '☀️ Aujourd’hui' : p === 'week' ? '🗓️ Cette semaine' : '🌙 Ce mois-ci'}>
                {ms.filter((m) => m.period === p).map((m) => <MissionRow key={m.id} m={m} />)}
              </Section>
            </Card>
          ))}
          <p className="text-xs text-muted lg:col-span-3">Les missions sont calculées à partir de tes données (temps chronométré, tâches, journal…) ; l’XP est versée automatiquement une fois la mission accomplie. Les objectifs hebdomadaires ne s’emballent jamais : ils se basent sur 80 % de ta semaine précédente.</p>
        </div>
      )}

      {tab === 'badges' && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {BADGES.map((b) => {
            const at = unlocked.get(b.id);
            return (
              <Card key={b.id} className={clsx('text-center', !at && 'opacity-50 grayscale')}>
                <div className={clsx('text-4xl', at && 'anim-pop')}>{at ? b.emoji : '🔒'}</div>
                <div className="t-name mt-1 font-black">{b.title}</div>
                <div className="text-xs text-muted">{b.desc}</div>
                {at && <div className="mt-1 text-[11px] font-bold text-good">obtenu le {fmt(at, 'd MMM yyyy')}</div>}
              </Card>
            );
          })}
        </div>
      )}

      {tab === 'shop' && (
        <>
          <div className="flex items-center justify-between">
            <div className="t-name font-black">Tu as <span className="text-warn">{purse} ⭐</span></div>
            <button className="btn-primary" onClick={() => setEdit({})}><Plus size={16} /> Récompense</button>
          </div>
          {d.rewards.length ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {d.rewards.map((r) => (
                <Card key={r.id}>
                  <div className="flex items-start gap-3">
                    <div className="text-4xl">{r.emoji ?? '🎁'}</div>
                    <div className="flex-1">
                      <div className="t-name font-black">{r.title}</div>
                      <div className="text-sm font-bold text-warn">{r.cost} ⭐</div>
                      {r.redemptions.length > 0 && <div className="text-xs text-muted">Offerte {r.redemptions.length}× · dernière fois le {fmt(r.redemptions[r.redemptions.length - 1], 'd MMM')}</div>}
                    </div>
                    <button className="btn-ghost btn-sm px-2" onClick={() => setEdit(r)}><Pencil size={14} /></button>
                  </div>
                  <ProgressBar value={purse / r.cost} className="mt-3" height={8} showOver={false} />
                  <button className="btn-good mt-3 w-full" disabled={purse < r.cost} onClick={() => redeemReward(r.id, purse)}>{purse >= r.cost ? 'Je me l’offre !' : `Encore ${r.cost - purse} ⭐`}</button>
                </Card>
              ))}
            </div>
          ) : <Empty emoji="🎁" title="Crée tes propres récompenses" action={<button className="btn-primary" onClick={() => setEdit({})}>Ajouter une récompense</button>}>Tes étoiles (XP non dépensées) te permettent de t’offrir de vrais petits plaisirs, choisis par toi.</Empty>}
        </>
      )}

      {tab === 'xp' && (
        <>
          <Card><Section title="XP par jour"><Heatmap values={xpByDay} weeks={26} color="#f59e0b" unit="count" /></Section></Card>
          <Card>
            <Section title="Derniers gains">
              {[...d.xp].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60).map((x) => (
                <div key={x.id} className="flex items-center gap-2 border-b border-line py-1.5 text-sm last:border-0">
                  <span className="w-24 shrink-0 text-xs font-bold text-muted">{fmt(x.at, 'd MMM HH:mm')}</span>
                  <span className="flex-1 truncate">{x.reason}</span>
                  <span className={clsx('t-name font-black', x.amount >= 0 ? 'text-warn' : 'text-muted')}>{x.amount >= 0 ? '+' : ''}{x.amount}</span>
                </div>
              ))}
              {!d.xp.length && <p className="text-sm text-muted">Aucun XP pour l’instant : termine une tâche ou lance le chronomètre.</p>}
            </Section>
          </Card>
        </>
      )}
      {edit && <RewardEditor r={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
