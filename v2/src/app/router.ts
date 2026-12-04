// Hash routing: deep links survive reloads on any static host (including a GitHub Pages subpath).
import { useSyncExternalStore } from 'react';

const sub = (f: () => void) => { window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); };
const snap = () => window.location.hash.replace(/^#/, '') || '/play';

export function useRoute(): string[] {
  const path = useSyncExternalStore(sub, snap, () => '/play');
  return path.split('?')[0]!.split('/').filter(Boolean).map(decodeURIComponent);
}

export const go = (path: string, replace = false) => {
  const h = '#' + path;
  if (replace) window.location.replace(h); else window.location.hash = h;
};
export const href = (path: string) => '#' + path;
