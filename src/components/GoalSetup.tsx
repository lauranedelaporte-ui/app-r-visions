import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { ChartPie, Hash, Minus, Plus, Sparkles } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Goal } from '@/db/types';
import { createTask, saveGoalPlan, updateGoal } from '@/db/actions';
import { balance, goalItems, parseSplit } from '@/domain/split';
import { Field, Modal } from '@/ui/kit';
import { capability, type SampleFn } from '@/lib/host';
import { askClaudeSplit } from '@/lib/ai';
import { minutesLabel, nowIso } from '@/lib/util';
import SharePie, { shade } from './SharePie';

const nf = (n: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(n);
const num = (s: string) => (s.trim() ? Number(s.replace(/\s/g, '').replace(',', '.')) : NaN);
const MARKS = ['25', '50', '75', '100'];

/** Les questions pour un objectif : comment il se mesure, puis la part de chaque tâche. Rien n'est enregistré avant « Valider ». */
export default function GoalSetup({ goal, step, onClose, onNext }: { goal: Goal; step?: string; onClose: () => void; onNext?: () => void }) {
  const { d, graph } = useLife();
  const plan = d.plans?.[goal.id];
  const [mode, setMode] = useState<'number' | 'tasks' | null>(plan?.mode ?? (goal.method === 'quantity' ? 'number' : null));
  const done = onNext ?? onClose;

  // Chiffre
  const [target, setTarget] = useState(goal.targetValue ? String(goal.targetValue) : '');
  const [unit, setUnit] = useState(goal.unit ?? '');
  const [current, setCurrent] = useState(goal.currentValue != null ? String(goal.currentValue) : '');
  const [source, setSource] = useState(goal.isFinance ? goal.id : goal.financeSourceId ?? '');
  const pots = d.goals.filter((g) => g.isFinance && g.status === 'active');
  const t = num(target);

  // Tâches
  const items = goalItems(goal, graph);
  const ids = items.map((i) => i.id);
  const [shares, setShares] = useState<Record<string, number>>(() => plan?.shares ?? balance(ids, Object.fromEntries(ids.map((id) => [id, goal.milestones?.find((m) => m.id === id)?.weight ?? 1]))));
  const [marks, setMarks] = useState<Record<string, string>>(plan?.marks ?? {});
  const [fresh, setFresh] = useState('');
  const [ai, setAi] = useState<SampleFn | null>(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const abort = useRef<AbortController | null>(null);
  useEffect(() => {
    void capability<SampleFn>('sample').then((s) => setAi(() => s));
    return () => abort.current?.abort();
  }, []);
  const total = ids.reduce((a, id) => a + (shares[id] ?? 0), 0);
  const setShare = (id: string, v: number) => setShares((s) => ({ ...s, [id]: Math.min(100, Math.max(0, Math.round(v) || 0)) }));

  const ask = async () => {
    if (!ai) return;
    setAsking(true);
    setNote('');
    abort.current = new AbortController();
    const signal = abort.current.signal;
    try {
      const text = await askClaudeSplit(ai, goal, items, marks, signal);
      if (signal.aborted) return;
      const s = parseSplit(text, ids);
      if (s) setShares(s);
      setNote(s ? 'Proposition de l’IA. Change ce que tu veux, puis valide.' : 'La proposition n’était pas lisible. Réessaie, ou répartis à la main.');
    } catch (e) {
      if (!signal.aborted) setNote((e as Error).message);
    } finally {
      if (!signal.aborted) setAsking(false);
    }
  };

  const ok = mode === 'number' ? t > 0 && (!current.trim() || Number.isFinite(num(current))) : mode === 'tasks' ? items.length > 0 && total === 100 : false;
  const save = async () => {
    if (mode === 'number') {
      const own = source === goal.id;
      await updateGoal(goal.id, {
        method: 'quantity', targetValue: t, unit: unit.trim() || undefined,
        ...(own ? {} : source ? { financeSourceId: source } : { financeSourceId: undefined, isFinance: goal.isFinance ? false : goal.isFinance, currentValue: current.trim() ? num(current) : undefined }),
      });
      await saveGoalPlan(goal.id, { mode, marks: plan?.marks, at: nowIso() });
    } else if (mode === 'tasks') {
      await saveGoalPlan(goal.id, { mode, shares: Object.fromEntries(ids.map((id) => [id, shares[id] ?? 0])), marks: Object.fromEntries(Object.entries(marks).filter(([, v]) => v.trim())), at: nowIso() });
    }
    done();
  };

  return (
    <Modal open onClose={onClose} title={step ? `Ma progression · ${step}` : 'Ma progression'} footer={
      <>
        <button className="btn-soft" onClick={done}>{onNext ? 'Plus tard' : 'Annuler'}</button>
        <button className="btn-primary" disabled={!ok} onClick={save}>Valider</button>
      </>
    }>
      <div className="space-y-5 pb-2">
        <div>
          <h3 className="text-[20px] font-medium leading-snug">{goal.title}</h3>
          <p className="mt-1 text-[14px] text-muted">Comment tu sais que tu avances ?</p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          {([['number', Hash, 'Avec un vrai chiffre', 'Un montant, des abonnés, une note…'], ['tasks', ChartPie, 'Avec mes tâches', 'Chaque tâche faite ajoute sa part.']] as const).map(([k, Icon, title, text]) => (
            <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)} className={clsx('rounded-2xl bg-soft p-3.5 text-left', mode === k && 'outline outline-2 outline-accent')}>
              <Icon size={19} strokeWidth={1.6} className="mb-2 text-accent" />
              <div className="text-[15px] font-medium leading-tight">{title}</div>
              <div className="mt-1 text-[13px] leading-snug text-muted">{text}</div>
            </button>
          ))}
        </div>

        {mode === 'number' && (
          <div className="space-y-4">
            <div className="grid grid-cols-[1fr_110px] gap-3">
              <Field label="100 %, c’est combien ?"><input className="input" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></Field>
              <Field label="Unité"><input className="input" value={unit} placeholder="€" onChange={(e) => setUnit(e.target.value)} /></Field>
            </div>
            {pots.length > 0 && (
              <Field label="Où est ce chiffre ?">
                <select className="input" value={source} onChange={(e) => setSource(e.target.value)}>
                  <option value="">Je le note moi-même</option>
                  {pots.map((g) => <option key={g.id} value={g.id}>{g.id === goal.id ? 'Dans mes finances (versements)' : `Je suis : ${g.title}`}</option>)}
                </select>
              </Field>
            )}
            {!source && <Field label="Où j’en suis aujourd’hui (tu peux laisser vide)"><input className="input" inputMode="decimal" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>}
            {t > 0 && (
              <div className="rounded-2xl bg-soft px-4 py-2 text-[14px]">
                {[25, 50, 75, 100].map((k) => <div key={k} className="flex justify-between py-1"><span className="text-muted">{k} %</span><span className="tabular-nums">{nf((t * k) / 100)} {unit}</span></div>)}
              </div>
            )}
            <p className="text-[13px] text-muted">Le % suit seulement ce chiffre. Tes tâches restent affichées, mais ne le font pas monter.</p>
          </div>
        )}

        {mode === 'tasks' && (
          <div className="space-y-4">
            {items.length > 0 && (
              <>
                <div className="flex items-center gap-4">
                  <SharePie className="w-[112px] shrink-0" parts={items.map((i, k) => ({ id: i.id, value: shares[i.id] ?? 0, color: shade(k) }))}>
                    <span className={clsx('text-[18px] tabular-nums', total !== 100 && 'text-warn')}>{total} %</span>
                  </SharePie>
                  <div className="min-w-0 flex-1 space-y-2">
                    {ai && <button type="button" className="pill-btn" disabled={asking} onClick={ask}><Sparkles size={15} className="mr-1.5" /> {asking ? 'Je réfléchis…' : 'Proposer avec l’IA'}</button>}
                    <button type="button" className="pill-btn" onClick={() => setShares(balance(ids))}>Parts égales</button>
                  </div>
                </div>
                {note && <p className="text-[13px] text-muted" role="status">{note}</p>}
                <div>
                  {items.map((i, k) => (
                    <div key={i.id} className="flex items-center gap-2.5 border-t border-line/60 py-2">
                      <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: shade(k) }} />
                      <span className={clsx('min-w-0 flex-1 text-[15px] leading-snug', i.done && 'text-muted line-through')}>{i.title}{i.estimateMin ? <span className="text-[13px] text-muted"> · {minutesLabel(i.estimateMin)}</span> : null}</span>
                      <button type="button" className="pill-btn pill-round" onClick={() => setShare(i.id, (shares[i.id] ?? 0) - 5)} aria-label={`Moins pour ${i.title}`}><Minus size={14} /></button>
                      <input className="w-9 bg-transparent text-center text-[15px] tabular-nums outline-none" inputMode="numeric" aria-label={`Part de ${i.title}, en %`} value={shares[i.id] ?? 0} onChange={(e) => setShare(i.id, Number(e.target.value))} />
                      <button type="button" className="pill-btn pill-round" onClick={() => setShare(i.id, (shares[i.id] ?? 0) + 5)} aria-label={`Plus pour ${i.title}`}><Plus size={14} /></button>
                    </div>
                  ))}
                </div>
                {total !== 100 && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl bg-soft px-4 py-3 text-[14px]">
                    {total < 100 ? `Il reste ${100 - total} % à placer.` : `${total - 100} % en trop.`}
                    <button type="button" className="font-medium text-accent" onClick={() => setShares(balance(ids, shares))}>Ajuster à 100 %</button>
                  </div>
                )}
              </>
            )}
            <form className="flex gap-2" onSubmit={async (e) => {
              e.preventDefault();
              const title = fresh.trim();
              if (!title) return;
              setFresh('');
              const id = await createTask({ title, goalId: goal.id, categoryId: goal.categoryId });
              if (!items.length) setShares({ [id]: 100 });
            }}>
              <input className="input" value={fresh} onChange={(e) => setFresh(e.target.value)} placeholder={items.length ? 'Ajouter une tâche' : 'Première tâche pour y arriver'} />
              <button className="pill-btn self-center">Ajouter</button>
            </form>
            {items.length > 0 && (
              <details>
                <summary className="cursor-pointer text-[14px] text-accent">Mes repères : à 25 %, à 50 %… j’en suis où ?</summary>
                <div className="mt-3 space-y-2">
                  {MARKS.map((m) => (
                    <label key={m} className="flex items-center gap-3 text-[14px]"><span className="w-12 shrink-0 tabular-nums text-muted">{m} %</span><input className="input" value={marks[m] ?? ''} placeholder="Facultatif" onChange={(e) => setMarks({ ...marks, [m]: e.target.value })} /></label>
                  ))}
                </div>
              </details>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
