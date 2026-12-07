import { db, DATA_TABLES } from '@/db/db';
import type { LifeData } from '@/domain/model';
import type { Graph } from '@/domain/tree';
import { ancestors, sessionGoalId } from '@/domain/tree';
import { sessionCategory, sessionLabel } from '@/domain/time';
import { dataUrlToBlob, wipeCloud } from './cloud';
import { local, session, downloadFile, dayKey, minutesLabel, sum, fmt } from './util';
import { computeProgress } from '@/domain/progress';
import { LEVEL_LABEL, STATUS_LABEL } from '@/domain/constants';
import { analyze } from '@/domain/insights';
import { activeDays, levelInfo, streak, totalXp } from '@/domain/gamification';

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Sessions de temps enrichies (tâche, chaîne d'objectifs, catégorie). */
export function sessionsRows(d: LifeData, graph: Graph) {
  return [...d.sessions]
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((s) => {
      const chain = ancestors(graph, sessionGoalId(s, graph)).reverse();
      const cat = d.categories.find((c) => c.id === sessionCategory(s, graph));
      return {
        date: dayKey(new Date(s.start)),
        debut: fmt(s.start, 'HH:mm'),
        fin: fmt(s.end, 'HH:mm'),
        minutes: Math.round(s.durationSec / 60),
        activite: sessionLabel(s, graph),
        tache: s.taskId ? graph.taskById.get(s.taskId)?.title ?? '' : '',
        objectif: chain.at(-1)?.title ?? '',
        objectif_final: chain[0]?.title ?? '',
        chemin: chain.map((g) => g.title).join(' > '),
        categorie: cat?.name ?? '',
        source: s.source === 'timer' ? 'chronomètre' : 'manuel',
        pomodoros: s.pomodoros ?? 0,
        note: s.note ?? '',
      };
    });
}

export function exportSessionsCSV(d: LifeData, graph: Graph) {
  const rows = sessionsRows(d, graph);
  const head = Object.keys(rows[0] ?? { date: '' });
  const csv = '﻿' + [head.join(';'), ...rows.map((r) => head.map((h) => csvCell((r as Record<string, unknown>)[h])).join(';'))].join('\n');
  downloadFile(`lifeos-sessions-${dayKey()}.csv`, csv, 'text/csv;charset=utf-8');
}

export function exportSessionsJSON(d: LifeData, graph: Graph) {
  downloadFile(`lifeos-sessions-${dayKey()}.json`, JSON.stringify(sessionsRows(d, graph), null, 2), 'application/json');
}

async function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res) => {
    const r = new FileReader();
    r.onload = () => res(r.result as string);
    r.readAsDataURL(b);
  });
}

/** Sauvegarde complète (toutes les tables + fichiers en base64). */
export async function exportAll(includeFiles = true) {
  const out: Record<string, unknown> = { app: 'life-os', version: 1, exportedAt: new Date().toISOString() };
  for (const t of DATA_TABLES) {
    let rows = await db.table(t).toArray();
    if (t === 'kv') rows = rows.map((r: { key: string; value: unknown }) => (r.key === 'settings' ? { ...r, value: { ...(r.value as object), ai: { apiKey: '', model: (r.value as { ai?: { model?: string } }).ai?.model }, lock: { enabled: false, hash: '', salt: '' } } } : r));
    out[t] = rows;
  }
  if (includeFiles) {
    const files = await db.files.toArray();
    out.files = await Promise.all(files.map(async (f) => ({ ...f, blob: undefined, dataUrl: await blobToDataUrl(f.blob) })));
  }
  downloadFile(`lifeos-sauvegarde-${dayKey()}.json`, JSON.stringify(out), 'application/json');
}

export async function importAll(file: File, mode: 'replace' | 'merge') {
  const data = JSON.parse(await file.text());
  if (data.app !== 'life-os') throw new Error('Ce fichier ne semble pas être une sauvegarde Life OS.');
  await db.transaction('rw', [...DATA_TABLES.map((t) => db.table(t)), db.files], async () => {
    if (mode === 'replace') {
      for (const t of DATA_TABLES) await db.table(t).clear();
      await db.files.clear();
    }
    for (const t of DATA_TABLES) if (Array.isArray(data[t])) await db.table(t).bulkPut(data[t]);
    if (Array.isArray(data.files)) {
      for (const f of data.files) {
        const blob = dataUrlToBlob(f.dataUrl);
        await db.files.put({ ...f, dataUrl: undefined, blob });
      }
    }
  });
}

export async function wipeAll() {
  await wipeCloud();
  await db.delete();
  local.clear();
  session.clear();
  location.reload();
}

/**
 * Rapport Markdown destiné à Claude : uniquement des données réelles, structurées.
 * Les notes de journal ne sont incluses que si demandé explicitement.
 */
export function claudeReport(d: LifeData, graph: Graph, opts: { days: number; includeJournal: boolean }) {
  const since = new Date(Date.now() - opts.days * 86400000);
  const ctx = { graph, sessions: d.sessions, habitLogs: d.habitLogs, contributions: d.contributions };
  const sessions = d.sessions.filter((s) => new Date(s.start) >= since);
  const lvl = levelInfo(totalXp(d));
  const st = streak(activeDays(d));
  const lines: string[] = [];
  lines.push(`# Export Life OS — ${fmt(new Date(), 'd MMMM yyyy')}`);
  lines.push(`Période analysée : ${opts.days} derniers jours. Données réelles enregistrées dans l'application (aucune estimation).`);
  lines.push('');
  lines.push(`## Synthèse`);
  lines.push(`- Temps chronométré : ${minutesLabel(sum(sessions, (s) => s.durationSec / 60))} sur ${sessions.length} sessions`);
  lines.push(`- Tâches terminées : ${d.tasks.filter((t) => t.completedAt && new Date(t.completedAt) >= since).length}`);
  lines.push(`- Niveau ${lvl.level}, série actuelle ${st.current} jours (meilleure : ${st.best})`);
  lines.push('');
  lines.push(`## Arbre des objectifs`);
  const walk = (parent: string | 'root', depth: number) => {
    for (const g of graph.children.get(parent) ?? []) {
      if (g.suggested) continue;
      const p = computeProgress(g, ctx);
      lines.push(`${'  '.repeat(depth)}- [${LEVEL_LABEL[g.level]}] ${g.title} — ${STATUS_LABEL[g.status]}, ${Math.round((p.periodic ? p.ratio : p.capped) * 100)} % (${p.label})${g.targetDate ? `, cible ${g.targetDate}` : ''}`);
      for (const t of graph.tasksByGoal.get(g.id) ?? []) {
        if (t.suggested || t.status === 'dropped') continue;
        const min = sum(sessions.filter((s) => s.taskId === t.id), (s) => s.durationSec / 60);
        lines.push(`${'  '.repeat(depth + 1)}- (tâche) ${t.status === 'done' ? '[x]' : '[ ]'} ${t.title}${t.dueDate ? ` — échéance ${t.dueDate}` : ''}${min ? ` — ${minutesLabel(min)} sur la période` : ''}`);
      }
      walk(g.id, depth + 1);
    }
  };
  walk('root', 0);
  lines.push('');
  lines.push(`## Sessions de temps (période)`);
  lines.push('date;début;minutes;activité;chemin objectif;catégorie');
  for (const r of sessionsRows({ ...d, sessions }, graph)) lines.push(`${r.date};${r.debut};${r.minutes};${r.activite};${r.chemin};${r.categorie}`);
  lines.push('');
  lines.push(`## Habitudes`);
  for (const h of d.habits.filter((x) => !x.archived)) {
    const n = sum(d.habitLogs.filter((l) => l.habitId === h.id && new Date(l.date) >= since), (l) => l.count);
    lines.push(`- ${h.title} (${h.frequency}, cible ${h.targetCount}) : ${n} réalisation(s) sur la période`);
  }
  lines.push('');
  lines.push(`## Constats automatiques (calculés)`);
  for (const i of analyze(d, graph)) lines.push(`- ${i.title} — ${i.detail}`);
  if (opts.includeJournal) {
    lines.push('');
    lines.push(`## Journal (période)`);
    for (const j of d.journal.filter((x) => new Date(x.date) >= since).sort((a, b) => a.date.localeCompare(b.date))) {
      lines.push(`- ${j.date} [${j.kind}]${j.mood ? ` humeur ${j.mood}/5` : ''}${j.energy ? ` énergie ${j.energy}/5` : ''} : ${j.content.replace(/\n/g, ' ')}`);
    }
  }
  return lines.join('\n');
}
