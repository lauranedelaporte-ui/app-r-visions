import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { addDays } from 'date-fns';
import clsx from 'clsx';
import { ArrowLeft, ArrowRight, Plus, Check } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Task } from '@/db/types';
import { Card, ProgressBar } from '@/ui/kit';
import { CheckinForm } from './Inner';
import { SessionDialog, type SessionDraft } from '@/components/agenda/dialogs';
import { createTask, saveJournal, saveReview, updateTask } from '@/db/actions';
import { TaskCheck } from '@/components/BlockDone';
import { tasksForDay } from '@/domain/today';
import { taskScore } from '@/domain/scheduler';
import { sessionLabel } from '@/domain/time';
import { AFFIRMATIONS } from '@/domain/constants';
import { dayKey, fmt, minutesLabel, pick, seeded, sum } from '@/lib/util';
import { confettiBurst, chime } from '@/lib/feedback';

type Kind = 'morning' | 'evening';

/** Choix de priorités parmi les tâches ouvertes : met plannedDate au jour visé. */
function PriorityPicker({ day, max = 3 }: { day: Date; max?: number }) {
  const { d, graph } = useLife();
  const k = dayKey(day);
  const [quick, setQuick] = useState('');
  const open = useMemo(() => d.tasks.filter((t) => (t.status === 'todo' || t.status === 'doing') && !t.suggested && !(t.startDate && t.startDate > k)).sort((a, b) => taskScore(b, day) - taskScore(a, day)), [d.tasks, day]);
  const chosen = open.filter((t) => t.plannedDate === k);
  const others = open.filter((t) => t.plannedDate !== k).slice(0, 12);
  const toggle = (t: Task) => updateTask(t.id, { plannedDate: t.plannedDate === k ? undefined : k });
  const row = (t: Task) => {
    const g = t.goalId ? graph.goalById.get(t.goalId) : undefined;
    const on = t.plannedDate === k;
    return (
      <button key={t.id} onClick={() => toggle(t)} disabled={!on && chosen.length >= max + 2} className={clsx('flex w-full items-center gap-3 rounded-2xl border-2 p-3 text-left transition', on ? 'border-accent bg-accent/10' : 'border-line')}>
        <span className={clsx('grid h-6 w-6 shrink-0 place-items-center rounded-full border-2', on ? 'border-accent bg-accent text-white' : 'border-line')}>{on && <Check size={14} />}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-bold">{t.title}</span>
          <span className="block truncate text-xs text-muted">{g ? `🎯 ${g.title}` : 'Sans objectif'}{t.dueDate ? ` · échéance ${fmt(t.dueDate, 'd MMM')}` : ''}{t.estimateMin ? ` · ${minutesLabel(t.estimateMin)}` : ''}</span>
        </span>
      </button>
    );
  };
  return (
    <div className="space-y-2">
      <div className="text-sm font-bold text-muted">{chosen.length} choisie(s) — vise {max}, pas plus. Le reste peut attendre.</div>
      {chosen.map(row)}
      {others.length > 0 && <div className="t-cap pt-2 text-xs font-black uppercase tracking-wide text-muted">Suggestions (importance × urgence × échéance)</div>}
      {others.map(row)}
      <div className="flex gap-2 pt-2">
        <input className="input" placeholder="Autre chose ? (Entrée)" value={quick} onChange={(e) => setQuick(e.target.value)} onKeyDown={async (e) => { if (e.key === 'Enter' && quick.trim()) { await createTask({ title: quick.trim(), plannedDate: k }); setQuick(''); } }} />
        <button className="btn-soft" onClick={async () => { if (quick.trim()) { await createTask({ title: quick.trim(), plannedDate: k }); setQuick(''); } }}><Plus size={16} /></button>
      </div>
    </div>
  );
}

export default function Ritual() {
  const { d, graph } = useLife();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const hour = new Date().getHours();
  const [kind, setKind] = useState<Kind>((params.get('k') as Kind) || (hour >= 16 ? 'evening' : 'morning'));
  const [step, setStep] = useState(0);
  const today = dayKey();
  const tomorrow = addDays(new Date(), 1);
  const [intention, setIntention] = useState(d.journal.find((j) => j.kind === 'intention' && j.date === today)?.content ?? '');
  const [grats, setGrats] = useState(['', '', '']);
  const [win, setWin] = useState('');
  const [sessionDraft, setSessionDraft] = useState<SessionDraft | null>(null);
  const affirmation = pick(AFFIRMATIONS, seeded('a' + today));
  const { open, doneToday } = useMemo(() => tasksForDay(d.tasks), [d.tasks]);
  const sessionsToday = d.sessions.filter((s) => dayKey(new Date(s.start)) === today).sort((a, b) => a.start.localeCompare(b.start));
  const plannedToday = d.tasks.filter((t) => t.plannedDate === today && !t.suggested);
  const firstWhy = d.goals.find((g) => g.status === 'active' && g.why && Object.values(g.why).some(Boolean));

  const morning = [
    { title: 'Comment te sens-tu ce matin ?', emoji: '🌤️', body: <CheckinForm onDone={() => setStep((s) => s + 1)} />, auto: true },
    {
      title: 'Ton intention du jour', emoji: '🎯',
      body: (
        <div className="space-y-3">
          <p className="text-sm text-muted">Pas une tâche : une manière d’être. « Avancer calmement », « Être douce avec moi », « Finir ce que je commence ».</p>
          <input autoFocus className="input text-lg" value={intention} onChange={(e) => setIntention(e.target.value)} placeholder="Aujourd’hui, je veux…" />
        </div>
      ),
      onNext: async () => { if (intention.trim()) await saveJournal({ id: d.journal.find((j) => j.kind === 'intention' && j.date === today)?.id, kind: 'intention', date: today, content: intention.trim() }); },
    },
    { title: 'Tes 3 priorités', emoji: '⭐', body: <PriorityPicker day={new Date()} /> },
    {
      title: 'Souviens-toi pourquoi', emoji: '💜',
      body: (
        <div className="space-y-4 text-center">
          <p className="t-title text-2xl font-black leading-snug">« {affirmation} »</p>
          {firstWhy && <div className="rounded-3xl bg-soft p-4 text-left text-sm"><div className="t-name font-black">🎯 {firstWhy.title}</div><p className="mt-1">{firstWhy.why?.feel || firstWhy.why?.why || Object.values(firstWhy.why ?? {}).find(Boolean)}</p></div>}
          <Link to="/vision" className="text-sm font-bold text-accent">Ouvrir mon tableau de vision →</Link>
        </div>
      ),
    },
  ];

  const evening = [
    {
      title: 'Ce que tu as vraiment fait', emoji: '📋',
      body: (
        <div className="space-y-3">
          <div className="text-sm text-muted">Le réel, sans jugement. {sessionsToday.length ? `${minutesLabel(sum(sessionsToday, (s) => s.durationSec / 60))} chronométrées.` : 'Aucune session chronométrée.'}</div>
          {sessionsToday.map((s) => <div key={s.id} className="flex justify-between rounded-2xl bg-soft px-3 py-2 text-sm"><span className="truncate font-bold">{fmt(s.start, 'HH:mm')} · {sessionLabel(s, graph)}</span><span className="text-muted">{minutesLabel(s.durationSec / 60)}</span></div>)}
          <button className="btn-soft btn-sm" onClick={() => { const e = new Date(); setSessionDraft({ start: new Date(e.getTime() - 3600000).toISOString(), end: e.toISOString() }); }}><Plus size={14} /> Ajouter une activité oubliée</button>
          {plannedToday.filter((t) => t.status !== 'done').length > 0 && (
            <div className="pt-2">
              <div className="t-cap mb-1 text-xs font-black uppercase tracking-wide text-muted">Prévu aujourd’hui — coche ce qui est fait</div>
              {plannedToday.filter((t) => t.status !== 'done').map((t) => <label key={t.id} className="flex items-center gap-3 py-1"><TaskCheck task={t} /><span className="text-sm font-semibold">{t.title}</span></label>)}
              <p className="text-xs text-muted">Le reste n’est pas un échec : tu pourras le reporter à l’étape « demain ».</p>
            </div>
          )}
          {doneToday.length > 0 && <div className="text-sm font-bold text-good">✅ {doneToday.length} tâche(s) terminée(s) aujourd’hui : {doneToday.map((t) => t.title).join(', ')}</div>}
        </div>
      ),
    },
    {
      title: 'Trois gratitudes', emoji: '💛',
      body: (
        <div className="space-y-2">
          {grats.map((g, i) => <input key={i} autoFocus={i === 0} className="input" value={g} onChange={(e) => setGrats(grats.map((x, j) => (j === i ? e.target.value : x)))} placeholder={`${i + 1}. Je suis reconnaissante pour…`} />)}
        </div>
      ),
      onNext: async () => { for (const g of grats.filter((x) => x.trim())) await saveJournal({ kind: 'gratitude', date: today, content: g.trim() }); setGrats(['', '', '']); },
    },
    {
      title: 'Une victoire du jour', emoji: '🌟',
      body: <input autoFocus className="input text-lg" value={win} onChange={(e) => setWin(e.target.value)} placeholder="Même petite : « j’ai bu assez d’eau », « j’ai commencé »…" />,
      onNext: async () => { if (win.trim()) await saveReview('daily', today, { ...(d.reviews.find((r) => r.id === `daily:${today}`)?.answers ?? {}), wins: win.trim() }); },
    },
    {
      title: 'Tes priorités de demain', emoji: '🌙',
      body: (
        <div className="space-y-3">
          {open.filter((t) => t.plannedDate && t.plannedDate <= today).length > 0 && (
            <button className="btn-soft btn-sm" onClick={async () => { for (const t of open.filter((x) => x.plannedDate && x.plannedDate <= today)) await updateTask(t.id, { plannedDate: dayKey(tomorrow), postponedCount: t.postponedCount + 1 }); }}>
              Reporter à demain ce qui n’est pas fini ({open.filter((t) => t.plannedDate && t.plannedDate <= today).length})
            </button>
          )}
          <PriorityPicker day={tomorrow} />
        </div>
      ),
    },
  ];

  const steps = kind === 'morning' ? morning : evening;
  const cur = steps[step];
  const finished = step >= steps.length;
  const next = async () => {
    await (cur as { onNext?: () => Promise<void> }).onNext?.();
    if (step + 1 >= steps.length) { confettiBurst(); chime('done'); }
    setStep(step + 1);
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center gap-2">
        <button className="btn-ghost btn-sm" onClick={() => (step ? setStep(step - 1) : nav(-1))}><ArrowLeft size={16} /></button>
        <div className="flex flex-1 gap-1 rounded-full bg-soft p-1">
          {(['morning', 'evening'] as Kind[]).map((k) => <button key={k} onClick={() => { setKind(k); setStep(0); }} className={clsx('tab flex-1', kind === k && 'tab-active')}>{k === 'morning' ? '🌅 Matin' : '🌙 Soir'}</button>)}
        </div>
      </div>
      <ProgressBar value={Math.min(1, step / steps.length)} showOver={false} />
      {finished ? (
        <Card className="anim-pop space-y-4 text-center">
          <div className="text-6xl">{kind === 'morning' ? '☀️' : '🌙'}</div>
          <h1 className="t-title text-2xl font-black">{kind === 'morning' ? 'Ta journée est prête.' : 'Belle soirée à toi.'}</h1>
          <p className="text-muted">{kind === 'morning' ? 'Commence par la plus petite étape de ta première priorité.' : 'Ce que tu as fait aujourd’hui compte. Demain est déjà préparé.'}</p>
          <div className="flex justify-center gap-2">
            <Link to="/" className="btn-primary">Accueil</Link>
            {kind === 'morning' && <Link to="/chrono" className="btn-soft">Lancer le chrono</Link>}
          </div>
        </Card>
      ) : (
        <Card key={kind + step} className="anim-slide-up space-y-4">
          <div className="text-center">
            <div className="text-5xl">{cur.emoji}</div>
            <div className="t-cap mt-1 text-xs font-black uppercase tracking-wide text-muted">Étape {step + 1} / {steps.length} · environ {kind === 'morning' ? 3 : 4} min au total</div>
            <h1 className="t-title mt-1 text-2xl font-black">{cur.title}</h1>
          </div>
          {cur.body}
          {!(cur as { auto?: boolean }).auto && (
            <div className="flex justify-between gap-2 pt-2">
              <button className="btn-ghost" onClick={() => setStep(step + 1)}>Passer</button>
              <button className="btn-primary" onClick={next}>{step + 1 === steps.length ? 'Terminer' : 'Suivant'} <ArrowRight size={16} /></button>
            </div>
          )}
          {(cur as { auto?: boolean }).auto && <button className="btn-ghost w-full" onClick={() => setStep(step + 1)}>Passer cette étape</button>}
        </Card>
      )}
      {sessionDraft && <SessionDialog draft={sessionDraft} onClose={() => setSessionDraft(null)} />}
    </div>
  );
}
