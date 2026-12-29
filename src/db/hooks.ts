import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { db } from './db';
import type { LifeData } from '@/domain/model';
import { mergeSettings, type Settings } from '@/domain/settings';
import { buildGraph, type Graph } from '@/domain/tree';
import { computeAll, type Progress } from '@/domain/progress';
import { IDLE, type TimerState } from '@/domain/timer';
import type { FileRecord, ID } from './types';

/** Charge toutes les données (hors fichiers binaires) de façon réactive. */
export function useLifeQuery(): LifeData | undefined {
  return useLiveQuery(async () => {
    const [
      goals, tasks, projects, blocks, sessions, habits, habitLogs, identities, categories, journal, vision, visionStatements,
      history, snapshots, reviews, letters, xp, rewards, badges, contributions, routines, routineLogs, dayMarks, settingsRow, plansRow,
    ] = await Promise.all([
      db.goals.toArray(), db.tasks.toArray(), db.projects.toArray(), db.blocks.toArray(), db.sessions.toArray(), db.habits.toArray(),
      db.habitLogs.toArray(), db.identities.toArray(), db.categories.orderBy('order').toArray(), db.journal.toArray(), db.vision.toArray(),
      db.visionStatements.toArray(), db.history.toArray(), db.snapshots.toArray(), db.reviews.toArray(), db.letters.toArray(), db.xp.toArray(),
      db.rewards.toArray(), db.badges.toArray(), db.contributions.toArray(), db.routines.toArray(), db.routineLogs.toArray(), db.dayMarks.toArray(),
      db.kv.get('settings'), db.kv.get('goalPlans'),
    ]);
    return {
      goals, tasks, projects, blocks, sessions, habits, habitLogs, identities, categories, journal, vision, visionStatements, history,
      snapshots, reviews, letters, xp, rewards, badges, contributions, routines, routineLogs, dayMarks,
      plans: (plansRow?.value as LifeData['plans']) ?? {},
      settings: mergeSettings(settingsRow?.value as Partial<Settings>),
    };
  }, []);
}

export interface LifeCtx {
  d: LifeData;
  graph: Graph;
  progress: Map<ID, Progress>;
}

export const LifeContext = createContext<LifeCtx | null>(null);

export function useLife(): LifeCtx {
  const c = useContext(LifeContext);
  if (!c) throw new Error('LifeContext manquant');
  return c;
}

export function useLifeValue(d: LifeData | undefined, now: Date): LifeCtx | null {
  const minuteKey = Math.floor(now.getTime() / 60000);
  return useMemo(() => {
    if (!d) return null;
    const graph = buildGraph(d.goals, d.tasks);
    const progress = computeAll(d.goals, { graph, sessions: d.sessions, habitLogs: d.habitLogs, contributions: d.contributions, habits: d.habits, plans: d.plans, now });
    return { d, graph, progress };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, minuteKey]);
}

export function useTimer(): TimerState {
  return useLiveQuery(async () => ((await db.kv.get('timer'))?.value as TimerState) ?? IDLE, []) ?? IDLE;
}

/** Horloge qui se rafraîchit (pour le chronomètre). */
export function useNow(intervalMs = 1000, active = true): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(new Date()), intervalMs);
    const vis = () => setNow(new Date());
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [intervalMs, active]);
  return now;
}

/** URL d'objet pour un fichier stocké (image du vision board, note vocale…). */
export function useFileUrl(fileId?: ID): string | undefined {
  const file = useLiveQuery(async () => (fileId ? db.files.get(fileId) : undefined), [fileId]) as FileRecord | undefined;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!file) {
      setUrl(undefined);
      return;
    }
    const u = URL.createObjectURL(file.blob);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);
  return url;
}
