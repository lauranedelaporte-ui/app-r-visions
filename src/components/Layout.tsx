import { type ReactNode, useEffect, useMemo } from 'react';
import { SearchButton } from './SearchDialog';
import { NAV_GROUPS } from './nav';
import { toneOf } from '@/lib/tone';
import { NavLink, Link, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { CalendarDays, Flame, Home, LayoutGrid, ListChecks, Plus, Star, Target, Wallet, type LucideIcon } from 'lucide-react';
import { useUI } from './UIProvider';
import { dayKey, fmt } from '@/lib/util';
import { useLife } from '@/db/hooks';
import { activeDays, levelInfo, streak, totalXp, wallet } from '@/domain/gamification';
import TimerPill from './TimerPill';
import CelebrationLayer from './CelebrationLayer';
import BackgroundJobs from './BackgroundJobs';
import { ProgressBar, releaseScrollIfNoDialog } from '@/ui/kit';
import { MemoryWarning } from './CloudStatus';

const DOCK: { to: string; label: string; icon: LucideIcon; wide?: boolean }[] = [
  { to: '/', label: 'Accueil', icon: Home },
  { to: '/agenda', label: 'Agenda', icon: CalendarDays },
  { to: '/taches', label: 'Tâches', icon: ListChecks },
  { to: '/objectifs', label: 'Objectifs', icon: Target },
  { to: '/finances', label: 'Finances', icon: Wallet, wide: true },
];
const DOCK_ITEM = 'dock-item flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] rounded-full text-[10.5px] leading-none transition-colors sm:w-[84px] sm:flex-none';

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

/** Ordinateur : menu à gauche, rangé par familles (les mêmes que dans « Plus »). */
function Sidebar() {
  const ui = useUI();
  return (
    <aside className="side glass fixed bottom-4 left-4 top-4 z-40 hidden w-60 flex-col rounded-[26px] py-4 desk:flex rail:bottom-3 rail:left-3 rail:top-3 rail:w-[84px] rail:rounded-[22px] rail:py-3">
      <Link to="/" className="display px-6 pb-3 text-[30px] leading-none rail:px-1 rail:pb-2 rail:text-center rail:text-[18px]">Life OS</Link>
      <nav className="scrollbar-none min-h-0 flex-1 space-y-3 overflow-y-auto px-3 rail:space-y-1.5 rail:px-1.5" aria-label="Menu principal">
        {NAV_GROUPS.map((g) => (
          <div key={g.title}>
            <div className="t-soft px-3 pb-1 text-[12px] text-muted rail:hidden">{g.title}</div>
            {g.items.map((it) => (
              <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => clsx('flex items-center gap-2.5 rounded-xl px-3 py-[7px] text-[13.5px] t-soft transition-colors rail:flex-col rail:gap-1 rail:px-0.5 rail:text-center rail:text-[10.5px] rail:leading-tight', isActive ? 'bg-veil/70' : 'hover:bg-veil/30')}>
                <it.icon size={17} strokeWidth={1.7} className={`nav-ico shrink-0 opacity-70 ${toneOf(it.to)}`} />
                <span className="truncate rail:line-clamp-2 rail:max-w-full rail:whitespace-normal">{it.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
      <div className="px-4 pt-3 rail:px-2.5 rail:pt-2">
        <button type="button" className="btn-primary w-full rail:px-0" aria-label="Ajouter une tâche" title="Ajouter une tâche" onClick={() => ui.editTask({ plannedDate: dayKey() })}><Plus size={16} /> <span className="rail:hidden">Ajouter une tâche</span></button>
      </div>
    </aside>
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
    <div className="min-h-full lg:pl-64 rail:pl-[92px]">
      <Sidebar />
      <header className="top safe-top relative z-30">
        <div className="mx-auto flex h-16 max-w-[1500px] items-center justify-between px-5 lg:px-8">
          <Link to="/" className="eyebrow min-w-0 truncate"><span className="desk:hidden">Life OS · </span><span className="opacity-70">{fmt(new Date(), 'EEE d MMM')}</span></Link>
          <div className="flex items-center gap-1">
            <SearchButton />
            <TopStats />
          </div>
        </div>
      </header>
      <main className="page mx-auto max-w-[1500px] px-4 pb-40 pt-2 desk:pb-16 lg:px-8"><MemoryWarning />{children}</main>

      <TimerPill />

      {/* Barre du bas : les pages du quotidien, « Plus » pour tout le reste, et l'ajout rapide à côté */}
      <nav className="safe-bottom pointer-events-none fixed inset-x-0 bottom-1.5 z-40 flex items-center justify-center gap-2 px-3 sm:bottom-4 desk:hidden">
        <div className="dock glass pointer-events-auto flex h-[60px] min-w-0 flex-1 rounded-full p-1 sm:flex-none" style={{ background: 'var(--dock)' }}>
          {DOCK.map((it) => (
            <NavLink key={it.to} to={it.to} end={it.to === '/'} className={({ isActive }) => clsx(DOCK_ITEM, it.wide && 'hidden md:flex', isActive ? 'dock-on' : 'hover:bg-veil/30')}>
              <it.icon size={21} strokeWidth={1.6} />
              {it.label}
            </NavLink>
          ))}
          <NavLink to="/plus" className={clsx(DOCK_ITEM, inMore ? 'dock-on' : 'hover:bg-veil/30')}><LayoutGrid size={21} strokeWidth={1.6} />Plus</NavLink>
        </div>
        <button
          type="button"
          className="dock-add pointer-events-auto grid h-[60px] w-[60px] shrink-0 place-items-center rounded-full bg-dark text-white shadow-lg transition-transform active:scale-95"
          onClick={() => ui.editTask({ plannedDate: dayKey() })}
          aria-label="Ajouter une tâche"
          title="Ajouter une tâche"
        >
          <Plus size={24} strokeWidth={1.6} />
        </button>
      </nav>

      <CelebrationLayer />
      <BackgroundJobs />
    </div>
  );
}
