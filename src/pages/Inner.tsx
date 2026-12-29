import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import clsx from 'clsx';
import { Pencil, Plus, Trash2, Play, Square, Search } from 'lucide-react';
import { useLife, useNow } from '@/db/hooks';
import type { JournalEntry, JournalKind, Routine } from '@/db/types';
import { Card, Checkbox, Empty, Field, Modal, PageHeader, Section, Segmented, Chip } from '@/ui/kit';
import { addSession, deleteJournal, getKV, saveJournal, saveRoutine, setKV, toggleRoutineStep } from '@/db/actions';
import { INTROSPECTION_QUESTIONS, JOURNAL_KIND_LABEL } from '@/domain/constants';
import { dayKey, durationClock, fmt, pick, seeded, uid } from '@/lib/util';
import { chime, buzz } from '@/lib/feedback';
import { toast } from '@/lib/events';
import { ask } from '@/lib/dialog';

type Tab = 'journal' | 'checkin' | 'breathe' | 'meditate' | 'routines';
const WRITE_KINDS: JournalKind[] = ['journal', 'gratitude', 'dream', 'reflection', 'intention', 'intention-month'];
const KIND_EMOJI: Partial<Record<JournalKind, string>> = { journal: '📓', gratitude: '💛', dream: '🌙', reflection: '🔍', intention: '🎯', 'intention-month': '🗓️', morning: '🌅', evening: '🌙', checkin: '🌤️' };
export const MOODS = ['😞', '😕', '😐', '🙂', '😄'];
export const ENERGY = ['🪫', '😴', '🙂', '⚡', '🔥'];

export async function markManualMission(id: string, date = dayKey()) {
  const list = new Set(await getKV<string[]>('manualMissions', []));
  list.add(`${id}:${date}`);
  await setKV('manualMissions', [...list]);
}

export function questionOfDay(date = dayKey()) {
  return pick(INTROSPECTION_QUESTIONS, seeded('q' + date));
}

function EntryEditor({ entry, onClose }: { entry: Partial<JournalEntry>; onClose: () => void }) {
  const [e, setE] = useState(entry);
  return (
    <Modal open onClose={onClose} title={`${KIND_EMOJI[e.kind ?? 'journal']} ${JOURNAL_KIND_LABEL[e.kind ?? 'journal']}`} footer={
      <>
        {e.id && <button className="btn-ghost mr-auto text-bad" onClick={async () => { if (await ask('Supprimer cette entrée ?', { danger: true })) { await deleteJournal(e.id!); onClose(); } }}><Trash2 size={16} /></button>}
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { if (!e.content?.trim()) return; await saveJournal(e as JournalEntry); toast('Enregistré 💛', 'good'); onClose(); }}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Type">
            <select className="input" value={e.kind} onChange={(x) => setE({ ...e, kind: x.target.value as JournalKind })}>
              {WRITE_KINDS.map((k) => <option key={k} value={k}>{KIND_EMOJI[k]} {JOURNAL_KIND_LABEL[k]}</option>)}
            </select>
          </Field>
          <Field label="Date"><input type="date" className="input" value={e.date ?? dayKey()} onChange={(x) => setE({ ...e, date: x.target.value })} /></Field>
        </div>
        {e.prompt && <div className="rounded-2xl bg-accent/10 p-3 text-sm font-bold text-accent">{e.prompt}</div>}
        <Field label="Titre (facultatif)"><input className="input" value={e.title ?? ''} onChange={(x) => setE({ ...e, title: x.target.value })} /></Field>
        <textarea autoFocus className="input min-h-48" value={e.content ?? ''} onChange={(x) => setE({ ...e, content: x.target.value })} placeholder={e.kind === 'gratitude' ? 'Aujourd’hui, je suis reconnaissante pour…' : e.kind === 'dream' ? 'Cette nuit, j’ai rêvé que…' : 'Écris librement, personne d’autre ne lira.'} />
      </div>
    </Modal>
  );
}

function JournalTab() {
  const { d } = useLife();
  const [edit, setEdit] = useState<Partial<JournalEntry> | null>(null);
  const [filter, setFilter] = useState<JournalKind | 'all'>('all');
  const [q, setQ] = useState('');
  const question = questionOfDay();
  const entries = d.journal
    .filter((j) => (filter === 'all' ? j.kind !== 'checkin' : j.kind === filter))
    .filter((j) => !q || (j.content + ' ' + (j.title ?? '')).toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  const quick = async (kind: JournalKind, content: string) => {
    if (!content.trim()) return;
    await saveJournal({ kind, content: content.trim() });
    toast('Ajouté 💛', 'good');
  };
  const [grat, setGrat] = useState('');
  return (
    <div className="space-y-5">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="bg-gradient-to-br from-accent/10 to-transparent">
          <div className="t-cap text-xs font-black uppercase tracking-wide text-accent">Question du jour</div>
          <div className="t-title mt-1 text-lg font-black">{question}</div>
          <button className="btn-primary btn-sm mt-3" onClick={() => setEdit({ kind: 'reflection', prompt: question, date: dayKey(), content: '' })}><Pencil size={14} /> Y répondre</button>
        </Card>
        <Card>
          <div className="t-cap text-xs font-black uppercase tracking-wide text-muted">Gratitude express</div>
          <div className="mt-2 flex gap-2">
            <input className="input" value={grat} onChange={(e) => setGrat(e.target.value)} placeholder="Je suis reconnaissante pour…" onKeyDown={async (e) => { if (e.key === 'Enter') { await quick('gratitude', grat); setGrat(''); } }} />
            <button className="btn-primary" onClick={async () => { await quick('gratitude', grat); setGrat(''); }}><Plus size={16} /></button>
          </div>
          <div className="mt-2 text-xs text-muted">{d.journal.filter((j) => j.kind === 'gratitude').length} gratitudes notées au total</div>
        </Card>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary btn-sm" onClick={() => setEdit({ kind: 'journal', date: dayKey(), content: '' })}><Plus size={14} /> Écrire</button>
        <select className="input w-auto py-1.5 text-sm" value={filter} onChange={(e) => setFilter(e.target.value as JournalKind | 'all')}>
          <option value="all">Tout</option>
          {[...WRITE_KINDS, 'morning', 'evening'].map((k) => <option key={k} value={k}>{JOURNAL_KIND_LABEL[k as JournalKind]}</option>)}
        </select>
        <div className="relative flex-1"><Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" /><input className="input py-1.5 pl-8 text-sm" placeholder="Rechercher" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      </div>
      {entries.length ? (
        <div className="space-y-3">
          {entries.map((j) => (
            <Card key={j.id} onClick={() => setEdit(j)} className="cursor-pointer">
              <div className="flex items-center gap-2 text-xs font-bold text-muted">
                <span>{KIND_EMOJI[j.kind]} {JOURNAL_KIND_LABEL[j.kind]}</span>·<span className="capitalize">{fmt(j.date, 'EEEE d MMMM yyyy')}</span>
                {j.mood && <span>{MOODS[j.mood - 1]}</span>}
              </div>
              {j.title && <div className="t-name mt-1 font-black">{j.title}</div>}
              {j.prompt && <div className="mt-1 text-sm font-bold text-accent">{j.prompt}</div>}
              <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-sm">{j.content}</p>
            </Card>
          ))}
        </div>
      ) : <Empty emoji="📓" title="Ton espace à toi">Journal, gratitudes, rêves, intentions : tout reste sur ton appareil.</Empty>}
      {edit && <EntryEditor entry={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

export function CheckinForm({ onDone }: { onDone?: () => void }) {
  const { d } = useLife();
  const today = dayKey();
  const existing = d.journal.find((j) => j.kind === 'checkin' && j.date === today);
  const [mood, setMood] = useState(existing?.mood ?? 0);
  const [energy, setEnergy] = useState(existing?.energy ?? 0);
  const [note, setNote] = useState(existing?.content ?? '');
  return (
    <div className="space-y-4">
      <div>
        <div className="label">Mon humeur</div>
        <div className="flex justify-between gap-1">{MOODS.map((m, i) => <button key={m} onClick={() => setMood(i + 1)} className={clsx('flex-1 rounded-2xl py-2 text-3xl transition', mood === i + 1 ? 'scale-110 bg-accent/15 ring-2 ring-accent' : 'opacity-60 hover:opacity-100')}>{m}</button>)}</div>
      </div>
      <div>
        <div className="label">Mon énergie</div>
        <div className="flex justify-between gap-1">{ENERGY.map((m, i) => <button key={m} onClick={() => setEnergy(i + 1)} className={clsx('flex-1 rounded-2xl py-2 text-3xl transition', energy === i + 1 ? 'scale-110 bg-warn/15 ring-2 ring-warn' : 'opacity-60 hover:opacity-100')}>{m}</button>)}</div>
      </div>
      <Field label="Un mot sur ma journée (facultatif)"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <button className="btn-primary w-full" disabled={!mood || !energy} onClick={async () => {
        await saveJournal({ id: existing?.id, kind: 'checkin', date: today, mood, energy, content: note || ' ' });
        toast(energy <= 2 ? 'Merci de t’écouter. Aujourd’hui, la version minimale suffit 🌱' : 'Noté 🌤️', 'good');
        onDone?.();
      }}>{existing ? 'Mettre à jour' : 'Enregistrer'}</button>
    </div>
  );
}

function CheckinTab() {
  const { d } = useLife();
  const last = d.journal.filter((j) => j.kind === 'checkin').sort((a, b) => b.date.localeCompare(a.date)).slice(0, 14);
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <Card><Section title="Comment je me sens aujourd’hui ?"><CheckinForm /></Section></Card>
      <Card>
        <Section title="Mes 14 derniers check-ins">
          {last.length ? last.map((j) => (
            <div key={j.id} className="flex items-center gap-3 border-b border-line py-1.5 text-sm last:border-0">
              <span className="w-24 shrink-0 font-bold capitalize text-muted">{fmt(j.date, 'EEE d MMM')}</span>
              <span className="text-xl">{j.mood ? MOODS[j.mood - 1] : ''}</span>
              <span className="text-xl">{j.energy ? ENERGY[j.energy - 1] : ''}</span>
              <span className="truncate text-muted">{j.content.trim()}</span>
            </div>
          )) : <p className="text-sm text-muted">Aucun check-in pour l’instant.</p>}
        </Section>
      </Card>
    </div>
  );
}

const PATTERNS = {
  coherence: { label: 'Cohérence cardiaque', desc: '5 s inspire · 5 s expire', phases: [['Inspire', 5], ['Expire', 5]] as [string, number][] },
  square: { label: 'Respiration carrée', desc: '4 · 4 · 4 · 4', phases: [['Inspire', 4], ['Retiens', 4], ['Expire', 4], ['Retiens', 4]] as [string, number][] },
  relax: { label: '4-7-8 (apaisement)', desc: '4 s · 7 s · 8 s', phases: [['Inspire', 4], ['Retiens', 7], ['Expire', 8]] as [string, number][] },
};

function BreatheTab() {
  const [pattern, setPattern] = useState<keyof typeof PATTERNS>('coherence');
  const [minutes, setMinutes] = useState(3);
  const [startAt, setStartAt] = useState<number | null>(null);
  const now = useNow(200, startAt !== null);
  const p = PATTERNS[pattern];
  const cycle = p.phases.reduce((a, [, s]) => a + s, 0);
  const elapsed = startAt ? (now.getTime() - startAt) / 1000 : 0;
  const total = minutes * 60;
  const finished = startAt !== null && elapsed >= total;
  let t = elapsed % cycle;
  let idx = 0;
  while (idx < p.phases.length && t >= p.phases[idx][1]) { t -= p.phases[idx][1]; idx++; }
  const [label, dur] = p.phases[Math.min(idx, p.phases.length - 1)];
  const scale = label === 'Inspire' ? 0.55 + 0.45 * (t / dur) : label === 'Expire' ? 1 - 0.45 * (t / dur) : idx === 1 ? 1 : 0.55;
  const prevLabel = useRef(label);
  useEffect(() => {
    if (startAt && label !== prevLabel.current) buzz(8);
    prevLabel.current = label;
  }, [label, startAt]);
  useEffect(() => {
    if (finished) {
      chime('timer');
      markManualMission('breathe');
      toast('Bravo, 3 respirations profondes valent mieux que zéro. Mission respiration validée 🫁', 'good');
      setStartAt(null);
    }
  }, [finished]);
  return (
    <Card className="mx-auto max-w-lg text-center">
      <Segmented className="justify-center" value={pattern} onChange={(v) => { setPattern(v); setStartAt(null); }} options={Object.entries(PATTERNS).map(([k, v]) => ({ value: k as keyof typeof PATTERNS, label: v.label.split(' ')[0] === 'Cohérence' ? 'Cohérence' : v.label.split(' ')[0] === 'Respiration' ? 'Carrée' : '4-7-8' }))} />
      <div className="mt-2 text-sm text-muted">{p.label} — {p.desc}</div>
      <div className="relative mx-auto my-8 grid h-64 w-64 place-items-center">
        <div className="absolute inset-0 rounded-full bg-accent/10" />
        <div className="absolute inset-0 rounded-full bg-gradient-to-br from-accent to-pink-400 opacity-80 shadow-2xl" style={{ transform: `scale(${startAt ? scale : 0.6})`, transition: 'transform 0.2s linear' }} />
        <div className="relative text-white">
          <div className="t-title text-2xl font-black drop-shadow">{startAt ? label : 'Prête ?'}</div>
          {startAt && <div className="t-name text-4xl font-black tabular-nums drop-shadow">{Math.ceil(dur - t)}</div>}
        </div>
      </div>
      {startAt ? (
        <>
          <div className="mb-3 text-sm font-bold text-muted">{durationClock((total - elapsed) * 1000)} restantes</div>
          <button className="btn-soft" onClick={() => setStartAt(null)}><Square size={16} /> Arrêter</button>
        </>
      ) : (
        <div className="space-y-3">
          <Segmented className="justify-center" value={String(minutes)} onChange={(v) => setMinutes(+v)} options={[1, 3, 5, 10].map((m) => ({ value: String(m), label: `${m} min` }))} />
          <button className="btn-primary px-8 py-3 text-base" onClick={() => setStartAt(Date.now())}><Play size={18} /> Commencer</button>
        </div>
      )}
    </Card>
  );
}

function MeditateTab() {
  const { d } = useLife();
  const [minutes, setMinutes] = useState(10);
  const [startAt, setStartAt] = useState<number | null>(null);
  const [doneMin, setDoneMin] = useState<number | null>(null);
  const now = useNow(500, startAt !== null);
  const elapsed = startAt ? now.getTime() - startAt : 0;
  const left = minutes * 60000 - elapsed;
  const cat = d.categories.find((c) => /bien|spirit|santé/i.test(c.name));
  const finish = async (completed: boolean) => {
    if (!startAt) return;
    const end = Math.min(Date.now(), startAt + minutes * 60000);
    const sec = Math.round((end - startAt) / 1000);
    setStartAt(null);
    if (sec >= 60) {
      await addSession({ start: new Date(startAt).toISOString(), end: new Date(end).toISOString(), label: 'Méditation', categoryId: cat?.id });
      setDoneMin(Math.round(sec / 60));
    }
    if (completed) chime('timer');
  };
  useEffect(() => {
    if (startAt && left <= 0) finish(true);
  }, [left, startAt]); // eslint-disable-line react-hooks/exhaustive-deps
  const medSessions = d.sessions.filter((s) => s.label === 'Méditation');
  return (
    <Card className="mx-auto max-w-lg text-center">
      <div className="text-5xl">🧘</div>
      <h2 className="t-title mt-2 text-xl font-black">Méditation guidée par le silence</h2>
      <p className="text-sm text-muted">Un minuteur doux, un son à la fin. La session est enregistrée dans ton temps réel (« Méditation »).</p>
      <div className="t-name my-6 text-6xl font-black tabular-nums">{startAt ? durationClock(Math.max(0, left)) : `${minutes}:00`}</div>
      {startAt ? (
        <button className="btn-soft" onClick={() => finish(false)}><Square size={16} /> Terminer maintenant</button>
      ) : (
        <div className="space-y-3">
          <Segmented className="justify-center" value={String(minutes)} onChange={(v) => setMinutes(+v)} options={[3, 5, 10, 15, 20].map((m) => ({ value: String(m), label: `${m}` }))} />
          <button className="btn-primary px-8 py-3 text-base" onClick={() => { setDoneMin(null); setStartAt(Date.now()); }}><Play size={18} /> Commencer</button>
        </div>
      )}
      {doneMin !== null && <p className="mt-4 font-bold text-good">🌿 {doneMin} min de calme offertes à toi-même.</p>}
      <p className="mt-4 text-xs text-muted">{medSessions.length} séances enregistrées · {Math.round(medSessions.reduce((a, s) => a + s.durationSec, 0) / 60)} min au total</p>
    </Card>
  );
}

function RoutineCard({ r }: { r: Routine }) {
  const { d } = useLife();
  const [editing, setEditing] = useState(false);
  const [steps, setSteps] = useState(r.steps);
  const [newStep, setNewStep] = useState('');
  const today = dayKey();
  const log = d.routineLogs.find((l) => l.id === `${r.id}:${today}`);
  const done = log?.doneStepIds ?? [];
  const streakDays = useMemo(() => {
    let n = 0;
    for (let i = 0; i < 365; i++) {
      const k = dayKey(new Date(Date.now() - i * 86400000));
      const l = d.routineLogs.find((x) => x.id === `${r.id}:${k}`);
      if (l && r.steps.length && r.steps.every((s) => l.doneStepIds.includes(s.id))) n++;
      else if (i > 0) break;
    }
    return n;
  }, [d.routineLogs, r]);
  return (
    <Card>
      <Section title={`${r.id === 'morning' ? '🌅' : '🌙'} ${r.title}`} action={<button className="btn-ghost btn-sm" onClick={() => { if (editing) saveRoutine({ ...r, steps }); setEditing(!editing); setSteps(r.steps); }}>{editing ? 'Terminer' : <><Pencil size={14} /> Modifier</>}</button>}>
        {editing ? (
          <div className="space-y-2">
            {steps.map((s, i) => (
              <div key={s.id} className="flex gap-2">
                <input className="input" value={s.label} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} onBlur={() => saveRoutine({ ...r, steps })} />
                <input type="number" className="input w-20" placeholder="min" value={s.minutes ?? ''} onChange={(e) => setSteps(steps.map((x, j) => (j === i ? { ...x, minutes: +e.target.value || undefined } : x)))} onBlur={() => saveRoutine({ ...r, steps })} />
                <button className="btn-ghost btn-sm px-2" onClick={() => { const n = steps.filter((x) => x.id !== s.id); setSteps(n); saveRoutine({ ...r, steps: n }); }}><Trash2 size={14} /></button>
              </div>
            ))}
            <input className="input" placeholder="Nouvelle étape… (Entrée)" value={newStep} onChange={(e) => setNewStep(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && newStep.trim()) { const n = [...steps, { id: uid(), label: newStep.trim() }]; setSteps(n); saveRoutine({ ...r, steps: n }); setNewStep(''); } }} />
          </div>
        ) : (
          <div className="space-y-1.5">
            {r.steps.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-soft">
                <Checkbox checked={done.includes(s.id)} onChange={() => toggleRoutineStep(r.id, s.id)} />
                <span className={clsx('flex-1 font-semibold', done.includes(s.id) && 'text-muted line-through')}>{s.label}</span>
                {s.minutes && <Chip>{s.minutes} min</Chip>}
              </label>
            ))}
            {!r.steps.length && <p className="text-sm text-muted">Ajoute des étapes avec « Modifier ».</p>}
            <div className="pt-2 text-xs font-bold text-muted">{done.length}/{r.steps.length} aujourd’hui · {streakDays} jour(s) complet(s) d’affilée</div>
          </div>
        )}
      </Section>
    </Card>
  );
}

export default function Inner() {
  const { d } = useLife();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('t') as Tab) || 'journal';
  return (
    <div className="space-y-5">
      <PageHeader title="Mon espace intérieur" emoji="🌿" subtitle="Journal, gratitude, respiration, méditation, routines. Un moment pour toi, sans performance." />
      <div className="scrollbar-none -mx-1 overflow-x-auto px-1">
        <Segmented value={tab} onChange={(t) => setParams({ t })} options={[{ value: 'journal', label: '📓 Journal' }, { value: 'checkin', label: '🌤️ Humeur' }, { value: 'breathe', label: '🫁 Respirer' }, { value: 'meditate', label: '🧘 Méditer' }, { value: 'routines', label: '🌅 Routines' }]} />
      </div>
      {tab === 'journal' && <JournalTab />}
      {tab === 'checkin' && <CheckinTab />}
      {tab === 'breathe' && <BreatheTab />}
      {tab === 'meditate' && <MeditateTab />}
      {tab === 'routines' && <div className="grid gap-5 lg:grid-cols-2">{[...d.routines].sort((a, b) => (a.id === b.id ? 0 : a.id === 'morning' ? -1 : 1)).map((r) => <RoutineCard key={r.id} r={r} />)}</div>}
    </div>
  );
}
