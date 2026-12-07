/**
 * Boîtes de dialogue intégrées à l'application (remplacent confirm()/prompt() du navigateur,
 * qui sont bloqués dans un artefact claude.ai et peu agréables sur iPhone).
 */
export interface DialogButton<T> {
  label: string;
  value: T;
  tone?: 'primary' | 'danger' | 'soft';
}
export interface DialogRequest<T = unknown> {
  title?: string;
  message: string;
  buttons: DialogButton<T>[];
  /** Mot à taper pour activer le bouton principal (confirmation forte). */
  typed?: string;
  resolve: (v: T | null) => void;
}

type Listener = (r: DialogRequest) => void;
let listener: Listener | null = null;

export function onDialog(l: Listener) {
  listener = l;
  return () => {
    if (listener === l) listener = null;
  };
}

export function choose<T>(req: Omit<DialogRequest<T>, 'resolve'>): Promise<T | null> {
  return new Promise((resolve) => {
    if (!listener) return resolve(null);
    listener({ ...(req as Omit<DialogRequest, 'resolve'>), resolve: resolve as (v: unknown) => void });
  });
}

/** Demande une confirmation. Résout `true` uniquement si la personne valide. */
export async function ask(message: string, opts: { title?: string; ok?: string; cancel?: string; danger?: boolean; typed?: string } = {}): Promise<boolean> {
  const r = await choose<boolean>({
    title: opts.title,
    message,
    typed: opts.typed,
    buttons: [
      { label: opts.cancel ?? 'Annuler', value: false, tone: 'soft' },
      { label: opts.ok ?? (opts.danger ? 'Supprimer' : 'Confirmer'), value: true, tone: opts.danger ? 'danger' : 'primary' },
    ],
  });
  return r === true;
}
