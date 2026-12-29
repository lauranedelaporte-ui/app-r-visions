import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { pct } from '@/lib/util';

/** Jauge d'un objectif : elle se remplit en douceur, et brille un instant quand elle monte. */
export default function Gauge({ value, label, color, todo }: { value: number; label: string; color?: string; todo?: boolean }) {
  const v = Math.min(1, Math.max(0, value));
  const [shown, setShown] = useState(0);
  const [up, setUp] = useState(0);
  const prev = useRef<number | null>(null);
  useEffect(() => {
    if (prev.current !== null && v > prev.current) setUp((n) => n + 1);
    prev.current = v;
    const t = requestAnimationFrame(() => setShown(v));
    return () => cancelAnimationFrame(t);
  }, [v]);
  return (
    <div className="gauge" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label="Progression de l’objectif">
      {label && <div className="mb-1 truncate text-[13px] text-muted">{label}</div>}
      <div className="flex items-center gap-3">
        <div className="gauge-track min-w-0 flex-1"><div className="gauge-fill" style={{ width: `${shown * 100}%`, ...(color ? { '--gauge': color } : {}) } as React.CSSProperties}>{up > 0 && <span key={up} className="gauge-shine" />}</div></div>
        <span key={up} className={clsx('text-[19px] leading-none tabular-nums', up > 0 && 'gauge-pop')}>{todo ? <span className="text-[14px] text-muted">à définir</span> : pct(value)}</span>
      </div>
    </div>
  );
}
