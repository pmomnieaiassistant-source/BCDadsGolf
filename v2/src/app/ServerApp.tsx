// The app with the club's shared server: sign-in first, then the same screens over ServerBackend.
// Used only when the build is given a server address and publishable key (VITE_PRESS_URL, VITE_PRESS_KEY);
// without them the app runs on this phone alone (LocalBackend), which is how development and the design lab work.
import { useEffect, useMemo, useRef, useState } from 'react';
import { accountDb, adoptLegacy, deleteKV, LEGACY_DB, openKV, type KV } from '../data/kv';
import { restRpc, RpcError } from '../data/rpc';
import { liveRounds } from '../data/live';
import { remoteCompete } from '../data/compete';
import { remoteAdmin } from '../data/admin';
import { AiCtx, remoteAi } from '../data/ai';
import { LedgerCtx, remoteLedger } from '../data/ledger';
import { remoteSeasons } from '../data/seasons';
import { remoteTournaments } from '../data/tournaments';
import { ServerBackend } from '../data/server';
import { localStore, sessionFromHash, SupabaseAuth } from '../data/supabaseAuth';
import { hasNativeAuth, nativeRefresh, nativeStore } from '../data/nativeAuth';
import { AcceptInvite, Forgot, LinkInvalid, NewPassword, SignIn, Suspended } from '../screens/Auth';
import { App } from './App';
import { AccountCtx, type AccountPort } from './backend';
import { clearSetups } from '../screens/Setup';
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
  // Inside the iPhone app the native side shares (and alone renews) the session; in a browser, the saved copy as before.
  const { store, ready } = useMemo(() => hasNativeAuth() ? nativeStore(localStore(), cfg) : { store: localStore(), ready: undefined }, [cfg]);
  const [kv, setKv] = useState<KV | null>(null);
  const [signedIn, setSignedIn] = useState(() => store.get() !== null);
  const [subject, setSubject] = useState<string | null>(null);
  const [state, setState] = useState<'checking' | 'member' | 'not_member'>('checking');
  const route = useRoute();

  const { auth, api, compete, seasons, tournaments, admin, ai, ledger } = useMemo(() => {
    let a: SupabaseAuth;
    const rpc = restRpc({ url: cfg.url, publishableKey: cfg.publishableKey, schema: 'press', token: (fresh) => a.token(fresh) });
    a = new SupabaseAuth({ url: cfg.url, publishableKey: cfg.publishableKey, store, rpc, redirectTo: `${location.origin}${location.pathname}`,
      ...(ready ? { refresh: nativeRefresh, ready } : {}) });
    const compete = remoteCompete({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const seasons = remoteSeasons({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const tournaments = remoteTournaments({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const admin = remoteAdmin(rpc, { url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const ai = remoteAi({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    const ledger = remoteLedger({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() });
    return { auth: a, api: kv ? new ServerBackend(rpc, kv, { live: liveRounds({ url: cfg.url, publishableKey: cfg.publishableKey, token: () => a.token() }) }) : null, compete, seasons, tournaments, admin, ai, ledger };
  }, [cfg, store, ready, kv]);

  // Each sign-in account has its own database on this phone (spec §18.3): nothing saved for one member is ever read
  // while another is signed in. Opened once the account is known; closed on sign-out.
  useEffect(() => { setSubject(signedIn ? auth.subject() ?? 'session' : null); }, [signedIn, auth]);
  useEffect(() => {
    if (!subject) { setKv(null); return; }
    let live = true, opened: KV | null = null;
    openKV(accountDb(subject)).then((k) => { opened = k; if (live) setKv(k); else k.close?.(); });
    return () => { live = false; opened?.close?.(); };
  }, [subject]);

  // Send waiting changes as soon as there is signal again, when the app comes back to the front, and every 20
  // seconds while something is waiting (a weak signal can drop a send without the phone ever going "offline").
  useEffect(() => {
    if (!api) return;
    const kick = () => { if (document.visibilityState !== 'hidden') void api.sync(); };
    window.addEventListener('online', kick); document.addEventListener('visibilitychange', kick);
    const timer = setInterval(async () => { if (document.visibilityState !== 'hidden' && (await api.syncState()).pending > 0) void api.sync(); }, 20000);
    return () => { window.removeEventListener('online', kick); document.removeEventListener('visibilitychange', kick); clearInterval(timer); };
  }, [api]);

  // Once: the phone's old shared database (before accounts were kept apart) moves into its owner's own database.
  const adopted = useRef(false);
  useEffect(() => {
    if (state !== 'member' || !api || !kv || adopted.current) return;
    adopted.current = true;
    (async () => {
      const me = await api.me();
      const legacy = await openKV(LEGACY_DB);
      const got = await adoptLegacy(legacy, kv, me.id);
      legacy.close?.();
      if (got !== 'not_mine') await deleteKV(LEGACY_DB);
      if (got === 'adopted') void api.sync();
    })().catch(() => undefined);
  }, [state, api, kv]);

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
  /**
   * Sign out: changes not yet sent stay on this phone (in this account's own database) and go the next time this
   * account signs in here; everything else saved for the account is removed, and so are saved round setups.
   */
  const leave = async (everywhere = false) => {
    if (api) {
      const waiting = (await api.syncState()).pending;
      if (waiting > 0 && !window.confirm(`${waiting} change${waiting === 1 ? ' has' : 's have'} not reached the club yet. ${waiting === 1 ? 'It stays' : 'They stay'} on this phone and ${waiting === 1 ? 'is' : 'are'} sent the next time you sign in here. Sign out anyway?`)) return;
      await api.forget();
    }
    clearSetups();
    await auth.signOut(everywhere);
    setSignedIn(false); setState('checking'); adopted.current = false;
    go('/auth/sign-in', true);
  };
  const account: AccountPort = { signOut: leave, changePassword: (cur, next) => auth.changePassword(cur, next) };

  if (route[0] === 'auth') {
    if (route[1] === 'forgot') return <Forgot auth={auth} />;
    if (route[1] === 'new-password') return <NewPassword auth={auth} onDone={enter} />;
    if (route[1] === 'invite' && route[2]) return <AcceptInvite auth={auth} token={route[2]} onDone={enter} />;
    if (route[1] === 'link-invalid') return <LinkInvalid />;
    if (!signedIn) return <SignIn auth={auth} onDone={enter} />;
  }
  if (!signedIn) return <SignIn auth={auth} onDone={enter} />;
  if (!api || state === 'checking') return <main aria-busy="true" />;
  if (state === 'not_member') return <Suspended onSignOut={() => leave()} />;
  return <AccountCtx.Provider value={account}><AiCtx.Provider value={ai}><LedgerCtx.Provider value={ledger}><App backend={api} compete={compete} seasons={seasons} tournaments={tournaments} admin={admin} /></LedgerCtx.Provider></AiCtx.Provider></AccountCtx.Provider>;
}
