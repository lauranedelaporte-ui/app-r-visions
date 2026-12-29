import { useState } from 'react';
import type { Settings } from '@/domain/settings';

/** Hachage PBKDF2 (WebCrypto) d'un code personnel. Le code n'est jamais stocké en clair. */
export async function hashPin(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: new TextEncoder().encode(salt), iterations: 150000, hash: 'SHA-256' }, key, 256);
  return btoa(String.fromCharCode(...new Uint8Array(bits)));
}

export default function LockScreen({ settings, onUnlock }: { settings: Settings; onUnlock: () => void }) {
  const [pin, setPin] = useState('');
  const [err, setErr] = useState(false);
  const check = async () => {
    if ((await hashPin(pin, settings.lock.salt)) === settings.lock.hash) onUnlock();
    else {
      setErr(true);
      setPin('');
    }
  };
  return (
    <div className="grid h-full place-items-center p-6">
      <div className="w-full max-w-xs space-y-4 text-center">
        <div className="text-5xl">🔒</div>
        <h1 className="t-title text-2xl font-black">Life OS est verrouillé</h1>
        <input type="password" inputMode="numeric" autoFocus className={`input text-center text-2xl tracking-[0.5em] ${err ? 'border-bad' : ''}`} value={pin} onChange={(e) => { setPin(e.target.value); setErr(false); }} onKeyDown={(e) => e.key === 'Enter' && check()} />
        {err && <p className="text-sm font-bold text-bad">Code incorrect</p>}
        <button className="btn-primary w-full" onClick={check}>Déverrouiller</button>
        <p className="text-xs text-muted">Code oublié ? Restaure une sauvegarde après avoir effacé les données du site dans les réglages du navigateur.</p>
      </div>
    </div>
  );
}
