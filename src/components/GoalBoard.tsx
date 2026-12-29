import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { ChartPie, ChevronLeft, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { db } from '@/db/db';
import { useLife } from '@/db/hooks';
import { boardGoals } from '@/domain/goalBoard';
import { Checkbox, Empty, Modal } from '@/ui/kit';
import { pct, sum } from '@/lib/util';
import { StoredImage } from './Media';
import GoalSetup from './GoalSetup';
import GoalCard, { saveBoardPrefs, useBoardPrefs } from './GoalCard';

const LEVELS = ['vision', '10y', '5y', 'year', 'quarter'];

/** Ma vision de l'année : avancée globale, puis une carte par objectif. */
export default function GoalBoard() {
  const { d, graph, progress } = useLife();
  const prefs = useBoardPrefs();
  const now = new Date();
  const [year, setYear] = useState(() => {
    const y = now.getFullYear();
    // En décembre, on regarde déjà l'année qui vient si elle a des objectifs.
    return now.getMonth() === 11 && boardGoals(d.goals, graph, y + 1).length ? y + 1 : y;
  });
  const [choose, setChoose] = useState(false);
  const goals = useMemo(() => boardGoals(d.goals, graph, year, prefs), [d.goals, graph, year, prefs]);
  const ready = goals.filter((g) => !progress.get(g.id)?.todo);
  const total = ready.length ? sum(ready, (g) => progress.get(g.id)?.capped ?? 0) / ready.length : 0;
  // À définir, des plus grands objectifs aux plus proches.
  const waiting = d.goals.filter((g) => LEVELS.includes(g.level)).sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || a.order - b.order)
    .filter((g) => !g.suggested && g.status === 'active' && progress.get(g.id)?.todo);
  const [queue, setQueue] = useState<{ ids: string[]; i: number } | null>(null);
  const current = queue ? graph.goalById.get(queue.ids[queue.i]) : undefined;
  const [shown, setShown] = useState(0);
  useEffect(() => { const t = requestAnimationFrame(() => setShown(total)); return () => cancelAnimationFrame(t); }, [total]);
  const fileIds = [...goals.flatMap((g) => g.whyFileIds ?? []), ...d.vision.filter((v) => v.year === year && v.type === 'image' && v.fileId).map((v) => v.fileId!)];
  const photos = useLiveQuery(async () => (await db.files.bulkGet([...new Set(fileIds)])).filter((f) => f?.mime.startsWith('image')).slice(0, 10).map((f) => f!.id), [fileIds.join()]) ?? [];
  if (!prefs) return null;
  const on = new Set(goals.map((g) => g.id));
  const choices = d.goals.filter((g) => !g.suggested && (on.has(g.id) || (['active', 'paused'].includes(g.status) && !['month', 'week', 'day'].includes(g.level))));

  return (
    <div className="space-y-5">
      <section className="card card-wine p-5 sm:p-6">
        {photos.length > 0 && (
          <div className="mb-4 flex justify-center">
            {photos.map((id, i) => <span key={id} className="photo-frame photo-strip" style={{ rotate: `${[-2, 1.5, -1, 2][i % 4]}deg` }}><StoredImage id={id} className="h-full w-full object-cover" /></span>)}
          </div>
        )}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <h2 className="t-title mr-1 whitespace-nowrap text-[22px] leading-tight sm:text-[26px]">Ma vision {year}</h2>
            <button type="button" className="-my-2 px-1 py-2 text-muted" onClick={() => setYear(year - 1)} aria-label="Année précédente"><ChevronLeft size={17} /></button>
            <button type="button" className="-my-2 px-1 py-2 text-muted" onClick={() => setYear(year + 1)} aria-label="Année suivante"><ChevronRight size={17} /></button>
          </div>
          <div className="whitespace-nowrap text-[32px] font-light leading-none tracking-tight tabular-nums">{ready.length ? pct(total) : <span className="text-[17px] text-muted">à définir</span>}</div>
        </div>
        <div className="ruler mt-5" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(total * 100)} aria-label={`Avancée de ${year}`}>
          <div className="ruler-fill" style={{ width: `${shown * 100}%` }} />
          <div className="ruler-ticks" />
          <span className="ruler-mark" style={{ left: `${shown * 100}%` }} />
        </div>
        <div className="mt-3 flex items-center justify-between text-[13px] text-muted">
          <span>{ready.length < goals.length ? `${ready.length} objectif${ready.length > 1 ? 's' : ''} défini${ready.length > 1 ? 's' : ''} sur ${goals.length}` : `${goals.length} objectif${goals.length > 1 ? 's' : ''}`}</span>
          <button type="button" className="-m-2 flex items-center gap-1.5 p-2 text-accent" onClick={() => setChoose(true)}><SlidersHorizontal size={14} /> Choisir</button>
        </div>
      </section>

      {waiting.length > 0 && (
        <section className="card flex items-center gap-4 p-5">
          <ChartPie size={22} strokeWidth={1.5} className="shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-medium">Définir ma progression</div>
            <div className="text-[13px] text-muted">{waiting.length} objectif{waiting.length > 1 ? 's' : ''} : à ton rythme.</div>
          </div>
          <button type="button" className="pill-btn shrink-0" onClick={() => setQueue({ ids: waiting.map((g) => g.id), i: 0 })}>Commencer</button>
        </section>
      )}
      {queue && current && <GoalSetup key={current.id} goal={current} step={`${queue.i + 1} sur ${queue.ids.length}`} onClose={() => setQueue(null)} onNext={() => setQueue(queue.i + 1 < queue.ids.length ? { ...queue, i: queue.i + 1 } : null)} />}

      {goals.length ? (
        <div className="columns-1 gap-5 md:columns-2 2xl:columns-3 [&>*]:mb-5 [&>*]:break-inside-avoid">
          {goals.map((g) => <GoalCard key={g.id} goal={g} />)}
        </div>
      ) : (
        <Empty emoji="" title={`Aucun objectif daté de ${year}`} action={<button className="btn-primary" onClick={() => setChoose(true)}>Choisir mes objectifs</button>}>Les objectifs dont la date tombe cette année-là arrivent ici tout seuls.</Empty>
      )}

      <Modal open={choose} onClose={() => setChoose(false)} title="Objectifs affichés en cartes">
        <p className="mb-2 text-[13px] text-muted">Cela change seulement l’affichage. Ton arbre d’objectifs reste comme il est.</p>
        {choices.map((g) => (
          <label key={g.id} className="flex min-h-11 items-center gap-3 border-t border-line/60 py-2 text-[15px]">
            <Checkbox size={22} color="var(--accent)" checked={on.has(g.id)} label={g.title} onChange={() => saveBoardPrefs((p) => on.has(g.id)
              ? { ...p, shown: (p.shown ?? []).filter((x) => x !== g.id), hidden: [...new Set([...(p.hidden ?? []), g.id])] }
              : { ...p, hidden: (p.hidden ?? []).filter((x) => x !== g.id), shown: [...new Set([...(p.shown ?? []), g.id])] })} />
            <span className="min-w-0 flex-1">{g.title}</span>
          </label>
        ))}
      </Modal>
    </div>
  );
}
