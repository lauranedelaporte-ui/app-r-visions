import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import clsx from 'clsx';
import { X } from 'lucide-react';
import { clamp } from '@/lib/util';

export function Card({ className, children, onClick }: { className?: string; children: ReactNode; onClick?: () => void }) {
  return (
    <div className={clsx('card card-pad', onClick && 'cursor-pointer hover:-translate-y-0.5 transition', className)} onClick={onClick}>
      {children}
    </div>
  );
}

export function PageHeader({ title, emoji, subtitle, actions }: { title: string; emoji?: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="h-page">
          {emoji && <span className="mr-2">{emoji}</span>}
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function ProgressBar({ value, color, height = 12, showOver = true, className }: { value: number; color?: string; height?: number; showOver?: boolean; className?: string }) {
  const v = clamp(value, 0, 1);
  const over = value > 1 && showOver;
  return (
    <div className={clsx('relative w-full overflow-hidden rounded-full bg-line/80', className)} style={{ height }}>
      <div
        className="h-full rounded-full transition-[width] duration-700 ease-out"
        style={{ width: `${v * 100}%`, background: color ?? 'var(--accent)', boxShadow: 'inset 0 -3px 0 rgba(0,0,0,.12)' }}
      >
        <div className="mx-2 mt-[3px] h-[3px] rounded-full bg-white/35" />
      </div>
      {over && <div className="absolute inset-y-0 right-0 w-2 animate-pulse rounded-full bg-yellow-300" title="Dépassé" />}
    </div>
  );
}

export function ProgressRing({ value, size = 64, stroke = 8, color, children }: { value: number; size?: number; stroke?: number; color?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = clamp(value, 0, 1);
  return (
    <div className="relative inline-grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--line)" strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2} cy={size / 2} r={r} stroke={color ?? 'var(--accent)'} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset .8s ease-out' }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}

/** Blocage du défilement de la page sous les fenêtres : compté, pour que deux fenêtres ouvertes
 *  l'une sur l'autre ne laissent jamais la page bloquée une fois fermées. */
let scrollLocks = 0;
function lockScroll() {
  scrollLocks++;
  document.body.style.overflow = 'hidden';
}
function unlockScroll() {
  scrollLocks = Math.max(0, scrollLocks - 1);
  if (scrollLocks === 0) document.body.style.overflow = '';
}
/** Filet de sécurité : si aucune fenêtre n'est ouverte, la page doit pouvoir défiler. */
export function releaseScrollIfNoDialog() {
  if (!document.querySelector('[role="dialog"]')) {
    scrollLocks = 0;
    document.body.style.overflow = '';
  }
}

export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && close.current();
    window.addEventListener('keydown', k);
    lockScroll();
    return () => {
      window.removeEventListener('keydown', k);
      unlockScroll();
    };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px] sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx('anim-slide-up flex max-h-[92dvh] w-full flex-col rounded-t-3xl bg-card shadow-2xl sm:rounded-3xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')} role="dialog" aria-modal="true">
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="text-lg font-black">{title}</div>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Fermer">
            <X size={18} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="safe-bottom flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

export function Field({ label, children, hint, className }: { label: string; children: ReactNode; hint?: ReactNode; className?: string }) {
  return (
    <label className={clsx('block space-y-1.5', className)}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Segmented<T extends string>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; className?: string }) {
  return (
    <div className={clsx('scrollbar-none inline-flex max-w-full gap-1 overflow-x-auto rounded-2xl bg-soft p-1', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" className={clsx('tab', value === o.value && 'tab-active')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Empty({ emoji, title, children, action }: { emoji: string; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-line px-6 py-10 text-center">
      <div className="text-4xl">{emoji}</div>
      <div className="font-black">{title}</div>
      {children && <div className="max-w-sm text-sm text-muted">{children}</div>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function Chip({ color, children, className }: { color?: string; children: ReactNode; className?: string }) {
  return (
    <span className={clsx('chip', className)} style={{ background: color ? `color-mix(in oklab, ${color} 16%, transparent)` : 'var(--soft)', color: color ?? 'var(--muted)' }}>
      {children}
    </span>
  );
}

export function Stat({ label, value, sub, emoji, color }: { label: string; value: ReactNode; sub?: ReactNode; emoji?: string; color?: string }) {
  return (
    <div className="card card-pad">
      <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-muted">
        {emoji && <span className="text-base">{emoji}</span>}
        {label}
      </div>
      <div className="mt-1 text-2xl font-black" style={{ color }}>
        {value}
      </div>
      {sub && <div className="text-xs text-muted">{sub}</div>}
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="flex items-center gap-3 text-left">
      <span className={clsx('relative h-7 w-12 shrink-0 rounded-full transition', checked ? 'bg-accent' : 'bg-line')}>
        <span className={clsx('absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all', checked ? 'left-6' : 'left-1')} />
      </span>
      {label && <span className="text-sm font-semibold">{label}</span>}
    </button>
  );
}

export function Checkbox({ checked, onChange, color, size = 26, label }: { checked: boolean; onChange: () => void; color?: string; size?: number; label?: string }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      aria-pressed={checked}
      aria-label={label ?? (checked ? 'Décocher' : 'Cocher')}
      className={clsx('grid shrink-0 place-items-center rounded-full border-[3px] transition active:scale-90')}
      style={{ width: size, height: size, borderColor: checked ? color ?? 'var(--good)' : 'var(--line)', background: checked ? color ?? 'var(--good)' : 'transparent' }}
    >
      {checked && (
        <svg viewBox="0 0 24 24" className="check-pop" width={size * 0.6} height={size * 0.6} fill="none" stroke="white" strokeWidth={4} strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
    </button>
  );
}

export function Section({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={clsx('space-y-3', className)}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="h-section">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ColorPicker({ value, onChange, palette }: { value?: string; onChange: (c: string) => void; palette: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {palette.map((c) => (
        <button key={c} type="button" onClick={() => onChange(c)} className={clsx('h-8 w-8 rounded-full border-4 transition', value === c ? 'scale-110 border-ink/40' : 'border-transparent')} style={{ background: c }} aria-label={c} />
      ))}
      <input type="color" value={value ?? '#7c5cff'} onChange={(e) => onChange(e.target.value)} className="h-8 w-8 cursor-pointer rounded-full border-0 bg-transparent p-0" />
    </div>
  );
}
