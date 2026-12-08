import { useEffect, useMemo, useState } from 'react';
import type { Goal } from '@/db/types';
import { ColorPicker, Field, Modal, Toggle } from '@/ui/kit';
import { CategorySelect, GoalSelect, MultiPick } from './pickers';
import { useLife } from '@/db/hooks';
import { createGoal, updateGoal } from '@/db/actions';
import { LEVELS, LEVEL_EMOJI, LEVEL_LABEL, METHOD_LABEL, PALETTE, DATE_KIND_LABEL } from '@/domain/constants';
import { subtreeIds } from '@/domain/tree';
import { toast } from '@/lib/events';

export type GoalDraft = Partial<Goal>;

export default function GoalEditor({ draft, onClose, onSaved }: { draft: GoalDraft | null; onClose: () => void; onSaved?: (id: string) => void }) {
  const { d, graph } = useLife();
  const [g, setG] = useState<GoalDraft>({});
  const [reason, setReason] = useState('');
  useEffect(() => {
    setG(draft ? { level: 'year', method: 'auto', ...draft } : {});
    setReason('');
  }, [draft]);
  const exclude = useMemo(() => (g.id ? subtreeIds(graph, g.id) : undefined), [g.id, graph]);
  const financeGoals = useMemo(() => d.goals.filter((x) => x.isFinance && !x.suggested && x.id !== g.id), [d.goals, g.id]);
  if (!draft) return null;
  const set = (p: Partial<Goal>) => setG((x) => ({ ...x, ...p }));

  const save = async () => {
    if (!g.title?.trim()) return toast('Donne un titre à ton objectif.', 'warn');
    const data = { ...g, title: g.title.trim() } as Goal;
    let id = g.id;
    if (g.id) await updateGoal(g.id, data, reason || undefined);
    else id = await createGoal(data);
    onSaved?.(id!);
    onClose();
  };

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={g.id ? 'Modifier l’objectif' : 'Nouvel objectif'}
      footer={
        <>
          <button className="btn-soft" onClick={onClose}>Annuler</button>
          <button className="btn-primary" onClick={save}>Enregistrer</button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Objectif" className="sm:col-span-2">
          <div className="flex gap-2">
            <input className="input w-16 text-center text-xl" value={g.emoji ?? ''} onChange={(e) => set({ emoji: e.target.value || undefined })} placeholder={LEVEL_EMOJI[g.level ?? 'year']} maxLength={4} />
            <input autoFocus className="input text-lg font-bold" value={g.title ?? ''} onChange={(e) => set({ title: e.target.value })} placeholder="Ex. Obtenir mon BTS immobilier en mai 2027" />
          </div>
        </Field>
        <Field label="Niveau">
          <select className="input" value={g.level} onChange={(e) => set({ level: e.target.value as Goal['level'] })}>
            {LEVELS.map((l) => (
              <option key={l} value={l}>{LEVEL_EMOJI[l]} {LEVEL_LABEL[l]}</option>
            ))}
          </select>
        </Field>
        <Field label="Contribue à (objectif parent)">
          <GoalSelect value={g.parentId} onChange={(parentId) => set({ parentId: parentId ?? null })} exclude={exclude} placeholder="— Objectif racine —" />
        </Field>
        <Field label="Description" className="sm:col-span-2">
          <textarea className="input min-h-16" value={g.description ?? ''} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field label="Début">
          <input type="date" className="input" value={g.startDate ?? ''} onChange={(e) => set({ startDate: e.target.value || undefined })} />
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Date cible">
            <input type="date" className="input" value={g.targetDate ?? ''} onChange={(e) => set({ targetDate: e.target.value || undefined })} />
          </Field>
          <Field label="Type">
            <select className="input" value={g.dateKind ?? 'target'} onChange={(e) => set({ dateKind: e.target.value as Goal['dateKind'] })}>
              {(['target', 'deadline', 'event'] as const).map((k) => (
                <option key={k} value={k}>{DATE_KIND_LABEL[k]}</option>
              ))}
            </select>
          </Field>
        </div>

        <div className="space-y-3 rounded-3xl bg-soft p-4 sm:col-span-2">
          <Field label="Comment mesurer la progression ?">
            <select className="input" value={g.method} onChange={(e) => set({ method: e.target.value as Goal['method'] })}>
              {Object.entries(METHOD_LABEL).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
          </Field>
          {g.method === 'quantity' && (
            <div className="grid grid-cols-3 gap-2">
              {g.financeSourceId ? (
                <Field label="Actuel"><input className="input" disabled value="montant de la cagnotte" /></Field>
              ) : (
                <Field label="Actuel"><input type="number" className="input" value={g.currentValue ?? ''} onChange={(e) => set({ currentValue: Number(e.target.value) })} /></Field>
              )}
              <Field label="Cible"><input type="number" className="input" value={g.targetValue ?? ''} onChange={(e) => set({ targetValue: Number(e.target.value) })} /></Field>
              <Field label="Unité"><input className="input" value={g.unit ?? ''} onChange={(e) => set({ unit: e.target.value })} placeholder="€, km, pages…" /></Field>
              {!g.financeSourceId && (
                <div className="col-span-3">
                  <Toggle checked={!!g.isFinance} onChange={(isFinance) => set({ isFinance, unit: isFinance ? '€' : g.unit })} label="Objectif financier (versements et valorisations dans le module Finances)" />
                </div>
              )}
              {!g.isFinance && financeGoals.length > 0 && (
                <div className="col-span-3">
                  <Field label="Palier d’une cagnotte (optionnel)">
                    <select className="input" value={g.financeSourceId ?? ''} onChange={(e) => set({ financeSourceId: e.target.value || undefined, unit: e.target.value ? '€' : g.unit })}>
                      <option value="">Non : je saisis la valeur moi-même</option>
                      {financeGoals.map((f) => <option key={f.id} value={f.id}>Suivre le montant de « {f.emoji ? f.emoji + ' ' : ''}{f.title} »</option>)}
                    </select>
                  </Field>
                  {g.financeSourceId && (
                    <>
                      <div className="mt-2">
                        <Field label="Ce que mesure ce palier">
                          <select className="input" value={g.financeMetric ?? 'value'} onChange={(e) => set({ financeMetric: e.target.value === 'invested' ? 'invested' : undefined })}>
                            <option value="value">La valeur de la cagnotte (avec gains et pertes)</option>
                            <option value="invested">Le total que j’ai versé (ne dépend que de moi)</option>
                          </select>
                        </Field>
                      </div>
                      <p className="mt-1 text-xs text-muted">La progression se met à jour toute seule avec les versements et relevés saisis dans Finances.</p>
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          {g.method === 'duration' && (
            <div className="grid grid-cols-2 gap-2">
              <Field label="Heures cibles"><input type="number" step={0.5} className="input" value={g.targetMinutes ? g.targetMinutes / 60 : ''} onChange={(e) => set({ targetMinutes: Math.round(Number(e.target.value) * 60) })} /></Field>
              <Field label="Période">
                <select className="input" value={g.periodType ?? 'total'} onChange={(e) => set({ periodType: e.target.value as Goal['periodType'] })}>
                  <option value="total">Au total</option><option value="week">Par semaine</option><option value="month">Par mois</option><option value="year">Par an</option>
                </select>
              </Field>
              <p className="col-span-2 text-xs text-muted">Le temps chronométré sur cet objectif et tous ses sous-objectifs/tâches est compté. Sur une période, la réalisation peut dépasser 100 %.</p>
            </div>
          )}
          {g.method === 'habit' && (
            <div className="grid grid-cols-3 gap-2">
              <Field label="Habitude">
                <select className="input" value={g.habitId ?? ''} onChange={(e) => set({ habitId: e.target.value || undefined })}>
                  <option value="">—</option>
                  {d.habits.filter((h) => !h.archived).map((h) => <option key={h.id} value={h.id}>{h.emoji} {h.title}</option>)}
                </select>
              </Field>
              <Field label="Réalisations"><input type="number" className="input" value={g.targetCount ?? ''} onChange={(e) => set({ targetCount: Number(e.target.value) })} /></Field>
              <Field label="Par">
                <select className="input" value={g.periodType ?? 'month'} onChange={(e) => set({ periodType: e.target.value as Goal['periodType'] })}>
                  <option value="week">Semaine</option><option value="month">Mois</option><option value="year">Année</option>
                </select>
              </Field>
            </div>
          )}
          {g.method === 'milestones' && <p className="text-xs text-muted">Ajoute et valide tes jalons depuis la fiche de l’objectif.</p>}
          {g.method === 'auto' && <p className="text-xs text-muted">Moyenne des sous-objectifs (chacun selon sa propre méthode) et des tâches directes.</p>}
          {g.method === 'steps' && <p className="text-xs text-muted">Pourcentage de tâches terminées dans tout le sous-arbre.</p>}
        </div>

        <Field label="Catégorie">
          <CategorySelect value={g.categoryId} onChange={(categoryId) => set({ categoryId })} />
        </Field>
        <Field label="Couleur">
          <ColorPicker value={g.color} onChange={(color) => set({ color })} palette={PALETTE.slice(0, 8)} />
        </Field>
        {d.identities.length > 0 && (
          <Field label="Renforce mon identité" className="sm:col-span-2">
            <MultiPick items={d.identities} value={g.identityIds ?? []} onChange={(identityIds) => set({ identityIds })} label={(i) => `${i.emoji ?? '✨'} ${i.statement}`} />
          </Field>
        )}
        {g.id && (
          <Field label="Raison de la modification (facultatif)" className="sm:col-span-2" hint="Conservée dans l’historique : utile pour comprendre ton évolution plus tard.">
            <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex. J’ai réalisé que je préférais…" />
          </Field>
        )}
      </div>
    </Modal>
  );
}
