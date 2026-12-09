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
