/**
 * Synchronisation Google Agenda (navigateur uniquement, sans serveur).
 *
 * Fonctionnement :
 *  - OAuth 2.0 via Google Identity Services (flux "token" : jeton d'accès de courte durée, jamais de mot de passe stocké).
 *  - Lecture des agendas et événements (scope calendar.readonly + calendar.events pour écrire les blocs).
 *  - Les événements Google deviennent des blocs FIXES de l'agenda idéal (respectés par la planification).
 *  - L'écriture vers Google n'a lieu que sur action explicite (bouton « Envoyer vers Google »).
 *
 * Prérequis : un "Client ID" OAuth de type « Application Web » créé dans Google Cloud Console,
 * avec l'origine de l'application déclarée (voir docs/INTEGRATIONS.md).
 */
import { db } from '@/db/db';
import type { PlanBlock } from '@/db/types';
import { nowIso, uid } from './util';
import { getSettings } from '@/db/actions';

const SCOPES = 'https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/calendar.events';
const API = 'https://www.googleapis.com/calendar/v3';

interface TokenClient {
  requestAccessToken: (o?: { prompt?: string }) => void;
}
interface GIS {
  accounts: { oauth2: { initTokenClient: (o: { client_id: string; scope: string; callback: (r: { access_token?: string; expires_in?: number; error?: string }) => void }) => TokenClient; revoke: (t: string, cb: () => void) => void } };
}
declare global {
  interface Window {
    google?: GIS;
  }
}

let token: { value: string; exp: number } | null = (() => {
  try {
    const t = JSON.parse(sessionStorage.getItem('gtoken') ?? 'null');
    return t && t.exp > Date.now() ? t : null;
  } catch {
    return null;
  }
})();

export const googleReady = () => !!token && token.exp > Date.now();

function loadScript(): Promise<void> {
  if (window.google?.accounts) return Promise.resolve();
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => res();
    s.onerror = () => rej(new Error('Impossible de charger Google Identity Services (connexion internet ?)'));
    document.head.appendChild(s);
  });
}

export async function connectGoogle(clientId: string): Promise<void> {
  if (!clientId) throw new Error('Renseigne ton Client ID Google dans Réglages › Intégrations.');
  await loadScript();
  await new Promise<void>((res, rej) => {
    const client = window.google!.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPES,
      callback: (r) => {
        if (r.error || !r.access_token) return rej(new Error(r.error ?? 'Autorisation refusée'));
        token = { value: r.access_token, exp: Date.now() + (r.expires_in ?? 3600) * 1000 - 60000 };
        sessionStorage.setItem('gtoken', JSON.stringify(token));
        res();
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export function disconnectGoogle() {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
  sessionStorage.removeItem('gtoken');
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  if (!googleReady()) throw new Error('Connexion Google expirée : reconnecte-toi.');
  const r = await fetch(API + path, { ...init, headers: { Authorization: `Bearer ${token!.value}`, 'Content-Type': 'application/json', ...(init?.headers ?? {}) } });
  if (r.status === 204) return undefined as T;
  if (!r.ok) throw new Error(`Google Agenda : erreur ${r.status}`);
  return r.json();
}

export interface GCalendar {
  id: string;
  summary: string;
  backgroundColor?: string;
  primary?: boolean;
  accessRole: string;
}

export async function listCalendars(): Promise<GCalendar[]> {
  const r = await api<{ items: GCalendar[] }>('/users/me/calendarList');
  return r.items;
}

interface GEvent {
  id: string;
  summary?: string;
  status?: string;
  colorId?: string;
  start: { dateTime?: string; date?: string };
  end: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
}

// Palette standard des couleurs d'événements Google (colorId → couleur)
const EVENT_COLORS: Record<string, string> = {
  '1': '#7986cb', '2': '#33b679', '3': '#8e24aa', '4': '#e67c73', '5': '#f6bf26', '6': '#f4511e', '7': '#039be5', '8': '#616161', '9': '#3f51b5', '10': '#0b8043', '11': '#d50000',
};

/**
 * Importe les événements des agendas choisis sur une période.
 * Remplace les blocs Google existants de la période (les blocs locaux ne sont jamais touchés).
 */
export async function syncFromGoogle(from: Date, to: Date): Promise<number> {
  const settings = await getSettings();
  const cals = await listCalendars();
  const chosen = settings.google.calendarIds.length ? cals.filter((c) => settings.google.calendarIds.includes(c.id)) : cals.filter((c) => c.primary);
  const fresh: PlanBlock[] = [];
  for (const cal of chosen) {
    let pageToken = '';
    do {
      const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
      if (pageToken) q.set('pageToken', pageToken);
      const r = await api<{ items: GEvent[]; nextPageToken?: string }>(`/calendars/${encodeURIComponent(cal.id)}/events?${q}`);
      for (const e of r.items) {
        if (e.status === 'cancelled' || !e.start.dateTime || !e.end.dateTime) continue; // on ignore les journées entières
        if (e.extendedProperties?.private?.lifeosBlockId) continue; // bloc créé par Life OS : déjà présent localement
        fresh.push({
          id: uid(), start: new Date(e.start.dateTime).toISOString(), end: new Date(e.end.dateTime).toISOString(), title: e.summary ?? '(sans titre)', fixed: true,
          source: 'google', externalId: e.id, calendarId: cal.id, color: (e.colorId && EVENT_COLORS[e.colorId]) || cal.backgroundColor, createdAt: nowIso(),
        });
      }
      pageToken = r.nextPageToken ?? '';
    } while (pageToken);
  }
  await db.transaction('rw', db.blocks, async () => {
    await db.blocks.filter((b) => b.source === 'google' && new Date(b.start) >= from && new Date(b.start) <= to).delete();
    await db.blocks.bulkAdd(fresh);
  });
  return fresh.length;
}

/** Envoie (ou met à jour) un bloc local vers l'agenda d'écriture choisi. */
export async function pushBlockToGoogle(b: PlanBlock) {
  const settings = await getSettings();
  const cal = b.calendarId ?? settings.google.writeCalendarId ?? 'primary';
  const body = JSON.stringify({ summary: b.title, start: { dateTime: b.start }, end: { dateTime: b.end }, extendedProperties: { private: { lifeosBlockId: b.id } } });
  if (b.externalId) {
    await api(`/calendars/${encodeURIComponent(cal)}/events/${b.externalId}`, { method: 'PATCH', body });
  } else {
    const r = await api<GEvent>(`/calendars/${encodeURIComponent(cal)}/events`, { method: 'POST', body });
    await db.blocks.update(b.id, { externalId: r.id, calendarId: cal });
  }
}

export async function deleteGoogleEvent(b: Pick<PlanBlock, 'externalId' | 'calendarId'>) {
  if (!b.externalId) return;
  await api(`/calendars/${encodeURIComponent(b.calendarId ?? 'primary')}/events/${b.externalId}`, { method: 'DELETE' });
}
