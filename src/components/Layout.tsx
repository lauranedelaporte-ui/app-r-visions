import { type ReactNode, useEffect, useMemo } from 'react';
import { SearchButton } from './SearchDialog';
import { NavLink, Link, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { Flame, Star } from 'lucide-react';
import { NAV_GROUPS, BOTTOM_NAV } from './nav';
import { useLife } from '@/db/hooks';
import { activeDays, levelInfo, streak, totalXp, wallet } from '@/domain/gamification';
import TimerPill from './TimerPill';
import CelebrationLayer from './CelebrationLayer';
import BackgroundJobs from './BackgroundJobs';
import { ProgressBar, releaseScrollIfNoDialog } from '@/ui/kit';
import { MemoryWarning } from './CloudStatus';

function TopStats() {
  const { d } = useLife();
  const info = useMemo(() => {
    const lvl = levelInfo(totalXp(d));
    const st = streak(activeDays(d));
    return { lvl, st, stars: wallet(d) };
  }, [d]);
  return (
    <Link to="/progression" className="flex items-center gap-3 rounded-2xl px-2 py-1 hover:bg-soft">
      <span className={clsx('flex items-center gap-1 font-black', info.st.activeToday ? 'text-orange-500' : 'text-muted')} title="Série de jours actifs">
        <Flame size={20} className={info.st.activeToday ? 'fill-orange-400' : ''} />
        {info.st.current}
      </span>
      <span className="flex items-center gap-1 font-black text-yellow-500" title="Étoiles disponibles">
        <Star size={18} className="fill-yellow-400" />
        {info.stars}
      </span>
      <span className="hidden w-28 items-center gap-2 sm:flex" title={`${info.lvl.into} / ${info.lvl.need} XP`}>
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-xs font-black text-white">{info.lvl.level}</span>
        <ProgressBar value={info.lvl.ratio} height={8} />
      </span>
      <span className="grid h-7 w-7 place-items-center rounded-full bg-accent text-xs font-black text-white sm:hidden">{info.lvl.level}</span>
    </Link>
  );
}

export default function Layout({ children }: { children: ReactNode }) {
  const { d } = useLife();
  const { pathname } = useLocation();
  // en changeant de page, la page ne doit jamais rester bloquée (sans fenêtre ouverte)
  useEffect(() => {
    const t = setTimeout(releaseScrollIfNoDialog, 300);
    return () => clearTimeout(t);
  }, [pathname]);
  return (
    <div className="min-h-full lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col overflow-y-auto border-r border-line bg-bg2/60 px-3 py-5 lg:flex">
        <Link to="/" className="mb-6 flex items-center gap-2 px-2">
          <img src="./icon.svg" alt="" className="h-9 w-9" />
          <div>
            <div className="text-lg font-black leading-none">Life OS</div>
            <div className="text-xs text-muted">{d.settings.name ? `Le centre de pilotage de ${d.settings.name}` : 'Mon centre de pilotage'}</div>
          </div>
        </Link>
        <nav className="space-y-5">
          {NAV_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="label mb-1 px-3">{g.title}</div>
              {g.items.map((it) => (
                <NavLink
                  key={it.to}
                  to={it.to}
                  end={it.to === '/'}
                  className={({ isActive }) =>
                    clsx('flex items-center gap-3 rounded-2xl px-3 py-2 text-[15px] font-bold transition', isActive ? 'bg-card text-accent shadow-sm' : 'text-muted hover:bg-card/70 hover:text-ink')
                  }
                >
                  <it.icon size={19} />
                  {it.label}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="safe-top sticky top-0 z-30 border-b border-line/70 bg-bg/85 backdrop-blur-md">
          <div className="mx-auto flex h-14 max-w-[1800px] items-center justify-between px-4">
            <Link to="/" className="flex items-center gap-2 lg:invisible">
              <img src="./icon.svg" alt="" className="h-8 w-8" />
              <span className="font-black">Life OS</span>
            </Link>
            <div className="flex items-center gap-1">
              <SearchButton />
              <TopStats />
            </div>
          </div>
        </header>
        <main className="mx-auto max-w-[1800px] px-4 xl:px-6 pb-36 pt-5 lg:pb-16"><MemoryWarning />{children}</main>
      </div>

      <TimerPill />

      <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card/95 backdrop-blur-md lg:hidden">
        <div className="mx-auto flex max-w-lg justify-around px-2 pt-1.5">
          {BOTTOM_NAV.map((it) => (
            <NavLink
              key={it.to}
              to={it.to}
              end={it.to === '/'}
              className={({ isActive }) => clsx('flex flex-1 flex-col items-center gap-0.5 rounded-2xl py-1 text-[11px] font-extrabold', isActive ? 'text-accent' : 'text-muted')}
            >
              {({ isActive }) => (
                <>
                  <span className={clsx('grid h-8 w-12 place-items-center rounded-2xl transition', isActive && 'bg-accent/15')}>
                    <it.icon size={21} strokeWidth={isActive ? 2.6 : 2} />
                  </span>
                  {it.label}
                </>
              )}
            </NavLink>
          ))}
        </div>
      </nav>

      <CelebrationLayer />
      <BackgroundJobs />
    </div>
  );
}
