/** Déplacement d'un créneau dans l'agenda : tout se cale sur le quart d'heure. */
export const SNAP_MIN = 15;
const DAY = 1440;

/** Minute de la journée sous le doigt (ou la souris), `y` étant compté depuis le haut de la colonne. */
export const minuteAt = (y: number, hourPx: number, startH = 0) => startH * 60 + (y / hourPx) * 60;

/** Nouvelle heure de début d'un créneau attrapé à `grab` et amené à `at` (minutes). Un tremblement du doigt ne change rien. */
export function movedStart(start: number, grab: number, at: number): number {
  const delta = Math.round((at - grab) / SNAP_MIN) * SNAP_MIN;
  return Math.max(0, Math.min(DAY - SNAP_MIN, start + delta));
}

/** Début d'une tâche lâchée dans la grille : le quart d'heure visé. */
export const droppedStart = (at: number) => Math.max(0, Math.min(DAY - SNAP_MIN, Math.floor(at / SNAP_MIN) * SNAP_MIN));

/** Durée après étirement du bas d'un créneau (jamais moins d'un quart d'heure, jamais après minuit). */
export function resizedDuration(start: number, dur: number, deltaMin: number): number {
  const d = Math.round(deltaMin / SNAP_MIN) * SNAP_MIN;
  if (!d) return dur;
  return Math.max(SNAP_MIN, Math.min(DAY - start, dur + d));
}

/**
 * Balayage horizontal net : +1 = suivant, -1 = précédent, 0 = ce n'est pas un balayage
 * (défilement vertical, geste trop court ou trop lent).
 */
export function swipeDir(dx: number, dy: number, ms: number): -1 | 0 | 1 {
  if (ms > 700 || Math.abs(dx) < 60 || Math.abs(dx) < 2 * Math.abs(dy)) return 0;
  return dx < 0 ? 1 : -1;
}
