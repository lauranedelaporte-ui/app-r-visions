import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ImagePlus } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { VisionItem } from '@/db/types';
import { addVisionItem } from '@/db/actions';
import { VISION_CATEGORIES } from '@/domain/constants';
import { StoredImage } from './Media';
import { boardItems } from '@/domain/visionBoard';
import { toast } from '@/lib/events';

function Tile({ v, big }: { v: VisionItem; big: boolean }) {
  if (v.type === 'image' && v.fileId) {
    return (
      <>
        <StoredImage id={v.fileId} className="absolute inset-0 h-full w-full object-cover" />
        {v.caption && <span className="absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-[#463a5e]/70 to-transparent px-3 pb-2 pt-6 text-[12.5px] text-white">{v.caption}</span>}
      </>
    );
  }
  const c = VISION_CATEGORIES.find((x) => x.id === v.category)?.color ?? '#c9b3ee';
  return (
    <span className="absolute inset-0 grid place-items-center p-3 text-center" style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${c} 22%, rgba(255,255,255,.72)), rgba(255,255,255,.42))` }}>
      <span className={clsx('leading-snug', big ? 'line-clamp-6 text-[17px] sm:text-xl' : 'line-clamp-5 text-[12.5px] sm:text-sm')}>{v.text}</span>
    </span>
  );
}

/** Mosaïque sans trou : colonnes sur ordinateur, puis largeur de chaque case à côté de la grande, selon leur nombre. */
const LAYOUT: [string, string[]][] = [
  ['lg:grid-cols-4', []],
  ['lg:grid-cols-4', ['col-span-2 row-span-2']],
  ['lg:grid-cols-4', ['col-span-2', 'col-span-2']],
  ['lg:grid-cols-6', ['col-span-2', 'col-span-2', 'col-span-4']],
  ['lg:grid-cols-6', ['lg:col-span-2', 'lg:col-span-2', 'lg:col-span-2', 'lg:col-span-2']],
  ['lg:grid-cols-8', ['col-span-2', 'lg:col-span-2', 'lg:col-span-2', 'col-span-2 lg:col-span-3', 'col-span-2 lg:col-span-3']],
  ['lg:grid-cols-8', ['lg:col-span-2', 'lg:col-span-2', 'lg:col-span-2', 'lg:col-span-2', 'col-span-2', 'col-span-2']],
  ['lg:grid-cols-8', ['lg:col-span-2', 'lg:col-span-2', '', '', 'col-span-2', 'lg:col-span-2', 'lg:col-span-2']],
];

/** Mon vision board en collage, tout en haut de l'accueil : les photos d'abord, puis mes phrases. */
export default function VisionBoard() {
  const { d } = useLife();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const { year, items, photos } = boardItems(d.vision, new Date().getFullYear());
  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    let ok = 0;
    for (const f of files) {
      try {
        await addVisionItem({ year: new Date().getFullYear(), category: 'quotidien', type: 'image', size: 'm' }, f);
        ok++;
      } catch {
        /* image illisible : on passe à la suivante */
      }
    }
    setBusy(false);
    toast(ok === files.length ? (ok > 1 ? `${ok} photos ajoutées à ton vision board ✓` : 'Photo ajoutée à ton vision board ✓') : `${files.length - ok} photo(s) illisible(s), ${ok} ajoutée(s).`, ok === files.length ? 'good' : 'warn');
  };
  const withAdd = photos < 3;
  const rest = Math.min(7, items.length + (withAdd ? 1 : 0) - 1);
  const [cols, spans] = LAYOUT[Math.max(0, rest)];
  const span = (i: number) => (i === 0 ? (rest <= 0 ? 'col-span-4' : 'col-span-2 row-span-2') : spans[i - 1]);
  return (
    <section className="mb-7" aria-label={`Mon vision board ${year}`}>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const el = e.target; void add(el.files).then(() => { el.value = ''; }); }} />
      <div className={clsx('grid auto-rows-[92px] grid-cols-4 gap-2 sm:auto-rows-[120px] sm:gap-3', cols)}>
        {items.map((v, i) => (
          <Link key={v.id} to="/vision" className={clsx('relative overflow-hidden rounded-[22px] border border-[var(--glass-line)] transition-transform duration-200 hover:-translate-y-0.5', span(i))}>
            <Tile v={v} big={i === 0} />
          </Link>
        ))}
        {withAdd && (
          <button type="button" disabled={busy} onClick={() => file.current?.click()} className={clsx('grid place-items-center rounded-[22px] border border-dashed border-white/80 bg-white/25 px-2 text-center text-[12.5px] leading-tight text-ink transition-colors hover:bg-white/45', span(items.length))}>
            <span><ImagePlus className="mx-auto mb-1" size={18} />{busy ? 'J’ajoute…' : 'Ajouter mes photos'}</span>
          </button>
        )}
      </div>
    </section>
  );
}
