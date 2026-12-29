import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { Modal, Checkbox, Chip, Field } from '@/ui/kit';
import { useLife } from '@/db/hooks';
import { schedule, planDisruptedWeek, type SchedResult } from '@/domain/scheduler';
import { applyDisruptedPlan, applySchedule } from '@/db/actions';
import { fmt, minutesLabel } from '@/lib/util';
import { toast } from '@/lib/events';
import { LEVEL_EMOJI } from '@/domain/constants';

/** Proposition de planification automatique : rien n'est modifié sans validation. */
export function AutoPlanDialog({ onClose }: { onClose: () => void }) {
  const { d } = useLife();
  const [horizon, setHorizon] = useState(14);
  // l'ordre de priorité choisi dans « Mes tâches »
  const priority = useLiveQuery(async () => ((await db.kv.get('taskPriorityOrder'))?.value as string[] | undefined) ?? [], []);
  const res: SchedResult = useMemo(
    () => schedule({ tasks: d.tasks, blocks: d.blocks, settings: { availability: d.settings.availability, loadFactor: d.settings.loadFactor, maxChunkMin: d.settings.maxChunkMin, bufferMin: d.settings.bufferMin }, horizonDays: horizon, priority }),
    [d.tasks, d.blocks, d.settings, horizon, priority],
  );
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const [skipMoves, setSkipMoves] = useState<Set<string>>(new Set());
  const proposals = res.proposals.filter((p) => !skip.has(p.id));
  const moves = res.moves.filter((m) => !skipMoves.has(m.blockId));
  const byDay = new Map<string, typeof res.proposals>();
  for (const p of res.proposals) {
    const k = p.start.slice(0, 10);
    byDay.set(k, [...(byDay.get(k) ?? []), p]);
  }
  return (
    <Modal open wide onClose={onClose} title="🪄 Planification intelligente" footer={
      <>
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" disabled={!proposals.length && !moves.length} onClick={async () => { await applySchedule(proposals, moves); toast(`${proposals.length} bloc(s) ajouté(s) à ton agenda idéal.`, 'good'); onClose(); }}>
          Valider {proposals.length} bloc(s){moves.length ? ` et ${moves.length} déplacement(s)` : ''}
        </button>
      </>
    }>
      <div className="space-y-4">
        <div className="rounded-2xl bg-soft p-3 text-sm">
          Je place tes tâches ouvertes (avec leur durée estimée) dans tes disponibilités, en respectant les événements fixes, les dépendances et les échéances,
          et en ne remplissant que <b>{Math.round(d.settings.loadFactor * 100)} %</b> de ton temps (marge pour les imprévus, la fatigue et les trajets).
          Les tâches avec une échéance sont réparties sur plusieurs jours plutôt qu’entassées la veille.
        </div>
        <Field label={`Horizon : ${horizon} jours`}>
          <input type="range" min={3} max={42} value={horizon} onChange={(e) => setHorizon(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
        </Field>
        {res.unplaceable.length > 0 && (
          <div className="space-y-1 rounded-2xl border-2 border-warn/40 bg-warn/10 p-3 text-sm">
            <div className="t-name font-black text-warn">⚠️ Conflits détectés</div>
            {res.unplaceable.map((u) => <div key={u.taskId}>« {u.title} » — il manque {minutesLabel(u.missingMin)} : {u.reason}</div>)}
            <div className="text-xs text-muted">Pistes : allonger l’horizon, augmenter le taux de remplissage, réduire l’estimation, ou utiliser une version minimale.</div>
          </div>
        )}
        {res.moves.length > 0 && (
          <div className="space-y-2">
            <div className="label">Blocs déplaçables pour tenir les échéances (à confirmer)</div>
            {res.moves.map((m) => (
              <label key={m.blockId} className="flex items-center gap-3 rounded-xl bg-soft p-2 text-sm">
                <Checkbox checked={!skipMoves.has(m.blockId)} onChange={() => setSkipMoves((s) => { const n = new Set(s); if (n.has(m.blockId)) n.delete(m.blockId); else n.add(m.blockId); return n; })} />
                <span className="flex-1"><b>{m.title}</b> : {fmt(m.fromStart, 'EEE d HH:mm')} → {fmt(m.start, 'EEE d HH:mm')} <span className="text-muted">({m.reason})</span></span>
              </label>
            ))}
          </div>
        )}
        {res.proposals.length === 0 && !res.unplaceable.length && <p className="text-sm text-muted">Tout est déjà planifié — ou aucune tâche ouverte n’a besoin d’un créneau. 🎉</p>}
        <div className="space-y-3">
          {[...byDay.entries()].map(([day, list]) => {
            const load = res.dayLoad.find((x) => x.day === day);
            return (
              <div key={day}>
                <div className="mb-1 flex items-center justify-between text-sm">
                  <span className="t-name font-black capitalize">{fmt(day, 'EEEE d MMMM')}</span>
                  {load && <span className="text-xs text-muted">{minutesLabel(load.plannedMin)} / {minutesLabel(load.capacityMin)} max</span>}
                </div>
                {list.map((p) => (
                  <label key={p.id} className="flex items-center gap-3 rounded-xl px-2 py-1.5 text-sm hover:bg-soft">
                    <Checkbox checked={!skip.has(p.id)} onChange={() => setSkip((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })} />
                    <span className="w-24 font-mono text-xs font-bold text-muted">{fmt(p.start, 'HH:mm')}–{fmt(p.end, 'HH:mm')}</span>
                    <span className="flex-1 font-semibold">{p.title}</span>
                    <span className="hidden text-xs text-muted sm:inline">{p.reason}</span>
                  </label>
                ))}
              </div>
            );
          })}
        </div>
      </div>
    </Modal>
  );
}

/** Mode « Semaine imprévue » : on protège l'essentiel, sans culpabilité. */
export function DisruptedDialog({ weekStart, onClose }: { weekStart: Date; onClose: () => void }) {
  const { d } = useLife();
  const plan = useMemo(() => planDisruptedWeek(d.tasks, d.habits, weekStart), [d.tasks, d.habits, weekStart]);
  const groups = [
    { key: 'keep', title: '🛡️ Indispensable — on garde', color: '#7c5cff' },
    { key: 'reduce', title: '⚡ Version minimale', color: '#f59e0b' },
    { key: 'postpone', title: '📦 Reporté à la semaine suivante', color: '#14b8a6' },
  ] as const;
  return (
    <Modal open wide onClose={onClose} title="🌧️ Semaine imprévue" footer={
      <>
        <button className="btn-soft" onClick={onClose}>Annuler</button>
        <button className="btn-primary" onClick={async () => { await applyDisruptedPlan(plan, weekStart); onClose(); }}>Appliquer ce plan de reprise</button>
      </>
    }>
      <div className="space-y-4">
        <p className="rounded-2xl bg-soft p-3 text-sm">
          Les semaines ne se passent pas toujours comme prévu, et ce n’est pas un échec. Voici une version allégée : l’essentiel est protégé,
          le reste est réduit ou reporté. Cela libère environ <b>{minutesLabel(plan.freedMin)}</b>. Les événements Google ne sont jamais modifiés.
        </p>
        {groups.map((g) => {
          const items = plan.items.filter((i) => i.action === g.key);
          if (!items.length) return null;
          return (
            <div key={g.key}>
              <div className="t-name mb-1 font-black" style={{ color: g.color }}>{g.title} ({items.length})</div>
              {items.map((i) => (
                <div key={i.task.id} className="flex flex-wrap items-center gap-2 rounded-xl px-2 py-1.5 text-sm">
                  <span className="font-semibold">{i.task.title}</span>
                  <span className="text-xs text-muted">{i.reason}</span>
                  {i.newDate && <Chip color="#14b8a6">→ {fmt(i.newDate, 'EEE d MMM')}</Chip>}
                </div>
              ))}
            </div>
          );
        })}
        {!plan.items.length && <p className="text-sm text-muted">Aucune tâche planifiée cette semaine : rien à alléger. Prends soin de toi. 💜</p>}
        {plan.essentialHabits.length > 0 && (
          <div>
            <div className="t-name mb-1 font-black text-good">🌱 Habitudes essentielles préservées</div>
            <div className="flex flex-wrap gap-2">
              {plan.essentialHabits.map((h) => <Chip key={h.id} color="#22c55e">{h.emoji ?? LEVEL_EMOJI.day} {h.title}{h.minimalVersion ? ` (min. ${h.minimalVersion})` : ''}</Chip>)}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
