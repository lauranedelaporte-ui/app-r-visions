import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2, Gift } from 'lucide-react';
import { db } from '@/db/db';
import { setKV } from '@/db/actions';
import { Card, Checkbox, PageHeader } from '@/ui/kit';
import { uid } from '@/lib/util';
import { ask } from '@/lib/dialog';

export interface GiftIdea { id: string; text: string; price?: number; bought: boolean }
export interface GiftPerson { id: string; name: string; ideas: GiftIdea[] }
interface GiftList { people: GiftPerson[] }

const KEY = 'gifts';
const EMPTY: GiftList = { people: [] };

function useGifts(): GiftList {
  return useLiveQuery(async () => ((await db.kv.get(KEY))?.value as GiftList | undefined) ?? EMPTY, []) ?? EMPTY;
}
const save = (g: GiftList) => setKV(KEY, g);

/** Cadeaux de Noël : une carte par personne, des idées, et une case quand c'est acheté. */
export default function Gifts() {
  const g = useGifts();
  const [name, setName] = useState('');
  const bought = g.people.filter((p) => p.ideas.some((i) => i.bought)).length;
  const spent = g.people.reduce((n, p) => n + p.ideas.filter((i) => i.bought).reduce((m, i) => m + (i.price ?? 0), 0), 0);

  const update = (id: string, f: (p: GiftPerson) => GiftPerson) => save({ people: g.people.map((p) => (p.id === id ? f(p) : p)) });
  const addPerson = () => {
    if (!name.trim()) return;
    save({ people: [...g.people, { id: uid(), name: name.trim(), ideas: [] }] });
    setName('');
  };

  return (
    <div>
      <PageHeader
        title="Cadeaux de Noël"
        emoji="🎁"
        subtitle={g.people.length ? `${bought} / ${g.people.length} personne(s) avec un cadeau acheté${spent ? ` · ${spent} € dépensés` : ''}` : 'Note tes idées personne par personne, puis coche ce que tu as pris.'}
      />
      <Card className="mb-5">
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); addPerson(); }}>
          <input className="input flex-1" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ajouter une personne (ex. Maman)" />
          <button className="btn-primary" type="submit"><Plus size={16} /> Personne</button>
        </form>
      </Card>
      <div className="grid gap-4 sm:grid-cols-2">
        {g.people.map((p) => <PersonCard key={p.id} p={p} onChange={(f) => update(p.id, f)} onDelete={async () => { if (await ask(`Retirer ${p.name} et ses idées ?`, { danger: true })) save({ people: g.people.filter((x) => x.id !== p.id) }); }} />)}
      </div>
    </div>
  );
}

function PersonCard({ p, onChange, onDelete }: { p: GiftPerson; onChange: (f: (p: GiftPerson) => GiftPerson) => void; onDelete: () => void }) {
  const [text, setText] = useState('');
  const [price, setPrice] = useState('');
  const done = p.ideas.some((i) => i.bought);
  const add = () => {
    if (!text.trim()) return;
    onChange((x) => ({ ...x, ideas: [...x.ideas, { id: uid(), text: text.trim(), price: price ? Number(price) : undefined, bought: false }] }));
    setText('');
    setPrice('');
  };
  return (
    <Card className={done ? 'border-2 border-good/40' : undefined}>
      <div className="mb-2 flex items-center gap-2">
        <Gift size={18} className={done ? 'text-good' : 'text-accent'} />
        <h3 className="t-title flex-1 text-lg font-black">{p.name}</h3>
        {done && <span className="text-xs font-bold text-good">✓ Cadeau pris</span>}
        <button className="btn-ghost btn-sm text-muted" onClick={onDelete} aria-label={`Retirer ${p.name}`}><Trash2 size={14} /></button>
      </div>
      <div className="space-y-1">
        {p.ideas.length === 0 && <p className="text-sm text-muted">Pas encore d’idée.</p>}
        {p.ideas.map((i) => (
          <div key={i.id} className="group flex items-center gap-2">
            <Checkbox checked={i.bought} onChange={() => onChange((x) => ({ ...x, ideas: x.ideas.map((y) => (y.id === i.id ? { ...y, bought: !y.bought } : y)) }))} />
            <span className={i.bought ? 'flex-1 font-bold' : 'flex-1'}>{i.text}</span>
            {i.price ? <span className="text-xs text-muted">{i.price} €</span> : null}
            <button className="opacity-0 transition group-hover:opacity-100" onClick={() => onChange((x) => ({ ...x, ideas: x.ideas.filter((y) => y.id !== i.id) }))} aria-label="Retirer l’idée"><Trash2 size={13} className="text-muted" /></button>
          </div>
        ))}
      </div>
      <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input className="input flex-1" value={text} onChange={(e) => setText(e.target.value)} placeholder="Une idée…" />
        <input className="input w-20" type="number" inputMode="decimal" min={0} value={price} onChange={(e) => setPrice(e.target.value)} placeholder="€" />
        <button className="btn-soft" type="submit" aria-label="Ajouter l’idée"><Plus size={16} /></button>
      </form>
    </Card>
  );
}
