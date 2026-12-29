import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { onCelebrate, type Celebration } from '@/lib/events';
import { buzz, chime, confettiBurst } from '@/lib/feedback';
import { setGoalStatus } from '@/db/actions';
import { useLife } from '@/db/hooks';

interface Floating {
  id: number;
  text: string;
  tone: 'xp' | 'info' | 'good' | 'warn';
}

/**
 * Couche de célébrations : XP flottants, confettis, montée de niveau, badges,
 * et écran spécial quand un objectif atteint 100 %.
 */
export default function CelebrationLayer() {
  const [floats, setFloats] = useState<Floating[]>([]);
  const [queue, setQueue] = useState<Celebration[]>([]);
  const big = queue[0] ?? null;
  // Les grandes célébrations s'enchaînent au lieu de s'écraser (niveau + badge + objectif…)
  const setBig = (c: Celebration | null) => setQueue((q) => (c ? [...q, c].slice(0, 5) : q.slice(1)));
  const nav = useNavigate();
  const { d } = useLife();

  useEffect(() => {
    let n = 0;
    const push = (text: string, tone: Floating['tone']) => {
      const id = ++n + Date.now();
      setFloats((f) => [...f.slice(-3), { id, text, tone }]);
      setTimeout(() => setFloats((f) => f.filter((x) => x.id !== id)), tone === 'xp' ? 1900 : 4200);
    };
    return onCelebrate((c) => {
      switch (c.type) {
        case 'xp':
          push(`+${c.amount} XP`, 'xp');
          break;
        case 'task':
          confettiBurst();
          chime('done');
          buzz(15);
          push(`✓ ${c.title}  +${c.xp} XP`, 'xp');
          break;
        case 'level':
          confettiBurst(true);
          chime('level');
          buzz([20, 40, 20]);
          setBig(c);
          break;
        case 'badge':
          confettiBurst();
          chime('level');
          setBig(c);
          break;
        case 'goal':
        case 'goal-100':
          confettiBurst(true);
          chime('level');
          buzz([30, 50, 30]);
          setBig(c);
          break;
        case 'toast':
          push(c.message, c.tone ?? 'info');
          break;
      }
    });
  }, []);

  const goal = big && (big.type === 'goal' || big.type === 'goal-100') ? d.goals.find((g) => g.id === big.goalId) : undefined;

  return (
    <>
      <div className="pointer-events-none fixed inset-x-0 bottom-28 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-10">
        {floats.map((f) => (
          <div
            key={f.id}
            className={
              f.tone === 'xp'
                ? 'anim-float rounded-full xp-pill bg-yellow-300 px-4 py-1.5 text-sm font-black text-yellow-900 shadow-lg'
                : `anim-slide-up max-w-md rounded-2xl px-4 py-2.5 text-sm font-bold shadow-lg ${f.tone === 'good' ? 'bg-good text-white' : f.tone === 'warn' ? 'bg-warn text-white' : 'bg-ink text-bg'}`
            }
          >
            {f.text}
          </div>
        ))}
      </div>

      {big && (
        <div className="fixed inset-0 z-[70] grid place-items-center bg-black/50 p-6 backdrop-blur-sm" onClick={() => setBig(null)}>
          <div className="anim-pop w-full max-w-sm rounded-[2rem] bg-surface p-7 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
            {big.type === 'level' && (
              <>
                <div className="t-title mx-auto grid h-28 w-28 place-items-center rounded-full bg-gradient-to-br from-accent to-pink-400 text-5xl font-black text-white shadow-xl">{big.level}</div>
                <div className="t-title mt-4 text-2xl font-black">Niveau {big.level} !</div>
                <div className="text-muted">Tu deviens : <b className="text-ink">{big.title}</b></div>
              </>
            )}
            {big.type === 'badge' && (
              <>
                <div className="anim-wiggle text-7xl">{big.emoji}</div>
                <div className="t-cap mt-3 text-xs font-black uppercase tracking-widest text-accent">Nouveau badge</div>
                <div className="t-title text-2xl font-black">{big.title}</div>
                <div className="mt-1 text-muted">{big.desc}</div>
              </>
            )}
            {(big.type === 'goal' || big.type === 'goal-100') && (
              <>
                <div className="text-7xl">🏆</div>
                <div className="t-cap mt-2 text-xs font-black uppercase tracking-widest text-accent">{big.type === 'goal' ? 'Objectif accompli' : 'Objectif atteint à 100 %'}</div>
                <div className="t-title mt-1 text-2xl font-black">{big.title}</div>
                {big.type === 'goal' ? (
                  <div className="mt-2 text-muted">+{big.xp} XP. Prends un instant pour savourer : tu l’as construit, action après action.</div>
                ) : (
                  <div className="mt-2 text-muted">Toutes les étapes sont faites. Veux-tu le marquer comme accompli ?</div>
                )}
                {goal?.why?.feel && <div className="mt-3 rounded-2xl bg-soft p-3 text-sm italic">« {goal.why.feel} »</div>}
              </>
            )}
            <div className="mt-6 flex flex-col gap-2">
              {big.type === 'goal-100' && (
                <button className="btn-good" onClick={() => { setGoalStatus(big.goalId, 'done'); setBig(null); }}>
                  Marquer comme accompli 🎉
                </button>
              )}
              {big.type === 'goal' && (
                <button className="btn-soft" onClick={() => { nav('/evolution'); setBig(null); }}>
                  Voir mon évolution
                </button>
              )}
              <button className="btn-primary" onClick={() => setBig(null)}>
                Continuer
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
