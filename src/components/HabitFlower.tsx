import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import { useTween } from '@/lib/useTween';

/** Une fleur, un pétale par habitude. Chaque pétale s'ouvre quand l'habitude est faite. Dessin original. */
export default function HabitFlower({ petals, className }: { petals: { id: string; ratio: number }[]; className?: string }) {
  const n = petals.length;
  const done = petals.filter((p) => p.ratio >= 1).length;
  const percent = useTween(Math.round((done / n) * 100), 0);
  const prev = useRef(done);
  const [up, setUp] = useState(0);
  useEffect(() => {
    if (done > prev.current) setUp((x) => x + 1);
    prev.current = done;
  }, [done]);
  // Plus il y a d'habitudes, plus les pétales sont fins.
  const w = Math.min(15, Math.max(4.2, 82 / n));
  return (
    <svg viewBox="0 0 160 160" className={clsx('habit-flower', className)} role="img" aria-label={`${done} habitudes faites sur ${n}`}>
      <g key={up} className={clsx(up > 0 && 'flower-sway')}>
        {petals.map((p, i) => {
          const open = Math.min(1, p.ratio);
          return (
            <g key={p.id} transform={`rotate(${(360 / n) * i} 80 80)`}>
              <path d={`M80 58C${80 - w * 1.25} 46 ${80 - w} 14 80 8C${80 + w} 14 ${80 + w * 1.25} 46 80 58Z`} className="petal-empty" />
              <path d={`M80 58C${80 - w * 1.25} 46 ${80 - w} 14 80 8C${80 + w} 14 ${80 + w * 1.25} 46 80 58Z`} className={clsx('petal', open >= 1 && 'petal-on')} style={{ transform: `scale(${open})` }} />
            </g>
          );
        })}
      </g>
      <circle cx="80" cy="80" r="25" className="flower-heart" />
      <text x="80" y="86" textAnchor="middle" className="flower-text">{percent} %</text>
    </svg>
  );
}
