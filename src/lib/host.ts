/**
 * Pont avec claude.ai quand l'application tourne comme « artefact ».
 *
 * Dans un artefact, la page est servie dans un cadre isolé et `window.claude.use(nom)` donne accès
 * à des capacités fournies par claude.ai, toujours au nom de la personne qui regarde la page :
 *  - `sample`    : poser une question à Claude avec son propre compte (aucune clé API) ;
 *  - `db`        : stockage en ligne privé (sous-arbre personnel, synchronisé entre appareils) ;
 *  - `user`      : identifiant opaque de la personne connectée ;
 *  - `mcp`       : ses connecteurs claude.ai (ici Google Agenda), sans jeton exposé ;
 *  - `downloads` : enregistrer un fichier généré (le cadre bloque les téléchargements directs).
 *
 * Hors artefact (site hébergé, développement), `window.claude` n'existe pas : toutes les fonctions
 * renvoient `null` et l'application garde son fonctionnement autonome (IndexedDB, clé API, OAuth Google).
 */
import { useEffect, useState } from 'react';

type Use = (name: string) => Promise<unknown>;

function claudeUse(): Use | null {
  const c = (window as unknown as { claude?: { use?: Use } }).claude;
  return c && typeof c.use === 'function' ? c.use.bind(c) : null;
}

/** La page est-elle affichée dans un cadre (artefact claude.ai) ? */
export const embedded: boolean = (() => {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
})();

/** Vrai quand claude.ai fournit ses capacités à cette page. */
export const hosted = (): boolean => claudeUse() !== null;

/** Version construite pour claude.ai : sans `window.claude`, c'est un branchement en retard, pas un site autonome. */
export const expectsHost: boolean = typeof __ARTIFACT__ !== 'undefined' && __ARTIFACT__;

/** Attend que claude.ai branche la page. Sans limite si `ms` est absent. */
export async function waitForHost(ms = Infinity): Promise<boolean> {
  const end = Date.now() + ms;
  while (!hosted()) {
    if (Date.now() >= end) return false;
    await new Promise((r) => setTimeout(r, 250));
  }
  return true;
}

const cache = new Map<string, Promise<unknown>>();

/** Résout une capacité claude.ai, ou `null` si elle n'est pas disponible ici. */
export function capability<T>(name: string): Promise<T | null> {
  let p = cache.get(name);
  if (!p) {
    const use = claudeUse();
    p = use
      ? Promise.race([
          use(name).catch(() => null),
          new Promise((r) => setTimeout(() => r(null), 12000)),
        ])
      : Promise.resolve(null);
    if (use) cache.set(name, p);
  }
  return p as Promise<T | null>;
}

const rawCache = new Map<string, Promise<unknown>>();
/** Même chose sans limite de temps : claude.ai met parfois plus d'une minute à répondre. */
export function capabilityRaw<T>(name: string, fresh = false): Promise<T | null> {
  let p = fresh ? undefined : rawCache.get(name);
  if (!p) {
    const use = claudeUse();
    p = use ? use(name).catch(() => null) : Promise.resolve(null);
    if (use) rawCache.set(name, p);
  }
  return p as Promise<T | null>;
}

/** Hook : `undefined` pendant la résolution, puis l'objet de la capacité ou `null`. */
export function useCapability<T>(name: string): T | null | undefined {
  const [v, setV] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // `() => x` : une capacité peut être une fonction (sample), que React prendrait pour une mise à jour
    capability<T>(name).then((x) => alive && setV(() => x));
    return () => {
      alive = false;
    };
  }, [name]);
  return v;
}

// ---- Types minimaux des capacités utilisées ----

export interface SampleError {
  code: string;
  message: string;
  text?: string;
  reason?: string;
}
export type SampleFn = ((
  input: string | { role: 'user' | 'assistant'; content: string }[],
  opts?: { onText?: (u: { text: string; delta: string }) => void; signal?: AbortSignal; modelTier?: 'quick' | 'default' | 'complex'; cache?: boolean },
) => Promise<{ text: string; truncated: boolean }>) & {
  json: <T>(input: string, opts?: { modelTier?: 'quick' | 'default' | 'complex'; signal?: AbortSignal; cache?: boolean }) => Promise<T>;
};

export interface McpError {
  code: string;
  message: string;
  retryable?: boolean;
}
export interface Mcp {
  callTool: (server: string, tool: string, input?: unknown, options?: { cache?: false | { staleTime?: number; gcTime?: number; refresh?: boolean } }) => Promise<{ payload?: unknown }>;
}

export interface Downloads {
  save: (r: { filename: string; data: string | Blob }) => Promise<{ status: string }>;
}

export interface HostUser {
  id: () => Promise<string | null>;
  isOwner: () => Promise<boolean>;
}

export interface DocSnap {
  id: string;
  exists: boolean;
  data(): Record<string, unknown> | undefined;
  metadata: { fromCache: boolean; hasPendingWrites: boolean };
}
export interface DocRef {
  id: string;
  path: string;
  get(): Promise<DocSnap>;
  set(data: Record<string, unknown>): Promise<void>;
  delete(): Promise<void>;
  onSnapshot(next: (s: DocSnap) => void, error?: (e: { code: string; message: string }) => void): () => void;
}
export interface HostDB {
  doc(path: string): DocRef;
}

/** Message lisible pour une erreur de connecteur claude.ai. */
export function mcpErrorText(e: unknown, server = 'Google Agenda'): string {
  const code = (e as McpError)?.code;
  switch (code) {
    case 'needs_reauth':
      return `Reconnecte ${server} dans claude.ai › Paramètres › Connecteurs.`;
    case 'server_not_connected':
    case 'server_not_found':
      return `Ajoute le connecteur ${server} dans claude.ai › Paramètres › Connecteurs.`;
    case 'selection_required':
      return `Plusieurs connecteurs ${server} : choisis-en un dans la fenêtre proposée par claude.ai.`;
    case 'not_in_manifest':
    case 'approval_required':
    case 'consent_required':
      return `L’accès à ${server} n’a pas été autorisé pour Life OS. Réessaie et accepte la demande de claude.ai.`;
    case 'blocked_by_policy':
      return `Ton organisation bloque l’accès à ${server}.`;
    case 'server_unavailable':
    case 'rate_limited':
      return `${server} ne répond pas pour le moment. Réessaie dans un instant.`;
    case 'tool_error':
      return `${server} a refusé l’opération : ${(e as McpError).message}`;
    case 'not_granted':
    case 'capability_disabled':
    case 'capability_removed':
      return `Les connecteurs ne sont pas disponibles dans cet affichage.`;
    default:
      return `${server} : ${(e as McpError)?.message ?? String(e)}`;
  }
}
