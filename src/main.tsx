import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, MemoryRouter } from 'react-router-dom';
import Dexie from 'dexie';
import { db, memoryOnly } from '@/db/db';
import { completeTask, createTask, reopenTask } from '@/db/actions';
import { tasksForDay } from '@/domain/today';
import { session } from '@/lib/util';
import './index.css';
import { embedded } from '@/lib/host';
import { setMemoryOnly } from '@/lib/cloud';

document.documentElement.classList.add('planner'); // évite un éclair d'un autre style avant l'écran d'ouverture

async function boot() {
  if (memoryOnly) setMemoryOnly(true);
  // Demande au navigateur de ne pas effacer la base locale en cas de manque d'espace
  else navigator.storage?.persist?.().catch(() => {});
  if (!embedded) {
    // Service worker (hors ligne, installation) : impossible et inutile dans un artefact
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({ immediate: true });
  }
  const [{ default: App }, { default: DialogLayer }] = await Promise.all([import('./App'), import('@/components/DialogLayer')]);
  // Dans un artefact, l'adresse de la page n'accepte pas les chemins « #/… » : routeur en mémoire.
  const Router = ({ children }: { children: ReactNode }) => (embedded ? <MemoryRouter>{children}</MemoryRouter> : <HashRouter>{children}</HashRouter>);
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <Router>
        <App />
        <DialogLayer />
      </Router>
    </StrictMode>,
  );
}

// Pont pour le petit widget « ma journée » (src/artifact-widget.html, version installée sur ordinateur).
(window as unknown as { __lifeos: unknown }).__lifeos = {
  db: () => db,
  done: completeTask,
  undo: reopenTask,
  add: createTask,
  today: tasksForDay,
  unlocked: () => session.get('unlocked') === '1',
  watch: (f: () => void) => Dexie.on('storagemutated', f),
};
void boot();
