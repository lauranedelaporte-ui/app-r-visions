import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ChevronLeft, ChevronRight, Hourglass, Mail, Trash2 } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { useLife } from '@/db/hooks';
import { LETTER_PREFIX, letterState, type Letter } from '@/domain/letters';
import { wheelYear, yearMonths } from '@/domain/monthWheel';
import { dayKey } from '@/lib/util';

const SHORT = ['janv', 'févr', 'mars', 'avr', 'mai', 'juin', 'juil', 'août', 'sept', 'oct', 'nov', 'déc'];
const LONG = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
const C = 160;
const R1 = 152;
const R0 = 106;
const pt = (r: number, deg: number) => `${(C + r * Math.sin((deg * Math.PI) / 180)).toFixed(2)} ${(C - r * Math.cos((deg * Math.PI) / 180)).toFixed(2)}`;
const seg = (i: number) => {
  const a = i * 30 - 14;
  const b = i * 30 + 14;
  return `M${pt(R1, a)}A${R1} ${R1} 0 0 1 ${pt(R1, b)}L${pt(R0, b)}A${R0} ${R0} 0 0 0 ${pt(R0, a)}Z`;
};
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** La roue de l'année : 12 mois autour, l'année au centre. Un mois touché montre ce qui y est déjà noté. */
export default function MonthWheel() {
  const { d } = useLife();
  const now = new Date();
  const [year, setYear] = useState(() => wheelYear(now));
  const [month, setMonth] = useState(() => (wheelYear(now) === now.getFullYear() ? now.getMonth() : 0));
  const months = useMemo(() => yearMonths(d, year), [d, year]);
  const letters = useLiveQuery(async () => (await db.kv.where('key').startsWith(LETTER_PREFIX).toArray()).map((r) => r.value as Letter), []) ?? [];
  const waiting = letters.filter((l) => letterState(l, dayKey()) === 'ready').length;
  const m = months[month];
  const facts = [
    m.blocks && plural(m.blocks, 'créneau', 'créneaux'),
    m.tasks && plural(m.tasks, 'tâche', 'tâches'),
    m.goals.length && plural(m.goals.length, 'objectif', 'objectifs'),
  ].filter(Boolean);
  const isNow = (i: number) => year === now.getFullYear() && i === now.getMonth();
  return (
    <section className="card card-pad flex flex-col" aria-label={`Mon année ${year}`}>
      <div className="relative mx-auto w-full max-w-[320px]">
        <svg viewBox="0 0 320 320" className="wheel block w-full">
          {SHORT.map((label, i) => (
            <g key={label} role="button" tabIndex={0} aria-pressed={i === month} aria-label={`${LONG[i]} ${year}${isNow(i) ? ', ce mois-ci' : ''}`}
              className={clsx('wheel-month', `tone-${[4, 1, 3, 2, 0][i % 5]}`, i === month && 'wheel-on')}
              onClick={() => setMonth(i)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMonth(i); } }}>
              <path d={seg(i)} />
              <text x={pt(129, i * 30).split(' ')[0]} y={Number(pt(129, i * 30).split(' ')[1]) + 4.5} textAnchor="middle">{label}</text>
              {!months[i].empty && <circle cx={pt(98, i * 30).split(' ')[0]} cy={pt(98, i * 30).split(' ')[1]} r="2.2" />}
            </g>
          ))}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex items-center">
            <button type="button" className="pointer-events-auto grid h-10 w-8 place-items-center text-muted" onClick={() => setYear(year - 1)} aria-label="Année précédente"><ChevronLeft size={16} /></button>
            <span className="display text-[50px] leading-none">{year}</span>
            <button type="button" className="pointer-events-auto grid h-10 w-8 place-items-center text-muted" onClick={() => setYear(year + 1)} aria-label="Année suivante"><ChevronRight size={16} /></button>
          </div>
        </div>
      </div>

      <div className="mt-3 flex min-h-[44px] items-center justify-between gap-3" aria-live="polite">
        <div className="min-w-0">
          <p className="text-[15px] font-medium">{LONG[month]}{isNow(month) ? <span className="font-normal text-muted"> · ce mois-ci</span> : null}</p>
          <p className="text-[13px] text-muted">{facts.length ? facts.join(' · ') : 'Rien de noté pour l’instant'}</p>
        </div>
        <Link to={`/agenda?jour=${year}-${String(month + 1).padStart(2, '0')}-01&vue=mois`} className="btn-soft btn-sm shrink-0">Ouvrir</Link>
      </div>
      {m.goals.slice(0, 3).map((g) => <Link key={g.id} to={`/objectifs/${g.id}`} className="mt-1 block truncate text-[13.5px] text-accent">{g.title}</Link>)}

      <div className="mt-4 grid grid-cols-3 gap-2">
        {[
          { to: '/corbeille', label: 'Vider ma tête', icon: Trash2, tone: 3 },
          { to: '/lettres', label: waiting ? 'Une lettre t’attend' : 'Lettre au futur', icon: Mail, tone: 4 },
          { to: '/focus', label: 'Focus 15 min', icon: Hourglass, tone: 2 },
        ].map((x) => (
          <Link key={x.to} to={x.to} className={`wheel-link tone-${x.tone}`}><x.icon size={19} strokeWidth={1.7} /><span>{x.label}</span></Link>
        ))}
      </div>
    </section>
  );
}
