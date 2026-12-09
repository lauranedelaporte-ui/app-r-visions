import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, CalendarDays, CheckCircle2, Circle } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { useUI } from './UIProvider';
import { Modal } from '@/ui/kit';
import { searchAll } from '@/domain/search';
import { dayKey, fmt } from '@/lib/util';

/** Loupe : retrouver un créneau de l'agenda ou une tâche. */
export function SearchButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="grid h-9 w-9 place-items-center rounded-2xl text-muted hover:bg-soft hover:text-ink" onClick={() => setOpen(true)} aria-label="Rechercher">
        <Search size={20} />
      </button>
      {open && <SearchDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function SearchDialog({ onClose }: { onClose: () => void }) {
  const { d } = useLife();
  const ui = useUI();
  const nav = useNavigate();
  const [q, setQ] = useState('');
  const res = useMemo(() => searchAll(q, d.tasks, d.blocks), [q, d.tasks, d.blocks]);
  const nextBlock = useMemo(() => {
    const now = new Date().toISOString();
    const m = new Map<string, string>();
    for (const b of d.blocks) if (b.taskId && b.end >= now && (!m.has(b.taskId) || b.start < m.get(b.taskId)!)) m.set(b.taskId, b.start);
    return m;
  }, [d.blocks]);
  const nothing = q.trim() && !res.blocks.length && !res.tasks.length;

  return (
    <Modal open onClose={onClose} title="🔎 Rechercher">
      <input
        autoFocus
        className="input mb-4 w-full"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Ex. euromaster, dentiste, sport…"
        aria-label="Rechercher dans l’agenda et les tâches"
      />
      {!q.trim() && <p className="text-sm text-muted">Tape un mot : je cherche dans ton agenda et dans tes tâches.</p>}
      {nothing && <p className="text-sm text-muted">Rien trouvé pour « {q.trim()} ».</p>}

      {res.blocks.length > 0 && (
        <div className="mb-4">
          <div className="label mb-1">Dans l’agenda</div>
          <div className="space-y-1">
            {res.blocks.map((b) => {
              const past = b.end < new Date().toISOString();
              return (
                <button
                  key={b.id}
                  className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-soft"
                  onClick={() => { onClose(); nav(`/agenda?jour=${dayKey(b.start)}`); }}
                >
                  <CalendarDays size={18} className={past ? 'shrink-0 text-muted' : 'shrink-0 text-accent'} />
                  <span className="min-w-0 flex-1">
                    <span className={past ? 'block truncate text-muted' : 'block truncate font-bold'}>{b.title}</span>
                    <span className="text-xs text-muted">{fmt(b.start, 'EEEE d MMM')} · {fmt(b.start, 'HH:mm')}–{fmt(b.end, 'HH:mm')}{b.source === 'google' ? ' · Google' : ''}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {res.tasks.length > 0 && (
        <div>
          <div className="label mb-1">Tâches</div>
          <div className="space-y-1">
            {res.tasks.map((t) => {
              const done = t.status === 'done';
              const next = nextBlock.get(t.id);
              return (
                <button key={t.id} className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left hover:bg-soft" onClick={() => { onClose(); ui.editTask(t); }}>
                  {done ? <CheckCircle2 size={18} className="shrink-0 text-good" /> : <Circle size={18} className="shrink-0 text-muted" />}
                  <span className="min-w-0 flex-1">
                    <span className={done ? 'block truncate text-muted line-through' : 'block truncate font-bold'}>{t.title}</span>
                    <span className="text-xs text-muted">
                      {done ? 'Faite' : next ? `Prévue ${fmt(next, 'EEEE d MMM')} à ${fmt(next, 'HH:mm')}` : t.dueDate ? `Pour le ${fmt(t.dueDate, 'd MMM')}` : 'Pas encore placée'}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </Modal>
  );
}
