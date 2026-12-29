import { useEffect, useState } from 'react';
import { fmt } from '@/lib/util';

const SHOW_MS = 1900;
const FADE_MS = 450;

/** Écran d'ouverture : le calendrier se coche, « Planner » apparaît, puis l'app. Un appui le passe. */
export default function Splash({ ready }: { ready: boolean }) {
  const [min, setMin] = useState(false);
  const [gone, setGone] = useState(false);
  const leave = ready && min;
  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = setTimeout(() => setMin(true), calm ? 700 : SHOW_MS);
    return () => clearTimeout(t);
  }, []);
  useEffect(() => {
    if (!leave) return;
    const t = setTimeout(() => setGone(true), FADE_MS);
    return () => clearTimeout(t);
  }, [leave]);
  if (gone) return null;
  return (
    <div className={`splash ${leave ? 'splash-out' : ''}`} onClick={() => setMin(true)} role="presentation">
      <div className="splash-orb" />
      <div className="relative flex flex-col items-center">
        <svg viewBox="110 84 292 330" className="splash-logo" aria-hidden="true">
          <defs>
            <linearGradient id="sp-band" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#c3aaf2" /><stop offset="1" stopColor="#a98bea" /></linearGradient>
            <clipPath id="sp-k"><rect x="126" y="122" width="260" height="276" rx="56" /></clipPath>
          </defs>
          <g clipPath="url(#sp-k)"><rect x="126" y="122" width="260" height="276" fill="#fff" fillOpacity=".92" /><rect x="126" y="122" width="260" height="78" fill="url(#sp-band)" /></g>
          <rect x="186" y="98" width="22" height="56" rx="11" fill="#fff" /><rect x="304" y="98" width="22" height="56" rx="11" fill="#fff" />
          <path className="splash-check" d="M200 300l40 40 74-82" pathLength={1} fill="none" stroke="#3fae8a" strokeWidth="30" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <div className="display splash-word" aria-label="Planner">
          {'Planner'.split('').map((c, i) => <span key={i} aria-hidden="true" style={{ animationDelay: `${350 + i * 55}ms` }}>{c}</span>)}
        </div>
        <div className="splash-date">{fmt(new Date(), 'EEEE d MMMM')}</div>
      </div>
    </div>
  );
}
