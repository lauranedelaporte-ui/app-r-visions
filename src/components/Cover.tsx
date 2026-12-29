import { useRef, useState } from 'react';
import clsx from 'clsx';
import { useLiveQuery } from 'dexie-react-hooks';
import { ImagePlus, ImageIcon } from 'lucide-react';
import { db } from '@/db/db';
import { getKV, resizeImage, saveFile, setKV } from '@/db/actions';
import { Modal } from '@/ui/kit';
import { toast } from '@/lib/events';
import { StoredImage } from './Media';
import soie from '@/assets/covers/soie.webp';
import soir from '@/assets/covers/soir.webp';

type CoverValue = { art: string } | { fileId: string } | { none: true };
const KEY = 'covers';

/** Visuels fournis avec l'app (créés pour elle). */
const ART: { id: string; label: string }[] = [
  { id: 'soie', label: 'Soie' },
  { id: 'soir', label: 'Soir' },
  { id: 'collines', label: 'Collines' },
  { id: 'cadre', label: 'Cadre' },
];

function Art({ id }: { id: string }) {
  const cls = 'absolute inset-0 h-full w-full object-cover';
  if (id === 'soir') return <img src={soir} alt="" className={cls} />;
  if (id === 'collines')
    return (
      <svg viewBox="0 0 900 340" preserveAspectRatio="xMidYMid slice" className={cls} aria-hidden="true">
        <defs><linearGradient id="cv-ciel" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#f3dcd8" /><stop offset="1" stopColor="#fbf1ea" /></linearGradient></defs>
        <rect width="900" height="340" fill="url(#cv-ciel)" />
        <circle cx="610" cy="140" r="52" fill="#fffaf5" />
        <path d="M0 214C140 160 250 172 380 208S650 236 900 158V340H0Z" fill="#e3b8b6" />
        <path d="M0 258C170 214 300 268 470 250S740 196 900 232V340H0Z" fill="#b9737f" />
        <path d="M0 306C200 268 360 312 560 290S800 272 900 292V340H0Z" fill="#8a2440" />
      </svg>
    );
  if (id === 'cadre')
    return (
      <span className="absolute inset-0 bg-[#fbf6f1]">
        <span className="absolute inset-2.5 rounded-[12px] border border-[#8a2440]/45" />
        <span className="absolute inset-[14px] rounded-[9px] border border-[#8a2440]/20" />
        <svg viewBox="0 0 24 24" className="absolute left-1/2 top-1/2 h-7 w-7 -translate-x-1/2 -translate-y-1/2 text-[#8a2440]" aria-hidden="true"><path d="M12 2Q12.700 11.300 22 12 12.700 12.700 12 22 11.300 12.700 2 12 11.300 11.300 12 2Z" fill="none" stroke="currentColor" strokeWidth=".9" /></svg>
      </span>
    );
  return <img src={soie} alt="" className={cls} />;
}

/** Image de couverture en haut d'une page : une photo à soi, un visuel de l'app, ou rien. */
export default function Cover({ id, fallback, className }: { id: string; fallback?: string; className?: string }) {
  const all = useLiveQuery(() => getKV<Record<string, CoverValue>>(KEY, {}), []);
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  if (!all) return fallback ? <div className={clsx('cover', className)} /> : null;
  const value: CoverValue = all[id] ?? (fallback ? { art: fallback } : { none: true });
  const save = async (v: CoverValue) => {
    const cur = await getKV<Record<string, CoverValue>>(KEY, {});
    const old = cur[id];
    await setKV(KEY, { ...cur, [id]: v });
    if (old && 'fileId' in old) await db.files.delete(old.fileId);
    setOpen(false);
  };
  const pick = async (f?: File) => {
    if (!f) return;
    try {
      await save({ fileId: await saveFile(await resizeImage(f, 1600), f.name, 'vision') });
    } catch {
      toast('Cette image n’a pas pu être lue.', 'warn');
    }
  };
  return (
    <>
      {'none' in value ? (
        <button type="button" className="cover-add flex items-center gap-1.5 py-1 text-[13px] text-muted hover:text-ink" onClick={() => setOpen(true)}><ImageIcon size={15} strokeWidth={1.6} /> Ajouter une couverture</button>
      ) : (
        <div className={clsx('cover', className)}>
          {'fileId' in value ? <StoredImage id={value.fileId} className="absolute inset-0 h-full w-full object-cover" /> : <Art id={value.art} />}
          <button type="button" className="cover-edit" onClick={() => setOpen(true)} aria-label="Changer la couverture" title="Changer la couverture"><ImageIcon size={16} strokeWidth={1.6} /></button>
        </div>
      )}
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} />
      <Modal open={open} onClose={() => setOpen(false)} title="Couverture">
        <div className="space-y-4 pb-3">
          <button type="button" className="btn-primary w-full" onClick={() => file.current?.click()}><ImagePlus size={17} strokeWidth={1.7} /> Choisir une photo</button>
          <div className="grid grid-cols-2 gap-3">
            {ART.map((a) => (
              <button key={a.id} type="button" className="text-left text-[13px] text-muted" onClick={() => save({ art: a.id })} aria-pressed={'art' in value && value.art === a.id}>
                <span className={clsx('relative mb-1.5 block h-20 overflow-hidden rounded-[14px]', 'art' in value && value.art === a.id && 'outline outline-2 outline-offset-2 outline-accent')}><Art id={a.id} /></span>
                {a.label}
              </button>
            ))}
          </div>
          {!('none' in value) && <button type="button" className="btn-ghost w-full" onClick={() => save({ none: true })}>Retirer la couverture</button>}
        </div>
      </Modal>
    </>
  );
}
