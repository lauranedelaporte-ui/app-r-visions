import { Link } from 'react-router-dom';
import { NAV_GROUPS } from '@/components/nav';
import { PageHeader } from '@/ui/kit';

const COLORS = ['#7c5cff', '#ec4899', '#22c55e', '#f59e0b', '#06b6d4', '#ef4444', '#8b5cf6', '#14b8a6'];

export default function More() {
  let n = 0;
  return (
    <div className="space-y-6">
      <PageHeader title="Tout Life OS" emoji="🧭" />
      {NAV_GROUPS.map((g) => (
        <div key={g.title}>
          <div className="mb-2 text-xs font-black uppercase tracking-wider text-muted">{g.title}</div>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {g.items.map((it) => {
              const c = COLORS[n++ % COLORS.length];
              const Icon = it.icon;
              return (
                <Link key={it.to} to={it.to} className="card flex flex-col items-center gap-2 p-3 text-center transition active:scale-95">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl" style={{ background: `color-mix(in oklab, ${c} 16%, transparent)`, color: c }}><Icon size={24} /></span>
                  <span className="text-xs font-bold leading-tight">{it.label}</span>
                </Link>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
