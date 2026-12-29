import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Copy, Expand, ImagePlus, Pencil, Plus, Quote, Sparkles, Trash2, X, Columns2 } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { VisionCategory, VisionItem } from '@/db/types';
import { Card, Empty, Field, Modal, PageHeader, Segmented } from '@/ui/kit';
import { StoredImage } from '@/components/Media';
import { addVisionItem, copyVisionYear, deleteVisionItem, saveVisionStatement, updateVisionItem } from '@/db/actions';
import { VISION_CATEGORIES } from '@/domain/constants';
import { markManualMission } from './Inner';
import { toast } from '@/lib/events';
import { ask } from '@/lib/dialog';

const catOf = (id: VisionCategory) => VISION_CATEGORIES.find((c) => c.id === id) ?? VISION_CATEGORIES[0];

function ItemEditor({ item, year, onClose }: { item: Partial<VisionItem>; year: number; onClose: () => void }) {
  const [v, setV] = useState<Partial<VisionItem>>({ type: 'image', category: 'quotidien', size: 'm', ...item });
  const [file, setFile] = useState<File | null>(null);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const ref = useRef<HTMLInputElement>(null);
  const save = async () => {
    if (v.type === 'image' && !file && !v.fileId) return toast('Choisis une image', 'warn');
    if (v.type !== 'image' && !v.text?.trim()) return toast('Écris ton texte', 'warn');
    if (v.id) await updateVisionItem(v.id, { category: v.category, text: v.text, caption: v.caption, size: v.size });
    else await addVisionItem({ year, category: v.category!, type: v.type!, text: v.text, caption: v.caption, size: v.size! }, file ?? undefined);
    onClose();
  };
  return (
    <Modal open onClose={onClose} title={v.id ? 'Modifier' : 'Ajouter à mon tableau'} footer={
      <>
        {v.id && <button className="btn-ghost mr-auto text-bad" onClick={async () => { if (await ask('Retirer cet élément ?', { danger: true, ok: 'Retirer' })) { await deleteVisionItem(v.id!); onClose(); } }}><Trash2 size={16} /></button>}
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={save}>Enregistrer</button>
      </>
    }>
      <div className="space-y-4">
        {!v.id && <Segmented value={v.type!} onChange={(type) => setV({ ...v, type })} options={[{ value: 'image', label: '🖼️ Image' }, { value: 'quote', label: '💬 Citation' }, { value: 'affirmation', label: '✨ Affirmation' }]} />}
        {v.type === 'image' && !v.id && (
          <div>
            <input ref={ref} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            <button className="grid h-48 w-full place-items-center overflow-hidden rounded-3xl border-2 border-dashed border-line bg-soft" onClick={() => ref.current?.click()}>
              {preview ? <img src={preview} className="h-full w-full object-cover" alt="" /> : <span className="text-sm font-bold text-muted"><ImagePlus className="mx-auto mb-1" />Choisir une photo</span>}
            </button>
          </div>
        )}
        {v.type !== 'image' && <Field label={v.type === 'quote' ? 'Citation' : 'Affirmation (au présent)'}><textarea className="input min-h-24" value={v.text ?? ''} onChange={(e) => setV({ ...v, text: e.target.value })} placeholder={v.type === 'affirmation' ? 'Je vis dans un appartement lumineux où je me sens bien.' : '« … »'} /></Field>}
        <Field label={v.type === 'quote' ? 'Auteur (facultatif)' : 'Légende (facultatif)'}><input className="input" value={v.caption ?? ''} onChange={(e) => setV({ ...v, caption: e.target.value })} /></Field>
        <Field label="Domaine de vie">
          <div className="flex flex-wrap gap-1.5">
            {VISION_CATEGORIES.map((c) => (
              <button key={c.id} type="button" onClick={() => setV({ ...v, category: c.id })} className={clsx('rounded-full border-2 px-3 py-1 text-xs font-bold', v.category === c.id ? 'text-white' : 'border-line text-muted')} style={v.category === c.id ? { background: c.color, borderColor: c.color } : undefined}>{c.emoji} {c.label}</button>
            ))}
          </div>
        </Field>
        <Field label="Taille"><Segmented value={v.size!} onChange={(size) => setV({ ...v, size })} options={[{ value: 's', label: 'Petite' }, { value: 'm', label: 'Moyenne' }, { value: 'l', label: 'Grande' }]} /></Field>
      </div>
    </Modal>
  );
}

function Tile({ v, onClick, mini }: { v: VisionItem; onClick?: () => void; mini?: boolean }) {
  const c = catOf(v.category);
  const h = mini ? '' : v.size === 'l' ? 'min-h-72' : v.size === 's' ? 'min-h-32' : 'min-h-48';
  return (
    <button onClick={onClick} className="group relative block w-full overflow-hidden rounded-3xl text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-lg">
      {v.type === 'image' && v.fileId ? (
        <>
          <StoredImage id={v.fileId} className={clsx('w-full object-cover', h)} />
          {v.caption && <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-3 pt-8 text-sm font-bold text-white">{v.caption}</div>}
        </>
      ) : (
        <div className={clsx('flex flex-col justify-center p-5', h)} style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${c.color} 30%, var(--card)), color-mix(in oklab, ${c.color} 8%, var(--card)))` }}>
          {v.type === 'quote' ? <Quote className="mb-1 opacity-40" size={20} /> : <Sparkles className="mb-1 opacity-40" size={20} />}
          <div className={clsx('t-name font-black leading-snug', mini ? 'text-sm' : v.size === 'l' ? 'text-2xl' : 'text-lg')}>{v.text}</div>
          {v.caption && <div className="mt-2 text-sm font-semibold opacity-70">— {v.caption}</div>}
        </div>
      )}
      <span className="absolute left-2 top-2 rounded-full bg-black/40 px-2 py-0.5 text-xs font-bold text-white backdrop-blur">{c.emoji}</span>
    </button>
  );
}

function Slideshow({ items, statement, onClose }: { items: VisionItem[]; statement?: string; onClose: () => void }) {
  const slides = useMemo(() => [...(statement ? [{ id: 'st', type: 'statement' as const }] : []), ...items.map((v) => ({ id: v.id, type: 'item' as const, v }))], [items, statement]);
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((x) => (x + 1) % Math.max(1, slides.length)), 7000);
    markManualMission('vision-look');
    return () => clearInterval(t);
  }, [slides.length]);
  const s = slides[i];
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black text-white" onClick={() => setI((x) => (x + 1) % slides.length)}>
      <button className="absolute right-4 top-[max(1rem,env(safe-area-inset-top))] rounded-full bg-white/15 p-2" onClick={(e) => { e.stopPropagation(); onClose(); }}><X /></button>
      {s?.type === 'statement' && <div className="t-title anim-pop max-w-2xl whitespace-pre-wrap p-8 text-center text-2xl font-black leading-relaxed sm:text-3xl">{statement}</div>}
      {s?.type === 'item' && (
        <div key={s.id} className="anim-pop flex max-h-full w-full max-w-3xl flex-col items-center p-6">
          {s.v.type === 'image' && s.v.fileId ? <StoredImage id={s.v.fileId} className="max-h-[75vh] rounded-3xl object-contain" /> : <div className="t-title p-6 text-center text-3xl font-black leading-snug sm:text-4xl">{s.v.text}</div>}
          {s.v.caption && <div className="mt-4 text-center text-lg font-bold opacity-80">{s.v.type === 'quote' ? '— ' : ''}{s.v.caption}</div>}
          <div className="mt-2 text-sm opacity-60">{catOf(s.v.category).emoji} {catOf(s.v.category).label}</div>
        </div>
      )}
      <div className="absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] flex gap-1.5">{slides.map((x, j) => <span key={x.id} className={clsx('h-1.5 rounded-full transition-all', j === i ? 'w-6 bg-white' : 'w-1.5 bg-white/40')} />)}</div>
      <div className="absolute top-[max(1rem,env(safe-area-inset-top))] left-4 text-sm font-bold opacity-60">Respire. Ressens. Visualise.</div>
    </div>
  );
}

export default function Vision() {
  const { d } = useLife();
  const thisYear = new Date().getFullYear();
  const years = useMemo(() => [...new Set([thisYear, ...d.vision.map((v) => v.year), ...d.visionStatements.map((s) => s.year)])].sort((a, b) => b - a), [d.vision, d.visionStatements, thisYear]);
  const [year, setYear] = useState(thisYear);
  const [cat, setCat] = useState<VisionCategory | 'all'>('all');
  const [edit, setEdit] = useState<Partial<VisionItem> | null>(null);
  const [show, setShow] = useState(false);
  const [compare, setCompare] = useState<number | null>(null);
  const statement = d.visionStatements.find((s) => s.year === year);
  const [text, setText] = useState(statement?.text ?? '');
  const [editingText, setEditingText] = useState(false);
  useEffect(() => setText(statement?.text ?? ''), [statement?.text, year]);
  const items = d.vision.filter((v) => v.year === year && (cat === 'all' || v.category === cat)).sort((a, b) => a.order - b.order);
  const usedCats = new Set(d.vision.filter((v) => v.year === year).map((v) => v.category));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Ma vie idéale"
        emoji="🖼️"
        subtitle="Ton tableau de vision : ce que tu veux vivre, ressentir, devenir."
        actions={
          <>
            <button className="btn-soft" disabled={!items.length && !statement} onClick={() => setShow(true)}><Expand size={16} /> Visualiser</button>
            <button className="btn-primary" onClick={() => setEdit({})}><Plus size={18} /> Ajouter</button>
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2">
        <select className="input w-auto font-black" value={year} onChange={(e) => setYear(+e.target.value)}>
          {[...new Set([...years, thisYear + 1])].sort((a, b) => b - a).map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
        <button className="btn-ghost btn-sm" onClick={async () => { const to = year + 1; if (d.vision.some((v) => v.year === to) && !(await ask(`Le tableau ${to} contient déjà des éléments. Ajouter quand même une copie ?`, { ok: 'Ajouter la copie' }))) return; await copyVisionYear(year, to); setYear(to); toast(`Tableau copié vers ${to}. L’ancien est conservé.`, 'good'); }}><Copy size={14} /> Faire évoluer vers {year + 1}</button>
        {years.length > 1 && <button className="btn-ghost btn-sm" onClick={() => setCompare(years.find((y) => y !== year) ?? null)}><Columns2 size={14} /> Comparer les années</button>}
      </div>

      <Card className="bg-gradient-to-br from-accent/10 via-transparent to-accent/5">
        <div className="flex items-center justify-between">
          <div className="t-cap text-xs font-black uppercase tracking-wide text-accent">Ma vision de vie {year}</div>
          {!editingText && <button className="btn-ghost btn-sm" onClick={() => setEditingText(true)}><Pencil size={14} /></button>}
        </div>
        {editingText ? (
          <div className="mt-2 space-y-2">
            <textarea autoFocus className="input min-h-40" value={text} onChange={(e) => setText(e.target.value)} placeholder="Décris une journée de ta vie idéale : où tu te réveilles, ce que tu fais, avec qui, ce que tu ressens…" />
            <div className="flex justify-end gap-2"><button className="btn-soft btn-sm" onClick={() => { setText(statement?.text ?? ''); setEditingText(false); }}>Annuler</button><button className="btn-primary btn-sm" onClick={async () => { await saveVisionStatement(year, text); setEditingText(false); }}>Enregistrer</button></div>
          </div>
        ) : statement?.text ? <p className="t-name mt-2 whitespace-pre-wrap text-lg font-semibold leading-relaxed">{statement.text}</p> : <button className="mt-2 text-left text-muted" onClick={() => setEditingText(true)}>Écris ta vision de vie pour {year}… (les anciennes versions sont gardées dans l’historique)</button>}
      </Card>

      <div className="scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        <button onClick={() => setCat('all')} className={clsx('shrink-0 rounded-full border-2 px-3 py-1 text-xs font-bold', cat === 'all' ? 'border-ink bg-ink text-bg' : 'border-line text-muted')}>Tout</button>
        {VISION_CATEGORIES.map((c) => (
          <button key={c.id} onClick={() => setCat(c.id)} className={clsx('shrink-0 rounded-full border-2 px-3 py-1 text-xs font-bold', cat === c.id ? 'text-white' : 'border-line', !usedCats.has(c.id) && cat !== c.id && 'opacity-50')} style={cat === c.id ? { background: c.color, borderColor: c.color } : undefined}>{c.emoji} {c.label}</button>
        ))}
      </div>

      {items.length ? (
        <div className="masonry columns-2 md:columns-3 xl:columns-4">{items.map((v) => <Tile key={v.id} v={v} onClick={() => setEdit(v)} />)}</div>
      ) : (
        <Empty emoji="✨" title="Ton tableau est vide" action={<button className="btn-primary" onClick={() => setEdit({ category: cat === 'all' ? 'quotidien' : cat })}>Ajouter une image ou une phrase</button>}>
          Photos de lieux, de sensations, de la personne que tu deviens ; citations ; affirmations au présent.
        </Empty>
      )}

      {edit && <ItemEditor item={edit} year={year} onClose={() => setEdit(null)} />}
      {show && <Slideshow items={items} statement={statement?.text} onClose={() => setShow(false)} />}
      {compare !== null && (
        <Modal open wide onClose={() => setCompare(null)} title="Comparer mes tableaux de vision">
          <div className="grid gap-4 sm:grid-cols-2">
            {[year, compare].map((y, idx) => (
              <div key={idx} className="space-y-2">
                <select className="input font-black" value={y} onChange={(e) => (idx === 0 ? setYear(+e.target.value) : setCompare(+e.target.value))}>
                  {years.map((x) => <option key={x} value={x}>{x}</option>)}
                </select>
                <p className="line-clamp-6 whitespace-pre-wrap text-sm">{d.visionStatements.find((s) => s.year === y)?.text ?? <i className="text-muted">Pas de texte de vision</i>}</p>
                <div className="masonry columns-2">{d.vision.filter((v) => v.year === y).map((v) => <Tile key={v.id} v={v} mini />)}</div>
              </div>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
