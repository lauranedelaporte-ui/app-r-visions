import { format, parseISO } from 'date-fns';
import { fr } from 'date-fns/locale';

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export const nowIso = () => new Date().toISOString();

/** Clé jour locale yyyy-MM-dd */
export function dayKey(d: Date | string = new Date()): string {
  const date = typeof d === 'string' ? parseISO(d) : d;
  return format(date, 'yyyy-MM-dd');
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function fmt(d: Date | string, pattern: string): string {
  const date = typeof d === 'string' ? (d.length === 10 ? parseDay(d) : parseISO(d)) : d;
  return format(date, pattern, { locale: fr });
}

export function clamp(n: number, min = 0, max = 1) {
  return Math.min(max, Math.max(min, n));
}

export function pct(ratio: number, digits = 0): string {
  const v = ratio * 100;
  return `${v.toFixed(digits).replace('.', ',')} %`;
}

export function minutesLabel(min: number): string {
  const m = Math.round(min);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${String(r).padStart(2, '0')}` : `${h} h`;
}

export function durationClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function euros(n: number): string {
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n);
}

export function num(n: number, digits = 0): string {
  return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: digits }).format(n);
}

export function sum<T>(arr: T[], fn: (x: T) => number): number {
  let s = 0;
  for (const x of arr) s += fn(x);
  return s;
}

export function groupBy<T, K extends string | number>(arr: T[], fn: (x: T) => K): Record<K, T[]> {
  const out = {} as Record<K, T[]>;
  for (const x of arr) {
    const k = fn(x);
    (out[k] ||= []).push(x);
  }
  return out;
}

/** Générateur pseudo-aléatoire déterministe (missions / questions du jour). */
export function seeded(seedStr: string) {
  let h = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pick<T>(arr: T[], rnd: () => number): T {
  return arr[Math.floor(rnd() * arr.length)];
}

/**
 * Enregistre un fichier généré. Dans un artefact claude.ai, le cadre bloque les téléchargements
 * directs : on passe par la capacité `downloads` (la personne confirme l'enregistrement).
 */
export async function downloadFile(name: string, content: string | Blob, mime = 'text/plain'): Promise<boolean> {
  const blob = typeof content === 'string' ? new Blob([content], { type: mime }) : content;
  const { capability, embedded } = await import('./host');
  const dl = await capability<import('./host').Downloads>('downloads');
  if (dl) {
    try {
      await dl.save({ filename: name, data: blob });
      return true;
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code === 'declined') return false;
      const { toast } = await import('./events');
      toast(code === 'rate_limited' ? 'Un enregistrement est déjà en attente de confirmation.' : `Enregistrement impossible ici (${code ?? 'erreur'}). Utilise « Copier » à la place.`, 'warn');
      return false;
    }
  }
  if (embedded) {
    const { toast } = await import('./events');
    toast('Le téléchargement n’est pas disponible dans cet affichage. Ouvre l’artefact dans claude.ai.', 'warn');
    return false;
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return true;
}

/**
 * Accès sûr à localStorage / sessionStorage : dans un cadre isolé (artefact), y toucher peut lever
 * une exception. On retombe alors sur une simple mémoire de session.
 */
function safeStore(kind: 'localStorage' | 'sessionStorage') {
  const mem = new Map<string, string>();
  const real = (): Storage | null => {
    try {
      return window[kind];
    } catch {
      return null;
    }
  };
  return {
    get(k: string): string | null {
      try {
        return real()?.getItem(k) ?? mem.get(k) ?? null;
      } catch {
        return mem.get(k) ?? null;
      }
    },
    set(k: string, v: string) {
      mem.set(k, v);
      try {
        real()?.setItem(k, v);
      } catch {
        /* mémoire seulement */
      }
    },
    remove(k: string) {
      mem.delete(k);
      try {
        real()?.removeItem(k);
      } catch {
        /* ignoré */
      }
    },
    clear() {
      mem.clear();
      try {
        real()?.clear();
      } catch {
        /* ignoré */
      }
    },
  };
}
export const local = safeStore('localStorage');
export const session = safeStore('sessionStorage');
