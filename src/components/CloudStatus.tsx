import { useEffect, useState } from 'react';
import { syncNow, retryCloud, getCloudStatus, onCloudStatus, type CloudStatus } from '@/lib/cloud';
import { expectsHost, hosted } from '@/lib/host';
import { fmt } from '@/lib/util';

export function useCloudStatus(): CloudStatus {
  const [s, setS] = useState(getCloudStatus());
  useEffect(() => onCloudStatus(setS), []);
  return s;
}

export const TABLE_FR: Record<string, string> = {
  tasks: 'tâches', blocks: 'agenda', sessions: 'temps réel', goals: 'objectifs', categories: 'catégories', kv: 'réglages',
  habits: 'habitudes', habitLogs: 'habitudes', contributions: 'finances', projects: 'projets', journal: 'journal',
};

/** Bandeau affiché seulement si les données risquent d'être perdues (ou pas encore toutes là). */
export function MemoryWarning() {
  const s = useCloudStatus();
  if (s.pending?.length) {
    const names = [...new Set(s.pending.map((t) => TABLE_FR[t]).filter(Boolean))];
    return (
      <div className="mb-4 flex items-center gap-3 rounded-2xl bg-accent/10 p-3 text-sm font-semibold">
        <span className="flex-1">Je récupère encore {names.length ? `tes ${names.join(', ')}` : 'une partie de tes données'} depuis ta sauvegarde : rien n’est perdu, ça va apparaître tout seul.</span>
        <button className="btn-soft btn-sm" onClick={() => void retryCloud()}>Réessayer</button>
      </div>
    );
  }
  if ((hosted() || expectsHost) && s.mode !== 'on' && s.mode !== 'connecting') {
    return (
      <div className="mb-4 flex items-center gap-3 rounded-2xl bg-warn/15 p-3 text-sm font-semibold">
        <span className="flex-1">Ta sauvegarde en ligne n’est pas branchée sur cette page : ce que tu vois n’est peut-être pas complet. Rien n’est perdu, tout est en ligne.</span>
        <button className="btn-soft btn-sm" onClick={() => void retryCloud()}>Réessayer</button>
      </div>
    );
  }
  if (!s.memoryOnly || s.mode === 'on' || s.mode === 'connecting') return null;
  return (
    <div className="mb-4 rounded-2xl bg-warn/15 p-3 text-sm font-semibold">
      ⚠️ Ce navigateur bloque le stockage local ici et la sauvegarde en ligne n’est pas active : tes saisies seront perdues à la fermeture.
      {s.error ? ` (${s.error})` : ''} Fais une sauvegarde dans Réglages › Mes données.
    </div>
  );
}

export function CloudPanel() {
  const s = useCloudStatus();
  const label: Record<CloudStatus['mode'], string> = {
    off: 'Non active (version hors claude.ai : données uniquement sur cet appareil)',
    connecting: 'Connexion…',
    on: s.saving ? 'Enregistrement…' : 'Active ✓',
    unavailable: 'Indisponible',
    error: 'Problème',
  };
  return (
    <div className="space-y-2 rounded-2xl bg-soft p-3 text-sm">
      <div className="font-bold">Sauvegarde en ligne (claude.ai) : {label[s.mode]}</div>
      {s.mode === 'on' && (
        <p className="text-muted">
          Tes données sont copiées dans ton espace privé de l’artefact : tu les retrouves sur tous tes appareils connectés à ton compte claude.ai. Personne d’autre n’y a accès, même si tu partages le lien.
          {s.lastSync && ` Dernière synchronisation : ${fmt(s.lastSync, 'd MMM HH:mm')}.`}
        </p>
      )}
      {s.error && <p className="font-semibold text-bad">{s.error}</p>}
      {s.memoryOnly && <p className="text-muted">Stockage local du navigateur indisponible dans ce cadre : la sauvegarde en ligne est la seule copie.</p>}
      {(s.mode === 'on' || s.mode === 'error') && (
        <button className="btn-soft btn-sm" onClick={() => void syncNow()} disabled={s.saving}>
          Synchroniser maintenant
        </button>
      )}
    </div>
  );
}
