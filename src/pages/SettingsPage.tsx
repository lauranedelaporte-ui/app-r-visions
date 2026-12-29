import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import clsx from 'clsx';
import { Download, Upload, Trash2, Plus, Eye, EyeOff, ExternalLink } from 'lucide-react';
import { useLife } from '@/db/hooks';
import { db, memoryOnly } from '@/db/db';
import type { Category } from '@/db/types';
import { Card, ColorPicker, Field, PageHeader, Section, Segmented, Toggle } from '@/ui/kit';
import { deleteCategory, saveCategory, saveSettings } from '@/db/actions';
import type { Settings } from '@/domain/settings';
import { PALETTE } from '@/domain/constants';
import { connectGoogle, createReminderEvents, deleteReminderEvents, disconnectGoogle, googleReady, listCalendars, type GCalendar } from '@/lib/google';
import { embedded, useCapability } from '@/lib/host';
import { CloudPanel } from '@/components/CloudStatus';
import { useLocation } from 'react-router-dom';
import { exportAll, importAll, wipeAll } from '@/lib/export';
import { removeExample, seedExample } from '@/db/seed';
import { hashPin } from '@/components/LockScreen';
import { toast } from '@/lib/events';
import { session, uid } from '@/lib/util';
import { ask, choose } from '@/lib/dialog';

const DAYS = ['Dimanche', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
const hh = (h: number) => `${String(Math.floor(h)).padStart(2, '0')}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const fromHH = (s: string) => { const [a, b] = s.split(':').map(Number); return a + (b || 0) / 60; };

function Block({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return <Card><div id={id} className="scroll-mt-24"><Section title={title}><div className="space-y-4">{children}</div></Section></div></Card>;
}

function CategoryRow({ c }: { c: Category }) {
  const [x, setX] = useState(c);
  useEffect(() => setX(c), [c]);
  const save = (p: Partial<Category>) => { const n = { ...x, ...p }; setX(n); saveCategory(n); };
  return (
    <div className="space-y-2 border-b border-line pb-3 last:border-0">
      <div className="flex items-center gap-2">
        <input className="input w-14 text-center" value={x.emoji ?? ''} onChange={(e) => setX({ ...x, emoji: e.target.value })} onBlur={() => save({})} />
        <input className="input flex-1 font-bold" value={x.name} onChange={(e) => setX({ ...x, name: e.target.value })} onBlur={() => save({})} />
        <select className="input w-auto" value={x.kind} onChange={(e) => save({ kind: e.target.value as Category['kind'] })}>
          <option value="work">Travail / études</option>
          <option value="personal">Personnel</option>
        </select>
        <button className="btn-ghost btn-sm px-2" onClick={async () => { if (await ask(`Supprimer la catégorie « ${x.name} » ? Les éléments liés deviendront « non attribués ».`, { danger: true })) await deleteCategory(x.id); }}><Trash2 size={14} /></button>
      </div>
      <ColorPicker value={x.color} onChange={(color) => save({ color })} palette={PALETTE} />
    </div>
  );
}

export default function SettingsPage() {
  const { d } = useLife();
  const s = d.settings;
  const set = (p: Partial<Settings>) => saveSettings(p);
  const [cals, setCals] = useState<GCalendar[] | null>(null);
  const [gBusy, setGBusy] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [key, setKey] = useState(s.ai.apiKey);
  const [pin, setPin] = useState('');
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
  const fileRef = useRef<HTMLInputElement>(null);
  const hasExample = useLiveQuery(async () => !!(await db.kv.get('seedIds')), []);
  const [estimate, setEstimate] = useState<string>('');
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setEstimate(`${((e.usage ?? 0) / 1048576).toFixed(1)} Mo utilisés`)).catch(() => {});
    navigator.storage?.persisted?.().then((p) => p && setEstimate((x) => x + ' · stockage persistant ✓')).catch(() => {});
  }, []);
  const loc = useLocation();
  useEffect(() => {
    if (loc.hash) document.getElementById(loc.hash.slice(1))?.scrollIntoView();
  }, [loc.hash]);
  const connector = !!useCapability('mcp');
  const hostedAi = !!useCapability('sample');
  const reminderIds = useLiveQuery(async () => ((await db.kv.get('gcalReminders'))?.value as { ids: string[]; cal: string } | undefined) ?? null, []);
  const [remBusy, setRemBusy] = useState(false);
  const toggleGoogleReminders = async () => {
    setRemBusy(true);
    try {
      if (reminderIds) {
        await deleteReminderEvents(reminderIds.ids, reminderIds.cal);
        await db.kv.delete('gcalReminders');
        toast('Rappels retirés de Google Agenda', 'good');
      } else {
        if (!googleReady()) await connectGoogle(s.google.clientId.trim());
        const cal = s.google.writeCalendarId || 'primary';
        const ids = await createReminderEvents(s.reminders, cal);
        await db.kv.put({ key: 'gcalReminders', value: { ids, cal } });
        toast('Rappels créés dans Google Agenda ✓ Tu recevras les notifications de Google Agenda.', 'good');
      }
    } catch (e) {
      toast((e as Error).message, 'warn');
    } finally {
      setRemBusy(false);
    }
  };

  const gConnect = async () => {
    setGBusy(true);
    try {
      await connectGoogle(s.google.clientId.trim());
      setCals(await listCalendars());
      toast('Google Agenda connecté', 'good');
    } catch (e) {
      toast((e as Error).message, 'warn');
    } finally {
      setGBusy(false);
    }
  };
  useEffect(() => {
    if (googleReady()) listCalendars().then(setCals).catch(() => {});
  }, [connector]);

  return (
    <div className="space-y-5">
      <PageHeader title="Réglages" emoji="⚙️" subtitle={embedded ? 'Tes données restent dans ton espace privé claude.ai. Rien n’est envoyé ailleurs sans ton action.' : 'Tout est stocké sur cet appareil. Rien n’est envoyé sans ton action.'} />
      <nav className="t-soft scrollbar-none -mx-1 flex gap-1.5 overflow-x-auto px-1 text-sm font-bold">
        {[['profil', 'Profil'], ['dispo', 'Disponibilités'], ['chrono', 'Chronomètre'], ['rappels', 'Rappels'], ['categories', 'Catégories'], ['google', 'Google Agenda'], ['ia', 'Assistant IA'], ['donnees', 'Données'], ['securite', 'Sécurité']].map(([id, l]) => (
          <a key={id} href={`#/reglages#${id}`} onClick={(e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); }} className="chip shrink-0">{l}</a>
        ))}
      </nav>

      <Block id="profil" title="👤 Profil & apparence">
        <Field label="Prénom"><input className="input" defaultValue={s.name} onBlur={(e) => set({ name: e.target.value })} /></Field>
        <Field label="Thème"><Segmented value={s.theme} onChange={(theme) => set({ theme })} options={[{ value: 'system', label: 'Planner' }, { value: 'dark', label: 'Bordeaux' }, { value: 'light', label: 'Pastel' }]} /></Field>
        <Field label="Couleur principale"><ColorPicker value={s.accent} onChange={(accent) => set({ accent })} palette={PALETTE} /></Field>
        <Toggle checked={s.sound} onChange={(sound) => set({ sound })} label="Sons de réussite" />
        <Toggle checked={s.haptics} onChange={(haptics) => set({ haptics })} label="Vibrations (Android ; non disponibles dans Safari iOS)" />
      </Block>

      <Block id="dispo" title="🗓️ Disponibilités & planification">
        <p className="-mt-2 text-sm text-muted">Utilisées par « Planifier pour moi » : l’application ne remplit jamais 100 % de ces plages.</p>
        <div className="space-y-2">
          {s.availability.map((a, i) => (
            <div key={a.weekday} className={clsx('flex flex-wrap items-center gap-2', !a.enabled && 'opacity-60')}>
              <div className="w-28"><Toggle checked={a.enabled} onChange={(enabled) => set({ availability: s.availability.map((x, j) => (j === i ? { ...x, enabled } : x)) })} label={DAYS[a.weekday]} /></div>
              <input type="time" className="input w-auto py-1.5" value={hh(a.start)} disabled={!a.enabled} onChange={(e) => set({ availability: s.availability.map((x, j) => (j === i ? { ...x, start: fromHH(e.target.value) } : x)) })} />
              <span>→</span>
              <input type="time" className="input w-auto py-1.5" value={hh(a.end)} disabled={!a.enabled} onChange={(e) => set({ availability: s.availability.map((x, j) => (j === i ? { ...x, end: fromHH(e.target.value) } : x)) })} />
            </div>
          ))}
        </div>
        <Field label={`Charge maximale planifiée : ${Math.round(s.loadFactor * 100)} % de mes disponibilités`} hint="70 % laisse de la place aux imprévus, aux pauses et à la vie.">
          <input type="range" min={0.4} max={0.9} step={0.05} value={s.loadFactor} onChange={(e) => set({ loadFactor: +e.target.value })} className="w-full accent-[var(--accent)]" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Bloc max (min)"><input type="number" className="input" value={s.maxChunkMin} onChange={(e) => set({ maxChunkMin: Math.max(15, +e.target.value || 90) })} /></Field>
          <Field label="Pause entre blocs (min)"><input type="number" className="input" value={s.bufferMin} onChange={(e) => set({ bufferMin: Math.max(0, +e.target.value || 0) })} /></Field>
        </div>
      </Block>

      <Block id="chrono" title="⏱️ Chronomètre & XP">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Travail (min)"><input type="number" className="input" value={s.pomodoro.workMin} onChange={(e) => set({ pomodoro: { ...s.pomodoro, workMin: Math.max(1, +e.target.value || 25) } })} /></Field>
          <Field label="Pause (min)"><input type="number" className="input" value={s.pomodoro.breakMin} onChange={(e) => set({ pomodoro: { ...s.pomodoro, breakMin: Math.max(1, +e.target.value || 5) } })} /></Field>
          <Field label="Longue pause"><input type="number" className="input" value={s.pomodoro.longBreakMin} onChange={(e) => set({ pomodoro: { ...s.pomodoro, longBreakMin: Math.max(1, +e.target.value || 15) } })} /></Field>
          <Field label="Cycles avant"><input type="number" className="input" value={s.pomodoro.cyclesBeforeLong} onChange={(e) => set({ pomodoro: { ...s.pomodoro, cyclesBeforeLong: Math.max(1, +e.target.value || 4) } })} /></Field>
        </div>
        <Toggle checked={s.pomodoro.autoStartBreak} onChange={(autoStartBreak) => set({ pomodoro: { ...s.pomodoro, autoStartBreak } })} label="Enchaîner automatiquement les pauses" />
        <Field label="Plafond d’XP quotidien issu du temps chronométré" hint="Évite de récompenser le surmenage : au-delà, le temps compte toujours, mais ne rapporte plus d’XP.">
          <input type="number" className="input" value={s.dailyTimeXpCap} onChange={(e) => set({ dailyTimeXpCap: Math.max(0, +e.target.value || 0) })} />
        </Field>
      </Block>

      <Block id="rappels" title="🔔 Rappels">
        {embedded ? (
          <p className="-mt-2 text-sm text-muted">
            Dans claude.ai, Life OS ne peut pas envoyer de notifications : les rappels s’affichent dans l’app quand elle est ouverte. Pour être prévenue même app fermée, crée-les dans Google Agenda (bouton ci-dessous) : ton téléphone les notifiera.
          </p>
        ) : (
          <p className="-mt-2 text-sm text-muted">
            Les rappels sont envoyés quand l’application est ouverte ou en arrière-plan récent. Sur iPhone, il faut <b>installer l’app sur l’écran d’accueil</b> (Partager › Sur l’écran d’accueil, iOS 16.4+) puis autoriser les notifications. Pour des rappels garantis app fermée, crée-les dans Google Agenda (bouton ci-dessous).
          </p>
        )}
        <div className={clsx('flex flex-wrap items-center gap-3', embedded && 'hidden')}>
          <span className="text-sm font-bold">Autorisation : {perm === 'granted' ? '✅ accordée' : perm === 'denied' ? '⛔ refusée (à changer dans les réglages du navigateur)' : perm === 'unsupported' ? 'non prise en charge ici' : 'pas encore demandée'}</span>
          {perm === 'default' && <button className="btn-soft btn-sm" onClick={async () => setPerm(await Notification.requestPermission())}>Autoriser les notifications</button>}
        </div>
        <Toggle checked={s.reminders.enabled} onChange={(enabled) => set({ reminders: { ...s.reminders, enabled } })} label="Activer les rappels" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Field label="Rituel du matin"><input type="time" className="input" value={s.reminders.morning} onChange={(e) => set({ reminders: { ...s.reminders, morning: e.target.value } })} /></Field>
          <Field label="Bilan du soir"><input type="time" className="input" value={s.reminders.evening} onChange={(e) => set({ reminders: { ...s.reminders, evening: e.target.value } })} /></Field>
          <Field label="Bilan hebdo"><select className="input" value={s.reminders.weeklyDay} onChange={(e) => set({ reminders: { ...s.reminders, weeklyDay: +e.target.value } })}>{DAYS.map((dd, i) => <option key={i} value={i}>{dd}</option>)}</select></Field>
          <Field label="à"><input type="time" className="input" value={s.reminders.weeklyTime} onChange={(e) => set({ reminders: { ...s.reminders, weeklyTime: e.target.value } })} /></Field>
        </div>
        {(connector || s.google.clientId) && (
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
            <button className={reminderIds ? 'btn-soft' : 'btn-primary'} disabled={remBusy} onClick={toggleGoogleReminders}>
              {remBusy ? 'Un instant…' : reminderIds ? 'Retirer les rappels de Google Agenda' : '📅 Créer ces rappels dans Google Agenda'}
            </button>
            <span className="text-xs text-muted">{reminderIds ? 'Rappels actifs dans Google Agenda. Si tu changes les heures, retire-les puis recrée-les.' : 'Matin et soir chaque jour, et le bilan hebdo : 3 événements récurrents avec notification.'}</span>
          </div>
        )}
      </Block>

      <Block id="categories" title="🏷️ Catégories">
        {d.categories.map((c) => <CategoryRow key={c.id} c={c} />)}
        <button className="btn-soft btn-sm" onClick={() => saveCategory({ id: undefined, name: 'Nouvelle catégorie', color: PALETTE[d.categories.length % PALETTE.length], kind: 'personal', emoji: '🏷️' })}><Plus size={14} /> Ajouter une catégorie</button>
      </Block>

      <Block id="google" title="📅 Google Agenda">
        {connector ? (
          <>
            <p className="-mt-2 text-sm text-muted">
              Life OS utilise ton <b>connecteur Google Calendar de claude.ai</b> : aucun identifiant à créer. claude.ai te demande l’autorisation la première fois. Les événements Google deviennent des blocs fixes ; rien n’est écrit dans Google sans ton clic.
            </p>
            {!cals && <button className="btn-primary" disabled={gBusy} onClick={async () => { setGBusy(true); try { setCals(await listCalendars()); } catch (e) { toast((e as Error).message, 'warn'); } finally { setGBusy(false); } }}>{gBusy ? 'Chargement…' : 'Choisir mes agendas'}</button>}
          </>
        ) : embedded ? (
          <p className="-mt-2 text-sm text-muted">Ajoute le connecteur Google Calendar dans claude.ai › Paramètres › Connecteurs, puis recharge Life OS.</p>
        ) : (
          <>
            <p className="-mt-2 text-sm text-muted">
              Synchronisation directe depuis le navigateur, sans serveur. Il te faut un <b>Client ID OAuth</b> (type « Application Web ») créé gratuitement dans Google Cloud Console, avec l’adresse de cette app en « origine JavaScript autorisée ». Étapes détaillées dans <code>docs/INTEGRATIONS.md</code>.
              Les événements Google deviennent des blocs fixes ; rien n’est écrit dans Google sans ton clic. (Dans claude.ai, le connecteur Google Calendar remplace tout ça.)
            </p>
            <Field label="Client ID Google" hint={`Origine à déclarer : ${location.origin}`}>
              <input className="input font-mono text-xs" defaultValue={s.google.clientId} placeholder="xxxxxxxx.apps.googleusercontent.com" onBlur={(e) => set({ google: { ...s.google, clientId: e.target.value.trim() } })} />
            </Field>
            <div className="flex flex-wrap gap-2">
              {googleReady() ? <button className="btn-soft" onClick={() => { disconnectGoogle(); setCals(null); toast('Déconnecté de Google'); }}>Se déconnecter</button> : <button className="btn-primary" disabled={!s.google.clientId || gBusy} onClick={gConnect}>{gBusy ? 'Connexion…' : 'Connecter Google Agenda'}</button>}
              <a className="btn-ghost" href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noreferrer">Google Cloud Console <ExternalLink size={14} /></a>
            </div>
          </>
        )}
        {cals && (
          <div className="space-y-2">
            <div className="label">Agendas à importer</div>
            {cals.map((c) => (
              <Toggle key={c.id} checked={s.google.calendarIds.includes(c.id)} onChange={(on) => set({ google: { ...s.google, calendarIds: on ? [...s.google.calendarIds, c.id] : s.google.calendarIds.filter((x) => x !== c.id) } })} label={<span><span className="mr-1 inline-block h-3 w-3 rounded-full" style={{ background: c.backgroundColor }} />{c.summary}{c.primary ? ' (principal)' : ''}</span>} />
            ))}
            <Field label="Agenda dans lequel envoyer mes blocs">
              <select className="input" value={s.google.writeCalendarId} onChange={(e) => set({ google: { ...s.google, writeCalendarId: e.target.value } })}>
                {connector && !cals.some((c) => c.primary) && <option value="primary">Agenda principal</option>}
                {cals.filter((c) => c.accessRole === 'owner' || c.accessRole === 'writer').map((c) => <option key={c.id} value={c.primary ? 'primary' : c.id}>{c.summary}</option>)}
              </select>
            </Field>
            <p className="text-xs text-muted">Synchronise ensuite depuis l’Agenda (bouton « Google »). Apple Calendrier : abonne iCloud à ton agenda Google, ou attends l’export ICS prévu dans la feuille de route.</p>
          </div>
        )}
      </Block>

      <Block id="ia" title="🤖 Assistant IA (optionnel)">
        {hostedAi && (
          <p className="-mt-2 rounded-2xl bg-good/10 p-3 text-sm font-semibold">
            ✓ Claude est disponible via ton compte claude.ai : aucune clé API nécessaire. La première question te demandera d’autoriser Life OS à utiliser Claude (cela compte dans ton utilisation de claude.ai).
          </p>
        )}
        {embedded ? (
          !hostedAi && <p className="-mt-2 text-sm text-muted">Claude n’est pas disponible dans cet affichage. Ouvre l’artefact dans claude.ai en étant connectée.</p>
        ) : (
          <>
            <p className="-mt-2 text-sm text-muted">
              Clé API Anthropic (créée sur console.anthropic.com, facturée à l’usage). Elle est stockée uniquement sur cet appareil, jamais incluse dans les exports, et n’est envoyée qu’à l’API d’Anthropic quand tu poses une question. Sans clé, toutes les analyses locales restent disponibles. Dans claude.ai, aucune clé n’est nécessaire.
            </p>
            <Field label="Clé API">
              <div className="flex gap-2">
                <input type={showKey ? 'text' : 'password'} className="input font-mono text-xs" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…" autoComplete="off" />
                <button className="btn-soft px-3" onClick={() => setShowKey(!showKey)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </div>
            </Field>
            <div className="flex gap-2">
              <button className="btn-primary" onClick={() => { set({ ai: { ...s.ai, apiKey: key.trim() } }); toast('Clé enregistrée', 'good'); }}>Enregistrer</button>
              {s.ai.apiKey && <button className="btn-ghost text-bad" onClick={() => { setKey(''); set({ ai: { ...s.ai, apiKey: '' } }); }}>Supprimer la clé</button>}
            </div>
            <Field label="Modèle" hint="Identifiant de modèle de l’API Anthropic."><input className="input font-mono text-xs" defaultValue={s.ai.model} onBlur={(e) => set({ ai: { ...s.ai, model: e.target.value.trim() || s.ai.model } })} /></Field>
          </>
        )}
      </Block>

      <Block id="donnees" title="💾 Mes données">
        <CloudPanel />
        <p className="text-sm text-muted">{memoryOnly ? 'Stockage local indisponible ici (la copie en ligne fait foi).' : <>Stockage local (IndexedDB) {estimate && `· ${estimate}`}.</>} {embedded ? 'Une sauvegarde JSON de temps en temps reste une bonne idée.' : 'Fais une sauvegarde régulière : si tu effaces les données de Safari, elles disparaissent.'}</p>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => exportAll(true)}><Download size={16} /> Sauvegarde complète (JSON)</button>
          <button className="btn-soft" onClick={() => exportAll(false)}><Download size={16} /> Sans les photos</button>
          <input ref={fileRef} type="file" accept="application/json" hidden onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (!f) return;
            const mode = await choose<'replace' | 'merge'>({
              title: 'Restaurer une sauvegarde',
              message: 'Remplacer : toutes les données actuelles sont effacées puis remplacées par la sauvegarde.\nFusionner : les éléments de la sauvegarde sont ajoutés ou mis à jour, le reste est conservé.',
              buttons: [{ label: 'Annuler', value: null as never, tone: 'soft' }, { label: 'Fusionner', value: 'merge', tone: 'soft' }, { label: 'Remplacer tout', value: 'replace', tone: 'danger' }],
            });
            if (!mode) return;
            try { await importAll(f, mode); toast('Sauvegarde restaurée ✓', 'good'); } catch (err) { toast((err as Error).message, 'warn'); }
          }} />
          <button className="btn-soft" onClick={() => fileRef.current?.click()}><Upload size={16} /> Restaurer</button>
        </div>
        <p className="text-xs text-muted">Export du temps (CSV/JSON) : page Chronomètre. Rapport pour Claude : page Assistant. La sauvegarde n’inclut ni ta clé API ni ton code de verrouillage.</p>
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {hasExample ? (
            <button className="btn-soft" onClick={async () => { if (await ask('Retirer toutes les données d’exemple (BTS, patrimoine…) ? Tes propres données sont conservées.', { ok: 'Retirer' })) { await removeExample(); toast('Exemple retiré', 'good'); } }}>Retirer les données d’exemple</button>
          ) : (
            <button className="btn-ghost" onClick={async () => { await seedExample(); toast('Exemple ajouté', 'good'); }}>Charger l’exemple « BTS »</button>
          )}
          <button className="btn-danger" onClick={async () => { if (await ask('Effacer DÉFINITIVEMENT toutes tes données ? Pense à faire une sauvegarde avant.', { danger: true, ok: 'Tout effacer', typed: 'EFFACER' })) await wipeAll(); }}><Trash2 size={16} /> Tout effacer</button>
        </div>
      </Block>

      <Block id="securite" title="🔒 Verrouillage">
        <p className="-mt-2 text-sm text-muted">Un code demandé à l’ouverture de l’app (haché localement avec PBKDF2, jamais stocké en clair). Il protège l’écran, pas le fichier de base de données lui-même.</p>
        {s.lock.enabled ? (
          <button className="btn-soft" onClick={() => set({ lock: { enabled: false, hash: '', salt: '' } })}>Désactiver le code</button>
        ) : (
          <div className="flex gap-2">
            <input type="password" inputMode="numeric" className="input w-40" placeholder="Code (4+ chiffres)" value={pin} onChange={(e) => setPin(e.target.value)} />
            <button className="btn-primary" disabled={pin.length < 4} onClick={async () => { const salt = uid(); await set({ lock: { enabled: true, salt, hash: await hashPin(pin, salt) } }); session.set('unlocked', '1'); setPin(''); toast('Code activé', 'good'); }}>Activer</button>
          </div>
        )}
      </Block>
      <p className="pb-4 text-center text-xs text-muted">Life OS · données 100 % locales · version {__APP_VERSION__}</p>
    </div>
  );
}
