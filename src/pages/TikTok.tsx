import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import { setKV } from '@/db/actions';
import { useLife } from '@/db/hooks';
import { Card, PageHeader, ProgressBar } from '@/ui/kit';
import { dayKey, fmt, pct, uid } from '@/lib/util';
import { ask } from '@/lib/dialog';
import type { Goal } from '@/db/types';

export interface TikTokLog { id: string; date: string; followers: number; maxViews?: number }
export interface TikTokAccount { id: string; name: string; logs: TikTokLog[] }
export interface TikTokData { accounts: TikTokAccount[] }

const KEY = 'tiktok';
const EMPTY: TikTokData = { accounts: [] };
const nf = (n: number) => n.toLocaleString('fr-FR');

/** Dernier relevé d'un compte (par date, puis ordre de saisie). */
export function lastLog(a: TikTokAccount): TikTokLog | undefined {
  return [...a.logs].sort((x, y) => x.date.localeCompare(y.date))[a.logs.length - 1];
}
/** Le meilleur compte : celui qui a le plus d'abonnés à son dernier relevé. */
export function bestFollowers(d: TikTokData): number {
  return Math.max(0, ...d.accounts.map((a) => lastLog(a)?.followers ?? 0));
}
/** L'objectif d'abonnés TikTok (objectif chiffré dont le titre parle de TikTok). */
export function tiktokGoal(goals: Goal[]): Goal | undefined {
  return goals.find((g) => g.status === 'active' && g.method === 'quantity' && !g.isFinance && /tik ?tok/i.test(g.title));
}

/** Comptes TikTok : des relevés (abonnés, vues max) à la date voulue ; le meilleur compte fait avancer l'objectif. */
export default function TikTok() {
  const { d } = useLife();
  const data = useLiveQuery(async () => ((await db.kv.get(KEY))?.value as TikTokData | undefined) ?? EMPTY, []) ?? EMPTY;
  const [name, setName] = useState('');
  const goal = tiktokGoal(d.goals);
  const best = bestFollowers(data);

  const save = async (next: TikTokData) => {
    await setKV(KEY, next);
    const g = tiktokGoal(await db.goals.toArray());
    const v = bestFollowers(next);
    if (g && (g.currentValue ?? 0) !== v) await db.goals.update(g.id, { currentValue: v, updatedAt: new Date().toISOString() });
  };
  const update = (id: string, f: (a: TikTokAccount) => TikTokAccount) => save({ accounts: data.accounts.map((a) => (a.id === id ? f(a) : a)) });
  const add = () => {
    if (!name.trim()) return;
    void save({ accounts: [...data.accounts, { id: uid(), name: name.trim(), logs: [] }] });
    setName('');
  };

  return (
    <div>
      <PageHeader title="Mes comptes TikTok" subtitle="Note un relevé quand tu veux, à la date que tu veux : abonnés et meilleure vidéo. Ton meilleur compte fait avancer l’objectif." />
      {goal && (
        <Link to={`/objectifs/${goal.id}`} className="card card-pad mb-5 block">
          <div className="flex items-baseline justify-between gap-3">
            <span className="h-section min-w-0 truncate">{goal.title}</span>
            <span className="shrink-0 tabular-nums">{nf(best)} / {nf(goal.targetValue ?? 0)}</span>
          </div>
          <div className="mt-3"><ProgressBar value={goal.targetValue ? best / goal.targetValue : 0} height={6} /></div>
          <div className="t-soft mt-2 text-[12.5px] text-muted">{pct(goal.targetValue ? best / goal.targetValue : 0)}{goal.targetDate ? ` · avant le ${fmt(goal.targetDate, 'd MMMM yyyy')}` : ''}</div>
        </Link>
      )}
      <Card className="mb-5">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
          <input className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ajouter un compte (ex. @moncompte)" aria-label="Nom du compte" />
          <button className="btn-primary" type="submit"><Plus size={16} /> Compte</button>
        </form>
      </Card>
      {!data.accounts.length && <p className="text-sm text-muted">Aucun compte pour l’instant. Ajoute ton premier compte juste au-dessus.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        {data.accounts.map((a) => (
          <AccountCard
            key={a.id}
            a={a}
            onChange={(f) => update(a.id, f)}
            onDelete={async () => { if (await ask(`Retirer le compte ${a.name} et ses relevés ?`, { danger: true })) void save({ accounts: data.accounts.filter((x) => x.id !== a.id) }); }}
          />
        ))}
      </div>
    </div>
  );
}

function AccountCard({ a, onChange, onDelete }: { a: TikTokAccount; onChange: (f: (a: TikTokAccount) => TikTokAccount) => void; onDelete: () => void }) {
  const [date, setDate] = useState(dayKey());
  const [followers, setFollowers] = useState('');
  const [views, setViews] = useState('');
  const logs = [...a.logs].sort((x, y) => y.date.localeCompare(x.date));
  const last = logs[0];
  const first = logs[logs.length - 1];
  const record = Math.max(0, ...a.logs.map((l) => l.maxViews ?? 0));
  const gained = last && first && last !== first ? last.followers - first.followers : null;
  const add = () => {
    if (followers === '' || !date) return;
    const log: TikTokLog = { id: uid(), date, followers: Math.max(0, Math.round(Number(followers))), maxViews: views === '' ? undefined : Math.max(0, Math.round(Number(views))) };
    // un seul relevé par jour : le nouveau remplace celui de la même date
    onChange((x) => ({ ...x, logs: [...x.logs.filter((l) => l.date !== date), log] }));
    setFollowers('');
    setViews('');
  };
  return (
    <Card>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="h-section truncate">{a.name}</div>
          <div className="t-soft text-[12.5px] text-muted">{last ? `Dernier relevé le ${fmt(last.date, 'd MMM yyyy')}` : 'Pas encore de relevé'}</div>
        </div>
        <button className="btn-ghost btn-sm !px-2" onClick={onDelete} aria-label={`Retirer ${a.name}`} title="Retirer ce compte"><Trash2 size={15} /></button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3">
        <div>
          <div className="t-soft text-[12.5px] text-muted">Abonnés</div>
          <div className="t-title text-3xl tabular-nums tracking-tight">{last ? nf(last.followers) : '–'}</div>
          {gained !== null && <div className="t-soft text-[12.5px] text-muted">{gained >= 0 ? '+' : ''}{nf(gained)} depuis le {fmt(first.date, 'd MMM')}</div>}
        </div>
        <div>
          <div className="t-soft text-[12.5px] text-muted">Record de vues</div>
          <div className="t-title text-3xl tabular-nums tracking-tight">{record ? nf(record) : '–'}</div>
        </div>
      </div>
      <form className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-[1.2fr_1fr_1fr_auto]" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label="Date du relevé" />
        <input className="input" type="number" inputMode="numeric" min={0} value={followers} onChange={(e) => setFollowers(e.target.value)} placeholder="Abonnés" aria-label="Nombre d’abonnés" />
        <input className="input" type="number" inputMode="numeric" min={0} value={views} onChange={(e) => setViews(e.target.value)} placeholder="Vues max" aria-label="Vues de ma meilleure vidéo" />
        <button className="btn-primary" type="submit" disabled={followers === ''}><Plus size={16} /> Relevé</button>
      </form>
      {logs.length > 0 && (
        <div className="mt-4 space-y-1">
          <div className="t-soft grid grid-cols-[1fr_1fr_1fr_2rem] gap-2 text-[12.5px] text-muted"><span>Date</span><span className="text-right">Abonnés</span><span className="text-right">Vues max</span><span /></div>
          {logs.map((l) => (
            <div key={l.id} className="grid grid-cols-[1fr_1fr_1fr_2rem] items-center gap-2 text-sm tabular-nums">
              <span>{fmt(l.date, 'd MMM yyyy')}</span>
              <span className="text-right">{nf(l.followers)}</span>
              <span className="text-right">{l.maxViews != null ? nf(l.maxViews) : '–'}</span>
              <button className="grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" onClick={() => onChange((x) => ({ ...x, logs: x.logs.filter((y) => y.id !== l.id) }))} aria-label={`Supprimer le relevé du ${fmt(l.date, 'd MMM')}`}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
