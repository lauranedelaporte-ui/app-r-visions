import { useState } from 'react';
import clsx from 'clsx';
import { Check } from 'lucide-react';
import type { PlanBlock } from '@/db/types';
import { useLife } from '@/db/hooks';
import { markBlockDone, unmarkBlockDone } from '@/db/actions';
import { isBlockSession, minutesOf } from '@/domain/time';
import { Modal } from '@/ui/kit';
import { minutesLabel, sum } from '@/lib/util';
import { toast } from '@/lib/events';
import { ask } from '@/lib/dialog';

const QUICK = [5, 10, 15, 20, 30, 45, 60, 90, 120];

/** Temps noté pour un créneau (0 = pas encore fait). */
export function useBlockDoneMinutes(b: PlanBlock): number {
  const { d } = useLife();
  return sum(d.sessions.filter((s) => isBlockSession(s, b)), (s) => s.durationSec / 60);
}

/** Petite case à cocher : « c'est fait », puis on demande combien de temps ça a pris. */
export function BlockDoneButton({ block, size = 26 }: { block: PlanBlock; size?: number }) {
  const done = useBlockDoneMinutes(block);
  const [open, setOpen] = useState(false);
  const onClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!done) return setOpen(true);
    if (await ask(`Décocher « ${block.title} » ? Les ${minutesLabel(done)} notées seront retirées.`, { ok: 'Décocher' })) await unmarkBlockDone(block);
  };
  return (
    <>
      <button
        type="button"
        onClick={onClick}
        onPointerDown={(e) => e.stopPropagation()}
        aria-label={done ? `Fait en ${minutesLabel(done)} : décocher` : `Marquer « ${block.title} » comme fait`}
        title={done ? `Fait · ${minutesLabel(done)}` : 'C’est fait'}
        className={clsx('grid shrink-0 place-items-center rounded-full border-2 transition', done ? 'border-good bg-good text-white' : 'border-line bg-card text-transparent hover:border-good hover:text-good')}
        style={{ width: size, height: size }}
      >
        <Check size={Math.round(size * 0.6)} strokeWidth={3} />
      </button>
      {open && <DoneDialog block={block} onClose={() => setOpen(false)} />}
    </>
  );
}

export function DoneDialog({ block, onClose }: { block: PlanBlock; onClose: () => void }) {
  const planned = Math.round(minutesOf(block));
  const [min, setMin] = useState<number | ''>('');
  const [busy, setBusy] = useState(false);
  const save = async (m: number) => {
    if (!m || m <= 0) return toast('Indique combien de temps ça t’a pris.', 'warn');
    setBusy(true);
    try {
      await markBlockDone(block, m);
      toast(`Bravo ! ${minutesLabel(m)} notées ✓`, 'good');
      onClose();
    } catch (e) {
      toast((e as Error).message, 'warn');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={<>✅ C’est fait : {block.title}</>} footer={
      <>
        <button className="btn-ghost" onClick={onClose}>Annuler</button>
        <button className="btn-good" disabled={busy || !min} onClick={() => save(Number(min))}>Valider</button>
      </>
    }>
      <div className="space-y-4">
        <p className="font-bold">Ça t’a pris combien de temps ?</p>
        <div className="flex flex-wrap gap-2">
          {QUICK.map((m) => (
            <button key={m} type="button" disabled={busy} className={clsx('btn-soft btn-sm', min === m && 'ring-2 ring-good')} onClick={() => save(m)}>
              {minutesLabel(m)}
            </button>
          ))}
        </div>
        {planned > 0 && !QUICK.includes(planned) && (
          <button type="button" disabled={busy} className="btn-soft btn-sm" onClick={() => save(planned)}>Comme prévu ({minutesLabel(planned)})</button>
        )}
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Autre :</span>
          <input
            className="input w-24"
            type="number"
            inputMode="numeric"
            min={1}
            max={720}
            value={min}
            onChange={(e) => setMin(e.target.value === '' ? '' : Math.max(0, Math.min(720, Number(e.target.value))))}
            onKeyDown={(e) => e.key === 'Enter' && min && save(Number(min))}
            placeholder="min"
          />
          <span className="text-muted">minutes</span>
        </label>
        <p className="text-xs text-muted">Pas besoin de remplir les heures : le temps est noté dans ton agenda réel, à l’heure prévue (ou juste avant maintenant si tu l’as fait plus tôt).</p>
      </div>
    </Modal>
  );
}
