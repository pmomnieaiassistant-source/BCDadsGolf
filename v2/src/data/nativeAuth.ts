// Inside the iPhone app, the native side keeps the sign-in session and is the only one that renews it, so the
// lock-screen card can save a score while the app is closed without the two sides renewing the same session (a
// session renewed twice can be cancelled by the sign-in service). In a browser nothing here is used.
import type { Session, SessionStore } from './supabaseAuth';

type Reply = { session?: Session | null; signedOut?: boolean } | null;
type Handler = { postMessage(m: unknown): Promise<unknown> };

function handler(): Handler | undefined {
  if (typeof window === 'undefined' || !window.pressNative?.auth) return undefined;
  return (window.webkit?.messageHandlers as Record<string, Handler | undefined> | undefined)?.pressAuth;
}
export function hasNativeAuth(): boolean { return !!handler(); }

/** Pure: is this a usable session from the native side? */
export function validSession(x: unknown): x is Session {
  if (!x || typeof x !== 'object') return false;
  const s = x as Partial<Session>;
  return typeof s.access_token === 'string' && s.access_token.length > 20 && typeof s.refresh_token === 'string' && s.refresh_token.length > 0
    && typeof s.expires_at === 'number' && Number.isFinite(s.expires_at);
}

/** How long to wait for the native side. No answer counts as "no answer" (keep what we have), never a hang. */
export const NATIVE_REPLY_MS = 10_000;

async function ask(m: Record<string, unknown>): Promise<Reply> {
  const h = handler();
  if (!h) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<null>((r) => { timer = setTimeout(() => r(null), NATIVE_REPLY_MS); });
  try { return (await Promise.race([h.postMessage(m) as Promise<Reply>, giveUp])) ?? null; } catch { return null; } finally { clearTimeout(timer); }
}

/**
 * The session store the app uses on an iPhone: the same saved copy as in a browser, and every change is also handed
 * to the native side. Changes the native side makes (it renewed the session while the app was closed) come back in.
 */
export function nativeStore(base: SessionStore, cfg: { url: string; publishableKey: string }): { store: SessionStore; ready: Promise<void> } {
  const store: SessionStore = {
    get: () => base.get(),
    set: (s) => { base.set(s); void ask({ action: 'set', session: s }); },
  };
  window.addEventListener('press-native', (e) => {
    const d = (e as CustomEvent<unknown>).detail as { type?: string; session?: unknown } | null;
    if (!d || d.type !== 'session') return;
    if (d.session === null) base.set(null);
    else if (validSession(d.session)) base.set(d.session);
  });
  // First, agree on one session: the native side keeps its own if it is newer (it may have renewed it), otherwise
  // it takes this one. Calls that need a token wait for this.
  const ready = ask({ action: 'adopt', session: base.get(), url: cfg.url, publishableKey: cfg.publishableKey }).then((r) => {
    if (r?.signedOut) base.set(null);
    else if (validSession(r?.session) && r!.session!.refresh_token !== base.get()?.refresh_token) base.set(r!.session!);
  });
  return { store, ready };
}

/** Renewal done by the native side. 'keep': could not renew now (no signal); stay signed in with what we have. */
export async function nativeRefresh(s: Session): Promise<Session | null | 'keep'> {
  const r = await ask({ action: 'refresh', session: s });
  if (!r) return 'keep';
  if (r.signedOut) return null;
  return validSession(r.session) ? r.session : 'keep';
}
