import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { PageHeader } from '@/ui/kit';
import { buzz } from '@/lib/feedback';

type Phase = 'write' | 'crumple' | 'throw' | 'done';

/** Une boule de papier froissé (dessin original). */
function Ball({ className, x = 0, y = 0, r = 0 }: { className?: string; x?: number; y?: number; r?: number }) {
  return (
    <g className={className} transform={`translate(${x} ${y}) rotate(${r})`}>
      <path d="M-13-6-5-14 6-13 14-5 13 6 6 13-6 14-14 5Z" className="ball" />
      <path d="M-13-6-3-3 6-13M-3-3 2 5 13 6M2 5-6 14M-3-3-14 5M2 5 14-5" className="ball-fold" />
    </g>
  );
}

/** Corbeille à pensées : on écrit, on froisse, on jette. Le texte n'est enregistré nulle part. */
export default function Bin() {
  const [text, setText] = useState('');
  const [phase, setPhase] = useState<Phase>('write');
  const [thrown, setThrown] = useState(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const toss = () => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const end = () => { setText(''); setThrown((n) => n + 1); setPhase('done'); buzz(12); };
    if (calm) return end();
    (document.activeElement as HTMLElement | null)?.blur();
    setPhase('crumple');
    timers.current = [setTimeout(() => setPhase('throw'), 750), setTimeout(end, 1600)];
  };
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Corbeille à pensées" subtitle="Écris ce qui te pèse, froisse, et jette." />
      <div className="card card-pad overflow-hidden">
        <div className="bin-stage">
          {phase === 'done' ? (
            <div className="anim-slide-up grid h-full place-items-center text-center" role="status">
              <div>
                <p className="text-[19px] font-medium">C’est jeté.</p>
                <p className="mt-1 text-[14px] text-muted">Rien n’a été gardé.</p>
                <button type="button" className="btn-soft mt-4" onClick={() => setPhase('write')}>Écrire autre chose</button>
              </div>
            </div>
          ) : (
            <>
              <div className={clsx('bin-paper', phase !== 'write' && 'bin-paper-off')}>
                <textarea value={text} onChange={(e) => setText(e.target.value)} readOnly={phase !== 'write'} placeholder="Ce qui me pèse en ce moment…" aria-label="Ce qui me pèse" />
              </div>
              {phase !== 'write' && <svg viewBox="-20 -20 40 40" className={clsx('bin-ball', phase === 'throw' && 'bin-ball-throw')} aria-hidden="true"><Ball /></svg>}
            </>
          )}
        </div>
        <svg viewBox="0 0 160 120" className={clsx('mx-auto mt-2 block w-[150px]', phase === 'done' && 'bin-shake')} role="img" aria-label="Corbeille">
          {[[62, 96, 10], [92, 98, 60], [78, 80, 130], [100, 76, 200], [58, 74, 290]].slice(0, thrown).map(([x, y, r], i) => <Ball key={i} x={x} y={y} r={r} />)}
          <path d="M36 30H124L114 108Q113 114 107 114H53Q47 114 46 108Z" className="bin-body" />
          <path d="M58 42 63 102M80 42V102M102 42 97 102" className="bin-line" />
          <rect x="30" y="22" width="100" height="10" rx="5" className="bin-rim" />
        </svg>
        <button type="button" className="btn-primary mt-4 w-full" disabled={phase !== 'write' || !text.trim()} onClick={toss}>Froisser et jeter</button>
        <p className="mt-3 text-center text-[12.5px] text-muted">Ton texte n’est enregistré nulle part. Une fois jeté, il disparaît pour de bon.</p>
      </div>
    </div>
  );
}
