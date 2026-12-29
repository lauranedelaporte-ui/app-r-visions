import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2, Pencil, Check, X } from 'lucide-react';
import { db } from '@/db/db';
import { useLife } from '@/db/hooks';
import { addIncome, deleteIncome, deleteIncomeCategory, ensureIncomeBook, saveIncomeCategory } from '@/db/actions';
import { EMPTY_BOOK, INCOME_KEY, totalIn, totalsByCategory, inPeriod, type IncomeBook, type IncomeCategory, type IncomePeriod } from '@/domain/income';
import { Card, Field, PageHeader, ProgressBar, Section, Segmented } from '@/ui/kit';
import { dayKey, euros, fmt } from '@/lib/util';
import { ask } from '@/lib/dialog';
import { toast } from '@/lib/events';

const PERIODS: { value: IncomePeriod; label: string }[] = [
  { value: 'month', label: 'Ce mois' },
  { value: 'year', label: 'Cette année' },
  { value: 'all', label: 'Depuis le début' },
];

function useIncomeBook(): IncomeBook {
  return useLiveQuery(async () => ((await db.kv.get(INCOME_KEY))?.value as IncomeBook | undefined) ?? EMPTY_BOOK, []) ?? EMPTY_BOOK;
}

/** Mes revenus : ce que je gagne, rangé par catégorie (Vinted, job…). */
export default function Income() {
  const { d } = useLife();
  const book = useIncomeBook();
  const today = dayKey();
  const [period, setPeriod] = useState<IncomePeriod>('month');
  const [form, setForm] = useState({ amount: '', categoryId: '', date: today, note: '' });
  const [newCat, setNewCat] = useState({ emoji: '', name: '' });
  const [editing, setEditing] = useState<string | null>(null);

  useEffect(() => {
    void ensureIncomeBook();
  }, []);

  const cats = book.categories;
  const catId = form.categoryId || cats[0]?.id || '';
  const byCat = useMemo(() => totalsByCategory(book, period, today), [book, period, today]);
  const total = totalIn(book, period, today);
  const max = Math.max(1, ...byCat.map((r) => r.total));
  const recent = useMemo(() => [...book.entries].filter((e) => inPeriod(e, period, today)).sort((a, b) => b.date.localeCompare(a.date)), [book.entries, period, today]);
  const catOf = (id: string) => cats.find((c) => c.id === id);
  const pots = d.goals.filter((g) => g.isFinance && !g.suggested && g.status === 'active');

  const add = async () => {
    const amount = Number(form.amount.replace(',', '.'));
    if (!amount || amount <= 0 || !catId) return;
    await addIncome({ amount, categoryId: catId, date: form.date || today, note: form.note.trim() || undefined });
    setForm({ ...form, amount: '', note: '' });
  };
  const addCat = async () => {
    if (!newCat.name.trim()) return;
    await saveIncomeCategory({ name: newCat.name.trim(), emoji: newCat.emoji.trim() || undefined });
    setNewCat({ emoji: '', name: '' });
  };

  return (
    <div>
      <PageHeader title="Mes revenus" emoji="💰" subtitle="Ce que tu gagnes, rangé par catégorie." />

      <Card className="mb-5">
        <form className="grid gap-2 sm:grid-cols-[110px_1fr_150px]" onSubmit={(e) => { e.preventDefault(); void add(); }}>
          <input className="input" inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} placeholder="Montant €" aria-label="Montant" />
          <select className="input" value={catId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} aria-label="Catégorie">
            {cats.map((c) => <option key={c.id} value={c.id}>{c.emoji ? `${c.emoji} ` : ''}{c.name}</option>)}
          </select>
          <input className="input" type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} aria-label="Date" />
          <input className="input sm:col-span-2" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder="Note (facultatif) : ex. veste Zara" />
          <button className="btn-primary" type="submit" disabled={!form.amount}><Plus size={16} /> Ajouter</button>
        </form>
        {catOf(catId)?.goalId && (
          <p className="mt-2 text-xs text-muted">Ajouté aussi automatiquement à ta cagnotte « {d.goals.find((g) => g.id === catOf(catId)?.goalId)?.title} ».</p>
        )}
      </Card>

      <Segmented className="mb-4" value={period} onChange={setPeriod} options={PERIODS} />

      <Card className="mb-5">
        <div className="mb-3 flex items-baseline justify-between">
          <span className="font-bold text-muted">Total</span>
          <span className="t-title text-2xl font-black">{euros(total)}</span>
        </div>
        <div className="space-y-3">
          {byCat.map(({ category: c, total: t, count }) => (
            <div key={c.id}>
              <div className="mb-1 flex items-center justify-between text-sm">
                <span className="font-bold">{c.emoji ? `${c.emoji} ` : ''}{c.name}</span>
                <span className="t-name font-black">{euros(t)} <span className="text-xs font-normal text-muted">· {count} entrée{count > 1 ? 's' : ''}</span></span>
              </div>
              <ProgressBar value={t / max} height={8} showOver={false} />
            </div>
          ))}
          {!byCat.length && <p className="text-sm text-muted">Ajoute une catégorie plus bas.</p>}
        </div>
      </Card>

      <Section title="Détail">
        <Card className="mb-5">
          {!recent.length && <p className="text-sm text-muted">Rien sur cette période.</p>}
          <div className="divide-y divide-line">
            {recent.map((e) => {
              const c = catOf(e.categoryId);
              return (
                <div key={e.id} className="flex items-center gap-3 py-2">
                  <span className="w-14 shrink-0 text-xs font-bold text-muted">{fmt(e.date, 'd MMM')}</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{c?.emoji ? `${c.emoji} ` : ''}<b>{c?.name ?? 'Sans catégorie'}</b>{e.note ? ` · ${e.note}` : ''}</span>
                  <span className="t-name font-black">{euros(e.amount)}</span>
                  <button className="btn-ghost btn-sm text-muted" aria-label="Supprimer ce revenu" onClick={async () => { if (await ask(`Supprimer ce revenu de ${euros(e.amount)} ?`, { danger: true })) await deleteIncome(e.id); }}><Trash2 size={14} /></button>
                </div>
              );
            })}
          </div>
        </Card>
      </Section>

      <Section title="Mes catégories">
        <Card>
          <div className="space-y-2">
            {cats.map((c) => (editing === c.id ? <CatEditor key={c.id} c={c} pots={pots} onDone={() => setEditing(null)} /> : (
              <div key={c.id} className="flex items-center gap-2">
                <span className="flex-1 font-bold">{c.emoji ? `${c.emoji} ` : ''}{c.name}</span>
                {c.goalId && <Link to="/finances" className="text-xs text-accent">→ {d.goals.find((g) => g.id === c.goalId)?.title ?? 'cagnotte'}</Link>}
                <button className="btn-ghost btn-sm text-muted" aria-label={`Modifier ${c.name}`} onClick={() => setEditing(c.id)}><Pencil size={14} /></button>
                <button className="btn-ghost btn-sm text-muted" aria-label={`Retirer ${c.name}`} onClick={async () => {
                  if (!(await ask(`Retirer la catégorie « ${c.name} » ?`, { danger: true }))) return;
                  if (!(await deleteIncomeCategory(c.id))) toast('Cette catégorie a déjà des revenus : renomme-la plutôt, ou supprime d’abord ses revenus.');
                }}><Trash2 size={14} /></button>
              </div>
            )))}
          </div>
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); void addCat(); }}>
            <input className="input w-16 text-center" value={newCat.emoji} onChange={(e) => setNewCat({ ...newCat, emoji: e.target.value })} placeholder="🙂" aria-label="Emoji" />
            <input className="input flex-1" value={newCat.name} onChange={(e) => setNewCat({ ...newCat, name: e.target.value })} placeholder="Nouvelle catégorie (ex. Baby-sitting)" />
            <button className="btn-soft" type="submit"><Plus size={16} /></button>
          </form>
        </Card>
      </Section>
    </div>
  );
}

function CatEditor({ c, pots, onDone }: { c: IncomeCategory; pots: { id: string; title: string }[]; onDone: () => void }) {
  const [v, setV] = useState({ emoji: c.emoji ?? '', name: c.name, goalId: c.goalId ?? '' });
  const save = async () => {
    if (!v.name.trim()) return;
    await saveIncomeCategory({ id: c.id, name: v.name.trim(), emoji: v.emoji.trim() || undefined, goalId: v.goalId || undefined });
    onDone();
  };
  return (
    <div className="rounded-2xl bg-soft p-2">
      <div className="flex gap-2">
        <input className="input w-16 text-center" value={v.emoji} onChange={(e) => setV({ ...v, emoji: e.target.value })} aria-label="Emoji" />
        <input className="input flex-1" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} aria-label="Nom" />
      </div>
      <Field label="Alimente aussi la cagnotte" className="mt-2" hint="Chaque nouveau revenu de cette catégorie y est ajouté comme versement.">
        <select className="input" value={v.goalId} onChange={(e) => setV({ ...v, goalId: e.target.value })}>
          <option value="">Aucune</option>
          {pots.map((g) => <option key={g.id} value={g.id}>{g.title}</option>)}
        </select>
      </Field>
      <div className="mt-2 flex justify-end gap-2">
        <button className="btn-ghost btn-sm" onClick={onDone}><X size={14} /> Annuler</button>
        <button className="btn-primary btn-sm" onClick={() => void save()}><Check size={14} /> OK</button>
      </div>
    </div>
  );
}
