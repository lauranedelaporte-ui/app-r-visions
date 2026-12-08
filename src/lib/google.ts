/**
 * Synchronisation Google Agenda (navigateur uniquement, sans serveur).
 *
 * Fonctionnement :
 *  - OAuth 2.0 via Google Identity Services (flux "token" : jeton d'accès de courte durée, jamais de mot de passe stocké).
 *  - Lecture des agendas et événements (scope calendar.readonly + calendar.events pour écrire les blocs).
 *  - Les événements Google deviennent des blocs FIXES de l'agenda idéal (respectés par la planification).
 *  - L'écriture vers Google n'a lieu que sur action explicite (bouton « Envoyer vers Google »).
 *
 * Deux façons de se connecter :
 *  - Artefact claude.ai : via le connecteur « Google Calendar » de la personne (capacité `mcp`).
 *    Aucun Client ID, aucun jeton manipulé par l'app : claude.ai demande l'autorisation.
 *  - Site hébergé : un "Client ID" OAuth de type « Application Web » créé dans Google Cloud Console,
 *    avec l'origine de l'application déclarée (voir docs/INTEGRATIONS.md).
 */
import { db } from '@/db/db';
import type { PlanBlock } from '@/db/types';
import { nowIso, session, uid } from './util';
import { getSettings } from '@/db/actions';
import { capability, mcpErrorText, type Mcp } from './host';
import { format } from 'date-fns';

/** Nom d'affichage du connecteur claude.ai utilisé dans un artefact. */
export const GOOGLE_CONNECTOR = 'Google Calendar';
let connector: Mcp | null = null;
/** Résolu au chargement : le connecteur claude.ai est-il utilisable ici ? */
export const connectorReady: Promise<boolean> = capability<Mcp>('mcp').then((m) => {
  connector = m;
  return !!m;
});
export const usingConnector = () => !!connector;

async function call<T>(tool: string, input: Record<string, unknown>): Promise<T> {
  try {
    const r = await connector!.callTool(GOOGLE_CONNECTOR, tool, input, { cache: false });
    return r.payload as T;
  } catch (e) {
    throw new Error(mcpErrorText(e));
  }
}
/** Heure locale sans décalage, format attendu par le connecteur. */
const localIso = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm:ss");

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
    const t = JSON.parse(session.get('gtoken') ?? 'null');
    return t && t.exp > Date.now() ? t : null;
  } catch {
    return null;
  }
})();

export const googleReady = () => !!connector || (!!token && token.exp > Date.now());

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
        session.set('gtoken', JSON.stringify(token));
        res();
      },
    });
    client.requestAccessToken({ prompt: '' });
  });
}

export function disconnectGoogle() {
  if (token && window.google) window.google.accounts.oauth2.revoke(token.value, () => {});
  token = null;
  session.remove('gtoken');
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
  if (connector) {
    const out: GCalendar[] = [];
    let pageToken = '';
    do {
      const r = await call<{ calendars?: (Partial<GCalendar> & { id: string })[]; nextPageToken?: string }>('list_calendars', pageToken ? { pageSize: 250, pageToken } : { pageSize: 250 });
      for (const c of r?.calendars ?? []) out.push({ id: c.id, summary: c.summary ?? c.id, backgroundColor: c.backgroundColor, primary: c.primary, accessRole: c.accessRole ?? 'owner' });
      pageToken = r?.nextPageToken ?? '';
    } while (pageToken);
    return out;
  }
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
  let chosen = settings.google.calendarIds.length ? cals.filter((c) => settings.google.calendarIds.includes(c.id)) : cals.filter((c) => c.primary);
  // Via le connecteur, l'agenda principal n'est pas toujours signalé : « primary » le désigne.
  if (!chosen.length && connector && !settings.google.calendarIds.length) chosen = [{ id: 'primary', summary: 'Agenda principal', accessRole: 'owner' }];
  const all = await db.blocks.toArray();
  const mine = new Set(all.filter((b) => b.source !== 'google' && b.externalId).map((b) => b.externalId));
  const inRange = (b: PlanBlock) => b.source === 'google' && new Date(b.start) >= from && new Date(b.start) <= to;
  // On garde l'identifiant des événements déjà connus : les cases « fait » et les liens restent stables.
  const known = new Map(all.filter(inRange).map((b) => [`${b.calendarId}|${b.externalId}`, b]));
  const fresh: PlanBlock[] = [];
  for (const cal of chosen) {
    let pageToken = '';
    do {
      let r: { items: GEvent[]; nextPageToken?: string };
      if (connector) {
        const p = await call<{ events?: GEvent[]; nextPageToken?: string }>('list_events', {
          ...(cal.id === 'primary' ? {} : { calendarId: cal.id }), startTime: localIso(from), endTime: localIso(to), orderBy: 'startTime', pageSize: 250, ...(pageToken ? { pageToken } : {}),
        });
        r = { items: p?.events ?? [], nextPageToken: p?.nextPageToken };
      } else {
        const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '250' });
        if (pageToken) q.set('pageToken', pageToken);
        r = await api<{ items: GEvent[]; nextPageToken?: string }>(`/calendars/${encodeURIComponent(cal.id)}/events?${q}`);
      }
      for (const e of r.items) {
        if (e.status === 'cancelled' || !e.start?.dateTime || !e.end?.dateTime) continue; // on ignore les journées entières
        if (e.extendedProperties?.private?.lifeosBlockId || mine.has(e.id)) continue; // bloc créé par Life OS : déjà présent localement
        const prev = known.get(`${cal.id}|${e.id}`);
        fresh.push({
          id: prev?.id ?? uid(), start: new Date(e.start.dateTime).toISOString(), end: new Date(e.end.dateTime).toISOString(), title: e.summary ?? '(sans titre)', fixed: true,
          source: 'google', externalId: e.id, calendarId: cal.id, color: (e.colorId && EVENT_COLORS[e.colorId]) || cal.backgroundColor, createdAt: prev?.createdAt ?? nowIso(),
        });
      }
      pageToken = r.nextPageToken ?? '';
    } while (pageToken);
  }
  // Rien n'a changé : on n'écrit rien (évite de renvoyer tout l'agenda vers le cloud à chaque synchro).
  const sig = (b: PlanBlock) => [b.id, b.start, b.end, b.title, b.calendarId, b.color ?? ''].join('|');
  const before = [...known.values()].map(sig).sort().join('\n');
  const after = fresh.map(sig).sort().join('\n');
  if (before === after) return fresh.length;
  await db.transaction('rw', db.blocks, async () => {
    await db.blocks.filter(inRange).delete();
    await db.blocks.bulkAdd(fresh);
  });
  return fresh.length;
}

/** Envoie (ou met à jour) un bloc local vers l'agenda d'écriture choisi. */
export async function pushBlockToGoogle(b: PlanBlock) {
  const settings = await getSettings();
  const cal = b.calendarId ?? settings.google.writeCalendarId ?? 'primary';
  if (connector) {
    const target = cal === 'primary' ? {} : { calendarId: cal };
    const times = { startTime: localIso(new Date(b.start)), endTime: localIso(new Date(b.end)) };
    if (b.externalId) {
      await call('update_event', { ...target, eventId: b.externalId, summary: b.title, ...times, notificationLevel: 'NONE' });
    } else {
      const r = await call<{ id?: string; event?: { id?: string } }>('create_event', { ...target, summary: b.title, ...times, description: 'Bloc planifié dans Life OS', notificationLevel: 'NONE' });
      const id = r?.id ?? r?.event?.id;
      if (id) await db.blocks.update(b.id, { externalId: id, calendarId: cal });
    }
    return;
  }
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
  if (connector) {
    const cal = b.calendarId ?? 'primary';
    await call('delete_event', { ...(cal === 'primary' ? {} : { calendarId: cal }), eventId: b.externalId, notificationLevel: 'NONE' });
    return;
  }
  await api(`/calendars/${encodeURIComponent(b.calendarId ?? 'primary')}/events/${b.externalId}`, { method: 'DELETE' });
}

/**
 * Rappels garantis sans serveur : des événements récurrents dans Google Agenda (dont l'app Google
 * Agenda / Calendrier de l'iPhone affiche les notifications, même quand Life OS est fermé).
 */
export async function createReminderEvents(r: { morning: string; evening: string; weeklyDay: number; weeklyTime: string }, calendarId = 'primary'): Promise<string[]> {
  const DAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
  const at = (hm: string, addDays = 0) => {
    const [h, m] = hm.split(':').map(Number);
    const d = new Date();
    d.setDate(d.getDate() + addDays);
    d.setHours(h, m || 0, 0, 0);
    return d;
  };
  const nextWeekly = () => {
    const d = at(r.weeklyTime);
    d.setDate(d.getDate() + ((r.weeklyDay - d.getDay() + 7) % 7));
    return d;
  };
  const items = [
    { summary: '☀️ Rituel du matin — Life OS', start: at(r.morning, 1), min: 5, rule: 'RRULE:FREQ=DAILY' },
    { summary: '🌙 Bilan du soir — Life OS', start: at(r.evening, 1), min: 5, rule: 'RRULE:FREQ=DAILY' },
    { summary: '🧭 Préparer ma semaine — Life OS', start: nextWeekly(), min: 15, rule: `RRULE:FREQ=WEEKLY;BYDAY=${DAY[r.weeklyDay]}` },
  ];
  const ids: string[] = [];
  for (const it of items) {
    const input = {
      ...(calendarId === 'primary' ? {} : { calendarId }),
      summary: it.summary,
      startTime: localIso(it.start),
      endTime: localIso(new Date(it.start.getTime() + it.min * 60000)),
      recurrenceData: [it.rule],
      description: 'Rappel créé par Life OS. Supprime-le depuis Life OS › Réglages › Rappels, ou directement ici.',
      availability: 'AVAILABILITY_FREE',
      overrideReminders: [{ method: 'popup', minutes: 0 }],
      notificationLevel: 'NONE',
    };
    if (connector) {
      const res = await call<{ id?: string; event?: { id?: string } }>('create_event', input);
      const id = res?.id ?? res?.event?.id;
      if (id) ids.push(id);
    } else {
      const res = await api<GEvent>(`/calendars/${encodeURIComponent(calendarId)}/events`, {
        method: 'POST',
        body: JSON.stringify({
          summary: it.summary, description: input.description, transparency: 'transparent',
          start: { dateTime: it.start.toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          end: { dateTime: new Date(it.start.getTime() + it.min * 60000).toISOString(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone },
          recurrence: [it.rule], reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 0 }] },
        }),
      });
      ids.push(res.id);
    }
  }
  return ids;
}

export async function deleteReminderEvents(ids: string[], calendarId = 'primary') {
  for (const id of ids) {
    try {
      await deleteGoogleEvent({ externalId: id, calendarId });
    } catch {
      /* déjà supprimé dans Google */
    }
  }
}

let autoBusy = false;
let autoLast = 0;
/**
 * Synchro silencieuse (ouverture de l'app, retour sur l'onglet, toutes les 15 min) :
 * les événements ajoutés dans Google Agenda apparaissent sans appuyer sur le bouton.
 * Seulement via le connecteur claude.ai (pas de fenêtre de connexion) et si Google a déjà été utilisé.
 */
export async function autoSyncGoogle(minGapMs = 5 * 60000): Promise<void> {
  if (autoBusy || Date.now() - autoLast < minGapMs) return;
  if (!(await connectorReady)) return;
  const used = (await getSettings()).google.calendarIds.length > 0 || (await db.blocks.filter((b) => b.source === 'google').count()) > 0;
  if (!used) return;
  autoBusy = true;
  try {
    const now = new Date();
    await syncFromGoogle(new Date(now.getTime() - 14 * 864e5), new Date(now.getTime() + 60 * 864e5));
    autoLast = Date.now();
  } catch {
    autoLast = Date.now(); // on réessaiera plus tard, sans déranger
  } finally {
    autoBusy = false;
  }
}
