type Row = Record<string, unknown>;

/**
 * Lignes présentes en ligne mais absentes ici, et qui n'ont PAS été supprimées sur cet appareil :
 * elles ont été perdues localement (base vidée par le navigateur…) et doivent être récupérées,
 * jamais effacées de l'en-ligne.
 */
export function lostRows(t: string, local: Row[], remote: Row[], deleted: Record<string, number> = {}): Row[] {
  const k = t === 'kv' ? 'key' : 'id';
  const here = new Set(local.map((r) => String(r[k])));
  return remote.filter((r) => !here.has(String(r[k])) && !(String(r[k]) in deleted));
}

/**
 * Récupère les lignes lisibles d'une sauvegarde abîmée (envoi interrompu au milieu, deux versions
 * mélangées) : chaque élément entier est gardé, seul le morceau coupé est perdu.
 * Après une coupure, un élément n'est gardé que s'il a les champs communs à presque tous les autres
 * (évite de prendre pour une ligne un sous-élément, ex. un jalon d'objectif).
 */
export function salvageRows(t: string, raw: string): Row[] {
  const key = t === 'kv' ? 'key' : 'id';
  const clean: Row[] = [];
  const risky: Row[] = [];
  let resynced = false;
  let i = raw.indexOf('{');
  while (i >= 0 && i < raw.length) {
    let depth = 0;
    let inStr = false;
    let esc = false;
    let j = i;
    for (; j < raw.length; j++) {
      const c = raw[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === '\\') esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === '{' || c === '[') depth++;
      else if (c === '}' || c === ']') {
        depth--;
        if (depth === 0) break;
      }
    }
    let ok = false;
    if (j < raw.length) {
      try {
        const o = JSON.parse(raw.slice(i, j + 1));
        if (o && typeof o === 'object' && !Array.isArray(o) && o[key] != null) {
          (resynced ? risky : clean).push(o as Row);
          ok = true;
        }
      } catch {
        /* élément coupé */
      }
    }
    if (ok) {
      const n = raw.indexOf('{', j + 1);
      if (n >= 0 && /^\s*,\s*$/.test(raw.slice(j + 1, n))) {
        i = n;
        continue;
      }
    }
    resynced = true;
    const n = raw.indexOf('},{"', ok ? j : i + 1);
    i = n < 0 ? -1 : n + 2;
  }
  const all = [...clean, ...risky];
  const freq = new Map<string, number>();
  for (const r of all) for (const k of Object.keys(r)) freq.set(k, (freq.get(k) ?? 0) + 1);
  const core = [...freq].filter(([, n]) => n >= all.length * 0.9).map(([k]) => k);
  const seen = new Set<string>();
  const out: Row[] = [];
  for (const r of [...clean, ...risky.filter((r) => core.every((k) => k in r))]) {
    const id = String(r[key]);
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(r);
  }
  return out;
}

/** Catégories en double (même nom) : laquelle garder pour chaque nom, et vers laquelle renvoyer les autres. */
export function categoryMerges(cats: { id: string; name: string; order?: number }[], uses: Map<string, number>): Map<string, string> {
  const byName = new Map<string, { id: string; name: string; order?: number }[]>();
  for (const c of cats) {
    const k = c.name.trim().toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), c]);
  }
  const remap = new Map<string, string>();
  for (const group of byName.values()) {
    if (group.length < 2) continue;
    const keep = [...group].sort((a, b) => (uses.get(b.id) ?? 0) - (uses.get(a.id) ?? 0) || (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id))[0];
    for (const c of group) if (c.id !== keep.id) remap.set(c.id, keep.id);
  }
  return remap;
}
