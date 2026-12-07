import type { Task } from '@/db/types';
import { Modal } from '@/ui/kit';
import { useLife } from '@/db/hooks';
import { ancestors } from '@/domain/tree';
import { WHY_QUESTIONS, AFFIRMATIONS } from '@/domain/constants';
import { useUI } from './UIProvider';
import { useFileUrl } from '@/db/hooks';
import { seeded, pick, dayKey } from '@/lib/util';

function WhyImage({ id }: { id: string }) {
  const url = useFileUrl(id);
  if (!url) return null;
  return <img src={url} alt="" className="h-40 w-full rounded-2xl object-cover" />;
}

/**
 * « J'ai du mal à commencer » : affiche, sans être intrusif, les motivations
 * des objectifs auxquels la tâche contribue, et propose de démarrer petit.
 */
export default function WhyNudge({ task, onClose }: { task: Task | null; onClose: () => void }) {
  const { graph } = useLife();
  const ui = useUI();
  if (!task) return null;
  const chain = ancestors(graph, task.goalId);
  const withWhy = chain.filter((g) => g.why && Object.values(g.why).some((v) => v?.trim()));
  const answers = withWhy.flatMap((g) => WHY_QUESTIONS.filter((q) => g.why?.[q.key]?.trim()).map((q) => ({ g, q: q.q, a: g.why![q.key] })));
  const quote = withWhy.find((g) => g.whyQuote)?.whyQuote;
  const image = withWhy.flatMap((g) => g.whyFileIds ?? [])[0];
  const affirmation = pick(AFFIRMATIONS, seeded(dayKey() + task.id));
  return (
    <Modal open onClose={onClose} title="💡 Un petit coup de pouce">
      <div className="space-y-4">
        {image && <WhyImage id={image} />}
        {answers.length > 0 ? (
          <div className="space-y-3">
            {answers.slice(0, 3).map((x, i) => (
              <div key={i} className="rounded-2xl bg-soft p-3">
                <div className="text-xs font-bold text-muted">{x.q} — <span className="text-accent">{x.g.title}</span></div>
                <div className="mt-1 font-semibold">« {x.a} »</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl bg-soft p-4 text-sm">
            <div className="font-bold">{affirmation}</div>
            {chain.length > 0 && <div className="mt-2 text-muted">Astuce : remplis « Mon pourquoi » de l’objectif « {chain[chain.length - 1].title} » pour retrouver ici tes propres mots.</div>}
          </div>
        )}
        {quote && <blockquote className="border-l-4 border-accent pl-3 italic">{quote}</blockquote>}
        <div className="rounded-2xl border-2 border-dashed border-line p-3 text-sm">
          <b>La règle des 5 minutes :</b> engage-toi seulement à commencer. Tu as le droit d’arrêter après 5 minutes.
          {task.minimalVersion && <div className="mt-1">Version minimale : <b>{task.minimalVersion}</b></div>}
        </div>
        <button className="btn-primary w-full" onClick={() => { ui.start({ taskId: task.id, goalId: task.goalId ?? undefined }); onClose(); }}>
          ▶ Je commence, juste 5 minutes
        </button>
      </div>
    </Modal>
  );
}
