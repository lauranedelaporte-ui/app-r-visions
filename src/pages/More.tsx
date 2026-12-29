import { Link } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { NAV_GROUPS } from '@/components/nav';
import { toneOf } from '@/lib/tone';
import { PageHeader } from '@/ui/kit';

/** Toutes les pages, en listes groupées comme dans les réglages d'un téléphone. */
export default function More() {
  return (
    <div className="space-y-6">
      <PageHeader title="Tout Life OS" />
      <div className="grid items-start gap-6 lg:grid-cols-2">
        {NAV_GROUPS.map((g) => (
          <section key={g.title}>
            <h2 className="t-cap mb-2 px-4 text-[13px] text-muted">{g.title}</h2>
            <div className="card overflow-hidden">
              {g.items.map((it, i) => (
                <Link key={it.to} to={it.to} className="flex items-center gap-3.5 pl-4 transition-colors active:bg-soft">
                  <span className={`nav-tile text-accent ${toneOf(it.to)}`}><it.icon size={18} strokeWidth={1.8} /></span>
                  <span className={`flex min-h-[48px] min-w-0 flex-1 items-center justify-between gap-2 pr-3.5 text-[16px] ${i ? 'border-t border-line' : ''}`}>
                    <span className="truncate">{it.label}</span>
                    <ChevronRight size={17} className="shrink-0 text-muted opacity-60" />
                  </span>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
