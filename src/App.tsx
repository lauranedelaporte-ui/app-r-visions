import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { LifeContext, useLifeQuery, useLifeValue, useNow } from '@/db/hooks';
import { ensureDefaults, mergeDuplicateCategories } from '@/db/actions';
import Layout from '@/components/Layout';
import { UIProvider } from '@/components/UIProvider';
import { configureFeedback } from '@/lib/feedback';
import { cloudHasRows, cloudLoaded, initCloud, retryCloud } from '@/lib/cloud';
import { expectsHost, hosted } from '@/lib/host';
import { TABLE_FR, useCloudStatus } from '@/components/CloudStatus';
import LockScreen from '@/components/LockScreen';
import Onboarding from '@/pages/Onboarding';
import Dashboard from '@/pages/Dashboard';
import Splash from '@/components/Splash';
import { session } from '@/lib/util';

const Goals = lazy(() => import('@/pages/Goals'));
const GoalDetail = lazy(() => import('@/pages/GoalDetail'));
const Projects = lazy(() => import('@/pages/Projects'));
const Tasks = lazy(() => import('@/pages/Tasks'));
const Gifts = lazy(() => import('@/pages/Gifts'));
const TikTok = lazy(() => import('@/pages/TikTok'));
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
const Bin = lazy(() => import('@/pages/Bin'));
const Letters = lazy(() => import('@/pages/Letters'));
const Focus = lazy(() => import('@/pages/Focus'));
const Shortcut = lazy(() => import('@/pages/Shortcut'));

/** L'écran d'ouverture couvre le chargement, puis s'efface quand l'app est prête (ou a quelque chose à demander). */
export default function App() {
  const [ready, setReady] = useState(false);
  const onReady = useCallback(() => setReady(true), []);
  return (
    <>
      <LifeOS onReady={onReady} />
      <Splash ready={ready} />
    </>
  );
}

function LifeOS({ onReady }: { onReady: () => void }) {
  const [ready, setReady] = useState(false);
  const [unlocked, setUnlocked] = useState(() => session.get('unlocked') === '1');
  // 'wait' : la sauvegarde en ligne n'est pas (toute) arrivée. On n'ouvre pas une app vide sans le dire.
  const [phase, setPhase] = useState<'load' | 'wait' | 'go'>('load');
  const cloud = useCloudStatus();
  const begun = useRef(false);
  const start = useCallback(() => {
    if (begun.current) return;
    begun.current = true;
    setPhase('go');
    void ensureDefaults(cloudHasRows)
      .then(() => mergeDuplicateCategories().catch(() => 0))
      .then(() => setReady(true));
  }, []);
  useEffect(() => {
    // Dans un artefact claude.ai : récupère d'abord les données en ligne (nouvel appareil, autres changements)
    void initCloud()
      .catch(() => {})
      .then(() => {
        if (begun.current) return;
        if ((hosted() || expectsHost) && !cloudLoaded()) setPhase('wait');
        else start();
      });
  }, [start]);
  useEffect(() => {
    if (phase === 'wait' && cloudLoaded(cloud)) start();
  }, [phase, cloud, start]);
  useEffect(() => {
    // Accès refusé ou pas encore donné par claude.ai : on redemande tout seul.
    if (phase !== 'wait' || cloud.mode !== 'unavailable') return;
    const t = setTimeout(() => void retryCloud(), 8000);
    return () => clearTimeout(t);
  }, [phase, cloud.mode]);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 5000);
    // Lecture très longue : on l'explique au lieu de laisser un écran vide. L'app s'ouvre dès que tout est là.
    const w = setTimeout(() => setPhase((p) => (p === 'load' && (hosted() || expectsHost) ? 'wait' : p)), 15000);
    return () => { clearTimeout(t); clearTimeout(w); };
  }, []);
  const data = useLifeQuery();
  const now = useNow(30000);
  const value = useLifeValue(data, now);
  const settled = phase === 'wait' || slow || (ready && !!value);
  useEffect(() => {
    if (settled) onReady();
  }, [settled, onReady]);

  const theme = data?.settings.theme;
  const accent = data?.settings.accent;
  useEffect(() => {
    // Le style « Clair », sobre, est celui de l'app ; les deux anciens s'affichent s'ils sont choisis dans Réglages.
    const c = document.documentElement.classList;
    c.toggle('app', theme !== 'light' && theme !== 'dark');
    c.toggle('dark', theme === 'dark');
  }, [theme]);
  useEffect(() => {
    // l'ancien violet par défaut n'est pas un choix : on garde la teinte du thème
    if (accent && accent !== '#7c5cff') document.documentElement.style.setProperty('--accent', accent);
    else document.documentElement.style.removeProperty('--accent');
  }, [accent]);
  useEffect(() => {
    if (data) configureFeedback({ sound: data.settings.sound, haptics: data.settings.haptics });
  }, [data?.settings.sound, data?.settings.haptics]); // eslint-disable-line react-hooks/exhaustive-deps

  // Rien (ou presque) sur cet appareil et sauvegarde pas encore lue : ouvrir montrerait une app vide.
  const hasLocal = !!data?.settings.onboarded && (data.goals.length > 0 || data.tasks.length > 0);
  if (phase === 'wait') {
    const names = [...new Set((cloud.pending ?? []).map((t) => TABLE_FR[t]).filter(Boolean))];
    return (
      <div className="grid h-full place-items-center p-6">
        <div className="card card-pad max-w-md space-y-3 text-center">
          <div className="text-4xl">🌱</div>
          <div className="text-lg font-bold">Tes données sont en sécurité</div>
          <p className="text-sm text-muted">
            Elles sont bien dans ta sauvegarde en ligne, mais je n’arrive pas encore à {names.length ? `charger ici tes ${names.join(', ')}` : 'les charger ici'}. Je réessaie tout seul : l’app s’ouvrira dès que tout est là.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <button className="btn-primary btn-sm" onClick={() => void retryCloud()}>Réessayer maintenant</button>
            {hasLocal && <button className="btn-soft btn-sm" onClick={start}>Ouvrir quand même</button>}
          </div>
          {hasLocal && <p className="text-xs text-muted">Si tu ouvres quand même, il peut manquer des choses à l’écran. Elles ne sont pas perdues.</p>}
          {cloud.error && <p className="text-xs text-muted">Détail : {cloud.error}</p>}
        </div>
      </div>
    );
  }
  if (!ready || !value) {
    return (
      <div className="grid h-full place-items-center">
        <div className="text-center">
          <div className="anim-pop text-5xl">🌱</div>
          {slow && <p className="mt-4 text-sm text-muted">Je récupère tes données en ligne…</p>}
        </div>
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
              <Route path="/corbeille" element={<Bin />} />
              <Route path="/lettres" element={<Letters />} />
              <Route path="/focus" element={<Focus />} />
              <Route path="/rituel" element={<Ritual />} />
              <Route path="/objectifs" element={<Goals />} />
              <Route path="/objectifs/:id" element={<GoalDetail />} />
              <Route path="/projets" element={<Projects />} />
              <Route path="/taches" element={<Tasks />} />
              <Route path="/cadeaux" element={<Gifts />} />
              <Route path="/tiktok" element={<TikTok />} />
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
