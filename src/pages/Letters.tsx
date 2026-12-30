import { useState } from 'react';
import clsx from 'clsx';
import { addDays } from 'date-fns';
import { Lock, Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { setKV } from '@/db/actions';
import { daysLeft, LETTER_PREFIX, letterDates, letterState, sortLetters, type Letter } from '@/domain/letters';
import { Modal, PageHeader } from '@/ui/kit';
import { ask } from '@/lib/dialog';
import { toast } from '@/lib/events';
import { dayKey, fmt, local, nowIso, uid } from '@/lib/util';

const DRAFT = 'lifeos-letter-draft';

/** Une enveloppe (dessin original) : cachet quand elle est fermée, rabat levé quand elle est lue. */
function Envelope({ open, className }: { open?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 72 60" className={className} aria-hidden="true">
      {open && <path d="M6 24 36 4 66 24Z" className="env-flap" />}
      {open && <path d="M14 12H58V40H14Z" className="env-sheet" />}
      <rect x="6" y="20" width="60" height="36" rx="5" className="env-body" />
      {open ? <path d="M8 24 36 42 64 24" className="env-line" /> : <><path d="M8 22 36 42 64 22" className="env-line" /><circle cx="36" cy="40" r="7.5" className="env-seal" /><path d="M36 43.4c-3.2-2-4-3.3-4-4.6a2 2 0 0 1 4-.6 2 2 0 0 1 4 .6c0 1.3-.8 2.6-4 4.6Z" className="env-heart" /></>}
    </svg>
  );
}

/** Lettres à soi-même : on choisit la date, elles restent fermées jusque-là. */
export default function Letters() {
  const today = dayKey();
  const dates = letterDates(today);
  const [text, setTextRaw] = useState(() => local.get(DRAFT) ?? '');
  const setText = (v: string) => { setTextRaw(v); local.set(DRAFT, v); };
  const [day, setDay] = useState(dates[1].day);
  const [reading, setReading] = useState<Letter | null>(null);
  const list = sortLetters(useLiveQuery(async () => (await db.kv.where('key').startsWith(LETTER_PREFIX).toArray()).map((r) => r.value as Letter), []) ?? [], today);
  const tomorrow = dayKey(addDays(new Date(), 1));
  const valid = !!text.trim() && day >= tomorrow;
  const seal = async () => {
    if (!valid) return;
    const l: Letter = { id: uid(), text: text.trim(), createdAt: nowIso(), openOn: day };
    await setKV(LETTER_PREFIX + l.id, l);
    setText('');
    toast(`Lettre fermée jusqu’au ${fmt(day, 'd MMMM yyyy')}`, 'good');
  };
  const read = async (l: Letter) => {
    if (letterState(l, dayKey()) === 'sealed') return;
    if (!l.openedAt) await setKV(LETTER_PREFIX + l.id, { ...l, openedAt: nowIso() });
    setReading(l);
  };
  const remove = async (l: Letter) => {
    if (await ask('Supprimer cette lettre pour de bon ?', { danger: true })) { await db.kv.delete(LETTER_PREFIX + l.id); setReading(null); }
  };
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Lettre au futur" subtitle="Écris à la personne que tu seras. La lettre reste fermée jusqu’à la date choisie." />
      <div className="grid items-start gap-4 md:grid-cols-2">
        <section className="card card-pad" aria-label="Écrire une lettre">
          <textarea className="letter-paper" value={text} onChange={(e) => setText(e.target.value)} placeholder="Chère moi du futur…" aria-label="Ma lettre" />
          <p className="label mt-4">Je l’ouvrirai</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {dates.map((x) => <button key={x.label} type="button" aria-pressed={day === x.day} onClick={() => setDay(x.day)} className={clsx('min-h-[38px] rounded-full px-3.5 text-[13.5px] transition-colors', day === x.day ? 'bg-accent text-[var(--accent-ink)]' : 'bg-soft')}>{x.label}</button>)}
          </div>
          <input type="date" className="input mt-3" min={tomorrow} value={day} onChange={(e) => setDay(e.target.value)} aria-label="Date d’ouverture" />
          <button type="button" className="btn-primary mt-4 w-full" disabled={!valid} onClick={() => void seal()}><Lock size={15} /> Fermer la lettre</button>
          <p className="mt-2 text-center text-[12.5px] text-muted">Une fois fermée, tu ne pourras plus la relire avant la date.</p>
        </section>
        <section className="card card-pad" aria-label="Mes lettres">
          <h2 className="h-section">Mes lettres</h2>
          {list.length ? (
            <ul className="mt-2 divide-y divide-line">
              {list.map((l) => {
                const s = letterState(l, today);
                const n = daysLeft(l, today);
                return (
                  <li key={l.id} className="flex items-center gap-3 py-3">
                    <Envelope open={s === 'opened'} className={clsx('w-[52px] shrink-0', s === 'ready' && 'env-ready')} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[14.5px] font-medium">{s === 'sealed' ? `S’ouvre le ${fmt(l.openOn, 'd MMMM yyyy')}` : s === 'ready' ? 'Elle est prête à être ouverte' : `Lue le ${fmt(l.openedAt!, 'd MMMM yyyy')}`}</p>
                      <p className="text-[12.5px] text-muted">{s === 'sealed' ? `Dans ${n} jour${n > 1 ? 's' : ''}` : `Écrite le ${fmt(l.createdAt, 'd MMMM yyyy')}`}</p>
                    </div>
                    {s === 'sealed'
                      ? <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted" aria-label="Supprimer la lettre" onClick={() => void remove(l)}><Trash2 size={15} /></button>
                      : <button type="button" className={clsx('btn-sm shrink-0', s === 'ready' ? 'btn-primary' : 'btn-soft')} onClick={() => void read(l)}>{s === 'ready' ? 'Ouvrir' : 'Relire'}</button>}
                  </li>
                );
              })}
            </ul>
          ) : <p className="mt-2 text-[14px] text-muted">Aucune lettre pour l’instant.</p>}
        </section>
      </div>
      {reading && (
        <Modal open onClose={() => setReading(null)} title={`Écrite le ${fmt(reading.createdAt, 'd MMMM yyyy')}`} footer={<button type="button" className="btn-ghost" onClick={() => void remove(reading)}><Trash2 size={15} /> Supprimer</button>}>
          <Envelope open className="anim-pop mx-auto w-[92px]" />
          <p className="mt-4 whitespace-pre-wrap text-[16px] leading-relaxed">{reading.text}</p>
        </Modal>
      )}
    </div>
  );
}
