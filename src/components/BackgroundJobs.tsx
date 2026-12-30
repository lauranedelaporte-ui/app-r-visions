import { useEffect, useRef } from 'react';
import { useLife, useTimer } from '@/db/hooks';
import { activeDays, BADGES, levelInfo, missionRef, missions, streak, totalXp } from '@/domain/gamification';
import { awardXp, getKV, materializeRecurring, saveSnapshots, setKV, stopTimer, tickPomodoro, unlockBadges } from '@/db/actions';
import { countdownLeft } from '@/domain/timer';
import { emit } from '@/lib/events';
import { chime, notify, buzz } from '@/lib/feedback';
import { dayKey } from '@/lib/util';
import { autoSyncGoogle } from '@/lib/google';
import { useCloudStatus } from '@/components/CloudStatus';

/** Tâches de fond : badges, missions, instantanés de progression, Pomodoro, rappels. */
export default function BackgroundJobs() {
  const { d, graph, progress } = useLife();
  const timer = useTimer();
  const first = useRef(true);

  // Badges + missions + objectifs à 100 %
  useEffect(() => {
    const t = setTimeout(async () => {
      const active = activeDays(d);
      const lvl = levelInfo(totalXp(d)).level;
      const ctx = { d, graph, active, streak: streak(active), level: lvl };
      const unlocked = new Set(d.badges.map((b) => b.id));
      const fresh = BADGES.filter((b) => !unlocked.has(b.id) && b.check(ctx));
      if (fresh.length) await unlockBadges(fresh);

      const manual = new Set(await getKV<string[]>('manualMissions', []));
      for (const m of missions(d, graph, new Date(), manual)) {
        if (m.progress >= 1) await awardXp(m.xp, `Mission : ${m.title}`, 'mission', missionRef(m), { dedupe: true });
      }

      const celebrated = new Set(await getKV<string[]>('celebrated100', []));
      for (const g of d.goals) {
        const p = progress.get(g.id);
        if (!p || g.status !== 'active' || g.suggested || p.periodic || p.todo) continue;
        if (p.capped >= 1 && !celebrated.has(g.id)) {
          celebrated.add(g.id);
          if (!first.current) emit({ type: 'goal-100', goalId: g.id, title: g.title });
        }
      }
      await setKV('celebrated100', [...celebrated]);
      first.current = false;
    }, 600);
    return () => clearTimeout(t);
  }, [d, graph, progress]);

  // Tant qu'une partie de la sauvegarde manque ici, on n'ajoute rien : ces tâches de fond
  // recréeraient des créneaux qui existent déjà en ligne.
  const partial = !!useCloudStatus().pending?.length;

  // Instantané quotidien de progression (pour les graphiques d'évolution)
  useEffect(() => {
    if (partial) return;
    (async () => {
      const today = dayKey();
      if ((await getKV('lastSnapshot', '')) === today) return;
      const vals = d.goals.filter((g) => !g.suggested && !progress.get(g.id)?.todo).map((g) => ({ goalId: g.id, value: progress.get(g.id)?.capped ?? 0 }));
      await saveSnapshots(vals);
      await setKV('lastSnapshot', today);
    })();
  }, [d.goals, progress, partial]);

  // Créneaux qui se répètent (rangés dans Life OS, pas dans Google) : prépare les semaines à venir
  useEffect(() => {
    if (partial) return;
    const run = () => void materializeRecurring().catch(() => {});
    const t = setTimeout(run, 2500);
    const id = setInterval(run, 60 * 60000);
    return () => { clearTimeout(t); clearInterval(id); };
  }, [partial]);

  // Google Agenda : synchro automatique à l'ouverture, au retour sur l'app et toutes les 15 min
  useEffect(() => {
    if (partial) return;
    const t = setTimeout(() => void autoSyncGoogle(0), 1500);
    const id = setInterval(() => void autoSyncGoogle(), 15 * 60000);
    const onVis = () => { if (!document.hidden) void autoSyncGoogle(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearTimeout(t); clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [partial]);

  // Pomodoro : avance les phases même après une fermeture de l'app
  useEffect(() => {
    if (timer.mode !== 'pomodoro' || timer.status === 'idle') return;
    const id = setInterval(async () => {
      const ev = await tickPomodoro(d.settings.pomodoro);
      if (ev === 'work-done') {
        chime('timer');
        buzz([40, 60, 40]);
        emit({ type: 'toast', message: '🍅 Pomodoro terminé ! Place à une vraie pause.', tone: 'good' });
        if (document.hidden) notify('Pomodoro terminé 🍅', 'Bravo ! Prends une pause.');
      } else if (ev === 'break-done') {
        chime('timer');
        emit({ type: 'toast', message: 'Pause terminée. Prête pour le prochain ? ▶', tone: 'info' });
        if (document.hidden) notify('Pause terminée', 'Relance une session quand tu es prête.');
      }
    }, 1000);
    return () => clearInterval(id);
  }, [timer.mode, timer.status, d.settings.pomodoro]);

  // Focus : fin du compte à rebours, même après une fermeture de l'app
  useEffect(() => {
    if (!timer.targetMs || timer.status !== 'running') return;
    let ended = false;
    const check = async () => {
      if (ended || countdownLeft(timer) !== 0) return;
      ended = true;
      const s = await stopTimer();
      if (!s) return;
      const min = Math.round(s.durationSec / 60);
      chime('timer');
      buzz([40, 60, 40]);
      emit({ type: 'toast', message: `${min} minutes de focus, c’est fait.`, tone: 'good' });
      if (document.hidden) notify('Focus terminé', `${min} minutes, c’est fait.`);
    };
    void check();
    const id = setInterval(check, 500);
    return () => clearInterval(id);
  }, [timer]);

  // Rappels doux (quand l'app est ouverte / installée)
  useEffect(() => {
    const r = d.settings.reminders;
    if (!r.enabled) return;
    const check = async () => {
      const now = new Date();
      const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const today = dayKey();
      const sent = new Set(await getKV<string[]>('remindersSent', []));
      const fire = async (key: string, title: string, body: string) => {
        if (sent.has(key)) return;
        sent.add(key);
        await setKV('remindersSent', [...sent].slice(-30));
        const ok = await notify(title, body);
        if (!ok) emit({ type: 'toast', message: `${title} — ${body}`, tone: 'info' });
      };
      if (hm >= r.morning && hm < '12:00') await fire(`m:${today}`, 'Bonjour ☀️', 'Un coup d’œil à ton planning et tes 3 priorités ?');
      const loggedToday = d.sessions.some((s) => dayKey(new Date(s.start)) === today) || d.journal.some((j) => j.date === today && j.kind === 'evening');
      if (hm >= r.evening && !loggedToday) await fire(`e:${today}`, 'Bilan du soir 🌙', 'Deux minutes pour noter ce que tu as fait aujourd’hui.');
      if (now.getDay() === r.weeklyDay && hm >= r.weeklyTime) await fire(`w:${today}`, 'Préparer ma semaine 🧭', 'Ton bilan hebdomadaire t’attend.');
    };
    check();
    const id = setInterval(check, 60000);
    return () => clearInterval(id);
  }, [d.settings.reminders, d.sessions, d.journal]);

  return null;
}
