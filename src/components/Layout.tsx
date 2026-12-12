import { type ReactNode, useEffect, useMemo } from 'react';
import { SearchButton } from './SearchDialog';
import { NavLink, Link, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { Flame, Plus, Star } from 'lucide-react';
import { useUI } from './UIProvider';
import { dayKey, fmt } from '@/lib/util';
import { useLife } from '@/db/hooks';
import { activeDays, levelInfo, streak, totalXp, wallet } from '@/domain/gamification';
import TimerPill from './TimerPill';
import CelebrationLayer from './CelebrationLayer';
import BackgroundJobs from './BackgroundJobs';
import { ProgressBar, releaseScrollIfNoDialog } from '@/ui/kit';
import { MemoryWarning } from './CloudStatus';

const DOCK: { to: string; label: string; wide?: boolean }[] = [
  { to: '/', label: 'Accueil' },
  { to: '/agenda', label: 'Agenda' },
  { to: '/taches', label: 'Tâches' },
  { to: '/objectifs', label: 'Objectifs' },
  { to: '/finances', label: 'Finances', wide: true },
];

function TopStats() {
  const { d } = useLife();
  const info = useMemo(() => {
    const lvl = levelInfo(totalXp(d));
    const st = streak(activeDays(d));
    return { lvl, st, stars: wallet(d) };
  }, [d]);
  return (
    <Link to="/progression" className="flex items-center gap-3 rounded-full px-3 py-1.5 text-sm hover:bg-soft">
      <span className={clsx('flex items-center gap-1', !info.st.activeToday && 'opacity-60')} title="Série de jours actifs">
        <Flame size={17} />
        {info.st.current}
      </span>
      <span className="flex items-center gap-1" title="Étoiles disponibles">
        <Star size={16} />
        {info.stars}
      </span>
      <span className="hidden w-28 items-center gap-2 sm:flex" title={`${info.lvl.into} / ${info.lvl.need} XP`}>
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-dark text-xs text-white">{info.lvl.level}</span>
        <ProgressBar value={info.lvl.ratio} height={6} />
      </span>
      <span className="grid h-7 w-7 place-items-center rounded-full bg-dark text-xs text-white sm:hidden">{info.lvl.level}</span>
    </Link>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const ui = useUI();
  const { pathname } = useLocation();
  // en changeant de page, la page ne doit jamais rester bloquée (sans fenêtre ouverte)
  useEffect(() => {
    const t = setTimeout(releaseScrollIfNoDialog, 300);
    return () => clearTimeout(t);
  }, [pathname]);
  const here = (to: string) => (to === '/' ? pathname === '/' : pathname.startsWith(to));
  const inMore = !DOCK.some((it) => here(it.to));
  return (
    <div className="min-h-full">
      <header className="safe-top relative z-30">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between px-5 lg:px-10">
          <Link to="/" className="eyebrow whitespace-nowrap">Life OS · <span className="opacity-70">{fmt(new Date(), 'EEE d MMM')}</span></Link>
          <div className="flex items-center gap-1">
            <SearchButton />
            <TopStats />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1500px] px-4 pb-40 pt-2 lg:px-10"><MemoryWarning />{children}</main>

      <TimerPill />

      {/* Barre flottante en verre : les pages du quotidien + « Plus » pour tout le reste + ajout rapide */}
      <nav className="safe-bottom pointer-events-none fixed inset-x-0 bottom-3 z-40 flex justify-center px-3 sm:bottom-6">
        <div className="glass pointer-events-auto flex max-w-full items-center gap-0.5 rounded-full p-1.5 text-[12.5px] sm:text-[13.5px]" style={{ background: 'var(--dock)' }}>
          {DOCK.map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === '/'}
              className={({ isActive }) => clsx('flex h-10 items-center rounded-full px-2 transition-colors min-[400px]:px-3 sm:px-[18px]', it.wide && 'hidden md:flex', isActive ? 'dock-on' : 'hover:bg-white/30')}
            >
              {it.label}
            </NavLink>
          ))}
          <NavLink to="/plus" className={clsx('flex h-10 items-center rounded-full px-2 transition-colors min-[400px]:px-3 sm:px-[18px]', inMore ? 'dock-on' : 'hover:bg-white/30')}>Plus</NavLink>
          <button
            type="button"
            className="ml-1 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-dark text-white transition-transform active:scale-95"
            onClick={() => ui.editTask({ plannedDate: dayKey() })}
            aria-label="Ajouter une tâche"
            title="Ajouter une tâche"
          >
            <Plus size={18} />
          </button>
        </div>
      </nav>

      <CelebrationLayer />
      <BackgroundJobs />
    </div>
  );
}
