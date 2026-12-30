/**
 * Chronomètre basé sur des HORODATAGES persistants (et non sur un compteur).
 * Si l'application est fermée ou mise en arrière-plan, le temps est recalculé
 * à la réouverture à partir de segmentStart / accumulatedMs.
 */
import type { ID } from '@/db/types';

export type TimerStatus = 'idle' | 'running' | 'paused';
export type PomodoroPhase = 'work' | 'break' | 'long';

export interface TimerState {
  status: TimerStatus;
  startedAt?: string; // ISO — début de la session
  segmentStart?: string; // ISO — début du segment en cours (si running)
  accumulatedMs: number; // temps de travail des segments terminés
  pausedAt?: string;
  taskId?: ID;
  goalId?: ID;
  habitId?: ID;
  categoryId?: ID;
  label?: string;
  mode: 'free' | 'pomodoro';
  phase: PomodoroPhase;
  /** temps de travail cumulé au début de la phase de travail courante */
  phaseWorkStartMs: number;
  /** début de la pause courante (si phase break/long) */
  breakStartedAt?: string;
  completedPomodoros: number;
  /** compte à rebours (Focus) : durée de travail visée */
  targetMs?: number;
}

export interface PomodoroCfg {
  workMin: number;
  breakMin: number;
  longBreakMin: number;
  cyclesBeforeLong: number;
  autoStartBreak: boolean;
}

export const IDLE: TimerState = { status: 'idle', accumulatedMs: 0, mode: 'free', phase: 'work', phaseWorkStartMs: 0, completedPomodoros: 0 };

export function start(opts: Partial<TimerState>, now = new Date()): TimerState {
  const iso = now.toISOString();
  return { ...IDLE, ...opts, status: 'running', startedAt: iso, segmentStart: iso, accumulatedMs: 0, phase: 'work', phaseWorkStartMs: 0, completedPomodoros: 0 };
}

export function workMs(s: TimerState, now = new Date()): number {
  if (s.status === 'running' && s.segmentStart && s.phase === 'work') return s.accumulatedMs + (now.getTime() - new Date(s.segmentStart).getTime());
  return s.accumulatedMs;
}

export function pause(s: TimerState, now = new Date()): TimerState {
  if (s.status !== 'running') return s;
  return { ...s, status: 'paused', accumulatedMs: workMs(s, now), segmentStart: undefined, pausedAt: now.toISOString() };
}

export function resume(s: TimerState, now = new Date()): TimerState {
  if (s.status !== 'paused') return s;
  return { ...s, status: 'running', segmentStart: now.toISOString(), pausedAt: undefined };
}

/** Vue Pomodoro : phase courante et temps restant. */
export function pomodoroView(s: TimerState, cfg: PomodoroCfg, now = new Date()) {
  if (s.mode !== 'pomodoro') return null;
  if (s.phase === 'work') {
    const inPhase = workMs(s, now) - s.phaseWorkStartMs;
    const len = cfg.workMin * 60000;
    return { phase: 'work' as const, remainingMs: len - inPhase, lengthMs: len, ended: inPhase >= len };
  }
  const len = (s.phase === 'long' ? cfg.longBreakMin : cfg.breakMin) * 60000;
  const since = s.breakStartedAt ? now.getTime() - new Date(s.breakStartedAt).getTime() : 0;
  return { phase: s.phase, remainingMs: len - since, lengthMs: len, ended: since >= len };
}

/**
 * Fait avancer la machine Pomodoro si une phase est terminée (y compris pendant que l'app était fermée).
 * - fin de travail → le temps de travail est plafonné à la durée de la phase, passage en pause
 * - fin de pause → on attend que l'utilisatrice relance une phase de travail (pas d'enchaînement forcé)
 */
export function advancePomodoro(s: TimerState, cfg: PomodoroCfg, now = new Date()): { state: TimerState; event?: 'work-done' | 'break-done' } {
  const v = pomodoroView(s, cfg, now);
  if (!v || !v.ended) return { state: s };
  if (v.phase === 'work' && s.status === 'running') {
    const len = cfg.workMin * 60000;
    const workEndT = new Date(s.segmentStart!).getTime() + (len - (s.accumulatedMs - s.phaseWorkStartMs));
    const completed = s.completedPomodoros + 1;
    const nextPhase: PomodoroPhase = completed % cfg.cyclesBeforeLong === 0 ? 'long' : 'break';
    const accumulated = s.phaseWorkStartMs + len;
    return {
      state: {
        ...s, accumulatedMs: accumulated, completedPomodoros: completed, phase: nextPhase,
        segmentStart: undefined, status: cfg.autoStartBreak ? 'running' : 'paused',
        breakStartedAt: new Date(cfg.autoStartBreak ? workEndT : now.getTime()).toISOString(),
      },
      event: 'work-done',
    };
  }
  if (v.phase !== 'work') {
    return { state: { ...s, status: 'paused', breakStartedAt: undefined, phase: 'work', phaseWorkStartMs: s.accumulatedMs, pausedAt: now.toISOString() }, event: 'break-done' };
  }
  return { state: s };
}

/** Relance une phase de travail (après une pause Pomodoro) ou saute la pause. */
export function startWorkPhase(s: TimerState, now = new Date()): TimerState {
  return { ...s, phase: 'work', phaseWorkStartMs: s.accumulatedMs, breakStartedAt: undefined, status: 'running', segmentStart: now.toISOString(), pausedAt: undefined };
}

/** Compte à rebours : temps restant, ou null si ce chronomètre n'en est pas un. */
export function countdownLeft(s: TimerState, now = new Date()): number | null {
  return s.status === 'idle' || !s.targetMs ? null : Math.max(0, s.targetMs - workMs(s, now));
}

/** Un compte à rebours fini pendant que l'app était fermée s'arrête à l'heure prévue, sans compter le temps en trop. */
export function stop(s: TimerState, now = new Date()) {
  const over = s.targetMs ? Math.max(0, workMs(s, now) - s.targetMs) : 0;
  const end = new Date(now.getTime() - over);
  const ms = workMs(s, now) - over;
  return { start: s.startedAt ?? end.toISOString(), end: end.toISOString(), durationSec: Math.round(ms / 1000) };
}
