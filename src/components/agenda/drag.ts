import { useSyncExternalStore } from 'react';
import { MouseSensor, TouchSensor, useSensor, useSensors } from '@dnd-kit/core';

/**
 * Souris : on glisse directement. Doigt : seulement après un appui long, pour que faire défiler
 * ne déplace jamais rien. (Un « PointerSensor » réagirait aussi au doigt, dès 6 px : ne pas l'utiliser ici.)
 */
export function useHoldSensors() {
  return useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 400, tolerance: 8 } }),
  );
}

export type Lane = 'plan' | 'real';
/** Aperçu de l'endroit où l'élément va se poser. */
export interface Ghost { lane: Lane; day: string; start: number; dur: number; title: string; color: string }

let ghost: Ghost | null = null;
const subs = new Set<() => void>();
export function setGhost(g: Ghost | null) {
  if (g === ghost || (g && ghost && g.lane === ghost.lane && g.day === ghost.day && g.start === ghost.start && g.title === ghost.title)) return;
  ghost = g;
  subs.forEach((f) => f());
}
export const getGhost = () => ghost;
export const useGhost = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, getGhost);

/** Colonne de l'agenda sous un point de l'écran. */
export function columnAt(x: number, y: number): { lane: Lane; day: string; y: number } | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const col = el.closest<HTMLElement>('[data-agenda-col]');
    if (col) {
      const [lane, day] = col.dataset.agendaCol!.split('|');
      return { lane: lane as Lane, day, y: y - col.getBoundingClientRect().top };
    }
  }
  return null;
}
