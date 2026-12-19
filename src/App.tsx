import { lazy, Suspense, useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LifeContext, useLifeQuery, useLifeValue, useNow } from '@/db/hooks';
import { ensureDefaults, mergeDuplicateCategories } from '@/db/actions';
import Layout from '@/components/Layout';
import { UIProvider } from '@/components/UIProvider';
import { configureFeedback } from '@/lib/feedback';
import { cloudHasRows, initCloud } from '@/lib/cloud';
import LockScreen from '@/components/LockScreen';
import Onboarding from '@/pages/Onboarding';
import Dashboard from '@/pages/Dashboard';
import { session } from '@/lib/util';

const Goals = lazy(() => import('@/pages/Goals'));
const GoalDetail = lazy(() => import('@/pages/GoalDetail'));
const Projects = lazy(() => import('@/pages/Projects'));
const Tasks = lazy(() => import('@/pages/Tasks'));
const Gifts = lazy(() => import('@/pages/Gifts'));
const TikTok = lazy(() => import('@/pages/TikTok'));
const Signals = lazy(() => import('@/pages/Signals'));
const Income = lazy(() => import('@/pages/Income'));
const ProjectDetail = lazy(() => import('@/pages/ProjectDetail'));
const Agenda = lazy(() => import('@/pages/Agenda'));
const TimerPage = lazy(() => import('@/pages/TimerPage'));
const Habits = lazy(() => import('@/pages/Habits'));
const Stats = lazy(() => import('@/pages/Stats'));
const Reviews = lazy(() => import('@/pages/Reviews'));
const Inner = lazy(() => import('@/pages/Inner'));
const Vision = lazy(() => import('@/pages/Vision'));
const Evolution = lazy(() => import('@/pages/Evolution'));
const Finance = lazy(() => import('@/pages/Finance'));
const Rewards = lazy(() => import('@/pages/Rewards'));
const Assistant = lazy(() => import('@/pages/Assistant'));
const SettingsPage = lazy(() => import('@/pages/SettingsPage'));
const Ritual = lazy(() => import('@/pages/Ritual'));
const More = lazy(() => import('@/pages/More'));
const Shortcut = lazy(() => import('@/pages/Shortcut'));

export default function App() {
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(() => session.get('unlocked') === '1');
  useEffect(() => {
    // Dans un artefact claude.ai : récupère d'abord les données en ligne (nouvel appareil, autres changements)
    initCloud()
      .catch(() => {})
      .then(() => ensureDefaults(cloudHasRows))
      .then(() => mergeDuplicateCategories().catch(() => 0))
      .then(() => setReady(true));
  }, []);
  const data = useLifeQuery();
  const now = useNow(30000);
  const value = useLifeValue(data, now);

  const theme = data?.settings.theme;
  const accent = data?.settings.accent;
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme !== 'light' && mq.matches));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
  useEffect(() => {
    // l'ancien violet par défaut n'est pas un choix : on garde la teinte du thème
    if (accent && accent !== '#7c5cff') document.documentElement.style.setProperty('--accent', accent);
    else document.documentElement.style.removeProperty('--accent');
  }, [accent]);
  useEffect(() => {
    if (data) configureFeedback({ sound: data.settings.sound, haptics: data.settings.haptics });
  }, [data?.settings.sound, data?.settings.haptics]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ready || !value) {
    return (
      <div className="grid h-full place-items-center">
        <div className="anim-pop text-5xl">🌱</div>
      </div>
    );
  }
  if (value.d.settings.lock.enabled && !unlocked) return <LockScreen settings={value.d.settings} onUnlock={() => { session.set('unlocked', '1'); setUnlocked(true); }} />;
  if (!value.d.settings.onboarded) return <Onboarding />;

  return (
    <LifeContext.Provider value={value}>
      <UIProvider>
        <Layout>
          <Suspense fallback={<div className="py-20 text-center text-3xl">🌱</div>}>
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/rituel" element={<Ritual />} />
              <Route path="/objectifs" element={<Goals />} />
              <Route path="/objectifs/:id" element={<GoalDetail />} />
              <Route path="/projets" element={<Projects />} />
              <Route path="/taches" element={<Tasks />} />
              <Route path="/cadeaux" element={<Gifts />} />
              <Route path="/tiktok" element={<TikTok />} />
              <Route path="/signaux" element={<Signals />} />
              <Route path="/projets/:id" element={<ProjectDetail />} />
              <Route path="/agenda" element={<Agenda />} />
              <Route path="/chrono" element={<TimerPage />} />
              <Route path="/habitudes" element={<Habits />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/bilans" element={<Reviews />} />
              <Route path="/interieur" element={<Inner />} />
              <Route path="/vision" element={<Vision />} />
              <Route path="/evolution" element={<Evolution />} />
              <Route path="/finances" element={<Finance />} />
              <Route path="/revenus" element={<Income />} />
              <Route path="/progression" element={<Rewards />} />
              <Route path="/assistant" element={<Assistant />} />
              <Route path="/reglages" element={<SettingsPage />} />
              <Route path="/plus" element={<More />} />
              <Route path="/go" element={<Shortcut />} />
              <Route path="*" element={<Dashboard />} />
            </Routes>
          </Suspense>
        </Layout>
      </UIProvider>
    </LifeContext.Provider>
  );
}
