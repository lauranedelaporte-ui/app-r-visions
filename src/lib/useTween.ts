import { useEffect, useRef, useState } from 'react';

/** Un chiffre qui glisse vers sa nouvelle valeur. `from` : valeur de départ à l'ouverture. */
export function useTween(value: number, start = value) {
  const [shown, setShown] = useState(start);
  const cur = useRef(start);
  useEffect(() => {
    const from = cur.current;
    if (from === value) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      cur.current = value;
      setShown(value);
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, Math.max(0, (t - t0) / 700));
      cur.current = k === 1 ? value : from + (value - from) * (1 - (1 - k) ** 3);
      setShown(cur.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return Number.isInteger(value) ? Math.round(shown) : shown;
}
