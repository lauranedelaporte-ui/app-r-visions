import { useEffect, useId, useRef, useState } from 'react';
import clsx from 'clsx';
import type { ArtKind } from '@/domain/goalBoard';

export const ART_LABEL: Record<ArtKind, string> = { cochon: 'Tirelire', plante: 'Plante', maison: 'Maison', livres: 'Livres', gourde: 'Gourde', bocal: 'Bocal' };

/** Forme à remplir (y du fond, y du haut) et traits fins par-dessus. Dessins originaux. */
const SHAPES: Record<Exclude<ArtKind, 'plante'>, { fill: string; from: number; to: number; lines: string[] }> = {
  cochon: {
    fill: 'M23 55C23 37 40 27 60 27C71 27 80 30 86 36L95 33L94 45C96 48 97 50 98 53H103Q105 53 105 55V64Q105 66 103 66H97C94 72 90 76 85 79V87Q85 89 83 89H76Q74 89 74 87V83C65 85 55 85 46 83V87Q46 89 44 89H37Q35 89 35 87V78C28 73 23 65 23 55Z',
    from: 90, to: 26,
    lines: ['M51 34Q60 31 69 34', 'M85 50h.01', 'M23 52C17 53 14 48 17 45C20 42 23 47 19 50', 'M98 58v3'],
  },
  maison: {
    fill: 'M24 46L60 16L96 46V86Q96 89 93 89H27Q24 89 24 86Z',
    from: 90, to: 15,
    lines: ['M16 53L60 16L104 53', 'M52 89V68Q52 60 60 60Q68 60 68 68V89', 'M78 29V20H86V36'],
  },
  livres: {
    fill: 'M26 75H94V89H26ZM32 61H88V75H32ZM24 47H84V61H24ZM36 33H92V47H36ZM42 19H82V33H42Z',
    from: 90, to: 18,
    lines: ['M36 75V89', 'M80 61V75', 'M34 47V61', 'M82 33V47', 'M52 19V33'],
  },
  gourde: {
    fill: 'M44 32H76Q82 34 82 42V83Q82 90 75 90H45Q38 90 38 83V42Q38 34 44 32Z',
    from: 91, to: 31,
    lines: ['M47 32V22H73V32', 'M53 22V16Q53 12 57 12H63Q67 12 67 16V22', 'M38 48H46', 'M38 60H44', 'M38 72H46'],
  },
  bocal: {
    fill: 'M42 26H78V31Q90 35 90 46V80Q90 90 80 90H40Q30 90 30 80V46Q30 35 42 31Z',
    from: 91, to: 30,
    lines: ['M39 16H81Q83 16 83 18V24Q83 26 81 26H39Q37 26 37 24V18Q37 16 39 16Z', 'M39 49V64'],
  },
};
const LEAVES = [
  { at: 0.12, d: 'M60 58C52 58 45 53 43 45C52 45 59 50 60 58Z' },
  { at: 0.32, d: 'M60 50C68 50 75 45 77 37C68 37 61 42 60 50Z' },
  { at: 0.52, d: 'M60 39C53 39 47 34 45 27C53 27 59 32 60 39Z' },
  { at: 0.72, d: 'M60 31C67 31 72 27 74 20C67 20 61 24 60 31Z' },
];

/** Petit dessin qui se remplit avec l'objectif. */
export default function GoalArt({ kind, value, className }: { kind: ArtKind; value: number; className?: string }) {
  const id = useId();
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

  if (kind === 'plante')
    return (
      <svg viewBox="0 0 120 100" className={clsx('goal-art', className)} aria-hidden="true">
        <g key={up} className={clsx(up > 0 && 'art-sway')}>
          <path d="M60 68C61 56 59 40 60 18" pathLength={1} className="art-stem" style={{ strokeDashoffset: 1 - Math.max(0.12, shown) }} />
          {LEAVES.map((l) => <path key={l.at} d={l.d} className="art-leaf" style={{ transform: `scale(${shown >= l.at ? 1 : 0})`, transformOrigin: l.d.slice(1, 6).split(' ').map((n) => `${parseFloat(n)}px`).join(' ') }} />)}
          <g className="art-leaf" style={{ transform: `scale(${shown >= 0.98 ? 1 : 0})`, transformOrigin: '60px 14px' }}>
            {[0, 72, 144, 216, 288].map((a) => <ellipse key={a} cx="60" cy="8" rx="3.6" ry="5.5" transform={`rotate(${a} 60 14)`} />)}
          </g>
        </g>
        <path d="M42 68H78V74H75L72 90H48L45 74H42Z" className="art-pot" />
      </svg>
    );
  const s = SHAPES[kind];
  const y = s.from - (s.from - s.to) * shown;
  return (
    <svg viewBox="0 0 120 100" className={clsx('goal-art', className)} aria-hidden="true">
      <clipPath id={id}><path d={s.fill} /></clipPath>
      <path d={s.fill} className="art-empty" />
      <g clipPath={`url(#${id})`}>
        <path d="M-120 3Q-105 -1 -90 3T-60 3T-30 3T0 3T30 3T60 3T90 3T120 3T150 3T180 3V110H-120Z" className="art-level" style={{ transform: `translate(${shown * 60}px, ${shown <= 0 ? 110 : y}px)` }} />
      </g>
      <path d={s.fill} className="art-line" />
      {s.lines.map((d) => <path key={d} d={d} className="art-line" />)}
      {up > 0 && (kind === 'cochon' || kind === 'bocal') && <circle key={up} cx="60" cy={kind === 'cochon' ? 30 : 24} r="5" className="art-coin" />}
    </svg>
  );
}
