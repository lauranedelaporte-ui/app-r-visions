import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { addMonths, differenceInCalendarMonths } from 'date-fns';
import { Area, AreaChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Plus, Trash2, Info } from 'lucide-react';
import { useLife } from '@/db/hooks';
import type { Contribution } from '@/db/types';
import { Card, Empty, Field, PageHeader, ProgressBar, Section, Segmented, Stat } from '@/ui/kit';
import { useUI } from '@/components/UIProvider';
import { addContribution, deleteContribution } from '@/db/actions';
import { financeCurrent, financeInvested } from '@/domain/progress';
import { monthsToTarget, project, requiredMonthly, SCENARIOS } from '@/domain/finance';
import { dayKey, euros, fmt, parseDay, pct, sum } from '@/lib/util';
import { ask } from '@/lib/dialog';

const tooltipStyle = { background: 'var(--card)', border: '2px solid var(--line)', borderRadius: 16, fontWeight: 700, color: 'var(--ink)' };
const KIND_LABEL: Record<Contribution['kind'], string> = { deposit: 'Versement', withdrawal: 'Retrait', valuation: 'Valorisation (relevé)' };

export default function Finance() {
  const { d } = useLife();
  const ui = useUI();
  const goals = d.goals.filter((g) => g.isFinance && !g.suggested);
  const [sel, setSel] = useState<string | undefined>(goals[0]?.id);
  const goal = goals.find((g) => g.id === sel) ?? goals[0];
  const [form, setForm] = useState<{ date: string; kind: Contribution['kind']; amount: string; note: string }>({ date: dayKey(), kind: 'deposit', amount: '', note: '' });
  const [years, setYears] = useState(10);
  const [monthlyInput, setMonthlyInput] = useState<string>('');
  const [fees, setFees] = useState('0');

  const list = useMemo(() => (goal ? d.contributions.filter((c) => c.goalId === goal.id).sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt)) : []), [d.contributions, goal]);
  const current = goal ? financeCurrent(goal, d.contributions) : 0;
  const invested = goal ? financeInvested(goal.id, d.contributions) : 0;
  const hasValuation = list.some((c) => c.kind === 'valuation');
  const target = goal?.targetValue ?? 0;
  const checkpoints = useMemo(() => (goal ? d.goals.filter((g) => g.financeSourceId === goal.id && !g.suggested && g.status !== 'abandoned').sort((a, b) => (a.targetDate ?? '9').localeCompare(b.targetDate ?? '9') || (a.targetValue ?? 0) - (b.targetValue ?? 0)) : []), [d.goals, goal]);

  // Moyenne réelle des versements nets sur les 6 derniers mois (sert de valeur par défaut, modifiable)
  const sixAgo = dayKey(addMonths(new Date(), -6));
  const avgMonthly = Math.round(sum(list.filter((c) => c.date >= sixAgo), (c) => (c.kind === 'deposit' ? c.amount : c.kind === 'withdrawal' ? -c.amount : 0)) / 6);
  const monthly = monthlyInput === '' ? Math.max(0, avgMonthly) : +monthlyInput || 0;

  // Historique réel : investi cumulé et valeur (dernière valorisation + flux postérieurs)
  const history = useMemo(() => {
    const out: { date: string; investi: number; valeur: number }[] = [];
    let inv = 0;
    let val = 0;
    for (const c of list) {
      if (c.kind === 'deposit') { inv += c.amount; val += c.amount; }
      else if (c.kind === 'withdrawal') { inv -= c.amount; val -= c.amount; }
      else {
        if (c === list[0]) inv = c.amount; // premier relevé = capital de départ
        val = c.amount;
      }
      const last = out[out.length - 1];
      const row = { date: fmt(c.date, 'MMM yy'), investi: Math.round(inv), valeur: Math.round(val) };
      if (last && last.date === row.date) out[out.length - 1] = row;
      else out.push(row);
    }
    return out;
  }, [list]);

  const proj = useMemo(() => {
    const series = SCENARIOS.map((s) => project({ initial: current, monthly, annualRate: s.rate, years, feesRate: +fees || 0 }));
    return series[0].map((p, i) => ({ an: `+${p.year} an${p.year > 1 ? 's' : ''}`, versé: p.invested, ...Object.fromEntries(SCENARIOS.map((s, j) => [s.label, series[j][i].value])) }));
  }, [current, monthly, years, fees]);

  const monthsLeft = goal?.targetDate ? Math.max(1, differenceInCalendarMonths(parseDay(goal.targetDate), new Date())) : null;

  if (!goals.length) {
    return (
      <div>
        <PageHeader title="Finances" emoji="💰" subtitle="Suivre tes objectifs financiers avec des chiffres réels et des projections honnêtes." />
        <Empty emoji="💰" title="Aucun objectif financier" action={<button className="btn-primary" onClick={() => ui.editGoal({ isFinance: true, method: 'quantity', unit: '€', level: 'year', title: '' }, (id) => setSel(id))}>Créer un objectif financier</button>}>
          Par exemple : « Atteindre 20 000 € sur mon PEA ». Tu notes tes versements et, quand tu veux, la valeur réelle relevée sur ton compte.
        </Empty>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Finances" emoji="💰" subtitle="Chiffres réels saisis par toi, projections clairement présentées comme des hypothèses." actions={<button className="btn-soft" onClick={() => ui.editGoal({ isFinance: true, method: 'quantity', unit: '€', level: 'year', title: '' }, (id) => setSel(id))}><Plus size={16} /> Objectif</button>} />
      {goals.length > 1 && <Segmented value={goal!.id} onChange={setSel} options={goals.map((g) => ({ value: g.id, label: `${g.emoji ?? '💰'} ${g.title}` }))} />}

      {goal && (
        <>
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link to={`/objectifs/${goal.id}`} className="t-title text-xl font-black hover:text-accent">{goal.emoji ?? '💰'} {goal.title}</Link>
              {goal.targetDate && <span className="text-sm font-bold text-muted">échéance {fmt(goal.targetDate, 'MMMM yyyy')}</span>}
            </div>
            {target > 0 && (
              <div className="mt-3 flex items-center gap-3">
                <ProgressBar value={current / target} color={goal.color ?? '#eab308'} height={16} />
                <span className="t-name shrink-0 font-black">{pct(Math.min(1, current / target))}</span>
              </div>
            )}
            <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat emoji="🏦" label="Valeur actuelle" value={euros(current)} sub={hasValuation ? 'dernier relevé + flux suivants' : 'somme des versements (aucun relevé)'} />
              <Stat emoji="📥" label="Total investi" value={euros(invested)} sub={list[0]?.kind === 'valuation' ? 'capital de départ + versements − retraits' : 'versements − retraits'} />
              <Stat emoji={current - invested >= 0 ? '📈' : '📉'} label="Plus/moins-value" value={hasValuation ? euros(current - invested) : '—'} sub={hasValuation ? 'd’après tes relevés' : 'ajoute un relevé de valeur'} color={current - invested >= 0 ? '#22c55e' : '#ef4444'} />
              <Stat emoji="🎯" label="Reste à atteindre" value={target ? euros(Math.max(0, target - current)) : '—'} sub={target ? `cible ${euros(target)}` : 'définis une cible'} />
            </div>
          </Card>

          {checkpoints.length > 0 && (
            <Card>
              <Section title="🪜 Paliers de cette cagnotte">
                <p className="mb-3 text-sm text-muted">Chaque palier lit les chiffres ci-dessus (valeur actuelle ou total versé) : rien à saisir en double.</p>
                <div className="grid gap-2">
                  {checkpoints.map((c) => {
                    const t = c.targetValue ?? 0;
                    const v = c.financeMetric === 'invested' ? invested : current;
                    const ok = t > 0 && v >= t;
                    return (
                      <Link key={c.id} to={`/objectifs/${c.id}`} className="flex items-center gap-3 rounded-2xl border-2 border-line p-3 hover:border-accent">
                        <span className="text-lg">{ok ? '✅' : '⏳'}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-bold">{c.title}</span>
                          <span className="text-xs text-muted">{euros(t)}{c.financeMetric === 'invested' ? ' versés' : ''}{c.targetDate ? ` d’ici ${fmt(c.targetDate, 'd MMM yyyy')}` : ''}</span>
                        </span>
                        <span className="w-24 shrink-0"><ProgressBar value={t > 0 ? Math.min(1, v / t) : 0} color={goal.color ?? '#eab308'} /></span>
                      </Link>
                    );
                  })}
                </div>
              </Section>
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-[1fr_1fr]">
            <Card>
              <Section title="Ajouter un mouvement">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Type">
                    <select className="input" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Contribution['kind'] })}>
                      {Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </Field>
                  <Field label="Date"><input type="date" className="input" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
                  <Field label={form.kind === 'valuation' ? 'Valeur totale relevée (€)' : 'Montant (€)'}><input type="number" inputMode="decimal" className="input" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></Field>
                  <Field label="Note"><input className="input" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>
                </div>
                <button className="btn-primary mt-3 w-full" disabled={!(+form.amount > 0)} onClick={async () => { await addContribution({ goalId: goal.id, date: form.date, kind: form.kind, amount: +form.amount, note: form.note || undefined }); setForm({ ...form, amount: '', note: '' }); }}>Enregistrer</button>
                <p className="mt-2 text-xs text-muted"><Info size={12} className="inline" /> Un « relevé » remplace la valeur estimée par la valeur réelle de ton compte à cette date ; les versements ultérieurs s’y ajoutent.</p>
              </Section>
            </Card>
            <Card>
              <Section title="Historique réel">
                {history.length > 1 ? (
                  <div className="h-56">
                    <ResponsiveContainer>
                      <LineChart data={history}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                        <XAxis dataKey="date" tick={{ fontSize: 11, fill: 'var(--muted)' }} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={48} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                        <Tooltip contentStyle={tooltipStyle} formatter={(v) => euros(Number(v))} />
                        <Legend />
                        <Line type="stepAfter" dataKey="investi" stroke="#94a3b8" strokeWidth={3} dot={false} />
                        <Line type="monotone" dataKey="valeur" stroke="#eab308" strokeWidth={3} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                ) : <p className="text-sm text-muted">Ajoute au moins deux mouvements pour voir la courbe.</p>}
                <div className="mt-3 max-h-56 space-y-1 overflow-y-auto">
                  {[...list].reverse().map((c) => (
                    <div key={c.id} className="flex items-center gap-2 rounded-xl px-2 py-1 text-sm odd:bg-soft">
                      <span className="w-20 shrink-0 text-xs font-bold text-muted">{fmt(c.date, 'd MMM yy')}</span>
                      <span className="flex-1 truncate">{KIND_LABEL[c.kind]}{c.note ? ` · ${c.note}` : ''}</span>
                      <span className={c.kind === 'withdrawal' ? 'font-black text-bad' : c.kind === 'deposit' ? 'font-black text-good' : 'font-black'}>{c.kind === 'withdrawal' ? '−' : c.kind === 'deposit' ? '+' : '='}{euros(c.amount)}</span>
                      <button className="btn-ghost btn-sm px-1" onClick={async () => { if (await ask('Supprimer ce mouvement ?', { danger: true })) await deleteContribution(c.id); }}><Trash2 size={13} /></button>
                    </div>
                  ))}
                </div>
              </Section>
            </Card>
          </div>

          <Card>
            <Section title="🔮 Simulateur de projection">
              <div className="mb-4 rounded-2xl border-2 border-warn/40 bg-warn/10 p-3 text-sm">
                <b>Simulation, pas une promesse.</b> Les rendements passés ne préjugent pas des rendements futurs ; un placement peut perdre de la valeur. Les taux ci-dessous (2 %, 5 %, 7 % par an) sont des hypothèses illustratives, avant impôts. Seule la colonne « versé » correspond à de l’argent que tu auras réellement mis.
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Field label="Versement mensuel (€)" hint={`Ta moyenne réelle des 6 derniers mois : ${euros(Math.max(0, avgMonthly))}`}><input type="number" className="input" value={monthlyInput === '' ? Math.max(0, avgMonthly) : monthlyInput} onChange={(e) => setMonthlyInput(e.target.value)} /></Field>
                <Field label="Frais annuels (%)"><input type="number" step="0.1" className="input" value={fees} onChange={(e) => setFees(e.target.value)} /></Field>
                <Field label="Horizon"><Segmented value={String(years)} onChange={(v) => setYears(+v)} options={[5, 10, 20, 30].map((y) => ({ value: String(y), label: `${y} ans` }))} /></Field>
              </div>
              <div className="mt-4 h-72">
                <ResponsiveContainer>
                  <AreaChart data={proj}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                    <XAxis dataKey="an" tick={{ fontSize: 11, fill: 'var(--muted)' }} interval={years > 10 ? 4 : 1} />
                    <YAxis tick={{ fontSize: 11, fill: 'var(--muted)' }} width={52} tickFormatter={(v) => `${Math.round(v / 1000)}k`} />
                    <Tooltip contentStyle={tooltipStyle} formatter={(v) => euros(Number(v))} />
                    <Legend />
                    <Area type="monotone" dataKey="versé" stroke="#64748b" fill="#94a3b8" fillOpacity={0.25} strokeWidth={2} />
                    {SCENARIOS.map((s) => <Area key={s.id} type="monotone" dataKey={s.label} stroke={s.color} fill={s.color} fillOpacity={0.08} strokeWidth={2.5} />)}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {SCENARIOS.map((s) => {
                  const end = proj[proj.length - 1] as Record<string, number | string>;
                  const m = target ? monthsToTarget({ current, monthly, annualRate: s.rate - (+fees || 0), target }) : null;
                  const need = target && monthsLeft ? requiredMonthly({ current, target, months: monthsLeft, annualRate: s.rate - (+fees || 0) }) : null;
                  return (
                    <div key={s.id} className="rounded-2xl border-2 border-line p-3 text-sm">
                      <div className="t-name font-black" style={{ color: s.color }}>{s.label} · {s.rate} %/an</div>
                      <div>Dans {years} ans : <b>{euros(Number(end[s.label]))}</b> <span className="text-muted">dont {euros(Number(end['versé']))} versés</span></div>
                      {target > 0 && <div>Cible atteinte : <b>{m === null ? 'pas avant 100 ans' : m === 0 ? 'déjà atteinte 🎉' : fmt(addMonths(new Date(), m), 'MMMM yyyy')}</b></div>}
                      {need !== null && <div>Pour l’échéance : <b>{euros(Math.ceil(need))}/mois</b></div>}
                    </div>
                  );
                })}
              </div>
            </Section>
          </Card>
        </>
      )}
    </div>
  );
}
