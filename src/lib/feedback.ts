import confetti from 'canvas-confetti';

let audio: AudioContext | null = null;
let soundOn = true;
let hapticsOn = true;

export function configureFeedback(o: { sound: boolean; haptics: boolean }) {
  soundOn = o.sound;
  hapticsOn = o.haptics;
}

function ctx() {
  if (!audio) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    audio = new AC();
  }
  return audio;
}

/** Petite mélodie synthétisée (aucun fichier audio nécessaire). */
export function chime(kind: 'done' | 'level' | 'timer' = 'done') {
  if (!soundOn) return;
  const a = ctx();
  if (!a) return;
  const notes = kind === 'level' ? [523, 659, 784, 1047] : kind === 'timer' ? [880, 660, 880] : [660, 990];
  notes.forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    const t = a.currentTime + i * 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.18, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g).connect(a.destination);
    o.start(t);
    o.stop(t + 0.3);
  });
}

/** Vibration légère (Android ; iOS Safari ne l'expose pas). */
export function buzz(pattern: number | number[] = 12) {
  if (!hapticsOn) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    /* non supporté */
  }
}

export function confettiBurst(big = false) {
  const colors = ['#7c5cff', '#ff6fae', '#ffd84d', '#22c55e', '#38bdf8'];
  if (big) {
    const end = Date.now() + 1200;
    const frame = () => {
      confetti({ particleCount: 6, angle: 60, spread: 70, origin: { x: 0, y: 0.7 }, colors });
      confetti({ particleCount: 6, angle: 120, spread: 70, origin: { x: 1, y: 0.7 }, colors });
      if (Date.now() < end) requestAnimationFrame(frame);
    };
    frame();
  } else {
    confetti({ particleCount: 70, spread: 75, startVelocity: 35, origin: { y: 0.75 }, colors, scalar: 0.9 });
  }
}

export async function notify(title: string, body: string) {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: './icon-192.png', badge: './icon-192.png' });
    else new Notification(title, { body, icon: './icon-192.png' });
    return true;
  } catch {
    return false;
  }
}
