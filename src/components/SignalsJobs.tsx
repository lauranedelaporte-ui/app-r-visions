import { useEffect } from 'react';
import { collectNow, loadStore, measureNow, tradesTick } from '@/lib/signalsEngine';

/**
 * Tâches de fond du module « Signaux d'actualité » (quand l'app est ouverte) :
 * collecte selon l'intervalle choisi, suivi des ordres virtuels (stop-loss, horizon), mesure des prix après coup.
 */
export default function SignalsJobs() {
  useEffect(() => {
    let alive = true;
    let busy = false;
    const run = async () => {
      if (busy || !alive) return;
      busy = true;
      try {
        const s = await loadStore();
        if (s.trades.some((t) => t.status === 'ouvert')) await tradesTick();
        if (s.cfg.collect) {
          const due = !s.lastRun || Date.now() - Date.parse(s.lastRun) >= s.cfg.intervalMin * 60_000;
          if (due) await collectNow();
        }
        if (s.items.length) await measureNow(15);
      } catch {
        /* réseau indisponible : on réessaiera */
      } finally {
        busy = false;
      }
    };
    const t = setTimeout(run, 4000);
    const id = setInterval(run, 30_000);
    return () => { alive = false; clearTimeout(t); clearInterval(id); };
  }, []);
  return null;
}
