// The phone's live connection: joins the round's channel, hears pings, reconnects, and never throws.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveRounds, type LiveSocket } from '../../src/data/live';
import { MemoryKV } from '../../src/data/kv';
import { ServerBackend } from '../../src/data/server';
import type { Rpc } from '../../src/data/rpc';

class Fake implements LiveSocket {
  static all: Fake[] = [];
  onopen: (() => void) | null = null; onmessage: ((e: { data: unknown }) => void) | null = null; onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  sent: { topic: string; event: string; payload: any }[] = []; closed = false;
  constructor(public url: string) { Fake.all.push(this); }
  send(d: string) { this.sent.push(JSON.parse(d)); }
  close() { this.closed = true; this.onclose?.(); }
  hear(m: unknown) { this.onmessage?.({ data: JSON.stringify(m) }); }
}
const R = '10000000-0000-4000-8000-0000000000e1';
const T = `realtime:press-round:${R}`;
const mk = (token: () => Promise<string | null> = async () => 'tok') => liveRounds({ url: 'https://x.supabase.co/', publishableKey: 'pk', token, socket: (u) => new Fake(u), retryMs: 100, heartbeatMs: 1000 });
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('live pings', () => {
  beforeEach(() => { vi.useFakeTimers(); Fake.all = []; });
  afterEach(() => vi.useRealTimers());

  it('opens the websocket on the project, joins the private channel with the member’s token, and reports pings', async () => {
    const pings: (number | null)[] = [], states: boolean[] = [];
    const stop = mk()(R, (r) => pings.push(r), (c) => states.push(c));
    await flush();
    const ws = Fake.all[0]!;
    expect(ws.url).toBe('wss://x.supabase.co/realtime/v1/websocket?apikey=pk&vsn=1.0.0');
    ws.onopen!();
    expect(ws.sent[0]).toMatchObject({ topic: T, event: 'phx_join', payload: { access_token: 'tok', config: { private: true, broadcast: { self: false } } } });
    ws.hear({ topic: T, event: 'phx_reply', payload: { status: 'ok' } });
    expect(states).toEqual([true]); expect(pings).toEqual([null]); // joined: one catch-up check
    ws.hear({ topic: T, event: 'broadcast', payload: { event: 'revision', type: 'broadcast', payload: { revision: 7 } } });
    ws.hear({ topic: 'realtime:other', event: 'broadcast', payload: { event: 'revision', payload: { revision: 8 } } });
    ws.hear({ topic: T, event: 'broadcast', payload: { event: 'chatter', payload: {} } });
    expect(pings).toEqual([null, 7]);
    vi.advanceTimersByTime(1000);
    expect(ws.sent.at(-1)).toMatchObject({ topic: 'phoenix', event: 'heartbeat' });
    stop();
    expect(ws.closed).toBe(true); expect(Fake.all).toHaveLength(1);
  });

  it('reconnects after the connection drops, and gives up quietly when the server refuses the channel', async () => {
    const states: boolean[] = [];
    mk()(R, () => {}, (c) => states.push(c));
    await flush();
    Fake.all[0]!.onopen!(); Fake.all[0]!.hear({ topic: T, event: 'phx_reply', payload: { status: 'ok' } });
    Fake.all[0]!.onclose!();
    expect(states).toEqual([true, false]);
    await vi.advanceTimersByTimeAsync(150);
    expect(Fake.all).toHaveLength(2);
    Fake.all[1]!.onopen!(); Fake.all[1]!.hear({ topic: T, event: 'phx_reply', payload: { status: 'error', response: { reason: 'Unauthorized' } } });
    expect(states.at(-1)).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(Fake.all.length).toBeGreaterThan(2); // keeps trying, slower each time
  });

  it('does nothing while signed out, and stopping cancels a pending reconnect', async () => {
    mk(async () => null)(R, () => {});
    await flush();
    expect(Fake.all).toHaveLength(0);
    const stop = mk()(R, () => {}); await flush();
    Fake.all.at(-1)!.onclose!(); stop();
    const n = Fake.all.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(Fake.all).toHaveLength(n);
  });
});

describe('watch with live pings', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const round = (revision: number) => ({ id: R, revision, scores: { p1: { h1: { gross: revision } } }, participants: [], games: [], layout: { holes: [] }, status: 'in_progress' }) as never;

  it('a ping fetches the round at once; the slow check is the safety net only while the live link is up', async () => {
    let rev = 1, calls = 0, ping: ((r: number | null) => void) | null = null, up: ((c: boolean) => void) | null = null;
    const rpc: Rpc = { async call<T>(fn: string) { if (fn === 'round_state') { calls++; return round(rev) as T; } throw new Error(fn); } };
    const api = new ServerBackend(rpc, new MemoryKV(), { pollMs: 5000, livePollMs: 20000, live: (_id, onPing, onState) => { ping = onPing; up = onState!; return () => {}; } });
    const seen: number[] = [];
    const stop = api.watch(R, (r) => seen.push(r.revision));
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen).toEqual([1]);
    up!(true);
    rev = 2; ping!(2);
    await vi.advanceTimersByTimeAsync(10);
    expect(seen).toEqual([1, 2]); // heard within a moment, not at the next 5 second check
    const before = calls;
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toBe(before); // live link up: no 5 second polling
    up!(false); rev = 3;
    await vi.advanceTimersByTimeAsync(6000);
    expect(seen.at(-1)).toBe(3); // link lost: back to every 5 seconds
    stop();
  });

  it('many pings at once cause at most one more fetch, and stopping closes the live link', async () => {
    let calls = 0, ping: ((r: number | null) => void) | null = null, closed = false;
    const rpc: Rpc = { async call<T>() { calls++; await new Promise((r) => setTimeout(r, 50)); return round(calls) as T; } };
    const api = new ServerBackend(rpc, new MemoryKV(), { live: (_id, onPing) => { ping = onPing; return () => { closed = true; }; } });
    const stop = api.watch(R, () => {});
    await vi.advanceTimersByTimeAsync(1100); // first check starts and finishes
    const base = calls;
    for (let i = 0; i < 10; i++) ping!(i);
    await vi.advanceTimersByTimeAsync(500);
    expect(calls - base).toBeLessThanOrEqual(2);
    stop(); expect(closed).toBe(true);
  });
});
