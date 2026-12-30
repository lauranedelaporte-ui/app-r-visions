/**
 * Synchronisation en ligne quand Life OS tourne comme artefact claude.ai.
 *
 * Principe :
 *  - IndexedDB (Dexie) reste la base de travail : rapide, réactive, hors ligne.
 *  - Chaque table est recopiée dans le stockage `db` de l'artefact, sous le sous-arbre PRIVÉ de la
 *    personne (`data/users/<id>/…`) : personne d'autre ne peut le lire, même si l'artefact est partagé.
 *  - Une table = son JSON découpé en morceaux (`c-<table>-<n>`) + une fiche `meta` (empreinte, nombre de
 *    morceaux). Seuls les morceaux modifiés sont réécrits.
 *  - Au démarrage, chaque table est comparée (empreintes locale / distante / dernière synchro connue) :
 *    on télécharge ce qui a changé ailleurs, on envoie ce qui a changé ici, et si les deux ont changé
 *    on fusionne élément par élément (la version de cet appareil l'emporte en cas d'égalité d'identifiant).
 *  - Les changements d'un autre appareil arrivent en direct (abonnement à `meta`).
 *
 * La clé API Anthropic n'est jamais envoyée (champ vidé avant l'écriture).
 */
import Dexie from 'dexie';
import { db, DATA_TABLES } from '@/db/db';
import { local } from './util';
import { capability, capabilityRaw, expectsHost, hosted, waitForHost, type DocRef, type HostDB, type HostUser } from './host';
import { lostRows, salvageRows } from './syncmerge';

const CHUNK = 40_000; // caractères par morceau : < 256 Kio même dans le pire cas d'échappement
const TABLES: string[] = [...DATA_TABLES, 'files'];
const DEBOUNCE = 2000;
const PARALLEL = 6;

export type CloudMode = 'off' | 'connecting' | 'on' | 'unavailable' | 'error';
export interface CloudStatus {
  mode: CloudMode;
  /** Base locale en mémoire (IndexedDB indisponible dans ce cadre). */
  memoryOnly: boolean;
  saving: boolean;
  lastSync?: string;
  error?: string;
  /** Tables pas encore récupérées depuis la sauvegarde (nouvel essai automatique). */
  pending?: string[];
}

let status: CloudStatus = { mode: 'off', memoryOnly: false, saving: false };
const subs = new Set<(s: CloudStatus) => void>();
function setStatus(p: Partial<CloudStatus>) {
  status = { ...status, ...p };
  for (const f of subs) f(status);
}
export const getCloudStatus = () => status;
export function onCloudStatus(f: (s: CloudStatus) => void) {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}
export function setMemoryOnly(v: boolean) {
  setStatus({ memoryOnly: v });
}

interface Known {
  h: string;
  n: number;
  at: number;
  ch?: string[];
  /** Nombre de lignes à la dernière synchro (gardé seulement sur cet appareil). */
  rows?: number;
}
interface Meta {
  v: number;
  updatedAt: string;
  device: string;
  tables: Record<string, Known>;
}

const device = (() => {
  let d = local.get('lifeos-device');
  if (!d) local.set('lifeos-device', (d = Math.random().toString(36).slice(2, 10)));
  return d;
})();

let hdb: HostDB | null = null;
let base = '';
let known: Record<string, Known> = {};
const dirty = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;
let chain: Promise<unknown> = Promise.resolve();
let started = false;
/** Tables de la sauvegarde en ligne, lues au démarrage. */
let remoteTables: Record<string, Known> = {};
const EMPTY_HASH = hash('[]');
/** La sauvegarde en ligne contient-elle déjà des lignes pour cette table ? (pour ne pas recréer les valeurs par défaut) */
export function cloudHasRows(t: string): boolean {
  const k = remoteTables[t];
  return !!k && k.h !== EMPTY_HASH;
}

const stateKey = (uid: string) => `lifeos-cloud-${uid}`;
function loadState(uid: string): Record<string, Known> {
  try {
    return JSON.parse(local.get(stateKey(uid)) ?? '{}');
  } catch {
    return {};
  }
}
function saveState() {
  local.set(stateKey(base), JSON.stringify(known));
  saveTombs();
}

/*
 * Suppressions faites sur CET appareil (« pierres tombales »).
 * Une ligne présente en ligne mais absente ici n'est retirée de l'en-ligne que si elle a
 * vraiment été supprimée ici. Sinon (base locale vidée par le navigateur, appareil resté
 * longtemps hors ligne…), on la récupère au lieu d'effacer celle des autres appareils.
 */
const TOMB_DAYS = 60;
let tombs: Record<string, Record<string, number>> = {};
let applyingRemote = 0;
const tombKey = () => `lifeos-tombs-${base}`;
function loadTombs() {
  try {
    tombs = JSON.parse(local.get(tombKey()) ?? '{}');
  } catch {
    tombs = {};
  }
  const limit = Date.now() - TOMB_DAYS * 86400000;
  for (const t of Object.keys(tombs)) for (const id of Object.keys(tombs[t])) if (tombs[t][id] < limit) delete tombs[t][id];
}
function saveTombs() {
  if (base) local.set(tombKey(), JSON.stringify(tombs));
}
function watchDeletes() {
  for (const t of TABLES) {
    const table = db.table(t);
    table.hook('deleting', (pk) => {
      if (applyingRemote) return;
      (tombs[t] ??= {})[String(pk)] = Date.now();
    });
    table.hook('creating', (pk) => {
      if (pk != null && tombs[t]) delete tombs[t][String(pk)];
    });
  }
}



function hash(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + '.' + s.length.toString(36);
}

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}
export function dataUrlToBlob(url: string): Blob {
  const [head, data] = url.split(',', 2);
  const mime = /data:([^;,]+)/.exec(head)?.[1] ?? 'application/octet-stream';
  if (!head.includes(';base64')) return new Blob([decodeURIComponent(data)], { type: mime });
  const bin = atob(data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

type Row = Record<string, unknown>;

async function readRows(t: string): Promise<Row[]> {
  const rows = (await db.table(t).toArray()) as Row[];
  if (t === 'kv') {
    return rows.map((r) => (r.key === 'settings' ? { ...r, value: { ...(r.value as Row), ai: { ...((r.value as Row).ai as Row), apiKey: '' } } } : r));
  }
  if (t === 'files') return Promise.all(rows.map(async (f) => ({ ...f, blob: undefined, dataUrl: await blobToDataUrl(f.blob as Blob) })));
  return rows;
}

async function serialize(t: string) {
  const rows = await readRows(t);
  const json = JSON.stringify(rows);
  return { json, h: hash(json), rows };
}

async function writeRows(t: string, rows: Row[]) {
  if (t === 'files') rows = rows.map((f) => ({ ...f, dataUrl: undefined, blob: dataUrlToBlob(f.dataUrl as string) }));
  if (t === 'kv') {
    // la clé API reste propre à cet appareil
    const local = (await db.kv.get('settings')) as Row | undefined;
    const key = ((local?.value as Row | undefined)?.ai as Row | undefined)?.apiKey;
    if (key) rows = rows.map((r) => (r.key === 'settings' ? { ...r, value: { ...(r.value as Row), ai: { ...((r.value as Row).ai as Row), apiKey: key } } } : r));
  }
  const table = db.table(t);
  applyingRemote++;
  try {
    await db.transaction('rw', table, async () => {
      await table.clear();
      await table.bulkPut(rows);
    });
  } finally {
    applyingRemote--;
  }
}

const keyOf = (t: string) => (t === 'kv' ? 'key' : 'id');

function merge(t: string, local: Row[], remote: Row[]): Row[] {
  const k = keyOf(t);
  const m = new Map<unknown, Row>();
  for (const r of remote) m.set(r[k], r);
  for (const r of local) m.set(r[k], r);
  return [...m.values()];
}

const chunkDoc = (t: string, i: number): DocRef => hdb!.doc(`${base}/c-${t}-${i}`);
const metaDoc = (): DocRef => hdb!.doc(`${base}/meta`);

/** Lit une table en ligne. `exact` est faux si les morceaux ne correspondent pas à l'empreinte
 *  (deux appareils ont écrit en même temps) mais forment quand même une liste lisible. */
async function fetchRemote(t: string, k: Known): Promise<{ rows: Row[]; exact: boolean; broken?: boolean } | null> {
  let readable: Row[] | null = null;
  let raw = '';
  for (let attempt = 0; attempt < 3; attempt++) {
    const snaps = await Promise.all(Array.from({ length: k.n }, (_, i) => withRetry(() => timed(chunkDoc(t, i).get()), 3)));
    const parts = snaps.map((s) => s.data() as { s?: string } | undefined);
    raw = parts.map((p) => (p && typeof p.s === 'string' ? p.s : '')).join('');
    if (parts.every((p) => p && typeof p.s === 'string')) {
      const json = raw;
      if (hash(json) === k.h) return { rows: JSON.parse(json), exact: true };
      try {
        const v = JSON.parse(json);
        if (Array.isArray(v)) readable = v;
      } catch {
        /* écriture en cours */
      }
    }
    if (readable) break;
    await new Promise((r) => setTimeout(r, 1500)); // écriture en cours sur un autre appareil
  }
  if (readable) return { rows: readable, exact: false };
  // Toujours illisible (envoi interrompu au milieu) : on récupère tout ce qui est entier.
  const rows = salvageRows(t, raw);
  return rows.length ? { rows, exact: false, broken: true } : null;
}

async function push(t: string) {
  const { json, h, rows } = await serialize(t);
  const prev = known[t];
  if (prev && prev.h === h) return false;
  const parts: string[] = [];
  for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
  if (!parts.length) parts.push('');
  const ch = parts.map(hash);
  // Tous les morceaux sont réécrits : n'en réécrire qu'une partie mélangeait parfois
  // deux versions quand deux appareils envoyaient en même temps.
  for (let i = 0; i < parts.length; i++) await withRetry(() => chunkDoc(t, i).set({ t, i, s: parts[i] }));
  for (let i = parts.length; i < (prev?.n ?? 0); i++) await chunkDoc(t, i).delete();
  known[t] = { h, n: parts.length, at: Date.now(), ch, rows: rows.length };
  return true;
}

/** Un envoi coupé au milieu laisse une sauvegarde mélangée : on insiste un peu sur chaque morceau. */
async function withRetry<T>(f: () => Promise<T>, tries = 4): Promise<T> {
  for (let n = 1; ; n++) {
    try {
      return await f();
    } catch (e) {
      if (n >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1200 * n));
    }
  }
}

/** Une lecture qui ne répond jamais bloquait tout le chargement : on la coupe pour réessayer. */
function timed<T>(p: Promise<T>, ms = 15000): Promise<T> {
  return Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('Le stockage en ligne ne répond pas.')), ms))]);
}

/**
 * Lit la fiche `meta`. Une fiche « absente » alors que des morceaux existent est une lecture ratée,
 * pas une sauvegarde vide : la croire vide ferait écraser les données en ligne par une app neuve.
 */
async function readMeta(): Promise<Meta | null> {
  const snap = await timed(metaDoc().get(), 10000);
  if (snap.exists) return snap.data() as unknown as Meta;
  const probes = await Promise.all(['kv', 'goals', 'tasks', 'categories'].map((t) => timed(chunkDoc(t, 0).get(), 10000)));
  if (probes.some((p) => p.exists)) throw new Error('Sauvegarde en ligne illisible pour le moment : nouvel essai automatique.');
  return null;
}

async function writeMeta(changed: string[], firstSave = false) {
  if (!changed.length) return;
  // On repart de la meta en ligne : un appareil resté en veille ne doit pas
  // republier ses anciennes empreintes pour les tables qu'il n'a pas envoyées.
  const remote = (await readMeta().catch((e) => {
    if (firstSave) return null; // toute première sauvegarde : les morceaux viennent d'être écrits, pas encore la fiche
    throw e;
  }))?.tables ?? {};
  const tables: Record<string, Known> = {};
  for (const t of TABLES) {
    const k = changed.includes(t) || !remote[t] ? known[t] : remote[t];
    if (k) tables[t] = { h: k.h, n: k.n, at: k.at };
  }
  const meta: Meta = { v: 1, updatedAt: new Date().toISOString(), device, tables };
  await metaDoc().set(meta as unknown as Record<string, unknown>);
  saveState();
  // tables changées ailleurs pendant notre absence : on les récupère maintenant
  let again = false;
  for (const t of TABLES) {
    if (changed.includes(t) || !remote[t] || remote[t].h === known[t]?.h) continue;
    if ((await reconcile(t, remote[t], known[t])) === 'push') { dirty.add(t); again = true; }
  }
  if (again) { saveState(); schedule(); }
}

/** Compare une table locale avec sa version distante et agit (télécharger / envoyer / fusionner). */
async function reconcile(t: string, remote: Known | undefined, last: Known | undefined): Promise<'push' | 'none'> {
  let local = await serialize(t);
  if (!remote) return local.json === '[]' ? 'none' : 'push';
  if (remote.h === local.h) {
    known[t] = { ...remote, rows: local.rows.length };
    return 'none';
  }
  const got = await fetchRemote(t, remote);
  // relue après l'attente du réseau : ce qui a été saisi entre-temps ici ne doit pas être effacé
  local = await serialize(t);
  const localChanged = last?.h !== local.h;
  const remoteChanged = last?.h !== remote.h;
  if (!got) {
    // rien de lisible en ligne : la version de cet appareil répare la sauvegarde, si elle a quelque chose
    if (local.json !== '[]') {
      known[t] = { ...remote, rows: local.rows.length };
      return 'push';
    }
    throw new Error('Sauvegarde en ligne illisible pour le moment : nouvel essai automatique.');
  }
  const rows = got.rows;
  if (!got.exact) {
    // version en ligne mélangée mais lisible : on garde tout (ce qui est ici l'emporte)
    // et on renvoie une version propre, au lieu de rester bloqué avec un agenda vide.
    await writeRows(t, local.json === '[]' ? rows : mergeKeep(t, local.rows, rows));
    known[t] = { ...remote, rows: rows.length };
    return 'push';
  }
  if (!last) {
    // premier passage sur cet appareil : on part de l'en-ligne et on ajoute ce qui n'existe qu'ici
    const merged = local.json === '[]' ? rows : merge(t, rows, local.rows);
    await writeRows(t, merged);
    known[t] = { ...remote, rows: rows.length };
    return merged.length > rows.length ? 'push' : 'none';
  }
  if (remoteChanged && (!localChanged || local.json === '[]')) {
    await writeRows(t, rows);
    known[t] = { ...remote, rows: rows.length };
    return 'none';
  }
  if (localChanged && !remoteChanged) {
    // Changé seulement ici : on envoie, mais sans jamais effacer en ligne des lignes
    // qui n'ont pas été supprimées sur cet appareil.
    const lost = lostRows(t, local.rows, rows, tombs[t]);
    if (lost.length) await writeRows(t, [...local.rows, ...lost]);
    known[t] = { ...remote, rows: rows.length };
    return 'push';
  }
  // modifiés des deux côtés : fusion élément par élément
  await writeRows(t, mergeKeep(t, local.rows, rows));
  known[t] = { ...remote, rows: rows.length };
  return 'push';
}

/** Fusion (cet appareil l'emporte) qui respecte les suppressions faites ici. */
function mergeKeep(t: string, localRows: Row[], remote: Row[]): Row[] {
  const k = keyOf(t);
  const del = tombs[t] ?? {};
  return merge(t, localRows, remote.filter((r) => !(String(r[k]) in del)));
}

/** Cette table a perdu des lignes ici depuis la dernière synchro ? */
async function shrank(t: string): Promise<boolean> {
  const before = known[t]?.rows;
  if (before == null) return true;
  return (await db.table(t).count()) < before;
}

function schedule() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void flush(), DEBOUNCE);
}

/** Envoie immédiatement les tables modifiées. */
export function flush(): Promise<unknown> {
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  if (!hdb || !dirty.size) return chain;
  const tables = [...dirty];
  dirty.clear();
  chain = chain.then(async () => {
    setStatus({ saving: true });
    try {
      // Jamais d'envoi à l'aveugle : si la version en ligne n'est pas celle que cet appareil
      // connaît (autre appareil, ou récupération ratée au démarrage), on fusionne d'abord.
      const online = await readMeta();
      const remote = online?.tables ?? {};
      const changed: string[] = [];
      for (const t of tables) {
        const r = remote[t];
        // Version en ligne inconnue ici, ou lignes en moins : on vérifie/fusionne avant d'envoyer.
        if (r && (r.h !== known[t]?.h || (await shrank(t))) && (await reconcile(t, r, known[t])) === 'none') continue;
        if (await push(t)) changed.push(t);
      }
      await writeMeta(changed, !online);
      const pending = status.pending?.filter((t) => !known[t]);
      setStatus({ saving: false, mode: 'on', lastSync: new Date().toISOString(), error: undefined, pending: pending?.length ? pending : undefined });
    } catch (e) {
      for (const t of tables) dirty.add(t);
      setStatus({ saving: false, mode: 'error', error: errText(e) });
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void flush(), 30000);
    }
  });
  return chain;
}

function errText(e: unknown) {
  const code = (e as { code?: string })?.code;
  if (code === 'quota_exceeded') return 'Espace de stockage en ligne plein : retire des photos ou d’anciennes données.';
  if (code === 'resource_exhausted') return 'Trop d’écritures d’un coup : nouvel essai automatique.';
  if (code === 'revoked' || code === 'not_granted') return 'Accès au stockage en ligne perdu : recharge la page.';
  return (e as { message?: string })?.message ?? String(e);
}

/**
 * À appeler une fois au démarrage, AVANT de lire la base : récupère les données en ligne
 * (nouvel appareil, changements faits ailleurs), puis active l'envoi automatique.
 */
export async function initCloud(waitMs = 40000): Promise<void> {
  if (started) return;
  started = true;
  if (!hosted() && !expectsHost) return setStatus({ mode: status.memoryOnly ? 'unavailable' : 'off' });
  setStatus({ mode: 'connecting', error: undefined });
  // claude.ai branche parfois la page un peu après son ouverture : sans attendre, l'app se croyait
  // hors de claude.ai et s'ouvrait vide, sur l'écran de bienvenue.
  if (!(await waitForHost(waitMs / 2))) {
    setStatus({ mode: 'unavailable', error: 'claude.ai met du temps à donner accès à ta sauvegarde.' });
    void waitForHost().then(() => {
      if (hdb || status.mode === 'connecting') return;
      started = false;
      void initCloud(waitMs);
    });
    return;
  }
  // claude.ai répond parfois lentement : on attend vraiment la sauvegarde avant d'ouvrir l'app,
  // sinon elle s'ouvrait vide (ou avec une vieille copie) sans jamais se reconnecter.
  const pair = Promise.all([capabilityRaw<HostDB>('db', retried), capabilityRaw<HostUser>('user', retried)]);
  const got = await Promise.race([pair, new Promise<null>((r) => setTimeout(() => r(null), waitMs))]);
  if (!got) {
    setStatus({ mode: 'unavailable', error: 'claude.ai met du temps à donner accès à ta sauvegarde.' });
    void pair.then(([s, u]) => (s && u ? connect(s, u) : undefined));
    return;
  }
  if (!got[0] || !got[1]) return setStatus({ mode: 'unavailable', error: 'Sauvegarde en ligne inaccessible depuis cette page.' });
  await connect(got[0], got[1]);
}

let retried = false;
/** Nouvel essai demandé par la personne (écran d'attente, bandeau). */
export function retryCloud(): Promise<unknown> {
  if (hdb) return syncNow();
  started = false;
  retried = true;
  return initCloud(20000);
}

/** La sauvegarde en ligne est-elle branchée et entièrement lue ? */
export function cloudLoaded(s: CloudStatus = status): boolean {
  return s.mode === 'on' && !s.pending?.length;
}

let watching = false;
async function connect(store: HostDB, user: HostUser): Promise<void> {
  if (hdb) return;
  setStatus({ mode: 'connecting' });
  try {
    const uid = await user.id();
    if (!uid) return setStatus({ mode: 'unavailable', error: 'Connecte-toi à claude.ai pour sauvegarder tes données en ligne.' });
    hdb = store;
    base = `data/users/${uid}`;
    const last = loadState(base);
    loadTombs();
    // Plusieurs essais : partir d'une base vide parce que le réseau a toussé ferait croire
    // à l'app que tout est neuf.
    // Une table illisible ne bloque jamais les autres (avant : agenda abîmé = temps réel,
    // catégories… jamais récupérés sur un nouvel appareil).
    known = {};
    let pending = [...TABLES];
    let lastErr: unknown = null;
    try {
      for (let attempt = 1; pending.length; attempt++) {
        try {
          const meta = await readMeta();
          remoteTables = meta?.tables ?? {};
          const failed: string[] = [];
          // Plusieurs tables à la fois : une par une, l'ouverture durait plus d'une minute quand claude.ai est lent.
          const queue = [...pending];
          await Promise.all(Array.from({ length: PARALLEL }, async () => {
            for (let t = queue.shift(); t; t = queue.shift()) {
              try {
                if ((await reconcile(t, meta?.tables?.[t], last[t])) === 'push') dirty.add(t);
              } catch (e) {
                failed.push(t);
                lastErr = e;
              }
            }
          }));
          pending = failed;
        } catch (e) {
          lastErr = e;
          if (attempt >= 4) throw e;
        }
        if (!pending.length || attempt >= 4) break;
        await new Promise((r) => setTimeout(r, 2000 * attempt));
      }
      saveState();
      setStatus({ mode: 'on', lastSync: new Date().toISOString(), error: pending.length ? errText(lastErr) : undefined, pending: pending.length ? pending : undefined });
      if (pending.length) retryPending(pending, last);
      await flush();
    } catch (e) {
      // Sauvegarde injoignable : on continue d'essayer en fond au lieu de rester avec un écran vide.
      setStatus({ mode: 'error', error: errText(e), pending: [...pending] });
      retryPending(pending, last);
    }
  } catch (e) {
    setStatus({ mode: 'error', error: errText(e) });
  }
  if (!hdb || watching) return;
  watching = true;
  watchDeletes();
  watchLocal();
  watchRemote();
}

/** Tables qui n'ont pas pu être lues au démarrage : on réessaie en fond jusqu'à y arriver
 *  (avant : elles restaient vides à l'écran jusqu'au prochain rechargement). */
function retryPending(tables: string[], last: Record<string, Known>) {
  let left = [...tables];
  let tries = 0;
  const tick = () => {
    chain = chain.then(async () => {
      tries++;
      try {
        const meta = await readMeta();
        if (meta?.tables) remoteTables = meta.tables;
        const still: string[] = [];
        for (const t of left) {
          try {
            if ((await reconcile(t, meta?.tables?.[t], known[t] ?? last[t])) === 'push') dirty.add(t);
          } catch {
            still.push(t);
          }
        }
        left = still;
      } catch {
        /* réseau : on réessaiera */
      }
      saveState();
      setStatus(left.length ? { pending: left } : { mode: 'on', pending: undefined, error: undefined, lastSync: new Date().toISOString() });
      if (dirty.size) schedule();
      if (left.length) setTimeout(tick, Math.min(60000, 5000 * tries));
    });
  };
  setTimeout(tick, 3000);
}

function watchLocal() {
  // Toute écriture Dexie (ce cadre ou un autre onglet) marque sa table à envoyer.
  Dexie.on('storagemutated', (parts: Record<string, unknown>) => {
    for (const key of Object.keys(parts)) {
      const m = /^idb:\/\/[^/]+\/([^/]+)\//.exec(key);
      if (m && TABLES.includes(m[1])) dirty.add(m[1]);
    }
    if (dirty.size) schedule();
  });
  const now = () => void flush();
  window.addEventListener('pagehide', now);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && now());
}

function watchRemote() {
  metaDoc().onSnapshot(
    (snap) => {
      if (!snap.exists || snap.metadata.hasPendingWrites) return;
      const meta = snap.data() as unknown as Meta;
      if (meta.device === device) return;
      const changed = TABLES.filter((t) => meta.tables?.[t] && meta.tables[t].h !== known[t]?.h);
      if (!changed.length) return;
      chain = chain.then(async () => {
        try {
          let again = false;
          for (const t of changed) if ((await reconcile(t, meta.tables[t], known[t])) === 'push') { dirty.add(t); again = true; }
          saveState();
          setStatus({ lastSync: new Date().toISOString() });
          if (again) schedule();
        } catch (e) {
          setStatus({ mode: 'error', error: errText(e) });
        }
      });
    },
    () => setStatus({ error: 'Mises à jour en direct interrompues : recharge la page pour voir les changements des autres appareils.' }),
  );
}

/** Efface toutes les données en ligne (utilisé par « Tout effacer »). */
export async function wipeCloud() {
  if (!hdb) return;
  await chain;
  for (const t of TABLES) {
    const k = known[t];
    for (let i = 0; i < (k?.n ?? 0); i++) await chunkDoc(t, i).delete();
  }
  await metaDoc().delete();
  known = {};
  local.remove(stateKey(base));
  tombs = {};
  local.remove(tombKey());
}

/** Document lisible par Claude dans les conversations (rapport Markdown choisi par la personne). */
export async function shareReportWithClaude(markdown: string): Promise<'ok' | 'unavailable'> {
  const store = hdb ?? (await capability<HostDB>('db'));
  if (!store) return 'unavailable';
  const max = 200_000;
  const text = markdown.length > max ? markdown.slice(0, max) + '\n\n_(rapport tronqué)_' : markdown;
  await store.doc('lifeos/claude-report').set({ markdown: text, updatedAt: new Date().toISOString() });
  return 'ok';
}
export async function unshareReportWithClaude() {
  const store = hdb ?? (await capability<HostDB>('db'));
  await store?.doc('lifeos/claude-report').delete();
}
export async function readSharedReportDate(): Promise<string | null> {
  const store = hdb ?? (await capability<HostDB>('db'));
  if (!store) return null;
  try {
    const s = await store.doc('lifeos/claude-report').get();
    return s.exists ? String(s.data()?.updatedAt ?? '') : null;
  } catch {
    return null;
  }
}

/** Vérifie toutes les tables et envoie celles qui diffèrent de la dernière version en ligne. */
export function syncNow() {
  if (!hdb) return Promise.resolve();
  for (const t of TABLES) dirty.add(t);
  return flush();
}
