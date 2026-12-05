import { createContext, useContext, useEffect, useState } from 'react';
import type { Me, PressBackend } from '../data/backend';

export const BackendCtx = createContext<{ api: PressBackend; me: Me; setMe: (m: Me) => void } | null>(null);
export function useApi() {
  const v = useContext(BackendCtx);
  if (!v) throw new Error('No backend');
  return v;
}

/** Load something from the backend; re-runs when deps change. Keeps the last good value while refreshing. */
export function useLoad<T>(f: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    f().then((data) => live && setState({ data, error: null, loading: false }), (e: Error) => live && setState((s) => ({ ...s, error: e.message, loading: false })));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return state;
}

/** Account actions for the signed-in member (server only; the phone-only app has no account). */
export interface AccountPort {
  signOut(everywhere: boolean): Promise<void>;
  changePassword(current: string, next: string): Promise<{ ok: true } | { ok: false; message: string }>;
}
export const AccountCtx = createContext<AccountPort | null>(null);
export const useAccount = () => useContext(AccountCtx);

export const newId = () => crypto.randomUUID();
export const nowIso = () => new Date().toISOString();
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
