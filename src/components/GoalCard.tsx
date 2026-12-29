import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChartPie, ImagePlus, Plus } from 'lucide-react';
import { db } from '@/db/db';
import { useLife } from '@/db/hooks';
import type { Goal, ID } from '@/db/types';
import { addContribution, completeTask, deleteContribution, getKV, reopenTask, resizeImage, saveFile, setKV, updateGoal } from '@/db/actions';
import { defaultArt, type ArtKind, type BoardPrefs } from '@/domain/goalBoard';
import { goalItems } from '@/domain/split';
import { progressText } from '@/domain/progress';
import { Checkbox, Field, Modal } from '@/ui/kit';
import { dayKey, minutesLabel, nowIso, uid } from '@/lib/util';
import { buzz, chime } from '@/lib/feedback';
import { toast } from '@/lib/events';
import { toneOfArt } from '@/lib/tone';
import { StoredImage } from './Media';
import { useUI } from './UIProvider';
import GoalArt, { ART_LABEL } from './GoalArt';
import SharePie from './SharePie';
import Gauge from './Gauge';
import GoalSetup from './GoalSetup';
import { tiktokGoal } from '@/pages/TikTok';

const PREFS = 'goalBoard';
export const useBoardPrefs = () => useLiveQuery(() => getKV<BoardPrefs>(PREFS, {}), []);
export const saveBoardPrefs = async (f: (p: BoardPrefs) => BoardPrefs) => setKV(PREFS, f(await getKV<BoardPrefs>(PREFS, {})));

const nf = (n: number) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(n);

/** Le chiffre glisse vers sa nouvelle valeur. */
function useTween(value: number) {
  const [shown, setShown] = useState(value);
  const cur = useRef(value);
  useEffect(() => {
    const from = cur.current;
    if (from === value) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 700);
      cur.current = k === 1 ? value : from + (value - from) * (1 - (1 - k) ** 3);
      setShown(cur.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return Number.isInteger(value) ? Math.round(shown) : shown;
}

/** Dessin, chiffre et boutons rapides : tout ce qui sert à remplir un objectif. */
export function GoalFill({ goal }: { goal: Goal }) {
  const { d, progress, graph } = useLife();
  const ui = useUI();
  const prefs = useBoardPrefs();
  const [undo, setUndo] = useState<{ label: string; run: () => Promise<unknown> } | null>(null);
  const [exact, setExact] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const p = progress.get(goal.id)!;
  const kind = prefs?.art?.[goal.id] ?? defaultArt(goal);
  const byTasks = d.plans?.[goal.id]?.mode === 'tasks';
  const quantity = goal.method === 'quantity' && !byTasks;
  const source = goal.financeSourceId ? graph.goalById.get(goal.financeSourceId) : goal.isFinance ? goal : undefined;
  const viaTikTok = tiktokGoal(d.goals)?.id === goal.id;
  const value = useTween(p.done ?? 0);
  const unknown = quantity && !source && goal.currentValue == null;
  const [setup, setSetup] = useState(false);

  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 7000);
    return () => clearTimeout(t);
  }, [undo]);

  const did = (label: string, run: () => Promise<unknown>, up = true) => {
    if (up) { chime('done'); buzz(12); }
    setUndo({ label, run });
  };
  const deposit = async (n: number) => {
    const id = await addContribution({ goalId: source!.id, date: dayKey(), kind: 'deposit', amount: n });
    did(`+${nf(n)} ${goal.unit ?? ''}`.trim(), () => deleteContribution(id));
  };

  const timed = !byTasks && goal.method === 'duration';
  const target = timed ? minutesLabel(p.total ?? 0) : nf(p.total ?? 0);
  const done = timed ? minutesLabel(value) : nf(value);
  const has = (p.total ?? 0) > 0;

  return (
    <div className="flex items-center gap-3.5">
      <button type="button" className="shrink-0" onClick={() => setPicking(true)} aria-label="Changer le dessin" title="Changer le dessin">
        <GoalArt kind={kind} value={p.capped} className="w-[100px] sm:w-[118px]" />
      </button>
      <div className="min-w-0 flex-1">
        {p.todo && !quantity && !p.total ? (
          <div className="text-[15px] text-muted">Pas encore défini</div>
        ) : unknown ? (
          <div className="text-[15px] text-muted">Cible : {nf(p.total ?? 0)} {goal.unit}</div>
        ) : (
          <div className="tabular-nums leading-tight">
            <span className="text-[26px] font-light tracking-tight">{done}</span>
            {has && <span className="whitespace-nowrap text-[14px] text-muted"> / {target} {quantity ? goal.unit : timed || (!byTasks && goal.method === 'habit') ? '' : 'étapes'}</span>}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {viaTikTok && <Link to="/tiktok" className="pill-btn">Noter mes abonnés</Link>}
          {quantity && !viaTikTok && has && <button type="button" className="pill-btn" onClick={() => setExact('')}>{source ? 'Noter un versement' : unknown ? 'Noter mon chiffre' : 'Mettre à jour'}</button>}
          {!byTasks && goal.method === 'duration' && <button type="button" className="pill-btn" onClick={() => ui.start({ goalId: goal.id })}>Chronométrer</button>}
          {!byTasks && goal.method === 'habit' && <Link to="/habitudes" className="pill-btn">Mes habitudes</Link>}
          {p.todo && !(quantity && has) && <button type="button" className="pill-btn" onClick={() => setSetup(true)}>Définir ma progression</button>}
          {!p.todo && <button type="button" className="pill-btn pill-round" onClick={() => setSetup(true)} aria-label="Changer comment ça se mesure" title="Changer comment ça se mesure"><ChartPie size={16} strokeWidth={1.7} /></button>}
        </div>
        {undo && (
          <div className="anim-slide-up mt-2 flex items-center gap-2 text-[13px] text-muted" role="status">
            {undo.label}
            <button type="button" className="py-1 font-medium text-accent" onClick={async () => { const u = undo; setUndo(null); await u.run(); }}>Annuler</button>
          </div>
        )}
      </div>

      {setup && <GoalSetup goal={goal} onClose={() => setSetup(false)} />}
      <Modal open={exact !== null} onClose={() => setExact(null)} title={source ? 'Noter un versement' : 'Mon chiffre actuel'}>
        <form className="space-y-4 pb-3" onSubmit={async (e) => {
          e.preventDefault();
          const n = Number((exact ?? '').replace(/\s/g, '').replace(',', '.'));
          if (!exact?.trim() || !Number.isFinite(n) || n < 0 || (source && n === 0)) return;
          setExact(null);
          if (source) return deposit(n);
          const before = goal.currentValue;
          await updateGoal(goal.id, { currentValue: n });
          did(`${nf(n)} ${goal.unit ?? ''}`.trim(), () => updateGoal(goal.id, { currentValue: before }), n > (before ?? 0));
        }}>
          <Field label={`${source ? 'Montant' : 'Où j’en suis'}${goal.unit ? ` (${goal.unit})` : ''}`}>
            <input className="input" inputMode="decimal" autoFocus value={exact ?? ''} onChange={(e) => setExact(e.target.value)} />
          </Field>
          <button className="btn-primary w-full">Enregistrer</button>
        </form>
      </Modal>
      <Modal open={picking} onClose={() => setPicking(false)} title="Choisir le dessin">
        <div className="grid grid-cols-3 gap-3 pb-3">
          {(Object.keys(ART_LABEL) as ArtKind[]).map((k) => (
            <button key={k} type="button" aria-pressed={k === kind} className={clsx('rounded-2xl bg-soft p-2 text-[13px] text-muted', k === kind && 'outline outline-2 outline-accent')} onClick={async () => { await saveBoardPrefs((x) => ({ ...x, art: { ...x.art, [goal.id]: k } })); setPicking(false); }}>
              <GoalArt kind={k} value={0.7} className="w-full" />
              {ART_LABEL[k]}
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}

/** Prochain repère écrit par la personne (« 50 % : … »). */
function NextMark({ goal, value }: { goal: Goal; value: number }) {
  const { d } = useLife();
  const next = Object.entries(d.plans?.[goal.id]?.marks ?? {}).map(([k, v]) => [Number(k), v] as const).sort((a, b) => a[0] - b[0]).find(([k]) => value * 100 < k);
  return next ? <p className="text-[13px] text-muted"><span className="tabular-nums text-ink">{next[0]} %</span> · {next[1]}</p> : null;
}

/** Camembert des parts : ce qui est fait en plein, le reste en clair. */
export function GoalShares({ goal }: { goal: Goal }) {
  const { d, graph, progress } = useLife();
  const plan = d.plans?.[goal.id];
  if (plan?.mode !== 'tasks') return null;
  const items = goalItems(goal, graph);
  const v = progress.get(goal.id)!.capped;
  const missing = items.filter((i) => !plan.shares?.[i.id]).length;
  return (
    <div className="card flex items-center gap-4 p-5">
      <SharePie className="w-[104px] shrink-0" parts={items.map((i) => ({ id: i.id, value: plan.shares?.[i.id] ?? 0, color: i.done ? 'var(--accent)' : 'color-mix(in oklab, var(--accent) 20%, var(--card))' }))} />
      <div className="min-w-0 flex-1 space-y-1">
        <div className="text-[16px] font-medium">Répartition</div>
        <p className="text-[13px] text-muted">Chaque part est une étape. En plein : ce qui est fait.</p>
        {missing > 0 && <p className="text-[13px] text-muted">{missing} étape{missing > 1 ? 's' : ''} sans part : touche le petit camembert au-dessus pour répartir.</p>}
        <NextMark goal={goal} value={v} />
      </div>
    </div>
  );
}

function Photos({ goal }: { goal: Goal }) {
  const ids = goal.whyFileIds ?? [];
  const photos = useLiveQuery(async () => (await db.files.bulkGet(ids)).filter((f) => f?.mime.startsWith('image')).map((f) => f!.id), [ids.join()]) ?? [];
  const file = useRef<HTMLInputElement>(null);
  const add = async (f?: File) => {
    if (!f) return;
    try {
      const id = await saveFile(await resizeImage(f), f.name, 'goal', goal.id);
      await updateGoal(goal.id, { whyFileIds: [...((await db.goals.get(goal.id))?.whyFileIds ?? []), id] });
    } catch {
      toast('Cette image n’a pas pu être lue.', 'warn');
    }
  };
  return (
    <div className="flex gap-2">
      {photos.slice(0, 3).map((id, i) => <span key={id} className={clsx('photo-frame', i % 2 ? 'rotate-[1.2deg]' : '-rotate-[1.2deg]')}><StoredImage id={id} className="h-full w-full object-cover" /></span>)}
      {photos.length < 3 && (
        <button type="button" onClick={() => file.current?.click()} aria-label="Ajouter une photo" title="Ajouter une photo" className={clsx('photo-add', photos.length === 0 && 'photo-add-wide')}>
          <ImagePlus size={17} strokeWidth={1.5} />{photos.length === 0 && <span>Ajouter une photo</span>}
        </button>
      )}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void add(f); }} />
    </div>
  );
}

interface Step { id: ID; title: string; done: boolean; toggle?: () => unknown; to?: string; value?: number; text?: string; share?: number }

function Steps({ goal }: { goal: Goal }) {
  const { d, graph, progress } = useLife();
  const ui = useUI();
  const shares = d.plans?.[goal.id]?.mode === 'tasks' ? d.plans[goal.id].shares : undefined;
  const all: Step[] = goalItems(goal, graph).map((i) => {
    const base = { id: i.id, title: i.title, done: i.done, share: shares ? shares[i.id] ?? 0 : undefined };
    if (i.kind === 'objectif') return { ...base, to: `/objectifs/${i.id}`, value: progress.get(i.id)!.capped, text: progressText(progress.get(i.id)) };
    if (i.kind === 'tache') return { ...base, toggle: () => (i.done ? reopenTask(i.id) : completeTask(i.id)) };
    return {
      ...base,
      toggle: async () => {
        const cur = (await db.goals.get(goal.id))?.milestones ?? [];
        if (!i.done) { chime('done'); buzz(12); }
        await updateGoal(goal.id, { milestones: cur.map((x) => (x.id === i.id ? { ...x, done: !i.done, doneAt: i.done ? undefined : nowIso() } : x)) });
      },
    };
  });
  // L'ordre est figé à l'ouverture : une étape cochée reste à sa place, barrée.
  const LIMIT = 5;
  const [order] = useState(() => (all.length <= LIMIT ? all : [...all.filter((s) => s.done).slice(-1), ...all.filter((s) => !s.done)]).map((s) => s.id));
  const [adding, setAdding] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const byId = new Map(all.map((s) => [s.id, s]));
  const kept = order.map((id) => byId.get(id)).filter((s): s is Step => !!s);
  const list = [...kept, ...all.filter((s) => !order.includes(s.id))];
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[13px] text-muted">
        <span>Mes étapes{all.length > 0 && ` · ${all.filter((s) => s.done).length} sur ${all.length}`}</span>
        <button type="button" className="-m-2 p-2 text-accent" onClick={() => (goal.method === 'milestones' ? setAdding('') : ui.editTask({ goalId: goal.id, categoryId: goal.categoryId }))} aria-label="Ajouter une étape" title="Ajouter une étape"><Plus size={17} strokeWidth={1.7} /></button>
      </div>
      {(open ? list : list.slice(0, LIMIT)).map((s) => (
        <div key={s.id} className="flex min-h-10 items-center gap-3 border-t border-line/60 py-1.5 text-[15px] first-of-type:border-t-0">
          {s.toggle ? <Checkbox checked={s.done} onChange={() => void s.toggle!()} size={22} color="var(--accent)" label={s.title} /> : <span className={clsx('grid h-[22px] w-[22px] shrink-0 place-items-center text-[10px]', s.done ? 'text-accent' : 'text-muted')}><svg viewBox="0 0 24 24" className="h-full w-full -rotate-90"><circle cx="12" cy="12" r="10" fill="none" stroke="var(--line)" strokeWidth="2.5" /><circle cx="12" cy="12" r="10" fill="none" stroke="var(--accent)" strokeWidth="2.5" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - (s.done ? 1 : s.value ?? 0)} /></svg></span>}
          {s.to ? <Link to={s.to} className={clsx('min-w-0 flex-1 leading-snug', s.done && 'text-muted line-through')}>{s.title}</Link> : <span className={clsx('min-w-0 flex-1 leading-snug transition-colors', s.done && 'text-muted line-through')}>{s.title}</span>}
          <span className="shrink-0 text-[13px] tabular-nums text-muted">{s.share !== undefined ? (s.share ? `${s.share} %` : 'sans part') : s.to && !s.done ? s.text : ''}</span>
        </div>
      ))}
      {adding !== null && (
        <form className="flex gap-2 py-1.5" onSubmit={async (e) => {
          e.preventDefault();
          const title = adding.trim();
          setAdding(null);
          if (title) await updateGoal(goal.id, { milestones: [...((await db.goals.get(goal.id))?.milestones ?? []), { id: uid(), title, done: false }] });
        }}>
          <input className="input" autoFocus placeholder="Nouvelle étape" value={adding} onChange={(e) => setAdding(e.target.value)} />
          <button className="pill-btn self-center">Ajouter</button>
        </form>
      )}
      {list.length > LIMIT && <button type="button" className="pt-2 text-[13px] text-accent" onClick={() => setOpen((x) => !x)}>{open ? 'Réduire' : `Voir les ${list.length} étapes`}</button>}
    </div>
  );
}

/** Une carte par objectif : photos, dessin qui se remplit, boutons rapides, étapes et jauge. */
export default function GoalCard({ goal }: { goal: Goal }) {
  const { d, progress } = useLife();
  const p = progress.get(goal.id)!;
  const prefs = useBoardPrefs();
  const cat = d.categories.find((c) => c.id === goal.categoryId);
  return (
    <article className={clsx('card goal-tone space-y-4 p-5', toneOfArt(prefs?.art?.[goal.id] ?? defaultArt(goal)))}>
      <div>
        {cat && <div className="mb-0.5 text-[13px] text-muted">{cat.name}</div>}
        <Link to={`/objectifs/${goal.id}`} className="block text-[19px] font-medium leading-snug">{goal.title}</Link>
      </div>
      <Photos goal={goal} />
      <div className="goal-panel"><GoalFill goal={goal} /></div>
      <Steps goal={goal} />
      <Gauge value={p.periodic ? p.ratio : p.capped} todo={p.todo} label={goal.status === 'done' ? 'Accompli' : p.periodic ? p.label : ''} />
      <NextMark goal={goal} value={p.capped} />
    </article>
  );
}
