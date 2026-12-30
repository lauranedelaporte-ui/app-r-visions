import { Link } from 'react-router-dom';
import { NAV_GROUPS } from '@/components/nav';
import { toneOf } from '@/lib/tone';
import { PageHeader } from '@/ui/kit';

/** Toutes les pages en carrés, par groupe (préférés à la liste). */
export default function More() {
  return (
    <div className="space-y-6">
      <PageHeader title="Tout Life OS" />
      {NAV_GROUPS.map((g) => (
        <section key={g.title}>
          <h2 className="t-cap mb-2 px-1 text-[13px] text-muted">{g.title}</h2>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
            {g.items.map((it) => (
              <Link key={it.to} to={it.to} className="card flex min-h-[112px] flex-col items-center gap-2 px-2 py-3.5 text-center transition active:scale-95">
                <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${toneOf(it.to)}`} style={{ background: 'var(--tint, var(--soft))', color: 'var(--tone, var(--accent))' }}><it.icon size={23} strokeWidth={1.7} /></span>
                <span className="t-soft max-w-full text-[13px] font-medium leading-tight [overflow-wrap:anywhere]">{it.label}</span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
