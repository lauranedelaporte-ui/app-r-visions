import type { ReactNode } from 'react';
import clsx from 'clsx';

const MIX = [100, 50, 22, 68, 36, 84, 12];
/** Nuances de la couleur principale, bien distinctes entre voisines. */
export const shade = (i: number) => `color-mix(in oklab, var(--accent) ${MIX[i % MIX.length]}%, #f1ddd3)`;

/** Camembert des parts. */
export default function SharePie({ parts, className, children }: { parts: { id: string; value: number; color: string }[]; className?: string; children?: ReactNode }) {
  const total = Math.max(100, parts.reduce((a, p) => a + p.value, 0));
  let at = 0;
  return (
    <div className={clsx('relative', className)}>
      <svg viewBox="0 0 100 100" className="-rotate-90" aria-hidden="true">
        <circle cx="50" cy="50" r="38" fill="none" stroke="var(--soft)" strokeWidth="18" />
        {parts.map((p) => {
          const len = (p.value / total) * 100;
          const el = <circle key={p.id} cx="50" cy="50" r="38" fill="none" stroke={p.color} strokeWidth="18" pathLength={100} strokeDasharray={`${Math.max(0, len - 0.8)} 100`} strokeDashoffset={-at} style={{ transition: 'stroke-dasharray .35s ease-out, stroke-dashoffset .35s ease-out' }} />;
          at += len;
          return el;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}
