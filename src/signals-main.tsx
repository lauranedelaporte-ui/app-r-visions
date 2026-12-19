/**
 * Version autonome du module « Signaux d'actualité » (artefact claude.ai à part).
 * Même code que la page /signaux de Life OS ; sauvegarde en ligne privée via lib/cloud.
 */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { memoryOnly } from '@/db/db';
import { initCloud, setMemoryOnly } from '@/lib/cloud';
import { onCelebrate } from '@/lib/events';
import DialogLayer from '@/components/DialogLayer';
import SignalsJobs from '@/components/SignalsJobs';
import Signals from '@/pages/Signals';
import './index.css';

function Toasts() {
  const [list, setList] = useState<{ id: number; text: string; tone: string }[]>([]);
  useEffect(
    () =>
      onCelebrate((c) => {
        if (c.type !== 'toast') return;
        const id = Date.now() + Math.random();
        setList((l) => [...l.slice(-2), { id, text: c.message, tone: c.tone ?? 'info' }]);
        setTimeout(() => setList((l) => l.filter((x) => x.id !== id)), 6000);
      }),
    [],
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className="card card-pad max-w-xl text-sm" style={{ borderColor: t.tone === 'good' ? 'var(--good)' : t.tone === 'warn' ? 'var(--warn)' : undefined }}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

function Root() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (memoryOnly) setMemoryOnly(true);
    initCloud().catch(() => {}).finally(() => setReady(true));
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const t = document.documentElement.dataset.theme;
      document.documentElement.classList.toggle('dark', t === 'dark' || (t !== 'light' && mq.matches));
    };
    apply();
    mq.addEventListener('change', apply);
    const mo = new MutationObserver(apply);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => { mq.removeEventListener('change', apply); mo.disconnect(); };
  }, []);
  if (!ready) return <div className="grid min-h-screen place-items-center text-sm text-muted">Chargement de tes données…</div>;
  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Signals />
      <SignalsJobs />
      <Toasts />
      <DialogLayer />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
