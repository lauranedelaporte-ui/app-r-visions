import { useState } from 'react';
import { saveSettings } from '@/db/actions';
import { seedExample } from '@/db/seed';
import { Field } from '@/ui/kit';
import { embedded } from '@/lib/host';

export default function Onboarding() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const finish = async (example: boolean) => {
    setBusy(true);
    if (example) await seedExample();
    await saveSettings({ name: name.trim(), onboarded: true });
  };
  return (
    <div className="grid min-h-full place-items-center bg-gradient-to-br from-accent/20 via-bg to-accent/10 p-5">
      <div className="anim-pop w-full max-w-md rounded-[2rem] bg-surface p-7 text-center shadow-2xl">
        {step === 0 && (
          <div className="space-y-5">
            <img src="./icon.svg" alt="" className="mx-auto h-20 w-20" />
            <div>
              <h1 className="t-title text-3xl font-black">Life OS</h1>
              <p className="mt-2 text-muted">« Chaque petite action contribue à construire la personne que je souhaite devenir. »</p>
            </div>
            <ul className="space-y-2 text-left text-sm">
              <li>🪆 De ta vision à 10 ans jusqu’à la tâche du jour</li>
              <li>🗓️ Agenda idéal et agenda réel, côte à côte</li>
              <li>⏱️ Un chronomètre relié à tes objectifs</li>
              <li>🏆 XP, niveaux, badges… et le droit au repos</li>
              <li>🔒 {embedded ? 'Tes données restent dans ton espace privé claude.ai' : 'Tes données restent sur ton appareil'}</li>
            </ul>
            <button className="btn-primary w-full py-3.5 text-base" onClick={() => setStep(1)}>Commencer</button>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-5 text-left">
            <h2 className="t-title text-center text-2xl font-black">Comment t’appelles-tu ?</h2>
            <Field label="Prénom">
              <input autoFocus className="input text-lg" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setStep(2)} />
            </Field>
            <button className="btn-primary w-full" onClick={() => setStep(2)}>Continuer</button>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-4">
            <h2 className="t-title text-2xl font-black">Comment veux-tu démarrer{name ? `, ${name}` : ''} ?</h2>
            <button disabled={busy} className="block w-full rounded-3xl border-2 border-line p-4 text-left transition hover:border-accent" onClick={() => finish(true)}>
              <div className="t-name font-black">✨ Avec un exemple complet</div>
              <div className="text-sm text-muted">L’arborescence « BTS immobilier », un objectif de patrimoine, des habitudes et quelques jours d’historique pour tout explorer. Supprimable en un clic dans les réglages.</div>
            </button>
            <button disabled={busy} className="block w-full rounded-3xl border-2 border-line p-4 text-left transition hover:border-accent" onClick={() => finish(false)}>
              <div className="t-name font-black">🌱 Partir de zéro</div>
              <div className="text-sm text-muted">Une page blanche : tu construis ton système à ton rythme.</div>
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
