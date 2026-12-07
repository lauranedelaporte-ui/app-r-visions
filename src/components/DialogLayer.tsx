import { useEffect, useState } from 'react';
import { Modal } from '@/ui/kit';
import { onDialog, type DialogRequest } from '@/lib/dialog';

/** Affiche les demandes de confirmation émises par `ask()` / `choose()`. */
export default function DialogLayer() {
  const [req, setReq] = useState<DialogRequest | null>(null);
  const [typed, setTyped] = useState('');
  useEffect(
    () =>
      onDialog((r) => {
        setTyped('');
        setReq((prev) => {
          prev?.resolve(null);
          return r;
        });
      }),
    [],
  );
  if (!req) return null;
  const close = (v: unknown) => {
    req.resolve(v);
    setReq(null);
  };
  const blocked = !!req.typed && typed.trim().toUpperCase() !== req.typed.toUpperCase();
  return (
    <Modal
      open
      onClose={() => close(null)}
      title={req.title ?? 'Confirmation'}
      footer={req.buttons.map((b, i) => (
        <button
          key={i}
          className={b.tone === 'danger' ? 'btn-danger' : b.tone === 'soft' ? 'btn-soft' : 'btn-primary'}
          disabled={b.tone !== 'soft' && blocked}
          autoFocus={i === req.buttons.length - 1 && !req.typed}
          onClick={() => close(b.value)}
        >
          {b.label}
        </button>
      ))}
    >
      <p className="whitespace-pre-line text-sm">{req.message}</p>
      {req.typed && (
        <label className="mt-4 block space-y-1.5">
          <span className="label">Tape « {req.typed} » pour confirmer</span>
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus autoComplete="off" />
        </label>
      )}
    </Modal>
  );
}
