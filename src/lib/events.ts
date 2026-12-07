/** Petit bus d'événements pour les célébrations et notifications in-app. */
export type Celebration =
  | { type: 'xp'; amount: number; reason: string }
  | { type: 'task'; title: string; xp: number }
  | { type: 'level'; level: number; title: string }
  | { type: 'badge'; title: string; emoji: string; desc: string }
  | { type: 'goal'; goalId: string; title: string; xp: number }
  | { type: 'goal-100'; goalId: string; title: string }
  | { type: 'toast'; message: string; tone?: 'info' | 'good' | 'warn' };

type Listener = (c: Celebration) => void;
const listeners = new Set<Listener>();

export function emit(c: Celebration) {
  for (const l of listeners) l(c);
}

export function onCelebrate(l: Listener) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export const toast = (message: string, tone: 'info' | 'good' | 'warn' = 'info') => emit({ type: 'toast', message, tone });
