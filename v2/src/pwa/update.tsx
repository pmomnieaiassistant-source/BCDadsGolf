// Keeps the installed app current. A new version downloads in the background; a small bar offers it, and only
// outside a round, so a golfer is never reloaded between shots. Scores waiting to be sent are in the app's own
// storage and survive the reload.
import { useEffect, useState } from 'react';

let waiting: ServiceWorker | null = null;
let asked = false; // reload only after the golfer taps Update, not when the first install takes control
const subs = new Set<(ready: boolean) => void>();
const tell = () => subs.forEach((f) => f(waiting !== null));

export function registerServiceWorker() {
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
      const watch = (w: ServiceWorker | null) => {
        if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { waiting = w; tell(); } });
      };
      if (reg.waiting && navigator.serviceWorker.controller) { waiting = reg.waiting; tell(); }
      reg.addEventListener('updatefound', () => watch(reg.installing));
      const check = () => { if (document.visibilityState === 'visible') void reg.update().catch(() => undefined); };
      document.addEventListener('visibilitychange', check);
      setInterval(check, 30 * 60 * 1000);
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (asked && !reloaded) { reloaded = true; location.reload(); } });
    } catch { /* no offline support in this browser: the app still works online */ }
  });
}

export function useUpdateReady() {
  const [ready, setReady] = useState(waiting !== null);
  useEffect(() => { subs.add(setReady); return () => { subs.delete(setReady); }; }, []);
  return ready;
}

export function UpdateBar() {
  const ready = useUpdateReady();
  if (!ready) return null;
  return (
    <div className="update-bar" role="status">
      <span>A new version of The Press is ready.</span>
      <button className="btn quiet" onClick={() => { asked = true; waiting?.postMessage('SKIP_WAITING'); }}>Update</button>
    </div>
  );
}
