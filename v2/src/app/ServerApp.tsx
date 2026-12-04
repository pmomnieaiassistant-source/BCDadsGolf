// The app with the club's shared server: sign-in first, then the same screens over ServerBackend.
// Used only when the build is given a server address and publishable key (VITE_PRESS_URL, VITE_PRESS_KEY);
// without them the app runs on this phone alone (LocalBackend), which is how development and the design lab work.
import { useEffect, useMemo, useState } from 'react';
import { openKV, type KV } from '../data/kv';
import { restRpc, RpcError } from '../data/rpc';
import { remoteCompete } from '../data/compete';
import { remoteAdmin } from '../data/admin';
import { remoteSeasons } from '../data/seasons';
import { remoteTournaments } from '../data/tournaments';
import { ServerBackend } from '../data/server';
import { localStore, sessionFromHash, SupabaseAuth } from '../data/supabaseAuth';
import { AcceptInvite, Forgot, LinkInvalid, NewPassword, SignIn, Suspended } from '../screens/Auth';
import { App } from './App';
import { go, useRoute } from './router';

export interface ServerConfig { url: string; publishableKey: string }

export function serverConfig(env: Record<string, unknown> = import.meta.env): ServerConfig | null {
  const url = String(env.VITE_PRESS_URL ?? ''), key = String(env.VITE_PRESS_KEY ?? '');
  if (!/^https:\/\//.test(url) || !key) return null;
  if (/service_role|^sb_secret_/i.test(key)) throw new Error('Refusing to start: the build was given a secret key. Only the publishable key belongs in the app.');
  return { url, publishableKey: key };
}

/** Pick the session out of an email link once, before the router sees the address. */
export function takeLinkFromAddress(loc: Pick<Location, 'hash' | 'search' | 'pathname'>, store = localStore(), nowSec = Math.floor(Date.now() / 1000)): string | null {
  const got = sessionFromHash(loc.hash, nowSec);
  if (!got) return null;
  const invite = new URLSearchParams(loc.search).get('invite');
  if ('error' in got) return got.next;
  store.set(got.session);
  return (got.kind === 'invite' || got.kind === 'magiclink') && invite && /^[0-9a-f]{64}$/.test(invite) ? `#/auth/invite/${invite}` : got.next;
}

export function ServerApp({ cfg }: { cfg: ServerConfig }) {
  const store = useMemo(() => localStore(), []);
  const [kv, setKv] = useState<KV | null>(null);
  const [signedIn, setSignedIn] = useState(() => store.get() !== null);
  const [state, setState] = useState<'checking' | 'member' | 'not_member'>('checking');
  const route = useRoute();

  const { auth, api, compete, seasons, tournaments, admin } = useMemo(() => {
    let a: SupabaseAuth;
    const rpc = restRpc({ url: cfg.url, publishableKey: cfg.publishableKey, schema: 'press', token: (fresh) => a.token(fresh) });
    a = new SupabaseAuth({ url: cfg.url, publishableKey: cfg.publishableKey, store, rpc, redirectTo: `${location.origin}${location.pathname}` });
    const compete = remoteCompete({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const seasons = remoteSeasons({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const tournaments = remoteTournaments({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const admin = remoteAdmin(rpc, { url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    return { auth: a, api: kv ? new ServerBackend(rpc, kv) : null, compete, seasons, tournaments, admin };
  }, [cfg, store, kv]);

  useEffect(() => { openKV('press2-server').then(setKv); }, []);

  // Send waiting changes as soon as there is signal again, or the app comes back to the front.
  useEffect(() => {
    if (!api) return;
    const kick = () => { if (document.visibilityState !== 'hidden') void api.sync(); };
    window.addEventListener('online', kick); document.addEventListener('visibilitychange', kick);
    return () => { window.removeEventListener('online', kick); document.removeEventListener('visibilitychange', kick); };
  }, [api]);

  useEffect(() => {
    if (!signedIn || !api) return;
    setState('checking');
    api.me().then(() => setState('member'), (e: unknown) => {
      if (e instanceof RpcError && e.code === 'signed_out') { void auth.signOut(); setSignedIn(false); return; }
      setState(e instanceof RpcError && (e.code === 'forbidden' || e.code === 'invalid') ? 'not_member' : 'member');
    });
  }, [signedIn, api, auth]);

  // Ask the phone to keep this app's storage (and so the sign-in) even when space runs low.
  useEffect(() => { if (signedIn) void navigator.storage?.persist?.().catch(() => false); }, [signedIn]);

  const enter = () => { setSignedIn(true); go('/play', true); };
  const leave = async () => { await auth.signOut(); setSignedIn(false); go('/auth/sign-in', true); };

  if (route[0] === 'auth') {
    if (route[1] === 'forgot') return <Forgot auth={auth} />;
    if (route[1] === 'new-password') return <NewPassword auth={auth} onDone={enter} />;
    if (route[1] === 'invite' && route[2]) return <AcceptInvite auth={auth} token={route[2]} onDone={enter} />;
    if (route[1] === 'link-invalid') return <LinkInvalid />;
    if (!signedIn) return <SignIn auth={auth} onDone={enter} />;
  }
  if (!signedIn) return <SignIn auth={auth} onDone={enter} />;
  if (!api || state === 'checking') return <main aria-busy="true" />;
  if (state === 'not_member') return <Suspended onSignOut={leave} />;
  return <App backend={api} compete={compete} seasons={seasons} tournaments={tournaments} admin={admin} />;
}
