import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { addMonths, addYears } from 'date-fns';
import clsx from 'clsx';
import { Lock, Mail, MailOpen, Plus, Trash2 } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { GoalStatus, HistoryEvent, Letter } from '@/db/types';
import { Card, Chip, Empty, Field, Modal, PageHeader, Section, Segmented, Stat } from '@/ui/kit';
import { deleteLetter, openLetter, saveLetter } from '@/db/actions';
import { LEVEL_SHORT, STATUS_COLOR, STATUS_LABEL } from '@/domain/constants';
import { dayKey, fmt } from '@/lib/util';
import { confettiBurst } from '@/lib/feedback';
import { ask } from '@/lib/dialog';

type Tab = 'timeline' | 'archives' | 'letters';
const TYPE_EMOJI: Record<HistoryEvent['type'], string> = { created: '🌱', updated: '✏️', status: '🔄', progress: '📈', deleted: '🗑️', evolved: '🦋', note: '📝' };

function LetterEditor({ onClose }: { onClose: () => void }) {
  const [l, setL] = useState({ title: `Lettre à moi dans un an`, content: '', openAt: dayKey(addYears(new Date(), 1)) });
  return (
    <Modal open onClose={onClose} title="✉️ Lettre à mon futur moi" footer={
      <>
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { if (!l.content.trim()) return; await saveLetter(l); onClose(); }}>Sceller la lettre</button>
      </>
    }>
      <div className="space-y-4">
        <Field label="Titre"><input className="input" value={l.title} onChange={(e) => setL({ ...l, title: e.target.value })} /></Field>
        <Field label="À ouvrir le" hint="La lettre restera scellée jusqu’à cette date.">
          <div className="flex flex-wrap gap-2">
            <input type="date" className="input w-auto" min={dayKey()} value={l.openAt} onChange={(e) => setL({ ...l, openAt: e.target.value })} />
            {[['6 mois', addMonths(new Date(), 6)], ['1 an', addYears(new Date(), 1)], ['5 ans', addYears(new Date(), 5)]].map(([lbl, dt]) => <button key={lbl as string} type="button" className="btn-ghost btn-sm" onClick={() => setL({ ...l, openAt: dayKey(dt as Date) })}>{lbl as string}</button>)}
          </div>
        </Field>
        <textarea autoFocus className="input min-h-64" value={l.content} onChange={(e) => setL({ ...l, content: e.target.value })} placeholder="Chère moi du futur… Aujourd’hui je vis…, je rêve de…, j’espère que tu…" />
      </div>
    </Modal>
  );
}

function LetterCard({ l }: { l: Letter }) {
  const [read, setRead] = useState(false);
  const today = dayKey();
  const locked = l.openAt > today;
  return (
    <Card className={clsx(locked && 'bg-soft')}>
      <div className="flex items-start gap-3">
        <div className="text-3xl">{locked ? '🔒' : l.openedAt ? '📖' : '💌'}</div>
        <div className="min-w-0 flex-1">
          <div className="t-name font-black">{l.title}</div>
          <div className="text-xs font-semibold text-muted">Écrite le {fmt(l.writtenAt, 'd MMMM yyyy')} · {locked ? `s’ouvre le ${fmt(l.openAt, 'd MMMM yyyy')}` : l.openedAt ? `ouverte le ${fmt(l.openedAt, 'd MMMM yyyy')}` : 'prête à être ouverte !'}</div>
        </div>
        <button className="btn-ghost btn-sm px-2 text-muted" onClick={async () => { if (await ask('Supprimer cette lettre définitivement ?', { danger: true })) await deleteLetter(l.id); }}><Trash2 size={14} /></button>
      </div>
      {locked ? (
        <div className="mt-3 flex items-center gap-2 text-sm text-muted"><Lock size={14} /> Encore un peu de patience…</div>
      ) : read || l.openedAt ? (
        <div className="mt-3">
          {read || <button className="btn-soft btn-sm" onClick={() => setRead(true)}><MailOpen size={14} /> Relire</button>}
          {read && <p className="mt-2 whitespace-pre-wrap rounded-2xl bg-soft p-4 font-serif text-base leading-relaxed">{l.content}</p>}
        </div>
      ) : (
        <button className="btn-primary btn-sm mt-3" onClick={async () => { await openLetter(l.id); setRead(true); confettiBurst(); }}><Mail size={14} /> Ouvrir ma lettre</button>
      )}
    </Card>
  );
}

export default function Evolution() {
  const { d, graph } = useLife();
  const [params, setParams] = useSearchParams();
  const tab = (params.get('t') as Tab) || 'timeline';
  const [writing, setWriting] = useState(false);
  const [filter, setFilter] = useState<'all' | 'status' | 'evolved' | 'vision'>('all');
  const events = useMemo(
    () =>
      d.history
        .filter((h) => filter === 'all' || (filter === 'vision' ? h.entityType === 'vision' : filter === 'evolved' ? h.type === 'evolved' || (h.type === 'status' && /évolu/i.test(h.summary)) : h.type === 'status'))
        .sort((a, b) => b.at.localeCompare(a.at)),
    [d.history, filter],
  );
  const byMonth = useMemo(() => {
    const m = new Map<string, HistoryEvent[]>();
    for (const e of events) {
      const k = e.at.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return [...m.entries()];
  }, [events]);
  const groups: { status: GoalStatus; title: string; hint: string }[] = [
    { status: 'done', title: '🏆 Accomplis', hint: 'Bravo. Chacun de ces objectifs a demandé du courage.' },
    { status: 'evolved', title: '🦋 Ont évolué', hint: 'Tu as grandi, ton objectif aussi. Ce n’est pas un abandon.' },
    { status: 'abandoned', title: '🍃 Laissés partir volontairement', hint: 'Choisir de renoncer est une décision lucide, pas un échec.' },
    { status: 'paused', title: '⏸️ En pause', hint: 'Ils t’attendent, sans pression.' },
  ];
  const archived = d.goals.filter((g) => !g.suggested && g.status !== 'active');
  const years = [...new Set(d.goals.filter((g) => g.status === 'done' && g.statusChangedAt).map((g) => g.statusChangedAt!.slice(0, 4)))].sort().reverse();

  return (
    <div className="space-y-5">
      <PageHeader title="Archives & évolution" emoji="🦋" subtitle="Rien n’est perdu : chaque version de tes objectifs raconte ton chemin." actions={<Link to="/bilans?k=annual" className="btn-soft">Bilan annuel</Link>} />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat emoji="🏆" label="Objectifs accomplis" value={d.goals.filter((g) => g.status === 'done').length} sub={years.length ? `dont ${d.goals.filter((g) => g.status === 'done' && g.statusChangedAt?.startsWith(String(new Date().getFullYear()))).length} cette année` : undefined} />
        <Stat emoji="🦋" label="Objectifs ayant évolué" value={d.goals.filter((g) => g.status === 'evolved').length} />
        <Stat emoji="📜" label="Moments d’historique" value={d.history.length} />
        <Stat emoji="💌" label="Lettres au futur" value={d.letters.length} sub={`${d.letters.filter((l) => l.openAt > dayKey()).length} scellée(s)`} />
      </div>
      <Segmented value={tab} onChange={(t) => setParams({ t })} options={[{ value: 'timeline', label: 'Chronologie' }, { value: 'archives', label: 'Archives' }, { value: 'letters', label: 'Lettres' }]} />

      {tab === 'timeline' && (
        <>
          <Segmented value={filter} onChange={setFilter} options={[{ value: 'all', label: 'Tout' }, { value: 'status', label: 'Statuts' }, { value: 'evolved', label: 'Évolutions' }, { value: 'vision', label: 'Vision' }]} />
          {byMonth.length ? (
            <div className="space-y-6">
              {byMonth.map(([m, evs]) => (
                <div key={m}>
                  <div className="mb-2 text-sm font-black capitalize text-muted">{fmt(m + '-01', 'MMMM yyyy')}</div>
                  <div className="space-y-2 border-l-4 border-line pl-4">
                    {evs.map((e) => {
                      const g = e.entityType === 'goal' ? graph.goalById.get(e.entityId) : undefined;
                      return (
                        <div key={e.id} className="relative">
                          <span className="absolute -left-[1.6rem] top-1 grid h-5 w-5 place-items-center rounded-full bg-card text-xs">{TYPE_EMOJI[e.type]}</span>
                          <div className="text-sm">
                            {g ? <Link to={`/objectifs/${g.id}`} className="t-name font-black hover:text-accent">{e.entityTitle}</Link> : <span className="t-name font-black">{e.entityTitle}</span>} <span className="text-muted">— {e.summary}</span>
                          </div>
                          {e.reason && <div className="text-xs italic text-muted">« {e.reason} »</div>}
                          {e.entityType === 'vision' && typeof e.before === 'string' && (
                            <details className="text-xs text-muted"><summary className="cursor-pointer font-bold">Voir l’ancienne version</summary><p className="mt-1 whitespace-pre-wrap rounded-xl bg-soft p-2">{e.before}</p></details>
                          )}
                          <div className="text-[11px] text-muted">{fmt(e.at, 'd MMM yyyy · HH:mm')}</div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          ) : <Empty emoji="📜" title="Ton histoire commence ici">Chaque création, modification ou changement de statut d’un objectif sera conservé ici.</Empty>}
        </>
      )}

      {tab === 'archives' && (
        archived.length ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {groups.map((gr) => {
              const list = archived.filter((g) => g.status === gr.status);
              if (!list.length) return null;
              return (
                <Card key={gr.status}>
                  <Section title={`${gr.title} (${list.length})`}>
                    <p className="-mt-1 mb-2 text-xs text-muted">{gr.hint}</p>
                    {list.map((g) => {
                      const next = g.evolvedIntoId ? graph.goalById.get(g.evolvedIntoId) : undefined;
                      return (
                        <div key={g.id} className="border-t border-line py-2">
                          <Link to={`/objectifs/${g.id}`} className="font-bold hover:text-accent">{g.emoji ?? '🎯'} {g.title}</Link>
                          <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
                            <Chip>{LEVEL_SHORT[g.level]}</Chip>
                            <Chip color={STATUS_COLOR[g.status]}>{STATUS_LABEL[g.status]}</Chip>
                            {g.statusChangedAt && <span>le {fmt(g.statusChangedAt, 'd MMM yyyy')}</span>}
                          </div>
                          {g.statusReason && <div className="mt-1 text-xs italic text-muted">« {g.statusReason} »</div>}
                          {next && <Link to={`/objectifs/${next.id}`} className="mt-1 block text-xs font-bold text-accent">→ est devenu « {next.title} »</Link>}
                        </div>
                      );
                    })}
                  </Section>
                </Card>
              );
            })}
          </div>
        ) : <Empty emoji="🗂️" title="Aucune archive">Les objectifs accomplis, en pause, évolués ou laissés partir apparaîtront ici — jamais effacés.</Empty>
      )}

      {tab === 'letters' && (
        <>
          <button className="btn-primary" onClick={() => setWriting(true)}><Plus size={16} /> Écrire une lettre</button>
          {d.letters.length ? <div className="grid gap-4 lg:grid-cols-2">{[...d.letters].sort((a, b) => a.openAt.localeCompare(b.openAt)).map((l) => <LetterCard key={l.id} l={l} />)}</div> : <Empty emoji="💌" title="Écris à ton futur moi">Une lettre scellée jusqu’à la date de ton choix. Tu la redécouvriras comme un cadeau.</Empty>}
        </>
      )}
      {writing && <LetterEditor onClose={() => setWriting(false)} />}
    </div>
  );
}
