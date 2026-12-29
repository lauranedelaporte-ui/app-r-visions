import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import clsx from 'clsx';
import { ImagePlus } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { addVisionItem } from '@/db/actions';
import { StoredImage } from './Media';
import { boardPhotos } from '@/domain/visionBoard';
import { toast } from '@/lib/events';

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

/** Mon vision board en collage de photos, tout en haut de l'accueil. Sans photo, rien ne s'affiche. */
export default function VisionBoard() {
  const { d } = useLife();
  const { year, photos } = boardPhotos(d.vision, new Date().getFullYear());
  if (!photos.length) return null;
  const [cols, spans] = LAYOUT[photos.length - 1];
  return (
    <section className={clsx('mb-7 grid auto-rows-[92px] grid-cols-4 gap-2 sm:auto-rows-[120px] sm:gap-3', cols)} aria-label={`Mon vision board ${year}`}>
      {photos.map((v, i) => (
        <Link key={v.id} to="/vision" aria-label={v.caption || 'Ma vie idéale'} className={clsx('relative overflow-hidden rounded-[22px] border border-[var(--glass-line)] transition-transform duration-200 hover:-translate-y-0.5', i > 0 ? spans[i - 1] : photos.length === 1 ? 'col-span-4 row-span-2' : 'col-span-2 row-span-2')}>
          <StoredImage id={v.fileId!} className="absolute inset-0 h-full w-full object-cover" />
          {v.caption && <span className="t-soft absolute inset-x-0 bottom-0 truncate bg-gradient-to-t from-[#463a5e]/70 to-transparent px-3 pb-2 pt-6 text-[12.5px] text-white">{v.caption}</span>}
        </Link>
      ))}
    </section>
  );
}

/** Tant que le vision board a peu de photos : un petit bouton pour en ajouter, plusieurs à la fois. */
export function AddPhotosButton() {
  const { d } = useLife();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  if (boardPhotos(d.vision, new Date().getFullYear()).photos.length >= 3) return null;
  const add = async (files: File[]) => {
    if (!files.length) return;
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
    toast(ok === files.length ? (ok > 1 ? `${ok} photos ajoutées ✓` : 'Photo ajoutée ✓') : `${files.length - ok} photo(s) illisible(s), ${ok} ajoutée(s).`, ok === files.length ? 'good' : 'warn');
  };
  return (
    <>
      <input ref={file} type="file" accept="image/*" multiple hidden onChange={(e) => { const list = [...(e.target.files ?? [])]; e.target.value = ''; void add(list); }} />
      <button type="button" className="btn-soft btn-sm" disabled={busy} onClick={() => file.current?.click()}><ImagePlus size={16} /> {busy ? 'J’ajoute…' : 'Ajouter mes photos'}</button>
    </>
  );
}
